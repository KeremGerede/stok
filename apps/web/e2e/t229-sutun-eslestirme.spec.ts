import { type Locator, type Page, expect, test } from '@playwright/test'
import { aktarVeOnayla, sonOnay } from './aktarim-adimlari'

/**
 * ============================================================================
 * T229 — ELLE SÜTUN EŞLEŞTİRME
 *
 * Tarayıcıda sınanan şey core testlerinin göremediği kısım: eşleştirme adımı her
 * aktarımda geliyor mu, engel ve onay "Devam"ı gerçekten kapatıyor mu, başlık
 * satırı değişince seçim ve onaylar siliniyor mu, "Eşleştirmeyi değiştir" eski
 * önizlemeyi iptal etmeden yeni kayıt açıyor mu ve stoğu bir kez mi yazıyor.
 * Kuralın kendisi core'da (`column-mapping.test.ts`). Fiyat başlığı kuralı
 * (T280, KK1) tarayıcıda çalışıyor; sunucuya doğrudan gönderilen satırda yok.
 *
 * Her test kendi sentetik ürünlerini yaratıyor (demo ürünlerine dokunmuyor).
 * ============================================================================
 */

const YONETICI = { email: 'admin@yilmaz.example', parola: 'admin123' }
const CALISAN = { email: 'ahmet@yilmazkirtasiye.example', parola: 'calisan123' }
const ENVANTER_YONETICI = { email: 'admin@demir.example', parola: 'admin123' }
const ek = () => `${Date.now().toString().slice(-6)}${Math.floor(Math.random() * 90 + 10)}`

const MIKTAR_ONAYI = 'Bu sütun teslim alınan miktarı gösterir. Belirtilen miktar mevcut stoğa eklenecektir.'
const SAYIM_ONAYI =
  'Bu sütun sayım sonrası toplam stok miktarını gösterir. Mevcut stok, belirtilen miktara eşitlenecektir.'

async function girisYap(page: Page, hesap = YONETICI) {
  await page.goto('/giris')
  await page.fill('input[name="email"]', hesap.email)
  await page.fill('input[name="parola"]', hesap.parola)
  await page.getByRole('button', { name: 'Giriş yap' }).click()
  await page.waitForURL('**/panel')
}

/** Dosyayı BELLEKTEN seçer ve okutur; eşleştirme adımını döner. */
async function dosyaOku(page: Page, satirlar: string[], tur: 'mal-kabul' | 'envanter' = 'mal-kabul'): Promise<Locator> {
  await page.goto(`/urunler/aktar?tur=${tur}`)
  await page.setInputFiles('input[type="file"]', {
    name: `eslestirme-${ek()}.csv`,
    mimeType: 'text/csv',
    buffer: Buffer.from(satirlar.join('\n'), 'utf-8'),
  })
  await page.getByRole('button', { name: 'Dosyayı oku', exact: true }).click()
  const adim = page.locator('section[aria-labelledby="eslestirme-baslik"]')
  await expect(adim, 'eşleştirme adımı gelmedi').toBeVisible({ timeout: 30_000 })
  return adim
}

const sutun = (adim: Locator, baslik: string) => adim.locator(`li[data-column="${baslik}"]`)

async function esle(adim: Locator, baslik: string, alan: string) {
  await sutun(adim, baslik).getByRole('combobox').selectOption({ label: alan })
}

const devam = (adim: Locator) => adim.getByRole('button', { name: 'Devam: önizle' })

async function onizlemeBekle(page: Page): Promise<Locator> {
  const onizleme = page.locator('section[aria-label="Önizleme"]')
  await expect(onizleme, 'önizleme gelmedi').toBeVisible({ timeout: 30_000 })
  return onizleme
}

async function aktar(page: Page): Promise<Locator> {
  await aktarVeOnayla(page, page.getByRole('button', { name: /satırı aktar/i }))
  const sonuc = page.locator('section[aria-label="Sonuç"]')
  await expect(sonuc, 'sonuç paneli gelmedi').toContainText('Aktarım tamamlandı.', { timeout: 60_000 })
  return sonuc
}

async function stokBekle(page: Page, barkod: string, miktar: number) {
  await page.goto(`/hareket?barkod=${barkod}`)
  await expect(page.locator('main')).toContainText(`Mevcut stok: ${miktar} adet`)
}

test.beforeEach(async ({ page }) => {
  page.on('pageerror', (err) => {
    throw new Error(`Sayfada işlenmemiş hata: ${err.message}`)
  })
})

test('Mal Kabul: tanınmayan başlıklar elle eşleştiriliyor; onaysız miktar ilerlemiyor; dışarıda bırakılan sütun aktarılmıyor', async ({
  page,
}) => {
  const n = ek()
  const barkod = `2${n}31`
  await girisYap(page)
  const adim = await dosyaOku(page, [
    'Kod No;Tanım;Barkod;Liste Fiyatı;Sevk Adedi;Not',
    `ESL-${n};Eşleşen Ürün ${n};${barkod};12,50;6;gizli iç not`,
  ])

  // Otomatik tanıma başarısız: dosya artık reddedilmiyor, kullanıcı eşleştiriyor.
  await expect(adim).toContainText('Sütun başlıkları otomatik tanınamadı')
  // T278: Mal Kabul'de yalnız Stok Kodu zorunlu.
  await expect(adim.getByRole('alert')).toContainText('Zorunlu alan eşleştirilmedi: Stok Kodu.')
  await expect(devam(adim)).toBeDisabled()
  await expect(sutun(adim, 'Kod No')).toContainText(`ESL-${n}`)
  await expect(sutun(adim, 'Kod No')).toContainText('Aktarılmayacak')
  await expect(sutun(adim, 'Barkod')).toContainText('Otomatik')

  await esle(adim, 'Kod No', 'Stok Kodu (zorunlu)')
  await expect(devam(adim)).toBeEnabled()
  await esle(adim, 'Tanım', 'Ürün Adı')
  await expect(sutun(adim, 'Tanım')).toContainText('Manuel')
  await expect(devam(adim)).toBeEnabled()

  // Elle fiyat: birim fiyat uyarısı, onay yok ("Liste Fiyatı" toplam ya da belirsiz değil).
  await esle(adim, 'Liste Fiyatı', 'Satış Fiyatı')
  await expect(sutun(adim, 'Liste Fiyatı')).toContainText('BİRİM fiyat olmalıdır')
  await expect(devam(adim)).toBeEnabled()

  // Miktar notu: Mal Kabul'de miktar stoğa EKLENİR (Envanter'le karıştırılmasın).
  await expect(adim).toContainText(
    'Gelen Miktar (Stoğa eklenir): Mevcut stoğa eklenir. Örneğin 10 adet stok varsa ve gelen miktar 5 ise yeni stok 15 olur.',
  )

  // Elle miktar: açık onay olmadan "Devam" kapalı.
  await esle(adim, 'Sevk Adedi', 'Gelen Miktar')
  const onay = sutun(adim, 'Sevk Adedi').getByRole('checkbox', { name: MIKTAR_ONAYI })
  await expect(onay).not.toBeChecked()
  await expect(devam(adim)).toBeDisabled()
  await onay.check()
  await expect(devam(adim)).toBeEnabled()

  // Dar ekran: adım yana taşmıyor, seçim kutusu kullanılabiliyor.
  await page.setViewportSize({ width: 375, height: 800 })
  await expect(sutun(adim, 'Not').getByRole('combobox')).toBeVisible()
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true)
  await page.setViewportSize({ width: 1280, height: 800 })

  await devam(adim).click()
  const onizleme = await onizlemeBekle(page)
  await expect(onizleme).toContainText('"Sevk Adedi" sütunu sizin seçiminizle Gelen Miktar olarak okunuyor')
  await expect(onizleme).toContainText('Okunmayan sütunlar: Not.')
  await expect(onizleme).not.toContainText('gizli iç not')
  // Eşleştirme fiyat güncellemesini açmıyor (PRC-16).
  await expect(onizleme.getByRole('checkbox', { name: 'Satış fiyatlarını güncelle' })).not.toBeChecked()

  const sonuc = await aktar(page)
  await expect(sonuc).toContainText('Stok eklendi1')
  await stokBekle(page, barkod, 6)
})

test('standart dosya otomatik eşleşiyor; çift eşleme, toplam tutar, açılış stoğu ve belirsiz fiyat başlığı engelleniyor', async ({
  page,
}) => {
  const n = ek()
  await girisYap(page)
  const adim = await dosyaOku(page, [
    'Stok Kodu;Ürün Adı;Marka;Envanter Tutarı;Açılış Stoğu;Ortalama Değer',
    `STD-${n};Standart Ürün ${n};Marka A;400;7;2,5`,
  ])
  await expect(adim).not.toContainText('otomatik tanınamadı')
  for (const baslik of ['Stok Kodu', 'Ürün Adı', 'Marka']) {
    await expect(sutun(adim, baslik)).toContainText('Otomatik')
  }
  for (const baslik of ['Envanter Tutarı', 'Açılış Stoğu', 'Ortalama Değer']) {
    await expect(sutun(adim, baslik)).toContainText('Aktarılmayacak')
  }
  await expect(devam(adim)).toBeEnabled()

  // Aynı alana iki sütun.
  await esle(adim, 'Marka', 'Stok Kodu (zorunlu)')
  await expect(sutun(adim, 'Marka').getByRole('alert')).toContainText('"Stok Kodu" alanına birden fazla sütun eşleştirildi')
  await expect(devam(adim)).toBeDisabled()
  await esle(adim, 'Marka', 'Marka')
  await expect(devam(adim)).toBeEnabled()

  // Toplam tutar birim fiyata eşlenemiyor; onay kutusu da çıkmıyor.
  await esle(adim, 'Envanter Tutarı', 'Alış Fiyatı')
  await expect(sutun(adim, 'Envanter Tutarı').getByRole('alert')).toContainText('birim fiyata eşleştirilemez')
  await expect(sutun(adim, 'Envanter Tutarı').getByRole('checkbox')).toHaveCount(0)
  await expect(devam(adim)).toBeDisabled()
  await esle(adim, 'Envanter Tutarı', 'Aktarım dışında bırak')
  await expect(devam(adim)).toBeEnabled()

  // Açılış stoğu Gelen Miktar'a eşlenemiyor.
  await esle(adim, 'Açılış Stoğu', 'Gelen Miktar')
  await expect(sutun(adim, 'Açılış Stoğu').getByRole('alert')).toContainText('Gelen Miktar alanına eşleştirilemez')
  await expect(devam(adim)).toBeDisabled()
  await esle(adim, 'Açılış Stoğu', 'Aktarım dışında bırak')

  // Anlamı belirsiz fiyat başlığı (T280, KK1): onay yolu yok, engel; iki fiyat
  // alanında da. Eski "birim fiyat" onay kutusu hiç çıkmıyor.
  for (const alan of ['Alış Fiyatı', 'Satış Fiyatı']) {
    await esle(adim, 'Ortalama Değer', alan)
    await expect(sutun(adim, 'Ortalama Değer').getByRole('alert')).toContainText(
      'Ortalama değer ya da maliyet sütunu alış veya satış fiyatına eşleştirilemez.',
    )
    await expect(sutun(adim, 'Ortalama Değer').getByRole('alert')).toContainText('"Alış Fiyatı" yapın')
    await expect(sutun(adim, 'Ortalama Değer').getByRole('checkbox')).toHaveCount(0)
    await expect(devam(adim)).toBeDisabled()
  }
  await esle(adim, 'Ortalama Değer', 'Aktarım dışında bırak')
  await expect(devam(adim)).toBeEnabled()
})

test('başlık satırı değişince başlıklar yenileniyor; önceki seçimler ve onaylar siliniyor', async ({ page }) => {
  const n = ek()
  await girisYap(page)
  const adim = await dosyaOku(page, ['Kod;Ad;Adet', 'Stok Kodu;Ürün Adı;Miktar', `BSL-${n};Başlık Ürünü ${n};5`])

  const baslikSatiri = adim.getByLabel('Başlık satırı')
  await expect(baslikSatiri).toHaveValue('1')
  await expect(adim).toContainText('(Veri dosyasında sütun başlıklarının bulunduğu satır.)')
  await esle(adim, 'Adet', 'Gelen Miktar')
  await sutun(adim, 'Adet').getByRole('checkbox', { name: MIKTAR_ONAYI }).check()
  await expect(devam(adim)).toBeEnabled()

  await baslikSatiri.selectOption('2')
  await expect(sutun(adim, 'Stok Kodu')).toContainText(`BSL-${n}`)
  await expect(sutun(adim, 'Adet')).toHaveCount(0)
  // Aynı sıradaki sütunun elle seçimi ve onayı taşınmadı.
  await expect(sutun(adim, 'Miktar')).toContainText('Aktarılmayacak')
  await expect(adim.getByRole('checkbox')).toHaveCount(0)

  await esle(adim, 'Miktar', 'Gelen Miktar')
  await expect(sutun(adim, 'Miktar').getByRole('checkbox', { name: MIKTAR_ONAYI })).not.toBeChecked()
  await expect(devam(adim)).toBeDisabled()

  await baslikSatiri.selectOption('1')
  await expect(sutun(adim, 'Adet')).toContainText('Aktarılmayacak')
  await expect(adim.getByRole('checkbox')).toHaveCount(0)
})

test('Eşleştirmeyi değiştir: iptal doğrulanmadan dönülmüyor; yeni önizleme yeni eşleştirmeden; stok bir kez yazılıyor', async ({
  page,
  context,
}) => {
  const n = ek()
  const barkod = `2${n}47`
  await girisYap(page)
  const adim = await dosyaOku(page, [
    'Stok Kodu;Ürün Adı;Barkod;Gelen Miktar;Miktar',
    `DGS-${n};Değişen Ürün ${n};${barkod};4;9`,
  ])
  // İlk eşleştirme: "Miktar" (9) bilerek Gelen Miktar; otomatik Gelen Miktar (4) dışarıda.
  await esle(adim, 'Gelen Miktar', 'Aktarım dışında bırak')
  await esle(adim, 'Miktar', 'Gelen Miktar')
  await sutun(adim, 'Miktar').getByRole('checkbox', { name: MIKTAR_ONAYI }).check()
  await devam(adim).click()
  let onizleme = await onizlemeBekle(page)
  await expect(onizleme).toContainText('"Miktar" sütunu sizin seçiminizle Gelen Miktar olarak okunuyor')

  // İptal sunucuya ulaşmıyor: ekran önizlemede kalıyor, yeni kayıt açılmıyor.
  const degistir = page.getByRole('button', { name: 'Eşleştirmeyi değiştir' })
  await context.setOffline(true)
  await degistir.click()
  await expect(page.getByRole('alert').filter({ hasText: 'Eşleştirme değiştirilemedi' })).toBeVisible()
  await expect(onizleme).toBeVisible()
  await expect(adim).toHaveCount(0)
  await context.setOffline(false)

  // İptal başarılı: dosya yeniden seçilmeden eşleştirmeye dönülüyor, seçimler duruyor, onay silinmiş.
  await degistir.click()
  await expect(adim).toBeVisible()
  await expect(page.locator('section[aria-label="Önizleme"]')).toHaveCount(0)
  await expect(sutun(adim, 'Miktar').getByRole('combobox')).toHaveValue('receiptQty')
  await expect(sutun(adim, 'Gelen Miktar')).toContainText('Aktarılmayacak')
  await expect(sutun(adim, 'Miktar').getByRole('checkbox', { name: MIKTAR_ONAYI })).not.toBeChecked()
  await expect(devam(adim)).toBeDisabled()

  // Yeni eşleştirme: otomatik "Gelen Miktar" (4); "Miktar" dışarıda.
  await esle(adim, 'Miktar', 'Aktarım dışında bırak')
  await esle(adim, 'Gelen Miktar', 'Gelen Miktar')
  await devam(adim).click()
  onizleme = await onizlemeBekle(page)
  await expect(onizleme).not.toContainText('sizin seçiminizle Gelen Miktar')
  await expect(onizleme).toContainText('"Miktar" sütunu Gelen Miktar olarak okunmadı')

  const sonuc = await aktar(page)
  await expect(sonuc).toContainText('Stok eklendi1')
  // Yalnız yeni eşleştirme yazıldı: 4. Eski önizleme (9) ya da ikisi birden (13) değil.
  await stokBekle(page, barkod, 4)
})

test('Eşleştirmeyi değiştir başlamış aktarımı iptal etmiyor: reddediliyor, aktarım tamamlanıyor', async ({ page }) => {
  const n = ek()
  const barkod = `3${n}58`
  await girisYap(page)
  const adim = await dosyaOku(page, ['Stok Kodu;Ürün Adı;Barkod;Gelen Miktar', `BSL-${n};Başlamış Ürün ${n};${barkod};6`])
  await devam(adim).click()
  const onizleme = await onizlemeBekle(page)

  // Onay sunucuya ULAŞIYOR, yanıtı ekrana ulaşmıyor: kayıt başladı, ekran hâlâ
  // önizlemede. Başka sekmede başlatılmış aktarımla aynı durum.
  let basladi = false
  const yanitKesildi = new Promise<void>((bitti) => {
    void page.route('**/urunler/aktar**', async (route) => {
      if (basladi || route.request().method() !== 'POST') return route.continue()
      basladi = true
      await route.fetch()
      await route.abort()
      bitti()
    })
  })
  // Kayıt son onay penceresinden başlıyor (KK3); pencere hata yanıtında kapanıyor.
  await aktarVeOnayla(page, page.getByRole('button', { name: /satırı aktar/i }))
  await yanitKesildi
  await expect(sonOnay(page)).toHaveCount(0)
  await page.unroute('**/urunler/aktar**')
  await expect(onizleme).toBeVisible()
  await expect(page.locator('section[aria-label="Sonuç"]')).toHaveCount(0)

  await page.getByRole('button', { name: 'Eşleştirmeyi değiştir' }).click()
  await expect(page.getByRole('alert').filter({ hasText: 'Aktarım etkilenmedi.' })).toBeVisible()
  await expect(onizleme).toBeVisible()
  await expect(adim).toHaveCount(0)

  // Kayıt iptal edilmedi: aynı önizlemeden sürdürülüyor ve stok bir kez yazılıyor.
  const sonuc = await aktar(page)
  await expect(sonuc).toContainText('Stok eklendi1')
  await stokBekle(page, barkod, 6)
})

test('Envanteri Güncelle: elle eşlenen sayım sütunu kendi onayını istiyor; toplam tutar fiyata eşlenemiyor', async ({
  page,
}) => {
  const n = ek()
  await girisYap(page, ENVANTER_YONETICI)
  const adim = await dosyaOku(
    page,
    ['Malzeme No;Tanım;Birim;Sayım Sonucu;Envanter Tutarı', `ENE-${n};Eşleşen Malzeme ${n};AD;40;500`],
    'envanter',
  )
  await expect(adim).toContainText('Sütun başlıkları otomatik tanınamadı')
  await expect(adim.getByRole('alert')).toContainText('Zorunlu alan eşleştirilmedi: Malzeme Kodu.')
  // Miktar notu: Envanter'de miktar stoğu EŞİTLER (Mal Kabul'le karıştırılmasın).
  await expect(adim).toContainText(
    'Envanter Miktarı (Yeni stok miktarı): Seçilen deponun stok miktarını belirler. Örneğin mevcut stok 10, envanter miktarı 5 ise yeni stok 5 olur.',
  )

  await esle(adim, 'Malzeme No', 'Malzeme Kodu (zorunlu)')
  await esle(adim, 'Tanım', 'Ürün Adı')
  await expect(devam(adim)).toBeEnabled()

  await esle(adim, 'Sayım Sonucu', 'Envanter Miktarı')
  const onay = sutun(adim, 'Sayım Sonucu').getByRole('checkbox', { name: SAYIM_ONAYI })
  await expect(devam(adim)).toBeDisabled()

  await esle(adim, 'Envanter Tutarı', 'Alış Fiyatı')
  await expect(sutun(adim, 'Envanter Tutarı').getByRole('alert')).toContainText('birim fiyata eşleştirilemez')
  await esle(adim, 'Envanter Tutarı', 'Aktarım dışında bırak')

  await onay.check()
  await devam(adim).click()
  const onizleme = await onizlemeBekle(page)
  // Elle eşlenen sütunlar okundu: ürün yeni, sayım sütunu Envanter Miktarı sayılıyor.
  // Stoğun artıp artmayacağı işletmenin depo sayısına bağlı (Ambar sütunu yok,
  // `PRD-26` ortak depo kuralı); burada sınanan o değil.
  await expect(onizleme).toContainText('Yeni ürün1')
  await expect(onizleme).toContainText('Envanter Miktarı hücresi boş olan satırda stok değişmez')
  await expect(onizleme).toContainText('Okunmayan sütunlar: Envanter Tutarı')
  await expect(onizleme).toContainText('YENİ TOPLAM stoğudur; mevcut stoğa eklenmez')
  // Önizleme iptal edilip eşleştirmeye dönülebiliyor; envanterde de aynı yol.
  await page.getByRole('button', { name: 'Eşleştirmeyi değiştir' }).click()
  await expect(adim).toBeVisible()
  await expect(onay).not.toBeChecked()
})

test('çalışan aktarım ekranına ulaşamıyor', async ({ page }) => {
  await girisYap(page, CALISAN)
  await page.goto('/urunler/aktar?tur=mal-kabul')
  await expect.poll(() => new URL(page.url()).pathname).toBe('/stok')
  await expect(page.locator('input[type="file"]')).toHaveCount(0)
})
