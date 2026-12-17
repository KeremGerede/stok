'use client'

import { useReducedMotion } from 'motion/react'
import { usePathname, useRouter } from 'next/navigation'
import { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react'

/**
 * ============================================================================
 * SAYFA ÇIKIŞI + ANINDA KAYAN GÖSTERGE — v2 H6 / H11 (design/v2/TASARIM.md)
 *
 * App Router eski sayfayı yenisi hazır olunca ağaçtan anında söküyor;
 * çıkışı oynatacak bir an kalmıyor. Videoda ise tıklanınca gösterge HEMEN
 * kayıyor, eski içerik ~0,2 s'de buzlanıp soluyor, yenisi ondan sonra
 * kuruluyor. Bunu yapmanın tek yolu çıkışı GEZİNMEDEN ÖNCE oynatmak: ray
 * bağlantısı tıklamayı yakalıyor, çıkış başlıyor, 170 ms sonra
 * `router.push`.
 *
 * Bedel her ray tıklamasına 170 ms. Kabul edildi, çünkü:
 *  - Gösterge tıklamayla AYNI karede kayıyor; geri bildirim gecikmiyor,
 *    yalnız sayfa değişimi gecikiyor.
 *  - Bağlantı zaten önceden getirilmiş (`Link` prefetch); `push` bekleme
 *    süresince ağ da boşta durmuyor, iskelet geldiğinde hazır.
 *  - `prefers-reduced-motion` açıkken yakalama YOK, gezinme anında.
 *
 * SEÇİLMEYEN (denenmedi): View Transitions API (Next'te
 * `experimental.viewTransition`). Eski sayfanın anlık görüntüsüyle çıkışı
 * gecikmesiz yapabilirdi, ama Next'te deneysel bayrak ve geçiş boyunca
 * sayfa donmuş bir resim; barkod okuyucunun o anda yazdığı tuşların nereye
 * gittiği belirsizleşiyor. Bayrak kararlı olunca yeniden bakılabilir.
 *
 * YALNIZ RAY VE ALT ÇUBUK. Sayfa içindeki bağlantılar (Tümü, satırlar, Ctrl+K)
 * yakalanmıyor; onlar bugünkü gibi buzdan çözülen girişle açılıyor. Her
 * bağlantıya 170 ms eklemek, tablodan satıra geçen depo çalışanını
 * yavaşlatırdı.
 * ============================================================================
 */

/** Çıkışın süresi; `globals.css` `.gecis-icerik[data-cikis]` geçişiyle eş. */
const CIKIS_MS = 170
/**
 * Gezinme bir sebeple adresi değiştirmezse (aynı yola yönlenme, ağ hatası)
 * içerik buzlu kalmasın diye emniyet. Normal gezinme bundan çok önce biter.
 */
const EMNIYET_MS = 4000

interface Gecis {
  /** Tıklandığı andaki yol; adres değişene kadar çıkış sürüyor. */
  from: string
  to: string
}

interface GecisApi {
  /** Göstergenin durması gereken yol: çıkış sürerken HEDEF, sonra gerçek adres. */
  gorunenYol: string
  cikiyor: boolean
  baslat: (e: React.MouseEvent<HTMLAnchorElement>, href: string) => void
}

const GecisContext = createContext<GecisApi | null>(null)

export function GecisSaglayici({ children }: { children: React.ReactNode }) {
  const pathname = usePathname()
  const router = useRouter()
  const reduce = useReducedMotion()
  const [gecis, setGecis] = useState<Gecis | null>(null)
  const zamanlayici = useRef<ReturnType<typeof setTimeout>[]>([])

  const temizle = useCallback(() => {
    for (const t of zamanlayici.current) clearTimeout(t)
    zamanlayici.current = []
  }, [])

  // Adres değişti: yeni sayfa geldi. Çıkış durumu TÜRETİLMİŞ (aşağıda
  // `pathname === gecis.from`), yani yeni sayfa ilk karesinden itibaren
  // buzsuz çiziliyor; bu efekt yalnız artığı topluyor. Efektte temizlemek
  // tek başına yetmezdi: yeni içerik bir kare buzlu görünürdü.
  useEffect(() => {
    if (gecis && pathname !== gecis.from) {
      temizle()
      setGecis(null)
    }
  }, [pathname, gecis, temizle])

  useEffect(() => temizle, [temizle])

  const baslat = useCallback(
    (e: React.MouseEvent<HTMLAnchorElement>, href: string) => {
      // Yeni sekme, indirme, orta tık: tarayıcının işi, karışma.
      if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) {
        return
      }
      if (reduce || href === pathname) return
      e.preventDefault()
      temizle()
      setGecis({ from: pathname, to: href })
      zamanlayici.current.push(
        setTimeout(() => router.push(href), CIKIS_MS),
        setTimeout(() => setGecis(null), EMNIYET_MS),
      )
    },
    [pathname, reduce, router, temizle],
  )

  const cikiyor = gecis !== null && pathname === gecis.from
  const api: GecisApi = {
    gorunenYol: cikiyor ? gecis.to : pathname,
    cikiyor,
    baslat,
  }
  return <GecisContext.Provider value={api}>{children}</GecisContext.Provider>
}

/**
 * Bağlam dışında (ör. kabuksuz bir test sayfasında) gezinme yine çalışsın:
 * yakalama yok, gösterge gerçek adreste.
 */
export function useGecis(): GecisApi {
  const pathname = usePathname()
  return (
    useContext(GecisContext) ?? {
      gorunenYol: pathname,
      cikiyor: false,
      baslat: () => {},
    }
  )
}

/** `<main>`in içindeki sarmalayıcı: çıkış sürerken buzlanıp soluyor. */
export function GecisIcerik({ children }: { children: React.ReactNode }) {
  const { cikiyor } = useGecis()
  return (
    <div className="gecis-icerik" data-cikis={cikiyor ? '' : undefined} aria-busy={cikiyor || undefined}>
      {children}
    </div>
  )
}
