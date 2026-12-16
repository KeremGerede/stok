import { type DashboardCardId, type Unit, UNITS, formatQty, reasonLabel } from '@stok/shared'
import type { MovementReason } from '@stok/shared'
import { type StockPage, actorCan, dashboardSummary, getDashboardLayout, listMovements, listStock } from '@stok/core'
import { appDb } from '@stok/db'
import Link from 'next/link'
import { Fragment } from 'react'
import { redirect } from 'next/navigation'
import { ActivityChart } from '@/components/activity-chart'
import { Badge, stockStatus } from '@/components/badge'
import { CategoryDonut } from '@/components/category-donut'
import { EmptyState } from '@/components/empty-state'
import { HarfHarf, harfSayisi } from '@/components/harf-harf'
import { KpiCard } from '@/components/kpi-card'
import { ProductThumb } from '@/components/product-cell'
import { formatMoney } from '@/lib/format'
import { currentActor } from '@/server/session'
import { ResetDoneNotice } from '../ayarlar/reset-data'

/**
 * ============================================================================
 * T18 / T71 — YÖNETİCİ PANELİ · v2 pilot sayfası (design/v2/TASARIM.md)
 *
 * BİLGİ SIRASI DEĞİŞMEDİ:
 *
 *   1. UYARILAR      "bir sorun var mı?"  ← patronun ekrana bakınca
 *                                            sorduğu İLK soru bu
 *   2. ÖZET           KPI satırı
 *   3. GRAFİK         hareket hacmi
 *   4. SON HAREKETLER kim ne yaptı
 *
 * v2'de uyarılar ayrı bir şeritte değil, videodaki KOYU ÜST BANDIN içinde.
 * Bant sayfanın en koyu, en büyük öğesi; göz önce oraya gidiyor, yani
 * "ilk soru"nun cevabı yine ilk okunan şey. Başlıktaki tek kelime de
 * ("sakin" / "dikkat istiyor") aynı cevabı veriyor, rakamlar okunmadan.
 *
 * Grafik stok DEĞERİ değil hareket HACMİ gösteriyor: değerin zaman serisi
 * bir maliyet yöntemi kararına bağlı (U2) ve o karar verilmeden çizilecek
 * her eğri uydurma olurdu. Gerekçe `components/activity-chart.tsx` içinde.
 *
 * Kartlar `--i` sırasıyla kademeli giriyor (H8): önce bant, sonra özet,
 * sonra gövde. Sıra bilgi sırasıyla aynı; animasyon okuma yönünü
 * gösteriyor, ondan bağımsız bir koreografi değil.
 * ============================================================================
 */

/** Kart başlığının sağındaki "Tümü" bağlantısı. Testler adıyla buluyor. */
function TumuLink({ href }: { href: string }) {
  return (
    <Link
      href={href}
      className="ml-auto rounded-full bg-surface-2/80 px-3 py-1 text-[12.5px] font-medium text-accent-soft-ink transition-colors hover:bg-accent-soft"
    >
      Tümü
    </Link>
  )
}

/**
 * Sağ raydaki ürün listesi kartı: "Kritik stok" ve "Stok yok" (T244). İkisi
 * aynı biçimde; ayrı kopyalansaydı biri değişip diğeri eski kalırdı. Liste
 * boşsa kart hiç çizilmiyor. Başlıktaki sayı ilk 5 satır değil, süzgecin
 * toplamı (`/stok` bağlantısıyla aynı küme).
 */
function StockListCard({
  label,
  title,
  href,
  page,
  i,
}: {
  label: string
  title: string
  href: string
  page: StockPage
  i: number
}) {
  if (page.rows.length === 0) return null
  return (
    <section
      aria-label={label}
      className="cam-yogun kademe"
      style={{ '--i': i } as React.CSSProperties}
    >
      <div className="flex items-center px-5 pt-4 pb-2">
        <h2 className="font-display text-[17px] font-medium">
          {title} <span className="tabular text-ink-3">({numFmt.format(page.total)})</span>
        </h2>
        <TumuLink href={href} />
      </div>
      <ul className="px-2 pb-2">
        {page.rows.map((row) => {
          const status = stockStatus(Number(row.qty), Number(row.minStock))
          return (
            <li
              key={row.productId}
              className="flex items-center gap-3 rounded-2xl px-3 py-2.5 transition-colors hover:bg-surface-2/70"
            >
              <ProductThumb name={row.name} imageUrl={row.imageUrl} />
              <span className="min-w-0 flex-1">
                <Link
                  href={`/urunler/${row.productId}`}
                  className="block truncate leading-tight font-medium underline-offset-2 hover:underline"
                >
                  {row.name}
                </Link>
                <span className="block font-mono text-[11.5px] leading-tight text-ink-3">
                  {row.sku}
                </span>
              </span>
              <span className="shrink-0 text-right">
                <Badge tone={status.tone}>{status.label}</Badge>
                <span className="tabular mt-1 block text-[12.5px] text-ink-3">
                  {formatQty(row.qty, row.unit as Unit)} / en az{' '}
                  {formatQty(row.minStock, row.unit as Unit)}
                </span>
              </span>
            </li>
          )
        })}
      </ul>
    </section>
  )
}

/** Kullanıcının gününün başlangıcı. "Bugün" sunucunun saat diliminde değil. */
function startOfToday(): Date {
  const now = new Date()
  return new Date(now.getFullYear(), now.getMonth(), now.getDate())
}

const timeFormat = new Intl.DateTimeFormat('tr-TR', { hour: '2-digit', minute: '2-digit' })
const dateFormat = new Intl.DateTimeFormat('tr-TR', { day: 'numeric', month: 'long', weekday: 'long' })
// Sayaç (`components/sayac.tsx`) aynı seçeneklerle sayıyor; son karede iki
// metin birebir aynı olsun diye ondalık sınırı burada da açıkça 0.
const numFmt = new Intl.NumberFormat('tr-TR', { maximumFractionDigits: 0 })

/** Birimin ondalık hassasiyetinde, binlik ayırıcıyla: "1.250", "34,5". */
function qtyText(qty: number, unit: Unit): string {
  return new Intl.NumberFormat('tr-TR', { maximumFractionDigits: UNITS[unit].decimals }).format(qty)
}

/**
 * Toplam stok kartının sayıları (T256, K1-B). Birimler TOPLANMIYOR: büyük sayı
 * ilk birimin (varsa adet) toplamı, öteki birimler alt satırda ayrı. Yalnız
 * adetli ürün varsa tek toplam. Ürün yoksa 0 adet.
 */
function stockTotalParts(totals: { unit: Unit; qty: number }[]) {
  const [main = { unit: 'ADET' as Unit, qty: 0 }, ...rest] = totals
  return {
    qty: main.qty,
    decimals: UNITS[main.unit].decimals,
    value: qtyText(main.qty, main.unit),
    unit: UNITS[main.unit].short,
    others: rest.map((t) => `${qtyText(t.qty, t.unit)} ${UNITS[t.unit].short}`),
  }
}

/** Koyu bant üstündeki uyarı hapı. Renk + ikon + metin birlikte. */
function UyariHap({
  href,
  tone,
  icon,
  children,
}: {
  href?: string
  tone: 'crit' | 'ok' | 'notr'
  icon: React.ReactNode
  children: React.ReactNode
}) {
  const renk = {
    crit: 'bg-crit-soft text-crit-soft-ink',
    ok: 'bg-ok-soft text-ok-soft-ink',
    notr: 'bg-white/10 text-band-ink-2 ring-1 ring-white/15',
  }[tone]
  const cls = `inline-flex min-h-10 items-center gap-2 rounded-full py-1.5 pr-4 pl-2 text-[13.5px] font-semibold ${renk}`
  const ic = (
    <span aria-hidden className="grid size-7 shrink-0 place-items-center rounded-full bg-black/5">
      {icon}
    </span>
  )
  return href ? (
    <Link href={href} className={`${cls} transition hover:brightness-95`}>
      {ic}
      {children}
      <span aria-hidden>→</span>
    </Link>
  ) : (
    <p className={cls}>
      {ic}
      {children}
    </p>
  )
}

const UyariIkon = (
  <svg aria-hidden="true" width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
    <path d="M12 9v4M12 17h.01" />
    <path d="M10.3 3.9 1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0" />
  </svg>
)

/**
 * S8b — özet ızgarası görünen kart sayısına göre (DAT-40). Beş kartın dizgesi
 * bugünküyle birebir aynı; daha az kartta her kırılımda satır dolu kalıyor.
 * nth-child kuralları beş karta göre yazılmıştı: kart gizlenince ızgarada
 * kart boyunda delik açılırdı.
 */
const KPI_GRID: Record<number, string> = {
  5: 'mb-4 grid gap-4 sm:grid-cols-2 sm:[&>*:last-child]:col-span-2 lg:grid-cols-6 lg:[&>*]:col-span-2 lg:[&>*:nth-child(n+4)]:col-span-3 2xl:grid-cols-5 2xl:[&>*]:col-span-1 2xl:[&>*:nth-child(n+4)]:col-span-1',
  4: 'mb-4 grid gap-4 sm:grid-cols-2 2xl:grid-cols-4',
  3: 'mb-4 grid gap-4 sm:grid-cols-2 sm:[&>*:last-child]:col-span-2 lg:grid-cols-3 lg:[&>*:last-child]:col-span-1',
  2: 'mb-4 grid gap-4 sm:grid-cols-2',
  1: 'mb-4 grid gap-4',
}

type BodyColumn = 'left' | 'rail'
/** Gövde kartlarının sütunu; sıra `DASHBOARD_CARDS` sırası (bilgi sırası). */
const BODY_COLUMN: [DashboardCardId, BodyColumn][] = [
  ['hareket-hacmi', 'left'],
  ['son-hareketler', 'left'],
  ['kritik-stok', 'rail'],
  ['stok-yok', 'rail'],
  ['kategori', 'rail'],
]

export default async function DashboardPage() {
  const actor = await currentActor()
  if (!actor) redirect('/giris')

  const db = appDb()
  const [summary, recent, critical, outOfStock, layout] = await Promise.all([
    dashboardSummary(actor, startOfToday(), { db }),
    listMovements(actor, { limit: 8 }, { db }),
    listStock(actor, { onlyCritical: true, limit: 5 }, { db }),
    // Stoğu biten ürünler kritik sayılmıyor (T244, PRD-25): ayrı kart, sayısı
    // `listStock`'un toplamından. Zile ve uyarı şeridine EKLENMİYOR; eşiği 0
    // olan tükenmiş ürünler eskiden zili ve kritik e-postasını dolduruyordu.
    listStock(actor, { onlyOutOfStock: true, limit: 5 }, { db }),
    // Kullanıcının kendi düzeni (DAT-40); kayıt yoksa bugünkü panel.
    getDashboardLayout(actor, { db }),
  ])
  const hidden = new Set<DashboardCardId>(layout.hidden)
  const wide = new Set<DashboardCardId>(layout.wide)

  // Rol değil yetki (C mimarisi, Dilim B). Sağlık kapısı `user:manage`'e bağlı
  // (U6: yetkili çalışana kapalı). Sayıların kapsamı `dashboardSummary`'de
  // `movement:read:all`'dan daralıyor; etiket aynı yetkiden okunmalı.
  const seesHealth = actorCan(actor, 'user:manage')
  const seesAllMovements = actorCan(actor, 'movement:read:all')
  const totals = stockTotalParts(summary.stockTotals)

  // Başlığın tek kelimelik cevabı. Uyarı şeridiyle AYNI iki koşuldan
  // türüyor; ayrı bir kural yazılsaydı başlık "sakin" derken altında
  // kırmızı bir hap durabilirdi.
  // ── S8b: düzen (DAT-40) ──────────────────────────────────────
  // Kartlar bugünkü sırada; gizli kart çizilmiyor. `--i` yalnız görünen
  // kartlardan sayılıyor: varsayılan düzende sayılar bugünküyle aynı (özet
  // 1–5, sol sütun ve ray 6'dan), gizli kart animasyonda boşluk bırakmıyor.
  // Beşinci özet kartını yetki seçiyor; tercih yalnız gösterilen kartın
  // kimliğine bakıyor, fiyat kartını yetkisi olmayana açamıyor.
  const stockValue = summary.stockValue
  const kpis: { id: DashboardCardId; render: (i: number) => React.ReactNode }[] = [
    {
      id: 'urun',
      render: (i) => (
        <KpiCard
          i={i}
          label="Toplam ürün"
          value={numFmt.format(summary.productCount)}
          sayi={{ to: summary.productCount }}
          foot={`${numFmt.format(summary.inStockCount)} tanesi stokta · arşiv hariç`}
          href="/stok"
          icon={
            <svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <path d="m21 16-9 5-9-5V8l9-5 9 5z" />
              <path d="M3.3 7 12 12l8.7-5" />
              <path d="M12 22V12" />
            </svg>
          }
        />
      ),
    },
    {
      id: 'stok',
      // T256: ürün çeşidinden bağımsız toplam miktar. Depolar ve depoya
      // atanmamış stok bir kez (current_stock); transfer değiştirmiyor.
      render: (i) => (
        <KpiCard
          i={i}
          label="Toplam stok"
          value={totals.value}
          sayi={{ to: totals.qty, maxFraction: totals.decimals }}
          unit={totals.unit}
          foot={
            totals.others.length > 0
              ? `Ayrıca ${totals.others.join(' · ')} · birimler ayrı toplanır · arşiv hariç`
              : 'Bütün depolar ve depoya atanmamış stok · arşiv hariç'
          }
          icon={
            <svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <path d="M3 3v18h18" />
              <path d="M7 15h3v3H7zM12 11h3v7h-3zM17 7h3v11h-3z" />
            </svg>
          }
        />
      ),
    },
    {
      id: 'kritik',
      render: (i) => (
        <KpiCard
          i={i}
          label="Kritik seviyede"
          value={numFmt.format(summary.criticalCount)}
          sayi={{ to: summary.criticalCount }}
          unit="ürün"
          tone="crit"
          foot="Eşiğe ya da altına inenler · stok yok hariç"
          href="/stok?kritik=1"
          icon={UyariIkon}
        />
      ),
    },
    {
      id: 'giris',
      // Çalışan için bu sayılar KENDİ hareketleri (dashboardSummary kapsamı
      // daraltıyor). Etiket bunu söylemezse çalışan deponun tamamına
      // bakıyor sanır ve yanlış rakamla konuşur.
      render: (i) => (
        <KpiCard
          i={i}
          label={seesAllMovements ? 'Bugün giriş' : 'Bugün girişleriniz'}
          value={numFmt.format(summary.today.inCount)}
          sayi={{ to: summary.today.inCount }}
          unit="hareket"
          tone="ok"
          foot={`${numFmt.format(summary.today.inQty)} adet mal kabul`}
          icon={
            <svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <path d="M12 5v14" />
              <path d="m19 12-7 7-7-7" />
            </svg>
          }
        />
      ),
    },
    // Stoktaki değer YALNIZCA fiyat yetkisi olana. `stockValue`
    // tanımsızsa alan hiç konulmamış demek (core: price:read).
    // Yerine çalışan için bugünün çıkışı gösteriliyor — boş kart
    // bırakmak ızgarada delik açardı.
    stockValue !== undefined
      ? {
          id: 'deger',
          render: (i) => (
            <KpiCard
              i={i}
              label="Stoktaki değer"
              value={`${formatMoney(stockValue)} ₺`}
              sayi={{ to: stockValue, minFraction: 2, maxFraction: 2, suffix: ' ₺' }}
              tone="warn"
              // Fiyatsız stoklu ürün varsa toplam EKSİK (PRC-12): alt satır bunu
              // söylemeseydi kullanıcı bu sayıyı stoğun tamamının değeri sanardı.
              foot={
                summary.unpricedStockCount ? (
                  <span className="font-medium text-warn">
                    Yalnız alış fiyatı bilinen ürünler · {numFmt.format(summary.unpricedStockCount)} stoklu ürünün
                    alış fiyatı yok, toplama dahil değil
                  </span>
                ) : (
                  'Adet × alış fiyatı · bugünkü durum'
                )
              }
              icon={
                <svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M12 2v20" />
                  <path d="M17 6H9.5a3.5 3.5 0 0 0 0 7h5a3.5 3.5 0 0 1 0 7H6" />
                </svg>
              }
            />
          ),
        }
      : {
          id: 'cikis',
          render: (i) => (
            <KpiCard
              i={i}
              label="Bugün çıkışlarınız"
              value={numFmt.format(summary.today.outCount)}
              sayi={{ to: summary.today.outCount }}
              unit="hareket"
              tone="crit"
              foot={`${numFmt.format(summary.today.outQty)} adet çıkış`}
              icon={
                <svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M12 19V5" />
                  <path d="m5 12 7-7 7 7" />
                </svg>
              }
            />
          ),
        },
  ]
  const visibleKpis = kpis.filter((k) => !hidden.has(k.id))

  const bodyCards: Record<string, (i: number) => React.ReactNode> = {
    'hareket-hacmi': (i) => (
          <section
            aria-label="Hareket hacmi"
            className="cam kademe"
            style={{ '--i': i } as React.CSSProperties}
          >
            <div className="flex items-center gap-3 px-5 pt-4 pb-1">
              <h2 className="font-display text-[17px] font-medium">Hareket hacmi</h2>
              <span className="text-[12.5px] text-ink-3">son 14 gün</span>
              <TumuLink href="/hareketler" />
            </div>
            <div className="overflow-x-auto px-5 pt-2 pb-4">
              <div className="min-w-[560px]">
                <ActivityChart days={summary.activity} />
              </div>
            </div>
          </section>
    ),
    'son-hareketler': (i) => (
          <section
            aria-label="Son hareketler"
            className="cam-yogun kademe"
            style={{ '--i': i } as React.CSSProperties}
          >
            <div className="flex items-center px-5 pt-4 pb-2">
              <h2 className="font-display text-[17px] font-medium">Son hareketler</h2>
              <TumuLink href="/hareketler" />
            </div>

            {recent.length === 0 ? (
              // Boş liste de bir eylem sunuyor (Kural 09): panelde durup
              // "hareket yok" demek, kullanıcıyı çıkmaz sokakta bırakmak.
              <EmptyState
                title="Henüz hareket yok"
                description="İlk mal kabulünü veya satışı girdiğinizde son hareketler burada listelenir."
                action={{ href: '/hareket', label: 'Giriş / Çıkış gir' }}
              />
            ) : (
              <div className="overflow-x-auto px-2 pb-2">
                <table className="w-full min-w-[560px] text-[13.5px]">
                  <thead>
                    <tr className="text-left text-[11.5px] tracking-wide text-ink-3 uppercase">
                      <th className="px-3 py-2 font-semibold">Saat</th>
                      <th className="px-3 py-2 font-semibold">Kullanıcı</th>
                      <th className="px-3 py-2 text-right font-semibold">Miktar</th>
                      <th className="px-3 py-2 font-semibold">Ürün</th>
                      <th className="px-3 py-2 font-semibold">İşlem</th>
                    </tr>
                  </thead>
                  <tbody>
                    {recent.map((m) => (
                      <tr key={m.id} className="border-t border-line/70 transition-colors hover:bg-surface-2/60">
                        <td className="tabular px-3 py-2.5 whitespace-nowrap text-ink-2">
                          {timeFormat.format(m.createdAt)}
                        </td>
                        <td className="px-3 py-2.5 whitespace-nowrap">{m.userName}</td>
                        {/* İşaret metinde de var: renk tek başına anlam taşımıyor. */}
                        <td
                          className={`tabular px-3 py-2.5 text-right font-semibold whitespace-nowrap ${
                            m.delta > 0 ? 'text-ok' : 'text-crit'
                          }`}
                        >
                          {m.delta > 0 ? '↑ +' : '↓ '}
                          {formatQty(Math.abs(m.delta), 'ADET').replace(' adet', '')}
                        </td>
                        <td className="px-3 py-2.5">{m.productName}</td>
                        <td className="px-3 py-2.5 whitespace-nowrap text-ink-2">
                          {reasonLabel(m.reason as MovementReason)}
                          {/* Geri alınmış hareket geçerli bir işlem gibi okunmasın (T127). */}
                          {m.reversedBy ? ' · geri alındı' : null}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>
    ),
    'kritik-stok': (i) => (
          <StockListCard
            i={i}
            label="Kritik ürünler"
            title="Kritik stok"
            href="/stok?kritik=1"
            page={critical}
          />
    ),
    'stok-yok': (i) => (
          <StockListCard
            i={i}
            label="Stoğu olmayan ürünler"
            title="Stok yok"
            href="/stok?stokyok=1"
            page={outOfStock}
          />
    ),
    kategori: (i) =>
          summary.categories.length > 0 ? (
            <section
              aria-label="Kategori dağılımı"
              className="cam kademe"
              style={{ '--i': i } as React.CSSProperties}
            >
              <h2 className="px-5 pt-4 pb-1 font-display text-[17px] font-medium">
                Kategori dağılımı
              </h2>
              <div className="px-5 pt-2 pb-5">
                <CategoryDonut slices={summary.categories} />
              </div>
            </section>
          ) : null,
  }
  const bodyStart = 1 + visibleKpis.length
  const shown = BODY_COLUMN.filter(([id]) => !hidden.has(id))
  const left = shown.filter(([id, col]) => col === 'left' && !wide.has(id))
  const rail = shown.filter(([id, col]) => col === 'rail' && !wide.has(id))
  const wideCards = shown.filter(([id]) => wide.has(id))
  const column = (cards: typeof shown) => (
    <div className="flex min-w-0 flex-col gap-4">
      {cards.map(([id], n) => (
        <Fragment key={id}>{bodyCards[id]?.(bodyStart + n)}</Fragment>
      ))}
    </div>
  )
  const wideStart = bodyStart + Math.max(left.length, rail.length)

  const sorunVar = summary.criticalCount > 0 || Boolean(summary.failedJobCount)
  const onEk = 'Depo bugün '
  const durum = sorunVar ? 'dikkat istiyor' : 'sakin'

  return (
    <>
      {/* T257: veri temizlendikten sonraki tek seferlik bildirim (reset-data.tsx).
          Bandın ÜSTÜNDE: işlemin sonucu, sayfanın olağan "bugün nasıl" cevabından
          önce okunmalı; bandın içine konsaydı koyu zeminde Notice renkleri
          okunmuyor, altına konsaydı ilk ekranın dışına düşebiliyordu. */}
      <ResetDoneNotice />

      {/* ── 1. UYARILAR — koyu bant ─────────────────────────────── */}
      <div
        className="kademe relative mb-4 overflow-hidden rounded-card bg-band px-5 py-5 text-band-ink shadow-[0_18px_40px_-16px_rgb(43_29_20/0.5)] sm:px-7 sm:py-6"
        style={{ '--i': 0 } as React.CSSProperties}
      >
        {/* Bandın içindeki karamel parıltı: koyu yüzey düz kalınca cam
            kartların yanında delik gibi görünüyordu. Süs, bilgi taşımıyor. */}
        <span
          aria-hidden
          className="pointer-events-none absolute -top-24 -right-16 size-72 rounded-full bg-[radial-gradient(circle,rgb(226_176_122/0.28),transparent_65%)]"
        />
        <div className="relative flex flex-wrap items-start gap-x-6 gap-y-4">
          <div className="min-w-0 flex-1">
            <p className="text-[13px] text-band-ink-2 first-letter:uppercase">
              {dateFormat.format(new Date())}
            </p>
            <h2 className="mt-1 font-display text-[28px] leading-tight font-medium tracking-tight sm:text-[32px]">
              <HarfHarf text={onEk.trimEnd()} />{' '}
              <HarfHarf
                text={durum}
                start={harfSayisi(onEk)}
                className="font-vurgu text-[1.12em] font-normal text-band-accent italic"
              />
            </h2>
            <p className="mt-1.5 text-[14px] text-band-ink-2">
              {seesAllMovements ? 'Bugün' : 'Bugün sizin'} {numFmt.format(summary.today.inCount)} giriş,{' '}
              {numFmt.format(summary.today.outCount)} çıkış hareketi
            </p>
          </div>

          <Link
            href="/hareket"
            className="inline-flex h-12 items-center gap-2 rounded-full bg-accent px-5 font-semibold text-accent-ink shadow-[0_8px_24px_-8px_rgb(156_99_50/0.8)] transition hover:brightness-110"
          >
            <svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round">
              <path d="M12 5v14M5 12h14" />
            </svg>
            Hareket gir
          </Link>
        </div>

        <section aria-label="Uyarılar" className="relative mt-5 flex flex-wrap gap-2">
          {summary.criticalCount > 0 ? (
            <UyariHap href="/stok?kritik=1" tone="crit" icon={UyariIkon}>
              {summary.criticalCount} ürün kritik seviyede
            </UyariHap>
          ) : (
            // Boş durum OLUMLU: "hiç kritik ürün yok" değil, "her şey yolunda".
            <UyariHap
              tone="ok"
              icon={
                <svg aria-hidden="true" width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M20 6 9 17l-5-5" />
                </svg>
              }
            >
              Kritik seviyede ürün yok
            </UyariHap>
          )}

          {summary.failedJobCount ? (
            // KRİTİK AÇIK G4: rapor gönderilemediyse yönetici bunu panelde görür.
            <UyariHap
              href="/saglik"
              tone="crit"
              icon={
                <svg aria-hidden="true" width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M12 9v4M12 17h.01" />
                  <circle cx="12" cy="12" r="10" />
                </svg>
              }
            >
              {summary.failedJobCount} arka plan işi başarısız oldu
            </UyariHap>
          ) : seesHealth ? (
            // Sağlık AYRINTISI kendi sayfasında (invariant taraması pahalı);
            // panelde sadece kapı duruyor.
            <UyariHap
              href="/saglik"
              tone="notr"
              icon={
                <svg aria-hidden="true" width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M22 12h-4l-3 9L9 3l-3 9H2" />
                </svg>
              }
            >
              Sistem sağlığını kontrol et
            </UyariHap>
          ) : null}
        </section>
      </div>

      {/* ── 2. ÖZET ─────────────────────────────────────────────── */}
      {/* Beş kart: geniş ekranda tek satır. Arada 6 sütunlu ızgarada 3 + 2
          (ilk üçü 2'şer, son ikisi 3'er sütun): 3 sütunda ikinci satırın
          sonunda kart boyunda bir delik kalıyordu. Daha az kartta `KPI_GRID`. */}
      {visibleKpis.length > 0 ? (
        <section aria-label="Özet" className={KPI_GRID[visibleKpis.length]}>
          {visibleKpis.map((k, n) => (
            <Fragment key={k.id}>{k.render(n + 1)}</Fragment>
          ))}
        </section>
      ) : null}

      {/* ── 3–4. GÖVDE ve SAĞ RAY ──────────────────────────────── */}
      {/* İki bağımsız sütun; biri boşalırsa öbürü tam genişlikte. Geniş kartlar
          sütunların altında tam genişlikte: iki sütuna yayılan kart sütunları
          birbirine bağlar, varsayılan görünüm bozulurdu (K-S8b-1). */}
      {left.length > 0 && rail.length > 0 ? (
        <div className="grid gap-4 xl:grid-cols-[2fr_1fr] xl:items-start">
          {column(left)}

          {/* ── SAĞ RAY ───────────────────────────────────────────── */}
          {column(rail)}
        </div>
      ) : left.length > 0 || rail.length > 0 ? (
        column(left.length > 0 ? left : rail)
      ) : null}

      {wideCards.length > 0 ? (
        // Üstte sütun yoksa özet ya da bant zaten alt boşluğunu bırakıyor; çift
        // boşluk kalmasın.
        <div className={`${left.length + rail.length > 0 ? 'mt-4 ' : ''}flex min-w-0 flex-col gap-4`}>
          {wideCards.map(([id], n) => (
            <Fragment key={id}>{bodyCards[id]?.(wideStart + n)}</Fragment>
          ))}
        </div>
      ) : null}
    </>
  )
}
