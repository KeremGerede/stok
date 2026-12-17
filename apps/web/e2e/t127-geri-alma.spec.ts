import { type Locator, type Page, type Route, expect, test } from '@playwright/test'
import { aktarVeOnayla, okuVeOnizle } from './aktarim-adimlari'

/**
 * ============================================================================
 * T127 — HAREKETİ GERİ ALMA
 *
 * Sınanan: yönetici Hareketler ekranında bir hareketi geri alıyor; pencere
 * hareketi, mevcut ve sonraki stoğu gösteriyor, neden zorunlu; özgün satır
 * "Geri alındı" oluyor, deftere bağlı ters satır ekleniyor ve ikisi de Geçmiş
 * sekmesinde görünüyor. Stoğu eksiye düşürecek geri alma pencerede açıklanıp
 * engelleniyor. Pencere açıkken stok değişirse kayıt yazılmıyor, güncel
 * sayılarla yeniden onay isteniyor. Cevap gelmezse "Tekrar dene" tek ters
 * hareket yazıyor (T263). Sayımın geri alınması farkı tersine çeviriyor ve
 * sonraki sayım uyarısı gösteriliyor. Çalışan düğmeyi görmüyor.
 *
 * Kuralların kendisi (yetki, tür, arşiv, eşzamanlılık, tetikleyici)
 * `packages/core/src/reversal.test.ts` içinde gerçek veritabanında sınanıyor;
 * burada ekranın o kuralları doğru gösterdiği sınanıyor.
 *
 * Yılmaz'da (deposu yok), her test kendi ürününü açıyor. Depo satırlarını
 * sınayan son test Demir'de koşuyor.
 * ============================================================================
 */

const YONETICI = { email: 'admin@yilmaz.example', parola: 'admin123' }
const CALISAN = { email: 'ahmet@yilmazkirtasiye.example', parola: 'calisan123' }
/** Depo açan test Demir'de koşuyor (t219/t220 ile aynı işletme); Yılmaz deposuz kalıyor. */
const DEPOLU_YONETICI = { email: 'admin@demir.example', parola: 'admin123' }
const ek = () => Date.now().toString().slice(-7)

const BELIRSIZ =
  'Sunucudan cevap alınamadı. Hareket geri alınmış olabilir. Nedeni değiştirmeden tekrar deneyebilirsiniz.'

async function girisYap(page: Page, hesap: { email: string; parola: string }) {
  await page.goto('/giris')
  await page.fill('input[name="email"]', hesap.email)
  await page.fill('input[name="parola"]', hesap.parola)
  await page.getByRole('button', { name: 'Giriş yap' }).click()
  await page.waitForURL('**/panel')
}

/** Yeni ürün açar; ürün sayfasının adresini (sorgusuz) döndürür. */
async function urunAc(page: Page, sku: string, ad: string): Promise<string> {
  await page.goto('/urunler/yeni')
  await page.fill('input[name="barkod"]', `8${ek()}${Math.floor(Math.random() * 90000 + 10000)}`)
  await page.fill('input[name="sku"]', sku)
  await page.fill('input[name="ad"]', ad)
  await page.getByRole('button', { name: 'Kaydet' }).click()
  await expect.poll(() => page.url(), { timeout: 15_000 }).toContain('yeni=1')
  return page.url().split('?')[0]!
}

/** Ürün sayfasının Stok sekmesinde bir işlem kaydeder; her çağrı sayfayı yeniden açıyor (yeni anahtar). */
async function stokIslemi(page: Page, adres: string, tur: 'Giriş' | 'Çıkış' | 'Sayım', sebep: string | null, miktar: string) {
  await page.goto(`${adres}?sekme=stok`)
  const islem = page.locator('form[aria-label="Stok işlemi"]')
  // Seçim hidrasyondan önce düşerse kip değişmez; seçili görülene kadar yineleniyor.
  await expect(async () => {
    await islem.getByRole('radio', { name: tur, exact: true }).check()
    await expect(islem.getByRole('radio', { name: tur, exact: true })).toBeChecked({ timeout: 1_000 })
  }).toPass({ timeout: 20_000 })
  if (sebep) await islem.getByRole('radio', { name: sebep, exact: true }).check()
  await islem.locator('input[name="miktar"]').fill(miktar)
  await islem
    .getByRole('button', { name: tur === 'Giriş' ? 'Girişi kaydet' : tur === 'Çıkış' ? 'Çıkışı kaydet' : 'Düzeltmeyi uygula' })
    .click()
  await expect(islem).toContainText('Kaydedildi.')
}

const urunKimligi = (adres: string) => adres.split('/').pop()!

/** Ürünün Hareketler ekranı; tablo ve hidrasyon bekleniyor. */
async function hareketler(page: Page, adres: string): Promise<Locator> {
  await page.goto(`/hareketler?urun=${urunKimligi(adres)}`)
  const tablo = page.locator('section[aria-label="Hareket logu"]')
  await expect(tablo.getByRole('row').nth(1)).toBeVisible()
  return tablo
}

/** Verilen işlem etiketli satırın "Geri al" düğmesine basar ve pencereyi döndürür. */
async function pencereAc(page: Page, tablo: Locator, islemEtiketi: string): Promise<Locator> {
  const satir = tablo.getByRole('row').filter({ has: page.getByRole('cell', { name: islemEtiketi, exact: true }) })
  const pencere = page.getByRole('dialog', { name: 'Hareketi geri al' })
  // Tıklama hidrasyondan önce düşerse pencere açılmaz; açılana kadar yineleniyor.
  await expect(async () => {
    await satir.getByRole('button', { name: /^Geri al/ }).click({ timeout: 2_000 })
    await expect(pencere).toBeVisible({ timeout: 2_000 })
  }).toPass({ timeout: 20_000 })
  await expect(pencere.getByText('Yükleniyor…')).toHaveCount(0)
  return pencere
}

const etki = (pencere: Locator) => pencere.getByLabel('Stok etkisi')

test('yönetici çıkışı geri alır; liste ve Geçmiş sekmesi iki satırı bağlı gösterir', async ({ page }, testInfo) => {
  await girisYap(page, YONETICI)
  const n = ek()
  const adres = await urunAc(page, `GA-${n}`, `Geri Alma ${n}`)
  await stokIslemi(page, adres, 'Giriş', 'Satın alma', '10')
  await stokIslemi(page, adres, 'Çıkış', 'Satış', '4')

  let tablo = await hareketler(page, adres)

  // Girişin geri alınması stoğu 6 − 10 = −4 yapardı: pencere nedeni söylüyor, onay düğmesi yok.
  let pencere = await pencereAc(page, tablo, 'Satın alma')
  await expect(pencere.getByRole('alert')).toContainText('Geri alma stoğu eksiye düşürür')
  await expect(pencere.getByRole('button', { name: 'Hareketi geri al' })).toHaveCount(0)
  await pencere.getByRole('button', { name: 'Kapat', exact: true }).click()
  await expect(pencere).toHaveCount(0)

  tablo = await hareketler(page, adres)
  pencere = await pencereAc(page, tablo, 'Satış')
  await expect(pencere).toContainText(`Geri Alma ${n}`)
  await expect(pencere).toContainText('Satış')
  await expect(pencere).toContainText('−4 adet')
  await expect(etki(pencere)).toContainText('Geri alma ile uygulanacak+4 adet')
  await expect(etki(pencere)).toContainText('Mevcut stok6 adet')
  await expect(etki(pencere)).toContainText('Geri alma sonrası stok10 adet')
  await expect(pencere).toContainText('Orijinal hareket silinmez ve değiştirilmez.')
  // Sayım değil: sayım açıklaması yok.
  await expect(pencere).not.toContainText('sayım nedeniyle')

  // Neden zorunlu ve en az 3 karakter.
  const onay = pencere.getByRole('button', { name: 'Hareketi geri al' })
  const neden = pencere.getByLabel('Geri alma nedeni')
  await expect(onay).toBeDisabled()
  await neden.fill('ab')
  await expect(onay).toBeDisabled()
  await neden.fill('Yanlış ürün okutuldu')
  await page.screenshot({ path: testInfo.outputPath('geri-al-pencere.png') })
  await onay.click()
  await expect(pencere.getByRole('status')).toContainText('Hareket geri alındı. Güncel stok: 10 adet')
  await pencere.getByRole('button', { name: 'Kapat', exact: true }).click()
  await expect(pencere).toHaveCount(0)

  // Liste yenilendi: özgün satır işaretli, ters satır bağlı, ikisinde de düğme yok.
  const satis = tablo.getByRole('row').filter({ hasText: 'Satış' }).filter({ hasText: 'Geri alındı' })
  await expect(satis).toHaveCount(1)
  await expect(satis).toContainText('Neden: Yanlış ürün okutuldu')
  await expect(satis.getByRole('button', { name: /^Geri al/ })).toHaveCount(0)
  const ters = tablo.getByRole('row').filter({ hasText: 'Geri alma (giriş)' })
  await expect(ters).toHaveCount(1)
  await expect(ters).toContainText('Geri alınan hareket: Satış')
  await expect(ters).toContainText('+4')
  await expect(ters.getByRole('button', { name: /^Geri al/ })).toHaveCount(0)
  await page.screenshot({ path: testInfo.outputPath('geri-al-liste.png') })
  // Geri alınmamış giriş hâlâ geri alınabilir satır.
  await expect(tablo.getByRole('row').filter({ hasText: 'Satın alma' }).getByRole('button', { name: /^Geri al/ })).toHaveCount(1)

  // Ürünün Geçmiş sekmesi aynı durumu gösteriyor.
  await page.goto(`${adres}?sekme=gecmis`)
  await expect(page.getByRole('row').filter({ hasText: 'Geri alındı' })).toHaveCount(1)
  await expect(page.getByText('Neden: Yanlış ürün okutuldu')).toBeVisible()
  await expect(page.getByText(/Geri alınan hareket: Satış/)).toBeVisible()
  await expect(page.locator('section[aria-label="Özet"]')).toContainText('10 adet')
})

test('pencere açıkken stok değişirse kayıt yazılmaz, güncel sayılarla yeniden onay istenir', async ({ page, context }) => {
  await girisYap(page, YONETICI)
  const n = ek()
  const adres = await urunAc(page, `GB-${n}`, `Yeniden Onay ${n}`)
  await stokIslemi(page, adres, 'Giriş', 'Satın alma', '10')
  await stokIslemi(page, adres, 'Çıkış', 'Satış', '4')

  const tablo = await hareketler(page, adres)
  const pencere = await pencereAc(page, tablo, 'Satış')
  await expect(etki(pencere)).toContainText('Mevcut stok6 adet')
  await pencere.getByLabel('Geri alma nedeni').fill('Müşteri vazgeçti')

  // Pencere açıkken başka sekmeden 5 adet giriyor.
  const diger = await context.newPage()
  await stokIslemi(diger, adres, 'Giriş', 'Diğer giriş', '5')
  await diger.close()

  await pencere.getByRole('button', { name: 'Hareketi geri al' }).click()
  await expect(pencere.getByRole('alert')).toContainText('Stok, pencere açıldıktan sonra değişti')
  // Kayıt yok; pencere güncel sayıları gösteriyor ve neden korunuyor.
  await expect(etki(pencere)).toContainText('Mevcut stok11 adet')
  await expect(etki(pencere)).toContainText('Geri alma sonrası stok15 adet')
  await expect(pencere.getByLabel('Geri alma nedeni')).toHaveValue('Müşteri vazgeçti')

  await pencere.getByRole('button', { name: 'Hareketi geri al' }).click()
  await expect(pencere.getByRole('status')).toContainText('Hareket geri alındı. Güncel stok: 15 adet')
  await pencere.getByRole('button', { name: 'Kapat', exact: true }).click()
  await expect(tablo.getByRole('row').filter({ hasText: 'Geri alma (giriş)' })).toHaveCount(1)
})

test('cevap gelmezse pencere kilitlenir; Tekrar dene tek ters hareket yazar', async ({ page }) => {
  await girisYap(page, YONETICI)
  const n = ek()
  const adres = await urunAc(page, `GC-${n}`, `Belirsiz ${n}`)
  await stokIslemi(page, adres, 'Giriş', 'Satın alma', '10')
  await stokIslemi(page, adres, 'Çıkış', 'Fire / hasar', '3')

  const tablo = await hareketler(page, adres)
  const pencere = await pencereAc(page, tablo, 'Fire / hasar')
  const neden = pencere.getByLabel('Geri alma nedeni')
  await neden.fill('Fire yanlış girildi')

  // Sunucu yazıyor, cevap tarayıcıya ulaşmıyor.
  let suren: Promise<void> = Promise.resolve()
  const yut = (route: Route) => {
    const istek = route.request()
    if (istek.method() !== 'POST' || !istek.headers()['next-action']) return route.fallback()
    suren = (async () => {
      try {
        await route.fetch()
        await route.abort('failed')
      } catch {
        // İstek artık yoksa cevabın gidecek yeri kalmadı.
      }
    })()
    return suren
  }
  await page.route('**/*', yut)
  await pencere.getByRole('button', { name: 'Hareketi geri al' }).click()
  await expect(pencere.getByRole('alert')).toHaveText(BELIRSIZ)
  await suren
  await page.unroute('**/*', yut)

  // Sonuç belirsizken neden kilitli, pencere kapanmıyor, sayfadan ayrılma uyarısı açık.
  await expect(neden).toBeDisabled()
  await expect(pencere.getByRole('button', { name: 'Pencereyi kapat' })).toBeDisabled()
  await page.keyboard.press('Escape')
  await expect(pencere).toBeVisible()
  const ayrilmaSorulur = () =>
    page.evaluate(() => {
      const olay = new Event('beforeunload', { cancelable: true })
      window.dispatchEvent(olay)
      return olay.defaultPrevented
    })
  expect(await ayrilmaSorulur()).toBe(true)

  // Aynı anahtarla aynı istek: kapı ilk sonucu döndürüyor.
  await pencere.getByRole('button', { name: 'Tekrar dene' }).click()
  await expect(pencere.getByRole('status')).toContainText('Hareket geri alındı. Güncel stok: 10 adet')
  expect(await ayrilmaSorulur()).toBe(false)
  await pencere.getByRole('button', { name: 'Kapat', exact: true }).click()

  await expect(tablo.getByRole('row').filter({ hasText: 'Geri alma (giriş)' })).toHaveCount(1)
  await page.goto(`${adres}?sekme=gecmis`)
  await expect(page.locator('section[aria-label="Özet"]')).toContainText('10 adet')
})

test('sayımın geri alınması farkı tersine çevirir; sonraki sayım uyarısı gösterilir', async ({ page }) => {
  await girisYap(page, YONETICI)
  const n = ek()
  const adres = await urunAc(page, `GD-${n}`, `Sayım Geri ${n}`)
  await stokIslemi(page, adres, 'Giriş', 'Satın alma', '100')
  await stokIslemi(page, adres, 'Sayım', null, '80') // −20
  await stokIslemi(page, adres, 'Giriş', 'Diğer giriş', '30') // 110
  await stokIslemi(page, adres, 'Çıkış', 'Satış', '10') // 100

  // Henüz sonraki sayım yok: açıklama var, uyarı yok. Sonuç sayım öncesi (100) değil, 100 + 20.
  let tablo = await hareketler(page, adres)
  let pencere = await pencereAc(page, tablo, 'Sayım düzeltmesi (-)')
  await expect(pencere).toContainText(
    'Bu işlem sayım nedeniyle oluşan stok farkını geri alır. Sayımdan sonra yapılan stok hareketleri korunur.',
  )
  await expect(pencere).not.toContainText('yeni bir sayım yapılmış')
  await expect(etki(pencere)).toContainText('Geri alma ile uygulanacak+20 adet')
  await expect(etki(pencere)).toContainText('Geri alma sonrası stok120 adet')
  await pencere.getByRole('button', { name: 'Vazgeç', exact: true }).click()
  await expect(pencere).toHaveCount(0)

  // Sonradan ikinci sayım: 100 → 95.
  await stokIslemi(page, adres, 'Sayım', null, '95')
  tablo = await hareketler(page, adres)
  // İki sayım satırı var; eskisi miktarıyla (−20) seçiliyor.
  const eskiSayim = tablo.getByRole('row').filter({ hasText: 'Sayım düzeltmesi (-)' }).filter({ hasText: '−20' })
  pencere = page.getByRole('dialog', { name: 'Hareketi geri al' })
  await expect(async () => {
    await eskiSayim.getByRole('button', { name: /^Geri al/ }).click({ timeout: 2_000 })
    await expect(pencere).toBeVisible({ timeout: 2_000 })
  }).toPass({ timeout: 20_000 })
  await expect(pencere).toContainText('Bu sayımdan sonra bu ürün için yeni bir sayım yapılmış.')
  await expect(etki(pencere)).toContainText('Mevcut stok95 adet')
  await expect(etki(pencere)).toContainText('Geri alma sonrası stok115 adet')
  await pencere.getByLabel('Geri alma nedeni').fill('Sayım yanlış rafta yapıldı')
  await pencere.getByRole('button', { name: 'Hareketi geri al' }).click()
  await expect(pencere.getByRole('status')).toContainText('Hareket geri alındı. Güncel stok: 115 adet')
  await pencere.getByRole('button', { name: 'Kapat', exact: true }).click()

  // Sonraki hareketler ve ikinci sayım yerinde; yalnız ilk sayım işaretli.
  await expect(tablo.getByRole('row').filter({ hasText: 'Geri alındı' })).toHaveCount(1)
  await expect(tablo.getByRole('row').filter({ hasText: 'Geri alınan hareket: Sayım düzeltmesi (-)' })).toHaveCount(1)
  await expect(tablo.getByRole('row')).toHaveCount(7) // başlık + 5 hareket + ters hareket
})

test('çalışan Geri al düğmesini görmez; yönetici çalışanın hareketini geri alabilir', async ({ page, browser }) => {
  await girisYap(page, YONETICI)
  const n = ek()
  const adres = await urunAc(page, `GE-${n}`, `Çalışan ${n}`)
  await stokIslemi(page, adres, 'Giriş', 'Satın alma', '10')

  const calisanBaglam = await browser.newContext({ locale: 'tr-TR', timezoneId: 'Europe/Istanbul' })
  const calisan = await calisanBaglam.newPage()
  await girisYap(calisan, CALISAN)
  await stokIslemi(calisan, adres, 'Çıkış', 'Satış', '2')
  const calisanTablo = await hareketler(calisan, adres)
  // Çalışan yalnız kendi hareketini görüyor (girişi yönetici yaptı).
  await expect(calisanTablo.getByRole('cell', { name: 'Satış', exact: true })).toHaveCount(1)
  await expect(calisanTablo.getByRole('cell', { name: 'Satın alma', exact: true })).toHaveCount(0)
  await expect(calisan.getByRole('button', { name: /^Geri al/ })).toHaveCount(0)

  // Yönetici geri alınca çalışan kendi hareketinde durumu ve nedeni görüyor.
  const tablo = await hareketler(page, adres)
  const pencere = await pencereAc(page, tablo, 'Satış')
  await pencere.getByLabel('Geri alma nedeni').fill('Kasa fişi iptal edildi')
  await pencere.getByRole('button', { name: 'Hareketi geri al' }).click()
  await expect(pencere.getByRole('status')).toContainText('Hareket geri alındı. Güncel stok: 10 adet')
  await pencere.getByRole('button', { name: 'Kapat', exact: true }).click()

  await calisan.reload()
  await expect(calisanTablo.getByRole('row').filter({ hasText: 'Geri alındı' })).toContainText('Neden: Kasa fişi iptal edildi')
  await expect(calisan.getByRole('button', { name: /^Geri al/ })).toHaveCount(0)
  await calisanBaglam.close()
})

test('375 px: pencere ekrana sığar, yatay taşma yok', async ({ page }, testInfo) => {
  await page.setViewportSize({ width: 375, height: 800 })
  await girisYap(page, YONETICI)
  const n = ek()
  const adres = await urunAc(page, `GF-${n}`, `Dar Ekran Uzun Ürün Adı Kırtasiye Malzemesi ${n}`)
  await stokIslemi(page, adres, 'Giriş', 'Satın alma', '10')
  await stokIslemi(page, adres, 'Sayım', null, '7')

  const tablo = await hareketler(page, adres)
  const pencere = await pencereAc(page, tablo, 'Sayım düzeltmesi (-)')
  const kutu = (await pencere.boundingBox())!
  expect(kutu.x).toBeGreaterThanOrEqual(0)
  expect(kutu.x + kutu.width).toBeLessThanOrEqual(375)
  expect(kutu.y + kutu.height).toBeLessThanOrEqual(800)
  // Pencerenin içeriği yatay kaymıyor.
  expect(await pencere.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true)

  await pencere.getByLabel('Geri alma nedeni').fill('Dar ekranda geri alma')
  const onay = pencere.getByRole('button', { name: 'Hareketi geri al' })
  await onay.scrollIntoViewIfNeeded()
  await expect(onay).toBeInViewport()
  await expect(pencere.getByRole('button', { name: 'Vazgeç', exact: true })).toBeInViewport()
  await page.screenshot({ path: testInfo.outputPath('geri-al-375.png') })
  await onay.click()
  await expect(pencere.getByRole('status')).toContainText('Hareket geri alındı. Güncel stok: 10 adet')
  await pencere.getByRole('button', { name: 'Kapat', exact: true }).click()
  await expect(tablo.getByRole('row').filter({ hasText: 'Geri alındı' })).toHaveCount(1)
})

test('depolu işletmede pencere depoyu ve o deponun stoğunu gösterir; geri alma aynı depoya yazılır', async ({
  page,
}, testInfo) => {
  // Depo açıyor (envanter dosyasıyla); t219/t220 ile aynı nedenle demo veritabanında koşmuyor (T150).
  test.skip(
    !process.env.CI && process.env.E2E_IZOLE_DB !== '1',
    "Depo açıyor: yalnız izole veritabanında (E2E_IZOLE_DB=1) ya da CI'da koşar (T150)",
  )
  const n = ek()
  const kod = `GD-${n}`
  const depoA = `Geri A ${n}`
  const depoB = `Geri B ${n}`
  await girisYap(page, DEPOLU_YONETICI)

  await page.goto('/stok/envanter')
  await page.setInputFiles('input[type="file"]', {
    name: `t127-${kod}.csv`,
    mimeType: 'text/csv',
    buffer: Buffer.from(
      [
        'Malzeme Kodu;Malzeme Adı;Ambar;Envanter Miktarı;Birim',
        `${kod};Depolu Geri Alma;${depoA};10;AD`,
        `${kod};Depolu Geri Alma;${depoB};4;AD`,
      ].join('\n'),
      'utf-8',
    ),
  })
  await okuVeOnizle(page)
  await expect(page.locator('section[aria-label="Önizleme"]')).toBeVisible({ timeout: 30_000 })
  await aktarVeOnayla(page, page.getByRole('button', { name: /satırı uygula/i }), { yeniDepolar: true })
  await expect(page.locator('section[aria-label="Sonuç"]')).toBeVisible({ timeout: 60_000 })

  // Depo A'dan 3 adet çıkış: A 7, B 4, toplam 11.
  await page.goto('/hareket')
  await page.fill('input[name="barkod"]', kod)
  await page.press('input[name="barkod"]', 'Enter')
  const form = page.locator('form', { has: page.getByRole('button', { name: 'Kaydet' }) })
  await form.getByRole('radio', { name: 'Kullanım', exact: true }).check()
  await form.getByRole('radio', { name: new RegExp(depoA) }).check()
  await form.locator('input[name="miktar"]').fill('3')
  await form.getByRole('button', { name: 'Kaydet' }).click()
  await expect(page.getByRole('status').filter({ hasText: 'Depolu Geri Alma' })).toContainText(
    'Stok 14 birimden 11 birime değişti',
  )

  await page.goto(`/stok?ara=${encodeURIComponent(kod)}`)
  const adres = (await page.locator('table a[href^="/urunler/"]').first().getAttribute('href'))!
  const tablo = await hareketler(page, adres)
  const pencere = await pencereAc(page, tablo, 'Kullanım')
  // Toplam ile birlikte yalnız hareketin deposu gösteriliyor; öbür depo değişmiyor.
  await expect(pencere).toContainText(`Depo${depoA}`)
  await expect(etki(pencere)).toContainText('Mevcut stok11 adet')
  await expect(etki(pencere)).toContainText('Geri alma sonrası stok14 adet')
  await expect(etki(pencere)).toContainText(`${depoA}: mevcut7 adet`)
  await expect(etki(pencere)).toContainText(`${depoA}: geri alma sonrası10 adet`)
  await expect(etki(pencere)).not.toContainText(depoB)
  await pencere.getByLabel('Geri alma nedeni').fill('Yanlış depodan çıkış')
  await page.screenshot({ path: testInfo.outputPath('geri-al-depolu.png') })
  await pencere.getByRole('button', { name: 'Hareketi geri al' }).click()
  await expect(pencere.getByRole('status')).toContainText('Hareket geri alındı. Güncel stok: 14 adet')
  await pencere.getByRole('button', { name: 'Kapat', exact: true }).click()

  await page.goto(`${adres}?sekme=depolar`)
  const depolar = page.locator('section[aria-label="Depolara göre stok"]')
  await expect(depolar.getByRole('row', { name: new RegExp(`^${depoA}`) }).locator('td')).toHaveText('10 adet')
  await expect(depolar.getByRole('row', { name: new RegExp(`^${depoB}`) }).locator('td')).toHaveText('4 adet')
})
