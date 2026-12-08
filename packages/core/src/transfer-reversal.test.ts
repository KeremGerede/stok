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
import { TEST_DB_NAME } from './test/db-name'

/**
 * ============================================================================
 * T271 — TRANSFERİN VE DEPOYA ATAMANIN GERİ ALINMASI
 *
 * Gerçek PostgreSQL ve `stok_app`: çift bütünlüğü ERTELENMİŞ bir tetikleyicide
 * (COMMIT anında), "bir bacak bir kez" kuralı tekil indekste, hedef yeterliliği
 * ürün kilidinde. Sahte bir veritabanı üçünü de kanıtlamazdı; özellikle
 * ertelenmiş tetikleyici yalnız gerçek bir COMMIT ile sınanabilir.
 *
 * Yarışlar süreyle değil KİLİTLE sıralanıyor (T109).
 *
 * KİRACI SAYISI BİLEREK AZ (T273): test veritabanı dosyalar arasında
 * paylaşılıyor ve `cron.test.ts` bütün kiracıları dolaşıyor. Testler paylaşılan
 * kiracıda, kimsenin dokunmadığı bir üründe çalışıyor; kendi kiracısını yalnız
 * depo düzenini değiştiren ya da kiracı genelinde sayan testler açıyor.
 * ============================================================================
 */

const app = testAppDb(TEST_DB_NAME, 8)
const admin = testAdminDb(TEST_DB_NAME)
const opts = { db: app.db }
const inv = { ...opts, inventory: true as const }

const POOL_PRODUCTS = Array.from({ length: 40 }, (_, i) => ({
  sku: `TG-${String(i).padStart(2, '0')}`,
  name: `Transfer Geri Alma Ürünü ${i}`,
  salePrice: '20.00',
}))

interface Scene {
  tenant: TestTenant
  boss: Actor
  staff: Actor
  productId: string
}
type Depot = { id: string }
type DepotScene = Scene & { a: Depot; b: Depot }

function sceneOf(tenant: TestTenant, sku: string): Scene {
  return {
    tenant,
    boss: { tenantId: tenant.tenantId, userId: tenant.adminUserId, role: 'ADMIN' },
    staff: { tenantId: tenant.tenantId, userId: tenant.staffUserId, role: 'STAFF' },
    productId: tenant.products[sku]!.id,
  }
}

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
  note: 'Yanlış depoya taşındı',
  clientCreatedAt: now(),
  ...extra,
})

/**
 * Pencerenin gönderdiği açık onay: kutu işaretli VE o pencerede gösterilen
 * sayımların kimlikleri. Kimliksiz "onay" kapıda geçersiz.
 */
const ack = (preview: Awaited<ReturnType<typeof getReversalPreview>>) => ({
  acknowledgeLaterCount: true,
  acknowledgedFromCountId: preview.transfer!.fromCountId,
  acknowledgedToCountId: preview.transfer!.toCountId,
})

/** Sayım: deponun yeni miktarı. */
const count = (productId: string, expectedQty: number, targetQty: number, depotId: string | null) =>
  ({ idempotencyKey: randomUUID(), productId, depotId, expectedQty, targetQty, clientCreatedAt: now() }) as const

const pools = new Map<string, { tenant: Promise<TestTenant>; depots: Promise<{ a: Depot; b: Depot }>; next: number }>()

/**
 * "A" ve "B" depolu paylaşılan kiracıda sıradaki kullanılmamış ürün.
 * `unassigned` doluysa depolar AÇILMADAN önce her ürüne o kadar alım yazılıyor:
 * depoya atanmamış stok yalnız böyle oluşur (depolu işletmede atanmamış kovaya
 * giriş yazılamıyor).
 */
async function pooled(key: string, unassigned = 0): Promise<DepotScene> {
  let pool = pools.get(key)
  if (!pool) {
    const tenant = seedTestTenant(admin.db, `tg-${key}`, POOL_PRODUCTS)
    const depots = tenant.then(async (t) => {
      const boss: Actor = { tenantId: t.tenantId, userId: t.adminUserId, role: 'ADMIN' }
      if (unassigned > 0) {
        for (const p of POOL_PRODUCTS.slice(0, 8)) {
          await createMovement(boss, move(t.products[p.sku]!.id, 'PURCHASE', unassigned), opts)
        }
      }
      return {
        a: await createDepot(boss, { name: 'A' }, opts),
        b: await createDepot(boss, { name: 'B' }, opts),
      }
    })
    pool = { tenant, depots, next: 0 }
    pools.set(key, pool)
  }
  const sku = POOL_PRODUCTS[pool.next++]?.sku
  if (!sku) throw new Error(`"${key}" kiracısında kullanılmamış ürün kalmadı; POOL_PRODUCTS büyütülmeli`)
  return { ...sceneOf(await pool.tenant, sku), ...(await pool.depots) }
}

/** Depo düzenini DEĞİŞTİRMEYEN testler. */
const depotTenant = () => pooled('depolu')
/** Her üründe 20 adet depoya atanmamış stok bulunan kiracı (ilk 8 ürün). */
const assignmentTenant = () => pooled('atama', 20)
/** İkinci bir işletme: kiracılar arası ret testleri için. */
const otherTenant = () => pooled('diger')
/** Kendi kiracısı: depo arşivleyen ya da kiracı genelinde sayan testler. */
async function ownTenant(label: string): Promise<DepotScene> {
  const scene = sceneOf(await seedTestTenant(admin.db, `tg-${label}`, POOL_PRODUCTS.slice(0, 4)), 'TG-00')
  return {
    ...scene,
    a: await createDepot(scene.boss, { name: 'A' }, opts),
    b: await createDepot(scene.boss, { name: 'B' }, opts),
  }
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

async function bucketQty(productId: string, depotId: string | null): Promise<number> {
  const [row] = await admin.client<{ q: string }[]>`
    SELECT COALESCE(SUM(delta), 0)::text AS q FROM stock_movements
     WHERE product_id = ${productId} AND depot_id IS NOT DISTINCT FROM ${depotId}`
  return Number(row!.q)
}

/** Satırın bütün sütunlarının özeti: özgün bacak hiçbir yolla değişmemeli. */
async function rowHash(movementId: string): Promise<string> {
  const [row] = await admin.client<{ h: string }[]>`
    SELECT md5(m::text) AS h FROM stock_movements m WHERE id = ${movementId}`
  return row!.h
}

interface Transfer {
  key: string
  out: string
  in: string
}

/** Transfer (ya da `from === null` ile depoya atama) yazar; iki bacağın kimliğini döner. */
async function transfer(boss: Actor, productId: string, from: string | null, to: string, qty: number): Promise<Transfer> {
  const key = randomUUID()
  await transferStock(
    boss,
    { idempotencyKey: key, productId, fromDepotId: from, toDepotId: to, qty, clientCreatedAt: now() },
    opts,
  )
  const rows = await admin.client<{ id: string; reason: string }[]>`
    SELECT id, reason FROM stock_movements WHERE transfer_id = ${key}`
  return {
    key,
    out: rows.find((r) => r.reason === 'TRANSFER_OUT')!.id,
    in: rows.find((r) => r.reason === 'TRANSFER_IN')!.id,
  }
}

/** Bir transferin iki bacağına bağlı ters satırlar. */
async function reversalsOf(t: Transfer) {
  return admin.client<
    {
      id: string
      reverses_id: string
      delta: string
      reason: string
      note: string
      depot_id: string | null
      unit_price: string | null
      transfer_id: string | null
      idempotency_key: string
      user_id: string
    }[]
  >`SELECT id, reverses_id, delta::text, reason, note, depot_id, unit_price::text, transfer_id, idempotency_key, user_id
      FROM stock_movements WHERE reverses_id IN (${t.out}, ${t.in}) ORDER BY reason`
}

async function waitFor(check: () => Promise<boolean>, what: string) {
  const deadline = Date.now() + 15_000
  while (Date.now() < deadline) {
    if (await check()) return
    await new Promise((r) => setTimeout(r, 10))
  }
  throw new Error(`beklenen durum oluşmadı: ${what}`)
}

async function waiting(queryLike: string): Promise<number> {
  const [row] = await admin.client<{ n: number }[]>`
    SELECT count(*)::int AS n FROM pg_stat_activity
     WHERE wait_event_type = 'Lock' AND query ILIKE ${`%${queryLike}%`} AND pid <> pg_backend_pid()`
  return row!.n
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
    await waitFor(async () => (await waiting('current_stock')) >= starts.length, `${starts.length} istek stok satırında bekliyor`)
  })
  return running!
}

const codesOf = (results: PromiseSettledResult<unknown>[]) =>
  results.map((r) => (r.status === 'fulfilled' ? 'OK' : r.reason instanceof AppError ? r.reason.code : 'UNKNOWN')).sort()

describe('depolar arası transferin geri alınması', () => {
  it('iki bacak birlikte geri alınıyor: iki ters satır, kovalar eski haline dönüyor, toplam değişmiyor', async () => {
    const { boss, tenant, productId, a, b } = await depotTenant()
    await createMovement(boss, move(productId, 'PURCHASE', 10, { depotId: a.id }), opts)
    const t = await transfer(boss, productId, a.id, b.id, 4)
    const hashes = [await rowHash(t.out), await rowHash(t.in)]

    const preview = await getReversalPreview(boss, t.out, opts)
    expect(preview).toMatchObject({
      totalBefore: 10,
      totalAfter: 10,
      isCount: false,
      laterCount: false,
      blocked: null,
      transfer: { fromDepotName: 'A', toDepotName: 'B', qty: 4, fromBefore: 6, fromAfter: 10, toBefore: 4, toAfter: 0 },
    })

    const request = undo(t.out)
    const result = await reverseMovement(boss, request, opts)

    expect(await bucketQty(productId, a.id)).toBe(10)
    expect(await bucketQty(productId, b.id)).toBe(0)
    expect(await getStockQty(boss, productId, opts)).toBe(10)
    expect(await checkStockInvariant(tenant.tenantId, opts)).toEqual([])

    // Her ters satır KENDİ bacağına bağlı, o bacağın kovasında ve tam ters miktarda.
    const rows = await reversalsOf(t)
    expect(rows).toHaveLength(2)
    const [backIn, backOut] = rows
    expect(backIn).toMatchObject({ reason: 'REVERSAL_IN', reverses_id: t.out, delta: '4.000', depot_id: a.id })
    expect(backOut).toMatchObject({ reason: 'REVERSAL_OUT', reverses_id: t.in, delta: '-4.000', depot_id: b.id })
    for (const row of rows) {
      expect(row).toMatchObject({ note: 'Yanlış depoya taşındı', unit_price: null, transfer_id: null, user_id: tenant.adminUserId })
    }
    // Anahtarlar istek anahtarından türüyor ve hiçbir düz ya da transfer anahtarına benzemiyor.
    expect(rows.map((r) => r.idempotency_key).sort()).toEqual(
      [`${request.idempotencyKey}:rev-in`, `${request.idempotencyKey}:rev-out`].sort(),
    )
    expect(result).toMatchObject({
      movementId: backIn!.id,
      pairMovementId: backOut!.id,
      reversesId: t.out,
      delta: 4,
      newQty: 10,
      duplicate: false,
    })
    // Özgün bacaklar değişmedi (append-only).
    expect([await rowHash(t.out), await rowHash(t.in)]).toEqual(hashes)
  })

  it('hedef bacaktan başlatılan geri alma aynı işlem: iki bacak birlikte geri alınıyor', async () => {
    const { boss, productId, a, b } = await depotTenant()
    await createMovement(boss, move(productId, 'PURCHASE', 10, { depotId: a.id }), opts)
    const t = await transfer(boss, productId, a.id, b.id, 4)

    // İki bacağın önizlemesi aynı transferi anlatıyor.
    const fromOut = await getReversalPreview(boss, t.out, opts)
    const fromIn = await getReversalPreview(boss, t.in, opts)
    expect(fromIn.transfer).toEqual(fromOut.transfer)

    const result = await reverseMovement(boss, undo(t.in), opts)
    const rows = await reversalsOf(t)
    expect(rows.map((r) => r.reason)).toEqual(['REVERSAL_IN', 'REVERSAL_OUT'])
    expect(result).toMatchObject({ movementId: rows[1]!.id, pairMovementId: rows[0]!.id, reversesId: t.in, delta: -4 })
    expect(await bucketQty(productId, a.id)).toBe(10)
    expect(await bucketQty(productId, b.id)).toBe(0)
  })

  it('geri alınmış transfer hiçbir bacaktan ikinci kez geri alınamıyor', async () => {
    const { boss, productId, a, b } = await depotTenant()
    await createMovement(boss, move(productId, 'PURCHASE', 10, { depotId: a.id }), opts)
    const t = await transfer(boss, productId, a.id, b.id, 4)
    await reverseMovement(boss, undo(t.out), opts)

    for (const leg of [t.out, t.in]) {
      expect(await codeOf(reverseMovement(boss, undo(leg), opts))).toBe('MOVEMENT_ALREADY_REVERSED')
      expect((await getReversalPreview(boss, leg, opts)).blocked?.code).toBe('MOVEMENT_ALREADY_REVERSED')
    }
    // Ters satırın kendisi de geri alınamıyor (T127 kuralı aynen).
    const [reversal] = await reversalsOf(t)
    const err = await errorOf(reverseMovement(boss, undo(reversal!.id), opts))
    expect(err?.code).toBe('MOVEMENT_NOT_REVERSIBLE')
    expect(err?.details.reason).toBe('REVERSAL')
    expect(await reversalsOf(t)).toHaveLength(2)
    expect(await bucketQty(productId, a.id)).toBe(10)
  })

  it('hedef depoda yeterli stok yoksa reddediliyor; eksi stok üretilmiyor', async () => {
    const { boss, productId, a, b } = await depotTenant()
    await createMovement(boss, move(productId, 'PURCHASE', 10, { depotId: a.id }), opts)
    const t = await transfer(boss, productId, a.id, b.id, 4)
    await createMovement(boss, move(productId, 'SALE', 3, { depotId: b.id }), opts)

    const err = await errorOf(reverseMovement(boss, undo(t.out), opts))
    expect(err?.code).toBe('REVERSAL_INSUFFICIENT_STOCK')
    expect(err?.details).toMatchObject({ depotName: 'B', available: 1, requested: 4 })
    expect(errorText(err!.code, err!.details)).toContain('B deposunda 1 var, 4 gerekiyor')
    expect((await getReversalPreview(boss, t.in, opts)).blocked?.code).toBe('REVERSAL_INSUFFICIENT_STOCK')
    expect(await reversalsOf(t)).toHaveLength(0)
    expect(await bucketQty(productId, a.id)).toBe(6)
    expect(await bucketQty(productId, b.id)).toBe(1)
  })

  it('çalışan geri alamıyor ve önizlemeyi göremiyor; başka işletme transferi bulamıyor', async () => {
    const { boss, staff, productId, a, b } = await depotTenant()
    const other = await otherTenant()
    await createMovement(boss, move(productId, 'PURCHASE', 10, { depotId: a.id }), opts)
    const t = await transfer(boss, productId, a.id, b.id, 4)

    expect(await codeOf(reverseMovement(staff, undo(t.out), opts))).toBe('FORBIDDEN')
    expect(await codeOf(getReversalPreview(staff, t.in, opts))).toBe('FORBIDDEN')
    for (const leg of [t.out, t.in]) {
      expect(await codeOf(reverseMovement(other.boss, undo(leg), opts))).toBe('NOT_FOUND')
      expect(await codeOf(getReversalPreview(other.boss, leg, opts))).toBe('NOT_FOUND')
    }
    expect(await reversalsOf(t)).toHaveLength(0)
    expect(await bucketQty(productId, b.id)).toBe(4)
  })

  it('arşivli ürünün transferi geri alınamıyor; ürün etkinleşince alınıyor', async () => {
    const { boss, productId, a, b } = await depotTenant()
    await createMovement(boss, move(productId, 'PURCHASE', 10, { depotId: a.id }), opts)
    const t = await transfer(boss, productId, a.id, b.id, 4)
    await archiveProduct(boss, productId, opts)

    expect(await codeOf(reverseMovement(boss, undo(t.out), opts))).toBe('PRODUCT_ARCHIVED')
    expect((await getReversalPreview(boss, t.out, opts)).blocked?.code).toBe('PRODUCT_ARCHIVED')
    expect(await reversalsOf(t)).toHaveLength(0)

    await restoreProduct(boss, productId, opts)
    await reverseMovement(boss, undo(t.out), opts)
    expect(await bucketQty(productId, a.id)).toBe(10)
  })
})

describe('depoya atamanın geri alınması (K1)', () => {
  it('atanan miktar atanmamış kovaya dönüyor; toplam değişmiyor', async () => {
    const { boss, tenant, productId, a } = await assignmentTenant()
    const t = await transfer(boss, productId, null, a.id, 8)
    expect(await bucketQty(productId, null)).toBe(12)

    const preview = await getReversalPreview(boss, t.in, opts)
    expect(preview).toMatchObject({
      totalBefore: 20,
      totalAfter: 20,
      blocked: null,
      transfer: { fromDepotName: null, toDepotName: 'A', qty: 8, fromBefore: 12, fromAfter: 20, toBefore: 8, toAfter: 0 },
    })

    await reverseMovement(boss, undo(t.in), opts)

    expect(await bucketQty(productId, null)).toBe(20)
    expect(await bucketQty(productId, a.id)).toBe(0)
    expect(await getStockQty(boss, productId, opts)).toBe(20)
    const rows = await reversalsOf(t)
    expect(rows[0]).toMatchObject({ reason: 'REVERSAL_IN', reverses_id: t.out, delta: '8.000', depot_id: null })
    expect(rows[1]).toMatchObject({ reason: 'REVERSAL_OUT', reverses_id: t.in, delta: '-8.000', depot_id: a.id })
    expect(await checkStockInvariant(tenant.tenantId, opts)).toEqual([])
  })

  it('istisna yalnız özgün atamanın miktarı kadar: kova ikinci kez büyütülemiyor, diğer yollar kapalı kalıyor', async () => {
    const { boss, productId, a } = await assignmentTenant()
    const t = await transfer(boss, productId, null, a.id, 5)
    await reverseMovement(boss, undo(t.out), opts)
    expect(await bucketQty(productId, null)).toBe(20)

    // Aynı atama yeniden geri alınamıyor: kova 20'nin üstüne çıkamıyor.
    expect(await codeOf(reverseMovement(boss, undo(t.in), opts))).toBe('MOVEMENT_ALREADY_REVERSED')
    // Normal giriş atanmamış stoğa hâlâ yazılamıyor; depo zorunluluğu gevşemedi.
    expect(await codeOf(createMovement(boss, move(productId, 'PURCHASE', 1, { fromUnassigned: true }), opts))).toBe(
      'UNASSIGNED_OUT_ONLY',
    )
    expect(await codeOf(createMovement(boss, move(productId, 'PURCHASE', 1), opts))).toBe('DEPOT_REQUIRED')
    expect(await bucketQty(productId, null)).toBe(20)
  })

  it('atanan mal depodan çıktıysa atama geri alınamıyor', async () => {
    const { boss, productId, a } = await assignmentTenant()
    const t = await transfer(boss, productId, null, a.id, 5)
    await createMovement(boss, move(productId, 'SALE', 2, { depotId: a.id }), opts)

    const err = await errorOf(reverseMovement(boss, undo(t.out), opts))
    expect(err?.code).toBe('REVERSAL_INSUFFICIENT_STOCK')
    expect(err?.details).toMatchObject({ depotName: 'A', available: 3, requested: 5 })
    expect(await bucketQty(productId, null)).toBe(15)
  })
})

describe('depo arşivi', () => {
  it('kaynak ya da hedef depo arşivliyse geri alınamıyor; depo etkinleşince kurallar yeniden işliyor', async () => {
    const { boss, tenant, a, b } = await ownTenant('arsiv')
    const [p0, p1] = [tenant.products['TG-00']!.id, tenant.products['TG-01']!.id]

    // KAYNAK arşivli: A'daki malın tamamı B'ye taşındı, A boşaldı ve arşivlendi.
    await createMovement(boss, move(p0, 'PURCHASE', 5, { depotId: a.id }), opts)
    const fromA = await transfer(boss, p0, a.id, b.id, 5)
    await archiveDepot(boss, a.id, opts)
    const source = await errorOf(reverseMovement(boss, undo(fromA.in), opts))
    expect(source?.code).toBe('DEPOT_ARCHIVED')
    expect(source?.details.name).toBe('A')
    expect((await getReversalPreview(boss, fromA.out, opts)).blocked?.code).toBe('DEPOT_ARCHIVED')
    expect(await reversalsOf(fromA)).toHaveLength(0)
    await restoreDepot(boss, a.id, opts)
    await reverseMovement(boss, undo(fromA.in), opts)
    expect(await bucketQty(p0, a.id)).toBe(5)

    // HEDEF arşivli: B'ye taşınan mal geri taşındı, B boşaldı ve arşivlendi.
    await createMovement(boss, move(p1, 'PURCHASE', 5, { depotId: a.id }), opts)
    const toB = await transfer(boss, p1, a.id, b.id, 5)
    await transfer(boss, p1, b.id, a.id, 5)
    await archiveDepot(boss, b.id, opts)
    const target = await errorOf(reverseMovement(boss, undo(toB.out), opts))
    expect(target?.code).toBe('DEPOT_ARCHIVED')
    expect(target?.details.name).toBe('B')
    expect(await reversalsOf(toB)).toHaveLength(0)
    await restoreDepot(boss, b.id, opts)
    // Etkinleşti ama B'de mal yok: arşiv engeli kalktı, yeterlilik engeli duruyor.
    expect(await codeOf(reverseMovement(boss, undo(toB.out), opts))).toBe('REVERSAL_INSUFFICIENT_STOCK')
    expect(await checkStockInvariant(tenant.tenantId, opts)).toEqual([])
  })

  it('geri alma ile kaynak deponun arşivlenmesi yarışıyor: kilitlenme yok, sonuç tutarlı', async () => {
    const { boss, tenant, a, b } = await ownTenant('arsiv-yaris')
    const p0 = tenant.products['TG-00']!.id
    await createMovement(boss, move(p0, 'PURCHASE', 5, { depotId: a.id }), opts)
    const t = await transfer(boss, p0, a.id, b.id, 5)

    // Geri alma iki deponun KEY SHARE kilidini alıp ürün kilidinde bekliyor;
    // arşiv o sırada A'nın FOR UPDATE kilidini istiyor ve geri almayı bekliyor.
    let reversal: Promise<PromiseSettledResult<unknown>[]> | undefined
    let archive: Promise<PromiseSettledResult<unknown>[]> | undefined
    await admin.client.begin(async (tx) => {
      await tx`SELECT 1 FROM current_stock WHERE product_id = ${p0} FOR UPDATE`
      reversal = Promise.allSettled([reverseMovement(boss, undo(t.out), opts)])
      await waitFor(async () => (await waiting('current_stock')) >= 1, 'geri alma stok satırında bekliyor')
      archive = Promise.allSettled([archiveDepot(boss, a.id, opts)])
      await waitFor(async () => (await waiting('depots')) >= 1, 'arşiv depo satırında bekliyor')
    })

    // Geri alma yazdı; arşiv kilidi ondan SONRA aldı ve A'da stok gördü.
    expect(codesOf(await reversal!)).toEqual(['OK'])
    expect(codesOf(await archive!)).toEqual(['DEPOT_HAS_STOCK'])
    expect(await bucketQty(p0, a.id)).toBe(5)
    expect(await bucketQty(p0, b.id)).toBe(0)
    expect(await checkStockInvariant(tenant.tenantId, opts)).toEqual([])
  })

  it('arşiv kilidi tutarken gelen geri alma bekliyor ve arşivi görüp reddediliyor', async () => {
    const { boss, tenant, a, b } = await ownTenant('arsiv-once')
    const p0 = tenant.products['TG-00']!.id
    await createMovement(boss, move(p0, 'PURCHASE', 5, { depotId: a.id }), opts)
    const t = await transfer(boss, p0, a.id, b.id, 5)

    // Arşivin yaptığının aynısı: depo satırı FOR UPDATE, sonra işaret. Geri alma
    // arşivli olmayan satırı kilitsiz okudu, kilidi bekledi ve güncel hali gördü.
    let reversal: Promise<PromiseSettledResult<unknown>[]> | undefined
    await admin.client.begin(async (tx) => {
      await tx`SELECT 1 FROM depots WHERE id = ${a.id} FOR UPDATE`
      reversal = Promise.allSettled([reverseMovement(boss, undo(t.out), opts)])
      await waitFor(async () => (await waiting('depots')) >= 1, 'geri alma depo satırında bekliyor')
      await tx`UPDATE depots SET archived_at = now() WHERE id = ${a.id}`
    })

    expect(codesOf(await reversal!)).toEqual(['DEPOT_ARCHIVED'])
    expect(await reversalsOf(t)).toHaveLength(0)
    expect(await bucketQty(p0, a.id)).toBe(0)
    expect(await bucketQty(p0, b.id)).toBe(5)
  })
})

describe('idempotency ve eşzamanlılık', () => {
  it('aynı anahtarla tekrar önceki sonucu dönüyor; diğer bacaktan aynı anahtar da aynı işlem', async () => {
    const { boss, productId, a, b } = await depotTenant()
    await createMovement(boss, move(productId, 'PURCHASE', 10, { depotId: a.id }), opts)
    const t = await transfer(boss, productId, a.id, b.id, 4)
    const request = undo(t.out)

    const first = await reverseMovement(boss, request, opts)
    const second = await reverseMovement(boss, request, opts)
    const viaOtherLeg = await reverseMovement(boss, { ...request, movementId: t.in }, opts)

    expect(second).toMatchObject({ ...first, duplicate: true })
    expect(viaOtherLeg).toMatchObject({
      movementId: first.pairMovementId,
      pairMovementId: first.movementId,
      reversesId: t.in,
      duplicate: true,
    })
    expect(await reversalsOf(t)).toHaveLength(2)
    expect(await bucketQty(productId, a.id)).toBe(10)
  })

  it('aynı anahtar başka transfer, başka neden ya da başka türde kayıt için "başarılı" dönmüyor', async () => {
    const { boss, productId, a, b } = await depotTenant()
    const purchase = await createMovement(boss, move(productId, 'PURCHASE', 20, { depotId: a.id }), opts)
    const first = await transfer(boss, productId, a.id, b.id, 4)
    const second = await transfer(boss, productId, a.id, b.id, 3)
    const request = undo(first.out)
    await reverseMovement(boss, request, opts)

    // Başka transfer, başka neden, tekil bir hareket: üçü de aynı anahtarla.
    expect(await codeOf(reverseMovement(boss, { ...request, movementId: second.out }, opts))).toBe('VALIDATION_FAILED')
    expect(await codeOf(reverseMovement(boss, { ...request, note: 'Başka bir neden' }, opts))).toBe('VALIDATION_FAILED')
    expect(await codeOf(reverseMovement(boss, { ...request, movementId: purchase.movementId }, opts))).toBe(
      'VALIDATION_FAILED',
    )
    // Tekil bir geri almanın anahtarı da bir transferi geri almak için kullanılamıyor.
    const sale = await createMovement(boss, move(productId, 'SALE', 1, { depotId: a.id }), opts)
    const single = undo(sale.movementId)
    await reverseMovement(boss, single, opts)
    expect(await codeOf(reverseMovement(boss, { ...single, movementId: second.in }, opts))).toBe('VALIDATION_FAILED')

    expect(await reversalsOf(second)).toHaveLength(0)
    expect(await bucketQty(productId, b.id)).toBe(3)
    expect(await bucketQty(productId, a.id)).toBe(17)
  })

  it('aynı transferin iki bacağından eşzamanlı iki geri alma: yalnız biri yazıyor', async () => {
    const { boss, tenant, productId, a, b } = await depotTenant()
    await createMovement(boss, move(productId, 'PURCHASE', 10, { depotId: a.id }), opts)
    const t = await transfer(boss, productId, a.id, b.id, 4)

    const results = await releaseTogether(productId, [
      () => reverseMovement(boss, undo(t.out), opts),
      () => reverseMovement(boss, undo(t.in), opts),
    ])

    expect(codesOf(results)).toEqual(['MOVEMENT_ALREADY_REVERSED', 'OK'])
    expect(await reversalsOf(t)).toHaveLength(2)
    expect(await bucketQty(productId, a.id)).toBe(10)
    expect(await bucketQty(productId, b.id)).toBe(0)
    expect(await checkStockInvariant(tenant.tenantId, opts)).toEqual([])
  })

  it('aynı anahtarla iki eşzamanlı istek: ikisi de başarılı, tek çift', async () => {
    const { boss, productId, a, b } = await depotTenant()
    await createMovement(boss, move(productId, 'PURCHASE', 10, { depotId: a.id }), opts)
    const t = await transfer(boss, productId, a.id, b.id, 4)
    const request = undo(t.out)

    // Belirsiz sonuçtan sonraki "Tekrar dene" de bu: aynı anahtar, yeni hareket yok.
    const results = await releaseTogether(productId, [
      () => reverseMovement(boss, request, opts),
      () => reverseMovement(boss, request, opts),
    ])

    expect(codesOf(results)).toEqual(['OK', 'OK'])
    const values = results.map((r) => (r.status === 'fulfilled' ? r.value : null))
    expect(values.map((v) => v!.duplicate).sort()).toEqual([false, true])
    expect(new Set(values.map((v) => v!.movementId)).size).toBe(1)
    expect(await reversalsOf(t)).toHaveLength(2)
  })

  it('geri alma ile ters yönlü yeni transfer yarışıyor: kilitlenme yok, hedef eksiye düşmüyor', async () => {
    const { boss, tenant, productId, a, b } = await depotTenant()
    await createMovement(boss, move(productId, 'PURCHASE', 10, { depotId: a.id }), opts)
    const t = await transfer(boss, productId, a.id, b.id, 4)

    // İkisi de B'deki 4'ü istiyor; depo kilitlerini ters sırada alan iki
    // transaction çapraz beklemeye düşseydi biri deadlock ile dönerdi.
    const results = await releaseTogether<unknown>(productId, [
      () => reverseMovement(boss, undo(t.out), opts),
      () =>
        transferStock(
          boss,
          { idempotencyKey: randomUUID(), productId, fromDepotId: b.id, toDepotId: a.id, qty: 4, clientCreatedAt: now() },
          opts,
        ),
    ])

    const codes = codesOf(results)
    expect(codes.filter((c) => c === 'OK')).toHaveLength(1)
    expect(['INSUFFICIENT_STOCK', 'REVERSAL_INSUFFICIENT_STOCK']).toContain(codes.find((c) => c !== 'OK'))
    expect(await bucketQty(productId, a.id)).toBe(10)
    expect(await bucketQty(productId, b.id)).toBe(0)
    expect(await getStockQty(boss, productId, opts)).toBe(10)
    expect(await checkStockInvariant(tenant.tenantId, opts)).toEqual([])
  })
})

describe('yeniden onay', () => {
  it('önizlemeden sonra kaynak ya da hedef miktarı değiştiyse hareket yazılmıyor', async () => {
    const { boss, productId, a, b } = await depotTenant()
    await createMovement(boss, move(productId, 'PURCHASE', 10, { depotId: a.id }), opts)
    const t = await transfer(boss, productId, a.id, b.id, 4)
    const preview = await getReversalPreview(boss, t.out, opts)
    const shown = (p: typeof preview) => ({
      expectedQty: p.totalBefore,
      expectedFromQty: p.transfer!.fromBefore,
      expectedToQty: p.transfer!.toBefore,
    })

    // KAYNAK değişti: A'ya mal geldi. Toplam da değişti.
    await createMovement(boss, move(productId, 'PURCHASE', 2, { depotId: a.id }), opts)
    const staleSource = await errorOf(reverseMovement(boss, undo(t.out, shown(preview)), opts))
    expect(staleSource?.code).toBe('REVERSAL_CONFIRM_REQUIRED')
    expect(staleSource?.details).toMatchObject({ reason: 'STOCK', actual: 12, actualFrom: 8, actualTo: 4 })

    // HEDEF ve KAYNAK değişti, TOPLAM AYNI: B'den A'ya 1 taşındı. Yalnız toplam
    // karşılaştırılsaydı bu fark görünmezdi.
    const second = await getReversalPreview(boss, t.out, opts)
    await transfer(boss, productId, b.id, a.id, 1)
    const staleBuckets = await errorOf(reverseMovement(boss, undo(t.out, shown(second)), opts))
    expect(staleBuckets?.code).toBe('REVERSAL_CONFIRM_REQUIRED')
    expect(staleBuckets?.details).toMatchObject({ reason: 'STOCK', actual: 12, actualFrom: 9, actualTo: 3 })
    // Yalnız hedef miktarı eski: yine reddediliyor.
    expect(
      await codeOf(reverseMovement(boss, undo(t.out, { expectedQty: 12, expectedFromQty: 9, expectedToQty: 4 }), opts)),
    ).toBe('REVERSAL_CONFIRM_REQUIRED')
    expect(await reversalsOf(t)).toHaveLength(0)

    // Güncel sayılarla: hedefte 3 var, 4 gerekiyor. Onay geçti, yeterlilik kuralı ayrı.
    expect(
      await codeOf(reverseMovement(boss, undo(t.out, { expectedQty: 12, expectedFromQty: 9, expectedToQty: 3 }), opts)),
    ).toBe('REVERSAL_INSUFFICIENT_STOCK')
    await transfer(boss, productId, a.id, b.id, 1)
    await reverseMovement(boss, undo(t.out, shown(await getReversalPreview(boss, t.out, opts))), opts)
    expect(await bucketQty(productId, a.id)).toBe(12)
    expect(await bucketQty(productId, b.id)).toBe(0)
  })
})

describe('transferden sonraki sayım (K4)', () => {
  it('iki kovadan birinde sonradan sayım yapıldıysa açık onay olmadan geri alınmıyor', async () => {
    const { boss, productId, a, b } = await depotTenant()
    await createMovement(boss, move(productId, 'PURCHASE', 30, { depotId: a.id }), opts)
    // Transferden ÖNCEKİ sayım uyarı üretmiyor.
    await createMovement(boss, count(productId, 30, 28, a.id), inv)
    const t = await transfer(boss, productId, a.id, b.id, 10)
    expect((await getReversalPreview(boss, t.out, opts)).laterCount).toBe(false)

    // HEDEF kovada sayım: B 10 → 12.
    await createMovement(boss, count(productId, 10, 12, b.id), inv)
    for (const leg of [t.out, t.in]) expect((await getReversalPreview(boss, leg, opts)).laterCount).toBe(true)

    const err = await errorOf(reverseMovement(boss, undo(t.out), opts))
    expect(err?.code).toBe('REVERSAL_CONFIRM_REQUIRED')
    expect(err?.details).toMatchObject({ reason: 'LATER_COUNT', kind: 'TRANSFER' })
    expect(errorText(err!.code, err!.details)).toContain('Bu transferden sonra')
    expect(await codeOf(reverseMovement(boss, undo(t.in, { acknowledgeLaterCount: false }), opts))).toBe(
      'REVERSAL_CONFIRM_REQUIRED',
    )
    expect(await reversalsOf(t)).toHaveLength(0)

    // Engel değil: açık onayla geri alınıyor.
    await reverseMovement(boss, undo(t.out, ack(await getReversalPreview(boss, t.out, opts))), opts)
    expect(await bucketQty(productId, a.id)).toBe(28)
    expect(await bucketQty(productId, b.id)).toBe(2)
  })

  it('kaynak kovadaki sayım da uyarı üretiyor; sayım geri alınınca uyarı kalkıyor', async () => {
    const { boss, productId, a, b } = await depotTenant()
    await createMovement(boss, move(productId, 'PURCHASE', 30, { depotId: a.id }), opts)
    const t = await transfer(boss, productId, a.id, b.id, 10)
    const counted = await createMovement(boss, count(productId, 20, 19, a.id), inv)
    expect((await getReversalPreview(boss, t.in, opts)).laterCount).toBe(true)
    expect(await codeOf(reverseMovement(boss, undo(t.in), opts))).toBe('REVERSAL_CONFIRM_REQUIRED')

    await reverseMovement(boss, undo(counted.movementId, { note: 'Sayım yanlış' }), opts)
    expect((await getReversalPreview(boss, t.in, opts)).laterCount).toBe(false)
    await reverseMovement(boss, undo(t.in), opts)
    expect(await bucketQty(productId, a.id)).toBe(30)
  })

  it('depoya atamada hedef deponun sayımı uyarı üretiyor', async () => {
    // Depolu işletmede atanmamış kova sayılamıyor (sayım depo istiyor) ve
    // atanmamış stoğu kalan üründe sayım kapalı; atamada uyarı üretebilecek tek
    // durum, stoğun TAMAMI atandıktan sonra hedef depoda yapılan sayım.
    const { boss, productId, a } = await assignmentTenant()
    const t = await transfer(boss, productId, null, a.id, 20)
    await createMovement(boss, count(productId, 20, 21, a.id), inv)
    expect((await getReversalPreview(boss, t.out, opts)).laterCount).toBe(true)
    const err = await errorOf(reverseMovement(boss, undo(t.out), opts))
    expect(err?.details).toMatchObject({ reason: 'LATER_COUNT', kind: 'TRANSFER' })
    await reverseMovement(boss, undo(t.out, ack(await getReversalPreview(boss, t.out, opts))), opts)
    expect(await bucketQty(productId, null)).toBe(20)
    expect(await bucketQty(productId, a.id)).toBe(1)
  })

  it('önizlemeden sonra yeni sayım yapıldıysa yeniden onay isteniyor', async () => {
    const { boss, productId, a, b } = await depotTenant()
    await createMovement(boss, move(productId, 'PURCHASE', 30, { depotId: a.id }), opts)
    const t = await transfer(boss, productId, a.id, b.id, 10)
    const preview = await getReversalPreview(boss, t.out, opts)
    expect(preview.laterCount).toBe(false)

    await createMovement(boss, count(productId, 10, 15, b.id), inv)

    // Pencere uyarı göstermedi; istemci "uyarı yok" diye gönderiyor.
    const stale = await errorOf(
      reverseMovement(
        boss,
        undo(t.out, {
          expectedQty: preview.totalBefore,
          expectedFromQty: preview.transfer!.fromBefore,
          expectedToQty: preview.transfer!.toBefore,
          acknowledgeLaterCount: preview.laterCount,
        }),
        opts,
      ),
    )
    expect(stale?.code).toBe('REVERSAL_CONFIRM_REQUIRED')
    expect(stale?.details.reason).toBe('STOCK')
    // Güncel sayılar gönderilse de uyarı onaylanmadan yazılmıyor (sunucu kendi hesaplıyor).
    const fresh = await getReversalPreview(boss, t.out, opts)
    expect(fresh.laterCount).toBe(true)
    const unacknowledged = await errorOf(
      reverseMovement(boss, undo(t.out, { expectedQty: 35, expectedFromQty: 20, expectedToQty: 15 }), opts),
    )
    expect(unacknowledged?.details.reason).toBe('LATER_COUNT')
    expect(await reversalsOf(t)).toHaveLength(0)
  })

  // Kullanıcı BİR sayımı görüp onayladı. Pencere açıkken yapılan ikinci sayımı
  // görmedi. Miktarlar başka bir hareketle eski değerine döndüğü için gösterilen
  // sayılar tutuyor: yalnız miktar karşılaştırması bu durumu yakalayamaz.
  for (const bucket of ['hedef', 'kaynak'] as const) {
    it(`onaylanan sayımdan sonra ${bucket} kovada yeni sayım: miktarlar aynı kalsa da yeniden onay isteniyor`, async () => {
      const { boss, productId, a, b } = await depotTenant()
      await createMovement(boss, move(productId, 'PURCHASE', 30, { depotId: a.id }), opts)
      const t = await transfer(boss, productId, a.id, b.id, 10) // A 20, B 10
      const depot = bucket === 'hedef' ? b : a
      const start = bucket === 'hedef' ? 10 : 20

      const first = await createMovement(boss, count(productId, start, start + 2, depot.id), inv)
      const seen = await getReversalPreview(boss, t.out, opts)
      const marker = bucket === 'hedef' ? 'toCountId' : 'fromCountId'
      const other = bucket === 'hedef' ? 'fromCountId' : 'toCountId'
      expect(seen.transfer![marker]).toBe(first.movementId)
      expect(seen.transfer![other]).toBeNull()

      // İkinci sayım +2, ardından 2 adet satış: kova yine `start + 2`.
      const second = await createMovement(boss, count(productId, start + 2, start + 4, depot.id), inv)
      await createMovement(boss, move(productId, 'SALE', 2, { depotId: depot.id }), opts)
      expect(await bucketQty(productId, depot.id)).toBe(start + 2)

      const shown = {
        expectedQty: seen.totalBefore,
        expectedFromQty: seen.transfer!.fromBefore,
        expectedToQty: seen.transfer!.toBefore,
      }
      const stale = await errorOf(reverseMovement(boss, undo(t.out, { ...shown, ...ack(seen) }), opts))
      expect(stale?.code).toBe('REVERSAL_CONFIRM_REQUIRED')
      expect(stale?.details).toMatchObject({ reason: 'LATER_COUNT', kind: 'TRANSFER' })
      expect(await reversalsOf(t)).toHaveLength(0)

      // Güncel önizleme yeni sayımı gösteriyor; onu onaylayan istek yazılıyor.
      const fresh = await getReversalPreview(boss, t.in, opts)
      expect(fresh.transfer![marker]).toBe(second.movementId)
      expect(fresh.transfer).toMatchObject({ fromBefore: shown.expectedFromQty, toBefore: shown.expectedToQty })
      await reverseMovement(boss, undo(t.out, { ...shown, ...ack(fresh) }), opts)
      expect(await reversalsOf(t)).toHaveLength(2)
    })
  }

  it('eksik, uydurma ya da yarım işaretçi onayı geçirmiyor', async () => {
    const { boss, productId, a, b } = await depotTenant()
    await createMovement(boss, move(productId, 'PURCHASE', 30, { depotId: a.id }), opts)
    const t = await transfer(boss, productId, a.id, b.id, 10)
    await createMovement(boss, count(productId, 20, 19, a.id), inv)
    await createMovement(boss, count(productId, 10, 11, b.id), inv)
    const seen = await getReversalPreview(boss, t.out, opts)
    expect(seen.transfer!.fromCountId).not.toBeNull()
    expect(seen.transfer!.toCountId).not.toBeNull()

    const attempts: Record<string, unknown>[] = [
      // Kutu işaretli ama hangi sayımın onaylandığı yok.
      { acknowledgeLaterCount: true },
      { acknowledgeLaterCount: true, acknowledgedFromCountId: null, acknowledgedToCountId: null },
      // Var olmayan sayım.
      { acknowledgeLaterCount: true, acknowledgedFromCountId: randomUUID(), acknowledgedToCountId: randomUUID() },
      // İki kovadan yalnız biri onaylandı.
      { acknowledgeLaterCount: true, acknowledgedFromCountId: seen.transfer!.fromCountId },
      { acknowledgeLaterCount: true, acknowledgedToCountId: seen.transfer!.toCountId },
      // Kimlikler yer değiştirmiş.
      {
        acknowledgeLaterCount: true,
        acknowledgedFromCountId: seen.transfer!.toCountId,
        acknowledgedToCountId: seen.transfer!.fromCountId,
      },
      // Doğru kimlikler, kutu işaretsiz.
      { ...ack(seen), acknowledgeLaterCount: false },
    ]
    for (const attempt of attempts) {
      const err = await errorOf(reverseMovement(boss, undo(t.out, attempt), opts))
      expect(err?.code, JSON.stringify(attempt)).toBe('REVERSAL_CONFIRM_REQUIRED')
      expect(err?.details.reason).toBe('LATER_COUNT')
    }
    expect(await reversalsOf(t)).toHaveLength(0)
    expect(await codeOf(reverseMovement(boss, undo(t.out, { acknowledgedFromCountId: 'sayim' }), opts))).toBe(
      'VALIDATION_FAILED',
    )

    await reverseMovement(boss, undo(t.out, ack(seen)), opts)
    expect(await reversalsOf(t)).toHaveLength(2)
  })

  it('başarıyla biten işlemin aynı anahtarla tekrarı, sonradan sayım yapılsa da önceki sonucu dönüyor', async () => {
    const { boss, productId, a, b } = await depotTenant()
    await createMovement(boss, move(productId, 'PURCHASE', 30, { depotId: a.id }), opts)
    const t = await transfer(boss, productId, a.id, b.id, 10)
    await createMovement(boss, count(productId, 10, 12, b.id), inv)
    const request = undo(t.out, ack(await getReversalPreview(boss, t.out, opts)))
    const first = await reverseMovement(boss, request, opts)

    // Cevap kaybolduktan sonra depo yeniden sayıldı; tekrar yeni onay İSTEMEZ:
    // hareket zaten yazıldı, soru "yazılsın mı" değil "yazıldı mı".
    await createMovement(boss, count(productId, 2, 3, b.id), inv)
    const again = await reverseMovement(boss, request, opts)
    expect(again).toMatchObject({ movementId: first.movementId, duplicate: true })
    expect(await reversalsOf(t)).toHaveLength(2)
  })
})

describe('veritabanı korumaları (kapı atlansa bile)', () => {
  type Row = Partial<typeof stockMovements.$inferInsert>

  /** Kapıyı atlayıp uygulama rolüyle, TEK transaction'da ham ters satırlar yazar. */
  async function rawReversals(scene: Scene, rows: Row[]) {
    return withTenant(
      scene.tenant.tenantId,
      async (tx) => {
        for (const row of rows) {
          await tx.insert(stockMovements).values({
            tenantId: scene.tenant.tenantId,
            userId: scene.tenant.adminUserId,
            productId: scene.productId,
            delta: '0',
            reason: 'REVERSAL_IN',
            note: 'Ham satır',
            idempotencyKey: randomUUID(),
            ...row,
          })
        }
      },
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
  const backIn = (t: Transfer, depotId: string | null, qty: string): Row => ({
    reversesId: t.out,
    depotId,
    delta: qty,
    reason: 'REVERSAL_IN',
  })
  const backOut = (t: Transfer, depotId: string, qty: string): Row => ({
    reversesId: t.in,
    depotId,
    delta: `-${qty}`,
    reason: 'REVERSAL_OUT',
  })

  it('tek bacağı geri alan transaction COMMIT edemiyor; yazdığı satır da geri alınıyor', async () => {
    const scene = await depotTenant()
    const { boss, productId, a, b } = scene
    await createMovement(boss, move(productId, 'PURCHASE', 10, { depotId: a.id }), opts)
    const t = await transfer(boss, productId, a.id, b.id, 4)

    // Satır kurallara uyuyor (aynı kova, tam ters miktar): satır eklenirken
    // geçiyor, COMMIT anında çift eksik olduğu için reddediliyor.
    expect(await rejects(rawReversals(scene, [backOut(t, b.id, '4')]))).toBe('movements_transfer_reversal_pair')
    expect(await rejects(rawReversals(scene, [backIn(t, a.id, '4')]))).toBe('movements_transfer_reversal_pair')
    expect(await reversalsOf(t)).toHaveLength(0)
    expect(await bucketQty(productId, a.id)).toBe(6)
    expect(await bucketQty(productId, b.id)).toBe(4)
    expect(await getStockQty(boss, productId, opts)).toBe(10)
  })

  it('ikinci bacak yazılamazsa birincisi de geri alınıyor', async () => {
    const scene = await depotTenant()
    const { boss, productId, a, b } = scene
    await createMovement(boss, move(productId, 'PURCHASE', 10, { depotId: a.id }), opts)
    const t = await transfer(boss, productId, a.id, b.id, 4)

    // Birinci satır doğru; ikincisi kısmi miktar, yanlış depo ya da yanlış bacak.
    expect(await rejects(rawReversals(scene, [backIn(t, a.id, '4'), backOut(t, b.id, '3')]))).toBe('movements_reversal_guard')
    expect(await rejects(rawReversals(scene, [backIn(t, a.id, '4'), backOut(t, a.id, '4')]))).toBe('movements_reversal_guard')
    expect(await rejects(rawReversals(scene, [backIn(t, a.id, '4'), backIn(t, a.id, '4')]))).toBe('movements_reverses_uq')
    expect(await reversalsOf(t)).toHaveLength(0)
    expect(await bucketQty(productId, a.id)).toBe(6)
    expect(await getStockQty(boss, productId, opts)).toBe(10)

    // İki bacak kurallara uygun ve birlikte: veritabanı kabul ediyor.
    expect(await rejects(rawReversals(scene, [backIn(t, a.id, '4'), backOut(t, b.id, '4')]))).toBe('OK')
    expect(await reversalsOf(t)).toHaveLength(2)
    // İkinci kez: tekil indeks.
    expect(await rejects(rawReversals(scene, [backIn(t, a.id, '4'), backOut(t, b.id, '4')]))).toBe('movements_reverses_uq')
    expect(await bucketQty(productId, a.id)).toBe(10)
  })

  it('farklı transferlerin birer bacağı birlikte geri alınamıyor', async () => {
    const scene = await depotTenant()
    const { boss, productId, a, b } = scene
    await createMovement(boss, move(productId, 'PURCHASE', 10, { depotId: a.id }), opts)
    const first = await transfer(boss, productId, a.id, b.id, 4)
    const second = await transfer(boss, productId, a.id, b.id, 4)

    // Miktarlar eşit, toplam değişmiyor; yine de iki AYRI transferin yarısı.
    expect(await rejects(rawReversals(scene, [backIn(first, a.id, '4'), backOut(second, b.id, '4')]))).toBe(
      'movements_transfer_reversal_pair',
    )
    expect(await reversalsOf(first)).toHaveLength(0)
    expect(await reversalsOf(second)).toHaveLength(0)
    expect(await bucketQty(productId, b.id)).toBe(8)
  })

  it('iki uyumlu bacağı olmayan transfer geri alınamıyor (kapıda ve veritabanında)', async () => {
    const scene = await depotTenant()
    const { boss, tenant, productId, a } = scene
    await createMovement(boss, move(productId, 'PURCHASE', 10, { depotId: a.id }), opts)
    // Bozuk veri: tek bacaklı transfer. Kapı bunu yazamaz; yalnız sahip rolü.
    const transferId = randomUUID()
    const [lone] = await admin.client<{ id: string }[]>`
      INSERT INTO stock_movements (tenant_id, product_id, user_id, delta, reason, depot_id, transfer_id, idempotency_key)
      VALUES (${tenant.tenantId}, ${productId}, ${tenant.adminUserId}, -3, 'TRANSFER_OUT', ${a.id}, ${transferId}, ${randomUUID()})
      RETURNING id`
    const broken: Transfer = { key: transferId, out: lone!.id, in: lone!.id }

    const err = await errorOf(reverseMovement(boss, undo(lone!.id), opts))
    expect(err?.code).toBe('MOVEMENT_NOT_REVERSIBLE')
    expect(err?.details.reason).toBe('TRANSFER_PAIR')
    expect(await codeOf(getReversalPreview(boss, lone!.id, opts))).toBe('MOVEMENT_NOT_REVERSIBLE')
    expect(await rejects(rawReversals(scene, [backIn(broken, a.id, '3')]))).toBe('movements_transfer_reversal_pair')
    expect(await bucketQty(productId, a.id)).toBe(7)
  })

  it('başka işletmenin transfer bacağına ters satır bağlanamıyor', async () => {
    const scene = await depotTenant()
    const other = await otherTenant()
    await createMovement(other.boss, move(other.productId, 'PURCHASE', 10, { depotId: other.a.id }), opts)
    const foreign = await transfer(other.boss, other.productId, other.a.id, other.b.id, 4)

    expect(
      await rejects(rawReversals(scene, [backIn(foreign, scene.a.id, '4'), backOut(foreign, scene.b.id, '4')])),
    ).toBe('movements_reversal_guard')
    // RLS'SİZ ROL (sahip, seed): yabancı satırı görebiliyor; onu durduran yalnız
    // tetikleyicideki AÇIK kiracı koşulu. Ürün, depo ve miktar özgün bacakla
    // aynı; tek fark satırın başka bir kiracıya yazılması.
    const asOwner = admin.client.begin(async (tx) => {
      await tx`
        INSERT INTO stock_movements (tenant_id, product_id, user_id, delta, reason, depot_id, reverses_id, note, idempotency_key)
        VALUES (${scene.tenant.tenantId}, ${other.productId}, ${scene.tenant.adminUserId}, 4, 'REVERSAL_IN',
                ${other.a.id}, ${foreign.out}, 'Ham satır', ${randomUUID()})`
    })
    expect(await rejects(asOwner)).toBe('movements_reversal_guard')

    expect(await reversalsOf(foreign)).toHaveLength(0)
    expect(await bucketQty(other.productId, other.b.id)).toBe(4)
  })
})

describe('hareket listesi, raporlar ve Excel', () => {
  async function dayKey(): Promise<string> {
    const [row] = await app.client<{ d: string }[]>`SELECT now()::date::text AS d`
    return row!.d
  }

  async function sheetOf(buffer: Uint8Array) {
    const workbook = new ExcelJS.Workbook()
    // Cast: exceljs'in çektiği eski @types/node ile Buffer tipi uyuşmuyor (bkz. exports.test.ts).
    await workbook.xlsx.load(Buffer.from(buffer) as unknown as Parameters<typeof workbook.xlsx.load>[0])
    return workbook.worksheets[0]!
  }

  it('geri alınan transfer giriş/çıkış göstergelerini değiştirmiyor; dört satır durumuyla listede ve dökümde', async () => {
    const { boss, tenant, a, b } = await ownTenant('rapor')
    const productId = tenant.products['TG-00']!.id
    await createMovement(boss, move(productId, 'PURCHASE', 100, { depotId: a.id }), opts)
    // Liste fiyatı 20; 15'ten satış: 10 adet × 5 = 50 TL kasa açığı.
    await createMovement(
      boss,
      move(productId, 'SALE', 10, { depotId: a.id, unitPrice: 15, priceOverrideReason: 'TANIDIK' }),
      opts,
    )
    const t = await transfer(boss, productId, a.id, b.id, 30)
    const day = await dayKey()

    const expectedToday = { inCount: 1, inQty: 100, outCount: 1, outQty: 10 }
    expect((await dashboardSummary(boss, new Date(0), opts)).today).toEqual(expectedToday)
    const before = await dailySummary(tenant.tenantId, day, opts)
    expect(before).toMatchObject({ movementCount: 2, inQty: 100, outQty: 10, gapCount: 1, gapTotal: 50 })

    const reversal = await reverseMovement(boss, undo(t.in), opts)

    // PANO, 14 GÜNLÜK FAALİYET, GÜN SONU: transfer de geri alması da giriş ya da
    // çıkış değil. Süzgeçlerden biri eksik olsaydı ters satırlar +30 / −30 sayılırdı.
    const dashboard = await dashboardSummary(boss, new Date(0), opts)
    expect(dashboard.today).toEqual(expectedToday)
    expect(dashboard.activity.find((x) => x.day === day)).toMatchObject({ inQty: 100, outQty: 10 })
    const summary = await dailySummary(tenant.tenantId, day, opts)
    // KASA AÇIĞI: var olan açık ne sayıca ne tutarca değişiyor; ters satırlar
    // fiyat taşımıyor, sapmalı satışın kendisi de geri alınmadı.
    expect(summary).toMatchObject({ movementCount: 2, inQty: 100, outQty: 10, gapCount: 1, gapTotal: 50 })
    expect(summary.topGapUser?.total).toBe(before.topGapUser?.total)
    expect(summary.rows.map((r) => `${r.reason}:${r.reversalState}`).sort()).toEqual(
      [
        'PURCHASE:null',
        'SALE:null',
        'TRANSFER_OUT:REVERSED',
        'TRANSFER_IN:REVERSED',
        'REVERSAL_IN:REVERSAL',
        'REVERSAL_OUT:REVERSAL',
      ].sort(),
    )

    // HAREKET LİSTESİ: özgün iki bacak "geri alındı", iki ters satır kendi bacağını gösteriyor.
    const rows = await listMovements(boss, { productId }, opts)
    expect(rows).toHaveLength(6)
    const byId = (id: string) => rows.find((r) => r.id === id)!
    for (const leg of [t.out, t.in]) {
      expect(byId(leg).reversedBy).toMatchObject({ userName: 'Test Yönetici', note: 'Yanlış depoya taşındı' })
      expect(byId(leg).reverses).toBeNull()
    }
    expect(byId(reversal.movementId).reverses).toMatchObject({ id: t.in, reason: 'TRANSFER_IN' })
    expect(byId(reversal.pairMovementId!).reverses).toMatchObject({ id: t.out, reason: 'TRANSFER_OUT' })
    expect(byId(reversal.movementId).reversedBy).toBeNull()

    // EXCEL: altı satır; durum ve bağlı hareket tarihi dört satırda dolu.
    const res = await exportMovements(boss, { productId }, opts)
    if (res.mode !== 'inline') throw new Error(`beklenen inline, gelen ${res.mode}`)
    const sheet = await sheetOf(res.buffer)
    const headers = (sheet.getRow(1).values as unknown[]).map((v) => String(v ?? ''))
    const col = (name: string) => {
      const i = headers.indexOf(name)
      expect(i, `"${name}" sütunu yok`).toBeGreaterThan(0)
      return i
    }
    expect(sheet.rowCount).toBe(7)
    const lines = [2, 3, 4, 5, 6, 7].map((n) => {
      const cell = (name: string) => sheet.getRow(n).getCell(col(name)).value
      return `${cell('İşlem')}|${cell('Miktar')}|${cell('Durum') ?? '-'}|${cell('Bağlı Hareket Tarihi') ? 'bağlı' : '-'}`
    })
    expect(lines.sort()).toEqual(
      [
        'Satın alma|100|-|-',
        'Satış|-10|-|-',
        'Depo transferi (çıkış)|-30|Geri alındı|bağlı',
        'Depo transferi (giriş)|30|Geri alındı|bağlı',
        'Geri alma (giriş)|30|Geri alma|bağlı',
        'Geri alma (çıkış)|-30|Geri alma|bağlı',
      ].sort(),
    )

    expect(await getStockQty(boss, productId, opts)).toBe(90)
    expect(await bucketQty(productId, a.id)).toBe(90)
    expect(await bucketQty(productId, b.id)).toBe(0)
    expect(await checkStockInvariant(tenant.tenantId, opts)).toEqual([])
  })
})
