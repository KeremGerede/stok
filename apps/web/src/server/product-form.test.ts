import { describe, expect, it } from 'vitest'
import { productDetailsInput } from './product-form'

/**
 * Raf/Konum gizliyken (PRD-33) ürün kaydı mevcut rafı SİLMEMELİ. Core
 * "anahtar yok = dokunma" diyor (`'locationId' in input`); burada sabitlenen,
 * formun gizliyken anahtarı hiç koymaması. Anahtar `null` ile gitseydi her
 * kayıt rafı silerdi.
 */
function form(fields: Record<string, string>): FormData {
  const f = new FormData()
  for (const [k, v] of Object.entries(fields)) f.set(k, v)
  return f
}

const BASE = { sku: 'A-1', ad: 'Kalem', birim: 'ADET', alis: '10,5', satis: '15', minStok: '3' }

describe('productDetailsInput', () => {
  it('raf alanı gizliyken locationId anahtarı yok: mevcut raf korunur', () => {
    const input = productDetailsInput(form(BASE), { locationField: false })
    expect('locationId' in input).toBe(false)
  })

  it('raf alanı gizliyken formda konum gelse de (elle eklenmiş) dikkate alınmaz', () => {
    const input = productDetailsInput(form({ ...BASE, konum: 'baska-raf' }), { locationField: false })
    expect('locationId' in input).toBe(false)
  })

  it('raf alanı görünürken boş seçim "temizle" demek (değişmeyen davranış)', () => {
    expect(productDetailsInput(form(BASE), { locationField: true })).toMatchObject({ locationId: null })
    expect(productDetailsInput(form({ ...BASE, konum: 'raf-1' }), { locationField: true })).toMatchObject({
      locationId: 'raf-1',
    })
  })

  it('normal alış ve satış fiyatı alanları değişmeden okunuyor', () => {
    expect(productDetailsInput(form(BASE), { locationField: false })).toMatchObject({
      sku: 'A-1',
      name: 'Kalem',
      purchasePrice: 10.5,
      salePrice: 15,
      minStock: 3,
    })
  })
})
