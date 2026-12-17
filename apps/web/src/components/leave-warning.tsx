'use client'

import { useEffect } from 'react'
import { useFormStatus } from 'react-dom'

/**
 * ============================================================================
 * T263 — KAYIT SÜRERKEN SAYFADAN AYRILMA UYARISI
 *
 * Stok hareketinin idempotency anahtarı sayfa ya da pencere çizilirken
 * üretiliyor (D-1.3). Kayıt sürerken sayfa yenilenir ya da sekme kapanırsa
 * sunucu hareketi yine yazabiliyor; yeni sayfa YENİ anahtar getiriyor ve
 * kullanıcı "kaydedilmedi" sanıp aynı işlemi yeniden girerse kapı ikinciyi
 * yutamıyor: defterde mükerrer hareket.
 *
 * Bu yalnız tarayıcı düzeyindeki ayrılmayı (yenileme, sekme kapatma, adres
 * çubuğu) uyarıyor. Uygulama içi bağlantılar ve geri tuşu `beforeunload`
 * tetiklemiyor; onları engellemek kullanıcı kararıyla kapsam dışı (T264).
 * Tarayıcılar uyarıyı yalnız sayfayla etkileşmiş kullanıcıya gösteriyor; bu
 * bir güvence değil, son bir hatırlatma.
 *
 * Anahtarı `sessionStorage`'da saklamak elendi: taslakla eşleme hatası gerçek
 * ikinci hareketi sessizce yutabilirdi (kullanıcı kararı 2026-12-04).
 * ============================================================================
 */
export function useLeaveWarning(active: boolean) {
  useEffect(() => {
    if (!active) return
    const warn = (event: BeforeUnloadEvent) => {
      event.preventDefault()
      // Eski Chromium sürümleri yalnız `returnValue` ile soruyor.
      event.returnValue = ''
    }
    window.addEventListener('beforeunload', warn)
    return () => window.removeEventListener('beforeunload', warn)
  }, [active])
}

/**
 * Sunucu eylemine giden formların (`/hareket`, depoya atama, transfer) içine
 * konuyor: `useFormStatus` yalnız formun içinde çizilen bileşende çalışıyor.
 * Gönderim bitip yönlendirme gelince uyarı kalkıyor.
 */
export function LeaveWarningWhileSubmitting() {
  const { pending } = useFormStatus()
  useLeaveWarning(pending)
  return null
}
