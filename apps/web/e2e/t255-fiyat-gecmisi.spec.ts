import { type Browser, type Page, expect, test } from '@playwright/test'
import { aktarVeOnayla, okuVeOnizle } from './aktarim-adimlari'

/**
 * ============================================================================
 * T255 — ÜRÜN SAYFASINDA FİYAT GEÇMİŞİ SEKMESİ
 *
 * Sınanan: sekme en sağda ve yalnız yöneticide; dosyadan açılan ürünün ilk
 * fiyatları ve formdan yapılan değişiklik doğru tür, eski → yeni, yüzde ve
 * kaynakla görünüyor; 0,00'a inen fiyatta yüzde yok; geçmişi olmayan üründe
 * boş durum; bozuk kimlik hata ekranı değil "Sayfa bulunamadı".
 *
 * ÇALIŞAN: sekme yok, `?sekme=fiyat` Ürün Bilgileri'ne düşüyor ve geçmişe özgü
 * veri sunucu cevabında (HTML ve RSC) HİÇ yok (INV-10). Yalnız görünürlüğe
 * bakmak yetmezdi: sekme içerikleri gizli olsa da istemciye gidiyor.
 *
 * Yılmaz'da her koşuda; kendi sentetik ürünlerini açar (T150).
 * ============================================================================
 */

const YONETICI = { email: 'admin@yilmaz.example', parola: 'admin123' }
const CALISAN = { email: 'ahmet@yilmazkirtasiye.example', parola: 'calisan123' }
const ek = () => `${Date.now().toString().slice(-6)}${Math.floor(Math.random() * 90 + 10)}`
// "Değişiklikler" T245 ile geldi; Fiyat Geçmişi yine en sağda.
const SEKMELER = ['Ürün Bilgileri', 'Stok', 'Depolar', 'Geçmiş', 'Değişiklikler', 'Fiyat Geçmişi']

async function girisYap(page: Page, hesap: { email: string; parola: string }) {
  await page.goto('/giris')
  await page.fill('input[name="email"]', hesap.email)
  await page.fill('input[name="parola"]', hesap.parola)
  await page.getByRole('button', { name: 'Giriş yap' }).click()
  await page.waitForURL('**/panel')
}

/** Ürünü dosyayla açar (kaynak: dosyadan aktarım) ve ürün sayfasının adresini döndürür. */
async function urunAc(page: Page, baslik: string, satir: string, kod: string): Promise<string> {
  await page.goto('/urunler/aktar?tur=mal-kabul')
  await page.setInputFiles('input[type="file"]', {
    name: `t255-${kod}.csv`,
    mimeType: 'text/csv',
    buffer: Buffer.from([baslik, satir].join('\n'), 'utf-8'),
  })
  await okuVeOnizle(page)
  await expect(page.locator('section[aria-label="Önizleme"]'), 'önizleme gelmedi').toBeVisible({ timeout: 30_000 })
  await aktarVeOnayla(page, page.getByRole('button', { name: /satırı aktar/i }))
  await expect(page.locator('section[aria-label="Sonuç"]')).toContainText('Aktarım tamamlandı.', { timeout: 60_000 })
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

/** Formdan fiyat değiştirir (kaynak: elle güncelleme). */
async function fiyatDegistir(page: Page, urun: string, alis: string, satis: string) {
  await page.goto(urun)
  await page.locator('input[name="alis"]').fill(alis)
  await page.locator('input[name="satis"]').fill(satis)
  await page.getByRole('button', { name: 'Kaydet', exact: true }).click()
  await expect(page.getByText('kaydedildi', { exact: false }).first()).toBeVisible({ timeout: 20_000 })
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
  await girisYap(page, hesap)
  return page
}

test.beforeEach(async ({ page }) => {
  page.on('pageerror', (err) => {
    throw new Error(`Sayfada işlenmemiş hata: ${err.message}`)
  })
})

test('yönetici: sekme en sağda; dosya ve form kaynaklı değişiklikler, yüzde ve 0,00 kuralı', async ({ page }) => {
  test.setTimeout(120_000)
  const kod = `T255-${ek()}`
  await girisYap(page, YONETICI)
  const urun = await urunAc(page, 'Stok Kodu;Ürün Adı;Alış Fiyatı;Satış Fiyatı', `${kod};Fiyat Geçmişi ${kod};10;15`, kod)

  await page.goto(urun)
  await expect(page.getByRole('tab')).toHaveText(SEKMELER)

  await sekme(page, 'Fiyat Geçmişi')
  const panel = page.locator('section[aria-label="Fiyat geçmişi"]')
  await expect(panel).toContainText('Güncel alış fiyatı10,00 ₺')
  await expect(panel).toContainText('Güncel satış fiyatı15,00 ₺')
  // Yeni ürünün başlangıç fiyatları: önceki değer yok, yüzde yok.
  const satirlar = panel.locator('tbody tr')
  await expect(satirlar).toHaveCount(2)
  for (const satir of await satirlar.all()) {
    await expect(satir).toContainText('İlk fiyat')
    await expect(satir).toContainText('Dosyadan aktarım')
    await expect(satir).not.toContainText('%')
  }

  // Alış 10 → 12,50 (%25 artış); satış 15 → 0 (yüzde gösterilmez).
  await fiyatDegistir(page, urun, '12,50', '0')
  await page.goto(`${urun}?sekme=fiyat`)
  await expect(page.getByRole('tab', { name: 'Fiyat Geçmişi', exact: true })).toHaveAttribute('aria-selected', 'true')
  await expect(satirlar).toHaveCount(4)
  await expect(panel).toContainText('Güncel alış fiyatı12,50 ₺')
  await expect(panel).toContainText('Güncel satış fiyatı0,00 ₺')

  // En yeni önce: formdan gelen iki satır dosyadan gelenlerin üstünde.
  const elle = satirlar.filter({ hasText: 'Elle güncelleme' })
  await expect(elle).toHaveCount(2)
  await expect(satirlar.nth(0)).toContainText('Elle güncelleme')
  await expect(satirlar.nth(1)).toContainText('Elle güncelleme')
  await expect(satirlar.nth(2)).toContainText('Dosyadan aktarım')

  const alis = elle.filter({ hasText: 'Alış' })
  await expect(alis).toContainText('10,00 ₺')
  await expect(alis).toContainText('12,50 ₺')
  await expect(alis).toContainText('%25,0 arttı')
  await expect(alis).toContainText('▲')
  const satis = elle.filter({ hasText: 'Satış' })
  await expect(satis).toContainText('15,00 ₺')
  await expect(satis).toContainText('0,00 ₺')
  await expect(satis).not.toContainText('%')
  // Kullanıcı sütunu dolu (6. hücre).
  await expect(alis.locator('td').nth(5)).not.toBeEmpty()

  // Klavye: End en sağdaki sekmeye, Home ilkine; kaydedilmemiş alan sekme değişince kalıyor.
  await sekme(page, 'Ürün Bilgileri')
  await page.locator('input[name="satis"]').fill('99')
  await page.getByRole('tab', { name: 'Ürün Bilgileri', exact: true }).focus()
  await page.keyboard.press('End')
  await expect(page.getByRole('tab', { name: 'Fiyat Geçmişi', exact: true })).toBeFocused()
  await expect(page).toHaveURL(/sekme=fiyat/)
  await page.keyboard.press('Home')
  await expect(page.getByRole('tab', { name: 'Ürün Bilgileri', exact: true })).toBeFocused()
  await expect(page.locator('input[name="satis"]')).toHaveValue('99')

  // Dar ekran: sekme erişilebilir, sayfa yatay kaymıyor (tablo kendi içinde kayar).
  await page.setViewportSize({ width: 375, height: 812 })
  await page.goto(`${urun}?sekme=fiyat`)
  // Şerit yatay kayıyor; seçili sekme ekran dışında kalmamalı.
  await expect(page.getByRole('tab', { name: 'Fiyat Geçmişi', exact: true })).toBeInViewport()
  await expect(panel).toContainText('%25,0 arttı')
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth),
    'ürün sayfası dar ekranda yatay kayıyor',
  ).toBeLessThanOrEqual(0)
})

test('çalışan: sekme yok, adres Ürün Bilgileri\'ne düşüyor, geçmiş verisi sunucu cevabında yok (INV-10)', async ({
  page,
  browser,
}) => {
  test.setTimeout(120_000)
  const kod = `T255C-${ek()}`
  await girisYap(page, YONETICI)
  // Ayırt edici fiyatlar: eski değerler (7391,37 ve 8642,19) formdan değişince YALNIZ geçmişte kalıyor.
  const urun = await urunAc(page, 'Stok Kodu;Ürün Adı;Alış Fiyatı;Satış Fiyatı', `${kod};Gizli Geçmiş ${kod};7391,37;8642,19`, kod)
  await fiyatDegistir(page, urun, '7400', '8700')

  // Olumlu kontrol: aynı arama yöneticinin cevabında veriyi BULUYOR; bulmasaydı
  // çalışan için "yok" sonucu hiçbir şey kanıtlamazdı.
  const yoneticiCevabi = await hamCevaplar(page, `${urun}?sekme=fiyat`)
  for (const iz of ['7.391,37', '8.642,19', 'Elle güncelleme', 'Dosyadan aktarım', 'Güncel alış fiyatı']) {
    expect(yoneticiCevabi, `yönetici cevabında "${iz}" yok: kontrol geçersiz`).toContain(iz)
  }

  const calisan = await yeniOturum(browser, CALISAN)
  calisan.on('pageerror', (err) => {
    throw new Error(`Sayfada işlenmemiş hata: ${err.message}`)
  })
  await calisan.goto(`${urun}?sekme=fiyat`)
  await expect(calisan.getByRole('tab')).toHaveText(SEKMELER.slice(0, 4))
  await expect(calisan.getByRole('tab', { name: 'Ürün Bilgileri', exact: true })).toHaveAttribute('aria-selected', 'true')
  await expect(calisan.locator('section[aria-label="Fiyat geçmişi"]')).toHaveCount(0)
  // Klavye yalnız sunulan sekmeler arasında: End "Geçmiş"te duruyor.
  await calisan.getByRole('tab', { name: 'Ürün Bilgileri', exact: true }).focus()
  await calisan.keyboard.press('End')
  await expect(calisan.getByRole('tab', { name: 'Geçmiş', exact: true })).toBeFocused()

  const calisanCevabi = await hamCevaplar(calisan, `${urun}?sekme=fiyat`)
  // Çıplak "7391" aranmıyor: kimliklerin onaltılık metninde rastlantıyla geçebilir.
  for (const iz of ['7.391,37', '7391.37', '8.642,19', '8642.19', 'Elle güncelleme', 'Dosyadan aktarım', 'Güncel alış fiyatı', 'Fiyat Geçmişi']) {
    expect(calisanCevabi, `çalışanın cevabında "${iz}" var`).not.toContain(iz)
  }
  await calisan.context().close()
})

test('geçmişi olmayan üründe boş durum; bozuk kimlik hata ekranı değil "bulunamadı"', async ({ page }) => {
  test.setTimeout(90_000)
  const kod = `T255B-${ek()}`
  await girisYap(page, YONETICI)
  const urun = await urunAc(page, 'Stok Kodu;Ürün Adı', `${kod};Fiyatsız ${kod}`, kod)

  await page.goto(`${urun}?sekme=fiyat`)
  const panel = page.locator('section[aria-label="Fiyat geçmişi"]')
  await expect(panel).toContainText('Bu ürünün kayıtlı fiyat değişikliği yok.')
  await expect(panel).toContainText('Güncel alış fiyatıGirilmemiş')
  await expect(panel.locator('table')).toHaveCount(0)

  // Durum kodu 404 beklenmiyor: sayfa akışla (loading.tsx) başladığı için Next
  // "bulunamadı" ekranını 200 ile gönderiyor. Sınanan, 500 ve hata ekranı olmaması.
  for (const adres of ['/urunler/uuid-degil?sekme=fiyat', '/urunler/00000000-0000-4000-8000-000000000000?sekme=fiyat']) {
    const cevap = await page.goto(adres)
    expect(cevap?.status(), adres).toBeLessThan(500)
    await expect(page.getByRole('heading', { name: 'Sayfa bulunamadı' }), adres).toBeVisible()
    await expect(page.getByText('Bu ekran yüklenemedi')).toHaveCount(0)
  }
})
