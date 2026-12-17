import { type Locator, type Page, expect, test } from '@playwright/test'
import { aktarVeOnayla, okuVeOnizle, sonOnay, yeniDepolariOnayla } from './aktarim-adimlari'

/**
 * ============================================================================
 * T224 Dilim 3 — ÜRÜN AKTARIMINDA KONTROLLÜ FİYAT GÜNCELLEMESİ (PRC-16)
 *
 * Tarayıcıda sınanan şey core testlerinin göremediği kısım: seçim kutuları
 * varsayılan kapalı mı, sütunu olmayan fiyatın kutusu gizli mi (T280), önizleme
 * eski → yeni fiyatı gösteriyor mu, son onay penceresi (KK3, modal) her
 * aktarımda çıkıyor ve fiyat davranışını doğru söylüyor mu, klavyeyle ve dar
 * ekranda kullanılabiliyor mu, sonuç gerçekleşen sayıları gösteriyor mu (K3).
 * Onayın sunucu tarafı ve yarışlar core'da (`price-import.test.ts`).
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
  await aktarVeOnayla(page, page.getByRole('button', { name: /satırı aktar/i }))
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

test('varsayılan kapalı: mevcut fiyat değişmiyor, son onay bunu söylüyor; yeni ürün dosya fiyatıyla açılıyor', async ({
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
  await expect(onizleme).toContainText('Alış ve satış fiyatı güncellemesi kapalı')

  // Son onay her aktarımda (KK3): ürün sayıları ve fiyat davranışı; fiyat
  // açık olmadığı için fiyat geçmişi uyarısı yok.
  await page.getByRole('button', { name: /satırı aktar/i }).click()
  const pencere = sonOnay(page)
  await expect(pencere).toContainText('2 satır işlenecektir.')
  await expect(pencere).toContainText('1 yeni ürün oluşturulacaktır.')
  await expect(pencere).toContainText('1 mevcut ürünün satırı işlenecektir.')
  await expect(pencere).not.toContainText('güncellenecektir')
  await expect(pencere).toContainText('Mevcut ürünlerin fiyatları değişmeyecektir.')
  await expect(pencere).toContainText('Yeni ürünler dosyadaki fiyatla oluşturulacaktır.')
  await expect(pencere).not.toContainText('fiyatı güncellenecektir')
  await expect(pencere).not.toContainText('fiyat geçmişinde')
  await expect(pencere).not.toContainText('hatalı satır')
  await pencere.getByRole('button', { name: 'Onayla ve aktar' }).click()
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
  // Yalnız satış açık: not yalnız kapalı alış için; açık satışın bilgisi panelde (S6).
  await expect(onizleme).toContainText(
    'Alış fiyatı güncellemesi kapalı: dosyadaki alış fiyatı mevcut ürünlere yazılmayacak (1 üründe dosyadaki değer farklı).',
  )
  await expect(onizleme).not.toContainText('Satış fiyatı güncellemesi')

  // Klavye: pencere açılınca odak Vazgeç'te, Tab pencere içinde dönüyor, Escape kapatıyor.
  await aktar.click()
  const pencere = sonOnay(page)
  await expect(pencere).toBeVisible()
  await expect(pencere).toContainText('1 mevcut ürünün satış fiyatı güncellenecektir.')
  await expect(pencere).not.toContainText('alış fiyatı güncellenecektir')
  await expect(pencere).toContainText('Eski fiyatlar fiyat geçmişinde kalır.')
  const vazgec = pencere.getByRole('button', { name: 'Vazgeç' })
  const onayla = pencere.getByRole('button', { name: 'Onayla ve aktar' })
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
  await onayla.click()
  const sonuc = await sonucBekle(page)
  await expect(sonuc).toContainText('Satış fiyatı güncellenen ürün1')
  await expect(sonuc).not.toContainText('Alış fiyatı güncellenen ürün')

  const f = await fiyatlar(page, kod)
  expect([kurus(f.alis), kurus(f.satis)]).toEqual(['10,00', '25,00'])
})

test('eşleşmemiş fiyatın seçeneği gösterilmiyor; fiyat sütunu yoksa fiyat bölümü de yok (T280)', async ({ page }) => {
  const kod = `F3-${ek()}`
  await girisYap(page)
  await urunAc(page, kod, '10', '20')

  const onizleme = await onizle(page, [`${kod};Fiyat Kalemi ${kod};12`], 'Stok Kodu;Ürün Adı;Alış Fiyatı')
  await expect(onizleme.getByRole('checkbox', { name: /Satış fiyatlarını güncelle/ })).toHaveCount(0)
  await expect(onizleme.getByRole('checkbox', { name: /Alış fiyatlarını güncelle/ })).toBeEnabled()
  await expect(onizleme.getByRole('checkbox', { name: /Alış fiyatlarını güncelle/ })).not.toBeChecked()

  const fiyatsiz = await onizle(page, [`${kod};Fiyat Kalemi ${kod}`], 'Stok Kodu;Ürün Adı')
  await expect(fiyatsiz.getByRole('group', { name: 'Mevcut ürünlerin fiyatları' })).toHaveCount(0)
  await page.getByRole('button', { name: /satırı aktar/i }).click()
  // Fiyat sütunu yok: pencere fiyattan hiç söz etmiyor.
  await expect(sonOnay(page)).not.toContainText('fiyat')
  await sonOnay(page).getByRole('button', { name: 'Vazgeç' }).click()
  await expect(sonOnay(page)).toHaveCount(0)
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
  const pencere = sonOnay(page)
  await expect(pencere).toContainText('1 ürünün satış fiyatı 0,00 olacaktır.')
  for (const ad of ['Vazgeç', 'Onayla ve aktar']) {
    const kutu = (await pencere.getByRole('button', { name: ad }).boundingBox())!
    expect(kutu.height, `${ad} düğmesi en az 48 px`).toBeGreaterThanOrEqual(48)
    expect(kutu.width, `${ad} düğmesi tam genişliğe yakın`).toBeGreaterThan(300)
    expect(kutu.y + kutu.height, `${ad} düğmesi ekranda`).toBeLessThanOrEqual(812)
  }
  await pencere.getByRole('button', { name: 'Onayla ve aktar' }).click()
  await sonucBekle(page)

  await page.setViewportSize({ width: 1280, height: 720 })
  expect(kurus((await fiyatlar(page, kod)).satis)).toBe('0,00')
})

test('aç-kapat: kapalıya dönen seçenekte son onay fiyat değişmeyecek diyor, fiyat yazılmıyor', async ({ page }) => {
  const kod = `F5-${ek()}`
  await girisYap(page)
  await urunAc(page, kod, '10', '20')

  const onizleme = await onizle(page, [`${kod};Fiyat Kalemi ${kod};15;30`])
  const alisKutu = onizleme.getByRole('checkbox', { name: 'Alış fiyatlarını güncelle' })
  await alisKutu.check()
  await expect(onizleme).toContainText('1 mevcut ürünün alış fiyatı değişecek', { timeout: 15_000 })
  await alisKutu.uncheck()
  await expect(onizleme).toContainText('Alış ve satış fiyatı güncellemesi kapalı', { timeout: 15_000 })
  await expect(alisKutu).not.toBeChecked()

  await page.getByRole('button', { name: /satırı aktar/i }).click()
  const pencere = sonOnay(page)
  await expect(pencere).toContainText('Mevcut ürünlerin fiyatları değişmeyecektir.')
  await expect(pencere).not.toContainText('fiyatı güncellenecektir')
  await expect(pencere).not.toContainText('fiyat geçmişinde')
  await pencere.getByRole('button', { name: 'Onayla ve aktar' }).click()
  await sonucBekle(page)
  const f = await fiyatlar(page, kod)
  expect([kurus(f.alis), kurus(f.satis)]).toEqual(['10,00', '20,00'])
})

test('depo onayı fiyat seçeneğiyle düşmüyor: yeni depoya yalnız miktarı boş satır atıf yapıyor; depo açılmıyor', async ({
  page,
}) => {
  const n = ek()
  const kod = `F6-${n}`
  const depo = `Fiyat Depo ${n}`
  await girisYap(page)
  await urunAc(page, kod, '10', '20')

  // Gelen Miktar boş: satır yeni depoya açıkça atıf yapıyor ama stok yazmıyor (KK2).
  const onizleme = await onizle(page, [`${kod};Fiyat Kalemi ${kod};10;25;${depo};`], `${BASLIK};Ambar;Gelen Miktar`)
  const depolar = page.getByRole('group', { name: 'Yeni depolar bulundu' })
  await expect(depolar.getByRole('checkbox')).not.toBeChecked()
  await yeniDepolariOnayla(page)
  // Onaydan sonra bölüm ve onay ekranda kalıyor; depo açılmayacağı açıkça yazıyor.
  await expect(depolar).toContainText(`Stok yazılmayacağı için oluşturulmayacak: ${depo}.`)

  const satisKutu = onizleme.getByRole('checkbox', { name: 'Satış fiyatlarını güncelle' })
  await satisKutu.check()
  await expect(onizleme).toContainText('1 mevcut ürünün satış fiyatı değişecek', { timeout: 15_000 })
  await expect(satisKutu).toBeChecked()
  await expect(depolar.getByRole('checkbox'), 'fiyat seçeneği depo onayını düşürdü').toBeChecked()
  await expect(onizleme.getByText('Hatalı satırlar')).toHaveCount(0)

  await page.getByRole('button', { name: /satırı aktar/i }).click()
  const pencere = sonOnay(page)
  await expect(pencere).toContainText('1 mevcut ürünün satış fiyatı güncellenecektir.')
  await expect(pencere).not.toContainText('yeni depo')
  await pencere.getByRole('button', { name: 'Onayla ve aktar' }).click()
  await sonucBekle(page)
  const f = await fiyatlar(page, kod)
  expect([kurus(f.alis), kurus(f.satis)]).toEqual(['10,00', '25,00'])
  await page.goto('/depolar')
  await expect(page.getByText(depo)).toHaveCount(0)
})
