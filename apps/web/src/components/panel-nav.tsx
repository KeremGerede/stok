'use client'

import type { Permission } from '@stok/shared'
import Link from 'next/link'
import { usePathname } from 'next/navigation'
import { useCallback, useRef, useState } from 'react'
import { type MenuAccount, MobileMenu } from './mobile-menu'
import { isActive, visibleNav } from './nav-items'

/**
 * ============================================================================
 * GEZİNME — İSTEMCİ TARAFI (T67 / T69)
 *
 * NEDEN İSTEMCİ BİLEŞENİ?
 *
 * Kabuk artık sayfada değil, DÜZENDE (`(panel)/layout.tsx`). Bunun sebebi
 * yükleme durumu: `loading.tsx` yalnızca kendi düzeninin İÇİNDE render
 * edilir. Kabuk sayfada kalsaydı, "Stok"a basıldığında kenar çubuğu da
 * iskelete dönerdi — yani kullanıcı menüsünü kaybederdi ve ekran tamamen
 * boşalırdı. Şimdi çubuk yerinde duruyor, sadece içerik alanı iskelete
 * dönüyor.
 *
 * Ama düzenler sunucuda hangi yolda olduğumuzu BİLMİYOR (Next.js düzene
 * `pathname` vermiyor; verseydi düzen her gezinmede yeniden render edilmek
 * zorunda kalırdı). Aktif maddeyi işaretlemek için `usePathname()` gerekiyor
 * ve o da istemci tarafında.
 *
 * Bedeli küçük: bu dosya ve ikonlar istemci paketine giriyor, birkaç kB.
 * Karşılığında gezinme, sayfa geçişlerinde hiç yeniden render edilmiyor.
 * ============================================================================
 */

export function SidebarNav({ allowed }: { allowed: readonly Permission[] }) {
  const pathname = usePathname()
  const items = visibleNav(allowed)

  return (
    <nav aria-label="Ana gezinme" className="flex flex-col gap-0.5">
      {items.map((item, index) => {
        const current = isActive(item, pathname)
        return (
          <div key={item.href} className="contents">
            {/* Yönetici bölümünden önce ayırıcı: günlük işler ile yönetim
                işleri farklı şeyler, göz bunu ayırt edebilmeli. */}
            {item.permission !== null && items[index - 1]?.permission === null ? (
              <span aria-hidden className="my-2 h-px bg-line" />
            ) : null}
            <Link
              href={item.href}
              aria-current={current ? 'page' : undefined}
              className={`flex h-12 items-center gap-3 rounded-chip px-3 text-[15px] font-medium ${
                current
                  ? 'bg-accent-soft text-accent-soft-ink'
                  : 'text-ink-2 hover:bg-surface-2'
              }`}
            >
              {item.icon}
              {item.label}
            </Link>
          </div>
        )
      })}
    </nav>
  )
}

/**
 * Alt gezinme çubuğu (<1024px) — karar TD4.
 *
 * Beş sekme, her biri 64 px yüksekliğinde ve ekran genişliğinin beşte
 * birinde: 390 px'lik bir telefonda 78×64 px'lik hedef. WCAG 2.5.5'in
 * istediği 44 px'in üstünde, çünkü depoda eldiven var. Ortadaki sekme Barkod
 * Oku: telefonun asıl işi.
 *
 * Dört `primary` bağlantı + Menü. Geri kalan her ekran (yönetim dahil) ve
 * hesap/çıkış Menü panelinde. Panel olmadan bu ekranlara ve çıkışa dar
 * ekranda hiç ulaşılamıyordu.
 */
export function BottomNav({
  allowed,
  account,
  logoutAction,
}: {
  allowed: readonly Permission[]
  account: MenuAccount
  logoutAction: () => Promise<void>
}) {
  const pathname = usePathname()
  const all = visibleNav(allowed)
  const items = all.filter((item) => item.primary)
  const menuItems = all.filter((item) => !item.primary)
  const menuButton = useRef<HTMLButtonElement>(null)

  // Panel hangi yolda açıldıysa yalnız o yolda açık. Gezinme (geri/ileri
  // dahil) yolu değiştirince panel kendiliğinden kapanıyor; ayrı bir efekt
  // ve ara durum gerekmiyor.
  const [openAt, setOpenAt] = useState<string | null>(null)
  const open = openAt === pathname
  const leave = useCallback(() => setOpenAt(null), [])
  const close = useCallback(() => {
    setOpenAt(null)
    menuButton.current?.focus()
  }, [])
  const menuCurrent = menuItems.some((item) => isActive(item, pathname))

  return (
    <nav
      aria-label="Ana gezinme"
      className="fixed inset-x-0 bottom-0 z-40 flex h-16 border-t border-line bg-surface lg:hidden"
    >
      {items.map((item) => {
        const current = isActive(item, pathname)
        return (
          <Link
            key={item.href}
            href={item.href}
            aria-current={current ? 'page' : undefined}
            className={`flex flex-1 flex-col items-center justify-center gap-0.5 text-[11.5px] font-semibold ${
              current ? 'text-accent-soft-ink' : 'text-ink-3'
            }`}
          >
            <span
              className={`grid h-6 w-[34px] place-items-center rounded-lg ${
                current ? 'bg-accent-soft' : ''
              }`}
            >
              {item.icon}
            </span>
            {item.shortLabel ?? item.label}
          </Link>
        )
      })}
      <button
        ref={menuButton}
        type="button"
        aria-haspopup="dialog"
        aria-expanded={open}
        onClick={() => setOpenAt(pathname)}
        className={`flex flex-1 flex-col items-center justify-center gap-0.5 text-[11.5px] font-semibold ${
          menuCurrent ? 'text-accent-soft-ink' : 'text-ink-3'
        }`}
      >
        <span
          className={`grid h-6 w-[34px] place-items-center rounded-lg ${
            menuCurrent ? 'bg-accent-soft' : ''
          }`}
        >
          <svg
            aria-hidden
            width="19"
            height="19"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
          >
            <circle cx="5" cy="12" r="1" />
            <circle cx="12" cy="12" r="1" />
            <circle cx="19" cy="12" r="1" />
          </svg>
        </span>
        Menü
      </button>
      {open ? (
        <MobileMenu
          items={menuItems}
          pathname={pathname}
          account={account}
          logoutAction={logoutAction}
          onClose={close}
          onLeave={leave}
        />
      ) : null}
    </nav>
  )
}

/**
 * Üst şeritteki sayfa başlığı.
 *
 * Menü etiketinden türüyor, yani başlık ile menüdeki yanan satır HER ZAMAN
 * aynı kelimeyi söylüyor. İkisi ayrı yazılsaydı biri değişip diğeri
 * unutulurdu ve kullanıcı "Stok" menüsünde "Ürünler" başlığı görürdü.
 *
 * Menüde olmayan yollar (`/urunler/yeni` gibi) kendi başlıklarını veriyor.
 */
export function PageHeading({ allowed, fallback }: { allowed: readonly Permission[]; fallback?: string }) {
  const pathname = usePathname()
  const match = visibleNav(allowed).find((item) => isActive(item, pathname))

  return (
    <h1 className="font-display text-xl font-semibold tracking-tight">
      {fallback ?? match?.label ?? 'Stok Takip'}
    </h1>
  )
}
