import type { ProductChangeGroup, ProductChangeItem } from '@stok/core'
import {
  type BarcodeKind,
  PRODUCT_ARCHIVE_STATE_LABELS,
  PRODUCT_CHANGE_FIELD_LABELS,
  PRODUCT_IMAGE_CHANGE_LABELS,
  PRODUCT_PRICE_CHANGE_SOURCE_LABELS,
  type ProductArchiveState,
  type ProductImageChange,
  UNITS,
  type Unit,
  barcodeKindLabel,
} from '@stok/shared'
import { Badge } from '@/components/badge'
import { formatDateTime } from '@/lib/format'

/**
 * Ürün sayfasının "Değişiklikler" sekmesi (T245): `listProductChanges` cevabı,
 * en yeni işlem üstte. Bu bileşen YALNIZ `product:readHistory` sahibi için
 * basılıyor (sayfa karar veriyor): sekme içerikleri gizli olsa da istemciye
 * gidiyor, bu yüzden yetkisiz kullanıcıda hiç çağrılmıyor.
 *
 * TABLO DEĞİL LİSTE: bir işlem birden çok alan taşıyor ve değerler uzun
 * olabiliyor (200 karakterlik ürün adı). Tablo dar ekranda yatay kayardı ve
 * eski ile yeni değer aynı anda görünmezdi; burada değerler satır içinde
 * kırılıyor (`break-words`), sayfa 375 px'te yatay taşmıyor.
 */
export function ChangesList({ groups }: { groups: ProductChangeGroup[] }) {
  return (
    <ol className="divide-y divide-line">
      {groups.map((g) => (
        <li key={g.changeId} className="px-4 py-3">
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm">
            <time dateTime={g.changedAt.toISOString()} className="tabular whitespace-nowrap text-ink-2">
              {formatDateTime(g.changedAt)}
            </time>
            <span className="min-w-0 break-words font-medium">{g.changedBy.name}</span>
            <Badge tone="neutral">{PRODUCT_PRICE_CHANGE_SOURCE_LABELS[g.source]}</Badge>
          </div>
          <ul className="mt-2 space-y-1 text-sm">
            {g.items.map((item) => (
              <li key={item.id} className="min-w-0 break-words">
                <Change item={item} />
              </li>
            ))}
          </ul>
        </li>
      ))}
    </ol>
  )
}

export function Change({ item }: { item: ProductChangeItem }) {
  const label = PRODUCT_CHANGE_FIELD_LABELS[item.field]
  switch (item.field) {
    case 'CREATED':
      return <span className="font-medium">{label}</span>
    case 'IMAGE':
      // Adres geçmişte yok (K4); yalnız ne olduğu.
      return <span className="font-medium">{PRODUCT_IMAGE_CHANGE_LABELS[item.newValue as ProductImageChange]}</span>
    case 'BARCODE_ADDED':
    case 'BARCODE_REMOVED':
      return (
        <>
          <span className="font-medium">{label}:</span>{' '}
          <span className="tabular">{item.newValue ?? item.oldValue}</span>
          {item.barcodeKind ? <span className="text-ink-2"> ({barcodeKindLabel(item.barcodeKind as BarcodeKind)})</span> : null}
        </>
      )
    default:
      return (
        <>
          <span className="font-medium">{label}:</span>{' '}
          <span className="text-ink-2">{display(item, item.oldValue)}</span>
          <span aria-hidden> → </span>
          <span className="sr-only"> yerine </span>
          <span>{display(item, item.newValue)}</span>
        </>
      )
  }
}

/** Kodları etikete çevirir; boş değer "—". */
function display(item: ProductChangeItem, value: string | null): string {
  if (value === null || value === '') return '—'
  switch (item.field) {
    case 'UNIT':
      return UNITS[value as Unit]?.tr ?? value
    case 'ARCHIVED':
      return PRODUCT_ARCHIVE_STATE_LABELS[value as ProductArchiveState] ?? value
    case 'MIN_STOCK':
      return quantityText(value)
    default:
      return value
  }
}

/**
 * Veritabanının `numeric` metni ("7.500") → "7,5". Metin üzerinde: `Number`'a
 * çevrilseydi kayan nokta devreye girerdi (INV-8) ve geçmiş, yazılan değerden
 * farklı bir sayı gösterebilirdi.
 */
export function quantityText(value: string): string {
  const [whole, fraction = ''] = value.split('.')
  const trimmed = fraction.replace(/0+$/, '')
  return trimmed === '' ? whole! : `${whole},${trimmed}`
}
