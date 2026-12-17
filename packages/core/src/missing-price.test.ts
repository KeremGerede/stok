import { AppError } from '@stok/shared'
import { type TestTenant, seedTestTenant, testAdminDb, testAppDb } from '@stok/db/testing'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import type { Actor } from './authz'
import { exportStock, planExport } from './exports'
import { listStock } from './stock'
import { TEST_DB_NAME } from './test/db-name'

/**
 * ============================================================================
 * T260 — "FİYATI EKSİK" SÜZGECİ
 *
 * Alış YA DA satış fiyatı NULL olan ürünler; 0 ₺ tanımlı fiyat, eşleşmez.
 * Ekran ve Excel aynı koşulu kullanmalı. Süzgecin sonucu alış fiyatının
 * varlığını söylediği için çalışana kapalı (INV-10).
 * ============================================================================
 */

const app = testAppDb(TEST_DB_NAME)
const admin = testAdminDb(TEST_DB_NAME)
const opts = { db: app.db }

let tenant: TestTenant
let boss: Actor
let staff: Actor

const MISSING = ['MP-NONE', 'MP-NOPUR', 'MP-NOSALE']

beforeAll(async () => {
  tenant = await seedTestTenant(admin.db, 'fiyat-eksik', [
    { sku: 'MP-BOTH', name: 'İki fiyatlı', purchasePrice: '10', salePrice: '20' },
    { sku: 'MP-NOPUR', name: 'Alışsız', salePrice: '20' },
    { sku: 'MP-NOSALE', name: 'Satışsız', purchasePrice: '10' },
    { sku: 'MP-NONE', name: 'Fiyatsız' },
    { sku: 'MP-ZERO', name: 'Sıfır fiyatlı', purchasePrice: '0', salePrice: '0' },
    { sku: 'MP-ARCH', name: 'Arşiv fiyatsız', archived: true },
  ])
  boss = { tenantId: tenant.tenantId, userId: tenant.adminUserId, role: 'ADMIN' }
  staff = { tenantId: tenant.tenantId, userId: tenant.staffUserId, role: 'STAFF' }
})

afterAll(async () => {
  await app.client.end()
  await admin.client.end()
})

describe('fiyatı eksik süzgeci', () => {
  it('alış ya da satışı NULL olanları getiriyor; 0 ₺ ve arşiv hariç', async () => {
    const page = await listStock(boss, { onlyMissingPrice: true }, opts)
    expect(page.rows.map((r) => r.sku).sort()).toEqual(MISSING)
    expect(page.total).toBe(MISSING.length)
  })

  it('Excel ekranla aynı satırları sayıyor ve indiriyor', async () => {
    const plan = await planExport(boss, 'STOCK_EXPORT', { onlyMissingPrice: true }, opts)
    expect(plan.rowCount).toBe(MISSING.length)
    const file = await exportStock(boss, { onlyMissingPrice: true }, opts)
    expect(file.rowCount).toBe(MISSING.length)
  })

  it('çalışan süzgeci kullanamıyor; süzgeçsiz liste açık', async () => {
    const err = await listStock(staff, { onlyMissingPrice: true }, opts).catch((e: unknown) => e)
    expect(err).toBeInstanceOf(AppError)
    expect((err as AppError).code).toBe('FORBIDDEN')
    const page = await listStock(staff, {}, opts)
    expect(page.rows.length).toBe(5)
    expect(page.rows.every((r) => r.purchasePrice === undefined)).toBe(true)
  })
})
