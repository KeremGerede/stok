'use client'

import Link from 'next/link'
import { useEffect, useId, useRef } from 'react'
import { isActive, type NavItem } from './nav-items'

/**
 * ============================================================================
 * DAR EKRAN MENÜSÜ (<1024px)
 *
 * Kenar çubuğu 1024 px altında hiç render edilmiyor; onunla birlikte hesap
 * kartı ve "Çıkış yap" da kayboluyordu. Telefonda çalışan hesabına geçmenin
 * tek yolu tarayıcı çerezlerini silmekti. Bu panel kenar çubuğunun dar ekran
 * karşılığı: aynı maddeler (`visibleNav`), aynı çıkış eylemi.
 *
 * `<dialog>` KULLANILMIYOR, komut paletiyle aynı gerekçe: Safari'de `Escape`
 * ve `::backdrop` davranışı sürümden sürüme değişiyor, iOS 15.4 öncesinde
 * `showModal()` hiç yok. Elle kurulan katman eski cihazlarda da çalışıyor ve
 * dört kapanma yolu (düğme, dış alan, Escape, geniş ekran) açıkça sınanabilir.
 *
 * KAPALIYKEN DOM'DA HİÇ YOK. Görünmez bir katman bırakılsaydı (opacity-0 ya
 * da translate) altındaki alt çubuğa ve sayfaya dokunuşları yutabilirdi.
 * ============================================================================
 */

export interface MenuAccount {
  name: string | null
  tenantName: string | null
  roleText: string
}

/**
 * Panel açılınca pencereye yayılan olay. Kamerayı kullanan ekran (Barkod Oku)
 * bunu dinleyip kendi `stop()`'unu çağırıyor. Menü kamerayı bilmiyor, kamera
 * menüyü bilmiyor: ikisi arasında yalnız bu ad var. Doğrudan bağlansalardı
 * kabuk bileşeni sayfanın kamera durumunu taşımak zorunda kalırdı.
 */
export const MENU_OPEN_EVENT = 'stok:menu-open'

const FOCUSABLE ='a[href], button:not([disabled]), [tabindex]:not([tabindex="-1"])'

export function MobileMenu({
  items,
  pathname,
  account,
  logoutAction,
  onClose,
  onLeave,
}: {
  items: NavItem[]
  pathname: string
  account: MenuAccount
  logoutAction: () => Promise<void>
  /** Kullanıcı kapattı (düğme, dış alan, Escape): odak Menü düğmesine döner. */
  onClose: () => void
  /** Bölüme geçildi ya da ekran genişledi: odak geri taşınmaz. */
  onLeave: () => void
}) {
  const titleId = useId()
  const panelRef = useRef<HTMLDivElement>(null)
  const closeRef = useRef<HTMLButtonElement>(null)

  const operations = items.filter((i) => i.group === 'operasyon')
  const management = items.filter((i) => i.group === 'yonetim')

  useEffect(() => {
    closeRef.current?.focus()
    window.dispatchEvent(new Event(MENU_OPEN_EVENT))

    // Arka plan kaymasın: panelin içinde kaydırırken parmak sayfayı da
    // sürüklüyordu. Eski değer geri konuyor, sıfırlanmıyor.
    const root = document.documentElement
    const previous = root.style.overflow
    root.style.overflow = 'hidden'

    // Menü açıkken pencere 1024 px'e genişlerse panel ortada asılı kalırdı:
    // kenar çubuğu geri geliyor, Menü düğmesi kayboluyor, panel kapatılamaz
    // görünürdü. `addListener`: iOS 13 ve öncesinde `addEventListener` yok.
    const wide = window.matchMedia('(min-width: 1024px)')
    const onWide = () => {
      // Geniş ekranda Menü düğmesi gizli; odağı oraya taşımak boşa düşerdi.
      if (wide.matches) onLeave()
    }
    onWide()
    if (wide.addEventListener) wide.addEventListener('change', onWide)
    else wide.addListener(onWide)

    return () => {
      root.style.overflow = previous
      if (wide.removeEventListener) wide.removeEventListener('change', onWide)
      else wide.removeListener(onWide)
    }
  }, [onLeave])

  function onKeyDown(e: React.KeyboardEvent) {
    if (e.key === 'Escape') {
      e.preventDefault()
      onClose()
      return
    }
    if (e.key !== 'Tab' || !panelRef.current) return
    // Odak tuzağı: `aria-modal` ekran okuyucuya arka planı gizliyor ama
    // klavye odağını durdurmuyor. Tab panelin dışına kaçsaydı odak, karartmanın
    // altındaki görünmeyen bir bağlantıya gidecekti.
    const nodes = panelRef.current.querySelectorAll<HTMLElement>(FOCUSABLE)
    const first = nodes[0]
    const last = nodes[nodes.length - 1]
    if (!first || !last) return
    if (e.shiftKey && document.activeElement === first) {
      e.preventDefault()
      last.focus()
    } else if (!e.shiftKey && document.activeElement === last) {
      e.preventDefault()
      first.focus()
    }
  }

  return (
    // Karartma. Dış alana dokunmak kapatıyor; panelin içine dokunmak
    // kapatmıyor (`target === currentTarget`).
    // biome-ignore lint/a11y/useKeyWithClickEvents: Escape panelin onKeyDown'unda
    // biome-ignore lint/a11y/noStaticElementInteractions: karartma yalnız fare/dokunuş kısayolu
    <div
      className="fixed inset-0 z-50 flex items-end bg-ink/40 lg:hidden"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose()
      }}
    >
      <div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        onKeyDown={onKeyDown}
        // Yükseklik: üst (hesap) ve alt (çıkış) sabit, yalnız orta bölüm
        // kayıyor. Kısa ekranda da "Çıkış yap" hep görünür kalıyor.
        // `dvh` yalnız destekleyen tarayıcıda; eskisi `vh` ile yetiniyor.
        className="flex max-h-[85vh] w-full flex-col rounded-t-card border-t border-line bg-surface shadow-card supports-[height:100dvh]:max-h-[85dvh]"
      >
        <div className="flex shrink-0 items-start gap-3 border-b border-line p-4">
          <div className="min-w-0 flex-1">
            <h2 id={titleId} className="sr-only">
              Menü
            </h2>
            {/* Uzun ad ve işletme adı tek satırda kesiliyor; yatay taşma
                paneli ekrandan genişletirdi. Ekran okuyucu tam metni okuyor. */}
            <p className="truncate font-semibold">{account.name ?? account.roleText}</p>
            {account.tenantName ? (
              <p className="truncate text-sm text-ink-2">{account.tenantName}</p>
            ) : null}
            <p className="mt-1 text-xs font-medium text-ink-3">{account.roleText}</p>
          </div>
          <button
            ref={closeRef}
            type="button"
            onClick={onClose}
            aria-label="Menüyü kapat"
            className="grid size-11 shrink-0 place-items-center rounded-control border border-line text-ink-2"
          >
            <svg
              aria-hidden
              width="18"
              height="18"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
            >
              <path d="M18 6 6 18M6 6l12 12" />
            </svg>
          </button>
        </div>

        <nav aria-label="Menü bölümleri" className="min-h-0 flex-1 space-y-5 overflow-y-auto overscroll-contain p-4">
          {operations.length > 0 ? (
            <section aria-labelledby={`${titleId}-op`}>
              <h3 id={`${titleId}-op`} className="mb-2 text-xs font-semibold text-ink-3">
                Stok ve operasyon
              </h3>
              <ul className="grid grid-cols-2 gap-2">
                {operations.map((item) => (
                  <li key={item.href}>
                    <MenuLink item={item} pathname={pathname} onLeave={onLeave} variant="card" />
                  </li>
                ))}
              </ul>
            </section>
          ) : null}
          {management.length > 0 ? (
            <section aria-labelledby={`${titleId}-yo`}>
              <h3 id={`${titleId}-yo`} className="mb-1 text-xs font-semibold text-ink-3">
                Yönetim
              </h3>
              <ul className="divide-y divide-line">
                {management.map((item) => (
                  <li key={item.href}>
                    <MenuLink item={item} pathname={pathname} onLeave={onLeave} variant="row" />
                  </li>
                ))}
              </ul>
            </section>
          ) : null}
        </nav>

        {/* Profil okunamasa da burası render ediliyor: çıkış hiçbir sorguya
            bağlı değil. */}
        <form action={logoutAction} className="shrink-0 border-t border-line p-4">
          <button
            type="submit"
            className="h-12 w-full rounded-control border border-line-control font-semibold text-cikis"
          >
            Çıkış yap
          </button>
        </form>
      </div>
    </div>
  )
}

function MenuLink({
  item,
  pathname,
  onLeave,
  variant,
}: {
  item: NavItem
  pathname: string
  onLeave: () => void
  variant: 'card' | 'row'
}) {
  const current = isActive(item, pathname)
  // Aynı sayfaya basılırsa yol değişmiyor, yani yola bağlı kapanma
  // tetiklenmiyor; tıklamada ayrıca kapatılıyor.
  return (
    <Link
      href={item.href}
      onClick={onLeave}
      aria-current={current ? 'page' : undefined}
      className={
        variant === 'card'
          ? `flex min-h-18 flex-col justify-center gap-1.5 rounded-control border p-3 text-sm font-medium ${
              current ? 'border-accent bg-accent-soft text-accent-soft-ink' : 'border-line text-ink'
            }`
          : `flex h-12 items-center gap-3 px-1 text-[15px] font-medium ${
              current ? 'text-accent-soft-ink' : 'text-ink'
            }`
      }
    >
      {item.icon}
      {item.label}
    </Link>
  )
}
