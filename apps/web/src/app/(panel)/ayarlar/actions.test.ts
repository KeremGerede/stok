import { closeAppDb } from '@stok/db'
import { TEST_PASSWORD, type TestTenant, seedOpeningStock, seedTestTenant, testAdminDb } from '@stok/db/testing'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { startSession } from '@/server/session'
import { deleteCookie, resetCookieJar } from '@/test/cookie-jar'
import { TEST_DB_NAME } from '@/test/db-name'
import { resetDataAction } from './actions'

/**
 * T257 — "Tüm Verileri Temizle" eylemi, gerçek oturum ve gerçek veritabanıyla
 * (izole `stok_test_web`). Kapı: aktör oturumdan, yetki ve zorunlu onay core'da;
 * ekrandaki kutucuk atlanıp istek elle gönderilse de onaysız silme yok.
 *
 * MK-006: aktör erişim çerezinden geliyor ve rolü 15 dakika eski kalabiliyor;
 * buradaki "eski belirteç" denemeleri gerçek çerezle yapılıyor.
 */
const admin = testAdminDb(TEST_DB_NAME)
let tenant: TestTenant
let other: TestTenant

const INPUT = { confirm: true, password: TEST_PASSWORD, lastResetId: null }
const FORBIDDEN = { ok: false, error: 'Bu işlemi gerçekleştirmek için gerekli yetkiye sahip değilsiniz. Yetkileriniz hakkında yöneticinizle iletişime geçebilirsiniz.', retryable: false }

beforeAll(async () => {
  tenant = await seedTestTenant(admin.db, `temizlik-eylem-${Date.now()}`)
  other = await seedTestTenant(admin.db, `temizlik-diger-${Date.now()}`)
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

async function productCount(t: TestTenant = tenant) {
  const [row] = await admin.client<{ n: number }[]>`
    SELECT count(*)::int AS n FROM products WHERE tenant_id = ${t.tenantId}`
  return row!.n
}

describe('veri temizleme eylemi', () => {
  it('çalışan silemiyor; yönetici onaysız, parolasız, yanlış parolayla ya da başka işletme kimliğiyle silemiyor', async () => {
    const before = await productCount()
    const otherBefore = await productCount(other)
    expect(before).toBeGreaterThan(0)

    await login(tenant.staffEmail)
    expect(await resetDataAction(INPUT)).toEqual(FORBIDDEN)

    await login(tenant.adminEmail)
    expect((await resetDataAction({})).ok).toBe(false)
    expect((await resetDataAction({ ...INPUT, confirm: false })).ok).toBe(false)
    expect((await resetDataAction({ confirm: true, lastResetId: null })).ok).toBe(false)
    // Kalan hak sunucudaki ortak sayaçtan; giriş sayacı sıfırlamıştı, bu ilk hata.
    expect(await resetDataAction({ ...INPUT, password: 'yanlis-parola' })).toEqual({
      ok: false,
      error: 'Parola hatalı. Hiçbir veri silinmedi.\nKalan deneme hakkınız: 4',
      retryable: false,
    })
    expect((await resetDataAction({ ...INPUT, tenantId: other.tenantId })).ok).toBe(false)
    expect(await productCount()).toBe(before)
    expect(await productCount(other)).toBe(otherBefore)
  })

  it('yetkisi düşürülen ya da oturumu iptal edilen yönetici, elindeki geçerli erişim çereziyle silemiyor', async () => {
    const before = await productCount()
    await login(tenant.adminEmail)

    await admin.client`UPDATE users SET role = 'STAFF' WHERE id = ${tenant.adminUserId}`
    expect(await resetDataAction(INPUT)).toEqual(FORBIDDEN)
    await admin.client`UPDATE users SET role = 'ADMIN' WHERE id = ${tenant.adminUserId}`

    await admin.client`UPDATE users SET active = false WHERE id = ${tenant.adminUserId}`
    expect(await resetDataAction(INPUT)).toEqual(FORBIDDEN)
    await admin.client`UPDATE users SET active = true WHERE id = ${tenant.adminUserId}`

    await admin.client`UPDATE users SET token_version = token_version + 1 WHERE id = ${tenant.adminUserId}`
    expect(await resetDataAction(INPUT)).toEqual(FORBIDDEN)
    expect(await productCount()).toBe(before)
  })

  it('güncel oturumla siliyor (aktör yenileme çerezinden kuruluyor); aynı bağlamla gelen ikinci istek reddediliyor', async () => {
    await login(tenant.adminEmail)
    // Erişim çerezinin süresi dolmuş gibi: aktör yenileme yolunda kuruluyor ve belirteç
    // sürümünü oradan da taşımalı; taşımasaydı güncel yönetici de reddedilirdi.
    deleteCookie('stok_at')
    const done = await resetDataAction(INPUT)
    expect(done.ok).toBe(true)
    expect(await productCount()).toBe(0)

    expect(await resetDataAction(INPUT)).toEqual({
      ok: false,
      error:
        'Bu pencere açıldıktan sonra işletmenin verileri zaten temizlendi. Hiçbir veri silinmedi. Ekranı kontrol edip gerekirse yeniden onaylayın.',
      retryable: false,
    })
  })

  it('oturumsuz çağrı silmiyor', async () => {
    resetCookieJar()
    expect((await resetDataAction(INPUT)).ok).toBe(false)
  })
})
