import Link from 'next/link'
import { Sayac, type SayacSayi } from './sayac'

/**
 * ============================================================================
 * KPI KARTI — T70 (tasarım incelemesi, karar TD1)
 *
 * Referans görselin en belirgin öğesi: etiket + büyük sayı + sağ üstte tint
 * zeminli ikon karesi + altta değişim satırı.
 *
 * SAYI 34 px VE `tabular-nums` (v2: videodaki gibi daha büyük, daha ince).
 * Tabular rakam olmadan "1.248" ile "987" farklı genişlikte basılır ve
 * kartlar yan yana dururken sayılar hizasız görünür; sayma sırasında da
 * rakam genişliği oynar ve sayı titrer.
 *
 * v2: cam kart, kademeli giriş (H8), üzerine gelince yükselme (H13), sayı
 * sayma (H5). Değerler design/v2/TASARIM.md.
 *
 * BİRİM VE KAPSAM SAYININ YANINDA. Yalnız bir rakam yorumsuz kalıyor:
 * "24" mü ürün mü hareket mi, bugün mü toplam mı? `unit` ve `foot` bunu
 * söylemek için var, süs için değil.
 *
 * GRADIENT YOK. Görselin kartlarında da yok; ikon karesinde tint dolgu var
 * ve metin o dolgunun üstünde durmuyor. Metin taşıyan hiçbir yüzeye gradient
 * konmuyor, çünkü kontrast konuma göre değişir.
 * ============================================================================
 */

export type KpiTone = 'accent' | 'ok' | 'warn' | 'crit'

const ICON_BG: Record<KpiTone, string> = {
  accent: 'bg-accent-soft text-accent-soft-ink',
  ok: 'bg-ok-soft text-ok-soft-ink',
  warn: 'bg-warn-soft text-warn-soft-ink',
  crit: 'bg-crit-soft text-crit-soft-ink',
}

const NUM_TONE: Record<KpiTone, string> = {
  accent: 'text-ink',
  ok: 'text-ok',
  warn: 'text-warn',
  crit: 'text-crit',
}

export function KpiCard({
  label,
  value,
  unit,
  foot,
  tone = 'accent',
  icon,
  href,
  sayi,
  i = 0,
}: {
  label: string
  /** Biçimlenmiş hâli. Biçimlendirme çağıranda: para, adet ve sayı farklı. */
  value: string
  /** Sayının yanındaki küçük birim ("ürün", "hareket"). */
  unit?: string
  /** Alt satır. Kapsamı söylüyor ("dünden beri", "arşiv hariç"). */
  foot?: React.ReactNode
  tone?: KpiTone
  icon: React.ReactNode
  /** Verilirse kart tıklanabilir olur ve ilgili listeye götürür. */
  href?: string
  /**
   * v2 H5: verilirse sayı sıfırdan sayarak gelir. `value` ile AYNI sayıyı ve
   * aynı biçimi tarif etmeli; son karede sayaç metni gerçek metne eşit.
   */
  sayi?: SayacSayi
  /** v2 H8: kademeli girişteki sırası. */
  i?: number
}) {
  const numClass = `tabular mt-2 font-display text-[34px] leading-tight font-medium tracking-tight ${NUM_TONE[tone]}`
  const tail = unit ? <span className="ml-1.5 text-base font-normal text-ink-3">{unit}</span> : null

  // Kartın İLK `<p>`'si büyük sayı: testler kartı etiketinden bulup
  // `locator('p').first()` ile sayıyı okuyor. Sayaç katmanı bu yüzden `p`
  // değil `div` (sayac.tsx).
  const body = (
    <>
      <div className="flex items-start gap-3">
        <span className="text-[13.5px] font-medium text-ink-2">{label}</span>
        <span
          aria-hidden
          className={`ml-auto grid size-[42px] shrink-0 place-items-center rounded-full ${ICON_BG[tone]}`}
        >
          {icon}
        </span>
      </div>

      {sayi ? (
        <Sayac sayi={sayi} className={numClass} tail={tail}>
          {value}
        </Sayac>
      ) : (
        <p className={numClass}>
          {value}
          {tail}
        </p>
      )}

      {foot ? <p className="mt-1.5 text-[12.5px] text-ink-3">{foot}</p> : null}
    </>
  )

  const shell = 'cam kademe kart-yukari p-5'
  const style = { '--i': i } as React.CSSProperties

  // Tıklanabilir kart gerçek bir `<a>`: JavaScript kapalıyken de çalışıyor,
  // orta tıkla yeni sekmede açılıyor ve klavyeyle sıraya giriyor.
  return href ? (
    <Link href={href} className={`${shell} block`} style={style}>
      {body}
    </Link>
  ) : (
    <div className={shell} style={style}>
      {body}
    </div>
  )
}
