'use server'

import { randomUUID } from 'node:crypto'
import { type ReversalPreview, getReversalPreview, reverseMovement } from '@stok/core'
import { AppError, type MovementReason, type Unit, errorText, reasonLabel } from '@stok/shared'
import { formatDateTime } from '@/lib/format'
import { type ActionResult, guarded } from './import-action'

/**
 * ============================================================================
 * T127 — HAREKETİ GERİ ALMA PENCERESİNİN SUNUCU EYLEMLERİ
 *
 * Yazma tek kapıdan: `reverseMovement` (INV-3). Yetki, tür, arşiv ve stok
 * kuralları kapıda; buradaki kod yalnız pencerenin göstereceği metni kuruyor.
 *
 * İDEMPOTENCY ANAHTARI SUNUCUDA, PENCERE AÇILIRKEN üretiliyor
 * (`loadStockOperation` ile aynı; T263): cevap gelmezse pencere AYNI anahtarı
 * yeniden gönderiyor ve kapı önceki sonucu döndürüyor. Anahtar gönderim anında
 * üretilseydi "Tekrar dene" yeni bir anahtarla giderdi; ikinci ters hareketi
 * yalnız tekil indeks durdurur ve kullanıcı "zaten geri alınmış" hatası
 * görürdü, işlem başarılı olduğu hâlde.
 *
 * YENİDEN ONAY BİR HATA DEĞİL, BİR CEVAP. Önizleme ile onay arasında stok
 * değiştiyse kapı `REVERSAL_CONFIRM_REQUIRED` atıyor. `guarded` bunu düz metne
 * çevirseydi pencere eski miktarları göstermeye devam eder, kullanıcı aynı
 * düğmeye basıp aynı reddi alırdı. Bu yüzden eylem güncel önizlemeyi de
 * döndürüyor; kullanıcı yeni sayıları görüp yeniden onaylıyor.
 * ============================================================================
 */

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

export interface ReversalDialogData {
  movementId: string
  productName: string
  productSku: string
  unit: Unit
  userName: string
  /** Sunucuda biçimlendi: tablodaki tarihle aynı saat dilimi. */
  createdAtText: string
  reasonText: string
  delta: number
  /** Depo adı ya da "Atanmamış Stok"; işletmede depo yoksa `null`. */
  bucketName: string | null
  bucketBefore: number | null
  bucketAfter: number | null
  totalBefore: number
  totalAfter: number
  isCount: boolean
  laterCount: boolean
  fromImport: boolean
  /** Dolu ise geri alma yapılamaz; pencere yalnız bu metni gösterir. */
  blockedText: string | null
  idempotencyKey: string
}

export type ReversalSubmitResult =
  | { status: 'DONE'; newQty: number }
  | { status: 'RECONFIRM'; message: string; data: ReversalDialogData }

export interface ReversalSubmitInput {
  movementId: string
  note: string
  idempotencyKey: string
  /** Pencerede gösterilen toplam stok; kapı kilit altında güncel değerle karşılaştırıyor. */
  expectedQty: number
  /** Pencerede sonraki sayım uyarısı gösterildi mi. */
  acknowledgeLaterCount: boolean
}

function toDialogData(preview: ReversalPreview, idempotencyKey: string): ReversalDialogData {
  return {
    movementId: preview.movementId,
    productName: preview.productName,
    productSku: preview.productSku,
    unit: preview.unit as Unit,
    userName: preview.userName,
    createdAtText: formatDateTime(preview.createdAt),
    reasonText: reasonLabel(preview.reason as MovementReason),
    delta: preview.delta,
    bucketName: preview.bucketBefore === null ? null : (preview.depotName ?? 'Atanmamış Stok'),
    bucketBefore: preview.bucketBefore,
    bucketAfter: preview.bucketAfter,
    totalBefore: preview.totalBefore,
    totalAfter: preview.totalAfter,
    isCount: preview.isCount,
    laterCount: preview.laterCount,
    fromImport: preview.fromImport,
    blockedText: preview.blocked ? errorText(preview.blocked.code, preview.blocked.details) : null,
    idempotencyKey,
  }
}

function invalid(message: string): AppError {
  return new AppError('VALIDATION_FAILED', 'invalid reversal input', { issues: [{ message }] })
}

export async function loadReversal(movementId: string): Promise<ActionResult<ReversalDialogData>> {
  return guarded('reversal preview', async (actor, db) => {
    if (typeof movementId !== 'string' || !UUID.test(movementId)) throw invalid('Hareket bulunamadı.')
    return toDialogData(await getReversalPreview(actor, movementId, { db }), randomUUID())
  })
}

export async function submitReversal(input: ReversalSubmitInput): Promise<ActionResult<ReversalSubmitResult>> {
  return guarded('reversal', async (actor, db) => {
    if (typeof input?.movementId !== 'string' || !UUID.test(input.movementId)) throw invalid('Hareket bulunamadı.')
    try {
      const result = await reverseMovement(
        actor,
        {
          idempotencyKey: input.idempotencyKey,
          movementId: input.movementId,
          note: input.note,
          expectedQty: input.expectedQty,
          acknowledgeLaterCount: input.acknowledgeLaterCount === true,
          clientCreatedAt: new Date().toISOString(),
        },
        { db },
      )
      return { status: 'DONE', newQty: result.newQty }
    } catch (err) {
      if (!(err instanceof AppError) || err.code !== 'REVERSAL_CONFIRM_REQUIRED') throw err
      // Reddedilen istek deftere satır yazmadı; aynı anahtar yeniden kullanılabilir.
      const preview = await getReversalPreview(actor, input.movementId, { db })
      return {
        status: 'RECONFIRM',
        message: errorText(err.code, err.details),
        data: toDialogData(preview, input.idempotencyKey),
      }
    }
  })
}
