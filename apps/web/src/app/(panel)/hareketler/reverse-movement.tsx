'use client'

import { REVERSAL_NOTE_MAX, REVERSAL_NOTE_MIN, type Unit, formatQty } from '@stok/shared'
import { useRouter } from 'next/navigation'
import { type FormEvent, type KeyboardEvent, useCallback, useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { useLeaveWarning } from '@/components/leave-warning'
import { type ReversalDialogData, loadReversal, submitReversal } from '@/server/reversal'

/**
 * ============================================================================
 * T127 — HAREKETİ GERİ ALMA PENCERESİ
 *
 * Düğme yalnız geri alınabilir satırda ve yalnız `movement:reverse` yetkisi
 * olana (yönetici ve yetkili çalışan, U5) çiziliyor; karar yine de kapıda
 * (`reverseMovement`): düğmeyi göstermemek adresi ya da eylemi elle çağıranı
 * durdurmaz.
 *
 * ÖNİZLEME PENCERE AÇILINCA YÜKLENİYOR, satırla birlikte değil: stok ve
 * "sonraki sayım" bilgisi liste çizildikten sonra değişmiş olabilir. Pencerede
 * gösterilen toplam stok onayla birlikte kapıya gidiyor (`expectedQty`); kapı
 * kilit altında güncel değerle karşılaştırıyor. Fark varsa hareket yazılmıyor,
 * pencere güncel sayılarla yeniden onay istiyor. Böylece kullanıcının onayladığı
 * sayı ile yazılan sonuç aynı.
 *
 * MÜKERRER VE BELİRSİZ SONUÇ (T263): kayıt sürerken ve cevap gelmediğinde
 * pencere kapanmıyor, neden alanı kilitli. "Tekrar dene" AYNI anahtarla aynı
 * isteği gönderiyor; kapı ilk sonucu döndürüyor. Pencere kapanıp yeniden
 * açılabilseydi yeni anahtar gelir ve işlem yazıldığı hâlde kullanıcı "zaten
 * geri alınmış" hatası görürdü. "Vazgeç" kalıcı kilidi açıyor ama işlemi geri
 * almıyor; metin bunu söylüyor (T264).
 *
 * BAŞARIDA PENCERE AÇIK KALIYOR, liste kapanınca yenileniyor: yenileme satırdaki
 * düğmeyi (ve bu bileşeni) kaldırıyor, onay metni okunmadan kaybolurdu.
 *
 * TRANSFER VE DEPOYA ATAMA (T271): aynı pencere. Transferin iki satırı da
 * (kaynaktan çıkış, hedefe giriş) bu pencereyi açıyor ve ikisi de AYNI işlemi
 * anlatıyor: iki bacak birlikte geri alınıyor. Pencere tek kova yerine kaynağı
 * ve hedefi yan yana gösteriyor; toplam değişmediği için kapıya iki kovanın
 * gösterilen miktarı da gidiyor. Transferden sonra iki kovadan birinde sayım
 * yapıldıysa uyarının altındaki kutu işaretlenmeden onay düğmesi açılmıyor
 * (kullanıcı kararı K4); kutu sunucuda da sınanıyor.
 *
 * Katman `stock-quick.tsx` ile aynı düzende: masaüstünde ortada, mobilde alttan
 * açılan panel; Tab pencere içinde dönüyor, kapanınca odak düğmeye dönüyor.
 * ============================================================================
 */

const UNCERTAIN_TEXT =
  'Sunucudan cevap alınamadı. Hareket geri alınmış olabilir. Nedeni değiştirmeden tekrar deneyebilirsiniz.'
const ABANDONED_TEXT =
  'Vazgeçmek, daha önce gönderilen geri alma isteğini iptal etmez; hareket geri alınmış olabilir. Pencereyi kapatınca liste yenilenir. Hareketin "Geri alındı" olarak görünüp görünmediğini kontrol edin.'

const FOCUSABLE =
  'button:not([disabled]), input:not([disabled]), textarea:not([disabled]), select:not([disabled]), a[href]'

function signedQty(delta: number, unit: Unit): string {
  return `${delta > 0 ? '+' : '−'}${formatQty(Math.abs(delta), unit)}`
}

export function ReverseMovementButton({ movementId, label }: { movementId: string; label: string }) {
  const [open, setOpen] = useState(false)
  const openerRef = useRef<HTMLButtonElement>(null)
  const router = useRouter()

  function close(changed: boolean) {
    setOpen(false)
    // Yenileme bu düğmeyi kaldırabilir; odak ancak düğme duruyorsa dönüyor.
    if (changed) router.refresh()
    else requestAnimationFrame(() => openerRef.current?.focus())
  }

  return (
    <>
      <button
        ref={openerRef}
        type="button"
        onClick={() => setOpen(true)}
        aria-label={`Geri al: ${label}`}
        className="inline-flex h-11 items-center gap-1.5 whitespace-nowrap rounded-control border border-line-control bg-surface px-3 text-sm font-semibold hover:bg-surface-2"
      >
        <span aria-hidden>↩</span>
        Geri al
      </button>
      {/* Pencere tablonun DIŞINA (body) basılıyor: hücrenin yazı stili pencereye miras kalmasın. */}
      {open ? createPortal(<ReverseMovementDialog movementId={movementId} onClose={close} />, document.body) : null}
    </>
  )
}

function ReverseMovementDialog({
  movementId,
  onClose,
}: {
  movementId: string
  onClose: (changed: boolean) => void
}) {
  const panelRef = useRef<HTMLDivElement>(null)
  const [data, setData] = useState<ReversalDialogData | null>(null)
  const [loadError, setLoadError] = useState<string | null>(null)
  const [note, setNote] = useState('')
  const [error, setError] = useState<string | null>(null)
  /** Kapı yeniden onay istedi; pencere güncel sayıları gösteriyor. */
  const [notice, setNotice] = useState<string | null>(null)
  const [sending, setSending] = useState(false)
  const [uncertain, setUncertain] = useState(false)
  const [abandoned, setAbandoned] = useState(false)
  const [done, setDone] = useState<{ newQty: number } | null>(null)
  /** Transferde sonraki sayım uyarısının onay kutusu (T271, K4). */
  const [countAck, setCountAck] = useState(false)

  const busy = sending || uncertain
  useLeaveWarning(busy)

  // Kapanış kuralı ref'te: Escape dinleyicisi her durum değişiminde yeniden bağlanmasın.
  const stateRef = useRef({ busy, changed: false })
  // Engel de "değişti" sayılıyor: çoğu engel listenin eskidiğini gösterir (hareket bu arada geri alınmış).
  stateRef.current = { busy, changed: done !== null || abandoned || (data?.blockedText ?? null) !== null }
  const onCloseRef = useRef(onClose)
  onCloseRef.current = onClose
  const requestClose = useCallback(() => {
    if (!stateRef.current.busy) onCloseRef.current(stateRef.current.changed)
  }, [])

  // Escape belge düzeyinde: kayıt sırasında düğme kapanınca odak gövdeye düşüyor.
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
    let cancelled = false
    loadReversal(movementId)
      .then((result) => {
        if (cancelled) return
        if (result.ok) setData(result.value)
        else setLoadError(result.error)
      })
      .catch(() => {
        if (!cancelled) setLoadError('Sunucuya ulaşılamadı. Pencereyi kapatıp yeniden deneyin.')
      })
    return () => {
      cancelled = true
      document.body.style.overflow = overflow
    }
  }, [movementId])

  const ready = data !== null && data.blockedText === null
  // Veri gelince odak neden alanına; sonuçta "Kapat" düğmesine geçiyor.
  useEffect(() => {
    if (ready) panelRef.current?.querySelector<HTMLElement>('textarea')?.focus()
  }, [ready])
  const finished = done !== null || abandoned
  useEffect(() => {
    if (finished) panelRef.current?.querySelector<HTMLElement>('[data-kapat]')?.focus()
  }, [finished])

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

  const trimmed = note.trim()
  const noteValid = trimmed.length >= REVERSAL_NOTE_MIN && trimmed.length <= REVERSAL_NOTE_MAX
  const transfer = data?.transfer ?? null
  // Sayımın geri alınmasında uyarı bilgilendirme (T127); transferde açık onay.
  const needsCountAck = transfer !== null && data?.laterCount === true
  const canConfirm = noteValid && (!needsCountAck || countAck)
  const subject = transfer ? (transfer.isAssignment ? 'Depoya atama' : 'Transfer') : 'Hareket'
  const title = transfer
    ? transfer.isAssignment
      ? 'Depoya atamayı geri al'
      : 'Transferi geri al'
    : 'Hareketi geri al'
  // Aynı turda gelen ikinci tıklama `sending` durumunu henüz görmez.
  const sendingRef = useRef(false)

  async function send() {
    if (!data || sendingRef.current) return
    sendingRef.current = true
    setSending(true)
    setError(null)
    setNotice(null)
    let result: Awaited<ReturnType<typeof submitReversal>>
    try {
      result = await submitReversal({
        movementId: data.movementId,
        note: trimmed,
        idempotencyKey: data.idempotencyKey,
        expectedQty: data.totalBefore,
        acknowledgeLaterCount: data.transfer ? data.laterCount && countAck : data.laterCount,
        ...(data.transfer
          ? {
              expectedFromQty: data.transfer.fromBefore,
              expectedToQty: data.transfer.toBefore,
              // Onay bu penceredeki sayımlara verildi; sunucu güncel sayımlarla karşılaştırıyor.
              acknowledgedFromCountId: data.transfer.fromCountId,
              acknowledgedToCountId: data.transfer.toCountId,
            }
          : {}),
      })
    } catch {
      // Cevap yok: sunucu yazmış olabilir. Reddedilmiş sayılmıyor.
      setUncertain(true)
      setError(UNCERTAIN_TEXT)
      return
    } finally {
      sendingRef.current = false
      setSending(false)
    }
    setUncertain(false)
    if (!result.ok) {
      setError(result.error)
      return
    }
    if (result.value.status === 'RECONFIRM') {
      // Sayılar ya da uyarı değişti: önceki işaret ESKİ durumu onaylıyordu.
      setCountAck(false)
      setData(result.value.data)
      setNotice(result.value.message)
      return
    }
    setDone({ newQty: result.value.newQty })
  }

  function onSubmit(e: FormEvent) {
    e.preventDefault()
    if (uncertain || canConfirm) void send()
  }

  function abandon() {
    if (!uncertain || sending) return
    setUncertain(false)
    setError(null)
    setAbandoned(true)
  }

  const secondary =
    'h-13 rounded-control border border-line-control bg-surface px-6 text-base font-semibold hover:bg-surface-2 disabled:opacity-60'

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
        aria-labelledby="geri-al-baslik"
        tabIndex={-1}
        onKeyDown={onKeyDown}
        className="max-h-[90vh] w-full overflow-y-auto rounded-t-card border border-line bg-surface p-5 text-left text-sm font-normal text-ink shadow-card outline-none sm:max-w-lg sm:rounded-card"
      >
        <div className="mb-4 flex items-start justify-between gap-3">
          <h2 id="geri-al-baslik" className="text-lg font-semibold">
            {title}
          </h2>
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

        {loadError ? (
          <p role="alert" className="rounded-control border border-kritik bg-kritik-bg p-3 text-sm text-kritik">
            {loadError}
          </p>
        ) : !data ? (
          <p role="status" className="text-sm text-ink-2">
            Yükleniyor…
          </p>
        ) : (
          <div className="space-y-4">
            <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1.5">
              <dt className="text-ink-2">Ürün</dt>
              <dd>
                <span className="font-semibold">{data.productName}</span>{' '}
                <span className="tabular text-ink-2">({data.productSku})</span>
              </dd>
              <dt className="text-ink-2">İşlem</dt>
              <dd>{data.reasonText}</dd>
              <dt className="text-ink-2">Tarih</dt>
              <dd className="tabular">{data.createdAtText}</dd>
              <dt className="text-ink-2">Kullanıcı</dt>
              <dd>{data.userName}</dd>
              {transfer ? (
                <>
                  <dt className="text-ink-2">Kaynak</dt>
                  <dd>{transfer.fromName}</dd>
                  <dt className="text-ink-2">Hedef</dt>
                  <dd>{transfer.toName}</dd>
                  <dt className="text-ink-2">Miktar</dt>
                  <dd className="tabular font-semibold">{formatQty(transfer.qty, data.unit)}</dd>
                </>
              ) : (
                <>
                  {data.bucketName !== null ? (
                    <>
                      <dt className="text-ink-2">Depo</dt>
                      <dd>{data.bucketName}</dd>
                    </>
                  ) : null}
                  <dt className="text-ink-2">Miktar</dt>
                  <dd className="tabular font-semibold">{signedQty(data.delta, data.unit)}</dd>
                </>
              )}
            </dl>

            {done ? (
              <>
                <p role="status" className="rounded-control border border-giris bg-surface p-3">
                  <span aria-hidden className="text-giris">
                    ✓{' '}
                  </span>
                  {subject} geri alındı. {transfer ? 'Toplam stok değişmedi' : 'Güncel stok'}:{' '}
                  <span className="tabular font-semibold">{formatQty(done.newQty, data.unit)}</span>
                </p>
                <button type="button" data-kapat onClick={requestClose} className={secondary}>
                  Kapat
                </button>
              </>
            ) : abandoned ? (
              <>
                <p role="alert" className="rounded-control border border-warn bg-warn-soft p-3 text-warn-soft-ink">
                  {ABANDONED_TEXT}
                </p>
                <button type="button" data-kapat onClick={requestClose} className={secondary}>
                  Kapat
                </button>
              </>
            ) : data.blockedText !== null ? (
              <>
                <p role="alert" className="rounded-control border border-kritik bg-kritik-bg p-3 text-kritik">
                  {data.blockedText}
                </p>
                <button type="button" onClick={requestClose} className={secondary}>
                  Kapat
                </button>
              </>
            ) : (
              <form onSubmit={onSubmit} aria-label={title} className="space-y-4">
                {transfer ? (
                  <dl
                    aria-label="Stok etkisi"
                    className="grid grid-cols-[1fr_auto] gap-x-4 gap-y-1.5 rounded-control border border-line bg-surface-2 p-3"
                  >
                    <dt className="text-ink-2">{transfer.fromName}: mevcut</dt>
                    <dd className="tabular text-right">{formatQty(transfer.fromBefore, data.unit)}</dd>
                    <dt className="text-ink-2">{transfer.fromName}: geri alma sonrası</dt>
                    <dd className="tabular text-right font-semibold">{formatQty(transfer.fromAfter, data.unit)}</dd>
                    <dt className="text-ink-2">{transfer.toName}: mevcut</dt>
                    <dd className="tabular text-right">{formatQty(transfer.toBefore, data.unit)}</dd>
                    <dt className="text-ink-2">{transfer.toName}: geri alma sonrası</dt>
                    <dd className="tabular text-right font-semibold">{formatQty(transfer.toAfter, data.unit)}</dd>
                    <dt className="text-ink-2">Toplam stok (değişmez)</dt>
                    <dd className="tabular text-right">{formatQty(data.totalBefore, data.unit)}</dd>
                  </dl>
                ) : (
                  <dl
                    aria-label="Stok etkisi"
                    className="grid grid-cols-[1fr_auto] gap-x-4 gap-y-1.5 rounded-control border border-line bg-surface-2 p-3"
                  >
                    <dt className="text-ink-2">Geri alma ile uygulanacak</dt>
                    <dd className="tabular text-right font-semibold">{signedQty(-data.delta, data.unit)}</dd>
                    <dt className="text-ink-2">Mevcut stok</dt>
                    <dd className="tabular text-right">{formatQty(data.totalBefore, data.unit)}</dd>
                    <dt className="text-ink-2">Geri alma sonrası stok</dt>
                    <dd className="tabular text-right font-semibold">{formatQty(data.totalAfter, data.unit)}</dd>
                    {data.bucketName !== null && data.bucketBefore !== null && data.bucketAfter !== null ? (
                      <>
                        <dt className="text-ink-2">{data.bucketName}: mevcut</dt>
                        <dd className="tabular text-right">{formatQty(data.bucketBefore, data.unit)}</dd>
                        <dt className="text-ink-2">{data.bucketName}: geri alma sonrası</dt>
                        <dd className="tabular text-right font-semibold">{formatQty(data.bucketAfter, data.unit)}</dd>
                      </>
                    ) : null}
                  </dl>
                )}

                {notice ? (
                  <p role="alert" className="rounded-control border border-warn bg-warn-soft p-3 text-warn-soft-ink">
                    {notice}
                  </p>
                ) : null}

                {data.isCount ? (
                  <p className="text-ink-2">
                    Bu işlem sayım nedeniyle oluşan stok farkını geri alır. Sayımdan sonra yapılan stok hareketleri
                    korunur.
                  </p>
                ) : null}

                {data.laterCount && transfer ? (
                  <div className="space-y-2 rounded-control border border-warn bg-warn-soft p-3 text-warn-soft-ink">
                    <p>
                      <span aria-hidden>⚠ </span>
                      Bu işlemden sonra {transfer.fromName} ya da {transfer.toName} için sayım yapılmış. Geri alma, o
                      sayımın eşitlediği miktarı {formatQty(transfer.qty, data.unit)} kaydırır. Devam etmeden önce
                      yukarıdaki stok miktarlarını kontrol edin.
                    </p>
                    <label className="flex min-h-11 items-start gap-2 font-semibold">
                      <input
                        type="checkbox"
                        name="sayim-onayi"
                        checked={countAck}
                        onChange={(e) => setCountAck(e.target.checked)}
                        disabled={busy}
                        className="mt-0.5 size-5 shrink-0"
                      />
                      <span>Sonraki sayımı gördüm; geri almayı onaylıyorum.</span>
                    </label>
                  </div>
                ) : data.laterCount ? (
                  <p className="rounded-control border border-warn bg-warn-soft p-3 text-warn-soft-ink">
                    <span aria-hidden>⚠ </span>
                    Bu sayımdan sonra bu ürün için yeni bir sayım yapılmış. Önceki sayım farkını geri almak, güncel
                    sayım sonucunu değiştirir. Devam etmeden önce yukarıdaki stok miktarlarını kontrol edin.
                  </p>
                ) : null}

                {data.fromImport ? (
                  <p className="text-ink-2">
                    Bu hareket dosya aktarımıyla oluştu. Aktarım kaydı değişmez; yalnız bu hareket geri alınır.
                  </p>
                ) : null}

                <label className="block">
                  <span className="text-[13px] font-semibold">Geri alma nedeni</span>
                  <textarea
                    name="neden"
                    value={note}
                    onChange={(e) => setNote(e.target.value)}
                    disabled={busy}
                    required
                    minLength={REVERSAL_NOTE_MIN}
                    maxLength={REVERSAL_NOTE_MAX}
                    rows={3}
                    aria-describedby="geri-al-neden-yardim"
                    className="mt-1 block w-full rounded-control border border-line-control bg-surface px-3 py-2 text-base disabled:opacity-60"
                  />
                  <span id="geri-al-neden-yardim" className="mt-1 block text-xs text-ink-2">
                    Zorunlu, {REVERSAL_NOTE_MIN}–{REVERSAL_NOTE_MAX} karakter. Hareket geçmişinde görünür.{' '}
                    <span className="tabular">
                      {trimmed.length}/{REVERSAL_NOTE_MAX}
                    </span>
                  </span>
                </label>

                <p className="text-ink-2">
                  {transfer
                    ? 'Orijinal iki kayıt (kaynaktan çıkış ve hedefe giriş) silinmez ve değiştirilmez. Deftere, bu kayıtlara bağlı iki ters hareket birlikte eklenir.'
                    : 'Orijinal hareket silinmez ve değiştirilmez. Deftere, bu harekete bağlı yeni bir ters hareket eklenir.'}
                </p>

                {error ? (
                  <p role="alert" className="rounded-control border border-kritik bg-kritik-bg p-3 text-kritik">
                    {error}
                  </p>
                ) : null}

                <div className="flex flex-wrap items-center gap-3">
                  <button
                    type="submit"
                    disabled={sending || (!uncertain && !canConfirm)}
                    className="h-13 rounded-control bg-accent px-6 text-base font-semibold text-accent-ink hover:brightness-110 disabled:opacity-60"
                  >
                    {sending ? 'Geri alınıyor…' : uncertain ? 'Tekrar dene' : title}
                  </button>
                  {/* Belirsiz sonuçta "Vazgeç" pencereyi kapatmıyor, kilidi açıp uyarıyı gösteriyor. */}
                  <button type="button" onClick={uncertain ? abandon : requestClose} disabled={sending} className={secondary}>
                    Vazgeç
                  </button>
                </div>
              </form>
            )}
          </div>
        )}
      </div>
    </div>
  )
}
