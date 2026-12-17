'use client'

import { animate, useReducedMotion } from 'motion/react'
import { createContext, useContext, useEffect, useRef, useState } from 'react'

/**
 * ============================================================================
 * SAYI SAYMA — v2 H5 (design/v2/TASARIM.md)
 *
 * GERÇEK SAYI HER AN DOM'DA VE DOĞRU. Sayan görüntü üstüne bindirilmiş,
 * `aria-hidden` ayrı bir katman. Tersi yapılsaydı (gerçek metni 0'dan
 * saydırmak) üç şey bozulurdu:
 *   1. Ekran okuyucu ara değerleri okurdu ("312… 744… 1.248").
 *   2. Kartın metnini okuyan testler sayma bitmeden yanlış sayı görürdü.
 *   3. Sayma yarıda kesilirse (sekme arka plana, JS hatası) ekranda yanlış
 *      bir stok sayısı kalırdı. Bir stok uygulamasında bu süs değil, hata.
 *
 * Sunucu `bekliyor` basıyor: gerçek sayı gizli, sayaç henüz yok. JS hiç
 * gelmezse CSS'teki yedek animasyon 2,5 s sonra gerçek sayıyı açıyor
 * (globals.css `sayac-yedek`), yani sayı kalıcı olarak kaybolmuyor. Sunucu
 * doğrudan gerçek sayıyı gösterseydi hidrasyonda "1.248 → 0 → 1.248"
 * diye bir sıçrama olurdu.
 *
 * Son karede sayacın metni gerçek metinle BİREBİR aynı: aynı
 * `Intl.NumberFormat` seçenekleri. Değiştiğinde katman kalkıyor ve
 * göz bir kayma görmüyor.
 * ============================================================================
 */

export interface SayacSayi {
  to: number
  /** `Intl.NumberFormat` ile aynı anlamda; gerçek metni üreten biçimle eş olmalı. */
  minFraction?: number
  maxFraction?: number
  /** Sayının hemen arkasına yapışık ek (ör. " ₺"). */
  suffix?: string
}

type Durum = 'bekliyor' | 'sayiyor' | 'bitti'

/**
 * S8c: "Paneli düzenle" açılış bittikten sonra `false` veriyor. Kart sütun
 * değiştirince ya da geri eklenince React onu yeniden takıyor; bağlam olmasa
 * sayaç her düzenlemede 0'dan sayardı (açılış animasyonu tekrar oynardı).
 * `false`ken sayaç ilk karede gerçek sayıyla başlıyor, gizli kare yok.
 * Varsayılan `true`: başka hiçbir ekranda davranış değişmiyor.
 */
export const SayacHareket = createContext(true)

export function Sayac({
  sayi,
  className,
  tail,
  children,
}: {
  sayi: SayacSayi
  /** Gerçek `<p>` ile sayaç katmanının ORTAK tipografisi. */
  className: string
  /** Sayının arkasındaki birim öğesi; sayarken de yerinde dursun diye iki katmanda da. */
  tail?: React.ReactNode
  /** Gerçek sayının metni. Sunucuda biçimlendi. */
  children: React.ReactNode
}) {
  const reduce = useReducedMotion()
  const hareket = useContext(SayacHareket)
  const [durum, setDurum] = useState<Durum>(() => (hareket ? 'bekliyor' : 'bitti'))
  const katman = useRef<HTMLSpanElement>(null)

  const { to, minFraction = 0, maxFraction = 0 } = sayi
  const fmt = new Intl.NumberFormat('tr-TR', {
    minimumFractionDigits: minFraction,
    maximumFractionDigits: maxFraction,
  })

  useEffect(() => {
    setDurum(reduce || !hareket || to === 0 ? 'bitti' : 'sayiyor')
  }, [reduce, to, hareket])

  useEffect(() => {
    if (durum !== 'sayiyor') return
    // Biçimleyici efektin İÇİNDE kuruluyor: dışarıdaki `fmt` her render'da
    // yeni nesne; bağımlılık olsaydı her render saymayı baştan başlatırdı.
    const bicim = new Intl.NumberFormat('tr-TR', {
      minimumFractionDigits: minFraction,
      maximumFractionDigits: maxFraction,
    })
    // Açılış perdesi oynuyorsa sayma perde açılınca başlasın: perdenin
    // arkasında biten bir sayma hiç görülmemiş bir animasyon olurdu.
    const perde = document.documentElement.dataset.acilis === 'oynuyor'
    const controls = animate(0, to, {
      duration: 0.9,
      delay: perde ? 1.35 : 0.3,
      ease: [0.22, 1, 0.36, 1],
      onUpdate: (v) => {
        if (katman.current) katman.current.textContent = bicim.format(v)
      },
      onComplete: () => setDurum('bitti'),
    })
    // Sayfa sayma bitmeden terk edilirse ya da `to` değişirse durdur;
    // aksi hâlde sökülmüş bir düğüme yazmaya devam ederdi.
    return () => controls.stop()
  }, [durum, to, minFraction, maxFraction])

  return (
    <div data-sayac={durum} className="relative">
      <p className={`sayac-gercek ${className}`}>
        {children}
        {tail}
      </p>
      {durum === 'sayiyor' ? (
        <div aria-hidden className={`pointer-events-none absolute inset-0 ${className}`}>
          <span ref={katman}>{fmt.format(0)}</span>
          {sayi.suffix}
          {tail}
        </div>
      ) : null}
    </div>
  )
}
