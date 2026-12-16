/**
 * ============================================================================
 * İLK YAYINDA GİZLİ BÖLÜMLER — PRD-33
 *
 * Bu bölümler ilk yayında kullanıcıya GÖSTERİLMİYOR ve AÇILMIYOR; veri, şema,
 * core servisleri, API uçları ve yetkiler olduğu gibi duruyor. Bölümü geri
 * açmak için değeri `false` yapmak yeter: menü, sayfa, eylem ve E2E koşulları
 * hepsi buradan okuyor (tek kaynak, INV-9). Ortam değişkeni BİLEREK değil:
 * yayında yanlış değerle açılabilirdi ve E2E iki ayrı yapı isterdi.
 *
 * Gizlemek yetki değil (tehdit S6): sayfalar ve sunucu eylemleri de bu değere
 * bakıyor, menüden kaybolan adres elle yazılınca açılmasın.
 * ============================================================================
 */
export const HIDDEN_SECTIONS = {
  /** `/raporlar` sayfası. `/api/rapor/**` KAPALI DEĞİL: Stok, Hareketler, Dosyadan Aktar ve Envanter'in Excel indirmeleri onu kullanıyor. */
  reports: true,
  /** `/tedarikciler/**` ve ürün detayındaki "Tedarikçi fiyatları" kartı ile kısayolları. */
  suppliers: true,
  /** Raf/Konum: stok tablosundaki "Konum" sütunu ve ürün formlarındaki "Raf / konum" alanı. */
  locations: true,
} as const

/** Gizli bölümün menü adresleri; `visibleNav` bunları süzüyor. */
export const HIDDEN_PATHS: readonly string[] = [
  ...(HIDDEN_SECTIONS.reports ? ['/raporlar'] : []),
  ...(HIDDEN_SECTIONS.suppliers ? ['/tedarikciler'] : []),
]
