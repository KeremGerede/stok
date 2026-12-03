import { type TestTenant, seedOpeningStock, seedTestTenant, testAdminDb, testAppDb } from '@stok/db/testing'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import type { Actor } from './authz'
import { getProductDetail } from './products'
import { TEST_DB_NAME } from './test/db-name'

/**
 * T262 — ürün sayfasının "Envanter değeri" kartı: eldeki miktar × alış fiyatı,
 * veritabanında `numeric` ile (INV-8). Alış fiyatı yoksa null ("fiyat yok",
 * 0 değil); `price:read` yoksa alan hiç yok (INV-10).
 */

const app = testAppDb(TEST_DB_NAME)
const admin = testAdminDb(TEST_DB_NAME)
const opts = { db: app.db }

let tenant: TestTenant
let boss: Actor
let staff: Actor

beforeAll(async () => {
  tenant = await seedTestTenant(admin.db, 'urun-degeri', [
    // 0,1 × 3 kayan noktada 0,30000000000000004; numeric'te tam 0,3.
    { sku: 'PV-KG', name: 'Kiloluk', unit: 'KG', purchasePrice: '0.1', salePrice: '1' },
    { sku: 'PV-NOPUR', name: 'Alışsız', salePrice: '5' },
  ])
  boss = { tenantId: tenant.tenantId, userId: tenant.adminUserId, role: 'ADMIN' }
  staff = { tenantId: tenant.tenantId, userId: tenant.staffUserId, role: 'STAFF' }
  await seedOpeningStock(admin.db, tenant, tenant.products['PV-KG']!.id, '3')
  await seedOpeningStock(admin.db, tenant, tenant.products['PV-NOPUR']!.id, '4')
})

afterAll(async () => {
  await app.client.end()
  await admin.client.end()
})

describe('ürün envanter değeri', () => {
  it('miktar × alış fiyatı, tam', async () => {
    const detail = await getProductDetail(boss, tenant.products['PV-KG']!.id, opts)
    expect(detail.stockValue).toBe(0.3)
  })

  it('alış fiyatı yoksa null, 0 değil', async () => {
    const detail = await getProductDetail(boss, tenant.products['PV-NOPUR']!.id, opts)
    expect(detail.stockValue).toBeNull()
  })

  it('çalışanın cevabında alan hiç yok', async () => {
    const detail = await getProductDetail(staff, tenant.products['PV-KG']!.id, opts)
    expect('stockValue' in detail).toBe(false)
    expect('purchasePrice' in detail).toBe(false)
  })
})
