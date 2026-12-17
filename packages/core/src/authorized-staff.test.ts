import { randomUUID } from 'node:crypto'
import { pgConstraint, pgErrorCode } from '@stok/db'
import { type TestTenant, seedTestTenant, testAdminDb, testAppDb } from '@stok/db/testing'
import {
  AppError,
  PERMISSIONS,
  PERMISSION_LABELS,
  authorizedStaffGrants,
  authorizedStaffPermissions,
  can,
  canWith,
  permissionsOf,
} from '@stok/shared'
import ExcelJS from 'exceljs'
import { sql } from 'drizzle-orm'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { type Actor, actorCan, canSeePrices, requirePermission } from './authz'
import { createExportJobHandler } from './exports'
import type { JobRecord } from './jobs'
import { createInMemoryTransport } from './mail'
import { createMovement, reverseMovement } from './movements'
import { createProduct, listProductChanges } from './products'
import { listStock } from './stock'
import { resetTenantData } from './tenant-reset'
import { TEST_DB_NAME } from './test/db-name'
import {
  createUser,
  listTenantUsers,
  readUserAuthorization,
  updateUser,
  withCurrentAuthorization,
} from './users'

/**
 * ============================================================================
 * YETKİLİ ÇALIŞAN (C mimarisi, Dilim A; U1–U6 kullanıcı kararı 2026-12-14)
 *
 * Rol STAFF kalıyor; `users.authorized_staff` bayrağı sabit bir ek yetki
 * grubunu seçiyor. Bu dosya üç şeyi gerçek PostgreSQL'de sınıyor:
 *
 *   1. Bayrak YALNIZ veritabanından gelir ve yalnız aktif STAFF'ta açılır;
 *      kaldırılınca bir sonraki istek reddedilir.
 *   2. Yasak yetkiler (kullanıcı yönetimi, veri temizleme, negatif stok)
 *      servis yolunda da kapalı: arayüzü atlayan çağrı 403 alır.
 *   3. T285: kuyruktaki Excel işi aktörü işteki rolden değil, iş anındaki
 *      güncel kullanıcıdan kurar; doğrulanamazsa dosya gitmez.
 * ============================================================================
 */

const app = testAppDb(TEST_DB_NAME)
const admin = testAdminDb(TEST_DB_NAME)
const opts = { db: app.db }

let tenant: TestTenant
let other: TestTenant
let boss: Actor
/** Belirteçten gelen ham çalışan aktörü (bayraksız). */
let staffToken: Actor

async function setFlag(userId: string, value: boolean) {
  await admin.db.execute(sql`UPDATE users SET authorized_staff = ${value} WHERE id = ${userId}`)
}

/** Belirteçten gelen aktöre web'in yaptığı gibi güncel yetkiyi ekler. */
const current = (actor: Actor) => withCurrentAuthorization(actor, opts)

async function expectForbidden(promise: Promise<unknown>) {
  const err = await promise.then(
    () => null,
    (e: unknown) => e,
  )
  expect(err).toBeInstanceOf(AppError)
  expect((err as AppError).code).toBe('FORBIDDEN')
}

beforeAll(async () => {
  tenant = await seedTestTenant(admin.db, 'yetkili-a', [{ sku: 'YC-1', name: 'Yetki Ürünü' }])
  other = await seedTestTenant(admin.db, 'yetkili-b')
  boss = { tenantId: tenant.tenantId, userId: tenant.adminUserId, role: 'ADMIN' }
  staffToken = { tenantId: tenant.tenantId, userId: tenant.staffUserId, role: 'STAFF' }
})

afterAll(async () => {
  await app.client.end()
  await admin.client.end()
})

describe('yetki grubu (roles.ts)', () => {
  it('yetkili çalışanın açık listesi U1–U6 kararıyla birebir', () => {
    // Yeni bir izin PERMISSIONS'a eklenince bu test kırmızı yanar: yetkili
    // çalışana açılıp açılmayacağı bilinçli karar ister (varsayılan kapalı).
    expect(authorizedStaffPermissions().sort()).toEqual(
      [
        'barcode:create',
        'count:approve',
        'count:start',
        'depot:manage',
        'export:excel',
        'movement:create',
        'movement:read:all',
        'movement:read:own',
        'movement:reverse',
        'price:read',
        'product:archive',
        'product:create',
        'product:read',
        'product:readHistory',
        'product:setThreshold',
        'product:update',
        'stock:read',
        'supplier:manage',
        'supplier:read',
      ].sort(),
    )
  })

  it('kullanıcı yönetimi, veri temizleme ve negatif stok kapalı', () => {
    for (const p of ['user:manage', 'data:reset', 'movement:allowNegative'] as const) {
      expect(canWith('STAFF', true, p)).toBe(false)
    }
  })

  it('çalışanın her yetkisi yetkili çalışanda da var; yönetici bayraktan etkilenmiyor', () => {
    for (const p of PERMISSIONS) {
      if (can('STAFF', p)) expect(canWith('STAFF', true, p)).toBe(true)
      expect(canWith('STAFF', false, p)).toBe(can('STAFF', p))
      expect(canWith('ADMIN', true, p)).toBe(can('ADMIN', p))
    }
  })

  it('bayrağı olmayan aktör ek yetki almıyor (varsayılan false)', () => {
    expect(actorCan(staffToken, 'product:create')).toBe(false)
    expect(canSeePrices(staffToken)).toBe(false)
    expect(actorCan({ ...staffToken, authorizedStaff: true }, 'product:create')).toBe(true)
  })
})

describe('migration 0024 ve CHECK', () => {
  it('mevcut kullanıcılar false ile başlıyor, sütun NOT NULL DEFAULT false', async () => {
    const cols = await admin.db.execute<{ is_nullable: string; column_default: string }>(
      sql`SELECT is_nullable, column_default FROM information_schema.columns
           WHERE table_name = 'users' AND column_name = 'authorized_staff'`,
    )
    expect(cols[0]).toEqual({ is_nullable: 'NO', column_default: 'false' })

    const fresh = await seedTestTenant(admin.db, 'yetkili-mig')
    const rows = await admin.db.execute<{ role: string; authorized_staff: boolean }>(
      sql`SELECT role, authorized_staff FROM users WHERE tenant_id = ${fresh.tenantId} ORDER BY role`,
    )
    expect(rows.map((r) => [r.role, r.authorized_staff])).toEqual([
      ['ADMIN', false],
      ['STAFF', false],
    ])
  })

  it('yöneticide bayrak veritabanında reddediliyor (users_authorized_staff_ck)', async () => {
    const err = await admin.db
      .execute(sql`UPDATE users SET authorized_staff = true WHERE id = ${tenant.adminUserId}`)
      .then(
        () => null,
        (e: unknown) => e,
      )
    expect(pgErrorCode(err)).toBe('23514')
    expect(pgConstraint(err)).toBe('users_authorized_staff_ck')
  })
})

describe('güncel yetki okuması (readUserAuthorization, withCurrentAuthorization)', () => {
  it('bayrak verilince sonraki istek ek yetkiyle, kaldırılınca bir sonraki istek yetkisiz', async () => {
    await setFlag(tenant.staffUserId, true)
    const granted = await current(staffToken)
    expect(granted.authorizedStaff).toBe(true)
    expect(() => requirePermission(granted, 'product:create')).not.toThrow()

    await setFlag(tenant.staffUserId, false)
    const revoked = await current(staffToken)
    expect(revoked.authorizedStaff).toBe(false)
    expect(() => requirePermission(revoked, 'product:create')).toThrow(AppError)
  })

  it('pasif kullanıcıda bayrak açılmıyor', async () => {
    const u = await createUser(
      boss,
      { email: `pasif-${randomUUID().slice(0, 6)}@yetkili.test`, name: 'Pasif Yetkili', role: 'STAFF', password: 'parola-123', authorizedStaff: true, authorizedStaffConfirmed: true },
      opts,
    )
    await updateUser(boss, u.id, { active: false }, opts)
    const actor = await current({ tenantId: tenant.tenantId, userId: u.id, role: 'STAFF' })
    expect(actor.authorizedStaff).toBe(false)
  })

  it('başka işletmenin kullanıcısı RLS altında görünmüyor, bayrak açılmıyor', async () => {
    await setFlag(other.staffUserId, true)
    // Kendi kiracısıyla okununca var...
    expect((await readUserAuthorization(other.tenantId, other.staffUserId, opts))?.authorizedStaff).toBe(true)
    // ...ama başka kiracının bağlamında satır yok.
    expect(await readUserAuthorization(tenant.tenantId, other.staffUserId, opts)).toBeNull()
    const forged = await current({ tenantId: tenant.tenantId, userId: other.staffUserId, role: 'STAFF' })
    expect(forged.authorizedStaff).toBe(false)
    await setFlag(other.staffUserId, false)
  })

  it('bozuk kimlik sorguya gitmeden null', async () => {
    expect(await readUserAuthorization(tenant.tenantId, 'not-a-uuid', opts)).toBeNull()
  })

  it('istemcinin gönderdiği bayrak dikkate alınmıyor: veritabanı false ise false', async () => {
    const actor = await current({ ...staffToken, authorizedStaff: true })
    expect(actor.authorizedStaff).toBe(false)
  })
})

describe('K13 — yetkili çalışan onayı (S7)', () => {
  const codeOf = (p: Promise<unknown>) =>
    p.then(
      () => null,
      (e: unknown) => (e as AppError).code,
    )
  const flagOf = async (userId: string) => (await readUserAuthorization(tenant.tenantId, userId, opts))?.authorizedStaff
  const newStaff = (tag: string, extra: Record<string, unknown> = {}) =>
    createUser(
      boss,
      { email: `k13-${tag}-${randomUUID().slice(0, 6)}@yetkili.test`, name: `K13 ${tag}`, role: 'STAFF', password: 'parola-123', ...extra },
      opts,
    )

  it('onay penceresinin listesi izin kümelerinden türüyor', () => {
    const staff = new Set(permissionsOf('STAFF'))
    const grants = authorizedStaffGrants()
    expect(grants.added).toEqual(authorizedStaffPermissions().filter((p) => !staff.has(p)).map((p) => PERMISSION_LABELS[p]))
    expect(grants.withheld).toEqual(
      [...PERMISSIONS].filter((p) => !canWith('STAFF', true, p)).map((p) => PERMISSION_LABELS[p]),
    )
    expect(grants.withheld).toContain(PERMISSION_LABELS['user:manage'])
    expect(grants.added).not.toContain(PERMISSION_LABELS['data:reset'])
  })

  it('false → true onaysız reddediliyor, bayrak değişmiyor; onayla kaydediliyor', async () => {
    const u = await newStaff('ver')
    expect(await codeOf(updateUser(boss, u.id, { authorizedStaff: true }, opts))).toBe('AUTHORIZED_STAFF_UNCONFIRMED')
    expect(await codeOf(updateUser(boss, u.id, { authorizedStaff: true, authorizedStaffConfirmed: false }, opts))).toBe(
      'AUTHORIZED_STAFF_UNCONFIRMED',
    )
    expect(await flagOf(u.id)).toBe(false)
    expect((await updateUser(boss, u.id, { authorizedStaff: true, authorizedStaffConfirmed: true }, opts)).authorizedStaff).toBe(true)
  })

  it('true → true onay istemiyor; kaldırma onaysız reddediliyor, bayrak kalıyor; onayla kaldırılıyor', async () => {
    const u = await newStaff('kalan', { authorizedStaff: true, authorizedStaffConfirmed: true })
    expect((await updateUser(boss, u.id, { authorizedStaff: true }, opts)).authorizedStaff).toBe(true)
    expect(await codeOf(updateUser(boss, u.id, { authorizedStaff: false }, opts))).toBe('AUTHORIZED_STAFF_REVOKE_UNCONFIRMED')
    // Aynı istekteki başka alan da yazılmıyor.
    expect(await codeOf(updateUser(boss, u.id, { authorizedStaff: false, name: 'K13 Değişmeyen' }, opts))).toBe(
      'AUTHORIZED_STAFF_REVOKE_UNCONFIRMED',
    )
    expect(await flagOf(u.id)).toBe(true)
    expect((await listTenantUsers(boss, opts)).some((p) => p.name === 'K13 Değişmeyen')).toBe(false)
    expect((await updateUser(boss, u.id, { authorizedStaff: false, authorizedStaffConfirmed: true }, opts)).authorizedStaff).toBe(
      false,
    )
    // Zaten yetkisiz çalışanda açık false onay istemiyor (kaldırılacak yetki yok).
    expect((await updateUser(boss, u.id, { authorizedStaff: false }, opts)).authorizedStaff).toBe(false)
  })

  it('kaldırma onayı yalnız bayrağa: yöneticiye yükseltme ve pasifleştirme etkilenmiyor', async () => {
    const promoted = await newStaff('rol', { authorizedStaff: true, authorizedStaffConfirmed: true })
    expect(await updateUser(boss, promoted.id, { role: 'ADMIN' }, opts)).toMatchObject({ role: 'ADMIN', authorizedStaff: false })
    const paused = await newStaff('pasif', { authorizedStaff: true, authorizedStaffConfirmed: true })
    expect(await updateUser(boss, paused.id, { active: false }, opts)).toMatchObject({ active: false, authorizedStaff: true })
    expect(await updateUser(boss, paused.id, { active: true }, opts)).toMatchObject({ active: true, authorizedStaff: true })
  })

  it('yeni kullanıcı yetkiyle yalnız onayla açılıyor; onaysız kayıt hiç yazılmıyor', async () => {
    const email = `k13-yeni-${randomUUID().slice(0, 6)}@yetkili.test`
    const raw = { email, name: 'K13 Yeni', role: 'STAFF', password: 'parola-123', authorizedStaff: true }
    expect(await codeOf(createUser(boss, raw, opts))).toBe('AUTHORIZED_STAFF_UNCONFIRMED')
    expect((await listTenantUsers(boss, opts)).some((p) => p.name === 'K13 Yeni')).toBe(false)
    expect(await createUser(boss, { ...raw, authorizedStaffConfirmed: true }, opts)).toMatchObject({ authorizedStaff: true })
  })

  it('yönetici rolünde onay aranmıyor, bayrak yine false (rol güvenliği değişmedi)', async () => {
    const created = await createUser(
      boss,
      { email: `k13-yon-${randomUUID().slice(0, 6)}@yetkili.test`, name: 'K13 Yön', role: 'ADMIN', password: 'parola-123', authorizedStaff: true },
      opts,
    )
    expect(created).toMatchObject({ role: 'ADMIN', authorizedStaff: false })
    const u = await newStaff('yuksel')
    expect(await updateUser(boss, u.id, { role: 'ADMIN', authorizedStaff: true }, opts)).toMatchObject({
      role: 'ADMIN',
      authorizedStaff: false,
    })
    // Yönetici → çalışan + yetki aynı istekte: bu da yetki verilmesi.
    expect(await codeOf(updateUser(boss, u.id, { role: 'STAFF', authorizedStaff: true }, opts))).toBe(
      'AUTHORIZED_STAFF_UNCONFIRMED',
    )
    expect(await flagOf(u.id)).toBe(false)
  })

  it('onay alanı yetkiyi tek başına açmıyor; yetki denetimi onaydan önce', async () => {
    const u = await newStaff('yalniz')
    expect((await updateUser(boss, u.id, { authorizedStaffConfirmed: true }, opts)).authorizedStaff).toBe(false)
    await expectForbidden(updateUser(staffToken, u.id, { authorizedStaff: true, authorizedStaffConfirmed: true }, opts))
    expect(await flagOf(u.id)).toBe(false)
  })
})

describe('kullanıcı yönetimi', () => {
  it('yönetici yetki veriyor, alan gelmezse koruyor, açık false ile kaldırıyor', async () => {
    const u = await createUser(
      boss,
      { email: `ver-${randomUUID().slice(0, 6)}@yetkili.test`, name: 'Yetki Ver', role: 'STAFF', password: 'parola-123' },
      opts,
    )
    expect(u.authorizedStaff).toBe(false)

    expect((await updateUser(boss, u.id, { authorizedStaff: true, authorizedStaffConfirmed: true }, opts)).authorizedStaff).toBe(true)
    // Ad düzeltmesi bayrağa dokunmuyor.
    expect((await updateUser(boss, u.id, { name: 'Yetki Ver 2' }, opts)).authorizedStaff).toBe(true)
    expect((await updateUser(boss, u.id, { authorizedStaff: false, authorizedStaffConfirmed: true }, opts)).authorizedStaff).toBe(false)
  })

  it('yöneticiye yükseltmede bayrak sıfırlanıyor; geri düşürülünce yetkisiz çalışan', async () => {
    const u = await createUser(
      boss,
      { email: `yuksel-${randomUUID().slice(0, 6)}@yetkili.test`, name: 'Yükselen', role: 'STAFF', password: 'parola-123', authorizedStaff: true, authorizedStaffConfirmed: true },
      opts,
    )
    expect(u.authorizedStaff).toBe(true)
    const promoted = await updateUser(boss, u.id, { role: 'ADMIN', authorizedStaff: true }, opts)
    expect(promoted).toMatchObject({ role: 'ADMIN', authorizedStaff: false })
    const demoted = await updateUser(boss, u.id, { role: 'STAFF' }, opts)
    expect(demoted).toMatchObject({ role: 'STAFF', authorizedStaff: false })
  })

  it('yönetici olarak oluşturulan kullanıcıda bayrak yazılmıyor', async () => {
    const u = await createUser(
      boss,
      { email: `yon-${randomUUID().slice(0, 6)}@yetkili.test`, name: 'Yeni Yönetici', role: 'ADMIN', password: 'parola-123', authorizedStaff: true },
      opts,
    )
    expect(u).toMatchObject({ role: 'ADMIN', authorizedStaff: false })
  })

  it('çalışan ve yetkili çalışan kendine ya da başkasına yetki veremiyor, kullanıcı ekleyemiyor', async () => {
    await setFlag(tenant.staffUserId, true)
    const authorized = await current(staffToken)
    expect(authorized.authorizedStaff).toBe(true)
    for (const actor of [staffToken, authorized]) {
      await expectForbidden(updateUser(actor, actor.userId, { authorizedStaff: true }, opts))
      await expectForbidden(updateUser(actor, tenant.adminUserId, { role: 'STAFF' }, opts))
      await expectForbidden(
        createUser(actor, { email: `x-${randomUUID().slice(0, 6)}@yetkili.test`, name: 'X', role: 'STAFF', password: 'parola-123' }, opts),
      )
    }
    await setFlag(tenant.staffUserId, false)
  })

  it('başka işletmenin kullanıcısına yetki verilemiyor', async () => {
    const err = await updateUser(boss, other.staffUserId, { authorizedStaff: true }, opts).then(
      () => null,
      (e: unknown) => e,
    )
    expect((err as AppError).code).toBe('NOT_FOUND')
    expect((await readUserAuthorization(other.tenantId, other.staffUserId, opts))?.authorizedStaff).toBe(false)
  })

  it('son yönetici koruması değişmedi: yetkili çalışan yönetici sayılmıyor', async () => {
    const solo = await seedTestTenant(admin.db, 'yetkili-solo')
    const soloBoss: Actor = { tenantId: solo.tenantId, userId: solo.adminUserId, role: 'ADMIN' }
    await updateUser(soloBoss, solo.staffUserId, { authorizedStaff: true, authorizedStaffConfirmed: true }, opts)
    // Tek yönetici kendini düşüremez; yetkili çalışanın varlığı bunu değiştirmez.
    const err = await updateUser(soloBoss, solo.adminUserId, { role: 'STAFF' }, opts).then(
      () => null,
      (e: unknown) => e,
    )
    expect((err as AppError).code).toBe('SELF_LOCKOUT')
    // Başka bir yönetici, tek yöneticiyi düşüremez: yetkili çalışan "kalan yönetici" sayılmaz.
    const second = await createUser(
      soloBoss,
      { email: `ikinci-${randomUUID().slice(0, 6)}@yetkili.test`, name: 'İkinci', role: 'ADMIN', password: 'parola-123' },
      opts,
    )
    const secondBoss: Actor = { tenantId: solo.tenantId, userId: second.id, role: 'ADMIN' }
    await updateUser(soloBoss, second.id, { active: false }, opts)
    const err2 = await updateUser(secondBoss, solo.adminUserId, { role: 'STAFF' }, opts).then(
      () => null,
      (e: unknown) => e,
    )
    expect((err2 as AppError).code).toBe('LAST_ADMIN')
  })
})

describe('servis yolunda yetkiler (arayüzü atlayan çağrı)', () => {
  let authorized: Actor

  beforeAll(async () => {
    await setFlag(tenant.staffUserId, true)
    authorized = await current(staffToken)
  })

  afterAll(async () => {
    await setFlag(tenant.staffUserId, false)
  })

  it('normal çalışanın yetkileri değişmedi: ürün açamıyor, fiyat görmüyor', async () => {
    await expectForbidden(
      createProduct(staffToken, { sku: `YS-${randomUUID().slice(0, 6)}`, name: 'Olmaz', barcodes: [] }, opts),
    )
    const row = (await listStock(staffToken, { search: 'YC-1' }, opts)).rows[0]!
    expect(Object.hasOwn(row, 'purchasePrice')).toBe(false)
  })

  it('yetkili çalışan ürün açıyor ve fiyatı görüyor', async () => {
    const product = await createProduct(
      authorized,
      { sku: `YP-${randomUUID().slice(0, 6)}`, name: 'Yetkili Ürünü', purchasePrice: 7.5, barcodes: [{ barcode: `yb-${randomUUID().slice(0, 8)}` }] },
      opts,
    )
    const row = (await listStock(authorized, { search: product.sku }, opts)).rows[0]!
    expect(row.purchasePrice).toBe(7.5)
    // U1: ürün değişiklik geçmişi açık.
    expect((await listProductChanges(authorized, product.productId, opts)).length).toBeGreaterThan(0)
  })

  it('U3: kullanıcı listesini görüyor', async () => {
    const people = await listTenantUsers(authorized, opts)
    expect(people.map((p) => p.id)).toContain(tenant.adminUserId)
  })

  it('U5: başkasının hareketini geri alıyor; geri alan kişi satırda, özgün satır yerinde', async () => {
    const moved = await createMovement(
      boss,
      {
        idempotencyKey: randomUUID(),
        barcode: tenant.products['YC-1']!.barcode,
        qty: 5,
        reason: 'PURCHASE',
        clientCreatedAt: new Date().toISOString(),
      },
      opts,
    )
    const rev = await reverseMovement(
      authorized,
      { idempotencyKey: randomUUID(), movementId: moved.movementId, note: 'Yanlış okutuldu', clientCreatedAt: new Date().toISOString() },
      opts,
    )
    expect(rev.reversesId).toBe(moved.movementId)
    const rows = await admin.db.execute<{ id: string; user_id: string; reverses_id: string | null }>(
      sql`SELECT id, user_id, reverses_id FROM stock_movements WHERE id = ${moved.movementId} OR reverses_id = ${moved.movementId}`,
    )
    expect(rows.find((r) => r.id === moved.movementId)?.user_id).toBe(tenant.adminUserId)
    expect(rows.find((r) => r.reverses_id === moved.movementId)?.user_id).toBe(tenant.staffUserId)
  })

  it('U4: negatif stok izni yok', async () => {
    await expectForbidden(
      createMovement(
        authorized,
        {
          idempotencyKey: randomUUID(),
          barcode: tenant.products['YC-1']!.barcode,
          qty: 10_000,
          reason: 'SALE',
          allowNegative: true,
          clientCreatedAt: new Date().toISOString(),
        },
        opts,
      ),
    )
  })

  it('veri temizleme servis çağrısında da reddediliyor', async () => {
    await expectForbidden(resetTenantData(authorized, { confirm: true }, opts))
  })
})

describe('T285 - kuyruktaki Excel işi güncel kullanıcıyla çalışır', () => {
  const mail = createInMemoryTransport()
  const handler = () => createExportJobHandler(mail, opts)

  function job(overrides: Partial<JobRecord> = {}): JobRecord {
    return {
      id: randomUUID(),
      tenantId: tenant.tenantId,
      kind: 'STOCK_EXPORT',
      status: 'RUNNING',
      // Eski kayıtlardaki `role` alanı bilerek YÖNETİCİ: işleyici onu okumamalı.
      params: { role: 'ADMIN' },
      requestedBy: tenant.staffUserId,
      notifyEmail: 'rapor@yetkili.test',
      attempts: 1,
      maxAttempts: 2,
      lastErrorCode: null,
      lastErrorMessage: null,
      result: null,
      nextAttemptAt: null,
      createdAt: new Date(),
      ...overrides,
    } as JobRecord
  }

  async function headerCount(): Promise<number> {
    const content = mail.sent.at(-1)!.attachments![0]!.content
    const workbook = new ExcelJS.Workbook()
    await workbook.xlsx.load(Buffer.from(content) as unknown as Parameters<typeof workbook.xlsx.load>[0])
    return workbook.worksheets[0]!.getRow(1).cellCount
  }

  it('isteyen yoksa reddediliyor (eski davranış: ADMIN aktör)', async () => {
    const before = mail.sent.length
    await expectForbidden(handler()(job({ requestedBy: null })))
    expect(mail.sent.length).toBe(before)
  })

  it('isteyen bulunamazsa ya da başka işletmedeyse reddediliyor', async () => {
    await expectForbidden(handler()(job({ requestedBy: randomUUID() })))
    await expectForbidden(handler()(job({ requestedBy: other.adminUserId })))
  })

  it('pasif kullanıcının işi reddediliyor', async () => {
    const u = await createUser(
      boss,
      { email: `kuyruk-${randomUUID().slice(0, 6)}@yetkili.test`, name: 'Kuyruk', role: 'STAFF', password: 'parola-123', authorizedStaff: true, authorizedStaffConfirmed: true },
      opts,
    )
    await updateUser(boss, u.id, { active: false }, opts)
    await expectForbidden(handler()(job({ requestedBy: u.id })))
  })

  it('yetkisi kaldırılan (ya da hiç olmayan) çalışanın işi reddediliyor; params.role yok sayılıyor', async () => {
    await setFlag(tenant.staffUserId, false)
    const before = mail.sent.length
    await expectForbidden(handler()(job()))
    expect(mail.sent.length).toBe(before)
  })

  it('yetkili çalışanın dosyası fiyat sütunlarıyla gidiyor', async () => {
    await setFlag(tenant.staffUserId, true)
    const result = await handler()(job())
    expect(result.deliveredTo).toBe('rapor@yetkili.test')
    // 8 temel + Alış ve Satış Fiyatı.
    expect(await headerCount()).toBe(10)
    await setFlag(tenant.staffUserId, false)
  })

  it('yöneticinin dosyası fiyatlı, kayıtta rol olmasa da', async () => {
    await handler()(job({ requestedBy: tenant.adminUserId, params: {} }))
    expect(await headerCount()).toBe(10)
  })
})
