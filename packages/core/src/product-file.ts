import { AppError, type BarcodeKind, type Unit } from '@stok/shared'
import {
  type ColumnAssignment,
  type FileInspection,
  type MappingReview,
  type MappingSpec,
  assignmentsOf,
  headerLabel,
  headerRowOf,
  inspectMatrix,
  parseMappedRows,
  reviewMapping,
} from './column-mapping'
import { HEADER_SCAN_ROWS, findHeaderRow, headerKey, normalizeHeader, readSheet, shortHeaderNames } from './sheet'

export type {
  ColumnAssignment,
  FileColumn,
  FileInspection,
  MappingConsent,
  MappingIssue,
  MappingReview,
} from './column-mapping'

/**
 * ============================================================================
 * ÜRÜN AKTARIM DOSYASI → HAM SATIRLAR (T23, T171)
 *
 * TARAYICIDA ÇALIŞIYOR (T171, T1-A): dosya kullanıcının sekmesinde okunuyor ve
 * sunucuya yalnız eşlenen hücreler gidiyor. 100 MB'lık bir dosyayı sunucuya
 * taşımak hem barındırmanın istek sınırını aşardı hem de sunucu belleğini dosya
 * boyutuna bağlardı. Sunucu bu satırlara GÜVENMİYOR: her satır `previewImport`'ta
 * yeniden doğrulanıyor, satır ve hücre sınırları sunucuda da denetleniyor. Bu
 * bugünkü güven modeliyle aynı: önizleme ile onay arasında dosya zaten
 * istemcide duruyordu (`dosyaJson`).
 *
 * Veritabanına ve Node'a bağımlı hiçbir şey import edilmiyor; edilseydi tarayıcı
 * paketi veritabanı istemcisini de taşırdı. Paket girişi `@stok/core/product-file`.
 * ============================================================================
 */

/**
 * Bir aktarımda en fazla veri satırı (T171). Ürün gereksinimi; büyük
 * işletmelerin katalogları için. Sunucu da aynı sınırı uyguluyor.
 */
export const IMPORT_ROW_LIMIT = 20_000

/**
 * Dosya boyutu üst sınırı (T171, K2). Ürün görselleri gömülü xlsx'ler büyük
 * olabiliyor; görseller okunmadığı için (`sheet.ts`) boyutun asıl yükü bellek
 * değil. Dosya sunucuya hiç gitmiyor; sınır kullanıcının sekmesini koruyor.
 */
export const IMPORT_FILE_BYTES_LIMIT = 100 * 1024 * 1024

/**
 * Okunan hücre başına en fazla karakter. Ürün alanlarının en uzunu görsel adresi
 * (500); daha uzun hücre şemada zaten reddediliyor. Hücre bu sınırın bir fazlasına
 * kısaltılıyor: hata yine görünür ("en fazla 500 karakter"), ama 20.000 satırın
 * bellekte ve geçici kayıtta tutacağı veri sınırlı kalıyor.
 */
export const IMPORT_CELL_LIMIT = 1_000

export interface ParsedRow {
  sku: string
  name: string
  unit?: Unit
  category?: string | null
  brand?: string | null
  imageUrl?: string | null
  purchasePrice?: number | null
  salePrice?: number | null
  minStock?: number
  barcode?: string
  barcodeKind?: BarcodeKind
  qtyMultiplier?: number
  /**
   * Mal kabulü (PRD-26): mevcut stoğa EKLENECEK miktar, ürünün biriminde. Boş ya
   * da 0: stok değişmiyor. Açılış stoğu (devir, T128) yerine geldi; devir artık
   * dosyadan okunmuyor.
   */
  receiptQty?: number
  /** Mal kabulünün deposu, dosyadaki adıyla (PRD-26 ortak depo kuralı, `depot-keys.ts`). */
  depot?: string
}

export type ImportField = keyof ParsedRow

/**
 * Başlık eşlemesi. Anahtarlar `tr_norm` mantığıyla sadeleştirilmiş hâlleri:
 * "Stok Kodu", "STOK KODU", "stok kodu" ve "Stok  Kodu" hepsi eşleşiyor.
 *
 * Neden esnek: dosya muhasebeden geliyor ve başlığın büyük harfli mi,
 * boşluklu mu olduğunu kullanıcı bilmiyor. Katı eşleşme, kullanıcıyı
 * "sütun bulunamadı" hatasıyla baş başa bırakır ve o hatanın sebebi
 * ekranda görünmez.
 *
 * `exportFileName`'in ürettiği stok raporunun başlıkları da burada:
 * kullanıcı raporu indirip düzeltip geri yükleyebilmeli.
 */
const COLUMN_ALIASES: Record<ImportField, string[]> = {
  // "Malzeme Kodu": ERP çıktısının adı; envanter dosyası (`inventory-file.ts`)
  // aynısını tanıyor ve kod eşitliği PRD-19'da.
  sku: ['stok kodu', 'stokkodu', 'kod', 'sku', 'urun kodu', 'malzeme kodu'],
  // "Malzeme Açıklaması" BİLEREK yok (T279, MK-008): bazı dosyalarda ad değil
  // açıklama taşıyor ve ada yazılınca ürün adlarını sessizce değiştiriyordu.
  // Adı o sütunda olan eski dosyada kullanıcı sütunu elle Ürün Adı'na eşliyor.
  name: ['urun adi', 'urun ismi', 'malzeme ismi', 'malzeme adi', 'ad', 'urun', 'isim', 'name'],
  unit: ['birim', 'unit'],
  category: ['kategori', 'category'],
  brand: ['marka', 'brand'],
  imageUrl: ['gorsel', 'gorsel url', 'gorsel adresi', 'resim', 'resim url', 'foto', 'fotograf', 'image', 'image url'],
  purchasePrice: ['alis fiyati', 'alis', 'alis fiyat'],
  salePrice: ['satis fiyati', 'satis', 'satis fiyat'],
  minStock: ['kritik seviye', 'kritik stok', 'min stok', 'minimum stok', 'kritik esik'],
  barcode: ['barkod', 'barcode'],
  barcodeKind: ['barkod turu', 'barkod tipi', 'tur'],
  qtyMultiplier: ['koli ici adet', 'carpan', 'koli adedi', 'koli ici'],
  // YALNIZ AÇIK ADLAR (PRD-26; T128'in gerekçesi). "Miktar", "Stok", "Adet"
  // bilerek yok: stok raporunun mevcut stok sütununun adı "Miktar" ve raporu
  // düzenleyip geri yükleyen kullanıcının o sütunu gelen miktar sayılsaydı,
  // elde zaten kayıtlı olan stok ikinci kez girerdi. Kullanıcı bu sütunu yalnız
  // bilerek seçerek okutabiliyor (`receiptQtyHeader`).
  receiptQty: ['gelen miktar', 'kabul miktari', 'giris miktari'],
  // Envanter dosyasıyla aynı adlar (`inventory-file.ts`): iki işlem aynı depo kuralını kullanıyor.
  depot: ['ambar', 'ambar adi', 'depo', 'depo adi'],
}

/** Dosyada tanınabilen alanlar. Sunucu, istemcinin gönderdiği sütunları bununla denetliyor. */
export const IMPORT_FIELDS = Object.keys(COLUMN_ALIASES) as ImportField[]

/** Sütun başlığını kullanıcıya gösterilecek hâle çevirir. */
export const COLUMN_LABELS: Record<ImportField, string> = {
  sku: 'Stok Kodu',
  name: 'Ürün Adı',
  unit: 'Birim',
  category: 'Kategori',
  brand: 'Marka',
  imageUrl: 'Görsel URL',
  purchasePrice: 'Alış Fiyatı',
  salePrice: 'Satış Fiyatı',
  minStock: 'Kritik Seviye',
  barcode: 'Barkod',
  barcodeKind: 'Barkod Türü',
  qtyMultiplier: 'Koli İçi Adet',
  receiptQty: 'Gelen Miktar',
  depot: 'Ambar (Depo)',
}

/** Eski açılış stoğu sütun adları; önizleme bunlar için ayrı yönlendirme yazıyor. */
export const OPENING_HEADERS = [
  'acilis stogu',
  'acilis stok',
  'acilis miktari',
  'devir',
  'devir miktari',
  'devir stogu',
]

/**
 * Gelen miktar SANILABİLECEK ama okunmayan başlıklar. Sessizce yok sayılmıyor:
 * önizleme "bu sütun okunmadı" diyor. Demeseydi kullanıcı stoğun girdiğini
 * sanırdı.
 */
const AMBIGUOUS_QTY_HEADERS = [
  'miktar',
  'stok',
  'adet',
  'mevcut stok',
  'stok miktari',
  'eldeki stok',
  'qty',
  'quantity',
  // ERP envanter çıktısı artık ürün aktarımında da okunuyor (Malzeme Kodu eş
  // adı): miktar sütunu uyarısız kalsaydı kullanıcı stoğun girdiğini sanırdı.
  'envanter miktari',
  // Eski açılış stoğu (devir) sütunları (PRD-26, K1): devir dosyadan artık
  // yazılmıyor. Sessizce atlansaydı eski şablonu kullanan stoğun girdiğini sanırdı.
  ...OPENING_HEADERS,
]

/** Başlık satırından sütun indekslerini çıkarır; `strict`: 1. satırın altı, kısa adlar yok. */
function mapColumns(headers: string[], strict: boolean): Partial<Record<ImportField, number>> {
  const found: Partial<Record<ImportField, number>> = {}
  headers.forEach((header, index) => {
    const norm = headerKey(header, strict)
    for (const [field, aliases] of Object.entries(COLUMN_ALIASES) as [ImportField, string[]][]) {
      if (found[field] === undefined && aliases.includes(norm)) found[field] = index
    }
  })
  return found
}

export interface RawRow {
  /** Dosyadaki satır numarası (1 tabanlı). Kullanıcı bunu arıyor. */
  rowNumber: number
  cells: Record<ImportField, string>
}

export interface ParsedFile {
  rows: RawRow[]
  /**
   * Başlığın dosyadaki satır numarası; 1'den büyükse üstteki satırlar okunmadı.
   * Yalnız dosya okuyucusu dolduruyor: sunucunun aktarım kaydından kurduğu
   * dosyada (`import-runs.ts`) yok ve önizleme kararları ona bakmıyor.
   */
  headerRowNumber?: number
  /** Dosyada bulunan sütunlar. Ekranda "şunları gördüm" diye gösteriliyor. */
  columns: ImportField[]
  /** Gelen miktar sanılabilecek ama okunmayan başlıklar (dosyadaki yazımıyla). */
  ignoredQtyColumns?: string[]
  /**
   * Kullanıcının bilerek Gelen Miktar olarak seçtiği başlık (PRD-26); yoksa boş.
   * Aktarım kaydına not olarak yazılıyor: raporda hangi sütunun eklendiği belli.
   */
  receiptQtyHeader?: string
  /**
   * Hiçbir alana eşlenmeyen başlıklar, dosyadaki yazımıyla (T247). Yalnız
   * BAŞLIK gidiyor, hücre değeri değil (envanter dosyasındaki gibi).
   * `ignoredQtyColumns` bunlara dahil değil: o sütunların kendi uyarısı var.
   */
  unreadColumns?: string[]
  /** Daha önceki bir sütunla aynı alana eşlenen, bu yüzden okunmayan başlıklar (T247). */
  duplicateColumns?: string[]
}

/** Önizlemeye gidecek başlık listelerinin sınırı; aktarım kaydı şeması da bunu bekliyor. */
export const IMPORT_HEADER_LIST_LIMIT = 50
export const IMPORT_HEADER_TEXT_LIMIT = 200

/**
 * Okunmayan başlıklar (T247). Eskiden eş ad listesinde olmayan sütun SESSİZCE
 * atlanıyordu: "Birim Fiyat" ya da "Ortalama Değer" adlı fiyat sütunu olan ERP
 * dosyası ürünleri fiyatsız açıyor, kullanıcı fiyatın aktarıldığını sanıyordu.
 * Aynı alana eşlenen ikinci başlık da (iki "Barkod") ilk sütun kazandığı için
 * okunmuyor; ayrıca listeleniyor ki hangi sütunun alındığı belli olsun.
 */
function unmappedHeaders(
  headers: string[],
  strict: boolean,
  columns: Partial<Record<ImportField, number>>,
  ignoredQty: string[],
): { unread: string[]; duplicate: string[] } {
  const used = new Set(Object.values(columns))
  const unread: string[] = []
  const duplicate: string[] = []
  headers.forEach((header, index) => {
    const text = header.trim()
    if (text === '' || used.has(index) || ignoredQty.includes(text)) return
    const key = headerKey(header, strict)
    const field = (Object.entries(COLUMN_ALIASES) as [ImportField, string[]][]).find(([, aliases]) =>
      aliases.includes(key),
    )?.[0]
    // "Tekrar" yalnız alanı BAŞKA bir sütun doldurduysa (T229): kullanıcı tanınan
    // bir sütunu aktarım dışında bıraktıysa "aynı bilgi önceki sütunda var" demek yalan olurdu.
    ;(field && columns[field] !== undefined ? duplicate : unread).push(text.slice(0, IMPORT_HEADER_TEXT_LIMIT))
  })
  return {
    unread: unread.slice(0, IMPORT_HEADER_LIST_LIMIT),
    duplicate: duplicate.slice(0, IMPORT_HEADER_LIST_LIMIT),
  }
}

export interface ProductFileOptions {
  rowLimit?: number
}

/**
 * Mal Kabul'de eşleştirilmeden devam edilemeyen alan: yalnız Stok Kodu (T278,
 * MK-007). Mevcut ürün koduyla bulunuyor; adı olmayan dosya (ör. yalnız kod ve
 * gelen miktar) eskiden bütünüyle reddediliyordu. Ad YENİ ürün satırında
 * gerekiyor; o kural satır bazında (`import.ts`).
 */
export const PRODUCT_REQUIRED_FIELDS: readonly ImportField[] = ['sku']

/**
 * Mal Kabul'ün eşleştirme kuralları (T229). Gelen Miktar'a ELLE eşleme açık onay
 * istiyor (PRD-26: "Miktar", "Stok", "Adet" yalnız bilerek). Açılış ve devir
 * başlıkları onayla da eşlenemiyor: eski kurulum dosyasının yeniden yüklenmesi
 * stoğu ikilerdi.
 */
const PRODUCT_MAPPING: MappingSpec<ImportField> = {
  fields: IMPORT_FIELDS,
  aliases: COLUMN_ALIASES,
  required: PRODUCT_REQUIRED_FIELDS,
  suggest: mapColumns,
  qtyField: 'receiptQty',
  priceFields: ['purchasePrice', 'salePrice'],
  forbiddenQtyHeaders: OPENING_HEADERS,
}

/** Kullanıcının (ya da otomatik tanımanın) seçtiği başlık satırı ve sütun eşleştirmesi. */
export interface ProductMapping {
  headerRowNumber: number
  assignments: readonly ColumnAssignment<ImportField>[]
  consents?: readonly string[]
}

/**
 * Dosyayı hücre metinleri matrisine çevirir; başlık yorumlamaz. Eşleştirme ekranı
 * matrisi bir kez okuyup başlık satırı ve eşleştirme değiştikçe yeniden kullanıyor:
 * her değişiklikte dosyayı baştan açmak büyük dosyada saniyeler sürerdi.
 */
export async function readImportMatrix(data: Uint8Array, fileName: string): Promise<string[][]> {
  if (data.byteLength > IMPORT_FILE_BYTES_LIMIT) {
    throw new AppError('IMPORT_FILE_TOO_LARGE', 'file exceeds byte limit', {
      limitMb: IMPORT_FILE_BYTES_LIMIT / (1024 * 1024),
    })
  }
  return readSheet(data, fileName)
}

function findProductHeader(matrix: string[][]) {
  // Tek zorunlu sütun varken kodsuz her satır "1 eksik"le eşitlenir ve ilk satır
  // (rapor başlığı) en yakın başlık sayılırdı; envanterle aynı skor: eşitlikte
  // tanınan sütunu çok olan satır kazanıyor, eksik varken skor hep > 0.
  return findHeaderRow(matrix, (row, strict) => {
    const found = mapColumns(row, strict)
    const missing = PRODUCT_REQUIRED_FIELDS.filter((f) => found[f] === undefined).length
    return missing === 0 ? 0 : missing * 1000 - Object.keys(found).length
  })
}

/**
 * Eşleştirme ekranının verisi. Otomatik algılama başarısızsa HATA DEĞİL: zorunlu
 * sütunlara en yakın satır başlık önerilir ve kullanıcı elle eşleştirir. Yalnız
 * taranan satırların hepsi boşsa eşleştirilecek bir şey yok.
 */
export function inspectProductMatrix(matrix: string[][], headerRowNumber?: number): FileInspection<ImportField> {
  const header = findProductHeader(matrix)
  if (!header.row) {
    throw new AppError('IMPORT_NO_HEADER', 'file has no header row', { scanned: HEADER_SCAN_ROWS })
  }
  const auto = (header.index ?? header.closestIndex ?? 0) + 1
  return inspectMatrix(PRODUCT_MAPPING, matrix, headerRowNumber ?? auto, header.index !== undefined)
}

/** Ekranın "Devam"ı kapatmak için kullandığı denetim; ayrıştırıcı aynısını uyguluyor. */
export function reviewProductMapping(
  columns: readonly { index: number; header: string }[],
  assignments: readonly ColumnAssignment<ImportField>[],
): MappingReview<ImportField> {
  return reviewMapping(PRODUCT_MAPPING, headerRowOf(columns), assignments)
}

/** Açık eşleştirmeyle ham satırlar. Otomatik yol da (`parseProductFile`) buradan geçiyor. */
export function parseProductMatrix(
  matrix: string[][],
  mapping: ProductMapping,
  options: ProductFileOptions = {},
): ParsedFile {
  const mapped = parseMappedRows(PRODUCT_MAPPING, matrix, {
    ...mapping,
    rowLimit: options.rowLimit ?? IMPORT_ROW_LIMIT,
    cellLimit: IMPORT_CELL_LIMIT,
  })
  const { headerRow } = mapped
  const columns = Object.fromEntries(mapped.indexOf) as Partial<Record<ImportField, number>>
  const used = new Set(mapped.indexOf.values())

  // Gelen Miktar tanınan adıyla gelmediyse kullanıcının seçimidir: kayda not düşülüyor,
  // raporda hangi sütunun stoğa eklendiği belli olsun.
  const receiptIndex = columns.receiptQty
  const chosen =
    receiptIndex !== undefined && !COLUMN_ALIASES.receiptQty.includes(normalizeHeader(headerRow[receiptIndex] ?? ''))
      ? headerLabel(headerRow, receiptIndex)
      : undefined

  const ignoredQtyColumns = headerRow
    .map((h, index) => (used.has(index) ? '' : h.trim()))
    .filter((h) => AMBIGUOUS_QTY_HEADERS.includes(normalizeHeader(h)))
  const { unread, duplicate } = unmappedHeaders(headerRow, mapping.headerRowNumber > 1, columns, ignoredQtyColumns)

  return {
    rows: mapped.rows,
    headerRowNumber: mapping.headerRowNumber,
    columns: mapped.columns,
    ignoredQtyColumns,
    ...(chosen ? { receiptQtyHeader: chosen } : {}),
    unreadColumns: unread,
    duplicateColumns: duplicate,
  }
}

/**
 * `.xlsx` veya `.csv` dosyasını ham satırlara çevirir.
 *
 * CSV'yi de kabul ediyoruz çünkü kullanıcının elindeki dosya çoğu zaman
 * eski bir programdan CSV olarak çıkıyor. ÜRETİRKEN CSV kullanmıyoruz
 * (G2: kodlama tuzağı), ama OKURKEN reddetmek kullanıcıyı dönüştürmeye
 * zorlamak olurdu — ve okurken kodlama sorunu yok: baytları biz
 * yorumluyoruz, Excel değil.
 */
export async function parseProductFile(
  data: Uint8Array,
  fileName: string,
  options: ProductFileOptions = {},
): Promise<ParsedFile> {
  const matrix = await readImportMatrix(data, fileName)
  const header = findProductHeader(matrix)
  if (!header.row) {
    throw new AppError('IMPORT_NO_HEADER', 'file has no header row', { scanned: HEADER_SCAN_ROWS })
  }
  if (header.index === undefined) {
    // Stok kodu olmadan hiçbir satır anlamlandırılamaz; satır bazlı hata
    // vermek 800 kere aynı şeyi yazmak olurdu.
    const shortNames = header.closestIndex ? shortHeaderNames(header.row) : undefined
    throw new AppError('IMPORT_MISSING_COLUMN', 'sku column is required', {
      found: header.row.join(', '),
      scanned: HEADER_SCAN_ROWS,
      ...(shortNames ? { shortNames } : {}),
    })
  }

  // Otomatik tanıma, açık eşleştirmenin özel hâli: iki yol ayrı kod olsaydı
  // "eşleştirmeyi değiştirmeden Devam" bugünkü sonuçtan sapabilirdi (T229).
  return parseProductMatrix(
    matrix,
    { headerRowNumber: header.index + 1, assignments: assignmentsOf(mapColumns(header.row, header.index > 0)) },
    options,
  )
}
