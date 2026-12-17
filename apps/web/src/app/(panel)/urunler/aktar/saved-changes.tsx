'use client'

import type { ImportRunChangedProduct, ImportRunChangesPage, ImportRunStockChange } from '@stok/core'
import { IMPORT_ROW_STATUSES, PRODUCT_PRICE_FIELD_LABELS, errorText } from '@stok/shared'
import { useState } from 'react'
import { formatCount, formatMoney } from '@/lib/format'
import type { ActionResult } from '@/server/import-action'
import { Change, quantityText } from '../[id]/changes-list'

/**
 * ============================================================================
 * KAYDEDİLEN DEĞİŞİKLİKLER (T304, S6)
 *
 * Aktarımın stok defterine, ürün değişiklik geçmişine ve fiyat geçmişine
 * GERÇEKTEN yazdıkları (`importRunChanges`). Önizleme (tahmin) burada yok:
 * kullanıcı tahmini gerçekleşen sonuç sanardı.
 *
 * Kapalı gelir ve ilk açılışta yüklenir: 20.000 satırlık dosyada liste sonuç
 * ekranını açılışta bekletmesin. 100 ürünlük sayfalar; "Sonraki 100 ürün"
 * sunucudan bir sonraki sayfayı ekliyor.
 *
 * `role` YOK (status/alert): sonuçtaki tek `status` başlık cümlesi; yükleme ve
 * liste ikinci bir duyuru yaptırmasın. Hata metni `role="alert"`: kullanıcının
 * listeyi göremediğini bilmesi gerekiyor.
 * ============================================================================
 */
export function SavedChanges({
  runId,
  load,
}: {
  runId: string
  load: (runId: string, offset: number) => Promise<ActionResult<ImportRunChangesPage>>
}) {
  const [items, setItems] = useState<ImportRunChangedProduct[]>([])
  const [total, setTotal] = useState<number | null>(null)
  const [next, setNext] = useState<number | null>(0)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  async function more() {
    if (busy || next === null) return
    setBusy(true)
    setError(null)
    const result = await load(runId, next)
    setBusy(false)
    if (!result.ok) {
      setError(errorText(result.error))
      return
    }
    setItems((prev) => [...prev, ...result.value.products])
    setTotal(result.value.total)
    setNext(result.value.nextOffset)
  }

  return (
    <details
      className="rounded-card border border-line bg-surface p-4 text-sm"
      onToggle={(e) => {
        if (e.currentTarget.open && total === null) void more()
      }}
    >
      <summary className="cursor-pointer py-1 text-base font-medium">
        Kaydedilen değişiklikler{total !== null ? ` (${formatCount(total)} ürün)` : ''}
      </summary>
      <div className="mt-3 space-y-3" aria-busy={busy}>
        <p className="text-ink-2">
          Bu aktarımda stok defterine ve ürün geçmişine yazılan değişiklikler. Yazılamayan ve atlanan satırlar burada
          yok; onlar yukarıdaki sayılarda ve kontrol listesinde.
        </p>
        {error ? (
          <p role="alert" className="text-kritik">
            {error}
          </p>
        ) : null}
        {total === 0 ? <p>Bu aktarımda kaydedilen değişiklik yok.</p> : null}
        {items.length > 0 ? (
          <ul className="divide-y divide-line">
            {items.map((p) => (
              <ChangedProduct key={p.productId} product={p} />
            ))}
          </ul>
        ) : null}
        {busy ? <p className="text-ink-2">Yükleniyor…</p> : null}
        {next !== null && total !== null && !busy ? (
          <button
            type="button"
            onClick={() => void more()}
            className="inline-flex h-12 items-center rounded-control border border-line-control bg-surface px-4 font-medium hover:bg-surface-2"
          >
            Sonraki {formatCount(Math.min(100, total - items.length))} ürünü göster
          </button>
        ) : null}
        {total !== null && total > 0 ? (
          <p className="text-ink-2">
            {formatCount(items.length)} / {formatCount(total)} ürün gösteriliyor.
          </p>
        ) : null}
      </div>
    </details>
  )
}

function ChangedProduct({ product }: { product: ImportRunChangedProduct }) {
  return (
    <li className="space-y-1 py-3 [overflow-wrap:anywhere]">
      <p>
        <span className="font-semibold">{product.name}</span> <span className="text-ink-2 tabular">{product.sku}</span>
        {product.created ? (
          <span className="ml-2 rounded-control bg-surface-2 px-2 py-0.5 text-xs font-semibold text-ink">Yeni ürün</span>
        ) : null}
      </p>
      <ul className="space-y-1 pl-3">
        {product.stock.map((s, i) => (
          // Aynı ürünün iki satırı aynı depoya yazabiliyor; anahtar sıradan.
          // biome-ignore lint/suspicious/noArrayIndexKey: liste yalnız ekleniyor, yeniden sıralanmıyor
          <StockLine key={i} change={s} />
        ))}
        {product.fields.map((f) => (
          <li key={f.id}>
            <Change item={f} />
          </li>
        ))}
        {(product.prices ?? []).map((p) => (
          <li key={p.field}>
            <span className="font-medium">{PRODUCT_PRICE_FIELD_LABELS[p.field]} fiyatı:</span>{' '}
            <span className="text-ink-2">{p.oldPrice === null ? '—' : formatMoney(Number(p.oldPrice))}</span>
            <span aria-hidden> → </span>
            <span className="sr-only"> yerine </span>
            <span>{p.newPrice === null ? '—' : formatMoney(Number(p.newPrice))}</span>
          </li>
        ))}
      </ul>
    </li>
  )
}

/**
 * Önceki → yeni yalnız sunucu güvenilir bulduysa (envanter, satır ve hareket
 * tutarlı); aksi halde yalnız defterdeki fark. Mal Kabul'de defter önceki
 * bakiyeyi saklamıyor, bugünkü stoktan geri hesaplanmıyor (T304).
 */
function StockLine({ change }: { change: ImportRunStockChange }) {
  const negative = change.delta.startsWith('-')
  const amount = quantityText(negative ? change.delta.slice(1) : change.delta)
  const depot = change.depotName ? ` · Depo: ${change.depotName}` : ''
  return (
    <li>
      <span className="font-medium">Stok:</span>{' '}
      {change.before !== undefined && change.after !== undefined ? (
        <>
          <span className="text-ink-2">{quantityText(change.before)}</span>
          <span aria-hidden> → </span>
          <span className="sr-only"> yerine </span>
          <span>{quantityText(change.after)}</span> <span className="text-ink-2">({negative ? '−' : '+'}{amount})</span>
        </>
      ) : (
        <span>
          {negative ? '−' : '+'}
          {amount}
        </span>
      )}
      {depot}
      {change.rowNumber !== undefined ? <span className="text-ink-2"> · {formatCount(change.rowNumber)}. satır</span> : null}
      {change.rowStatus !== undefined && change.rowStatus !== 'DONE' ? (
        <span className="font-semibold text-kritik">
          {' '}
          · Satır sonucu: {IMPORT_ROW_STATUSES[change.rowStatus].tr}; stok hareketi kayıtlı, satırı kontrol edin.
        </span>
      ) : null}
    </li>
  )
}
