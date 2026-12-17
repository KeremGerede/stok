'use client'

import { usePathname, useRouter, useSearchParams } from 'next/navigation'
import { useEffect, useRef } from 'react'
import { useGecis } from '@/components/sayfa-gecisi'

/**
 * ============================================================================
 * T258 — STOK LİSTESİNDE YAZARKEN ARAMA
 *
 * Alan formun içindeki sıradan `ara` girdisi: JavaScript yoksa ya da henüz
 * yüklenmediyse Enter ve Filtrele eskisi gibi GET formunu gönderiyor (T19).
 * JavaScript varsa yazma durduktan 300 ms sonra adres `router.replace` ile
 * değişiyor ve sunucu listeyi yeniden çiziyor; sorgu, yetki ve fiyat gizliliği
 * aynı yoldan (`listStock`). Tarayıcıda süzme yok.
 *
 * Adres FORMUN O ANKİ DEĞERLERİNDEN kuruluyor: sonuç, Enter'a basılmış gibi.
 * Adresteki eski süzgeçlerden kurulsaydı, işaretlenip henüz gönderilmemiş bir
 * kutu aramada sessizce yok sayılırdı. `atla` formda olmadığı için sayfalama
 * kendiliğinden sıfırlanıyor.
 *
 * `replace`, `push` değil: her duraklama geçmişe bir kayıt eklese geri tuşu
 * "vid", "vi", "v" aramalarında dolaşırdı. `scroll: false`: varsayılan davranış
 * sayfayı başa kaydırır, tabloyu okuyan kullanıcı yerini kaybeder.
 *
 * Form alanları denetimsiz (uncontrolled): sunucudan dönen eski bir cevap
 * kullanıcının o an yazdığını ezemiyor. Bedeli şu: adres DIŞARIDAN değişince
 * (Temizle, geri tuşu, başka bir bağlantı) React kirli alanları güncellemiyor.
 * Eşitlenmeseydi Temizle'den sonra kutu işaretli görünür, sonraki yazmada da
 * adrese geri girerdi; bekleyen arama da 300 ms sonra eski metni geri
 * getirirdi. Bu yüzden dış değişiklikte bekleyen arama iptal ediliyor ve form
 * adresten yeniden dolduruluyor. Dış değişiklik, bileşenin en son istediği
 * adresle karşılaştırılarak ayırt ediliyor: Next yeni gezinme gelince
 * eskisini bırakıyor, yani bizim isteğimizden sonra görülen başka bir adres
 * bizim değildir.
 * ============================================================================
 */

const DEBOUNCE_MS = 300

/** Formu adresteki değerlerle doldurur; formun tek doğru kaynağı adres. */
function fillFromQuery(form: HTMLFormElement, query: URLSearchParams) {
  for (const el of Array.from(form.elements)) {
    if (el instanceof HTMLInputElement && el.type === 'checkbox') {
      el.checked = query.get(el.name) === el.value
    } else if (el instanceof HTMLInputElement || el instanceof HTMLSelectElement) {
      if (el.name) el.value = query.get(el.name) ?? ''
    }
  }
}

/** Bekleyen aramayı iptal eder. Bileşen dışında: efektlere bağımlılık olarak girmesin. */
function cancelPending(timer: { current: number | undefined }) {
  window.clearTimeout(timer.current)
  timer.current = undefined
}

export function SearchField({
  defaultValue,
  className = 'mt-1 h-14 w-full rounded-control border border-line-control bg-surface px-3 text-base',
}: {
  defaultValue: string
  /** Görünüm sayfanın; davranış (adres, iptal, eşitleme) burada tek yerde. */
  className?: string
}) {
  const router = useRouter()
  const pathname = usePathname()
  const current = useSearchParams().toString()
  const inputRef = useRef<HTMLInputElement>(null)
  const timerRef = useRef<number | undefined>(undefined)
  // Zamanlayıcı geç tetiklenebilir; karşılaştırma o anki adresle yapılmalı.
  const currentRef = useRef(current)
  const seenRef = useRef(current)
  // Bileşenin en son `replace` ettiği sorgu; adres buna eşitse değişiklik bizim.
  const requestedRef = useRef<string | null>(null)
  const { cikiyor } = useGecis()

  // Raydan başka sayfaya geçiş başladıysa bekleyen arama iptal. Ray, gezinmeyi
  // çıkış animasyonu bitene kadar (~170 ms) bekletiyor; bileşen o süre boyunca
  // takılı kalıyor ve sökülünce çalışan iptal geç kalıyor. İptal edilmeseydi
  // 300 ms dolunca eski sayfada `router.replace` açılır, kullanıcının
  // istediği sayfaya gidişle yarışırdı (T258 E2E'si bunu yakaladı).
  useEffect(() => {
    if (cikiyor) cancelPending(timerRef)
  }, [cikiyor])

  // Enter ya da Filtrele formu gönderince bekleyen arama iptal: aynı sorgu için
  // ikinci bir gezinme açılmasın. Sayfadan ayrılırken de zamanlayıcı kalmasın.
  useEffect(() => {
    const form = inputRef.current?.form
    const onSubmit = () => cancelPending(timerRef)
    form?.addEventListener('submit', onSubmit)
    return () => {
      form?.removeEventListener('submit', onSubmit)
      cancelPending(timerRef)
    }
  }, [])

  useEffect(() => {
    currentRef.current = current
    // İlk çizimde dokunulmuyor: hidrasyondan önce yazılan metin silinmesin.
    if (current === seenRef.current) return
    seenRef.current = current
    if (current === requestedRef.current) return
    cancelPending(timerRef)
    requestedRef.current = null
    const form = inputRef.current?.form
    if (form) fillFromQuery(form, new URLSearchParams(current))
  }, [current])

  function search() {
    timerRef.current = undefined
    const form = inputRef.current?.form
    if (!form) return
    const query = new URLSearchParams()
    for (const [name, value] of new FormData(form)) {
      const text = typeof value === 'string' ? value.trim() : ''
      if (text !== '') query.set(name, text)
    }
    const next = query.toString()
    // Yalnız boşluk eklendi ya da aynı metne dönüldü: liste zaten bu ya da yolda.
    // Hedef, yoldaki istek varsa o; adresle karşılaştırılsaydı "vid" yoldayken
    // "vi"ye dönüş atlanır, ekranda "vid" sonucu kalırdı.
    if (next === (requestedRef.current ?? currentRef.current)) return
    requestedRef.current = next
    router.replace(next ? `${pathname}?${next}` : pathname, { scroll: false })
  }

  return (
    <input
      ref={inputRef}
      id="stok-ara"
      name="ara"
      type="search"
      defaultValue={defaultValue}
      // Barkod tam eşleşmeyle (T211, `stockSearchCondition`).
      placeholder="Ürün adı, stok kodu veya barkod"
      onChange={() => {
        cancelPending(timerRef)
        timerRef.current = window.setTimeout(search, DEBOUNCE_MS)
      }}
      /* 56 px: eldivenli elle basılabilmeli (PLAN.md Bölüm 11). */
      className={className}
    />
  )
}
