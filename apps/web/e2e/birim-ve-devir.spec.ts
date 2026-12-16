import { type Page, expect, test } from '@playwright/test'
import { aktarVeOnayla, okuVeOnizle } from './aktarim-adimlari'

/**
 * ============================================================================
 * WS-B — BİRİM HASSASİYETİ (T130) VE İÇE AKTARMADA MAL KABULÜ (PRD-26; eskiden
 * açılış stoğu, T128)
 *
 * Her test kendi sentetik ürününü içe aktarmayla yaratıyor: demo ürünlerinin
 * stoğu ve birimi başka testlerce değişebiliyor. Yılmaz deposuz işletme: mal
 * kabulü depo seçimi istemiyor (çok depoda seçim ekranı Dilim 3).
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

async function adresBekle(page: Page, parca: string) {
  await expect
    .poll(() => decodeURIComponent(page.url()), { message: `adres '${parca}' içermiyor`, timeout: 15_000 })
    .toContain(parca)
}

/** Sunucu eylemli form React'e bağlanmadan tıklanırsa hiçbir şey olmuyor (faz10-fiyat.spec.ts). */
async function hidrasyonBekle(page: Page) {
  await page.waitForFunction(
    () => {
      const form = document.querySelector('form[action]')
      return !!form && Object.keys(form).some((k) => k.startsWith('__reactFiber$'))
    },
    undefined,
    { timeout: 20_000 },
  )
}

/** CSV'yi içe aktarma ekranından önizletir. */
async function onizle(page: Page, satirlar: string[]) {
  await page.goto('/urunler/aktar?tur=mal-kabul')
  await page.setInputFiles('input[type="file"]', {
    name: `gelen-${ek()}.csv`,
    mimeType: 'text/csv',
    buffer: Buffer.from(satirlar.join('\n'), 'utf-8'),
  })
  await okuVeOnizle(page)
  await expect(page.locator('section[aria-label="Önizleme"]')).toBeVisible()
}

async function aktar(page: Page) {
  await aktarVeOnayla(page, page.getByRole('button', { name: /satırı aktar/i }))
  const sonuc = page.locator('section[aria-label="Sonuç"]')
  await expect(sonuc, 'aktarım sonuç paneli gelmedi').toBeVisible()
  return sonuc
}

test.beforeEach(async ({ page }) => {
  page.on('pageerror', (err) => {
    throw new Error(`Sayfada işlenmemiş hata: ${err.message}`)
  })
})

test('Gelen Miktar\'lı CSV: önizleme mal kabulünü, okunmayan "Miktar" ve "Açılış Stoğu" sütunlarını söylüyor; stok ekleniyor', async ({
  page,
}) => {
  const n = ek()
  const barkod = `2${n}77`
  await girisYap(page)
  await onizle(page, [
    'Stok Kodu;Ürün Adı;Birim;Alış Fiyatı;Barkod;Gelen Miktar;Miktar;Açılış Stoğu',
    `DVR-${n};Gelen Ürün ${n};Adet;4,50;${barkod};12;99;7`,
  ])

  const onizleme = page.locator('section[aria-label="Önizleme"]')
  await expect(onizleme).toContainText('"Miktar" sütunu Gelen Miktar olarak okunmadı')
  await expect(onizleme).toContainText('"Açılış Stoğu" sütunu okunmadı: açılış stoğu artık dosyadan yazılmıyor')
  // S6: sayı kutuda; paragraf kutuyu ve kuralı tekrarlamıyor.
  await expect(onizleme).toContainText('Stoğa eklenecek1')
  await expect(onizleme).not.toContainText('Mal kabulü:')

  const sonuc = await aktar(page)
  await expect(sonuc).toContainText('Stok eklendi1')

  // Hareket ekranında stok "Miktar" (99) ya da "Açılış Stoğu" (7) değil, 12.
  await page.goto(`/hareket?barkod=${barkod}`)
  await expect(page.locator('main')).toContainText('Mevcut stok: 12 adet')
})

test('adetli ürüne 0,5 girilemiyor: sebep Türkçe, miktar korunuyor, stok değişmiyor', async ({
  page,
}) => {
  const n = ek()
  const barkod = `2${n}55`
  await girisYap(page)
  await onizle(page, [
    'Stok Kodu;Ürün Adı;Birim;Alış Fiyatı;Barkod;Gelen Miktar',
    `ADT-${n};Adetli Ürün ${n};Adet;2;${barkod};10`,
  ])
  await aktar(page)

  await page.goto(`/hareket?barkod=${barkod}`)
  await hidrasyonBekle(page)
  await page.fill('input[name="miktar"]', '0,5')
  await page.check('input[name="sebep"][value="OTHER_IN"]')
  await page.getByRole('button', { name: 'Kaydet' }).click()

  await adresBekle(page, 'hata=INVALID_QUANTITY')
  await expect(page.locator('p[role="alert"]')).toContainText(
    'Bu ürün adetle sayılıyor; miktar tam sayı olmalı',
  )
  await expect(page.locator('input[name="miktar"]')).toHaveValue('0,5')
  await expect(page.locator('main')).toContainText('Mevcut stok: 10 adet')
})

test('4 ondalıklı alış ve satış fiyatı kuruşa yuvarlanıyor; önizleme hücre sayısını ve değerleri gösteriyor (PRC-15)', async ({
  page,
}) => {
  const n = ek()
  await girisYap(page)
  await onizle(page, ['Stok Kodu;Ürün Adı;Alış Fiyatı;Satış Fiyatı', `YVR-${n};Yuvarlanan Ürün ${n};9,5049;12,3456`])

  const onizleme = page.locator('section[aria-label="Önizleme"]')
  await expect(onizleme).toContainText('2 fiyat hücresi kuruşa (2 ondalık) yuvarlanacak')
  await expect(onizleme).toContainText('Yuvarlama nedeniyle stok değeri ERP’deki tutardan farklı olabilir.')
  await expect(onizleme).toContainText('Alış Fiyatı: 9,5049 → 9,50; Satış Fiyatı: 12,3456 → 12,35')

  await aktar(page)
  await page.goto(`/stok?ara=YVR-${n}`)
  await page.locator('table a[href^="/urunler/"]').first().click()
  await expect(page.locator('input[name="alis"]')).toHaveValue('9,50')
  await expect(page.locator('input[name="satis"]')).toHaveValue('12,35')
})
