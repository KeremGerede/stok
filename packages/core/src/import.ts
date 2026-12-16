import {
  ADET_MULTIPLIER_MESSAGE,
  AppError,
  type BarcodeKind,
  type ImportOpeningOutcome,
  type ProductPriceField,
  type Unit,
  BARCODE_KINDS,
  UNITS,
  UNIT_VALUES,
  createProductSchema,
  errorText,
  formatQty,
  multiplierMatchesKind,
  qtyFitsUnit,
  qtySchema,
  unitDecimals,
  updateProductSchema,
} from '@stok/shared'
import {
  type Db,
  pgConstraint,
  pgErrorCode,
  productBarcodes,
  products,
  withTenant,
} from '@stok/db'
import { and, eq, inArray, isNull } from 'drizzle-orm'
import { type Actor, requirePermission } from './authz'
import {
  NO_DEPOT_MESSAGE,
  type NewDepotsPlan,
  archivedDepotMessage,
  depotKeys,
  depotNameIssue,
  depotNameOf,
  implicitRowDepot,
  newDepotUnconfirmedMessage,
} from './depot-keys'
import { createMovement } from './movements'
import { type RunPriceGrant, grantedPrices, leaseGuard } from './run-grant'
import { ambiguousSkus } from './sku-keys'
import {
  COLUMN_LABELS,
  IMPORT_CELL_LIMIT,
  IMPORT_FIELDS,
  type ImportField,
  OPENING_HEADERS,
  type ParsedFile,
  type ParsedRow,
  type RawRow,
} from './product-file'
import { PRODUCT_VERSION, addBarcode, insertProduct, listBarcodes, patchProduct } from './products'
import {
  ambiguousNumberMessage,
  centsToNumber,
  centsToTurkish,
  isAmbiguousTurkishNumber,
  normalizeHeader,
  parseTurkishNumber,
  roundTurkishPriceToCents,
} from './sheet'
import { uuidV5 } from './uuid-v5'
import { issuesOf } from './validate'
import { z } from 'zod'

// Dosya okuma tarayıcıda da çalışan modüllerde (T171). Mevcut çağıranlar ve
// testler adları buradan almaya devam ediyor.
export {
  COLUMN_LABELS,
  IMPORT_CELL_LIMIT,
  IMPORT_FIELDS,
  IMPORT_FILE_BYTES_LIMIT,
  IMPORT_ROW_LIMIT,
  type ImportField,
  type ParsedFile,
  type ParsedRow,
  type RawRow,
  parseProductFile,
} from './product-file'
export {
  XLSX_PARTS_BYTE_LIMIT,
  ambiguousNumberMessage,
  cellText,
  isAmbiguousTurkishNumber,
  normalizeHeader,
  parseCsv,
  parseTurkishNumber,
  readSheet,
} from './sheet'

/**
 * ============================================================================
 * T23 / E1 — TOPLU ÜRÜN İÇE AKTARMA
 *
 * Bu olmadan sistem İLK GÜN kurulamaz: 800 kalemlik bir depoyu tek tek
 * forma girmek kimsenin yapmayacağı bir iş, ve yapılmadığı için sistem
 * hiç kullanılmaya başlanmaz.
 *
 * ÜÇ ADIM, İKİSİ OKUMA:
 *
 *   1. çözümle   parseProductFile()  → satırlar, hiçbir yazma yok
 *   2. önizle    previewImport()     → her satır için karar + Türkçe sebep
 *   3. uygula    applyRow()          → sadece geçerli satırlar, satır satır
 *
 * Ekran bu adımları aktarım kaydı üzerinden yürütüyor (`import-runs.ts`,
 * T171): dosya tarayıcıda çözümleniyor, önizleme ve uygulama sunucuda.
 *
 * ÖNİZLEME ZORUNLU VE TEK BAŞINA DEĞERLİ. Kullanıcının elindeki dosya
 * çoğu zaman muhasebeden gelen, sütunları kayık, birimleri karışık bir
 * dosya. "Yükle ve dua et" akışı, 800 üründen 200'ünü yanlış kaydeder ve
 * hatayı fark etmek haftalar sürer.
 *
 * SATIR BAZLI HATA, DOSYA BAZLI RED DEĞİL. Tek bozuk satır yüzünden 799
 * doğru satırı reddetmek, kullanıcıyı dosyayı elle ayıklamaya zorlar.
 * Geçerli satırlar giriyor, bozuklar rapora düşüyor ve kullanıcı sadece
 * onları düzeltip tekrar yüklüyor.
 *
 * EKSİK SÜTUN "TEMİZLE" DEĞİL "DOKUNMA". Güncellenen bir üründe dosyada
 * olmayan sütun olduğu gibi kalıyor. Aksi halde sadece stok kodu ve ad
 * içeren bir düzeltme dosyası bütün fiyatları silerdi.
 * ============================================================================
 */

export type RowAction = 'create' | 'update' | 'error'

export interface ImportIssue {
  /** Kullanıcının dosyada arayacağı sütun başlığı. Boşsa satır geneli. */
  column: string
  message: string
}

export interface PreviewRow {
  /** Dosyadaki satır numarası (başlık satırı 1). Kullanıcı bunu arıyor. */
  rowNumber: number
  action: RowAction
  sku: string
  name: string
  issues: ImportIssue[]
  /** Doğrulanmış veri. `action === 'error'` ise yok. */
  data?: ParsedRow
  /** Güncellenecek ürünün kimliği. `action === 'update'` ise dolu. */
  productId?: string
  /**
   * Güncellenecek ürünün ÖNİZLEME ANINDAKİ sürümü (T171, K3). Yazımda karşılaştırılıyor:
   * arada biri ürünü değiştirdiyse dosyadaki değer onu sessizce ezmiyor.
   */
  productVersion?: string
  /**
   * ESKİ SÜRÜMÜN açılış stoğu planı (T128). Önizleme artık devir planlamıyor
   * (PRD-26, K1); yalnız yeni sürümden önce BAŞLAMIŞ kayıtların satırlarında
   * var ve o satırlar eski yolla (`writeOpening`) bitiyor.
   */
  opening?: OpeningPlan
  /** Eski sürümün devir uyarıları ("devir atlanacak"); yeni önizleme üretmiyor. */
  warnings?: string[]
  /**
   * Kuruşa yuvarlanan fiyat hücreleri (PRC-15): dosyadaki değer ve kaydedilecek
   * değer. `warnings`'ten AYRI: oradaki her satır "devri atlanacak" sayılıyor,
   * yuvarlanan fiyat ise devri engellemiyor.
   */
  roundedPrices?: { column: string; from: string; to: string }[]
  /**
   * Mevcut ürünün UYGULANACAK fiyat değişiklikleri (T224, PRC-16): seçenek açık,
   * hücre dolu ve değer kayıtlıdan farklı. `from` boş = üründe fiyat yoktu.
   * Değerler kuruş metni ("12,50"); yeni üründe yok (fiyatları seçenekten bağımsız).
   */
  priceChanges?: PriceChange[]
  /**
   * Seçeneği KAPALI olduğu için uygulanmayacak, dosyada geçerli ve kayıtlıdan
   * farklı fiyatlar. Yalnız sayım ve uyarı için: kullanıcı fiyatların
   * güncellenmediğini önizlemede görsün (T224 D4).
   */
  unappliedPriceFields?: ProductPriceField[]
}

export interface PriceChange {
  field: ProductPriceField
  from: string | null
  to: string
}

/**
 * Mevcut ürünlerin fiyatını güncelleme seçenekleri (T224, PRC-16). Önizlemede
 * veriliyor ve aktarım kaydında saklanıyor; ikisi de varsayılan kapalı (K1).
 */
export interface PriceUpdateOptions {
  updatePurchasePrices: boolean
  updateSalePrices: boolean
}

export const NO_PRICE_UPDATES: PriceUpdateOptions = { updatePurchasePrices: false, updateSalePrices: false }

const PRICE_FIELDS = [
  { key: 'purchasePrice', field: 'PURCHASE', option: 'updatePurchasePrices' },
  { key: 'salePrice', field: 'SALE', option: 'updateSalePrices' },
] as const

/**
 * Kuruş (`bigint`) karşılaştırması için. `value` önizlemede kuruşa indirilmiş
 * fiyat (en çok 2 ondalık); `toFixed(2)` onu kesin metne çeviriyor. Hesap değil,
 * yalnız "aynı mı" sorusu; asıl karşılaştırma yazımda veritabanının `numeric`'inde.
 */
function centsOf(value: number): bigint {
  return BigInt(value.toFixed(2).replace('.', ''))
}

function centsText(cents: bigint | null): string | null {
  return cents === null ? null : centsToTurkish(cents)
}

export interface OpeningPlan {
  qty: number
  unit: Unit
  /**
   * Ürünün tekli (çarpanı 1) barkodu; varsa devir onunla yazılıyor ve hareket
   * barkodu kayda geçiriyor. Yoksa (barkodsuz ya da yalnız koli barkodlu ürün,
   * PRD-19) devir ürün kimliğiyle yazılıyor (DAT-22): çarpan 1, miktar ürünün
   * biriminde. Koli barkoduyla yazılsaydı miktar çarpılırdı.
   */
  barcode?: string
  /** Alış fiyatı (PRC-05): liste fiyatına eşit, sapma sebebi gerekmiyor. */
  unitPrice: number
}

export interface ImportPreview {
  rows: PreviewRow[]
  counts: { create: number; update: number; error: number }
  /** Dosya düzeyi uyarılar (okunmayan "Miktar" sütunu gibi). */
  notices: string[]
  /**
   * Gelen Miktar sütunu varsa mal kabulünün depoları (PRD-26 ortak kural):
   * kullanılan depolar ve onayda açılacak olanlar (`isNew`). Deposuz işletmede boş.
   */
  receiptDepots?: { name: string; isNew: boolean }[]
  /** Mal kabulünün yeni depoları ve onay durumu (B4); yeni depo yoksa yok. */
  newDepots?: NewDepotsPlan
}

/**
 * İstemciden gelen ham satırın şeması (T171).
 *
 * Neden gerekli: dosya tarayıcıda ayrıştırılıyor, yani buraya gelen hücreler
 * kullanıcıdan gelen veridir. Yalnız tanınan alanlar ve sınırlı uzunlukta
 * metin kabul ediliyor: bilinmeyen anahtar ya da sınırsız hücre, geçici kayda
 * ve belleğe istemcinin seçtiği kadar veri yazdırırdı. İçeriğin DOĞRULUĞU
 * burada değil, `previewImport`'ta satır satır sınanıyor.
 */
export const rawRowSchema = z.object({
  rowNumber: z.number().int().min(2).max(10_000_000),
  cells: z
    .object(
      Object.fromEntries(
        IMPORT_FIELDS.map((f) => [f, z.string().max(IMPORT_CELL_LIMIT + 1).optional()]),
      ) as Record<ImportField, z.ZodOptional<z.ZodString>>,
    )
    .strict(),
})

export type { NewDepotsPlan } from './depot-keys'

export interface ImportOptions {
  db?: Db
  rowLimit?: number
  /** Önizlemenin fiyat seçenekleri; yoksa ikisi de kapalı. Yazmayı AÇMIYOR: bkz. `applyRow`. */
  priceUpdates?: PriceUpdateOptions
  /** Dosyanın yeni depolarının açılması onaylandı mı (B4); yoksa kapalı. */
  createNewDepots?: boolean
}

// ---------------------------------------------------------------------------
// ÖNİZLEME
// ---------------------------------------------------------------------------

/**
 * Okunamayan sayı hücresinin mesajı. Belirsiz Türkçe yazım ("1.234") ayrı
 * söyleniyor (K1): "okunamadı" demek kullanıcıyı hücrede bir yazım hatası
 * aramaya gönderirdi; asıl sorun yazımın iki anlama gelmesi.
 */
function numberIssue(cell: string, fallback: string): string {
  return isAmbiguousTurkishNumber(cell) ? ambiguousNumberMessage(cell) : fallback
}

/** Tanınmayan birimin satır hatası; iki aktarım aynı cümleyi kullanıyor. */
export const UNKNOWN_UNIT_MESSAGE = 'Birim tanınmadı (Adet/AD, Kilogram/KG, Metre/MT, Litre/LT)'

/**
 * Dosyadaki birim mevcut ürünün biriminden farklı: iki aktarım da satırı reddediyor
 * (Envanteri Güncelle K5; Mal Kabul B1). Birim aktarımdan değişseydi kayıtlı stok
 * miktarı yeni birimle okunurdu: 12 adet bir anda 12 kg olur, geçmiş hareketler
 * de anlamını yitirirdi. Bilerek değiştirmek ürün formundan.
 */
export function unitMismatchMessage(productUnit: Unit): string {
  return `Birim ürünün biriminden farklı (ürün: ${UNITS[productUnit].tr})`
}

/**
 * Dosyadaki birim hücresi → birim. `undefined` boş hücre, `null` tanınmadı.
 * Envanter dosyası (T218) da bunu kullanıyor: iki aktarım aynı birimi farklı
 * okusaydı aynı dosya birinde geçip ötekinde reddedilirdi.
 */
export function parseUnit(raw: string): Unit | undefined | null {
  const text = normalizeHeader(raw)
  if (text === '') return undefined
  const direct = UNIT_VALUES.find((u) => normalizeHeader(u) === text)
  if (direct) return direct
  // "Adet", "adet" gibi Türkçe etiketler ve ERP kısaltmaları ("AD", "LT",
  // "MT", `UNITS[].aliases`) da kabul ediliyor: dosyayı dolduran kişi kod
  // değil kelime yazar, ERP raporu kısaltma basar.
  const byLabel = UNIT_VALUES.find(
    (u) =>
      normalizeHeader(UNITS[u].tr) === text ||
      normalizeHeader(UNITS[u].short) === text ||
      UNITS[u].aliases.some((a) => normalizeHeader(a) === text),
  )
  return byLabel ?? null
}

function parseBarcodeKind(raw: string): BarcodeKind | undefined | null {
  const text = normalizeHeader(raw)
  if (text === '') return undefined
  const values = Object.keys(BARCODE_KINDS) as BarcodeKind[]
  return (
    values.find((k) => normalizeHeader(k) === text) ??
    values.find((k) => normalizeHeader(BARCODE_KINDS[k].tr) === text) ??
    null
  )
}

/**
 * Her satırı doğrular ve ne olacağını söyler. HİÇBİR ŞEY YAZMAZ.
 *
 * Doğrulama gerçek şemalarla yapılıyor (`createProductSchema` /
 * `updateProductSchema`), ayrı bir "import doğrulaması" ile değil: ikinci
 * bir kural seti, önizlemenin geçtiği ama kaydın patladığı satırlar üretirdi.
 */
export async function previewImport(
  actor: Actor,
  file: ParsedFile,
  options: ImportOptions = {},
): Promise<ImportPreview> {
  requirePermission(actor, 'product:create')

  // Sütunu olmayan fiyat güncellenemez (PRC-16). Açık seçenek sessizce yok
  // sayılsaydı ekran ve onay "fiyatlar güncellenecek" der, hiçbir şey olmazdı.
  const prices = options.priceUpdates ?? NO_PRICE_UPDATES
  for (const p of PRICE_FIELDS) {
    if (prices[p.option] && !file.columns.includes(p.key)) {
      throw new AppError('IMPORT_PRICE_COLUMN_MISSING', `price column ${p.key} missing`, {
        column: COLUMN_LABELS[p.key],
      })
    }
  }

  const skus = [...new Set(file.rows.map((r) => r.cells.sku?.trim()).filter(Boolean))] as string[]
  const barcodes = [...new Set(file.rows.map((r) => r.cells.barcode?.trim()).filter(Boolean))] as string[]
  const { products: existing, barcodeOwners, ambiguous } = await findExistingProducts(actor, skus, barcodes, options)

  const ctx: RowContext = {
    existing,
    barcodeOwners,
    ambiguous,
    sharedBarcodes: barcodesOnSeveralSkus(file.rows),
    seen: new Map(),
    prices,
  }
  const rows: PreviewRow[] = file.rows.map((raw) => evaluateRow(raw, file, ctx))
  const receipt = file.columns.includes('receiptQty') ? await planReceiptDepots(actor, rows, file.rows, options) : undefined

  return {
    rows,
    counts: {
      create: rows.filter((r) => r.action === 'create').length,
      update: rows.filter((r) => r.action === 'update').length,
      error: rows.filter((r) => r.action === 'error').length,
    },
    notices: importNotices(
      file.ignoredQtyColumns ?? [],
      file.columns,
      file.unreadColumns ?? [],
      file.duplicateColumns ?? [],
      file.receiptQtyHeader,
    ),
    ...(receipt ? { receiptDepots: receipt.depots } : {}),
    ...(receipt?.newDepots ? { newDepots: receipt.newDepots } : {}),
  }
}

/**
 * MAL KABULÜNÜN DEPOLARI (PRD-26 ortak depo kuralı, `depot-keys.ts`). Satırın
 * verisine depo yazılıyor: mevcut depo kimliği, açılacak deponun anahtarı ve adı
 * (onayda `resolveRunDepots` açıp kimliği yazıyor) ya da "depo belirlenemedi"
 * (`receiptSkip`, stok eklenmiyor, ürün yine yazılıyor). Hiçbir şey yazmıyor.
 *
 * Yeni depo onayı yoksa (B4, `depot-keys.ts`) yeni depoyu yazan satır hataya
 * dönüyor: ürünü de yazılmıyor. Satırın verisi kalıyor ama `INVALID` satır işlenmiyor.
 *
 * Gelen Miktarı boş ya da 0 olan satır da (KK2) Ambar hücresiyle onaylanmamış
 * yeni depoya açıkça atıf yapıyorsa atlanıyor: stok eklemese de ürün ve fiyat
 * değişikliği onaysız yazılırdı. O satırın deposu stok için okunmadığından
 * (`data.depot` yok) ad ham hücreden alınıyor. Onayla işleniyor ama depo
 * açtırmıyor: açılacak depoya eklenecek stok yok.
 */
async function planReceiptDepots(
  actor: Actor,
  rows: PreviewRow[],
  rawRows: readonly RawRow[],
  options: ImportOptions,
): Promise<{ depots: { name: string; isNew: boolean }[]; newDepots?: NewDepotsPlan }> {
  const confirmed = options.createNewDepots === true
  const receipts = rows.filter((r) => r.action !== 'error' && r.data?.receiptQty !== undefined)
  const names = [...new Set(receipts.map((r) => r.data!.depot).filter((n): n is string => Boolean(n)))]
  const named = new Map<PreviewRow, string>()
  rows.forEach((r, i) => {
    if (r.action === 'error' || r.data?.receiptQty !== undefined) return
    const name = depotNameOf(rawRows[i]?.cells.depot)
    if (name !== '' && !depotNameIssue(name)) named.set(r, name)
  })
  const lookup = [...new Set([...names, ...named.values()])]
  const found = await withTenant(actor.tenantId, (tx) => depotKeys(tx, actor.tenantId, lookup), options.db)
  const newDepots = new Map<string, string>()
  for (const name of names) {
    const key = found.keyOf.get(name)!
    if (!found.byKey.has(key) && !newDepots.has(key)) newDepots.set(key, name)
  }
  const implicit = implicitRowDepot(found, confirmed ? newDepots : new Map())
  let skippedRows = 0

  const used = new Map<string, { name: string; isNew: boolean }>()
  const target = (data: ReceiptRowData, key: string, name: string, id?: string) => {
    if (id) data.depotId = id
    else Object.assign(data, { depotKey: key, depotName: name })
    if (!used.has(key)) used.set(key, { name, isNew: !id })
  }
  for (const r of receipts) {
    const data = r.data as ReceiptRowData
    if (data.depot) {
      const key = found.keyOf.get(data.depot)!
      const existing = found.byKey.get(key)
      if (existing?.archived) {
        // Arşivli depo sessizce etkinleşmiyor ve aynı adla yenisi açılmıyor (T226):
        // stok eklenmiyor, ürün yine yazılıyor; önizleme ve sonuç nedeni söylüyor.
        data.receiptSkip = true
        data.receiptSkipReason = `"${existing.name}" deposu arşivde`
        r.warnings = [archivedDepotMessage(existing.name)]
      } else if (!existing && !confirmed) {
        r.action = 'error'
        r.issues.push({ column: COLUMN_LABELS.depot, message: newDepotUnconfirmedMessage(newDepots.get(key)!) })
        skippedRows += 1
      } else {
        target(data, key, existing?.name ?? newDepots.get(key)!, existing?.id)
      }
    } else if (implicit.kind === 'single') {
      target(data, implicit.key, implicit.name, implicit.id)
    } else if (implicit.kind === 'multi') {
      data.receiptSkip = true
      r.warnings = [NO_DEPOT_MESSAGE]
    }
  }
  const waiting = new Map(newDepots)
  for (const [r, name] of named) {
    const key = found.keyOf.get(name)!
    if (found.byKey.has(key)) continue
    if (!waiting.has(key)) waiting.set(key, name)
    if (confirmed) continue
    r.action = 'error'
    r.issues.push({ column: COLUMN_LABELS.depot, message: newDepotUnconfirmedMessage(name) })
    skippedRows += 1
  }
  const depots = [...used.values()]
  // Onayın konusu bir satırın Ambar'da yazdığı bütün yeni depolar; açılacaklar
  // yalnız stok eklenecek olanlar (`NewDepotsPlan`).
  const asked = [...waiting.values()]
  const opens = confirmed ? depots.filter((d) => d.isNew).map((d) => d.name) : []
  return {
    depots,
    ...(asked.length > 0 ? { newDepots: { names: asked, opens, skippedRows, confirmed } } : {}),
  }
}

/** Satır değerlendirmesinin dosya ve veritabanı bağlamı; satırlar arasında paylaşılıyor. */
interface RowContext {
  existing: Map<string, ExistingProduct>
  /** Dosyadaki barkodlardan veritabanında AKTİF olanların sahibi (T247). */
  barcodeOwners: Map<string, { productId: string; sku: string }>
  /** Tam eşleşmeyen ve belirsiz kod → satır hatası (B2, `sku-keys.ts`). */
  ambiguous: Map<string, string>
  /** Dosyada birden çok FARKLI stok koduna verilmiş barkodlar (T247). */
  sharedBarcodes: Set<string>
  /** Dosya içi mükerrer stok kodu: kod → ilk satır numarası. */
  seen: Map<string, number>
  prices: PriceUpdateOptions
}

/**
 * Dosyada iki farklı stok koduna verilmiş barkodlar (T247). Ön geçiş: ikinci
 * satırı görünce birinciyi de hatalı saymak için bütün dosyaya bakmak gerekiyor.
 * Yalnız ikincisi hatalı sayılsaydı birinci aktarılır, kullanıcı hangi ürünün
 * barkodu aldığını tesadüfe bırakmış olurdu. Aynı stok kodunun tekrarı ayrı bir
 * hata (mükerrer stok kodu); burada sayılmıyor.
 */
function barcodesOnSeveralSkus(rows: readonly RawRow[]): Set<string> {
  const skusOf = new Map<string, Set<string>>()
  for (const r of rows) {
    const barcode = r.cells.barcode?.trim() ?? ''
    const sku = r.cells.sku?.trim() ?? ''
    if (barcode === '' || sku === '') continue
    const set = skusOf.get(barcode) ?? new Set<string>()
    set.add(sku)
    skusOf.set(barcode, set)
  }
  return new Set([...skusOf].filter(([, set]) => set.size > 1).map(([barcode]) => barcode))
}

/**
 * Çok depolu işletmede devrin deposu bilinmiyor; yazma kapısı `DEPOT_REQUIRED`
 * ile reddediyor (DAT-23). Önizleme bunu baştan söylüyor (T234); söylemeseydi
 * kullanıcı "yazılacak" görüp onaylar, devirlerin yazılmadığını raporda öğrenirdi.
 * Aktarım yalnız yöneticinin (`product:create`); Envanteri Güncelle de onun.
 */
export const MULTI_DEPOT_OPENING_MESSAGE =
  'işletmede birden fazla depo var; depo bazında stok için Stok → Envanteri güncelle ekranını kullanın'

/**
 * Boş hücresi "dokunma" demek olan alanlar (PRC-14, DAT-28). Not yalnız bu
 * sütunlardan biri dosyada varsa ve dosyadaki sırayla değil bu sırayla yazılıyor.
 */
const KEEP_ON_EMPTY: ImportField[] = ['purchasePrice', 'salePrice', 'minStock', 'category', 'brand', 'imageUrl']

/** Dosya düzeyi uyarılar. Aktarım kaydı da (T171) aynı cümleleri saklıyor. */
export function importNotices(
  ignoredQtyColumns: string[],
  columns: readonly ImportField[],
  unreadColumns: readonly string[] = [],
  duplicateColumns: readonly string[] = [],
  receiptQtyHeader?: string,
): string[] {
  const notices: string[] = []
  // T278: Ürün Adı artık zorunlu sütun değil. Söylenmezse kullanıcı yeni ürünlerin
  // neden açılmadığını satır satır hatalardan çıkarmak zorunda kalırdı.
  if (!columns.includes('name')) {
    notices.push('Ürün Adı sütunu yok: dosyadaki yeni ürünler açılmaz, mevcut ürünlerin adı değişmez.')
  }
  // T247: okunmayan sütun SESSİZCE atlanıyordu. Fiyat sütunu farklı adlıysa
  // ürünler fiyatsız açılıyor, kullanıcı bunu ancak stok değerinde fark ediyordu.
  if (unreadColumns.length > 0 || duplicateColumns.length > 0) {
    // Okunanlar da yazılıyor: kullanıcı iki listeyi yan yana görüp eksik alanı
    // (ör. fiyat) fark etsin. Her şey okunduysa bu satır gürültü olurdu.
    notices.push(`Okunan sütunlar: ${columns.map((c) => COLUMN_LABELS[c]).join(', ')}.`)
  }
  if (unreadColumns.length > 0) {
    notices.push(
      `Okunmayan sütunlar: ${unreadColumns.join(', ')}. Bu sütunlardaki veriler aktarılmaz; tanınan sütun adları şablonda.`,
    )
  }
  for (const header of duplicateColumns) {
    notices.push(`"${header}" sütunu okunmadı: aynı bilgi dosyada daha önceki bir sütunda var, yalnız ilki okunur.`)
  }
  if (receiptQtyHeader) {
    notices.push(`"${receiptQtyHeader}" sütunu sizin seçiminizle Gelen Miktar olarak okunuyor: miktarlar mevcut stoğa eklenecek.`)
  }
  notices.push(...ignoredQtyColumns.map((header) => {
    const key = normalizeHeader(header)
    // ERP envanter çıktısının miktarı deponun toplamı; mevcut stoğa eklenecek
    // miktar değil. Doğru yol envanter ekranı, sütunu yeniden adlandırmak değil.
    if (key === 'envanter miktari') {
      return `"${header}" sütunu okunmadı. Depo bazında stok girmek için Stok → Envanteri güncelle ekranını kullanın.`
    }
    // PRD-26 K1: devir dosyadan artık yazılmıyor; iki yol var, ikisi de söyleniyor.
    if (OPENING_HEADERS.includes(key)) {
      return `"${header}" sütunu okunmadı: açılış stoğu artık dosyadan yazılmıyor. Mevcut stoğa eklemek için sütunun adı "Gelen Miktar" olmalı; stoğu dosyadaki sayıya eşitlemek için Stok → Envanteri güncelle ekranını kullanın.`
    }
    return `"${header}" sütunu Gelen Miktar olarak okunmadı. Mevcut stoğa eklemek için sütunun adı "Gelen Miktar" olmalı ya da bu sütun bilerek Gelen Miktar olarak seçilmeli.`
  }))
  // PRD-26: mal kabulü yalnız dosyadaki satırlara ekliyor; kullanıcı "dosyada
  // yoksa sıfırlanır" ya da "boş hücre 0 yazar" sanmasın.
  if (columns.includes('receiptQty')) {
    notices.push(
      'Gelen Miktar mevcut stoğa eklenir. Boş ya da 0 olan satırda ve dosyada olmayan ürünlerde stok değişmez.',
    )
  } else if (columns.includes('depot')) {
    notices.push('Ambar sütunu okunmadı: dosyada Gelen Miktar yok, stok değişmez.')
  }
  // PRC-14, DAT-28: kural eskiden tersiydi (boş hücre değeri silerdi). Söylenmezse
  // kullanıcı dosyadaki boş hücreyle bir değeri silmeye çalışıp sessizce başarısız olur.
  const kept = KEEP_ON_EMPTY.filter((f) => columns.includes(f)).map((f) => COLUMN_LABELS[f])
  if (kept.length > 0) {
    notices.push(
      `Boş hücreler mevcut değerleri değiştirmez (${kept.join(', ')}). Bir değeri silmek ya da değiştirmek için ürün sayfasını kullanın.`,
    )
  }
  return notices
}

function evaluateRow(raw: RawRow, file: ParsedFile, ctx: RowContext): PreviewRow {
  const { existing, seen } = ctx
  const issues: ImportIssue[] = []
  const sku = raw.cells.sku?.trim() ?? ''
  const name = raw.cells.name?.trim() ?? ''

  const push = (column: keyof ParsedRow | '', message: string) =>
    issues.push({ column: column === '' ? '' : COLUMN_LABELS[column], message })
  const roundedPrices: NonNullable<PreviewRow['roundedPrices']> = []

  if (sku === '') push('sku', 'Stok kodu boş')
  // Belirsiz kod yeni ürün sayılmıyor (B2): satır reddediliyor, ürün açılmıyor.
  const ambiguousMessage = existing.has(sku) ? undefined : ctx.ambiguous.get(sku)
  if (ambiguousMessage) push('sku', ambiguousMessage)
  // BOŞ AD yalnız YENİ üründe hata (PRD-26): mevcut üründe boş hücre "dokunma"
  // (DAT-28 ile aynı kural). Eskiden boş ad güncellemeyi de reddediyordu.
  // Sütun hiç yoksa (T278) ileti hücreyi değil eksik bilgiyi söylüyor.
  if (name === '' && !existing.has(sku)) {
    push('name', file.columns.includes('name') ? 'Ürün adı boş' : 'Yeni ürün için Ürün Adı gerekli')
  }

  // DOSYA İÇİ MÜKERRER. Yakalanmasaydı ikinci satır birinciyi sessizce
  // ezerdi ve kullanıcı hangi fiyatın kaydedildiğini asla bilemezdi.
  if (sku !== '') {
    const before = seen.get(sku)
    if (before !== undefined) {
      push('sku', `Bu stok kodu ${before}. satırda da var`)
    } else {
      seen.set(sku, raw.rowNumber)
    }
  }

  const data: ParsedRow = { sku, name }

  const unit = parseUnit(raw.cells.unit ?? '')
  if (unit === null) push('unit', UNKNOWN_UNIT_MESSAGE)
  else if (unit !== undefined) data.unit = unit

  // BOŞ HÜCRE "DOKUNMA" (DAT-28, K1; fiyatta PRC-14). Eskiden boş Kategori,
  // Marka ve Görsel hücresi `null` olup güncellemede mevcut değeri siliyordu:
  // kategorisi kısmen boş bir ERP dosyası, ürünlerin kategorilerini geri
  // alınamaz biçimde temizliyordu. Silmek ürün formundan yapılır. Yeni üründe
  // boş hücre zaten "değer yok" demek.
  const category = raw.cells.category?.trim() ?? ''
  if (category !== '') data.category = category
  const brand = raw.cells.brand?.trim() ?? ''
  if (brand !== '') data.brand = brand
  const url = raw.cells.imageUrl?.trim() ?? ''
  if (url !== '') {
    // ÖNİZLEMEDE DOĞRULANIYOR, kaydederken değil. Adres arayüzde bir
    // `<img src>` içine giriyor ve bu dosya DIŞARIDAN geliyor; `javascript:`
    // veya `data:` şeması sayfaya kullanıcı içeriği sokmanın yolu olurdu.
    // Önizlemede yakalamak, 800 satırlık bir yüklemenin ortasında patlamak
    // yerine kullanıcıya hangi satırın bozuk olduğunu göstermek demek.
    if (!/^https?:\/\//i.test(url)) {
      push('imageUrl', 'Görsel adresi http:// veya https:// ile başlamalı')
    } else {
      data.imageUrl = url
    }
  }

  const existingProduct = existing.get(sku)
  const productId = existingProduct?.id
  const isUpdate = productId !== undefined
  const unappliedPriceFields: ProductPriceField[] = []

  // BİRİM DEĞİŞMEZ (B1): satırın tamamı reddediliyor, ürün de stok da yazılmıyor.
  // Yalnız birimi atlayıp gelen miktarı eklemek, miktarı dosyanın kastettiği
  // birimden başka bir birimle stoğa yazardı. Aynı birim değişiklik değil.
  if (existingProduct && data.unit !== undefined && data.unit !== existingProduct.unit) {
    push('unit', unitMismatchMessage(existingProduct.unit))
  }

  for (const field of ['purchasePrice', 'salePrice', 'minStock'] as const) {
    if (!file.columns.includes(field)) continue
    // SEÇİLMEYEN FİYAT (PRC-16, K1): mevcut ürünün fiyat hücresi değerlendirilmiyor,
    // hatalı olsa da satırı reddetmiyor; kullanılmayacak bir değer satırı
    // düşürmemeli. Geçerli ve kayıtlıdan farklıysa yalnız sayılıyor (uyarı).
    // Yeni üründe fiyat her zaman kullanılıyor, bu yoldan geçmiyor.
    const priceField = PRICE_FIELDS.find((p) => p.key === field)
    if (priceField && isUpdate && !ctx.prices[priceField.option]) {
      const cell = roundTurkishPriceToCents(raw.cells[field] ?? '')
      const current = priceField.field === 'PURCHASE' ? existingProduct!.purchaseCents : existingProduct!.saleCents
      if (cell && cell.cents !== current) unappliedPriceFields.push(priceField.field)
      continue
    }
    const parsed = parseTurkishNumber(raw.cells[field] ?? '')
    // Boş hücre her alanda "dokunma" (PRC-14). ERP çıktılarında fiyat sütunu
    // çoğu satırda boş geliyor; "temizle" sayılsaydı dosyanın yeniden
    // yüklenmesi fiyatları toplu ve geri dönülmez biçimde silerdi (fiyat
    // geçmişi yok, T224). Bilerek temizleme ürün formundan yapılır. `0` boş
    // değildir: `parseTurkishNumber` 0 döndürür ve fiyat sıfıra güncellenir.
    if (parsed === undefined) continue
    if (Number.isNaN(parsed)) {
      push(field, numberIssue(raw.cells[field] ?? '', 'Sayı olarak okunamadı'))
      continue
    }
    // FİYAT KURUŞA YUVARLANIYOR (PRC-15): ERP fiyatları 3-4 ondalıklı gelebiliyor
    // ve ürün fiyatı kuruşla tutuluyor. Önizleme ve uygulama bu tek değeri
    // kullanıyor (`data`). Yuvarlanan değer yine şemadan geçiyor: üst sınır,
    // eksi ve diğer kurallar aşılamıyor. Pozitif olup 0,00'a inen fiyat hata:
    // yazılsaydı "fiyatı bilinen, değeri sıfır" bir ürün olurdu (PRC-12).
    if (field !== 'minStock') {
      const cell = (raw.cells[field] ?? '').trim()
      const rounded = roundTurkishPriceToCents(cell)
      if (rounded?.changed) {
        if (rounded.cents === 0n) {
          push(field, `${cell} kuruşa yuvarlanınca 0,00 oluyor; fiyat en az 0,01 olmalı`)
          continue
        }
        data[field] = centsToNumber(rounded.cents)
        roundedPrices.push({ column: COLUMN_LABELS[field], from: cell, to: centsToTurkish(rounded.cents) })
        continue
      }
    }
    data[field] = parsed
  }

  const barcode = raw.cells.barcode?.trim() ?? ''
  if (barcode !== '') data.barcode = barcode

  const kind = parseBarcodeKind(raw.cells.barcodeKind ?? '')
  if (kind === null) push('barcodeKind', 'Barkod türü tanınmadı')
  else if (kind !== undefined) data.barcodeKind = kind

  const multiplier = parseTurkishNumber(raw.cells.qtyMultiplier ?? '')
  if (Number.isNaN(multiplier)) {
    push('qtyMultiplier', numberIssue(raw.cells.qtyMultiplier ?? '', 'Sayı olarak okunamadı'))
  } else if (multiplier !== undefined) data.qtyMultiplier = multiplier

  if (file.columns.includes('receiptQty')) {
    const cell = raw.cells.receiptQty ?? ''
    const received = parseTurkishNumber(cell)
    // Boş ya da 0: eklenecek bir şey yok, stok değişmiyor. 0 "boş" sayılmıyor,
    // ama sıfır eklemek de hiçbir şeyi değiştirmiyor; hata değil.
    if (received !== undefined && received !== 0) {
      if (Number.isNaN(received)) push('receiptQty', numberIssue(cell, 'Gelen miktar sayı olarak okunamadı'))
      else if (received < 0) push('receiptQty', 'Gelen miktar sıfırdan büyük olmalı; stok düşürmek için Giriş / Çıkış ekranını kullanın')
      else {
        const checked = qtySchema.safeParse(received)
        if (checked.success) data.receiptQty = received
        else push('receiptQty', checked.error.issues[0]?.message ?? 'Gelen miktar geçersiz')
      }
    }
  }

  // BARKOD ÇAKIŞMASI ÖNİZLEMEDE (T247). Eskiden önizleme bu satırları
  // "eklenecek" diye gösteriyor, kayıt anında barkodun başka ürüne ait olduğu
  // ortaya çıkıyordu. Ürünün kendi barkodu çakışma değil. Arşivli barkod
  // sayılmıyor: benzersizlik yalnız aktif barkodlarda (kısmi index).
  if (barcode !== '') {
    const owner = ctx.barcodeOwners.get(barcode)
    if (owner && owner.productId !== productId) {
      push('barcode', `Bu barkod başka bir üründe kayıtlı (stok kodu ${owner.sku})`)
    }
    if (ctx.sharedBarcodes.has(barcode)) {
      push('barcode', 'Bu barkod dosyada başka bir stok koduna da verilmiş')
    }
  }

  // Barkod İSTEĞE BAĞLI (PRD-19, T228): ürünün kimliği stok kodu. Sahte barkod
  // üretilmiyor. Barkodsuz satırda barkod türü ya da koli içi adet doluysa
  // satır hata: o değerler bir barkoda ait ve sessizce yok sayılsaydı kullanıcı
  // koli barkodunun kaydedildiğini sanırdı.
  if (barcode === '' && (data.barcodeKind !== undefined || data.qtyMultiplier !== undefined)) {
    push(
      data.barcodeKind !== undefined ? 'barcodeKind' : 'qtyMultiplier',
      'Barkod boş; barkod türü ve koli içi adet yalnız barkodla birlikte girilir',
    )
  }

  if (data.barcodeKind && data.qtyMultiplier !== undefined) {
    if (!multiplierMatchesKind(data.barcodeKind, data.qtyMultiplier)) {
      push('qtyMultiplier', 'Barkod türü ile çarpan uyuşmuyor')
    }
  }

  // Yeni üründe bu kural şemada; mevcut ürüne eklenecek barkodda birim DB'den
  // geliyor ve kayıt anında `addBarcode` reddederdi. Burada erken söyleniyor.
  const productUnit: Unit = data.unit ?? existingProduct?.unit ?? 'ADET'
  if (
    isUpdate &&
    data.qtyMultiplier !== undefined &&
    unitDecimals(productUnit) === 0 &&
    !Number.isInteger(data.qtyMultiplier)
  ) {
    push('qtyMultiplier', ADET_MULTIPLIER_MESSAGE)
  }

  // GELEN MİKTAR (PRD-26). Erken uyarılar; karar yazma anında `createMovement`'ta
  // (birim hassasiyeti T130, arşiv). Önizlemede söylenmeseydi ürün güncellenip
  // stok eklenmez, kullanıcı bunu ancak raporda görürdü.
  if (data.receiptQty !== undefined) {
    if (!qtyFitsUnit(data.receiptQty, productUnit)) {
      push('receiptQty', 'Bu ürün adetle sayılıyor; gelen miktar tam sayı olmalı')
    }
    if (existingProduct?.archived) push('receiptQty', 'Ürün arşivlenmiş; stok eklenmez')
    // Satırın deposu (PRD-26 ortak kural): dolu hücre o depo; boş hücre işletmenin kuralı.
    const depot = depotNameOf(raw.cells.depot)
    const depotIssue = depot === '' ? undefined : depotNameIssue(depot)
    if (depotIssue) push('depot', depotIssue)
    else if (depot !== '') data.depot = depot
  }

  // Şema doğrulaması: kayıt sırasında patlayacak her şey burada da patlasın.
  if (issues.length === 0) {
    const schemaIssues = isUpdate ? checkUpdate(data) : checkCreate(data)
    for (const issue of schemaIssues) {
      issues.push({ column: labelForPath(issue.path), message: issue.message })
    }
  }

  if (issues.length > 0) {
    return { rowNumber: raw.rowNumber, action: 'error', sku, name, issues }
  }

  // Değişecek fiyatlar yalnız UYGULANABİLİR satırda: hatalı satır yukarıda
  // döndü, sayılara girmiyor. Seçeneği kapalı fiyat `data`'da yok.
  const priceChanges: PriceChange[] = []
  if (isUpdate) {
    for (const p of PRICE_FIELDS) {
      const value = data[p.key]
      if (value === undefined || value === null) continue
      const to = centsOf(value)
      const from = p.field === 'PURCHASE' ? existingProduct!.purchaseCents : existingProduct!.saleCents
      if (to !== from) priceChanges.push({ field: p.field, from: centsText(from), to: centsToTurkish(to) })
    }
  }

  return {
    rowNumber: raw.rowNumber,
    action: isUpdate ? 'update' : 'create',
    sku,
    name,
    issues: [],
    data,
    ...(productId ? { productId, productVersion: existingProduct!.version } : {}),
    ...(roundedPrices.length > 0 ? { roundedPrices } : {}),
    ...(priceChanges.length > 0 ? { priceChanges } : {}),
    ...(unappliedPriceFields.length > 0 ? { unappliedPriceFields } : {}),
  }
}

function checkCreate(data: ParsedRow) {
  const parsed = createProductSchema.safeParse({
    sku: data.sku,
    name: data.name,
    ...(data.unit ? { unit: data.unit } : {}),
    ...(data.category ? { category: data.category } : {}),
    ...(data.brand ? { brand: data.brand } : {}),
    ...(data.imageUrl ? { imageUrl: data.imageUrl } : {}),
    ...(data.purchasePrice != null ? { purchasePrice: data.purchasePrice } : {}),
    ...(data.salePrice != null ? { salePrice: data.salePrice } : {}),
    ...(data.minStock !== undefined ? { minStock: data.minStock } : {}),
    barcodes: barcodesOf(data),
  })
  return parsed.success ? [] : issuesOf(parsed.error)
}

/**
 * Yeni ürünün barkod listesi: barkod yoksa BOŞ (PRD-19). Boş metinli bir barkod
 * göndermek şemada hata olurdu ya da boş barkod yazmaya çalışırdı. Önizleme
 * (`checkCreate`) ile kayıt (`createPayload`) aynı listeyi kullanıyor: ayrışsalar
 * önizlemenin geçtiği satır kayıtta patlardı.
 */
function barcodesOf(data: ParsedRow) {
  if (!data.barcode) return []
  return [
    {
      barcode: data.barcode,
      ...(data.barcodeKind ? { kind: data.barcodeKind } : {}),
      ...(data.qtyMultiplier !== undefined ? { qtyMultiplier: data.qtyMultiplier } : {}),
    },
  ]
}

function checkUpdate(data: ParsedRow) {
  // Önizlemede `data` yalnız KULLANILACAK fiyatları taşıyor (seçilmeyen hiç
  // okunmadı); hepsi şemadan geçmeli: eksi ya da üst sınırı aşan fiyat satır hatası (K5-a).
  const parsed = updateProductSchema.safeParse(
    updatePatch(data, { updatePurchasePrices: true, updateSalePrices: true }),
  )
  return parsed.success ? [] : issuesOf(parsed.error)
}

/**
 * Güncelleme yamasını üretir. Dosyada olmayan alan yamada da yok. Fiyat yalnız
 * seçeneği açıksa (PRC-16); varsayılan kapalı: çağıran unutursa fiyat yazılmıyor.
 */
function updatePatch(data: ParsedRow, prices: PriceUpdateOptions = NO_PRICE_UPDATES): Record<string, unknown> {
  // Boş ad mevcut adı koruyor (PRD-26; önizleme boş adı yalnız yeni üründe reddediyor).
  const patch: Record<string, unknown> = data.name !== '' ? { name: data.name } : {}
  // Birim yamada yok (B1): önizleme farklı birimi reddediyor, aynı birim değişiklik değil.
  if (data.category !== undefined) patch.category = data.category
  if (data.brand !== undefined) patch.brand = data.brand
  if (data.imageUrl !== undefined) patch.imageUrl = data.imageUrl
  if (prices.updatePurchasePrices && data.purchasePrice !== undefined) patch.purchasePrice = data.purchasePrice
  if (prices.updateSalePrices && data.salePrice !== undefined) patch.salePrice = data.salePrice
  if (data.minStock !== undefined) patch.minStock = data.minStock
  return patch
}

/** zod yolunu kullanıcıya gösterilecek sütun başlığına çevirir. */
function labelForPath(path: string): string {
  const head = path.split('.')[0] as keyof ParsedRow
  if (path.startsWith('barcodes')) {
    return path.includes('qtyMultiplier') ? COLUMN_LABELS.qtyMultiplier : COLUMN_LABELS.barcode
  }
  return COLUMN_LABELS[head] ?? path
}

interface ExistingProduct {
  id: string
  unit: Unit
  /**
   * Kayıtlı fiyatlar kuruş olarak (T224): "değişecek mi" kesin tamsayıyla
   * karşılaştırılıyor; veritabanının `numeric` metninden, kayan noktadan değil (INV-8).
   */
  purchaseCents: bigint | null
  saleCents: bigint | null
  /** Arşivli ürüne stok eklenmiyor (PRD-26); önizleme bunu baştan söylüyor. */
  archived: boolean
  /** Satırın PostgreSQL sürümü (`xmin`), önizleme anında (T171, K3; `PRODUCT_VERSION`). */
  version: string
}

/** `numeric(12,2)` metni ("12.50") → kuruş. Sütunun ölçeği sabit: her zaman iki ondalık. */
function numericCents(text: string | null): bigint | null {
  return text === null ? null : BigInt(text.replace('.', ''))
}

/**
 * Dosyadaki stok kodlarının mevcut ürünlerini TEK sorguyla okur: 2.000 satırlık
 * dosyada satır başına sorgu önizlemeyi saniyelerce uzatırdı.
 */
async function findExistingProducts(
  actor: Actor,
  skus: string[],
  barcodes: string[],
  options: ImportOptions,
): Promise<{
  products: Map<string, ExistingProduct>
  barcodeOwners: Map<string, { productId: string; sku: string }>
  /** Tam eşleşmeyen ve belirsiz kod → satır hatası (B2). */
  ambiguous: Map<string, string>
}> {
  if (skus.length === 0) return { products: new Map(), barcodeOwners: new Map(), ambiguous: new Map() }

  // Toplu sorgular, satır başına sorgu değil. Devrin tekli barkodu ve "üründe
  // hareket var mı" bilgisi artık okunmuyor: devir dosyadan planlanmıyor (PRD-26).
  const { rows, owners, ambiguous } = await withTenant(
    actor.tenantId,
    async (tx) => {
      // Dosyadaki barkodların aktif sahipleri (T247): çakışma önizlemede
      // söylensin. Yalnız aktif barkod: arşivli barkod yeniden kullanılabilir.
      const owners =
        barcodes.length === 0
          ? []
          : await tx
              .select({ barcode: productBarcodes.barcode, productId: products.id, sku: products.sku })
              .from(productBarcodes)
              .innerJoin(
                products,
                and(eq(products.tenantId, productBarcodes.tenantId), eq(products.id, productBarcodes.productId)),
              )
              .where(
                and(
                  eq(productBarcodes.tenantId, actor.tenantId),
                  inArray(productBarcodes.barcode, barcodes),
                  isNull(productBarcodes.archivedAt),
                ),
              )
      const rows = await tx
        .select({
          id: products.id,
          sku: products.sku,
          unit: products.unit,
          purchasePrice: products.purchasePrice,
          salePrice: products.salePrice,
          archivedAt: products.archivedAt,
          version: PRODUCT_VERSION,
        })
        .from(products)
        .where(and(eq(products.tenantId, actor.tenantId), inArray(products.sku, skus)))
      // BELİRSİZ KOD (B2, `sku-keys.ts`): Envanteri Güncelle ile aynı kural. Eskiden
      // "123" dosyası "00123" ürünü varken ikinci bir ürün açıyordu.
      const matched = new Set(rows.map((r) => r.sku))
      const ambiguous = await ambiguousSkus(
        tx,
        actor.tenantId,
        skus.filter((s) => !matched.has(s)),
      )
      return { rows, owners, ambiguous }
    },
    options.db,
  )
  const barcodeOwners = new Map(owners.map((o) => [o.barcode, { productId: o.productId, sku: o.sku }]))

  const bySku = new Map(
    rows.map((r) => [
      r.sku,
      {
        id: r.id,
        unit: r.unit as Unit,
        purchaseCents: numericCents(r.purchasePrice),
        saleCents: numericCents(r.salePrice),
        archived: r.archivedAt !== null,
        version: r.version,
      },
    ]),
  )
  return { products: bySku, barcodeOwners, ambiguous }
}

// ---------------------------------------------------------------------------
// UYGULAMA
// ---------------------------------------------------------------------------

export interface CommitResult {
  created: number
  updated: number
  failed: number
  /** Uygulanamayan satırlar. Önizlemedeki hatalar + kayıt sırasında çıkanlar. */
  errors: PreviewRow[]
  /** Açılış stoğu (T128): ürün sayımlarından ayrı, çünkü ürün yazılıp devir atlanabiliyor. */
  openings: { written: number; skipped: number; failed: number }
  /** Ürünü işlenmiş ama devri yazılmamış satırların açıklaması. */
  notices: RowNotice[]
}

export interface RowNotice {
  rowNumber: number
  sku: string
  name: string
  message: string
}

/**
 * Açılış stoğunun idempotency anahtarı: UUID v5 (RFC 9562), ad `tenant:ürün`.
 * Aynı ürün için her zaman aynı anahtar, yani içe aktarma ne kadar tekrar
 * çalıştırılırsa çalıştırılsın ürün başına en fazla bir içe aktarma devri
 * yazılıyor (INV-6, `movements_tenant_idem_uq`).
 *
 * AD ALANI DEĞİŞMEZ. Değişirse daha önce yazılmış devirler tanınmaz ve hareketsiz
 * kalmış ürünlerde ikinci kez yazılabilir.
 */
const OPENING_KEY_NAMESPACE = '5f3c2b1e-8a47-4d6e-9c21-7b0e4f1a6d38'

export function openingKey(tenantId: string, productId: string): string {
  return uuidV5(`${tenantId}:${productId}`, OPENING_KEY_NAMESPACE)
}

const OPENING_NOTE = 'Toplu içe aktarma: açılış stoğu'

/**
 * Önizlemede geçerli bulunan satırları uygular.
 *
 * TEK BÜYÜK TRANSACTION DEĞİL, SATIR SATIR. 800 satırlık bir aktarımda
 * 799'u yazıp sonuncuda geri almak, kullanıcıyı hiçbir ilerleme kaydetmeden
 * baştan başlatır — üstelik hata çoğu zaman tek bir bozuk satırdan geliyor.
 * Ürün ve barkodları kendi içinde atomik (`insertProduct` tek transaction),
 * yani yarım ürün oluşmuyor; atomik olmayan tek şey "dosyanın tamamı".
 *
 * ÖNİZLEMEDE GÖRÜLMEYEN HATA YİNE DE OLABİLİR: başka bir admin aradaki
 * saniyelerde aynı stok kodunu yaratmış olabilir. O satır rapora düşüyor,
 * aktarım devam ediyor.
 */
export async function commitImport(
  actor: Actor,
  preview: ImportPreview,
  options: ImportOptions = {},
): Promise<CommitResult> {
  requirePermission(actor, 'product:create')
  requirePermission(actor, 'barcode:create')
  // Mal kabulü (PRD-26) yalnız aktarım kaydıyla: hareketin tekrar anahtarı ve
  // aynı içerik onayı kayda bağlı. Bu yol satırları sessizce stoksuz yazsaydı
  // kullanıcı stoğun eklendiğini sanırdı.
  if (preview.rows.some((r) => r.data?.receiptQty !== undefined)) {
    throw new AppError('IMPORT_RECEIPT_REQUIRES_RUN', 'receipt rows need an import run')
  }

  const result: CommitResult = {
    created: 0,
    updated: 0,
    failed: 0,
    errors: preview.rows.filter((r) => r.action === 'error'),
    openings: { written: 0, skipped: 0, failed: 0 },
    notices: [],
  }
  result.failed = result.errors.length

  for (const row of preview.rows) {
    if (row.action === 'error' || !row.data) continue
    const outcome = await applyRow(actor, row, options)
    if (outcome.status !== 'DONE') {
      result.failed += 1
      result.errors.push({
        ...row,
        action: 'error',
        issues: [{ column: '', message: outcome.message ?? 'Beklenmeyen bir hata oluştu' }],
      })
      continue
    }
    if (row.action === 'create') result.created += 1
    else result.updated += 1

    if (outcome.opening) {
      result.openings[OPENING_COUNTER[outcome.opening.outcome]] += 1
      if (outcome.opening.message) {
        result.notices.push({
          rowNumber: row.rowNumber,
          sku: row.sku,
          name: row.name,
          message: outcome.opening.message,
        })
      }
    }
  }

  return result
}

const OPENING_COUNTER = { WRITTEN: 'written', SKIPPED: 'skipped', FAILED: 'failed' } as const

/**
 * Kesintiye uğramış (`IN_PROGRESS`) satırın veritabanına bakılarak verilen
 * kararı. `retry`: uygulanmadığı kanıtlandı, yeniden denenebilir. Değilse
 * `status` (varsayılan UNCERTAIN): yalnız uygulandığı KANITLANAN satır DONE olur.
 */
export type RowVerdict =
  | { retry: true }
  | {
      retry: false
      status?: 'DONE' | 'UNCERTAIN'
      message?: string
      productId?: string
      /** Stok adımının KANITLANAN sonucu (mal kabulünde hareket var ya da yok). */
      opening?: ImportOpeningOutcome
    }

/** Tek satırın uygulanmasının sonucu. Toplu aktarım kaydı (T171) bunu satıra yazıyor. */
export interface RowOutcome {
  /** `DONE`: ürün yazıldı. `CONFLICT`: önizlemeden sonra başkası değiştirdi (K3). */
  status: 'DONE' | 'FAILED' | 'CONFLICT'
  productId?: string
  /** Ürün yazılamadıysa nedeni. */
  message?: string
  /**
   * Stok adımının sonucu: mal kabulü (PRD-26) ya da eski kayıtlarda açılış stoğu.
   * Satırda `opening_outcome` sütununa yazılıyor; ürün yazılamadıysa yok (denenmedi).
   */
  opening?: { outcome: ImportOpeningOutcome; message?: string }
}

/**
 * Mal kabulü satırının önizlemede kurulan depo planı (PRD-26 ortak kural):
 * `depotId` mevcut depo (ya da onayda açılıp yazılan), `depotKey`/`depotName`
 * onayda açılacak depo, `receiptSkip` depo belirlenemedi (stok eklenmiyor).
 * Hiçbiri yoksa deposuz işletme: stok atanmamış (DAT-23).
 */
export type ReceiptRowData = ParsedRow & {
  depotId?: string
  depotKey?: string
  depotName?: string
  receiptSkip?: boolean
  /** Atlamanın nedeni, varsayılandan (depo belirlenemedi) farklıysa: arşivli depo (T226). */
  receiptSkipReason?: string
}

/**
 * Mal kabulü hareketinin idempotency anahtarı: UUID v5, ad `aktarım:satır`.
 * Aynı satır iki kez işlenirse (kesinti sonrası yeniden deneme, iki işleyici)
 * ikinci hareket yazılmıyor (INV-6). Yeni bir aktarım yeni anahtarlar alıyor:
 * aynı içeriği yeniden uygulamak bu yüzden sunucuda açık onay istiyor.
 *
 * AD ALANI DEĞİŞMEZ: değişirse yarıda kalmış bir aktarımın yazılmış satırları
 * tanınmaz ve stok ikinci kez eklenebilir.
 */
const RECEIPT_KEY_NAMESPACE = '9d2e6b47-3c81-4f5a-b0e7-6a1c4d8f2e93'

export function receiptKey(runId: string, rowNumber: number): string {
  return uuidV5(`${runId}:${rowNumber}`, RECEIPT_KEY_NAMESPACE)
}

const RECEIPT_NOTE = 'Toplu mal kabul (dosya aktarımı)'

/**
 * Stoğu eklenemeyen satırın yönlendirmesi. "Dosyayı yeniden yükleyin" DENMİYOR:
 * mal kabulü ekliyor, yeniden yükleme eklenmiş satırları ikinci kez ekler.
 */
export const RECEIPT_RETRY_HINT =
  'Bu ürünün stoğunu Giriş / Çıkış ekranından ekleyin; dosyanın tamamını yeniden yüklemek diğer satırları ikinci kez ekler.'

export interface ApplyRowOptions extends Omit<ImportOptions, 'priceUpdates'> {
  /**
   * Güncellemede önizleme anındaki sürümü şart koş (K3). Aktarım kaydı (T171)
   * veriyor; eski tek istekli `commitImport` vermiyor, çünkü o önizlemeyi
   * yazımdan hemen önce yeniden hesaplıyordu.
   */
  checkVersion?: boolean
  /** Satırın ait olduğu aktarım kaydı (T224): fiyat geçmişi satırı ona bağlanıyor. */
  importRunId?: string
  /**
   * Mevcut ürünün fiyatını yazma izni (T224, PRC-16): yalnız aktarım işleyicisinin
   * kira yenilemesi üretiyor (`run-grant.ts`). Seçenek düz parametre olarak
   * alınmıyor: alınsaydı çağıran onayı hiç görmeden fiyat yazdırabilirdi. Taklit
   * nesne ya da başka kaydın onayı fiyatı kapalı bırakıyor.
   */
  priceGrant?: RunPriceGrant
  /** Fiyat geçmişinin kaynağı; Envanteri Güncelle `INVENTORY_IMPORT` veriyor (PRD-26). */
  priceChangeSource?: 'PRODUCT_IMPORT' | 'INVENTORY_IMPORT'
}

/**
 * Önizlemede geçerli bulunmuş TEK satırı uygular: ürün, gerekirse barkod, sonra
 * açılış stoğu. Hiçbir hatayı dışarı atmıyor; sonucu söylüyor.
 *
 * Ürün işi başarısızsa devir DENENMİYOR: barkod başka bir ürüne aitse devir o
 * ürüne yazılırdı. Devir yazılamazsa ürün işi geri alınmıyor (satır satır
 * ilkesi); sonuç notu ne olduğunu söylüyor, tekrar çalıştırma eksik devri
 * tamamlıyor (DAT-18: idempotency anahtarı ürün başına sabit).
 */
export async function applyRow(
  actor: Actor,
  row: PreviewRow,
  options: ApplyRowOptions = {},
): Promise<RowOutcome> {
  const data = row.data!
  const step = await applyProductStep(actor, row, options)
  if ('failed' in step) return step.failed
  const { productId } = step

  if (data.receiptQty !== undefined) {
    return { status: 'DONE', productId, opening: await writeReceipt(actor, row, productId, options) }
  }
  // Yalnız yeni sürümden önce başlamış kayıtların satırları (PRD-26, K1).
  if (!row.opening) return { status: 'DONE', productId }
  return { status: 'DONE', productId, opening: await writeOpening(actor, row, row.opening, productId, options) }
}

/**
 * SATIRIN ÜRÜN ADIMI: yeni ürün ya da güncelleme ve barkod. Ürün aktarımı ve
 * Envanteri Güncelle (PRD-26, Dilim 2) aynı adımı kullanıyor: fiyat seçenekleri
 * yalnız kira onayından, kira kontrolü ve sürüm şartı aynı; ikinci bir kopya
 * bir gün ayrışırdı. Kira kaybını dışarı atıyor (satır başlamadı); diğer
 * hatalarda satırın sonucunu döndürüyor.
 */
export async function applyProductStep(
  actor: Actor,
  row: PreviewRow,
  options: ApplyRowOptions = {},
): Promise<{ productId: string } | { failed: RowOutcome }> {
  const data = row.data!
  // Fiyat geçmişinde kaynak "ürün aktarımı" ve aktarım kaydı (T224); fiyat ve
  // geçmiş satırı `insertProduct`/`patchProduct`'ın tek transaction'ında.
  // Kayıtlı aktarımda ürün yazımı kiraya bağlı (`leaseGuard`): iptal edilmiş
  // kayıt ya da kirayı kaybetmiş işleyici ürünü yazamıyor.
  const guard = leaseGuard(
    options.priceGrant,
    options.importRunId,
    row.action === 'create' ? undefined : row.productId,
  )
  const history = {
    db: options.db,
    priceChangeSource: options.priceChangeSource ?? ('PRODUCT_IMPORT' as const),
    ...(options.importRunId ? { priceChangeImportRunId: options.importRunId } : {}),
    ...(guard ? { guard } : {}),
  }
  let productId: string
  try {
    if (row.action === 'create') {
      // Yeni ürün dosyadaki geçerli fiyatlarıyla açılıyor; seçeneklerden bağımsız (PRC-16).
      productId = await insertProduct(actor, createPayload(data), history)
    } else {
      // Mevcut üründe fiyat yalnız bu kaydın onayıyla; onaysız çağrıda (`commitImport`) hiç.
      const prices = grantedPrices(options.priceGrant, options.importRunId)
      await patchProduct(actor, row.productId!, updatePatch(data, prices), {
        ...history,
        ...(options.checkVersion && row.productVersion ? { expectedVersion: row.productVersion } : {}),
      })
      productId = row.productId!
      // Barkod verilmişse ve üründe yoksa ekleniyor. Var olanı
      // güncellemek YOK: bir barkodun hangi ürüne ait olduğunu
      // değiştirmek toplu dosyayla yapılacak bir iş değil.
      if (data.barcode) {
        const failed = await attachOrExplain(actor, row, options)
        if (failed) return { failed }
      }
    }
  } catch (err) {
    // Kira kaybı satırın sonucu değil: satır hiç başlamadı. `runChunk` onu
    // işlenmemiş olarak geri koyuyor; `FAILED` yazılsaydı rapor yanlış olurdu.
    if (err instanceof AppError && err.code === 'IMPORT_RUN_LEASE_LOST') throw err
    // Çakışma ayrı: dosyada hata yok, başkası önizlemeden sonra davrandı.
    // "Yeni" satırda aynı stok kodu arada açıldıysa da çakışma; sessizce
    // güncellemeye dönüşmüyor.
    const conflict =
      options.checkVersion &&
      err instanceof AppError &&
      (err.code === 'PRODUCT_CHANGED' || (row.action === 'create' && err.code === 'SKU_EXISTS'))
    return { failed: { status: conflict ? 'CONFLICT' : 'FAILED', message: messageOf(err) } }
  }
  return { productId }
}

/**
 * MAL KABULÜ (PRD-26): gelen miktarı TEK YAZMA KAPISINDAN `PURCHASE` olarak
 * ekler; depo, kilit, birim hassasiyeti ve idempotency `createMovement`'ta.
 * Ürün yazımından SONRA çağrılıyor: satır ürün yazımıyla başlamış sayılıyor,
 * stok adımı burada tamamlanıyor ya da sonucu söyleniyor.
 *
 * FİYAT (K7): hareketin birim fiyatı ürün adımından SONRAKİ alış fiyatı, yani
 * seçenek açıksa dosyadaki yeni fiyat, kapalıysa üründe kayıtlı fiyat. Seçilmemiş
 * dosya fiyatı deftere girmiyor: girseydi liste fiyatından saparak sebep isteyecek
 * (PRC-03) ve kullanıcının seçmediği bir fiyat deftere yazılacaktı. Fiyat yoksa
 * hareket fiyatsız (`PURCHASE`'ta fiyat zorunlu değil). Envanter değeri ürünün
 * alış fiyatından hesaplanıyor (PRC-12), hareketin fiyatından değil.
 *
 * KİRA: hareket de kiraya bağlı (`leaseGuard`, T254). Kira ürün yazıldıktan sonra
 * kaybedildiyse satır işlenmemiş sayılamaz (ürün değişti); stok sonucu FAILED ve
 * mesaj bunu söylüyor. Hiçbir hatayı dışarı atmıyor.
 */
async function writeReceipt(
  actor: Actor,
  row: PreviewRow,
  productId: string,
  options: ApplyRowOptions,
): Promise<NonNullable<RowOutcome['opening']>> {
  const done = row.action === 'create' ? 'Ürün eklendi' : 'Ürün güncellendi'
  const data = row.data as ReceiptRowData
  const failed = (reason: string) => ({ outcome: 'FAILED' as const, message: `${done}; ${reason}. ${RECEIPT_RETRY_HINT}` })
  // Depo belirlenemedi (çok depo, boş Ambar): önizlemenin söylediği gibi stok eklenmiyor.
  if (data.receiptSkip) {
    const reason = data.receiptSkipReason ?? 'depo belirlenemedi (işletmede birden fazla depo var, Ambar hücresi boş)'
    return { outcome: 'SKIPPED', message: `${done}; stok eklenmedi: ${reason}. ${RECEIPT_RETRY_HINT}` }
  }
  if (!options.importRunId) {
    return failed(`stok eklenmedi: ${messageOf(new AppError('IMPORT_RECEIPT_REQUIRES_RUN', 'no import run'))}`)
  }
  const guard = leaseGuard(options.priceGrant, options.importRunId)
  try {
    const unitPrice = await purchasePriceOf(actor, productId, options.db)
    await createMovement(
      actor,
      {
        idempotencyKey: receiptKey(options.importRunId, row.rowNumber),
        productId,
        qty: data.receiptQty,
        reason: 'PURCHASE',
        ...(unitPrice !== null ? { unitPrice } : {}),
        ...(data.depotId ? { depotId: data.depotId } : {}),
        note: RECEIPT_NOTE,
        clientCreatedAt: new Date().toISOString(),
      },
      { db: options.db, importRunId: options.importRunId, ...(guard ? { guard } : {}) },
    )
    // Aynı anahtarla yazılmış hareket (`duplicate`) de bu satırın kendi hareketi.
    return { outcome: 'WRITTEN' }
  } catch (err) {
    if (err instanceof AppError && err.code === 'IMPORT_RUN_LEASE_LOST') {
      return failed('aktarım durdurulduğu için stok eklenmedi')
    }
    return failed(`stok eklenmedi: ${messageOf(err)}`)
  }
}

/** Ürünün ŞU ANKİ alış fiyatı: hareket liste fiyatıyla aynı değeri taşısın (sapma yok). */
async function purchasePriceOf(actor: Actor, productId: string, db?: Db): Promise<number | null> {
  const [row] = await withTenant(
    actor.tenantId,
    (tx) =>
      tx
        .select({ purchasePrice: products.purchasePrice })
        .from(products)
        .where(and(eq(products.tenantId, actor.tenantId), eq(products.id, productId))),
    db,
  )
  return row?.purchasePrice == null ? null : Number(row.purchasePrice)
}

/**
 * Açılış stoğunu TEK YAZMA KAPISINDAN yazar (DAT-02): fiyat kuralı (PRC-05),
 * birim hassasiyeti (T130), kilit ve idempotency `createMovement`'ta.
 *
 * `requireFirstMovement`: ürünün hareketi varsa devir yazılmıyor, ürün
 * bilgisi yine güncellenmiş oluyor. Kontrol önizlemede değil kilit altında:
 * önizleme ile onay arasında satış girilmiş olabilir.
 */
async function writeOpening(
  actor: Actor,
  row: PreviewRow,
  plan: OpeningPlan,
  productId: string,
  options: ImportOptions,
): Promise<NonNullable<RowOutcome['opening']>> {
  const done = row.action === 'create' ? 'Ürün eklendi' : 'Ürün güncellendi'
  try {
    const written = await createMovement(
      actor,
      {
        idempotencyKey: openingKey(actor.tenantId, productId),
        // Tekli barkod yoksa ürün kimliği (DAT-22): ürün az önce bu satırın
        // yazdığı ürün, kiracı içinde çözülüyor. Anahtar ürüne bağlı, barkoda
        // değil: aynı devir bir kez barkodla bir kez kimlikle gelse de tek yazılır.
        ...(plan.barcode ? { barcode: plan.barcode } : { productId }),
        qty: plan.qty,
        reason: 'OPENING',
        unitPrice: plan.unitPrice,
        note: OPENING_NOTE,
        clientCreatedAt: new Date().toISOString(),
      },
      { db: options.db, requireFirstMovement: true },
    )
    if (written.duplicate) {
      return {
        outcome: 'SKIPPED',
        message: `${done}, devir daha önce yazılmış (${formatQty(Math.abs(written.delta), plan.unit)}); dosyadaki değer yazılmadı`,
      }
    }
    return { outcome: 'WRITTEN' }
  } catch (err) {
    if (err instanceof AppError && err.code === 'PRODUCT_HAS_MOVEMENTS') {
      return { outcome: 'SKIPPED', message: `${done}, devir atlandı: üründe hareket var` }
    }
    // Birden çok depolu işletmede devrin deposu bilinmiyor (DAT-23). Ürün
    // dosyasında depo sütunu yok; depo bazlı stok envanter dosyasıyla giriliyor
    // (T218). Sonuç SKIPPED (T234, K2): önizleme bunu "atlanacak" diye
    // söylüyor, rapor da "atlandı" demeli. Karar yine burada, yazma anında:
    // önizlemeden sonra ikinci depo açıldıysa devir yine yazılmıyor ve rapor
    // gerçek sonucu söylüyor. Yalnız bu neden SKIPPED; diğer hatalar FAILED.
    if (err instanceof AppError && err.code === 'DEPOT_REQUIRED') {
      return { outcome: 'SKIPPED', message: `${done}, devir atlandı: ${MULTI_DEPOT_OPENING_MESSAGE}` }
    }
    return { outcome: 'FAILED', message: `${done}, devir yazılamadı: ${messageOf(err)}` }
  }
}

function createPayload(data: ParsedRow): Record<string, unknown> {
  return {
    sku: data.sku,
    name: data.name,
    ...(data.unit ? { unit: data.unit } : {}),
    ...(data.category ? { category: data.category } : {}),
    ...(data.brand ? { brand: data.brand } : {}),
    ...(data.imageUrl ? { imageUrl: data.imageUrl } : {}),
    ...(data.purchasePrice != null ? { purchasePrice: data.purchasePrice } : {}),
    ...(data.salePrice != null ? { salePrice: data.salePrice } : {}),
    ...(data.minStock !== undefined ? { minStock: data.minStock } : {}),
    barcodes: barcodesOf(data),
  }
}

/**
 * Güncellemede barkodu ekler; eklenemezse satırın DOĞRU sonucunu döndürür (T247).
 *
 * Ürün bilgisi ayrı transaction'da yazılmış oluyor (`patchProduct`). Eskiden
 * barkod hatası dış `catch`'e düşüp satır "yazılamadı" görünüyordu; ürün ise
 * değişmişti, rapor yanlış söylüyordu. Önizleme çakışmayı artık yakalıyor; buraya
 * yalnız önizlemeden SONRA başkasının aynı barkodu eklemesi düşüyor, bu yüzden
 * kayıtlı aktarımda `CONFLICT`. Devir DENENMİYOR: devrin barkodu bu barkod
 * olabilir ve o artık başka ürünün; yazılsaydı stok yanlış ürüne girerdi.
 */
async function attachOrExplain(
  actor: Actor,
  row: PreviewRow,
  options: ApplyRowOptions,
): Promise<RowOutcome | undefined> {
  try {
    await attachIfMissing(actor, row, options)
    return undefined
  } catch (err) {
    const taken = err instanceof AppError && err.code === 'BARCODE_EXISTS'
    return {
      status: taken && options.checkVersion ? 'CONFLICT' : 'FAILED',
      productId: row.productId!,
      message: `Ürün bilgisi güncellendi; barkod eklenemedi: ${messageOf(err)}${row.opening ? ' Devir yazılmadı.' : ''}${row.data?.receiptQty !== undefined ? ` Stok eklenmedi. ${RECEIPT_RETRY_HINT}` : ''}`,
    }
  }
}

async function attachIfMissing(
  actor: Actor,
  row: PreviewRow,
  options: ApplyRowOptions,
): Promise<void> {
  const current = await listBarcodes(actor, row.productId!, options)
  if (current.some((b) => b.barcode === row.data!.barcode && b.archivedAt === null)) return

  await addBarcode(
    actor,
    row.productId!,
    {
      barcode: row.data!.barcode,
      ...(row.data!.barcodeKind ? { kind: row.data!.barcodeKind } : {}),
      ...(row.data!.qtyMultiplier !== undefined
        ? { qtyMultiplier: row.data!.qtyMultiplier }
        : {}),
    },
    // Değişiklik geçmişinde (T245) kaynak ve aktarım kaydı, ürün adımıyla aynı.
    {
      db: options.db,
      priceChangeSource: options.priceChangeSource ?? ('PRODUCT_IMPORT' as const),
      ...(options.importRunId ? { priceChangeImportRunId: options.importRunId } : {}),
    },
  )
}

/**
 * Hatayı kullanıcıya gösterilecek Türkçe metne çevirir.
 *
 * `AppError` olmayan bir hata geldiğinde iç ayrıntı sızmasın diye genel bir
 * cümleye düşüyoruz.
 *
 * GÜNLÜĞE HAM HATA YAZILMIYOR (T171 güvence 7, T204): Drizzle'ın hata mesajı
 * sorgu parametrelerini, PostgreSQL'in "Failing row contains" ayrıntısı satır
 * değerlerini taşıyor; içe aktarılan alış fiyatları ve barkodlar günlüğe
 * düşerdi (INV-10). Yalnız hata sınıfı, SQLSTATE ve constraint adı yazılıyor.
 * Envanter aktarımı (T218) da aynı kuralla raporluyor.
 */
export function messageOf(err: unknown): string {
  if (err instanceof AppError) return errorText(err.code, err.details)
  console.error('[import] beklenmeyen hata', {
    type: err instanceof Error ? err.name : typeof err,
    code: pgErrorCode(err),
    constraint: pgConstraint(err),
  })
  return 'Beklenmeyen bir hata oluştu'
}

/**
 * Örnek şablon satırları. Boş bir şablon indirmek, kullanıcıya sütunların
 * ne beklediğini göstermiyor — özellikle koli çarpanı gibi kavramlarda.
 */
export function templateRows(): Record<string, string | number>[] {
  return [
    {
      'Stok Kodu': 'KAL-001',
      'Ürün Adı': 'Kırmızı Tükenmez Kalem',
      Kategori: 'Yazı Gereçleri',
      Marka: 'Örnek Marka',
      Birim: 'Adet',
      'Kritik Seviye': 20,
      'Alış Fiyatı': 3.5,
      'Satış Fiyatı': 5,
      Barkod: '8690000000011',
      'Barkod Türü': 'Tekli',
      'Koli İçi Adet': 1,
      // Mal kabulü (PRD-26): mevcut stoğa eklenir, ürünün biriminde (adet tam
      // sayı). Boş hücre stoğu değiştirmez (ikinci örnek satır).
      'Gelen Miktar': 120,
      'Görsel URL': 'https://ornek-tedarikci.com/gorseller/kal-001.jpg',
    },
    {
      'Stok Kodu': 'KAL-002',
      'Ürün Adı': '12’li Kalem Kolisi',
      Kategori: 'Yazı Gereçleri',
      Marka: 'Örnek Marka',
      Birim: 'Adet',
      'Kritik Seviye': 5,
      'Alış Fiyatı': 38,
      'Satış Fiyatı': 55,
      Barkod: '8690000000028',
      'Barkod Türü': 'Koli',
      'Koli İçi Adet': 12,
    },
  ]
}
