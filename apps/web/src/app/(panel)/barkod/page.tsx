import { redirect } from 'next/navigation'
import { currentActor } from '@/server/session'
import { BarcodeReader } from './barcode-reader'

/**
 * ============================================================================
 * BARKOD OKU — telefon kamerasıyla ürüne hızlı erişim (Aşama 1)
 *
 * Yönetici ve çalışan açabiliyor: sorgu `stock:read` istiyor, ikisinde de var.
 * Kamera ve çözücü tarayıcıda; sunucuya yalnız okunan barkod METNİ gidiyor.
 * `/tara`'daki telefon-laptop köprüsünden AYRI: eşleşme yok, sonuç bu
 * ekranda görünüyor.
 * ============================================================================
 */
export default async function BarcodePage() {
  // Düzen de oturum istiyor; burada tekrarı, sayfanın düzensiz render'ında
  // (doğrudan istek, ileride taşınan düzen) oturumsuz açılmaması için.
  const actor = await currentActor()
  if (!actor) redirect('/giris')

  return <BarcodeReader />
}
