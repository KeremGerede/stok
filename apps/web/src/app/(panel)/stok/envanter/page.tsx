import { redirect } from 'next/navigation'

/**
 * PRD-26 Dilim 3: Envanteri Güncelle ortak "Dosyadan aktar" ekranına taşındı.
 * Eski adres (yer imleri, eski bağlantılar) kırılmasın diye kalıyor ve türü
 * seçili olarak yönleniyor. Yetki kontrolü hedef sayfada ve core'da.
 */
export default function InventoryPage() {
  redirect('/urunler/aktar?tur=envanter')
}
