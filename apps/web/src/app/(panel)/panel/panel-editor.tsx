'use client'

import { DASHBOARD_CARDS, DEFAULT_DASHBOARD_LAYOUT, type DashboardCardId, type DashboardLayout } from '@stok/shared'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { useEffect, useState, useTransition } from 'react'
import { SayacHareket } from '@/components/sayac'
import { BODY_COLUMN, PanelGrid, arrangePanel } from './panel-layout'

/**
 * ============================================================================
 * S8c — "PANELİ DÜZENLE" (yerinde düzenleme, DAT-40)
 *
 * Kartlar sunucuda bir kez çizilip buraya geliyor; bu bileşen yalnız
 * yerlerini taslağa göre değiştiriyor (`arrangePanel`, normal panelle aynı
 * hesap: önizleme kaydedilecek düzenin aynısı).
 *
 * KABUL ÖLÇÜTLERİ (kullanıcı, 2026-12-17):
 *   - Taslak yalnız "Kaydet"te yazılır; "Varsayılana dön" taslağı değiştirir.
 *   - Kayıt başarısızsa eylem hata DÖNDÜRÜR, yönlendirmez: taslak yerinde kalır.
 *   - Kayıt sürerken bütün denetimler kapalı; ikinci gönderim yok.
 *   - Açılış animasyonu düzenleme modu açılırken bir kez oynar; sonra kart
 *     taşınınca ya da geri eklenince yeniden OYNAMAZ. Kart sütun değiştirince
 *     React onu yeniden takıyor; kademeli giriş kapsayıcı sınıfıyla, sayaç
 *     `SayacHareket` bağlamıyla susturuluyor.
 *
 * Kart içeriği `inert`: düzenlerken bir bağlantıya basmak sayfadan çıkarıp
 * taslağı kaybettirirdi. Denetimler kartın dışında, `inert` değil.
 * ============================================================================
 */

export type SaveResult = { ok: true } | { error: string }

const LABEL = new Map<DashboardCardId, string>(DASHBOARD_CARDS.map((c) => [c.id, c.label]))
const ORDER = DASHBOARD_CARDS.map((c) => c.id) as DashboardCardId[]
const BODY = new Set<DashboardCardId>(BODY_COLUMN.map(([id]) => id))

/** Liste sırası kart sırası: "değişti mi" karşılaştırması tıklama sırasına bağlı kalmasın. */
function normalize(layout: DashboardLayout): DashboardLayout {
  return {
    hidden: ORDER.filter((id) => layout.hidden.includes(id)),
    wide: ORDER.filter((id) => (layout.wide as DashboardCardId[]).includes(id)) as DashboardLayout['wide'],
  }
}
const same = (a: DashboardLayout, b: DashboardLayout) => JSON.stringify(normalize(a)) === JSON.stringify(normalize(b))

/** Kademeli giriş (en geç kart + 560 ms) ve sayaç (açılış perdesiyle 2,25 sn) bitsin. */
const OPENING_MS = 2400

const btn =
  'inline-flex h-11 items-center gap-1.5 rounded-full px-4 text-[13.5px] font-semibold transition disabled:cursor-not-allowed disabled:opacity-50'

export function PanelEditor({
  cards,
  kpiIds,
  saved,
  save,
}: {
  cards: { id: DashboardCardId; node: React.ReactNode }[]
  kpiIds: DashboardCardId[]
  saved: DashboardLayout
  save: (json: string) => Promise<SaveResult>
}) {
  const [draft, setDraft] = useState<DashboardLayout>(() => normalize(saved))
  const [error, setError] = useState<string | null>(null)
  const [pending, startTransition] = useTransition()
  const [settled, setSettled] = useState(false)
  const router = useRouter()

  useEffect(() => {
    const t = setTimeout(() => setSettled(true), OPENING_MS)
    return () => clearTimeout(t)
  }, [])

  const nodes = new Map(cards.map((c) => [c.id, c.node]))
  const available = new Set(cards.map((c) => c.id))
  const dirty = !same(draft, saved)
  const isDefault = same(draft, DEFAULT_DASHBOARD_LAYOUT)
  const hiddenHere = ORDER.filter((id) => available.has(id) && draft.hidden.includes(id))

  function change(next: (d: DashboardLayout) => DashboardLayout) {
    if (pending) return
    // İlk düzenleme açılışın bitmesini beklemiyor: taşınan kart yeniden oynamasın.
    setSettled(true)
    setError(null)
    setDraft((d) => normalize(next(d)))
  }
  const toggleHidden = (id: DashboardCardId) =>
    change((d) => ({
      hidden: d.hidden.includes(id) ? d.hidden.filter((x) => x !== id) : [...d.hidden, id],
      wide: d.wide,
    }))
  const toggleWide = (id: DashboardCardId) =>
    change((d) => {
      const wide = d.wide as DashboardCardId[]
      return {
        hidden: d.hidden,
        wide: (wide.includes(id) ? wide.filter((x) => x !== id) : [...wide, id]) as DashboardLayout['wide'],
      }
    })

  function submit() {
    if (pending || !dirty) return
    setError(null)
    startTransition(async () => {
      // İstek ağda düşerse istisna geçişin dışına taşmasın: hata sınırı sayfayı
      // değiştirir, taslak kaybolurdu. Başarıda panele dönüş de geçişin içinde:
      // gezinme bitene kadar denetimler kapalı kalıyor (ikinci gönderim yok).
      let result: SaveResult
      try {
        result = await save(JSON.stringify(normalize(draft)))
      } catch {
        result = { error: 'Sunucuya ulaşılamadı.' }
      }
      if ('error' in result) setError(result.error)
      else router.replace('/panel?kaydedildi=1')
    })
  }

  const arrangement = arrangePanel(draft, kpiIds)
  const empty = [arrangement.kpis, arrangement.left, arrangement.rail, arrangement.wide].every((l) => l.length === 0)

  const card = (id: DashboardCardId) => {
    const label = LABEL.get(id) ?? id
    const wide = (draft.wide as DashboardCardId[]).includes(id)
    return (
      <div className="relative h-full rounded-card outline-2 outline-offset-4 outline-accent/45 outline-dashed">
        <div inert className="h-full [&>*]:h-full">
          {nodes.get(id) ?? (
            <div className="cam p-5 text-sm text-ink-3">
              <span className="font-medium text-ink-2">{label}</span> · şu an gösterilecek kayıt yok
            </div>
          )}
        </div>
        <div className="absolute -top-4 right-3 z-10 flex gap-1.5">
          {BODY.has(id) ? (
            <button
              type="button"
              disabled={pending}
              aria-pressed={wide}
              aria-label={`${label} kartını ${wide ? 'normal genişliğe al' : 'tam genişliğe al'}`}
              onClick={() => toggleWide(id)}
              className={`${btn} h-9 bg-surface px-3 text-ink shadow-card ring-1 ring-line hover:bg-surface-2`}
            >
              {wide ? 'Normal' : 'Geniş'}
            </button>
          ) : null}
          <button
            type="button"
            disabled={pending}
            aria-label={`${label} kartını gizle`}
            onClick={() => toggleHidden(id)}
            className={`${btn} h-9 bg-surface px-3 text-ink shadow-card ring-1 ring-line hover:bg-surface-2`}
          >
            Gizle
          </button>
        </div>
      </div>
    )
  }

  return (
    <SayacHareket value={!settled}>
      <section
        aria-label="Paneli düzenle"
        className="cam kademe mb-6 p-5"
        style={{ '--i': 1 } as React.CSSProperties}
      >
        <h2 className="font-display text-[17px] font-medium">Paneli düzenliyorsunuz</h2>
        <p className="mt-1 text-[13.5px] text-ink-2">
          Kartları gizleyin ya da geniş yapın; önizleme hemen değişir. Değişiklikler yalnız "Kaydet" ile saklanır.
        </p>
        <noscript>
          <p className="mt-2 text-[13.5px] font-medium text-warn">Panel düzenleme JavaScript ister.</p>
        </noscript>
        {hiddenHere.length > 0 ? (
          <div className="mt-3">
            <p className="text-[12.5px] font-semibold tracking-wide text-ink-3 uppercase">Gizli kartlar</p>
            <ul className="mt-2 flex flex-wrap gap-2">
              {hiddenHere.map((id) => (
                <li key={id}>
                  <button
                    type="button"
                    disabled={pending}
                    aria-label={`${LABEL.get(id)} kartını geri ekle`}
                    onClick={() => toggleHidden(id)}
                    className={`${btn} bg-accent-soft text-accent-soft-ink hover:brightness-95`}
                  >
                    <span aria-hidden>+</span> {LABEL.get(id)}
                  </button>
                </li>
              ))}
            </ul>
          </div>
        ) : null}
      </section>

      {/* Açılıştan sonra kademeli giriş kapalı: sütun değiştiren kart yeniden oynamasın.
          `!` şart: `.kademe` globals.css'te katmansız, katmanlı yardımcı onu ezemiyor. */}
      <div className={settled ? '[&_.kademe]:animate-none!' : undefined}>
        {empty ? (
          <p className="cam p-5 text-[13.5px] text-ink-2">Bütün kartlar gizli; yukarıdan geri ekleyebilirsiniz.</p>
        ) : (
          <PanelGrid arrangement={arrangement} card={card} />
        )}
      </div>

      {/* Alt çubuk: mobilde yüzen gezinme çubuğunun (h-16, bottom-2) üstünde. */}
      <div className="sticky bottom-[5.25rem] z-30 mt-6 lg:bottom-4">
        <div className="cam-yogun flex flex-wrap items-center gap-2 p-3">
          {error ? (
            <p role="alert" className="w-full rounded-control bg-crit-soft px-3 py-2 text-sm text-crit-soft-ink">
              Panel düzeni kaydedilemedi: {error} Taslağınız duruyor; yeniden deneyebilirsiniz.
            </p>
          ) : null}
          <button
            type="button"
            disabled={pending || isDefault}
            onClick={() => change(() => DEFAULT_DASHBOARD_LAYOUT)}
            className={`${btn} text-ink-2 hover:bg-surface-2`}
          >
            Varsayılana dön
          </button>
          <span className="ml-auto" />
          <Link
            href="/panel"
            aria-disabled={pending}
            className={`${btn} border border-line-control bg-surface text-ink hover:bg-surface-2 ${pending ? 'pointer-events-none opacity-50' : ''}`}
          >
            Vazgeç
          </Link>
          <button
            type="button"
            disabled={pending || !dirty}
            aria-busy={pending}
            onClick={submit}
            className={`${btn} ${
              dirty
                ? 'bg-accent text-accent-ink shadow-card hover:brightness-110'
                : 'border border-line-control bg-surface text-ink-3'
            }`}
          >
            {pending ? 'Kaydediliyor…' : 'Kaydet'}
          </button>
        </div>
      </div>
    </SayacHareket>
  )
}
