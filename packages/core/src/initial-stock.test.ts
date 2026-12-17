import { randomUUID } from 'node:crypto'
import { type TestTenant, seedTestTenant, testAdminDb, testAppDb } from '@stok/db/testing'
import { AppError } from '@stok/shared'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import type { Actor } from './authz'
import { checkStockInvariant, createMovement } from './movements'
import { createProduct, updateProduct } from './products'
import { dashboardSummary } from './stock'
import { TEST_DB_NAME } from './test/db-name'

/**
 * ============================================================================
 * T259 — YENİ ÜRÜN FORMUNDA BAŞLANGIÇ STOĞU
 *
 * Ürün ve başlangıç stoğu tek transaction'da: stok reddedilirse ürün de yok.
 * Ayrı yazılsaydı kullanıcı stoksuz bir ürünle kalır ve aynı stok koduyla
 * yeniden deneyemezdi (SKU tekil). Fiyatsız OPENING yalnız bu yolda (PRC-05);
 * hareket ekranının OPENING'inde fiyat hâlâ zorunlu.
 * ============================================================================
 */

const app = testAppDb(TEST_DB_NAME)
const admin = testAdminDb(TEST_DB_NAME)
const opts = { db: app.db }

let plain: TestTenant
let single: TestTenant
let multi: TestTenant
let other: TestTenant
let plainBoss: Actor
let singleBoss: Actor
let multiBoss: Actor
let singleDepot: string
let multiDepot: string
let otherDepot: string

async function addDepot(tenantId: string, name: string): Promise<string> {
  const [row] = await admin.client<{ id: string }[]>`
    INSERT INTO depots (tenant_id, name) VALUES (${tenantId}, ${name}) RETURNING id
  `
  return row!.id
}

const asBoss = (t: TestTenant): Actor => ({ tenantId: t.tenantId, userId: t.adminUserId, role: 'ADMIN' })

beforeAll(async () => {
  plain = await seedTestTenant(admin.db, 'ilk-stok-yok', [])
  single = await seedTestTenant(admin.db, 'ilk-stok-tek', [])
  multi = await seedTestTenant(admin.db, 'ilk-stok-cok', [])
  other = await seedTestTenant(admin.db, 'ilk-stok-diger', [])
  plainBoss = asBoss(plain)
  singleBoss = asBoss(single)
  multiBoss = asBoss(multi)
  singleDepot = await addDepot(single.tenantId, 'Merkez')
  multiDepot = await addDepot(multi.tenantId, 'Merkez')
  await addDepot(multi.tenantId, 'Şube')
  otherDepot = await addDepot(other.tenantId, 'Yabancı')
})

afterAll(async () => {
  await app.client.end()
  await admin.client.end()
})

let counter = 0
function draft(overrides: Record<string, unknown> = {}) {
  counter += 1
  return { sku: `T259-${counter}-${randomUUID().slice(0, 6)}`, name: `Başlangıç ${counter}`, barcodes: [], ...overrides }
}

async function movementsOf(productId: string) {
  return admin.client<{ reason: string; delta: string; unit_price: string | null; depot_id: string | null }[]>`
    SELECT reason, delta::text, unit_price::text, depot_id FROM stock_movements WHERE product_id = ${productId}
  `
}

async function productCount(tenantId: string, sku: string): Promise<number> {
  const [row] = await admin.client<{ n: string }[]>`
    SELECT count(*)::text AS n FROM products WHERE tenant_id = ${tenantId} AND sku = ${sku}
  `
  return Number(row!.n)
}

async function stockOf(productId: string): Promise<string | null> {
  const [row] = await admin.client<{ qty: string }[]>`SELECT qty::text FROM current_stock WHERE product_id = ${productId}`
  return row?.qty ?? null
}

async function rejection(promise: Promise<unknown>): Promise<AppError> {
  const err = await promise.then(
    () => undefined,
    (e: unknown) => e,
  )
  expect(err).toBeInstanceOf(AppError)
  return err as AppError
}

describe('başlangıç stoğu: boş, 0, pozitif', () => {
  it('boş: ürün stoksuz açılıyor, hareket yok', async () => {
    const p = await createProduct(plainBoss, draft(), opts)
    expect(await movementsOf(p.productId)).toHaveLength(0)
  })

  it('0: hareket yazılmıyor', async () => {
    const p = await createProduct(plainBoss, draft(), { ...opts, initialStock: { qty: 0 } })
    expect(await movementsOf(p.productId)).toHaveLength(0)
  })

  it('pozitif ve fiyatsız: fiyatsız OPENING, projeksiyon = defter (INV-1)', async () => {
    const p = await createProduct(plainBoss, draft(), { ...opts, initialStock: { qty: 7 } })
    expect(await movementsOf(p.productId)).toEqual([
      { reason: 'OPENING', delta: '7.000', unit_price: null, depot_id: null },
    ])
    expect(await stockOf(p.productId)).toBe('7.000')
    expect(await checkStockInvariant(plain.tenantId, opts)).toEqual([])
  })

  it('alış fiyatı varsa OPENING o fiyatla yazılıyor', async () => {
    const p = await createProduct(plainBoss, draft({ purchasePrice: 12.5 }), { ...opts, initialStock: { qty: 3 } })
    const [m] = await movementsOf(p.productId)
    expect(m?.unit_price).toBe('12.50')
  })
})

describe('atomiklik: stok reddedilirse ürün de yok', () => {
  it('adetli üründe kesirli miktar: INVALID_QUANTITY, ürün yazılmadı', async () => {
    const input = draft()
    const err = await rejection(createProduct(plainBoss, input, { ...opts, initialStock: { qty: 1.5 } }))
    expect(err.code).toBe('INVALID_QUANTITY')
    expect(await productCount(plain.tenantId, input.sku)).toBe(0)
  })

  it('eksi miktar: reddediliyor, ürün yazılmadı', async () => {
    const input = draft()
    await rejection(createProduct(plainBoss, input, { ...opts, initialStock: { qty: -2 } }))
    expect(await productCount(plain.tenantId, input.sku)).toBe(0)
  })
})

describe('depo kuralı', () => {
  it('tek depo: otomatik seçiliyor', async () => {
    const p = await createProduct(singleBoss, draft(), { ...opts, initialStock: { qty: 2 } })
    const [m] = await movementsOf(p.productId)
    expect(m?.depot_id).toBe(singleDepot)
  })

  it('çok depo, seçim yok: DEPOT_REQUIRED, ürün yazılmadı', async () => {
    const input = draft()
    const err = await rejection(createProduct(multiBoss, input, { ...opts, initialStock: { qty: 2 } }))
    expect(err.code).toBe('DEPOT_REQUIRED')
    expect(await productCount(multi.tenantId, input.sku)).toBe(0)
  })

  it('çok depo, seçili: seçilen depoya giriyor', async () => {
    const p = await createProduct(multiBoss, draft(), { ...opts, initialStock: { qty: 2, depotId: multiDepot } })
    const [m] = await movementsOf(p.productId)
    expect(m?.depot_id).toBe(multiDepot)
  })

  it('çok depo, stok yok: depo istenmiyor', async () => {
    const p = await createProduct(multiBoss, draft(), { ...opts, initialStock: { qty: 0 } })
    expect(await movementsOf(p.productId)).toHaveLength(0)
  })

  it('başka işletmenin deposu: NOT_FOUND, ürün yazılmadı (kiracı izolasyonu)', async () => {
    const input = draft()
    const err = await rejection(createProduct(multiBoss, input, { ...opts, initialStock: { qty: 2, depotId: otherDepot } }))
    expect(err.code).toBe('NOT_FOUND')
    expect(await productCount(multi.tenantId, input.sku)).toBe(0)
  })
})

describe('PRC-05: istisna yalnız bu yolda', () => {
  it('hareket ekranındaki fiyatsız OPENING hâlâ PRICE_REQUIRED', async () => {
    const p = await createProduct(plainBoss, draft(), opts)
    const err = await rejection(
      createMovement(
        plainBoss,
        {
          idempotencyKey: randomUUID(),
          productId: p.productId,
          qty: 1,
          reason: 'OPENING',
          clientCreatedAt: new Date().toISOString(),
        },
        opts,
      ),
    )
    expect(err.code).toBe('PRICE_REQUIRED')
  })
})

describe('eksik fiyat ve stok değeri', () => {
  it('fiyatsız stok değere girmiyor, sayılıyor; fiyat sonradan girilince değere giriyor, hareket değişmiyor', async () => {
    const before = await dashboardSummary(singleBoss, new Date(0), opts)
    const p = await createProduct(singleBoss, draft(), { ...opts, initialStock: { qty: 4 } })

    const unpriced = await dashboardSummary(singleBoss, new Date(0), opts)
    expect(unpriced.stockValue).toBe(before.stockValue)
    expect(unpriced.unpricedStockCount).toBe((before.unpricedStockCount ?? 0) + 1)

    await updateProduct(singleBoss, p.productId, { purchasePrice: 10 }, opts)
    const priced = await dashboardSummary(singleBoss, new Date(0), opts)
    expect(priced.stockValue).toBe((before.stockValue ?? 0) + 40)
    expect(priced.unpricedStockCount).toBe(before.unpricedStockCount)

    const [m] = await movementsOf(p.productId)
    expect(m?.unit_price).toBeNull()
  })
})
