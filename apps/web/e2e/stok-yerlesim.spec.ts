import { type Page, expect, test } from '@playwright/test'

/**
 * ============================================================================
 * STOK EKRANI YERLEŞİMİ (S5, T299, T300)
 *
 * 1. Excel düğmesi eylem satırında, TEK yerde; sıra Excel'e aktar, Dosyadan
 *    Aktar, + Yeni ürün (B1). Davranış eskisi:
 *    dosya ekrandaki süzgeçlerle aynı satırlar, satır sayısı düğmede,
 *    ekranda satır yoksa düğme yok, indirme 200.
 * 2. Sayfa yatay kaymıyor; tablo kendi kutusunda kayıyor. Kök neden
 *    satırlardaki `absolute` `sr-only` alanının kırpmadan kaçmasıydı; en kötü
 *    durum boşluksuz 200 karakterlik ürün adı.
 * 3. Geniş ekranda uzun ad ve kategori sütunları kutunun dışına itmiyor (B2):
 *    ad ve kategori kırılıyor, bütün başlık ve değerler kutunun içinde.
 *
 * Kendi ürününü açıyor (demo veritabanına yazar, T150).
 * ============================================================================
 */

const YONETICI = { email: 'admin@yilmaz.example', parola: 'admin123' }
const EXCEL = /Excel'e aktar|Raporu hazırla/

async function girisYap(page: Page) {
  await page.goto('/giris')
  await page.fill('input[name="email"]', YONETICI.email)
  await page.fill('input[name="parola"]', YONETICI.parola)
  await page.getByRole('button', { name: 'Giriş yap' }).click()
  await page.waitForURL('**/panel')
}

const bant = (page: Page) => page.locator('main section').first()
const tablo = (page: Page) => page.locator('section[aria-label="Stok tablosu"]')

test.beforeEach(async ({ page }) => {
  page.on('pageerror', (err) => {
    throw new Error(`Sayfada işlenmemiş hata: ${err.message}`)
  })
})

test('Excel düğmesi tek; sıra Excel, Dosyadan Aktar, Yeni ürün; süzgeç ve satır sayısı korunuyor', async ({ page }) => {
  await girisYap(page)
  await page.goto('/stok?ara=YIL-00')

  const excel = page.getByText(EXCEL)
  await expect(excel).toHaveCount(1)
  await expect(tablo(page).getByText(EXCEL)).toHaveCount(0)
  // Aynı eylem satırında; sıra Excel'e aktar, Dosyadan Aktar, + Yeni ürün.
  const dosyadan = bant(page).getByRole('link', { name: 'Dosyadan Aktar' })
  await expect(dosyadan).toBeVisible()
  const komsular = await dosyadan.evaluate((el) => ({
    once: el.previousElementSibling?.textContent ?? '',
    sonra: el.nextElementSibling?.textContent ?? '',
  }))
  expect(komsular.once).toMatch(EXCEL)
  expect(komsular.sonra).toContain('+ Yeni ürün')

  // Satır sayısı ekrandaki toplamla aynı; adres süzgeci taşıyor.
  const toplam = Number((await bant(page).getByText(/\d+ ürün/).first().innerText()).match(/([\d.]+) ürün/)![1]!.replace(/\./g, ''))
  const satir = Number((await excel.innerText()).match(/([\d.]+) satır/)![1]!.replace(/\./g, ''))
  expect(satir).toBe(toplam)
  const href = await bant(page).locator('a[href^="/api/rapor/stok"]').getAttribute('href')
  expect(href).toContain('ara=YIL-00')
  const cevap = await page.request.get(href!)
  expect(cevap.status()).toBe(200)
  expect(cevap.headers()['content-type'] ?? '').toContain('spreadsheet')

  // Ekranda satır yoksa düğme de yok (eski kural).
  await page.goto('/stok?ara=BOYLEBIRURUNYOK-S5')
  await expect(page.getByText(EXCEL)).toHaveCount(0)
  await expect(bant(page).getByRole('link', { name: 'Dosyadan Aktar' })).toBeVisible()
})

// Satır giriş animasyonu bitsin. Animasyon sürerken satırın `transform`'u
// `absolute` alanı içine alıyor ve taşma GÖRÜNMÜYOR; ölçüm bitmeden
// yapılırsa düzeltme olmadan da yeşil yanıyordu (dogrula, S5).
const animasyonBitsin = (page: Page) =>
  page.evaluate(() => Promise.all(document.getAnimations().map((a) => a.finished.catch(() => null))))

/**
 * Tablo kutusunun sağ kenarını aşan başlık ve hücreler. Sütunlar DOM'da var
 * olup kutunun dışına itildiğinde görünmüyor (B2); `toBeVisible` bunu
 * yakalamıyor, bu yüzden konum ölçülüyor.
 */
const kutuDisindakiler = (page: Page) =>
  page.evaluate(() => {
    const kutu = document.querySelector('section[aria-label="Stok tablosu"] .overflow-x-auto') as HTMLElement
    const sag = kutu.getBoundingClientRect().right
    const hucreler = [...kutu.querySelectorAll('thead th, tbody tr:first-child td')] as HTMLElement[]
    return {
      sayfaTasma: document.documentElement.scrollWidth - document.documentElement.clientWidth,
      kutuTasma: kutu.scrollWidth - kutu.clientWidth,
      disarida: hucreler
        .filter((h) => h.getBoundingClientRect().right > sag + 1)
        .map((h) => h.innerText.trim().slice(0, 30)),
      sutun: kutu.querySelectorAll('thead th').length,
    }
  })

test('uzun ürün ve kategori adı: geniş ekranda bütün sütunlar ve değerler görünür (B2)', async ({ page }) => {
  await girisYap(page)
  const kod = `S5-K-${Date.now()}`
  const uzun = `${'UZUNURUNADI'.repeat(19)}${kod}`.slice(0, 200)
  const kategori = 'UZUNKATEGORI'.repeat(8)
  await page.goto('/urunler/yeni')
  await page.locator('input[name="sku"]').fill(kod)
  await page.locator('input[name="ad"]').fill(uzun)
  await page.locator('input[name="kategori"]').fill(kategori)
  await page.locator('input[name="alis"]').fill('259.66')
  await page.locator('input[name="satis"]').fill('1234.5')
  await page.getByRole('button', { name: 'Kaydet' }).click()
  await page.waitForURL(/\/urunler\/[0-9a-f-]{36}/)

  for (const genislik of [1280, 1920]) {
    await page.setViewportSize({ width: genislik, height: 900 })

    // Süzgeçli: satır kesin bu ürün. Başlıklar ve satırın BÜTÜN değerleri
    // (stok, en az, fiyatlar, durum, son hareket) kutunun içinde.
    await page.goto(`/stok?ara=${kod}`)
    const satir = tablo(page).locator('tbody tr').first()
    await expect(satir.getByText(uzun.slice(0, 20))).toBeVisible()
    await animasyonBitsin(page)
    const olcum = await kutuDisindakiler(page)
    expect(olcum.sutun, 'fiyat sütunları yönetici için görünür').toBeGreaterThanOrEqual(8)
    expect(olcum.disarida, `${genislik} px kutu dışında kalan sütunlar`).toEqual([])
    expect(olcum.kutuTasma, `${genislik} px tablo kutudan geniş`).toBeLessThanOrEqual(0)
    expect(olcum.sayfaTasma, `${genislik} px sayfa taşıyor (T300)`).toBeLessThanOrEqual(0)
    // Ad ve kategori kırılıyor, kesilmiyor: metnin tamamı DOM'da ve görünür.
    await expect(satir).toContainText(uzun)
    await expect(satir).toContainText(kategori)
    // Rakamlar tek satırda kalıyor (min-w ve whitespace-nowrap korunuyor).
    for (const fiyat of ['259,66 ₺', '1.234,50 ₺']) {
      const hucre = satir.getByText(fiyat)
      await expect(hucre).toBeVisible()
      // Yalnız fiyatın metin düğümü ölçülüyor: düğmedeki kalem simgesi ve
      // gizli etiket ayrı dikey konumda, onlar da sayılırsa "iki satır" çıkıyor.
      const satirSayisi = await hucre.evaluate((el, f) => {
        const yurut = document.createTreeWalker(el, NodeFilter.SHOW_TEXT)
        let dugum = yurut.nextNode()
        while (dugum && !dugum.textContent?.includes(f)) dugum = yurut.nextNode()
        if (!dugum) return -1
        const r = document.createRange()
        r.selectNodeContents(dugum)
        return new Set([...r.getClientRects()].map((x) => Math.round(x.top))).size
      }, fiyat)
      expect(satirSayisi, `${fiyat} iki satıra bölündü`).toBe(1)
    }

    // Süzgeçsiz liste: önceki koşuların uzun adlı ürünleri arasında da başlıklar kutuda.
    await page.goto('/stok')
    await expect(tablo(page).locator('tbody tr').first()).toBeVisible()
    await animasyonBitsin(page)
    const genel = await kutuDisindakiler(page)
    expect(genel.disarida, `${genislik} px süzgeçsiz listede kutu dışında kalanlar`).toEqual([])
  }
})

test('normal ürün adı ve stok kodu hiçbir genişlikte harf harf kırılmıyor (S5)', async ({ page }) => {
  await girisYap(page)

  // SÜZGEÇSİZ liste bilerek: hata fiyatlı, tarihli satırlarda çıkıyor. Tek
  // fiyatsız ve hareketsiz satırda diğer sütunlar dar kalıyor, artan genişlik
  // Ürün'e gidiyor ve hata görünmüyor (dogrula: süzgeçli sürüm düzeltmesiz de
  // yeşildi). Ölçülen satırlar tohum verinin normal ürünleri (`YIL-`, ≤ 30 karakter).
  // 1024 px'te ray açılıyor ve kutu 1023 px'tekinden DAR (782 / 989).
  for (const genislik of [320, 375, 768, 1023, 1024, 1280, 1920]) {
    await page.setViewportSize({ width: genislik, height: 900 })
    await page.goto('/stok')
    await expect(tablo(page).locator('tbody tr').first()).toBeVisible()
    await animasyonBitsin(page)
    const olcum = await page.evaluate(() => {
      const satirSay = (el: Element | null) => {
        if (!el) return -1
        const r = document.createRange()
        r.selectNodeContents(el)
        return new Set([...r.getClientRects()].map((x) => Math.round(x.top))).size
      }
      const kutu = document.querySelector('section[aria-label="Stok tablosu"] .overflow-x-auto') as HTMLElement
      const normal = [...kutu.querySelectorAll('tbody tr')]
        .map((tr) => ({ tr, link: tr.querySelector('td a') }))
        .filter(
          ({ link }) =>
            link?.lastElementChild?.textContent?.startsWith('YIL-') &&
            (link.firstElementChild?.textContent?.length ?? 99) <= 30,
        )
      const sorunlu = normal
        .map(({ tr, link }) => ({
          ad: link!.firstElementChild!.textContent!,
          // Hücrenin ad için ayırdığı alan (sarmalayıcı): kısa adın kendi genişliği değil.
          alan: Math.round(tr.querySelector('td > div')!.getBoundingClientRect().width),
          adSatir: satirSay(link!.firstElementChild),
          kodSatir: satirSay(link!.lastElementChild),
          yukseklik: Math.round(tr.getBoundingClientRect().height),
        }))
        // Kelime sınırında iki satır olağan ("YIL-0103 · Keskin Color"); harf harf kırılma değil.
        .filter((s) => s.alan < 150 || s.adSatir > 2 || s.kodSatir > 2 || s.yukseklik > 90)
      return {
        normalSayisi: normal.length,
        sorunlu: sorunlu.slice(0, 3),
        sayfaTasma: document.documentElement.scrollWidth - document.documentElement.clientWidth,
        kutuTasma: kutu.scrollWidth - kutu.clientWidth,
        kutuGenislik: kutu.clientWidth,
      }
    })
    // Düzeltmeden önce 320–1024 px'te ad alanı 62 px'e (metin 12 px) iniyor,
    // "Beyaz Ataç" satırı 380 px oluyordu.
    expect(olcum.normalSayisi, 'ölçülecek normal ürün yok').toBeGreaterThan(0)
    expect(olcum.sorunlu, `${genislik} px harf harf kırılan satırlar`).toEqual([])
    expect(olcum.sayfaTasma, `${genislik} px sayfa taşıyor`).toBeLessThanOrEqual(0)
    // Kutu tablonun asgari genişliğinden (`min-w-[880px]`) darsa sütunlar
    // sıkışmıyor, tablo kendi kutusunda kayıyor. Daha geniş kutuda sığıp
    // sığmaması satırdaki değerlere bağlı (fiyatsız satır daha dar).
    if (olcum.kutuGenislik < 880) expect(olcum.kutuTasma, `${genislik} px tablo kaymıyor`).toBeGreaterThan(0)
  }
})

test('boşluksuz uzun ürün adı: dar ekranda sayfa kaymıyor, tablo kendi kutusunda kayıyor', async ({ page }) => {
  await girisYap(page)
  const kod = `S5-U-${Date.now()}`
  const uzun = `${'UZUNURUNADI'.repeat(19)}${kod}`.slice(0, 200)
  await page.goto('/urunler/yeni')
  await page.locator('input[name="sku"]').fill(kod)
  await page.locator('input[name="ad"]').fill(uzun)
  await page.getByRole('button', { name: 'Kaydet' }).click()
  await page.waitForURL(/\/urunler\/[0-9a-f-]{36}/)

  // Geniş ekranda tablo artık kutuya sığıyor (B2); kutu içi kayma dar ekranda sınanıyor.
  for (const genislik of [320, 375]) {
    await page.setViewportSize({ width: genislik, height: 800 })
    await page.goto(`/stok?ara=${kod}`)
    await expect(tablo(page).getByText(uzun.slice(0, 20))).toBeVisible()
    await animasyonBitsin(page)
    const olcum = await page.evaluate(() => {
      window.scrollTo(400, 0)
      const kutu = document.querySelector('section[aria-label="Stok tablosu"] .overflow-x-auto') as HTMLElement
      kutu.scrollLeft = 200
      return {
        tasma: document.documentElement.scrollWidth - document.documentElement.clientWidth,
        sayfaKaydi: window.scrollX,
        kutuTasma: kutu.scrollWidth - kutu.clientWidth,
        kutuKaydi: kutu.scrollLeft,
      }
    })
    expect(olcum.tasma, `${genislik} px sayfa taşıyor`).toBeLessThanOrEqual(0)
    expect(olcum.sayfaKaydi, `${genislik} px sayfa yana kayıyor`).toBe(0)
    expect(olcum.kutuTasma, `${genislik} px tablo kendi kutusunda kaymıyor`).toBeGreaterThan(0)
    expect(olcum.kutuKaydi, `${genislik} px tablo kutusu kaydırılamıyor`).toBeGreaterThan(0)
  }
})
