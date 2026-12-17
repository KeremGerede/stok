import { randomUUID } from 'node:crypto'
import { type TestTenant, seedTestTenant, testAdminDb, testAppDb } from '@stok/db/testing'
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import { type Actor, canSeePrices } from './authz'
import { parseProductFile } from './import'
import { importRunChanges } from './import-runs'
import { createProduct } from './products'
import { TEST_DB_NAME } from './test/db-name'
import { runImport } from './test/import-run'

/**
 * T304 — KAYDEDİLEN DEĞİŞİKLİKLERDE FİYAT GİZLİLİĞİ (S7, INV-10).
 *
 * Bugün aktarım yapabilen her rol `price:read` de taşıyor; korumayı sınamak
 * için `canSeePrices` taklit ediliyor (yalnız okuma çağrısında). Taklit
 * olmadan bu yol hiçbir gerçek rolle çalışmazdı ve koruma kanıtsız kalırdı.
 */

vi.mock('./authz', async (importOriginal) => {
  const real = await importOriginal<typeof import('./authz')>()
  return { ...real, canSeePrices: vi.fn(real.canSeePrices) }
})

const app = testAppDb(TEST_DB_NAME, 4)
const admin = testAdminDb(TEST_DB_NAME)
const db = app.db
const opts = { db }

let tenant: TestTenant
let boss: Actor

beforeAll(async () => {
  tenant = await seedTestTenant(admin.db, 'run-changes-price', [])
  boss = { tenantId: tenant.tenantId, userId: tenant.adminUserId, role: 'ADMIN' }
})

afterEach(() => {
  vi.mocked(canSeePrices).mockRestore()
})

afterAll(async () => {
  await app.client.end()
  await admin.client.end()
})

const uniq = (p: string) => `${p}${randomUUID().slice(0, 8)}`
const HEADER = 'Stok Kodu;Ürün Adı;Alış Fiyatı;Satış Fiyatı;Gelen Miktar'

describe('fiyat yetkisi yoksa', () => {
  it('fiyat alanı hiç dönmüyor; yalnız fiyatı değişen ürün listede yok', async () => {
    const stoklu = uniq('PR-')
    const yalnizFiyat = uniq('PRF-')
    await createProduct(boss, { sku: stoklu, name: 'Stoklu', purchasePrice: 5, salePrice: 9 }, opts)
    await createProduct(boss, { sku: yalnizFiyat, name: 'Yalnız Fiyat', purchasePrice: 5, salePrice: 9 }, opts)
    const file = await parseProductFile(
      Buffer.from([HEADER, `${stoklu};Stoklu;6;9;3`, `${yalnizFiyat};Yalnız Fiyat;7;9;`].join('\n'), 'utf8'),
      'fiyat.csv',
    )
    const { runId } = await runImport(boss, file, db, { updatePurchasePrices: true, updateSalePrices: true })

    const seen = await importRunChanges(boss, runId, 0, opts)
    expect(seen.products.map((p) => p.sku).sort()).toEqual([stoklu, yalnizFiyat].sort())

    vi.mocked(canSeePrices).mockReturnValue(false)
    const hidden = await importRunChanges(boss, runId, 0, opts)
    expect(hidden.total).toBe(1)
    expect(hidden.products.map((p) => p.sku)).toEqual([stoklu])
    expect(hidden.products[0]).not.toHaveProperty('prices')
    // Hiçbir alanda fiyat metni yok (hareketin fiyat sütunları seçilmiyor).
    expect(JSON.stringify(hidden)).not.toMatch(/"(oldPrice|newPrice|unitPrice|listPrice|purchasePrice|salePrice)"/)
  })
})
