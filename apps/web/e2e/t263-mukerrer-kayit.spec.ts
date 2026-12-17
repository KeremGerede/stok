import { type Locator, type Page, type Route, expect, test } from '@playwright/test'
import { aktarVeOnayla, okuVeOnizle } from './aktarim-adimlari'

/**
 * ============================================================================
 * T263 — KAYIT SÜRERKEN AYRILMA VE SONUCU BELİRSİZ KAYIT
 *
 * Sınanan: kayıt cevabı gecikirken sayfa yenilenmek istenirse tarayıcı
 * soruyor (`beforeunload`); kalınırsa kayıt tamamlanıyor; kayıt yokken ve
 * kayıttan sonra soru yok. Cevap hiç gelmezse (sunucu yazmış ya da hiç
 * almamış) alanlar kilitleniyor, "Tekrar kaydet" aynı isteği aynı anahtarla
 * gönderiyor ve defterde tek hareket oluyor; "Vazgeç" kilidi açıyor ama aynı
 * anahtarla ikinci gönderim olmuyor. Kesin ret (yetersiz stok) kilitlemiyor.
 * Aynı uyarı stok listesi penceresinde, `/hareket`'te, depoya atamada ve
 * transferde.
 *
 * GECİKME NASIL KURULUYOR: sunucu eylemi isteği (`next-action` başlıklı POST)
 * Playwright'ta yakalanıp `route.fetch()` ile sunucuya gönderiliyor; sunucu
 * cevap verdiğinde hareket YAZILMIŞ oluyor. Cevap tarayıcıya ya bekletilerek
 * veriliyor ya da hiç verilmiyor (ağ hatası taklidi). Bağlantı sunucu yazmadan
 * koparsa sunucunun yarıda bırakıp bırakmadığı burada sınanmıyor.
 *
 * Uygulama içi bağlantılar ve geri tuşu uyarılmıyor (kapsam dışı, T264).
 *
 * Yılmaz'da (deposu yok) her koşuda; depo/transfer testi yalnız izole
 * veritabanında (`E2E_IZOLE_DB=1`) ya da CI'da, Demir'de (T150).
 * ============================================================================
 */

const YONETICI = { email: 'admin@yilmaz.example', parola: 'admin123' }
const DEMIR = { email: 'admin@demir.example', parola: 'admin123' }
const ek = () => Date.now().toString().slice(-7)

const BELIRSIZ =
  "Sunucudan cevap alınamadı. İşlem kaydedilmiş olabilir. Değerleri değiştirmeden tekrar Kaydet'e basabilirsiniz."
const VAZGECILDI =
  'Vazgeçmek, daha önce gönderilen işlemi geri almaz; işlem kaydedilmiş olabilir. Yeni bir işlem yapmadan önce güncel stok miktarını ve hareket geçmişini kontrol edin.'

async function girisYap(page: Page, hesap: { email: string; parola: string }) {
  await page.goto('/giris')
  await page.fill('input[name="email"]', hesap.email)
  await page.fill('input[name="parola"]', hesap.parola)
  await page.getByRole('button', { name: 'Giriş yap' }).click()
  await page.waitForURL('**/panel')
}

/** Yeni ürün açar; ürün sayfasının adresini (sorgusuz) döndürür. */
async function urunAc(page: Page, sku: string, ad: string, barkod: string): Promise<string> {
  await page.goto('/urunler/yeni')
  await page.fill('input[name="barkod"]', barkod)
  await page.fill('input[name="sku"]', sku)
  await page.fill('input[name="ad"]', ad)
  await page.getByRole('button', { name: 'Kaydet' }).click()
  await expect.poll(() => page.url(), { timeout: 15_000 }).toContain('yeni=1')
  return page.url().split('?')[0]!
}

/** Ürün sayfasının Stok sekmesindeki işlem formu (hidrasyon bekleniyor). */
async function stokSekmesi(page: Page, adres: string): Promise<Locator> {
  await page.goto(`${adres}?sekme=stok`)
  const islem = page.locator('form[aria-label="Stok işlemi"]')
  await expect(async () => {
    await islem.getByRole('radio', { name: 'Giriş', exact: true }).check()
    await expect(islem.getByRole('radio', { name: 'Giriş', exact: true })).toBeChecked({ timeout: 1_000 })
  }).toPass({ timeout: 20_000 })
  return islem
}

async function doldur(islem: Locator, tur: 'Giriş' | 'Çıkış', sebep: string, miktar: string) {
  await islem.getByRole('radio', { name: tur, exact: true }).check()
  await islem.getByRole('radio', { name: sebep, exact: true }).check()
  await expect(islem.getByRole('radio', { name: sebep, exact: true })).toBeChecked()
  await islem.locator('input[name="miktar"]').fill(miktar)
}

type Mod = 'gecikme' | 'cevapsiz' | 'ulasmaz'

/**
 * Sunucu eylemi isteklerini bozar. `gecikme`: sunucu yazar, cevap `serbest()`
 * çağrılana kadar bekler; `kes()` cevabı hiç vermeden isteği sonlandırır.
 * `cevapsiz`: sunucu yazar, cevap tarayıcıya hiç ulaşmaz. `ulasmaz`: istek
 * sunucuya hiç gitmez.
 */
async function eylemiBoz(page: Page, mod: Mod) {
  let karar!: (k: 'ver' | 'kes') => void
  let kararVerildi = false
  const kapi = new Promise<'ver' | 'kes'>((r) => {
    karar = (k) => {
      kararVerildi = true
      r(k)
    }
  })
  let bitti!: () => void
  const sunucuBitti = new Promise<void>((r) => {
    bitti = r
  })
  // Kapıda bekleyen istek varken yakalama kaldırılırsa Playwright duraklatılmış
  // isteği kendisi ağa bırakıyor; bu sırada sayfa yenileniyorsa `unroute` hiç
  // dönmeyebiliyor (T266). Bu yüzden `kaldir` önce kapı kararını ve süren
  // işleyicilerin bitmesini şart koşuyor.
  let kapidaBekleyen = 0
  const suruyor = new Set<Promise<unknown>>()
  const handler = async (route: Route) => {
    const istek = route.request()
    if (istek.method() !== 'POST' || !istek.headers()['next-action']) return route.fallback()
    try {
      if (mod === 'ulasmaz') {
        bitti()
        await route.abort('failed')
        return
      }
      const cevap = await route.fetch()
      bitti()
      if (mod === 'cevapsiz') {
        await route.abort('failed')
        return
      }
      kapidaBekleyen++
      try {
        if ((await kapi) === 'kes') await route.abort('failed')
        else await route.fulfill({ response: cevap })
      } finally {
        kapidaBekleyen--
      }
    } catch {
      // Sayfa yenilendiyse istek artık yok; cevabın gidecek yeri kalmadı.
    }
  }
  const izle = (route: Route) => {
    const is = handler(route)
    suruyor.add(is)
    void is.finally(() => suruyor.delete(is))
    return is
  }
  await page.route('**/*', izle)
  const isleyicilerBitsin = () => Promise.all([...suruyor])
  return {
    sunucuBitti,
    serbest: () => karar('ver'),
    /** Kapıdaki isteği cevapsız sonlandırır ve işleyicinin bitmesini bekler. */
    kes: async () => {
      karar('kes')
      await isleyicilerBitsin()
    },
    kaldir: async () => {
      if (kapidaBekleyen > 0 && !kararVerildi)
        throw new Error('Kapıda bekleyen sunucu eylemi var: kaldırmadan önce serbest() ya da kes() çağrılmalı (T266).')
      await isleyicilerBitsin()
      await page.unroute('**/*', izle)
    },
  }
}

/**
 * Sayfayı yenilemeyi dener ve tarayıcının sorduğunu doğrular. `kal`: soruya
 * "kal" denir, sayfa yerinde kalır; `ayril`: sayfa yenilenir ve YENİ belgenin
 * yüklenmesi beklenir. `waitForLoadState('load')` burada işe yaramıyor: eski
 * belgenin `load`'u çoktan olduğu için hemen dönüyordu (T266). Dinleyici bu
 * yüzden yenilemeden önce kuruluyor ve belge değişimi `timeOrigin` ile
 * doğrulanıyor. `kapiyiKes` yeni belge beklenmeden ÖNCE çağrılıyor: kesme
 * yüklemeyi beklemiyor, yükleme de kesilen isteği beklemiyor.
 */
async function yenilemeSorulur(page: Page, cevap: 'kal' | 'ayril', kapiyiKes?: () => Promise<void>) {
  const eskiBelge = cevap === 'ayril' ? await page.evaluate(() => performance.timeOrigin) : 0
  const yeniBelge = cevap === 'ayril' ? page.waitForEvent('load', { timeout: 15_000 }) : null
  // Soru çıkmazsa bu söz beklenmeden kalır; işlenmemiş ret testi gölgelemesin.
  yeniBelge?.catch(() => {})
  const soru = page.waitForEvent('dialog', { timeout: 5_000 })
  const yenile = page.evaluate(() => window.location.reload()).catch(() => {})
  const dialog = await soru
  expect(dialog.type()).toBe('beforeunload')
  if (cevap === 'kal') await dialog.dismiss()
  else await dialog.accept()
  await yenile
  if (cevap === 'ayril') {
    await kapiyiKes?.()
    await yeniBelge
    expect(await page.evaluate(() => performance.timeOrigin)).not.toBe(eskiBelge)
  }
}

/** Sayfa sorusuz yenileniyor: kayıt yokken normal kullanım etkilenmiyor. */
async function sorusuzYenilenir(page: Page) {
  const sorular: string[] = []
  const kaydet = (d: { type(): string; dismiss(): Promise<void> }) => {
    sorular.push(d.type())
    void d.dismiss()
  }
  page.on('dialog', kaydet)
  try {
    await page.reload({ timeout: 15_000 })
  } catch (err) {
    throw new Error(`Yenileme bitmedi; sorulanlar: ${JSON.stringify(sorular)}: ${err}`)
  } finally {
    page.off('dialog', kaydet)
  }
  expect(sorular).toEqual([])
}

/** Geçmiş sekmesinde bu sebepli hareket sayısı (son 20 hareket). */
async function gecmisteVar(page: Page, adres: string, sebep: string, adet: number) {
  await page.goto(`${adres}?sekme=gecmis`)
  await expect(
    page.locator('section[aria-label="Son hareketler"]').getByRole('cell', { name: sebep, exact: true }),
  ).toHaveCount(adet)
}

test.beforeEach(async ({ page }) => {
  page.on('pageerror', (err) => {
    throw new Error(`Sayfada işlenmemiş hata: ${err.message}`)
  })
})

test('ürün sayfası: cevap gecikirken yenileme soruluyor; kalınca kayıt tamamlanıyor; kayıt yokken soru yok', async ({
  page,
}) => {
  const n = ek()
  const sku = `MKR-${n}`
  await girisYap(page, YONETICI)
  const adres = await urunAc(page, sku, `Mükerrer Ürünü ${n}`, `5${n}63`)
  let islem = await stokSekmesi(page, adres)
  const ozet = page.locator('section[aria-label="Özet"]')

  // Kayıt yok, alanlar dolu: yenileme sorusuz (yalnız kayıt sırasında uyarılıyor).
  await doldur(islem, 'Giriş', 'Diğer giriş', '7')
  await sorusuzYenilenir(page)
  islem = await stokSekmesi(page, adres)

  // Sunucu yazdı, cevap gecikiyor: yenileme soruluyor, "kal" denince kayıt bitiyor.
  const bozuk = await eylemiBoz(page, 'gecikme')
  await doldur(islem, 'Giriş', 'Diğer giriş', '5')
  await islem.getByRole('button', { name: 'Girişi kaydet' }).click()
  await bozuk.sunucuBitti
  await expect(islem.getByRole('button', { name: 'Kaydediliyor…' })).toBeVisible()
  await yenilemeSorulur(page, 'kal')
  await expect(islem.getByRole('button', { name: 'Kaydediliyor…' })).toBeVisible()
  bozuk.serbest()
  await expect(islem).toContainText('Kaydedildi. Stok 0 adet → 5 adet')
  await bozuk.kaldir()
  await expect(ozet).toContainText('5 adet')

  // Kayıttan sonra uyarı kalkmış.
  await sorusuzYenilenir(page)

  // Sunucu yazdı, kullanıcı yenilemeyi kabul etti: yeni sayfa güncel stoğu gösteriyor.
  islem = await stokSekmesi(page, adres)
  const ikinci = await eylemiBoz(page, 'gecikme')
  await doldur(islem, 'Giriş', 'Diğer giriş', '3')
  await islem.getByRole('button', { name: 'Girişi kaydet' }).click()
  await ikinci.sunucuBitti
  await expect(islem.getByRole('button', { name: 'Kaydediliyor…' })).toBeVisible()
  await yenilemeSorulur(page, 'ayril', ikinci.kes)
  await ikinci.kaldir()
  await expect(page.locator('section[aria-label="Özet"]')).toContainText('8 adet')

  // Yenilenen sayfa yeni anahtarla normal çalışıyor.
  islem = await stokSekmesi(page, adres)
  await doldur(islem, 'Giriş', 'Diğer giriş', '1')
  await islem.getByRole('button', { name: 'Girişi kaydet' }).click()
  await expect(islem).toContainText('Kaydedildi. Stok 8 adet → 9 adet')

  // Defter: üç kayıt, üç hareket.
  await gecmisteVar(page, adres, 'Diğer giriş', 3)
})

test('cevap gelmezse: alanlar kilitli, aynı istekle tek hareket; vazgeç; kesin ret kilitlemiyor', async ({ page }) => {
  const n = ek()
  const sku = `BLR-${n}`
  await girisYap(page, YONETICI)
  const adres = await urunAc(page, sku, `Belirsiz Ürünü ${n}`, `6${n}63`)
  let islem = await stokSekmesi(page, adres)
  const ozet = page.locator('section[aria-label="Özet"]')
  const miktar = islem.locator('input[name="miktar"]')

  // 1. Sunucu yazdı, cevap kayboldu: belirsiz; alanlar kilitli, soru açık.
  let bozuk = await eylemiBoz(page, 'cevapsiz')
  await doldur(islem, 'Giriş', 'Diğer giriş', '5')
  await islem.getByRole('button', { name: 'Girişi kaydet' }).click()
  await expect(islem.getByRole('alert')).toHaveText(BELIRSIZ)
  await expect(miktar).toBeDisabled()
  await expect(miktar).toHaveValue('5')
  await expect(islem.getByRole('radio', { name: 'Çıkış', exact: true })).toBeDisabled()
  await expect(islem.getByRole('radio', { name: 'Diğer giriş', exact: true })).toBeDisabled()
  await expect(islem.getByRole('button', { name: 'Vazgeç' })).toBeEnabled()
  await yenilemeSorulur(page, 'kal')
  await bozuk.kaldir()
  // Aynı istek aynı anahtarla: kapı ilk hareketi döndürüyor, ikincisi yazılmıyor.
  await islem.getByRole('button', { name: 'Tekrar kaydet' }).click()
  await expect(islem).toContainText('Kaydedildi. Stok 0 adet → 5 adet')
  await expect(ozet).toContainText('5 adet')
  await expect(miktar).toBeEnabled()
  await sorusuzYenilenir(page)

  // 2. İstek sunucuya hiç ulaşmadı: tekrar kaydet şimdi yazıyor, yine tek hareket.
  islem = await stokSekmesi(page, adres)
  bozuk = await eylemiBoz(page, 'ulasmaz')
  await doldur(islem, 'Giriş', 'Diğer giriş', '2')
  await islem.getByRole('button', { name: 'Girişi kaydet' }).click()
  await expect(islem.getByRole('alert')).toHaveText(BELIRSIZ)
  await bozuk.kaldir()
  await islem.getByRole('button', { name: 'Tekrar kaydet' }).click()
  await expect(islem).toContainText('Kaydedildi. Stok 5 adet → 7 adet')

  // 3. Vazgeç: kilit açılıyor, girdiler sıfırlanıyor; yenilenen sayfa yeni
  // anahtarla yeni işlemi kabul ediyor. İlk istek sunucuda yazılmıştı.
  bozuk = await eylemiBoz(page, 'cevapsiz')
  await doldur(islem, 'Giriş', 'Diğer giriş', '4')
  await islem.getByRole('button', { name: 'Girişi kaydet' }).click()
  await expect(islem.getByRole('alert')).toHaveText(BELIRSIZ)
  await bozuk.kaldir()
  await islem.getByRole('button', { name: 'Vazgeç' }).click()
  await expect(islem.getByRole('alert')).toHaveText(VAZGECILDI)
  await expect(miktar).toBeEnabled()
  await expect(miktar).toHaveValue('')
  await expect(ozet).toContainText('11 adet')
  await doldur(islem, 'Giriş', 'Diğer giriş', '1')
  await islem.getByRole('button', { name: 'Girişi kaydet' }).click()
  await expect(islem).toContainText('Kaydedildi. Stok 11 adet → 12 adet')

  // 4. Kesin ret (yetersiz stok): kilit yok, düzeltip kaydetmek mümkün.
  await doldur(islem, 'Çıkış', 'Satış', '999')
  await islem.getByRole('button', { name: 'Çıkışı kaydet' }).click()
  await expect(islem.getByRole('alert')).toContainText('999 adet çıkışı yapılamaz')
  await expect(miktar).toBeEnabled()
  await expect(islem.getByRole('button', { name: 'Vazgeç' })).toHaveCount(0)
  await miktar.fill('2')
  await islem.getByRole('button', { name: 'Çıkışı kaydet' }).click()
  await expect(islem).toContainText('Kaydedildi. Stok 12 adet → 10 adet')
  await sorusuzYenilenir(page)

  // Defter: 5 + 2 + 4 + 1 giriş (dört hareket), bir satış.
  await gecmisteVar(page, adres, 'Diğer giriş', 4)
  await gecmisteVar(page, adres, 'Satış', 1)
})

/** Satırdaki stok düğmesiyle pencereyi açar (hidrasyon bekleniyor). */
async function pencereAc(page: Page, ad: string): Promise<Locator> {
  const dugme = page.getByRole('button', { name: new RegExp(`^Stok işlemi: ${ad},`) })
  const pencere = page.getByRole('dialog')
  await expect(async () => {
    if (!(await pencere.isVisible())) await dugme.click()
    await expect(pencere.locator('form[aria-label="Stok işlemi"]')).toBeVisible({ timeout: 2_000 })
  }).toPass({ timeout: 20_000 })
  return pencere
}

test('stok listesi penceresi: kayıt ve belirsiz sonuç sürerken pencere kapanmıyor, yenileme soruluyor', async ({
  page,
}) => {
  const n = ek()
  const sku = `PMK-${n}`
  const ad = `Pencere Mükerrer ${n}`
  await girisYap(page, YONETICI)
  await urunAc(page, sku, ad, `7${n}63`)
  await page.goto(`/stok?ara=${sku}`)
  const satir = page.locator('tbody tr', { hasText: sku })

  // Gecikme: Escape kapatmıyor, yenileme soruluyor; cevap gelince pencere kapanıyor.
  let pencere = await pencereAc(page, ad)
  let islem = pencere.locator('form[aria-label="Stok işlemi"]')
  // Pencere verisi de bir sunucu eylemi: bozma ancak açıldıktan sonra.
  const bozuk = await eylemiBoz(page, 'gecikme')
  await doldur(islem, 'Giriş', 'Diğer giriş', '5')
  await islem.getByRole('button', { name: 'Girişi kaydet' }).click()
  await bozuk.sunucuBitti
  await page.keyboard.press('Escape')
  await expect(pencere).toBeVisible()
  await yenilemeSorulur(page, 'kal')
  bozuk.serbest()
  await expect(pencere).toHaveCount(0)
  await bozuk.kaldir()
  await expect(satir).toContainText('5 adet')

  // Belirsiz: Escape kapatmıyor; vazgeçince anahtar harcanmış, aynı pencerede yeni kayıt yok.
  pencere = await pencereAc(page, ad)
  islem = pencere.locator('form[aria-label="Stok işlemi"]')
  const cevapsiz = await eylemiBoz(page, 'cevapsiz')
  await doldur(islem, 'Giriş', 'Diğer giriş', '1')
  await islem.getByRole('button', { name: 'Girişi kaydet' }).click()
  await expect(islem.getByRole('alert')).toHaveText(BELIRSIZ)
  await cevapsiz.kaldir()
  await page.keyboard.press('Escape')
  await expect(pencere).toBeVisible()
  await yenilemeSorulur(page, 'kal')
  await islem.getByRole('button', { name: 'Vazgeç' }).click()
  await expect(islem.getByRole('alert')).toHaveText(`${VAZGECILDI} Pencereyi kapatıp yeniden açın.`)
  await doldur(islem, 'Giriş', 'Diğer giriş', '1')
  await expect(islem.getByRole('button', { name: 'Girişi kaydet' })).toBeDisabled()
  await page.keyboard.press('Escape')
  await expect(pencere).toHaveCount(0)
  // Sunucu ilk isteği yazmıştı: bir kez.
  await expect(satir).toContainText('6 adet')

  // Yeniden açılan pencere yeni anahtarla çalışıyor.
  pencere = await pencereAc(page, ad)
  islem = pencere.locator('form[aria-label="Stok işlemi"]')
  await doldur(islem, 'Giriş', 'Diğer giriş', '1')
  await islem.getByRole('button', { name: 'Girişi kaydet' }).click()
  await expect(pencere).toHaveCount(0)
  await expect(satir).toContainText('7 adet')
})

test('/hareket: kayıt sürerken yenileme soruluyor, kalınca kayıt tamamlanıyor', async ({ page }) => {
  const n = ek()
  const barkod = `8${n}63`
  await girisYap(page, YONETICI)
  const adres = await urunAc(page, `HRK-${n}`, `Hareket Mükerrer ${n}`, barkod)

  await page.goto(`/hareket?barkod=${barkod}`)
  await expect(page.locator('input[name="miktar"]')).toBeVisible()
  await page.check('input[name="sebep"][value="OTHER_IN"]')
  await page.fill('input[name="miktar"]', '3')
  // Kayıt yok, form dolu: sorusuz.
  await sorusuzYenilenir(page)
  await page.check('input[name="sebep"][value="OTHER_IN"]')
  await page.fill('input[name="miktar"]', '3')

  const bozuk = await eylemiBoz(page, 'gecikme')
  await page.getByRole('button', { name: 'Kaydet' }).click()
  await bozuk.sunucuBitti
  await yenilemeSorulur(page, 'kal')
  bozuk.serbest()
  await expect.poll(() => page.url(), { timeout: 15_000 }).toContain('yeni=3')
  await bozuk.kaldir()
  await sorusuzYenilenir(page)
  await gecmisteVar(page, adres, 'Diğer giriş', 1)
})

test('depoya atama ve transfer: kayıt sürerken yenileme soruluyor', async ({ page }) => {
  test.skip(
    !process.env.CI && process.env.E2E_IZOLE_DB !== '1',
    "Depo açıyor: yalnız izole veritabanında (E2E_IZOLE_DB=1) ya da CI'da koşar (T150)",
  )
  const n = ek()
  const kod = `TMK-${n}`
  const depoA = `Mükerrer A ${n}`
  const depoB = `Mükerrer B ${n}`
  await girisYap(page, DEMIR)

  // İki depo ve transfer ürünü envanter dosyasıyla: A'da 10, B'de 1.
  await page.goto('/stok/envanter')
  await page.setInputFiles('input[type="file"]', {
    name: `t263-${n}.csv`,
    mimeType: 'text/csv',
    buffer: Buffer.from(
      [
        'Malzeme Kodu;Malzeme Adı;Ambar;Envanter Miktarı;Birim',
        `${kod};Transfer Mükerrer;${depoA};10;AD`,
        `${kod};Transfer Mükerrer;${depoB};1;AD`,
      ].join('\n'),
      'utf-8',
    ),
  })
  await okuVeOnizle(page)
  await expect(page.locator('section[aria-label="Önizleme"]')).toBeVisible({ timeout: 30_000 })
  await aktarVeOnayla(page, page.getByRole('button', { name: /satırı uygula/i }), { yeniDepolar: true })
  await expect(page.locator('section[aria-label="Sonuç"]')).toBeVisible({ timeout: 60_000 })

  // Transfer.
  await page.goto(`/stok?ara=${kod}`)
  const urun = (await page.locator('table a[href^="/urunler/"]').first().getAttribute('href'))!
  await page.goto(`${urun}?sekme=depolar`)
  const transfer = page.locator('section[aria-label="Depolar arası transfer"]')
  await transfer.locator('select[name="kaynak"]').selectOption({ label: `${depoA} — 10 adet` })
  await transfer.locator('select[name="hedef"]').selectOption({ label: `${depoB} — 1 adet` })
  await transfer.locator('input[name="miktar"]').fill('4')
  let bozuk = await eylemiBoz(page, 'gecikme')
  await transfer.getByRole('button', { name: 'Depoya taşı' }).click()
  await bozuk.sunucuBitti
  await yenilemeSorulur(page, 'kal')
  bozuk.serbest()
  await expect(page.getByText('Stok depolar arasında taşındı.')).toBeVisible()
  await bozuk.kaldir()
  await sorusuzYenilenir(page)
  await page.goto(`/hareketler?urun=${urun.split('/').pop()}`)
  await expect(page.getByRole('cell', { name: 'Depo transferi (çıkış)', exact: true })).toHaveCount(1)

  // Depoya atama: seed ürününün deposuz eski stoğundan 1 adet.
  await page.goto('/stok?ara=DEM-0009')
  const eski = (await page.locator('table a[href^="/urunler/"]').first().getAttribute('href'))!
  await page.goto(`${eski}?sekme=depolar`)
  const atama = page.locator('section[aria-label="Depoya ata"]')
  await atama.locator('select[name="depo"]').selectOption({ label: `${depoA} — 0 adet` })
  await atama.locator('input[name="miktar"]').fill('1')
  bozuk = await eylemiBoz(page, 'gecikme')
  await atama.getByRole('button', { name: 'Depoya ata' }).click()
  await bozuk.sunucuBitti
  await yenilemeSorulur(page, 'kal')
  bozuk.serbest()
  await expect(page.getByText('Stok depoya atandı.')).toBeVisible()
  await bozuk.kaldir()
  await sorusuzYenilenir(page)
  await expect(
    page.locator('section[aria-label="Depolara göre stok"]').getByRole('row', { name: new RegExp(`^${depoA}`) }),
  ).toContainText('1 adet')
})
