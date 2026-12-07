import { type Locator, type Page, expect, test } from '@playwright/test'
import { okuVeOnizle } from './aktarim-adimlari'

/**
 * ============================================================================
 * T224 Dilim 3 — ÜRÜN AKTARIMINDA KONTROLLÜ FİYAT GÜNCELLEMESİ (PRC-16)
 *
 * Tarayıcıda sınanan şey core testlerinin göremediği kısım: seçim kutuları
 * varsayılan kapalı mı, sütunu olmayan fiyat seçilemiyor mu, önizleme eski →
 * yeni fiyatı gösteriyor mu, ikinci onay penceresi (K1, modal) her açık
 * seçenekte çıkıyor mu (K2), klavyeyle ve dar ekranda kullanılabiliyor mu,
 * sonuç gerçekleşen sayıları gösteriyor mu (K3). Onayın sunucu tarafı ve
 * yarışlar core'da (`price-import.test.ts`).
 *
 * Her test kendi sentetik ürünlerini yaratıyor (demo ürünlerine dokunmuyor).
 * ============================================================================
 */

const YONETICI = { email: 'admin@yilmaz.example', parola: 'admin123' }
const ek = () => `${Date.now().toString().slice(-6)}${Math.floor(Math.random() * 90 + 10)}`
const BASLIK = 'Stok Kodu;Ürün Adı;Alış Fiyatı;Satış Fiyatı'

async function girisYap(page: Page) {
  await page.goto('/giris')
  await page.fill('input[name="email"]', YONETICI.email)
  await page.fill('input[name="parola"]', YONETICI.parola)
  await page.getByRole('button', { name: 'Giriş yap' }).click()
  await page.waitForURL('**/panel')
}

async function onizle(page: Page, satirlar: string[], baslik = BASLIK): Promise<Locator> {
  await page.goto('/urunler/aktar?tur=mal-kabul')
  await page.setInputFiles('input[type="file"]', {
    name: `fiyat-${ek()}.csv`,
    mimeType: 'text/csv',
    buffer: Buffer.from([baslik, ...satirlar].join('\n'), 'utf-8'),
  })
  await okuVeOnizle(page)
  const onizleme = page.locator('section[aria-label="Önizleme"]')
  await expect(onizleme, 'önizleme gelmedi').toBeVisible({ timeout: 30_000 })
  return onizleme
}

async function sonucBekle(page: Page): Promise<Locator> {
  const sonuc = page.locator('section[aria-label="Sonuç"]')
  await expect(sonuc, 'sonuç paneli gelmedi').toContainText('Aktarım tamamlandı.', { timeout: 60_000 })
  return sonuc
}

/** Fiyatlı mevcut ürün: dosyayla açılıyor (yeni ürün fiyatları seçeneklerden bağımsız). */
async function urunAc(page: Page, kod: string, alis: string, satis: string) {
  await onizle(page, [`${kod};Fiyat Kalemi ${kod};${alis};${satis}`])
  await page.getByRole('button', { name: /satırı aktar/i }).click()
  await sonucBekle(page)
}

async function fiyatlar(page: Page, kod: string): Promise<{ alis: string; satis: string }> {
  await page.goto(`/stok?ara=${encodeURIComponent(kod)}`)
  const urun = (await page.locator('table a[href^="/urunler/"]').first().getAttribute('href'))!
  await page.goto(urun)
  return {
    alis: await page.locator('input[name="alis"]').inputValue(),
    satis: await page.locator('input[name="satis"]').inputValue(),
  }
}

/** Görünen fiyat "12,50" ya da "12.50" olabilir; karşılaştırma kuruş metniyle. */
const kurus = (deger: string) => deger.replace('.', ',').replace(/^(\d+)$/, '$1,00')

test.beforeEach(async ({ page }) => {
  page.on('pageerror', (err) => {
    throw new Error(`Sayfada işlenmemiş hata: ${err.message}`)
  })
})

test('varsayılan kapalı: mevcut fiyat değişmiyor, onay penceresi çıkmıyor; yeni ürün dosya fiyatıyla açılıyor', async ({
  page,
}) => {
  const kod = `F1-${ek()}`
  const yeni = `F1Y-${ek()}`
  await girisYap(page)
  await urunAc(page, kod, '10', '20')

  const onizleme = await onizle(page, [`${kod};Fiyat Kalemi ${kod};11;21`, `${yeni};Yeni Kalem ${yeni};3;5`])
  const alisKutu = onizleme.getByRole('checkbox', { name: 'Alış fiyatlarını güncelle' })
  const satisKutu = onizleme.getByRole('checkbox', { name: 'Satış fiyatlarını güncelle' })
  await expect(alisKutu).not.toBeChecked()
  await expect(satisKutu).not.toBeChecked()
  await expect(onizleme).toContainText('alış fiyatı güncellemesi kapalı')

  await page.getByRole('button', { name: /satırı aktar/i }).click()
  await expect(page.getByRole('dialog')).toHaveCount(0)
  const sonuc = await sonucBekle(page)
  await expect(sonuc).toContainText('Fiyat güncellemesi kapalıydı')

  const f = await fiyatlar(page, kod)
  expect([kurus(f.alis), kurus(f.satis)]).toEqual(['10,00', '20,00'])
  const y = await fiyatlar(page, yeni)
  expect([kurus(y.alis), kurus(y.satis)]).toEqual(['3,00', '5,00'])
})

test('yalnız satış: eski → yeni görünüyor; Vazgeç ve Escape hiçbir şey yazmıyor; onay yalnız satışı güncelliyor', async ({
  page,
}) => {
  const kod = `F2-${ek()}`
  await girisYap(page)
  await urunAc(page, kod, '10', '20')

  const onizleme = await onizle(page, [`${kod};Fiyat Kalemi ${kod};11;25`])
  const satisKutu = onizleme.getByRole('checkbox', { name: 'Satış fiyatlarını güncelle' })
  const aktar = page.getByRole('button', { name: /satırı aktar/i })
  await satisKutu.check()
  // Yeniden hesaplanırken kutular ve aktar düğmesi kapalı; bitince açılıyor.
  await expect(onizleme.locator('fieldset')).toHaveAttribute('aria-busy', 'false', { timeout: 15_000 })
  await expect(satisKutu).toBeChecked()
  await expect(aktar).toBeEnabled()
  await expect(onizleme).toContainText('1 mevcut ürünün satış fiyatı değişecek')
  await expect(onizleme.getByRole('table')).toContainText('20,00 → 25,00')
  await expect(onizleme).toContainText('alış fiyatı güncellemesi kapalı')

  // Klavye: pencere açılınca odak Vazgeç'te, Tab pencere içinde dönüyor, Escape kapatıyor.
  await aktar.click()
  const pencere = page.getByRole('dialog', { name: 'Fiyat güncellemesini onaylayın' })
  await expect(pencere).toBeVisible()
  await expect(pencere).toContainText('1 mevcut ürünün satış fiyatı değişecek')
  const vazgec = pencere.getByRole('button', { name: 'Vazgeç' })
  const onayla = pencere.getByRole('button', { name: 'Fiyatları güncelle ve aktar' })
  await expect(vazgec).toBeFocused()
  await page.keyboard.press('Tab')
  await expect(onayla).toBeFocused()
  await page.keyboard.press('Tab')
  await expect(vazgec).toBeFocused()
  await page.keyboard.press('Escape')
  await expect(pencere).toHaveCount(0)
  await expect(aktar).toBeFocused()

  // Vazgeç: önizleme duruyor, hiçbir şey yazılmadı.
  await aktar.click()
  await pencere.getByRole('button', { name: 'Vazgeç' }).click()
  await expect(pencere).toHaveCount(0)
  await expect(onizleme).toBeVisible()

  await aktar.click()
  await pencere.getByRole('button', { name: 'Fiyatları güncelle ve aktar' }).click()
  const sonuc = await sonucBekle(page)
  await expect(sonuc).toContainText('Satış fiyatı güncellenen ürün1')
  await expect(sonuc).not.toContainText('Alış fiyatı güncellenen ürün')

  const f = await fiyatlar(page, kod)
  expect([kurus(f.alis), kurus(f.satis)]).toEqual(['10,00', '25,00'])
})

test('sütunu olmayan fiyat seçilemiyor ve sebebi yazıyor', async ({ page }) => {
  const kod = `F3-${ek()}`
  await girisYap(page)
  await urunAc(page, kod, '10', '20')

  const onizleme = await onizle(page, [`${kod};Fiyat Kalemi ${kod};12`], 'Stok Kodu;Ürün Adı;Alış Fiyatı')
  await expect(onizleme.getByRole('checkbox', { name: /Satış fiyatlarını güncelle/ })).toBeDisabled()
  await expect(onizleme).toContainText('Dosyada Satış Fiyatı sütunu yok.')
  await expect(onizleme.getByRole('checkbox', { name: /Alış fiyatlarını güncelle/ })).toBeEnabled()
})

test('0 fiyat: onay penceresi 0,00 uyarısı veriyor; dar ekranda düğmeler tam genişlik ve dokunulabilir', async ({
  page,
}) => {
  const kod = `F4-${ek()}`
  await girisYap(page)
  await urunAc(page, kod, '10', '20')

  await page.setViewportSize({ width: 375, height: 812 })
  const onizleme = await onizle(page, [`${kod};Fiyat Kalemi ${kod};10;0`])
  await onizleme.getByRole('checkbox', { name: 'Satış fiyatlarını güncelle' }).check()
  await expect(onizleme.locator('fieldset')).toHaveAttribute('aria-busy', 'false', { timeout: 15_000 })
  await expect(onizleme).toContainText('1 tanesi 0,00 olacak')

  await page.getByRole('button', { name: /satırı aktar/i }).click()
  const pencere = page.getByRole('dialog', { name: 'Fiyat güncellemesini onaylayın' })
  await expect(pencere).toContainText('0,00 olacak')
  for (const ad of ['Vazgeç', 'Fiyatları güncelle ve aktar']) {
    const kutu = (await pencere.getByRole('button', { name: ad }).boundingBox())!
    expect(kutu.height, `${ad} düğmesi en az 48 px`).toBeGreaterThanOrEqual(48)
    expect(kutu.width, `${ad} düğmesi tam genişliğe yakın`).toBeGreaterThan(300)
    expect(kutu.y + kutu.height, `${ad} düğmesi ekranda`).toBeLessThanOrEqual(812)
  }
  await pencere.getByRole('button', { name: 'Fiyatları güncelle ve aktar' }).click()
  await sonucBekle(page)

  await page.setViewportSize({ width: 1280, height: 720 })
  expect(kurus((await fiyatlar(page, kod)).satis)).toBe('0,00')
})

test('aç-kapat: kapalıya dönen seçenekte onay penceresi çıkmıyor, fiyat yazılmıyor', async ({ page }) => {
  const kod = `F5-${ek()}`
  await girisYap(page)
  await urunAc(page, kod, '10', '20')

  const onizleme = await onizle(page, [`${kod};Fiyat Kalemi ${kod};15;30`])
  const alisKutu = onizleme.getByRole('checkbox', { name: 'Alış fiyatlarını güncelle' })
  await alisKutu.check()
  await expect(onizleme).toContainText('1 mevcut ürünün alış fiyatı değişecek', { timeout: 15_000 })
  await alisKutu.uncheck()
  await expect(onizleme).toContainText('alış fiyatı güncellemesi kapalı', { timeout: 15_000 })
  await expect(alisKutu).not.toBeChecked()

  await page.getByRole('button', { name: /satırı aktar/i }).click()
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await sonucBekle(page)
  const f = await fiyatlar(page, kod)
  expect([kurus(f.alis), kurus(f.satis)]).toEqual(['10,00', '20,00'])
})
