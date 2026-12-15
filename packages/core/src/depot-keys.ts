import { type Tx, depots } from '@stok/db'
import { eq, sql } from 'drizzle-orm'

/**
 * ============================================================================
 * DOSYA AKTARIMINDA SATIRIN DEPOSU (PRD-26, ortak kural; 2026-11-28 kararı)
 *
 * Mal Kabul ve Envanteri Güncelle aynı kuralı kullanıyor; genel hedef depo
 * seçimi yok:
 *
 *   Ambar hücresi dolu        satır o depoya; depo yoksa onayda açılıyor (Y1)
 *   Ambar boş, sonuçta depo yok      toplam (atanmamış) stok (DAT-23, Y2)
 *   Ambar boş, sonuçta TEK depo      o depo (DAT-23, Y2)
 *   Ambar boş, sonuçta ÇOK depo      stok DEĞİŞMİYOR, önizleme bildiriyor
 *
 * "Sonuçta" = işletmenin bugünkü depoları + bu dosyanın onayda açacakları.
 * Yalnız bugünküne bakılsaydı deposuz sayılan satır, yazım anında dosyanın
 * açtığı depolar yüzünden işletmeyi depolu bulurdu: mal kabulü o depoya düşer,
 * sayım reddedilirdi.
 * ============================================================================
 */

/** Depo adı üst sınırı; veritabanında `depots_name_ck` aynısını zorluyor. */
export const DEPOT_NAME_MAX = 100

function hasControlChar(text: string): boolean {
  for (const ch of text) {
    const code = ch.charCodeAt(0)
    if (code < 32 || (code >= 127 && code <= 159)) return true
  }
  return false
}

/** Hücredeki depo adı: kırpılmış, iç boşlukları teklenmiş. Boşsa ''. */
export function depotNameOf(cell: string | undefined): string {
  return (cell ?? '').trim().replace(/\s+/g, ' ')
}

/** Depo adının satır hatası; geçerliyse `undefined`. */
export function depotNameIssue(name: string): string | undefined {
  if (name.length > DEPOT_NAME_MAX) return `Depo adı en fazla ${DEPOT_NAME_MAX} karakter olabilir`
  if (hasControlChar(name)) return 'Depo adında görünmeyen (kontrol) karakter var'
  return undefined
}

export interface DepotKeys {
  /** Dosyadaki depo adı → depo anahtarı (veritabanı ifadesiyle). */
  keyOf: Map<string, string>
  /**
   * Kiracının mevcut depoları, anahtarla. ARŞİVLİLER DAHİL (T226): dışarıda
   * kalsalardı dosyadaki ad "yeni depo" sayılır, onayda tekil indekse çarpar ve
   * satır arşivli depoya bağlanırdı. Arşivli depo satır hatası olarak bildiriliyor.
   */
  byKey: Map<string, { id: string; name: string; archived: boolean }>
}

/** Dosyadaki Ambar arşivli bir depoysa satırın hatası (Mal Kabul ve Envanteri Güncelle ortak). */
export function archivedDepotMessage(name: string): string {
  return `"${name}" deposu arşivde; bu satırın stoğu yazılamaz. Depoyu Depolar sayfasından yeniden etkinleştirin ya da dosyada başka bir depo yazın.`
}

/**
 * Depo anahtarı VERİTABANINDA hesaplanıyor: `depots.name_key`'in aynı ifadesi.
 * JS'te ikinci bir kopyası bir gün ayrışır ve "Merkez Depo" ikinci bir depo açardı.
 */
export async function depotKeys(tx: Tx, tenantId: string, names: readonly string[]): Promise<DepotKeys> {
  const keyed =
    names.length === 0
      ? []
      : [
          // `\\s`: şablon dizgesinde tek ters bölü düşer ve SQL'e 's+' gider;
          // "Deposu" "depo u" olur, anahtar `name_key` ile eşleşmezdi.
          ...(await tx.execute<{ name: string; key: string }>(sql`
            SELECT n.name, tr_norm(regexp_replace(btrim(n.name), '\\s+', ' ', 'g')) AS key
              FROM jsonb_array_elements_text(${JSON.stringify(names)}::jsonb) AS n(name)
          `)),
        ]
  const existing = await tx
    .select({ id: depots.id, name: depots.name, key: depots.nameKey, archivedAt: depots.archivedAt })
    .from(depots)
    .where(eq(depots.tenantId, tenantId))
  return {
    keyOf: new Map(keyed.map((d) => [d.name, d.key])),
    byKey: new Map(
      existing.map((d) => [d.key as string, { id: d.id, name: d.name, archived: d.archivedAt !== null }]),
    ),
  }
}

/** Ambar hücresi boş satırın deposu; `newKeys` dosyanın onayda açacağı depolar. */
export type ImplicitRowDepot =
  | { kind: 'none' }
  | { kind: 'single'; key: string; name: string; id?: string }
  | { kind: 'multi' }

export function implicitRowDepot(found: DepotKeys, newDepots: ReadonlyMap<string, string>): ImplicitRowDepot {
  // Yalnız AKTİF depolar sayılıyor: yazma kapısı da öyle sayıyor (`resolveDepot`).
  // Arşivli depo sayılsaydı tek aktif depolu işletme "çok depolu" görünür ve Ambar
  // boş satırların stoğu gereksiz yere atlanırdı.
  const active = [...found.byKey].filter(([, d]) => !d.archived)
  const total = active.length + [...newDepots.keys()].filter((k) => !found.byKey.has(k)).length
  if (total === 0) return { kind: 'none' }
  if (total > 1) return { kind: 'multi' }
  const [key, existing] = active[0] ?? []
  if (key && existing) return { kind: 'single', key, name: existing.name, id: existing.id }
  const [newKey, newName] = [...newDepots][0]!
  return { kind: 'single', key: newKey, name: newName }
}

/**
 * YENİ DEPO ONAYI (B4, KK2). Dosyanın açacağı depo yalnız kullanıcı önizlemede
 * açıkça onayladıysa açılıyor (`createNewDepots`, varsayılan kapalı). Onay
 * yoksa o depoyu Ambar'da yazan satırın TAMAMI atlanıyor: ürün açılmıyor, ürün
 * bilgisi ve fiyatı yazılmıyor, stok hareketi yok. Yalnız stoğu atlamak,
 * kullanıcının "bu depoyu istemiyorum" dediği satırın yarısını uygulamak olurdu.
 *
 * Onay yoksa açılmayacak depolar "sonuçta olacak depolar"a da girmiyor: Ambar
 * boş satırların deposu (`implicitRowDepot`) yalnız var olan depolarla kuruluyor.
 *
 * Plan onaydan sonra da dönüyor: onayın konusu (`names`) ile onayla gerçekten
 * açılacak depolar (`opens`) ayrı. Yalnız açılacak depolar dönseydi, yeni depoya
 * yalnız miktarı boş satırlar atıf yapan dosyada onaylı önizleme planı hiç
 * göstermezdi; ekran onayı plandan okuduğu için fiyat seçeneği değişince onay
 * sessizce düşerdi. Stok yazılmayacak depo ise açılmıyor (`opens`'ta yok).
 */
export interface NewDepotsPlan {
  /** Dosyanın Ambar'da açıkça yazdığı, sistemde olmayan depolar: onay bunlar için isteniyor. */
  names: string[]
  /** Onaylıysa açılacak depolar (stok yazılanlar); onay yoksa boş. */
  opens: string[]
  /** Onay yok diye atlanacak satır sayısı; onaylıysa 0. */
  skippedRows: number
  confirmed: boolean
}

/** Onaylanmamış yeni depoyu yazan satırın hatası (Mal Kabul ve Envanteri Güncelle ortak). */
export function newDepotUnconfirmedMessage(name: string): string {
  return `"${name}" deposu sistemde yok ve yeni depo oluşturulması onaylanmadı; satır işlenmedi.`
}

export const NO_DEPOT_MESSAGE =
  'Depo belirlenemedi: işletmede birden fazla depo var ve Ambar hücresi boş. Bu satırın stoğu değişmez; ürün bilgisi ve fiyatı yine güncellenir.'
