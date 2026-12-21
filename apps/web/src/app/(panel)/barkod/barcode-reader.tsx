'use client'

import Link from 'next/link'
import { useEffect, useRef, useState } from 'react'
import { Alert } from '@/components/field'
import { MENU_OPEN_EVENT } from '@/components/mobile-menu'
import { useBarcodeCamera } from '@/lib/scan/use-barcode-camera'
import { type ScanLookup, type ScannedProduct, lookupScannedBarcodeAction } from './actions'

/**
 * ============================================================================
 * BARKOD OKU — İSTEMCİ EKRANI
 *
 * BİR OKUMA, BİR SORGU. Okuma kabul edilince kamera KAPANIYOR ve barkod bir
 * kez sorgulanıyor; "Yeni barkod okut" kamerayı yeniden açıyor. Kamera açık
 * kalsaydı rafta gezinen telefon komşu ürünü okuyup ekrandaki sonucu
 * değiştirirdi.
 *
 * GEÇ CEVAP ATILIYOR. Her sorgu bir sıra numarası alıyor; kullanıcı yeni
 * okutmaya geçtiyse eski sorgunun cevabı ekrana yazılmıyor. Yoksa yavaş ağda
 * önceki barkodun ürünü yeni okutmanın sonucu gibi görünürdü.
 *
 * ARKA PLANA ALININCA KAMERA BIRAKILIYOR. Telefonda sekme değişince ya da ekran
 * kilitlenince akış ve kamera ışığı açık kalmasın; dönüşte kullanıcı kamerayı
 * düğmeyle yeniden açıyor (izin penceresi kendiliğinden çıkmasın).
 * ============================================================================
 */

type LookupState =
  | { status: 'idle' }
  | { status: 'looking'; barcode: string }
  | { status: 'done'; result: ScanLookup }
  | { status: 'failed'; barcode: string; message: string }

const UNREACHABLE = 'Sunucuya ulaşılamadı. İnternet bağlantısını kontrol edip tekrar deneyin.'

const PRIMARY =
  'inline-flex h-14 flex-1 items-center justify-center rounded-control bg-accent px-4 text-base font-semibold text-accent-ink hover:brightness-110 disabled:opacity-50'
const SECONDARY =
  'inline-flex h-14 flex-1 items-center justify-center rounded-control border border-line-control bg-surface px-4 text-base font-semibold text-ink hover:bg-surface-2 disabled:opacity-50'

export function BarcodeReader() {
  const [lookup, setLookup] = useState<LookupState>({ status: 'idle' })
  const seqRef = useRef(0)

  const { videoRef, camera, decoder, error, start, stop } = useBarcodeCamera((read) => {
    stop()
    void runLookup(read.barcode)
  })

  async function runLookup(barcode: string) {
    seqRef.current += 1
    const seq = seqRef.current
    setLookup({ status: 'looking', barcode })
    try {
      const result = await lookupScannedBarcodeAction(barcode)
      if (seq !== seqRef.current) return
      setLookup(
        result.ok
          ? { status: 'done', result: result.value }
          : { status: 'failed', barcode, message: result.error },
      )
    } catch {
      if (seq === seqRef.current) setLookup({ status: 'failed', barcode, message: UNREACHABLE })
    }
  }

  function scanAgain() {
    // Bekleyen sorgunun cevabı artık bu ekrana ait değil.
    seqRef.current += 1
    setLookup({ status: 'idle' })
    void start()
  }

  useEffect(() => {
    const onHidden = () => {
      if (document.visibilityState === 'hidden') stop()
    }
    document.addEventListener('visibilitychange', onHidden)
    window.addEventListener('pagehide', stop)
    // Menü paneli önizlemeyi örtüyor. Kamera altta açık kalsaydı ışığı yanık
    // kalır, görünmeyen bir barkodu okuyup sonucu panelin arkasına basardı.
    // Menü kapanınca kendiliğinden AÇILMIYOR: kullanıcı başka bir yere
    // gidecekken kamera izinsiz geri gelmesin; "Kamerayı aç" yerinde duruyor.
    window.addEventListener(MENU_OPEN_EVENT, stop)
    return () => {
      document.removeEventListener('visibilitychange', onHidden)
      window.removeEventListener('pagehide', stop)
      window.removeEventListener(MENU_OPEN_EVENT, stop)
    }
  }, [stop])

  // Kamera açılınca önizleme görünür alana getiriliyor. Küçük telefonda
  // önizleme açıklama ve düğmenin altında başlıyor; kaydırılmazsa alt yarısı
  // sabit alt menünün altında kalıyor ve kullanıcı barkodu çerçeveye göre
  // değil tahminle tutuyor. `nearest`: zaten görünüyorsa (masaüstü) kıpırdamıyor;
  // `scroll-m*` payları yapışkan başlığı ve alt menüyü hesaba katıyor.
  const previewRef = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (camera.status === 'on') previewRef.current?.scrollIntoView({ block: 'nearest' })
  }, [camera.status])

  const cameraOff = camera.status === 'off'

  return (
    // Bloklar Stok ekranındaki gibi sırayla iniyor (H8, `.kademe` + `--i`; hareket
    // azaltma kuralı globals.css'te). Kamera önizlemesi BİLEREK kademesiz: `hidden`
    // kalkınca animasyon baştan oynar ve kullanıcı barkodu ilk yarım saniye buzlu
    // görüntüye tutardı. Uyarılar da kademesiz, beklemeden görünsün diye.
    <div className="mx-auto max-w-xl space-y-4">
      <p className="kademe text-sm text-ink-2" style={{ '--i': 0 } as React.CSSProperties}>
        Ürün barkodunu telefon kamerasıyla okutun. Okutma stoğu değiştirmez; görüntü cihazınızda
        işlenir.
      </p>

      {decoder.status === 'failed' ? (
        <Alert>Barkod çözücü yüklenemedi. Sayfayı yenileyip tekrar deneyin. ({decoder.detail})</Alert>
      ) : null}
      {error ? <Alert>{error}</Alert> : null}

      {lookup.status === 'idle' ? (
        <div className="kademe flex gap-3" style={{ '--i': 1 } as React.CSSProperties}>
          {cameraOff ? (
            <button type="button" onClick={scanAgain} className={PRIMARY}>
              Kamerayı aç
            </button>
          ) : (
            <button type="button" onClick={stop} className={SECONDARY}>
              Kamerayı kapat
            </button>
          )}
        </div>
      ) : null}

      <section
        aria-live="polite"
        className="kademe space-y-3"
        style={{ '--i': 2 } as React.CSSProperties}
      >
        {lookup.status === 'idle' && !cameraOff ? (
          <p className="text-ink-2">
            {camera.status === 'starting' ? 'Kamera açılıyor…' : 'Barkodu kameraya tutun.'}
          </p>
        ) : null}
        {lookup.status === 'looking' ? (
          <p className="text-ink-2">
            <span className="break-all font-mono font-semibold text-ink">{lookup.barcode}</span>{' '}
            sorgulanıyor…
          </p>
        ) : null}
        {lookup.status === 'failed' ? (
          <FailedCard
            barcode={lookup.barcode}
            message={lookup.message}
            onRetry={() => void runLookup(lookup.barcode)}
            onScanAgain={scanAgain}
          />
        ) : null}
        {lookup.status === 'done' && lookup.result.status === 'found' ? (
          <FoundCard product={lookup.result.product} onScanAgain={scanAgain} />
        ) : null}
        {lookup.status === 'done' && lookup.result.status === 'not-found' ? (
          <NotFoundCard result={lookup.result} onScanAgain={scanAgain} />
        ) : null}
      </section>

      {/* `playsInline` + `muted`: iPhone Safari bunlar olmadan videoyu tam
          ekrana açıyor ya da kendiliğinden oynatmıyor. Video kapalıyken de
          DOM'da: hook akışı ona bağlıyor. */}
      {/* Yükseklik: masaüstünde eskisi gibi en çok 60vh. `lg` altında ayrıca
          yapışkan başlık (~7,75rem) + alt menü (4rem) + paylar düşülüyor: önizleme
          kaydırılınca bütünüyle ikisinin arasına sığsın. `dvh`: iPhone Safari'nin
          açılıp kapanan araç çubuğu `vh`'ye dahil değil. */}
      <div
        ref={previewRef}
        className={`${cameraOff ? 'hidden' : ''} relative aspect-[3/4] max-h-[min(60vh,calc(100dvh-14rem))] w-full scroll-mt-36 scroll-mb-20 overflow-hidden rounded-card bg-black lg:max-h-[60vh] lg:scroll-mb-4`}
      >
        <video
          ref={videoRef}
          playsInline
          muted
          aria-label="Kamera görüntüsü"
          className="h-full w-full object-cover"
        />
        <AlignmentFrame />
      </div>
    </div>
  )
}

function ScannedBarcode({ barcode }: { barcode: string }) {
  return (
    <p className="text-sm text-ink-2">
      Okutulan barkod: <span className="break-all font-mono font-semibold text-ink">{barcode}</span>
    </p>
  )
}

function ScanAgainButton({ onClick }: { onClick: () => void }) {
  return (
    <button type="button" onClick={onClick} className={SECONDARY}>
      Yeni barkod okut
    </button>
  )
}

function FoundCard({ product, onScanAgain }: { product: ScannedProduct; onScanAgain: () => void }) {
  return (
    <div className="space-y-3 rounded-card border border-line bg-surface p-4 shadow-card">
      <ScannedBarcode barcode={product.barcode} />
      <div>
        <p className="text-2xl font-semibold">{product.productName}</p>
        <p className="tabular text-sm text-ink-3">Stok kodu: {product.sku}</p>
      </div>
      <p className="text-lg">
        Toplam stok: <span className="tabular font-semibold">{product.stockText}</span>
      </p>
      {product.caseText ? (
        <p className="rounded-control bg-surface-2 px-3 py-2 text-sm">
          Koli barkodu: 1 koli = <span className="tabular font-semibold">{product.caseText}</span>
        </p>
      ) : null}
      {product.archived ? (
        <p className="flex gap-2 text-sm text-crit">
          <span aria-hidden>⚠</span>
          <span>Bu ürün arşivde.</span>
        </p>
      ) : null}
      <div className="flex gap-3 pt-1">
        <Link href={`/urunler/${product.productId}`} className={PRIMARY}>
          Ürün detayına git
        </Link>
        <ScanAgainButton onClick={onScanAgain} />
      </div>
    </div>
  )
}

function NotFoundCard({
  result,
  onScanAgain,
}: {
  result: Extract<ScanLookup, { status: 'not-found' }>
  onScanAgain: () => void
}) {
  const { barcode, canCreate, equivalent } = result
  return (
    <div className="space-y-3 rounded-card border border-line bg-surface p-4 shadow-card">
      <p className="flex gap-2 text-crit">
        <span aria-hidden>⚠</span>
        <span>
          <span className="break-all font-mono font-semibold">{barcode}</span> barkodu kayıtlı değil.
        </span>
      </p>

      {equivalent ? (
        // T168: eşdeğer kayıt varken yeni ürün önerilmiyor; aynı mal ikinci
        // kez tanımlanırdı. Otomatik eşleştirme de yok: karar kullanıcının.
        <div className="space-y-2 rounded-control border border-warn bg-warn-soft p-3 text-sm text-warn-soft-ink">
          <p>
            Olası eşdeğer kayıt: bu barkodun başına 0 eklenmiş hâli (
            <span className="font-mono font-semibold">{equivalent.barcode}</span>) şu ürüne kayıtlı:
          </p>
          <p className="font-semibold">
            {equivalent.productName} <span className="tabular font-normal">({equivalent.sku})</span>
          </p>
          <p>Aynı ürün olabilir. Yeni ürün oluşturmadan önce bu ürünü kontrol edin.</p>
          <Link href={`/urunler/${equivalent.productId}`} className="inline-block font-semibold underline">
            Eşdeğer ürünü aç
          </Link>
        </div>
      ) : canCreate ? null : (
        <p className="text-sm text-ink-2">
          Bu barkodla ürün tanımlamak için yöneticinize bildirin.
        </p>
      )}

      <div className="flex gap-3 pt-1">
        {canCreate && !equivalent ? (
          <Link href={`/urunler/yeni?barkod=${encodeURIComponent(barcode)}`} className={PRIMARY}>
            Yeni ürün oluştur
          </Link>
        ) : null}
        <ScanAgainButton onClick={onScanAgain} />
      </div>
    </div>
  )
}

function FailedCard({
  barcode,
  message,
  onRetry,
  onScanAgain,
}: {
  barcode: string
  message: string
  onRetry: () => void
  onScanAgain: () => void
}) {
  return (
    <div className="space-y-3 rounded-card border border-line bg-surface p-4 shadow-card">
      <ScannedBarcode barcode={barcode} />
      {/* Hata "barkod yok" demek değil: yeni ürün önerilmiyor. */}
      <Alert>{message}</Alert>
      <div className="flex gap-3 pt-1">
        <button type="button" onClick={onRetry} className={PRIMARY}>
          Tekrar dene
        </button>
        <ScanAgainButton onClick={onScanAgain} />
      </div>
    </div>
  )
}

/**
 * Hizalama çerçevesi — YALNIZ görsel rehber. Çözücü yine karenin tamamını
 * okuyor; çerçeve dışındaki barkod da kabul ediliyor. Okumayı çerçeveyle
 * sınırlamak kırpma, yani çözücüye müdahale olurdu (kapsam dışı).
 *
 * Yatay dikdörtgen: EAN/UPC barkodları enine. İçi tamamen şeffaf; dışı
 * çerçevenin gölgesiyle (%18 siyah) koyulaşıyor, kapsayıcının
 * `overflow-hidden`'ı gölgeyi önizlemenin kenarında kesiyor. `aria-hidden`:
 * ekran okuyucuya bilgi taşımıyor.
 */
function AlignmentFrame() {
  const corner = 'absolute h-5 w-5 border-white'
  return (
    <div
      aria-hidden
      className="pointer-events-none absolute top-1/2 left-1/2 aspect-[2/1] w-4/5 -translate-x-1/2 -translate-y-1/2 rounded-md shadow-[0_0_0_9999px_rgb(0_0_0/0.18)]"
    >
      <span className={`${corner} top-0 left-0 rounded-tl-md border-t-2 border-l-2`} />
      <span className={`${corner} top-0 right-0 rounded-tr-md border-t-2 border-r-2`} />
      <span className={`${corner} bottom-0 left-0 rounded-bl-md border-b-2 border-l-2`} />
      <span className={`${corner} right-0 bottom-0 rounded-br-md border-r-2 border-b-2`} />
    </div>
  )
}
