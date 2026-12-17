import { pgConstraint } from '@stok/db'
import { TEST_PASSWORD, type TestTenant, seedTestTenant, testAdminDb, testAppDb } from '@stok/db/testing'
import { AppError, DEFAULT_DASHBOARD_LAYOUT } from '@stok/shared'
import { sql } from 'drizzle-orm'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import type { Actor } from './authz'
import { getDashboardLayout, resetDashboardLayout, saveDashboardLayout } from './dashboard-layout'
import { resetTenantData } from './tenant-reset'
import { TEST_DB_NAME } from './test/db-name'

/**
 * ============================================================================
 * S8a — PANEL DÜZENİ TERCİHİ (K3), gerçek PostgreSQL
 *
 * Kullanıcı yalnız kendi düzenini yazar; başka kullanıcının ve başka
 * kiracının satırı değişmez. Tercih yalnız `dashboard_layout` sütununa
 * yazılır. "Varsayılana dön" kaydı siler. Veri temizleme tercihe dokunmaz.
 * ============================================================================
 */

const app = testAppDb(TEST_DB_NAME)
const admin = testAdminDb(TEST_DB_NAME)
const opts = { db: app.db }

let tenant: TestTenant
let other: TestTenant
let boss: Actor
let staff: Actor
let otherBoss: Actor

async function storedRow(userId: string) {
  const rows = await admin.db.execute(
    sql`SELECT dashboard_layout, role, authorized_staff, name, active FROM users WHERE id = ${userId}`,
  )
  return rows[0] as { dashboard_layout: unknown; role: string; authorized_staff: boolean; name: string; active: boolean }
}

async function errorOf(promise: Promise<unknown>): Promise<AppError> {
  const err = await promise.then(
    () => null,
    (e: unknown) => e,
  )
  expect(err).toBeInstanceOf(AppError)
  return err as AppError
}

beforeAll(async () => {
  tenant = await seedTestTenant(admin.db, 'panel-a')
  other = await seedTestTenant(admin.db, 'panel-b')
  // `tokenVersion`: veri temizliği canlı yönetici oturumu istiyor (`assertLiveAdmin`).
  boss = { tenantId: tenant.tenantId, userId: tenant.adminUserId, role: 'ADMIN', tokenVersion: 0 }
  staff = { tenantId: tenant.tenantId, userId: tenant.staffUserId, role: 'STAFF' }
  otherBoss = { tenantId: other.tenantId, userId: other.adminUserId, role: 'ADMIN' }
})

afterAll(async () => {
  await app.client.end()
  await admin.client.end()
})

describe('S8a — panel düzeni', () => {
  it('kayıt yoksa varsayılan düzen (bugünkü panel)', async () => {
    expect((await storedRow(boss.userId)).dashboard_layout).toBeNull()
    expect(await getDashboardLayout(boss, opts)).toEqual(DEFAULT_DASHBOARD_LAYOUT)
  })

  it('kullanıcı kendi düzenini kaydediyor; aynı kiracıdaki başka kullanıcı etkilenmiyor', async () => {
    await saveDashboardLayout(boss, { hidden: ['kategori', 'giris'], wide: ['son-hareketler'] }, opts)
    expect(await getDashboardLayout(boss, opts)).toEqual({ hidden: ['kategori', 'giris'], wide: ['son-hareketler'] })
    expect((await storedRow(staff.userId)).dashboard_layout).toBeNull()
    expect(await getDashboardLayout(staff, opts)).toEqual(DEFAULT_DASHBOARD_LAYOUT)
  })

  it('çalışan da kendi panelini düzenleyebiliyor (yetki istenmiyor)', async () => {
    await saveDashboardLayout(staff, { hidden: ['cikis'], wide: [] }, opts)
    expect(await getDashboardLayout(staff, opts)).toEqual({ hidden: ['cikis'], wide: [] })
    expect(await getDashboardLayout(boss, opts)).toEqual({ hidden: ['kategori', 'giris'], wide: ['son-hareketler'] })
  })

  it('başka kiracının oturumu bu kiracının kullanıcısını hedefleyemiyor', async () => {
    const before = (await storedRow(staff.userId)).dashboard_layout
    const crossed: Actor = { ...otherBoss, userId: staff.userId }
    expect((await errorOf(saveDashboardLayout(crossed, { hidden: [], wide: [] }, opts))).code).toBe('NOT_FOUND')
    expect((await errorOf(resetDashboardLayout(crossed, opts))).code).toBe('NOT_FOUND')
    expect(await getDashboardLayout(crossed, opts)).toEqual(DEFAULT_DASHBOARD_LAYOUT)
    expect((await storedRow(staff.userId)).dashboard_layout).toEqual(before)
    expect((await storedRow(otherBoss.userId)).dashboard_layout).toBeNull()
  })

  it('geçersiz düzen reddediliyor ve önceki kayıt değişmiyor', async () => {
    const before = (await storedRow(boss.userId)).dashboard_layout
    for (const bad of [{ hidden: ['bant'], wide: [] }, { hidden: [], wide: ['urun'] }, { hidden: [], wide: [], order: [] }]) {
      expect((await errorOf(saveDashboardLayout(boss, bad, opts))).code).toBe('VALIDATION_FAILED')
    }
    expect((await storedRow(boss.userId)).dashboard_layout).toEqual(before)
  })

  it('kaydetme yalnız düzen sütununa yazıyor; rol, bayrak, ad ve durum aynı', async () => {
    const before = await storedRow(staff.userId)
    await saveDashboardLayout(staff, { hidden: [], wide: ['kategori'] }, opts)
    const after = await storedRow(staff.userId)
    expect({ ...after, dashboard_layout: null }).toEqual({ ...before, dashboard_layout: null })
    expect(after.dashboard_layout).toEqual({ hidden: [], wide: ['kategori'] })
  })

  it('eski sürümden kalan bilinmeyen kart okumada yok sayılıyor', async () => {
    await admin.db.execute(
      sql`UPDATE users SET dashboard_layout = '{"hidden":["eski-kart","urun"],"wide":[]}'::jsonb WHERE id = ${otherBoss.userId}`,
    )
    expect(await getDashboardLayout(otherBoss, opts)).toEqual({ hidden: ['urun'], wide: [] })
  })

  it('veritabanı sınırı: nesne olmayan ya da aşırı büyük düzen yazılamıyor', async () => {
    for (const value of ['[]', `{"x":"${'a'.repeat(2100)}"}`]) {
      const err = await admin.db
        .execute(sql`UPDATE users SET dashboard_layout = ${value}::jsonb WHERE id = ${otherBoss.userId}`)
        .then(
          () => null,
          (e: unknown) => e,
        )
      expect(pgConstraint(err)).toBe('users_dashboard_layout_ck')
    }
  })

  it('"Varsayılana dön" kaydı siliyor', async () => {
    await resetDashboardLayout(boss, opts)
    expect((await storedRow(boss.userId)).dashboard_layout).toBeNull()
    expect(await getDashboardLayout(boss, opts)).toEqual(DEFAULT_DASHBOARD_LAYOUT)
  })

  it('işletme verisi temizliği panel tercihine dokunmuyor', async () => {
    await saveDashboardLayout(boss, { hidden: ['stok'], wide: [] }, opts)
    await resetTenantData(boss, { confirm: true, password: TEST_PASSWORD, lastResetId: null }, opts)
    expect(await getDashboardLayout(boss, opts)).toEqual({ hidden: ['stok'], wide: [] })
    expect(await getDashboardLayout(staff, opts)).toEqual({ hidden: [], wide: ['kategori'] })
  })
})
