import { BARCODE_KIND_VALUES } from './barcodes'

/**
 * ============================================================================
 * ÜRÜN DEĞİŞİKLİK GEÇMİŞİ SÖZLÜKLERİ (T245, DAT-35). TEK KAYNAK (INV-9).
 *
 * `product_changes` iki tür satır taşıyor:
 *
 *   GÜNCELLEME  bir ürün alanının eski ve yeni değeri (alan başına bir satır)
 *   OLAY        ürünün oluşturulması, barkod eklenmesi ve kaldırılması
 *
 * FİYAT ALANLARI BU LİSTEDE YOK ve olmamalı. Alış ve satış fiyatının geçmişi
 * `product_price_changes`'ta (T224) ve okuması `price:read` ister (INV-10). Bu
 * tablo `product:readHistory` ile okunuyor; fiyat buraya da yazılsaydı aynı
 * bilginin iki sahibi ve iki ayrı yetki kapısı olurdu. Alan CHECK'i bu listeden
 * üretildiği için fiyat satırını veritabanı da reddediyor.
 *
 * Kaynak listesi ayrı tanımlanmadı: fiyat geçmişininkiyle aynı akışlar
 * (`PRODUCT_PRICE_CHANGE_SOURCE_VALUES`, `prices.ts`).
 * ============================================================================
 */
export const PRODUCT_CHANGE_UPDATE_FIELD_VALUES = [
  'SKU',
  'NAME',
  'UNIT',
  'CATEGORY',
  'BRAND',
  'MIN_STOCK',
  'LOCATION',
  'IMAGE',
  'ARCHIVED',
] as const
export type ProductChangeUpdateField = (typeof PRODUCT_CHANGE_UPDATE_FIELD_VALUES)[number]

export const PRODUCT_CHANGE_EVENT_VALUES = ['CREATED', 'BARCODE_ADDED', 'BARCODE_REMOVED'] as const
export type ProductChangeEvent = (typeof PRODUCT_CHANGE_EVENT_VALUES)[number]

/** Ekrandaki satır sırası da bu: önce olaylar, sonra form alanlarının sırası. */
export const PRODUCT_CHANGE_FIELD_VALUES = [
  ...PRODUCT_CHANGE_EVENT_VALUES,
  ...PRODUCT_CHANGE_UPDATE_FIELD_VALUES,
] as const
export type ProductChangeField = (typeof PRODUCT_CHANGE_FIELD_VALUES)[number]

export const PRODUCT_CHANGE_FIELD_LABELS: Record<ProductChangeField, string> = {
  CREATED: 'Ürün oluşturuldu',
  BARCODE_ADDED: 'Barkod eklendi',
  BARCODE_REMOVED: 'Barkod kaldırıldı',
  SKU: 'Stok kodu',
  NAME: 'Ürün adı',
  UNIT: 'Birim',
  CATEGORY: 'Kategori',
  BRAND: 'Marka',
  MIN_STOCK: 'Kritik eşik',
  LOCATION: 'Konum',
  IMAGE: 'Görsel',
  ARCHIVED: 'Arşiv durumu',
}

/**
 * GÖRSEL: adres geçmişe YAZILMIYOR (kullanıcı kararı K4). Adres üçüncü taraf
 * bir sunucuyu, bazen imzalı bir bağlantıyı gösterir; geçmiş tablosu ise
 * değiştirilemez ve silinemez. Satır yalnız ne olduğunu söylüyor.
 */
export const PRODUCT_IMAGE_CHANGE_VALUES = ['ADDED', 'CHANGED', 'REMOVED'] as const
export type ProductImageChange = (typeof PRODUCT_IMAGE_CHANGE_VALUES)[number]

export const PRODUCT_IMAGE_CHANGE_LABELS: Record<ProductImageChange, string> = {
  ADDED: 'Görsel eklendi',
  CHANGED: 'Görsel değiştirildi',
  REMOVED: 'Görsel kaldırıldı',
}

export const PRODUCT_ARCHIVE_STATE_VALUES = ['ACTIVE', 'ARCHIVED'] as const
export type ProductArchiveState = (typeof PRODUCT_ARCHIVE_STATE_VALUES)[number]

export const PRODUCT_ARCHIVE_STATE_LABELS: Record<ProductArchiveState, string> = {
  ACTIVE: 'Aktif',
  ARCHIVED: 'Arşivli',
}

const quoted = (values: readonly string[]): string => values.map((v) => `'${v}'`).join(', ')

export function productChangeFieldCheckConstraint(column = 'field'): string {
  return `${column} IN (${quoted(PRODUCT_CHANGE_FIELD_VALUES)})`
}

/**
 * SATIRIN BİÇİMİ, alana göre. Uygulama bu biçimi zaten üretiyor; kural burada da
 * duruyor ki satırı kim yazarsa yazsın (seed, elle SQL) geçmiş okunabilir kalsın:
 * tablo append-only olduğu için bozuk bir satır sonradan düzeltilemez.
 *
 *   CREATED          değer taşımaz
 *   BARCODE_ADDED    yeni değer = barkod
 *   BARCODE_REMOVED  eski değer = barkod
 *   IMAGE            yalnız ne olduğu (adres yok)
 *   ARCHIVED         iki durum, birbirinden farklı
 *   LOCATION         değer = konumun o andaki yazımı ("kod — ad"), `*_ref` = konum kimliği.
 *                    "Değişti mi" sorusunun cevabı KİMLİK: aynı adlı iki ayrı
 *                    konum arasındaki geçiş gerçek bir değişiklik ve metin
 *                    karşılaştırması onu kaybederdi.
 *   diğerleri        eski ve yeni değer FARKLI (değişmeyen alan satır üretmez)
 */
export function productChangeShapeCheckConstraint(): string {
  const archive = quoted(PRODUCT_ARCHIVE_STATE_VALUES)
  return [
    'CASE field',
    "WHEN 'CREATED' THEN old_value IS NULL AND new_value IS NULL",
    "WHEN 'BARCODE_ADDED' THEN old_value IS NULL AND new_value IS NOT NULL",
    "WHEN 'BARCODE_REMOVED' THEN old_value IS NOT NULL AND new_value IS NULL",
    `WHEN 'IMAGE' THEN old_value IS NULL AND new_value IN (${quoted(PRODUCT_IMAGE_CHANGE_VALUES)})`,
    `WHEN 'ARCHIVED' THEN old_value IN (${archive}) AND new_value IN (${archive}) AND old_value <> new_value`,
    "WHEN 'LOCATION' THEN (old_ref IS NULL) = (old_value IS NULL) AND (new_ref IS NULL) = (new_value IS NULL) AND old_ref IS DISTINCT FROM new_ref",
    'ELSE old_value IS DISTINCT FROM new_value',
    'END',
  ].join(' ')
}

/** Kimlik sütunları yalnız konum satırında dolu. */
export function productChangeRefCheckConstraint(): string {
  return "field = 'LOCATION' OR (old_ref IS NULL AND new_ref IS NULL)"
}

/** Barkod türü yalnız barkod olaylarında ve orada ZORUNLU. */
export function productChangeBarcodeKindCheckConstraint(): string {
  return `(field IN ('BARCODE_ADDED', 'BARCODE_REMOVED')) = (barcode_kind IS NOT NULL) AND (barcode_kind IS NULL OR barcode_kind IN (${quoted(BARCODE_KIND_VALUES)}))`
}
