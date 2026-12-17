import type { ProductPriceChange } from '@stok/core'
import { PRODUCT_PRICE_CHANGE_SOURCE_LABELS, PRODUCT_PRICE_FIELD_LABELS } from '@stok/shared'
import { Badge } from '@/components/badge'
import { formatDateTime, formatMoney, formatPercent } from '@/lib/format'

/**
 * Ürün sayfasının "Fiyat Geçmişi" sekmesi (T255): `listProductPriceChanges`
 * cevabı, en yeni önce. Bu bileşen YALNIZ `price:read` sahibi için basılıyor
 * (sayfa karar veriyor): satırlar alış fiyatı taşıyor (INV-10) ve sekme
 * içerikleri gizli olsa da istemciye gidiyor.
 */
export function PriceHistoryTable({ rows }: { rows: ProductPriceChange[] }) {
  return (
    <div className="overflow-x-auto">
      {/* Hücreler kırılmıyor: dar ekranda tablo zaten yatay kayıyor; kırılsaydı
          uzun kullanıcı adı ekran dışındaki sütunda satırı dört kat yükseltirdi. */}
      <table className="w-full whitespace-nowrap text-sm">
        <thead className="text-left text-ink-3">
          <tr>
            <th className="px-4 py-2 font-medium">Tarih</th>
            <th className="px-4 py-2 font-medium">Fiyat türü</th>
            <th className="px-4 py-2 text-right font-medium">Eski fiyat</th>
            <th className="px-4 py-2 text-right font-medium">Yeni fiyat</th>
            <th className="px-4 py-2 font-medium">Değişim</th>
            <th className="px-4 py-2 font-medium">Kullanıcı</th>
            <th className="px-4 py-2 font-medium">Kaynak</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((c) => (
            <tr key={c.id} className="border-t border-line align-top">
              <td className="tabular whitespace-nowrap px-4 py-2 text-ink-2">{formatDateTime(c.changedAt)}</td>
              <td className="px-4 py-2">{PRODUCT_PRICE_FIELD_LABELS[c.field]}</td>
              <td className="tabular whitespace-nowrap px-4 py-2 text-right text-ink-2">{priceCell(c.oldPrice)}</td>
              <td className="tabular whitespace-nowrap px-4 py-2 text-right font-medium">{priceCell(c.newPrice)}</td>
              <td className="px-4 py-2">
                <Change change={c} />
              </td>
              <td className="px-4 py-2">{c.changedBy.name}</td>
              <td className="px-4 py-2 text-ink-2">{PRODUCT_PRICE_CHANGE_SOURCE_LABELS[c.source]}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

/** Boş fiyat "—": "0,00 ₺" yazsaydı girilmemiş fiyat sıfır fiyat gibi okunurdu. */
function priceCell(value: number | null): string {
  return value === null ? '—' : `${formatMoney(value)} ₺`
}

/**
 * Yön ve yüzde yalnız iki fiyat da sıfırdan büyükken (`changePct`). Renk
 * nötr: alış artışı kötü, satış artışı iyi haber olabilir; tek bir renk
 * kuralı birini yanlış anlatırdı. Yön ok ve metinle söyleniyor.
 */
function Change({ change }: { change: ProductPriceChange }) {
  const { oldPrice, newPrice, changePct } = change
  if (oldPrice === null) return <Badge tone="neutral">İlk fiyat</Badge>
  if (newPrice === null) return <Badge tone="neutral">Fiyat kaldırıldı</Badge>
  if (changePct === null) return <span className="text-ink-3">—</span>
  const up = newPrice > oldPrice
  // Bir ondalığa yuvarlanınca 0 çıkan fark: "%0,0 arttı" yanıltıcı olurdu, yalnız yön yazılıyor.
  const showPct = Number(changePct) !== 0
  return (
    <Badge tone="neutral" icon={<span aria-hidden>{up ? '▲' : '▼'}</span>}>
      {showPct ? `${formatPercent(changePct)} ` : ''}
      {up ? 'arttı' : 'azaldı'}
    </Badge>
  )
}
