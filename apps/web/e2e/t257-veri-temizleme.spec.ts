import { randomUUID } from 'node:crypto'
import { provisionTenant } from '@stok/db/provision'
import { config as loadRootEnv } from 'dotenv'
import { testAdminDb } from '@stok/db/testing'
import { type Locator, type Page, expect, test } from '@playwright/test'
import { okuVeOnizle } from './aktarim-adimlari'

/**
 * ============================================================================
 * T257 — TÜM VERİLERİ TEMİZLE: GERÇEK TARAYICIDA (ADR-010)
 *
 * Sınanan: bölüm yalnız yöneticide; onay penceresi geri alınamazlığı söylüyor;
 * "Eminim…" kutucuğu işaretlenmeden silme düğmesi pasif; silme sonrası panelde
 * ürün, toplam stok ve stok değeri sıfır.
 *
 * GERÇEK SİLME KENDİ AÇTIĞI İŞLETMEDE: demo işletmeleri öteki testlerin verisi.
 * İşletme sağlayıcıyla (`provisionTenant`) açılıyor; yalnız izole veritabanında
 * (`E2E_IZOLE_DB=1`, T150) ya da her koşuda sıfırdan kurulan CI veritabanında.
 * ============================================================================
 */

test.skip(
  !process.env.CI && process.env.E2E_IZOLE_DB !== '1',
  "Veri siliyor ve işletme açıyor: yalnız izole veritabanında (E2E_IZOLE_DB=1) ya da CI'da koşar (T150)",
)

const CALISAN = { email: 'fatma@demirhirdavat.example', parola: 'calisan123' }

let yonetici: { email: string; parola: string }

test.beforeAll(async () => {
  // Sahip bağlantısı kök `.env`'den: CI'ın "demo yolu" işinde değişken Playwright
  // sürecine ortamdan gelmiyor, `pnpm demo` onu `.env`'e yazıyor. `dotenv` mevcut
  // değişkenleri ezmiyor; izole koşunun verdiği adres geçerli kalıyor.
  loadRootEnv({ path: '../../.env' })
  const name = new URL(process.env.MIGRATION_DATABASE_URL ?? '').pathname.slice(1)
  const admin = testAdminDb(name)
  try {
    const n = randomUUID().slice(0, 8)
    const t = await provisionTenant(admin.db, {
      tenantName: `Temizlik İşletmesi ${n}`,
      adminName: 'Temizlik Yöneticisi',
      adminEmail: `temizlik-${n}@example.com`,
    })
    yonetici = { email: t.adminEmail, parola: t.initialPassword }
  } finally {
    await admin.client.end()
  }
})

async function girisYap(page: Page, hesap: { email: string; parola: string }) {
  await page.goto('/giris')
  await page.fill('input[name="email"]', hesap.email)
  await page.fill('input[name="parola"]', hesap.parola)
  await page.getByRole('button', { name: 'Giriş yap' }).click()
  await page.waitForURL('**/panel')
}

/** Panel "Özet" kartının büyük sayısı. */
function kart(page: Page, etiket: string): Locator {
  return page
    .locator('section[aria-label="Özet"] div, section[aria-label="Özet"] a')
    .filter({ has: page.getByText(etiket, { exact: true }) })
    .locator('p')
    .first()
}

test('çalışan veri temizleme bölümünü görmüyor', async ({ page }) => {
  await girisYap(page, CALISAN)
  await page.goto('/ayarlar')
  await expect(page.getByRole('heading', { name: 'Parola değiştir' })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Tüm Verileri Temizle' })).toHaveCount(0)
})

test('kutucuk işaretlenmeden silme yok; onayla silinince panel sıfır', async ({ page }) => {
  await girisYap(page, yonetici)

  // Veri: mal kabulüyle bir ürün, 7 adet, alış fiyatı 5.
  await page.goto('/urunler/aktar?tur=mal-kabul')
  await page.setInputFiles('input[type="file"]', {
    name: 'temizlik.csv',
    mimeType: 'text/csv',
    buffer: Buffer.from(['Stok Kodu;Ürün Adı;Birim;Alış Fiyatı;Gelen Miktar', 'TM-1;Temizlenecek;Adet;5;7'].join('\n')),
  })
  await okuVeOnizle(page)
  const onizleme = page.locator('section[aria-label="Önizleme"]')
  await expect(onizleme).toBeVisible({ timeout: 30_000 })
  await onizleme.getByRole('button', { name: /satırı aktar/ }).click()
  await expect(page.locator('section[aria-label="Sonuç"]')).toContainText('Aktarım tamamlandı.', { timeout: 60_000 })

  await page.goto('/panel')
  await expect(kart(page, 'Toplam ürün')).toHaveText('1')
  await expect(kart(page, 'Toplam stok')).toContainText('7')

  await page.goto('/ayarlar')
  await page.getByRole('button', { name: 'Tüm Verileri Temizle' }).click()
  const pencere = page.getByRole('dialog', { name: 'Tüm verileri temizle' })
  await expect(pencere).toContainText('Bu işlem geri alınamaz')
  await expect(pencere).toContainText('tek işletmenin verisi geri getirilemez')
  await expect(pencere).toContainText('Verileri silmek istediğinize emin misiniz?')
  const kutu = pencere.getByRole('checkbox', { name: 'Eminim, işletme verilerimin silinmesini onaylıyorum' })
  const sil = pencere.getByRole('button', { name: 'Verileri kalıcı olarak sil' })
  await expect(kutu).not.toBeChecked()
  await expect(sil).toBeDisabled()

  // Vazgeç: hiçbir şey silinmiyor.
  await pencere.getByRole('button', { name: 'Vazgeç' }).click()
  await expect(pencere).toHaveCount(0)
  await page.goto('/panel')
  await expect(kart(page, 'Toplam ürün')).toHaveText('1')

  await page.goto('/ayarlar')
  await page.getByRole('button', { name: 'Tüm Verileri Temizle' }).click()
  await kutu.check()
  await expect(sil).toBeEnabled()
  await kutu.uncheck()
  await expect(sil).toBeDisabled()
  await kutu.check()
  await sil.click()

  await page.waitForURL('**/panel', { timeout: 30_000 })
  await expect(kart(page, 'Toplam ürün')).toHaveText('0')
  await expect(kart(page, 'Toplam stok')).toContainText('0')
  await expect(kart(page, 'Stoktaki değer')).toContainText('0,00')
})
