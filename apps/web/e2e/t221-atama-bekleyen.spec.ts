import { type Page, expect, test } from '@playwright/test'
import { aktarVeOnayla, okuVeOnizle } from './aktarim-adimlari'

/**
 * ============================================================================
 * T221 — STOK LİSTESİNDE "DEPOYA ATAMA BEKLİYOR" ROZETİ VE SÜZGECİ
 *
 * Sınanan: deposuz işletmede süzgeç kutusu ve rozet yok; depolu işletmede eski
 * stoklu ürün rozetle ve süzgeçle bulunuyor, yönetici ve çalışan yetkisine
 * uygun açıklamayı görüyor. Kural ayrıntıları core'da (`awaiting-assignment.test.ts`).
 * T234'ün çok depoda devir senaryosu kalktı: devir dosyadan artık yazılmıyor
 * (PRD-26, K1). Çok depoda mal kabulü core'da (`inventory-runs.test.ts`,
 * `receipt-import.test.ts`); depo seçim ekranının E2E'si Dilim 3'te.
 *
 * Depolu kısım DEPO AÇIYOR (envanter dosyasıyla): t219/t220/t223 gibi yalnız
 * izole veritabanında (`E2E_IZOLE_DB=1`) ya da CI'da, Demir işletmesinde (T150).
 * DEM-0001 deposu bilinmeyen eski stoklu kalıyor (t223 ona dokunmuyor).
 * ============================================================================
 */

const YILMAZ = { email: 'admin@yilmaz.example', parola: 'admin123' }
const DEMIR = { email: 'admin@demir.example', parola: 'admin123' }
const DEMIR_CALISAN = { email: 'fatma@demirhirdavat.example', parola: 'calisan123' }
const ESKI_STOKLU = 'DEM-0001'
const ek = () => Date.now().toString().slice(-7)

async function girisYap(page: Page, hesap: { email: string; parola: string }) {
  await page.goto('/giris')
  await page.fill('input[name="email"]', hesap.email)
  await page.fill('input[name="parola"]', hesap.parola)
  await page.getByRole('button', { name: 'Giriş yap' }).click()
  await page.waitForURL('**/panel')
}

test.beforeEach(async ({ page }) => {
  page.on('pageerror', (err) => {
    throw new Error(`Sayfada işlenmemiş hata: ${err.message}`)
  })
})

test('deposuz işletme: atama süzgeci ve rozeti yok', async ({ page }) => {
  await girisYap(page, YILMAZ)
  await page.goto('/stok')
  await expect(page.locator('section[aria-label="Stok tablosu"]')).toBeVisible()
  await expect(page.locator('input[name="atama"]')).toHaveCount(0)
  await expect(page.getByText('Depoya atama bekliyor')).toHaveCount(0)
})

test.describe('depolu işletme', () => {
  test.skip(
    !process.env.CI && process.env.E2E_IZOLE_DB !== '1',
    "Depo açıyor: yalnız izole veritabanında (E2E_IZOLE_DB=1) ya da CI'da koşar (T150)",
  )

  /** İki depo açar (yeni bir ürünün envanter dosyasıyla); işletmede zaten varsa da zararsız. */
  async function ikiDepo(page: Page, n: string) {
    await page.goto('/stok/envanter')
    // T237: depo seçiminden önceki davranışı anlatan cümle kalktı. PRD-26: dosyadan devir de
    // kalktığı için "ürün aktarımı açılış stoğu yazmaz" uyarısı yok; boş Ambar kuralı yazıyor.
    await expect(page.getByText('depo seçimi eklenene kadar')).toHaveCount(0)
    await expect(page.getByText('ürün aktarımı açılış stoğu yazmaz')).toHaveCount(0)
    // S6: ayrıntılı dosya kuralları katlı; kural metni aynı, açınca görünüyor.
    await page.getByText('Dosya kuralları: zorunlu sütunlar, depo, fiyat ve sınırlar').click()
    await expect(page.getByText(/birden fazla depo varsa stok değişmez/)).toBeVisible()
    await page.setInputFiles('input[type="file"]', {
      name: `t221-${n}.csv`,
      mimeType: 'text/csv',
      buffer: Buffer.from(
        [
          'Malzeme Kodu;Malzeme Adı;Ambar;Envanter Miktarı;Birim',
          `ATB-${n};Atama Rozeti Ürünü;Rozet A ${n};1;AD`,
          `ATB-${n};Atama Rozeti Ürünü;Rozet B ${n};1;AD`,
        ].join('\n'),
        'utf-8',
      ),
    })
    await okuVeOnizle(page)
    await expect(page.locator('section[aria-label="Önizleme"]')).toBeVisible({ timeout: 30_000 })
    await aktarVeOnayla(page, page.getByRole('button', { name: /satırı uygula/i }), { yeniDepolar: true })
    await expect(page.locator('section[aria-label="Sonuç"]')).toBeVisible({ timeout: 60_000 })
  }

  test('eski stoklu ürün rozet ve süzgeçle bulunuyor; açıklama yetkiye göre', async ({ page, browser }) => {
    await girisYap(page, DEMIR)
    await ikiDepo(page, ek())

    await page.goto('/stok')
    await page.locator('input[name="atama"]').check()
    await page.getByRole('button', { name: 'Filtrele', exact: true }).click()
    await expect.poll(() => page.url()).toContain('atama=1')

    const satir = page.locator('section[aria-label="Stok tablosu"] tr', { hasText: ESKI_STOKLU })
    await expect(satir).toContainText('Depoya atama bekliyor')
    // Süzgeçte her satır bekleyen.
    const satirlar = page.locator('section[aria-label="Stok tablosu"] tbody tr')
    await expect(satirlar.filter({ hasNotText: 'Depoya atama bekliyor' })).toHaveCount(0)
    await expect(page.getByText('“Atanmamış stoğu depoya ata” bölümünden bir depoya atayabilirsiniz')).toBeVisible()

    // Çalışan rozeti görüyor; yapamayacağı işlem söylenmiyor.
    const baglam = await browser.newContext()
    const calisan = await baglam.newPage()
    await girisYap(calisan, DEMIR_CALISAN)
    await calisan.goto('/stok?atama=1')
    await expect(calisan.locator('section[aria-label="Stok tablosu"] tr', { hasText: ESKI_STOKLU })).toContainText(
      'Depoya atama bekliyor',
    )
    await expect(calisan.getByText('Depoya atamayı yönetici yapar')).toBeVisible()
    await expect(calisan.getByText('bölümünden bir depoya atayabilirsiniz')).toHaveCount(0)
    await baglam.close()
  })
})
