import type { MovementRow } from '@stok/core'
import { type MovementReason, reasonLabel } from '@stok/shared'
import { Badge } from '@/components/badge'
import { formatDateTime } from '@/lib/format'

/**
 * Bir hareketin geri alma durumu (T127); Hareketler ekranı ve ürünün Geçmiş
 * sekmesi aynı metni gösteriyor.
 *
 * Defterde iki satır da kalıyor: geri alınan özgün hareket ve ona bağlı ters
 * hareket. Bağ gösterilmeseydi liste aynı ürün için bir çıkış ve bir giriş
 * gösterir, okuyan bunları iki ayrı iş sanardı. Özgün satırda kim, ne zaman ve
 * neden geri aldığı; ters satırda hangi hareketi geri aldığı yazıyor.
 */
export function ReversalStatus({ row }: { row: Pick<MovementRow, 'reversedBy' | 'reverses'> }) {
  if (row.reversedBy) {
    return (
      <div className="mt-1 space-y-0.5">
        <Badge tone="neutral" icon={<span aria-hidden>↩</span>}>
          Geri alındı
        </Badge>
        <div className="text-xs text-ink-2">
          <span className="tabular">{formatDateTime(row.reversedBy.at)}</span> · {row.reversedBy.userName}
        </div>
        {row.reversedBy.note ? <div className="text-xs text-ink-2">Neden: {row.reversedBy.note}</div> : null}
      </div>
    )
  }
  if (row.reverses) {
    return (
      <div className="mt-1 text-xs text-ink-2">
        Geri alınan hareket: {reasonLabel(row.reverses.reason as MovementReason)},{' '}
        <span className="tabular">{formatDateTime(row.reverses.at)}</span>
      </div>
    )
  }
  return null
}
