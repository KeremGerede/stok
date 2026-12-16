'use client'

import type { Permission } from '@stok/shared'
import Link from 'next/link'
import { motion, useReducedMotion } from 'motion/react'
import { usePathname } from 'next/navigation'
import { useCallback, useRef, useState } from 'react'
import { type MenuAccount, MobileMenu } from './mobile-menu'
import { isActive, visibleNav } from './nav-items'
import { useGecis } from './sayfa-gecisi'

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

/**
 * KENAR RAYI — v2 (design/v2/ekran/ray-kayma.png), etiketli (PRD-34).
 *
 * İkonun yanında sayfa adı her an GÖRÜNÜR. v2'nin yalnız ikonlu rayında ad
 * yalnız üzerine gelince balonda çıkıyordu (H12): depoda masaüstünü seyrek
 * açan çalışan on iki ikonun hangisinin "Depolar", hangisinin "Kategoriler"
 * olduğunu ezberlemek zorunda kalıyordu. Ray 192 px'te sabit; daraltma
 * düğmesi yok, çünkü daraltılmış hâl balonlu rayın sorununu geri getirirdi.
 *
 * Aktif göstergesi `layoutId` ile bir ikondan ötekine KAYIYOR (H11). Her
 * bağlantıya ayrı arka plan verilseydi gösterge eskisinde sönüp yenisinde
 * yanardı; video ise tek bir dairenin hareketini gösteriyor ve göz yeni
 * yeri bu hareketten buluyor.
 */
export function SidebarNav({ allowed }: { allowed: readonly Permission[] }) {
  const pathname = usePathname()
  const { gorunenYol, baslat } = useGecis()
  const items = visibleNav(allowed)
  const reduce = useReducedMotion()

  return (
    <nav aria-label="Ana gezinme" className="flex flex-col gap-0.5">
      {items.map((item, index) => {
        // İKİ AYRI "AKTİF": gösterge tıklandığı karede hedefe kayıyor
        // (`gorunenYol`), ama `aria-current` sayfa GERÇEKTEN değişene kadar
        // eski yerinde. Ekran okuyucuya henüz açılmamış bir sayfa için
        // "buradasın" denmiyor.
        const current = isActive(item, pathname)
        const lit = isActive(item, gorunenYol)
        return (
          <div key={item.href} className="contents">
            {/* Yönetici bölümünden önce ayırıcı: günlük işler ile yönetim
                işleri farklı şeyler, göz bunu ayırt edebilmeli. */}
            {item.permission !== null && items[index - 1]?.permission === null ? (
              <span aria-hidden className="mx-3 my-1.5 h-px bg-rail-ink/25" />
            ) : null}
            {/* Kısa ekranda (≤ 820 px) satır 40'tan 36 px'e iniyor: on iki
                madde, logo ve alt bölüm 768 px'lik dizüstü ekranına sığıyor.
                `overflow-y-auto` ile kaydırmak yerine bu: kaydırma kutusu
                yatayı da kırpar ve rayın dışına taşan aktif çentiği keserdi. */}
            <Link
              href={item.href}
              aria-current={current ? 'page' : undefined}
              data-yanik={lit ? '' : undefined}
              onClick={(e) => baslat(e, item.href)}
              className={`ray-baglanti relative flex h-10 items-center gap-3 rounded-full px-3.5 text-[13.5px] font-medium [@media(max-height:820px)]:h-9 ${
                lit ? 'text-rail-active-ink' : 'text-rail-ink'
              }`}
            >
              {/* Üzerine gelme halkası: anında yanıp sönen zemin yerine
                  büyüyerek beliren bir daire (CSS, `.ray-hale`). */}
              <span aria-hidden className="ray-hale absolute inset-0 rounded-full bg-white/10" />
              {lit ? (
                <motion.span
                  layoutId="ray-aktif"
                  // Ölçüm ve animasyon YALNIZ hedef değişince. Varsayılanda her
                  // yeniden çizimde ölçülüyor: kaydırılmış sayfa yönlendirmeyle
                  // en üste dönünce (hareket formunda Kaydet) yerinden hiç
                  // ayrılmayan gösterge rayın dibinden geri kayıyordu ve o
                  // arada yanan koyu ikon koyu rayda görünmez kalıyordu.
                  // (`layoutRoot` denendi, düzeltmedi.)
                  layoutDependency={gorunenYol}
                  aria-hidden
                  className="absolute inset-0 rounded-full bg-rail-active shadow-[0_0_24px_rgb(233_201_160/0.45)]"
                  transition={reduce ? { duration: 0 } : { type: 'spring', stiffness: 380, damping: 30, mass: 0.9 }}
                >
                  {/* Rayın dışına taşan çentik: videodaki sağ kenar işareti. */}
                  <span className="absolute top-1/2 -right-[18px] h-3.5 w-1.5 -translate-y-1/2 rounded-full bg-rail" />
                </motion.span>
              ) : null}
              {/* `key` yanınca değişiyor: ikon yeniden takılıp küçük bir
                  sıçrama oynatıyor (`.ray-ikon` + `data-yanik`). */}
              <span key={lit ? 'yanik' : 'sonuk'} className="ray-ikon relative">
                {item.icon}
              </span>
              {/* `relative`: ikon gibi, kayan hapın (absolute) üstünde boyanıyor. */}
              <span className="relative truncate">{item.label}</span>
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
 * `bottomSlot` alan dört bağlantı (Panel, Stok, Barkod, Geçmiş) + Menü
 * (PRD-34). Geri kalan her ekran (Giriş / Çıkış ve yönetim dahil) ve
 * hesap/çıkış Menü panelinde. Panel olmadan bu ekranlara ve çıkışa dar
 * ekranda hiç ulaşılamıyordu. Giriş / Çıkış ayrıca üst şeritte kendi
 * düğmesinde (`QuickMovementLink`): en sık iş iki dokunuş uzakta kalmıyor.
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
  const { gorunenYol, baslat } = useGecis()
  const reduce = useReducedMotion()
  const all = visibleNav(allowed)
  const items = all
    .filter((item) => item.bottomSlot !== undefined)
    .sort((a, b) => (a.bottomSlot ?? 0) - (b.bottomSlot ?? 0))
  const menuItems = all.filter((item) => item.bottomSlot === undefined)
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

  // v2: rayın telefondaki karşılığı. Altta yüzen espresso hap; etiketler
  // burada GÖRÜNÜR, çünkü dokunmatikte üzerine gelme yok ve balon çıkmaz.
  return (
    <nav
      aria-label="Ana gezinme"
      className="fixed inset-x-2 bottom-2 z-40 flex h-16 rounded-full bg-rail p-1.5 shadow-[0_12px_32px_rgb(43_29_20/0.35)] lg:hidden"
    >
      {items.map((item) => {
        const current = isActive(item, pathname)
        const lit = isActive(item, gorunenYol)
        return (
          <Link
            key={item.href}
            href={item.href}
            aria-current={current ? 'page' : undefined}
            data-yanik={lit ? '' : undefined}
            onClick={(e) => baslat(e, item.href)}
            className={`ray-baglanti relative flex flex-1 flex-col items-center justify-center gap-0.5 rounded-full text-[11.5px] font-semibold ${
              lit ? 'text-rail-active-ink' : 'text-rail-ink'
            }`}
          >
            {lit ? (
              <motion.span
                layoutId="alt-aktif"
                // Gerekçe raydaki `layoutDependency` ile aynı.
                layoutDependency={gorunenYol}
                aria-hidden
                className="absolute inset-0 rounded-full bg-rail-active"
                transition={reduce ? { duration: 0 } : { type: 'spring', stiffness: 380, damping: 30, mass: 0.9 }}
              />
            ) : null}
            <span key={lit ? 'yanik' : 'sonuk'} className="ray-ikon relative">
              {item.icon}
            </span>
            <span className="relative">{item.shortLabel ?? item.label}</span>
          </Link>
        )
      })}
      <button
        ref={menuButton}
        type="button"
        aria-haspopup="dialog"
        aria-expanded={open}
        onClick={() => setOpenAt(pathname)}
        // v2 alt çubuğu koyu: Menü de öteki sekmelerin ray renklerini alıyor.
        // Açık temanın `text-ink-3`'ü koyu rayda ~2,9:1 kalıp okunmuyordu.
        className={`ray-baglanti relative flex flex-1 flex-col items-center justify-center gap-0.5 rounded-full text-[11.5px] font-semibold ${
          menuCurrent ? 'bg-rail-active text-rail-active-ink' : 'text-rail-ink'
        }`}
      >
        <span className="ray-ikon relative">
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
 * Dar ekranda (<1024px) üst şeritteki Giriş / Çıkış düğmesi (PRD-34).
 *
 * Giriş / Çıkış alt çubuktan çıktı ama depoda en sık yapılan iş o. Yalnız
 * Menü panelinde kalsaydı her hareket iki dokunuş isterdi. Üst şerit her
 * sayfada yapışkan, yani düğme her ekrandan tek dokunuş. Masaüstünde yok:
 * orada rayın ikinci maddesi.
 *
 * Bağlantı geçişi rayla aynı (`baslat`): içerik 170 ms'de çıkıp yeni sayfa
 * geliyor; düz bir `Link` geçişsiz atlardı.
 */
export function QuickMovementLink() {
  const pathname = usePathname()
  const { baslat } = useGecis()
  const current = pathname === '/hareket' || pathname.startsWith('/hareket/')
  return (
    <Link
      href="/hareket"
      aria-current={current ? 'page' : undefined}
      onClick={(e) => baslat(e, '/hareket')}
      className="flex h-11 shrink-0 items-center gap-1.5 rounded-full bg-accent px-3.5 text-sm font-semibold text-accent-ink lg:hidden"
    >
      <svg
        aria-hidden
        width="17"
        height="17"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
      >
        <path d="m7 15 5 5 5-5" />
        <path d="m7 9 5-5 5 5" />
      </svg>
      Giriş / Çıkış
    </Link>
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

  // Dar ekranda başlık kalan yeri alıp gerekirse kırpılıyor (`basis-0`):
  // şerit `flex-wrap`, içerik genişliğinde kalsaydı "Kategoriler" 320 px'te
  // Giriş / Çıkış düğmesini ve zili ikinci satıra iterdi.
  return (
    <h1 className="min-w-0 flex-1 basis-0 truncate font-display text-xl font-semibold tracking-tight lg:flex-none lg:basis-auto">
      {fallback ?? match?.label ?? 'Stok Takip'}
    </h1>
  )
}
