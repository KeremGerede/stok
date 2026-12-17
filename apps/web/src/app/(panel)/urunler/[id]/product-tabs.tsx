'use client'

import { type KeyboardEvent, type ReactNode, useEffect, useRef, useState } from 'react'
import { TAB_IDS, type TabId } from './tab-ids'

/**
 * ============================================================================
 * ÜRÜN SAYFASI SEKMELERİ (T262)
 *
 * Bütün sekme içerikleri sunucuda bir kez basılıyor; geçiş yalnız görünürlüğü
 * değiştiriyor. Sunucuya gidilmiyor, kaydırma yeri ve yazılmış ama
 * kaydedilmemiş form alanları kaybolmuyor. Seçim adres çubuğuna `?sekme=` ile
 * yazılıyor (`replaceState`, geçmişe kayıt eklemeden): sayfa yenilendiğinde ve
 * sunucu eyleminin yönlendirmesinden sonra kullanıcı aynı sekmede kalıyor.
 *
 * Klavye: WAI-ARIA sekme deseni (ok tuşları, Home/End; seçim odakla birlikte).
 * ============================================================================
 */

const LABELS: Record<TabId, string> = {
  bilgi: 'Ürün Bilgileri',
  stok: 'Stok',
  depolar: 'Depolar',
  gecmis: 'Geçmiş',
  degisiklik: 'Değişiklikler',
  fiyat: 'Fiyat Geçmişi',
}

const ICONS: Record<TabId, ReactNode> = {
  bilgi: <path d="M4 4h16v16H4zM8 9h8M8 13h8M8 17h5" />,
  stok: <path d="M12 3 3 7.5 12 12l9-4.5L12 3ZM3 12l9 4.5 9-4.5M3 16.5 12 21l9-4.5" />,
  depolar: <path d="M3 21V9l9-6 9 6v12M7 21v-7h10v7M7 17h10" />,
  gecmis: <path d="M3 12a9 9 0 1 0 3-6.7L3 8M3 3v5h5M12 7v5l3 2" />,
  degisiklik: <path d="M12 20h9M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4 12.5-12.5Z" />,
  fiyat: <path d="M3 3v18h18M7 15l4-4 3 3 5-6" />,
}

/**
 * `panels`'te olmayan sekme HİÇ basılmıyor: ne düğmesi ne paneli (T255).
 * Sunucu, kullanıcının göremeyeceği sekmeyi (çalışan için Fiyat Geçmişi,
 * INV-10) listeye koymuyor. Burada "gizle" yetmezdi: gizli panelin içeriği
 * de istemciye gider.
 */
export function ProductTabs({
  initial,
  panels,
}: {
  initial: TabId
  panels: Partial<Record<TabId, ReactNode>>
}) {
  const tabs = TAB_IDS.filter((t) => panels[t] !== undefined)
  const [tab, setTab] = useState<TabId>(initial)
  const refs = useRef<Partial<Record<TabId, HTMLButtonElement | null>>>({})

  // Sunucu eylemi başka bir sekmeye yönlendirdiyse (ör. transfer → Depolar) o sekme açılıyor.
  useEffect(() => setTab(initial), [initial])

  // Dar ekranda sekme şeridi yatay kayıyor: adresle (`?sekme=fiyat`) ya da
  // klavyeyle seçilen sağdaki sekme ekran dışında kalıyordu ve kullanıcı hangi
  // sekmede olduğunu göremiyordu (T255). `nearest`: görünen sekmede kaydırma yok.
  useEffect(() => {
    refs.current[tab]?.scrollIntoView({ block: 'nearest', inline: 'nearest' })
  }, [tab])

  function select(next: TabId, focus = false) {
    setTab(next)
    const url = new URL(window.location.href)
    if (next === 'bilgi') url.searchParams.delete('sekme')
    else url.searchParams.set('sekme', next)
    window.history.replaceState(window.history.state, '', url)
    if (focus) refs.current[next]?.focus()
  }

  function onKeyDown(e: KeyboardEvent<HTMLDivElement>) {
    const i = tabs.indexOf(tab)
    const next =
      e.key === 'ArrowRight'
        ? tabs[(i + 1) % tabs.length]
        : e.key === 'ArrowLeft'
          ? tabs[(i - 1 + tabs.length) % tabs.length]
          : e.key === 'Home'
            ? tabs[0]
            : e.key === 'End'
              ? tabs[tabs.length - 1]
              : undefined
    if (!next) return
    e.preventDefault()
    select(next, true)
  }

  return (
    <div>
      <div
        role="tablist"
        aria-label="Ürün bölümleri"
        onKeyDown={onKeyDown}
        className="mb-5 flex gap-1 overflow-x-auto border-b border-line"
      >
        {tabs.map((t) => (
          <button
            key={t}
            ref={(el) => {
              refs.current[t] = el
            }}
            type="button"
            role="tab"
            id={`sekme-${t}`}
            aria-selected={tab === t}
            aria-controls={`panel-${t}`}
            tabIndex={tab === t ? 0 : -1}
            onClick={() => select(t)}
            className={`-mb-px flex h-11 shrink-0 items-center gap-2 border-b-2 px-3 text-sm font-semibold whitespace-nowrap ${
              tab === t ? 'border-accent text-ink' : 'border-transparent text-ink-2 hover:text-ink'
            }`}
          >
            <svg
              aria-hidden
              width={16}
              height={16}
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth={2}
              strokeLinecap="round"
              strokeLinejoin="round"
            >
              {ICONS[t]}
            </svg>
            {LABELS[t]}
          </button>
        ))}
      </div>
      {tabs.map((t) => (
        <div key={t} role="tabpanel" id={`panel-${t}`} aria-labelledby={`sekme-${t}`} hidden={tab !== t}>
          {panels[t]}
        </div>
      ))}
    </div>
  )
}
