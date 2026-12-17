import type { MovementRow } from '@stok/core'
import { type MovementReason, reasonLabel } from '@stok/shared'
import { ReversalStatus } from '@/components/reversal-status'
import { formatDateTime, formatMoney } from '@/lib/format'

/**
 * Ürün sayfasının "Geçmiş" sekmesi (T262): son hareketler, `listMovements`
 * cevabından. Görünürlük kapıda: çalışan yalnız kendi hareketlerini alıyor
 * (`movement:read:own`) ve fiyat alanları cevapta hiç yok (INV-10). Fiyat
 * sütunu bu yüzden rolden değil cevaptan türüyor (`/hareketler` ile aynı).
 */
export function HistoryTable({ rows }: { rows: MovementRow[] }) {
  const showPrice = rows.some((m) => m.unitPrice !== undefined)
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-sm">
        <thead className="text-left text-ink-3">
          <tr>
            <th className="px-4 py-2 font-medium">Tarih</th>
            <th className="px-4 py-2 font-medium">Kullanıcı</th>
            <th className="px-4 py-2 text-right font-medium">Miktar</th>
            <th className="px-4 py-2 font-medium">İşlem</th>
            {showPrice ? <th className="px-4 py-2 text-right font-medium">Birim fiyat</th> : null}
            <th className="px-4 py-2 font-medium">Not</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((m) => (
            <tr key={m.id} className="border-t border-line align-top">
              <td className="tabular whitespace-nowrap px-4 py-2 text-ink-2">{formatDateTime(m.createdAt)}</td>
              <td className="px-4 py-2">{m.userName}</td>
              <td
                className={`tabular whitespace-nowrap px-4 py-2 text-right font-medium ${
                  m.delta > 0 ? 'text-giris' : 'text-cikis'
                }`}
              >
                {/* Ok işareti + artı/eksi: renk tek başına yön anlatmıyor. */}
                {m.delta > 0 ? '↑ +' : '↓ −'}
                {Math.abs(m.delta).toLocaleString('tr-TR')}
              </td>
              <td className="px-4 py-2 text-ink-2">
                {reasonLabel(m.reason as MovementReason)}
                <ReversalStatus row={m} />
              </td>
              {showPrice ? (
                <td className="tabular px-4 py-2 text-right text-ink-2">
                  {/* Alan yok → görme yetkisi yok; null → fiyat girilmemiş. İkisi aynı gösterilseydi
                      çalışan "bu alımın fiyatı hiç girilmemiş" sanırdı. */}
                  {m.unitPrice === undefined ? 'gizli' : m.unitPrice === null ? '—' : `${formatMoney(m.unitPrice)} ₺`}
                </td>
              ) : null}
              <td className="px-4 py-2 text-ink-2">{m.note ?? ''}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}
