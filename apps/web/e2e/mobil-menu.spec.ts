import { type Page, expect, test } from '@playwright/test'

/**
 * ============================================================================
 * DAR EKRAN MENÜSÜ — gerçek tarayıcıda
 *
 * Sorun: kenar çubuğu 1024 px altında render edilmiyordu, hesap kartı ve
 * "Çıkış yap" onunla birlikte kayboluyordu. Telefonda hesap değiştirmenin
 * yolu yoktu; çalışan hesabıyla cihaz kabulü bu yüzden yapılamadı.
 *
 * Birim testi bunları göremiyor: odak, Escape, dış alana dokunma, kaydırma
 * kilidi, 1023/1024 sınırı. Hepsi burada tarayıcıda sürülüyor.
 *
 * Yalnız okuyor ve oturum açıp kapatıyor; demo verisine yazmıyor.
 * ============================================================================
 */

const YONETICI = { email: 'admin@yilmaz.example', parola: 'admin123' }
const CALISAN = { email: 'ahmet@yilmazkirtasiye.example', parola: 'calisan123' }

// Giriş / Çıkış alt çubuktan çıkıp Menü'nün başına geldi, Hareketler alt
// çubuğa "Geçmiş" olarak geçti (PRD-34).
const OPERASYON_YONETICI = ['Giriş / Çıkış', 'Kategoriler', 'Tedarikçiler', 'Depolar']
const YONETIM_YONETICI = ['Raporlar', 'Kullanıcılar', 'Ayarlar', 'Sağlık']

async function girisYap(page: Page, hesap: { email: string; parola: string }) {
  await page.goto('/giris')
  await page.fill('input[name="email"]', hesap.email)
  await page.fill('input[name="parola"]', hesap.parola)
  await page.getByRole('button', { name: 'Giriş yap' }).click()
  await page.waitForURL('**/panel')
}

const menuDugmesi = (page: Page) => page.getByRole('button', { name: 'Menü', exact: true })
const panel = (page: Page) => page.getByRole('dialog', { name: 'Menü' })

async function menuAc(page: Page) {
  await menuDugmesi(page).click()
  await expect(panel(page)).toBeVisible()
}

async function bolumler(page: Page, baslik: string): Promise<string[]> {
  const bolum = panel(page).locator('section', { has: page.getByRole('heading', { name: baslik }) })
  if ((await bolum.count()) === 0) return []
  return (await bolum.getByRole('link').allInnerTexts()).map((t) => t.trim())
}

test.describe('dar ekran menüsü', () => {
  test.use({ viewport: { width: 375, height: 812 } })

  test('alt çubuk: Panel, Stok, Barkod, Geçmiş, Menü — Giriş / Çıkış menüde', async ({ page }) => {
    await girisYap(page, YONETICI)
    const altCubuk = page.locator('nav[aria-label="Ana gezinme"]:visible')
    await expect(altCubuk.locator('a, button')).toHaveText([
      'Panel',
      'Stok',
      'Barkod',
      'Geçmiş',
      'Menü',
    ])
  })

  test('yönetici: hesap üstte, gruplar tam, çıkış altta', async ({ page }) => {
    await girisYap(page, YONETICI)
    await menuAc(page)

    await expect(panel(page)).toContainText('Yılmaz Kırtasiye Deposu')
    await expect(panel(page)).toContainText('Yönetici')
    // Kiracı izolasyonu: öteki işletmenin adı hiçbir yerde yok.
    await expect(panel(page)).not.toContainText('Demir Hırdavat')

    expect(await bolumler(page, 'Stok ve operasyon')).toEqual(OPERASYON_YONETICI)
    expect(await bolumler(page, 'Yönetim')).toEqual(YONETIM_YONETICI)
    await expect(panel(page).getByRole('button', { name: 'Çıkış yap' })).toBeInViewport()
  })

  test('çalışan: yalnız yetkili bölümler; yönetim adresi doğrudan açılınca reddediliyor', async ({
    page,
  }) => {
    await girisYap(page, CALISAN)
    await menuAc(page)

    await expect(panel(page)).toContainText('Ahmet Şahin')
    await expect(panel(page)).toContainText('Yılmaz Kırtasiye Deposu')
    await expect(panel(page)).toContainText('Çalışan')
    expect(await bolumler(page, 'Stok ve operasyon')).toEqual(['Giriş / Çıkış', 'Kategoriler'])
    expect(await bolumler(page, 'Yönetim')).toEqual(['Ayarlar'])

    // Menüden gizlemek yetki değil (tehdit S6): sayfa kendi kontrolünü yapıyor.
    await page.goto('/kullanicilar')
    await expect(page).toHaveURL(/\/panel$/)
  })

  test('her bölüme geçiliyor ve panel kendiliğinden kapanıyor', async ({ page }) => {
    await girisYap(page, YONETICI)
    const hedefler: [string, RegExp][] = [
      ['Kategoriler', /\/kategoriler$/],
      ['Giriş / Çıkış', /\/hareket$/],
      ['Tedarikçiler', /\/tedarikciler$/],
      ['Depolar', /\/depolar$/],
      ['Raporlar', /\/raporlar$/],
      ['Kullanıcılar', /\/kullanicilar$/],
      ['Ayarlar', /\/ayarlar$/],
      ['Sağlık', /\/saglik$/],
    ]
    for (const [ad, adres] of hedefler) {
      await menuAc(page)
      await panel(page).getByRole('link', { name: ad }).click()
      await expect(page).toHaveURL(adres)
      await expect(panel(page)).toHaveCount(0)
      // Bulunulan bölüm menüdeyse Menü sekmesi etkin görünüyor (v2: rayın
      // öteki sekmeleriyle aynı açık karamel hap).
      await expect(menuDugmesi(page)).toHaveClass(/bg-rail-active/)
    }
  })

  test('kapatma: düğme, Escape, dış alan; odak geri dönüyor, katman kalmıyor', async ({ page }) => {
    await girisYap(page, YONETICI)

    await menuAc(page)
    await expect(page.getByRole('button', { name: 'Menüyü kapat' })).toBeFocused()
    expect(await page.evaluate(() => document.documentElement.style.overflow)).toBe('hidden')
    await page.getByRole('button', { name: 'Menüyü kapat' }).click()
    await expect(panel(page)).toHaveCount(0)
    await expect(menuDugmesi(page)).toBeFocused()
    await expect(menuDugmesi(page)).toHaveAttribute('aria-expanded', 'false')
    expect(await page.evaluate(() => document.documentElement.style.overflow)).toBe('')

    await menuAc(page)
    await page.keyboard.press('Escape')
    await expect(panel(page)).toHaveCount(0)
    await expect(menuDugmesi(page)).toBeFocused()

    await menuAc(page)
    // Panelin üstündeki karartılmış alan.
    await page.mouse.click(180, 40)
    await expect(panel(page)).toHaveCount(0)

    // Görünmez katman kalmadı: alt çubuk ve sayfa tıklanabiliyor.
    await page.getByRole('link', { name: 'Stok', exact: true }).click()
    await expect(page).toHaveURL(/\/stok$/)
  })

  test('Tab odağı panelin içinde dönüyor', async ({ page }) => {
    await girisYap(page, YONETICI)
    await menuAc(page)
    for (let i = 0; i < 25; i += 1) {
      await page.keyboard.press(i % 7 === 6 ? 'Shift+Tab' : 'Tab')
      const iceride = await page.evaluate(() =>
        Boolean(document.activeElement?.closest('[role="dialog"]')),
      )
      expect(iceride, `${i + 1}. tuşta odak panelden kaçtı`).toBe(true)
    }
  })

  test('menü açıkken pencere 1024 px olursa panel kapanıyor ve kilit kalkıyor', async ({ page }) => {
    await girisYap(page, YONETICI)
    await menuAc(page)
    await page.setViewportSize({ width: 1024, height: 800 })
    await expect(panel(page)).toHaveCount(0)
    expect(await page.evaluate(() => document.documentElement.style.overflow)).toBe('')
    await expect(page.locator('aside').getByRole('button', { name: 'Çıkış yap' })).toBeVisible()
  })

  test('kısa ve dar ekranda (320×480) hepsi erişilebilir, yatay taşma yok', async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 480 })
    await girisYap(page, YONETICI)
    await menuAc(page)

    await expect(panel(page).getByRole('button', { name: 'Menüyü kapat' })).toBeInViewport()
    await expect(panel(page).getByRole('button', { name: 'Çıkış yap' })).toBeInViewport()
    // Orta bölüm kayıyor ve son madde kaydırınca ulaşılıyor.
    const son = panel(page).getByRole('link', { name: 'Sağlık' })
    await son.scrollIntoViewIfNeeded()
    await expect(son).toBeInViewport()
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth),
    ).toBe(true)
  })

  test('çıkış oturumu bitiriyor; başka hesapla giriş çalışıyor', async ({ page }) => {
    await girisYap(page, YONETICI)
    await menuAc(page)
    await panel(page).getByRole('button', { name: 'Çıkış yap' }).click()
    await page.waitForURL('**/giris')

    const cerezler = (await page.context().cookies()).map((c) => c.name)
    // Erişim ve yenileme çerezleri (`stok_at`, `stok_rt`) silinmiş olmalı.
    expect(cerezler.filter((ad) => ad === 'stok_at' || ad === 'stok_rt')).toEqual([])
    await page.goto('/panel')
    await expect(page).toHaveURL(/\/giris$/)

    await girisYap(page, CALISAN)
    await menuAc(page)
    await expect(panel(page)).toContainText('Ahmet Şahin')
    await panel(page).getByRole('button', { name: 'Çıkış yap' }).click()
    await page.waitForURL('**/giris')
  })
})

test.describe('1024 px sınırı', () => {
  for (const [genislik, dar] of [
    [1023, true],
    [1024, false],
  ] as const) {
    test(`${genislik} px: ${dar ? 'Menü düğmesi' : 'kenar çubuğu'}`, async ({ page }) => {
      await page.setViewportSize({ width: genislik, height: 800 })
      await girisYap(page, YONETICI)
      const kenarCikis = page.locator('aside').getByRole('button', { name: 'Çıkış yap' })
      if (dar) {
        await expect(menuDugmesi(page)).toBeVisible()
        await expect(kenarCikis).toBeHidden()
      } else {
        await expect(menuDugmesi(page)).toBeHidden()
        await expect(kenarCikis).toBeVisible()
      }
    })
  }
})
