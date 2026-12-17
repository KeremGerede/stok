import { closeAppDb } from '@stok/db'
import { TEST_PASSWORD, type TestTenant, seedOpeningStock, seedTestTenant, testAdminDb } from '@stok/db/testing'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { startSession } from '@/server/session'
import { resetCookieJar } from '@/test/cookie-jar'
import { TEST_DB_NAME } from '@/test/db-name'
import { lookupScannedBarcodeAction } from './actions'

/**
 * Barkod Oku sorgusu, gerçek oturum ve gerçek veritabanıyla (izole
 * `stok_test_web`). Kanıtlanan: bulunan ürün fiyatsız dönüyor; "bulunamadı"
 * yalnız kesin cevapta; yeni ürün izni izinden geliyor; UPC-A eşdeğeri
 * yalnız uyarı; başka işletmenin barkodu görünmüyor; okutma stoğa dokunmuyor.
 */
const admin = testAdminDb(TEST_DB_NAME)
const stamp = Date.now()
let tenant: TestTenant
let other: TestTenant

const LEADING_ZEROS = '0001234567'
const UPC_A = '036000291452'
const UPC_A_BAD_CHECK = '036000291453'
const PASSIVE = `pasif-${stamp}`

beforeAll(async () => {
  tenant = await seedTestTenant(admin.db, `barkod-oku-${stamp}`, [
    { sku: 'BO-KOLI', name: 'Koli Ürünü', caseMultiplier: '12', purchasePrice: '17.25', salePrice: '29.90' },
    { sku: 'BO-SIFIR', name: 'Sıfırlı Ürün' },
    { sku: 'BO-UPC', name: 'UPC Ürünü' },
    { sku: 'BO-ARSIV', name: 'Arşivli Ürün', archived: true },
  ])
  other = await seedTestTenant(admin.db, `barkod-oku-diger-${stamp}`, [{ sku: 'BO-D', name: 'Diğer İşletme' }])
  await seedOpeningStock(admin.db, tenant, tenant.products['BO-KOLI']!.id, '7')

  const barcode = async (sku: string, value: string, archived = false) => {
    await admin.client`
      INSERT INTO product_barcodes (id, tenant_id, product_id, barcode, kind, qty_multiplier, archived_at)
      VALUES (gen_random_uuid(), ${tenant.tenantId}, ${tenant.products[sku]!.id}, ${value}, 'UNIT', 1,
              CASE WHEN ${archived} THEN now() END)`
  }
  await barcode('BO-SIFIR', LEADING_ZEROS)
  await barcode('BO-UPC', `0${UPC_A}`)
  // Kontrol hanesi tutmayan 12 hanenin 0'lı hâli kayıtlı: öneri yine yapılmamalı.
  await barcode('BO-UPC', `0${UPC_A_BAD_CHECK}`)
  await barcode('BO-SIFIR', PASSIVE, true)
})

afterAll(async () => {
  await admin.client.end()
  await closeAppDb()
})

async function login(email: string) {
  resetCookieJar()
  await startSession(email, TEST_PASSWORD)
}

async function lookup(barcode: unknown) {
  const result = await lookupScannedBarcodeAction(barcode)
  if (!result.ok) throw new Error(`beklenmeyen hata: ${result.error}`)
  return result.value
}

async function ledger() {
  const [row] = await admin.client<{ moves: number; stock: string | null }[]>`
    SELECT (SELECT count(*)::int FROM stock_movements WHERE tenant_id = ${tenant.tenantId}) AS moves,
           (SELECT string_agg(product_id::text || '=' || qty::text, ',' ORDER BY product_id)
              FROM current_stock WHERE tenant_id = ${tenant.tenantId}) AS stock`
  return row!
}

describe('Barkod Oku sorgusu', () => {
  it('bulunan ürün: ad, stok kodu, toplam stok; fiyat alanı HİÇ yok', async () => {
    await login(tenant.adminEmail)
    const result = await lookup(tenant.products['BO-KOLI']!.barcode)
    expect(result).toEqual({
      status: 'found',
      product: {
        productId: tenant.products['BO-KOLI']!.id,
        productName: 'Koli Ürünü',
        sku: 'BO-KOLI',
        barcode: tenant.products['BO-KOLI']!.barcode,
        stockText: '7 adet',
        caseText: null,
        archived: false,
      },
    })
    // Yönetici alış fiyatını görme yetkisine sahip; yine de cevapta yok.
    const json = JSON.stringify(result)
    expect(json).not.toMatch(/price|17[.,]25|29[.,]9/i)
  })

  it('koli barkodu koli çarpanını gösteriyor; çalışan da okutabiliyor', async () => {
    await login(tenant.staffEmail)
    const result = await lookup(tenant.products['BO-KOLI']!.caseBarcode)
    expect(result.status).toBe('found')
    expect(result.status === 'found' && result.product.caseText).toBe('12 adet')
    expect(JSON.stringify(result)).not.toMatch(/price/i)
  })

  it('baştaki sıfırlar korunuyor: kayıtlı barkod aynen bulunuyor', async () => {
    await login(tenant.staffEmail)
    const result = await lookup(LEADING_ZEROS)
    expect(result.status === 'found' && result.product).toMatchObject({ sku: 'BO-SIFIR', barcode: LEADING_ZEROS })
    // Sıfırsız yazım BAŞKA bir barkod: sayıya çevrilip eşlenmiyor.
    expect((await lookup('1234567')).status).toBe('not-found')
  })

  it('arşivli ürün bulunuyor ve işaretleniyor; pasif barkod bulunmuyor', async () => {
    await login(tenant.adminEmail)
    const archived = await lookup(tenant.products['BO-ARSIV']!.barcode)
    expect(archived.status === 'found' && archived.product.archived).toBe(true)
    expect((await lookup(PASSIVE)).status).toBe('not-found')
  })

  it('kayıtlı olmayan barkod: yönetici oluşturabilir, çalışan oluşturamaz', async () => {
    const unknown = `yok-${stamp}`
    await login(tenant.adminEmail)
    expect(await lookup(unknown)).toEqual({ status: 'not-found', barcode: unknown, canCreate: true, equivalent: null })
    await login(tenant.staffEmail)
    expect(await lookup(unknown)).toEqual({ status: 'not-found', barcode: unknown, canCreate: false, equivalent: null })
  })

  it('UPC-A: tam eşleşme yoksa 0 eklenmiş kayıt yalnız UYARI olarak dönüyor', async () => {
    await login(tenant.adminEmail)
    const result = await lookup(UPC_A)
    // Okunan barkod değişmiyor ve "bulundu" sayılmıyor.
    expect(result.status).toBe('not-found')
    expect(result.status === 'not-found' && result.barcode).toBe(UPC_A)
    expect(result.status === 'not-found' && result.equivalent).toMatchObject({
      productId: tenant.products['BO-UPC']!.id,
      barcode: `0${UPC_A}`,
    })
    expect(JSON.stringify(result)).not.toMatch(/price/i)

    // Kontrol hanesi tutmayan 12 hane UPC-A değil: kayıt olsa da öneri yok.
    const bad = await lookup(UPC_A_BAD_CHECK)
    expect(bad).toMatchObject({ status: 'not-found', equivalent: null })

    // 13 haneli kaydın kendisi okutulursa doğrudan bulunuyor (tam eşleşme önce).
    expect((await lookup(`0${UPC_A}`)).status).toBe('found')
  })

  it('başka işletmenin barkodu bulunmuyor (RLS)', async () => {
    await login(tenant.adminEmail)
    const foreign = other.products['BO-D']!.barcode
    expect(await lookup(foreign)).toEqual({ status: 'not-found', barcode: foreign, canCreate: true, equivalent: null })
  })

  it('oturum yoksa sorgu yapılmıyor', async () => {
    resetCookieJar()
    const result = await lookupScannedBarcodeAction(tenant.products['BO-KOLI']!.barcode)
    expect(result).toEqual({ ok: false, error: 'Oturum geçersiz, tekrar giriş yapın', retryable: false })
  })

  it('geçersiz girdi hata dönüyor, "bulunamadı" değil', async () => {
    await login(tenant.adminEmail)
    for (const bad of ['   ', 'x'.repeat(65), 12345, null]) {
      const result = await lookupScannedBarcodeAction(bad)
      expect(result.ok, String(bad)).toBe(false)
    }
  })

  it('sunucu hatası "bulunamadı" sayılmıyor: yeni ürün önerisine yol açmıyor', async () => {
    // PostgreSQL metinde NUL baytını reddediyor: gerçek bir veritabanı hatası.
    // `not-found` dönseydi ekran hatayı "barkod yok" sanıp ürün oluşturmayı
    // önerirdi.
    await login(tenant.adminEmail)
    const result = await lookupScannedBarcodeAction('BO\u0000NUL')
    expect(result).toEqual({ ok: false, error: expect.any(String), retryable: true })
  })

  it('okutma stoğu ve defteri değiştirmiyor', async () => {
    const before = await ledger()
    await login(tenant.adminEmail)
    for (const code of [
      tenant.products['BO-KOLI']!.barcode,
      tenant.products['BO-KOLI']!.caseBarcode,
      UPC_A,
      `yok-${stamp}`,
    ]) {
      await lookup(code)
    }
    expect(await ledger()).toEqual(before)
  })
})
