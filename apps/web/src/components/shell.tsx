import type { Permission } from '@stok/shared'
import type { AlertSummary } from '@stok/core'
import Link from 'next/link'
import { revalidatePath } from 'next/cache'
import { redirect } from 'next/navigation'
import { Acilis } from '@/components/acilis'
import { AlertBell } from '@/components/alert-bell'
import { CommandPalette } from '@/components/command-palette'
import { BottomNav, PageHeading, SidebarNav } from '@/components/panel-nav'
import { GecisIcerik, GecisSaglayici } from '@/components/sayfa-gecisi'
import { ThemeToggle } from '@/components/theme-toggle'
import { endSession } from '@/server/session'
import { readTheme, writeTheme } from '@/server/theme'

/**
 * ============================================================================
 * PANEL KABUĞU — T66 / T67 / T69 (tasarım incelemesi, kararlar TD1, TD3, TD4)
 *
 * Eski kabuk üst şerit gezinme + `max-w-6xl` (1152 px) idi ve HER SAYFANIN
 * İÇİNDE render ediliyordu. İki sorun vardı: menü içerikle aynı yatay şeridi
 * paylaşıyordu, ve tablo genişliği 1152 px'e hapsolmuştu — 27" ekranda iki
 * yanda boşluk dururken stok tablosu yatay kayıyordu.
 *
 * ARTIK DÜZENDE, SAYFADA DEĞİL (`app/(panel)/layout.tsx`). Bu, T69'in ön
 * şartı: `loading.tsx` yalnızca kendi düzeninin içinde render edilir. Kabuk
 * sayfada kalsaydı geçiş sırasında kenar çubuğu da iskelete dönerdi ve
 * kullanıcı menüsünü kaybederdi.
 *
 *   ≥1024px   244 px kenar çubuğu, kalıcı. İçerik tam genişlik.
 *   <1024px   kenar çubuğu gizlenir, altta 64 px gezinme çubuğu çıkar.
 *
 * ALT ÇUBUK BAŞPARMAK İÇİN (karar TD4). Depodaki çalışan telefonu tek elle,
 * eldivenle tutuyor. Ekranın tepesindeki bir hamburger o elle ıskalanır;
 * ekranın altındaki 97×64 px'lik bir sekme ıskalanmaz.
 *
 * ÜST ŞERİTTEKİ ZİL GERÇEK SAYI GÖSTERİYOR (T80): kritik ürün + başarısız
 * arka plan işi. Sayı bağlanmamış bir zil ikonu koymak referans görseldeki
 * öğeyi taklit eder ama hiçbir şey söylemezdi; kullanıcı birkaç kez tıklar,
 * boş bulur, bir daha bakmazdı. Bu yüzden zil, sayısıyla BİRLİKTE geldi.
 * ============================================================================
 */

export async function Shell({
  allowed,
  roleText,
  alerts,
  account,
  title,
  children,
}: {
  /**
   * Aktörün yetkileri (`actorCan` ile, düzende). Kabuk rol GÖRMÜYOR: yetkili
   * çalışan rol olarak STAFF, ekranları yetkiden açılıyor (C mimarisi, Dilim B).
   */
  allowed: readonly Permission[]
  /** Ekrandaki rol adı (`roleLabelFor`): "Yönetici", "Çalışan", "Yetkili çalışan". */
  roleText: string
  /** Bildirim zilinin sayısı. Düzen hesaplıyor, kabuk yalnızca basıyor. */
  alerts: AlertSummary
  /** Dar ekran menüsünün başlığı. Profil okunamadıysa `null`: yalnız rol görünür. */
  account: { name: string; tenantName: string } | null
  /** Menüde karşılığı olmayan ekranlar için başlık (ör. "Yeni ürün"). */
  title?: string
  children: React.ReactNode
}) {
  const theme = await readTheme()

  async function logout() {
    'use server'
    await endSession()
    redirect('/giris')
  }

  async function cycleTheme(form: FormData) {
    'use server'
    const current = await readTheme()
    // sistem → açık → koyu → sistem
    await writeTheme(current === null ? 'light' : current === 'light' ? 'dark' : null)

    /**
     * TAZELEME YETMİYOR, YÖNLENDİRME GEREKİYOR.
     *
     * Tema `<html data-theme>` niteliğinde, yani KÖK DÜZENDE. Tek başına
     * `revalidatePath('/', 'layout')` ölçümde 12 tıklamanın 8'inde
     * niteliği GÜNCELLEMEDİ: çerez yazılıyor, eylem 200 dönüyor, sert
     * yenilemede yeni tema geliyor — ama ekran eski temada kalıyor.
     * Kullanıcı için bu "düğme çalışmıyor" demek; birkaç kez basıp
     * vazgeçiyor. (Gerçek tarayıcıda ölçüldü, T109.)
     *
     * Yönlendirme, istemciyi kökten yeniden render etmeye zorluyor.
     * Adres istemciden geliyor (gizli `yol` alanı) çünkü sunucu eylemi
     * hangi sayfada çalıştığını bilmiyor — Next düzene yol bilgisi
     * vermiyor.
     *
     * Adres DOĞRULANIYOR: `redirect()`'e istemciden gelen ham metni
     * vermek açık yönlendirme (open redirect) olurdu. Yalnızca tek eğik
     * çizgiyle başlayan yollar kabul ediliyor; `//baska.site` ve
     * `https://…` elenip panele düşülüyor.
     */
    const yol = form.get('yol')
    const hedef =
      typeof yol === 'string' && /^\/(?!\/)/.test(yol) ? yol : '/panel'

    revalidatePath('/', 'layout')
    redirect(hedef)
  }

  return (
    // Geçiş bağlamı ray, alt çubuk ve içeriği birlikte sarıyor: tıklama
    // raydan geliyor, çıkışı içerik oynatıyor (sayfa-gecisi.tsx).
    <GecisSaglayici>
      <div className="min-h-screen lg:flex lg:gap-4 lg:p-4">
        {/* Klavye kullanıcısı her sayfada altı menü satırını geçmek zorunda
            kalmasın. Odaklanana kadar görünmüyor, odaklanınca tam görünür. */}
        <a
          href="#icerik"
          className="sr-only focus:not-sr-only focus:absolute focus:top-3 focus:left-3 focus:z-50 focus:rounded-lg focus:bg-accent focus:px-4 focus:py-2 focus:text-accent-ink"
        >
          İçeriğe atla
        </a>

        {/* ── KENAR RAYI (≥1024px) — v2 ──────────────────────────── */}
        {/*
          Videodaki koyu hap: 72 px, ekran yüksekliğinde, yapışkan.
          `sticky ... h-[calc(100vh-2rem)]`: ray BELGE değil EKRAN
          yüksekliğinde; 1.248 satırlık stok tablosunda "Çıkış yap" sayfanın
          dibinde kalmasın.

          `overflow` BİLEREK YOK: ipucu balonları rayın dışına taşıyor ve
          `overflow-y-auto` yatayı da kırpardı, balonlar görünmezdi. Kısa
          ekranda yer, ikonların küçülmesiyle açılıyor (panel-nav.tsx,
          `max-height:820px`).

          `lg:z-40` ŞART: `sticky` ray kendi katmanını kuruyor, içindeki
          balonun `z-50`'si o katmanın dışına çıkamıyor. Sıfır katmanda
          kalsaydı DOM'da sonra gelen cam kartlar (`backdrop-filter` de katman
          kuruyor) balonun üstüne boyanır, balon kartın altında okunmazdı.
          40: üst şeridin (z-30) üstünde, çünkü logonun balonu şeridin hizasına
          düşüyor; Ctrl+K paleti ve `document.body`'ye taşınan pencerelerin
          (z-50) altında. Cam kartın İÇİNDE açılan, body'ye taşınmamış bir
          pencere ise rayın altında kalır: yeni pencereyi `createPortal` ile
          body'ye aç (stock-quick.tsx gibi).
        */}
        <aside className="hidden w-[72px] shrink-0 flex-col items-center gap-4 rounded-full bg-rail py-4 shadow-[0_18px_40px_-12px_rgb(43_29_20/0.45)] lg:sticky lg:top-4 lg:z-40 lg:flex lg:h-[calc(100vh-2rem)]">
          <Link
            href="/panel"
            data-ray-logo
            className="group relative grid size-11 shrink-0 place-items-center rounded-2xl bg-rail-active text-rail-active-ink"
          >
            <svg aria-hidden="true"
              width="21"
              height="21"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
            >
              <path d="m21 16-9 5-9-5V8l9-5 9 5z" />
              <path d="M3.3 7 12 12l8.7-5" />
              <path d="M12 22V12" />
            </svg>
            <span className="ray-ipucu pointer-events-none absolute left-full z-50 ml-4 rounded-full bg-rail px-3 py-1.5 font-display text-[13px] font-semibold whitespace-nowrap text-band-ink shadow-lg">
              Stok<span className="text-band-accent">Takip</span>
            </span>
          </Link>

          <SidebarNav allowed={allowed} />

          {/*
            Referans görselde burada kullanıcının fotoğrafı var. `Actor` isim
            taşımıyor; rolün baş harflerini avatar yapmak sahte bir
            kişiselleştirme olurdu ("YÖ"), o yüzden jenerik ikon ve rol adı.
          */}
          <div className="mt-auto flex flex-col items-center gap-1">
            <span className="group relative grid size-11 place-items-center rounded-full text-rail-ink">
              <svg aria-hidden="true"
                width="19"
                height="19"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
              >
                <path d="M19 21v-2a4 4 0 0 0-4-4H9a4 4 0 0 0-4 4v2" />
                <circle cx="12" cy="7" r="4" />
              </svg>
              <span className="ray-ipucu pointer-events-none absolute left-full z-50 ml-4 rounded-full bg-rail px-3 py-1.5 text-[13px] font-medium whitespace-nowrap text-band-ink shadow-lg">
                {roleText}
              </span>
            </span>
            <form action={logout}>
              <button
                type="submit"
                className="group relative grid size-11 place-items-center rounded-full text-rail-ink hover:bg-white/10"
              >
                <svg aria-hidden="true"
                  width="19"
                  height="19"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                >
                  <path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4" />
                  <path d="m16 17 5-5-5-5" />
                  <path d="M21 12H9" />
                </svg>
                {/* Düğmenin adı bu metin: "Çıkış yap" (testler ve ekran okuyucu). */}
                <span className="ray-ipucu pointer-events-none absolute left-full z-50 ml-4 rounded-full bg-rail px-3 py-1.5 text-[13px] font-medium whitespace-nowrap text-band-ink shadow-lg">
                  Çıkış yap
                </span>
              </button>
            </form>
          </div>
        </aside>

        <div className="flex min-w-0 flex-1 flex-col">
          {/* ── ÜST ŞERİT ────────────────────────────────────────── */}
          {/*
            Üst şerit de yapışkan: arama kutusu Kural 05 gereği HER ZAMAN
            görünür olmalı. Uzun bir tablonun ortasındayken barkod okutmak
            için başa dönmek gerekseydi kural kağıt üstünde kalırdı.
            `z-30` alt gezinme çubuğunun (z-40) altında.

            v2: cam. Telefonda ekranın tepesine yapışık düz şerit, masaüstünde
            raya hizalı yuvarlak cam kutu. Kaydırınca altından geçen kartlar
            bulanık görünüyor; cam efektinin en çok fark edildiği yer burası.
          */}
          <header className="cam-yogun sticky top-0 z-30 flex flex-wrap items-center gap-3 rounded-none border-x-0 border-t-0 px-4 py-3 lg:top-4 lg:h-17 lg:flex-nowrap lg:rounded-card lg:border-x lg:border-t lg:py-0">
            <PageHeading allowed={allowed} fallback={title} />

            {/*
              ARAMA ÜST ŞERİTTE, HER SAYFADA (Kural 05).

              `autoFocus` BİLEREK YOK. Kural 05 "sayfa açılınca odaklan" diyor
              ama o kural barkod alanı için: Giriş/Çıkış ekranı kendi barkod
              alanını odaklıyor. Genel aramayı her sayfada odaklamak o odağı
              ÇALARDI ve okutulan barkod arama kutusuna düşerdi — kullanıcı da
              bunu fark etmezdi. Ctrl+K paleti (T86) boşluğu kısayolla kapatacak.
            */}
            <form
              action="/stok"
              method="get"
              // <search> öğesi yeni ve tarayıcı desteği eşit değil;
              // `<form role="search">` yaygın ve güvenilir kalıp.
              role="search"
              className="order-3 flex h-11 w-full items-center gap-2 rounded-control border border-line-control bg-surface px-3 focus-within:outline-3 focus-within:outline-focus lg:order-none lg:ml-auto lg:w-80"
            >
              <label htmlFor="genel-ara" className="sr-only">
                Ürün, stok kodu veya barkod ara
              </label>
              <svg
                aria-hidden
                width="17"
                height="17"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
                className="shrink-0 text-ink-3"
              >
                <circle cx="11" cy="11" r="7" />
                <path d="m20 20-3.5-3.5" />
              </svg>
              {/*
                `outline-none` BURADA MEŞRU VE TEK İSTİSNA: odak halkası
                kaybolmuyor, sarmalayıcıya taşınıyor (`focus-within:outline-3`
                yukarıda). Alan kutunun tamamını kapladığı için halkayı alanın
                kendisine koymak, kenarlığın bir piksel içine çizilmiş ikinci
                bir çerçeve gibi görünürdü.
              */}
              <input
                id="genel-ara"
                name="ara"
                type="search"
                placeholder="Ürün, stok kodu veya barkod"
                className="w-full bg-transparent text-sm outline-none placeholder:text-ink-3"
              />
              {/* Kısayol ipucu. `aria-hidden`: ekran okuyucu için gürültü,
                  klavye kullanıcısı zaten kısayolu deniyor. */}
              <kbd
                aria-hidden
                className="hidden shrink-0 rounded-md border border-line px-1.5 py-0.5 font-mono text-[11px] text-ink-3 lg:block"
              >
                Ctrl K
              </kbd>
            </form>

            <div className="ml-auto flex items-center gap-2 lg:ml-0">
              <AlertBell summary={alerts} />
              <ThemeToggle theme={theme} action={cycleTheme} />
            </div>
          </header>

          {/* `pb-24` alt çubuğun altında kalan içeriği kurtarıyor: 64 px yüzen
              çubuk + 8 px boşluk + nefes payı. Masaüstünde çubuk yok. */}
          <main id="icerik" className="flex-1 p-4 pb-24 lg:px-0 lg:pt-4 lg:pb-0">
            <GecisIcerik>{children}</GecisIcerik>
          </main>
        </div>

        {/* Masaüstü rayıyla AYNI `logout` eylemi: çıkışın iki ayrı yolu olsaydı
            biri güvenlik düzeltmesi alıp diğeri unutulurdu. */}
        <BottomNav
          allowed={allowed}
          account={{
            name: account?.name ?? null,
            tenantName: account?.tenantName ?? null,
            roleText,
          }}
          logoutAction={logout}
        />

        {/* Ctrl+K paleti (T86). Kabuğun içinde çünkü her ekrandan açılmalı;
            görünmez, yalnızca kısayolu dinliyor. */}
        <CommandPalette canCreate={allowed.includes('product:create')} />

        {/* v2 açılış perdesi. SAYFADA DEĞİL KABUKTA: sayfa, giriş animasyonu
            süresince `filter` taşıyan template sarmalayıcısının içinde ve
            `filter` taşıyan ata `position: fixed` için yeni kapsayıcı blok
            kuruyor; perde ekranı değil yalnız içerik alanını örtüyordu, ray
            ve üst şerit açıkta kalıyordu. Kabukta ayrıca veri yüklenirken
            iskeleti de örtüyor. */}
        <Acilis />
      </div>
    </GecisSaglayici>
  )
}
