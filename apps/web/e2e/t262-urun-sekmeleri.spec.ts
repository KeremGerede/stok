import { type Locator, type Page, expect, test } from '@playwright/test'

/**
 * ============================================================================
 * T262 — SEKMELİ ÜRÜN EKRANI VE STOK İŞLEMİ (Aşama 1)
 *
 * Sınanan: sekmeler arasında geçiş sunucuya gitmiyor; Stok sekmesinden giriş
 * ve çıkış yazılıyor, özet kartları (stok, envanter değeri) sayfa yerinde
 * yenilenince güncelleniyor; yetersiz stokta çıkış formun içinde reddediliyor
 * ve yazılan miktar kalıyor; Geçmiş sekmesi hareketleri gösteriyor; deposuz
 * işletmede Depolar sekmesi boş durumu ve genel envanteri gösteriyor. Çalışan
 * fiyat kartlarını ve sayım kipini görmüyor, giriş/çıkış yapabiliyor.
 * Kurallar kapıda; eylem testleri `server/stock-operation.test.ts`.
 *
 * Yılmaz'da (deposu yok) her koşuda; demo veritabanına yazar (T150).
 * ============================================================================
 */

const YONETICI = { email: 'admin@yilmaz.example', parola: 'admin123' }
const CALISAN = { email: 'ahmet@yilmazkirtasiye.example', parola: 'calisan123' }
const ek = () => Date.now().toString().slice(-7)

async function girisYap(page: Page, hesap: { email: string; parola: string }) {
  await page.goto('/giris')
  await page.fill('input[name="email"]', hesap.email)
  await page.fill('input[name="parola"]', hesap.parola)
  await page.getByRole('button', { name: 'Giriş yap' }).click()
  await page.waitForURL('**/panel')
}

/**
 * Sekmeyi açar. Tıklama hidrasyondan önce düşerse sekme değişmez; seçim
 * görülene kadar yeniden tıklanıyor.
 */
async function sekme(page: Page, ad: string) {
  const tab = page.getByRole('tab', { name: ad })
  await expect(async () => {
    await tab.click()
    await expect(tab).toHaveAttribute('aria-selected', 'true', { timeout: 1_000 })
  }).toPass({ timeout: 20_000 })
}

/** İşlem türünü ve sebebi seçip miktarı yazar (sekme açıkken, yani hidrasyondan sonra). */
async function doldur(islem: Locator, tur: 'Giriş' | 'Çıkış', sebep: string, miktar: string) {
  await islem.getByRole('radio', { name: tur, exact: true }).check()
  await islem.getByRole('radio', { name: sebep, exact: true }).check()
  await expect(islem.getByRole('radio', { name: sebep, exact: true })).toBeChecked()
  await islem.locator('input[name="miktar"]').fill(miktar)
}

test.beforeEach(async ({ page }) => {
  page.on('pageerror', (err) => {
    throw new Error(`Sayfada işlenmemiş hata: ${err.message}`)
  })
})

test('yönetici: sekmeler sunucuya gitmeden değişiyor; giriş/çıkış özet kartlarını güncelliyor', async ({ page }) => {
  const n = ek()
  const sku = `SKM-${n}`
  await girisYap(page, YONETICI)

  await page.goto('/urunler/yeni')
  await page.fill('input[name="barkod"]', `3${n}62`)
  await page.fill('input[name="sku"]', sku)
  await page.fill('input[name="ad"]', `Sekme Ürünü ${n}`)
  await page.fill('input[name="alis"]', '4')
  await page.fill('input[name="satis"]', '6')
  await page.getByRole('button', { name: 'Kaydet' }).click()
  await expect.poll(() => page.url(), { timeout: 15_000 }).toContain('yeni=1')

  const ozet = page.locator('section[aria-label="Özet"]')
  await expect(ozet).toContainText('Toplam stok')
  await expect(ozet).toContainText('Envanter değeri')
  await expect(ozet).toContainText('4,00 ₺')
  await expect(ozet).toContainText('6,00 ₺')
  // Varsayılan sekme Ürün Bilgileri.
  await expect(page.getByRole('tab', { name: 'Ürün Bilgileri' })).toHaveAttribute('aria-selected', 'true')

  // Sekme geçişinde sunucuya istek gitmiyor (belge ya da RSC). Görünür olan
  // bağlantıların önden yüklenmesi (`next-router-prefetch`) sayılmıyor: o sayfa
  // değiştirmiyor.
  await sekme(page, 'Geçmiş')
  const istekler: string[] = []
  page.on('request', (r) => {
    if (r.headers()['next-router-prefetch']) return
    if (['document', 'fetch'].includes(r.resourceType())) istekler.push(r.url())
  })
  await sekme(page, 'Depolar')
  await expect(page.locator('section[aria-label="Depolara göre stok"]')).toContainText('Depo tanımlı değil')
  await expect(page.locator('section[aria-label="Depolara göre stok"]')).toContainText('Genel envanter: 0 adet')
  await sekme(page, 'Stok')
  expect(istekler).toEqual([])
  await expect.poll(() => page.url()).toContain('sekme=stok')

  // Giriş: 5 adet satın alma, fiyat açılıp liste fiyatıyla yazılıyor.
  const islem = page.locator('form[aria-label="Stok işlemi"]')
  await doldur(islem, 'Giriş', 'Satın alma', '5')
  await expect(islem.getByRole('status').first()).toHaveText('0 adet → 5 adet')
  await islem.getByRole('button', { name: '+ Fiyat ekle (isteğe bağlı)' }).click()
  await expect(islem).toContainText('Liste alış fiyatı: 4,00 ₺')
  await islem.locator('input[name="fiyat"]').fill('4')
  await islem.getByRole('button', { name: 'Girişi kaydet' }).click()
  await expect(islem).toContainText('Kaydedildi. Stok 0 adet → 5 adet')
  await expect(ozet).toContainText('5 adet')
  await expect(ozet).toContainText('20,00 ₺')

  // Yetersiz stok: hata formun içinde, yazılan miktar kalıyor.
  await doldur(islem, 'Çıkış', 'Satış', '9')
  await islem.getByRole('button', { name: 'Çıkışı kaydet' }).click()
  await expect(islem.getByRole('alert')).toContainText('9 adet çıkışı yapılamaz')
  await expect(islem.locator('input[name="miktar"]')).toHaveValue('9')

  await islem.locator('input[name="miktar"]').fill('2')
  await islem.getByRole('button', { name: 'Çıkışı kaydet' }).click()
  await expect(islem).toContainText('Kaydedildi. Stok 5 adet → 3 adet')
  await expect(ozet).toContainText('3 adet')
  await expect(ozet).toContainText('12,00 ₺')
  // Hareket fiyatı ürünün fiyatını değiştirmedi.
  await expect(ozet).toContainText('4,00 ₺')

  await sekme(page, 'Geçmiş')
  const gecmis = page.locator('section[aria-label="Son hareketler"]')
  await expect(gecmis.getByRole('cell', { name: 'Satın alma', exact: true })).toHaveCount(1)
  await expect(gecmis.getByRole('cell', { name: 'Satış', exact: true })).toHaveCount(1)
  await expect(gecmis.getByRole('link', { name: 'Tümünü gör' })).toHaveAttribute('href', /\/hareketler\?urun=/)

  // Sayfa yenilenince aynı sekmede kalınıyor.
  await page.reload()
  await expect(page.getByRole('tab', { name: 'Geçmiş' })).toHaveAttribute('aria-selected', 'true')
})

test('çalışan: fiyat kartı ve sayım yok; giriş ve çıkış yapabiliyor', async ({ page }) => {
  await girisYap(page, CALISAN)
  await page.goto('/stok')
  await page.goto((await page.locator('table a[href^="/urunler/"]').first().getAttribute('href'))!)

  const ozet = page.locator('section[aria-label="Özet"]')
  await expect(ozet).toContainText('Toplam stok')
  await expect(ozet).toContainText('Kritik eşik')
  await expect(ozet).toContainText('Son hareket')
  await expect(ozet).not.toContainText('Envanter değeri')
  await expect(ozet).not.toContainText('Alış fiyatı')

  await sekme(page, 'Stok')
  const islem = page.locator('form[aria-label="Stok işlemi"]')
  await expect(islem.getByRole('radio', { name: 'Sayım' })).toHaveCount(0)

  // Net sıfır: 1 giriş, 1 çıkış. Fiyat taşımayan sebepte fiyat alanı açılmıyor.
  await doldur(islem, 'Giriş', 'Diğer giriş', '1')
  await expect(islem.getByRole('button', { name: /Fiyat ekle/ })).toHaveCount(0)
  await islem.getByRole('button', { name: 'Girişi kaydet' }).click()
  await expect(islem).toContainText('Kaydedildi.')
  await doldur(islem, 'Çıkış', 'Diğer çıkış', '1')
  await islem.getByRole('button', { name: 'Çıkışı kaydet' }).click()
  await expect(islem.getByRole('status').filter({ hasText: 'Kaydedildi.' })).toBeVisible()
})
