import { type Locator, type Page, expect } from '@playwright/test'

/**
 * Seçilmiş dosyayı okutur ve eşleştirme adımını DEĞİŞTİRMEDEN geçer (T229).
 *
 * Eşleştirme ekranı her aktarımda gösteriliyor. Otomatik tanınan dosyada
 * kullanıcı yalnız "Devam"a basıyor; bu yardımcı o yolu sürüyor. Eşleştirmeyi
 * değiştiren senaryolar `t229-sutun-eslestirme.spec.ts`'te.
 *
 * "Devam" eşleştirme denetimi gelene kadar kapalı; tıklama onu bekliyor.
 */
export async function okuVeOnizle(page: Page): Promise<void> {
  await page.getByRole('button', { name: 'Dosyayı oku', exact: true }).click()
  await expect(page.getByRole('heading', { name: 'Sütunları eşleştir' }), 'eşleştirme adımı gelmedi').toBeVisible({
    timeout: 30_000,
  })
  await page.getByRole('button', { name: 'Devam: önizle' }).click()
}

/** Her aktarımda açılan son onay penceresi (T280, KK3). */
export function sonOnay(page: Page): Locator {
  return page.getByRole('dialog', { name: 'Aktarımı onayla' })
}

const yeniDepoKutusu = (page: Page) =>
  page.getByRole('checkbox', { name: 'Yeni depoların oluşturulmasını onaylıyorum.' })

/**
 * Önizlemedeki aktar ya da uygula düğmesine basar ve son onay penceresini
 * onaylar (T280, KK3). Pencereyi sınayan senaryolar `t224-fiyat-aktarim.spec.ts`'te;
 * diğerleri bu yolu sürüyor.
 *
 * `yeniDepolar`: dosya depo açıyorsa (B4) kutu varsa işaretleniyor. "Varsa",
 * çünkü bazı senaryolar depoyu koşudan koşuya aynı adla açıyor; ikinci koşuda
 * depo zaten var ve kutu çıkmıyor.
 */
export async function aktarVeOnayla(
  page: Page,
  dugme: Locator,
  secenek: { yeniDepolar?: boolean } = {},
): Promise<void> {
  await expect(dugme, 'önizleme gelmedi').toBeVisible({ timeout: 30_000 })
  if (secenek.yeniDepolar && (await yeniDepoKutusu(page).count()) > 0) await yeniDepolariOnayla(page)
  await dugme.click()
  const pencere = sonOnay(page)
  await expect(pencere, 'son onay penceresi açılmadı').toBeVisible()
  await pencere.getByRole('button', { name: 'Onayla ve aktar' }).click()
}

/**
 * Dosyadaki yeni depoların oluşturulmasını onaylar (B4, KK2) ve önizlemenin
 * yeniden hesaplanmasını bekler. Kutu varsayılan kapalı: işaretlenmezse o
 * depoların satırları işlenmiyor.
 */
export async function yeniDepolariOnayla(page: Page): Promise<void> {
  const kutu = yeniDepoKutusu(page)
  await kutu.check()
  await expect(page.getByText('Önizleme yeniden hesaplanıyor…')).toHaveCount(0, { timeout: 30_000 })
  await expect(kutu, 'önizleme yeniden hesaplanmadı').toBeEnabled({ timeout: 30_000 })
  await expect(kutu).toBeChecked()
}
