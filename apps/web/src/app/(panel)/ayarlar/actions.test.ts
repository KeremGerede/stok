import { closeAppDb } from '@stok/db'
import { TEST_PASSWORD, type TestTenant, seedOpeningStock, seedTestTenant, testAdminDb } from '@stok/db/testing'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { startSession } from '@/server/session'
import { resetCookieJar } from '@/test/cookie-jar'
import { TEST_DB_NAME } from '@/test/db-name'
import { resetDataAction } from './actions'

/**
 * T257 — "Tüm Verileri Temizle" eylemi, gerçek oturum ve gerçek veritabanıyla
 * (izole `stok_test_web`). Kapı: aktör oturumdan, yetki ve zorunlu onay core'da;
 * ekrandaki kutucuk atlanıp istek elle gönderilse de onaysız silme yok.
 */
const admin = testAdminDb(TEST_DB_NAME)
let tenant: TestTenant

beforeAll(async () => {
  tenant = await seedTestTenant(admin.db, `temizlik-eylem-${Date.now()}`)
  await seedOpeningStock(admin.db, tenant, Object.values(tenant.products)[0]!.id, '5')
})

afterAll(async () => {
  await admin.client.end()
  await closeAppDb()
})

async function login(email: string) {
  resetCookieJar()
  await startSession(email, TEST_PASSWORD)
}

async function productCount() {
  const [row] = await admin.client<{ n: number }[]>`
    SELECT count(*)::int AS n FROM products WHERE tenant_id = ${tenant.tenantId}`
  return row!.n
}

describe('veri temizleme eylemi', () => {
  it('çalışan silemiyor; yönetici onaysız silemiyor; onayla siliyor', async () => {
    const before = await productCount()
    expect(before).toBeGreaterThan(0)

    await login(tenant.staffEmail)
    expect(await resetDataAction({ confirm: true })).toEqual({
      ok: false,
      error: 'Bu işlem için yetkiniz yok',
      retryable: false,
    })

    await login(tenant.adminEmail)
    expect((await resetDataAction({})).ok).toBe(false)
    expect((await resetDataAction({ confirm: false })).ok).toBe(false)
    expect(await productCount()).toBe(before)

    const done = await resetDataAction({ confirm: true })
    expect(done.ok).toBe(true)
    expect(await productCount()).toBe(0)
  })

  it('oturumsuz çağrı silmiyor', async () => {
    resetCookieJar()
    expect((await resetDataAction({ confirm: true })).ok).toBe(false)
  })
})
