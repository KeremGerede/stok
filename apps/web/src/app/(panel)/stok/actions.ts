'use server'

import { updateProduct } from '@stok/core'
import { AppError } from '@stok/shared'
import { type ActionResult, guarded } from '@/server/import-action'

/**
 * ============================================================================
 * T260 — STOK LİSTESİNDEN TEK FİYAT GÜNCELLEME
 *
 * İnce kapı: yalnız DÜZENLENEN alan `updateProduct`'a gidiyor (`purchasePrice`
 * YA DA `salePrice`). Yetki (`product:update`), kiracı (withTenant/RLS), fiyat
 * geçmişi (T224, kilit altında eski değer) ve PRC-12 stok değeri oradaki
 * yollardan geçiyor; burada ikinci bir yazma yolu yok. Stok hareketine
 * dokunulmuyor: fiyat ürün kartının alanı, defterin değil.
 *
 * BOŞ GİRİŞ REDDEDİLİYOR, kaldırma AYRI istek (`remove: true`). Ürün sayfası
 * formunda boş alan "temizle" demek; burada da öyle olsaydı yanlışlıkla
 * silinen bir rakam fiyatı sessizce NULL yapardı. Kaldırma ekranda onay
 * adımından geçiyor; eylem istemciden elle çağrılsa da boş metinle silmiyor.
 * ============================================================================
 */

const FIELDS = { PURCHASE: 'purchasePrice', SALE: 'salePrice' } as const

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

export interface PriceUpdateInput {
  productId: string
  field: 'PURCHASE' | 'SALE'
  /** Türkçe yazım kabul: "12,50". Binlik nokta kabul edilmiyor (bkz. formatMoneyInput). */
  price?: string
  /** Fiyatı NULL yapar. `price` ile birlikte gönderilemez. */
  remove?: boolean
}

export async function updatePriceAction(input: PriceUpdateInput): Promise<ActionResult<null>> {
  return guarded('price update', async (actor, db) => {
    const field = FIELDS[input?.field as keyof typeof FIELDS]
    if (!field || typeof input.productId !== 'string' || !UUID.test(input.productId)) {
      throw new AppError('VALIDATION_FAILED', 'invalid price update input', {})
    }

    let value: number | null
    if (input.remove === true) {
      if (input.price !== undefined) throw new AppError('VALIDATION_FAILED', 'price and remove together', {})
      value = null
    } else {
      const raw = typeof input.price === 'string' ? input.price.trim() : ''
      if (raw === '') {
        throw new AppError('VALIDATION_FAILED', 'empty price', {
          issues: [{ message: 'Fiyat girin. Fiyatı silmek için “Fiyatı kaldır”ı kullanın.' }],
        })
      }
      // `optionalNumber` ile aynı dönüşüm; çevrilemeyen metin NaN olarak gidip
      // şemada "Tutar sayı olmalı" alıyor, 0'a düşmüyor.
      value = Number(raw.replace(',', '.'))
    }

    await updateProduct(actor, input.productId, { [field]: value }, { db })
    return null
  })
}
