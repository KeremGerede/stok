'use server'

import { type Actor, actorCan, lookupBarcode } from '@stok/core'
import type { Db } from '@stok/db'
import { AppError, barcodeSchema, formatQty } from '@stok/shared'
import { upcAToEan13 } from '@/app/tara/scan-logic'
import { type ActionResult, guarded } from '@/server/import-action'

/**
 * ============================================================================
 * BARKOD OKU — KAMERAYLA OKUNAN BARKODUN SORGUSU
 *
 * SALT OKUNUR. Var olan `lookupBarcode`'u çağırıyor (yetki `stock:read`,
 * kiracı `withTenant`/RLS): stok hareketi, kilit ya da ikinci bir arama yolu
 * yok. Okutma bir işlem değil; stok yalnız Giriş/Çıkış'ta Kaydet'le değişiyor.
 *
 * FİYAT İSTEMCİYE HİÇ GİTMİYOR. `lookupBarcode` satış fiyatını herkese,
 * alış fiyatını yetkiliye veriyor; bu ekran ikisini de göstermiyor. Alanı
 * ekranda gizlemek yetmezdi: eylemin cevabı tarayıcının ağ sekmesinde okunur
 * (INV-10).
 *
 * "BULUNAMADI" YALNIZ KESİN CEVAPTA. Sunucu `BARCODE_UNKNOWN` dediyse
 * `not-found` dönüyor. Ağ, yetki ya da sunucu hatası `ok: false` olarak
 * kalıyor ve ekran o durumda ürün oluşturmayı önermiyor: hata yüzünden
 * "yok" sanılan bir barkodla ikinci ürün açılırdı.
 *
 * YENİ ÜRÜN İZNİ SUNUCUDA, ROLLE DEĞİL İZİNLE (`actorCan`). Ekran yalnız
 * bağlantıyı gösterip gizliyor; asıl kontrol `/urunler/yeni` ve
 * `createProduct`'ta. Rol karşılaştırması yazılsaydı ileride izin alan bir
 * çalışan bu ekranda yine "yöneticinize bildirin" görürdü.
 * ============================================================================
 */

export interface ScannedProduct {
  productId: string
  productName: string
  sku: string
  /** Okutulan (ya da eşdeğer) barkod; baştaki sıfırlar korunuyor. */
  barcode: string
  /** Toplam stok, birimiyle ("12 adet"). Sunucuda biçimleniyor (INV-8). */
  stockText: string
  /** Koli barkodunda bir koli kaç birim ("12 adet"); tekli barkodda `null`. */
  caseText: string | null
  archived: boolean
}

export type ScanLookup =
  | { status: 'found'; product: ScannedProduct }
  | {
      status: 'not-found'
      barcode: string
      /** `product:create` ve `barcode:create` birlikte. */
      canCreate: boolean
      /** T168: 12 haneli UPC-A'nın başına 0 eklenmiş kayıt. Otomatik eşleştirme DEĞİL. */
      equivalent: ScannedProduct | null
    }

export async function lookupScannedBarcodeAction(raw: unknown): Promise<ActionResult<ScanLookup>> {
  return guarded('barcode scan lookup', async (actor, db) => {
    const parsed = barcodeSchema.safeParse(raw)
    if (!parsed.success) {
      throw new AppError('VALIDATION_FAILED', 'invalid scanned barcode', { issues: parsed.error.issues })
    }
    const barcode = parsed.data

    const exact = await findByBarcode(actor, barcode, db)
    if (exact) return { status: 'found', product: exact }

    // Tam eşleşme her zaman önce. İkinci sorgu yalnız geçerli UPC-A'da ve
    // yalnız uyarı için; okunan barkod değiştirilmiyor.
    const ean13 = upcAToEan13(barcode)
    const equivalent = ean13 ? await findByBarcode(actor, ean13, db) : null

    return {
      status: 'not-found',
      barcode,
      canCreate: actorCan(actor, 'product:create') && actorCan(actor, 'barcode:create'),
      equivalent,
    }
  })
}

async function findByBarcode(actor: Actor, barcode: string, db: Db): Promise<ScannedProduct | null> {
  let found: Awaited<ReturnType<typeof lookupBarcode>>
  try {
    found = await lookupBarcode(actor, barcode, { db })
  } catch (err) {
    if (err instanceof AppError && err.code === 'BARCODE_UNKNOWN') return null
    throw err
  }
  // Alanlar TEK TEK seçiliyor: `...found` yazılsaydı fiyatlar da giderdi.
  return {
    productId: found.productId,
    productName: found.productName,
    sku: found.sku,
    barcode: found.barcode,
    stockText: formatQty(found.qty, found.unit),
    caseText: found.qtyMultiplier > 1 ? formatQty(found.qtyMultiplier, found.unit) : null,
    archived: found.archivedAt !== null,
  }
}
