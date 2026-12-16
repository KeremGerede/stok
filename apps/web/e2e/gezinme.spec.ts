import { type Page, expect, test } from '@playwright/test'

/**
 * ============================================================================
 * GEZİNME — etiketli ray ve dar ekran Giriş / Çıkış erişimi (PRD-34)
 *
 * Sınanan:
 * - Masaüstünde ray 192 px ve her sayfa adı GÖRÜNÜR (yalnız erişilebilir ad
 *   değil: v2'nin balonlu rayında da ad DOM'daydı ama gözle görülmüyordu).
 * - Aktif hap tıklanan maddeye geçiyor; hareket azaltmada anında yerinde.
 * - Dar ekranda Giriş / Çıkış her sayfadan tek dokunuşla açılıyor.
 * - 320 ve 375 px'te kabuk yatay taşmıyor.
 *
 * `/stok` da ölçülüyor (S5, T300): tablo kendi kutusunda kayıyor, sayfa kaymıyor.
 * Uzun ve boşluksuz ürün adıyla sınama `stok-yerlesim.spec.ts`'te.
 *
 * Yalnız okuyor; demo verisine yazmıyor.
 * ============================================================================
 */

const YONETICI = { email: 'admin@yilmaz.example', parola: 'admin123' }
const CALISAN = { email: 'ahmet@yilmazkirtasiye.example', parola: 'calisan123' }

const RAY_YONETICI = [
  'Panel',
  'Giriş / Çıkış',
  'Barkod Oku',
  'Stok',
  'Kategoriler',
  'Hareketler',
  'Depolar',
  'Kullanıcılar',
  'Ayarlar',
  'Sağlık',
]
const RAY_CALISAN = ['Panel', 'Giriş / Çıkış', 'Barkod Oku', 'Stok', 'Kategoriler', 'Hareketler', 'Ayarlar']

async function girisYap(page: Page, hesap: { email: string; parola: string }) {
  await page.goto('/giris')
  await page.fill('input[name="email"]', hesap.email)
  await page.fill('input[name="parola"]', hesap.parola)
  await page.getByRole('button', { name: 'Giriş yap' }).click()
  await page.waitForURL('**/panel')
}

const ray = (page: Page) => page.locator('aside nav[aria-label="Ana gezinme"]')

test.describe('masaüstü: etiketli ray', () => {
  test.use({ viewport: { width: 1280, height: 800 } })

  for (const [rol, hesap, beklenen] of [
    ['yönetici', YONETICI, RAY_YONETICI],
    ['çalışan', CALISAN, RAY_CALISAN],
  ] as const) {
    test(`${rol}: 192 px, maddeler yetkiye göre ve her ad görünür`, async ({ page }) => {
      await girisYap(page, hesap)
      const genislik = await page.locator('aside').evaluate((el) => el.getBoundingClientRect().width)
      expect(genislik).toBe(192)

      await expect(ray(page).getByRole('link')).toHaveText([...beklenen])
      for (const ad of beklenen) {
        // Görünür METİN: kırpılmamış, opaklığı tam, raydan taşmıyor.
        const metin = ray(page).getByRole('link', { name: ad, exact: true }).locator('span').last()
        await expect(metin).toBeVisible()
        const olcu = await metin.evaluate((el) => ({
          kirpik: el.scrollWidth > el.clientWidth,
          opaklik: getComputedStyle(el).opacity,
        }))
        expect(olcu, ad).toEqual({ kirpik: false, opaklik: '1' })
      }
      await expect(page.locator('aside').getByRole('button', { name: 'Çıkış yap' })).toBeVisible()
      await expect(page.locator('aside').getByText('Çıkış yap')).toBeVisible()
    })
  }

  test('aktif madde tıklanınca hedefe geçiyor', async ({ page }) => {
    await girisYap(page, YONETICI)
    const panel = ray(page).getByRole('link', { name: 'Panel', exact: true })
    const stok = ray(page).getByRole('link', { name: 'Stok', exact: true })
    await expect(panel).toHaveAttribute('aria-current', 'page')

    await stok.click()
    await expect(page).toHaveURL(/\/stok$/)
    await expect(stok).toHaveAttribute('aria-current', 'page')
    await expect(panel).not.toHaveAttribute('aria-current', 'page')
    await expect(stok).toHaveAttribute('data-yanik', '')
  })

  test.describe('hareket azaltma', () => {
    test('aktif hap yeni maddede anında yerinde', async ({ page }) => {
      await page.emulateMedia({ reducedMotion: 'reduce' })
      await girisYap(page, YONETICI)
      const depolar = ray(page).getByRole('link', { name: 'Depolar', exact: true })
      await depolar.click()
      await expect(depolar).toHaveAttribute('data-yanik', '')
      // Yay animasyonuyla hap ~400 ms boyunca Panel'den aşağı kayardı; bu
      // ölçüm o arada alınıyor. Hareket azaltmada süre 0: hap zaten yerinde.
      const fark = await depolar.evaluate((el) => {
        const hap = el.querySelector('[aria-hidden].bg-rail-active')
        if (!hap) return null
        return Math.abs(hap.getBoundingClientRect().top - el.getBoundingClientRect().top)
      })
      expect(fark).not.toBeNull()
      expect(fark).toBeLessThanOrEqual(1)
    })
  })
})

test.describe('dar ekran: Giriş / Çıkış erişimi', () => {
  test.use({ viewport: { width: 375, height: 812 } })

  test('üst şeritteki düğme her sayfada görünür ve tek dokunuşla açılır', async ({ page }) => {
    await girisYap(page, CALISAN)
    const dugme = page.locator('header').getByRole('link', { name: 'Giriş / Çıkış' })
    for (const yol of ['/panel', '/stok', '/barkod', '/hareketler']) {
      await page.goto(yol)
      await expect(dugme, yol).toBeInViewport()
      await expect(dugme).not.toHaveAttribute('aria-current', 'page')
    }
    await dugme.click()
    await expect(page).toHaveURL(/\/hareket$/)
    await expect(dugme).toHaveAttribute('aria-current', 'page')
  })

  test('masaüstünde üst şeritte düğme yok (rayın ikinci maddesi)', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 800 })
    await girisYap(page, CALISAN)
    await expect(page.locator('header').getByRole('link', { name: 'Giriş / Çıkış' })).toBeHidden()
  })

  for (const genislik of [320, 375]) {
    test(`${genislik} px: kabuk yatay taşmıyor`, async ({ page }) => {
      await page.setViewportSize({ width: genislik, height: 720 })
      await girisYap(page, YONETICI)
      for (const yol of ['/panel', '/stok', '/hareket', '/barkod', '/hareketler']) {
        await page.goto(yol)
        await expect(page.locator('header').getByRole('link', { name: 'Giriş / Çıkış' })).toBeInViewport()
        // Giriş animasyonları bitsin: sürerken `transform` taşan `absolute`
        // alanları içine alıyor ve ölçüm taşmayı göremiyor (S5 dogrula).
        await page.evaluate(() => Promise.all(document.getAnimations().map((a) => a.finished.catch(() => null))))
        const genis = await page.evaluate(() => document.documentElement.scrollWidth)
        expect(genis, yol).toBeLessThanOrEqual(genislik)
      }
    })
  }
})
