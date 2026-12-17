import type { Permission } from '@stok/shared'
import { HIDDEN_PATHS } from '@/lib/release'

/**
 * ============================================================================
 * GEZİNME TANIMI — T66 / T67
 *
 * Kenar çubuğu (≥1024px) ve alt çubuk (<1024px) AYNI listeyi okuyor. İki
 * yerde ayrı yazılsaydı biri güncellenip diğeri unutulurdu ve masaüstünde
 * görünen bir ekran telefonda kaybolurdu.
 *
 * Yetki süzmesi bir GÖRGÜ KURALI, yetki kontrolü DEĞİL: asıl kontrol her
 * sayfanın kendi `requirePermission()` çağrısında. Menüden gizlemek,
 * adresi elle yazan kullanıcıyı durdurmaz (tehdit S6).
 *
 * MENÜDE SADECE VAR OLAN EKRANLAR DURUYOR. Tasarım incelemesi kararı TD2
 * Kategoriler, Raporlar ve Ayarlar'ı kapsama aldı ama ekranları henüz yok
 * (T73, T74, T75). Tıklayınca 404 veren bir menü satırı, referans görselin
 * menü zenginliğini taklit etmenin en kötü yolu: kullanıcı ürünü yarım
 * sanar. Satırlar ekranlarıyla BİRLİKTE gelecek.
 * ============================================================================
 */

export interface NavItem {
  href: string
  label: string
  /** Alt çubukta yer darlığı için kısaltılmış etiket. */
  shortLabel?: string
  /**
   * Maddeyi görmek için gereken yetki; `null` herkese açık. ROL DEĞİL YETKİ
   * (C mimarisi, Dilim B): yetkili çalışan rol olarak STAFF ama tedarikçi ve
   * depo ekranlarını açabiliyor. Değer, sayfanın kendi kontrolündeki yetkiyle
   * aynı; ikisi ayrışırsa menü ya 404'e ya da sessiz yönlendirmeye götürür.
   */
  permission: Permission | null
  /**
   * Alt gezinme çubuğundaki yeri (soldan 1–4; beşincisi her zaman Menü).
   * Sıra DİZİDEN değil buradan: masaüstü rayı Giriş/Çıkış'ı ikinci sırada
   * tutarken alt çubuk Panel, Stok, Barkod, Geçmiş diziliyor (PRD-34). İki
   * ayrı liste tutulsaydı biri güncellenip öteki unutulurdu (INV-9).
   */
  bottomSlot?: 1 | 2 | 3 | 4
  /**
   * Dar ekran Menü panelindeki bölümü. Yalnız alt çubukta yeri OLMAYAN
   * maddeler panele düşüyor. Grup burada, maddenin yanında: panelde ayrı bir liste
   * tutulsaydı yeni bir ekran kenar çubuğuna eklenip panelde unutulurdu.
   */
  group?: 'operasyon' | 'yonetim'
  /**
   * Bu maddeyi aktif sayan EK yollar. Ürün ekranlarına Stok tablosundan
   * giriliyor; `/urunler/...` altındayken menüde hiçbir şey yanmazsa
   * kullanıcı nerede olduğunu kaybediyor.
   */
  alsoMatches?: string[]
  icon: React.ReactNode
}

/**
 * Aktif madde eşleşmesi.
 *
 * `startsWith(href)` TEK BAŞINA YANLIŞ OLURDU: `/hareketler` yolu
 * `/hareket` ile başlıyor, yani Hareketler sayfasındayken Giriş/Çıkış de
 * yanardı. Ayırıcı eğik çizgi şart: `/hareketler`, `/hareket/` ile
 * başlamıyor.
 */
export function isActive(item: NavItem, pathname: string): boolean {
  const paths = [item.href, ...(item.alsoMatches ?? [])]
  return paths.some((p) => pathname === p || pathname.startsWith(`${p}/`))
}

function Icon({ children }: { children: React.ReactNode }) {
  return (
    <svg
      // `aria-hidden`: etiket zaten yanında metin olarak var. İkonu ekran
      // okuyucuya ikinci kez okutmak, her menü satırını iki kez duyurur.
      aria-hidden
      width="19"
      height="19"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      className="shrink-0"
    >
      {children}
    </svg>
  )
}

export const NAV: NavItem[] = [
  {
    href: '/panel',
    label: 'Panel',
    permission: null,
    bottomSlot: 1,
    icon: (
      <Icon>
        <rect x="3" y="3" width="7" height="9" rx="1" />
        <rect x="14" y="3" width="7" height="5" rx="1" />
        <rect x="14" y="12" width="7" height="9" rx="1" />
        <rect x="3" y="16" width="7" height="5" rx="1" />
      </Icon>
    ),
  },
  {
    // Depoda en sık yapılan iş bu, o yüzden rayda İKİNCİ sırada. Dar ekranda
    // alt çubukta DEĞİL (PRD-34): üst şeritte her sayfada kendi düğmesi var
    // (shell.tsx) ve Menü panelinde ilk madde. Alt çubuğun beş yeri Panel,
    // Stok, Barkod, Geçmiş ve Menü'ye ayrıldı.
    href: '/hareket',
    label: 'Giriş / Çıkış',
    shortLabel: 'Giriş/Çıkış',
    permission: null,
    group: 'operasyon',
    icon: (
      <Icon>
        <path d="M12 5v14" />
        <path d="m19 12-7 7-7-7" />
      </Icon>
    ),
  },
  {
    // Telefon kamerasıyla ürüne hızlı erişim. Alt çubukta ORTADA: depoda tek
    // elle tutulan telefonda başparmağın en kolay eriştiği yer. Okutma stok
    // hareketi değil, yani çalışana da açık (`stock:read`).
    href: '/barkod',
    label: 'Barkod Oku',
    shortLabel: 'Barkod',
    permission: null,
    bottomSlot: 3,
    icon: (
      <Icon>
        <path d="M3 7V5a2 2 0 0 1 2-2h2M17 3h2a2 2 0 0 1 2 2v2M21 17v2a2 2 0 0 1-2 2h-2M7 21H5a2 2 0 0 1-2-2v-2" />
        <path d="M7 8v8M10 8v8M13 8v8M17 8v8" />
      </Icon>
    ),
  },
  {
    href: '/stok',
    label: 'Stok',
    permission: null,
    bottomSlot: 2,
    // Ürün ekle / düzenle / toplu aktar ekranlarına buradan giriliyor.
    alsoMatches: ['/urunler'],
    icon: (
      <Icon>
        <path d="M3 6h18M3 12h18M3 18h12" />
      </Icon>
    ),
  },
  {
    href: '/kategoriler',
    label: 'Kategoriler',
    permission: null,
    group: 'operasyon',
    icon: (
      <Icon>
        <path d="M3 7h7l2 3h9v9a2 2 0 0 1-2 2H3z" />
        <path d="M3 7V5a2 2 0 0 1 2-2h3l2 3" />
      </Icon>
    ),
  },
  {
    href: '/hareketler',
    label: 'Hareketler',
    // Alt çubukta "Geçmiş": depoda "ne girdi, ne çıktı" sorusu günde birçok
    // kez soruluyor (PRD-34). Ürün sayfasındaki "Geçmiş" sekmesiyle aynı
    // kelime, ikisi de hareket geçmişi.
    shortLabel: 'Geçmiş',
    permission: null,
    bottomSlot: 4,
    icon: (
      <Icon>
        <circle cx="12" cy="12" r="9" />
        <path d="M12 8v4l3 2" />
      </Icon>
    ),
  },
  {
    // Tedarikçi fiyatı alış fiyatı niteliğinde (INV-10, T200): yalnız yönetici.
    // Alt çubukta yok (TD4): dosya yükleme masa başı iş; mobilde tedarikçiye
    // ürün kartındaki "Tedarikçi fiyatları" bölümünden gidiliyor.
    href: '/tedarikciler',
    label: 'Tedarikçiler',
    permission: 'supplier:read',
    group: 'operasyon',
    icon: (
      <Icon>
        <path d="M3 6h11v10H3z" />
        <path d="M14 10h4l3 3v3h-7" />
        <circle cx="7" cy="18" r="1.6" />
        <circle cx="17" cy="18" r="1.6" />
      </Icon>
    ),
  },
  {
    // Depo yönetimi (T226) yalnız yönetici: `depot:manage`. Alt çubukta yok;
    // depo açmak ve arşivlemek günlük depo işi değil, kurulum işi.
    href: '/depolar',
    label: 'Depolar',
    permission: 'depot:manage',
    group: 'operasyon',
    icon: (
      <Icon>
        <path d="M3 10l9-6 9 6v10H3z" />
        <path d="M8 20v-6h8v6" />
      </Icon>
    ),
  },
  {
    // Raporlar Excel indirme yetkisine (export:excel) bağlı: çalışanda yok,
    // yönetici ve yetkili çalışanda var. Yetkisi olmayana göstermek,
    // tıklayınca "yetkiniz yok" diyen bir satır koymak olurdu.
    href: '/raporlar',
    label: 'Raporlar',
    permission: 'export:excel',
    group: 'yonetim',
    icon: (
      <Icon>
        <path d="M14 2v6h6" />
        <path d="M15 2H7a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z" />
        <path d="M9 17v-3M12 17v-6M15 17v-4" />
      </Icon>
    ),
  },
  {
    href: '/kullanicilar',
    label: 'Kullanıcılar',
    permission: 'user:manage',
    group: 'yonetim',
    icon: (
      <Icon>
        <path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2" />
        <circle cx="9" cy="7" r="4" />
        <path d="M22 21v-2a4 4 0 0 0-3-3.87" />
      </Icon>
    ),
  },
  {
    // Ayarlar HERKESE açık: parola ve tema kişisel, rol gerektirmiyor.
    // Yönetici bölümünde duruyor çünkü günlük iş değil, ayda bir açılıyor.
    href: '/ayarlar',
    label: 'Ayarlar',
    permission: null,
    group: 'yonetim',
    icon: (
      <Icon>
        <path d="M4 21v-7M4 10V3M12 21v-9M12 8V3M20 21v-5M20 12V3" />
        <path d="M1 14h6M9 8h6M17 16h6" />
      </Icon>
    ),
  },
  {
    href: '/saglik',
    label: 'Sağlık',
    // Sağlık sayfası ve arka plan işleri `user:manage`'e bağlı (U6: kapalı).
    permission: 'user:manage',
    group: 'yonetim',
    icon: (
      <Icon>
        <path d="M22 12h-4l-3 9L9 3l-3 9H2" />
      </Icon>
    ),
  },
]

/**
 * `allowed`: aktörün sahip olduğu yetkiler, sunucuda `actorCan` ile hesaplanıp
 * düzenden geliyor. İstemcide yeniden hesaplanmıyor: yetkili çalışan bayrağı
 * yalnız sunucuda, veritabanından okunuyor.
 */
export function visibleNav(allowed: readonly Permission[]): NavItem[] {
  // İlk yayında gizli bölümler (PRD-33) yetkiden ÖNCE düşüyor: ray, alt çubuk,
  // Menü ve sayfa başlığı bu listeyi okuyor, yani tek yerde gizleniyor.
  return NAV.filter(
    (item) =>
      !HIDDEN_PATHS.includes(item.href) && (item.permission === null || allowed.includes(item.permission)),
  )
}
