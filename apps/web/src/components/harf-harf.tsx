import { Fragment } from 'react'

/**
 * Harf harf beliren metin — v2 H4.
 *
 * Sunucu bileşeni: animasyon CSS'te (`.harf`), hidrasyon beklenmiyor.
 *
 * Ekran okuyucu metni BİR KEZ, bütün olarak duyuyor (`sr-only`); harf
 * kutuları `aria-hidden`. Tersi olsaydı bazı okuyucular her harfi ayrı öğe
 * sayıp "D, e, p, o" diye hecelerdi.
 *
 * Harfler KELİME kutusunun içinde: her harf `inline-block` olduğu için
 * tarayıcı aralarından satır kırabiliyor. Kelime `nowrap` sarılmasaydı
 * dar ekranda "Dep-o" gibi ortadan bölünürdü.
 */
export function HarfHarf({
  text,
  start = 0,
  className,
}: {
  text: string
  /** Bu parçanın ilk harfinin gecikme sırası; ardışık parçalar akışı sürdürsün diye. */
  start?: number
  className?: string
}) {
  // Her harf metindeki MUTLAK sırasını (`n`) taşıyor: hem gecikme adımı
  // hem anahtar o. Boşluk da bir adım tüketiyor, akış kelime aralarında
  // bir an duruyor gibi görünsün diye.
  let n = start
  const words = text.split(' ').map((word) => {
    // Kelimenin anahtarı başladığı sıra; çift boşluktan doğan boş kelime
    // de bir adım tükettiği için iki anahtar hiç çakışmıyor.
    const first = n
    const letters = [...word].map((ch) => ({ ch, n: n++ }))
    n++
    return { first, letters }
  })
  return (
    <span className={className}>
      <span className="sr-only">{text}</span>
      <span aria-hidden>
        {words.map((word, w) => (
          <Fragment key={word.first}>
            <span className="inline-block whitespace-nowrap">
              {word.letters.map((l) => (
                <span key={l.n} className="harf" style={{ '--h': l.n } as React.CSSProperties}>
                  {l.ch}
                </span>
              ))}
            </span>
            {/* Boşluk kelime kutusunun DIŞINDA ve düz metin: satır ancak
                burada kırılabilsin. */}
            {w === words.length - 1 ? null : ' '}
          </Fragment>
        ))}
      </span>
    </span>
  )
}

/** Bir metnin kaç gecikme adımı tükettiği; ardından gelen parçanın `start`ı. */
export function harfSayisi(text: string): number {
  return [...text].length
}
