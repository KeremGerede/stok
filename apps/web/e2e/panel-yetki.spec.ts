import { type Page, expect, test } from '@playwright/test'

/**
 * ============================================================================
 * PANEL: YETKİ KAPILARI VE HAREKET AZALTMA (S4, T299)
 *
 * v2 paneli M birleştirmesiyle geldi; kapılar rolden değil yetkiden
 * (`actorCan`) okunuyor. Sınanan, panelin core ile AYNI kararı vermesi:
 * - Sağlık kapısı (`user:manage`): yönetici "/saglik" bağlantısını görüyor;
 *   çalışanın sayfasında (HTML dahil) hiç yok, başarısız iş uyarısı da yok.
 *   Başarısız iş sayısı core'da `user:manage` olmayana hiç konmuyor.
 * - Stok değeri (`price:read`) çalışanda yok: `demo-yolu.spec.ts` sınıyor;
 *   yetkili çalışan için `yetkili-calisan.spec.ts`.
 * - Hareket azaltma açıkken sayaçlar hiç saymıyor: gerçek sayı ilk çizimden
 *   görünür. Saysaydı ekran okuyucu ve kısa bakış ara değer görürdü.
 * ============================================================================
 */

const YONETICI = { email: 'admin@yilmaz.example', parola: 'admin123' }
const CALISAN = { email: 'ahmet@yilmazkirtasiye.example', parola: 'calisan123' }

async function girisYap(page: Page, hesap: { email: string; parola: string }) {
  await page.goto('/giris')
  await page.fill('input[name="email"]', hesap.email)
  await page.fill('input[name="parola"]', hesap.parola)
  await page.getByRole('button', { name: 'Giriş yap' }).click()
  await page.waitForURL('**/panel')
}

test.beforeEach(async ({ page }) => {
  page.on('pageerror', (err) => {
    throw new Error(`Sayfada işlenmemiş hata: ${err.message}`)
  })
})

test('yönetici panelde sağlık kapısını görüyor', async ({ page }) => {
  await girisYap(page, YONETICI)
  await expect(page.locator('main a[href="/saglik"]').first()).toBeVisible()
})

test('çalışan panelinde sağlık bağlantısı ve başarısız iş uyarısı yok', async ({ page }) => {
  await girisYap(page, CALISAN)
  await expect(page.getByRole('region', { name: 'Özet' })).toBeVisible()
  await expect(page.locator('a[href="/saglik"]')).toHaveCount(0)
  await expect(page.getByText('Sistem sağlığını kontrol et')).toHaveCount(0)
  await expect(page.getByText(/arka plan işi/)).toHaveCount(0)
  // Görünmeyen yerler de: zil ve sunucu çizimi.
  const html = await page.content()
  expect(html).not.toContain('href="/saglik"')
})

test('hareket azaltma açıkken panel sayaçları saymıyor', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' })
  // Sayaç bir an bile "sayiyor" durumuna geçerse yakalanır.
  await page.addInitScript(() => {
    const w = window as unknown as { __saydi: boolean }
    w.__saydi = false
    new MutationObserver((kayitlar) => {
      for (const k of kayitlar) {
        if ((k.target as Element).getAttribute?.('data-sayac') === 'sayiyor') w.__saydi = true
      }
    }).observe(document, { subtree: true, attributes: true, attributeFilter: ['data-sayac'] })
  })
  await girisYap(page, YONETICI)

  const sayaclar = page.locator('[data-sayac]')
  await expect(sayaclar.first()).toBeVisible()
  const adet = await sayaclar.count()
  expect(adet).toBeGreaterThan(0)
  for (let i = 0; i < adet; i++) {
    await expect(sayaclar.nth(i)).toHaveAttribute('data-sayac', 'bitti')
    await expect(sayaclar.nth(i).locator('.sayac-gercek')).toHaveCSS('opacity', '1')
  }
  expect(await page.evaluate(() => (window as unknown as { __saydi: boolean }).__saydi)).toBe(false)
  // Başlık harfleri ve kart girişleri de durağan.
  await expect(page.locator('.harf').first()).toHaveCSS('animation-name', 'none')
})
