import { type Locator, type Page, expect, test } from '@playwright/test'
import { aktarVeOnayla, okuVeOnizle, sonOnay, yeniDepolariOnayla } from './aktarim-adimlari'

/**
 * ============================================================================
 * PRD-26 Dilim 3 — DOSYADAN AKTAR: TEK EKRAN, İKİ İŞLEM TÜRÜ (gerçek tarayıcı)
 *
 * Sınanan:
 *   - varsayılan tür yok; tür seçilmeden dosya seçilemiyor; dosya yüklenince
 *     tür kilitleniyor; eski `/stok/envanter` adresi türü seçili açıyor;
 *     stok sayfasında tek "Dosyadan Aktar" butonu;
 *   - dosyadaki yeni depo onaysız açılmıyor; onaysız tek satır atlanıyor ve
 *     aktarım başlamıyor (B4, KK2); onay son onay penceresinde görünüyor;
 *   - Envanteri Güncelle'de fiyat seçeneği varsayılan kapalı; son onay penceresi
 *     (KK3) fiyat güncellemesini söylüyor; onaydan sonra stok ve alış fiyatı
 *     birlikte değişiyor;
 *   - Mal Kabul'de aynı içerik açık onaysız uygulanmıyor; seçilmemiş dosya
 *     fiyatı ürüne yazılmıyor;
 *   - onaysız yeni depo yüzünden kısmen işlenen dosya yeniden yüklenince uyarı
 *     mükerrer stok riskini söylüyor ve tekrar onayı olmadan aktarım başlamıyor;
 *   - her adımda kategori stok değeri = miktar × alış fiyatı (PRC-12).
 *
 * DEPO AÇIYOR (Ambar sütunu): t219 gibi ikinci demo işletmesinde (Demir) ve
 * yalnız izole veritabanında (`E2E_IZOLE_DB=1`, T150) ya da CI'da koşuyor.
 * ============================================================================
 */

test.skip(
  !process.env.CI && process.env.E2E_IZOLE_DB !== '1',
  "Depo açıyor: yalnız izole veritabanında (E2E_IZOLE_DB=1) ya da CI'da koşar (T150)",
)

const YONETICI = { email: 'admin@demir.example', parola: 'admin123' }
const ek = () => Date.now().toString().slice(-7)

const MAL_KABUL = 'Stok Kodu;Ürün Adı;Birim;Kategori;Alış Fiyatı;Satış Fiyatı;Gelen Miktar;Ambar'
const ENVANTER = 'Malzeme Kodu;Malzeme Adı;Ambar;Envanter Miktarı;Birim;Alış Fiyatı'

async function girisYap(page: Page) {
  await page.goto('/giris')
  await page.fill('input[name="email"]', YONETICI.email)
  await page.fill('input[name="parola"]', YONETICI.parola)
  await page.getByRole('button', { name: 'Giriş yap' }).click()
  await page.waitForURL('**/panel')
}

async function onizle(page: Page, tur: 'mal-kabul' | 'envanter', ad: string, satirlar: string[]): Promise<Locator> {
  await page.goto(`/urunler/aktar?tur=${tur}`)
  await page.setInputFiles('input[type="file"]', {
    name: ad,
    mimeType: 'text/csv',
    buffer: Buffer.from(satirlar.join('\n'), 'utf-8'),
  })
  await okuVeOnizle(page)
  const onizleme = page.locator('section[aria-label="Önizleme"]')
  await expect(onizleme, 'önizleme gelmedi').toBeVisible({ timeout: 30_000 })
  return onizleme
}

async function sonuc(page: Page, metin: string) {
  const panel = page.locator('section[aria-label="Sonuç"]')
  await expect(panel, 'sonuç paneli gelmedi').toContainText(metin, { timeout: 60_000 })
  return panel
}

/** Paneldeki "Toplam stok" kartının büyük sayısı (T256; işletmede adetli ürün var). */
async function panelToplamAdet(page: Page): Promise<number> {
  await page.goto('/panel')
  const kart = page.locator('section[aria-label="Özet"] div, section[aria-label="Özet"] a').filter({
    has: page.getByText('Toplam stok', { exact: true }),
  })
  const sayi = kart.locator('p').first()
  await expect(sayi).toContainText('adet')
  return Number((await sayi.innerText()).replace(/adet/, '').replace(/\./g, '').trim())
}

/** Kategoriler sayfasında kategorinin toplam miktarı ve stok değeri satırı. */
async function kategoriSatiri(page: Page, kategori: string): Promise<Locator> {
  await page.goto('/kategoriler')
  return page.getByRole('row', { name: new RegExp(kategori) })
}

test('tür seçilmeden dosya seçilemiyor, yükleyince tür kilitleniyor, eski adres türü seçili açıyor', async ({ page }) => {
  await girisYap(page)

  await page.goto('/stok')
  await expect(page.getByRole('link', { name: 'Envanteri güncelle' })).toHaveCount(0)
  await page.getByRole('link', { name: 'Dosyadan Aktar' }).click()
  await expect.poll(() => new URL(page.url()).pathname).toBe('/urunler/aktar')

  const malKabul = page.getByRole('radio', { name: /Mal Kabul/ })
  const envanter = page.getByRole('radio', { name: /Envanteri Güncelle/ })
  await expect(malKabul).not.toBeChecked()
  await expect(envanter).not.toBeChecked()
  await expect(page.locator('input[type="file"]')).toHaveCount(0)
  await expect(page.getByText('Dosya seçmeden önce işlem türünü seçin.')).toBeVisible()

  await envanter.check()
  await expect(page.getByText('yeni toplam stoğudur')).toBeVisible()
  await malKabul.check()
  await expect(page.getByText(/Gelen Miktar/).first()).toBeVisible()

  const n = ek()
  await page.setInputFiles('input[type="file"]', {
    name: `kilit-${n}.csv`,
    mimeType: 'text/csv',
    buffer: Buffer.from([MAL_KABUL, `KL-${n};Kilit Ürünü;Adet;;;;;`].join('\n'), 'utf-8'),
  })
  await okuVeOnizle(page)
  await expect(page.locator('section[aria-label="Önizleme"]')).toBeVisible({ timeout: 30_000 })
  await expect(envanter).toBeDisabled()
  await expect(malKabul).toBeDisabled()
  await expect(page.getByText('Dosya yüklendi; işlem türü değiştirilemez.')).toBeVisible()

  await page.goto('/stok/envanter')
  await expect.poll(() => page.url()).toContain('/urunler/aktar?tur=envanter')
  await expect(page.getByRole('radio', { name: /Envanteri Güncelle/ })).toBeChecked()
})

test('stok, alış fiyatı ve stok değeri: mal kabulü, fiyat onaylı sayım, onaylı tekrar', async ({ page }) => {
  const n = ek()
  const kod = `DA-${n}`
  const kategori = `Aktarım Kategori ${n}`
  const depo = `Aktar Depo ${n}`
  await girisYap(page)
  // T256: paneldeki toplam stok, işlemler sonunda tam bu ürünün miktarı kadar artmalı.
  const panelOnce = await panelToplamAdet(page)

  // 1. Mal Kabul: ürün açılıyor, 5 adet stoğa ekleniyor; değer 5 × 10 = 50.
  const ilk = await onizle(page, 'mal-kabul', `mal-kabul-${n}.csv`, [
    MAL_KABUL,
    `${kod};Aktarım Ürünü;Adet;${kategori};10;15;5;${depo}`,
  ])
  await expect(ilk.getByRole('checkbox', { name: 'Alış fiyatlarını güncelle' })).not.toBeChecked()
  // Yeni depo onaysız: tek satır atlanıyor, işlenecek satır yok, aktarım başlamıyor.
  const yeniDepolar = page.getByRole('group', { name: 'Yeni depolar bulundu' })
  await expect(yeniDepolar).toContainText(depo)
  await expect(yeniDepolar).toContainText('1 satır işlenmeyecek')
  await expect(ilk.getByRole('button', { name: /satırı aktar/ })).toBeDisabled()
  await yeniDepolariOnayla(page)
  await expect(ilk).toContainText('Stoğa eklenecek')
  await ilk.getByRole('button', { name: /satırı aktar/ }).click()
  const ilkOnay = sonOnay(page)
  await expect(ilkOnay).toContainText('1 yeni ürün oluşturulacaktır.')
  await expect(ilkOnay).toContainText(`1 yeni depo oluşturulacaktır: ${depo}.`)
  await expect(ilkOnay).toContainText('Yeni ürünler dosyadaki fiyatla oluşturulacaktır.')
  await expect(ilkOnay).not.toContainText('hatalı satır')
  await ilkOnay.getByRole('button', { name: 'Onayla ve aktar' }).click()
  await sonuc(page, 'Aktarım tamamlandı.')
  let satir = await kategoriSatiri(page, kategori)
  await expect(satir).toContainText('50,00 ₺')

  // 2. Envanteri Güncelle: stok 8; alış fiyatı 12 yalnız seçilince ve onayla.
  const sayim = await onizle(page, 'envanter', `sayim-${n}.csv`, [ENVANTER, `${kod};Aktarım Ürünü;${depo};8;AD;12`])
  const alis = sayim.getByRole('checkbox', { name: 'Alış fiyatlarını güncelle' })
  await expect(alis).not.toBeChecked()
  await expect(sayim).toContainText('Alış fiyatı güncellemesi kapalı')
  await alis.check()
  await expect(sayim).toContainText('1 mevcut ürünün alış fiyatı değişecek', { timeout: 30_000 })
  await expect(sayim).toContainText('10,00 → 12,00')
  // Depo artık var: yeni depo onayı istenmiyor.
  await expect(page.getByRole('group', { name: 'Yeni depolar bulundu' })).toHaveCount(0)
  await sayim.getByRole('button', { name: /satırı uygula/ }).click()
  const pencere = sonOnay(page)
  await expect(pencere).toBeVisible()
  await expect(pencere).toContainText('1 satır işlenecektir.')
  await expect(pencere).toContainText('1 mevcut ürünün alış fiyatı güncellenecektir.')
  await expect(pencere).toContainText('Eski fiyatlar fiyat geçmişinde kalır.')
  await expect(pencere).not.toContainText('yeni depo')
  // Vazgeç: hiçbir şey yazılmıyor, önizleme duruyor.
  await pencere.getByRole('button', { name: 'Vazgeç' }).click()
  await expect(pencere).toHaveCount(0)
  await sayim.getByRole('button', { name: /satırı uygula/ }).click()
  await pencere.getByRole('button', { name: 'Onayla ve aktar' }).click()
  const sayimSonuc = await sonuc(page, 'Envanter güncellendi.')
  await expect(sayimSonuc).toContainText('Alış fiyatı güncellenen ürün1')
  satir = await kategoriSatiri(page, kategori)
  await expect(satir).toContainText('96,00 ₺')

  // 3. Aynı Mal Kabul dosyası: açık onaysız başlamıyor. Onayla 5 adet daha;
  //    dosyadaki 10 TL seçilmedi, alış fiyatı 12'de kalıyor: 13 × 12 = 156.
  const tekrar = await onizle(page, 'mal-kabul', `mal-kabul-kopya-${n}.csv`, [
    MAL_KABUL,
    `${kod};Aktarım Ürünü;Adet;${kategori};10;15;5;${depo}`,
  ])
  await expect(tekrar.getByRole('alert')).toContainText('Bu dosya daha önce işlendi.')
  const aktar = tekrar.getByRole('button', { name: /satırı aktar/ })
  await expect(aktar).toBeDisabled()
  await tekrar.getByRole('checkbox', { name: /yeni bir mal kabulüdür/ }).check()
  await aktarVeOnayla(page, aktar)
  await sonuc(page, 'Aktarım tamamlandı.')
  satir = await kategoriSatiri(page, kategori)
  await expect(satir).toContainText('156,00 ₺')
  await expect(satir).toContainText('13')

  // Panel: 5 (mal kabulü) → 8 (sayım) → 13 (onaylı tekrar). Aynı depoda; çift sayım yok.
  expect(await panelToplamAdet(page)).toBe(panelOnce + 13)
})

/**
 * Kısmi Mal Kabul ve aynı dosyanın yeni aktarım olarak yeniden yüklenmesi.
 * Hareket anahtarı aktarım kaydına bağlı; yeni kayıt önceki kayıtta işlenen
 * satırları tanımıyor. Ekran bunu "güvenli" diye sunmamalı ve tekrar onayı
 * olmadan aktarım başlamamalı. Onaylı tekrarın sonucu bilinçli olarak
 * sürülmüyor: o yol ilk satırı ikinci kez ekler (bilinen kalan risk).
 */
test('kısmi mal kabulünden sonra aynı dosya: doğru uyarı, onaysız tekrar başlamıyor', async ({ page }) => {
  const n = ek()
  const kategori = `Kısmi Kategori ${n}`
  const varDepo = `Kısmi Var ${n}`
  const yeniDepo = `Kısmi Yeni ${n}`
  await girisYap(page)

  // Hazırlık: ilk depo onaylı bir aktarımla açılıyor.
  const hazirlik = await onizle(page, 'mal-kabul', `kismi-hazirlik-${n}.csv`, [
    MAL_KABUL,
    `KH-${n};Kısmi Hazırlık;Adet;${kategori};10;15;1;${varDepo}`,
  ])
  await aktarVeOnayla(page, hazirlik.getByRole('button', { name: /satırı aktar/ }), { yeniDepolar: true })
  await sonuc(page, 'Aktarım tamamlandı.')

  // 1. İki satır: biri var olan depoya, biri yeni depoya. Onaysız aktarım:
  //    yeni depo satırı tamamen atlanıyor, diğeri işleniyor.
  const dosya = [
    MAL_KABUL,
    `KA-${n};Kısmi A;Adet;${kategori};10;15;3;${varDepo}`,
    `KB-${n};Kısmi B;Adet;${kategori};10;15;4;${yeniDepo}`,
  ]
  const ilk = await onizle(page, 'mal-kabul', `kismi-${n}.csv`, dosya)
  const yeniDepolar = page.getByRole('group', { name: 'Yeni depolar bulundu' })
  await expect(yeniDepolar).toContainText(yeniDepo)
  await expect(yeniDepolar).toContainText(
    'Onay verilmezse bu depolara ait satırlar tamamen atlanır. Dosyadaki diğer satırlar işlenir.',
  )
  await expect(yeniDepolar).toContainText('1 satır işlenmeyecek')
  await expect(ilk.getByRole('alert')).toHaveCount(0)
  await aktarVeOnayla(page, ilk.getByRole('button', { name: /satırı aktar/ }))
  await sonuc(page, 'Aktarım tamamlandı.')
  // Hazırlık 1 + A 3 = 4 adet; B yazılmadı.
  await expect(await kategoriSatiri(page, kategori)).toContainText('40,00 ₺')

  // 2. Aynı içerik yeni aktarım olarak: doğru uyarı, eski "güvenli" cümlesi yok,
  //    tekrar onayı kapalı ve aktarım başlamıyor; yeni depo onayı da açmıyor.
  const tekrar = await onizle(page, 'mal-kabul', `kismi-yeniden-${n}.csv`, dosya)
  const uyari = tekrar.getByRole('alert')
  await expect(uyari).toContainText(
    'Bu dosya daha önce işlendi. Yeniden aktarırsanız daha önce eklenen stoklar tekrar eklenebilir. Yalnızca işlenmemiş satırları içeren yeni bir dosya yüklemeniz önerilir.',
  )
  await expect(uyari).toContainText(`Önceki aktarım: kismi-${n}.csv`)
  await expect(uyari).not.toContainText('güvenlidir')
  const tekrarKutusu = tekrar.getByRole('checkbox', { name: /yeni bir mal kabulüdür/ })
  await expect(tekrarKutusu).not.toBeChecked()
  const aktar = tekrar.getByRole('button', { name: /satırı aktar/ })
  await expect(aktar).toBeDisabled()
  await yeniDepolariOnayla(page)
  await expect(tekrarKutusu).not.toBeChecked()
  await expect(aktar).toBeDisabled()

  // Hiçbir şey yazılmadı: değer hâlâ 40.
  await expect(await kategoriSatiri(page, kategori)).toContainText('40,00 ₺')
})
