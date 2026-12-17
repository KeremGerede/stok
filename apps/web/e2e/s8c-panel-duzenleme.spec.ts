import { hashSecret } from '@stok/db'
import { testAdminDb } from '@stok/db/testing'
import { type Browser, type Locator, type Page, expect, test } from '@playwright/test'
import { config as loadRootEnv } from 'dotenv'

/**
 * ============================================================================
 * S8c — "PANELİ DÜZENLE" (yerinde düzenleme, DAT-40)
 *
 * 1. Bant düğmesi düzenlemeyi açıyor; değişiklik yokken Kaydet pasif.
 * 2. Gizleme önizlemede hemen; ızgarada delik yok; Vazgeç hiçbir şey yazmıyor.
 * 3. Gizle + geniş + Kaydet: başka bir tarayıcı oturumunda da aynı düzen.
 * 4. Geri ekleme; "Varsayılana dön" Kaydet'e kadar veritabanına yazmıyor.
 * 5. Kayıt başarısızsa taslak duruyor; kayıt sürerken ikinci gönderim yok.
 * 6. Açılış animasyonu düzenleme açılırken oynuyor, sonraki işlemde oynamıyor.
 * 7. Kart bağlantıları düzenlemede çalışmıyor (`inert`).
 * 8. Çalışanda fiyat kartı yok; başka kullanıcı etkilenmiyor; 375 px.
 *
 * Veritabanına yazıyor: yalnız izole veritabanında ya da CI'da (T150). Her
 * koşu kendi kullanıcılarını açıyor; mevcut hesaplara yazılmıyor.
 * ============================================================================
 */

test.skip(
  !process.env.CI && process.env.E2E_IZOLE_DB !== '1',
  "Veritabanına yazıyor: yalnız izole veritabanında (E2E_IZOLE_DB=1) ya da CI'da koşar (T150)",
)

// Sahip bağlantısı kök `.env`'den (t257 ile aynı gerekçe); `dotenv` mevcut değişkeni ezmiyor.
loadRootEnv({ path: '../../.env' })
const dbName = () => new URL(process.env.MIGRATION_DATABASE_URL ?? '').pathname.slice(1)

const PAROLA = 's8c-panel-123'
const ek = Date.now().toString().slice(-7)
const YONETICI = `s8c-yonetici-${ek}@yilmaz.example`
const DIGER = `s8c-diger-${ek}@yilmaz.example`
const CALISAN = `s8c-calisan-${ek}@yilmaz.example`

async function db<T>(fn: (sql: ReturnType<typeof testAdminDb>['client']) => Promise<T>): Promise<T> {
  const admin = testAdminDb(dbName())
  try {
    return await fn(admin.client)
  } finally {
    await admin.client.end()
  }
}
const kayit = (email: string) =>
  db(async (sql) => (await sql`SELECT dashboard_layout FROM users WHERE email = ${email}`)[0]?.dashboard_layout ?? null)
const sifirla = (email: string) => db((sql) => sql`UPDATE users SET dashboard_layout = NULL WHERE email = ${email}`)

test.beforeAll(async () => {
  const hash = await hashSecret(PAROLA)
  await db(
    (sql) => sql`
    INSERT INTO users (tenant_id, email, name, role, password_hash)
    SELECT tenant_id, ${YONETICI}, ${`S8c Yönetici ${ek}`}, 'ADMIN', ${hash} FROM users WHERE email = 'admin@yilmaz.example'
    UNION ALL SELECT tenant_id, ${DIGER}, ${`S8c Diğer ${ek}`}, 'ADMIN', ${hash} FROM users WHERE email = 'admin@yilmaz.example'
    UNION ALL SELECT tenant_id, ${CALISAN}, ${`S8c Çalışan ${ek}`}, 'STAFF', ${hash} FROM users WHERE email = 'admin@yilmaz.example'`,
  )
})

async function girisYap(page: Page, email: string) {
  await page.goto('/giris')
  await page.fill('input[name="email"]', email)
  await page.fill('input[name="parola"]', PAROLA)
  await page.getByRole('button', { name: 'Giriş yap' }).click()
  await page.waitForURL('**/panel')
}

/** Kademeli giriş bitsin, fare kenarda (hover kartı kaldırıyor), sunucu eylemi bağlı. */
async function yerles(page: Page) {
  await page.mouse.move(0, 0)
  await page.waitForTimeout(2600)
}

async function duzenle(page: Page) {
  await page.getByRole('link', { name: 'Paneli düzenle' }).click()
  await page.waitForURL('**/panel?duzenle=1')
  await expect(page.getByRole('region', { name: 'Paneli düzenle' })).toBeVisible()
}

const ozet = (page: Page) => page.getByRole('region', { name: 'Özet' })
const kaydet = (page: Page) => page.getByRole('button', { name: /^(Kaydet|Kaydediliyor…)$/ })

async function deliksiz(grid: Locator) {
  const box = await grid.boundingBox()
  const cards = await grid.locator(':scope > *').evaluateAll((els) =>
    els.map((el) => {
      const r = el.getBoundingClientRect()
      return { top: Math.round(r.top), left: r.left, right: r.right }
    }),
  )
  const rows = new Map<number, { left: number; right: number }[]>()
  for (const c of cards) {
    const key = [...rows.keys()].find((t) => Math.abs(t - c.top) < 12) ?? c.top
    rows.set(key, [...(rows.get(key) ?? []), c])
  }
  for (const row of rows.values()) {
    expect(Math.abs(Math.min(...row.map((c) => c.left)) - (box?.x ?? 0))).toBeLessThan(2)
    expect(Math.abs(Math.max(...row.map((c) => c.right)) - ((box?.x ?? 0) + (box?.width ?? 0)))).toBeLessThan(2)
  }
  return cards.length
}

test.describe.configure({ mode: 'serial' })

test('bant düğmesi düzenlemeyi açıyor; değişiklik yokken Kaydet pasif; bant duruyor', async ({ page }) => {
  await sifirla(YONETICI)
  await page.setViewportSize({ width: 1440, height: 900 })
  await girisYap(page, YONETICI)
  await yerles(page)
  await duzenle(page)
  await expect(page.getByRole('region', { name: 'Uyarılar' })).toBeVisible()
  await expect(page.getByRole('link', { name: 'Paneli düzenle' })).toHaveCount(0)
  await yerles(page)
  await expect(kaydet(page)).toBeDisabled()
  await expect(page.getByRole('button', { name: 'Varsayılana dön' })).toBeDisabled()
})

test('gizleme önizlemede hemen, delik yok; Vazgeç hiçbir şey yazmıyor', async ({ page }) => {
  await sifirla(YONETICI)
  await page.setViewportSize({ width: 1440, height: 900 })
  await girisYap(page, YONETICI)
  await duzenle(page)
  await yerles(page)
  await page.getByRole('button', { name: 'Bugün giriş kartını gizle' }).click()
  expect(await deliksiz(ozet(page))).toBe(4)
  await expect(page.getByRole('button', { name: 'Bugün giriş kartını geri ekle' })).toBeVisible()
  await expect(kaydet(page)).toBeEnabled()
  await page.getByRole('link', { name: 'Vazgeç' }).click()
  await page.waitForURL(/\/panel$/)
  await yerles(page)
  expect(await deliksiz(ozet(page))).toBe(5)
  expect(await kayit(YONETICI)).toBeNull()
})

test('gizle + geniş + Kaydet: kalıcı, başka oturumda aynı; başka kullanıcı etkilenmiyor', async ({ page, browser }) => {
  await sifirla(YONETICI)
  await page.setViewportSize({ width: 1440, height: 900 })
  await girisYap(page, YONETICI)
  await duzenle(page)
  await yerles(page)
  await page.getByRole('button', { name: 'Kategori dağılımı kartını gizle' }).click()
  await page.getByRole('button', { name: 'Son hareketler kartını tam genişliğe al' }).click()
  await expect(page.getByRole('button', { name: 'Son hareketler kartını normal genişliğe al' })).toHaveAttribute(
    'aria-pressed',
    'true',
  )
  await kaydet(page).click()
  await page.waitForURL('**/panel?kaydedildi=1')
  await expect(page.getByText('Panel düzeni kaydedildi.')).toBeVisible()
  expect(await kayit(YONETICI)).toEqual({ hidden: ['kategori'], wide: ['son-hareketler'] })
  await expect(page.getByRole('region', { name: 'Kategori dağılımı' })).toHaveCount(0)

  // "Farklı cihaz": ayrı tarayıcı oturumu, çerez paylaşmıyor.
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } })
  const other = await ctx.newPage()
  try {
    await girisYap(other, YONETICI)
    await yerles(other)
    await expect(other.getByRole('region', { name: 'Kategori dağılımı' })).toHaveCount(0)
    const last = await other.locator('main section[aria-label]').last().getAttribute('aria-label')
    expect(last).toBe('Son hareketler')
  } finally {
    await ctx.close()
  }
  expect(await kayit(DIGER)).toBeNull()
})

test('geri ekleme; Varsayılana dön Kaydet’e kadar yazmıyor, Kaydet NULL yazıyor', async ({ page }) => {
  await db((sql) => sql`UPDATE users SET dashboard_layout = '{"hidden":["giris"],"wide":["kategori"]}'::text::jsonb WHERE email = ${YONETICI}`)
  await page.setViewportSize({ width: 1440, height: 900 })
  await girisYap(page, YONETICI)
  await duzenle(page)
  await yerles(page)
  await page.getByRole('button', { name: 'Bugün giriş kartını geri ekle' }).click()
  expect(await deliksiz(ozet(page))).toBe(5)
  await page.getByRole('button', { name: 'Bugün giriş kartını gizle' }).click()
  await page.getByRole('button', { name: 'Varsayılana dön' }).click()
  expect(await deliksiz(ozet(page))).toBe(5)
  await expect(page.getByRole('button', { name: /kartını geri ekle$/ })).toHaveCount(0)
  // Taslak varsayılan ama kayıt değişmedi.
  expect(await kayit(YONETICI)).toEqual({ hidden: ['giris'], wide: ['kategori'] })
  await kaydet(page).click()
  await page.waitForURL('**/panel?kaydedildi=1')
  expect(await kayit(YONETICI)).toBeNull()
})

test('kayıt başarısızsa taslak duruyor; kayıt sürerken ikinci gönderim yok', async ({ page }) => {
  await sifirla(YONETICI)
  await page.setViewportSize({ width: 1440, height: 900 })
  await girisYap(page, YONETICI)
  await duzenle(page)
  await yerles(page)

  // 1) Ağ hatası: sunucu eylemi isteği düşüyor.
  await page.route('**/panel?duzenle=1', (route) =>
    route.request().method() === 'POST' ? route.abort('failed') : route.continue(),
  )
  await page.getByRole('button', { name: 'Bugün giriş kartını gizle' }).click()
  await kaydet(page).click()
  await expect(page.getByRole('alert').filter({ hasText: 'Panel düzeni kaydedilemedi' })).toBeVisible()
  expect(page.url()).toContain('/panel?duzenle=1')
  expect(await deliksiz(ozet(page))).toBe(4)
  await expect(page.getByRole('button', { name: 'Bugün giriş kartını geri ekle' })).toBeVisible()
  expect(await kayit(YONETICI)).toBeNull()
  await page.unroute('**/panel?duzenle=1')

  // 2) Yavaş kayıt: düğme pasif, ikinci tıklama istek üretmiyor.
  let posts = 0
  await page.route('**/panel?duzenle=1', async (route) => {
    if (route.request().method() !== 'POST') return route.continue()
    posts++
    await new Promise((r) => setTimeout(r, 1500))
    return route.continue()
  })
  await kaydet(page).click()
  await expect(kaydet(page)).toHaveText('Kaydediliyor…')
  await expect(kaydet(page)).toBeDisabled()
  await expect(page.getByRole('button', { name: 'Varsayılana dön' })).toBeDisabled()
  await kaydet(page).click({ force: true })
  await page.waitForURL('**/panel?kaydedildi=1')
  expect(posts).toBe(1)
  expect(await kayit(YONETICI)).toEqual({ hidden: ['giris'], wide: [] })
})

test('açılış animasyonu düzenleme açılırken oynuyor, sonraki işlemlerde yeniden oynamıyor', async ({ page }) => {
  await db((sql) => sql`UPDATE users SET dashboard_layout = '{"hidden":["giris"],"wide":[]}'::text::jsonb WHERE email = ${YONETICI}`)
  await page.setViewportSize({ width: 1440, height: 900 })
  await girisYap(page, YONETICI)
  await yerles(page)
  await page.getByRole('link', { name: 'Paneli düzenle' }).click()
  await page.waitForURL('**/panel?duzenle=1')
  // Açılırken: kartlar kademeli giriyor.
  const ilk = await ozet(page).locator('.kademe').first().evaluate((el) => getComputedStyle(el).animationName)
  expect(ilk).toBe('kart-giris')
  await yerles(page)

  await page.getByRole('button', { name: 'Bugün giriş kartını geri ekle' }).click()
  await page.getByRole('button', { name: 'Hareket hacmi kartını tam genişliğe al' }).click()
  const giris = ozet(page).locator('.kademe').filter({ hasText: 'Bugün giriş' })
  expect(await giris.evaluate((el) => getComputedStyle(el).animationName)).toBe('none')
  // Geri eklenen kartın sayacı 0'dan saymıyor: ilk karede gerçek sayı.
  await expect(giris.locator('[data-sayac]')).toHaveAttribute('data-sayac', 'bitti')
  const tasinan = page.getByRole('region', { name: 'Hareket hacmi' })
  expect(await tasinan.evaluate((el) => getComputedStyle(el).animationName)).toBe('none')
})

test('kart bağlantıları düzenlemede çalışmıyor (inert)', async ({ page }) => {
  await sifirla(YONETICI)
  await page.setViewportSize({ width: 1440, height: 900 })
  await girisYap(page, YONETICI)
  await duzenle(page)
  await yerles(page)
  // "Tümü" kartın sağ üstünde, denetim düğmeleri de orada: oraya tıklamak
  // düğmeye düşüp korumasız da yeşil kalıyordu (dogrula). Bu yüzden iki kanıt:
  // klavye (inert içindeki öğe odak almaz) ve düğmelerden uzak bir bağlantı
  // kartının ortasına fare tıklaması ("Toplam stok" → /stok).
  const tumu = page.getByRole('region', { name: 'Hareket hacmi' }).getByText('Tümü')
  await tumu.focus()
  expect(await tumu.evaluate((el) => document.activeElement === el)).toBe(false)
  const kart = ozet(page).locator('a[href="/stok"]')
  const box = await kart.boundingBox()
  await page.mouse.click(box!.x + box!.width / 2, box!.y + box!.height * 0.7)
  await page.waitForTimeout(800)
  expect(page.url()).toContain('/panel?duzenle=1')
})

async function calisanPaneli(browser: Browser) {
  const ctx = await browser.newContext({ viewport: { width: 375, height: 812 } })
  const page = await ctx.newPage()
  return { ctx, page }
}

test('çalışanda fiyat kartı seçeneği yok; 375 px taşma yok, alt çubuk gezinmenin üstünde', async ({ browser }) => {
  const { ctx, page } = await calisanPaneli(browser)
  try {
    await girisYap(page, CALISAN)
    await duzenle(page)
    await yerles(page)
    await expect(page.getByRole('button', { name: 'Stoktaki değer kartını gizle' })).toHaveCount(0)
    await expect(page.getByRole('button', { name: 'Bugün çıkışlarınız kartını gizle' })).toHaveCount(1)
    expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0)
    const bar = await kaydet(page).boundingBox()
    const nav = await page.locator('nav.fixed').last().boundingBox()
    expect(bar!.y + bar!.height).toBeLessThanOrEqual(nav!.y)
  } finally {
    await ctx.close()
  }
})
