import { describe, expect, it } from 'vitest'
import {
  PRODUCT_PRICE_CHANGE_SOURCE_LABELS,
  PRODUCT_PRICE_CHANGE_SOURCE_VALUES,
  PRODUCT_PRICE_FIELD_LABELS,
  PRODUCT_PRICE_FIELD_VALUES,
} from './prices'

describe('fiyat geçmişi etiketleri (T255)', () => {
  it('her kaynak ve fiyat türü onaylı adıyla görünüyor', () => {
    expect(PRODUCT_PRICE_CHANGE_SOURCE_VALUES.map((s) => PRODUCT_PRICE_CHANGE_SOURCE_LABELS[s])).toEqual([
      'Elle güncelleme',
      // "Mal Kabul" DEĞİL: bu değer Mal Kabul'den önceki Ürün Toplu Aktarma satırlarını da taşıyor.
      'Dosyadan aktarım',
      'Envanteri Güncelle',
    ])
    expect(PRODUCT_PRICE_FIELD_VALUES.map((f) => PRODUCT_PRICE_FIELD_LABELS[f])).toEqual(['Alış', 'Satış'])
  })
})
