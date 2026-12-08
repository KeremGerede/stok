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
 *
 * TRANSFER VE DEPOYA ATAMA (T271). Aynı iki eylem, aynı kapı: hareket bir
 * transfer bacağıysa önizleme `transfer` alanını dolduruyor ve pencere kaynak
 * ile hedefi birlikte gösteriyor. Toplam stok değişmediği için kapıya toplamla
 * birlikte iki kovanın gösterilen miktarı da gidiyor. Sonraki sayım uyarısı bu
 * akışta AÇIK ONAY istiyor: `acknowledgeLaterCount` kullanıcının işaretlediği
 * kutu, uyarının gösterilmiş olması değil.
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
  /** Transfer ya da depoya atama (T271); iki bacak birlikte geri alınır. */
  transfer: {
    /** Kaynak depoya atanmamış stok: işlem bir depoya atama. */
    isAssignment: boolean
    /** Depo adı ya da "Atanmamış Stok". */
    fromName: string
    toName: string
    qty: number
    fromBefore: number
    fromAfter: number
    toBefore: number
    toAfter: number
    /** Gösterilen uyarının dayandığı sayım satırları; onayla birlikte geri gönderilir. */
    fromCountId: string | null
    toCountId: string | null
  } | null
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
  /** Sayımda: uyarı gösterildi mi. Transferde: kullanıcı onay kutusunu işaretledi mi. */
  acknowledgeLaterCount: boolean
  /** Yalnız transferde: pencerede gösterilen kaynak ve hedef miktarı. */
  expectedFromQty?: number
  expectedToQty?: number
  /** Yalnız transferde: kullanıcının onayladığı uyarıdaki sayım satırları. */
  acknowledgedFromCountId?: string | null
  acknowledgedToCountId?: string | null
}

const UNASSIGNED = 'Atanmamış Stok'

function toDialogData(preview: ReversalPreview, idempotencyKey: string): ReversalDialogData {
  const t = preview.transfer
  return {
    movementId: preview.movementId,
    productName: preview.productName,
    productSku: preview.productSku,
    unit: preview.unit as Unit,
    userName: preview.userName,
    createdAtText: formatDateTime(preview.createdAt),
    // İki bacak tek işlem: "(çıkış)" / "(giriş)" etiketi hangi satırdan
    // açıldığını söylerdi, kullanıcının geri aldığı şeyi değil.
    reasonText: t
      ? t.fromDepotName === null
        ? 'Depoya atama'
        : 'Depo transferi'
      : reasonLabel(preview.reason as MovementReason),
    delta: preview.delta,
    bucketName: preview.bucketBefore === null ? null : (preview.depotName ?? UNASSIGNED),
    bucketBefore: preview.bucketBefore,
    bucketAfter: preview.bucketAfter,
    totalBefore: preview.totalBefore,
    totalAfter: preview.totalAfter,
    isCount: preview.isCount,
    laterCount: preview.laterCount,
    fromImport: preview.fromImport,
    blockedText: preview.blocked ? errorText(preview.blocked.code, preview.blocked.details) : null,
    idempotencyKey,
    transfer: t
      ? {
          isAssignment: t.fromDepotName === null,
          fromName: t.fromDepotName ?? UNASSIGNED,
          toName: t.toDepotName,
          qty: t.qty,
          fromBefore: t.fromBefore,
          fromAfter: t.fromAfter,
          toBefore: t.toBefore,
          toAfter: t.toAfter,
          fromCountId: t.fromCountId,
          toCountId: t.toCountId,
        }
      : null,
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
          ...(typeof input.expectedFromQty === 'number' ? { expectedFromQty: input.expectedFromQty } : {}),
          ...(typeof input.expectedToQty === 'number' ? { expectedToQty: input.expectedToQty } : {}),
          acknowledgeLaterCount: input.acknowledgeLaterCount === true,
          // Biçimi bozuk kimlik şemada reddedilir; eksik kimlik kapıda "onaylanmadı" sayılır.
          ...(input.acknowledgedFromCountId != null ? { acknowledgedFromCountId: input.acknowledgedFromCountId } : {}),
          ...(input.acknowledgedToCountId != null ? { acknowledgedToCountId: input.acknowledgedToCountId } : {}),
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
