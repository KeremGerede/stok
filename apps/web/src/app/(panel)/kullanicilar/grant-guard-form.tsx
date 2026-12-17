'use client'

import { authorizedStaffGrants } from '@stok/shared'
import { type FormEvent, type KeyboardEvent, useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'

/**
 * ============================================================================
 * S7 — YETKİLİ ÇALIŞAN ONAYI (K13) VE "GÜNCELLE" DÜĞMESİ
 *
 * Form, yetkili çalışan kutusu false → true olurken ve (K13 eki) çalışan kalan
 * kişide true → false olurken gönderilmeden önce aynı onay penceresini açar.
 * Pencere yalnız kolaylık: asıl kural core'da (`AUTHORIZED_STAFF_UNCONFIRMED`,
 * `AUTHORIZED_STAFF_REVOKE_UNCONFIRMED`); pencereyi atlayan istek de
 * reddedilir. Onay her iki yönde `yetkiliOnay=1` alanıyla gider. Rol
 * değişikliği ve pasifleştirme pencere açmaz.
 *
 * JAVASCRIPT'SİZ TARAYICI (UX-08 açık): pencere çalışmaz; aynı alanı
 * `NoscriptGrantConfirm` gönderir. "Güncelle" sunucu çiziminde AKTİF: pasif
 * çizilseydi JS'siz tarayıcıda form hiç gönderilemezdi. Değişiklik yoksa pasif
 * olması hidrasyondan sonra.
 *
 * `grantedBefore` sunucunun okuduğu değer; pencereyi açıp açmamaya karar verir,
 * yetkiye değil.
 * ============================================================================
 */

type Mode = 'grant' | 'revoke'

const FOCUSABLE = 'button:not([disabled]), input:not([disabled]), a[href]'

function snapshot(form: HTMLFormElement): string {
  return JSON.stringify(
    [...new FormData(form).entries()].filter(([k]) => k !== 'yetkiliOnay').map(([k, v]) => [k, String(v)]),
  )
}

export function GrantGuardForm({
  action,
  className,
  grantedBefore,
  personName,
  submitLabel,
  children,
}: {
  action: (form: FormData) => Promise<void>
  className?: string
  grantedBefore: boolean
  /** Pencerede kimin yetki alacağı; yeni kullanıcı formunda formdaki ad. */
  personName?: string
  /** Verilirse form kendi "değişiklik varsa aktif" düğmesini çizer. */
  submitLabel?: string
  children: React.ReactNode
}) {
  const formRef = useRef<HTMLFormElement>(null)
  const confirmRef = useRef<HTMLInputElement>(null)
  const submitRef = useRef<HTMLButtonElement>(null)
  const baseline = useRef<string | null>(null)
  const [hydrated, setHydrated] = useState(false)
  const [dirty, setDirty] = useState(false)
  const [asking, setAsking] = useState<{ name: string; mode: Mode } | null>(null)

  useEffect(() => {
    if (formRef.current) baseline.current = snapshot(formRef.current)
    setHydrated(true)
  }, [])

  function track() {
    if (formRef.current && baseline.current !== null) setDirty(snapshot(formRef.current) !== baseline.current)
  }

  function onSubmit(e: FormEvent<HTMLFormElement>) {
    const data = new FormData(e.currentTarget)
    const staff = (data.get('rol') ?? 'STAFF') === 'STAFF'
    const checked = data.get('yetkili') === '1'
    const grants = staff && checked && !grantedBefore
    // Kaldırma yalnız kutunun bu formda olduğu satırda (`yetkiliAlan`), core ile aynı koşul.
    const revokes = staff && !checked && grantedBefore && data.get('yetkiliAlan') === '1'
    if ((!grants && !revokes) || confirmRef.current?.value === '1') return
    e.preventDefault()
    const typed = data.get('ad')
    setAsking({
      name: personName ?? (typeof typed === 'string' && typed.trim() ? typed.trim() : 'Bu kullanıcı'),
      mode: grants ? 'grant' : 'revoke',
    })
  }

  function close(confirmed: boolean) {
    setAsking(null)
    if (confirmed && confirmRef.current && formRef.current) {
      confirmRef.current.value = '1'
      // Eylem FormData'yı gönderim olayında, eşzamanlı alıyor; alan hemen
      // boşaltılıyor ki reddedilen ya da sonraki bir gönderim eski onayı taşımasın.
      formRef.current.requestSubmit()
      confirmRef.current.value = ''
      return
    }
    requestAnimationFrame(() => submitRef.current?.focus())
  }

  const idle = hydrated && !dirty
  return (
    <form ref={formRef} action={action} onSubmit={onSubmit} onChange={track} onInput={track}
      // React eylem bitince formu sıfırlıyor; olay "input" üretmediği için durum burada yenileniyor.
      onReset={() => requestAnimationFrame(track)}
      className={className}
    >
      {children}
      <input ref={confirmRef} type="hidden" name="yetkiliOnay" defaultValue="" />
      {submitLabel ? (
        <button
          ref={submitRef}
          type="submit"
          disabled={idle}
          className={`h-11 rounded-control px-4 text-sm font-semibold transition-colors ${
            idle
              ? 'cursor-not-allowed border border-line-control bg-surface text-ink-3 opacity-60'
              : 'bg-accent text-accent-ink shadow-card hover:brightness-110'
          }`}
        >
          {submitLabel}
        </button>
      ) : null}
      {asking !== null ? createPortal(<GrantDialog name={asking.name} mode={asking.mode} onClose={close} />, document.body) : null}
    </form>
  )
}

/**
 * JS'siz tarayıcıdaki onay (UX-08 açık): pencere çalışmadığı için aynı alanı
 * kutu gönderiyor. Yalnız yetki verilebilecek ya da kaldırılabilecek formda ve
 * gönderim düğmesinden önce çizilir; işaretlenmezse core reddeder, sayfa
 * nedenini söyler.
 */
export function NoscriptGrantConfirm({ mode = 'grant' }: { mode?: Mode }) {
  return (
    <noscript>
      <label className="flex items-start gap-2 text-sm">
        <input type="checkbox" name="yetkiliOnay" value="1" className="mt-0.5 h-5 w-5" />
        <span>
          {mode === 'grant'
            ? 'Yetkili çalışan yetkisi veriyorsam: verilecek yetkileri okudum, onaylıyorum.'
            : 'Yetkili çalışan yetkisini kaldırıyorsam: kaybedilecek yetkileri okudum, onaylıyorum.'}
        </span>
      </label>
    </noscript>
  )
}

function GrantDialog({
  name,
  mode,
  onClose,
}: {
  name: string
  mode: Mode
  onClose: (confirmed: boolean) => void
}) {
  const panelRef = useRef<HTMLDivElement>(null)
  const { added, withheld } = authorizedStaffGrants()
  const onCloseRef = useRef(onClose)
  onCloseRef.current = onClose

  useEffect(() => {
    const overflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    panelRef.current?.querySelector<HTMLElement>('[data-vazgec]')?.focus()
    const onEscape = (e: globalThis.KeyboardEvent) => {
      if (e.key !== 'Escape') return
      e.preventDefault()
      onCloseRef.current(false)
    }
    document.addEventListener('keydown', onEscape)
    return () => {
      document.body.style.overflow = overflow
      document.removeEventListener('keydown', onEscape)
    }
  }, [])

  function onKeyDown(e: KeyboardEvent<HTMLDivElement>) {
    if (e.key !== 'Tab') return
    const focusable = Array.from(panelRef.current?.querySelectorAll<HTMLElement>(FOCUSABLE) ?? [])
    if (focusable.length === 0) return
    const first = focusable[0]!
    const last = focusable[focusable.length - 1]!
    if (e.shiftKey && document.activeElement === first) {
      e.preventDefault()
      last.focus()
    } else if (!e.shiftKey && document.activeElement === last) {
      e.preventDefault()
      first.focus()
    }
  }

  return (
    // Arka plana tıklama vazgeçmek demek; klavye kullanıcısı `Escape` ile vazgeçiyor.
    // biome-ignore lint/a11y/noStaticElementInteractions: arka plan katmanı
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-ink/40 sm:items-center sm:p-4"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose(false)
      }}
    >
      <div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="yetkili-onay-baslik"
        tabIndex={-1}
        onKeyDown={onKeyDown}
        className="max-h-[90vh] w-full overflow-y-auto rounded-t-card border border-line bg-surface p-5 text-left text-sm text-ink shadow-card outline-none sm:max-w-lg sm:rounded-card"
      >
        <h2 id="yetkili-onay-baslik" className="mb-3 text-lg font-semibold">
          {mode === 'grant' ? 'Yetkili çalışan yetkisi verilsin mi?' : 'Yetkili çalışan yetkisi kaldırılsın mı?'}
        </h2>
        {mode === 'grant' ? (
          <p className="mb-2">
            <span className="font-semibold">{name}</span> çalışan yetkilerine ek olarak şunları yapabilecek:
          </p>
        ) : (
          <p className="mb-2">
            <span className="font-semibold">{name}</span> için yetkili çalışan yetkisi kaldırılacak. Çalışan
            yetkileri kalır; şu ek yetkiler kaybedilecek:
          </p>
        )}
        <ul className="mb-4 list-inside list-disc space-y-1">
          {added.map((label) => (
            <li key={label}>{label}</li>
          ))}
        </ul>
        {mode === 'grant' ? (
          <>
            <p className="mb-2 text-ink-2">Bunlar yalnız yöneticide kalır, verilmez:</p>
            <ul className="mb-5 list-inside list-disc space-y-1 text-ink-2">
              {withheld.map((label) => (
                <li key={label}>{label}</li>
              ))}
            </ul>
          </>
        ) : (
          <div className="mb-5" />
        )}
        <div className="flex flex-wrap justify-end gap-3">
          <button
            type="button"
            data-vazgec
            onClick={() => onClose(false)}
            className="h-11 rounded-control border border-line-control bg-surface px-4 text-sm font-semibold hover:bg-surface-2"
          >
            Vazgeç
          </button>
          <button
            type="button"
            onClick={() => onClose(true)}
            className="h-11 rounded-control bg-accent px-4 text-sm font-semibold text-accent-ink hover:brightness-110"
          >
            {mode === 'grant' ? 'Onayla ve kaydet' : 'Yetkiyi kaldır'}
          </button>
        </div>
      </div>
    </div>
  )
}
