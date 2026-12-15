import { type Browser, type Locator, type Page, expect, test } from '@playwright/test'
import { aktarVeOnayla, okuVeOnizle } from './aktarim-adimlari'

/**
 * ============================================================================
 * T245 — ÜRÜN SAYFASINDA "DEĞİŞİKLİKLER" SEKMESİ
 *
 * Sınanan: sekme Geçmiş ile Fiyat Geçmişi arasında ve yalnız yöneticide; ürünün
 * oluşturulması, formdan birlikte değişen alanlar (tek işlem), barkod ekleme ve
 * kaldırma, arşivleme ve arşivden çıkarma, dosyadan aktarım ve çalışanın eşik
 * değişikliği doğru kullanıcı, kaynak, eski ve yeni değerle görünüyor. Fiyat
 * değişikliği burada DEĞİL, Fiyat Geçmişi'nde. Geçmişi olmayan üründe boş durum.
 *
 * ÇALIŞAN: sekme yok, `?sekme=degisiklik` Ürün Bilgileri'ne düşüyor ve geçmişe
 * özgü veri sunucu cevabında (HTML ve RSC) HİÇ yok. Yalnız görünürlüğe bakmak
 * yetmezdi: sekme içerikleri gizli olsa da istemciye gidiyor.
 *
 * Yılmaz'da her koşuda; kendi sentetik ürünlerini açar (T150).
 * ============================================================================
 */

const YONETICI = { email: 'admin@yilmaz.example', parola: 'admin123' }
const CALISAN = { email: 'ahmet@yilmazkirtasiye.example', parola: 'calisan123' }
const ek = () => `${Date.now().toString().slice(-6)}${Math.floor(Math.random() * 90 + 10)}`
const SEKMELER = ['Ürün Bilgileri', 'Stok', 'Depolar', 'Geçmiş', 'Değişiklikler', 'Fiyat Geçmişi']

async function girisYap(page: Page, hesap: { email: string; parola: string }) {
  await page.goto('/giris')
  await page.fill('input[name="email"]', hesap.email)
  await page.fill('input[name="parola"]', hesap.parola)
  await page.getByRole('button', { name: 'Giriş yap' }).click()
  await page.waitForURL('**/panel')
}

/** Mal Kabul dosyası yükler ve aktarımı tamamlar (kaynak: dosyadan aktarım). */
async function dosyaAktar(page: Page, satirlar: string[], ad: string) {
  await page.goto('/urunler/aktar?tur=mal-kabul')
  await page.setInputFiles('input[type="file"]', {
    name: `t245-${ad}.csv`,
    mimeType: 'text/csv',
    buffer: Buffer.from(satirlar.join('\n'), 'utf-8'),
  })
  await okuVeOnizle(page)
  await expect(page.locator('section[aria-label="Önizleme"]'), 'önizleme gelmedi').toBeVisible({ timeout: 30_000 })
  await aktarVeOnayla(page, page.getByRole('button', { name: /satırı aktar/i }))
  await expect(page.locator('section[aria-label="Sonuç"]')).toContainText('Aktarım tamamlandı.', { timeout: 60_000 })
}

async function urunAdresi(page: Page, kod: string): Promise<string> {
  await page.goto(`/stok?ara=${encodeURIComponent(kod)}`)
  return (await page.locator('table a[href^="/urunler/"]').first().getAttribute('href'))!.split('?')[0]!
}

/** Sekmeyi açar; tıklama hidrasyondan önce düşerse seçim görülene kadar yeniden tıklanıyor. */
async function sekme(page: Page, ad: string) {
  const tab = page.getByRole('tab', { name: ad, exact: true })
  await expect(async () => {
    await tab.click()
    await expect(tab).toHaveAttribute('aria-selected', 'true', { timeout: 1_000 })
  }).toPass({ timeout: 20_000 })
}

const panel = (page: Page): Locator => page.locator('section[aria-label="Değişiklikler"]')
/** İşlemler, en yeni üstte. */
const islemler = (page: Page): Locator => panel(page).locator('ol > li')

async function degisiklikleriAc(page: Page, urun: string) {
  await page.goto(`${urun}?sekme=degisiklik`)
  await expect(page.getByRole('tab', { name: 'Değişiklikler', exact: true })).toHaveAttribute('aria-selected', 'true')
}

async function formuKaydet(page: Page) {
  await page.getByRole('button', { name: 'Kaydet', exact: true }).click()
  await expect(page.getByText('Değişiklikler kaydedildi.')).toBeVisible({ timeout: 20_000 })
}

/** Aynı oturumla ham sunucu cevabı: HTML ve RSC. Gizli panelin içeriği de burada görünür. */
async function hamCevaplar(page: Page, adres: string): Promise<string> {
  const html = await page.request.get(adres)
  expect(html.status()).toBe(200)
  const rsc = await page.request.get(adres, { headers: { RSC: '1' } })
  expect(rsc.status()).toBe(200)
  return `${await html.text()}\n${await rsc.text()}`
}

async function yeniOturum(browser: Browser, hesap: { email: string; parola: string }): Promise<Page> {
  const context = await browser.newContext({ locale: 'tr-TR', timezoneId: 'Europe/Istanbul' })
  const page = await context.newPage()
  page.on('pageerror', (err) => {
    throw new Error(`Sayfada işlenmemiş hata: ${err.message}`)
  })
  await girisYap(page, hesap)
  return page
}

test.beforeEach(async ({ page }) => {
  page.on('pageerror', (err) => {
    throw new Error(`Sayfada işlenmemiş hata: ${err.message}`)
  })
})

test('yönetici: oluşturma, form, barkod ve arşiv değişiklikleri; fiyat ayrı sekmede', async ({ page }, testInfo) => {
  test.setTimeout(180_000)
  const kod = `T245-${ek()}`
  const barkod = `869${ek()}01`
  await girisYap(page, YONETICI)
  await dosyaAktar(page, ['Stok Kodu;Ürün Adı;Kategori;Satış Fiyatı', `${kod};Değişiklik Ürünü ${kod};EskiKat${kod};15`], kod)
  const urun = await urunAdresi(page, kod)

  // Sekme sırası ve dosyadan oluşturma olayı.
  await degisiklikleriAc(page, urun)
  await expect(page.getByRole('tab')).toHaveText(SEKMELER)
  await expect(islemler(page)).toHaveCount(1)
  await expect(islemler(page).first()).toContainText('Ürün oluşturuldu')
  await expect(islemler(page).first()).toContainText('Dosyadan aktarım')
  await expect(islemler(page).first()).toContainText('Yılmaz Kırtasiye Deposu Yöneticisi')
  // Alan başına başlangıç satırı yok: kategori ilk değeriyle geçmişe girmedi.
  await expect(panel(page)).not.toContainText(`EskiKat${kod}`)

  // FORM: ad, kategori ve kritik eşik birlikte; marka boşken dolduruluyor; fiyat da değişiyor.
  await page.goto(urun)
  await page.locator('input[name="ad"]').fill(`Yeni Ad ${kod}`)
  await page.locator('input[name="kategori"]').fill(`YeniKat${kod}`)
  await page.locator('input[name="marka"]').fill(`Marka${kod}`)
  await page.locator('form:has(input[name="ad"]) input[name="minStok"]').fill('7,5')
  await page.locator('input[name="satis"]').fill('18')
  await formuKaydet(page)

  await degisiklikleriAc(page, urun)
  await expect(islemler(page)).toHaveCount(2)
  const form = islemler(page).first()
  await expect(form).toContainText('Elle güncelleme')
  await expect(form.locator('ul > li')).toHaveText([
    `Ürün adı: Değişiklik Ürünü ${kod} →  yerine Yeni Ad ${kod}`,
    `Kategori: EskiKat${kod} →  yerine YeniKat${kod}`,
    `Marka: — →  yerine Marka${kod}`,
    /^Kritik eşik: .+ → {2}yerine 7,5$/,
  ])
  // Fiyat burada yok; ayrı sekmede olduğu söyleniyor ve orada görünüyor.
  await expect(panel(page)).not.toContainText('18,00')
  await expect(panel(page)).toContainText('Fiyat değişiklikleri “Fiyat Geçmişi” sekmesinde.')
  await sekme(page, 'Fiyat Geçmişi')
  await expect(page.locator('section[aria-label="Fiyat geçmişi"] tbody tr').first()).toContainText('18,00 ₺')
  await page.screenshot({ path: testInfo.outputPath('degisiklikler-form.png'), fullPage: true })

  // Aynı değerlerle yeniden kaydetmek kayıt üretmiyor.
  await page.goto(urun)
  await formuKaydet(page)
  await degisiklikleriAc(page, urun)
  await expect(islemler(page)).toHaveCount(2)

  // BARKOD: koli ekleme ve kaldırma.
  await page.goto(urun)
  await page.locator('input[name="barkod"]').fill(barkod)
  await page.locator('select[name="tur"]').selectOption('CASE')
  await page.locator('input[name="carpan"]').fill('12')
  await page.getByRole('button', { name: 'Barkod ekle', exact: true }).click()
  await expect(page.getByText('Barkod eklendi.')).toBeVisible({ timeout: 20_000 })
  await page.locator('section[aria-label="Barkodlar"] li', { hasText: barkod }).getByRole('button', { name: 'Kaldır' }).click()
  await expect(page.locator('section[aria-label="Barkodlar"] li', { hasText: barkod })).toContainText('kaldırıldı', {
    timeout: 20_000,
  })

  // ARŞİV: al ve geri çıkar.
  await page.getByRole('button', { name: 'Ürünü arşivle', exact: true }).click()
  await expect(page.getByRole('button', { name: 'Arşivden çıkar', exact: true })).toBeVisible({ timeout: 20_000 })
  await page.getByRole('button', { name: 'Arşivden çıkar', exact: true }).click()
  await expect(page.getByRole('button', { name: 'Ürünü arşivle', exact: true })).toBeVisible({ timeout: 20_000 })

  await degisiklikleriAc(page, urun)
  await expect(islemler(page)).toHaveCount(6)
  await expect(islemler(page).locator('ul')).toHaveText([
    'Arşiv durumu: Arşivli →  yerine Aktif',
    'Arşiv durumu: Aktif →  yerine Arşivli',
    `Barkod kaldırıldı: ${barkod} (Koli)`,
    `Barkod eklendi: ${barkod} (Koli)`,
    /^Ürün adı: /,
    'Ürün oluşturuldu',
  ])
  await page.screenshot({ path: testInfo.outputPath('degisiklikler-masaustu.png'), fullPage: true })
})

test('dosyadan aktarım mevcut ürünün değişikliğini aktarım kaynağıyla yazıyor', async ({ page }) => {
  test.setTimeout(150_000)
  const kod = `T245-D-${ek()}`
  await girisYap(page, YONETICI)
  await page.goto('/urunler/yeni')
  await page.locator('input[name="sku"]').fill(kod)
  await page.locator('input[name="ad"]').fill(`Dosya Ürünü ${kod}`)
  await page.getByRole('button', { name: 'Kaydet' }).click()
  await page.waitForURL(/\/urunler\/[0-9a-f-]{36}/)
  const urun = new URL(page.url()).pathname

  await dosyaAktar(page, ['Stok Kodu;Ürün Adı;Marka', `${kod};Dosya Ürünü ${kod};DosyaMarka${kod}`], kod)

  await degisiklikleriAc(page, urun)
  await expect(islemler(page)).toHaveCount(2)
  await expect(islemler(page).first()).toContainText('Dosyadan aktarım')
  await expect(islemler(page).first().locator('ul > li')).toHaveText([`Marka: — →  yerine DosyaMarka${kod}`])
  // Formdan açılan ürünün oluşturma olayı "Elle güncelleme" kaynağıyla.
  await expect(islemler(page).last()).toContainText('Ürün oluşturuldu')
  await expect(islemler(page).last()).toContainText('Elle güncelleme')
})

test('çalışanın eşik değişikliği yönetici geçmişinde; çalışana sekme ve veri gitmiyor', async ({ page, browser }) => {
  test.setTimeout(150_000)
  const kod = `T245-C-${ek()}`
  const iz = `GizliKat${kod}`
  await girisYap(page, YONETICI)
  await dosyaAktar(page, ['Stok Kodu;Ürün Adı;Kategori;Kritik Seviye', `${kod};Eşik Ürünü ${kod};${iz};10`], kod)
  const urun = await urunAdresi(page, kod)
  // Kategori değişiyor: eski değer bundan sonra YALNIZ geçmişte.
  await page.goto(urun)
  await page.locator('input[name="kategori"]').fill(`Açık${kod}`)
  await formuKaydet(page)

  const calisan = await yeniOturum(browser, CALISAN)
  await calisan.goto(urun)
  await calisan.locator('form[aria-label="Kritik eşik"] input[name="minStok"]').fill('0')
  await calisan.getByRole('button', { name: 'Eşiği kaydet' }).click()
  await expect(calisan.getByText('Kritik eşik kaydedildi.')).toBeVisible({ timeout: 20_000 })

  // Çalışan: sekme yok, adresle de açılmıyor, klavye sunulan sekmelerde kalıyor.
  await calisan.goto(`${urun}?sekme=degisiklik`)
  await expect(calisan.getByRole('tab')).toHaveText(SEKMELER.slice(0, 4))
  await expect(calisan.getByRole('tab', { name: 'Ürün Bilgileri', exact: true })).toHaveAttribute('aria-selected', 'true')
  await expect(panel(calisan)).toHaveCount(0)
  const calisanCevabi = await hamCevaplar(calisan, `${urun}?sekme=degisiklik`)
  for (const sizinti of [iz, 'Ürün oluşturuldu', 'Dosyadan aktarım', 'Elle güncelleme', 'Değişiklikler']) {
    expect(calisanCevabi, `çalışanın cevabında "${sizinti}" var`).not.toContain(sizinti)
  }
  await calisan.context().close()

  // Yönetici: çalışanın değişikliği adıyla; denetim izleri yönetici cevabında VAR (kontrol geçerli).
  await degisiklikleriAc(page, urun)
  await expect(islemler(page)).toHaveCount(3)
  await expect(islemler(page).first()).toContainText('Ahmet Şahin')
  await expect(islemler(page).first().locator('ul > li')).toHaveText(['Kritik eşik: 10 →  yerine 0'])
  const yoneticiCevabi = await hamCevaplar(page, `${urun}?sekme=degisiklik`)
  for (const kanit of [iz, 'Ürün oluşturuldu', 'Dosyadan aktarım', 'Elle güncelleme']) {
    expect(yoneticiCevabi, `yönetici cevabında "${kanit}" yok: kontrol geçersiz`).toContain(kanit)
  }
})

test('boş durum, klavye ve 375 px: uzun değer yatay taşırmıyor', async ({ page }, testInfo) => {
  test.setTimeout(150_000)
  await girisYap(page, YONETICI)

  // Seed ürünü kayıt altına alınmadan önce açıldı: geçmişi yok, uydurulmuyor.
  const eski = await urunAdresi(page, 'YIL-0012')
  await degisiklikleriAc(page, eski)
  await expect(panel(page)).toContainText('Bu ürünün kayıtlı değişikliği yok.')
  await expect(islemler(page)).toHaveCount(0)

  // Klavye: Geçmiş'ten sağ ok Değişiklikler'e, bir daha Fiyat Geçmişi'ne.
  // Ok tuşu SEÇİLİ sekmeden ilerliyor; bu yüzden önce Geçmiş seçiliyor.
  await sekme(page, 'Geçmiş')
  await page.keyboard.press('ArrowRight')
  await expect(page.getByRole('tab', { name: 'Değişiklikler', exact: true })).toBeFocused()
  await expect(page.getByRole('tab', { name: 'Değişiklikler', exact: true })).toHaveAttribute('aria-selected', 'true')
  await expect(panel(page)).toBeVisible()
  await page.keyboard.press('ArrowRight')
  await expect(page.getByRole('tab', { name: 'Fiyat Geçmişi', exact: true })).toBeFocused()

  // Boşluksuz 200 karakterlik ad: en kötü durum, satır içinde kırılmalı.
  const kod = `T245-U-${ek()}`
  const uzun = `${'UZUNURUNADI'.repeat(17)}${kod}`.slice(0, 200)
  await page.goto('/urunler/yeni')
  await page.locator('input[name="sku"]').fill(kod)
  await page.locator('input[name="ad"]').fill(`Kısa ${kod}`)
  await page.getByRole('button', { name: 'Kaydet' }).click()
  await page.waitForURL(/\/urunler\/[0-9a-f-]{36}/)
  const urun = new URL(page.url()).pathname
  await page.locator('input[name="ad"]').fill(uzun)
  await page.locator('input[name="kategori"]').fill(`${'UZUNKATEGORI'.repeat(8)}`)
  await formuKaydet(page)

  await page.setViewportSize({ width: 375, height: 812 })
  await degisiklikleriAc(page, urun)
  await expect(islemler(page).first()).toContainText(uzun)
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth),
    'sayfa 375 px genişlikte yatay taşıyor',
  ).toBeLessThanOrEqual(0)
  // Panel de kendi içinde taşmıyor: değerler kırılıyor, yatay kaydırma yok.
  expect(await panel(page).evaluate((el) => el.scrollWidth - el.clientWidth), 'panel yatay taşıyor').toBeLessThanOrEqual(0)
  // Seçili sekme dar şeritte görünür alanda.
  await expect(page.getByRole('tab', { name: 'Değişiklikler', exact: true })).toBeInViewport()
  await page.screenshot({ path: testInfo.outputPath('degisiklikler-375.png'), fullPage: true })
})
