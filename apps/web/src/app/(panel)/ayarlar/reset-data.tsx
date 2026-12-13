'use client'

import type { ResetContext } from '@stok/core'
import { useRouter } from 'next/navigation'
import { type KeyboardEvent, useEffect, useRef, useState } from 'react'
import { Notice } from '@/components/field'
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
 * MK-006: pencere hangi işletmenin silineceğini adıyla söylüyor ve hesabın kendi
 * parolasını istiyor (açık bırakılmış ekran silmeye yetmesin; doğrulama ve
 * deneme sınırı sunucuda). Parola yalnız bu bileşenin durumunda: pencere
 * kapanınca bileşenle birlikte gidiyor, her hatada da siliniyor. Hata sonrası
 * kutucuk boşaltılıyor ve bağlam (son temizlik kaydı) sunucudan tazeleniyor;
 * istek KENDİLİĞİNDEN tekrar gönderilmiyor. Arada başka bir temizlik olduysa
 * (`DATA_RESET_STALE`) kullanıcı güncel durumu görüp yeniden onaylamalı.
 *
 * Pencere `PriceConfirmDialog` ile aynı klavye düzeninde: açılınca odak
 * "Vazgeç"te (yanlışlıkla Enter silmesin), Tab pencere içinde dönüyor, Escape
 * kapatıyor; işlem sürerken kapanmıyor.
 * ============================================================================
 */

// Liste `tenant_reset_data()` (migration 0022) ile birebir; fonksiyona tablo
// eklenince buraya da eklenmeli, yoksa kullanıcı neyin silindiğini eksik görür.
const DELETED = [
  'Ürünler, barkodlar ve kategoriler',
  'Stok miktarları ve bütün stok hareketleri (transferler ve geri almalar dahil)',
  'Depolar (arşivlenenler dahil) ve raf konumları',
  'Dosya aktarım geçmişi',
  'Fiyat geçmişi',
  'Ürün değişiklik geçmişi',
]
const KEPT = [
  'Kullanıcı hesapları ve işletme bilgileri',
  'Tedarikçiler, katalogları ve tedarikçi fiyat geçmişi (ürün eşleşmeleri kaldırılır)',
  'Temizlemenin kaydı: kim, ne zaman, ne kadar sildi',
  'Öteki işletmelerin bütün verileri',
]

/**
 * Başarı bildirimi `sessionStorage`'da, sorgu parametresinde DEĞİL: adresteki bir
 * işaret yenilemede bildirimi tekrar gösterir ve bir bağlantıyla taklit edilip
 * olmamış bir temizliği "yapıldı" diye gösterebilirdi. Depo sekmeye özel; başka
 * sekme görmüyor. Okunur okunmaz siliniyor: yenilemede yok.
 */
const RESET_DONE_KEY = 'stok:veri-temizlendi'

export function ResetDoneNotice() {
  const [tenantName, setTenantName] = useState<string | null>(null)
  useEffect(() => {
    try {
      const name = sessionStorage.getItem(RESET_DONE_KEY)
      sessionStorage.removeItem(RESET_DONE_KEY)
      if (name) setTenantName(name)
    } catch {}
  }, [])
  // `role="status"` kabı ilk çizimden beri sayfada: içerik sonradan geldiğinde
  // ekran okuyucu duyuruyor; kapla birlikte eklenen bölge çoğu zaman duyurulmaz.
  return (
    <div role="status" className={tenantName ? 'mb-4' : undefined}>
      {tenantName ? <Notice>{tenantName} işletmesinin verileri başarıyla temizlendi.</Notice> : null}
    </div>
  )
}

export function ResetDataSection({ context }: { context: ResetContext }) {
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
      {open ? <ResetDialog context={context} onClose={() => setOpen(false)} /> : null}
    </section>
  )
}

function ResetDialog({ context, onClose }: { context: ResetContext; onClose: () => void }) {
  const router = useRouter()
  const panelRef = useRef<HTMLDivElement>(null)
  const cancelRef = useRef<HTMLButtonElement>(null)
  const [confirmed, setConfirmed] = useState(false)
  const [password, setPassword] = useState('')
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
    if (!confirmed || !password) return
    setRunning(true)
    setError(null)
    let result: Awaited<ReturnType<typeof resetDataAction>>
    try {
      result = await resetDataAction({ confirm: confirmed, password, lastResetId: context.lastResetId })
    } catch {
      // Yanıt gelmedi: istek sunucuya hiç ulaşmamış da olabilir, temizlik commit
      // edilip yanıt yolda kaybolmuş da. "Hiçbir veri silinmedi" demek ikinci
      // durumda yanlış olurdu; sonuç belirsiz söyleniyor. Kendiliğinden tekrar yok.
      result = {
        ok: false,
        error: 'Sunucudan işlem sonucu alınamadı. Yeniden denemeden önce işletmenizin verilerini kontrol edin.',
        retryable: false,
      }
    }
    if (!result.ok) {
      setRunning(false)
      setPassword('')
      setConfirmed(false)
      setError(result.error)
      router.refresh()
      return
    }
    setPassword('')
    // Bildirim işareti yalnız başarıda. Depo erişilemezse (gizli mod, kota)
    // bildirim çıkmaz ama yönlendirme yine olur: temizlik zaten bitti.
    try {
      sessionStorage.setItem(RESET_DONE_KEY, context.tenantName)
    } catch {}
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
          <p>
            <b>{context.tenantName}</b> işletmesinin verileri silinecek.
          </p>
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
          <label className="block">
            <span className="font-medium">Hesap parolanız</span>
            <input
              type="password"
              name="temizlik-parola"
              autoComplete="current-password"
              value={password}
              disabled={running}
              onChange={(e) => setPassword(e.target.value)}
              className="mt-1.5 h-12 w-full rounded-control border border-line-control bg-surface px-3.5 text-base text-ink"
            />
          </label>
          {error ? (
            <p role="alert" className="whitespace-pre-line text-kritik">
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
            disabled={!confirmed || !password || running}
            className="h-12 w-full rounded-control bg-kritik px-5 text-base font-medium text-white hover:brightness-110 disabled:opacity-50 sm:w-auto"
          >
            {running ? 'Siliniyor…' : 'Verileri kalıcı olarak sil'}
          </button>
        </div>
      </div>
    </div>
  )
}
