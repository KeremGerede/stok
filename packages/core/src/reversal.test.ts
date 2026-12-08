import { randomUUID } from 'node:crypto'
import { type TestTenant, seedTestTenant, testAdminDb, testAppDb } from '@stok/db/testing'
import { stockMovements, withTenant } from '@stok/db'
import { AppError, errorText } from '@stok/shared'
import ExcelJS from 'exceljs'
import { afterAll, describe, expect, it } from 'vitest'
import type { Actor } from './authz'
import { dailySummary } from './cron'
import { archiveDepot, createDepot, restoreDepot } from './depot-management'
import { exportMovements } from './exports'
import { startImportRun } from './import-runs'
import {
  checkStockInvariant,
  createMovement,
  getReversalPreview,
  getStockQty,
  listMovements,
  reverseMovement,
  transferStock,
} from './movements'
import { archiveProduct, restoreProduct } from './products'
import { dashboardSummary } from './stock'
import { resetTenantData } from './tenant-reset'
import { TEST_DB_NAME } from './test/db-name'

/**
 * ============================================================================
 * T127 — TERS HAREKET
 *
 * Gerçek PostgreSQL ve `stok_app`: "bir hareket bir kez geri alınır" kuralı
 * tekil indekste, özgün satırla ilişki tetikleyicide, yeterlilik ürün
 * kilidinde. Sahte bir veritabanı üçünü de kanıtlamazdı.
 *
 * Yarışlar süreyle değil KİLİTLE sıralanıyor (T109): ürünün stok satırı
 * tutuluyor, istekler o kilitte bekletiliyor, sonra birlikte bırakılıyor.
 * ============================================================================
 */

const app = testAppDb(TEST_DB_NAME, 8)
const admin = testAdminDb(TEST_DB_NAME)
const opts = { db: app.db }

const PRODUCTS = Array.from({ length: 4 }, (_, i) => ({
  sku: `GA-${String(i).padStart(2, '0')}`,
  name: `Geri Alma Ürünü ${i}`,
  salePrice: '20.00',
}))

interface Scene {
  tenant: TestTenant
  boss: Actor
  staff: Actor
  productId: string
}

function sceneOf(tenant: TestTenant, sku: string): Scene {
  return {
    tenant,
    boss: { tenantId: tenant.tenantId, userId: tenant.adminUserId, role: 'ADMIN' },
    staff: { tenantId: tenant.tenantId, userId: tenant.staffUserId, role: 'STAFF' },
    productId: tenant.products[sku]!.id,
  }
}

/**
 * KENDİ KİRACISI: yalnız kiracı genelinde sayan (gün sonu, pano), kiracının depo
 * düzenini değiştiren, kiracıyı temizleyen ya da ham satır yazan testler için.
 *
 * Diğer testler `tenantOf` ile PAYLAŞILAN kiracıda, kimsenin dokunmadığı bir
 * üründe çalışıyor. Her teste ayrı kiracı açmak bu dosyada sorun değildi ama
 * test veritabanı dosyalar arasında paylaşılıyor ve `cron.test.ts` bütün
 * kiracıları dolaşıyor: 54 kiracı o dosyadaki bir testi 30 sn sınırının üstüne
 * çıkardı (tam koşuda yakalandı; kiracı başına tur ≈ 0,2 sn).
 */
async function ownTenant(label: string): Promise<Scene> {
  return sceneOf(await seedTestTenant(admin.db, `ga-${label}`, PRODUCTS), 'GA-00')
}

const POOL_PRODUCTS = Array.from({ length: 60 }, (_, i) => ({
  sku: `GA-${String(i).padStart(2, '0')}`,
  name: `Geri Alma Ürünü ${i}`,
  salePrice: '20.00',
}))
const pools = new Map<string, { tenant: Promise<TestTenant>; next: number }>()

/** Paylaşılan kiracıda sıradaki kullanılmamış ürün. */
async function pooled(key: string): Promise<Scene> {
  let pool = pools.get(key)
  if (!pool) {
    pool = { tenant: seedTestTenant(admin.db, `ga-${key}`, POOL_PRODUCTS), next: 0 }
    pools.set(key, pool)
  }
  const tenant = await pool.tenant
  const sku = POOL_PRODUCTS[pool.next++]?.sku
  if (!sku) throw new Error(`"${key}" kiracısında kullanılmamış ürün kalmadı; POOL_PRODUCTS büyütülmeli`)
  return sceneOf(tenant, sku)
}

/** Deposu olmayan paylaşılan kiracı. Etiket yalnız okuyana: hangi senaryo. */
const tenantOf = (_label: string) => pooled('ortak')
/** İkinci bir işletme: kiracılar arası ret testleri için. */
const otherTenant = () => pooled('diger')

let sharedDepots: Promise<{ a: { id: string }; b: { id: string } }> | null = null
/** "A" ve "B" depolu paylaşılan kiracı; depo düzenini DEĞİŞTİRMEYEN testler için. */
async function depotTenant(): Promise<Scene & { a: { id: string }; b: { id: string } }> {
  const scene = await pooled('depolu')
  sharedDepots ??= (async () => ({
    a: await createDepot(scene.boss, { name: 'A' }, opts),
    b: await createDepot(scene.boss, { name: 'B' }, opts),
  }))()
  return { ...scene, ...(await sharedDepots) }
}

afterAll(async () => {
  await app.client.end()
  await admin.client.end()
})

const errorOf = (p: Promise<unknown>) =>
  p.then(
    () => null,
    (e: unknown) => (e instanceof AppError ? e : new AppError('SERVER_ERROR', String(e))),
  )
const codeOf = async (p: Promise<unknown>) => (await errorOf(p))?.code ?? 'OK'

const now = () => new Date().toISOString()

const move = (productId: string, reason: string, qty: number, extra: Record<string, unknown> = {}) => ({
  idempotencyKey: randomUUID(),
  productId,
  qty,
  reason,
  clientCreatedAt: now(),
  ...extra,
})

const undo = (movementId: string, extra: Record<string, unknown> = {}) => ({
  idempotencyKey: randomUUID(),
  movementId,
  note: 'Yanlış girildi',
  clientCreatedAt: now(),
  ...extra,
})

/** Sayım: deponun (ya da deposuz işletmede toplamın) yeni miktarı. */
const count = (productId: string, expectedQty: number, targetQty: number, depotId: string | null = null) =>
  ({ idempotencyKey: randomUUID(), productId, depotId, expectedQty, targetQty, clientCreatedAt: now() }) as const

async function bucketQty(productId: string, depotId: string | null): Promise<number> {
  const [row] = await admin.client<{ q: string }[]>`
    SELECT COALESCE(SUM(delta), 0)::text AS q FROM stock_movements
     WHERE product_id = ${productId} AND depot_id IS NOT DISTINCT FROM ${depotId}`
  return Number(row!.q)
}

/** Satırın bütün sütunlarının özeti: özgün hareket hiçbir yolla değişmemeli. */
async function rowHash(movementId: string): Promise<string> {
  const [row] = await admin.client<{ h: string }[]>`
    SELECT md5(m::text) AS h FROM stock_movements m WHERE id = ${movementId}`
  return row!.h
}

async function reversalsOf(movementId: string) {
  return admin.client<
    {
      id: string
      delta: string
      reason: string
      note: string
      depot_id: string | null
      unit_price: string | null
      list_price: string | null
      price_override_reason: string | null
      import_run_id: string | null
      user_id: string
    }[]
  >`SELECT id, delta::text, reason, note, depot_id, unit_price::text, list_price::text,
           price_override_reason, import_run_id, user_id
      FROM stock_movements WHERE reverses_id = ${movementId}`
}

async function waitFor(check: () => Promise<boolean>, what: string) {
  const deadline = Date.now() + 15_000
  while (Date.now() < deadline) {
    if (await check()) return
    await new Promise((r) => setTimeout(r, 10))
  }
  throw new Error(`beklenen durum oluşmadı: ${what}`)
}

/**
 * Ürünün stok satırını tutar, `starts` isteklerini başlatır, hepsi o kilitte
 * beklemeye geçince kilidi bırakır. İstekler kararlarını kilit ALTINDA vermek
 * zorunda; kilitten önce verilen bir karar bu düzende yanlış sonuç üretir.
 */
async function releaseTogether<T>(productId: string, starts: (() => Promise<T>)[]): Promise<PromiseSettledResult<T>[]> {
  let running: Promise<PromiseSettledResult<T>[]> | undefined
  await admin.client.begin(async (tx) => {
    await tx`SELECT 1 FROM current_stock WHERE product_id = ${productId} FOR UPDATE`
    running = Promise.allSettled(starts.map((s) => s()))
    await waitFor(async () => {
      const [row] = await admin.client<{ n: number }[]>`
        SELECT count(*)::int AS n FROM pg_stat_activity
         WHERE wait_event_type = 'Lock' AND query ILIKE '%current_stock%' AND pid <> pg_backend_pid()`
      return row!.n >= starts.length
    }, `${starts.length} istek stok satırında bekliyor`)
  })
  return running!
}

const codesOf = (results: PromiseSettledResult<unknown>[]) =>
  results.map((r) => (r.status === 'fulfilled' ? 'OK' : r.reason instanceof AppError ? r.reason.code : 'UNKNOWN')).sort()

describe('desteklenen hareket türleri', () => {
  const cases: [string, Record<string, unknown>, 'REVERSAL_IN' | 'REVERSAL_OUT'][] = [
    ['PURCHASE', {}, 'REVERSAL_OUT'],
    ['RETURN_IN', {}, 'REVERSAL_OUT'],
    ['OPENING', { unitPrice: 12 }, 'REVERSAL_OUT'],
    ['OTHER_IN', {}, 'REVERSAL_OUT'],
    ['SALE', {}, 'REVERSAL_IN'],
    ['DAMAGE', {}, 'REVERSAL_IN'],
    ['RETURN_OUT', {}, 'REVERSAL_IN'],
    ['USAGE', {}, 'REVERSAL_IN'],
    ['OTHER_OUT', {}, 'REVERSAL_IN'],
  ]

  it.each(cases)('%s geri alınıyor: stok eski değerine dönüyor, özgün satır değişmiyor', async (reason, extra, expected) => {
    const { boss, tenant, productId } = await tenantOf(`tur-${reason.toLowerCase().replace('_', '')}`)
    await createMovement(boss, move(productId, 'PURCHASE', 50), opts)
    const original = await createMovement(boss, move(productId, reason, 4, extra), opts)
    const before = await rowHash(original.movementId)

    const result = await reverseMovement(boss, undo(original.movementId, { note: '  Yanlış ürün okutuldu  ' }), opts)

    expect(result).toMatchObject({ reversesId: original.movementId, delta: -original.delta, newQty: 50, duplicate: false })
    expect(await getStockQty(boss, productId, opts)).toBe(50)
    expect(await rowHash(original.movementId)).toBe(before)
    const [row, ...rest] = await reversalsOf(original.movementId)
    expect(rest).toEqual([])
    expect(row).toMatchObject({
      id: result.movementId,
      reason: expected,
      note: 'Yanlış ürün okutuldu',
      // Fiyat kopyalanmıyor: kopyalansaydı geri alınan satışın sapması ikinci kez sayılırdı.
      unit_price: null,
      list_price: null,
      price_override_reason: null,
      user_id: boss.userId,
    })
    expect(Number(row!.delta)).toBe(-original.delta)
    expect(await checkStockInvariant(tenant.tenantId, opts)).toEqual([])
  })

  it('dosya aktarımından gelen tekil alım geri alınıyor; ters satır aktarıma bağlanmıyor', async () => {
    const { boss, productId } = await tenantOf('aktarim-alim')
    const { runId } = await startImportRun(boss, { fileName: 'kabul.csv', fileBytes: 1, totalRows: 1, columns: ['sku', 'name'] }, opts)
    const original = await createMovement(boss, move(productId, 'PURCHASE', 7), { ...opts, importRunId: runId })

    await reverseMovement(boss, undo(original.movementId), opts)

    expect(await getStockQty(boss, productId, opts)).toBe(0)
    const [row] = await reversalsOf(original.movementId)
    expect(row!.import_run_id).toBeNull()
    const [linked] = await admin.client<{ n: number }[]>`
      SELECT count(*)::int AS n FROM stock_movements WHERE import_run_id = ${runId}`
    expect(linked!.n).toBe(1)
  })
})

describe('geri alınamayan hareketler ve yetki', () => {
  it('aynı hareket ikinci kez geri alınamıyor; ters hareketin kendisi de geri alınamıyor', async () => {
    const { boss, productId } = await tenantOf('iki-kez')
    const original = await createMovement(boss, move(productId, 'PURCHASE', 10), opts)
    const first = await reverseMovement(boss, undo(original.movementId), opts)

    const again = await errorOf(reverseMovement(boss, undo(original.movementId), opts))
    expect(again?.code).toBe('MOVEMENT_ALREADY_REVERSED')
    expect(errorText(again!.code, again!.details)).toBe('Bu hareket zaten geri alınmış')

    const chain = await errorOf(reverseMovement(boss, undo(first.movementId), opts))
    expect(chain?.code).toBe('MOVEMENT_NOT_REVERSIBLE')
    expect(chain?.details.reason).toBe('REVERSAL')

    expect(await reversalsOf(original.movementId)).toHaveLength(1)
    expect(await reversalsOf(first.movementId)).toHaveLength(0)
    expect(await getStockQty(boss, productId, opts)).toBe(0)
  })

  it('transfer bacağı geri alınamıyor (ayrı dilim)', async () => {
    const { boss, productId, a, b } = await depotTenant()
    await createMovement(boss, move(productId, 'PURCHASE', 10, { depotId: a.id }), opts)
    await transferStock(
      boss,
      { idempotencyKey: randomUUID(), productId, fromDepotId: a.id, toDepotId: b.id, qty: 4, clientCreatedAt: now() },
      opts,
    )
    const legs = await admin.client<{ id: string }[]>`
      SELECT id FROM stock_movements WHERE product_id = ${productId} AND transfer_id IS NOT NULL`
    expect(legs).toHaveLength(2)
    for (const leg of legs) {
      const err = await errorOf(reverseMovement(boss, undo(leg.id), opts))
      expect(err?.code).toBe('MOVEMENT_NOT_REVERSIBLE')
      expect(err?.details.reason).toBe('TRANSFER')
    }
    expect(await bucketQty(productId, b.id)).toBe(4)
  })

  it('çalışan geri alamıyor ve önizlemeyi göremiyor; yönetici çalışanın hareketini geri alabiliyor', async () => {
    const { boss, staff, productId } = await tenantOf('yetki')
    await createMovement(boss, move(productId, 'PURCHASE', 10), opts)
    const sale = await createMovement(staff, move(productId, 'SALE', 2), opts)

    expect(await codeOf(reverseMovement(staff, undo(sale.movementId), opts))).toBe('FORBIDDEN')
    expect(await codeOf(getReversalPreview(staff, sale.movementId, opts))).toBe('FORBIDDEN')
    expect(await reversalsOf(sale.movementId)).toHaveLength(0)

    await reverseMovement(boss, undo(sale.movementId), opts)
    expect(await getStockQty(boss, productId, opts)).toBe(10)
  })

  it('başka işletmenin hareketi ve olmayan hareket NOT_FOUND', async () => {
    const mine = await tenantOf('kiraci-a')
    const other = await otherTenant()
    const theirs = await createMovement(other.boss, move(other.productId, 'PURCHASE', 10), opts)

    expect(await codeOf(reverseMovement(mine.boss, undo(theirs.movementId), opts))).toBe('NOT_FOUND')
    expect(await codeOf(getReversalPreview(mine.boss, theirs.movementId, opts))).toBe('NOT_FOUND')
    expect(await codeOf(reverseMovement(mine.boss, undo(randomUUID()), opts))).toBe('NOT_FOUND')
    expect(await reversalsOf(theirs.movementId)).toHaveLength(0)
    expect(await getStockQty(other.boss, other.productId, opts)).toBe(10)
  })

  it('neden zorunlu: 3 karakterden kısa ya da 200 karakterden uzun neden reddediliyor', async () => {
    const { boss, productId } = await tenantOf('neden')
    const original = await createMovement(boss, move(productId, 'PURCHASE', 10), opts)
    for (const note of [undefined, '', '  ab  ', 'x'.repeat(201)]) {
      expect(await codeOf(reverseMovement(boss, undo(original.movementId, { note }), opts))).toBe('VALIDATION_FAILED')
    }
    expect(await reversalsOf(original.movementId)).toHaveLength(0)
    await reverseMovement(boss, undo(original.movementId, { note: 'x'.repeat(200) }), opts)
  })

  it('REVERSAL sebepleri normal hareket kapısından yazılamıyor', async () => {
    const { boss, productId } = await tenantOf('kapi')
    await createMovement(boss, move(productId, 'PURCHASE', 10), opts)
    for (const reason of ['REVERSAL_IN', 'REVERSAL_OUT']) {
      expect(await codeOf(createMovement(boss, move(productId, reason, 1), opts))).toBe('VALIDATION_FAILED')
    }
    expect(await getStockQty(boss, productId, opts)).toBe(10)
  })
})

describe('yetersiz stok', () => {
  it('girişin geri alınması toplamı eksiye düşürecekse reddediliyor', async () => {
    const { boss, productId } = await tenantOf('yetersiz')
    const purchase = await createMovement(boss, move(productId, 'PURCHASE', 10), opts)
    await createMovement(boss, move(productId, 'SALE', 8), opts)

    const err = await errorOf(reverseMovement(boss, undo(purchase.movementId), opts))
    expect(err?.code).toBe('REVERSAL_INSUFFICIENT_STOCK')
    expect(err?.details).toMatchObject({ available: 2, requested: 10 })
    expect(errorText(err!.code, err!.details)).toBe('Geri alma stoğu eksiye düşürür: Elde 2 var, 10 gerekiyor')
    expect(await reversalsOf(purchase.movementId)).toHaveLength(0)
    expect(await getStockQty(boss, productId, opts)).toBe(2)
  })

  it('toplam yetse de özgün hareketin deposu yetmiyorsa reddediliyor', async () => {
    const { boss, productId, a, b } = await depotTenant()
    const purchase = await createMovement(boss, move(productId, 'PURCHASE', 10, { depotId: a.id }), opts)
    await createMovement(boss, move(productId, 'PURCHASE', 10, { depotId: b.id }), opts)
    await createMovement(boss, move(productId, 'SALE', 8, { depotId: a.id }), opts)

    const err = await errorOf(reverseMovement(boss, undo(purchase.movementId), opts))
    expect(err?.code).toBe('REVERSAL_INSUFFICIENT_STOCK')
    expect(err?.details).toMatchObject({ depotName: 'A', available: 2, requested: 10 })
    expect(await bucketQty(productId, a.id)).toBe(2)
    expect(await bucketQty(productId, b.id)).toBe(10)
  })

  it('eksi stoğa düşmüş üründe çıkışın geri alınması serbest', async () => {
    const { boss, productId } = await tenantOf('eksi')
    const sale = await createMovement(boss, move(productId, 'SALE', 5, { allowNegative: true }), opts)
    await reverseMovement(boss, undo(sale.movementId), opts)
    expect(await getStockQty(boss, productId, opts)).toBe(0)
  })
})

describe('depo ve arşiv', () => {
  it('ters hareket özgün hareketin deposuna yazılıyor', async () => {
    const { boss, productId, a, b } = await depotTenant()
    await createMovement(boss, move(productId, 'PURCHASE', 10, { depotId: a.id }), opts)
    await createMovement(boss, move(productId, 'PURCHASE', 10, { depotId: b.id }), opts)
    const sale = await createMovement(boss, move(productId, 'SALE', 3, { depotId: b.id }), opts)

    await reverseMovement(boss, undo(sale.movementId), opts)

    expect(await bucketQty(productId, a.id)).toBe(10)
    expect(await bucketQty(productId, b.id)).toBe(10)
    expect((await reversalsOf(sale.movementId))[0]!.depot_id).toBe(b.id)
  })

  it('arşivli depodaki hareket geri alınamıyor; depo etkinleşince alınıyor', async () => {
    const { boss, productId } = await ownTenant('arsiv-depo')
    const a = await createDepot(boss, { name: 'Eski Depo' }, opts)
    await createDepot(boss, { name: 'Açık Depo' }, opts)
    await createMovement(boss, move(productId, 'PURCHASE', 5, { depotId: a.id }), opts)
    const sale = await createMovement(boss, move(productId, 'SALE', 5, { depotId: a.id }), opts)
    await archiveDepot(boss, a.id, opts)

    const err = await errorOf(reverseMovement(boss, undo(sale.movementId), opts))
    expect(err?.code).toBe('DEPOT_ARCHIVED')
    expect((await getReversalPreview(boss, sale.movementId, opts)).blocked?.code).toBe('DEPOT_ARCHIVED')
    expect(await bucketQty(productId, a.id)).toBe(0)

    await restoreDepot(boss, a.id, opts)
    await reverseMovement(boss, undo(sale.movementId), opts)
    expect(await bucketQty(productId, a.id)).toBe(5)
  })

  it('arşivli ürünün hareketi geri alınamıyor; ürün etkinleşince alınıyor', async () => {
    const { boss, productId } = await tenantOf('arsiv-urun')
    const purchase = await createMovement(boss, move(productId, 'PURCHASE', 5), opts)
    const sale = await createMovement(boss, move(productId, 'SALE', 5), opts)
    await archiveProduct(boss, productId, opts)

    expect(await codeOf(reverseMovement(boss, undo(sale.movementId), opts))).toBe('PRODUCT_ARCHIVED')
    expect((await getReversalPreview(boss, sale.movementId, opts)).blocked?.code).toBe('PRODUCT_ARCHIVED')
    expect(await reversalsOf(sale.movementId)).toHaveLength(0)

    await restoreProduct(boss, productId, opts)
    await reverseMovement(boss, undo(sale.movementId), opts)
    expect(await getStockQty(boss, productId, opts)).toBe(5)
    expect(purchase.duplicate).toBe(false)
  })

  it('atanmamış stoktan yapılmış çıkış geri alınınca atanmamış kova eski haline dönüyor (PRD-17 istisnası)', async () => {
    const { boss, tenant, productId } = await ownTenant('atanmamis')
    await createMovement(boss, move(productId, 'PURCHASE', 10), opts)
    const depot = await createDepot(boss, { name: 'Sonradan Açılan' }, opts)
    const sale = await createMovement(boss, move(productId, 'SALE', 3, { fromUnassigned: true }), opts)
    expect(await bucketQty(productId, null)).toBe(7)

    const preview = await getReversalPreview(boss, sale.movementId, opts)
    expect(preview).toMatchObject({ unassigned: true, depotName: null, bucketBefore: 7, bucketAfter: 10, blocked: null })
    await reverseMovement(boss, undo(sale.movementId), opts)

    expect(await bucketQty(productId, null)).toBe(10)
    expect(await bucketQty(productId, depot.id)).toBe(0)
    expect(await checkStockInvariant(tenant.tenantId, opts)).toEqual([])
    // İstisna yalnız geri alma kapısında: normal giriş atanmamış stoğa hâlâ yazılamıyor.
    expect(await codeOf(createMovement(boss, move(productId, 'PURCHASE', 1, { fromUnassigned: true }), opts))).toBe(
      'UNASSIGNED_OUT_ONLY',
    )
  })

  it('atanmamış stoğa yazılmış girişin geri alınması atanmamış kovayla sınırlı', async () => {
    const { boss, productId } = await ownTenant('atanmamis-giris')
    const purchase = await createMovement(boss, move(productId, 'PURCHASE', 10), opts)
    const depot = await createDepot(boss, { name: 'Depo' }, opts)
    await transferStock(
      boss,
      { idempotencyKey: randomUUID(), productId, fromDepotId: null, toDepotId: depot.id, qty: 6, clientCreatedAt: now() },
      opts,
    )
    const err = await errorOf(reverseMovement(boss, undo(purchase.movementId), opts))
    expect(err?.code).toBe('REVERSAL_INSUFFICIENT_STOCK')
    expect(err?.details).toMatchObject({ source: 'UNASSIGNED', available: 4, requested: 10 })
  })
})

describe('idempotency ve eşzamanlılık', () => {
  it('aynı anahtarla tekrar gelen istek önceki sonucu dönüyor; ikinci satır yazılmıyor', async () => {
    const { boss, productId } = await tenantOf('idem')
    const original = await createMovement(boss, move(productId, 'PURCHASE', 10), opts)
    const request = undo(original.movementId)

    const first = await reverseMovement(boss, request, opts)
    const second = await reverseMovement(boss, request, opts)

    expect(second).toMatchObject({ movementId: first.movementId, reversesId: original.movementId, newQty: 0, duplicate: true })
    expect(await reversalsOf(original.movementId)).toHaveLength(1)
  })

  it('başka bir kaydın anahtarı "başarılı" dönmüyor', async () => {
    const { boss, productId } = await tenantOf('idem-yabanci')
    const a = await createMovement(boss, move(productId, 'PURCHASE', 10), opts)
    const b = await createMovement(boss, move(productId, 'PURCHASE', 10), opts)
    const request = undo(a.movementId)
    await reverseMovement(boss, request, opts)

    // Aynı anahtar başka bir hareketi geri almak için.
    expect(await codeOf(reverseMovement(boss, { ...request, movementId: b.movementId }, opts))).toBe('VALIDATION_FAILED')
    expect(await reversalsOf(b.movementId)).toHaveLength(0)
    expect(await getStockQty(boss, productId, opts)).toBe(10)
  })

  it('aynı hareket için iki eşzamanlı geri alma: yalnız biri yazıyor', async () => {
    const { boss, tenant, productId } = await tenantOf('yaris-iki')
    const original = await createMovement(boss, move(productId, 'PURCHASE', 10), opts)

    const results = await releaseTogether(productId, [
      () => reverseMovement(boss, undo(original.movementId), opts),
      () => reverseMovement(boss, undo(original.movementId), opts),
    ])

    expect(codesOf(results)).toEqual(['MOVEMENT_ALREADY_REVERSED', 'OK'])
    expect(await reversalsOf(original.movementId)).toHaveLength(1)
    expect(await getStockQty(boss, productId, opts)).toBe(0)
    expect(await checkStockInvariant(tenant.tenantId, opts)).toEqual([])
  })

  it('aynı anahtarla iki eşzamanlı istek: ikisi de başarılı, tek satır', async () => {
    const { boss, productId } = await tenantOf('yaris-anahtar')
    const original = await createMovement(boss, move(productId, 'PURCHASE', 10), opts)
    const request = undo(original.movementId)

    const results = await releaseTogether(productId, [
      () => reverseMovement(boss, request, opts),
      () => reverseMovement(boss, request, opts),
    ])

    expect(codesOf(results)).toEqual(['OK', 'OK'])
    const values = results.map((r) => (r.status === 'fulfilled' ? r.value : null))
    expect(values.map((v) => v!.duplicate).sort()).toEqual([false, true])
    expect(new Set(values.map((v) => v!.movementId)).size).toBe(1)
    expect(await reversalsOf(original.movementId)).toHaveLength(1)
  })

  it('geri alma ile satış yarışıyor: stok eksiye düşmüyor', async () => {
    const { boss, tenant, productId } = await tenantOf('yaris-satis')
    const purchase = await createMovement(boss, move(productId, 'PURCHASE', 10), opts)

    const results = await releaseTogether<unknown>(productId, [
      () => reverseMovement(boss, undo(purchase.movementId), opts),
      () => createMovement(boss, move(productId, 'SALE', 6), opts),
    ])

    // Kazanan hangisiyse diğeri yetersiz stok alıyor; ikisi birden yazılamaz.
    expect(codesOf(results)).toContain('OK')
    expect(codesOf(results).filter((c) => c === 'OK')).toHaveLength(1)
    expect(['INSUFFICIENT_STOCK', 'REVERSAL_INSUFFICIENT_STOCK']).toContain(codesOf(results).find((c) => c !== 'OK'))
    expect(await getStockQty(boss, productId, opts)).toBeGreaterThanOrEqual(0)
    expect(await checkStockInvariant(tenant.tenantId, opts)).toEqual([])
  })

  it('onaylanan stok değiştiyse hareket yazılmıyor, yeniden onay isteniyor', async () => {
    const { boss, productId } = await tenantOf('yeniden-onay')
    const purchase = await createMovement(boss, move(productId, 'PURCHASE', 10), opts)
    const preview = await getReversalPreview(boss, purchase.movementId, opts)
    expect(preview).toMatchObject({ totalBefore: 10, totalAfter: 0, bucketBefore: null, blocked: null })
    await createMovement(boss, move(productId, 'PURCHASE', 5), opts)

    const stale = await errorOf(reverseMovement(boss, undo(purchase.movementId, { expectedQty: preview.totalBefore }), opts))
    expect(stale?.code).toBe('REVERSAL_CONFIRM_REQUIRED')
    expect(stale?.details).toMatchObject({ reason: 'STOCK', actual: 15 })
    expect(await reversalsOf(purchase.movementId)).toHaveLength(0)

    await reverseMovement(boss, undo(purchase.movementId, { expectedQty: 15 }), opts)
    expect(await getStockQty(boss, productId, opts)).toBe(5)
  })
})

describe('sayım hareketinin geri alınması (kullanıcı kararı 2026-12-08)', () => {
  const inv = { ...opts, inventory: true as const }

  it('stok azaltan sayım: farkın tersi uygulanıyor, sonraki giriş ve çıkış korunuyor', async () => {
    const { boss, tenant, productId } = await tenantOf('sayim-azalt')
    await createMovement(boss, move(productId, 'OPENING', 100, { unitPrice: 5 }), opts)
    const counted = await createMovement(boss, count(productId, 100, 80), inv)
    expect(counted.delta).toBe(-20)
    await createMovement(boss, move(productId, 'PURCHASE', 30), opts)
    await createMovement(boss, move(productId, 'SALE', 10), opts)
    expect(await getStockQty(boss, productId, opts)).toBe(100)

    const preview = await getReversalPreview(boss, counted.movementId, opts)
    expect(preview).toMatchObject({ isCount: true, laterCount: false, totalBefore: 100, totalAfter: 120, blocked: null })
    const result = await reverseMovement(boss, undo(counted.movementId), opts)

    // 120: sayım öncesindeki 100'e EŞİTLENMİYOR; sonraki +30 ve −10 yerinde.
    expect(result).toMatchObject({ delta: 20, newQty: 120 })
    expect((await reversalsOf(counted.movementId))[0]).toMatchObject({ reason: 'REVERSAL_IN' })
    const [rows] = await admin.client<{ n: number }[]>`
      SELECT count(*)::int AS n FROM stock_movements WHERE product_id = ${productId}`
    expect(rows!.n).toBe(5)
    expect(await checkStockInvariant(tenant.tenantId, opts)).toEqual([])
  })

  it('stok artıran sayım geri alınıyor; stok yetmiyorsa reddediliyor', async () => {
    const { boss, productId } = await tenantOf('sayim-artir')
    await createMovement(boss, move(productId, 'PURCHASE', 50), opts)
    const counted = await createMovement(boss, count(productId, 50, 70), inv)
    expect(counted.delta).toBe(20)
    await createMovement(boss, move(productId, 'SALE', 60), opts)

    const err = await errorOf(reverseMovement(boss, undo(counted.movementId), opts))
    expect(err?.code).toBe('REVERSAL_INSUFFICIENT_STOCK')
    expect(err?.details).toMatchObject({ available: 10, requested: 20 })

    await createMovement(boss, move(productId, 'PURCHASE', 15), opts)
    await reverseMovement(boss, undo(counted.movementId), opts)
    expect(await getStockQty(boss, productId, opts)).toBe(5)
    expect((await reversalsOf(counted.movementId))[0]).toMatchObject({ reason: 'REVERSAL_OUT' })
  })

  it('yanlış miktarla yapılan sayım geri alınıp doğrusu yazılabiliyor', async () => {
    const { boss, productId } = await tenantOf('sayim-yanlis')
    await createMovement(boss, move(productId, 'PURCHASE', 40), opts)
    const wrong = await createMovement(boss, count(productId, 40, 4), inv)
    await reverseMovement(boss, undo(wrong.movementId), opts)
    expect(await getStockQty(boss, productId, opts)).toBe(40)
    await createMovement(boss, count(productId, 40, 44), inv)
    expect(await getStockQty(boss, productId, opts)).toBe(44)
  })

  it('depo bazlı sayım aynı depoda geri alınıyor', async () => {
    const { boss, productId, a, b } = await depotTenant()
    await createMovement(boss, move(productId, 'PURCHASE', 30, { depotId: a.id }), opts)
    await createMovement(boss, move(productId, 'PURCHASE', 30, { depotId: b.id }), opts)
    const counted = await createMovement(boss, count(productId, 30, 25, b.id), inv)

    const preview = await getReversalPreview(boss, counted.movementId, opts)
    expect(preview).toMatchObject({ depotName: 'B', bucketBefore: 25, bucketAfter: 30, totalBefore: 55, totalAfter: 60 })
    await reverseMovement(boss, undo(counted.movementId), opts)

    expect(await bucketQty(productId, a.id)).toBe(30)
    expect(await bucketQty(productId, b.id)).toBe(30)
    expect((await reversalsOf(counted.movementId))[0]!.depot_id).toBe(b.id)
  })

  it('sonradan başka sayım yapıldıysa uyarı onaylanmadan geri alınmıyor', async () => {
    const { boss, productId } = await tenantOf('sayim-sonraki')
    await createMovement(boss, move(productId, 'PURCHASE', 100), opts)
    const first = await createMovement(boss, count(productId, 100, 80), inv)
    const second = await createMovement(boss, count(productId, 80, 90), inv)

    expect((await getReversalPreview(boss, first.movementId, opts)).laterCount).toBe(true)
    expect((await getReversalPreview(boss, second.movementId, opts)).laterCount).toBe(false)

    const err = await errorOf(reverseMovement(boss, undo(first.movementId), opts))
    expect(err?.code).toBe('REVERSAL_CONFIRM_REQUIRED')
    expect(err?.details.reason).toBe('LATER_COUNT')
    expect(await reversalsOf(first.movementId)).toHaveLength(0)

    await reverseMovement(boss, undo(first.movementId, { acknowledgeLaterCount: true }), opts)
    expect(await getStockQty(boss, productId, opts)).toBe(110)
  })

  it('sonraki sayım geri alındıysa uyarı kalkıyor; başka deponun sayımı uyarı üretmiyor', async () => {
    const { boss, productId, a, b } = await depotTenant()
    await createMovement(boss, move(productId, 'PURCHASE', 50, { depotId: a.id }), opts)
    await createMovement(boss, move(productId, 'PURCHASE', 50, { depotId: b.id }), opts)
    const first = await createMovement(boss, count(productId, 50, 40, a.id), inv)
    await createMovement(boss, count(productId, 50, 45, b.id), inv)
    expect((await getReversalPreview(boss, first.movementId, opts)).laterCount).toBe(false)

    const later = await createMovement(boss, count(productId, 40, 42, a.id), inv)
    expect((await getReversalPreview(boss, first.movementId, opts)).laterCount).toBe(true)
    await reverseMovement(boss, undo(later.movementId), opts)
    expect((await getReversalPreview(boss, first.movementId, opts)).laterCount).toBe(false)
    await reverseMovement(boss, undo(first.movementId), opts)
    expect(await bucketQty(productId, a.id)).toBe(50)
  })

  it('dosya aktarımından gelen tekil sayım geri alınıyor; sayım iki kez geri alınamıyor', async () => {
    const { boss, productId } = await tenantOf('sayim-aktarim')
    await createMovement(boss, move(productId, 'PURCHASE', 20), opts)
    const { runId } = await startImportRun(boss, { fileName: 'sayim.csv', fileBytes: 1, totalRows: 1, columns: ['sku', 'name'] }, opts)
    const counted = await createMovement(boss, count(productId, 20, 12), { ...inv, importRunId: runId })

    expect((await getReversalPreview(boss, counted.movementId, opts)).fromImport).toBe(true)
    await reverseMovement(boss, undo(counted.movementId), opts)
    expect(await getStockQty(boss, productId, opts)).toBe(20)
    expect((await reversalsOf(counted.movementId))[0]!.import_run_id).toBeNull()
    expect(await codeOf(reverseMovement(boss, undo(counted.movementId), opts))).toBe('MOVEMENT_ALREADY_REVERSED')
  })

  it('sayım ile geri alma yarışıyor: defter ile projeksiyon ayrışmıyor', async () => {
    const { boss, tenant, productId } = await tenantOf('sayim-yaris')
    await createMovement(boss, move(productId, 'PURCHASE', 50), opts)
    const counted = await createMovement(boss, count(productId, 50, 40), inv)

    const results = await releaseTogether<unknown>(productId, [
      () => reverseMovement(boss, undo(counted.movementId, { acknowledgeLaterCount: true }), opts),
      () => createMovement(boss, count(productId, 40, 30), inv),
    ])

    // Geri alma önce girerse yeni sayımın beklediği 40 artık 50: STOCK_CHANGED.
    // Sayım önce girerse geri alma 30'un üstüne +10 yazar.
    const codes = codesOf(results)
    const qty = await getStockQty(boss, productId, opts)
    expect([['OK', 'OK'], ['OK', 'STOCK_CHANGED']]).toContainEqual(codes)
    expect(qty).toBe(codes.includes('STOCK_CHANGED') ? 50 : 40)
    expect(await checkStockInvariant(tenant.tenantId, opts)).toEqual([])
  })
})

describe('veritabanı korumaları (kapı atlansa bile)', () => {
  /** Kapıyı atlayıp uygulama rolüyle ham satır yazar. */
  async function rawReversal(tenant: TestTenant, values: Partial<typeof stockMovements.$inferInsert>) {
    return withTenant(
      tenant.tenantId,
      (tx) =>
        tx.insert(stockMovements).values({
          tenantId: tenant.tenantId,
          userId: tenant.adminUserId,
          productId: tenant.products['GA-00']!.id,
          delta: '-10',
          reason: 'REVERSAL_OUT',
          note: 'Ham satır',
          idempotencyKey: randomUUID(),
          ...values,
        }),
      app.db,
    )
  }
  const rejects = (p: Promise<unknown>) =>
    p.then(
      () => 'OK',
      (e: unknown) => {
        const cause = (e as { cause?: { constraint_name?: string } }).cause
        return cause?.constraint_name ?? (e as { constraint_name?: string }).constraint_name ?? String(e)
      },
    )

  it('özgün satırla uyuşmayan ters hareketi tetikleyici reddediyor', async () => {
    const { boss, tenant, productId } = await ownTenant('db-tetik')
    const other = await otherTenant()
    const depot = await createDepot(boss, { name: 'Depo' }, opts)
    const original = await createMovement(boss, move(productId, 'PURCHASE', 10, { depotId: depot.id }), opts)
    const foreign = await createMovement(other.boss, move(other.productId, 'PURCHASE', 10), opts)
    const good = { reversesId: original.movementId, depotId: depot.id }

    // Kısmi miktar, yanlış ürün, yanlış depo, başka kiracının hareketi.
    expect(await rejects(rawReversal(tenant, { ...good, delta: '-4' }))).toBe('movements_reversal_guard')
    expect(await rejects(rawReversal(tenant, { ...good, productId: tenant.products['GA-01']!.id }))).toBe(
      'movements_reversal_guard',
    )
    expect(await rejects(rawReversal(tenant, { ...good, depotId: null }))).toBe('movements_reversal_guard')
    expect(await rejects(rawReversal(tenant, { reversesId: foreign.movementId }))).toBe('movements_reversal_guard')
    expect(await getStockQty(boss, productId, opts)).toBe(10)

    // Kurallara uyan satır yazılıyor; ikincisi tekil indekse, zincir tetikleyiciye takılıyor.
    expect(await rejects(rawReversal(tenant, good))).toBe('OK')
    expect(await rejects(rawReversal(tenant, good))).toBe('movements_reverses_uq')
    const [reversal] = await reversalsOf(original.movementId)
    expect(
      await rejects(rawReversal(tenant, { reversesId: reversal!.id, depotId: depot.id, delta: '10', reason: 'REVERSAL_IN' })),
    ).toBe('movements_reversal_guard')
    expect(await getStockQty(boss, productId, opts)).toBe(0)
  })

  it('transfer bacağına bağlanan ters hareketi tetikleyici reddediyor', async () => {
    const { boss, tenant, productId } = await ownTenant('db-transfer')
    const a = await createDepot(boss, { name: 'A' }, opts)
    const b = await createDepot(boss, { name: 'B' }, opts)
    await createMovement(boss, move(productId, 'PURCHASE', 10, { depotId: a.id }), opts)
    await transferStock(
      boss,
      { idempotencyKey: randomUUID(), productId, fromDepotId: a.id, toDepotId: b.id, qty: 4, clientCreatedAt: now() },
      opts,
    )
    const [leg] = await admin.client<{ id: string }[]>`
      SELECT id FROM stock_movements WHERE product_id = ${productId} AND reason = 'TRANSFER_IN'`
    expect(await rejects(rawReversal(tenant, { reversesId: leg!.id, depotId: b.id, delta: '-4' }))).toBe(
      'movements_reversal_guard',
    )
  })

  it('ters satırın kendi kurallarını CHECK zorluyor: sebep, yön, neden, fiyat', async () => {
    const { boss, tenant, productId } = await ownTenant('db-check')
    const original = await createMovement(boss, move(productId, 'PURCHASE', 10), opts)
    const good = { reversesId: original.movementId }

    expect(await rejects(rawReversal(tenant, { ...good, reason: 'OTHER_OUT' }))).toBe('movements_reversal_ck')
    expect(await rejects(rawReversal(tenant, { reason: 'REVERSAL_OUT' }))).toBe('movements_reversal_ck')
    expect(await rejects(rawReversal(tenant, { ...good, reason: 'REVERSAL_IN' }))).toBe('movements_reversal_ck')
    expect(await rejects(rawReversal(tenant, { ...good, note: null }))).toBe('movements_reversal_ck')
    expect(await rejects(rawReversal(tenant, { ...good, note: ' a ' }))).toBe('movements_reversal_ck')
    expect(await rejects(rawReversal(tenant, { ...good, unitPrice: '5.00' }))).toBe('movements_reversal_ck')
    expect(await reversalsOf(original.movementId)).toHaveLength(0)
  })

  it('ters hareket de append-only: güncellenemiyor, silinemiyor', async () => {
    const { boss, tenant, productId } = await tenantOf('db-append')
    const original = await createMovement(boss, move(productId, 'PURCHASE', 10), opts)
    const reversal = await reverseMovement(boss, undo(original.movementId), opts)
    await expect(
      admin.client`UPDATE stock_movements SET note = 'değişti' WHERE id = ${reversal.movementId}`,
    ).rejects.toThrow(/append-only/)
    await expect(admin.client`DELETE FROM stock_movements WHERE id = ${reversal.movementId}`).rejects.toThrow(/append-only/)
    expect(await checkStockInvariant(tenant.tenantId, opts)).toEqual([])
  })

  it('bütün işletme verisi temizlenirken ters hareketler de siliniyor (DAT-30)', async () => {
    const { boss, tenant, productId } = await ownTenant('db-temizle')
    const original = await createMovement(boss, move(productId, 'PURCHASE', 10), opts)
    await reverseMovement(boss, undo(original.movementId), opts)
    await resetTenantData(boss, { confirm: true }, opts)
    const [left] = await admin.client<{ n: number }[]>`
      SELECT count(*)::int AS n FROM stock_movements WHERE tenant_id = ${tenant.tenantId}`
    expect(left!.n).toBe(0)
  })
})

describe('hareket listesinde gösterim', () => {
  it('özgün satır "geri alındı" bilgisini, ters satır özgün hareketi taşıyor', async () => {
    const { boss, staff, productId } = await tenantOf('liste')
    await createMovement(boss, move(productId, 'PURCHASE', 10), opts)
    const sale = await createMovement(staff, move(productId, 'SALE', 2), opts)
    const reversal = await reverseMovement(boss, undo(sale.movementId, { note: 'Yanlış müşteri' }), opts)

    const rows = await listMovements(boss, { productId }, opts)
    const original = rows.find((r) => r.id === sale.movementId)!
    const reversed = rows.find((r) => r.id === reversal.movementId)!
    const untouched = rows.find((r) => r.reason === 'PURCHASE')!

    expect(original.reversedBy).toMatchObject({ userName: 'Test Yönetici', note: 'Yanlış müşteri' })
    expect(original.reverses).toBeNull()
    expect(reversed.reverses).toMatchObject({ id: sale.movementId, reason: 'SALE' })
    expect(reversed.reversedBy).toBeNull()
    expect(reversed.note).toBe('Yanlış müşteri')
    expect(untouched).toMatchObject({ reversedBy: null, reverses: null })
    expect(rows).toHaveLength(3)

    // Çalışan kendi hareketinin geri alındığını görüyor; yöneticinin ters satırını listesinde görmüyor.
    const own = await listMovements(staff, { productId }, opts)
    expect(own.map((r) => r.id)).toEqual([sale.movementId])
    expect(own[0]!.reversedBy).toMatchObject({ userName: 'Test Yönetici', note: 'Yanlış müşteri' })
  })
})

describe('raporlar ve Excel (Dilim 3)', () => {
  /** Uygulama bağlantısının takvim günü; `gunOnce` gün öncesi. Raporlar da bu oturumun saat dilimini kullanıyor. */
  async function dayKey(gunOnce = 0): Promise<string> {
    const [row] = await app.client<{ d: string }[]>`
      SELECT (now() - make_interval(days => ${gunOnce}))::date::text AS d`
    return row!.d
  }

  async function sheetOf(buffer: Uint8Array) {
    const workbook = new ExcelJS.Workbook()
    // Cast: exceljs'in çektiği eski @types/node ile Buffer tipi uyuşmuyor (bkz. exports.test.ts).
    await workbook.xlsx.load(Buffer.from(buffer) as unknown as Parameters<typeof workbook.xlsx.load>[0])
    return workbook.worksheets[0]!
  }

  it('geri alınan hareket ve ters hareketi günlük giriş/çıkışta sayılmıyor; stok hesabında ikisi de var', async () => {
    const { boss, tenant, productId } = await ownTenant('rapor-pano')
    await createMovement(boss, move(productId, 'PURCHASE', 100), opts)
    await createMovement(boss, move(productId, 'SALE', 10), opts)
    const wrong = await createMovement(boss, move(productId, 'SALE', 7), opts)

    const before = await dashboardSummary(boss, new Date(0), opts)
    expect(before.today).toEqual({ inCount: 1, inQty: 100, outCount: 2, outQty: 17 })

    await reverseMovement(boss, undo(wrong.movementId), opts)

    // Süzgeç olmasaydı: giriş 2 hareket / 107, çıkış 2 hareket / 17.
    const after = await dashboardSummary(boss, new Date(0), opts)
    expect(after.today).toEqual({ inCount: 1, inQty: 100, outCount: 1, outQty: 10 })
    const day = await dayKey()
    expect(after.activity.find((a) => a.day === day)).toMatchObject({ inQty: 100, outQty: 10 })

    // Stok hesabı süzgeci KULLANMIYOR: defterin toplamı dört satırın toplamı.
    expect(await getStockQty(boss, productId, opts)).toBe(90)
    expect(await bucketQty(productId, null)).toBe(90)
    expect(await checkStockInvariant(tenant.tenantId, opts)).toEqual([])
  })

  it('kasa açığında geri alınan satış sayılmıyor; ters harekete fiyat kopyalanmıyor, ürün fiyatı değişmiyor', async () => {
    const { boss, tenant, productId } = await ownTenant('rapor-kasa')
    await createMovement(boss, move(productId, 'PURCHASE', 100), opts)
    // Liste 20,00: 5 × (20 − 15) = 25 TL açık kalıyor; 2 × (20 − 10) = 20 TL'lik satış geri alınıyor.
    await createMovement(boss, move(productId, 'SALE', 5, { unitPrice: 15, priceOverrideReason: 'TANIDIK' }), opts)
    const wrong = await createMovement(
      boss,
      move(productId, 'SALE', 2, { unitPrice: 10, priceOverrideReason: 'TANIDIK' }),
      opts,
    )
    const day = await dayKey()

    const before = await dailySummary(tenant.tenantId, day, opts)
    expect(before).toMatchObject({ movementCount: 3, inQty: 100, outQty: 7, gapCount: 2, gapTotal: 45 })

    const reversal = await reverseMovement(boss, undo(wrong.movementId), opts)

    const after = await dailySummary(tenant.tenantId, day, opts)
    expect(after).toMatchObject({ movementCount: 2, inQty: 100, outQty: 5, gapCount: 1, gapTotal: 25 })
    expect(after.topGapUser?.total).toBe(25)
    // Ekteki listede dört satır da var, durumlarıyla.
    expect(after.rows.map((r) => [r.reason, r.reversalState])).toEqual([
      ['PURCHASE', null],
      ['SALE', null],
      ['SALE', 'REVERSED'],
      ['REVERSAL_IN', 'REVERSAL'],
    ])

    const [row] = await admin.client<
      { unit_price: string | null; list_price: string | null; client_list_price: string | null; por: string | null }[]
    >`
      SELECT unit_price, list_price, client_list_price, price_override_reason AS por
        FROM stock_movements WHERE id = ${reversal.movementId}`
    expect(row).toEqual({ unit_price: null, list_price: null, client_list_price: null, por: null })

    const [product] = await admin.client<{ sale_price: string; purchase_price: string | null }[]>`
      SELECT sale_price, purchase_price FROM products WHERE id = ${productId}`
    expect(product).toEqual({ sale_price: '20.00', purchase_price: null })
  })

  it('hareket ve geri alma farklı günlerde: geçmiş günün göstergesi değişiyor, iki satır da kendi gününde listede', async () => {
    const { boss, tenant, productId } = await ownTenant('rapor-gun')
    // Üç gün önceki alım. Zamanı kapı belirlediği için satır doğrudan yazılıyor (cron.test.ts ile aynı yol).
    const originalId = randomUUID()
    await admin.client`
      INSERT INTO stock_movements (id, tenant_id, product_id, user_id, delta, reason, idempotency_key, created_at)
      VALUES (${originalId}, ${tenant.tenantId}, ${productId}, ${tenant.adminUserId}, 40, 'PURCHASE',
              ${randomUUID()}, now() - interval '3 days')`
    const past = await dayKey(3)
    const today = await dayKey()

    expect(await dailySummary(tenant.tenantId, past, opts)).toMatchObject({ movementCount: 1, inQty: 40 })
    const activityBefore = (await dashboardSummary(boss, new Date(0), opts)).activity
    expect(activityBefore.find((a) => a.day === past)).toMatchObject({ inQty: 40, outQty: 0 })

    await reverseMovement(boss, undo(originalId), opts)

    // Geçmiş gün: hareket listede duruyor, sayıdan çıktı (belgelenen sonuç).
    const pastAfter = await dailySummary(tenant.tenantId, past, opts)
    expect(pastAfter).toMatchObject({ movementCount: 0, inQty: 0, outQty: 0 })
    expect(pastAfter.rows.map((r) => [r.reason, r.reversalState])).toEqual([['PURCHASE', 'REVERSED']])
    // Bugün: ters hareket listede, çıkış olarak sayılmıyor.
    const todayAfter = await dailySummary(tenant.tenantId, today, opts)
    expect(todayAfter).toMatchObject({ movementCount: 0, inQty: 0, outQty: 0 })
    expect(todayAfter.rows.map((r) => [r.reason, r.reversalState])).toEqual([['REVERSAL_OUT', 'REVERSAL']])

    const activity = (await dashboardSummary(boss, new Date(0), opts)).activity
    expect(activity.find((a) => a.day === past)).toMatchObject({ inQty: 0, outQty: 0 })
    expect(activity.find((a) => a.day === today)).toMatchObject({ inQty: 0, outQty: 0 })
    // Stok: 40 − 40. Tarihsel hesap iki satırı da kullanıyor.
    expect(await getStockQty(boss, productId, opts)).toBe(0)
    expect(await checkStockInvariant(tenant.tenantId, opts)).toEqual([])
  })

  it('geri alınan sayım faaliyet sayılarından çıkıyor; sonraki hareketler sayılmaya devam ediyor', async () => {
    const { boss, tenant, productId } = await ownTenant('rapor-sayim')
    await createMovement(boss, move(productId, 'PURCHASE', 100), opts)
    const counted = await createMovement(boss, count(productId, 100, 80), { ...opts, inventory: true })
    await createMovement(boss, move(productId, 'OTHER_IN', 30), opts)
    const day = await dayKey()

    expect(await dailySummary(tenant.tenantId, day, opts)).toMatchObject({ movementCount: 3, inQty: 130, outQty: 20 })
    await reverseMovement(boss, undo(counted.movementId), opts)

    const after = await dailySummary(tenant.tenantId, day, opts)
    expect(after).toMatchObject({ movementCount: 2, inQty: 130, outQty: 0 })
    expect(after.rows.map((r) => [r.reason, r.reversalState])).toEqual([
      ['PURCHASE', null],
      ['COUNT_ADJUST_DOWN', 'REVERSED'],
      ['OTHER_IN', null],
      ['REVERSAL_IN', 'REVERSAL'],
    ])
    expect(await getStockQty(boss, productId, opts)).toBe(130)
  })

  it('hareket dökümünde iki satır da var; "Durum" ve bağlı hareket tarihi dolu', async () => {
    const { boss, productId } = await tenantOf('rapor-excel')
    await createMovement(boss, move(productId, 'PURCHASE', 10), opts)
    const sale = await createMovement(boss, move(productId, 'SALE', 3), opts)
    await reverseMovement(boss, undo(sale.movementId, { note: 'Yanlış müşteri' }), opts)

    const res = await exportMovements(boss, { productId }, opts)
    if (res.mode !== 'inline') throw new Error(`beklenen inline, gelen ${res.mode}`)
    const sheet = await sheetOf(res.buffer)
    const headers = (sheet.getRow(1).values as unknown[]).map((v) => String(v ?? ''))
    const col = (name: string) => {
      const i = headers.indexOf(name)
      expect(i, `"${name}" sütunu yok`).toBeGreaterThan(0)
      return i
    }
    const rows = [2, 3, 4].map((n) => ({
      reason: sheet.getRow(n).getCell(col('İşlem')).value,
      delta: sheet.getRow(n).getCell(col('Miktar')).value,
      note: sheet.getRow(n).getCell(col('Not')).value,
      state: sheet.getRow(n).getCell(col('Durum')).value,
      linked: sheet.getRow(n).getCell(col('Bağlı Hareket Tarihi')).value,
    }))
    expect(sheet.rowCount).toBe(4)

    expect(rows[0]).toMatchObject({ reason: 'Satın alma', delta: 10, state: null, linked: null })
    expect(rows[1]).toMatchObject({ reason: 'Satış', delta: -3, state: 'Geri alındı' })
    expect(rows[2]).toMatchObject({ reason: 'Geri alma (giriş)', delta: 3, state: 'Geri alma', note: 'Yanlış müşteri' })
    // Bağ iki yönde: özgün satır ters hareketin, ters satır özgün hareketin tarihini taşıyor.
    const at = (n: 1 | 2) => sheet.getRow(n + 2).getCell(col('Tarih')).value as Date
    expect((rows[1]!.linked as Date).getTime()).toBe(at(2).getTime())
    expect((rows[2]!.linked as Date).getTime()).toBe(at(1).getTime())
  })
})
