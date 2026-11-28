import { type Locator, type Page, expect, test } from '@playwright/test'

/**
 * ============================================================================
 * PRD-26 Dilim 3 — DOSYADAN AKTAR: TEK EKRAN, İKİ İŞLEM TÜRÜ (gerçek tarayıcı)
 *
 * Sınanan:
 *   - varsayılan tür yok; tür seçilmeden dosya seçilemiyor; dosya yüklenince
 *     tür kilitleniyor; eski `/stok/envanter` adresi türü seçili açıyor;
 *     stok sayfasında tek "Dosyadan Aktar" butonu;
 *   - Envanteri Güncelle'de fiyat seçeneği varsayılan kapalı; seçilince ikinci
 *     onay penceresi; onaydan sonra stok ve alış fiyatı birlikte değişiyor;
 *   - Mal Kabul'de aynı içerik açık onaysız uygulanmıyor; seçilmemiş dosya
 *     fiyatı ürüne yazılmıyor;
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
const ENVANTER = 'Malzeme Kodu;Malzeme Açıklaması;Ambar;Envanter Miktarı;Birim;Alış Fiyatı'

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
  await page.getByRole('button', { name: /oku ve önizle/i }).click()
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
  await page.getByRole('button', { name: /oku ve önizle/i }).click()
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
  await expect(ilk).toContainText('Stoğa eklenecek')
  await expect(ilk.getByRole('checkbox', { name: 'Alış fiyatlarını güncelle' })).not.toBeChecked()
  await ilk.getByRole('button', { name: /satırı aktar/ }).click()
  await sonuc(page, 'Aktarım tamamlandı.')
  let satir = await kategoriSatiri(page, kategori)
  await expect(satir).toContainText('50,00 ₺')

  // 2. Envanteri Güncelle: stok 8; alış fiyatı 12 yalnız seçilince ve onayla.
  const sayim = await onizle(page, 'envanter', `sayim-${n}.csv`, [ENVANTER, `${kod};Aktarım Ürünü;${depo};8;AD;12`])
  const alis = sayim.getByRole('checkbox', { name: 'Alış fiyatlarını güncelle' })
  await expect(alis).not.toBeChecked()
  await expect(sayim).toContainText('alış fiyatı güncellemesi kapalı')
  await alis.check()
  await expect(sayim).toContainText('1 mevcut ürünün alış fiyatı değişecek', { timeout: 30_000 })
  await expect(sayim).toContainText('10,00 → 12,00')
  await sayim.getByRole('button', { name: /satırı uygula/ }).click()
  const pencere = page.getByRole('dialog', { name: 'Fiyat güncellemesini onaylayın' })
  await expect(pencere).toBeVisible()
  // Vazgeç: hiçbir şey yazılmıyor, önizleme duruyor.
  await pencere.getByRole('button', { name: 'Vazgeç' }).click()
  await expect(pencere).toHaveCount(0)
  await sayim.getByRole('button', { name: /satırı uygula/ }).click()
  await page.getByRole('dialog').getByRole('button', { name: 'Fiyatları güncelle ve aktar' }).click()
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
  await expect(tekrar).toContainText('Gelen Miktar içeriği daha önce uygulandı')
  const aktar = tekrar.getByRole('button', { name: /satırı aktar/ })
  await expect(aktar).toBeDisabled()
  await tekrar.getByRole('checkbox', { name: /yeni bir mal kabulüdür/ }).check()
  await aktar.click()
  await sonuc(page, 'Aktarım tamamlandı.')
  satir = await kategoriSatiri(page, kategori)
  await expect(satir).toContainText('156,00 ₺')
  await expect(satir).toContainText('13')

  // Panel: 5 (mal kabulü) → 8 (sayım) → 13 (onaylı tekrar). Aynı depoda; çift sayım yok.
  expect(await panelToplamAdet(page)).toBe(panelOnce + 13)
})
