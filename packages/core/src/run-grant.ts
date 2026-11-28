import { type Tx, importRuns, products } from '@stok/db'
import { AppError, type ImportRunKind } from '@stok/shared'
import { and, eq } from 'drizzle-orm'
import type { PriceUpdateOptions } from './import'

/**
 * AKTARIM SATIRININ YAZIM İZNİ (T224, PRC-16): mevcut ürünün fiyatını yazmaya
 * izin veren ve ürün yazımını kiraya bağlayan TEK nesne.
 *
 * Yalnız `import-runs.ts`'teki kira yenilemesi (`renewLease`) üretiyor: satırı
 * alan transaction'da, kirayı tutan işleyici için, kaydın `RUNNING` ve onaylı
 * seçeneklerinden. `applyRow` seçenekleri düz parametre olarak almıyor; alsaydı
 * çağıran onayı hiç görmeden fiyat yazdırabilirdi. Nesnenin aynı biçimde bir
 * kopyası işe yaramıyor: geçerlilik `issued` kümesinde, şekilde değil.
 *
 * Neden ayrı modül ve `index.ts`'te yok: `@stok/core`'un `exports` haritası
 * yalnız `index`'i açıyor; üretici paket dışından (web, API) çağrılamıyor.
 * Paket içinde bu dosyayı bilerek içe aktaran kod onayı atlayabilir; bu sınır
 * TypeScript'le kapatılamıyor, yeni bir çağıran ancak kira yolundan geçmeli.
 *
 * Elenen yol: `applyRow`'un seçenekleri her satırda veritabanından ayrıca
 * okuması. Güvence aynıydı ama satır başına ayrı bir transaction ~10 ms ve
 * 2.000 satırda ~21 sn ekliyordu (M1, 2026-11-27); kira yenilemesi aynı satırı
 * zaten her satırda okuyor.
 */
export interface RunPriceGrant {
  readonly tenantId: string
  readonly runId: string
  /**
   * Kaydın türü (T254): kira kontrolü envanter aktarımında da çalışıyor. Türü
   * kira yenilemesini çağıran parça işleyici veriyor; kontrol kaydı kimlik,
   * kiracı, token VE türle arıyor.
   */
  readonly kind: ImportRunKind
  /** Satırı alan işleyicinin kira token'ı: ürün ve hareket yazımı buna bağlı (`leaseGuard`). */
  readonly leaseToken: string
  readonly prices: PriceUpdateOptions
}

const NONE: PriceUpdateOptions = { updatePurchasePrices: false, updateSalePrices: false }
const issued = new WeakSet<RunPriceGrant>()

export function issueRunPriceGrant(
  tenantId: string,
  runId: string,
  kind: ImportRunKind,
  leaseToken: string,
  prices: PriceUpdateOptions,
): RunPriceGrant {
  const grant = Object.freeze({ tenantId, runId, kind, leaseToken, prices: Object.freeze({ ...prices }) })
  issued.add(grant)
  return grant
}

function valid(grant: RunPriceGrant | undefined, runId: string | undefined): grant is RunPriceGrant {
  return Boolean(grant && runId && issued.has(grant) && grant.runId === runId)
}

/**
 * Onayın izin verdiği seçenekler. Üretilmemiş (taklit) nesne, başka bir kaydın
 * onayı ya da onaysız çağrı: ikisi de kapalı.
 */
export function grantedPrices(grant: RunPriceGrant | undefined, runId: string | undefined): PriceUpdateOptions {
  return valid(grant, runId) ? grant.prices : NONE
}

/**
 * ÜRÜN YAZIMININ KİRA KONTROLÜ (fencing, T224). Ürün transaction'ının İLK
 * adımı: kayıt hâlâ `RUNNING` ve kira hâlâ bu token'daysa yazım sürüyor, değilse
 * `IMPORT_RUN_LEASE_LOST` ile transaction geri alınıyor.
 *
 * `FOR SHARE` şart: iptal (`cancelRun`) ve kira devri (`acquireLease`) kayıt
 * satırını UPDATE ediyor ve bu kilidi bekliyor. Kontrol önce kilitlerse iptal,
 * ürün commit olana kadar bekliyor (satır iptalden önce başlamış sayılır); iptal
 * önce commit olursa kontrol bekledikten sonra satırı yeniden değerlendiriyor ve
 * yazım yapılmıyor. Kilitsiz okumada iptal ile yazım arasında boşluk kalırdı:
 * iptal edilmiş kayıt ya da kirayı kaybetmiş işleyici ürünü yine yazardı.
 *
 * ÖNCE ÜRÜN KİLİDİ, SONRA KAYIT (kilit sırası `products` → `import_runs`):
 * güncellemede ürün satırı önce `FOR UPDATE` ile alınıyor. Sıra tersi olsaydı
 * başka bir transaction'ın tuttuğu ürünü bekleyen işleyici bu sırada kaydın
 * `FOR SHARE` kilidini tutar, iptal düğmesi ve kira devri de onu beklerdi
 * (ölçüldü: `import-runs.test.ts` kira ve iptal testleri takıldı). Böylece
 * `FOR SHARE` yalnız asıl yazım süresince tutuluyor. `import_runs`'u kilitleyip
 * sonra ürüne dokunan transaction yok: döngü oluşmuyor. Yeni üründe ürün
 * satırı henüz yok.
 *
 * Ürün aktarımında satırın BAŞLANGICI ürün yazımının commit'i: barkod ve devir
 * ondan sonra tamamlanıyor (devir `DAT-18` anahtarıyla tekrar yazılamıyor).
 *
 * HAREKET YAZIMI (T254): envanter satırı ürüne hiç dokunmadan yalnız hareket
 * yazabiliyor. Aynı kontrol `createMovement`'ın `guard` seçeneğiyle hareket
 * transaction'ında çalışıyor; orada `productId` verilmiyor, çünkü kapı stok
 * satırını kendisi kilitliyor ve kontrolü o kilitten sonra çağırıyor (sıra
 * `current_stock` → `import_runs`, aynı gerekçe).
 */
export function leaseGuard(
  grant: RunPriceGrant | undefined,
  runId: string | undefined,
  productId?: string,
): ((tx: Tx) => Promise<void>) | undefined {
  if (!valid(grant, runId)) return undefined
  return async (tx) => {
    if (productId) {
      await tx
        .select({ id: products.id })
        .from(products)
        .where(and(eq(products.tenantId, grant.tenantId), eq(products.id, productId)))
        .for('update')
    }
    const [held] = await tx
      .select({ id: importRuns.id })
      .from(importRuns)
      .where(
        and(
          eq(importRuns.tenantId, grant.tenantId),
          eq(importRuns.id, grant.runId),
          eq(importRuns.kind, grant.kind),
          eq(importRuns.status, 'RUNNING'),
          eq(importRuns.leaseToken, grant.leaseToken),
        ),
      )
      .for('share')
    if (!held) {
      throw new AppError('IMPORT_RUN_LEASE_LOST', `import run ${grant.runId} lease lost before write`, {
        runId: grant.runId,
      })
    }
  }
}
