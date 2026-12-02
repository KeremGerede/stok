'use client'

import { useRouter } from 'next/navigation'
import { type KeyboardEvent, useEffect, useRef, useState, useTransition } from 'react'
import { updatePriceAction } from './actions'

/**
 * ============================================================================
 * T260 — STOK LİSTESİNDE FİYAT HÜCRESİ
 *
 * Varsayılan hâl düz metin: elli satırda yüz açık giriş kutusu tabloyu
 * okunmaz yapardı. Fiyata, kalem simgesine ya da eksik fiyat simgesine
 * tıklanınca hücre küçük bir forma dönüyor: Kaydet, İptal ve (fiyat varsa)
 * "Fiyatı kaldır". Kaldırma ikinci bir onay adımından geçiyor.
 *
 * Kayıttan sonra sayfa YERİNDE yenileniyor (`router.refresh`): adres
 * değişmediği için arama, süzgeç ve sayfa numarası olduğu gibi kalıyor;
 * yönlendirme kurulsaydı her birinin geri taşınması gerekirdi. Hata hücrenin
 * altında, yazılan değer silinmeden gösteriliyor.
 *
 * Bileşen yalnız fiyat yetkilisinin tablosunda çiziliyor (`showPrices`);
 * yetki yine de sunucuda (`product:update`) sınanıyor.
 * ============================================================================
 */

type Mode = 'view' | 'edit' | 'confirm'

export function PriceCell({
  productId,
  field,
  label,
  display,
  inputValue,
}: {
  productId: string
  field: 'PURCHASE' | 'SALE'
  /** "Alış fiyatı" / "Satış fiyatı" */
  label: string
  /** Gösterim: "1.234,50 ₺"; fiyat tanımsızsa null. */
  display: string | null
  /** Giriş kutusunun ön değeri: "1234,50" (formatMoneyInput); tanımsızsa boş. */
  inputValue: string
}) {
  const router = useRouter()
  const [mode, setMode] = useState<Mode>('view')
  const [draft, setDraft] = useState(inputValue)
  const [error, setError] = useState<string | null>(null)
  const [pending, startTransition] = useTransition()
  const inputRef = useRef<HTMLInputElement>(null)
  const cancelRemoveRef = useRef<HTMLButtonElement>(null)
  const openerRef = useRef<HTMLButtonElement>(null)

  useEffect(() => {
    if (mode === 'edit') inputRef.current?.select()
    if (mode === 'confirm') cancelRemoveRef.current?.focus()
  }, [mode])

  function open() {
    setDraft(inputValue)
    setError(null)
    setMode('edit')
  }

  function close() {
    setError(null)
    setMode('view')
    // Odak açan düğmeye dönüyor; klavye kullanıcısı tablodaki yerini kaybetmesin.
    requestAnimationFrame(() => openerRef.current?.focus())
  }

  function submit(payload: { price: string } | { remove: true }) {
    setError(null)
    startTransition(async () => {
      let result: Awaited<ReturnType<typeof updatePriceAction>>
      try {
        result = await updatePriceAction({ productId, field, ...payload })
      } catch {
        result = { ok: false, error: 'Sunucuya ulaşılamadı. Fiyat kaydedilmedi.', retryable: true }
      }
      if (!result.ok) {
        setError(result.error)
        if ('remove' in payload) setMode('edit')
        return
      }
      setMode('view')
      router.refresh()
    })
  }

  function onKeyDown(e: KeyboardEvent<HTMLElement>) {
    if (e.key === 'Escape' && !pending) {
      e.preventDefault()
      close()
    }
  }

  if (mode === 'view') {
    return (
      <button
        ref={openerRef}
        type="button"
        onClick={open}
        aria-label={display === null ? `${label} girin` : `${label}: ${display}, düzenle`}
        title={display === null ? `${label} girin` : `${label}nı düzenle`}
        className="tabular inline-flex items-center gap-1 rounded px-1 py-0.5 whitespace-nowrap hover:bg-surface-2"
      >
        {display === null ? (
          <>
            —
            <span className="text-warn">
              <svg aria-hidden width={13} height={13} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2.5} strokeLinecap="round" strokeLinejoin="round">
                <path d="M12 9v5M12 18h.01" />
                <path d="M10.3 3.9 1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0" />
              </svg>
            </span>
          </>
        ) : (
          <>
            {display}
            <svg aria-hidden width={12} height={12} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" className="text-ink-3">
              <path d="M12 20h9" />
              <path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4Z" />
            </svg>
          </>
        )}
      </button>
    )
  }

  if (mode === 'confirm') {
    return (
      // biome-ignore lint/a11y/noStaticElementInteractions: Escape ile vazgeçme
      <div onKeyDown={onKeyDown} className="ml-auto w-56 space-y-2 text-left whitespace-normal">
        <p role="alert" className="text-[13px] text-ink">
          {label} kaldırılsın mı? Ürün fiyatsız görünür; geçmişe kaydedilir.
        </p>
        <div className="flex justify-end gap-2">
          <button
            ref={cancelRemoveRef}
            type="button"
            disabled={pending}
            onClick={() => setMode('edit')}
            className="h-9 rounded-control border border-line-control bg-surface px-3 text-[13px] font-medium hover:bg-surface-2 disabled:opacity-60"
          >
            Vazgeç
          </button>
          <button
            type="button"
            disabled={pending}
            onClick={() => submit({ remove: true })}
            className="h-9 rounded-control bg-kritik px-3 text-[13px] font-medium text-white hover:brightness-110 disabled:opacity-60"
          >
            {pending ? 'Kaldırılıyor…' : 'Evet, kaldır'}
          </button>
        </div>
      </div>
    )
  }

  const empty = draft.trim() === ''
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault()
        if (!empty) submit({ price: draft })
      }}
      onKeyDown={onKeyDown}
      className="ml-auto w-56 space-y-2 text-left whitespace-normal"
    >
      <input
        ref={inputRef}
        inputMode="decimal"
        autoComplete="off"
        aria-label={`${label} (₺)`}
        value={draft}
        disabled={pending}
        onChange={(e) => setDraft(e.target.value)}
        className="tabular block h-10 w-full rounded-control border border-line-control bg-surface px-2.5 text-right text-base"
      />
      {error ? (
        <p role="alert" className="text-[13px] text-kritik">
          {error}
        </p>
      ) : null}
      <div className="flex flex-wrap justify-end gap-2">
        {display !== null ? (
          <button
            type="button"
            disabled={pending}
            onClick={() => setMode('confirm')}
            className="mr-auto h-9 px-1 text-[13px] text-kritik underline disabled:opacity-60"
          >
            Fiyatı kaldır
          </button>
        ) : null}
        <button
          type="button"
          disabled={pending}
          onClick={close}
          className="h-9 rounded-control border border-line-control bg-surface px-3 text-[13px] font-medium hover:bg-surface-2 disabled:opacity-60"
        >
          İptal
        </button>
        <button
          type="submit"
          disabled={empty || pending}
          className="h-9 rounded-control bg-accent px-3 text-[13px] font-medium text-accent-ink hover:brightness-110 disabled:opacity-60"
        >
          {pending ? 'Kaydediliyor…' : 'Kaydet'}
        </button>
      </div>
    </form>
  )
}
