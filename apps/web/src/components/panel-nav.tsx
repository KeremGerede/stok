'use client'

import type { Role } from '@stok/shared'
import Link from 'next/link'
import { motion, useReducedMotion } from 'motion/react'
import { usePathname } from 'next/navigation'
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
 * KENAR RAYI — v2 (design/v2/referans/01-ana-panel.png).
 *
 * Yalnız ikon; etiket üzerine gelince ya da klavyeyle odaklanınca balonda
 * çıkıyor (H12). Etiket DOM'da her an duruyor (`opacity` ile gizli,
 * `display: none` değil), yani bağlantının erişilebilir adı "Depolar",
 * ekran okuyucu ve `getByRole('link', { name })` onu buluyor.
 *
 * Aktif göstergesi `layoutId` ile bir ikondan ötekine KAYIYOR (H11). Her
 * bağlantıya ayrı arka plan verilseydi gösterge eskisinde sönüp yenisinde
 * yanardı; video ise tek bir dairenin hareketini gösteriyor ve göz yeni
 * yeri bu hareketten buluyor.
 */
export function SidebarNav({ role }: { role: Role }) {
  const pathname = usePathname()
  const { gorunenYol, baslat } = useGecis()
  const items = visibleNav(role)
  const reduce = useReducedMotion()

  return (
    <nav aria-label="Ana gezinme" className="flex flex-col items-center gap-1">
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
            {item.adminOnly && !items[index - 1]?.adminOnly ? (
              <span aria-hidden className="my-1.5 h-px w-6 bg-rail-ink/25" />
            ) : null}
            <Link
              href={item.href}
              aria-current={current ? 'page' : undefined}
              data-yanik={lit ? '' : undefined}
              onClick={(e) => baslat(e, item.href)}
              className={`ray-baglanti group relative grid size-12 place-items-center rounded-full [@media(max-height:820px)]:size-10 ${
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
              <span className="ray-ipucu pointer-events-none absolute left-full z-50 ml-4 rounded-full bg-rail px-3 py-1.5 text-[13px] font-medium whitespace-nowrap text-band-ink shadow-lg">
                {item.label}
              </span>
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
 * Dört sekme, her biri 64 px yüksekliğinde ve ekran genişliğinin dörtte
 * birinde: 390 px'lik bir telefonda 97×64 px'lik hedef. WCAG 2.5.5'in
 * istediği 44 px'in iki katından fazla, çünkü depoda eldiven var.
 *
 * Yalnızca `primary` maddeler burada. Kullanıcılar ve Sağlık günde bir
 * açılan yönetim ekranları; onları da sığdırmaya çalışmak dört hedefi de
 * daraltırdı. Onlara masaüstünden veya doğrudan adresle gidiliyor.
 */
export function BottomNav({ role }: { role: Role }) {
  const pathname = usePathname()
  const { gorunenYol, baslat } = useGecis()
  const items = visibleNav(role).filter((item) => item.primary)
  const reduce = useReducedMotion()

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
export function PageHeading({ role, fallback }: { role: Role; fallback?: string }) {
  const pathname = usePathname()
  const match = visibleNav(role).find((item) => isActive(item, pathname))

  return (
    <h1 className="font-display text-xl font-semibold tracking-tight">
      {fallback ?? match?.label ?? 'Stok Takip'}
    </h1>
  )
}
