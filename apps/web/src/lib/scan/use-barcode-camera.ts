'use client'

import zxingReaderWasmUrl from 'zxing-wasm/reader/zxing_reader.wasm'
import { useCallback, useEffect, useRef, useState } from 'react'
import {
  type DetectedCode,
  INITIAL_SCAN_STATE,
  SCAN_FORMATS,
  type ScanState,
  cameraErrorText,
  nativeCoversFormats,
  nextScanState,
} from '@/app/tara/scan-logic'

/**
 * ============================================================================
 * KAMERA VE BARKOD ÇÖZÜCÜ — TEK KAYNAK
 *
 * İki ekran kullanıyor: telefon-laptop köprüsü (`/tara`, WS-SCAN) ve panel
 * içindeki Barkod Oku (`/barkod`). Kamera açma, bırakma ve çözücü seçimi
 * burada BİR kez yazılı: iki kopya olsaydı bir ekranda düzeltilen kamera
 * sızıntısı ya da iPhone ayarı diğerinde kalırdı.
 *
 * Hook okuma kabul edilince taramayı DURDURUR ve `onRead`'i bir kez çağırır;
 * kameranın açık kalıp kalmayacağına ekran karar verir. `/tara` kamerayı açık
 * tutup "Sonraki Ürünü Tara" ile devam ediyor; `/barkod` kamerayı kapatıyor.
 * `resume()` çağrılmadan yeni okuma yok: aynı barkod art arda iki istek
 * üretmiyor.
 *
 * ÇÖZÜCÜ. Yerleşik BarcodeDetector beş biçimin hepsini destekliyorsa o
 * (Android Chrome), değilse barcode-detector'ın ZXing WASM'ı. iPhone
 * Safari'de yerleşik API yalnız elle açılan deneysel bir bayrağın arkasında
 * (MDN uyumluluk verisi: Safari 17, "Shape Detection API"), yani iPhone her
 * zaman WASM yolunda. Görüntü cihazda çözülüyor; kare hiçbir yere gitmiyor.
 *
 * WASM KENDİ ORIGIN'İMİZDEN. Paketin varsayılanı jsDelivr: üçüncü taraf bir
 * CDN'e bağlı kalmak, o CDN'e erişilemeyen ağda (ya da ileride CSP ile, T137)
 * okutmanın hiç başlamaması demek. Dosyayı `next.config.ts`'teki Turbopack
 * `asset` kuralı derlemeye kopyalıyor ve içerik özetli bir
 * `/_next/static/media/...` adresi veriyor. Dosyanın çözücünün beklediği
 * ikiliyle aynı olduğunu `scan-logic.test.ts` özetle denetliyor.
 * ============================================================================
 */

interface Detector {
  detect(source: HTMLVideoElement): Promise<DetectedCode[]>
}

interface NativeDetectorClass {
  new (options: { formats: string[] }): Detector
  getSupportedFormats(): Promise<string[]>
}

export type DecoderKind = 'native' | 'wasm'

export type CameraState = { status: 'off' } | { status: 'starting' } | { status: 'on'; size: string }

export type DecoderState =
  | { status: 'loading' }
  | { status: 'ready'; kind: DecoderKind }
  | { status: 'failed'; detail: string }

export interface CameraRead {
  barcode: string
  format: string
  /** Tarama başlayalı (ya da `resume()`'dan beri) geçen süre. */
  readMs: number
  /** Okumayı veren karenin çözümleme süresi. */
  frameMs: number
}

// TEK nesne, modül seviyesinde: `prepareZXingModule` `overrides`'ı yüzeysel
// karşılaştırıyor. Her çağrıda yeni bir `locateFile` verilseydi (React'in
// geliştirmede efekti iki kez koşturması dahil) WASM yeniden indirilirdi.
const ZXING_OVERRIDES = {
  locateFile: (path: string, prefix: string) =>
    path.endsWith('.wasm') ? zxingReaderWasmUrl : prefix + path,
}

async function createDetector(): Promise<{ kind: DecoderKind; detector: Detector }> {
  const Native = (globalThis as { BarcodeDetector?: NativeDetectorClass }).BarcodeDetector
  if (Native && nativeCoversFormats(await Native.getSupportedFormats())) {
    return { kind: 'native', detector: new Native({ formats: [...SCAN_FORMATS] }) }
  }

  // Dinamik import: ZXing'in JS'i sunucu render'ında hiç değerlendirilmiyor
  // ve yerleşik çözücüsü olan telefona hiç inmiyor.
  const { BarcodeDetector, prepareZXingModule } = await import('barcode-detector/ponyfill')
  // WASM kamera açılmadan indirilip derleniyor: yanlış adres ya da bozuk dosya
  // ilk okutmada değil, sayfa açılır açılmaz çözücü durumunda görünsün.
  await prepareZXingModule({ overrides: ZXING_OVERRIDES, fireImmediately: true })
  return { kind: 'wasm', detector: new BarcodeDetector({ formats: [...SCAN_FORMATS] }) }
}

export function errorDetail(err: unknown): string {
  return err instanceof Error ? `${err.name}: ${err.message}` : String(err)
}

export function useBarcodeCamera(onRead: (read: CameraRead) => void) {
  const videoRef = useRef<HTMLVideoElement>(null)
  const streamRef = useRef<MediaStream | null>(null)
  const detectorRef = useRef<Detector | null>(null)
  /**
   * Her başlatma ve durdurma bu sayacı artırıyor. Bekleyen bir `getUserMedia`,
   * `play()` ya da `detect()` döndüğünde sayaç değişmişse sonucu atılıyor:
   * izin penceresi açıkken "Durdur"a basılırsa ya da sayfadan çıkılırsa kamera
   * arkada açık kalmasın.
   */
  const sessionRef = useRef(0)
  const frameRef = useRef(0)
  const scanRef = useRef<ScanState>(INITIAL_SCAN_STATE)
  const startedAtRef = useRef(0)
  /** Okuma kabul edilince `true`: `resume()`'a kadar yeni kare çözülmüyor. */
  const pausedRef = useRef(false)
  // Tarama döngüsü uzun yaşıyor; ekranın en güncel geri çağrısını görsün.
  const onReadRef = useRef(onRead)
  onReadRef.current = onRead

  const [camera, setCamera] = useState<CameraState>({ status: 'off' })
  const [decoder, setDecoder] = useState<DecoderState>({ status: 'loading' })
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    let active = true
    createDetector().then(
      ({ kind, detector }) => {
        if (!active) return
        detectorRef.current = detector
        setDecoder({ status: 'ready', kind })
      },
      (err: unknown) => {
        if (active) setDecoder({ status: 'failed', detail: errorDetail(err) })
      },
    )
    return () => {
      active = false
    }
  }, [])

  // Durum yazmıyor: sayfadan çıkılırken de çağrılıyor.
  const release = useCallback(() => {
    sessionRef.current += 1
    cancelAnimationFrame(frameRef.current)
    for (const track of streamRef.current?.getTracks() ?? []) track.stop()
    streamRef.current = null
    if (videoRef.current) videoRef.current.srcObject = null
  }, [])

  useEffect(() => release, [release])

  const stop = useCallback(() => {
    release()
    setCamera({ status: 'off' })
  }, [release])

  // Bir kare çözülmeden sonrakine geçilmiyor: çözücü yavaşsa istekler
  // birikmiyor, sekme arka plandayken requestAnimationFrame zaten duruyor.
  const scan = useCallback(
    (session: number) => {
      const tick = async () => {
        if (session !== sessionRef.current || pausedRef.current) return
        const video = videoRef.current
        const detector = detectorRef.current
        // Kare gelmeden çağrılırsa çözücü InvalidStateError fırlatıyor; WASM
        // henüz hazır değilse de beklemek yeterli.
        if (video && detector && video.readyState >= HTMLMediaElement.HAVE_CURRENT_DATA) {
          const frameStart = performance.now()
          let codes: DetectedCode[]
          try {
            codes = await detector.detect(video)
          } catch (err) {
            if (session === sessionRef.current) {
              stop()
              setError(`Barkod çözümlenemedi (${errorDetail(err)}).`)
            }
            return
          }
          if (session !== sessionRef.current || pausedRef.current) return

          const step = nextScanState(scanRef.current, codes)
          scanRef.current = step.state
          if (step.read) {
            // Okuma kabul edildi: tarama DURUYOR. Kamera kararı ekranın.
            pausedRef.current = true
            const now = performance.now()
            onReadRef.current({
              barcode: step.read.rawValue,
              format: step.read.format,
              readMs: now - startedAtRef.current,
              frameMs: now - frameStart,
            })
            return
          }
        }
        frameRef.current = requestAnimationFrame(tick)
      }
      frameRef.current = requestAnimationFrame(tick)
    },
    [stop],
  )

  function resetScan() {
    setError(null)
    scanRef.current = INITIAL_SCAN_STATE
    pausedRef.current = false
    startedAtRef.current = performance.now()
  }

  async function start() {
    resetScan()
    // Güvenli olmayan bağlamda (düz http, yerel ağ adresi) `mediaDevices`
    // tanımsız geliyor; "desteklemiyor" demek yanlış teşhis olurdu.
    if (!window.isSecureContext) {
      setError('Kamera yalnız güvenli bağlantıda açılır. Sayfayı https:// ile başlayan adresten açın.')
      return
    }
    if (!navigator.mediaDevices?.getUserMedia) {
      setError('Bu tarayıcı kamera erişimini desteklemiyor.')
      return
    }

    sessionRef.current += 1
    const session = sessionRef.current
    setCamera({ status: 'starting' })

    let stream: MediaStream
    try {
      stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: { ideal: 'environment' } },
        audio: false,
      })
    } catch (err) {
      if (session === sessionRef.current) {
        setCamera({ status: 'off' })
        setError(cameraErrorText(err))
      }
      return
    }
    if (session !== sessionRef.current) {
      for (const track of stream.getTracks()) track.stop()
      return
    }

    const video = videoRef.current!
    streamRef.current = stream
    video.srcObject = stream
    try {
      await video.play()
    } catch (err) {
      if (session === sessionRef.current) {
        stop()
        setError(cameraErrorText(err))
      }
      return
    }
    if (session !== sessionRef.current) return

    startedAtRef.current = performance.now()
    setCamera({ status: 'on', size: `${video.videoWidth}×${video.videoHeight}` })
    scan(session)
  }

  /** Okumadan sonra taramaya döner: kamera açıksa aynı akışta, kapalıysa açarak. */
  function resume() {
    if (camera.status !== 'on') {
      void start()
      return
    }
    resetScan()
    scan(sessionRef.current)
  }

  return { videoRef, camera, decoder, error, start, stop, resume }
}
