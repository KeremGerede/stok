import { hashSecret } from '@stok/db'
import { config as loadRootEnv } from 'dotenv'
import { testAdminDb } from '@stok/db/testing'
import { type Locator, type Page, expect, test } from '@playwright/test'

/**
 * ============================================================================
 * S8b — PANEL DÜZENE GÖRE ÇİZİLİYOR (DAT-40)
 *
 * Düzenleme ekranı S8c'de; burada düzen veritabanına doğrudan yazılıyor ve
 * çizim sınanıyor:
 *
 * 1. Kayıt yoksa bugünkü panel (5 özet kartı, bilgi sırası).
 * 2. Gizli özet kartı ızgarada delik bırakmıyor; gizli gövde kartı çizilmiyor;
 *    geniş kart sütunların altında tam genişlikte.
 * 3. Bütün özet kartları ve sol sütun gizliyse bölüm yok, ray tam genişlikte.
 * 4. Bant her durumda görünür; bilinmeyen kimlik paneli bozmuyor.
 * 5. Tercih yetki vermiyor: çalışanda "Stoktaki değer" hiç yok; başka
 *    kullanıcının paneli etkilenmiyor. 375 px'te yatay taşma yok.
 *
 * Veritabanına yazdığı için yalnız izole veritabanında ya da CI'da (T150).
 * Her koşu kendi iki kullanıcısını açıyor; demo hesaplarına yazılmıyor.
 * ============================================================================
 */

test.skip(
  !process.env.CI && process.env.E2E_IZOLE_DB !== '1',
  "Veritabanına yazıyor: yalnız izole veritabanında (E2E_IZOLE_DB=1) ya da CI'da koşar (T150)",
)

const PAROLA = 's8-panel-123'
const ek = `${Date.now().toString().slice(-7)}`
const YONETICI = `s8-yonetici-${ek}@yilmaz.example`
const CALISAN = `s8-calisan-${ek}@yilmaz.example`
// Sahip bağlantısı kök `.env`'den (t257 ile aynı gerekçe); `dotenv` mevcut değişkeni ezmiyor.
loadRootEnv({ path: '../../.env' })
const dbName = () => new URL(process.env.MIGRATION_DATABASE_URL ?? '').pathname.slice(1)

async function duzenYaz(email: string, layout: unknown) {
  const admin = testAdminDb(dbName())
  try {
    await admin.client`UPDATE users SET dashboard_layout = ${layout === null ? null : JSON.stringify(layout)}::jsonb WHERE email = ${email}`
  } finally {
    await admin.client.end()
  }
}

test.beforeAll(async () => {
  const admin = testAdminDb(dbName())
  try {
    const hash = await hashSecret(PAROLA)
    await admin.client`
      INSERT INTO users (tenant_id, email, name, role, password_hash)
      SELECT tenant_id, ${YONETICI}, ${`S8 Yönetici ${ek}`}, 'ADMIN', ${hash} FROM users WHERE email = 'admin@yilmaz.example'
      UNION ALL
      SELECT tenant_id, ${CALISAN}, ${`S8 Çalışan ${ek}`}, 'STAFF', ${hash} FROM users WHERE email = 'admin@yilmaz.example'`
  } finally {
    await admin.client.end()
  }
})

async function panelAc(page: Page, email: string) {
  await page.goto('/giris')
  await page.fill('input[name="email"]', email)
  await page.fill('input[name="parola"]', PAROLA)
  await page.getByRole('button', { name: 'Giriş yap' }).click()
  await page.waitForURL('**/panel')
  await yerles(page)
}

/** Oturum açıkken paneli yeniden yükler (giriş sayfası panele yönlendiriyor). */
async function yenile(page: Page) {
  await page.goto('/panel')
  await yerles(page)
}

/**
 * Kademeli giriş bitsin: ölçüler animasyonun son karesinden alınmalı (T303).
 * Fare kenarda: üzerinde kalan kart hover ile birkaç piksel kalkıyor.
 */
async function yerles(page: Page) {
  await page.mouse.move(0, 0)
  await page.waitForTimeout(1500)
}

const ozet = (page: Page) => page.getByRole('region', { name: 'Özet' })
const bant = (page: Page) => page.getByRole('region', { name: 'Uyarılar' })

/** Izgarada delik yok: her satırdaki kartlar kapsayıcının genişliğini dolduruyor. */
async function deliksiz(grid: Locator) {
  const box = await grid.boundingBox()
  const cards = await grid.locator(':scope > *').evaluateAll((els) =>
    els.map((el) => {
      const r = el.getBoundingClientRect()
      return { top: Math.round(r.top), left: r.left, right: r.right }
    }),
  )
  // Satır: üst kenarı 12 px içinde olan kartlar (yuvarlama ve gölge farkı).
  const rows = new Map<number, { left: number; right: number }[]>()
  for (const c of cards) {
    const key = [...rows.keys()].find((t) => Math.abs(t - c.top) < 12) ?? c.top
    rows.set(key, [...(rows.get(key) ?? []), c])
  }
  for (const row of rows.values()) {
    const minLeft = Math.min(...row.map((c) => c.left))
    const maxRight = Math.max(...row.map((c) => c.right))
    expect(Math.abs(minLeft - (box?.x ?? 0))).toBeLessThan(2)
    expect(Math.abs(maxRight - ((box?.x ?? 0) + (box?.width ?? 0)))).toBeLessThan(2)
  }
  return { cards: cards.length, rows: rows.size }
}

test('kayıt yoksa bugünkü panel: 5 özet kartı ve bilgi sırası', async ({ page }) => {
  await duzenYaz(YONETICI, null)
  await page.setViewportSize({ width: 1440, height: 900 })
  await panelAc(page, YONETICI)
  await expect(bant(page)).toBeVisible()
  expect((await deliksiz(ozet(page))).cards).toBe(5)
  const order = await page
    .locator('main section[aria-label]')
    .evaluateAll((els) => els.map((el) => el.getAttribute('aria-label')))
  expect(order.filter((a) => a !== 'Uyarılar' && !a?.startsWith('Kategori dağılımı:'))).toEqual([
    'Özet',
    'Hareket hacmi',
    'Son hareketler',
    'Kritik ürünler',
    'Stoğu olmayan ürünler',
    'Kategori dağılımı',
  ])
})

test('gizli kartlar çizilmiyor, delik yok; geniş kart sütunların altında tam genişlikte', async ({ page }) => {
  await duzenYaz(YONETICI, { hidden: ['giris', 'kategori'], wide: ['son-hareketler'] })
  await panelAc(page, YONETICI)
  for (const w of [1600, 1440, 768]) {
    await page.setViewportSize({ width: w, height: 900 })
    await yenile(page)
    const grid = await deliksiz(ozet(page))
    expect(grid.cards).toBe(4)
    await expect(ozet(page).getByText('Bugün giriş', { exact: true })).toHaveCount(0)
    await expect(page.getByRole('region', { name: 'Kategori dağılımı' })).toHaveCount(0)
  }
  await page.setViewportSize({ width: 1440, height: 900 })
  await yenile(page)
  const son = page.getByRole('region', { name: 'Son hareketler' })
  const ray = page.getByRole('region', { name: 'Kritik ürünler' })
  const sonBox = await son.boundingBox()
  const rayBox = await ray.boundingBox()
  const ozetBox = await ozet(page).boundingBox()
  // Altta ve tam genişlikte (özet bölümüyle aynı genişlik).
  expect(sonBox!.y).toBeGreaterThan(rayBox!.y + rayBox!.height - 1)
  expect(Math.abs(sonBox!.width - ozetBox!.width)).toBeLessThan(2)
  const last = await page.locator('main section[aria-label]').last().getAttribute('aria-label')
  expect(last).toBe('Son hareketler')
})

test('bütün özet kartları ve sol sütun gizli: bölüm yok, ray tam genişlikte, bant duruyor', async ({ page }) => {
  await duzenYaz(YONETICI, {
    hidden: ['urun', 'stok', 'kritik', 'giris', 'deger', 'hareket-hacmi', 'son-hareketler'],
    wide: [],
  })
  await page.setViewportSize({ width: 1440, height: 900 })
  await panelAc(page, YONETICI)
  await expect(bant(page)).toBeVisible()
  await expect(page.getByRole('link', { name: 'Hareket gir' })).toBeVisible()
  await expect(ozet(page)).toHaveCount(0)
  await expect(page.getByRole('region', { name: 'Hareket hacmi' })).toHaveCount(0)
  const bantBox = await page.locator('main > div').filter({ has: bant(page) }).first().boundingBox()
  const rayBox = await page.getByRole('region', { name: 'Kritik ürünler' }).boundingBox()
  expect(Math.abs(rayBox!.width - bantBox!.width)).toBeLessThan(2)
})

test('bilinmeyen kimlik (eski kayıt) paneli bozmuyor; bant gizlenemiyor', async ({ page }) => {
  await duzenYaz(YONETICI, { hidden: ['bant', 'uyarilar', 'eski-kart'], wide: ['urun'] })
  await panelAc(page, YONETICI)
  await expect(bant(page)).toBeVisible()
  expect((await deliksiz(ozet(page))).cards).toBe(5)
})

test('tercih yetki vermiyor; başka kullanıcının paneli etkilenmiyor; 375 px taşma yok', async ({ browser }) => {
  // Çalışanın kaydı "deger"i GÖSTERMEYİ değil gizlemeyi söyleyebilir; göstermek
  // için kayıt yolu yok. Burada "cikis" gizli: çalışan 4 kart görür, fiyat kartı yok.
  await duzenYaz(CALISAN, { hidden: ['cikis'], wide: [] })
  await duzenYaz(YONETICI, { hidden: ['stok'], wide: [] })
  const ctx = await browser.newContext({ viewport: { width: 375, height: 812 } })
  const page = await ctx.newPage()
  try {
    await panelAc(page, CALISAN)
    expect((await deliksiz(ozet(page))).cards).toBe(4)
    await expect(ozet(page).getByText('Stoktaki değer')).toHaveCount(0)
    await expect(ozet(page).getByText('Bugün çıkışlarınız')).toHaveCount(0)
    await expect(ozet(page).getByText('Toplam stok', { exact: true })).toHaveCount(1)
    const tasma = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)
    expect(tasma).toBeLessThanOrEqual(0)
  } finally {
    await ctx.close()
  }
})
