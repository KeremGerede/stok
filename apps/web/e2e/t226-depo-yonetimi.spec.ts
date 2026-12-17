import { type Page, expect, test } from '@playwright/test'
import { aktarVeOnayla, okuVeOnizle } from './aktarim-adimlari'

/**
 * ============================================================================
 * T226 — DEPO YÖNETİMİ
 *
 * Tarayıcıda sınanan şey core testlerinin göremediği kısım: ekran depoyu açıyor,
 * yeniden adlandırıyor, arşivliyor ve etkinleştiriyor mu; stoklu depoda arşiv
 * düğmesi yerine neden yazıyor mu; arşivli depo seçim listelerinden kalkıyor ve
 * dosya aktarımında bildiriliyor mu; çalışan ekrana ulaşamıyor mu.
 * Kurallar ve yarışlar core'da (`depot-management.test.ts`).
 *
 * Demir Hırdavat çok depolu işletme: her test kendi adlarıyla depo açıyor ve
 * açtığı boş depoyu arşivde bırakıyor. "Son aktif depo" kuralı burada
 * sınanamıyor (işletmede başka depolar var); o core testinde.
 * ============================================================================
 */

test.skip(
  !process.env.CI && process.env.E2E_IZOLE_DB !== '1',
  "Depo açıyor: yalnız izole veritabanında (E2E_IZOLE_DB=1) ya da CI'da koşar (T150)",
)

const YONETICI = { email: 'admin@demir.example', parola: 'admin123' }
const CALISAN = { email: 'fatma@demirhirdavat.example', parola: 'calisan123' }
const ek = () => `${Date.now().toString().slice(-6)}${Math.floor(Math.random() * 90 + 10)}`

async function girisYap(page: Page, hesap: { email: string; parola: string }) {
  await page.goto('/giris')
  await page.fill('input[name="email"]', hesap.email)
  await page.fill('input[name="parola"]', hesap.parola)
  await page.getByRole('button', { name: 'Giriş yap' }).click()
  await page.waitForURL('**/panel')
}

const aktifler = (page: Page) => page.locator('section[aria-label="Aktif depolar"]')
const arsivliler = (page: Page) => page.locator('section[aria-label="Arşivlenen depolar"]')
const satir = (page: Page, ad: string) => aktifler(page).locator(`li[data-depot="${ad}"]`)

async function depoAc(page: Page, ad: string) {
  await page.getByLabel('Depo adı').fill(ad)
  await page.getByRole('button', { name: 'Depoyu aç' }).click()
}

/** Envanter dosyasını seçer ve önizlemeye kadar getirir. */
async function envanterOnizle(page: Page, satirlar: string[]) {
  await page.goto('/stok/envanter')
  await page.setInputFiles('input[type="file"]', {
    name: `t226-${ek()}.csv`,
    mimeType: 'text/csv',
    buffer: Buffer.from(['Malzeme Kodu;Malzeme Adı;Ambar;Envanter Miktarı;Birim', ...satirlar].join('\n'), 'utf-8'),
  })
  await okuVeOnizle(page)
  const onizleme = page.locator('section[aria-label="Önizleme"]')
  await expect(onizleme, 'önizleme gelmedi').toBeVisible({ timeout: 30_000 })
  return onizleme
}

test.beforeEach(async ({ page }) => {
  page.on('pageerror', (err) => {
    throw new Error(`Sayfada işlenmemiş hata: ${err.message}`)
  })
})

test('depo açılıyor, yeniden adlandırılıyor, arşivleniyor ve etkinleştiriliyor; kurallar ekranda', async ({ page }) => {
  const n = ek()
  const ilkAd = `Yönetim ${n}`
  const stoklu = `Ana Depo ${n}`
  const bos = `Boş Depo ${n}`
  const ikinci = `İkinci Depo ${n}`
  const kod = `DYN-${n}`
  await girisYap(page, YONETICI)

  // Menüden gidiliyor.
  await page.getByRole('link', { name: 'Depolar', exact: true }).first().click()
  await page.waitForURL('**/depolar')
  // Başlık İÇERİK alanında aranıyor: üst şerit de menü etiketinden "Depolar"
  // başlığı basıyor. Alan verilmezse seçici, içerik gelmeden bakınca şeridin
  // başlığıyla yeşil yanıyor, içerik gelince iki başlığa uyup kırılıyordu (CI #193).
  await expect(page.locator('#icerik').getByRole('heading', { name: 'Depolar', level: 1 })).toBeVisible()
  await expect(aktifler(page)).toBeVisible()

  // Açma: ad kırpılıp boşlukları teklenerek kaydediliyor.
  await depoAc(page, `  ${ilkAd.replace(' ', '   ')} `)
  await expect(page.getByText('Depo açıldı.')).toBeVisible()
  await expect(satir(page, ilkAd)).toContainText('Stoklu ürün yok')

  // Aynı ad, harf ve boşluk farkıyla ikinci kez açılamıyor.
  await depoAc(page, ilkAd.toLocaleUpperCase('tr-TR'))
  await expect(page.getByRole('alert').filter({ hasText: `"${ilkAd}" adında bir depo zaten var` })).toBeVisible()
  await expect(satir(page, ilkAd)).toHaveCount(1)

  // Yeniden adlandırma.
  await satir(page, ilkAd).getByLabel(`${ilkAd} deposunun yeni adı`).fill(stoklu)
  await satir(page, ilkAd).getByRole('button', { name: 'Yeniden adlandır' }).click()
  await expect(page.getByText('Depo adı değiştirildi.')).toBeVisible()
  await expect(satir(page, stoklu)).toBeVisible()
  await expect(satir(page, ilkAd)).toHaveCount(0)

  await depoAc(page, bos)
  await expect(satir(page, bos)).toBeVisible()
  // Yeni ürün formu depo seçim kutusunu yalnız BİRDEN ÇOK aktif depo varken
  // gösteriyor. Bu depo olmasaydı aşağıdaki seçim listesi kontrolü, işletmede
  // başka testlerin açtığı depolara yaslanırdı: dosya tek başına taze
  // veritabanında koşunca tek aktif depo kalıyor ve kutu hiç basılmıyordu.
  await depoAc(page, ikinci)
  await expect(satir(page, ikinci)).toBeVisible()

  // Elle açılan depo dosya aktarımında TANINIYOR: aynı adla ikincisi açılmıyor.
  let onizleme = await envanterOnizle(page, [`${kod};Depo Yönetim Ürünü;${stoklu.toLocaleLowerCase('tr-TR')};7;AD`])
  await expect(onizleme).not.toContainText('yeni depo')
  // Yeni depo yok: onay bölümü de çıkmıyor (B4).
  await expect(page.getByRole('group', { name: 'Yeni depolar bulundu' })).toHaveCount(0)
  await aktarVeOnayla(page, page.getByRole('button', { name: /satırı uygula/i }))
  await expect(page.locator('section[aria-label="Sonuç"]')).toBeVisible({ timeout: 60_000 })

  // Stoklu depoda arşiv düğmesi yok, neden yazıyor; boş depoda var.
  await page.goto('/depolar')
  await expect(satir(page, stoklu)).toContainText('1 ürün çeşidinde stok var')
  await expect(satir(page, stoklu)).toContainText('Stoğu olan depo arşivlenemez.')
  await expect(satir(page, stoklu).getByText('Arşivle', { exact: true })).toHaveCount(0)

  // Dar ekran: liste yana taşmıyor, işlemler kullanılabiliyor.
  await page.setViewportSize({ width: 375, height: 800 })
  await expect(satir(page, bos).getByRole('button', { name: 'Yeniden adlandır' })).toBeVisible()
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true)
  await page.setViewportSize({ width: 1280, height: 800 })

  // Arşivleme onay istiyor: düğme ancak açıklama açılınca görünüyor.
  await expect(satir(page, bos).getByRole('button', { name: 'Evet, arşivle' })).toBeHidden()
  await satir(page, bos).getByText('Arşivle', { exact: true }).click()
  await expect(satir(page, bos)).toContainText('Geçmiş hareketler silinmez')
  await satir(page, bos).getByRole('button', { name: 'Evet, arşivle' }).click()
  await expect(page.getByText('Depo arşivlendi.')).toBeVisible()
  await expect(satir(page, bos)).toHaveCount(0)
  const arsivSatiri = arsivliler(page).locator(`li[data-depot="${bos}"]`)
  await expect(arsivSatiri).toContainText('Arşivlendi:')

  // Arşivli depo seçim listesinde yok; aktif olan var.
  await page.goto('/urunler/yeni')
  const depoSecimi = page.locator('select[name="depo"]')
  await expect(depoSecimi.locator('option', { hasText: stoklu })).toHaveCount(1)
  await expect(depoSecimi.locator('option', { hasText: ikinci })).toHaveCount(1)
  await expect(depoSecimi.locator('option', { hasText: bos })).toHaveCount(0)

  // Arşivli deponun adı aynı adla yeniden açılamıyor; hata etkinleştirmeyi söylüyor.
  await page.goto('/depolar')
  await depoAc(page, bos)
  const arsivliAd = page.getByRole('alert').filter({ hasText: 'adında arşivlenmiş bir depo var' })
  await expect(arsivliAd).toContainText('yeniden etkinleştirin')

  // Dosyadaki arşivli depo: sessizce etkinleşmiyor, önizleme bildiriyor.
  onizleme = await envanterOnizle(page, [`${kod};Depo Yönetim Ürünü;${bos};3;AD`])
  await expect(onizleme).toContainText(`"${bos}" deposu arşivde`)
  await page.goto('/depolar')
  await expect(arsivSatiri).toBeVisible()

  // Yeniden etkinleştirme, sonra depo yine arşive (işletmede boş aktif depo bırakılmıyor).
  await arsivSatiri.getByRole('button', { name: 'Yeniden etkinleştir' }).click()
  await expect(page.getByText('Depo yeniden etkinleştirildi.')).toBeVisible()
  await expect(satir(page, bos)).toBeVisible()
  await page.goto('/urunler/yeni')
  await expect(depoSecimi.locator('option', { hasText: bos })).toHaveCount(1)
  await page.goto('/depolar')
  await satir(page, bos).getByText('Arşivle', { exact: true }).click()
  await satir(page, bos).getByRole('button', { name: 'Evet, arşivle' }).click()
  await expect(arsivSatiri).toBeVisible()
  await satir(page, ikinci).getByText('Arşivle', { exact: true }).click()
  await satir(page, ikinci).getByRole('button', { name: 'Evet, arşivle' }).click()
  await expect(arsivliler(page).locator(`li[data-depot="${ikinci}"]`)).toBeVisible()
})

test('çalışan Depolar menüsünü görmüyor; adresi yazınca panele dönüyor', async ({ page }) => {
  await girisYap(page, CALISAN)
  await expect(page.getByRole('link', { name: 'Depolar', exact: true })).toHaveCount(0)
  await page.goto('/depolar')
  await page.waitForURL('**/panel')
  await expect(page.locator('section[aria-label="Aktif depolar"]')).toHaveCount(0)
})
