'use client'

import { type Unit, formatQty } from '@stok/shared'
import { type KeyboardEvent, useCallback, useEffect, useRef, useState, useTransition } from 'react'
import { createPortal } from 'react-dom'
import { StockOperation } from '@/components/stock-operation'
import { type StockChange, type StockOperationData, loadStockOperation } from '@/server/stock-operation'

/**
 * ============================================================================
 * T262 AŞAMA 2 — STOK LİSTESİNDEN HIZLI STOK İŞLEMİ
 *
 * Stok miktarına ya da yanındaki simgeye tıklanınca pencere açılıyor; içerik
 * ürün sayfasının Stok sekmesindeki `StockOperation`'ın aynısı (aynı eylemler,
 * aynı kurallar; INV-3). Depo miktarları ve idempotency anahtarı pencere
 * AÇILINCA yükleniyor (`loadStockOperation`): satır başına önceden sorgulamak
 * listeyi her açılışta yavaşlatırdı.
 *
 * Başarılı kayıtta pencere kapanıyor ve liste yerinde yenileniyor
 * (`router.refresh`, bileşenin içinde): adres değişmediği için arama, süzgeç
 * ve sayfa korunuyor. Hata pencerenin içinde, yazılanlar silinmeden.
 *
 * Katman `PriceConfirmDialog` ile aynı düzende (`<dialog>` değil; Safari'de
 * `Escape` ve `::backdrop` farkları): masaüstünde ortada, mobilde alttan açılan
 * tam genişlik panel; Escape ve arka plan tıklaması kapatıyor, Tab pencere
 * içinde dönüyor, kapanınca odak açan düğmeye dönüyor.
 * ============================================================================
 */

export function StockQuickCell({
  productId,
  productName,
  qty,
  unit,
  critical,
}: {
  productId: string
  productName: string
  qty: number
  unit: Unit
  critical: boolean
}) {
  const [open, setOpen] = useState(false)
  const [announce, setAnnounce] = useState('')
  const openerRef = useRef<HTMLButtonElement>(null)

  function close(change?: StockChange) {
    setOpen(false)
    if (change) {
      setAnnounce(`${productName}: stok ${formatQty(change.previousQty, unit)} → ${formatQty(change.newQty, unit)}`)
    }
    requestAnimationFrame(() => openerRef.current?.focus())
  }

  return (
    <>
      <button
        ref={openerRef}
        type="button"
        onClick={() => {
          setAnnounce('')
          setOpen(true)
        }}
        aria-label={`Stok işlemi: ${productName}, mevcut ${formatQty(qty, unit)}`}
        title="Stok girişi, çıkışı ya da sayım"
        className={`tabular inline-flex items-center gap-1.5 rounded px-1 py-0.5 font-semibold whitespace-nowrap hover:bg-surface-2 ${
          critical ? 'text-crit' : ''
        }`}
      >
        {formatQty(qty, unit)}
        <svg
          aria-hidden
          width={13}
          height={13}
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth={2}
          strokeLinecap="round"
          strokeLinejoin="round"
          className="text-ink-3"
        >
          <path d="M7 4v16M3 8l4-4 4 4M17 20V4M21 16l-4 4-4-4" />
        </svg>
      </button>
      <span role="status" className="sr-only">
        {announce}
      </span>
      {/* Pencere tablonun DIŞINA (body) basılıyor: hücrenin içinde kalsaydı
          sağa yaslama, kalın yazı ve kritik kırmızısı pencereye miras kalıyordu
          (ekran görüntüsünde yakalandı). */}
      {open ? createPortal(<StockQuickDialog productId={productId} productName={productName} onClose={close} />, document.body) : null}
    </>
  )
}

const FOCUSABLE = 'button:not([disabled]), input:not([disabled]), select:not([disabled]), a[href]'

function StockQuickDialog({
  productId,
  productName,
  onClose,
}: {
  productId: string
  productName: string
  onClose: (change?: StockChange) => void
}) {
  const panelRef = useRef<HTMLDivElement>(null)
  const [data, setData] = useState<StockOperationData | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [loading, startLoading] = useTransition()

  // KAYIT SÜRERKEN PENCERE KAPANMIYOR (Escape, arka plan, ×). Kapanabilseydi
  // sunucu kaydı yine yazardı; kullanıcı onayı görmeden pencereyi yeniden
  // açınca yeni bir anahtar (ve belki eski miktar) gelir, aynı hareketi
  // yeniden girdiğinde kapı ikinciyi yutmazdı: mükerrer giriş/çıkış. Kayıt
  // bitince başarıda pencere kendisi kapanıyor, hatada açık kalıyor. Cevap
  // gelmediyse (sonuç belirsiz, T263) de kapanmıyor; "Vazgeç" kilidi açıyor.
  const [busy, setBusy] = useState(false)
  const busyRef = useRef(false)
  const onBusyChange = useCallback((value: boolean) => {
    busyRef.current = value
    setBusy(value)
  }, [])
  const onCloseRef = useRef(onClose)
  onCloseRef.current = onClose
  const requestClose = useCallback(() => {
    if (!busyRef.current) onCloseRef.current()
  }, [])

  // Escape belge düzeyinde dinleniyor: kayıt sırasında "Kaydet" düğmesi
  // kapanınca odak gövdeye düşüyor ve pencere düzeyindeki dinleyici tuşu
  // hiç görmüyordu (E2E'de yakalandı).
  useEffect(() => {
    const onEscape = (e: globalThis.KeyboardEvent) => {
      if (e.key !== 'Escape') return
      e.preventDefault()
      requestClose()
    }
    document.addEventListener('keydown', onEscape)
    return () => document.removeEventListener('keydown', onEscape)
  }, [requestClose])

  useEffect(() => {
    const overflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    panelRef.current?.focus()
    startLoading(async () => {
      try {
        const result = await loadStockOperation(productId)
        if (result.ok) setData(result.value)
        else setError(result.error)
      } catch {
        setError('Sunucuya ulaşılamadı. Pencereyi kapatıp yeniden deneyin.')
      }
    })
    return () => {
      document.body.style.overflow = overflow
    }
  }, [productId])

  // Veri gelince odak işlem türü seçimine (seçili radyo) geçiyor.
  useEffect(() => {
    if (data) panelRef.current?.querySelector<HTMLElement>('input[name="islem"]:checked')?.focus()
  }, [data])

  function onKeyDown(e: KeyboardEvent<HTMLDivElement>) {
    if (e.key !== 'Tab') return
    const focusable = Array.from(panelRef.current?.querySelectorAll<HTMLElement>(FOCUSABLE) ?? []).filter(
      (el) => el.offsetParent !== null || el === document.activeElement,
    )
    if (focusable.length === 0) return
    const first = focusable[0]!
    const last = focusable[focusable.length - 1]!
    if (e.shiftKey && (document.activeElement === first || document.activeElement === panelRef.current)) {
      e.preventDefault()
      last.focus()
    } else if (!e.shiftKey && document.activeElement === last) {
      e.preventDefault()
      first.focus()
    }
  }

  return (
    // Arka plana tıklama kapatıyor; klavye kullanıcısı `Escape` ile kapatıyor.
    // biome-ignore lint/a11y/noStaticElementInteractions: arka plan katmanı
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-ink/40 sm:items-center sm:p-4"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) requestClose()
      }}
    >
      <div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="stok-islem-baslik"
        tabIndex={-1}
        onKeyDown={onKeyDown}
        className="max-h-[90vh] w-full overflow-y-auto rounded-t-card border border-line bg-surface p-5 shadow-card outline-none sm:max-w-lg sm:rounded-card"
      >
        <div className="mb-4 flex items-start justify-between gap-3">
          <div>
            <h2 id="stok-islem-baslik" className="text-lg font-semibold">
              {productName}
            </h2>
            {data ? (
              <p className="text-sm text-ink-2">
                <span className="tabular">{data.sku}</span> · Mevcut stok:{' '}
                <span className="tabular font-semibold text-ink">{formatQty(data.totalQty, data.unit)}</span>
              </p>
            ) : null}
          </div>
          <button
            type="button"
            onClick={requestClose}
            disabled={busy}
            aria-label="Pencereyi kapat"
            className="flex size-11 shrink-0 items-center justify-center rounded-control text-ink-2 hover:bg-surface-2 disabled:opacity-40"
          >
            <svg aria-hidden width={18} height={18} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round">
              <path d="M6 6l12 12M18 6 6 18" />
            </svg>
          </button>
        </div>

        {error ? (
          <p role="alert" className="rounded-control border border-kritik bg-kritik-bg p-3 text-sm text-kritik">
            {error}
          </p>
        ) : data ? (
          <StockOperation
            productId={data.productId}
            unit={data.unit}
            totalQty={data.totalQty}
            depots={data.depots}
            unassigned={data.unassigned}
            canCount={data.canCount}
            countBlockedText={data.countBlockedText}
            {...('purchasePrice' in data ? { purchasePrice: data.purchasePrice, salePrice: data.salePrice } : {})}
            idempotencyKey={data.idempotencyKey}
            origin="LIST"
            onSaved={(change) => onClose(change)}
            onBusyChange={onBusyChange}
          />
        ) : (
          <p role="status" className="text-sm text-ink-2">
            {loading ? 'Yükleniyor…' : null}
          </p>
        )}
      </div>
    </div>
  )
}
