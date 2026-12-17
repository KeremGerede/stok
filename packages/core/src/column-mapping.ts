import { AppError } from '@stok/shared'
import { HEADER_SCAN_ROWS, normalizeHeader } from './sheet'

/**
 * ============================================================================
 * ELLE SÜTUN EŞLEŞTİRME (T229)
 *
 * Otomatik tanıma yalnız bilinen başlık adlarını okuyor; başlığı farklı yazılmış
 * dosya eskiden hiçbir ekran açılmadan reddediliyordu. Burada kullanıcı her
 * sütunun hangi alana gideceğini kendisi seçebiliyor.
 *
 * TEHLİKELİ EŞLEŞTİRMELERİN KURALI BURADA, EKRANDA DEĞİL. Yanlış sütunun miktara
 * eşlenmesi stoğu ikiler ya da ezer; toplam tutarın birim fiyata eşlenmesi her
 * ürünün fiyatını bozar. Kural yalnız ekranda dursaydı, ekranı değiştiren biri
 * onu fark etmeden kaldırabilirdi; ayrıştırıcı da aynı kuralı uyguluyor ve
 * onaysız eşleştirmeyle satır üretmiyor.
 *
 * Tarayıcıda çalışıyor (`product-file.ts`, `inventory-file.ts` ile aynı sınır):
 * veritabanına ve Node'a bağımlı hiçbir şey import edilmiyor. Sunucu bu
 * eşleştirmeye de güvenmiyor; satırlar önizlemede yeniden doğrulanıyor.
 * ============================================================================
 */

/** Eşleştirme ekranında her sütun için gösterilen dolu hücre örneği sayısı. */
export const MAPPING_SAMPLE_COUNT = 3
/**
 * Örnek aranan veri satırı sayısı. Seyrek bir sütunda üç dolu hücre bulmak için
 * 20.000 satırın hepsini taramak, ekranın açılmasını dosya boyutuna bağlardı.
 */
export const MAPPING_SAMPLE_SCAN_ROWS = 200
/** Örnek hücre ekranda bu uzunlukta kesiliyor: uzun açıklama tabloyu taşırmasın. */
export const MAPPING_SAMPLE_TEXT_LIMIT = 60
/** Ekranda listelenen en fazla sütun. Bundan geniş sayfa ürün dosyası değildir. */
export const MAPPING_COLUMN_LIMIT = 100
const HEADER_TEXT_LIMIT = 200

/** Bir aktarım türünün eşleştirme kuralları. İki türün alanları ve eş adları ayrı. */
export interface MappingSpec<F extends string> {
  fields: readonly F[]
  aliases: Record<F, readonly string[]>
  required: readonly F[]
  /** Otomatik tanımanın KENDİSİ: öneri onunla üretilmezse iki yol ayrışırdı. */
  suggest: (headers: string[], strict: boolean) => Partial<Record<F, number>>
  /** Stoğu değiştiren alan (Gelen Miktar ya da Envanter Miktarı). */
  qtyField: F
  priceFields: readonly F[]
  /** `qtyField`'e hiçbir onayla eşlenemeyen başlıklar (`normalizeHeader` hâliyle). */
  forbiddenQtyHeaders: readonly string[]
}

export interface FileColumn<F extends string> {
  /** Sütunun sayfadaki sırası (0 tabanlı). */
  index: number
  /** Dosyadaki başlık; boşsa sütun harfiyle ("Sütun C"). */
  header: string
  samples: string[]
  /** Otomatik tanımanın önerdiği alan; yoksa `null`. */
  suggested: F | null
}

export interface FileInspection<F extends string> {
  /** Başlık sayılan satır (1 tabanlı). */
  headerRowNumber: number
  /** Otomatik başlık algılama başarılı mı; değilse kullanıcı elle eşleştiriyor. */
  detected: boolean
  /** Başlık satırı olarak seçilebilecek son satır. */
  maxHeaderRow: number
  columns: FileColumn<F>[]
}

export interface ColumnAssignment<F extends string> {
  index: number
  field: F
}

export type MappingIssue<F extends string> =
  | { code: 'INVALID_COLUMN'; index: number }
  | { code: 'DUPLICATE_FIELD'; field: F }
  | { code: 'MISSING_REQUIRED'; field: F }
  | { code: 'OPENING_AS_QTY'; field: F; index: number }
  | { code: 'TOTAL_AS_PRICE'; field: F; index: number }
  | { code: 'AMBIGUOUS_AS_PRICE'; field: F; index: number }

/**
 * Kullanıcının açıkça işaretlemesi gereken onay. `key` onayı eşleştirmeye bağlıyor.
 * Yalnız miktar için (PRD-26): fiyat için onay yolu yok (KK1).
 */
export interface MappingConsent<F extends string> {
  key: string
  kind: 'QTY'
  field: F
  index: number
}

export interface MappingReview<F extends string> {
  issues: MappingIssue<F>[]
  consents: MappingConsent<F>[]
  /** Elle fiyata eşlenen sütunlar: ekran "birim fiyat" uyarısını bunlarda gösteriyor. */
  manualPriceColumns: number[]
}

/**
 * Toplam belirten sözcükler: bu başlıklı sütun birim fiyata HİÇ eşlenemiyor
 * (PRC-16). "Envanter Tutarı" miktar × birim maliyettir; birim fiyat sayılsaydı
 * 40 adetlik ürünün fiyatı 40 katına çıkardı.
 */
const TOTAL_WORDS: ReadonlySet<string> = new Set(['toplam', 'tutar', 'tutari', 'total', 'amount'])
/**
 * Birim değer OLABİLECEK ama alış ya da satış fiyatı olduğu belli olmayan
 * sözcükler ("Ortalama Değer" ortalama maliyettir, PRC-12). Bu başlıklı sütun
 * fiyata HİÇ eşlenemiyor (KK1, T280). Eskiden bir onay kutusuyla eşlenebiliyordu;
 * kutu ERP dosyasının her aktarımında alışkanlıkla işaretleniyor ve maliyet
 * sessizce alış fiyatına yazılıyordu. Maliyet sütunu gerçekten alış fiyatı olan
 * işletme, Excel'de başlığı "Alış Fiyatı" yapıyor.
 */
const AMBIGUOUS_PRICE_WORDS: ReadonlySet<string> = new Set([
  'ortalama',
  'ort',
  'deger',
  'degeri',
  'maliyet',
  'maliyeti',
  'average',
  'cost',
  'value',
])

/** Sayfa sütununun Excel'deki harfi (0 → A, 26 → AA). Başlıksız sütunu adlandırmak için. */
export function columnLetter(index: number): string {
  let n = index
  let letters = ''
  do {
    letters = String.fromCharCode(65 + (n % 26)) + letters
    n = Math.floor(n / 26) - 1
  } while (n >= 0)
  return letters
}

export function headerLabel(row: readonly string[], index: number): string {
  const text = (row[index] ?? '').trim()
  return text === '' ? `Sütun ${columnLetter(index)}` : text.slice(0, HEADER_TEXT_LIMIT)
}

/** Ekranın elindeki sütun listesinden, denetimin beklediği başlık satırını kurar. */
export function headerRowOf(columns: readonly { index: number; header: string }[]): string[] {
  const row: string[] = []
  for (const c of columns) row[c.index] = c.header
  return row
}

function headerIndexOf(matrix: string[][], headerRowNumber: number): number {
  const max = Math.min(matrix.length, HEADER_SCAN_ROWS)
  if (!Number.isInteger(headerRowNumber) || headerRowNumber < 1 || headerRowNumber > max) {
    throw new AppError('IMPORT_MAPPING_INVALID', 'header row is out of range', { reason: 'HEADER_ROW' })
  }
  return headerRowNumber - 1
}

/**
 * Seçilen başlık satırının sütunlarını, örnek hücreleri ve otomatik öneriyi verir.
 * Başlığı da örneği de boş olan sütun listelenmiyor: eşlenecek bir şey yok.
 */
export function inspectMatrix<F extends string>(
  spec: MappingSpec<F>,
  matrix: string[][],
  headerRowNumber: number,
  detected: boolean,
): FileInspection<F> {
  const headerIndex = headerIndexOf(matrix, headerRowNumber)
  const header = matrix[headerIndex] ?? []
  const suggested = new Map<number, F>()
  for (const [field, index] of Object.entries(spec.suggest(header, headerIndex > 0)) as [F, number][]) {
    suggested.set(index, field)
  }

  const scanEnd = Math.min(matrix.length, headerIndex + 1 + MAPPING_SAMPLE_SCAN_ROWS)
  let width = header.length
  for (let r = headerIndex + 1; r < scanEnd; r += 1) width = Math.max(width, matrix[r]!.length)

  const columns: FileColumn<F>[] = []
  for (let c = 0; c < width && columns.length < MAPPING_COLUMN_LIMIT; c += 1) {
    const samples: string[] = []
    for (let r = headerIndex + 1; r < scanEnd && samples.length < MAPPING_SAMPLE_COUNT; r += 1) {
      const cell = (matrix[r]![c] ?? '').trim()
      if (cell !== '') samples.push(cell.slice(0, MAPPING_SAMPLE_TEXT_LIMIT))
    }
    if ((header[c] ?? '').trim() === '' && samples.length === 0) continue
    columns.push({ index: c, header: headerLabel(header, c), samples, suggested: suggested.get(c) ?? null })
  }
  return {
    headerRowNumber,
    detected,
    maxHeaderRow: Math.min(matrix.length, HEADER_SCAN_ROWS),
    columns,
  }
}

/**
 * Bir eşleştirmenin engellerini ve gereken onaylarını çıkarır. Ekran bununla
 * "Devam"ı kapatıyor, ayrıştırıcı bununla satır üretmeyi reddediyor.
 *
 * "Elle" eşleştirme: başlık o alanın tanınan adlarından biri DEĞİL. Otomatik
 * tanınan "Gelen Miktar" onay istemiyor; kullanıcının "Miktar"ı Gelen Miktar'a
 * eşlemesi istiyor (PRD-26: yalnız bilerek).
 */
export function reviewMapping<F extends string>(
  spec: MappingSpec<F>,
  headerRow: readonly string[],
  assignments: readonly ColumnAssignment<F>[],
): MappingReview<F> {
  const issues: MappingIssue<F>[] = []
  const consents: MappingConsent<F>[] = []
  const manualPriceColumns: number[] = []
  const seenIndex = new Set<number>()
  const seenField = new Set<F>()

  for (const { index, field } of assignments) {
    if (!Number.isInteger(index) || index < 0 || seenIndex.has(index) || !spec.fields.includes(field)) {
      issues.push({ code: 'INVALID_COLUMN', index })
      continue
    }
    seenIndex.add(index)
    if (seenField.has(field)) {
      if (!issues.some((i) => i.code === 'DUPLICATE_FIELD' && i.field === field)) {
        issues.push({ code: 'DUPLICATE_FIELD', field })
      }
      continue
    }
    seenField.add(field)

    const key = normalizeHeader(headerRow[index] ?? '')
    if (spec.aliases[field].includes(key)) continue
    if (field === spec.qtyField) {
      if (spec.forbiddenQtyHeaders.includes(key)) issues.push({ code: 'OPENING_AS_QTY', field, index })
      else consents.push({ key: `QTY:${field}:${index}`, kind: 'QTY', field, index })
    } else if (spec.priceFields.includes(field)) {
      const words = key.split(' ')
      if (words.some((w) => TOTAL_WORDS.has(w))) {
        issues.push({ code: 'TOTAL_AS_PRICE', field, index })
        continue
      }
      if (words.some((w) => AMBIGUOUS_PRICE_WORDS.has(w))) {
        issues.push({ code: 'AMBIGUOUS_AS_PRICE', field, index })
        continue
      }
      manualPriceColumns.push(index)
    }
  }
  for (const field of spec.required) {
    if (!seenField.has(field)) issues.push({ code: 'MISSING_REQUIRED', field })
  }
  return { issues, consents, manualPriceColumns }
}

export interface MappedParseOptions<F extends string> {
  headerRowNumber: number
  assignments: readonly ColumnAssignment<F>[]
  /** Kullanıcının işaretlediği onayların `key`'leri. */
  consents?: readonly string[]
  rowLimit: number
  cellLimit: number
}

export interface MappedRows<F extends string> {
  rows: { rowNumber: number; cells: Record<F, string> }[]
  headerRow: string[]
  /** Eşlenen alanlar, sütun sırasıyla (otomatik tanımanın ürettiği sırayla aynı). */
  columns: F[]
  indexOf: Map<F, number>
}

/**
 * Açık eşleştirmeyle satırları üretir. Yalnız eşlenen sütunların hücreleri
 * alınıyor: "aktarım dışında bırakılan" sütun satıra hiç girmiyor, sunucuya da
 * gitmiyor.
 */
export function parseMappedRows<F extends string>(
  spec: MappingSpec<F>,
  matrix: string[][],
  options: MappedParseOptions<F>,
): MappedRows<F> {
  const headerIndex = headerIndexOf(matrix, options.headerRowNumber)
  const headerRow = matrix[headerIndex] ?? []
  const review = reviewMapping(spec, headerRow, options.assignments)
  const given = new Set(options.consents ?? [])
  const first = review.issues[0]
  if (first) {
    throw new AppError('IMPORT_MAPPING_INVALID', 'column mapping has issues', { reason: first.code })
  }
  if (review.consents.some((c) => !given.has(c.key))) {
    throw new AppError('IMPORT_MAPPING_INVALID', 'column mapping needs consent', { reason: 'CONSENT' })
  }

  const ordered = [...options.assignments].sort((a, b) => a.index - b.index)
  const rows: MappedRows<F>['rows'] = []
  for (let i = headerIndex + 1; i < matrix.length; i += 1) {
    const raw = matrix[i]!
    // Tamamen boş satır atlanıyor: Excel dosyalarının sonunda yüzlerce boş satır
    // olması çok yaygın ve bunları hata saymak raporu okunamaz hâle getirirdi.
    if (raw.every((c) => c.trim() === '')) continue
    if (rows.length >= options.rowLimit) {
      throw new AppError('IMPORT_TOO_LARGE', `file has more than ${options.rowLimit} rows`, {
        limit: options.rowLimit,
      })
    }
    const cells = {} as Record<F, string>
    for (const { index, field } of ordered) {
      cells[field] = (raw[index] ?? '').trim().slice(0, options.cellLimit + 1)
    }
    // Satır numarası DOSYADAKİ numara (1 tabanlı, başlık ve üstündeki satırlar
    // dahil): kullanıcı hatayı Excel'de bu numarayla bulacak.
    rows.push({ rowNumber: i + 1, cells })
  }
  return {
    rows,
    headerRow,
    columns: ordered.map((a) => a.field),
    indexOf: new Map(ordered.map((a) => [a.field, a.index])),
  }
}

/** Otomatik tanımanın bulduğu sütunları eşleştirme listesine çevirir. */
export function assignmentsOf<F extends string>(found: Partial<Record<F, number>>): ColumnAssignment<F>[] {
  return (Object.entries(found) as [F, number][]).map(([field, index]) => ({ index, field }))
}
