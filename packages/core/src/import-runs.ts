import {
  AppError,
  IMPORT_ROW_STATUSES,
  type ImportOpeningOutcome,
  type ImportRowStatus,
  type ImportRunKind,
  type ImportRunStatus,
  PRODUCT_CHANGE_FIELD_VALUES,
  type BarcodeKind,
  type ProductChangeField,
  type ProductPriceField,
  type Unit,
} from '@stok/shared'
import { createHash, randomUUID } from 'node:crypto'
import {
  type Db,
  type Tx,
  depots,
  importRunRows,
  importRuns,
  isUniqueViolation,
  productChanges,
  productPriceChanges,
  products,
  stockMovements,
  withTenant,
} from '@stok/db'
import { and, asc, desc, eq, inArray, isNotNull, isNull, lt, ne, not, or, sql } from 'drizzle-orm'
import { z } from 'zod'
import { type Actor, canSeePrices, requirePermission } from './authz'
import type { SheetColumn } from './excel'
import { type RunPriceGrant, issueRunPriceGrant } from './run-grant'
import {
  type OpeningPlan,
  type PreviewRow,
  type PriceChange,
  type NewDepotsPlan,
  type PriceUpdateOptions,
  RECEIPT_RETRY_HINT,
  type ReceiptRowData,
  type RowAction,
  type RowOutcome,
  type RowVerdict,
  applyRow,
  importNotices,
  openingKey,
  previewImport,
  rawRowSchema,
  receiptKey,
} from './import'
import { formatScaled, parseScaled, scaledFromNumber } from './numeric'
import { parseTurkishNumber } from './sheet'
import {
  INVENTORY_COLUMN_LABELS,
  INVENTORY_FIELDS,
  INVENTORY_HEADER_LIMIT,
  INVENTORY_PRODUCT_FIELDS,
  INVENTORY_REQUIRED_FIELDS,
  INVENTORY_UNREAD_COLUMNS_LIMIT,
  type InventoryField,
  type RawInventoryRow,
} from './inventory-file'
import {
  applyInventoryRow,
  inventoryKey,
  previewInventory,
  rawInventoryRowSchema,
  resolveRunDepots,
  verifyInventoryRow,
} from './inventory-import'
import {
  COLUMN_LABELS,
  IMPORT_FIELDS,
  IMPORT_FILE_BYTES_LIMIT,
  IMPORT_HEADER_LIST_LIMIT,
  IMPORT_HEADER_TEXT_LIMIT,
  IMPORT_ROW_LIMIT,
  type ImportField,
  PRODUCT_REQUIRED_FIELDS,
  type ParsedRow,
  type RawRow,
} from './product-file'
import { PRODUCT_VERSION, type ProductChangeItem } from './products'
import { parseOrThrow } from './validate'

/**
 * ============================================================================
 * T171 — TOPLU ÜRÜN AKTARIMI KAYDI: yükle → önizle → aktar (ilerleme, iptal) → sonuç
 *
 * Neden bir kayıt var: 20.000 satır ne tek isteğe sığıyor (gövde ve süre
 * sınırları) ne de istemcide güvenle tutulabiliyor (önizleme yanıtı on MB'larca).
 * Satırlar tarayıcıdan küçük parçalarla geliyor, önizleme bütün dosya üzerinden
 * bir kez hesaplanıyor ve aktarım kısa, süre bütçeli parçalarla ilerliyor.
 * Arka plan işçisi YOK: parçaları kullanıcının tarayıcısı sürüyor; sekme
 * kapanırsa aktarım durur, yapılanlar kalır (ürün kapsamı: duraklat/devam yok).
 *
 *   startImportRun        UPLOADING   kayıt açılır, eski kayıtlar temizlenir
 *   appendImportRows      UPLOADING   ham satırlar parça parça
 *   finalizeImportPreview PREVIEWED   önizleme: ürün ve stok DEĞİŞMEZ
 *   beginImportRun        RUNNING     kullanıcı onayladı
 *   processImportChunk    RUNNING     birkaç saniyelik satır grubu
 *   cancelImportRun       CANCELLED   yeni satır başlamaz, yapılanlar korunur
 *
 * GÜVENCELER
 *
 *   Satır sınırı   İptal ve kesinti yalnız satırlar ARASINDA etki ediyor. Bir
 *                  satırın işi: ürün (kendi transaction'ı) → açılış stoğu
 *                  (`createMovement`, kendi transaction'ı) → sonuç. Üçünü tek
 *                  transaction'a almak, defterin tek yazma kapısına (INV-3/5/6)
 *                  dışarıdan transaction sokmak demekti.
 *   Mükerrer devir Açılış stoğunun idempotency anahtarı ürün başına sabit
 *                  (DAT-18); aynı satır iki kez işlense de ikinci devir yazılmaz.
 *   Çakışma (K3)   Güncelleme önizleme anındaki ürün sürümünü şart koşuyor.
 *   Kesinti        Sonucu yazılamamış satır `IN_PROGRESS` kalıyor; sonraki
 *                  parça onu veritabanına bakarak çözüyor: uygulanmadığı
 *                  kanıtlanırsa yeniden dener, kanıtlanamazsa `UNCERTAIN` der.
 *                  Yanlış "başarılı" ya da "başarısız" yazılmıyor (güvence 5).
 *   Kira (T5)      Uzun süre tutulan kilit yok; iptal hiçbir şeyi beklemiyor.
 *                  Kirayı bir kimlik (`lease_token`) tutuyor: aynı aktarımı iki
 *                  işleyici aynı anda işlemiyor, kirası elinden alınan işleyici
 *                  bir sonraki satırda duruyor.
 * ============================================================================
 */

/** Geçici aktarım kayıtlarının saklanma süresi (K4). Sonra bütün satırlarıyla siliniyor. */
export const IMPORT_RUN_RETENTION_DAYS = 30
/** Yüklemesi yarıda kalmış (UPLOADING) kayıt bu kadar sonra siliniyor; önizlenmemiş ham veri bekletilmiyor. */
export const IMPORT_UPLOAD_ABANDON_HOURS = 24
/** Parça işleyicinin kirası. Düşen işleyicinin kirası bu süre sonunda kendiliğinden bitiyor. */
export const IMPORT_LEASE_SECONDS = 30
/**
 * `IN_PROGRESS` bir satır ancak bu kadar eskiyse "kesintiye uğradı" sayılıyor.
 * Kiradan uzun: kirası bitmiş ama veritabanında takılı kalmış bir işleyici o
 * satırı hâlâ yazıyor olabilir; doğrulama erken yapılsaydı henüz yazılmamış
 * ürünü "yazılmadı" sayıp satırı ikinci kez işletirdi.
 */
export const IMPORT_STALE_CLAIM_SECONDS = 120
/**
 * Bir parça isteğinin satır işleme süresi. Barındırmanın istek süre sınırının
 * çok altında. Kısa tutuldu: aynı sekmenin sunucu eylemleri sırayla gidiyor,
 * yani iptal en kötü bu kadar bekliyor ve ilerleme çubuğu bu aralıkla
 * güncelleniyor. Parça başına sabit maliyet (kira, sayım) birkaç ms.
 */
export const IMPORT_CHUNK_BUDGET_MS = 2_000
/** Tek çağrıda eklenebilecek en fazla ham satır; tarayıcı ≈2 MiB'lık parçalar gönderiyor. */
export const IMPORT_APPEND_MAX_ROWS = 5_000
/** Önizleme ve sonuç ekranında gösterilen sorunlu satır sayısı; tamamı raporda. */
export const IMPORT_SAMPLE_SIZE = 50

export interface ImportRunOptions {
  db?: Db
}

export interface ImportChunkOptions extends ImportRunOptions {
  budgetMs?: number
  /**
   * Bu parçada en fazla kaç satır. Ölçüm ve testler için: süre bütçesine bağlı
   * bir test makinenin hızına göre farklı sonuç verirdi (T109 dersi).
   */
  maxRows?: number
}

function requireImport(actor: Actor): void {
  requirePermission(actor, 'product:create')
  requirePermission(actor, 'barcode:create')
}

const runIdSchema = z.string().uuid()

function runIdOf(raw: string): string {
  const parsed = runIdSchema.safeParse(raw)
  // Bozuk kimlik NOT_FOUND: PostgreSQL'e gitseydi 22P02 olarak patlardı.
  if (!parsed.success) throw new AppError('NOT_FOUND', 'import run not found', { runId: raw })
  return parsed.data
}

const notFound = (runId: string) => new AppError('NOT_FOUND', `import run ${runId} not found`, { runId })
const wrongState = (runId: string, status: string) =>
  new AppError('IMPORT_RUN_STATE', `import run ${runId} is ${status}`, { runId, status })

// ---------------------------------------------------------------------------
// TEMİZLİK (K4)
// ---------------------------------------------------------------------------

/**
 * Kiracının süresi dolmuş aktarım kayıtlarını siler; satırlar `ON DELETE CASCADE`.
 *
 * Yalnız `import_runs`'a dokunuyor: silme yapı gereği gerçek veriye (ürün,
 * barkod, hareket, `current_stock`) ulaşamaz. Kiracı kapsamı RLS'ten de geliyor
 * (çağıran `withTenant` içinde).
 *
 * DEFTERE BAĞLI AKTARIM SİLİNMİYOR. Envanter hareketleri `import_run_id` ile
 * kendi aktarımını gösteriyor ("bu sayım hangi dosyadan geldi"). O kayıt
 * silinseydi kaynak bilgisi kaybolurdu; yabancı anahtar da silmeyi reddeder ve
 * bütün temizlik o kiracı için patlardı. Bu yüzden bağlı kayıtlar baştan
 * atlanıyor.
 *
 * BAŞLAMIŞ ENVANTER AKTARIMININ BAŞLIĞI DA SİLİNMİYOR (T218, K3), hiç hareket
 * yazmamış olsa bile: aynı içerik uyarısı ve son dosya bilgisi onu okuyor.
 * Silinseydi aylar önceki dosya yeniden yüklendiğinde uyarı çıkmaz, arada
 * girilen satışlar sessizce geri alınırdı. Ham satırları 30 gün sonra
 * siliniyor: başlık küçük, satırlar binlerce.
 *
 * FİYAT GEÇMİŞİNE BAĞLI AKTARIM DA SİLİNMİYOR (T224, D3): geçmiş satırı
 * `import_run_id` ile dosyasını gösteriyor; yabancı anahtar silmeyi de
 * reddederdi. Yalnız BAŞLIK kalıyor: bitmiş (DONE/CANCELLED) böyle bir aktarımın
 * ham satırları 30 gün sonra siliniyor. Satırlar alış fiyatı taşıyor (S21) ve her
 * aktarımda 20.000'e kadar; değişikliğin kendisi zaten geçmişte duruyor.
 */
export async function pruneImportRuns(tx: Tx, tenantId: string): Promise<number> {
  const expired = lt(importRuns.createdAt, sql`now() - make_interval(days => ${IMPORT_RUN_RETENTION_DAYS})`)
  // Başlamış envanter aktarımı ve başlamış MAL KABULÜ (içerik izi dolu ürün
  // aktarımı, PRD-26): aynı içerik uyarısı başlığı okuyor. Mal kabulünün
  // hareketleri de kayda bağlı; başlık zaten kalıyordu, ham satırları (alış
  // fiyatı taşıyorlar, S21) artık 30 gün sonra siliniyor.
  const keptInventory = and(
    isNotNull(importRuns.startedAt),
    or(eq(importRuns.kind, 'INVENTORY'), isNotNull(importRuns.contentHash)),
  )
  const priceLinked = sql`EXISTS (
        SELECT 1 FROM ${productPriceChanges}
         WHERE ${productPriceChanges.tenantId} = ${importRuns.tenantId}
           AND ${productPriceChanges.importRunId} = ${importRuns.id}
      )`
  const deleted = await tx
    .delete(importRuns)
    .where(
      and(
        eq(importRuns.tenantId, tenantId),
        sql`NOT EXISTS (
              SELECT 1 FROM ${stockMovements}
               WHERE ${stockMovements.tenantId} = ${importRuns.tenantId}
                 AND ${stockMovements.importRunId} = ${importRuns.id}
            )`,
        sql`NOT ${priceLinked}`,
        not(keptInventory!),
        or(
          expired,
          and(
            eq(importRuns.status, 'UPLOADING'),
            lt(importRuns.createdAt, sql`now() - make_interval(hours => ${IMPORT_UPLOAD_ABANDON_HOURS})`),
          ),
        ),
      ),
    )
    .returning({ id: importRuns.id })
  await tx.delete(importRunRows).where(
    and(
      eq(importRunRows.tenantId, tenantId),
      inArray(
        importRunRows.runId,
        tx
          .select({ id: importRuns.id })
          .from(importRuns)
          .where(
            and(
              eq(importRuns.tenantId, tenantId),
              expired,
              or(keptInventory, and(inArray(importRuns.status, ['DONE', 'CANCELLED']), priceLinked)),
            ),
          ),
      ),
    ),
  )
  return deleted.length
}

/** Cron'un bakım adımı için: kiracı bağlamını kendisi kuruyor. */
export async function pruneTenantImportRuns(tenantId: string, options: ImportRunOptions = {}): Promise<number> {
  return withTenant(tenantId, (tx) => pruneImportRuns(tx, tenantId), options.db)
}

// ---------------------------------------------------------------------------
// YÜKLEME
// ---------------------------------------------------------------------------

const startSchema = z
  .object({
    fileName: z.string().trim().min(1).max(255),
    fileBytes: z.number().int().nonnegative().max(IMPORT_FILE_BYTES_LIMIT),
    totalRows: z.number().int().min(1).max(IMPORT_ROW_LIMIT),
    columns: z.array(z.enum(IMPORT_FIELDS as [ImportField, ...ImportField[]])).max(IMPORT_FIELDS.length),
    ignoredQtyColumns: z.array(z.string().max(200)).max(50).default([]),
    // T247: okunmayan ve tekrar eden başlıklar; yalnız BAŞLIK, hücre değeri değil.
    // Eski istemci göndermiyor: varsayılan boş, not çıkmıyor.
    unreadColumns: z.array(z.string().max(IMPORT_HEADER_TEXT_LIMIT)).max(IMPORT_HEADER_LIST_LIMIT).default([]),
    duplicateColumns: z.array(z.string().max(IMPORT_HEADER_TEXT_LIMIT)).max(IMPORT_HEADER_LIST_LIMIT).default([]),
    // PRD-26: kullanıcının bilerek Gelen Miktar seçtiği başlık; yalnız not için.
    receiptQtyHeader: z.string().trim().min(1).max(IMPORT_HEADER_TEXT_LIMIT).optional(),
  })
  // Core'un zorunlu alan listesiyle aynı kaynak (T278): iki liste ayrı yazılsaydı
  // ekran devam ettirir, sunucu kaydı açmazdı.
  .refine((v) => PRODUCT_REQUIRED_FIELDS.every((f) => v.columns.includes(f)), {
    message: 'Stok Kodu sütunu gerekli',
    path: ['columns'],
  })

/**
 * Yeni aktarım kaydı açar. Önce aynı kiracının süresi dolmuş kayıtlarını siler:
 * cron kapalıyken de (yerel kurulum) temizlik çalışsın (K4).
 */
export async function startImportRun(
  actor: Actor,
  raw: unknown,
  options: ImportRunOptions = {},
): Promise<{ runId: string }> {
  requireImport(actor)
  const input = parseOrThrow(startSchema, raw)

  const runId = await withTenant(
    actor.tenantId,
    async (tx) => {
      await pruneImportRuns(tx, actor.tenantId)
      const [row] = await tx
        .insert(importRuns)
        .values({
          tenantId: actor.tenantId,
          createdBy: actor.userId,
          fileName: input.fileName,
          fileBytes: input.fileBytes,
          totalRows: input.totalRows,
          columns: input.columns,
          notices: importNotices(
            input.ignoredQtyColumns,
            input.columns,
            input.unreadColumns,
            input.duplicateColumns,
            input.receiptQtyHeader,
          ),
        })
        .returning({ id: importRuns.id })
      return row!.id
    },
    options.db,
  )
  return { runId }
}

const appendSchema = z.object({ rows: z.array(rawRowSchema).min(1).max(IMPORT_APPEND_MAX_ROWS) })

/**
 * Ham satırları ekler. Satırlar tarayıcıda ayrıştırılmış KULLANICI VERİSİ:
 * şema yalnız tanınan alanları ve sınırlı uzunlukta metni kabul ediyor, toplam
 * satır sayısı başta beyan edilen sayıyı aşamıyor. İçerik önizlemede sınanıyor.
 */
export async function appendImportRows(
  actor: Actor,
  runIdRaw: string,
  raw: unknown,
  options: ImportRunOptions = {},
): Promise<{ received: number; total: number }> {
  requireImport(actor)
  const runId = runIdOf(runIdRaw)
  const input = parseOrThrow(appendSchema, raw)
  return appendRows(actor, runId, 'PRODUCT', input.rows, options)
}

/**
 * Ham satırları türüne uyan kayda ekler. Tür şartı: envanter kaydına ürün
 * satırı (fiyat hücreleriyle) ya da ürün kaydına envanter satırı giremesin.
 */
async function appendRows(
  actor: Actor,
  runId: string,
  kind: ImportRunKind,
  rows: { rowNumber: number; cells: Record<string, string | undefined> }[],
  options: ImportRunOptions,
): Promise<{ received: number; total: number }> {
  return withTenant(
    actor.tenantId,
    async (tx) => {
      // FOR UPDATE: iki sekmeden aynı anda gelen eklemeler sırayla sayılsın;
      // yoksa ikisi de "yer var" görüp beyan edilen sayıyı aşabilirdi.
      const [run] = await tx
        .select({ status: importRuns.status, totalRows: importRuns.totalRows })
        .from(importRuns)
        .where(and(eq(importRuns.tenantId, actor.tenantId), eq(importRuns.id, runId), eq(importRuns.kind, kind)))
        .for('update')
      if (!run) throw notFound(runId)
      if (run.status !== 'UPLOADING') throw wrongState(runId, run.status)

      const [{ n }] = (await tx
        .select({ n: sql<number>`count(*)::int` })
        .from(importRunRows)
        .where(and(eq(importRunRows.tenantId, actor.tenantId), eq(importRunRows.runId, runId)))) as [
        { n: number },
      ]
      if (n + rows.length > run.totalRows) throw wrongState(runId, 'TOO_MANY_ROWS')

      await tx
        .insert(importRunRows)
        .values(
          rows.map((r) => ({
            tenantId: actor.tenantId,
            runId,
            rowNumber: r.rowNumber,
            cells: r.cells as Record<string, string>,
          })),
        )
        .catch((err: unknown) => {
          // Aynı satır numarası ikinci kez: istemci aynı parçayı iki kez gönderdi.
          if (isUniqueViolation(err, 'import_run_rows_run_id_row_number_pk')) {
            throw wrongState(runId, 'DUPLICATE_ROW')
          }
          throw err
        })
      return { received: n + rows.length, total: run.totalRows }
    },
    options.db,
  )
}

// ---------------------------------------------------------------------------
// ÖNİZLEME
// ---------------------------------------------------------------------------

export interface ImportRunPreview {
  runId: string
  counts: { create: number; update: number; error: number }
  /**
   * Mal kabulü (PRD-26); dosyada Gelen Miktar sütunu yoksa `null`. `rows`: stok
   * eklenecek satır; `emptyRows`: boş ya da 0, stok değişmeyecek; `noDepotRows`:
   * çok depolu işletmede Ambar'ı boş, stoğu değişmeyecek satır (listesi
   * `warnings`'te); `depots`: kullanılacak depolar, `isNew` onayda açılacak.
   */
  receipt: {
    rows: number
    emptyRows: number
    noDepotRows: number
    depots: { name: string; isNew: boolean }[]
  } | null
  /**
   * Dosyanın yeni depoları (B4); yeni depo yoksa `null`. Onay yoksa bu depoları
   * yazan satırlar hatalı (atlanacak); onay önizleme seçeneği, onayda kimlikle.
   */
  newDepots: NewDepotsPlan | null
  /** Aynı Gelen Miktar içeriğiyle daha önce başlamış mal kabulü: onayda açık onay gerekir. */
  repeatOf: { fileName: string; startedAt: Date } | null
  notices: string[]
  /**
   * Kuruşa yuvarlanacak fiyat HÜCRESİ sayısı (PRC-15). Ürün sayısı değil: aynı
   * satırda alış ve satış fiyatı birlikte yuvarlanıyorsa iki sayılıyor. Yalnız
   * yazılacak (hatasız) satırlar; `roundings` ilk satırlar.
   */
  roundedPriceCells: number
  /** Yuvarlanan fiyatı olan satır sayısı; "…ve N satır daha" için (hücre sayısıyla karışmasın). */
  roundedPriceRows: number
  roundings: { rowNumber: number; sku: string; name: string; message: string }[]
  /** İlk `IMPORT_SAMPLE_SIZE` hatalı satır; tamamı raporda. */
  errors: { rowNumber: number; sku: string; name: string; issues: { column: string; message: string }[] }[]
  /** Hata olmayan ama söylenmesi gereken satırlar; yeni önizleme üretmiyor (eski devir uyarıları). */
  warnings: { rowNumber: number; sku: string; name: string; message: string }[]
  /**
   * Bu önizlemenin kimliği (T224, PRC-16). Fiyat seçeneği açıksa `beginImportRun`
   * onay olarak bunu ister; her önizlemede (seçenek değişince de) yenisi üretiliyor.
   */
  previewToken: string
  /** Önizlemenin hesaplandığı seçenekler; onay bunlarla birlikte gönderiliyor. */
  priceOptions: PriceUpdateOptions
  /** Fiyat sütunları dosyada tanındı mı: seçenek yalnız o zaman açılabilir. */
  priceColumns: { purchase: boolean; sale: boolean }
  /**
   * Seçeneği AÇIK fiyatlarda değişecek MEVCUT ürün sayıları; yalnız uygulanabilir
   * (hatasız) satırlar. `zeroed`: yeni değeri 0,00. `products`: en az bir fiyatı
   * değişen ürün (iki fiyatı değişen bir kez). Örnek listeden bağımsız TOPLAMLAR.
   */
  priceChanges: {
    purchase: { changed: number; zeroed: number }
    sale: { changed: number; zeroed: number }
    products: number
  }
  /** Seçeneği KAPALI olduğu için güncellenmeyecek farklı fiyat sayısı (ürün, türe göre). */
  unappliedPriceChanges: { purchase: number; sale: number }
  /** İlk `IMPORT_SAMPLE_SIZE` değişecek ürün; toplamlar `priceChanges`'ta. */
  priceSamples: { rowNumber: number; sku: string; name: string; changes: PriceChange[] }[]
}

const previewInputSchema = z
  .object({
    updatePurchasePrices: z.boolean().default(false),
    updateSalePrices: z.boolean().default(false),
    /** Dosyanın yeni depoları açılsın mı (B4); varsayılan kapalı, satırları atlanıyor. */
    createNewDepots: z.boolean().default(false),
  })
  .strict()

/** Önizlemenin seçenekleri: fiyatlar (T224) ve yeni depo onayı (B4). */
export interface PreviewOptions extends PriceUpdateOptions {
  createNewDepots: boolean
}

/**
 * Önizleme girdisini fiyat seçeneklerinden ve depo onayından ayırır: fiyat
 * seçenekleri kayda yazılıyor ve `priceOptions` olarak dönüyor; depo onayı
 * satır kararlarında (onaysız satır hatalı) ve onayda kimlikle yeniden isteniyor.
 */
function parsePreviewOptions(raw: unknown): { prices: PriceUpdateOptions; createNewDepots: boolean } {
  const { createNewDepots, ...prices } = parseOrThrow(previewInputSchema, raw)
  return { prices, createNewDepots }
}

/**
 * Fiyat seçeneklerinin önizleme notu (T224 D4; S6'da sadeleşti). Yalnız KAPALI
 * seçenekler için ve TEK not: dosyada sütunu olduğu halde mevcut ürüne
 * yazılmayacak fiyat. Açık seçeneğin "N ürünün fiyatı değişecek (0,00 …)"
 * bilgisi fiyat seçenekleri panelinde; "yeni ürünler dosyadaki fiyatla açılır"
 * kuralı da orada. Not ikisini tekrarlıyordu: aynı ekranda aynı cümle üç kez.
 * Saklanmıyor, yalnız önizleme cevabında üretiliyor.
 */
function priceNotices(
  columns: string[],
  prices: PriceUpdateOptions,
  unapplied: ImportRunPreview['unappliedPriceChanges'],
): string[] {
  const off = [
    { key: 'purchasePrice', on: prices.updatePurchasePrices, noun: 'alış', n: unapplied.purchase },
    { key: 'salePrice', on: prices.updateSalePrices, noun: 'satış', n: unapplied.sale },
  ].filter((k) => columns.includes(k.key) && !k.on)
  if (off.length === 0) return []
  const nouns = off.map((k) => k.noun).join(' ve ')
  const head = `${nouns.charAt(0).toLocaleUpperCase('tr-TR')}${nouns.slice(1)} fiyatı güncellemesi kapalı`
  const differing = off.filter((k) => k.n > 0)
  const diff =
    differing.length === 0
      ? ''
      : off.length === 1
        ? ` (${differing[0]!.n} üründe dosyadaki değer farklı)`
        : ` (dosyadaki değeri farklı ürün: ${differing.map((k) => `${k.noun} ${k.n}`).join(', ')})`
  return [`${head}: dosyadaki ${nouns} fiyatı mevcut ürünlere yazılmayacak${diff}.`]
}

/**
 * Mal kabulünün içerik parmak izi (PRD-26; envanterdeki K3 deseni). Yalnız stok
 * ekleyen içerik: stok kodu ve Gelen Miktar. Satır sırası ve sayının yazımı
 * ("5" / "5,000") fark yaratmıyor; okunamayan hücre olduğu gibi giriyor. Hedef
 * depo bilerek yok (Dilim 1 PLAN kararı, 2026-11-28): aynı teslimat başka depoya da yüklense uyarı çıkar.
 * Dosya adına güvenilmiyor; hesap sunucuda, kaydedilmiş hücrelerden. Gelen Miktar
 * hücresi dolu satır yoksa `null`: stok eklemeyen dosyada tekrar sorusu yok.
 */
function receiptContentHash(rows: readonly RawRow[]): string | null {
  const lines: string[] = []
  for (const r of rows) {
    const cell = (r.cells.receiptQty ?? '').trim()
    if (cell === '') continue
    const qty = parseTurkishNumber(cell)
    const qtyText = qty !== undefined && Number.isFinite(qty) ? formatScaled(scaledFromNumber(qty)) : cell
    lines.push(`${(r.cells.sku ?? '').trim()}\t${qtyText}`)
  }
  if (lines.length === 0) return null
  return createHash('sha256').update(lines.sort().join('\n')).digest('hex')
}

/**
 * Bütün satırlar geldikten sonra önizlemeyi BİR KEZ, bütün dosya üzerinden
 * hesaplar ve satır kararlarını kayda yazar. Dosya içi mükerrer stok kodu ancak
 * bütün dosyaya bakınca görülüyor; parçalara bölünseydi ikinci satır ilkini
 * sessizce ezerdi.
 *
 * Ürün ve stok verisine HİÇBİR ŞEY YAZILMIYOR. Güncellenecek ürünlerin sürümü
 * (`xmin`) bu anda alınıyor; yazım onunla karşılaştırılacak (K3).
 */
export async function finalizeImportPreview(
  actor: Actor,
  runIdRaw: string,
  raw: unknown = {},
  options: ImportRunOptions = {},
): Promise<ImportRunPreview> {
  requireImport(actor)
  const runId = runIdOf(runIdRaw)
  const { prices, createNewDepots } = parsePreviewOptions(raw)
  const db = options.db
  // Önizlemenin kimliği: onay buna bağlanıyor. Seçenek değişince önizleme
  // yeniden hesaplanıyor ve kimlik de değişiyor; eski onay geçersiz kalıyor.
  const previewToken = randomUUID()

  const { run, rows } = await withTenant(
    actor.tenantId,
    async (tx) => {
      const [run] = await tx
        .select({ status: importRuns.status, totalRows: importRuns.totalRows, columns: importRuns.columns, notices: importRuns.notices })
        .from(importRuns)
        .where(and(eq(importRuns.tenantId, actor.tenantId), eq(importRuns.id, runId), eq(importRuns.kind, 'PRODUCT')))
      if (!run) throw notFound(runId)
      // PREVIEWED: seçenek değişti ya da önizleme yenileniyor (T224). Satırlar
      // ham hücrelerden baştan hesaplanıyor; aktarım başladıysa artık değil.
      if (run.status !== 'UPLOADING' && run.status !== 'PREVIEWED') throw wrongState(runId, run.status)
      const rows = await tx
        .select({ rowNumber: importRunRows.rowNumber, cells: importRunRows.cells })
        .from(importRunRows)
        .where(and(eq(importRunRows.tenantId, actor.tenantId), eq(importRunRows.runId, runId)))
        .orderBy(asc(importRunRows.rowNumber))
      return { run, rows }
    },
    db,
  )
  if (rows.length !== run.totalRows) throw wrongState(runId, 'INCOMPLETE')

  const preview = await previewImport(
    actor,
    { rows: rows as unknown as RawRow[], columns: run.columns as ImportField[], ignoredQtyColumns: [] },
    { db, priceUpdates: prices, createNewDepots },
  )
  const receiptColumn = (run.columns as string[]).includes('receiptQty')
  const contentHash = receiptColumn ? receiptContentHash(rows as unknown as RawRow[]) : null
  // Yeni sürümden önce yüklenmiş kaydın Açılış Stoğu sütunu (PRD-26, K1): artık
  // okunmuyor. Söylenmeseydi kullanıcı devrin yazılacağını sanırdı.
  const legacyNotices = (run.columns as string[]).includes('openingQty')
    ? ['Açılış Stoğu sütunu okunmadı: açılış stoğu artık dosyadan yazılmıyor. Mevcut stoğa eklemek için Gelen Miktar sütununu kullanın.']
    : []

  const repeatOf = await withTenant(
    actor.tenantId,
    async (tx) => {
      // Önizleme hesaplanırken başka bir istek bu kaydı ilerletmiş olabilir.
      const [locked] = await tx
        .select({ status: importRuns.status })
        .from(importRuns)
        .where(and(eq(importRuns.tenantId, actor.tenantId), eq(importRuns.id, runId)))
        .for('update')
      // İki önizleme yarışırsa sonra yazan kazanıyor ve yalnız onun kimliği
      // geçerli; ötekinin elindeki kimlikle onay reddediliyor. Onay (begin) bu
      // kilidi önce aldıysa durum RUNNING: önizleme artık yazılmıyor.
      if (locked?.status !== 'UPLOADING' && locked?.status !== 'PREVIEWED') {
        throw wrongState(runId, locked?.status ?? 'GONE')
      }

      for (let i = 0; i < preview.rows.length; i += 1_000) {
        const batch = preview.rows.slice(i, i + 1_000).map((r) => ({
          row_number: r.rowNumber,
          action: r.action,
          sku: r.sku,
          name: r.name,
          issues: r.issues,
          warnings: r.warnings ?? null,
          data: r.data ?? null,
          product_id: r.productId ?? null,
          product_version: r.productVersion ?? null,
          opening: r.opening ?? null,
        }))
        await tx.execute(sql`
          UPDATE import_run_rows AS r
             SET action = x.action, sku = x.sku, name = x.name, issues = x.issues,
                 warnings = x.warnings, data = x.data, product_id = x.product_id,
                 product_version = x.product_version, opening = x.opening,
                 status = CASE WHEN x.action = 'error' THEN 'INVALID' ELSE 'PENDING' END
            FROM jsonb_to_recordset(${JSON.stringify(batch)}::jsonb) AS x(
                 row_number int, action text, sku text, name text, issues jsonb, warnings jsonb,
                 data jsonb, product_id uuid, product_version text, opening jsonb)
           WHERE r.tenant_id = ${actor.tenantId}::uuid AND r.run_id = ${runId}::uuid
             AND r.row_number = x.row_number
        `)
      }
      await tx
        .update(importRuns)
        .set({
          status: 'PREVIEWED',
          previewedAt: sql`now()`,
          previewToken,
          updatePurchasePrices: prices.updatePurchasePrices,
          updateSalePrices: prices.updateSalePrices,
          contentHash,
        })
        .where(and(eq(importRuns.tenantId, actor.tenantId), eq(importRuns.id, runId)))
      return repeatOfRun(tx, actor.tenantId, runId, contentHash, 'PRODUCT')
    },
    db,
  )

  const { priceChanges, unappliedPriceChanges, priceSamples } = priceSummary(preview.rows)
  const columns = run.columns as string[]

  const errorRows = preview.rows.filter((r) => r.action === 'error')
  const warned = preview.rows.filter((r) => r.warnings?.length)
  const rounded = preview.rows.filter((r) => r.action !== 'error' && r.roundedPrices?.length)
  return {
    runId,
    counts: preview.counts,
    receipt:
      receiptColumn && preview.receiptDepots
        ? {
            rows: preview.rows.filter(
              (r) => r.action !== 'error' && r.data?.receiptQty !== undefined && !(r.data as ReceiptRowData).receiptSkip,
            ).length,
            emptyRows: preview.rows.filter((r) => r.action !== 'error' && r.data?.receiptQty === undefined).length,
            noDepotRows: preview.rows.filter((r) => r.action !== 'error' && (r.data as ReceiptRowData | undefined)?.receiptSkip)
              .length,
            depots: preview.receiptDepots,
          }
        : null,
    newDepots: preview.newDepots ?? null,
    repeatOf,
    notices: [...run.notices, ...legacyNotices, ...priceNotices(columns, prices, unappliedPriceChanges)],
    roundedPriceCells: rounded.reduce((n, r) => n + r.roundedPrices!.length, 0),
    roundedPriceRows: rounded.length,
    roundings: rounded.slice(0, IMPORT_SAMPLE_SIZE).map((r) => ({
      rowNumber: r.rowNumber,
      sku: r.sku,
      name: r.name,
      message: r.roundedPrices!.map((p) => `${p.column}: ${p.from} → ${p.to}`).join('; '),
    })),
    errors: errorRows.slice(0, IMPORT_SAMPLE_SIZE).map((r) => ({
      rowNumber: r.rowNumber,
      sku: r.sku,
      name: r.name,
      issues: r.issues,
    })),
    warnings: warned
      .slice(0, IMPORT_SAMPLE_SIZE)
      .map((r) => ({ rowNumber: r.rowNumber, sku: r.sku, name: r.name, message: r.warnings!.join('; ') })),
    previewToken,
    priceOptions: prices,
    priceColumns: { purchase: columns.includes('purchasePrice'), sale: columns.includes('salePrice') },
    priceChanges,
    unappliedPriceChanges,
    priceSamples,
  }
}

/**
 * Fiyat seçeneklerinin önizleme sayıları (T224 Dilim 2; PRD-26 ile envanterde de).
 * Yalnız uygulanabilir satırlardan: hatalı satırın `priceChanges`'ı yok
 * (`evaluateRow` hatada erken dönüyor).
 */
function priceSummary(rows: readonly PreviewRow[]) {
  const changedRows = rows.filter((r) => r.action === 'update' && r.priceChanges?.length)
  const countOf = (field: 'PURCHASE' | 'SALE', zeroOnly: boolean) =>
    changedRows.filter((r) => r.priceChanges!.some((c) => c.field === field && (!zeroOnly || c.to === '0,00')))
      .length
  const unappliedRows = rows.filter((r) => r.action === 'update' && r.unappliedPriceFields?.length)
  return {
    priceChanges: {
      purchase: { changed: countOf('PURCHASE', false), zeroed: countOf('PURCHASE', true) },
      sale: { changed: countOf('SALE', false), zeroed: countOf('SALE', true) },
      products: changedRows.length,
    },
    unappliedPriceChanges: {
      purchase: unappliedRows.filter((r) => r.unappliedPriceFields!.includes('PURCHASE')).length,
      sale: unappliedRows.filter((r) => r.unappliedPriceFields!.includes('SALE')).length,
    },
    priceSamples: changedRows
      .slice(0, IMPORT_SAMPLE_SIZE)
      .map((r) => ({ rowNumber: r.rowNumber, sku: r.sku, name: r.name, changes: r.priceChanges! })),
  }
}

// ---------------------------------------------------------------------------
// AKTARIM
// ---------------------------------------------------------------------------

/**
 * Kullanıcı önizlemeyi onayladı. Çalışan aktarımda tekrar onay hata değil,
 * ilerlemeyi döndürüyor: ilk yanıt istemciye ulaşmadıysa kullanıcı düğmeye
 * yeniden basabilmeli. Bitmiş ya da iptal edilmiş aktarım yeniden başlamıyor.
 */
export async function beginImportRun(
  actor: Actor,
  runIdRaw: string,
  raw: unknown = {},
  options: ImportRunOptions = {},
): Promise<ImportRunProgress> {
  requireImport(actor)
  const runId = runIdOf(runIdRaw)
  const input = parseOrThrow(beginInputSchema, raw)
  const begun = await withTenant(
    actor.tenantId,
    async (tx) => {
      // Kilit: aynı anda gelen yeni önizleme (seçenek değişikliği) ile onay
      // sıraya giriyor. Önizleme önce yazdıysa kimlik değişmiş ve onay
      // reddediliyor; onay önce aldıysa önizleme RUNNING kaydı yazamıyor.
      const [run] = await tx
        .select({
          status: importRuns.status,
          previewToken: importRuns.previewToken,
          updatePurchasePrices: importRuns.updatePurchasePrices,
          updateSalePrices: importRuns.updateSalePrices,
          contentHash: importRuns.contentHash,
        })
        .from(importRuns)
        .where(and(eq(importRuns.tenantId, actor.tenantId), eq(importRuns.id, runId), eq(importRuns.kind, 'PRODUCT')))
        .for('update')
      if (!run) throw notFound(runId)
      if (run.status !== 'PREVIEWED') return false

      // ESKİ SÜRÜMÜN ÖNİZLEMESİ (T224 D2): fiyat kuralları değişmeden önce
      // hesaplandı; kullanıcının görmediği kurallarla sessizce başlamıyor.
      if (run.previewToken === null) {
        throw new AppError('IMPORT_PREVIEW_OUTDATED', `import run ${runId} previewed before price options`, { runId })
      }
      // DEVİR PLANLI ÖNİZLEME (PRD-26, K1): açılış stoğu dosyadan artık
      // yazılmıyor; eski planla başlasaydı kaldırılan kural sessizce uygulanırdı.
      // Yeniden önizleme planı temizliyor (Açılış Stoğu sütunu okunmuyor).
      const [legacy] = await tx
        .select({ rowNumber: importRunRows.rowNumber })
        .from(importRunRows)
        .where(
          and(
            eq(importRunRows.tenantId, actor.tenantId),
            eq(importRunRows.runId, runId),
            eq(importRunRows.status, 'PENDING'),
            isNotNull(importRunRows.opening),
          ),
        )
        .limit(1)
      if (legacy) {
        throw new AppError('IMPORT_PREVIEW_OUTDATED', `import run ${runId} plans opening stock`, {
          runId,
          reason: 'OPENING',
        })
      }
      const pricesOn = checkPriceConfirmation(runId, run, input)
      await beginReceipt(tx, actor.tenantId, runId, run.contentHash, input, depotsConfirmed(run, input))
      await tx
        .update(importRuns)
        .set({ status: 'RUNNING', startedAt: sql`now()`, ...(pricesOn ? { pricesConfirmedAt: sql`now()` } : {}) })
        .where(and(eq(importRuns.tenantId, actor.tenantId), eq(importRuns.id, runId)))
      return true
    },
    options.db,
  )
  const progress = await getImportRunProgress(actor, runId, options)
  if (!begun && progress.status !== 'RUNNING') throw wrongState(runId, progress.status)
  return progress
}

/** Yeni depo onayının onay girdisi (B4); Mal Kabul ve Envanteri Güncelle ortak. */
const depotConfirmationShape = {
  createNewDepots: z.boolean().default(false),
  /** Önizlemenin `previewToken`'ı; yalnız açılacak yeni depo varsa gerekli. */
  depotConfirmation: z.string().uuid().optional(),
}

/**
 * Yeni depo onayı bu önizlemeye mi ait (B4). Onay önizlemenin kimliğiyle
 * birlikte: başka bir sekmede onaylanmış önizleme, kutusu kapalı görünen
 * ekrandaki onayla depo açtırmasın. Açılacak depo yoksa sonuç önemsiz
 * (`resolveRunDepots` yalnız açılacak depo varsa bakıyor).
 */
function depotsConfirmed(
  run: { previewToken: string | null },
  input: { createNewDepots: boolean; depotConfirmation?: string | undefined },
): boolean {
  return input.createNewDepots && run.previewToken !== null && input.depotConfirmation === run.previewToken
}

const beginInputSchema = z
  .object({
    updatePurchasePrices: z.boolean().default(false),
    updateSalePrices: z.boolean().default(false),
    /** Önizlemenin `previewToken`'ı; yalnız bir fiyat seçeneği açıksa gerekli. */
    priceConfirmation: z.string().uuid().optional(),
    /** Aynı Gelen Miktar içeriği daha önce uygulandıysa açık onay (PRD-26). */
    confirmRepeat: z.boolean().default(false),
    ...depotConfirmationShape,
  })
  .strict()

/**
 * Fiyat seçeneklerinin onayı (T224, PRC-16); ürün aktarımı ve Envanteri
 * Güncelle (PRD-26) aynı kontrolü yapıyor. Onay önizlemenin SEÇENEKLERİYLE
 * birlikte: ekranda başka seçenek görünürken verilen onay, kayıttaki (başka)
 * değişiklikleri uygulatırdı. Seçenek açıksa onay BU önizlemenin kimliği olmalı;
 * kontrol sunucuda, ekrandaki ikinci onay penceresi istek doğrudan gönderilerek
 * atlanabilirdi. Seçenek açık mı döndürüyor (onay anı yazılsın diye).
 */
function checkPriceConfirmation(
  runId: string,
  run: { previewToken: string | null; updatePurchasePrices: boolean; updateSalePrices: boolean },
  input: { updatePurchasePrices: boolean; updateSalePrices: boolean; priceConfirmation?: string | undefined },
): boolean {
  if (input.updatePurchasePrices !== run.updatePurchasePrices || input.updateSalePrices !== run.updateSalePrices) {
    throw new AppError('IMPORT_PRICE_OPTIONS_CHANGED', `import run ${runId} price options differ`, { runId })
  }
  const pricesOn = run.updatePurchasePrices || run.updateSalePrices
  if (pricesOn && input.priceConfirmation !== run.previewToken) {
    throw new AppError('IMPORT_PRICE_UNCONFIRMED', `import run ${runId} price update not confirmed`, { runId })
  }
  return pricesOn
}

/** Mal kabulü satırı: önizlemede geçerli ve Gelen Miktar'ı dolu (SQL koşulu). */
const RECEIPT_ROW = sql`(${importRunRows.data} ->> 'receiptQty') IS NOT NULL`

/**
 * ONAYDA MAL KABULÜ (PRD-26), `beginImportRun`'ın kilitli transaction'ında:
 *
 *   aynı içerik   daha önce başlamış mal kabulüyle aynıysa `confirmRepeat` olmadan
 *                 başlamıyor (sunucuda; ekrandaki kutu istek elle gönderilerek atlanabilirdi)
 *   depolar       genel hedef depo YOK (2026-11-28 kararı): satırın deposu
 *                 önizlemede ortak kuralla kuruldu (`depot-keys.ts`); dosyanın
 *                 yeni depoları burada açılıyor ve kimlikleri satırlara yazılıyor
 *                 (`resolveRunDepots`, envanterle aynı yol, Y1)
 *
 * Satır verisini RUNNING kayıtta değiştiren yol yok: depo aktarım boyunca
 * değişmiyor. Kapı depoyu yazımda kiracı içinde yeniden arıyor.
 */
async function beginReceipt(
  tx: Tx,
  tenantId: string,
  runId: string,
  contentHash: string | null,
  input: z.infer<typeof beginInputSchema>,
  allowNewDepots: boolean,
): Promise<void> {
  const [receipt] = await tx
    .select({ rowNumber: importRunRows.rowNumber })
    .from(importRunRows)
    .where(
      and(
        eq(importRunRows.tenantId, tenantId),
        eq(importRunRows.runId, runId),
        eq(importRunRows.status, 'PENDING'),
        RECEIPT_ROW,
      ),
    )
    .limit(1)
  if (!receipt) return

  if (!input.confirmRepeat) {
    const repeat = await repeatOfRun(tx, tenantId, runId, contentHash, 'PRODUCT')
    if (repeat) {
      throw new AppError('IMPORT_RECEIPT_REPEAT_UNCONFIRMED', `receipt content already applied by ${repeat.fileName}`, {
        fileName: repeat.fileName,
        startedAt: repeat.startedAt.toISOString(),
      })
    }
  }

  await resolveRunDepots(tx, tenantId, runId, allowNewDepots)
}

export interface ImportRunProgress {
  runId: string
  status: ImportRunStatus
  fileName: string
  totalRows: number
  /** İşlenecek satır (önizlemede hatalı olanlar hariç). İlerleme çubuğunun paydası. */
  toProcess: number
  /** İşlenmiş satır (sonucu yazılmış). İlerleme çubuğunun payı. */
  processed: number
  rows: {
    created: number
    updated: number
    invalid: number
    failed: number
    conflict: number
    uncertain: number
    pending: number
    /** Envanter: önizlemede işlenmeyeceği belli satırlar (değişiklik yok, depoya atama bekliyor). */
    skipped: number
  }
  /**
   * Satırların stok adımı sonuçları: mal kabulü kaydında eklenen ve eklenemeyen
   * stok (PRD-26), eski kayıtlarda açılış stoğu. Hangisi olduğu `receipt`'te.
   */
  openings: Record<'written' | 'skipped' | 'failed', number>
  /** Kayıt mal kabulü mü (Gelen Miktar sütunu var); değilse sayılar eski devir. */
  receipt: boolean
  cancelRequested: boolean
  /** Kayıttaki (onaylı) fiyat seçenekleri (T224). Envanterde ikisi de kapalı. */
  priceOptions: PriceUpdateOptions
  /**
   * Gerçekleşen fiyat güncellemeleri, ürün sayısı (T224 Dilim 3): yalnız bitmiş
   * ürün aktarımında; geçmiş satırlarından sayılıyor, önizlemeden değil.
   */
  priceUpdated?: { purchase: number; sale: number; products: number }
  /** Aktarım uygulama güncellemesi yüzünden durduruldu (`OUTDATED_RUN_NOTICE`). */
  stopReason?: 'OUTDATED_VERSION'
}

/** Aktarımın durumu ve sayıları; sayılar satır durumlarından SAYILIYOR, ayrı sayaç yok. */
export async function getImportRunProgress(
  actor: Actor,
  runIdRaw: string,
  options: ImportRunOptions = {},
): Promise<ImportRunProgress> {
  requireImport(actor)
  const runId = runIdOf(runIdRaw)
  return progressIn(actor, runId, 'PRODUCT', options.db)
}

function progressIn(actor: Actor, runId: string, kind: ImportRunKind, db?: Db): Promise<ImportRunProgress> {
  return withTenant(actor.tenantId, (tx) => progressOf(tx, actor.tenantId, runId, kind), db)
}

async function progressOf(tx: Tx, tenantId: string, runId: string, kind: ImportRunKind): Promise<ImportRunProgress> {
  const [run] = await tx
    .select({
      status: importRuns.status,
      fileName: importRuns.fileName,
      totalRows: importRuns.totalRows,
      cancelRequestedAt: importRuns.cancelRequestedAt,
      notices: importRuns.notices,
      updatePurchasePrices: importRuns.updatePurchasePrices,
      updateSalePrices: importRuns.updateSalePrices,
      columns: importRuns.columns,
    })
    .from(importRuns)
    .where(and(eq(importRuns.tenantId, tenantId), eq(importRuns.id, runId), eq(importRuns.kind, kind)))
  if (!run) throw notFound(runId)
  const finished = run.status === 'DONE' || run.status === 'CANCELLED'

  const groups = await tx
    .select({
      status: importRunRows.status,
      action: importRunRows.action,
      opening: importRunRows.openingOutcome,
      n: sql<number>`count(*)::int`,
    })
    .from(importRunRows)
    .where(and(eq(importRunRows.tenantId, tenantId), eq(importRunRows.runId, runId)))
    .groupBy(importRunRows.status, importRunRows.action, importRunRows.openingOutcome)

  const rows = { created: 0, updated: 0, invalid: 0, failed: 0, conflict: 0, uncertain: 0, pending: 0, skipped: 0 }
  const openings = { written: 0, skipped: 0, failed: 0 }
  for (const g of groups) {
    const status = g.status as ImportRowStatus
    if (status === 'DONE') rows[g.action === 'create' ? 'created' : 'updated'] += g.n
    else if (status === 'INVALID') rows.invalid += g.n
    else if (status === 'FAILED') rows.failed += g.n
    else if (status === 'CONFLICT') rows.conflict += g.n
    else if (status === 'UNCERTAIN') rows.uncertain += g.n
    else if (status === 'SKIPPED') rows.skipped += g.n
    else rows.pending += g.n // PENDING ve IN_PROGRESS: henüz sonucu yok
    const opening = g.opening as ImportOpeningOutcome | null
    if (opening) openings[opening === 'WRITTEN' ? 'written' : opening === 'SKIPPED' ? 'skipped' : 'failed'] += g.n
  }
  const toProcess = run.totalRows - rows.invalid - rows.skipped
  const notices = (run.notices as string[] | null) ?? []
  return {
    runId,
    status: run.status as ImportRunStatus,
    fileName: run.fileName,
    totalRows: run.totalRows,
    toProcess,
    processed: toProcess - rows.pending,
    rows,
    openings,
    receipt: kind === 'PRODUCT' && ((run.columns as string[] | null) ?? []).includes('receiptQty'),
    cancelRequested: run.cancelRequestedAt !== null,
    priceOptions: { updatePurchasePrices: run.updatePurchasePrices, updateSalePrices: run.updateSalePrices },
    // Sonuç ekranı için; aktarım sürerken her parçada sayılmasın.
    // İki türde de geçmiş satırları kayda bağlı (PRD-26: Envanteri Güncelle de fiyat yazıyor).
    ...(finished ? { priceUpdated: await priceUpdatedIn(tx, tenantId, runId) } : {}),
    ...(notices.includes(OUTDATED_RUN_NOTICE) ? { stopReason: 'OUTDATED_VERSION' as const } : {}),
  }
}

/**
 * GERÇEKLEŞEN fiyat güncellemeleri (T224 Dilim 3, K3): bu aktarıma bağlı geçmiş
 * satırlarından, yalnız güncellenen (mevcut) ürünler. Önizlemedeki sayı tahmin;
 * çakışan, yazılamayan ya da iptalle işlenmeyen satırlar onu değiştirir. Yeni
 * ürünün başlangıç fiyatı da geçmişe bu kayıtla yazılıyor; o "güncelleme" değil,
 * bu yüzden satırın eylemiyle (`update`) süzülüyor.
 */
async function priceUpdatedIn(tx: Tx, tenantId: string, runId: string) {
  const [counts] = await tx
    .select({
      purchase: sql<number>`count(DISTINCT ${productPriceChanges.productId}) FILTER (WHERE ${productPriceChanges.field} = 'PURCHASE')::int`,
      sale: sql<number>`count(DISTINCT ${productPriceChanges.productId}) FILTER (WHERE ${productPriceChanges.field} = 'SALE')::int`,
      products: sql<number>`count(DISTINCT ${productPriceChanges.productId})::int`,
    })
    .from(productPriceChanges)
    .where(
      and(
        eq(productPriceChanges.tenantId, tenantId),
        eq(productPriceChanges.importRunId, runId),
        sql`EXISTS (
              SELECT 1 FROM ${importRunRows}
               WHERE ${importRunRows.tenantId} = ${productPriceChanges.tenantId}
                 AND ${importRunRows.runId} = ${productPriceChanges.importRunId}
                 AND ${importRunRows.productId} = ${productPriceChanges.productId}
                 AND ${importRunRows.action} = 'update'
            )`,
      ),
    )
  return counts ?? { purchase: 0, sale: 0, products: 0 }
}

/**
 * Bir sonraki satır grubunu işler; süre bütçesi dolunca durur ve ilerlemeyi
 * döndürür. Tarayıcı bunu aktarım bitene ya da iptal edilene kadar çağırıyor.
 *
 * Kira alınamazsa aynı aktarım başka bir istekte işleniyor: `IMPORT_RUN_BUSY`,
 * istemci biraz bekleyip tekrar deniyor. Kira her satırdan önce yenileniyor ve
 * iptal bayrağı AYNI sorguda okunuyor: iptal ile kira yenileme arasında yarış yok.
 *
 * Bir parça hiç satır işlemeden dönebilir: başka bir işleyicinin yarım kalmış
 * satırı henüz eskimediyse (`IMPORT_STALE_CLAIM_SECONDS`) aktarım onu bekliyor.
 * İstemci bu durumda bekleyip tekrar çağırıyor.
 */
export async function processImportChunk(
  actor: Actor,
  runIdRaw: string,
  options: ImportChunkOptions = {},
): Promise<ImportRunProgress> {
  requireImport(actor)
  const runId = runIdOf(runIdRaw)
  await stopOutdatedRun(actor, runId, options.db)
  return runChunk(
    actor,
    runId,
    'PRODUCT',
    {
      // Fiyat seçenekleri düz parametre değil: satırı alan kira yenilemesinin
      // ürettiği onay (`RunPriceGrant`); `applyRow` yalnız onu kabul ediyor (T224).
      apply: (row, lease) =>
        applyRow(actor, previewRowOf(row), {
          db: options.db,
          checkVersion: true,
          importRunId: runId,
          priceGrant: lease.priceGrant,
        }),
      verify: verifyRow,
    },
    options,
  )
}

export const OUTDATED_RUN_NOTICE =
  'Aktarım uygulama güncellemesi nedeniyle durduruldu: önizleme fiyat kuralları değişmeden önce hazırlanmıştı. İşlenmiş satırlar korundu; kalanlar işlenmedi. Dosyayı yeniden yükleyin: aynı dosya güvenle yeniden aktarılabilir.'

/**
 * ESKİ SÜRÜMDE BAŞLAMIŞ AKTARIM (T224 D2). `preview_token` boş RUNNING kayıt,
 * fiyat seçenekleri olmadan hesaplanmış ve onaylanmış bir önizleme. Yeni
 * kurallarla sürmesi (mevcut fiyatlar artık yazılmıyor) dosyanın ilk yarısında
 * fiyatı güncellenmiş, ikinci yarısında güncellenmemiş ürünler bırakırdı; eski
 * kurallarla sürmesi ise onaysız fiyat yazımı olurdu. İkisi de sessiz kural
 * değişikliği: kayıt iptal ediliyor, işlenmiş satırlar korunuyor (geri alma
 * yok), kalanlar PENDING kalıyor ve sebep kayıt notlarına yazılıyor. Kesinti
 * doğrulaması ve kapanış `runChunk`'ın iptal yolundan geçiyor.
 */
async function stopOutdatedRun(actor: Actor, runId: string, db?: Db): Promise<void> {
  await withTenant(
    actor.tenantId,
    (tx) =>
      tx
        .update(importRuns)
        .set({
          cancelRequestedAt: sql`coalesce(${importRuns.cancelRequestedAt}, now())`,
          notices: sql`${importRuns.notices} || ${JSON.stringify([OUTDATED_RUN_NOTICE])}::jsonb`,
        })
        .where(
          and(
            eq(importRuns.tenantId, actor.tenantId),
            eq(importRuns.id, runId),
            eq(importRuns.kind, 'PRODUCT'),
            eq(importRuns.status, 'RUNNING'),
            isNull(importRuns.previewToken),
            isNull(importRuns.cancelRequestedAt),
          ),
        ),
    db,
  )
}

type RunRow = typeof importRunRows.$inferSelect

/** Bir aktarım türünün satır işi: uygula ve kesintide doğrula. Kira, iptal ve sonuç yazımı ortak. */
interface RowEngine {
  apply(row: RunRow, lease: LeaseState): Promise<RowOutcome>
  verify(tx: Tx, tenantId: string, row: RunRow): Promise<RowVerdict>
}

async function runChunk(
  actor: Actor,
  runId: string,
  kind: ImportRunKind,
  engine: RowEngine,
  options: ImportChunkOptions,
): Promise<ImportRunProgress> {
  const db = options.db
  const budgetMs = options.budgetMs ?? IMPORT_CHUNK_BUDGET_MS
  const maxRows = options.maxRows ?? Number.POSITIVE_INFINITY
  const started = Date.now()
  const token = randomUUID()
  // İşlenmiş ama sonucu henüz yazılmamış satır: sonraki transaction'la birlikte yazılıyor.
  let unwritten: { rowNumber: number; outcome: RowOutcome } | null = null

  const lease = await withTenant(actor.tenantId, (tx) => acquireLease(tx, actor.tenantId, runId, kind, token), db)
  if (!lease) {
    const progress = await progressIn(actor, runId, kind, db)
    if (progress.status === 'RUNNING') {
      throw new AppError('IMPORT_RUN_BUSY', `import run ${runId} is leased`, { runId })
    }
    // Bitmiş aktarım için tekrar çağrı hata değil: son yanıt istemciye ulaşmamış olabilir.
    if (progress.status === 'DONE' || progress.status === 'CANCELLED') return progress
    throw wrongState(runId, progress.status)
  }

  try {
    // Önceki bir işleyici satırın ortasında düştüyse o satır IN_PROGRESS kaldı.
    await resolveInterruptedRows(actor, runId, engine.verify, db)

    if (lease.cancelRequested) {
      await withTenant(actor.tenantId, (tx) => finishRun(tx, actor.tenantId, runId, token, 'CANCELLED'), db)
      return await progressIn(actor, runId, kind, db)
    }

    let done = 0
    outer: while (done < maxRows && Date.now() - started < budgetMs) {
      const batch = await withTenant(
        actor.tenantId,
        (tx) =>
          tx
            .select()
            .from(importRunRows)
            .where(
              and(
                eq(importRunRows.tenantId, actor.tenantId),
                eq(importRunRows.runId, runId),
                eq(importRunRows.status, 'PENDING'),
              ),
            )
            .orderBy(asc(importRunRows.rowNumber))
            .limit(Math.min(100, maxRows - done)),
        db,
      )
      if (batch.length === 0) {
        await withTenant(
          actor.tenantId,
          async (tx) => {
            await flushOutcome(tx)
            await finishIfSettled(tx, actor.tenantId, runId, token)
          },
          db,
        )
        unwritten = null
        break
      }

      for (const row of batch) {
        if (done >= maxRows || Date.now() - started >= budgetMs) break outer

        // Önceki satırın sonucu + kira yenileme + iptal kontrolü + satırı alma:
        // tek transaction. Sonucu ayrı yazmak satır başına bir transaction
        // daha demekti (ölçüm: ~10 ms, küçük dosyada fark ediliyor).
        const claim = await withTenant(
          actor.tenantId,
          async (tx) => {
            await flushOutcome(tx)
            const renewed = await renewLease(tx, actor.tenantId, runId, kind, token)
            if (!renewed) return 'lost' as const
            if (renewed.cancelRequested) return 'cancel' as const
            const taken = await tx
              .update(importRunRows)
              .set({ status: 'IN_PROGRESS', claimedAt: sql`now()`, claimToken: token })
              .where(
                and(
                  eq(importRunRows.tenantId, actor.tenantId),
                  eq(importRunRows.runId, runId),
                  eq(importRunRows.rowNumber, row.rowNumber),
                  eq(importRunRows.status, 'PENDING'),
                ),
              )
              .returning({ rowNumber: importRunRows.rowNumber })
            return taken.length > 0 ? renewed : ('skip' as const)
          },
          db,
        )
        unwritten = null
        // Kira elimizden alındı ya da aktarım kapandı: başka satır başlatılmıyor.
        if (claim === 'lost') break outer
        if (claim === 'cancel') {
          await withTenant(actor.tenantId, (tx) => finishRun(tx, actor.tenantId, runId, token, 'CANCELLED'), db)
          break outer
        }
        if (claim === 'skip') continue

        // Satır, onu alan transaction'ın kira durumuyla uygulanıyor (fiyat onayı dahil).
        let outcome: RowOutcome
        try {
          outcome = await engine.apply(row, claim)
        } catch (err) {
          if (!(err instanceof AppError && err.code === 'IMPORT_RUN_LEASE_LOST')) throw err
          // KİRA YAZIMDAN ÖNCE KAYBEDİLDİ (T224, envanterde T254): aktarım iptal
          // edildi ya da kira başka işleyicide. Satırda ne ürün ne hareket
          // yazıldı (yazıldıysa uygulayıcı sonuç döndürür); satır işlenmemiş olarak geri
          // konuyor. Yalnız bizim aldığımız satır: başkası almışsa dokunulmuyor.
          await withTenant(
            actor.tenantId,
            (tx) =>
              tx
                .update(importRunRows)
                .set({ status: 'PENDING', claimedAt: null, claimToken: null })
                .where(
                  and(
                    eq(importRunRows.tenantId, actor.tenantId),
                    eq(importRunRows.runId, runId),
                    eq(importRunRows.rowNumber, row.rowNumber),
                    eq(importRunRows.status, 'IN_PROGRESS'),
                    eq(importRunRows.claimToken, token),
                  ),
                ),
            db,
          )
          break outer
        }
        unwritten = { rowNumber: row.rowNumber, outcome }
        done += 1
      }
    }
  } finally {
    // Son satırın sonucu ve kira: sıradaki parça 30 sn beklemesin. Yalnız
    // kendi kiramız; kiramız başkasına geçtiyse onunkini silmek iki işleyiciyi
    // birlikte çalıştırırdı. Bu da yazılamazsa satır IN_PROGRESS kalıyor ve
    // kesinti doğrulaması onu çözüyor (güvence 5).
    await withTenant(
      actor.tenantId,
      async (tx) => {
        await flushOutcome(tx)
        await tx
          .update(importRuns)
          .set({ leaseUntil: null, leaseToken: null })
          .where(
            and(eq(importRuns.tenantId, actor.tenantId), eq(importRuns.id, runId), eq(importRuns.leaseToken, token)),
          )
      },
      db,
    )
  }

  return progressIn(actor, runId, kind, db)

  /**
   * Henüz yazılmamış satır sonucunu verilen transaction'da yazar. Çağıran,
   * `unwritten`'ı yalnız o transaction commit olduktan sonra boşaltıyor: geri
   * dönerse sonuç kaybolmuyor, sıradaki fırsatta (ya da `finally`'de) yazılıyor.
   */
  async function flushOutcome(tx: Tx): Promise<void> {
    if (!unwritten) return
    const { rowNumber, outcome } = unwritten
    await tx
      .update(importRunRows)
      .set({
        status: outcome.status,
        openingOutcome: outcome.opening?.outcome ?? null,
        message: outcome.status === 'DONE' ? (outcome.opening?.message ?? null) : (outcome.message ?? null),
        ...(outcome.productId ? { productId: outcome.productId } : {}),
        processedAt: sql`now()`,
      })
      .where(
        and(
          eq(importRunRows.tenantId, actor.tenantId),
          eq(importRunRows.runId, runId),
          eq(importRunRows.rowNumber, rowNumber),
          eq(importRunRows.status, 'IN_PROGRESS'),
          // Satır hâlâ bizim mi: kesinti doğrulaması onu başka bir
          // işleyiciye verdiyse geç kalan sonuç yenisini ezmiyor.
          eq(importRunRows.claimToken, token),
        ),
      )
  }
}

/**
 * Kirayı alır: yalnız RUNNING kayıtta ve kira boşsa ya da süresi bittiyse.
 * Aynı anda gelen iki istekten biri alıyor: ikinci UPDATE satır kilidinden
 * sonra koşulu yeniden değerlendiriyor ve kirayı dolu buluyor.
 */
async function acquireLease(
  tx: Tx,
  tenantId: string,
  runId: string,
  kind: ImportRunKind,
  token: string,
): Promise<{ cancelRequested: boolean } | null> {
  const [row] = await tx
    .update(importRuns)
    .set({ leaseToken: token, leaseUntil: sql`now() + make_interval(secs => ${IMPORT_LEASE_SECONDS})` })
    .where(
      and(
        eq(importRuns.tenantId, tenantId),
        eq(importRuns.id, runId),
        // Tür şartı: ürün işleyicisi envanter satırını ürün diye uygulayamasın.
        eq(importRuns.kind, kind),
        eq(importRuns.status, 'RUNNING'),
        or(isNull(importRuns.leaseUntil), lt(importRuns.leaseUntil, sql`now()`)),
      ),
    )
    .returning({ cancelRequestedAt: importRuns.cancelRequestedAt })
  return row ? { cancelRequested: row.cancelRequestedAt !== null } : null
}

/**
 * Kirayı uzatır; yalnız kira hâlâ bizdeyse ve aktarım açıksa. Süresi bitmiş
 * kira da uzatılabiliyor: başkası almadıysa çalışan tek işleyici hâlâ biziz.
 */
async function renewLease(
  tx: Tx,
  tenantId: string,
  runId: string,
  kind: ImportRunKind,
  token: string,
): Promise<LeaseState | null> {
  const [row] = await tx
    .update(importRuns)
    .set({ leaseUntil: sql`now() + make_interval(secs => ${IMPORT_LEASE_SECONDS})` })
    .where(
      and(
        eq(importRuns.tenantId, tenantId),
        eq(importRuns.id, runId),
        eq(importRuns.status, 'RUNNING'),
        eq(importRuns.leaseToken, token),
      ),
    )
    .returning({
      cancelRequestedAt: importRuns.cancelRequestedAt,
      updatePurchasePrices: importRuns.updatePurchasePrices,
      updateSalePrices: importRuns.updateSalePrices,
      pricesConfirmedAt: importRuns.pricesConfirmedAt,
    })
  if (!row) return null
  // FİYAT ONAYI KİRAYLA BİRLİKTE (T224): bu satır kirayı tutan işleyicinin,
  // RUNNING kaydın ve bu transaction'ın gördüğü seçenekler. Onay anı yoksa
  // ikisi de kapalı; DB CHECK zaten onaysız açık seçenekli RUNNING kaydı
  // reddediyor, bu ikinci kat. RUNNING kayıtta seçenekleri değiştiren yol yok
  // (`finalizeImportPreview` yalnız UPLOADING/PREVIEWED).
  const confirmed = row.pricesConfirmedAt !== null
  return {
    cancelRequested: row.cancelRequestedAt !== null,
    priceGrant: issueRunPriceGrant(tenantId, runId, kind, token, {
      updatePurchasePrices: confirmed && row.updatePurchasePrices,
      updateSalePrices: confirmed && row.updateSalePrices,
    }),
  }
}

/** Satırı alan işleyicinin kira durumu: iptal isteği ve kaydın fiyat onayı. */
interface LeaseState {
  cancelRequested: boolean
  priceGrant: RunPriceGrant
}

async function finishRun(
  tx: Tx,
  tenantId: string,
  runId: string,
  token: string,
  status: 'DONE' | 'CANCELLED',
): Promise<void> {
  await tx
    .update(importRuns)
    .set({ status, finishedAt: sql`now()`, leaseUntil: null, leaseToken: null })
    .where(
      and(
        eq(importRuns.tenantId, tenantId),
        eq(importRuns.id, runId),
        eq(importRuns.status, 'RUNNING'),
        eq(importRuns.leaseToken, token),
      ),
    )
}

/**
 * Bekleyen satır kalmadıysa aktarımı bitirir. Henüz eskimemiş bir IN_PROGRESS
 * satır varsa bitirmiyor: o satırın sonucu hâlâ yazılabilir; "bitti" deyip
 * sonucu belirsiz bir satırla raporu kapatmak yanlış olurdu.
 */
async function finishIfSettled(tx: Tx, tenantId: string, runId: string, token: string): Promise<void> {
  const [open] = await tx
    .select({ rowNumber: importRunRows.rowNumber })
    .from(importRunRows)
    .where(
      and(
        eq(importRunRows.tenantId, tenantId),
        eq(importRunRows.runId, runId),
        inArray(importRunRows.status, ['PENDING', 'IN_PROGRESS']),
      ),
    )
    .limit(1)
  if (!open) await finishRun(tx, tenantId, runId, token, 'DONE')
}

function previewRowOf(row: RunRow): PreviewRow {
  return {
    rowNumber: row.rowNumber,
    // Ürün kaydında karar yalnız create/update/error (tür şartı `acquireLease`'te).
    action: row.action as RowAction,
    sku: row.sku ?? '',
    name: row.name ?? '',
    issues: [],
    data: row.data as unknown as ParsedRow,
    ...(row.productId ? { productId: row.productId } : {}),
    ...(row.productVersion ? { productVersion: row.productVersion } : {}),
    ...(row.opening ? { opening: row.opening as unknown as OpeningPlan } : {}),
  }
}

/**
 * Sonucu yazılamamış (IN_PROGRESS) satırları veritabanına bakarak çözer.
 *
 * Bu satırların ürünü yazılmış OLABİLİR. "Başarılı" demek yanlış olabilir,
 * "başarısız" deyip yeniden yazmak da bir değişikliği ezebilir. Yalnız kanıt
 * varsa karar veriliyor:
 *
 *   yeni ürün, stok kodu yok        → ürün yazılmamış: yeniden denenir
 *   güncelleme, sürüm hâlâ aynı     → güncelleme yazılmamış: yeniden denenir
 *   diğer her durum                 → UNCERTAIN, bulunan gerçek mesajda
 *
 * Yeniden denemek güvenli: devir anahtarı ürün başına sabit (DAT-18).
 *
 * Yalnız `IMPORT_STALE_CLAIM_SECONDS`'tan eski satırlar: daha yeni bir satırın
 * işleyicisi hâlâ çalışıyor olabilir (bkz. sabit).
 *
 * Kararı türün doğrulayıcısı veriyor (`verify`); envanterde hareket anahtarı
 * satıra bağlı olduğu için uygulandığı KANITLANAN satır DONE olabiliyor.
 */
async function resolveInterruptedRows(
  actor: Actor,
  runId: string,
  verify: RowEngine['verify'],
  db?: Db,
): Promise<void> {
  await withTenant(
    actor.tenantId,
    async (tx) => {
      const stuck = await tx
        .select()
        .from(importRunRows)
        .where(
          and(
            eq(importRunRows.tenantId, actor.tenantId),
            eq(importRunRows.runId, runId),
            eq(importRunRows.status, 'IN_PROGRESS'),
            lt(importRunRows.claimedAt, sql`now() - make_interval(secs => ${IMPORT_STALE_CLAIM_SECONDS})`),
          ),
        )
      for (const row of stuck) {
        const verdict = await verify(tx, actor.tenantId, row)
        await tx
          .update(importRunRows)
          .set(
            verdict.retry
              ? { status: 'PENDING', claimedAt: null, claimToken: null }
              : {
                  status: verdict.status ?? 'UNCERTAIN',
                  message: verdict.message ?? null,
                  ...(verdict.productId ? { productId: verdict.productId } : {}),
                  // Mal kabulünün kanıtlanan stok sonucu: ilerleme ve rapor onu sayıyor.
                  ...(verdict.opening ? { openingOutcome: verdict.opening } : {}),
                  processedAt: sql`now()`,
                },
          )
          .where(
            and(
              eq(importRunRows.tenantId, actor.tenantId),
              eq(importRunRows.runId, runId),
              eq(importRunRows.rowNumber, row.rowNumber),
              eq(importRunRows.status, 'IN_PROGRESS'),
            ),
          )
      }
    },
    db,
  )
}

async function verifyRow(tx: Tx, tenantId: string, row: RunRow): Promise<RowVerdict> {
  // MAL KABULÜ (PRD-26): hareket anahtarı satıra bağlı. Hareket varsa satır
  // tamamlanmış (hareket ürün yazımından sonra); yeniden denemek stoğu ikilerdi.
  const receipt = (row.data as ReceiptRowData | null)?.receiptQty !== undefined
  if (receipt) {
    const [movement] = await tx
      .select({ productId: stockMovements.productId })
      .from(stockMovements)
      .where(
        and(
          eq(stockMovements.tenantId, tenantId),
          eq(stockMovements.idempotencyKey, receiptKey(row.runId, row.rowNumber)),
        ),
      )
    if (movement) return { retry: false, status: 'DONE', productId: movement.productId, opening: 'WRITTEN' }
  }

  const [product] = await tx
    .select({ id: products.id, version: PRODUCT_VERSION })
    .from(products)
    .where(
      and(
        eq(products.tenantId, tenantId),
        row.action === 'create' ? eq(products.sku, row.sku ?? '') : eq(products.id, row.productId!),
      ),
    )

  if (row.action === 'create' && !product) return { retry: true }
  if (row.action === 'update' && product && product.version === row.productVersion) return { retry: true }
  if (!product) {
    return { retry: false, message: 'Kesinti: ürün bulunamadı; sonucu doğrulanamadı. Ürünü kontrol edin.' }
  }

  // Hareket yok ama ürün değişmiş: ürün adımı yazılmış olabilir, stok kesin
  // eklenmedi (kira kontrolü geç yazımı engelliyor). Yeniden denenmiyor: ürünün
  // sürümü değişti, satır Çakışma olurdu. "Dosyayı yeniden yükleyin" denmiyor.
  if (receipt) {
    return {
      retry: false,
      productId: product.id,
      opening: 'FAILED',
      message: `Kesinti: ürünün bu aktarımla ${row.action === 'create' ? 'eklendiği' : 'güncellendiği'} doğrulanamadı; stok eklenmedi. Ürünü kontrol edin. ${RECEIPT_RETRY_HINT}`,
    }
  }

  let opening = ''
  if (row.opening) {
    const [movement] = await tx
      .select({ id: stockMovements.id })
      .from(stockMovements)
      .where(
        and(
          eq(stockMovements.tenantId, tenantId),
          eq(stockMovements.idempotencyKey, openingKey(tenantId, product.id)),
        ),
      )
    opening = movement ? ' Açılış stoğu kayıtlı.' : ' Açılış stoğu yazılmamış.'
  }
  return {
    retry: false,
    productId: product.id,
    message:
      row.action === 'create'
        ? `Kesinti: bu stok koduyla ürün kayıtlı, ama bu aktarımın mı eklediği doğrulanamadı.${opening} Ürünü kontrol edin; aynı dosyayı yeniden yüklemek güvenli.`
        : `Kesinti: ürün değişmiş, ama değişikliğin bu aktarımdan mı geldiği doğrulanamadı.${opening} Ürünü kontrol edin; aynı dosyayı yeniden yüklemek güvenli.`,
  }
}

/**
 * İptal. Yeni satır başlamaz; başlamış satır tamamlanır; yapılanlar korunur,
 * geri alınmaz. Hiçbir kilidi beklemiyor (T5).
 *
 * İşleyici çalışıyorsa (kira geçerli) yalnız bayrak yazılıyor; işleyici bir
 * sonraki satırdan ÖNCE görüp aktarımı kapatıyor. Çalışmıyorsa aktarım burada
 * kapanıyor: kira alma koşulu RUNNING olduğundan, kapandıktan sonra yeni bir
 * parça başlayamaz.
 */
export async function cancelImportRun(
  actor: Actor,
  runIdRaw: string,
  options: ImportRunOptions = {},
): Promise<ImportRunProgress> {
  requireImport(actor)
  return cancelRun(actor, runIdOf(runIdRaw), 'PRODUCT', verifyRow, options.db)
}

async function cancelRun(
  actor: Actor,
  runId: string,
  kind: ImportRunKind,
  verify: RowEngine['verify'],
  db?: Db,
): Promise<ImportRunProgress> {
  // İşleyici yok: aktarım çalışmıyor ya da kira boş/süresi bitmiş.
  const idle = sql`(${importRuns.status} <> 'RUNNING' OR ${importRuns.leaseUntil} IS NULL OR ${importRuns.leaseUntil} < now())`
  const closed = await withTenant(
    actor.tenantId,
    async (tx) => {
      const [row] = await tx
        .update(importRuns)
        .set({
          cancelRequestedAt: sql`coalesce(${importRuns.cancelRequestedAt}, now())`,
          status: sql`CASE WHEN ${idle} THEN 'CANCELLED' ELSE ${importRuns.status} END`,
          finishedAt: sql`CASE WHEN ${idle} THEN now() ELSE ${importRuns.finishedAt} END`,
          leaseUntil: sql`CASE WHEN ${idle} THEN NULL ELSE ${importRuns.leaseUntil} END`,
          leaseToken: sql`CASE WHEN ${idle} THEN NULL ELSE ${importRuns.leaseToken} END`,
        })
        .where(
          and(
            eq(importRuns.tenantId, actor.tenantId),
            eq(importRuns.id, runId),
            eq(importRuns.kind, kind),
            inArray(importRuns.status, ['UPLOADING', 'PREVIEWED', 'RUNNING']),
          ),
        )
        .returning({ status: importRuns.status })
      return row?.status === 'CANCELLED'
    },
    db,
  )
  // Kapanan aktarımda düşmüş bir işleyiciden kalan satır olabilir.
  if (closed) await resolveInterruptedRows(actor, runId, verify, db)
  return progressIn(actor, runId, kind, db)
}

/**
 * ÖNİZLEMEYİ BIRAKMA (T229, "Eşleştirmeyi değiştir"). Yalnız PREVIEWED kaydı
 * kapatır; başlamış, bitmiş ya da iptal edilmiş kayıtta hiçbir şey yazmadan
 * reddeder.
 *
 * Neden `cancelImportRun` değil: o, ÇALIŞAN aktarıma da iptal isteği yazar. Ekran
 * önizlemede dururken kayıt başka bir sekmede başlatılmış olabilir; eşleştirmeyi
 * değiştirmek isteyen kullanıcı o aktarımı bilmeden yarıda keserdi.
 *
 * Yarış: durum koşulu UPDATE'in kendisinde. Onay (`beginImportRun`) satırı
 * kilitleyip RUNNING yapıyor; bu UPDATE kilidi bekler ve koşulu yeniden sınar.
 * Önce "durumu oku, sonra iptal et" yapılsaydı, arada başlayan aktarım iptal edilirdi.
 */
async function discardPreview(
  actor: Actor,
  runId: string,
  kind: ImportRunKind,
  db?: Db,
): Promise<ImportRunProgress> {
  const discarded = await withTenant(
    actor.tenantId,
    async (tx) => {
      const [row] = await tx
        .update(importRuns)
        .set({ status: 'CANCELLED', cancelRequestedAt: sql`now()`, finishedAt: sql`now()` })
        .where(
          and(
            eq(importRuns.tenantId, actor.tenantId),
            eq(importRuns.id, runId),
            eq(importRuns.kind, kind),
            eq(importRuns.status, 'PREVIEWED'),
          ),
        )
        .returning({ id: importRuns.id })
      return row !== undefined
    },
    db,
  )
  // Kayıt yoksa (ya da başka kiracınınsa) buradan "bulunamadı" çıkar.
  const progress = await progressIn(actor, runId, kind, db)
  if (!discarded) {
    throw new AppError('IMPORT_PREVIEW_NOT_DISCARDABLE', `import run ${runId} is ${progress.status}`, {
      runId,
      status: progress.status,
    })
  }
  return progress
}

export async function discardImportPreview(
  actor: Actor,
  runIdRaw: string,
  options: ImportRunOptions = {},
): Promise<ImportRunProgress> {
  requireImport(actor)
  return discardPreview(actor, runIdOf(runIdRaw), 'PRODUCT', options.db)
}

// ---------------------------------------------------------------------------
// SONUÇ VE RAPOR
// ---------------------------------------------------------------------------

export interface ImportRunReportRow {
  rowNumber: number
  sku: string
  name: string
  status: string
  column: string
  message: string
}

/**
 * Rapor dosyasının sütunları. Satır numarası ve sütun adı birlikte: 60
 * sorunlu satırı ekrandan okuyup düzeltmek mümkün değil, kullanıcı iki
 * dosyayı yan yana açıp düzeltiyor.
 */
export function importRunReportColumns(): SheetColumn<ImportRunReportRow>[] {
  return [
    { header: 'Satır', width: 8, value: (r) => r.rowNumber },
    { header: 'Stok Kodu', width: 16, value: (r) => r.sku },
    { header: 'Ürün Adı', width: 32, value: (r) => r.name },
    { header: 'Durum', width: 12, value: (r) => r.status },
    { header: 'Sütun', width: 16, value: (r) => r.column },
    { header: 'Açıklama', width: 60, value: (r) => r.message },
  ]
}

/**
 * Kullanıcının düzeltmesi ya da bilmesi gereken bütün satırlar: hatalı,
 * yazılamayan, çakışan, belirsiz, işlenmeyen ve açılış stoğu notu olanlar
 * (T172'nin rapor kısmı). Sorunsuz aktarılan satır raporda yok.
 *
 * `limit`: ekran için ilk satırlar; rapor dosyası için verilmez.
 */
export async function importRunReport(
  actor: Actor,
  runIdRaw: string,
  options: ImportRunOptions & { limit?: number } = {},
): Promise<ImportRunReportRow[]> {
  requireImport(actor)
  return reportOf(actor, runIdOf(runIdRaw), 'PRODUCT', options)
}

/**
 * İki türün raporu aynı sorgu: envanterde ek olarak "depoya atama bekliyor"
 * satırları (SKIPPED, `unassigned`) çıkıyor; "değişiklik yok" satırı
 * düzeltilecek ya da bilinecek bir şey taşımadığı için raporda yok.
 */
async function reportOf(
  actor: Actor,
  runId: string,
  kind: ImportRunKind,
  options: ImportRunOptions & { limit?: number },
): Promise<ImportRunReportRow[]> {
  return withTenant(
    actor.tenantId,
    async (tx) => {
      const [run] = await tx
        .select({ status: importRuns.status, notices: importRuns.notices, columns: importRuns.columns })
        .from(importRuns)
        .where(and(eq(importRuns.tenantId, actor.tenantId), eq(importRuns.id, runId), eq(importRuns.kind, kind)))
      if (!run) throw notFound(runId)
      // Stok adımının sütunu: mal kabulünde Gelen Miktar, eski kayıtlarda Açılış Stoğu.
      const stockColumn =
        kind === 'INVENTORY'
          ? INVENTORY_COLUMN_LABELS.qty
          : ((run.columns as string[] | null) ?? []).includes('receiptQty')
            ? COLUMN_LABELS.receiptQty
            : 'Açılış Stoğu'
      // Aktarım sürerken bekleyen satır "işlenmedi" değil; yalnız kapanmış aktarımda.
      const closed = run.status === 'DONE' || run.status === 'CANCELLED'
      // Eski sürüm yüzünden durdurulan aktarımda sebep raporda da yazıyor (T224 D3):
      // kullanıcı "iptal etmedim" diye kalan satırları kaybolmuş sanmasın.
      const notProcessed = ((run.notices as string[] | null) ?? []).includes(OUTDATED_RUN_NOTICE)
        ? 'Uygulama güncellendiği için durduruldu; işlenmedi. Dosyayı yeniden yükleyin.'
        : 'İptal edildiği için işlenmedi'

      const rows = await tx
        .select({
          rowNumber: importRunRows.rowNumber,
          sku: importRunRows.sku,
          name: importRunRows.name,
          status: importRunRows.status,
          issues: importRunRows.issues,
          message: importRunRows.message,
          openingOutcome: importRunRows.openingOutcome,
          cells: importRunRows.cells,
        })
        .from(importRunRows)
        .where(
          and(
            eq(importRunRows.tenantId, actor.tenantId),
            eq(importRunRows.runId, runId),
            or(
              inArray(importRunRows.status, ['INVALID', 'FAILED', 'CONFLICT', 'UNCERTAIN', 'IN_PROGRESS']),
              closed ? eq(importRunRows.status, 'PENDING') : undefined,
              inArray(importRunRows.openingOutcome, ['SKIPPED', 'FAILED']),
              // Stoğu değişmeyecek bildirilen satırlar: depoya atama bekliyor, depo belirlenemedi.
              and(eq(importRunRows.status, 'SKIPPED'), isNotNull(importRunRows.message)),
            ),
          ),
        )
        .orderBy(asc(importRunRows.rowNumber))
        .limit(options.limit ?? IMPORT_ROW_LIMIT)

      return rows.flatMap((r) => {
        const status = r.status as ImportRowStatus
        const sku = r.sku ?? r.cells.sku ?? ''
        const name = r.name ?? r.cells.name ?? ''
        const base = { rowNumber: r.rowNumber, sku, name, status: IMPORT_ROW_STATUSES[status].tr }
        if (status === 'INVALID') {
          return (r.issues ?? []).map((i) => ({ ...base, column: i.column, message: i.message }))
        }
        if (status === 'PENDING') {
          return [{ ...base, column: '', message: notProcessed }]
        }
        if (status === 'IN_PROGRESS') {
          return [{ ...base, status: IMPORT_ROW_STATUSES.UNCERTAIN.tr, column: '', message: 'Kesinti: sonucu doğrulanamadı. Ürünü kontrol edin.' }]
        }
        return [{ ...base, column: status === 'DONE' ? stockColumn : '', message: r.message ?? '' }]
      })
    },
    options.db,
  )
}

// ---------------------------------------------------------------------------
// ENVANTER DOSYASI (T218, PRD-18)
//
// Aynı kayıt ve parça işleyici; satır işi `inventory-import.ts`'te. Akış:
//   startInventoryRun → appendInventoryRows → finalizeInventoryPreview
//   → beginInventoryRun (depolar burada açılıyor) → processInventoryChunk …
// ---------------------------------------------------------------------------

/**
 * Envanter aktarımının yetkisi: stoğu dosyadaki sayıya çeken sayım onayı
 * (yalnız yönetici). Dosyada yeni ürün varsa onayda ayrıca `product:create`.
 */
function requireInventory(actor: Actor): void {
  requirePermission(actor, 'count:approve')
}

const inventoryStartSchema = z
  .object({
    fileName: z.string().trim().min(1).max(255),
    fileBytes: z.number().int().nonnegative().max(IMPORT_FILE_BYTES_LIMIT),
    totalRows: z.number().int().min(1).max(IMPORT_ROW_LIMIT),
    columns: z
      .array(z.enum(INVENTORY_FIELDS as [InventoryField, ...InventoryField[]]))
      .max(INVENTORY_FIELDS.length),
    unreadColumns: z
      .array(z.string().trim().max(INVENTORY_HEADER_LIMIT))
      .max(INVENTORY_UNREAD_COLUMNS_LIMIT)
      .default([]),
  })
  .refine((v) => INVENTORY_REQUIRED_FIELDS.every((f) => v.columns.includes(f)), {
    message: 'Malzeme Kodu sütunu gerekli',
    path: ['columns'],
  })

/**
 * Dosya düzeyi bilgiler. Dosyada olmayan ürünün değişmediği AÇIKÇA
 * söyleniyor (CEO-7): kullanıcı "dosyada yoksa sıfırlanır" sanıp stoğu sıfır
 * olan ürünleri dosyadan çıkarmış olabilir.
 */
function inventoryNotices(unreadColumns: string[], columns: readonly InventoryField[]): string[] {
  const notices = ['Dosyada olmayan ürünlerin ve depoların stoğu değişmez.']
  // PRD-26: stok sütunu isteğe bağlı; yoksa yalnız ürün bilgisi ve fiyat.
  if (!columns.includes('qty')) {
    notices.push(
      `Dosyada ${INVENTORY_COLUMN_LABELS.qty} sütunu yok: stok değişmez, yalnız ürün bilgisi ve seçilen fiyatlar güncellenir.${columns.includes('depot') ? ' Ambar sütunu bu yüzden okunmadı.' : ''}`,
    )
  } else {
    notices.push(`${INVENTORY_COLUMN_LABELS.qty} hücresi boş olan satırda stok değişmez; 0 stoğu sıfırlar.`)
  }
  const kept = INVENTORY_PRODUCT_FIELDS.filter((f) => f !== 'unit' && columns.includes(f))
  if (kept.length > 0) {
    notices.push(
      `Boş hücreler mevcut değerleri değiştirmez (${kept.map((f) => INVENTORY_COLUMN_LABELS[f]).join(', ')}). Birim ve barkod bu ekrandan değişmez.`,
    )
  }
  if (unreadColumns.length > 0) {
    notices.push(
      `Okunmayan sütunlar: ${unreadColumns.join(', ')}. Ortalama Değer ve Envanter Tutarı fiyat değildir; fiyat için Alış Fiyatı ve Satış Fiyatı sütunları okunur.`,
    )
  }
  return notices
}

export async function startInventoryRun(
  actor: Actor,
  raw: unknown,
  options: ImportRunOptions = {},
): Promise<{ runId: string }> {
  requireInventory(actor)
  const input = parseOrThrow(inventoryStartSchema, raw)
  const runId = await withTenant(
    actor.tenantId,
    async (tx) => {
      await pruneImportRuns(tx, actor.tenantId)
      const [row] = await tx
        .insert(importRuns)
        .values({
          tenantId: actor.tenantId,
          createdBy: actor.userId,
          kind: 'INVENTORY',
          fileName: input.fileName,
          fileBytes: input.fileBytes,
          totalRows: input.totalRows,
          columns: input.columns,
          notices: inventoryNotices(input.unreadColumns, input.columns),
        })
        .returning({ id: importRuns.id })
      return row!.id
    },
    options.db,
  )
  return { runId }
}

const inventoryAppendSchema = z.object({
  rows: z.array(rawInventoryRowSchema).min(1).max(IMPORT_APPEND_MAX_ROWS),
})

export async function appendInventoryRows(
  actor: Actor,
  runIdRaw: string,
  raw: unknown,
  options: ImportRunOptions = {},
): Promise<{ received: number; total: number }> {
  requireInventory(actor)
  const runId = runIdOf(runIdRaw)
  const input = parseOrThrow(inventoryAppendSchema, raw)
  return appendRows(actor, runId, 'INVENTORY', input.rows, options)
}

/** Son uygulanan (başlamış) envanter dosyası (K3, CEO-5): ad ve tarih. */
export interface LastInventoryFile {
  fileName: string
  startedAt: Date
  finishedAt: Date | null
  status: ImportRunStatus
}

export interface InventoryRunPreview {
  runId: string
  counts: {
    create: number
    newProducts: number
    update: number
    unchanged: number
    unassigned: number
    error: number
    ambiguous: number
    increase: number
    decrease: number
    /** Bilgisi ya da fiyatı yazılacak mevcut ürün (PRD-26). */
    productUpdates: number
    /** Envanter Miktarı hücresi boş, stoğu değişmeyecek satır (K4). */
    emptyQty: number
    /** Depo belirlenemediği için stoğu değişmeyecek satır (çok depo, Ambar boş). */
    noDepot: number
  }
  /**
   * Dosyada tanınan sütunlar, kullanıcının dosyada aradığı adlarla. Etiket
   * sunucudan: istemci `inventory-file`'ı ana pakete alsaydı dosya okuyucusu
   * (ExcelJS) sayfa paketine girerdi.
   */
  columns: string[]
  /** Geçerli satırların depoları; `isNew` onayda açılacak. */
  depots: { name: string; isNew: boolean }[]
  /** Dosyanın yeni depoları ve onay durumu (B4); Mal Kabul'le aynı alan. */
  newDepots: NewDepotsPlan | null
  /**
   * Yazılacak satırların (yeni ürün ve güncelleme) ilk `IMPORT_SAMPLE_SIZE`'ı:
   * depo ve o deponun eski → yeni miktarı. Kullanıcı onaydan önce dosyadaki
   * sayının "eklenecek" değil "yeni toplam" olduğunu satır üzerinde görüyor.
   */
  changes: {
    rowNumber: number
    sku: string
    name: string
    /** Deposuz işletmede boş: hedef toplam stok. */
    depot: string
    unit: Unit
    oldQty: number
    newQty: number
    newProduct: boolean
    newDepot: boolean
  }[]
  notices: string[]
  /** İlk `IMPORT_SAMPLE_SIZE` hatalı satır; tamamı raporda. */
  errors: { rowNumber: number; sku: string; name: string; issues: { column: string; message: string }[] }[]
  /** Depoya atama bekleyen satırlar (ilk `IMPORT_SAMPLE_SIZE`). */
  unassigned: { rowNumber: number; sku: string; name: string; message: string }[]
  /** Depo belirlenemediği için stoğu değişmeyecek satırlar (ilk `IMPORT_SAMPLE_SIZE`). */
  noDepot: { rowNumber: number; sku: string; name: string; message: string }[]
  /** Aynı içerik daha önce uygulandıysa o dosya: onay "yeni sayım" onayı ister. */
  repeatOf: { fileName: string; startedAt: Date } | null
  lastFile: LastInventoryFile | null
  /** Fiyat seçenekleri ve onayı ürün aktarımıyla aynı (T224, PRC-16; PRD-26). */
  previewToken: string
  priceOptions: PriceUpdateOptions
  priceColumns: { purchase: boolean; sale: boolean }
  priceChanges: ImportRunPreview['priceChanges']
  unappliedPriceChanges: ImportRunPreview['unappliedPriceChanges']
  priceSamples: ImportRunPreview['priceSamples']
}

/**
 * Bütün satırlar geldikten sonra önizlemeyi BİR KEZ hesaplar, satır
 * kararlarını ve içerik parmak izini kayda yazar. Ürün, depo ve stok
 * verisine HİÇBİR ŞEY yazılmıyor.
 *
 * PRD-26: fiyat seçenekleri ve yeni depo onayı (B4) `options.previewOptions`
 * ile (ürün aktarımının şeması); her önizleme yeni bir kimlik üretiyor ve PREVIEWED kayıt yeniden
 * önizlenebiliyor (seçenek değişince).
 */
export async function finalizeInventoryPreview(
  actor: Actor,
  runIdRaw: string,
  options: ImportRunOptions & { previewOptions?: unknown } = {},
): Promise<InventoryRunPreview> {
  requireInventory(actor)
  const runId = runIdOf(runIdRaw)
  const db = options.db
  const { prices, createNewDepots } = parsePreviewOptions(options.previewOptions ?? {})
  const previewToken = randomUUID()

  const { run, rows } = await withTenant(
    actor.tenantId,
    async (tx) => {
      const [run] = await tx
        .select({
          status: importRuns.status,
          totalRows: importRuns.totalRows,
          columns: importRuns.columns,
          notices: importRuns.notices,
        })
        .from(importRuns)
        .where(and(eq(importRuns.tenantId, actor.tenantId), eq(importRuns.id, runId), eq(importRuns.kind, 'INVENTORY')))
      if (!run) throw notFound(runId)
      if (run.status !== 'UPLOADING' && run.status !== 'PREVIEWED') throw wrongState(runId, run.status)
      const rows = await tx
        .select({ rowNumber: importRunRows.rowNumber, cells: importRunRows.cells })
        .from(importRunRows)
        .where(and(eq(importRunRows.tenantId, actor.tenantId), eq(importRunRows.runId, runId)))
        .orderBy(asc(importRunRows.rowNumber))
      return { run, rows }
    },
    db,
  )
  if (rows.length !== run.totalRows) throw wrongState(runId, 'INCOMPLETE')

  const columns = run.columns as InventoryField[]
  const preview = await previewInventory(actor, rows as RawInventoryRow[], {
    db,
    columns,
    priceUpdates: prices,
    createNewDepots,
  })

  const { repeatOf, lastFile } = await withTenant(
    actor.tenantId,
    async (tx) => {
      const [locked] = await tx
        .select({ status: importRuns.status })
        .from(importRuns)
        .where(and(eq(importRuns.tenantId, actor.tenantId), eq(importRuns.id, runId)))
        .for('update')
      // İki önizleme yarışırsa sonra yazan kazanıyor; onay başladıysa yazılmıyor.
      if (locked?.status !== 'UPLOADING' && locked?.status !== 'PREVIEWED') {
        throw wrongState(runId, locked?.status ?? 'GONE')
      }

      for (let i = 0; i < preview.rows.length; i += 1_000) {
        const batch = preview.rows.slice(i, i + 1_000).map((r) => ({
          row_number: r.rowNumber,
          action: r.action,
          sku: r.sku,
          name: r.name,
          issues: r.issues,
          data: r.data ?? null,
          product_id: r.productId ?? null,
          product_version: r.productVersion ?? null,
          message: r.message ?? null,
        }))
        await tx.execute(sql`
          UPDATE import_run_rows AS r
             SET action = x.action, sku = x.sku, name = x.name, issues = x.issues, data = x.data,
                 product_id = x.product_id, product_version = x.product_version, message = x.message,
                 status = CASE WHEN x.action = 'error' THEN 'INVALID'
                               WHEN x.action IN ('unchanged', 'unassigned') THEN 'SKIPPED'
                               ELSE 'PENDING' END
            FROM jsonb_to_recordset(${JSON.stringify(batch)}::jsonb) AS x(
                 row_number int, action text, sku text, name text, issues jsonb, data jsonb,
                 product_id uuid, product_version text, message text)
           WHERE r.tenant_id = ${actor.tenantId}::uuid AND r.run_id = ${runId}::uuid
             AND r.row_number = x.row_number
        `)
      }
      await tx
        .update(importRuns)
        .set({
          status: 'PREVIEWED',
          previewedAt: sql`now()`,
          contentHash: preview.contentHash,
          previewToken,
          updatePurchasePrices: prices.updatePurchasePrices,
          updateSalePrices: prices.updateSalePrices,
        })
        .where(and(eq(importRuns.tenantId, actor.tenantId), eq(importRuns.id, runId)))
      return {
        repeatOf: await repeatOfRun(tx, actor.tenantId, runId, preview.contentHash, 'INVENTORY'),
        lastFile: await lastInventoryFileIn(tx, actor.tenantId),
      }
    },
    db,
  )

  const errorRows = preview.rows.filter((r) => r.action === 'error')
  const noteRows = (skip: 'UNASSIGNED' | 'NO_DEPOT') =>
    preview.rows
      .filter((r) => r.data?.stockSkip === skip)
      .slice(0, IMPORT_SAMPLE_SIZE)
      .map((r) => ({ rowNumber: r.rowNumber, sku: r.sku, name: r.name, message: r.message ?? '' }))
  // Eski → yeni miktar: yeni ürünün her stok satırı (0 dahil) ve mevcut ürünün
  // stoğu değişecek satırı. Yalnız ürün bilgisi güncellenen satır burada yok.
  const writeRows = preview.rows.filter(
    (r) =>
      r.data?.targetQty !== undefined &&
      (r.action === 'create' ||
        (r.action === 'update' && scaledFromNumber(r.data.targetQty) !== scaledFromNumber(r.data.expectedQty ?? 0))),
  )
  const { priceChanges, unappliedPriceChanges, priceSamples } = priceSummary(preview.productRows)
  return {
    runId,
    counts: preview.counts,
    columns: INVENTORY_FIELDS.filter((f) => columns.includes(f)).map((f) => INVENTORY_COLUMN_LABELS[f]),
    depots: preview.depots,
    newDepots: preview.newDepots,
    changes: writeRows.slice(0, IMPORT_SAMPLE_SIZE).map((r) => ({
      rowNumber: r.rowNumber,
      sku: r.sku,
      name: r.name,
      depot: r.data!.depotName ?? '',
      unit: r.data!.unit,
      oldQty: r.data!.expectedQty ?? 0,
      newQty: r.data!.targetQty!,
      newProduct: r.action === 'create',
      newDepot: Boolean(r.data!.newDepot),
    })),
    notices: [...run.notices, ...priceNotices(columns, prices, unappliedPriceChanges)],
    errors: errorRows
      .slice(0, IMPORT_SAMPLE_SIZE)
      .map((r) => ({ rowNumber: r.rowNumber, sku: r.sku, name: r.name, issues: r.issues })),
    unassigned: noteRows('UNASSIGNED'),
    noDepot: noteRows('NO_DEPOT'),
    repeatOf,
    lastFile,
    previewToken,
    priceOptions: prices,
    priceColumns: { purchase: columns.includes('purchasePrice'), sale: columns.includes('salePrice') },
    priceChanges,
    unappliedPriceChanges,
    priceSamples,
  }
}

/**
 * Aynı içerikle başlamış önceki aktarım, aynı türde (envanter K3; mal kabulü
 * PRD-26). Başlamamış (yalnız önizlenmiş) dosya sayılmıyor: stoğa hiç dokunmadı.
 * Tür ayrı: aynı içerik bir kez sayım, bir kez mal kabulü olarak yüklenebilir;
 * izleri farklı alanlardan hesaplanıyor.
 */
async function repeatOfRun(
  tx: Tx,
  tenantId: string,
  runId: string,
  contentHash: string | null,
  kind: ImportRunKind,
): Promise<{ fileName: string; startedAt: Date } | null> {
  if (!contentHash) return null
  const [prev] = await tx
    .select({ fileName: importRuns.fileName, startedAt: importRuns.startedAt })
    .from(importRuns)
    .where(
      and(
        eq(importRuns.tenantId, tenantId),
        eq(importRuns.kind, kind),
        eq(importRuns.contentHash, contentHash),
        ne(importRuns.id, runId),
        isNotNull(importRuns.startedAt),
      ),
    )
    .orderBy(desc(importRuns.startedAt))
    .limit(1)
  return prev ? { fileName: prev.fileName, startedAt: prev.startedAt! } : null
}

async function lastInventoryFileIn(tx: Tx, tenantId: string): Promise<LastInventoryFile | null> {
  const [last] = await tx
    .select({
      fileName: importRuns.fileName,
      startedAt: importRuns.startedAt,
      finishedAt: importRuns.finishedAt,
      status: importRuns.status,
    })
    .from(importRuns)
    .where(and(eq(importRuns.tenantId, tenantId), eq(importRuns.kind, 'INVENTORY'), isNotNull(importRuns.startedAt)))
    .orderBy(desc(importRuns.startedAt))
    .limit(1)
  return last
    ? { fileName: last.fileName, startedAt: last.startedAt!, finishedAt: last.finishedAt, status: last.status as ImportRunStatus }
    : null
}

/** Son uygulanan envanter dosyasının adı ve tarihi; ekranın üstünde gösteriliyor. */
export async function getLastInventoryFile(
  actor: Actor,
  options: ImportRunOptions = {},
): Promise<LastInventoryFile | null> {
  requireInventory(actor)
  return withTenant(actor.tenantId, (tx) => lastInventoryFileIn(tx, actor.tenantId), options.db)
}

const beginInventorySchema = z.object({
  confirmNewCount: z.boolean().default(false),
  // PRD-26: fiyat seçenekleri ve onay ürün aktarımıyla aynı (`checkPriceConfirmation`).
  updatePurchasePrices: z.boolean().default(false),
  updateSalePrices: z.boolean().default(false),
  priceConfirmation: z.string().uuid().optional(),
  ...depotConfirmationShape,
})

/**
 * Kullanıcı önizlemeyi onayladı. Tek transaction'da: aynı içerik kontrolü,
 * yeni depoların açılması ve aktarımın başlaması. Depo ancak burada açılıyor:
 * önizleme ya da onaylanmamış dosya hiçbir depo bırakmıyor.
 *
 * AYNI İÇERİK (K3): daha önce uygulanmış içerik `confirmNewCount` olmadan
 * başlamıyor. Kontrol SUNUCUDA: yalnız ekranda olsaydı istek doğrudan
 * gönderilerek atlanabilirdi. Aynı aktarımın yeniden onayı (ilk yanıt
 * kaybolduysa) hata değil, ilerlemeyi döndürüyor.
 */
export async function beginInventoryRun(
  actor: Actor,
  runIdRaw: string,
  raw: unknown = {},
  options: ImportRunOptions = {},
): Promise<ImportRunProgress> {
  requireInventory(actor)
  const runId = runIdOf(runIdRaw)
  const input = parseOrThrow(beginInventorySchema, raw)
  const db = options.db

  const begun = await withTenant(
    actor.tenantId,
    async (tx) => {
      const [run] = await tx
        .select({
          status: importRuns.status,
          contentHash: importRuns.contentHash,
          previewToken: importRuns.previewToken,
          updatePurchasePrices: importRuns.updatePurchasePrices,
          updateSalePrices: importRuns.updateSalePrices,
        })
        .from(importRuns)
        .where(and(eq(importRuns.tenantId, actor.tenantId), eq(importRuns.id, runId), eq(importRuns.kind, 'INVENTORY')))
        .for('update')
      if (!run) throw notFound(runId)
      if (run.status !== 'PREVIEWED') return false
      // Eski sürümün önizlemesinde seçenekler kapalı ve kimlik yok: kapalı
      // seçenekle onay geçiyor, açık seçenek onay kimliği olmadan geçmiyor.
      const pricesOn = checkPriceConfirmation(runId, run, input)

      const [creates] = await tx
        .select({ rowNumber: importRunRows.rowNumber })
        .from(importRunRows)
        .where(
          and(
            eq(importRunRows.tenantId, actor.tenantId),
            eq(importRunRows.runId, runId),
            eq(importRunRows.action, 'create'),
            eq(importRunRows.status, 'PENDING'),
          ),
        )
        .limit(1)
      if (creates) requirePermission(actor, 'product:create')

      if (!input.confirmNewCount) {
        const repeat = await repeatOfRun(tx, actor.tenantId, runId, run.contentHash, 'INVENTORY')
        if (repeat) {
          throw new AppError('IMPORT_REPEAT_UNCONFIRMED', `content already applied by ${repeat.fileName}`, {
            fileName: repeat.fileName,
            startedAt: repeat.startedAt.toISOString(),
          })
        }
      }

      await resolveRunDepots(tx, actor.tenantId, runId, depotsConfirmed(run, input))
      await tx
        .update(importRuns)
        .set({ status: 'RUNNING', startedAt: sql`now()`, ...(pricesOn ? { pricesConfirmedAt: sql`now()` } : {}) })
        .where(and(eq(importRuns.tenantId, actor.tenantId), eq(importRuns.id, runId)))
      return true
    },
    db,
  )
  const progress = await progressIn(actor, runId, 'INVENTORY', db)
  if (!begun && progress.status !== 'RUNNING') throw wrongState(runId, progress.status)
  return progress
}

/** Bir sonraki envanter satır grubunu işler (bkz. `processImportChunk`). */
export async function processInventoryChunk(
  actor: Actor,
  runIdRaw: string,
  options: ImportChunkOptions = {},
): Promise<ImportRunProgress> {
  requireInventory(actor)
  const runId = runIdOf(runIdRaw)
  const [run] = await withTenant(
    actor.tenantId,
    (tx) =>
      tx
        .select({ fileName: importRuns.fileName })
        .from(importRuns)
        .where(and(eq(importRuns.tenantId, actor.tenantId), eq(importRuns.id, runId), eq(importRuns.kind, 'INVENTORY'))),
    options.db,
  )
  if (!run) throw notFound(runId)
  return runChunk(
    actor,
    runId,
    'INVENTORY',
    {
      // Satırı alan kira yenilemesinin nesnesi: ürün açılışı ve hareket kiraya bağlı (T254).
      apply: (row, lease) =>
        applyInventoryRow(actor, { id: runId, fileName: run.fileName }, row, {
          db: options.db,
          grant: lease.priceGrant,
        }),
      verify: verifyInventoryRow,
    },
    options,
  )
}

export async function getInventoryRunProgress(
  actor: Actor,
  runIdRaw: string,
  options: ImportRunOptions = {},
): Promise<ImportRunProgress> {
  requireInventory(actor)
  return progressIn(actor, runIdOf(runIdRaw), 'INVENTORY', options.db)
}

export async function cancelInventoryRun(
  actor: Actor,
  runIdRaw: string,
  options: ImportRunOptions = {},
): Promise<ImportRunProgress> {
  requireInventory(actor)
  return cancelRun(actor, runIdOf(runIdRaw), 'INVENTORY', verifyInventoryRow, options.db)
}

/** Envanteri Güncelle önizlemesini bırakır; kural `discardPreview`'da. */
export async function discardInventoryPreview(
  actor: Actor,
  runIdRaw: string,
  options: ImportRunOptions = {},
): Promise<ImportRunProgress> {
  requireInventory(actor)
  return discardPreview(actor, runIdOf(runIdRaw), 'INVENTORY', options.db)
}

export async function inventoryRunReport(
  actor: Actor,
  runIdRaw: string,
  options: ImportRunOptions & { limit?: number } = {},
): Promise<ImportRunReportRow[]> {
  requireInventory(actor)
  return reportOf(actor, runIdOf(runIdRaw), 'INVENTORY', options)
}

// ---------------------------------------------------------------------------

/**
 * ============================================================================
 * KAYDEDİLEN DEĞİŞİKLİKLER (T304, S6)
 *
 * Aktarımın GERÇEKTEN yazdığı değişiklikler; kaynak yalnız kayda bağlı üç
 * kayıt: stok defteri (`stock_movements`), ürün değişiklik geçmişi
 * (`product_changes`) ve fiyat geçmişi (`product_price_changes`). Üçü de
 * değişikliği yapan transaction'ın içinde, `import_run_id` ile yazılıyor.
 * Önizleme (tahmin) ve bugünkü stok KULLANILMIYOR: ikisi de "kaydedilen"
 * olmayan bir değeri kaydedilmiş gibi gösterirdi.
 *
 * Stokta önceki/yeni değer:
 * - Mal Kabul: yalnız fark (+N). Defter önceki bakiyeyi saklamıyor; `created_at`
 *   transaction başlangıcı olduğu için defter toplamıyla sıra kurmak da
 *   güvenilir değil (`DAT-39`, migration yapılmadı).
 * - Envanteri Güncelle: hareket yalnız kilit altında depo miktarı satırın
 *   `expectedQty`'sine eşitse yazılıyor (`createMovement`, inventory). Önceki =
 *   `expectedQty`, yeni = `targetQty`; ancak satır anahtarla eşleşiyor ve
 *   `hedef − beklenen` hareketin farkına eşitse. Satır saklama süresinde
 *   silindiyse ya da tutmuyorsa önceki/yeni yok, yalnız fark.
 *
 * Satır–hareket eşleşmesi idempotency anahtarıyla (`receiptKey` /
 * `inventoryKey(runId, satır)`): ürün ve depo ile eşleştirilseydi aynı ürünün
 * iki satırı birbirine karışırdı.
 *
 * FİYAT GİZLİLİĞİ (S7, INV-10): `price:read` yoksa fiyat geçmişi hiç
 * okunmuyor; yalnız fiyatı değişen ürün listeye de girmiyor (girseydi "bu
 * ürünün fiyatı değişti" bilgisi sızardı). Hareketin fiyat sütunları hiç seçilmiyor.
 * ============================================================================
 */

export const IMPORT_RUN_CHANGES_PAGE = 100

export interface ImportRunStockChange {
  depotName: string | null
  /** Defterdeki fark, `numeric` metni ("5.000", "-2.000"). */
  delta: string
  /** Yalnız Envanteri Güncelle ve güvenilir eşleşmede (yukarıdaki kural). */
  before?: string
  after?: string
  /** Hareketi yazan satır; anahtarla eşleşmediyse yok. */
  rowNumber?: number
  /** Satırın sonucu; DONE değilse ekran bunu ayrıca söylüyor. */
  rowStatus?: ImportRowStatus
}

export interface ImportRunPriceChange {
  field: ProductPriceField
  oldPrice: string | null
  newPrice: string | null
}

export interface ImportRunChangedProduct {
  productId: string
  sku: string
  name: string
  /** Bu aktarım ürünü açtı (`product_changes` CREATED). */
  created: boolean
  stock: ImportRunStockChange[]
  fields: ProductChangeItem[]
  /** `price:read` yoksa alan YOK (null değil): S7. */
  prices?: ImportRunPriceChange[]
}

export interface ImportRunChangesPage {
  total: number
  offset: number
  nextOffset: number | null
  products: ImportRunChangedProduct[]
}

const changesOffsetSchema = z.number().int().min(0).max(IMPORT_ROW_LIMIT)

export async function importRunChanges(
  actor: Actor,
  runIdRaw: string,
  offset: number,
  options: ImportRunOptions = {},
): Promise<ImportRunChangesPage> {
  requireImport(actor)
  return changesOf(actor, runIdOf(runIdRaw), 'PRODUCT', offset, options.db)
}

export async function inventoryRunChanges(
  actor: Actor,
  runIdRaw: string,
  offset: number,
  options: ImportRunOptions = {},
): Promise<ImportRunChangesPage> {
  requireInventory(actor)
  return changesOf(actor, runIdOf(runIdRaw), 'INVENTORY', offset, options.db)
}

async function changesOf(
  actor: Actor,
  runId: string,
  kind: ImportRunKind,
  offsetRaw: number,
  db?: Db,
): Promise<ImportRunChangesPage> {
  const offset = parseOrThrow(changesOffsetSchema, offsetRaw)
  const withPrices = canSeePrices(actor)
  const tenantId = actor.tenantId
  return withTenant(
    tenantId,
    async (tx) => {
      const [run] = await tx
        .select({ id: importRuns.id })
        .from(importRuns)
        .where(and(eq(importRuns.tenantId, tenantId), eq(importRuns.id, runId), eq(importRuns.kind, kind)))
      if (!run) throw notFound(runId)

      const touched = sql`(
        SELECT ${stockMovements.productId} FROM ${stockMovements}
         WHERE ${stockMovements.tenantId} = ${tenantId} AND ${stockMovements.importRunId} = ${runId}
        UNION
        SELECT ${productChanges.productId} FROM ${productChanges}
         WHERE ${productChanges.tenantId} = ${tenantId} AND ${productChanges.importRunId} = ${runId}
        ${
          withPrices
            ? sql`UNION SELECT ${productPriceChanges.productId} FROM ${productPriceChanges}
                   WHERE ${productPriceChanges.tenantId} = ${tenantId} AND ${productPriceChanges.importRunId} = ${runId}`
            : sql``
        }
      )`
      const scope = and(eq(products.tenantId, tenantId), sql`${products.id} IN ${touched}`)
      const [counted] = await tx
        .select({ n: sql<number>`count(*)::int` })
        .from(products)
        .where(scope)
      const total = counted?.n ?? 0
      const page = await tx
        .select({ id: products.id, sku: products.sku, name: products.name })
        .from(products)
        .where(scope)
        .orderBy(asc(products.sku), asc(products.id))
        .limit(IMPORT_RUN_CHANGES_PAGE)
        .offset(offset)
      const nextOffset = offset + page.length < total ? offset + page.length : null
      if (page.length === 0) return { total, offset, nextOffset, products: [] }
      const ids = page.map((p) => p.id)

      const moves = await tx
        .select({
          productId: stockMovements.productId,
          delta: sql<string>`${stockMovements.delta}::text`,
          key: stockMovements.idempotencyKey,
          depotName: depots.name,
        })
        .from(stockMovements)
        .leftJoin(depots, and(eq(depots.tenantId, stockMovements.tenantId), eq(depots.id, stockMovements.depotId)))
        .where(
          and(
            eq(stockMovements.tenantId, tenantId),
            eq(stockMovements.importRunId, runId),
            inArray(stockMovements.productId, ids),
          ),
        )
        .orderBy(asc(stockMovements.createdAt), asc(stockMovements.id))

      // Hareketi yazan satır: anahtar satırdan hesaplanıyor (tek yönlü UUID v5).
      const rows = await tx
        .select({
          rowNumber: importRunRows.rowNumber,
          status: importRunRows.status,
          expectedQty: sql<string | null>`${importRunRows.data}->>'expectedQty'`,
          targetQty: sql<string | null>`${importRunRows.data}->>'targetQty'`,
        })
        .from(importRunRows)
        .where(
          and(
            eq(importRunRows.tenantId, tenantId),
            eq(importRunRows.runId, runId),
            inArray(importRunRows.productId, ids),
          ),
        )
      const keyOf = kind === 'INVENTORY' ? inventoryKey : receiptKey
      const rowByKey = new Map(rows.map((r) => [keyOf(runId, r.rowNumber), r]))

      const fieldRows = await tx
        .select({
          id: productChanges.id,
          productId: productChanges.productId,
          field: productChanges.field,
          oldValue: productChanges.oldValue,
          newValue: productChanges.newValue,
          barcodeKind: productChanges.barcodeKind,
        })
        .from(productChanges)
        .where(
          and(
            eq(productChanges.tenantId, tenantId),
            eq(productChanges.importRunId, runId),
            inArray(productChanges.productId, ids),
          ),
        )
        .orderBy(asc(productChanges.changedAt), asc(productChanges.id))

      const priceRows = withPrices
        ? await tx
            .select({
              productId: productPriceChanges.productId,
              field: productPriceChanges.field,
              oldPrice: sql<string | null>`${productPriceChanges.oldPrice}::text`,
              newPrice: sql<string | null>`${productPriceChanges.newPrice}::text`,
            })
            .from(productPriceChanges)
            .where(
              and(
                eq(productPriceChanges.tenantId, tenantId),
                eq(productPriceChanges.importRunId, runId),
                inArray(productPriceChanges.productId, ids),
              ),
            )
            .orderBy(asc(productPriceChanges.changedAt), asc(productPriceChanges.id))
        : []

      const order = (field: string) => PRODUCT_CHANGE_FIELD_VALUES.indexOf(field as ProductChangeField)
      return {
        total,
        offset,
        nextOffset,
        products: page.map((p) => {
          const own = fieldRows.filter((r) => r.productId === p.id)
          return {
            productId: p.id,
            sku: p.sku,
            name: p.name,
            created: own.some((r) => r.field === 'CREATED'),
            stock: moves
              .filter((m) => m.productId === p.id)
              .map((m) => stockChangeOf(m, rowByKey.get(m.key), kind)),
            fields: own
              .filter((r) => r.field !== 'CREATED')
              .sort((a, b) => order(a.field) - order(b.field))
              .map((r) => ({
                id: r.id,
                field: r.field as ProductChangeField,
                oldValue: r.oldValue,
                newValue: r.newValue,
                barcodeKind: r.barcodeKind as BarcodeKind | null,
              })),
            ...(withPrices
              ? {
                  prices: priceRows
                    .filter((r) => r.productId === p.id)
                    .map((r) => ({ field: r.field as ProductPriceField, oldPrice: r.oldPrice, newPrice: r.newPrice })),
                }
              : {}),
          }
        }),
      }
    },
    db,
  )
}

/**
 * Önceki/yeni yalnız envanterde ve satır hareketi tutarlıysa. `expectedQty` ve
 * `targetQty` satıra sayı olarak yazılmış, uygulama da onları
 * `scaledFromNumber` ile okuyor (`applyInventoryRow`); burada aynı yol.
 */
function stockChangeOf(
  move: { delta: string; depotName: string | null },
  row: { rowNumber: number; status: string; expectedQty: string | null; targetQty: string | null } | undefined,
  kind: ImportRunKind,
): ImportRunStockChange {
  const base: ImportRunStockChange = { depotName: move.depotName, delta: move.delta }
  if (!row) return base
  const linked = { ...base, rowNumber: row.rowNumber, rowStatus: row.status as ImportRowStatus }
  if (kind !== 'INVENTORY' || row.expectedQty === null || row.targetQty === null) return linked
  if (!Number.isFinite(Number(row.expectedQty)) || !Number.isFinite(Number(row.targetQty))) return linked
  const expected = scaledFromNumber(Number(row.expectedQty))
  const target = scaledFromNumber(Number(row.targetQty))
  if (target - expected !== parseScaled(move.delta)) return linked
  return { ...linked, before: formatScaled(expected), after: formatScaled(target) }
}
