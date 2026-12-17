import { type Browser, type Locator, type Page, type Route, expect, test } from '@playwright/test'
import { aktarVeOnayla, okuVeOnizle } from './aktarim-adimlari'

/**
 * ============================================================================
 * T271 — TRANSFERİ VE DEPOYA ATAMAYI GERİ ALMA
 *
 * Sınanan: yönetici Hareketler ekranında transferin İKİ satırından da aynı
 * pencereyi açıyor; pencere kaynağı, hedefi, iki deponun mevcut ve sonraki
 * miktarını ve değişmeyen toplamı gösteriyor; onaydan sonra iki depo eski
 * miktarına dönüyor, özgün iki satır "Geri alındı" oluyor, deftere iki ters
 * satır ekleniyor ve dördünde de düğme kalmıyor. Hedef depoda mal kalmadıysa
 * pencere nedeni söyleyip engelliyor. Transferden sonra sayım yapıldıysa onay
 * kutusu işaretlenmeden düğme açılmıyor. Cevap gelmezse "Tekrar dene" yalnız
 * iki ters hareket yazıyor (T263). Depoya atamada "Atanmamış Stok" açıkça
 * görünüyor ve miktar oraya dönüyor.
 *
 * Kuralların kendisi (çift bütünlüğü, eşzamanlılık, kilit, tetikleyici, yetki)
 * `packages/core/src/transfer-reversal.test.ts` içinde gerçek veritabanında.
 *
 * DEPO AÇIYOR: t219/t220/t223/t233 gibi yalnız izole veritabanında
 * (`E2E_IZOLE_DB=1`) ya da CI'da, Demir işletmesinde (T150). İki depo dosya
 * başına BİR KEZ açılıyor; her test kendi ürününü o depolara dosyayla yazıyor.
 * Atama testi seed ürününü kullanıyor ama atamayı geri aldığı için ürünün
 * atanmamış stoğu test sonunda başladığı miktarda.
 * ============================================================================
 */

test.skip(
  !process.env.CI && process.env.E2E_IZOLE_DB !== '1',
  "Depo açıyor: yalnız izole veritabanında (E2E_IZOLE_DB=1) ya da CI'da koşar (T150)",
)
test.describe.configure({ mode: 'serial' })

const YONETICI = { email: 'admin@demir.example', parola: 'admin123' }
const CALISAN = { email: 'fatma@demirhirdavat.example', parola: 'calisan123' }
/** Seed'in Demir ürünü: depo kavramından önce girilmiş stok. Başka test kullanmıyor. */
const ESKI_STOKLU = 'DEM-0007'
const ek = () => Date.now().toString().slice(-7)

const BELIRSIZ =
  'Sunucudan cevap alınamadı. Hareket geri alınmış olabilir. Nedeni değiştirmeden tekrar deneyebilirsiniz.'

const KOSU = ek()
const DEPO_A = `Geri Transfer A ${KOSU}`
const DEPO_B = `Geri Transfer B ${KOSU}`

async function girisYap(page: Page, hesap: { email: string; parola: string }) {
  await page.goto('/giris')
  await page.fill('input[name="email"]', hesap.email)
  await page.fill('input[name="parola"]', hesap.parola)
  await page.getByRole('button', { name: 'Giriş yap' }).click()
  await page.waitForURL('**/panel')
}

/** Envanter dosyası: ürünün iki depodaki miktarını yazar (ürün ve depo yoksa açar). */
async function envanter(page: Page, kod: string, ad: string, satirlar: [depo: string, miktar: number][]) {
  await page.goto('/stok/envanter')
  await page.setInputFiles('input[type="file"]', {
    name: `t271-${kod}-${ek()}.csv`,
    mimeType: 'text/csv',
    buffer: Buffer.from(
      [
        'Malzeme Kodu;Malzeme Adı;Ambar;Envanter Miktarı;Birim',
        ...satirlar.map(([depo, miktar]) => `${kod};${ad};${depo};${miktar};AD`),
      ].join('\n'),
      'utf-8',
    ),
  })
  await okuVeOnizle(page)
  await expect(page.locator('section[aria-label="Önizleme"]')).toBeVisible({ timeout: 30_000 })
  await aktarVeOnayla(page, page.getByRole('button', { name: /satırı uygula/i }), { yeniDepolar: true })
  await expect(page.locator('section[aria-label="Sonuç"]')).toBeVisible({ timeout: 60_000 })
}

/** Ürün sayfasının adresi (sorgusuz). */
async function urunAdresi(page: Page, kod: string): Promise<string> {
  await page.goto(`/stok?ara=${encodeURIComponent(kod)}`)
  return (await page.locator('table a[href^="/urunler/"]').first().getAttribute('href'))!
}

/** Yeni ürün: A'da `a`, B'de `b` adet. Adresini döndürür. */
async function urunAc(page: Page, kod: string, ad: string, a: number, b: number): Promise<string> {
  await envanter(page, kod, ad, [
    [DEPO_A, a],
    [DEPO_B, b],
  ])
  return urunAdresi(page, kod)
}

/** Ürün sayfasından A → B transferi. */
async function transferYap(page: Page, adres: string, kaynakStok: number, hedefStok: number, miktar: number) {
  await page.goto(`${adres}?sekme=depolar`)
  const bolum = page.locator('section[aria-label="Depolar arası transfer"]')
  await bolum.locator('select[name="kaynak"]').selectOption({ label: `${DEPO_A} — ${kaynakStok} adet` })
  await bolum.locator('select[name="hedef"]').selectOption({ label: `${DEPO_B} — ${hedefStok} adet` })
  await bolum.locator('input[name="miktar"]').fill(String(miktar))
  await bolum.getByRole('button', { name: 'Depoya taşı' }).click()
  await expect(page.getByText('Stok depolar arasında taşındı.')).toBeVisible()
}

/** Ürünün Hareketler ekranı; tablo ve hidrasyon bekleniyor. */
async function hareketler(page: Page, adres: string): Promise<Locator> {
  await page.goto(`/hareketler?urun=${adres.split('/').pop()}`)
  const tablo = page.locator('section[aria-label="Hareket logu"]')
  await expect(tablo.getByRole('row').nth(1)).toBeVisible()
  return tablo
}

/**
 * Transferin özgün bacağı. Hücre adı etiketle BAŞLIYOR: geri alınınca aynı
 * hücreye "Geri alındı" durumu ekleniyor. Ters satırın hücresi "Geri alma (…)"
 * ile başladığı için eşleşmiyor.
 */
const bacak = (page: Page, tablo: Locator, yon: 'giriş' | 'çıkış') =>
  tablo.getByRole('row').filter({ has: page.getByRole('cell', { name: new RegExp(`^Depo transferi \\(${yon}\\)`) }) })

/** Satırın "Geri al" düğmesine basar; veri yüklenmiş pencereyi döndürür. */
async function pencereAc(page: Page, satir: Locator, baslik: string): Promise<Locator> {
  const pencere = page.getByRole('dialog', { name: baslik })
  // Tıklama hidrasyondan önce düşerse pencere açılmaz; açılana kadar yineleniyor.
  // Başlık veri gelince değişiyor ("Hareketi geri al" → transfer başlığı).
  await expect(async () => {
    if ((await page.getByRole('dialog').count()) === 0) {
      await satir.getByRole('button', { name: /^Geri al/ }).click({ timeout: 2_000 })
    }
    await expect(pencere).toBeVisible({ timeout: 3_000 })
  }).toPass({ timeout: 20_000 })
  await expect(pencere.getByText('Yükleniyor…')).toHaveCount(0)
  return pencere
}

const etki = (pencere: Locator) => pencere.getByLabel('Stok etkisi')

async function depoMiktari(page: Page, adres: string, depo: RegExp): Promise<string> {
  if (!page.url().includes('sekme=depolar')) await page.goto(`${adres}?sekme=depolar`)
  return page.locator('section[aria-label="Depolara göre stok"]').getByRole('row', { name: depo }).locator('td').innerText()
}

async function yoneticiSayfasi(browser: Browser): Promise<Page> {
  const baglam = await browser.newContext({ locale: 'tr-TR', timezoneId: 'Europe/Istanbul' })
  const page = await baglam.newPage()
  await girisYap(page, YONETICI)
  return page
}

test.beforeAll(async ({ browser }) => {
  // İki depo, dosya başına bir kez (Demir'de depo sayısı her testte büyümesin).
  const page = await yoneticiSayfasi(browser)
  await envanter(page, `GTD-${KOSU}`, 'Geri Transfer Deposu Ürünü', [
    [DEPO_A, 1],
    [DEPO_B, 1],
  ])
  await page.context().close()
})

test.beforeEach(async ({ page }) => {
  page.on('pageerror', (err) => {
    throw new Error(`Sayfada işlenmemiş hata: ${err.message}`)
  })
})

test('yönetici transferi geri alır: iki satır da aynı pencereyi açar, iki depo eski miktarına döner', async ({
  page,
  browser,
}, testInfo) => {
  await girisYap(page, YONETICI)
  const n = ek()
  const adres = await urunAc(page, `GT-${n}`, `Geri Transfer ${n}`, 10, 1)
  await transferYap(page, adres, 10, 1, 4) // A 6, B 5

  let tablo = await hareketler(page, adres)
  // İki bacakta da düğme var.
  await expect(bacak(page, tablo, 'çıkış').getByRole('button', { name: /^Geri al/ })).toHaveCount(1)
  await expect(bacak(page, tablo, 'giriş').getByRole('button', { name: /^Geri al/ })).toHaveCount(1)

  // HEDEF satırından: aynı işlem. Odak neden alanında; Escape kapatıyor.
  let pencere = await pencereAc(page, bacak(page, tablo, 'giriş'), 'Transferi geri al')
  await expect(pencere).toContainText(`Kaynak${DEPO_A}`)
  await expect(pencere).toContainText(`Hedef${DEPO_B}`)
  await expect(etki(pencere)).toContainText(`${DEPO_A}: mevcut6 adet`)
  await expect(pencere.getByLabel('Geri alma nedeni')).toBeFocused()
  await page.keyboard.press('Escape')
  await expect(pencere).toHaveCount(0)

  // KAYNAK satırından: aynı pencere.
  pencere = await pencereAc(page, bacak(page, tablo, 'çıkış'), 'Transferi geri al')
  await expect(pencere).toContainText(`Geri Transfer ${n}`)
  await expect(pencere).toContainText('İşlemDepo transferi')
  await expect(pencere).toContainText(`Kaynak${DEPO_A}`)
  await expect(pencere).toContainText(`Hedef${DEPO_B}`)
  await expect(pencere).toContainText('Miktar4 adet')
  await expect(etki(pencere)).toContainText(`${DEPO_A}: mevcut6 adet`)
  await expect(etki(pencere)).toContainText(`${DEPO_A}: geri alma sonrası10 adet`)
  await expect(etki(pencere)).toContainText(`${DEPO_B}: mevcut5 adet`)
  await expect(etki(pencere)).toContainText(`${DEPO_B}: geri alma sonrası1 adet`)
  await expect(etki(pencere)).toContainText('Toplam stok (değişmez)11 adet')
  await expect(pencere).toContainText('Deftere, bu kayıtlara bağlı iki ters hareket birlikte eklenir.')

  // Neden zorunlu.
  const onay = pencere.getByRole('button', { name: 'Transferi geri al' })
  await expect(onay).toBeDisabled()
  await pencere.getByLabel('Geri alma nedeni').fill('Yanlış depoya taşındı')
  await expect(onay).toBeEnabled()
  await page.screenshot({ path: testInfo.outputPath('transfer-geri-al-masaustu.png') })
  await onay.click()
  await expect(pencere.getByRole('status')).toContainText('Transfer geri alındı. Toplam stok değişmedi: 11 adet')
  await pencere.getByRole('button', { name: 'Kapat', exact: true }).click()
  await expect(pencere).toHaveCount(0)

  // Özgün iki bacak "Geri alındı"; iki ters satır kendi bacağını gösteriyor; hiçbirinde düğme yok.
  tablo = page.locator('section[aria-label="Hareket logu"]')
  await expect(bacak(page, tablo, 'çıkış')).toContainText('Geri alındı')
  await expect(bacak(page, tablo, 'çıkış')).toContainText('Neden: Yanlış depoya taşındı')
  await expect(bacak(page, tablo, 'giriş')).toContainText('Geri alındı')
  await expect(tablo.getByRole('row').filter({ hasText: 'Geri alınan hareket: Depo transferi (çıkış)' })).toHaveCount(1)
  await expect(tablo.getByRole('row').filter({ hasText: 'Geri alınan hareket: Depo transferi (giriş)' })).toHaveCount(1)
  await expect(tablo.getByRole('cell', { name: /^Geri alma \(giriş\)/ })).toHaveCount(1)
  await expect(tablo.getByRole('cell', { name: /^Geri alma \(çıkış\)/ })).toHaveCount(1)
  await expect(
    tablo.getByRole('row').filter({ hasText: /Depo transferi|Geri alma \(/ }).getByRole('button', { name: /^Geri al/ }),
  ).toHaveCount(0)
  await page.screenshot({ path: testInfo.outputPath('transfer-geri-al-liste.png'), fullPage: true })

  // Depolar eski miktarında; Geçmiş sekmesi aynı durumu gösteriyor.
  expect(await depoMiktari(page, adres, new RegExp(`^${DEPO_A}`))).toBe('10 adet')
  expect(await depoMiktari(page, adres, new RegExp(`^${DEPO_B}`))).toBe('1 adet')
  expect(await depoMiktari(page, adres, /^Toplam/)).toBe('11 adet')
  await page.goto(`${adres}?sekme=gecmis`)
  await expect(page.getByRole('row').filter({ hasText: 'Geri alındı' })).toHaveCount(2)
  await expect(page.getByText(/Geri alınan hareket: Depo transferi \(çıkış\)/)).toBeVisible()
  await expect(page.getByText(/Geri alınan hareket: Depo transferi \(giriş\)/)).toBeVisible()

  // Çalışan düğmeyi görmüyor (transferi yönetici yaptı; çalışan yalnız kendi hareketlerini görür).
  const calisanBaglam = await browser.newContext({ locale: 'tr-TR', timezoneId: 'Europe/Istanbul' })
  const calisan = await calisanBaglam.newPage()
  await girisYap(calisan, CALISAN)
  await calisan.goto(`/hareketler?urun=${adres.split('/').pop()}`)
  await expect(calisan.locator('section[aria-label="Hareket logu"]')).toBeVisible()
  await expect(calisan.getByRole('button', { name: /^Geri al/ })).toHaveCount(0)
  await calisanBaglam.close()
})

test('hedef depoda mal kalmadıysa pencere nedeni söyler ve geri almayı engeller', async ({ page }) => {
  await girisYap(page, YONETICI)
  const n = ek()
  const kod = `GY-${n}`
  const adres = await urunAc(page, kod, `Yetersiz Hedef ${n}`, 10, 1)
  await transferYap(page, adres, 10, 1, 4) // A 6, B 5

  // B'den 3 adet çıkış: B 2. Geri alma 4 istiyor.
  await page.goto('/hareket')
  await page.fill('input[name="barkod"]', kod)
  await page.press('input[name="barkod"]', 'Enter')
  const form = page.locator('form', { has: page.getByRole('button', { name: 'Kaydet' }) })
  await form.getByRole('radio', { name: 'Kullanım', exact: true }).check()
  await form.getByRole('radio', { name: new RegExp(DEPO_B) }).check()
  await form.locator('input[name="miktar"]').fill('3')
  await form.getByRole('button', { name: 'Kaydet' }).click()
  await expect(page.getByRole('status').filter({ hasText: `Yetersiz Hedef ${n}` })).toContainText(
    'Stok 11 birimden 8 birime değişti',
  )

  const tablo = await hareketler(page, adres)
  const pencere = await pencereAc(page, bacak(page, tablo, 'çıkış'), 'Transferi geri al')
  await expect(pencere.getByRole('alert')).toHaveText(
    `Geri alma stoğu eksiye düşürür: ${DEPO_B} deposunda 2 var, 4 gerekiyor`,
  )
  await expect(pencere.getByRole('button', { name: 'Transferi geri al' })).toHaveCount(0)
  await expect(pencere.getByLabel('Geri alma nedeni')).toHaveCount(0)
  await pencere.getByRole('button', { name: 'Kapat', exact: true }).click()
  await expect(pencere).toHaveCount(0)
  expect(await depoMiktari(page, adres, new RegExp(`^${DEPO_B}`))).toBe('2 adet')
})

test('transferden sonra sayım yapıldıysa onay kutusu işaretlenmeden geri alınamaz', async ({ page }) => {
  await girisYap(page, YONETICI)
  const n = ek()
  const kod = `GS-${n}`
  const adres = await urunAc(page, kod, `Sonraki Sayım ${n}`, 10, 1)
  await transferYap(page, adres, 10, 1, 4) // A 6, B 5

  // Sayım olmadan uyarı ve kutu yok.
  let tablo = await hareketler(page, adres)
  let pencere = await pencereAc(page, bacak(page, tablo, 'giriş'), 'Transferi geri al')
  await expect(pencere).not.toContainText('sayım yapılmış')
  await expect(pencere.getByRole('checkbox')).toHaveCount(0)
  await pencere.getByRole('button', { name: 'Vazgeç', exact: true }).click()
  await expect(pencere).toHaveCount(0)

  // Hedef depo sayıldı: B 5 → 7 (envanter dosyası sayım düzeltmesi yazıyor).
  await envanter(page, kod, `Sonraki Sayım ${n}`, [[DEPO_B, 7]])

  tablo = await hareketler(page, adres)
  pencere = await pencereAc(page, bacak(page, tablo, 'giriş'), 'Transferi geri al')
  await expect(pencere).toContainText(`Bu işlemden sonra ${DEPO_A} ya da ${DEPO_B} için sayım yapılmış.`)
  await expect(etki(pencere)).toContainText(`${DEPO_B}: mevcut7 adet`)
  await expect(etki(pencere)).toContainText(`${DEPO_B}: geri alma sonrası3 adet`)

  const onay = pencere.getByRole('button', { name: 'Transferi geri al' })
  const kutu = pencere.getByRole('checkbox', { name: 'Sonraki sayımı gördüm; geri almayı onaylıyorum.' })
  await pencere.getByLabel('Geri alma nedeni').fill('Sayım öncesi yanlış transfer')
  // Neden yazıldı ama kutu işaretsiz: düğme kapalı.
  await expect(kutu).not.toBeChecked()
  await expect(onay).toBeDisabled()
  await kutu.check()
  await expect(onay).toBeEnabled()
  await onay.click()
  await expect(pencere.getByRole('status')).toContainText('Transfer geri alındı. Toplam stok değişmedi: 13 adet')
  await pencere.getByRole('button', { name: 'Kapat', exact: true }).click()

  expect(await depoMiktari(page, adres, new RegExp(`^${DEPO_A}`))).toBe('10 adet')
  expect(await depoMiktari(page, adres, new RegExp(`^${DEPO_B}`))).toBe('3 adet')
})

test('onaylanan sayımdan sonra yeni sayım yapılırsa, miktar aynı kalsa da pencere yeniden onay ister', async ({
  page,
  browser,
}, testInfo) => {
  await girisYap(page, YONETICI)
  const n = ek()
  const kod = `GY-${n}`
  const ad = `Yeniden Onay ${n}`
  const adres = await urunAc(page, kod, ad, 10, 1)
  await transferYap(page, adres, 10, 1, 4) // A 6, B 5
  await envanter(page, kod, ad, [[DEPO_B, 7]])

  const tablo = await hareketler(page, adres)
  const pencere = await pencereAc(page, bacak(page, tablo, 'çıkış'), 'Transferi geri al')
  const onay = pencere.getByRole('button', { name: 'Transferi geri al' })
  const kutu = pencere.getByRole('checkbox', { name: 'Sonraki sayımı gördüm; geri almayı onaylıyorum.' })
  await pencere.getByLabel('Geri alma nedeni').fill('Yanlış depoya taşındı')
  await kutu.check()
  await expect(onay).toBeEnabled()

  // Pencere açıkken başka oturumda depo iki kez daha sayılıyor: 7 → 9 → 7.
  // Gösterilen miktar yine doğru; değişen yalnız en son sayımın kendisi.
  const diger = await yoneticiSayfasi(browser)
  await envanter(diger, kod, ad, [[DEPO_B, 9]])
  // A satırı miktarı değiştirmiyor; yalnız dosya içeriğini ilk sayım dosyasından
  // ayırıyor (aynı içerik ikinci kez ayrı bir onay ister).
  await envanter(diger, kod, ad, [
    [DEPO_A, 6],
    [DEPO_B, 7],
  ])
  await diger.context().close()

  await onay.click()
  await expect(pencere).toContainText('Bu transferden sonra ilgili depolardan birinde sayım yapılmış.')
  await expect(pencere.getByRole('status')).toHaveCount(0)
  await expect(etki(pencere)).toContainText(`${DEPO_B}: mevcut7 adet`)
  // Önceki işaret eski sayımı onaylıyordu: kutu sıfırlandı, düğme kapalı.
  await expect(kutu).not.toBeChecked()
  await expect(onay).toBeDisabled()
  await page.screenshot({ path: testInfo.outputPath('transfer-yeniden-onay.png') })

  await kutu.check()
  await onay.click()
  await expect(pencere.getByRole('status')).toContainText('Transfer geri alındı. Toplam stok değişmedi: 13 adet')
  await pencere.getByRole('button', { name: 'Kapat', exact: true }).click()

  await expect(tablo.getByRole('cell', { name: /^Geri alma \(giriş\)/ })).toHaveCount(1)
  await expect(tablo.getByRole('cell', { name: /^Geri alma \(çıkış\)/ })).toHaveCount(1)
  expect(await depoMiktari(page, adres, new RegExp(`^${DEPO_A}`))).toBe('10 adet')
  expect(await depoMiktari(page, adres, new RegExp(`^${DEPO_B}`))).toBe('3 adet')
})

test('cevap gelmezse pencere kilitlenir; Tekrar dene yalnız iki ters hareket yazar', async ({ page }) => {
  await girisYap(page, YONETICI)
  const n = ek()
  const adres = await urunAc(page, `GB-${n}`, `Belirsiz Transfer ${n}`, 10, 1)
  await transferYap(page, adres, 10, 1, 4)

  const tablo = await hareketler(page, adres)
  const pencere = await pencereAc(page, bacak(page, tablo, 'çıkış'), 'Transferi geri al')
  const neden = pencere.getByLabel('Geri alma nedeni')
  await neden.fill('Transfer yanlış girildi')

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
  await pencere.getByRole('button', { name: 'Transferi geri al' }).click()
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

  // Aynı anahtarla aynı istek: kapı ilk çifti döndürüyor.
  await pencere.getByRole('button', { name: 'Tekrar dene' }).click()
  await expect(pencere.getByRole('status')).toContainText('Transfer geri alındı. Toplam stok değişmedi: 11 adet')
  expect(await ayrilmaSorulur()).toBe(false)
  await pencere.getByRole('button', { name: 'Kapat', exact: true }).click()

  await expect(tablo.getByRole('cell', { name: /^Geri alma \(giriş\)/ })).toHaveCount(1)
  await expect(tablo.getByRole('cell', { name: /^Geri alma \(çıkış\)/ })).toHaveCount(1)
  expect(await depoMiktari(page, adres, new RegExp(`^${DEPO_A}`))).toBe('10 adet')
  expect(await depoMiktari(page, adres, new RegExp(`^${DEPO_B}`))).toBe('1 adet')
})

test('yönetici depoya atamayı geri alır: miktar Atanmamış Stoğa döner', async ({ page }, testInfo) => {
  await girisYap(page, YONETICI)
  const adres = await urunAdresi(page, ESKI_STOKLU)
  await page.goto(`${adres}?sekme=depolar`)
  const dagilim = page.locator('section[aria-label="Depolara göre stok"]')
  const bekleyen = dagilim.getByRole('row', { name: /^Depoya atama bekliyor/ })
  const eskiMetin = await bekleyen.locator('td').innerText()
  const toplamMetin = await dagilim.getByRole('row', { name: /^Toplam/ }).locator('td').innerText()
  const eski = Number(eskiMetin.replace(/\D/g, ''))
  expect(eski).toBeGreaterThan(3)
  /** "38 adet" kalıbında miktarı değiştirir; birim seed'den geliyor. */
  const ile = (miktar: number) => eskiMetin.replace(String(eski), String(miktar))

  const bolum = page.locator('section[aria-label="Depoya ata"]')
  await bolum.locator('select[name="depo"]').selectOption({ label: `${DEPO_A} — ${ile(0)}` })
  await bolum.locator('input[name="miktar"]').fill('3')
  await bolum.getByRole('button', { name: 'Depoya ata' }).click()
  await expect(page.getByText('Stok depoya atandı.')).toBeVisible()
  expect(await bekleyen.locator('td').innerText()).toBe(ile(eski - 3))

  const tablo = await hareketler(page, adres)
  // Bu koşunun ataması notundaki depo adıyla ayrılıyor (ürünün eski hareketleri de listede).
  const atama = tablo.getByRole('row').filter({ hasText: `Depoya atama: Atanmamış stok → ${DEPO_A}` })
  await expect(atama).toHaveCount(2)
  const pencere = await pencereAc(page, atama.first(), 'Depoya atamayı geri al')
  await expect(pencere).toContainText('İşlemDepoya atama')
  await expect(pencere).toContainText('KaynakAtanmamış Stok')
  await expect(pencere).toContainText(`Hedef${DEPO_A}`)
  await expect(etki(pencere)).toContainText(`Atanmamış Stok: mevcut${ile(eski - 3)}`)
  await expect(etki(pencere)).toContainText(`Atanmamış Stok: geri alma sonrası${ile(eski)}`)
  await expect(etki(pencere)).toContainText(`${DEPO_A}: mevcut${ile(3)}`)
  await expect(etki(pencere)).toContainText(`${DEPO_A}: geri alma sonrası${ile(0)}`)
  await expect(etki(pencere)).toContainText(`Toplam stok (değişmez)${toplamMetin}`)
  await pencere.getByLabel('Geri alma nedeni').fill('Yanlış depoya atandı')
  await page.screenshot({ path: testInfo.outputPath('atama-geri-al-masaustu.png') })
  await pencere.getByRole('button', { name: 'Depoya atamayı geri al' }).click()
  await expect(pencere.getByRole('status')).toContainText(`Depoya atama geri alındı. Toplam stok değişmedi: ${toplamMetin}`)
  await pencere.getByRole('button', { name: 'Kapat', exact: true }).click()

  await expect(atama.getByRole('button', { name: /^Geri al/ })).toHaveCount(0)
  await expect(atama.filter({ hasText: 'Geri alındı' })).toHaveCount(2)

  // Ürün yeniden "Depoya atama bekliyor": atanmamış stok başladığı miktarda, toplam aynı.
  expect(await depoMiktari(page, adres, /^Depoya atama bekliyor/)).toBe(eskiMetin)
  expect(await depoMiktari(page, adres, /^Toplam/)).toBe(toplamMetin)
})

test('375 px: transfer penceresi ekrana sığar, yatay taşma yok', async ({ page }, testInfo) => {
  await page.setViewportSize({ width: 375, height: 800 })
  await girisYap(page, YONETICI)
  const n = ek()
  const kod = `GM-${n}`
  const adres = await urunAc(page, kod, `Dar Ekran Uzun Ürün Adı Hırdavat Malzemesi ${n}`, 10, 1)
  await transferYap(page, adres, 10, 1, 4)
  // Sayım uyarısı ve onay kutusu da görünsün: pencerenin en uzun hali.
  await envanter(page, kod, `Dar Ekran Uzun Ürün Adı Hırdavat Malzemesi ${n}`, [[DEPO_B, 6]])

  const tablo = await hareketler(page, adres)
  const pencere = await pencereAc(page, bacak(page, tablo, 'giriş'), 'Transferi geri al')
  const kutu = (await pencere.boundingBox())!
  expect(kutu.x).toBeGreaterThanOrEqual(0)
  expect(kutu.x + kutu.width).toBeLessThanOrEqual(375)
  expect(kutu.y + kutu.height).toBeLessThanOrEqual(800)
  // Pencerenin içeriği yatay kaymıyor.
  expect(await pencere.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true)
  await page.screenshot({ path: testInfo.outputPath('transfer-geri-al-375-ust.png') })

  await pencere.getByLabel('Geri alma nedeni').fill('Dar ekranda transfer geri alma')
  const onayKutusu = pencere.getByRole('checkbox', { name: 'Sonraki sayımı gördüm; geri almayı onaylıyorum.' })
  await onayKutusu.scrollIntoViewIfNeeded()
  await onayKutusu.check()
  const onay = pencere.getByRole('button', { name: 'Transferi geri al' })
  await onay.scrollIntoViewIfNeeded()
  await expect(onay).toBeInViewport()
  await expect(pencere.getByRole('button', { name: 'Vazgeç', exact: true })).toBeInViewport()
  await page.screenshot({ path: testInfo.outputPath('transfer-geri-al-375.png') })
  await onay.click()
  await expect(pencere.getByRole('status')).toContainText('Transfer geri alındı. Toplam stok değişmedi: 12 adet')
  await pencere.getByRole('button', { name: 'Kapat', exact: true }).click()
  await expect(tablo.getByRole('row').filter({ hasText: 'Geri alındı' })).toHaveCount(2)
})
