import { closeAppDb } from '@stok/db'
import { TEST_PASSWORD, type TestTenant, seedTestTenant, testAdminDb } from '@stok/db/testing'
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import { lookupScannedBarcodeAction } from '@/app/(panel)/barkod/actions'
import { resetDataAction } from '@/app/(panel)/ayarlar/actions'
import { updatePriceAction } from '@/app/(panel)/stok/actions'
import { currentActor, startSession } from '@/server/session'
import { resetCookieJar } from '@/test/cookie-jar'
import { TEST_DB_NAME } from '@/test/db-name'

/**
 * ============================================================================
 * YETKİLİ ÇALIŞAN — OTURUM YOLU (C mimarisi, Dilim A eksik doğrulamaları + B)
 *
 * Gerçek çerez, gerçek belirteç, gerçek veritabanı (izole `stok_test_web`).
 * Sahtelenen TEK şey `withCurrentAuthorization`'ın bir testte fırlatması:
 * okuma hatasında web'in ek yetki vermediğini göstermek için veritabanını
 * bozmak, aynı veritabanını kullanan öteki testleri de bozardı. Öteki bütün
 * testlerde gerçek fonksiyon çağrılıyor.
 * ============================================================================
 */

const readFails = { on: false }

vi.mock('@stok/core', async (importOriginal) => {
  const core = await importOriginal<typeof import('@stok/core')>()
  return {
    ...core,
    withCurrentAuthorization: (...args: Parameters<typeof core.withCurrentAuthorization>) =>
      readFails.on ? Promise.reject(new Error('veritabanı okunamadı (test)')) : core.withCurrentAuthorization(...args),
  }
})

const FORBIDDEN_TEXT =
  'Bu işlemi gerçekleştirmek için gerekli yetkiye sahip değilsiniz. Yetkileriniz hakkında yöneticinizle iletişime geçebilirsiniz.'

const admin = testAdminDb(TEST_DB_NAME)
let tenant: TestTenant
let productId: string

beforeAll(async () => {
  tenant = await seedTestTenant(admin.db, `yetkili-oturum-${Date.now()}`, [
    { sku: 'YO-1', name: 'Yetkili oturum ürünü', purchasePrice: '10', salePrice: '20' },
  ])
  productId = tenant.products['YO-1']!.id
})

afterEach(async () => {
  readFails.on = false
  await setFlag(false)
})

afterAll(async () => {
  await admin.client.end()
  await closeAppDb()
})

async function setFlag(value: boolean) {
  await admin.client`UPDATE users SET authorized_staff = ${value} WHERE id = ${tenant.staffUserId}`
}

async function loginStaff() {
  resetCookieJar()
  await startSession(tenant.staffEmail, TEST_PASSWORD)
}

async function purchasePrice() {
  const [row] = await admin.client<{ p: string | null }[]>`
    SELECT purchase_price::text AS p FROM products WHERE id = ${productId}`
  return row!.p
}

describe('bayrak her istekte veritabanından', () => {
  it('yetki AYNI oturumda açılıyor ve kaldırılınca bir sonraki istek reddediliyor; yeniden giriş yok', async () => {
    await loginStaff()
    expect((await currentActor())?.authorizedStaff).toBe(false)
    expect((await updatePriceAction({ productId, field: 'PURCHASE', price: '11' })).ok).toBe(false)

    // Yönetici yetki veriyor; çalışan aynı çerezle devam ediyor.
    await setFlag(true)
    expect((await currentActor())?.authorizedStaff).toBe(true)
    expect(await updatePriceAction({ productId, field: 'PURCHASE', price: '12' })).toEqual({ ok: true, value: null })
    expect(await purchasePrice()).toBe('12.00')

    // Yönetici yetkiyi kaldırıyor; aynı çerezle gelen bir sonraki istek reddediliyor
    // ve kullanıcı yöneticisine yönlendiren metni görüyor.
    await setFlag(false)
    expect((await currentActor())?.authorizedStaff).toBe(false)
    expect(await updatePriceAction({ productId, field: 'PURCHASE', price: '13' })).toEqual({
      ok: false,
      error: FORBIDDEN_TEXT,
      retryable: false,
    })
    expect(await purchasePrice()).toBe('12.00')
  })

  it('yetki okuması başarısızsa ek yetki YOK: düz çalışan olarak devam, hata loglanıyor', async () => {
    await setFlag(true)
    await loginStaff()
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {})
    readFails.on = true
    try {
      const actor = await currentActor()
      expect(actor).not.toBeNull()
      expect(actor?.role).toBe('STAFF')
      expect(actor?.authorizedStaff).toBe(false)
      expect((await updatePriceAction({ productId, field: 'PURCHASE', price: '14' })).ok).toBe(false)
      expect(spy).toHaveBeenCalledWith('[session.authorization]', expect.anything())
    } finally {
      spy.mockRestore()
    }
  })
})

describe('yetkili çalışan: Barkod Oku ve yasaklı işlemler', () => {
  it('Barkod Oku yeni ürün iznini güncel yetkiden veriyor', async () => {
    await loginStaff()
    const before = await lookupScannedBarcodeAction('8690000999991')
    expect(before.ok && before.value.status === 'not-found' && before.value.canCreate).toBe(false)

    await setFlag(true)
    const after = await lookupScannedBarcodeAction('8690000999991')
    expect(after.ok && after.value.status === 'not-found' && after.value.canCreate).toBe(true)
    // Fiyat izni olsa da tarama cevabı fiyat taşımıyor (Barkod Oku koruması).
    expect(JSON.stringify(after)).not.toMatch(/price/i)
  })

  it('veri temizleme sunucu eyleminde reddediliyor', async () => {
    await setFlag(true)
    await loginStaff()
    expect(await resetDataAction({ confirm: true, password: TEST_PASSWORD, lastResetId: null })).toEqual({
      ok: false,
      error: FORBIDDEN_TEXT,
      retryable: false,
    })
  })
})
