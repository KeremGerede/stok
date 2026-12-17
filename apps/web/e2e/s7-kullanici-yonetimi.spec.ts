import { type Browser, type Page, expect, test } from '@playwright/test'

/**
 * ============================================================================
 * S7 — KULLANICI YÖNETİMİ (K13)
 *
 * 1. "Güncelle" değişiklik yokken pasif, değişince aktif ve birincil renkte.
 * 2. Yetkili çalışan false → true ve true → false: aynı onay penceresi;
 *    vazgeçmek hiçbir şey kaydetmiyor, onay kaydediyor.
 * 3. Yeni kullanıcıda aynı kural.
 * 4. Pasifleştir ayrı form; yetkiye dokunmuyor.
 * 5. JavaScript kapalı: onaysız verme ve kaldırma reddediliyor, `noscript`
 *    kutusuyla kaydediliyor (asıl kural core'da, `authorized-staff.test.ts`).
 *
 * Demo hesaplarına dokunulmuyor; her test kendi çalışanını açıyor.
 * ============================================================================
 */

const YONETICI = { email: 'admin@yilmaz.example', parola: 'admin123' }
const ek = () => `${Date.now().toString().slice(-6)}${Math.floor(Math.random() * 90 + 10)}`

async function girisYap(page: Page) {
  await page.goto('/giris')
  await page.fill('input[name="email"]', YONETICI.email)
  await page.fill('input[name="parola"]', YONETICI.parola)
  await page.getByRole('button', { name: 'Giriş yap' }).click()
  await page.waitForURL('**/panel')
}

/** Sunucu eylemi düğmesi React bağlamadan basılırsa gönderim olmuyor. */
async function hidrasyonBekle(page: Page) {
  await page.waitForFunction(
    () => {
      const el = document.querySelector('form[action]')
      return !!el && Object.keys(el).some((k) => k.startsWith('__reactFiber$'))
    },
    undefined,
    { timeout: 20_000 },
  )
}

const yeniForm = (page: Page) => page.locator('form', { has: page.getByRole('heading', { name: 'Yeni kullanıcı' }) })
const satir = (page: Page, ad: string) => page.locator('li', { hasText: ad })
const rolFormu = (page: Page, ad: string) => satir(page, ad).locator('form', { has: page.locator('select[name="rol"]') })
const rolEtiketi = (page: Page, ad: string) => satir(page, ad).locator('div').first().locator('span').nth(1)
const pencere = (page: Page) => page.getByRole('dialog', { name: 'Yetkili çalışan yetkisi verilsin mi?' })
const kaldirmaPenceresi = (page: Page) => page.getByRole('dialog', { name: 'Yetkili çalışan yetkisi kaldırılsın mı?' })

/** Yetkisiz çalışan açar (pencere çıkmaz). */
async function calisanAc(page: Page, ad: string) {
  await page.goto('/kullanicilar')
  await hidrasyonBekle(page)
  const form = yeniForm(page)
  await form.locator('input[name="ad"]').fill(ad)
  await form.locator('input[name="email"]').fill(`s7-${ek()}@yilmaz.example`)
  await form.locator('input[name="parola"]').fill('s7-parola-1')
  await form.getByRole('button', { name: 'Kullanıcıyı ekle' }).click()
  await page.waitForURL('**/kullanicilar?eklendi=1')
  await hidrasyonBekle(page)
}

test.beforeEach(async ({ page }) => {
  page.on('pageerror', (err) => {
    throw new Error(`Sayfada işlenmemiş hata: ${err.message}`)
  })
})

test('Güncelle değişiklik yokken pasif, değişince birincil; bilgi kutusu yetkileri listeliyor', async ({ page }) => {
  await girisYap(page)
  const ad = `S7 Düğme ${ek()}`
  await calisanAc(page, ad)
  const dugme = rolFormu(page, ad).getByRole('button', { name: 'Güncelle' })
  await expect(dugme).toBeDisabled()
  await rolFormu(page, ad).locator('input[name="yetkili"]').check()
  await expect(dugme).toBeEnabled()
  await expect(dugme).toHaveClass(/bg-accent/)
  await rolFormu(page, ad).locator('input[name="yetkili"]').uncheck()
  await expect(dugme).toBeDisabled()
  await rolFormu(page, ad).locator('select[name="rol"]').selectOption('ADMIN')
  await expect(dugme).toBeEnabled()

  await page.getByText('Verilecek yetkiler', { exact: true }).click()
  await expect(page.locator('details li', { hasText: 'Alış ve satış fiyatlarını görme' })).toBeVisible()
})

test('yetki verirken ve kaldırırken pencere: vazgeç kaydetmiyor, onay kaydediyor', async ({ page }) => {
  await girisYap(page)
  const ad = `S7 Pencere ${ek()}`
  await calisanAc(page, ad)
  const form = rolFormu(page, ad)

  await form.locator('input[name="yetkili"]').check()
  await form.getByRole('button', { name: 'Güncelle' }).click()
  await expect(pencere(page)).toBeVisible()
  await expect(pencere(page)).toContainText(ad)
  await expect(pencere(page).getByRole('listitem').filter({ hasText: 'Alış ve satış fiyatlarını görme' })).toHaveCount(1)
  await expect(pencere(page).getByRole('listitem').filter({ hasText: 'Kullanıcı yönetimi ve Sistem Sağlığı' })).toHaveCount(1)
  await pencere(page).getByRole('button', { name: 'Vazgeç' }).click()
  await expect(pencere(page)).toHaveCount(0)
  // Escape de vazgeçmek.
  await form.getByRole('button', { name: 'Güncelle' }).click()
  await page.keyboard.press('Escape')
  await expect(pencere(page)).toHaveCount(0)

  await page.reload()
  await hidrasyonBekle(page)
  await expect(rolEtiketi(page, ad)).toHaveText('Çalışan')
  await expect(rolFormu(page, ad).locator('input[name="yetkili"]')).not.toBeChecked()

  await rolFormu(page, ad).locator('input[name="yetkili"]').check()
  await rolFormu(page, ad).getByRole('button', { name: 'Güncelle' }).click()
  await pencere(page).getByRole('button', { name: 'Onayla ve kaydet' }).click()
  await page.waitForURL('**/kullanicilar?guncellendi=1')
  await expect(rolEtiketi(page, ad)).toHaveText('Yetkili çalışan')
  await expect(rolFormu(page, ad).getByRole('button', { name: 'Güncelle' })).toBeDisabled()

  await page.goto('/kullanicilar')
  await hidrasyonBekle(page)
  await rolFormu(page, ad).locator('input[name="yetkili"]').uncheck()
  await rolFormu(page, ad).getByRole('button', { name: 'Güncelle' }).click()
  await expect(kaldirmaPenceresi(page)).toContainText(`${ad} için yetkili çalışan yetkisi kaldırılacak`)
  await expect(
    kaldirmaPenceresi(page).getByRole('listitem').filter({ hasText: 'Alış ve satış fiyatlarını görme' }),
  ).toHaveCount(1)
  await expect(kaldirmaPenceresi(page).getByRole('button', { name: 'Yetkiyi kaldır' })).toBeVisible()
  await kaldirmaPenceresi(page).getByRole('button', { name: 'Vazgeç' }).click()
  await expect(kaldirmaPenceresi(page)).toHaveCount(0)
  await page.reload()
  await hidrasyonBekle(page)
  await expect(rolEtiketi(page, ad)).toHaveText('Yetkili çalışan')
  await expect(rolFormu(page, ad).locator('input[name="yetkili"]')).toBeChecked()

  await rolFormu(page, ad).locator('input[name="yetkili"]').uncheck()
  await rolFormu(page, ad).getByRole('button', { name: 'Güncelle' }).click()
  await kaldirmaPenceresi(page).getByRole('button', { name: 'Yetkiyi kaldır' }).click()
  await page.waitForURL('**/kullanicilar?guncellendi=1')
  await expect(rolEtiketi(page, ad)).toHaveText('Çalışan')
})

test('yeni kullanıcı yetkiyle: vazgeç kullanıcı açmıyor, onay açıyor', async ({ page }) => {
  await girisYap(page)
  const ad = `S7 Yeni ${ek()}`
  await page.goto('/kullanicilar')
  await hidrasyonBekle(page)
  const form = yeniForm(page)
  await form.locator('input[name="ad"]').fill(ad)
  await form.locator('input[name="email"]').fill(`s7-${ek()}@yilmaz.example`)
  await form.locator('input[name="parola"]').fill('s7-parola-1')
  await form.locator('input[name="yetkili"]').check()
  await form.getByRole('button', { name: 'Kullanıcıyı ekle' }).click()
  await expect(pencere(page)).toContainText(ad)
  await pencere(page).getByRole('button', { name: 'Vazgeç' }).click()
  await page.reload()
  await expect(satir(page, ad)).toHaveCount(0)

  await hidrasyonBekle(page)
  await form.locator('input[name="ad"]').fill(ad)
  await form.locator('input[name="email"]').fill(`s7-${ek()}@yilmaz.example`)
  await form.locator('input[name="parola"]').fill('s7-parola-1')
  await form.locator('input[name="yetkili"]').check()
  await form.getByRole('button', { name: 'Kullanıcıyı ekle' }).click()
  await pencere(page).getByRole('button', { name: 'Onayla ve kaydet' }).click()
  await page.waitForURL('**/kullanicilar?eklendi=1')
  await expect(rolEtiketi(page, ad)).toHaveText('Yetkili çalışan')
})

test('Pasifleştir ayrı form: pencere yok, yetkiye dokunmuyor', async ({ page }) => {
  await girisYap(page)
  const ad = `S7 Pasif ${ek()}`
  await calisanAc(page, ad)
  await satir(page, ad).getByRole('button', { name: 'Pasifleştir' }).click()
  await page.waitForURL('**/kullanicilar?guncellendi=1')
  await expect(pencere(page)).toHaveCount(0)
  await expect(satir(page, ad).getByText('Pasif', { exact: true })).toBeVisible()
  await expect(rolEtiketi(page, ad)).toHaveText('Çalışan')
  await satir(page, ad).getByRole('button', { name: 'Aktifleştir' }).click()
  await page.waitForURL('**/kullanicilar?guncellendi=1')
  await expect(satir(page, ad).getByText('Pasif', { exact: true })).toHaveCount(0)
})

/**
 * JavaScript kapalı tarayıcı. Panel bugün JS'siz zaten görünmüyor: açılış
 * perdesi kalkmıyor ve `loading.tsx`'li sayfanın içeriği gizli akış kabında
 * kalıyor (S7'de bulundu, TODOS). Test o iki kabuk sorununu YALNIZ test
 * aracıyla açıyor (sayfa betiği yok) ve sonra sunucunun çizdiği gerçek formu
 * ve gerçek `noscript` kutusunu kullanıyor: gönderilen istek JS'siz
 * tarayıcınınkiyle aynı.
 */
test("JS kapalı: Güncelle aktif; onaysız verme ve kaldırma reddediliyor, noscript kutusuyla kaydediliyor", async ({
  page,
  browser,
}: {
  page: Page
  browser: Browser
}) => {
  await girisYap(page)
  const ad = `S7 JSsiz ${ek()}`
  await calisanAc(page, ad)
  const ctx = await browser.newContext({ javaScriptEnabled: false, storageState: await page.context().storageState() })
  const js = await ctx.newPage()
  const ac = () =>
    js.evaluate(() => {
      for (const el of document.querySelectorAll<HTMLElement>('div[hidden]')) el.hidden = false
      for (const el of document.querySelectorAll<HTMLElement>('.acilis-perde')) el.remove()
    })
  try {
    await js.goto('/kullanicilar')
    await ac()
    const form = rolFormu(js, ad).first()
    await expect(form.getByRole('button', { name: 'Güncelle' })).toBeEnabled()
    await form.locator('input[name="yetkili"]').check()
    await form.getByRole('button', { name: 'Güncelle' }).click()
    await js.waitForURL('**/kullanicilar?hata=AUTHORIZED_STAFF_UNCONFIRMED**')
    await ac()
    await expect(js.getByText('Yetkili çalışan yetkisi kaydedilmedi.', { exact: false }).first()).toBeVisible()
    await expect(rolEtiketi(js, ad).first()).toHaveText('Çalışan')

    const form2 = rolFormu(js, ad).first()
    await form2.locator('input[name="yetkili"]').check()
    await form2.locator('input[type="checkbox"][name="yetkiliOnay"]').check()
    await form2.getByRole('button', { name: 'Güncelle' }).click()
    await js.waitForURL('**/kullanicilar?guncellendi=1')
    await ac()
    await expect(rolEtiketi(js, ad).first()).toHaveText('Yetkili çalışan')

    // Kaldırma: onaysız reddediliyor, kutuyla kaldırılıyor.
    await rolFormu(js, ad).first().locator('input[name="yetkili"]').uncheck()
    await rolFormu(js, ad).first().getByRole('button', { name: 'Güncelle' }).click()
    await js.waitForURL('**/kullanicilar?hata=AUTHORIZED_STAFF_REVOKE_UNCONFIRMED**')
    await ac()
    await expect(js.getByText('Yetkili çalışan yetkisi kaldırılmadı.', { exact: false }).first()).toBeVisible()
    await expect(rolEtiketi(js, ad).first()).toHaveText('Yetkili çalışan')
    const form3 = rolFormu(js, ad).first()
    await form3.locator('input[name="yetkili"]').uncheck()
    await form3.locator('input[type="checkbox"][name="yetkiliOnay"]').check()
    await form3.getByRole('button', { name: 'Güncelle' }).click()
    await js.waitForURL('**/kullanicilar?guncellendi=1')
    await ac()
    await expect(rolEtiketi(js, ad).first()).toHaveText('Çalışan')
  } finally {
    await ctx.close()
  }
})
