import { describe, expect, it } from 'vitest'
import { PRODUCT_PRICE_FIELD_VALUES } from './prices'
import {
  PRODUCT_CHANGE_EVENT_VALUES,
  PRODUCT_CHANGE_FIELD_LABELS,
  PRODUCT_CHANGE_FIELD_VALUES,
  PRODUCT_CHANGE_UPDATE_FIELD_VALUES,
  productChangeBarcodeKindCheckConstraint,
  productChangeFieldCheckConstraint,
  productChangeShapeCheckConstraint,
} from './product-changes'

describe('ürün değişiklik geçmişi sözlüğü (T245)', () => {
  it('her alan ve olay onaylı adıyla görünüyor', () => {
    expect(PRODUCT_CHANGE_FIELD_VALUES.map((f) => PRODUCT_CHANGE_FIELD_LABELS[f])).toEqual([
      'Ürün oluşturuldu',
      'Barkod eklendi',
      'Barkod kaldırıldı',
      'Stok kodu',
      'Ürün adı',
      'Birim',
      'Kategori',
      'Marka',
      'Kritik eşik',
      'Konum',
      'Görsel',
      'Arşiv durumu',
    ])
    expect(PRODUCT_CHANGE_FIELD_VALUES).toEqual([...PRODUCT_CHANGE_EVENT_VALUES, ...PRODUCT_CHANGE_UPDATE_FIELD_VALUES])
  })

  /**
   * Fiyat geçmişi ayrı tabloda ve ayrı yetkide (INV-10). Bu listeye bir fiyat
   * alanı girerse alış fiyatı `product:readHistory` ile okunan tabloya yazılabilir.
   */
  it('fiyat alanları listede yok ve CHECK metnine girmiyor', () => {
    const fields: readonly string[] = PRODUCT_CHANGE_FIELD_VALUES
    for (const price of [...PRODUCT_PRICE_FIELD_VALUES, 'PURCHASE_PRICE', 'SALE_PRICE', 'PRICE']) {
      expect(fields).not.toContain(price)
    }
    expect(productChangeFieldCheckConstraint()).not.toMatch(/PURCHASE|SALE|PRICE/)
  })

  it('biçim CHECK metni her alanı ve değer listelerini taşıyor', () => {
    const shape = productChangeShapeCheckConstraint()
    for (const field of ['CREATED', 'BARCODE_ADDED', 'BARCODE_REMOVED', 'IMAGE', 'ARCHIVED', 'LOCATION']) {
      expect(shape).toContain(`WHEN '${field}'`)
    }
    expect(shape).toContain("new_value IN ('ADDED', 'CHANGED', 'REMOVED')")
    expect(shape).toContain('ELSE old_value IS DISTINCT FROM new_value')
    expect(productChangeBarcodeKindCheckConstraint()).toContain("barcode_kind IN ('UNIT', 'CASE', 'EAN', 'INTERNAL')")
  })
})
