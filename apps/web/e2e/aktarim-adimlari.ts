import { type Page, expect } from '@playwright/test'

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
