'use server'

import { createMovement } from '@stok/core'
import { AppError, type MovementDirection } from '@stok/shared'
import {
  COUNT_NOTE_PREFIX,
  COUNT_NOTE_SEPARATOR,
  type CountOrigin,
  UNASSIGNED_DEPOT,
  countNoteMax,
  quickReasons,
} from '@/lib/stock-operation'
import { type ActionResult, guarded } from './import-action'

/**
 * ============================================================================
 * T262 — HIZLI STOK İŞLEMİ (giriş, çıkış, sayım)
 *
 * İnce kapı: iki eylem de TEK YAZMA KAPISINA (`createMovement`, INV-3) gidiyor.
 * Yetki (`movement:create`, sayımda `count:approve`), kiracı (withTenant/RLS),
 * birim hassasiyeti, depo kuralı (DAT-23, A1), yetersiz stok, fiyat kuralları
 * (sapma sebebi, fiyat taşımayan sebep) ve idempotency orada; burada ikinci
 * bir kural kopyası yok. Burada olan yalnız iki daraltma:
 *
 *   - sebep, seçilen yönün hızlı listesinde olmalı (devir hariç). Ekranın
 *     "Giriş" sekmesinden bir çıkış sebebi gelmesi bir istemci hatasıdır ve
 *     kullanıcıya gösterdiğimiz "35 → 40" önizlemesini yalanlardı;
 *   - `allowNegative` hiç gönderilmiyor ve `inventory` yalnız sayım eyleminde.
 *
 * Hareket fiyatı ürünün liste fiyatını DEĞİŞTİRMEZ: kapı fiyatı yalnız hareket
 * satırına yazıyor; ürün kartı `updateProduct`'ın işi (T260).
 * ============================================================================
 */

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

export interface StockMovementInput {
  productId: string
  direction: MovementDirection
  reason: string
  /** Türkçe yazım kabul: "3,5". */
  qty: string
  /** Depo kimliği, `atanmamis` (yalnız çıkış) ya da boş (depo yok / tek depo). */
  depot?: string
  /** Boş ya da yok: fiyat girilmedi (NULL yazılır, 0 değil). */
  unitPrice?: string
  priceOverrideReason?: string
  note?: string
  idempotencyKey: string
}

export interface StockChange {
  previousQty: number
  newQty: number
}

/** Boş metin "girilmedi"; çevrilemeyen metin NaN olarak şemaya gidip reddediliyor, 0'a düşmüyor. */
function parseNumber(raw: string | undefined): number | undefined {
  const value = typeof raw === 'string' ? raw.trim() : ''
  return value === '' ? undefined : Number(value.replace(',', '.'))
}

function trimmed(raw: string | undefined): string | undefined {
  const value = typeof raw === 'string' ? raw.trim() : ''
  return value === '' ? undefined : value
}

function invalid(message: string): AppError {
  return new AppError('VALIDATION_FAILED', 'invalid stock operation input', { issues: [{ message }] })
}

export async function recordStockMovement(input: StockMovementInput): Promise<ActionResult<StockChange>> {
  return guarded('stock movement', async (actor, db) => {
    if (typeof input?.productId !== 'string' || !UUID.test(input.productId)) throw invalid('Ürün bulunamadı.')
    const direction = input.direction === 'IN' || input.direction === 'OUT' ? input.direction : null
    if (!direction) throw invalid('İşlem türü geçersiz.')
    const reason = quickReasons(direction).find((r) => r === input.reason)
    if (!reason) throw invalid('İşlem sebebini seçin.')
    const qty = parseNumber(input.qty)
    if (qty === undefined) throw invalid('Miktar girin.')
    const depot = trimmed(input.depot)
    const unitPrice = parseNumber(input.unitPrice)
    const overrideReason = trimmed(input.priceOverrideReason)
    const note = trimmed(input.note)

    const result = await createMovement(
      actor,
      {
        idempotencyKey: input.idempotencyKey,
        productId: input.productId,
        // Depo kararı kapıda (DAT-23); "atanmamis" girişte UNASSIGNED_OUT_ONLY alır.
        ...(depot === UNASSIGNED_DEPOT ? { fromUnassigned: true } : depot ? { depotId: depot } : {}),
        qty,
        reason,
        ...(note ? { note } : {}),
        ...(unitPrice === undefined ? {} : { unitPrice }),
        ...(overrideReason ? { priceOverrideReason: overrideReason } : {}),
        clientCreatedAt: new Date().toISOString(),
      },
      { db },
    )
    return { previousQty: result.newQty - result.delta, newQty: result.newQty }
  })
}

export interface StockCountInput {
  productId: string
  /** Boş: deposu olmayan işletme (hedef toplam stok, DAT-24). */
  depotId: string
  /** Kullanıcının gördüğü miktar; kapı kilit altında gerçeğiyle karşılaştırıyor. */
  expectedQty: number
  targetQty: string
  note?: string
  origin: CountOrigin
  idempotencyKey: string
}

/**
 * Ortak STOCK_CHANGED metni dosya akışını anlatıyor ("önizleme", "dosya");
 * bu işlemin kendi cümleleri var (ürün sayfasındaki eski metinlerle aynı).
 */
const COUNT_CHANGED_TEXT =
  'Stok, ekran açıldıktan sonra değişti; düzeltme yazılmadı. Güncel miktara bakıp yeniden girin.'
const COUNT_UNASSIGNED_TEXT =
  'Bu üründe henüz bir depoya atanmamış stok var. Stoğu düzeltmeden önce bu stoğun bir depoya atanması gerekiyor. Düzeltme yazılmadı.'

export async function recordStockCount(input: StockCountInput): Promise<ActionResult<StockChange>> {
  const result = await guarded('stock count', async (actor, db) => {
    if (typeof input?.productId !== 'string' || !UUID.test(input.productId)) throw invalid('Ürün bulunamadı.')
    const origin = input.origin === 'LIST' ? 'LIST' : 'PRODUCT'
    const target = parseNumber(input.targetQty)
    if (target === undefined) throw invalid('Sayılan miktarı girin.')
    const note = trimmed(input.note)
    if (note && note.length > countNoteMax(origin)) {
      throw invalid(`Not en fazla ${countNoteMax(origin)} karakter olabilir.`)
    }
    const prefix = COUNT_NOTE_PREFIX[origin]
    try {
      // Yetki (`count:approve`), fark, kilit altındaki karşılaştırma ve
      // idempotency kapıda (DAT-24).
      const moved = await createMovement(
        actor,
        {
          idempotencyKey: input.idempotencyKey,
          productId: input.productId,
          depotId: trimmed(input.depotId) ?? null,
          expectedQty: input.expectedQty,
          targetQty: target,
          note: note ? `${prefix}${COUNT_NOTE_SEPARATOR}${note}` : prefix,
          clientCreatedAt: new Date().toISOString(),
        },
        { db, inventory: true },
      )
      return { previousQty: moved.newQty - moved.delta, newQty: moved.newQty } as StockChange | 'UNASSIGNED' | 'CHANGED'
    } catch (err) {
      if (err instanceof AppError && err.code === 'STOCK_CHANGED') {
        return err.details.reason === 'UNASSIGNED' ? 'UNASSIGNED' : 'CHANGED'
      }
      throw err
    }
  })
  if (!result.ok || typeof result.value === 'object') return result as ActionResult<StockChange>
  return {
    ok: false,
    error: result.value === 'UNASSIGNED' ? COUNT_UNASSIGNED_TEXT : COUNT_CHANGED_TEXT,
    retryable: false,
  }
}
