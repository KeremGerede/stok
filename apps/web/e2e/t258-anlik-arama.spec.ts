import { type Locator, type Page, expect, test } from '@playwright/test'

/**
 * ============================================================================
 * T258 — STOK LİSTESİNDE YAZARKEN ARAMA
 *
 * Sınanan: Enter'a basmadan, yazma durunca liste süzülüyor; hızlı yazmada tek
 * gezinme açılıyor; Türkçe büyük/küçük harf farkı sonucu değiştirmiyor;
 * formdaki süzgeçler kalıyor, sayfalama sıfırlanıyor; odak alanda kalıyor.
 * Bekleyen arama; alanın temizlenmesinde, Enter'da, Filtrele'de, Temizle'de
 * ve sayfadan ayrılınca iptal oluyor (mükerrer ya da geç gezinme yok).
 * Yavaş gelen eski cevap güncel sonucu ve alanı ezmiyor. Aramadan sonra fiyat
 * düzenleme (T260) ve stok penceresi (T262) adresi ve alanı koruyor. Mobilde
 * (375 px) çalışan rolüyle de çalışıyor.
 *
 * Yılmaz'da (deposu yok) her koşuda; demo veritabanına yazar (T150).
 * ============================================================================
 */

const YONETICI = { email: 'admin@yilmaz.example', parola: 'admin123' }
const CALISAN = { email: 'ahmet@yilmazkirtasiye.example', parola: 'calisan123' }
const ek = () => Date.now().toString().slice(-7)
/** Debounce 300 ms; bunun rahatça üstü "bekleyen arama tetiklenmiş olurdu" demek. */
const DEBOUNCE_SONRASI = 900

async function girisYap(page: Page, hesap: { email: string; parola: string }) {
  await page.goto('/giris')
  await page.fill('input[name="email"]', hesap.email)
  await page.fill('input[name="parola"]', hesap.parola)
  await page.getByRole('button', { name: 'Giriş yap' }).click()
  await page.waitForURL('**/panel')
}

async function urunAc(page: Page, sku: string, ad: string, barkod: string) {
  await page.goto('/urunler/yeni')
  await page.fill('input[name="barkod"]', barkod)
  await page.fill('input[name="sku"]', sku)
  await page.fill('input[name="ad"]', ad)
  await page.getByRole('button', { name: 'Kaydet' }).click()
  await expect.poll(() => page.url(), { timeout: 15_000 }).toContain('yeni=1')
}

/**
 * Arama alanını döndürür; hidrasyon bitene kadar bekler. Hidrasyondan önce
 * yazılan metin olay dinleyicisine ulaşmaz (o hâlde form yalnız Enter'la
 * çalışır), test bunu "anlık arama bozuk" diye okurdu.
 */
async function aramaAlani(page: Page): Promise<Locator> {
  // Üst şeritteki genel arama da `name="ara"`; liste alanı kimliğinden.
  const alan = page.locator('#stok-ara')
  await expect
    .poll(() => alan.evaluate((el) => Object.keys(el).some((k) => k.startsWith('__reactProps'))))
    .toBe(true)
  return alan
}

/** `/stok` için açılan RSC gezinmeleri (önden yükleme hariç). */
function gezinmeleriSay(page: Page): string[] {
  const istekler: string[] = []
  page.on('request', (r) => {
    const h = r.headers()
    if (h['next-router-prefetch'] || h.rsc !== '1') return
    const url = new URL(r.url())
    if (url.pathname === '/stok') istekler.push(url.search)
  })
  return istekler
}

/**
 * Form gönderiminin (tam sayfa GET) cevabını geciktirir: depodaki yavaş
 * bağlantı. Yerelde cevap 300 ms'den önce gelir ve sayfa bekleyen zamanlayıcıyla
 * birlikte kapanır; iptal edilmeyen arama hiç görünmez, test korumayı sınamazdı.
 */
async function formGonderiminiYavaslat(page: Page) {
  await page.route('**/stok?*', async (route) => {
    if (route.request().resourceType() === 'document') {
      await new Promise((r) => setTimeout(r, 1_500))
    }
    await route.continue()
  })
}

const arananlar = (istekler: string[]) =>
  istekler.map((s) => new URLSearchParams(s).get('ara') ?? '')

test.beforeEach(async ({ page }) => {
  page.on('pageerror', (err) => {
    throw new Error(`Sayfada işlenmemiş hata: ${err.message}`)
  })
})

test('yazarken arama: tek gezinme, Türkçe harf, süzgeç korunur, sayfa sıfırlanır, odak kalır', async ({ page }) => {
  const n = ek()
  const isikli = { sku: `ARA-${n}-I`, ad: `Işıklı Çanta ${n}` }
  const seffaf = { sku: `ARA-${n}-S`, ad: `Şeffaf Dosya ${n}` }
  await girisYap(page, YONETICI)
  await urunAc(page, isikli.sku, isikli.ad, `5${n}58`)
  await urunAc(page, seffaf.sku, seffaf.ad, `6${n}58`)

  // Arşiv süzgeci ve ikinci sayfa: arama süzgeci korumalı, sayfayı sıfırlamalı.
  await page.goto('/stok?arsiv=1&atla=50')
  const alan = await aramaAlani(page)
  const istekler = gezinmeleriSay(page)

  // Küçük harfle, araya 300 ms girmeden: tek gezinme, büyük "I" ve "Ç" bulunur.
  await alan.click()
  await alan.pressSequentially(`ışıklı çanta ${n}`, { delay: 40 })
  await expect.poll(() => new URL(page.url()).searchParams.get('ara')).toBe(`ışıklı çanta ${n}`)
  const satirlar = page.locator('tbody tr')
  await expect(satirlar).toHaveCount(1)
  await expect(satirlar.first()).toContainText(isikli.sku)
  const adres = new URL(page.url()).searchParams
  expect(adres.get('arsiv')).toBe('1')
  expect(adres.get('atla')).toBeNull()
  await expect(alan).toBeFocused()
  await expect(alan).toHaveValue(`ışıklı çanta ${n}`)
  await page.waitForTimeout(DEBOUNCE_SONRASI)
  expect(arananlar(istekler)).toEqual([`ışıklı çanta ${n}`])

  // Yazıp 300 ms dolmadan silmek: yarım arama hiç gitmiyor; boş alan süzgeçli
  // listeye dönüyor (arsiv=1 kalıyor).
  istekler.length = 0
  await alan.pressSequentially('şef', { delay: 30 })
  await alan.fill('')
  await expect.poll(() => new URL(page.url()).search).toBe('?arsiv=1')
  await page.waitForTimeout(DEBOUNCE_SONRASI)
  expect(arananlar(istekler)).toEqual([''])
  await expect(alan).toBeFocused()

  // Büyük harf "ŞEFFAF" ve Enter: bekleyen arama iptal, tek tam sayfa gönderimi
  // (form GET), RSC gezinmesi yok.
  istekler.length = 0
  await formGonderiminiYavaslat(page)
  await alan.pressSequentially(`ŞEFFAF DOSYA ${n}`, { delay: 20 })
  await alan.press('Enter')
  await page.waitForURL((u) => u.searchParams.get('ara') === `ŞEFFAF DOSYA ${n}`)
  await expect(page.locator('tbody tr')).toHaveCount(1)
  await expect(page.locator('tbody tr').first()).toContainText(seffaf.sku)
  await page.waitForTimeout(DEBOUNCE_SONRASI)
  expect(istekler).toEqual([])
})

test('bekleyen arama iptal: Filtrele, Temizle ve sayfadan ayrılma geç gezinme üretmiyor', async ({ page }) => {
  await girisYap(page, YONETICI)
  await page.goto('/stok?arsiv=1')
  let alan = await aramaAlani(page)
  let istekler = gezinmeleriSay(page)

  // Filtrele: yazar yazmaz basılıyor; tek tam gönderim, ek RSC gezinmesi yok.
  //
  // Önce düğmenin durulması bekleniyor (`trial`: tıklamadan yalnız hazır olma
  // denetimi). Düğme v2'de giriş animasyonu oynayan bantın içinde; Playwright
  // kıpırdayan öğeye tıklamıyor, beklerken 300 ms dolup arama kendisi gidiyor
  // ve test "Filtrele bekleyen aramayı iptal ediyor" yerine yalnız animasyonun
  // süresini ölçüyordu (2026-12-13, 15 koşuda 1; izde "element is not stable").
  await page.getByRole('button', { name: 'Filtrele' }).click({ trial: true })
  await formGonderiminiYavaslat(page)
  await alan.pressSequentially('kalem', { delay: 20 })
  await page.getByRole('button', { name: 'Filtrele' }).click()
  await page.waitForURL((u) => u.searchParams.get('ara') === 'kalem')
  await page.unroute('**/stok?*')
  alan = await aramaAlani(page)
  await page.waitForTimeout(DEBOUNCE_SONRASI)
  expect(istekler).toEqual([])

  // Temizle: 300 ms dolmadan; adres /stok'ta kalıyor, alan ve kutu adresle eşit.
  // Yeni yüklenen sayfada bant yine giriş animasyonunda: yukarıdaki gerekçe.
  await page.getByRole('link', { name: 'Temizle' }).click({ trial: true })
  await alan.pressSequentially('defter', { delay: 20 })
  await page.getByRole('link', { name: 'Temizle' }).click()
  await page.waitForURL((u) => u.pathname === '/stok' && u.search === '')
  await page.waitForTimeout(DEBOUNCE_SONRASI)
  expect(new URL(page.url()).search).toBe('')
  await expect(alan).toHaveValue('')
  await expect(page.locator('input[name="arsiv"]')).not.toBeChecked()
  expect(arananlar(istekler)).not.toContain('kalemdefter')

  // Sayfadan ayrılma: yazar yazmaz başka sayfaya; bekleyen arama geri getirmiyor.
  await page.goto('/stok')
  alan = await aramaAlani(page)
  istekler = gezinmeleriSay(page)
  await alan.pressSequentially('zımba', { delay: 20 })
  await page.locator('a[href="/kategoriler"]').first().click()
  await page.waitForURL('**/kategoriler')
  await page.waitForTimeout(DEBOUNCE_SONRASI)
  expect(new URL(page.url()).pathname).toBe('/kategoriler')
  expect(istekler).toEqual([])
})

test('yavaş eski cevap güncel aramayı ve alanı ezmiyor', async ({ page }) => {
  const n = ek()
  // Önek iki ürünü, uzun hâli tek ürünü bulur: eski cevap ekrana düşerse iki satır görünür.
  const onek = `ESK-${n}`
  await girisYap(page, YONETICI)
  await urunAc(page, `${onek}-A`, `Eski Cevap A ${n}`, `8${n}58`)
  await urunAc(page, `${onek}-B`, `Eski Cevap B ${n}`, `9${n}58`)

  await page.goto('/stok')
  const alan = await aramaAlani(page)
  // İlk aramanın (önek) sunucu cevabı 3 sn gecikiyor; sonraki arama hızlı.
  let ilkIstek = false
  await page.route('**/stok?*', async (route) => {
    const r = route.request()
    const ara = new URL(r.url()).searchParams.get('ara')
    if (r.headers().rsc === '1' && !r.headers()['next-router-prefetch'] && ara === onek) {
      ilkIstek = true
      await new Promise((res) => setTimeout(res, 3_000))
    }
    await route.continue().catch(() => {
      // Next yeni gezinme gelince eski isteği iptal edebiliyor; iptal edilen
      // isteğin devamı hata verir, beklenen durum.
    })
  })

  await alan.fill(onek)
  // Debounce doldu, ilk istek yolda (gecikmede).
  await expect.poll(() => ilkIstek).toBe(true)
  await alan.pressSequentially('-B', { delay: 20 })
  await expect.poll(() => new URL(page.url()).searchParams.get('ara')).toBe(`${onek}-B`)
  const satirlar = page.locator('tbody tr')
  await expect(satirlar).toHaveCount(1)
  await expect(satirlar.first()).toContainText(`${onek}-B`)

  // Gecikmiş eski cevabın gelme süresini geç; ekran, adres ve alan güncel kalmalı.
  await page.waitForTimeout(3_500)
  expect(new URL(page.url()).searchParams.get('ara')).toBe(`${onek}-B`)
  await expect(satirlar).toHaveCount(1)
  await expect(satirlar.first()).toContainText(`${onek}-B`)
  await expect(alan).toHaveValue(`${onek}-B`)
  await expect(alan).toBeFocused()
})

test('aramadan sonra fiyat düzenleme (T260) ve stok penceresi (T262) adresi ve alanı koruyor', async ({
  page,
}) => {
  const n = ek()
  const sku = `ARP-${n}`
  const ad = `Arama Penceresi ${n}`
  await girisYap(page, YONETICI)
  await urunAc(page, sku, ad, `7${n}58`)

  await page.goto('/stok')
  const alan = await aramaAlani(page)
  await alan.fill(sku)
  await expect.poll(() => new URL(page.url()).searchParams.get('ara')).toBe(sku)
  const satir = page.locator('tbody tr', { hasText: sku })
  await expect(satir).toHaveCount(1)

  // T260: fiyatsız üründe alış fiyatı hücreden giriliyor; sayfa yerinde yenileniyor.
  await satir.getByRole('button', { name: 'Alış fiyatı girin' }).click()
  await satir.getByRole('textbox', { name: 'Alış fiyatı (₺)' }).fill('12,50')
  await satir.getByRole('button', { name: 'Kaydet' }).click()
  await expect(satir.getByRole('button', { name: /Alış fiyatı: 12,50 ₺/ })).toBeVisible()
  expect(new URL(page.url()).searchParams.get('ara')).toBe(sku)
  await expect(alan).toHaveValue(sku)

  const pencere = page.getByRole('dialog')
  const dugme = page.getByRole('button', { name: new RegExp(`^Stok işlemi: ${ad},`) })
  await dugme.click()
  const islem = pencere.locator('form[aria-label="Stok işlemi"]')
  await islem.getByRole('radio', { name: 'Giriş', exact: true }).check()
  await islem.getByRole('radio', { name: 'Satın alma', exact: true }).check()
  await islem.locator('input[name="miktar"]').fill('4')
  await islem.getByRole('button', { name: 'Girişi kaydet' }).click()
  await expect(pencere).toHaveCount(0)
  await expect(satir).toContainText('4 adet')
  // Yerinde yenileme dış adres değişikliği sayılmıyor: alan ve adres aynı.
  expect(new URL(page.url()).searchParams.get('ara')).toBe(sku)
  await expect(alan).toHaveValue(sku)
})

test('mobil (375 px), çalışan: yazarken arama çalışıyor, odak ve klavye kalıyor', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 })
  await girisYap(page, CALISAN)
  await page.goto('/stok')
  const alan = await aramaAlani(page)
  await alan.tap().catch(() => alan.click())
  await alan.pressSequentially('şerit', { delay: 40 })
  await expect.poll(() => new URL(page.url()).searchParams.get('ara')).toBe('şerit')
  await expect(alan).toBeFocused()
  const satirlar = page.locator('tbody tr')
  await expect(satirlar.first()).toContainText(/Şerit/)
  // Arama alanı ekrana sığıyor (yatay taşma yok).
  const kutu = await alan.boundingBox()
  expect(kutu!.x + kutu!.width).toBeLessThanOrEqual(375)
})
