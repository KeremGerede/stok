import { createHash } from 'node:crypto'
import {
  AppError,
  type ImportRowAction,
  type Unit,
  formatQty,
  inventoryAdjustmentSchema,
  unitDecimals,
} from '@stok/shared'
import { type Db, type Tx, importRunRows, products, stockMovements, withTenant } from '@stok/db'
import { and, eq, inArray, sql } from 'drizzle-orm'
import { z } from 'zod'
import { type Actor, requirePermission } from './authz'
import { AMBIGUOUS_SKU_PREFIX, ambiguousSkus } from './sku-keys'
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
import {
  type ImportIssue,
  type PreviewRow,
  type PriceUpdateOptions,
  type RowOutcome,
  type RowVerdict,
  UNKNOWN_UNIT_MESSAGE,
  applyProductStep,
  messageOf,
  parseUnit,
  previewImport,
  unitMismatchMessage,
} from './import'
import {
  INVENTORY_COLUMN_LABELS,
  INVENTORY_FIELDS,
  INVENTORY_PRODUCT_FIELDS,
  type InventoryField,
  type RawInventoryRow,
} from './inventory-file'
import { createMovement } from './movements'
import { fitsDecimals, formatScaled, parseScaled, scaledFromNumber, scaledToNumber } from './numeric'
import { COLUMN_LABELS, IMPORT_CELL_LIMIT, type ImportField, type ParsedRow, type RawRow } from './product-file'
import { PRODUCT_VERSION } from './products'
import { type RunPriceGrant, leaseGuard } from './run-grant'
import { ambiguousNumberMessage, isAmbiguousTurkishNumber, parseTurkishNumber } from './sheet'
import { uuidV5 } from './uuid-v5'

/**
 * ============================================================================
 * T218 / PRD-26 — ENVANTERİ GÜNCELLE: önizleme kararları ve satırın uygulanması
 *
 * Dosyadaki miktar o deponun YENİ TOPLAMI (PRD-18): mevcut stoğa eklenmiyor,
 * fark kadar sayım düzeltmesi yazılıyor. Örnek: Depo 1 = 10, Depo 2 = 20,
 * dosyada Depo 1 = 5 → Depo 1'e −5, Depo 2'ye dokunulmuyor, toplam 25.
 *
 * PRD-26 (Dilim 2): ürün bilgisi ve fiyat da güncelleniyor; stok sütunu isteğe
 * bağlı. Ürün adımı ürün aktarımının kendisi (`previewImport`, `applyProductStep`):
 * boş hücre (PRC-14, DAT-28), kuruşa yuvarlama (PRC-15), fiyat seçenekleri ve
 * onayı (PRC-16), kira ve sürüm şartı aynı kurallarla. İkinci bir kural seti bir
 * gün ayrışırdı. Ürün adımı kodun "sahip satırında" (ilk geçerli satır) bir kez;
 * hücreleri kodun BÜTÜN satırlarından birleştiriliyor: bir satırda dolu, ötekinde
 * boş değer kaybolmuyor; iki satırda farklı dolu değer satırları hatalı yapıyor.
 * Birim ve barkod bu ekrandan değişmiyor (K5).
 *
 * DEPO: ortak kural (`depot-keys.ts`). Ambar dolu → o depo; boş → işletmenin
 * kuralı; çok depoda stok değişmiyor ve satır bildiriliyor. Ürün ve fiyat
 * adımı depodan bağımsız.
 *
 * DEFTER: her stok yazımı `createMovement`'ın envanter seçeneğinden (DAT-24)
 * geçiyor; işaret ve sebep orada farktan türüyor, depo miktarı kilit altında
 * önizlemedeki değerle karşılaştırılıyor (değiştiyse STOCK_CHANGED → Çakışma).
 * Hareket anahtarı (aktarım, satır) çiftinden türüyor (INV-6).
 * ============================================================================
 */

/**
 * İstemciden gelen ham satırın şeması. Yalnız tanınan alanlar ve sınırlı
 * metin: Ortalama Değer ya da başka bir sütun bu kayda giremiyor.
 */
export const rawInventoryRowSchema = z.object({
  rowNumber: z.number().int().min(2).max(10_000_000),
  cells: z
    .object(
      Object.fromEntries(
        INVENTORY_FIELDS.map((f) => [f, z.string().max(IMPORT_CELL_LIMIT + 1).optional()]),
      ) as Record<InventoryField, z.ZodOptional<z.ZodString>>,
    )
    .strict(),
})

/** Stok adımı neden yok: boş miktar, depo belirlenemedi, depoya atanmamış stok. */
export type InventoryStockSkip = 'EMPTY' | 'NO_DEPOT' | 'UNASSIGNED'

/** Önizlemenin bir satır için kayda yazdığı plan. Uygulama bunu okuyor. */
export interface InventoryRowData {
  sku: string
  name: string
  unit: Unit
  /** Depo adı (kırpılmış, iç boşlukları teklenmiş): yeni depo bu adla açılıyor. */
  depotName?: string
  /** Depo anahtarı; veritabanındaki `depots.name_key` ile aynı ifadeden. Yoksa deposuz işletme. */
  depotKey?: string
  /** Onayda depo açıldıktan sonra dolduruluyor (`resolveRunDepots`). */
  depotId?: string
  /** Dosyadaki miktar: deponun yeni toplamı. Stok adımı yoksa boş. */
  targetQty?: number
  /** Önizleme anındaki depo miktarı; yazımda kilit altında karşılaştırılıyor. */
  expectedQty?: number
  newDepot?: boolean
  stockSkip?: InventoryStockSkip
  /** Yalnız `create`: yeni ürünü açan satır. Kendisiyse ürünü bu satır açıyor. */
  creatorRow?: number
  /** Ürün adımı bu satırda (kodun sahip satırı): ürün aktarımının satır verisi. */
  product?: ParsedRow
}

export type InventoryRowAction = Extract<
  ImportRowAction,
  'create' | 'update' | 'unchanged' | 'unassigned' | 'error'
>

export interface InventoryPreviewRow {
  rowNumber: number
  action: InventoryRowAction
  sku: string
  name: string
  issues: ImportIssue[]
  data?: InventoryRowData
  /** Mevcut ürünün kimliği (`update`, `unchanged`, `unassigned`). */
  productId?: string
  /** Ürün adımlı satırda ürünün önizleme anındaki sürümü (yazımda şart). */
  productVersion?: string
  /** Hata değil ama söylenmesi gereken: depoya atama bekliyor, depo belirlenemedi. */
  message?: string
  /** Önizleme sayımı için; kayda yazılmıyor. */
  ambiguous?: boolean
}

export interface InventoryPreview {
  rows: InventoryPreviewRow[]
  counts: {
    /** Yeni ürün satırı (aynı ürünün iki depo satırı iki satır). */
    create: number
    /** Açılacak ürün sayısı (malzeme kodu başına bir). */
    newProducts: number
    update: number
    unchanged: number
    unassigned: number
    error: number
    /** Hataların içinden: belirsiz eşleşme. */
    ambiguous: number
    /** Yazılacak satırların (yeni ürün ve güncelleme) içinden: depo miktarı artacak. */
    increase: number
    /** Yazılacak satırların içinden: depo miktarı azalacak. */
    decrease: number
    /** Bilgisi ya da fiyatı yazılacak mevcut ürün sayısı. */
    productUpdates: number
    /** Envanter Miktarı hücresi boş, stoğu değişmeyecek satır. */
    emptyQty: number
    /** Depo belirlenemediği için (çok depo, Ambar boş) stoğu değişmeyecek satır. */
    noDepot: number
  }
  /** Stoğu yazılacak satırların depoları; `isNew` onayda açılacak. */
  depots: { name: string; isNew: boolean }[]
  /** Dosyanın yeni depoları ve onay durumu (B4); yeni depo yoksa `null`. */
  newDepots: NewDepotsPlan | null
  /** Ürün adımlarının ürün aktarımı önizlemesi (fiyat sayıları ve örnekleri için). */
  productRows: PreviewRow[]
  /** Sunucuda, kaydedilen hücrelerden hesaplanan içerik parmak izi (K3); stok yoksa boş. */
  contentHash: string | null
}

const label = (field: InventoryField) => INVENTORY_COLUMN_LABELS[field]

/** Hedef miktarın kuralları envanter kapısıyla AYNI şemadan: iki ayrı kural seti önizlemede geçip yazımda patlayan satır üretirdi. */
const TARGET_QTY = inventoryAdjustmentSchema.shape.targetQty

interface ParsedCells {
  rowNumber: number
  sku: string
  cells: RawInventoryRow['cells']
  depotName: string
  qty?: number
  qtyText: string
  unit?: Unit
  issues: ImportIssue[]
}

/**
 * Hücreleri okur. Boş ya da belirsiz hiçbir değer varsayılana dönüşmüyor
 * (CEO-6): boş miktar 0 sayılmıyor; PRD-26 ile boş miktar "stok değişmez"
 * (K4), boş Ambar ortak depo kuralına gidiyor (Y2).
 */
function parseCells(row: RawInventoryRow): ParsedCells {
  const issues: ImportIssue[] = []
  const push = (field: InventoryField, message: string) => issues.push({ column: label(field), message })

  const sku = row.cells.sku?.trim() ?? ''
  if (sku === '') push('sku', 'Malzeme kodu boş')

  const depotName = depotNameOf(row.cells.depot)
  const depotIssue = depotName === '' ? undefined : depotNameIssue(depotName)
  if (depotIssue) push('depot', depotIssue)

  const qtyText = (row.cells.qty ?? '').trim()
  let qty: number | undefined
  const parsed = parseTurkishNumber(qtyText)
  if (parsed !== undefined) {
    if (Number.isNaN(parsed)) {
      push(
        'qty',
        isAmbiguousTurkishNumber(qtyText) ? ambiguousNumberMessage(qtyText) : 'Envanter miktarı sayı olarak okunamadı',
      )
    } else {
      const checked = TARGET_QTY.safeParse(parsed)
      if (checked.success) qty = parsed
      else push('qty', checked.error.issues[0]?.message ?? 'Envanter miktarı geçersiz')
    }
  }

  const unit = parseUnit(row.cells.unit ?? '')
  if (unit === null) push('unit', UNKNOWN_UNIT_MESSAGE)

  return {
    rowNumber: row.rowNumber,
    sku,
    cells: row.cells,
    depotName,
    ...(qty !== undefined ? { qty } : {}),
    qtyText,
    ...(unit ? { unit } : {}),
    issues,
  }
}

function fitsUnit(qty: number, unit: Unit): boolean {
  return fitsDecimals(scaledFromNumber(qty), unitDecimals(unit))
}

/** Ondalıksız birim yalnız adet (`UNITS`); kesirli adet satır hatası. */
const FRACTIONAL_COUNT_MESSAGE = 'Bu ürün adetle sayılıyor; miktar tam sayı olmalı'

/** Mevcut ürün ve ürün adımında karşılaştırılan bugünkü değerleri (veritabanı metniyle). */
interface ExistingProduct {
  id: string
  name: string
  unit: Unit
  archived: boolean
  current: {
    category: string | null
    brand: string | null
    imageUrl: string | null
    minStock: string
    purchasePrice: string | null
    salePrice: string | null
  }
}

interface LookedUp {
  depots: Awaited<ReturnType<typeof depotKeys>>
  productBySku: Map<string, ExistingProduct>
  /** Tam eşleşmeyen ve belirsiz kod → satır hatası (`sku-keys.ts`). */
  ambiguous: Map<string, string>
  /** Ürün → depo (null = atanmamış) → miktar (ölçekli). */
  stock: Map<string, Map<string | null, bigint>>
}

/**
 * Önizlemenin bütün okumaları TOPLU: 20.000 satırda satır başına sorgu
 * önizlemeyi dakikalara çıkarırdı. Depo anahtarı `depot-keys.ts`'ten (mal
 * kabulüyle aynı ifade).
 */
async function lookup(tenantId: string, depotNames: string[], skus: string[], db?: Db): Promise<LookedUp> {
  return withTenant(
    tenantId,
    async (tx) => {
      const found = await depotKeys(tx, tenantId, depotNames)
      const exact =
        skus.length === 0
          ? []
          : await tx
              .select({
                id: products.id,
                sku: products.sku,
                name: products.name,
                unit: products.unit,
                archivedAt: products.archivedAt,
                category: products.category,
                brand: products.brand,
                imageUrl: products.imageUrl,
                minStock: products.minStock,
                purchasePrice: products.purchasePrice,
                salePrice: products.salePrice,
              })
              .from(products)
              .where(and(eq(products.tenantId, tenantId), inArray(products.sku, skus)))
      const matched = new Set(exact.map((p) => p.sku))
      const unmatched = skus.filter((s) => !matched.has(s))

      // BELİRSİZ EŞLEŞME (`sku-keys.ts`): Mal Kabul ile aynı kural.
      const ambiguous = await ambiguousSkus(tx, tenantId, unmatched)

      const ids = exact.map((p) => p.id)
      const sums =
        ids.length === 0
          ? []
          : await tx
              .select({
                productId: stockMovements.productId,
                depotId: stockMovements.depotId,
                qty: sql<string>`COALESCE(SUM(${stockMovements.delta}), 0)::text`,
              })
              .from(stockMovements)
              .where(and(eq(stockMovements.tenantId, tenantId), inArray(stockMovements.productId, ids)))
              .groupBy(stockMovements.productId, stockMovements.depotId)

      const stock = new Map<string, Map<string | null, bigint>>()
      for (const s of sums) {
        const byDepot = stock.get(s.productId) ?? new Map<string | null, bigint>()
        byDepot.set(s.depotId, parseScaled(s.qty))
        stock.set(s.productId, byDepot)
      }

      return {
        depots: found,
        productBySku: new Map(
          exact.map((p) => [
            p.sku,
            {
              id: p.id,
              name: p.name,
              unit: p.unit as Unit,
              archived: p.archivedAt !== null,
              current: {
                category: p.category,
                brand: p.brand,
                imageUrl: p.imageUrl,
                minStock: p.minStock,
                purchasePrice: p.purchasePrice,
                salePrice: p.salePrice,
              },
            },
          ]),
        ),
        ambiguous,
        stock,
      }
    },
    db,
  )
}

/** Ürün aktarımının sütun adı → envanter dosyasının adı (hata mesajlarında). */
const LABEL_OF_PRODUCT_COLUMN = new Map<string, string>(
  (['sku', ...INVENTORY_PRODUCT_FIELDS] as InventoryField[]).map((f) => [
    COLUMN_LABELS[f as ImportField],
    INVENTORY_COLUMN_LABELS[f],
  ]),
)

/**
 * Ürün adımı bir şeyi DEĞİŞTİRECEK mi: ürün aktarımının yazacağı alanlar
 * (`data`; seçilmeyen fiyat zaten yok) bugünkü değerle karşılaştırılıyor. ERP
 * dosyası her yüklemede aynı adı taşıyor; değişmeyen ürünü yeniden yazmak hem
 * boşa iş hem de araya giren bir güncellemeyle gereksiz `Çakışma` olurdu.
 */
function changesProduct(data: ParsedRow, product: ExistingProduct): boolean {
  const num = (text: string | null) => (text === null ? null : Number(text))
  const c = product.current
  return (
    (data.name !== '' && data.name !== product.name) ||
    (data.category !== undefined && data.category !== c.category) ||
    (data.brand !== undefined && data.brand !== c.brand) ||
    (data.imageUrl !== undefined && data.imageUrl !== c.imageUrl) ||
    (data.minStock !== undefined && data.minStock !== num(c.minStock)) ||
    (data.purchasePrice !== undefined && data.purchasePrice !== num(c.purchasePrice)) ||
    (data.salePrice !== undefined && data.salePrice !== num(c.salePrice))
  )
}

/** Dolu iki hücre aynı değer mi: sayı alanlarında yazım farkı ("12,5" / "12,50") çelişki değil. */
const NUMERIC_FIELDS = new Set<InventoryField>(['minStock', 'purchasePrice', 'salePrice'])
function cellKey(field: InventoryField, text: string): string {
  if (!NUMERIC_FIELDS.has(field)) return text
  const n = parseTurkishNumber(text)
  return n === undefined || Number.isNaN(n) ? text : String(n)
}

/**
 * Bütün dosya için satır kararlarını verir. HİÇBİR ŞEY YAZMAZ: ne ürün, ne
 * depo, ne hareket. Depo miktarları ve ürün sürümleri bu anda okunuyor; uygulama
 * kilit altında bunlarla karşılaştırıyor.
 *
 * Satır kararları:
 *   error       dosyada düzeltilecek bir şey var (negatif/belirsiz miktar,
 *               belirsiz eşleşme, yeni üründe ad ya da birim yok, iki satırda
 *               farklı ürün bilgisi, ürün aktarımı kuralları…)
 *   create      yeni ürün (kod başına bir kez açılıyor) ve varsa stoğu
 *   update      mevcut ürün: bilgisi/fiyatı (sahip satır) ya da stoğu yazılacak
 *   unassigned  yazılacak bir şey yok, üründe deposu bilinmeyen eski stok var (S2)
 *   unchanged   yazılacak bir şey yok (stok aynı, boş miktar ya da depo belirlenemedi)
 */
export async function previewInventory(
  actor: Actor,
  raw: RawInventoryRow[],
  options: {
    db?: Db
    columns?: readonly InventoryField[]
    priceUpdates?: PriceUpdateOptions
    /** Dosyanın yeni depolarının açılması onaylandı mı (B4); yoksa kapalı. */
    createNewDepots?: boolean
  } = {},
): Promise<InventoryPreview> {
  requirePermission(actor, 'count:approve')
  const depotsConfirmed = options.createNewDepots === true
  const columns = options.columns ?? INVENTORY_FIELDS.filter((f) => raw.some((r) => r.cells[f] !== undefined))
  const stockColumn = columns.includes('qty')
  // Sütunu olmayan fiyat güncellenemez (PRC-16); dosyada geçerli satır olmasa da
  // söylenmeli: açık seçenek sessizce yok sayılsaydı ekran "güncellenecek" derdi.
  const prices = options.priceUpdates ?? { updatePurchasePrices: false, updateSalePrices: false }
  for (const [field, on] of [
    ['purchasePrice', prices.updatePurchasePrices],
    ['salePrice', prices.updateSalePrices],
  ] as const) {
    if (on && !columns.includes(field)) {
      throw new AppError('IMPORT_PRICE_COLUMN_MISSING', `price column ${field} missing`, { column: label(field) })
    }
  }

  const parsed = raw.map(parseCells)
  const depotNames = [...new Set(parsed.map((p) => p.depotName).filter((n) => n !== ''))]
  const skus = [...new Set(parsed.map((p) => p.sku).filter((s) => s !== ''))]
  const found = await lookup(actor.tenantId, depotNames, skus, options.db)
  const keyOf = (p: ParsedCells) => (p.depotName === '' ? '' : (found.depots.keyOf.get(p.depotName) ?? ''))

  // AYNI MALZEME AYNI DEPODA İKİ KEZ: iki farklı sayımdan hangisi doğru,
  // dosyadan anlaşılamıyor. Yalnız stoğu olan satırlarda (Ambar boşsa aynı
  // örtük depo sayılıyor).
  const pairs = new Map<string, number[]>()
  for (const p of parsed) {
    if (p.sku === '' || p.qty === undefined) continue
    const k = `${p.sku}\u0000${keyOf(p)}`
    pairs.set(k, [...(pairs.get(k) ?? []), p.rowNumber])
  }
  for (const p of parsed) {
    if (p.sku === '' || p.qty === undefined) continue
    const same = pairs.get(`${p.sku}\u0000${keyOf(p)}`)!
    if (same.length > 1) {
      const others = same.filter((n) => n !== p.rowNumber).join(', ')
      p.issues.push({ column: label('sku'), message: `Bu malzeme bu depoda başka satırda da var (satır ${others})` })
    }
  }

  // Belirsiz eşleşme kod başına (`sku-keys.ts`).
  for (const p of parsed) {
    if (p.sku === '' || found.productBySku.has(p.sku)) continue
    const message = found.ambiguous.get(p.sku)
    if (message) p.issues.push({ column: label('sku'), message })
  }
  const ambiguous = new Set(
    parsed.filter((p) => p.issues.some((i) => i.message.startsWith(AMBIGUOUS_SKU_PREFIX))).map((p) => p.rowNumber),
  )

  // Satır kuralları (mevcut ürün): arşiv, birim, kesirli adet.
  for (const p of parsed) {
    const product = found.productBySku.get(p.sku)
    if (!product) continue
    if (product.archived) p.issues.push({ column: label('sku'), message: 'Ürün arşivlenmiş; envanteri güncellenmez' })
    if (p.unit && p.unit !== product.unit) {
      p.issues.push({ column: label('unit'), message: unitMismatchMessage(product.unit) })
    }
    if (p.qty !== undefined && !fitsUnit(p.qty, product.unit)) {
      p.issues.push({ column: label('qty'), message: FRACTIONAL_COUNT_MESSAGE })
    }
  }

  // YENİ DEPO ONAYI YOK (B4, `depot-keys.ts`): yeni depoya stok yazacak satırın
  // tamamı atlanıyor. Bu satırlar aşağıdaki ürün birleştirmesine ve sahip satır
  // seçimine GİRMİYOR: girseydi atlanan satırın adı ya da kategorisi aynı ürünün
  // başka depodaki geçerli satırına yazılır, çelişkisi o satırı da düşürürdü.
  // Miktarı boş satır da (KK2): stok yazmasa da onaylanmamış depoya açıkça atıf
  // yapıyor; işlenseydi o satırın ürün ve fiyat değişikliği onaysız yazılırdı.
  // Onayla işleniyor ama depo açmıyor: açılacak depoya yazılacak stok yok.
  const unconfirmed = new Set<ParsedCells>()
  if (!depotsConfirmed) {
    for (const p of parsed) {
      if (p.depotName === '' || depotNameIssue(p.depotName)) continue
      if (found.depots.byKey.has(keyOf(p))) continue
      p.issues.push({ column: label('depot'), message: newDepotUnconfirmedMessage(p.depotName) })
      unconfirmed.add(p)
    }
  }

  // KOD BAŞINA ÜRÜN HÜCRELERİ: kodun bütün satırlarından birleştiriliyor.
  const bySku = new Map<string, ParsedCells[]>()
  for (const p of parsed) if (p.sku !== '' && !unconfirmed.has(p)) bySku.set(p.sku, [...(bySku.get(p.sku) ?? []), p])
  const productFields = INVENTORY_PRODUCT_FIELDS.filter((f) => columns.includes(f))
  const merged = new Map<string, Partial<Record<InventoryField, string>>>()
  for (const [sku, group] of bySku) {
    const cells: Partial<Record<InventoryField, string>> = {}
    for (const f of productFields) {
      const filled = group.map((p) => ({ row: p.rowNumber, text: (p.cells[f] ?? '').trim() })).filter((c) => c.text !== '')
      const distinct = [...new Set(filled.map((c) => cellKey(f, c.text)))]
      if (distinct.length > 1) {
        const rowsText = filled.map((c) => c.row).join(', ')
        for (const p of group) {
          p.issues.push({ column: label(f), message: `Bu malzeme kodunun satırlarında farklı ${label(f)} var (satır ${rowsText})` })
        }
      } else if (filled[0]) cells[f] = filled[0].text
    }
    merged.set(sku, cells)
  }

  // ÜRÜN ADIMI: kodun sahip satırı (ilk hatasız satır), ürün aktarımının kurallarıyla.
  const owners = new Map<string, ParsedCells>()
  for (const [sku, group] of bySku) {
    const owner = group.find((p) => p.issues.length === 0)
    if (owner) owners.set(sku, owner)
  }
  const ownerRows: RawRow[] = []
  for (const [sku, owner] of owners) {
    const cells = merged.get(sku)!
    const isNew = !found.productBySku.has(sku)
    // Yeni üründe ad ve birim zorunlu (envanter kuralı); mevcut üründe birim gönderilmiyor (K5).
    if (isNew && !cells.name) owner.issues.push({ column: label('name'), message: 'Yeni ürün için Ürün Adı gerekli' })
    else if (isNew && !cells.unit) owner.issues.push({ column: label('unit'), message: 'Yeni ürün için Birim gerekli' })
    if (owner.issues.length > 0) {
      for (const p of bySku.get(sku)!) if (p !== owner) p.issues.push(...owner.issues.map((i) => ({ ...i })))
      continue
    }
    const row: Record<string, string> = { sku }
    for (const f of productFields) {
      if (f === 'unit' && !isNew) continue
      row[f] = cells[f] ?? ''
    }
    ownerRows.push({ rowNumber: owner.rowNumber, cells: row as RawRow['cells'] })
  }
  const productColumns = ['sku', ...productFields] as ImportField[]
  const productPreview =
    ownerRows.length === 0
      ? { rows: [] as PreviewRow[] }
      : await previewImport(
          actor,
          { rows: ownerRows, columns: productColumns },
          { db: options.db, priceUpdates: prices },
        )
  const productOf = new Map<string, PreviewRow>()
  for (const r of productPreview.rows) {
    productOf.set(r.sku, r)
    if (r.action === 'error') {
      // Ürün kuralı hatası kodun bütün satırlarını düşürüyor: ürün ve stoğu ayrı
      // yazmak, kullanıcının düzeltmesi gereken satırı yarım uygulamak olurdu.
      for (const p of bySku.get(r.sku) ?? []) {
        p.issues.push(
          ...r.issues.map((i) => ({ column: LABEL_OF_PRODUCT_COLUMN.get(i.column) ?? i.column, message: i.message })),
        )
      }
    }
  }

  // DEPO KURALI (`depot-keys.ts`): sonuçta işletmede olacak depolar.
  const stockRows = parsed.filter((p) => p.issues.length === 0 && p.qty !== undefined)
  const newDepots = new Map<string, string>()
  for (const p of stockRows) {
    const key = keyOf(p)
    if (key !== '' && !found.depots.byKey.has(key) && !newDepots.has(key)) newDepots.set(key, p.depotName)
  }
  const implicit = implicitRowDepot(found.depots, newDepots)

  const rows: InventoryPreviewRow[] = []
  for (const p of parsed) {
    const product = found.productBySku.get(p.sku)
    const base = { rowNumber: p.rowNumber, sku: p.sku, name: product?.name ?? merged.get(p.sku)?.name ?? '' }
    if (p.issues.length > 0) {
      rows.push({ ...base, action: 'error', issues: p.issues, ...(ambiguous.has(p.rowNumber) ? { ambiguous: true } : {}) })
      continue
    }
    const owner = owners.get(p.sku) === p
    const productRow = productOf.get(p.sku)!
    const unit = product?.unit ?? (merged.get(p.sku)!.unit ? (parseUnit(merged.get(p.sku)!.unit!) as Unit) : 'ADET')
    const data: InventoryRowData = { sku: p.sku, name: base.name, unit }
    if (!product) data.creatorRow = owners.get(p.sku)!.rowNumber
    // Ürün sütunu yoksa ya da hiçbir değer değişmiyorsa mevcut ürüne yazılacak bir
    // şey yok: boş yama sürüm şartı da üretmesin.
    const productStep = owner && Boolean(product) && productRow.action === 'update' && changesProduct(productRow.data!, product!)
    if (owner && (!product || productStep)) data.product = productRow.data!
    let message: string | undefined

    // STOK ADIMI
    let stockWrite = false
    if (p.qty === undefined) {
      if (stockColumn) data.stockSkip = 'EMPTY'
    } else {
      let depotKey: string | undefined
      let depotName: string | undefined
      if (p.depotName !== '') {
        depotKey = keyOf(p)
        depotName = found.depots.byKey.get(depotKey)?.name ?? p.depotName
      } else if (implicit.kind === 'single') {
        depotKey = implicit.key
        depotName = implicit.name
      }
      const archivedDepot = depotKey ? found.depots.byKey.get(depotKey) : undefined
      if (p.depotName === '' && implicit.kind === 'multi') {
        data.stockSkip = 'NO_DEPOT'
        message = NO_DEPOT_MESSAGE
      } else if (archivedDepot?.archived) {
        // Arşivli depo sessizce etkinleşmiyor ve aynı adla yenisi açılmıyor (T226):
        // sayım yazılmıyor, ürün bilgisi yine güncelleniyor.
        data.stockSkip = 'NO_DEPOT'
        message = archivedDepotMessage(archivedDepot.name)
      } else {
        const existingDepot = depotKey ? found.depots.byKey.get(depotKey) : undefined
        const byDepot = product ? found.stock.get(product.id) : undefined
        const unassigned = byDepot?.get(null) ?? 0n
        // Deposuz işletmede hedef toplam (atanmamış) stok (DAT-24); depolu işletmede depo miktarı.
        const expected = depotKey ? (existingDepot ? (byDepot?.get(existingDepot.id) ?? 0n) : 0n) : unassigned
        if (depotKey && unassigned !== 0n) {
          data.stockSkip = 'UNASSIGNED'
          message = `Depoya atama bekliyor: üründe deposu bilinmeyen ${formatQty(scaledToNumber(unassigned), unit)} stok var; bu satırın stoğu yazılmadı. Önce ürün sayfasındaki "Atanmamış stoğu depoya ata" bölümünden depoya atayın.`
        } else {
          Object.assign(data, {
            ...(depotKey ? { depotKey, depotName, newDepot: !existingDepot } : {}),
            targetQty: p.qty,
            expectedQty: scaledToNumber(expected),
          })
          stockWrite = scaledFromNumber(p.qty) !== expected
        }
      }
    }
    if (!product && !fitsUnit(p.qty ?? 0, unit)) {
      rows.push({ ...base, action: 'error', issues: [{ column: label('qty'), message: FRACTIONAL_COUNT_MESSAGE }] })
      continue
    }

    const action: InventoryRowAction = !product
      ? 'create'
      : productStep || stockWrite
        ? 'update'
        : data.stockSkip === 'UNASSIGNED'
          ? 'unassigned'
          : 'unchanged'
    rows.push({
      ...base,
      action,
      issues: [],
      data,
      ...(product ? { productId: product.id } : {}),
      ...(productStep && productRow.productVersion ? { productVersion: productRow.productVersion } : {}),
      ...(message ? { message } : {}),
    })
  }

  const depotsSeen = new Map<string, { name: string; isNew: boolean }>()
  for (const r of rows) {
    const key = r.data?.depotKey
    if (!key || r.data?.targetQty === undefined || depotsSeen.has(key)) continue
    depotsSeen.set(key, { name: r.data.depotName!, isNew: Boolean(r.data.newDepot) })
  }
  // Onay yoksa yalnız başka hatası olmayan satırların depoları: onay verilince
  // açılacak olanlar. Başka sebeple hatalı satır onayla da depo açmıyor.
  const waiting = [...unconfirmed].filter((p) => p.issues.length === 1)
  // Onayın konusu (`NewDepotsPlan`) iki durumda da aynı satırlar: Ambar'da yeni
  // depo yazan ve başka hatası olmayanlar. Onaylıysa açılacaklar yalnız stok
  // yazılan depolar; miktarı boş ya da depoya atama bekleyen satır depo açmıyor.
  const asking = depotsConfirmed
    ? parsed.filter(
        (p) =>
          p.issues.length === 0 && p.depotName !== '' && !depotNameIssue(p.depotName) && !found.depots.byKey.has(keyOf(p)),
      )
    : waiting
  const pendingDepots = [...new Map(asking.map((p) => [keyOf(p), p.depotName])).values()]
  const opensDepots = depotsConfirmed ? [...depotsSeen.values()].filter((d) => d.isNew).map((d) => d.name) : []

  const applicable = new Set(rows.filter((r) => r.action !== 'error').map((r) => r.sku))
  const count = (a: InventoryRowAction) => rows.filter((r) => r.action === a).length
  // Yön, uygulamanın yazacağı farkın işareti: miktarlar ölçekli tamsayı olarak
  // karşılaştırılıyor (INV-8), kayan noktada 0,1 + 0,2 gibi bir fark yanlış
  // yöne sayılabilirdi.
  const direction = (r: InventoryPreviewRow) =>
    r.data?.targetQty !== undefined && (r.action === 'create' || r.action === 'update')
      ? scaledFromNumber(r.data.targetQty) - scaledFromNumber(r.data.expectedQty ?? 0)
      : 0n
  return {
    rows,
    counts: {
      create: count('create'),
      newProducts: new Set(rows.filter((r) => r.action === 'create').map((r) => r.sku)).size,
      update: count('update'),
      unchanged: count('unchanged'),
      unassigned: rows.filter((r) => r.data?.stockSkip === 'UNASSIGNED').length,
      error: count('error'),
      ambiguous: rows.filter((r) => r.ambiguous).length,
      increase: rows.filter((r) => direction(r) > 0n).length,
      decrease: rows.filter((r) => direction(r) < 0n).length,
      productUpdates: rows.filter((r) => r.action !== 'error' && r.productVersion).length,
      emptyQty: rows.filter((r) => r.data?.stockSkip === 'EMPTY').length,
      noDepot: rows.filter((r) => r.data?.stockSkip === 'NO_DEPOT').length,
    },
    depots: [...depotsSeen.values()],
    newDepots:
      pendingDepots.length > 0
        ? { names: pendingDepots, opens: opensDepots, skippedRows: waiting.length, confirmed: depotsConfirmed }
        : null,
    productRows: productPreview.rows.filter((r) => applicable.has(r.sku)),
    contentHash: contentHashOf(parsed, keyOf),
  }
}

/**
 * İçerik parmak izi (K3). Yalnız dosya adına güvenilmiyor: aynı içerik başka
 * adla da gelebilir. Satır sırası, depo adının yazımı ("MERKEZ  DEPO") ve
 * sayının yazımı ("5" / "5,000") fark yaratmıyor; okunamayan hücre olduğu gibi
 * giriyor. Hesap sunucuda, kaydedilmiş hücrelerden. Hiçbir satırda miktar yoksa
 * (stok sütunsuz ya da hep boş) iz yok: stoğa dokunmayan dosyada "yeni sayım mı"
 * sorusu anlamsız (PRD-26).
 */
function contentHashOf(parsed: ParsedCells[], keyOf: (p: ParsedCells) => string): string | null {
  if (!parsed.some((p) => p.qtyText !== '')) return null
  const lines = parsed
    .map((p) =>
      [
        p.depotName === '' ? '' : keyOf(p),
        p.sku,
        p.qty !== undefined ? formatScaled(scaledFromNumber(p.qty)) : p.qtyText,
      ].join('\t'),
    )
    .sort()
  return createHash('sha256').update(lines.join('\n')).digest('hex')
}

// ---------------------------------------------------------------------------
// UYGULAMA
// ---------------------------------------------------------------------------

/**
 * Envanter hareketinin idempotency anahtarı: UUID v5, ad `aktarım:satır`.
 * Aynı satır iki kez işlenirse (kesinti sonrası yeniden deneme, iki işleyici)
 * ikinci hareket yazılmıyor. Yeni bir aktarım yeni anahtarlar alıyor: aynı
 * içeriği yeniden yüklemek (onaylı yeni sayım) o anki stoğa göre çalışıyor.
 *
 * AD ALANI DEĞİŞMEZ: değişirse yarıda kalmış bir aktarımın yazılmış satırları
 * tanınmaz ve ikinci kez yazılabilir.
 */
const INVENTORY_KEY_NAMESPACE = '3b8f4e2a-6c1d-4f7b-a9e5-2d7c0b4a8e61'

export function inventoryKey(runId: string, rowNumber: number): string {
  return uuidV5(`${runId}:${rowNumber}`, INVENTORY_KEY_NAMESPACE)
}

/**
 * Onayda: dosyanın uygulanacak satırlarının depolarını açar ve her satıra
 * depo kimliğini yazar. Tek transaction'da, aktarımı RUNNING yapan
 * transaction'ın içinde: depo ancak onaylı aktarımda açılıyor. Yalnız depo
 * anahtarı olan satırlar (deposuz işletmenin satırı ve mal kabulünün mevcut
 * depolu satırı anahtarsız). Envanter ve mal kabulü aynı yol (PRD-26, Y1).
 *
 * Eşzamanlı ikinci açılışa dayanıklı (`ON CONFLICT`): aynı adı aynı anda
 * başka biri açtıysa o depo kullanılıyor. Ad, anahtarın dosyadaki ilk yazımı.
 *
 * YENİ DEPO ONAYI (B4): `allowNew` kullanıcının BU önizlemenin yeni depolarını
 * onayladığı (`createNewDepots` + önizleme kimliği). Onay yokken açılacak depo
 * kalmışsa hiçbir şey açılmıyor ve onay reddediliyor. Kontrol depoyu açan tek
 * yolda: ekrandaki kutu ve önizleme istek doğrudan gönderilerek atlanabilirdi.
 * "Açılacak" bugünkü veritabanına göre: önizlemeden sonra aynı adla açılmış depo
 * onay istemiyor, çünkü yeni depo açılmıyor.
 */
export async function resolveRunDepots(tx: Tx, tenantId: string, runId: string, allowNew: boolean): Promise<void> {
  if (!allowNew) {
    const [needed] = await tx.execute<{ name: string }>(sql`
      SELECT r.data->>'depotName' AS name
        FROM import_run_rows r
       WHERE r.tenant_id = ${tenantId}::uuid AND r.run_id = ${runId}::uuid AND r.status = 'PENDING'
         AND r.data->>'depotKey' IS NOT NULL
         AND NOT EXISTS (SELECT 1 FROM depots d WHERE d.tenant_id = r.tenant_id AND d.name_key = r.data->>'depotKey')
       LIMIT 1
    `)
    if (needed) {
      throw new AppError('IMPORT_DEPOT_UNCONFIRMED', `import run ${runId} new depot not confirmed`, {
        runId,
        depot: needed.name,
      })
    }
  }
  await tx.execute(sql`
    INSERT INTO depots (tenant_id, name)
    SELECT ${tenantId}::uuid, min(r.data->>'depotName')
      FROM import_run_rows r
     WHERE r.tenant_id = ${tenantId}::uuid AND r.run_id = ${runId}::uuid AND r.status = 'PENDING'
       AND r.data->>'depotKey' IS NOT NULL
     GROUP BY r.data->>'depotKey'
    ON CONFLICT (tenant_id, name_key) DO NOTHING
  `)
  await tx.execute(sql`
    UPDATE import_run_rows r
       SET data = r.data || jsonb_build_object('depotId', d.id)
      FROM depots d
     WHERE r.tenant_id = ${tenantId}::uuid AND r.run_id = ${runId}::uuid AND r.status = 'PENDING'
       AND d.tenant_id = r.tenant_id AND d.name_key = r.data->>'depotKey'
  `)
}

type RunRow = typeof importRunRows.$inferSelect

/**
 * Önizlemede geçerli bulunmuş TEK envanter satırını uygular: önce ürün adımı
 * (yeni ürün ya da sahip satırda bilgi/fiyat, `applyProductStep`), sonra fark
 * hareketi. Kira kaybı dışında hiçbir hatayı dışarı atmıyor.
 *
 * Ürün adımı çakışırsa (önizlemeden sonra ürün değişti) stok da yazılmıyor:
 * satır `Çakışma` (Dilim 2 Karar 2); envanter dosyasını yeniden yüklemek
 * güvenli, işlem eşitliyor. Ürün yazıldı ama hareket yazılamadıysa ürün geri
 * alınmıyor (satır satır ilkesi, T171) ve sonuç bunu söylüyor.
 *
 * KİRA (T254): ürün ve hareket transaction'ları kiraya bağlı (`leaseGuard`).
 * Bu satır ürünü yazmadan kira kaybedildiyse `IMPORT_RUN_LEASE_LOST` dışarı
 * atılıyor ve satır işlenmemiş sayılıyor; yazdıktan sonra kaybedildiyse sonuç
 * `FAILED` ve "ürün … stoğu yazılmadı".
 */
export async function applyInventoryRow(
  actor: Actor,
  run: { id: string; fileName: string },
  row: RunRow,
  options: { db?: Db; grant?: RunPriceGrant } = {},
): Promise<RowOutcome> {
  const data = row.data as unknown as InventoryRowData
  let productId = row.productId ?? undefined
  let wrote: 'created' | 'updated' | undefined
  const guard = leaseGuard(options.grant, run.id)
  const productOptions = {
    db: options.db,
    checkVersion: true,
    importRunId: run.id,
    ...(options.grant ? { priceGrant: options.grant } : {}),
    priceChangeSource: 'INVENTORY_IMPORT' as const,
  }
  const productRow = (action: 'create' | 'update'): PreviewRow => ({
    rowNumber: row.rowNumber,
    action,
    sku: data.sku,
    name: data.name,
    issues: [],
    data: data.product!,
    ...(productId ? { productId } : {}),
    ...(row.productVersion ? { productVersion: row.productVersion } : {}),
  })

  if (row.action === 'create') {
    if (data.creatorRow === row.rowNumber) {
      const step = await applyProductStep(actor, productRow('create'), productOptions)
      // Önizlemeden sonra aynı kodla ürün açıldıysa Çakışma: o ürüne yazmak
      // başkasının ürününün deposunu dosyaya göre değiştirmek olurdu.
      if ('failed' in step) return step.failed
      productId = step.productId
      wrote = 'created'
    } else {
      productId = await productCreatedBy(actor.tenantId, run.id, data.creatorRow!, options.db)
      if (!productId) {
        return {
          status: 'FAILED',
          message: `Ürün ${data.creatorRow}. satırda açılamadı; bu depo satırı yazılmadı. Dosyayı düzeltip yeniden yükleyin.`,
        }
      }
    }
  } else if (data.product && row.productVersion) {
    const step = await applyProductStep(actor, productRow('update'), productOptions)
    if ('failed' in step) return step.failed
    wrote = 'updated'
  }
  const done = wrote === 'created' ? 'Ürün eklendi' : 'Ürün bilgisi güncellendi'

  // Stok adımı önizlemede düştüyse (depo belirlenemedi, atanmamış stok) sonuç onu söylüyor.
  if (data.stockSkip === 'NO_DEPOT' || data.stockSkip === 'UNASSIGNED') {
    return {
      status: 'DONE',
      ...(productId ? { productId } : {}),
      opening: { outcome: 'SKIPPED', message: row.message ?? NO_DEPOT_MESSAGE },
    }
  }
  if (data.targetQty === undefined || scaledFromNumber(data.targetQty) === scaledFromNumber(data.expectedQty ?? 0)) {
    return { status: 'DONE', ...(productId ? { productId } : {}) }
  }

  try {
    await createMovement(
      actor,
      {
        idempotencyKey: inventoryKey(run.id, row.rowNumber),
        productId,
        depotId: data.depotId ?? null,
        expectedQty: data.expectedQty ?? 0,
        targetQty: data.targetQty,
        note: `Envanter dosyası: ${run.fileName}`.slice(0, 500),
        clientCreatedAt: new Date().toISOString(),
      },
      { db: options.db, inventory: true, importRunId: run.id, ...(guard ? { guard } : {}) },
    )
    return { status: 'DONE', productId }
  } catch (err) {
    if (isLeaseLost(err)) {
      // Hareket yazılmadı. Bu satır ürüne dokunmadıysa satırda yazılmış bir şey
      // yok: işlenmemiş olarak geri konuyor. Dokunduysa ürün kalıyor (geri alma
      // yok, T171) ve sonuç bunu söylüyor; yeniden yükleme eksik stoğu tamamlar.
      if (!wrote) throw err
      return {
        status: 'FAILED',
        productId,
        message: `${done}; aktarım durdurulduğu için stoğu yazılmadı. Dosyayı yeniden yükleyin: eksik stok tamamlanır.`,
      }
    }
    // Depo önizlemeden sonra değişti (STOCK_CHANGED): dosyadaki değer yazılmadı.
    const conflict = wrote !== 'created' && err instanceof AppError && err.code === 'STOCK_CHANGED'
    return {
      status: conflict ? 'CONFLICT' : 'FAILED',
      productId,
      message: `${wrote ? `${done}, stok yazılamadı: ` : ''}${messageOf(err)}`,
    }
  }
}

function isLeaseLost(err: unknown): boolean {
  return err instanceof AppError && err.code === 'IMPORT_RUN_LEASE_LOST'
}

/**
 * Yeni ürünü açan satırın ürünü, YALNIZ bu aktarım açtıysa. Kodla aramak
 * yetmez: açan satır çakıştıysa (aynı kodu başkası açtı) o ürün başkasının ve
 * bu depo satırı ona yazılmamalı. Açan satır ürünü açtı ama stoğunu
 * yazamadıysa (FAILED, ürün kimliği dolu) ürün yine bizim.
 */
async function productCreatedBy(tenantId: string, runId: string, creatorRow: number, db?: Db): Promise<string | undefined> {
  const [row] = await withTenant(
    tenantId,
    (tx) =>
      tx
        .select({ status: importRunRows.status, productId: importRunRows.productId })
        .from(importRunRows)
        .where(
          and(
            eq(importRunRows.tenantId, tenantId),
            eq(importRunRows.runId, runId),
            eq(importRunRows.rowNumber, creatorRow),
          ),
        ),
    db,
  )
  if (!row?.productId) return undefined
  return row.status === 'DONE' || row.status === 'FAILED' ? row.productId : undefined
}

/**
 * Kesintiye uğramış envanter satırının kararı (bkz. `resolveInterruptedRows`).
 * Hareket anahtarı satıra bağlı olduğu için kanıt çoğu zaman var:
 *
 *   hareket var                         → DONE (uygulandığı kanıtlandı)
 *   sahip satır (ürün güncellemesi),
 *   hareket yok, sürüm aynı             → yeniden dene (hiçbir şey yazılmamış)
 *   sahip satır, sürüm değişmiş         → UNCERTAIN: değişiklik bu aktarımdan mı,
 *                                         kanıtlanamıyor; stoğu yazılmadı
 *   mevcut ürün ya da açılmış ürünün
 *   diğer depo satırı, hareket yok      → yeniden dene (kapı beklenen miktarı
 *                                         kilit altında yine sınıyor)
 *   ürünü açan satır, kod yok           → yeniden dene (ürün açılmamış)
 *   ürünü açan satır, kod var           → UNCERTAIN: ürünü bu aktarım mı açtı,
 *                                         başkası mı, kanıtlanamıyor
 */
export async function verifyInventoryRow(tx: Tx, tenantId: string, row: RunRow): Promise<RowVerdict> {
  const data = row.data as unknown as InventoryRowData
  const [movement] = await tx
    .select({ productId: stockMovements.productId })
    .from(stockMovements)
    .where(
      and(
        eq(stockMovements.tenantId, tenantId),
        eq(stockMovements.idempotencyKey, inventoryKey(row.runId, row.rowNumber)),
      ),
    )
  if (movement) return { retry: false, status: 'DONE', productId: movement.productId }

  if (row.action === 'update' && data.product && row.productVersion && row.productId) {
    const [current] = await tx
      .select({ version: PRODUCT_VERSION })
      .from(products)
      .where(and(eq(products.tenantId, tenantId), eq(products.id, row.productId)))
    if (current?.version === row.productVersion) return { retry: true }
    return {
      retry: false,
      productId: row.productId,
      message:
        'Kesinti: ürün değişmiş, ama değişikliğin bu aktarımdan mı geldiği doğrulanamadı; stoğu yazılmadı. Ürünü kontrol edin; dosyayı yeniden yüklemek güvenli.',
    }
  }
  if (row.action !== 'create' || data.creatorRow !== row.rowNumber) return { retry: true }

  const [product] = await tx
    .select({ id: products.id })
    .from(products)
    .where(and(eq(products.tenantId, tenantId), eq(products.sku, data.sku)))
  if (!product) return { retry: true }
  return {
    retry: false,
    productId: product.id,
    message:
      'Kesinti: bu kodla ürün kayıtlı, ama bu aktarımın mı açtığı doğrulanamadı; stoğu yazılmadı. Ürünü kontrol edin; dosyayı yeniden yüklemek güvenli.',
  }
}
