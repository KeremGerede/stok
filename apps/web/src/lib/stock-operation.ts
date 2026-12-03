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
