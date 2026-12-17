import { type Page, expect, test } from '@playwright/test'
import { HIDDEN_SECTIONS } from '../src/lib/release'

/**
 * ============================================================================
 * İLK YAYINDA GİZLİ BÖLÜMLER — PRD-33, gerçek tarayıcıda
 *
 * Sınanan (yönetici: bütün yetkiler elinde, yani gizliliği yetki değil
 * yayın kararı yapıyor):
 * - Raporlar ve Tedarikçiler rayda ve dar ekran Menü'de yok; adres elle
 *   yazılınca panele dönüyor.
 * - Ürün detayında "Tedarikçi fiyatları" kartı ve tedarikçi kısayolları yok;
 *   "Raf / konum" alanı yok; normal alış ve satış fiyatı alanları duruyor.
 * - Stok tablosunda "Konum" sütunu yok; Alış ve Satış sütunları duruyor.
 * - Ürün kaydı gizli rafı SİLMİYOR: seed'deki her ürünün rafı var; raf
 *   silinseydi Değişiklikler sekmesine "Konum" satırı düşerdi.
 * - Excel indirme uçları (`/api/rapor/**`) açık: Stok ve Hareketler onları kullanıyor.
 *
 * Seed ürününün adını değiştirip geri alıyor (demo veritabanına yazar, T150).
 * ============================================================================
 */

const YONETICI = { email: 'admin@yilmaz.example', parola: 'admin123' }
const SEED_URUN = 'YIL-0001'

test.skip(
  !(HIDDEN_SECTIONS.reports && HIDDEN_SECTIONS.suppliers && HIDDEN_SECTIONS.locations),
  'Bölümler yayında açık: gizlilik beklentileri geçersiz (PRD-33, release.ts).',
)

async function girisYap(page: Page) {
  await page.goto('/giris')
  await page.fill('input[name="email"]', YONETICI.email)
  await page.fill('input[name="parola"]', YONETICI.parola)
  await page.getByRole('button', { name: 'Giriş yap' }).click()
  await page.waitForURL('**/panel')
}

async function urunAdresi(page: Page, kod: string): Promise<string> {
  await page.goto(`/stok?ara=${encodeURIComponent(kod)}`)
  return (await page.locator('table a[href^="/urunler/"]').first().getAttribute('href'))!.split('?')[0]!
}

test.beforeEach(async ({ page }) => {
  page.on('pageerror', (err) => {
    throw new Error(`Sayfada işlenmemiş hata: ${err.message}`)
  })
})

test('menüde yok, adres panele dönüyor (masaüstü ve dar ekran)', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 })
  await girisYap(page)
  const ray = page.locator('aside nav[aria-label="Ana gezinme"]')
  await expect(ray.getByRole('link', { name: 'Depolar', exact: true })).toBeVisible()
  for (const ad of ['Raporlar', 'Tedarikçiler']) {
    await expect(ray.getByRole('link', { name: ad })).toHaveCount(0)
  }

  for (const adres of ['/raporlar', '/tedarikciler', `/tedarikciler/${crypto.randomUUID()}`]) {
    await page.goto(adres)
    await expect(page, adres).toHaveURL(/\/panel$/)
  }

  await page.setViewportSize({ width: 375, height: 812 })
  await page.getByRole('button', { name: 'Menü', exact: true }).click()
  const menu = page.getByRole('dialog', { name: 'Menü' })
  await expect(menu).toBeVisible()
  await expect(menu.getByRole('link', { name: 'Depolar' })).toBeVisible()
  for (const ad of ['Raporlar', 'Tedarikçiler']) {
    await expect(menu.getByRole('link', { name: ad })).toHaveCount(0)
  }
})

test('ürün detayı: tedarikçi kartı, kısayolları ve raf alanı yok; fiyatlar duruyor', async ({ page }) => {
  await girisYap(page)
  const urun = await urunAdresi(page, SEED_URUN)
  await page.goto(urun)
  await expect(page.getByLabel('Alış fiyatı (₺)')).toBeVisible()
  await expect(page.getByLabel(/^Satış fiyatı/)).toBeVisible()
  await expect(page.locator('aside[aria-label="Tedarikçi fiyatları"]')).toHaveCount(0)
  await expect(page.getByRole('link', { name: 'Tedarikçilere git' })).toHaveCount(0)
  await expect(page.locator('main a[href^="/tedarikciler"]')).toHaveCount(0)
  await expect(page.getByLabel('Raf / konum')).toHaveCount(0)
  await expect(page.locator('select[name="konum"]')).toHaveCount(0)

  await page.goto('/urunler/yeni')
  await expect(page.locator('select[name="konum"]')).toHaveCount(0)
  await expect(page.getByLabel('Alış fiyatı (₺)')).toBeVisible()
})

test('stok tablosu: Konum sütunu yok, fiyat sütunları duruyor', async ({ page }) => {
  await girisYap(page)
  await page.goto(`/stok?ara=${SEED_URUN}`)
  const basliklar = (await page.locator('table thead th').allInnerTexts()).map((t) => t.trim().toLocaleUpperCase('tr'))
  expect(basliklar).not.toContain('KONUM')
  expect(basliklar).toEqual(expect.arrayContaining(['ALIŞ', 'SATIŞ']))
})

test('ürün kaydı gizli rafı silmiyor', async ({ page }) => {
  await girisYap(page)
  const urun = await urunAdresi(page, SEED_URUN)
  await page.goto(urun)
  const adAlani = page.locator('input[name="ad"]')
  const eskiAd = await adAlani.inputValue()
  const yeniAd = `${eskiAd} R${Date.now() % 100000}`

  for (const ad of [yeniAd, eskiAd]) {
    await page.goto(urun)
    await page.locator('input[name="ad"]').fill(ad)
    await page.getByRole('button', { name: 'Kaydet', exact: true }).click()
    await expect(page.getByText('Değişiklikler kaydedildi.')).toBeVisible({ timeout: 20_000 })

    // En yeni işlem yalnız adı değiştirdi; raf silinseydi aynı işlemde "Konum" de olurdu.
    await page.goto(`${urun}?sekme=degisiklik`)
    const enYeni = page.locator('section[aria-label="Değişiklikler"] ol > li').first()
    await expect(enYeni).toContainText(ad)
    await expect(enYeni).not.toContainText('Konum')
  }
})

test('Excel indirme uçları açık', async ({ page }) => {
  await girisYap(page)
  for (const adres of ['/api/rapor/stok', '/api/rapor/hareket']) {
    const cevap = await page.request.get(adres)
    expect(cevap.status(), adres).toBe(200)
    expect(cevap.headers()['content-type'] ?? '', adres).toContain('spreadsheet')
  }
})
