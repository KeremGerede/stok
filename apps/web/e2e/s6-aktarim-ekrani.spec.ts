import { type Page, expect, test } from '@playwright/test'
import { aktarVeOnayla, okuVeOnizle } from './aktarim-adimlari'

/**
 * ============================================================================
 * S6 — DOSYADAN AKTAR EKRANI (görsel; aktarım kuralları değişmedi)
 *
 * 1. Türün stoğa etkisi (Mal Kabul EKLER, Envanteri Güncelle EŞİTLER) her zaman
 *    açık; ayrıntılı dosya kuralları kapalı bir `<details>` içinde, klavyeyle açılıyor.
 * 2. Tek sayfa başlığı.
 * 3. Sonuçta "Kaydedilen değişiklikler" (T304): yalnız defter ve geçmişe
 *    yazılanlar; önizleme (tahmin) sonuçta yok. Mal Kabul'de fark ve depo,
 *    envanterde önceki → yeni. Kural ve yetki ayrıntısı core testinde
 *    (`import-run-changes*.test.ts`).
 * 4. T294: 375 px'te iki fiyat seçeneği açıkken sayfa yana kaymıyor.
 *
 * Her test kendi sentetik ürününü açıyor (demo veritabanına yazar, T150).
 * ============================================================================
 */

const YONETICI = { email: 'admin@yilmaz.example', parola: 'admin123' }
// Depo açan senaryo Demir'de (T150 kuralı): Yılmaz'ın depo sayısı başka
// testlerin varsayımı (tek depo, boş Ambar o depoya); orada depo açmak onları bozuyordu.
const DEMIR = { email: 'admin@demir.example', parola: 'admin123' }
const ek = () => `${Date.now().toString().slice(-6)}${Math.floor(Math.random() * 90 + 10)}`
const BASLIK = 'Stok Kodu;Ürün Adı;Alış Fiyatı;Satış Fiyatı'

async function girisYap(page: Page, hesap = YONETICI) {
  await page.goto('/giris')
  await page.fill('input[name="email"]', hesap.email)
  await page.fill('input[name="parola"]', hesap.parola)
  await page.getByRole('button', { name: 'Giriş yap' }).click()
  await page.waitForURL('**/panel')
}

async function dosyaSec(page: Page, satirlar: string[], baslik = BASLIK) {
  await page.setInputFiles('input[type="file"]', {
    name: `s6-${ek()}.csv`,
    mimeType: 'text/csv',
    buffer: Buffer.from([baslik, ...satirlar].join('\n'), 'utf-8'),
  })
  await okuVeOnizle(page)
}

test.beforeEach(async ({ page }) => {
  page.on('pageerror', (err) => {
    throw new Error(`Sayfada işlenmemiş hata: ${err.message}`)
  })
})

test('temel kural her zaman açık, dosya kuralları katlı ve klavyeyle açılıyor; tek başlık', async ({ page }) => {
  await girisYap(page)
  await page.goto('/urunler/aktar?tur=mal-kabul')
  await expect(page.getByRole('heading', { name: 'Dosyadan aktar' })).toHaveCount(1)
  await expect(page.getByText(/mevcut stoğa\s+EKLER/)).toBeVisible()
  const kurallar = page.getByText('Dosya kuralları: zorunlu sütunlar, depo, fiyat ve sınırlar')
  await expect(page.getByText(/Açılış Stoğu sütunları okunmaz/)).toBeHidden()
  await kurallar.focus()
  await page.keyboard.press('Enter')
  await expect(page.getByText(/Açılış Stoğu sütunları okunmaz/)).toBeVisible()

  await page.goto('/urunler/aktar?tur=envanter')
  // Tür seçimindeki ipucu da "EŞİTLER" diyor; burada bilgi kutusunun cümlesi.
  await expect(page.getByText(/Envanteri Güncelle, stoğu dosyadaki miktara\s+EŞİTLER/)).toBeVisible()
  await expect(page.getByText('yeni toplam stoğudur')).toBeVisible()
  await expect(page.getByText(/Ortalama Değer ve Envanter Tutarı/)).toBeHidden()
})

test('sonuç: "Kaydedilen değişiklikler" yalnız yazılanı gösteriyor; yeni ürün, stok farkı, fiyat ve envanterde önceki → yeni', async ({
  page,
}) => {
  test.skip(
    !process.env.CI && process.env.E2E_IZOLE_DB !== '1',
    "Depo açıyor: yalnız izole veritabanında (E2E_IZOLE_DB=1) ya da CI'da koşar (T150)",
  )
  await girisYap(page, DEMIR)
  const kod = `S6R-${ek()}`
  const depo = `S6 Depo ${ek()}`
  const MAL_KABUL = 'Stok Kodu;Ürün Adı;Alış Fiyatı;Satış Fiyatı;Ambar;Gelen Miktar'
  const sonuc = page.locator('section[aria-label="Sonuç"]')
  const degisiklikler = sonuc.locator('details').filter({ hasText: 'Kaydedilen değişiklikler' })

  // 1. Yeni ürün, yeni depo, +3.
  await page.goto('/urunler/aktar?tur=mal-kabul')
  await dosyaSec(page, [`${kod};S6 Kalem ${kod};10;20;${depo};3`], MAL_KABUL)
  await aktarVeOnayla(page, page.getByRole('button', { name: /satırı aktar/i }), { yeniDepolar: true })
  await expect(sonuc).toContainText('Aktarım tamamlandı.', { timeout: 60_000 })
  await expect(sonuc).toContainText('Kontrol gerektiren satır yok.')
  // Tahmin (önizleme) sonuçta yok (S6 geri bildirimi).
  await expect(page.getByText(/Onaydan önceki önizleme|tahmin/)).toHaveCount(0)
  const urun = degisiklikler.getByText(`S6 Kalem ${kod}`)
  await expect(urun).toBeHidden()
  await degisiklikler.getByText('Kaydedilen değişiklikler').click()
  await expect(degisiklikler).toContainText('Kaydedilen değişiklikler (1 ürün)')
  await expect(urun).toBeVisible()
  await expect(degisiklikler).toContainText('Yeni ürün')
  await expect(degisiklikler).toContainText(`Stok: +3 · Depo: ${depo}`)

  // 2. Mevcut ürün: +2 ve yalnız seçilen alış fiyatı; Mal Kabul'de önceki/yeni stok YOK.
  await page.goto('/urunler/aktar?tur=mal-kabul')
  await dosyaSec(page, [`${kod};S6 Kalem ${kod};12;20;${depo};2`], MAL_KABUL)
  await page.locator('section[aria-label="Önizleme"]').getByRole('checkbox', { name: 'Alış fiyatlarını güncelle' }).check()
  await expect(page.getByText('Önizleme seçilen fiyatlarla yeniden hesaplanıyor…')).toHaveCount(0, { timeout: 30_000 })
  await aktarVeOnayla(page, page.getByRole('button', { name: /satırı aktar/i }))
  await expect(sonuc).toContainText('Aktarım tamamlandı.', { timeout: 60_000 })
  await degisiklikler.getByText('Kaydedilen değişiklikler').click()
  await expect(degisiklikler).toContainText(`Stok: +2 · Depo: ${depo}`)
  await expect(degisiklikler).toContainText(/Alış fiyatı:\s*10,00\s*→\s*yerine\s*12,00/)
  await expect(degisiklikler).not.toContainText('Yeni ürün')
  await expect(degisiklikler).not.toContainText('Satış fiyatı')

  // 3. Envanteri Güncelle: depo 5 → 7; önceki ve yeni kayıttan.
  await page.goto('/urunler/aktar?tur=envanter')
  await dosyaSec(page, [`${kod};S6 Kalem ${kod};${depo};7;AD`], 'Malzeme Kodu;Malzeme Adı;Ambar;Envanter Miktarı;Birim')
  await aktarVeOnayla(page, page.getByRole('button', { name: /satırı uygula/i }))
  await expect(sonuc).toContainText('Envanter güncellendi.', { timeout: 60_000 })
  await degisiklikler.getByText('Kaydedilen değişiklikler').click()
  await expect(degisiklikler).toContainText(/Stok:\s*5\s*→\s*yerine\s*7\s*\(\+2\)/)
})

test('T294: 375 px, iki fiyat seçeneği açık ve örnek tablo görünürken sayfa yana kaymıyor', async ({ page }) => {
  await girisYap(page)
  const kod = `S6F-${ek()}`
  await page.goto('/urunler/aktar?tur=mal-kabul')
  await dosyaSec(page, [`${kod};S6 Fiyat Kalemi ${kod};10;20`])
  await aktarVeOnayla(page, page.getByRole('button', { name: /satırı aktar/i }))
  await expect(page.locator('section[aria-label="Sonuç"]')).toContainText('Aktarım tamamlandı.', { timeout: 60_000 })

  await page.setViewportSize({ width: 375, height: 812 })
  await page.goto('/urunler/aktar?tur=mal-kabul')
  await dosyaSec(page, [`${kod};S6 Fiyat Kalemi ${kod};11111,25;22222,75`])
  const onizleme = page.locator('section[aria-label="Önizleme"]')
  for (const ad of ['Alış fiyatlarını güncelle', 'Satış fiyatlarını güncelle']) {
    await onizleme.getByRole('checkbox', { name: ad }).check()
    await expect(page.getByText('Önizleme seçilen fiyatlarla yeniden hesaplanıyor…')).toHaveCount(0, { timeout: 30_000 })
  }
  await expect(onizleme.getByRole('heading', { name: 'Değişecek fiyatlar' })).toBeVisible()
  await page.evaluate(() => Promise.all(document.getAnimations().map((a) => a.finished.catch(() => null))))
  const tasma = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)
  expect(tasma, '375 px sayfa yana kayıyor (T294)').toBeLessThanOrEqual(0)
})
