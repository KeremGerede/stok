'use client'

import { animate, motion, useMotionTemplate, useMotionValue } from 'motion/react'
import { useEffect, useState } from 'react'
import { ACILIS_BAYRAK as BAYRAK } from './acilis-betik'

/**
 * ============================================================================
 * AÇILIŞ PERDESİ — v2 H1–H3 (design/v2/TASARIM.md, referans/a1-*.png)
 *
 * Koyu espresso perde, ortada logo. Logo kenar rayındaki yerine kayar,
 * oradan bir delik açılır ve büyüyerek paneli gösterir.
 *
 * OTURUMDA BİR KEZ, uygulama ilk açıldığında (kabukta duruyor; hangi
 * ekrandan girilirse girilsin). Her panel ziyaretinde 1,4 s'lik bir perde,
 * günde elli kez panele dönen depo çalışanı için animasyon değil bekleme
 * olurdu.
 *
 * BAYRAK PERDE ÇİZİLMEDEN ÖNCE YAZILIYOR. Kök düzendeki satır içi betik
 * (`acilis-betik.ts`) `<html data-acilis>`e "goruldu" ya da "oynuyor"
 * yazıyor; CSS "goruldu"yu görünce perdeyi hiç çizmiyor. Karar React'e
 * kalsaydı perde önce bir kare görünür, sonra kaybolurdu: zaten görmüş
 * kullanıcıya her yenilemede koyu bir flaş.
 *
 * Betik yalnızca TAM sayfa yüklemesinde çalışıyor. Bayrak hiç yazılmamışsa
 * bileşen aynı kararı `useEffect` içinde kendisi veriyor.
 *
 * `pointer-events: none` ve `aria-hidden`: perde hiçbir an tıklamayı ya da
 * ekran okuyucuyu engellemiyor. Klavyeyle hızlı gelen kullanıcı perde
 * oynarken bile alttaki bağlantıya gidebiliyor.
 * ============================================================================
 */

export function Acilis() {
  const [bitti, setBitti] = useState(false)
  const r = useMotionValue(0)
  const cx = useMotionValue(50)
  const cy = useMotionValue(50)
  // Delik: merkezde saydam, dışı opak. `r` büyüdükçe panel görünüyor.
  const mask = useMotionTemplate`radial-gradient(circle at ${cx}px ${cy}px, transparent ${r}px, #000 ${r}px)`
  const logoX = useMotionValue(0)
  const logoY = useMotionValue(0)
  const logoScale = useMotionValue(1)
  const logoOpacity = useMotionValue(1)
  const yaziOpacity = useMotionValue(1)

  useEffect(() => {
    const d = document.documentElement
    if (d.dataset.acilis === undefined) {
      // İstemci gezinmesiyle gelindi: betik çalışmadı, kararı burada ver.
      let gorulmus = true
      try {
        gorulmus =
          sessionStorage.getItem(BAYRAK) !== null ||
          matchMedia('(prefers-reduced-motion: reduce)').matches
        if (!gorulmus) sessionStorage.setItem(BAYRAK, '1')
      } catch {
        // sessionStorage kapalı (gizli mod kısıtı): oynatma, perde takılı kalmasın.
      }
      d.dataset.acilis = gorulmus ? 'goruldu' : 'oynuyor'
    }
    if (d.dataset.acilis !== 'oynuyor') {
      setBitti(true)
      return
    }

    // Hedef: kenar rayındaki logo. Telefonda ray yok; sol üst köşe.
    const hedef = document.querySelector('[data-ray-logo]')?.getBoundingClientRect()
    const w = window.innerWidth
    const h = window.innerHeight
    const tx = hedef && hedef.width > 0 ? hedef.left + hedef.width / 2 : 36
    const ty = hedef && hedef.width > 0 ? hedef.top + hedef.height / 2 : 36
    cx.set(tx)
    cy.set(ty)
    // Deliğin bütün ekranı örtmesi için en uzak köşeye mesafe.
    const enUzak = Math.hypot(Math.max(tx, w - tx), Math.max(ty, h - ty))

    // Her çalıştırma sıfırdan başlıyor: StrictMode efekti iki kez çalıştırıyor
    // ve ilk çalıştırma değerleri yarı yolda bırakmış olabilir.
    r.set(0)
    logoX.set(0)
    logoY.set(0)
    logoScale.set(1)
    logoOpacity.set(1)
    yaziOpacity.set(1)

    const calisan: { stop: () => void }[] = []
    const oynat = <T extends { stop: () => void }>(c: T) => {
      calisan.push(c)
      return c
    }
    let iptal = false
    const akis = async () => {
      // 1. Logo ortada bekliyor, yazı sönüyor (videoda 0,5–0,8 s).
      await oynat(animate(yaziOpacity, 0, { duration: 0.3, delay: 0.25 }))
      if (iptal) return
      // 2. Logo raydaki yerine kayıyor ve küçülüyor (~0,3 s).
      await Promise.all([
        oynat(animate(logoX, tx - w / 2, { duration: 0.34, ease: [0.65, 0, 0.35, 1] })),
        oynat(animate(logoY, ty - h / 2, { duration: 0.34, ease: [0.65, 0, 0.35, 1] })),
        oynat(animate(logoScale, 0.62, { duration: 0.34 })),
      ])
      if (iptal) return
      // 3. Dairesel açılma: yavaş başlayıp hızlanıyor (~0,5 s).
      oynat(animate(logoOpacity, 0, { duration: 0.2, delay: 0.12 }))
      await oynat(animate(r, enUzak, { duration: 0.52, ease: [0.64, 0, 0.78, 0] }))
      if (iptal) return
      // Bayrak YALNIZ perde tamamlanınca yazılıyor. Temizlemede yazılsaydı
      // StrictMode'un çift çalıştırması (geliştirmede) perdeyi daha ilk
      // karede kapatırdı; perde yarıda kesilirse de bir sonraki panel
      // ziyaretinde baştan oynuyor, ki doğrusu bu.
      d.dataset.acilis = 'goruldu'
      setBitti(true)
    }
    void akis()
    return () => {
      iptal = true
      for (const c of calisan) c.stop()
    }
  }, [cx, cy, r, logoX, logoY, logoScale, logoOpacity, yaziOpacity])

  return (
    <>
      {bitti ? null : (
        <motion.div
          aria-hidden
          className="acilis-perde pointer-events-none fixed inset-0 z-[70] grid place-items-center"
          style={{
            background:
              'radial-gradient(40% 45% at 50% 50%, rgb(156 99 50 / 0.35), transparent 70%), #1f150e',
            maskImage: mask,
            WebkitMaskImage: mask,
          }}
        >
          <motion.div
            className="flex flex-col items-center gap-3"
            style={{ x: logoX, y: logoY, scale: logoScale, opacity: logoOpacity }}
          >
            <span className="grid size-16 place-items-center rounded-2xl bg-[#e9c9a0] text-[#2b1d14] shadow-[0_0_60px_rgb(226_176_122/0.45)]">
              <svg aria-hidden width="30" height="30" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                <path d="m21 16-9 5-9-5V8l9-5 9 5z" />
                <path d="M3.3 7 12 12l8.7-5" />
                <path d="M12 22V12" />
              </svg>
            </span>
            <motion.span
              className="font-display text-lg tracking-tight text-[#f6eee3]"
              style={{ opacity: yaziOpacity }}
            >
              Stok<span className="text-[#e2b07a]">Takip</span>
            </motion.span>
          </motion.div>
        </motion.div>
      )}
    </>
  )
}
