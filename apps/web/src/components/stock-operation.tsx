'use client'

import {
  type MovementDirection,
  type MovementReason,
  PRICE_OVERRIDE_REASON_VALUES,
  type Unit,
  formatQty,
  priceOverrideReasonLabel,
  reasonLabel,
  reasonPriceBasis,
} from '@stok/shared'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { type FormEvent, useEffect, useState, useTransition } from 'react'
import { formatMoney } from '@/lib/format'
import { formatThousandths, thousandthsOf, toThousandths } from '@/lib/qty-input'
import { type CountOrigin, UNASSIGNED_DEPOT, countNoteMax, quickReasons } from '@/lib/stock-operation'
import { type StockChange, recordStockCount, recordStockMovement } from '@/server/stock-operation'

/**
 * ============================================================================
 * T262 — STOK İŞLEMİ: GİRİŞ / ÇIKIŞ / SAYIM
 *
 * Ürün sayfasının "Stok" sekmesi; Aşama 2'de stok listesindeki pencere aynı
 * bileşeni kullanacak. Bu yüzden veri yalnız prop'tan geliyor ve kayıttan sonra
 * yalnız `router.refresh()` çağrılıyor: sayfa (ya da liste) yerinde yenileniyor,
 * özet kartları ve depo miktarları sunucudan yeniden okunuyor.
 *
 * KURALLAR SUNUCUDA. Buradaki her hesap yalnız gösterim: "35 → 40" önizlemesi
 * binde birlik tamsayıyla (INV-8), depo/sebep seçimi kullanıcıyı geçersiz
 * seçimden önce durduruyor ama kapının yerini tutmuyor (DAT-23, A1, INV-3).
 *
 *   - Varsayılan sebep YOK (T243, PRD-24): hazır seçili bir sebep, çıkışı
 *     giriş olarak kaydettirebiliyordu.
 *   - "Atanmamış Stok" yalnız çıkışta (A1, T236).
 *   - Fiyat isteğe bağlı ve kapalı başlıyor; yalnız fiyat taşıyan sebeplerde
 *     açılabiliyor. Kapalıyken hiç gönderilmiyor: hareket fiyatsız (NULL)
 *     yazılıyor, 0 değil.
 *   - Sayım yalnız `canCount` (yönetici) ile görünüyor; kapı da `count:approve`
 *     istiyor.
 *
 * İDEMPOTENCY ANAHTARI SUNUCUDA ÜRETİLİP prop olarak geliyor. Başarılı kayıttan
 * sonra yenileme yeni anahtarı getirene kadar "Kaydet" kapalı: aynı anahtarla
 * gönderilen ikinci, gerçekten yeni bir hareket kapıda sessizce yutulurdu.
 * ============================================================================
 */

type Mode = 'IN' | 'OUT' | 'COUNT'

export interface StockOperationDepot {
  id: string
  name: string
  qty: number
}

export interface StockOperationProps {
  productId: string
  unit: Unit
  /** Ürünün toplam stoğu. */
  totalQty: number
  /** İşletmenin depoları, ürünün oradaki miktarıyla; deposuz işletmede `null`. */
  depots: StockOperationDepot[] | null
  /** Deposu bilinmeyen eski stok (depolu işletmede). */
  unassigned: number
  canCount: boolean
  /** Sayım kapalıysa nedeni (atanmamış stok, PRD-20); varsa sayım formu yerine gösteriliyor. */
  countBlockedText: string | null
  /** Liste fiyatları; `price:read` yoksa tanımsız (INV-10) ve ipucu gösterilmiyor. */
  purchasePrice?: number | null
  salePrice?: number | null
  idempotencyKey: string
  origin: CountOrigin
  /** Başarılı kayıttan sonra (yenileme başlatıldıktan sonra); stok listesindeki pencere bununla kapanıyor. */
  onSaved?: (change: StockChange) => void
  /** Kayıt sürüyor mu; pencere bu sürede kapanmıyor (kapanıp yeniden açılırsa yeni anahtarla ikinci kayıt riski). */
  onBusyChange?: (busy: boolean) => void
}

const INPUT =
  'mt-1 block h-13 w-full rounded-control border border-line-control bg-surface px-3 text-base'
const LABEL = 'text-[13px] font-semibold'
/**
 * Seçim düğmesi görünümündeki radyonun kendisi: saydam ve etiketin tamamını
 * kaplıyor. `sr-only` (1 px) olsaydı dokunma ve otomasyon tıklaması etikete
 * değil hiçbir yere düşmezdi; klavye ve ekran okuyucu yine radyoyu görüyor.
 */
const HIDDEN_RADIO = 'absolute inset-0 m-0 cursor-pointer opacity-0'

export function StockOperation(props: StockOperationProps) {
  const { productId, unit, totalQty, depots, unassigned, canCount, idempotencyKey, origin } = props
  const router = useRouter()
  const [mode, setMode] = useState<Mode>('IN')
  const [reason, setReason] = useState<MovementReason | ''>('')
  const [qty, setQty] = useState('')
  const [depot, setDepot] = useState(depots?.length === 1 ? depots[0]!.id : '')
  const [priceOpen, setPriceOpen] = useState(false)
  const [price, setPrice] = useState('')
  const [override, setOverride] = useState('')
  const [note, setNote] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [saved, setSaved] = useState<StockChange | null>(null)
  const [usedKey, setUsedKey] = useState<string | null>(null)
  const [pending, startTransition] = useTransition()
  const { onBusyChange } = props
  useEffect(() => onBusyChange?.(pending), [pending, onBusyChange])

  const isCount = mode === 'COUNT'
  const reasons = isCount ? [] : quickReasons(mode)
  const basis = reason === '' ? null : reasonPriceBasis(reason)
  const listPrice = basis === 'SALE' ? props.salePrice : basis === 'PURCHASE' ? props.purchasePrice : undefined
  const noteMax = isCount ? countNoteMax(origin) : 500

  // Seçilen kovanın miktarı: depo, Atanmamış Stok ya da (deposuz) toplam.
  const bucket =
    depots === null
      ? totalQty
      : depot === UNASSIGNED_DEPOT
        ? unassigned
        : (depots.find((d) => d.id === depot)?.qty ?? null)
  const amount = toThousandths(qty)
  const preview = buildPreview(mode, bucket, totalQty, amount, depots !== null, unit)

  const depotMissing = depots !== null && depots.length > 0 && depot === ''
  const blocked = isCount && props.countBlockedText !== null
  const canSubmit =
    !pending &&
    usedKey !== idempotencyKey &&
    !blocked &&
    !depotMissing &&
    amount !== null &&
    (isCount ? preview?.diff !== 0n : amount > 0n && reason !== '')

  function switchMode(next: Mode) {
    setMode(next)
    // Sebep yönle birlikte sıfırlanıyor: girişte seçilen "Satın alma" çıkışa taşınmasın.
    setReason('')
    setPriceOpen(false)
    setPrice('')
    setOverride('')
    setError(null)
    setSaved(null)
    if (depot === UNASSIGNED_DEPOT) setDepot('')
  }

  function pickReason(next: MovementReason) {
    setReason(next)
    // Fiyat taşımayan sebepte (fire, kullanım) fiyat alanı kapanıyor ve gönderilmiyor.
    if (reasonPriceBasis(next) === null) {
      setPriceOpen(false)
      setPrice('')
      setOverride('')
    }
  }

  function onSubmit(e: FormEvent) {
    e.preventDefault()
    if (!canSubmit) return
    setError(null)
    setSaved(null)
    const key = idempotencyKey
    startTransition(async () => {
      let result: Awaited<ReturnType<typeof recordStockMovement>>
      try {
        result = isCount
          ? await recordStockCount({
              productId,
              depotId: depot,
              expectedQty: bucket ?? 0,
              targetQty: qty,
              note,
              origin,
              idempotencyKey: key,
            })
          : await recordStockMovement({
              productId,
              direction: mode as MovementDirection,
              reason,
              qty,
              depot,
              ...(priceOpen && basis !== null ? { unitPrice: price, priceOverrideReason: override } : {}),
              note,
              idempotencyKey: key,
            })
      } catch {
        result = { ok: false, error: 'Sunucuya ulaşılamadı. İşlem kaydedilmedi.', retryable: true }
      }
      if (!result.ok) {
        setError(result.error)
        return
      }
      setUsedKey(key)
      setSaved(result.value)
      setQty('')
      setReason('')
      setPriceOpen(false)
      setPrice('')
      setOverride('')
      setNote('')
      router.refresh()
      props.onSaved?.(result.value)
    })
  }

  return (
    <form onSubmit={onSubmit} aria-label="Stok işlemi" className="space-y-4">
      <fieldset>
        <legend className="sr-only">İşlem türü</legend>
        <div className="inline-flex rounded-control border border-line-control p-1">
          {(['IN', 'OUT', ...(canCount ? ['COUNT' as const] : [])] as Mode[]).map((m) => (
            <label
              key={m}
              className={`relative flex h-11 cursor-pointer items-center gap-1 rounded-chip px-4 text-sm font-semibold has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-accent ${
                mode === m ? 'bg-accent text-accent-ink' : 'text-ink-2 hover:bg-surface-2'
              }`}
            >
              <input
                type="radio"
                name="islem"
                value={m}
                checked={mode === m}
                onChange={() => switchMode(m)}
                className={HIDDEN_RADIO}
              />
              <span aria-hidden>{m === 'IN' ? '↑' : m === 'OUT' ? '↓' : '≡'}</span>
              {m === 'IN' ? 'Giriş' : m === 'OUT' ? 'Çıkış' : 'Sayım'}
            </label>
          ))}
        </div>
      </fieldset>

      {blocked ? (
        <p className="text-sm text-ink-2">{props.countBlockedText}</p>
      ) : (
        <>
          {isCount ? null : (
            <fieldset>
              <legend className={LABEL}>Sebep</legend>
              <div className="mt-2 flex flex-wrap gap-2">
                {reasons.map((r) => (
                  <label
                    key={r}
                    className={`relative flex min-h-11 cursor-pointer items-center gap-2 rounded-control border px-3 text-sm has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-accent ${
                      reason === r ? 'border-accent bg-accent-soft font-semibold text-accent-soft-ink' : 'border-line-control hover:bg-surface-2'
                    }`}
                  >
                    <input
                      type="radio"
                      name="sebep"
                      value={r}
                      checked={reason === r}
                      onChange={() => pickReason(r)}
                      className={HIDDEN_RADIO}
                    />
                    {reasonLabel(r)}
                  </label>
                ))}
              </div>
            </fieldset>
          )}

          {depots !== null && depots.length > 0 ? (
            <label className="block">
              <span className={LABEL}>Depo</span>
              <select
                name="depo"
                value={depot}
                onChange={(e) => setDepot(e.target.value)}
                className={INPUT}
              >
                {depots.length > 1 ? (
                  <option value="" disabled>
                    Depo seçin
                  </option>
                ) : null}
                {depots.map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.name} — {formatQty(d.qty, unit)}
                  </option>
                ))}
                {/* A1: yalnız çıkışta ve yalnız artı atanmamış stok varken. */}
                {mode === 'OUT' && unassigned > 0 ? (
                  <option value={UNASSIGNED_DEPOT}>Atanmamış Stok (yalnız çıkış) — {formatQty(unassigned, unit)}</option>
                ) : null}
              </select>
            </label>
          ) : null}

          <label className="block">
            <span className={LABEL}>{isCount ? 'Sayılan miktar' : 'Miktar'}</span>
            <input
              name="miktar"
              inputMode="decimal"
              autoComplete="off"
              value={qty}
              onChange={(e) => setQty(e.target.value)}
              className={`tabular ${INPUT}`}
            />
          </label>

          <p role="status" aria-live="polite" className="min-h-6 text-sm">
            {preview?.text ??
              (qty.trim() !== '' && amount === null
                ? 'Miktar sıfır ya da pozitif bir sayı olmalı (en fazla 3 ondalık).'
                : null)}
          </p>

          {!isCount && basis !== null ? (
            priceOpen ? (
              <fieldset className="space-y-3 rounded-control border border-line p-3">
                <legend className="px-1 text-[13px] font-semibold">Fiyat (isteğe bağlı)</legend>
                {listPrice != null ? (
                  <p className="text-sm text-ink-2">
                    Liste {basis === 'SALE' ? 'satış' : 'alış'} fiyatı:{' '}
                    <span className="tabular font-semibold text-ink">{formatMoney(listPrice)} ₺</span>
                  </p>
                ) : null}
                <label className="block">
                  <span className={LABEL}>Birim fiyat (₺)</span>
                  <input
                    name="fiyat"
                    inputMode="decimal"
                    autoComplete="off"
                    value={price}
                    onChange={(e) => setPrice(e.target.value)}
                    className={`tabular ${INPUT}`}
                  />
                  <span className="mt-1 block text-[13px] text-ink-3">
                    Yalnız bu harekete yazılır; ürünün fiyatını değiştirmez. Boş bırakırsanız fiyatsız kaydedilir.
                  </span>
                </label>
                <label className="block">
                  <span className={LABEL}>Sapma sebebi</span>
                  <select name="sapma" value={override} onChange={(e) => setOverride(e.target.value)} className={INPUT}>
                    <option value="">— Sapma yok —</option>
                    {PRICE_OVERRIDE_REASON_VALUES.map((r) => (
                      <option key={r} value={r}>
                        {priceOverrideReasonLabel(r)}
                      </option>
                    ))}
                  </select>
                  <span className="mt-1 block text-[13px] text-ink-3">Liste fiyatından farklı yazdıysanız zorunlu.</span>
                </label>
                <button
                  type="button"
                  onClick={() => {
                    setPriceOpen(false)
                    setPrice('')
                    setOverride('')
                  }}
                  className="text-sm underline"
                >
                  Fiyatı kaldır
                </button>
              </fieldset>
            ) : (
              <button type="button" onClick={() => setPriceOpen(true)} className="text-sm font-medium underline">
                + Fiyat ekle (isteğe bağlı)
              </button>
            )
          ) : null}

          <label className="block">
            <span className={LABEL}>Not (isteğe bağlı)</span>
            <input
              name="not"
              maxLength={noteMax}
              autoComplete="off"
              value={note}
              onChange={(e) => setNote(e.target.value)}
              className={INPUT}
            />
          </label>

          {error ? (
            <p role="alert" className="rounded-control border border-kritik bg-kritik-bg p-3 text-sm text-kritik">
              {error}
            </p>
          ) : null}
          {saved ? (
            <p role="status" className="rounded-control border border-ok bg-ok-soft p-3 text-sm text-ok-soft-ink">
              ✓ Kaydedildi. Stok{' '}
              <span className="tabular font-semibold">
                {formatQty(saved.previousQty, unit)} → {formatQty(saved.newQty, unit)}
              </span>
            </p>
          ) : null}

          <div className="flex flex-wrap items-center gap-4">
            <button
              type="submit"
              disabled={!canSubmit}
              className="h-13 rounded-control bg-accent px-6 text-base font-semibold text-accent-ink hover:brightness-110 disabled:opacity-60"
            >
              {pending ? 'Kaydediliyor…' : mode === 'IN' ? 'Girişi kaydet' : mode === 'OUT' ? 'Çıkışı kaydet' : 'Düzeltmeyi uygula'}
            </button>
            {isCount ? null : (
              <Link href={`/hareket?urunId=${productId}`} className="text-sm text-ink-2 underline">
                Detaylı hareket ekranı (devir, fiyat tarihi)
              </Link>
            )}
          </div>
        </>
      )}
    </form>
  )
}

/** Önizleme metni ve sayımdaki fark; kova ya da miktar belli değilse `null`. */
function buildPreview(
  mode: Mode,
  bucket: number | null,
  total: number,
  amount: bigint | null,
  hasDepots: boolean,
  unit: Unit,
): { text: string; diff: bigint } | null {
  if (bucket === null || amount === null) return null
  const current = thousandthsOf(bucket)
  const diff = mode === 'COUNT' ? amount - current : mode === 'IN' ? amount : -amount
  if (mode === 'COUNT' && diff === 0n) return { text: 'Fark yok; kaydedilecek hareket yok.', diff }
  if (mode !== 'COUNT' && amount === 0n) return null
  const show = (v: bigint) => formatThousandths(v, unit)
  const change = `${show(current)} → ${show(current + diff)}`
  // Depolu işletmede seçilen kova ile toplam ayrı: "depoda 10 → 15" tek başına
  // ürünün toplamını söylemiyor.
  const totalPart = hasDepots ? ` · Toplam: ${show(thousandthsOf(total))} → ${show(thousandthsOf(total) + diff)}` : ''
  if (mode !== 'COUNT') return { text: `${change}${totalPart}`, diff }
  return { text: `${change}, fark ${diff > 0n ? '+' : '−'}${show(diff > 0n ? diff : -diff)}${totalPart}`, diff }
}
