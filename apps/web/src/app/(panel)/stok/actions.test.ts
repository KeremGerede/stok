import { closeAppDb } from '@stok/db'
import { TEST_PASSWORD, type TestTenant, seedOpeningStock, seedTestTenant, testAdminDb } from '@stok/db/testing'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { startSession } from '@/server/session'
import { resetCookieJar } from '@/test/cookie-jar'
import { TEST_DB_NAME } from '@/test/db-name'
import { updatePriceAction } from './actions'

/**
 * T260 — stok listesinden tek fiyat güncelleme, gerçek oturum ve gerçek
 * veritabanıyla (izole `stok_test_web`). Yalnız düzenlenen alan değişiyor,
 * boş giriş kaydedilmiyor, kaldırma NULL yazıyor; her değişiklik fiyat
 * geçmişinde, stok ve hareketler yerinde.
 */
const admin = testAdminDb(TEST_DB_NAME)
let tenant: TestTenant
let productId: string

beforeAll(async () => {
  tenant = await seedTestTenant(admin.db, `fiyat-eylem-${Date.now()}`, [
    { sku: 'FE-1', name: 'Fiyat eylemi', purchasePrice: '10', salePrice: '20' },
  ])
  productId = tenant.products['FE-1']!.id
  await seedOpeningStock(admin.db, tenant, productId, '4')
})

afterAll(async () => {
  await admin.client.end()
  await closeAppDb()
})

async function login(email: string) {
  resetCookieJar()
  await startSession(email, TEST_PASSWORD)
}

async function state() {
  const [p] = await admin.client<{ purchase: string | null; sale: string | null }[]>`
    SELECT purchase_price::text AS purchase, sale_price::text AS sale FROM products WHERE id = ${productId}`
  const [s] = await admin.client<{ qty: string; moves: number }[]>`
    SELECT (SELECT qty::text FROM current_stock WHERE product_id = ${productId}) AS qty,
           (SELECT count(*)::int FROM stock_movements WHERE product_id = ${productId}) AS moves`
  const history = await admin.client<{ field: string; old: string | null; new: string | null; source: string }[]>`
    SELECT field, old_price::text AS old, new_price::text AS new, source
      FROM product_price_changes WHERE product_id = ${productId} ORDER BY changed_at, id`
  return { ...p!, ...s!, history }
}

describe('fiyat güncelleme eylemi', () => {
  it('çalışan fiyat değiştiremiyor', async () => {
    const before = await state()
    await login(tenant.staffEmail)
    const result = await updatePriceAction({ productId, field: 'PURCHASE', price: '99' })
    expect(result).toEqual({ ok: false, error: 'Bu işlemi gerçekleştirmek için gerekli yetkiye sahip değilsiniz. Yetkileriniz hakkında yöneticinizle iletişime geçebilirsiniz.', retryable: false })
    expect(await state()).toEqual(before)
  })

  it('boş ve binlik noktalı giriş kaydedilmiyor', async () => {
    const before = await state()
    await login(tenant.adminEmail)
    const empty = await updatePriceAction({ productId, field: 'PURCHASE', price: '  ' })
    expect(empty.ok).toBe(false)
    expect(!empty.ok && empty.error).toContain('Fiyat girin')
    const dotted = await updatePriceAction({ productId, field: 'PURCHASE', price: '1.234,50' })
    expect(!dotted.ok && dotted.error).toBe('Tutar sayı olmalı')
    expect(await state()).toEqual(before)
  })

  it('yalnız düzenlenen alan değişiyor; geçmiş yazılıyor, stok yerinde', async () => {
    await login(tenant.adminEmail)
    expect((await updatePriceAction({ productId, field: 'PURCHASE', price: '1234,50' })).ok).toBe(true)
    let s = await state()
    expect([s.purchase, s.sale, s.qty, s.moves]).toEqual(['1234.50', '20.00', '4.000', 1])

    expect((await updatePriceAction({ productId, field: 'SALE', price: '0' })).ok).toBe(true)
    s = await state()
    expect([s.purchase, s.sale]).toEqual(['1234.50', '0.00'])

    expect((await updatePriceAction({ productId, field: 'PURCHASE', remove: true })).ok).toBe(true)
    s = await state()
    expect([s.purchase, s.sale, s.qty, s.moves]).toEqual([null, '0.00', '4.000', 1])

    // Başlangıç satırları (seed doğrudan yazıyor, geçmiş yok) + üç değişiklik.
    expect(s.history).toEqual([
      { field: 'PURCHASE', old: '10.00', new: '1234.50', source: 'FORM' },
      { field: 'SALE', old: '20.00', new: '0.00', source: 'FORM' },
      { field: 'PURCHASE', old: '1234.50', new: null, source: 'FORM' },
    ])
  })

  it('kaldırma ile fiyat birlikte gönderilemez', async () => {
    await login(tenant.adminEmail)
    const before = await state()
    const result = await updatePriceAction({ productId, field: 'SALE', price: '5', remove: true })
    expect(result.ok).toBe(false)
    expect(await state()).toEqual(before)
  })
})
