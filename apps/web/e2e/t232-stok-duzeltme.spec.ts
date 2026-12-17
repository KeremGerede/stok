import { type Locator, type Page, expect, test } from '@playwright/test'
import { aktarVeOnayla, okuVeOnizle } from './aktarim-adimlari'

/**
 * ============================================================================
 * T232 — ÜRÜN SAYFASINDAN TEK ÜRÜN STOK DÜZELTMESİ
 * (T262'den beri ürün sayfasının "Stok" sekmesinde, işlemin "Sayım" kipi.)
 *
 * Sınanan: kaydetmeden önce "mevcut → hedef, fark" görünüyor; fark 0 iken
 * kaydedilemiyor; kayıt tek "Sayım düzeltmesi" hareketi yazıyor; sayfa
 * açıldıktan sonra stok değiştiyse eski miktara göre yazılmıyor; çalışan
 * sayım kipini görmüyor. Deposuz işletmede hedef toplam stok; depolu işletmede
 * seçilen depo değişiyor, diğeri değişmiyor; depoya atanmamış stoklu üründe
 * sayım kapalı. Kapı kuralları core'da (`depots.test.ts`).
 *
 * Deposuz kısım Yılmaz'da (deposu yok) her koşuda; depolu kısım depo açtığı
 * için t219/t220 gibi yalnız izole veritabanında ya da CI'da, Demir'de (T150).
 * ============================================================================
 */

const YILMAZ = { email: 'admin@yilmaz.example', parola: 'admin123' }
const YILMAZ_CALISAN = { email: 'ahmet@yilmazkirtasiye.example', parola: 'calisan123' }
const DEMIR = { email: 'admin@demir.example', parola: 'admin123' }
/** Seed'in Demir ürünü: depo kavramından önce girilmiş stok, deposu yok. */
const DEMIR_ESKI_STOKLU = 'DEM-0001'
const ek = () => Date.now().toString().slice(-7)

async function girisYap(page: Page, hesap: { email: string; parola: string }) {
  await page.goto('/giris')
  await page.fill('input[name="email"]', hesap.email)
  await page.fill('input[name="parola"]', hesap.parola)
  await page.getByRole('button', { name: 'Giriş yap' }).click()
  await page.waitForURL('**/panel')
}

/** Ürünü stok tablosundan bulup Stok sekmesinde açar; dönen adres sekmesiz. */
async function urunSayfasi(page: Page, kod: string): Promise<string> {
  await page.goto(`/stok?ara=${encodeURIComponent(kod)}`)
  const href = (await page.locator('table a[href^="/urunler/"]').first().getAttribute('href'))!
  await page.goto(`${href}?sekme=stok`)
  return href
}

/**
 * Stok işlemini "Sayım" kipine alır. Seçim hidrasyondan önce düşerse kip
 * değişmez; kipin metni (düğme ya da kapalı sayımın açıklaması) görülene
 * kadar yeniden seçiliyor.
 */
async function sayimKipi(page: Page, beklenen = 'Düzeltmeyi uygula'): Promise<Locator> {
  const islem = page.locator('form[aria-label="Stok işlemi"]')
  await expect(async () => {
    await islem.getByRole('radio', { name: 'Sayım', exact: true }).check()
    await expect(islem.getByText(beklenen)).toBeVisible({ timeout: 1_000 })
  }).toPass({ timeout: 20_000 })
  return islem
}

/** Önizleme satırı (kayıt bildirimi de `status`; önizleme formda ilk). */
const onizleme = (islem: Locator) => islem.getByRole('status').first()

/** Kaydı ürün aktarımıyla: stok mal kabulü olarak (Gelen Miktar, PRD-26) yazılıyor. */
async function urunAktar(page: Page, satir: string) {
  await page.goto('/urunler/aktar?tur=mal-kabul')
  await page.setInputFiles('input[type="file"]', {
    name: `t232-${ek()}.csv`,
    mimeType: 'text/csv',
    buffer: Buffer.from(['Stok Kodu;Ürün Adı;Birim;Alış Fiyatı;Barkod;Gelen Miktar', satir].join('\n'), 'utf-8'),
  })
  await okuVeOnizle(page)
  await expect(page.locator('section[aria-label="Önizleme"]')).toBeVisible({ timeout: 30_000 })
  await aktarVeOnayla(page, page.getByRole('button', { name: /satırı aktar/i }))
  await expect(page.locator('section[aria-label="Sonuç"]')).toContainText('Aktarım tamamlandı.', { timeout: 60_000 })
}

test.beforeEach(async ({ page }) => {
  page.on('pageerror', (err) => {
    throw new Error(`Sayfada işlenmemiş hata: ${err.message}`)
  })
})

test('deposuz işletme: toplam stok 10 → 7; fark önce görünüyor; eski sayfadan yazılmıyor', async ({ page, context }) => {
  const kod = `SAY-${ek()}`
  await girisYap(page, YILMAZ)
  await urunAktar(page, `${kod};Sayım Ürünü;Adet;5;8${ek()};10`)

  const urun = await urunSayfasi(page, kod)
  const ozet = page.locator('section[aria-label="Özet"]')
  await expect(ozet).toContainText('10 adet')
  const islem = await sayimKipi(page)

  const hedef = islem.locator('input[name="miktar"]')
  const kaydet = islem.getByRole('button', { name: 'Düzeltmeyi uygula' })
  await hedef.fill('10')
  await expect(onizleme(islem)).toHaveText('Fark yok; kaydedilecek hareket yok.')
  await expect(kaydet).toBeDisabled()

  // İkinci sekme aynı sayfayı ESKİ miktarla (10) açık tutuyor.
  const eski = await context.newPage()
  await eski.goto(`${urun}?sekme=stok`)

  await hedef.fill('7')
  await expect(onizleme(islem)).toHaveText('10 adet → 7 adet, fark −3 adet')
  await kaydet.click()
  await expect(islem).toContainText('Kaydedildi. Stok 10 adet → 7 adet')
  // Özet kartı sayfa yerinde yenilenince güncelleniyor (T262).
  await expect(ozet).toContainText('7 adet')

  // Eski sekme 10'u gördü; stok artık 7. 10 → 5 yazılsaydı aradaki düzeltme kaybolurdu.
  const eskiIslem = await sayimKipi(eski)
  await eskiIslem.locator('input[name="miktar"]').fill('5')
  await eskiIslem.getByRole('button', { name: 'Düzeltmeyi uygula' }).click()
  await expect(eskiIslem.getByRole('alert')).toContainText('Stok, ekran açıldıktan sonra değişti; düzeltme yazılmadı.')
  await eski.close()

  await page.goto(urun)
  await expect(ozet).toContainText('7 adet')
  await page.goto(`/hareketler?urun=${urun.split('/').pop()}`)
  // Süzgeçteki sebep seçeneği de aynı metni taşıyor: yalnız tablo hücreleri sayılıyor.
  await expect(page.getByRole('cell', { name: 'Sayım düzeltmesi (-)', exact: true })).toHaveCount(1)
})

test('çalışan sayım kipini görmüyor', async ({ page }) => {
  await girisYap(page, YILMAZ_CALISAN)
  await page.goto('/stok')
  await page.goto((await page.locator('table a[href^="/urunler/"]').first().getAttribute('href'))!)
  // Sayfada iki h1 var (üst şerit ve ürün adı): ürün sayfasının yüklendiği,
  // ürüne özgü bölümden anlaşılıyor.
  await expect(page.locator('section[aria-label="Özet"]')).toBeVisible()
  await page.getByRole('tab', { name: 'Stok' }).click()
  const islem = page.locator('form[aria-label="Stok işlemi"]')
  await expect(islem.getByRole('radio', { name: 'Giriş', exact: true })).toHaveCount(1)
  await expect(islem.getByRole('radio', { name: 'Sayım', exact: true })).toHaveCount(0)
})

test.describe('depolu işletme', () => {
  test.skip(
    !process.env.CI && process.env.E2E_IZOLE_DB !== '1',
    "Depo açıyor: yalnız izole veritabanında (E2E_IZOLE_DB=1) ya da CI'da koşar (T150)",
  )

  test('seçilen depo 10 → 6, diğer depo 4 kalıyor; atanmamış stoklu üründe sayım kapalı', async ({ page }) => {
    const n = ek()
    const kod = `SYD-${n}`
    const depoA = `Sayım A ${n}`
    const depoB = `Sayım B ${n}`
    await girisYap(page, DEMIR)

    await page.goto('/stok/envanter')
    await page.setInputFiles('input[type="file"]', {
      name: `t232-${kod}.csv`,
      mimeType: 'text/csv',
      buffer: Buffer.from(
        [
          'Malzeme Kodu;Malzeme Adı;Ambar;Envanter Miktarı;Birim',
          `${kod};Depolu Sayım;${depoA};10;AD`,
          `${kod};Depolu Sayım;${depoB};4;AD`,
        ].join('\n'),
        'utf-8',
      ),
    })
    await okuVeOnizle(page)
    await expect(page.locator('section[aria-label="Önizleme"]')).toBeVisible({ timeout: 30_000 })
    await aktarVeOnayla(page, page.getByRole('button', { name: /satırı uygula/i }), { yeniDepolar: true })
    await expect(page.locator('section[aria-label="Sonuç"]')).toBeVisible({ timeout: 60_000 })

    await urunSayfasi(page, kod)
    const islem = await sayimKipi(page)
    await islem.locator('select[name="depo"]').selectOption({ label: `${depoA} — 10 adet` })
    await islem.locator('input[name="miktar"]').fill('6')
    await expect(onizleme(islem)).toHaveText('10 adet → 6 adet, fark −4 adet · Toplam: 14 adet → 10 adet')
    await islem.getByRole('button', { name: 'Düzeltmeyi uygula' }).click()
    await expect(islem).toContainText('Kaydedildi.')

    await page.getByRole('tab', { name: 'Depolar' }).click()
    const dagilim = page.locator('section[aria-label="Depolara göre stok"]')
    await expect(dagilim.getByRole('row', { name: new RegExp(`^${depoA}`) })).toContainText('6 adet')
    await expect(dagilim.getByRole('row', { name: new RegExp(`^${depoB}`) })).toContainText('4 adet')
    await expect(dagilim.getByRole('row', { name: /^Toplam/ })).toContainText('10 adet')

    // Deposu bilinmeyen eski stoklu ürün: sayım formu yok, ne yapılacağı yazıyor.
    await urunSayfasi(page, DEMIR_ESKI_STOKLU)
    const kapali = await sayimKipi(page, 'henüz bir depoya atanmamış stok var')
    await expect(kapali).toContainText('henüz bir depoya atanmamış stok var')
    await expect(kapali.locator('input[name="miktar"]')).toHaveCount(0)
    await expect(kapali).not.toContainText('T223')
  })
})
