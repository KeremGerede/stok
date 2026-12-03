import { type MovementDirection, type MovementReason, selectableReasons } from '@stok/shared'

/**
 * Hızlı stok işleminin (T262) ekran ve sunucu eyleminin ORTAK sabitleri. İki
 * yerde ayrı yazılsaydı ekranda görünmeyen bir sebep eylemden geçebilir ya da
 * ekranda görünen eylemde reddedilirdi (INV-9: tek kaynak `selectableReasons`).
 */

/**
 * Elle seçilebilen sebepler, DEVİR (OPENING) hariç. Devirde fiyat zorunlu ve
 * fiyat tarihi/tahmini alanları gerekiyor (T89); hızlı işlem bu alanları
 * taşımıyor. Devir tam hareket ekranında (`/hareket`) kalıyor.
 */
export function quickReasons(direction: MovementDirection): MovementReason[] {
  return selectableReasons(direction).filter((r) => r !== 'OPENING')
}

/** Sayım düzeltmesinin defterdeki sabit açıklaması, işlemin açıldığı yere göre (PRD-20). */
export const COUNT_NOTE_PREFIX = {
  PRODUCT: 'Ürün sayfasından sayım düzeltmesi',
  LIST: 'Stok listesinden sayım düzeltmesi',
} as const

export type CountOrigin = keyof typeof COUNT_NOTE_PREFIX

export const COUNT_NOTE_SEPARATOR = ': '
/** Hareket notu 500 karakter (`inventoryAdjustmentSchema.note`); sabit açıklama ve ayırıcı ondan düşülüyor. */
export function countNoteMax(origin: CountOrigin): number {
  return 500 - COUNT_NOTE_PREFIX[origin].length - COUNT_NOTE_SEPARATOR.length
}

/** Seçilen depo yerine "Atanmamış Stok" (A1); yalnız çıkışta geçerli. */
export const UNASSIGNED_DEPOT = 'atanmamis'

/** K6: görev kodu yok; kullanıcıya ne yapması gerektiği söyleniyor. */
export const UNASSIGNED_TEXT =
  'Bu üründe henüz bir depoya atanmamış stok var. Stoğu düzeltmeden önce bu stoğun bir depoya atanması gerekiyor.'
/**
 * Eksi atanmamış stok (eski, eksiye izin verilmiş bir çıkış). Çözüm önerilmiyor:
 * atama eksi miktarı taşıyamaz, depolu işletmede normal giriş de atanmamış
 * kovaya değil bir depoya yazılır. Yanlış yol göstermek kullanıcıyı stoğu
 * ikinci kez girmeye götürürdü (T223 ek koşul 1, T239).
 */
export const NEGATIVE_UNASSIGNED_TEXT =
  'Bu üründe depoya atanmamış stok eksi görünüyor. Eksi miktar bir depoya atanamaz ve bu ekrandan düzeltilemiyor; stok düzeltmesi ve depoya atama bu ürün için kapalı.'

/**
 * Sayım kapalıysa nedeni (PRD-20): depolu işletmede üründe depoya atanmamış
 * stok varsa kapı düzeltmeyi zaten reddeder (çift sayım olurdu). Ürün sayfası
 * ve stok listesi penceresi aynı metni gösteriyor.
 */
export function countBlockedText(depotStock: { unassigned: number } | null): string | null {
  if (depotStock === null || depotStock.unassigned === 0) return null
  return depotStock.unassigned < 0 ? NEGATIVE_UNASSIGNED_TEXT : UNASSIGNED_TEXT
}
