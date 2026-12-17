import { type Browser, type Page, expect, test } from '@playwright/test'

/**
 * ============================================================================
 * YETKİLİ ÇALIŞAN — gerçek tarayıcıda (C mimarisi, Dilim B)
 *
 * Yönetici kendi açtığı bir çalışana yetki verir; çalışan aynı oturumla
 * operasyon ekranlarına ulaşır, yasaklı ekranlar kapalı kalır. Yönetici
 * yetkiyi kaldırınca çalışanın AÇIK ekrandan gönderdiği bir sonraki istek
 * reddedilir ve yöneticiye yönlendiren metin görünür; yeniden giriş yok.
 *
 * Demo hesabı Ahmet'e DOKUNULMUYOR: öteki specler onu düz çalışan sayıyor.
 * Kullanıcı ve ürün bu spec'e özgü (benzersiz e-posta ve stok kodu).
 * ============================================================================
 */

const YONETICI = { email: 'admin@yilmaz.example', parola: 'admin123' }
const DAMGA = Date.now()
const YENI = { ad: `E2E Yetkili ${DAMGA}`, email: `yetkili-${DAMGA}@yilmaz.example`, parola: 'yetkili-123' }
const URUN = { sku: `YC-${DAMGA}`, ad: `Yetkili ürün ${DAMGA}`, barkod: `869${String(DAMGA).slice(-10)}` }
const YETKI_YOK =
  'Bu işlemi gerçekleştirmek için gerekli yetkiye sahip değilsiniz. Yetkileriniz hakkında yöneticinizle iletişime geçebilirsiniz.'

async function girisYap(page: Page, hesap: { email: string; parola: string }) {
  await page.goto('/giris')
  await page.fill('input[name="email"]', hesap.email)
  await page.fill('input[name="parola"]', hesap.parola)
  await page.getByRole('button', { name: 'Giriş yap' }).click()
  await page.waitForURL('**/panel')
}

/** Sunucu eylemi düğmesi React bağlamadan basılırsa gönderim olmuyor (faz10-fiyat notu). */
async function hidrasyonBekle(page: Page, secici = 'form[action]') {
  await page.waitForFunction(
    (s) => {
      const el = document.querySelector(s)
      return !!el && Object.keys(el).some((k) => k.startsWith('__reactFiber$'))
    },
    secici,
    { timeout: 20_000 },
  )
}

async function yeniSayfa(browser: Browser, hesap: { email: string; parola: string }) {
  const page = await (await browser.newContext()).newPage()
  await girisYap(page, hesap)
  return page
}

const kenarMenu = (page: Page) => page.locator('aside nav[aria-label="Ana gezinme"]')
const kullaniciSatiri = (page: Page) => page.locator('li', { hasText: YENI.ad })
// Satırın tamamı değil: satırdaki onay kutusunun etiketi de "Yetkili çalışan" yazıyor.
const rolEtiketi = (page: Page) => kullaniciSatiri(page).locator('div').first().locator('span').nth(1)
const yetkiKutusu = (page: Page) => kullaniciSatiri(page).locator('input[name="yetkili"]')

async function yetkiAyarla(admin: Page, acik: boolean) {
  await admin.goto('/kullanicilar')
  await hidrasyonBekle(admin)
  const form = kullaniciSatiri(admin).locator('form', { has: admin.locator('select[name="rol"]') })
  await form.locator('input[name="yetkili"]').setChecked(acik)
  await form.getByRole('button', { name: 'Güncelle' }).click()
  // K13 (S7): yetki verirken de kaldırırken de onay penceresi.
  await admin
    .getByRole('dialog')
    .getByRole('button', { name: acik ? 'Onayla ve kaydet' : 'Yetkiyi kaldır' })
    .click()
  await admin.waitForURL('**/kullanicilar?guncellendi=1')
}

test.describe.serial('yetkili çalışan', () => {
  let admin: Page
  let calisan: Page

  test.afterAll(async () => {
    await admin?.context().close()
    await calisan?.context().close()
  })

  test('yönetici yetkili çalışan ekliyor; listede rol etiketi', async ({ browser }) => {
    admin = await yeniSayfa(browser, YONETICI)
    await admin.goto('/kullanicilar')
    await hidrasyonBekle(admin)
    const form = admin.locator('form', { has: admin.getByRole('heading', { name: 'Yeni kullanıcı' }) })
    await form.locator('input[name="ad"]').fill(YENI.ad)
    await form.locator('input[name="email"]').fill(YENI.email)
    await form.locator('input[name="parola"]').fill(YENI.parola)
    await form.locator('input[name="yetkili"]').check()
    await form.getByRole('button', { name: 'Kullanıcıyı ekle' }).click()
    await admin.getByRole('dialog').getByRole('button', { name: 'Onayla ve kaydet' }).click()
    await admin.waitForURL('**/kullanicilar?eklendi=1')
    await expect(rolEtiketi(admin)).toHaveText('Yetkili çalışan')
    await expect(yetkiKutusu(admin)).toBeChecked()
  })

  test('masaüstü: operasyon ekranları açık; Kullanıcılar, Sağlık ve veri temizleme kapalı', async ({ browser }) => {
    calisan = await yeniSayfa(browser, YENI)
    const menu = kenarMenu(calisan)
    await expect(menu.getByRole('link', { name: 'Depolar' })).toBeVisible()
    // Tedarikçiler ve Raporlar yetkiden değil, ilk yayında gizli olduğu için yok (PRD-33).
    for (const ad of ['Kullanıcılar', 'Sağlık', 'Tedarikçiler', 'Raporlar']) {
      await expect(menu.getByRole('link', { name: ad })).toHaveCount(0)
    }
    await expect(calisan.locator('aside')).toContainText('Yetkili çalışan')

    // Panel (S4): stok değeri `price:read` ile görünür; sağlık kapısı
    // `user:manage` istediği için bağlantı ve başarısız iş uyarısı yok.
    await expect(calisan.getByText('Stoktaki değer')).toBeVisible()
    await expect(calisan.locator('a[href="/saglik"]')).toHaveCount(0)
    await expect(calisan.getByText(/arka plan işi/)).toHaveCount(0)
    expect(await calisan.content()).not.toContain('href="/saglik"')

    // Doğrudan adres: sayfanın kendi kontrolü yönlendiriyor.
    await calisan.goto('/kullanicilar')
    await calisan.waitForURL('**/panel')
    await calisan.goto('/saglik')
    await calisan.waitForURL('**/panel')

    await calisan.goto('/ayarlar')
    await expect(calisan.getByRole('button', { name: 'Tüm Verileri Temizle' })).toHaveCount(0)

    await calisan.goto('/depolar')
    await expect(calisan).toHaveURL(/\/depolar$/)

    // Stok eylem satırı (S5): içeri ve dışarı aktarım ile ürün tanımı açık.
    await calisan.goto('/stok')
    const bant = calisan.locator('main section').first()
    await expect(bant.getByRole('link', { name: 'Dosyadan Aktar' })).toBeVisible()
    await expect(bant.getByText(/Excel'e aktar|Raporu hazırla/)).toBeVisible()
    await expect(bant.getByRole('link', { name: '+ Yeni ürün' })).toBeVisible()

    await calisan.goto('/tedarikciler')
    await calisan.waitForURL('**/panel')
  })

  test('barkodla yeni ürün açıyor, ürünü düzenleyebiliyor ve alış fiyatını görüyor', async () => {
    // Barkod Oku'nun "Yeni ürün oluştur" bağlantısının hedefi (barkod-oku.spec kamerayı sürüyor).
    await calisan.goto(`/urunler/yeni?barkod=${URUN.barkod}`)
    await hidrasyonBekle(calisan)
    await expect(calisan.locator('input[name="barkod"]')).toHaveValue(URUN.barkod)
    await calisan.fill('input[name="sku"]', URUN.sku)
    await calisan.fill('input[name="ad"]', URUN.ad)
    await calisan.fill('input[name="alis"]', '10')
    await calisan.getByRole('button', { name: 'Kaydet' }).click()
    await calisan.waitForURL('**/urunler/*?yeni=1')
    await expect(calisan.getByRole('button', { name: 'Ürünü arşivle' })).toBeVisible()

    await calisan.goto(`/stok?ara=${encodeURIComponent(URUN.sku)}`)
    await expect(calisan.getByRole('button', { name: /^Alış fiyatı: .*düzenle$/ })).toBeVisible()
  })

  test('dar ekran Menü: yönetimde yalnız Ayarlar (Raporlar gizli, PRD-33)', async () => {
    await calisan.setViewportSize({ width: 375, height: 812 })
    await calisan.goto('/panel')
    await calisan.getByRole('button', { name: 'Menü', exact: true }).click()
    const panel = calisan.getByRole('dialog', { name: 'Menü' })
    await expect(panel).toContainText('Yetkili çalışan')
    const bolum = (baslik: string) => panel.locator('section', { has: calisan.getByRole('heading', { name: baslik }) })
    await expect(bolum('Stok ve operasyon').getByRole('link')).toHaveText([
      'Giriş / Çıkış',
      'Kategoriler',
      'Depolar',
    ])
    await expect(bolum('Yönetim').getByRole('link')).toHaveText(['Ayarlar'])
    await calisan.setViewportSize({ width: 1280, height: 720 })
  })

  test('yetki kaldırılınca açık ekrandaki işlem reddediliyor, bildirim görünüyor; yeniden giriş yok', async () => {
    await calisan.goto(`/stok?ara=${encodeURIComponent(URUN.sku)}`)
    await hidrasyonBekle(calisan, 'table button')
    await calisan.getByRole('button', { name: /^Alış fiyatı: .*düzenle$/ }).click()
    await calisan.getByLabel('Alış fiyatı (₺)').fill('12')

    // Çalışan formu açıkken yönetici yetkiyi kaldırıyor.
    await yetkiAyarla(admin, false)
    await expect(rolEtiketi(admin)).toHaveText('Çalışan')
    await expect(yetkiKutusu(admin)).not.toBeChecked()

    await calisan.getByRole('button', { name: 'Kaydet' }).click()
    await expect(calisan.locator('p[role="alert"]')).toHaveText(YETKI_YOK)

    // Aynı oturum: menü ve ekranlar artık düz çalışan. Sınayıcı ekran
    // Depolar: Tedarikçiler ilk yayında gizli (PRD-33).
    await calisan.goto('/depolar')
    await calisan.waitForURL('**/panel')
    await expect(kenarMenu(calisan).getByRole('link', { name: 'Depolar' })).toHaveCount(0)
    await expect(calisan.locator('aside')).toContainText('Çalışan')
    await expect(calisan.locator('aside')).not.toContainText('Yetkili çalışan')
  })

  test('mevcut çalışana yetki yeniden veriliyor; aynı oturum yeniden giriş olmadan ulaşıyor', async () => {
    await yetkiAyarla(admin, true)
    await expect(rolEtiketi(admin)).toHaveText('Yetkili çalışan')
    await expect(yetkiKutusu(admin)).toBeChecked()

    await calisan.goto('/depolar')
    await expect(calisan).toHaveURL(/\/depolar$/)
    await expect(kenarMenu(calisan).getByRole('link', { name: 'Depolar' })).toBeVisible()
  })
})
