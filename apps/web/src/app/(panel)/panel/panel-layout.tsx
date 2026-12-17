import { type DashboardCardId, type DashboardLayout, DEFAULT_DASHBOARD_LAYOUT } from '@stok/shared'
import { Fragment } from 'react'

/**
 * ============================================================================
 * S8 — PANEL YERLEŞİMİ (DAT-40), TEK YER
 *
 * Normal panel (sunucu) ve "Paneli düzenle" önizlemesi (istemci) kartları
 * aynı hesapla yerleştiriyor. Ayrı yazılsaydı önizleme kaydedilecek düzenden
 * farklı görünebilirdi: kullanıcı bir şey görür, kaydettiğinde başka bir şey
 * çıkardı. Bu dosya sunucuya ya da istemciye bağlı hiçbir şey içe aktarmıyor;
 * iki taraf da kullanabiliyor.
 *
 * Kurallar (S8b):
 *   - Bant burada yok: kritik uyarı gizlenemez.
 *   - Sıra sabit (bilgi sırası); tercih yalnız gizleme ve genişlik.
 *   - `--i` yalnız görünen kartlardan: varsayılanda özet 1–5, sol sütun ve
 *     ray 6'dan (bugünkü panel); gizli kart animasyonda boşluk bırakmıyor.
 *   - Özet ızgarası görünen kart sayısına göre: beşli dizge bugünküyle aynı,
 *     daha azında satır dolu (nth-child kuralları beş karta göre yazılmıştı).
 *   - Bir sütun boşalırsa öbürü tam genişlikte; geniş kartlar iki sütunun
 *     altında tam genişlikte (K-S8b-1): iki sütuna yayılan kart sütunları
 *     birbirine bağlar, varsayılan görünüm bozulurdu.
 * ============================================================================
 */

export const KPI_GRID: Record<number, string> = {
  5: 'mb-4 grid gap-4 sm:grid-cols-2 sm:[&>*:last-child]:col-span-2 lg:grid-cols-6 lg:[&>*]:col-span-2 lg:[&>*:nth-child(n+4)]:col-span-3 2xl:grid-cols-5 2xl:[&>*]:col-span-1 2xl:[&>*:nth-child(n+4)]:col-span-1',
  4: 'mb-4 grid gap-4 sm:grid-cols-2 2xl:grid-cols-4',
  3: 'mb-4 grid gap-4 sm:grid-cols-2 sm:[&>*:last-child]:col-span-2 lg:grid-cols-3 lg:[&>*:last-child]:col-span-1',
  2: 'mb-4 grid gap-4 sm:grid-cols-2',
  1: 'mb-4 grid gap-4',
}

type BodyColumn = 'left' | 'rail'
/** Gövde kartlarının sütunu; sıra `DASHBOARD_CARDS` sırası (bilgi sırası). */
export const BODY_COLUMN: [DashboardCardId, BodyColumn][] = [
  ['hareket-hacmi', 'left'],
  ['son-hareketler', 'left'],
  ['kritik-stok', 'rail'],
  ['stok-yok', 'rail'],
  ['kategori', 'rail'],
]

export interface PlacedCard {
  id: DashboardCardId
  /** Kademeli giriş sırası (`--i`). */
  i: number
}

export interface PanelArrangement {
  kpis: PlacedCard[]
  left: PlacedCard[]
  rail: PlacedCard[]
  wide: PlacedCard[]
}

/**
 * `kpiIds`: bu kullanıcıya gösterilebilen özet kartları, sırayla. Beşinci
 * kartı yetki seçiyor ("deger" ya da "cikis"); tercih fiyat kartını açamaz,
 * çünkü listede olmayan kimlik hiç yerleşmez.
 */
export function arrangePanel(layout: DashboardLayout, kpiIds: DashboardCardId[]): PanelArrangement {
  const hidden = new Set<DashboardCardId>(layout.hidden)
  const wide = new Set<DashboardCardId>(layout.wide)
  const kpis = kpiIds.filter((id) => !hidden.has(id)).map((id, n) => ({ id, i: n + 1 }))
  const start = 1 + kpis.length
  const shown = BODY_COLUMN.filter(([id]) => !hidden.has(id))
  const place = (list: typeof shown, from: number) => list.map(([id], n) => ({ id, i: from + n }))
  const left = place(
    shown.filter(([id, col]) => col === 'left' && !wide.has(id)),
    start,
  )
  const rail = place(
    shown.filter(([id, col]) => col === 'rail' && !wide.has(id)),
    start,
  )
  const wideCards = place(
    shown.filter(([id]) => wide.has(id)),
    start + Math.max(left.length, rail.length),
  )
  return { kpis, left, rail, wide: wideCards }
}

/** Düzenleme önizlemesinde her kart varsayılan yerindeki `--i` ile çiziliyor. */
export function defaultOrder(kpiIds: DashboardCardId[]): Map<DashboardCardId, number> {
  const a = arrangePanel(DEFAULT_DASHBOARD_LAYOUT, kpiIds)
  return new Map([...a.kpis, ...a.left, ...a.rail].map((c) => [c.id, c.i]))
}

/**
 * Yerleşimin işaretlemesi. `card` kimlik ve `--i` alıp kartı veriyor: sunucu
 * kartı o sırayla çiziyor, önizleme hazır kartı denetimleriyle sarıyor.
 */
export function PanelGrid({
  arrangement,
  card,
}: {
  arrangement: PanelArrangement
  card: (id: DashboardCardId, i: number) => React.ReactNode
}) {
  const { kpis, left, rail, wide } = arrangement
  const column = (cards: PlacedCard[]) => (
    <div className="flex min-w-0 flex-col gap-4">
      {cards.map((c) => (
        <Fragment key={c.id}>{card(c.id, c.i)}</Fragment>
      ))}
    </div>
  )
  return (
    <>
      {/* ── 2. ÖZET ─────────────────────────────────────────────── */}
      {/* Beş kart: geniş ekranda tek satır. Arada 6 sütunlu ızgarada 3 + 2
          (ilk üçü 2'şer, son ikisi 3'er sütun): 3 sütunda ikinci satırın
          sonunda kart boyunda bir delik kalıyordu. Daha az kartta `KPI_GRID`. */}
      {kpis.length > 0 ? (
        <section aria-label="Özet" className={KPI_GRID[kpis.length]}>
          {kpis.map((c) => (
            <Fragment key={c.id}>{card(c.id, c.i)}</Fragment>
          ))}
        </section>
      ) : null}

      {/* ── 3–4. GÖVDE ve SAĞ RAY ──────────────────────────────── */}
      {left.length > 0 && rail.length > 0 ? (
        <div className="grid gap-4 xl:grid-cols-[2fr_1fr] xl:items-start">
          {column(left)}

          {/* ── SAĞ RAY ───────────────────────────────────────────── */}
          {column(rail)}
        </div>
      ) : left.length > 0 || rail.length > 0 ? (
        column(left.length > 0 ? left : rail)
      ) : null}

      {wide.length > 0 ? (
        // Üstte sütun yoksa özet ya da bant zaten alt boşluğunu bırakıyor; çift
        // boşluk kalmasın.
        <div className={`${left.length + rail.length > 0 ? 'mt-4 ' : ''}flex min-w-0 flex-col gap-4`}>
          {wide.map((c) => (
            <Fragment key={c.id}>{card(c.id, c.i)}</Fragment>
          ))}
        </div>
      ) : null}
    </>
  )
}
