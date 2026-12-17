import type { Tx } from '@stok/db'
import { sql } from 'drizzle-orm'

/**
 * ============================================================================
 * BELİRSİZ STOK KODU (Envanteri Güncelle T218; Mal Kabul B2)
 *
 * İki aktarım ürünü yalnız TAM kod eşitliğiyle buluyor. Tam eşleşmeyen kod,
 * büyük/küçük harf ve baştaki sıfırlar dışında mevcut bir kodla ya da dosyadaki
 * başka bir kodla aynıysa ("00123" / "123", "abc-1" / "ABC-1") aynı malzeme
 * olabilir de olmayabilir de. Otomatik eşleştirmek yanlış ürünün stoğunu
 * değiştirir; yeni ürün açmak aynı malzemenin ikinci kaydını üretir. İkisi de
 * sessiz hata: satır reddediliyor, kullanıcı kodu düzeltiyor.
 *
 * Tek kopya: kural iki aktarımda ayrı yazılsaydı aynı dosya birinde geçip
 * ötekinde reddedilirdi. Gevşek anahtar veritabanındaki `tr_norm` ile
 * (Türkçe büyük/küçük harf), mevcut kodlarla aynı ifade.
 * ============================================================================
 */

/** Belirsiz eşleşme iletisinin başı: envanter önizlemesi satırı bununla işaretliyor. */
export const AMBIGUOUS_SKU_PREFIX = 'Belirsiz eşleşme'

/**
 * Tam eşleşmeyen dosya kodları → satır hatası iletisi. Belirsiz olmayan kod
 * haritada yok. Tek sorgu: 20.000 satırda satır başına sorgu önizlemeyi
 * dakikalara çıkarırdı.
 */
export async function ambiguousSkus(tx: Tx, tenantId: string, unmatched: readonly string[]): Promise<Map<string, string>> {
  const result = new Map<string, string>()
  if (unmatched.length === 0) return result
  const rows = await tx.execute<{ file_sku: string; loose: string; product_sku: string | null }>(sql`
    SELECT f.sku AS file_sku, ltrim(tr_norm(f.sku), '0') AS loose, p.sku AS product_sku
      FROM jsonb_array_elements_text(${JSON.stringify(unmatched)}::jsonb) AS f(sku)
      LEFT JOIN products p
        ON p.tenant_id = ${tenantId}::uuid
       AND ltrim(tr_norm(p.sku), '0') = ltrim(tr_norm(f.sku), '0')
  `)

  const looseProducts = new Map<string, string[]>()
  const looseKeyOf = new Map<string, string>()
  for (const r of rows) {
    looseKeyOf.set(r.file_sku, r.loose)
    if (r.product_sku !== null) looseProducts.set(r.file_sku, [...(looseProducts.get(r.file_sku) ?? []), r.product_sku])
  }
  // Gevşek anahtarlar dosya içinde de çakışabilir.
  const looseGroups = new Map<string, Set<string>>()
  for (const [sku, key] of looseKeyOf) looseGroups.set(key, (looseGroups.get(key) ?? new Set()).add(sku))

  for (const sku of unmatched) {
    const existing = looseProducts.get(sku)
    const siblings = [...(looseGroups.get(looseKeyOf.get(sku) ?? '') ?? [])].filter((s) => s !== sku)
    if (existing?.length) {
      result.set(sku, `${AMBIGUOUS_SKU_PREFIX}: sistemde "${existing[0]}" kodlu ürün var; kod tam aynı değil. Kodu düzeltin.`)
    } else if (siblings.length > 0) {
      result.set(sku, `${AMBIGUOUS_SKU_PREFIX}: dosyada "${siblings[0]}" kodu da var; aynı ürün mü anlaşılmıyor. Kodu düzeltin.`)
    }
  }
  return result
}
