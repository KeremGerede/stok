import { type Page, expect, test } from '@playwright/test'

/**
 * ============================================================================
 * BARKOD OKU — panel içinde telefon kamerasıyla ürüne erişim
 *
 * KAMERA TAKLİT. CI'daki headless tarayıcıda kamera yok. `getUserMedia` bir
 * tuvalin akışını, `BarcodeDetector` sayfanın belirlediği barkodu döndürüyor;
 * çözücü her karede AYNI barkodu verdiğinde de tek sorgu gitmeli. Gerçek
 * kamera, iPhone'un WASM çözücüsü ve gerçek ürün barkodları bu testin
 * kapsamında DEĞİL: onlar cihaz kabulünde sınanıyor.
 *
 * Demo veritabanına YAZMIYOR: ürün oluşturma formu yalnız hata yoluyla
 * deneniyor (var olan stok kodu), ürün oluşmuyor (T150).
 * ============================================================================
 */

const YONETICI = { email: 'admin@yilmaz.example', parola: 'admin123' }
const CALISAN = { email: 'ahmet@yilmazkirtasiye.example', parola: 'calisan123' }

interface KameraDurumu {
  acilis: number
  aktif: number
  barkod: string | null
  reddet: boolean
}

/** Sahte kamera ve çözücü. Sayaçlar `window.__kamera`'da. */
async function kameraTaklidi(page: Page) {
  await page.addInitScript(() => {
    const w = window as unknown as { __kamera: KameraDurumu; BarcodeDetector: unknown }
    w.__kamera = { acilis: 0, aktif: 0, barkod: null, reddet: false }
    w.BarcodeDetector = class {
      static async getSupportedFormats() {
        return ['ean_13', 'ean_8', 'upc_a', 'upc_e', 'code_128']
      }
      async detect() {
        const barkod = w.__kamera.barkod
        return barkod ? [{ rawValue: barkod, format: 'ean_13' }] : []
      }
    }
    const medya = navigator.mediaDevices ?? ({} as MediaDevices)
    if (!navigator.mediaDevices) Object.defineProperty(navigator, 'mediaDevices', { value: medya })
    medya.getUserMedia = async () => {
      if (w.__kamera.reddet) throw new DOMException('izin yok', 'NotAllowedError')
      const tuval = document.createElement('canvas')
      tuval.width = 320
      tuval.height = 240
      const ctx = tuval.getContext('2d')!
      let kare = 0
      const zamanlayici = setInterval(() => {
        kare += 1
        ctx.fillStyle = kare % 2 ? '#222' : '#444'
        ctx.fillRect(0, 0, 320, 240)
      }, 40)
      const akis = tuval.captureStream(25)
      w.__kamera.acilis += 1
      w.__kamera.aktif += 1
      for (const iz of akis.getTracks()) {
        const durdur = iz.stop.bind(iz)
        iz.stop = () => {
          if (iz.readyState === 'live') w.__kamera.aktif -= 1
          clearInterval(zamanlayici)
          durdur()
        }
      }
      return akis
    }
  })
}

const kamera = (page: Page) => page.evaluate(() => (window as unknown as { __kamera: KameraDurumu }).__kamera)

async function barkodGoster(page: Page, barkod: string | null) {
  await page.evaluate((b) => {
    ;(window as unknown as { __kamera: KameraDurumu }).__kamera.barkod = b
  }, barkod)
}

/** Barkod Oku sayfasından giden sunucu eylemi istekleri. */
function sorguSayaci(page: Page) {
  const sayac = { n: 0 }
  page.on('request', (req) => {
    if (req.method() === 'POST' && req.headers()['next-action'] && new URL(req.url()).pathname === '/barkod') {
      sayac.n += 1
    }
  })
  return sayac
}

async function girisYap(page: Page, hesap: { email: string; parola: string }) {
  await page.goto('/giris')
  await page.fill('input[name="email"]', hesap.email)
  await page.fill('input[name="parola"]', hesap.parola)
  await page.getByRole('button', { name: 'Giriş yap' }).click()
  await page.waitForURL('**/panel')
}

/** Barkod ekrandan okunuyor, stok kodu sabit (gerekçe faz10-fiyat.spec.ts `barkodBul`). */
async function barkodBul(page: Page, sku: string): Promise<string> {
  await page.goto(`/stok?ara=${encodeURIComponent(sku)}`)
  const satir = page.locator('tbody tr', { hasText: sku }).first()
  await expect(satir, `${sku} stok kodlu ürün bulunamadı`).toBeVisible()
  await satir.locator('a').first().click()
  await page.waitForSelector('h2:has-text("Barkodlar")')
  const barkodSatiri = page.locator('li', { hasText: 'Tekli' }).first()
  return (await barkodSatiri.locator('span').first().innerText()).trim()
}

/**
 * Uygulamanın hata şeridi (`Alert`, `<p role="alert">`). Rol tek başına yetmiyor:
 * Next.js'in sayfa değişikliği duyurucusu da `role="alert"` taşıyor.
 */
const uyari = (page: Page) => page.locator('p[role="alert"]')

async function okut(page: Page, barkod: string) {
  await expect(page.getByText('Barkodu kameraya tutun.')).toBeVisible()
  await barkodGoster(page, barkod)
}

test.beforeEach(async ({ page }) => {
  page.on('pageerror', (err) => {
    throw new Error(`Sayfada işlenmemiş hata: ${err.message}`)
  })
  await kameraTaklidi(page)
})

test('kayıtlı barkod: ürün fiyatsız gösteriliyor, kamera kapanıyor, tek sorgu gidiyor', async ({ page }) => {
  await girisYap(page, YONETICI)
  const barkod = await barkodBul(page, 'YIL-0012')
  const urunAdresi = new URL(page.url()).pathname

  await page.getByRole('link', { name: 'Barkod Oku' }).first().click()
  await page.waitForURL('**/barkod')
  const sorgu = sorguSayaci(page)

  await page.getByRole('button', { name: 'Kamerayı aç' }).click()
  await okut(page, barkod)

  await expect(page.getByText('YIL-0012')).toBeVisible()
  await expect(page.getByText(`Okutulan barkod: ${barkod}`)).toBeVisible()
  const stok = await page.getByText('Toplam stok:').innerText()
  // Okuma kabul edilince kamera bırakılıyor; çözücü aynı barkodu vermeye
  // devam etse de ikinci sorgu yok.
  await expect.poll(async () => (await kamera(page)).aktif).toBe(0)
  await page.waitForTimeout(500)
  expect(sorgu.n).toBe(1)
  // Fiyat ekranda yok (alış da satış da).
  await expect(page.locator('section[aria-live]')).not.toContainText('₺')

  // Yeniden okutma kamerayı yeniden açıyor; stok okutmayla değişmiyor.
  await barkodGoster(page, null)
  await page.getByRole('button', { name: 'Yeni barkod okut' }).click()
  await expect.poll(async () => (await kamera(page)).acilis).toBe(2)
  await okut(page, barkod)
  await expect(page.getByText('Toplam stok:')).toHaveText(stok)
  expect(sorgu.n).toBe(2)

  await page.getByRole('link', { name: 'Ürün detayına git' }).click()
  await page.waitForURL(`**${urunAdresi}`)
})

test('kayıtlı olmayan barkod: yönetici yeni ürün formuna gidiyor, barkod hatada korunuyor', async ({ page }) => {
  await girisYap(page, YONETICI)
  const yeni = `000${Date.now()}`
  await page.goto('/barkod')
  await page.getByRole('button', { name: 'Kamerayı aç' }).click()
  await okut(page, yeni)

  await expect(page.getByText('barkodu kayıtlı değil.')).toBeVisible()
  await page.getByRole('link', { name: 'Yeni ürün oluştur' }).click()
  await page.waitForURL('**/urunler/yeni?barkod=*')
  // Baştaki sıfırlar korunuyor; ürün kendiliğinden oluşmuyor.
  await expect(page.locator('input[name="barkod"]')).toHaveValue(yeni)

  // Var olan stok koduyla kaydetme hata veriyor; barkod formda kalıyor.
  await page.fill('input[name="sku"]', 'YIL-0012')
  await page.fill('input[name="ad"]', 'E2E hata yolu')
  await page.getByRole('button', { name: 'Kaydet' }).click()
  await page.waitForURL('**/urunler/yeni?hata=*')
  await expect(uyari(page)).toBeVisible()
  await expect(page.locator('input[name="barkod"]')).toHaveValue(yeni)
})

test('çalışan: kayıtlı olmayan barkodda yeni ürün önerilmiyor, yöneticiye bildirmesi isteniyor', async ({ page }) => {
  await girisYap(page, CALISAN)
  await page.getByRole('link', { name: 'Barkod Oku' }).first().click()
  await page.waitForURL('**/barkod')
  await page.getByRole('button', { name: 'Kamerayı aç' }).click()
  await okut(page, `E2E-YOK-${Date.now()}`)

  await expect(page.getByText('barkodu kayıtlı değil.')).toBeVisible()
  await expect(page.getByText('Bu barkodla ürün tanımlamak için yöneticinize bildirin.')).toBeVisible()
  await expect(page.getByRole('link', { name: 'Yeni ürün oluştur' })).toHaveCount(0)
})

test('ağ hatası ve kamera izni reddi: ürün oluşturma önerilmiyor', async ({ page }) => {
  await girisYap(page, YONETICI)
  await page.goto('/barkod')

  // Sunucu eylemi isteği ağda düşüyor.
  await page.route('**/barkod', (route) =>
    route.request().method() === 'POST' ? route.abort('internetdisconnected') : route.continue(),
  )
  await page.getByRole('button', { name: 'Kamerayı aç' }).click()
  const yok = `E2E-AG-${Date.now()}`
  await okut(page, yok)
  await expect(page.getByText('Sunucuya ulaşılamadı.', { exact: false })).toBeVisible()
  await expect(page.getByRole('link', { name: 'Yeni ürün oluştur' })).toHaveCount(0)

  // Ağ dönünce "Tekrar dene" aynı barkodu sorguluyor ve kesin cevap geliyor.
  await page.unroute('**/barkod')
  await page.getByRole('button', { name: 'Tekrar dene' }).click()
  await expect(page.getByText('barkodu kayıtlı değil.')).toBeVisible()
  await expect(page.getByRole('link', { name: 'Yeni ürün oluştur' })).toBeVisible()

  // Kamera izni reddedildi: hata metni var, sonuç ve öneri yok.
  await page.evaluate(() => {
    ;(window as unknown as { __kamera: KameraDurumu }).__kamera.reddet = true
  })
  await page.getByRole('button', { name: 'Yeni barkod okut' }).click()
  await expect(uyari(page)).toContainText('Kamera izni verilmedi')
  await expect(page.getByRole('link', { name: 'Yeni ürün oluştur' })).toHaveCount(0)
})

test('kamera sayfadan ayrılınca ve sayfa arka plana alınınca bırakılıyor', async ({ page }) => {
  await girisYap(page, YONETICI)
  await page.goto('/barkod')

  await page.getByRole('button', { name: 'Kamerayı aç' }).click()
  await expect.poll(async () => (await kamera(page)).aktif).toBe(1)
  // Sekme arka plana: görünürlük olayı.
  await page.evaluate(() => {
    Object.defineProperty(document, 'visibilityState', { value: 'hidden', configurable: true })
    document.dispatchEvent(new Event('visibilitychange'))
    Object.defineProperty(document, 'visibilityState', { value: 'visible', configurable: true })
  })
  await expect.poll(async () => (await kamera(page)).aktif).toBe(0)
  await expect(page.getByRole('button', { name: 'Kamerayı aç' })).toBeVisible()

  // Yeniden açılıp menüden başka sayfaya geçiliyor: istemci tarafı gezinme,
  // sayfa yeniden yüklenmiyor; bileşen kaldırılınca akış duruyor.
  await page.getByRole('button', { name: 'Kamerayı aç' }).click()
  await expect.poll(async () => (await kamera(page)).aktif).toBe(1)
  await page.getByRole('link', { name: 'Stok', exact: true }).first().click()
  await page.waitForURL('**/stok')
  await expect.poll(async () => (await kamera(page)).aktif).toBe(0)
})

test('dar ekranda Menü açılınca kamera bırakılıyor, kapanınca kendiliğinden açılmıyor', async ({
  page,
}) => {
  await page.setViewportSize({ width: 375, height: 812 })
  await girisYap(page, YONETICI)
  await page.goto('/barkod')

  await page.getByRole('button', { name: 'Kamerayı aç' }).click()
  await expect.poll(async () => (await kamera(page)).aktif).toBe(1)

  await page.getByRole('button', { name: 'Menü', exact: true }).click()
  await expect(page.getByRole('dialog', { name: 'Menü' })).toBeVisible()
  await expect.poll(async () => (await kamera(page)).aktif).toBe(0)

  await page.keyboard.press('Escape')
  await expect(page.getByRole('dialog', { name: 'Menü' })).toHaveCount(0)
  await expect(page.getByRole('button', { name: 'Kamerayı aç' })).toBeVisible()
  // Kapanıştan sonra bir süre izleniyor: yeni bir açılış olmamalı.
  const acilis = (await kamera(page)).acilis
  await page.waitForTimeout(500)
  expect(await kamera(page)).toMatchObject({ aktif: 0, acilis })
})

test('oturumsuz erişim giriş sayfasına yönleniyor', async ({ page }) => {
  await page.goto('/barkod')
  await page.waitForURL('**/giris*')
})

test('ortak kamera: /tara köprüsünde okuma sonrası kamera açık kalıyor, sonraki okuma ayrı gönderiliyor', async ({
  page,
  browser,
}) => {
  await girisYap(page, YONETICI)
  const barkod = await barkodBul(page, 'YIL-0013')
  await page.goto('/hareket')
  await page.fill('input[name="adres"]', 'https://ornek.trycloudflare.com')
  await page.getByRole('button', { name: 'Telefonla Barkod Okut' }).click()
  const baglanti = (await page.getByText('QR okunmuyorsa').textContent()) ?? ''
  const token = new URL(baglanti.match(/https:\/\/\S+/)?.[0] ?? '').hash

  // TELEFON: ayrı, oturumsuz bağlam; eşleşme QR'daki token'la.
  const telefonBaglami = await browser.newContext()
  const telefon = await telefonBaglami.newPage()
  await kameraTaklidi(telefon)
  await telefon.goto(`/tara${token}`)
  await expect(telefon.getByText('Bağlı ✓')).toBeVisible()

  await telefon.getByRole('button', { name: 'Kamerayı Başlat' }).click()
  await expect(telefon.getByText('Barkodu kameraya tutun.')).toBeVisible()
  await barkodGoster(telefon, barkod)
  await expect(telefon.getByText('Laptopa gönderildi ✓')).toBeVisible()
  // /tara'da kamera AÇIK kalıyor (davranış değişmedi).
  expect((await kamera(telefon)).aktif).toBe(1)
  await expect(page.getByText('Telefon bağlı ✓')).toBeVisible()

  await telefon.getByRole('button', { name: 'Sonraki Ürünü Tara' }).click()
  await expect(telefon.getByText('Laptopa gönderildi ✓')).toBeVisible()
  expect((await kamera(telefon)).acilis).toBe(1)

  // Telefon kesintiyi bir sonraki nabızda (5 sn) öğreniyor ve kamerayı kapatıyor.
  await page.getByRole('button', { name: 'Bağlantıyı kes' }).click()
  await expect.poll(async () => (await kamera(telefon)).aktif, { timeout: 15_000 }).toBe(0)
  await telefonBaglami.close()
})
