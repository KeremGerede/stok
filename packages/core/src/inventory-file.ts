import { AppError } from '@stok/shared'
import {
  type ColumnAssignment,
  type FileInspection,
  type MappingReview,
  type MappingSpec,
  assignmentsOf,
  headerRowOf,
  inspectMatrix,
  parseMappedRows,
  reviewMapping,
} from './column-mapping'
import { IMPORT_CELL_LIMIT, IMPORT_ROW_LIMIT, readImportMatrix } from './product-file'
import { HEADER_SCAN_ROWS, findHeaderRow, headerKey } from './sheet'

/**
 * ============================================================================
 * ENVANTER DOSYASI → HAM SATIRLAR (T218, PRD-18)
 *
 * Gerçek işletme dosyası bir ERP envanter raporu: Malzeme Türü, Malzeme Kodu,
 * Malzeme Açıklaması, Ambar, Envanter Miktarı, Birim, Ortalama Değer, Envanter
 * Tutarı, Envanter Tutarı (RD). Envanteri Güncelle (PRD-26) ayrıca ürün
 * alanlarını ve açık adlı Alış/Satış Fiyatı sütunlarını okuyor.
 *
 * ORTALAMA DEĞER VE TUTAR SÜTUNLARI SUNUCUYA GİTMİYOR. "Ortalama Değer" ortalama
 * birim maliyet, alış fiyatı değil (PRC-12); okunup taşınsaydı bir gün yanlış
 * alana yazılabilirdi. Okunmayan sütunların yalnız BAŞLIKLARI ekranda
 * gösterilmek için gidiyor, değerleri değil.
 *
 * Ürün aktarımındaki gibi TARAYICIDA çalışıyor (`product-file.ts`): veritabanına
 * ve Node'a bağımlı hiçbir şey import edilmiyor. Sunucu bu satırlara güvenmiyor;
 * her satır önizlemede yeniden doğrulanıyor.
 * ============================================================================
 */

/**
 * Ürün alanlarının adları ürün aktarımıyla AYNI (`product-file.ts`): Envanteri
 * Güncelle ürün ve fiyat adımında ürün aktarımının kurallarını kullanıyor
 * (PRD-26, Dilim 2; `previewImport`).
 */
export type InventoryField =
  | 'sku'
  | 'name'
  | 'depot'
  | 'qty'
  | 'unit'
  | 'category'
  | 'brand'
  | 'imageUrl'
  | 'minStock'
  | 'purchasePrice'
  | 'salePrice'

/**
 * Başlık eşlemesi (`normalizeHeader` hâlleri). Yalnız açık adlar: miktar
 * yalnız "Envanter Miktarı". "Miktar" ya da "Stok" eklenseydi, ürün
 * aktarımının stok raporundaki mevcut stok sütunu envanter sanılabilirdi
 * (DAT-18'in nedeni). Fiyat yalnız "Alış Fiyatı" / "Satış Fiyatı" (PRC-16
 * K2-A): "Ortalama Değer" ve "Envanter Tutarı" fiyat değil, okunmuyor.
 */
const INVENTORY_ALIASES: Record<InventoryField, string[]> = {
  sku: ['malzeme kodu', 'stok kodu', 'urun kodu'],
  // "Malzeme Açıklaması" otomatik okunmuyor (T279): `product-file.ts`'teki gerekçe.
  name: ['urun adi', 'urun ismi', 'malzeme ismi', 'malzeme adi'],
  depot: ['ambar', 'ambar adi', 'depo', 'depo adi'],
  qty: ['envanter miktari'],
  unit: ['birim'],
  category: ['kategori'],
  brand: ['marka'],
  imageUrl: ['gorsel', 'gorsel url', 'gorsel adresi', 'resim url'],
  minStock: ['kritik seviye', 'kritik stok', 'min stok', 'minimum stok'],
  purchasePrice: ['alis fiyati'],
  salePrice: ['satis fiyati'],
}

export const INVENTORY_FIELDS = Object.keys(INVENTORY_ALIASES) as InventoryField[]

/** Ürünün alanları (stok ve depo dışında): ürün adımında okunuyor. */
export const INVENTORY_PRODUCT_FIELDS: readonly InventoryField[] = [
  'name',
  'unit',
  'category',
  'brand',
  'imageUrl',
  'minStock',
  'purchasePrice',
  'salePrice',
]

/**
 * Her satırda gereken sütun: yalnız Malzeme Kodu (PRD-26). Envanter Miktarı ve
 * Ambar isteğe bağlı: stok sütunu olmayan dosya ürün bilgisini ve fiyatı
 * güncelliyor; Ambar yoksa satırın deposu ortak kuraldan (`depot-keys.ts`). Ad ve
 * birim yalnız YENİ ürün satırında gerekiyor; o kural satır bazında.
 */
export const INVENTORY_REQUIRED_FIELDS: readonly InventoryField[] = ['sku']

/** Kullanıcının dosyada arayacağı sütun adları. */
export const INVENTORY_COLUMN_LABELS: Record<InventoryField, string> = {
  sku: 'Malzeme Kodu',
  name: 'Ürün Adı',
  depot: 'Ambar (Depo)',
  qty: 'Envanter Miktarı',
  unit: 'Birim',
  category: 'Kategori',
  brand: 'Marka',
  imageUrl: 'Görsel URL',
  minStock: 'Kritik Seviye',
  purchasePrice: 'Alış Fiyatı',
  salePrice: 'Satış Fiyatı',
}

/** Okunmayan başlık listesinin sınırları; sunucu da aynılarını uyguluyor. */
export const INVENTORY_UNREAD_COLUMNS_LIMIT = 50
export const INVENTORY_HEADER_LIMIT = 200

export interface RawInventoryRow {
  /** Dosyadaki satır numarası (1 tabanlı). */
  rowNumber: number
  cells: Partial<Record<InventoryField, string>>
}

export interface ParsedInventoryFile {
  rows: RawInventoryRow[]
  /** Başlığın dosyadaki satır numarası; 1'den büyükse üstteki satırlar okunmadı. */
  headerRowNumber: number
  /** Dosyada bulunan alanlar. */
  columns: InventoryField[]
  /** Okunmayan sütunların başlıkları (dosyadaki yazımıyla). Değerleri gönderilmiyor. */
  unreadColumns: string[]
}

/**
 * Bir satırı başlık olarak okur: tanınan alanların indisleri, tanınmayan başlıklar,
 * eksik zorunlular. `strict`: 1. satırın altı, kısa adlar yok (`headerKey`). Bugünkü
 * envanter eş adlarında kısa ad yok; kural üç okuyucuda aynı kalsın diye burada da.
 */
function mapInventoryColumns(row: string[], strict: boolean) {
  const found: Partial<Record<InventoryField, number>> = {}
  const unread: string[] = []
  row.forEach((header, index) => {
    const norm = headerKey(header, strict)
    const field = INVENTORY_FIELDS.find((f) => INVENTORY_ALIASES[f].includes(norm))
    if (field && found[field] === undefined) found[field] = index
    else if (header.trim() !== '') unread.push(header.trim().slice(0, INVENTORY_HEADER_LIMIT))
  })
  const missing = INVENTORY_REQUIRED_FIELDS.filter((f) => found[f] === undefined)
  return { found, unread, missing }
}

/**
 * Envanteri Güncelle'nin eşleştirme kuralları (T229). Envanter Miktarı'na ELLE
 * eşleme açık onay istiyor: bu alan stoğu dosyadaki sayıya EŞİTLİYOR; yanlış
 * sütun (ör. teslim alınan miktar) eşlenirse deponun stoğu ezilir. Fiyat kuralı
 * Mal Kabul ile aynı (`column-mapping.ts`, PRC-16).
 */
const INVENTORY_MAPPING: MappingSpec<InventoryField> = {
  fields: INVENTORY_FIELDS,
  aliases: INVENTORY_ALIASES,
  required: INVENTORY_REQUIRED_FIELDS,
  suggest: (row, strict) => mapInventoryColumns(row, strict).found,
  qtyField: 'qty',
  priceFields: ['purchasePrice', 'salePrice'],
  forbiddenQtyHeaders: [],
}

export interface InventoryMapping {
  headerRowNumber: number
  assignments: readonly ColumnAssignment<InventoryField>[]
  consents?: readonly string[]
}

function findInventoryHeader(matrix: string[][]) {
  // Tek zorunlu sütun (Malzeme Kodu) varken kodsuz her satır "1 eksik"le eşitleniyor
  // ve ilk satır (rapor başlığı) en yakın başlık sayılıyordu. Eksik sayısı önce gelir;
  // eşitlikte tanınan sütunu çok olan satır kazanır. Skor eksik varken hep > 0 kalır,
  // yani yalnız eksiksiz satır başlık sayılır.
  return findHeaderRow(matrix, (row, strict) => {
    const { missing, found } = mapInventoryColumns(row, strict)
    return missing.length === 0 ? 0 : missing.length * 1000 - Object.keys(found).length
  })
}

/** Eşleştirme ekranının verisi; otomatik algılama başarısızsa en yakın satır önerilir. */
export function inspectInventoryMatrix(
  matrix: string[][],
  headerRowNumber?: number,
): FileInspection<InventoryField> {
  const header = findInventoryHeader(matrix)
  if (!header.row) {
    throw new AppError('IMPORT_NO_HEADER', 'file has no header row', { scanned: HEADER_SCAN_ROWS })
  }
  const auto = (header.index ?? header.closestIndex ?? 0) + 1
  return inspectMatrix(INVENTORY_MAPPING, matrix, headerRowNumber ?? auto, header.index !== undefined)
}

export function reviewInventoryMapping(
  columns: readonly { index: number; header: string }[],
  assignments: readonly ColumnAssignment<InventoryField>[],
): MappingReview<InventoryField> {
  return reviewMapping(INVENTORY_MAPPING, headerRowOf(columns), assignments)
}

/** Açık eşleştirmeyle ham satırlar. Otomatik yol da (`parseInventoryFile`) buradan geçiyor. */
export function parseInventoryMatrix(
  matrix: string[][],
  mapping: InventoryMapping,
  options: { rowLimit?: number } = {},
): ParsedInventoryFile {
  const mapped = parseMappedRows(INVENTORY_MAPPING, matrix, {
    ...mapping,
    rowLimit: options.rowLimit ?? IMPORT_ROW_LIMIT,
    cellLimit: IMPORT_CELL_LIMIT,
  })
  const used = new Set(mapped.indexOf.values())
  const unread = mapped.headerRow
    .map((h, index) => (used.has(index) ? '' : h.trim().slice(0, INVENTORY_HEADER_LIMIT)))
    .filter((h) => h !== '')
  return {
    rows: mapped.rows,
    headerRowNumber: mapping.headerRowNumber,
    columns: mapped.columns,
    unreadColumns: [...new Set(unread)].slice(0, INVENTORY_UNREAD_COLUMNS_LIMIT),
  }
}

/** `.xlsx` ya da `.csv` envanter dosyasını ham satırlara çevirir. */
export async function parseInventoryFile(
  data: Uint8Array,
  fileName: string,
  options: { rowLimit?: number } = {},
): Promise<ParsedInventoryFile> {
  const matrix = await readImportMatrix(data, fileName)
  const header = findInventoryHeader(matrix)
  if (!header.row) {
    throw new AppError('IMPORT_NO_HEADER', 'file has no header row', { scanned: HEADER_SCAN_ROWS })
  }

  // Kod, miktar ve depo olmadan hiçbir satır anlamlandırılamaz; satır bazlı
  // hata vermek binlerce kez aynı cümleyi yazmak olurdu.
  const { found, missing } = mapInventoryColumns(header.row, (header.index ?? 0) > 0)
  if (header.index === undefined) {
    throw new AppError('INVENTORY_MISSING_COLUMN', 'required inventory columns are missing', {
      missing: missing.map((f) => INVENTORY_COLUMN_LABELS[f]).join(', '),
      found: header.row.join(', '),
      scanned: HEADER_SCAN_ROWS,
    })
  }

  return parseInventoryMatrix(
    matrix,
    { headerRowNumber: header.index + 1, assignments: assignmentsOf(found) },
    options,
  )
}
