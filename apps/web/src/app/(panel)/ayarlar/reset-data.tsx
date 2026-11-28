'use client'

import { type KeyboardEvent, useEffect, useRef, useState } from 'react'
import { resetDataAction } from './actions'

/**
 * ============================================================================
 * T257 — TÜM VERİLERİ TEMİZLE (ADR-010)
 *
 * Düğme modal bir onay penceresi açıyor. Pencere silinecek ve korunacak veriyi
 * sayıyor, işlemin GERİ ALINAMAZ olduğunu söylüyor (yedekten yalnız bütün
 * sistem geri gelir) ve silmeden önce raporların indirilmesini öneriyor.
 * "Eminim…" kutucuğu varsayılan BOŞ; işaretlenmeden silme düğmesi pasif. Kutucuk
 * tek başına güvence değil: sunucu da `confirm: true` istiyor.
 *
 * Pencere `PriceConfirmDialog` ile aynı klavye düzeninde: açılınca odak
 * "Vazgeç"te (yanlışlıkla Enter silmesin), Tab pencere içinde dönüyor, Escape
 * kapatıyor; işlem sürerken kapanmıyor.
 * ============================================================================
 */

const DELETED = [
  'Ürünler, barkodlar ve kategoriler',
  'Stok miktarları ve bütün stok hareketleri',
  'Depolar ve raf konumları',
  'Dosya aktarım geçmişi',
  'Fiyat geçmişi',
]
const KEPT = [
  'Kullanıcı hesapları ve işletme bilgileri',
  'Tedarikçiler ve katalogları (ürün eşleşmeleri kaldırılır)',
  'Temizlemenin kaydı: kim, ne zaman, ne kadar sildi',
  'Öteki işletmelerin bütün verileri',
]

export function ResetDataSection() {
  const [open, setOpen] = useState(false)
  return (
    <section
      aria-label="Veri temizleme"
      className="rounded-card border border-kritik bg-surface p-4 shadow-card sm:p-5"
    >
      <h2 className="font-display text-base font-semibold text-kritik">Tüm verileri temizle</h2>
      <p className="mt-1 max-w-[62ch] text-[13.5px] text-ink-2">
        İşletmenizin ürünlerini, stoklarını ve stok hareketlerini kalıcı olarak siler; kullanıcılar ve işletme
        bilgileri kalır. Deneme verisini temizleyip sıfırdan başlamak için. Bu işlem geri alınamaz.
      </p>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="mt-4 h-12 rounded-control border border-kritik bg-surface px-5 text-base font-medium text-kritik hover:bg-kritik-bg"
      >
        Tüm Verileri Temizle
      </button>
      {open ? <ResetDialog onClose={() => setOpen(false)} /> : null}
    </section>
  )
}

function ResetDialog({ onClose }: { onClose: () => void }) {
  const panelRef = useRef<HTMLDivElement>(null)
  const cancelRef = useRef<HTMLButtonElement>(null)
  const [confirmed, setConfirmed] = useState(false)
  const [running, setRunning] = useState(false)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    const opener = document.activeElement as HTMLElement | null
    const overflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    cancelRef.current?.focus()
    return () => {
      document.body.style.overflow = overflow
      opener?.focus()
    }
  }, [])

  function onKeyDown(e: KeyboardEvent<HTMLDivElement>) {
    if (e.key === 'Escape') {
      e.preventDefault()
      if (!running) onClose()
      return
    }
    if (e.key !== 'Tab') return
    const focusable = panelRef.current?.querySelectorAll<HTMLElement>(
      'button:not([disabled]), input:not([disabled]), a[href]',
    )
    if (!focusable || focusable.length === 0) return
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

  async function reset() {
    if (!confirmed) return
    setRunning(true)
    setError(null)
    let result: Awaited<ReturnType<typeof resetDataAction>>
    try {
      result = await resetDataAction({ confirm: confirmed })
    } catch {
      result = { ok: false, error: 'Sunucuya ulaşılamadı. Bağlantınızı kontrol edin. Hiçbir veri silinmedi.', retryable: true }
    }
    if (!result.ok) {
      setRunning(false)
      setError(result.error)
      return
    }
    // Tam yükleme: önbellekteki sayfalar eski veriyi göstermesin.
    window.location.assign('/panel')
  }

  return (
    // Arka plana tıklama kapatıyor; klavye kullanıcısı `Escape` ile kapatıyor.
    // biome-ignore lint/a11y/noStaticElementInteractions: arka plan katmanı
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-ink/40 sm:items-center sm:p-4"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget && !running) onClose()
      }}
    >
      <div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="temizle-baslik"
        aria-describedby="temizle-govde"
        onKeyDown={onKeyDown}
        className="max-h-[90vh] w-full overflow-y-auto rounded-t-card border border-line bg-surface p-5 shadow-card sm:max-w-lg sm:rounded-card"
      >
        <h2 id="temizle-baslik" className="mb-3 text-lg font-semibold text-kritik">
          Tüm verileri temizle
        </h2>
        <div id="temizle-govde" className="space-y-3 text-sm">
          <p role="alert" className="rounded-control border border-kritik bg-kritik-bg p-3 font-medium text-kritik">
            Bu işlem geri alınamaz. Yedekten yalnız bütün sistem geri yüklenebilir; tek işletmenin verisi geri
            getirilemez.
          </p>
          <div>
            <p className="font-medium">Silinecek:</p>
            <ul className="list-inside list-disc">
              {DELETED.map((d) => (
                <li key={d}>{d}</li>
              ))}
            </ul>
          </div>
          <div>
            <p className="font-medium">Korunacak:</p>
            <ul className="list-inside list-disc">
              {KEPT.map((d) => (
                <li key={d}>{d}</li>
              ))}
            </ul>
          </div>
          <p className="text-ink-2">
            Silmeden önce kayıt için{' '}
            <a href="/api/rapor/stok" className="underline">
              stok raporunu
            </a>{' '}
            ve{' '}
            <a href="/api/rapor/hareket" className="underline">
              hareket raporunu
            </a>{' '}
            indirebilirsiniz.
          </p>
          <p className="font-semibold">Verileri silmek istediğinize emin misiniz?</p>
          <label className="flex items-start gap-3 font-medium">
            <input
              type="checkbox"
              checked={confirmed}
              disabled={running}
              onChange={(e) => setConfirmed(e.target.checked)}
              className="mt-0.5 h-5 w-5 shrink-0 accent-accent"
            />
            Eminim, işletme verilerimin silinmesini onaylıyorum
          </label>
          {error ? (
            <p role="alert" className="text-kritik">
              {error}
            </p>
          ) : null}
        </div>
        <div className="mt-5 flex flex-col-reverse gap-3 sm:flex-row sm:justify-end">
          <button
            ref={cancelRef}
            type="button"
            onClick={onClose}
            disabled={running}
            className="h-12 w-full rounded-control border border-line-control bg-surface px-5 text-base font-medium hover:bg-surface-2 disabled:opacity-60 sm:w-auto"
          >
            Vazgeç
          </button>
          <button
            type="button"
            onClick={reset}
            disabled={!confirmed || running}
            className="h-12 w-full rounded-control bg-kritik px-5 text-base font-medium text-white hover:brightness-110 disabled:opacity-50 sm:w-auto"
          >
            {running ? 'Siliniyor…' : 'Verileri kalıcı olarak sil'}
          </button>
        </div>
      </div>
    </div>
  )
}
