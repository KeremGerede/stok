import { type Locator, type Page, expect, test } from '@playwright/test'

/**
 * ============================================================================
 * T211 — STOK LİSTESİNDE BARKODLA ARAMA
 *
 * Sınanan: tam barkod stok listesinde ürünü tek satırda buluyor; baştaki
 * sıfır olmadan aynı rakamlar bulmuyor (barkod metin, sayı değil). Barkod
 * anlık aramada (T258) da, okuyucunun Enter'ında da, üst şeritteki genel
 * aramada da çalışıyor; odak alanda kalıyor. Excel bağlantısı aynı aramayı
 * taşıyor ve dosya iniyor (dosyanın satırlarının listeyle aynı olduğu
 * `exports.test.ts`'te sınanıyor). Ctrl+K paleti ürünü bir kez gösteriyor:
 * liste araması artık barkodu da eşleştirdiği için aynı ürün iki kez
 * gelebilirdi.
 *
 * Yılmaz'da; demo veritabanına yazar (T150).
 * ============================================================================
 */

const YONETICI = { email: 'admin@yilmaz.example', parola: 'admin123' }
const ek = () => Date.now().toString().slice(-7)

async function girisYap(page: Page) {
  await page.goto('/giris')
  await page.fill('input[name="email"]', YONETICI.email)
  await page.fill('input[name="parola"]', YONETICI.parola)
  await page.getByRole('button', { name: 'Giriş yap' }).click()
  await page.waitForURL('**/panel')
}

async function urunAc(page: Page, sku: string, ad: string, barkod: string) {
  await page.goto('/urunler/yeni')
  await page.fill('input[name="barkod"]', barkod)
  await page.fill('input[name="sku"]', sku)
  await page.fill('input[name="ad"]', ad)
  await page.getByRole('button', { name: 'Kaydet' }).click()
  await expect.poll(() => page.url(), { timeout: 15_000 }).toContain('yeni=1')
}

/** Liste arama alanı; hidrasyon bitmeden yazılan metin dinleyiciye ulaşmaz (T258). */
async function aramaAlani(page: Page): Promise<Locator> {
  const alan = page.locator('#stok-ara')
  await expect
    .poll(() => alan.evaluate((el) => Object.keys(el).some((k) => k.startsWith('__reactProps'))))
    .toBe(true)
  return alan
}

test.beforeEach(async ({ page }) => {
  page.on('pageerror', (err) => {
    throw new Error(`Sayfada işlenmemiş hata: ${err.message}`)
  })
})

test('barkod listede, anlık aramada, Enter ile, üst şeritte ve Ctrl+K paletinde tek ürün', async ({ page }) => {
  const n = ek()
  // Ad ve stok kodu barkodun rakam dizisini içermiyor: eşleşme yalnız barkoddan gelebilir.
  const urun = { sku: `BRK-${n}`, ad: `Barkodlu Zarf ${n}`, barkod: `0${n}42` }
  await girisYap(page)
  await urunAc(page, urun.sku, urun.ad, urun.barkod)

  const satirlar = page.locator('tbody tr')

  // Adresle: tam barkod tek satır; baştaki sıfır olmadan sonuç yok.
  await page.goto(`/stok?ara=${urun.barkod}`)
  await expect(satirlar).toHaveCount(1)
  await expect(satirlar.first()).toContainText(urun.sku)
  await page.goto(`/stok?ara=${n}42`)
  await expect(page.getByText(urun.sku)).toHaveCount(0)

  // Excel bağlantısı aynı aramayı taşıyor ve dosya iniyor.
  await page.goto(`/stok?ara=${urun.barkod}`)
  const excel = page.getByRole('link', { name: "Excel'e aktar" })
  const href = await excel.getAttribute('href')
  expect(new URL(href ?? '', page.url()).searchParams.get('ara')).toBe(urun.barkod)
  const indirme = page.waitForEvent('download')
  await excel.click()
  expect((await indirme).suggestedFilename()).toMatch(/\.xlsx$/)

  // Anlık arama: okuyucu gibi hızlı yazılan barkod; odak alanda kalıyor.
  await page.goto('/stok')
  let alan = await aramaAlani(page)
  await alan.click()
  await alan.pressSequentially(urun.barkod, { delay: 10 })
  await expect.poll(() => new URL(page.url()).searchParams.get('ara')).toBe(urun.barkod)
  await expect(satirlar).toHaveCount(1)
  await expect(satirlar.first()).toContainText(urun.sku)
  await expect(alan).toBeFocused()

  // Okuyucunun Enter'ı: form gönderimi aynı sonucu veriyor.
  await page.goto('/stok')
  alan = await aramaAlani(page)
  await alan.fill(urun.barkod)
  await alan.press('Enter')
  await page.waitForURL((u) => u.searchParams.get('ara') === urun.barkod)
  await expect(satirlar).toHaveCount(1)
  await expect(satirlar.first()).toContainText(urun.sku)

  // Üst şeritteki genel arama /stok'a gidiyor ve barkodla buluyor.
  await page.goto('/panel')
  const genel = page.locator('form[action="/stok"] input[name="ara"]')
  await genel.fill(urun.barkod)
  await genel.press('Enter')
  await page.waitForURL((u) => u.pathname === '/stok' && u.searchParams.get('ara') === urun.barkod)
  await expect(satirlar).toHaveCount(1)
  await expect(satirlar.first()).toContainText(urun.sku)

  // Ctrl+K: barkod eşleşmesi ve ürün listesi aynı ürünü bir kez gösteriyor.
  await page.goto('/panel')
  const palet = page.getByRole('dialog', { name: 'Ara' })
  // Kısayol dinleyicisi hidrasyondan sonra bağlanıyor; erken basılan tuş boşa gider.
  await expect(async () => {
    await page.keyboard.press('Control+k')
    await expect(palet).toBeVisible({ timeout: 1_000 })
  }).toPass()
  await palet.getByRole('textbox').fill(urun.barkod)
  const sonuclar = palet.getByRole('listitem')
  await expect(sonuclar.filter({ hasText: urun.ad })).toHaveCount(1)
  await expect(sonuclar).toHaveCount(1)
})
