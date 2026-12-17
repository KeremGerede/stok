import { z } from 'zod'

/**
 * ============================================================================
 * S8 — PANEL DÜZENİ (K3, kullanıcı kararı 2026-12-17)
 *
 * Kart kimliklerinin TEK listesi (INV-9): panel çizimi, düzenleme ekranı ve
 * kaydetme şeması buradan okur. Ayrı yazılsaydı ekranda görünen bir kart
 * kaydedilemez ya da kaydedilen kimlik hiçbir karta denk gelmezdi.
 *
 * Koyu bant (uyarılar, "Hareket gir") listede YOK: kritik uyarı gizlenemez.
 * Sıra sabit (bilgi sırası, `panel/page.tsx`); tercih yalnız gizleme ve
 * genişlik taşır, sırayı değil.
 *
 * Tercih yetki vermez: "Stoktaki değer" fiyat yetkisi olmayana tercih ne
 * olursa olsun çizilmez, "Bugün çıkışlarınız" onun yerine gelen karttır.
 * İkisi ayrı kimlik: biri gizlenince öbürü kendiliğinden gizlenmez.
 * ============================================================================
 */

export const DASHBOARD_CARDS = [
  { id: 'urun', kind: 'kpi', label: 'Toplam ürün' },
  { id: 'stok', kind: 'kpi', label: 'Toplam stok' },
  { id: 'kritik', kind: 'kpi', label: 'Kritik seviyede' },
  { id: 'giris', kind: 'kpi', label: 'Bugün giriş' },
  { id: 'deger', kind: 'kpi', label: 'Stoktaki değer' },
  { id: 'cikis', kind: 'kpi', label: 'Bugün çıkışlarınız' },
  { id: 'hareket-hacmi', kind: 'body', label: 'Hareket hacmi' },
  { id: 'son-hareketler', kind: 'body', label: 'Son hareketler' },
  { id: 'kritik-stok', kind: 'body', label: 'Kritik stok' },
  { id: 'stok-yok', kind: 'body', label: 'Stok yok' },
  { id: 'kategori', kind: 'body', label: 'Kategori dağılımı' },
] as const

export type DashboardCardId = (typeof DASHBOARD_CARDS)[number]['id']
type BodyCard = Extract<(typeof DASHBOARD_CARDS)[number], { kind: 'body' }>
export type DashboardBodyCardId = BodyCard['id']

const CARD_IDS = DASHBOARD_CARDS.map((c) => c.id) as [DashboardCardId, ...DashboardCardId[]]
const BODY_IDS = DASHBOARD_CARDS.filter((c): c is BodyCard => c.kind === 'body').map((c) => c.id) as [
  DashboardBodyCardId,
  ...DashboardBodyCardId[],
]

export interface DashboardLayout {
  hidden: DashboardCardId[]
  /** Yalnız gövde ve ray kartları geniş olabilir; özet kartları sabit boyutta. */
  wide: DashboardBodyCardId[]
}

/** Kayıt yoksa (`null`) kullanılan düzen: bugünkü panelin birebir aynısı. */
export const DEFAULT_DASHBOARD_LAYOUT: DashboardLayout = { hidden: [], wide: [] }

const unique = <T>(list: T[]) => new Set(list).size === list.length

/**
 * Kaydetme şeması: KATI. Bilinmeyen kimlik, tekrar ya da geniş özet kartı
 * reddedilir; sessizce süzülseydi bozuk istemci "kaydedildi" görür, kullanıcı
 * düzeninin neden değişmediğini anlayamazdı.
 */
export const dashboardLayoutSchema = z
  .object({
    hidden: z.array(z.enum(CARD_IDS)).max(CARD_IDS.length).refine(unique, 'tekrarlanan kart'),
    wide: z.array(z.enum(BODY_IDS)).max(BODY_IDS.length).refine(unique, 'tekrarlanan kart'),
  })
  .strict()

/**
 * Okuma: HOŞGÖRÜLÜ. Kayıt eski bir sürümde yazılmış olabilir (kart sonradan
 * kaldırıldı ya da adı değişti). Bilinmeyen kimlik yok sayılır, biçim
 * bozuksa varsayılan düzen döner; panel hiçbir kayıt yüzünden açılmaz hale
 * gelmemeli.
 */
export function readDashboardLayout(stored: unknown): DashboardLayout {
  if (!stored || typeof stored !== 'object') return DEFAULT_DASHBOARD_LAYOUT
  const { hidden, wide } = stored as { hidden?: unknown; wide?: unknown }
  const pick = <T extends string>(value: unknown, allowed: readonly T[]): T[] =>
    Array.isArray(value) ? [...new Set(value.filter((v): v is T => allowed.includes(v as T)))] : []
  return { hidden: pick(hidden, CARD_IDS), wide: pick(wide, BODY_IDS) }
}
