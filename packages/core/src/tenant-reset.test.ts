import { randomUUID } from 'node:crypto'
import { pgErrorCode } from '@stok/db'
import {
  TEST_PASSWORD,
  type TestTenant,
  seedOpeningStock,
  seedTestTenant,
  testAdminDb,
  testAppDb,
} from '@stok/db/testing'
import { AppError, errorText } from '@stok/shared'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { login } from './auth'
import type { Actor } from './authz'
import { archiveDepot, createDepot } from './depot-management'
import { parseProductFile } from './import'
import { appendImportRows, beginImportRun, finalizeImportPreview, startImportRun } from './import-runs'
import { checkStockInvariant, createMovement, reverseMovement, transferStock } from './movements'
import { createProduct } from './products'
import { LOGIN_EMAIL_POLICY, readAttempts } from './rate-limit'
import { dashboardSummary } from './stock'
import { getResetContext, resetTenantData } from './tenant-reset'
import { TEST_DB_NAME } from './test/db-name'
import { runImport } from './test/import-run'

/**
 * T257, ADR-010 — İŞLETME VERİSİ TEMİZLEME. Yalnız izole test veritabanında
 * (`stok_test_core`), gerçek PostgreSQL ve `stok_app` rolüyle: yetki, kiracı
 * kapsamı, defter istisnası ve kilit sırası veritabanının kendisinde.
 */

const app = testAppDb(TEST_DB_NAME, 8)
const admin = testAdminDb(TEST_DB_NAME)
const db = app.db
const opts = { db }
/** Pencerenin gönderdiği tam onay: kutucuk, hesabın parolası, görülen son temizlik kaydı. */
const INPUT = { confirm: true, password: TEST_PASSWORD, lastResetId: null }

let other: TestTenant
let otherBoss: Actor

beforeAll(async () => {
  other = await seedTestTenant(admin.db, `reset-diger-${randomUUID().slice(0, 6)}`)
  otherBoss = { tenantId: other.tenantId, userId: other.adminUserId, role: 'ADMIN', tokenVersion: 0 }
  await fill(other)
})

afterAll(async () => {
  await app.client.end()
  await admin.client.end()
})

const TABLES = [
  'products',
  'product_barcodes',
  'stock_movements',
  'current_stock',
  'product_price_changes',
  'product_changes',
  'import_runs',
  'import_run_rows',
  'depots',
  'locations',
] as const

/** Kiracının tablo başına satır sayısı, sahip rolüyle (RLS'siz). */
async function counts(tenantId: string): Promise<Record<string, number>> {
  const out: Record<string, number> = {}
  for (const table of [...TABLES, 'users', 'supplier_items', 'tenant_resets']) {
    const [row] = await admin.client.unsafe<{ n: number }[]>(
      `SELECT count(*)::int AS n FROM ${table} WHERE tenant_id = $1`,
      [tenantId],
    )
    out[table] = row!.n
  }
  return out
}

async function freshTenant() {
  const t = await seedTestTenant(admin.db, `reset-${randomUUID().slice(0, 6)}`)
  // Erişim belirtecinden gelen aktör gibi: belirteç sürümü veritabanındakiyle (0) aynı.
  const boss: Actor = { tenantId: t.tenantId, userId: t.adminUserId, role: 'ADMIN', tokenVersion: 0 }
  const staff: Actor = { tenantId: t.tenantId, userId: t.staffUserId, role: 'STAFF', tokenVersion: 0 }
  return { t, boss, staff }
}

/** Silinecek her türden veri: stok, depo, konum, aktarım, fiyat geçmişi, tedarikçi eşleşmesi. */
async function fill(t: TestTenant) {
  const boss: Actor = { tenantId: t.tenantId, userId: t.adminUserId, role: 'ADMIN' }
  const [first] = Object.values(t.products)
  await seedOpeningStock(admin.db, t, first!.id, '10')
  const [depot] = await admin.client<{ id: string }[]>`
    INSERT INTO depots (tenant_id, name) VALUES (${t.tenantId}, ${`Depo ${randomUUID().slice(0, 4)}`}) RETURNING id`
  await admin.client`
    INSERT INTO stock_movements (tenant_id, product_id, user_id, delta, reason, idempotency_key, depot_id)
    VALUES (${t.tenantId}, ${first!.id}, ${t.adminUserId}, 4, 'PURCHASE', ${randomUUID()}, ${depot!.id})`
  const [loc] = await admin.client<{ id: string }[]>`
    INSERT INTO locations (tenant_id, code, name) VALUES (${t.tenantId}, ${`R-${randomUUID().slice(0, 6)}`}, 'Test Rafı') RETURNING id`
  await admin.client`UPDATE products SET location_id = ${loc!.id} WHERE id = ${first!.id}`
  // Bitmiş aktarım: fiyatlı yeni ürün açtığı için fiyat geçmişine bağlı (DAT-29).
  const sku = `RS-${randomUUID().slice(0, 6)}`
  await runImport(
    boss,
    await parseProductFile(Buffer.from(`Stok Kodu;Ürün Adı;Alış Fiyatı\n${sku};Aktarılan;7`, 'utf8'), 'a.csv'),
    db,
  )
  const supplierId = randomUUID()
  await admin.client`
    INSERT INTO suppliers (id, tenant_id, name, default_currency, default_tax_mode, default_price_type)
    VALUES (${supplierId}, ${t.tenantId}, 'Toptancı', 'TRY', 'EXCLUDED', 'NET')`
  const [item] = await admin.client<{ id: string }[]>`
    INSERT INTO supplier_items (tenant_id, supplier_id, supplier_code, name, price, currency, tax_mode,
                                price_type, fetched_at, product_id, match_state)
    VALUES (${t.tenantId}, ${supplierId}, 'K-1', 'Kalem', 10, 'TRY', 'EXCLUDED', 'NET', now(), ${first!.id}, 'MANUAL')
    RETURNING id`
  // Tedarikçi fiyat geçmişi: korunanlar listesinde (K2); ürün fiyat geçmişinden ayrı tablo.
  await admin.client`
    INSERT INTO supplier_price_changes (tenant_id, supplier_item_id, old_price, old_currency, old_tax_mode,
                                        old_price_type, new_price, new_currency, new_tax_mode, new_price_type)
    VALUES (${t.tenantId}, ${item!.id}, 8, 'TRY', 'EXCLUDED', 'NET', 10, 'TRY', 'EXCLUDED', 'NET')`
}

/** Tedarikçi fiyat geçmişinin bütün sütunları; temizlik öncesi ve sonrası birebir karşılaştırma için. */
async function supplierPriceHistory(tenantId: string) {
  return admin.client.unsafe(
    'SELECT * FROM supplier_price_changes WHERE tenant_id = $1 ORDER BY id',
    [tenantId],
  )
}

async function code(p: Promise<unknown>): Promise<string> {
  try {
    await p
    return 'OK'
  } catch (err) {
    if (err instanceof AppError) return err.code
    return pgErrorCode(err) ?? String(err)
  }
}

/** Uygulama rolüyle açık tutulan bir transaction: `release` çağrılınca commit eder. */
function heldTransaction(tenantId: string, work: (sql: typeof app.client) => Promise<unknown>) {
  let release!: () => void
  const gate = new Promise<void>((r) => {
    release = r
  })
  let ready!: () => void
  const started = new Promise<void>((r) => {
    ready = r
  })
  const done = app.client.begin(async (sql) => {
    await sql`SELECT set_config('app.tenant_id', ${tenantId}, true)`
    const result = await work(sql as unknown as typeof app.client)
    ready()
    await gate
    return result
  })
  return { started, release, done }
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))

describe('temizleme', () => {
  it('yönetici onayla temizliyor: listedeki bütün veri gidiyor, kullanıcılar ve tedarikçi kalıyor; öteki işletme değişmiyor', async () => {
    const { t, boss } = await freshTenant()
    await fill(t)
    const otherBefore = await counts(other.tenantId)
    const before = await counts(t.tenantId)
    expect(before.stock_movements).toBeGreaterThan(0)
    expect(before.product_price_changes).toBeGreaterThan(0)
    expect(before.product_changes).toBeGreaterThan(0)

    const result = await resetTenantData(boss, INPUT, opts)
    expect(result.products).toBe(before.products)
    expect(result.movements).toBe(before.stock_movements)
    expect(result.supplierLinks).toBe(1)

    const after = await counts(t.tenantId)
    for (const table of TABLES) expect(after[table], table).toBe(0)
    expect(after.users).toBe(before.users)
    expect(after.supplier_items).toBe(1)
    expect(after.tenant_resets).toBe(1)
    const [item] = await admin.client<{ product_id: string | null; match_state: string }[]>`
      SELECT product_id, match_state FROM supplier_items WHERE tenant_id = ${t.tenantId}`
    expect(item).toEqual({ product_id: null, match_state: 'UNMATCHED' })
    const [log] = await admin.client<{ reset_by: string }[]>`
      SELECT reset_by FROM tenant_resets WHERE tenant_id = ${t.tenantId}`
    expect(log!.reset_by).toBe(t.adminUserId)
    const [tenant] = await admin.client<{ n: number }[]>`SELECT count(*)::int AS n FROM tenants WHERE id = ${t.tenantId}`
    expect(tenant!.n).toBe(1)

    // Panel: ürün sayısı, toplam stok ve envanter değeri sıfır (T256, PRC-12).
    const summary = await dashboardSummary(boss, new Date(0), opts)
    expect(summary.productCount).toBe(0)
    expect(summary.stockTotals).toEqual([])
    expect(summary.stockValue).toBe(0)

    expect(await counts(other.tenantId)).toEqual(otherBefore)
  })

  it('tedarikçi fiyat geçmişi temizlikten sonra aynı içerikle kalıyor; öteki işletmeninki de', async () => {
    const { t, boss } = await freshTenant()
    await fill(t)
    const before = await supplierPriceHistory(t.tenantId)
    const otherBefore = await supplierPriceHistory(other.tenantId)
    expect(before.length).toBeGreaterThan(0)

    expect(await code(resetTenantData(boss, INPUT, opts))).toBe('OK')

    // Bütün sütunlar: fiyat, para birimi, vergi, tür, oluşturulma anı, kalem bağı.
    // Kalemin ürün eşleşmesi çözülüyor ama geçmiş satırı ona dokunmuyor.
    expect(await supplierPriceHistory(t.tenantId)).toEqual(before)
    expect(await supplierPriceHistory(other.tenantId)).toEqual(otherBefore)
  })

  it('aynı stok koduyla yeniden kurulum çalışıyor', async () => {
    const { t, boss } = await freshTenant()
    const sku = Object.values(t.products)[0]!.sku
    await resetTenantData(boss, INPUT, opts)
    await expect(createProduct(boss, { sku, name: 'Yeniden' }, opts)).resolves.toBeTruthy()
  })

  it('çalışan temizleyemiyor; onaysız ya da eksik onaylı istek reddediliyor; hiçbir şey silinmiyor', async () => {
    const { t, boss, staff } = await freshTenant()
    const before = await counts(t.tenantId)
    expect(await code(resetTenantData(staff, INPUT, opts))).toBe('FORBIDDEN')
    expect(await code(resetTenantData(boss, {}, opts))).toBe('VALIDATION_FAILED')
    const { confirm: _, ...noConfirm } = INPUT
    expect(await code(resetTenantData(boss, noConfirm, opts))).toBe('VALIDATION_FAILED')
    expect(await code(resetTenantData(boss, { ...INPUT, confirm: false }, opts))).toBe('VALIDATION_FAILED')
    expect(await code(resetTenantData(boss, { ...INPUT, confirm: 'true' }, opts))).toBe('VALIDATION_FAILED')
    expect(await counts(t.tenantId)).toEqual(before)
  })

  it('işlenmekte olan aktarım varken reddediliyor; hiçbir şey silinmiyor (K4)', async () => {
    const { t, boss } = await freshTenant()
    const file = await parseProductFile(Buffer.from('Stok Kodu;Ürün Adı\nRN-1;Bir', 'utf8'), 'r.csv')
    const { runId } = await startImportRun(
      boss,
      { fileName: 'r.csv', fileBytes: 1, totalRows: 1, columns: file.columns },
      opts,
    )
    await appendImportRows(boss, runId, { rows: file.rows }, opts)
    await finalizeImportPreview(boss, runId, {}, opts)
    await beginImportRun(boss, runId, {}, opts)
    const before = await counts(t.tenantId)
    expect(await code(resetTenantData(boss, INPUT, opts))).toBe('DATA_RESET_IMPORT_RUNNING')
    expect(await counts(t.tenantId)).toEqual(before)
  })
})

describe('eşzamanlılık', () => {
  it('temizlikten önce başlamış, commit edilmemiş ürün ve hareket temizlik sonrası kalmıyor', async () => {
    const { t, boss } = await freshTenant()
    const productId = randomUUID()
    const held = heldTransaction(t.tenantId, async (sql) => {
      await sql`INSERT INTO products (id, tenant_id, sku, name) VALUES (${productId}, ${t.tenantId}, 'BEKLEYEN', 'Bekleyen')`
      await sql`
        INSERT INTO stock_movements (tenant_id, product_id, user_id, delta, reason, idempotency_key)
        VALUES (${t.tenantId}, ${productId}, ${t.adminUserId}, 3, 'PURCHASE', ${randomUUID()})`
    })
    await held.started
    const reset = resetTenantData(boss, INPUT, opts)
    await sleep(300)
    held.release()
    await held.done
    await reset
    const after = await counts(t.tenantId)
    for (const table of TABLES) expect(after[table], table).toBe(0)
  })

  it('temizlik sürerken gelen ürün oluşturma bekliyor ve temizlikten SONRA yazılıyor; öteki işletme beklemiyor', async () => {
    const { t, boss } = await freshTenant()
    // Temizliği uygulama rolüyle açık tutulan transaction'da çalıştır.
    const held = heldTransaction(t.tenantId, (sql) => sql`SELECT public.tenant_reset_data(${t.adminUserId}::uuid)`)
    await held.started

    let created = false
    const late = createProduct(boss, { sku: 'GEC-GELEN', name: 'Geç' }, opts).then((p) => {
      created = true
      return p
    })
    // Öteki işletme kilitlenmiyor: kendi ürününü hemen açabiliyor.
    await expect(createProduct(otherBoss, { sku: `B-${randomUUID().slice(0, 6)}`, name: 'Öteki' }, opts)).resolves.toBeTruthy()
    await sleep(300)
    expect(created).toBe(false)

    held.release()
    await held.done
    await late
    const after = await counts(t.tenantId)
    // Sıralandı: temizlik bitti, sonra yeni ürün yazıldı; eski veri yok.
    expect(after.products).toBe(1)
    expect(after.stock_movements).toBe(0)
  })

  it('önizlenmiş aktarım temizlik sırasında RUNNING olamıyor; temizlikten sonra kayıt yok', async () => {
    const { t, boss } = await freshTenant()
    const file = await parseProductFile(Buffer.from('Stok Kodu;Ürün Adı\nPV-1;Bir', 'utf8'), 'p.csv')
    const { runId } = await startImportRun(
      boss,
      { fileName: 'p.csv', fileBytes: 1, totalRows: 1, columns: file.columns },
      opts,
    )
    await appendImportRows(boss, runId, { rows: file.rows }, opts)
    await finalizeImportPreview(boss, runId, {}, opts)

    const held = heldTransaction(t.tenantId, (sql) => sql`SELECT public.tenant_reset_data(${t.adminUserId}::uuid)`)
    await held.started
    const begin = code(beginImportRun(boss, runId, {}, opts))
    await sleep(300)
    held.release()
    await held.done
    expect(await begin).toBe('NOT_FOUND')
    const after = await counts(t.tenantId)
    expect(after.import_runs).toBe(0)
    expect(after.products).toBe(0)
  })
})

describe('aktarım onayı ile temizlik yarışı', () => {
  it('temizlik başlarken commit edilmekte olan onay (RUNNING) temizliği durduruyor; hiçbir şey silinmiyor', async () => {
    const { t, boss } = await freshTenant()
    const file = await parseProductFile(Buffer.from('Stok Kodu;Ürün Adı\nYR-1;Bir', 'utf8'), 'y.csv')
    const { runId } = await startImportRun(
      boss,
      { fileName: 'y.csv', fileBytes: 1, totalRows: 1, columns: file.columns },
      opts,
    )
    await appendImportRows(boss, runId, { rows: file.rows }, opts)
    await finalizeImportPreview(boss, runId, {}, opts)
    const before = await counts(t.tenantId)

    // Onay (`beginImportRun`) tam bu anda: kayıt RUNNING yazıldı, henüz commit yok.
    const begin = heldTransaction(t.tenantId, (sql) =>
      sql`UPDATE import_runs SET status = 'RUNNING', started_at = now() WHERE id = ${runId}`,
    )
    await begin.started
    const reset = code(resetTenantData(boss, INPUT, opts))
    await sleep(300)
    begin.release()
    await begin.done

    // Kilit olmasaydı kontrol eski (PREVIEWED) görüntüyü görür, ardından işlenmeye
    // başlamış aktarımı silerdi; aktarımın bekleyen ürün yazımı temizlikten sonra
    // boş işletmeye düşerdi.
    expect(await reset).toBe('DATA_RESET_IMPORT_RUNNING')
    expect(await counts(t.tenantId)).toEqual(before)
  })
})

describe('defter istisnası ve fonksiyon güvenliği', () => {
  it('oturumun geçici tablosu fonksiyonun tablosunu gölgeleyemiyor (search_path, pg_temp sonda)', async () => {
    const { t } = await freshTenant()
    await fill(t)
    // Saldırgan oturum: aynı adlı geçici tablolarla kilidi ve projeksiyon silmeyi atlatmayı dener.
    await app.client.begin(async (sql) => {
      await sql`SELECT set_config('app.tenant_id', ${t.tenantId}, true)`
      await sql`CREATE TEMP TABLE tenants (id uuid) ON COMMIT DROP`
      await sql`CREATE TEMP TABLE current_stock (tenant_id uuid) ON COMMIT DROP`
      await sql`CREATE TEMP TABLE products (tenant_id uuid) ON COMMIT DROP`
      await sql`SELECT public.tenant_reset_data(${t.adminUserId}::uuid)`
    })
    const after = await counts(t.tenantId)
    for (const table of TABLES) expect(after[table], table).toBe(0)
  })

  it('uygulama rolü defteri silemiyor; app.* ayarı kurmak da açmıyor', async () => {
    const { t } = await freshTenant()
    await seedOpeningStock(admin.db, t, Object.values(t.products)[0]!.id, '2')
    const err = await app.client
      .begin(async (sql) => {
        await sql`SELECT set_config('app.tenant_id', ${t.tenantId}, true)`
        await sql`SELECT set_config('app.reset', 'on', true)`
        await sql`DELETE FROM stock_movements WHERE tenant_id = ${t.tenantId}`
      })
      .catch((e: unknown) => e)
    expect(pgErrorCode(err)).toBe('42501')
  })

  it('sahip rolü kiracı bağlamında da defteri silemiyor (tetikleyici)', async () => {
    const { t } = await freshTenant()
    // Silinecek satır olmalı: tetikleyici satır başına çalışıyor.
    await seedOpeningStock(admin.db, t, Object.values(t.products)[0]!.id, '2')
    const err = await admin.client
      .begin(async (sql) => {
        await sql`SELECT set_config('app.tenant_id', ${t.tenantId}, true)`
        await sql`DELETE FROM stock_movements WHERE tenant_id = ${t.tenantId}`
      })
      .catch((e: unknown) => e)
    expect(pgErrorCode(err)).toBe('23001')
  })

  it('kiracı bağlamı olmadan fonksiyon çalışmıyor', async () => {
    const { t } = await freshTenant()
    const err = await app.client`SELECT public.tenant_reset_data(${t.adminUserId}::uuid)`.catch((e: unknown) => e)
    expect(pgErrorCode(err)).toBe('42501')
  })

  it('uygulama rolü temizlik kaydı yazamıyor', async () => {
    const { t } = await freshTenant()
    const err = await app.client
      .begin(async (sql) => {
        await sql`SELECT set_config('app.tenant_id', ${t.tenantId}, true)`
        await sql`INSERT INTO tenant_resets (tenant_id, reset_by, counts) VALUES (${t.tenantId}, ${t.adminUserId}, '{}')`
      })
      .catch((e: unknown) => e)
    expect(pgErrorCode(err)).toBe('42501')
  })

  it('fonksiyon: sahibi stok_reset, SECURITY DEFINER, search_path sabit; yalnız stok_app çalıştırabilir', async () => {
    const [fn] = await admin.client<
      { owner: string; secdef: boolean; config: string[] | null; acl: string }[]
    >`
      SELECT pg_get_userbyid(proowner) AS owner, prosecdef AS secdef, proconfig AS config, proacl::text AS acl
        FROM pg_proc WHERE proname = 'tenant_reset_data'`
    expect(fn!.owner).toBe('stok_reset')
    expect(fn!.secdef).toBe(true)
    expect(fn!.config).toEqual(['search_path=pg_catalog, public, pg_temp'])
    const grantees = fn!.acl.replace(/[{}]/g, '').split(',').map((e) => e.split('=')[0])
    expect(grantees.sort()).toEqual(['stok_app', 'stok_reset'])
  })

  it('rol stok_reset: giriş yok, superuser değil, RLS atlamıyor; stok_app üyesi değil', async () => {
    const [role] = await admin.client<{ rolcanlogin: boolean; rolsuper: boolean; rolbypassrls: boolean }[]>`
      SELECT rolcanlogin, rolsuper, rolbypassrls FROM pg_roles WHERE rolname = 'stok_reset'`
    expect(role).toEqual({ rolcanlogin: false, rolsuper: false, rolbypassrls: false })
    const [member] = await admin.client<{ m: boolean }[]>`SELECT pg_has_role('stok_app', 'stok_reset', 'MEMBER') AS m`
    expect(member!.m).toBe(false)
  })
})

// ---------------------------------------------------------------------------
// T257 MK-006 — güncel yönetici, parola, mükerrer istek
// ---------------------------------------------------------------------------

const WRONG = { ...INPUT, password: 'yanlis-parola-123' }

/** Giriş ile ortak hesap sayacındaki güncel hata sayısı. */
async function failures(t: TestTenant): Promise<number> {
  return (await readAttempts(db, 'LOGIN_EMAIL', t.adminEmail, LOGIN_EMAIL_POLICY, Date.now())).failures
}

/** Sahip rolüyle açık tutulan transaction (ör. `tenants` satır kilidi; `stok_app` alamıyor). */
function heldAdmin(work: (sql: typeof admin.client) => Promise<unknown>) {
  let release!: () => void
  const gate = new Promise<void>((r) => {
    release = r
  })
  let ready!: () => void
  const started = new Promise<void>((r) => {
    ready = r
  })
  const done = admin.client.begin(async (sql) => {
    await work(sql as unknown as typeof admin.client)
    ready()
    await gate
  })
  return { started, release, done }
}

/**
 * Uygulama rolünün kilit beklediği oturum sayısı bu veritabanında `n`'e varana
 * kadar bekler. Yarış süreyle değil kilitle sıralansın (T109).
 */
async function waitForLockWaiters(n: number) {
  for (let i = 0; i < 200; i++) {
    const [row] = await admin.client<{ n: number }[]>`
      SELECT count(*)::int AS n FROM pg_stat_activity
       WHERE datname = current_database() AND usename = 'stok_app' AND wait_event_type = 'Lock'`
    if (row!.n >= n) return
    await sleep(25)
  }
  throw new Error(`${n} kilit bekleyen oturum görülmedi`)
}

/** Temizliğin advisory kilidi; çekirdekteki anahtarla aynı. */
const resetLock = (tenantId: string) =>
  heldAdmin((sql) => sql`SELECT pg_advisory_xact_lock(hashtextextended(${`stok:tenant-reset:${tenantId}`}, 0))`)

describe('MK-006: güncel yönetici ve belirteç sürümü', () => {
  it('yetkisi düşürülen, pasifleştirilen ya da oturumu iptal edilen yönetici silemiyor; parola sayacı artmıyor', async () => {
    const { t, boss } = await freshTenant()
    const before = await counts(t.tenantId)

    // Belirteçte rol hâlâ ADMIN; veritabanında çalışan.
    await admin.client`UPDATE users SET role = 'STAFF' WHERE id = ${t.adminUserId}`
    expect(await code(resetTenantData(boss, INPUT, opts))).toBe('FORBIDDEN')
    expect(await code(resetTenantData(boss, WRONG, opts))).toBe('FORBIDDEN')

    await admin.client`UPDATE users SET role = 'ADMIN', active = false WHERE id = ${t.adminUserId}`
    expect(await code(resetTenantData(boss, INPUT, opts))).toBe('FORBIDDEN')
    expect(await code(resetTenantData(boss, WRONG, opts))).toBe('FORBIDDEN')

    // Oturumlar iptal edildi (`revokeSessions`): belirteçteki sürüm eski.
    await admin.client`UPDATE users SET active = true, token_version = token_version + 1 WHERE id = ${t.adminUserId}`
    expect(await code(resetTenantData(boss, INPUT, opts))).toBe('FORBIDDEN')
    expect(await code(resetTenantData(boss, WRONG, opts))).toBe('FORBIDDEN')
    const { tokenVersion: _, ...noVersion } = boss
    expect(await code(resetTenantData(noVersion, INPUT, opts))).toBe('FORBIDDEN')

    // Eski ya da yetkisiz oturum hesabın giriş sayacını artırıp sahibini kilitleyemiyor.
    expect(await failures(t)).toBe(0)
    expect(await counts(t.tenantId)).toEqual(before)

    // Güncel belirteçle aynı yönetici temizleyebiliyor.
    expect(await code(resetTenantData({ ...boss, tokenVersion: 1 }, INPUT, opts))).toBe('OK')
  })

  it('kontrol ile silme arasında yetki düşerse, oturum iptal edilirse ya da parola değişirse silmiyor', async () => {
    const { t, boss } = await freshTenant()
    const before = await counts(t.tenantId)
    const changes = [
      {
        apply: () => admin.client`UPDATE users SET role = 'STAFF' WHERE id = ${t.adminUserId}`,
        undo: () => admin.client`UPDATE users SET role = 'ADMIN' WHERE id = ${t.adminUserId}`,
      },
      {
        apply: () => admin.client`UPDATE users SET token_version = 1 WHERE id = ${t.adminUserId}`,
        undo: () => admin.client`UPDATE users SET token_version = 0 WHERE id = ${t.adminUserId}`,
      },
      {
        // Parola değişikliği ile oturum iptali ayrı transaction'lar: aradaki anda
        // yalnız özet farklı, sürüm henüz aynı.
        apply: () => admin.client`UPDATE users SET password_hash = password_hash || '-degisti' WHERE id = ${t.adminUserId}`,
        undo: () =>
          admin.client`UPDATE users SET password_hash = left(password_hash, -length('-degisti')) WHERE id = ${t.adminUserId}`,
      },
    ]
    for (const change of changes) {
      // Temizlik parolayı doğruladı ve advisory kilitte bekliyor; değişiklik tam o anda.
      const lock = resetLock(t.tenantId)
      await lock.started
      const reset = code(resetTenantData(boss, INPUT, opts))
      await waitForLockWaiters(1)
      await change.apply()
      lock.release()
      await lock.done
      expect(await reset).toBe('FORBIDDEN')
      await change.undo()
    }
    expect(await counts(t.tenantId)).toEqual(before)
    expect(await code(resetTenantData(boss, INPUT, opts))).toBe('OK')
  })

  it('temizlik sürerken gelen rol değişikliği temizlik bitene kadar bekliyor (kullanıcı satırı kilitli)', async () => {
    const { t, boss } = await freshTenant()
    // Temizliği fonksiyonun içinde, `tenants` satır kilidinde durdur: kullanıcı satırı okunup kilitlendi.
    const tenantLock = heldAdmin((sql) => sql`SELECT 1 FROM tenants WHERE id = ${t.tenantId} FOR UPDATE`)
    await tenantLock.started
    const reset = code(resetTenantData(boss, INPUT, opts))
    await waitForLockWaiters(1)

    const demote = await admin.client
      .begin(async (sql) => {
        await sql`SET LOCAL lock_timeout = '300ms'`
        await sql`UPDATE users SET role = 'STAFF' WHERE id = ${t.adminUserId}`
      })
      .catch((e: unknown) => e)
    expect(pgErrorCode(demote)).toBe('55P03')

    tenantLock.release()
    await tenantLock.done
    expect(await reset).toBe('OK')
    const after = await counts(t.tenantId)
    for (const table of TABLES) expect(after[table], table).toBe(0)
  })
})

describe('MK-006: hesap parolası', () => {
  it('yanlış ve eksik parola silmiyor; ortak sayaç artıyor; doğru parola sayacı siliyor; istemciden tenantId reddediliyor', async () => {
    const { t, boss } = await freshTenant()
    const before = await counts(t.tenantId)
    const otherBefore = await counts(other.tenantId)

    const { password: _, ...noPassword } = INPUT
    expect(await code(resetTenantData(boss, noPassword, opts))).toBe('VALIDATION_FAILED')
    expect(await code(resetTenantData(boss, { ...INPUT, password: '' }, opts))).toBe('VALIDATION_FAILED')
    expect(await code(resetTenantData(boss, { ...INPUT, tenantId: other.tenantId }, opts))).toBe('VALIDATION_FAILED')
    expect(await failures(t)).toBe(0)

    expect(await code(resetTenantData(boss, WRONG, opts))).toBe('DATA_RESET_PASSWORD_INVALID')
    expect(await code(resetTenantData(boss, WRONG, opts))).toBe('DATA_RESET_PASSWORD_INVALID')
    expect(await failures(t)).toBe(2)
    expect(await counts(t.tenantId)).toEqual(before)
    expect(await counts(other.tenantId)).toEqual(otherBefore)

    expect(await code(resetTenantData(boss, INPUT, opts))).toBe('OK')
    expect(await failures(t)).toBe(0)
    expect(await counts(other.tenantId)).toEqual(otherBefore)
  })

  it('beşinci hatada kilit; kilitliyken doğru parola da reddediliyor ve giriş de kilitli; parola hiçbir çıktıya girmiyor', async () => {
    const { t, boss, staff } = await freshTenant()
    const before = await counts(t.tenantId)
    const secret = `gizli-${randomUUID()}`
    const spies = (['log', 'info', 'warn', 'error', 'debug'] as const).map((m) =>
      vi.spyOn(console, m).mockImplementation(() => {}),
    )
    const errors: unknown[] = []
    const attempt = async (actor: Actor, raw: unknown) => {
      const err = await resetTenantData(actor, raw, opts).then(
        () => null,
        (e: unknown) => e,
      )
      errors.push(err)
      return err instanceof AppError ? err.code : String(err)
    }
    try {
      expect(await attempt(staff, { ...INPUT, password: secret })).toBe('FORBIDDEN')
      expect(await attempt(boss, { ...INPUT, password: secret, confirm: false })).toBe('VALIDATION_FAILED')
      expect(await attempt(boss, { ...INPUT, password: `${secret}${'x'.repeat(300)}` })).toBe('VALIDATION_FAILED')
      // Kalan hak sunucudaki sayaçtan: 4, 3, 2, 1; metin iki satır.
      for (let i = 1; i <= 4; i++) {
        expect(await attempt(boss, { ...INPUT, password: secret })).toBe('DATA_RESET_PASSWORD_INVALID')
        const e = errors.at(-1) as AppError
        expect(e.details.remainingAttempts).toBe(5 - i)
        expect(errorText(e.code, e.details)).toBe(
          `Parola hatalı. Hiçbir veri silinmedi.\nKalan deneme hakkınız: ${5 - i}`,
        )
      }
      // Beşinci hata kilidi başlatıyor: temizliğe özel kod, 15 dakika.
      expect(await attempt(boss, { ...INPUT, password: secret })).toBe('DATA_RESET_LOCKED')
      const locked = errors.at(-1) as AppError
      expect(locked.details.retryAfterSeconds).toBe(15 * 60)
      expect(errorText(locked.code, locked.details)).toBe(
        'Çok fazla hatalı parola denemesi. Hiçbir veri silinmedi. Hesabınıza giriş ve veri temizleme işlemleri geçici olarak kilitlendi. 15 dakika sonra tekrar deneyin.',
      )
      expect(await attempt(boss, INPUT)).toBe('DATA_RESET_LOCKED')
    } finally {
      for (const spy of spies) spy.mockRestore()
    }
    // Sayaç girişle ortak: aynı hesapla giriş de kilitli.
    expect(await code(login({ email: t.adminEmail, password: TEST_PASSWORD }, opts))).toBe('TOO_MANY_ATTEMPTS')
    expect(await counts(t.tenantId)).toEqual(before)

    for (const err of errors) {
      expect(err).toBeInstanceOf(AppError)
      const e = err as AppError
      expect(JSON.stringify({ message: e.message, details: e.details, stack: e.stack })).not.toContain(secret)
    }
    const logged = JSON.stringify(spies.flatMap((s) => s.mock.calls))
    expect(logged).not.toContain(secret)
    const [stored] = await admin.client<{ n: number }[]>`
      SELECT (SELECT count(*) FROM auth_attempts WHERE subject LIKE ${`%${secret}%`})
           + (SELECT count(*) FROM tenant_resets WHERE counts::text LIKE ${`%${secret}%`}) AS n`
    expect(Number(stored!.n)).toBe(0)
  })

  it('girişteki hatalı deneme temizliğin kalan hakkını düşürüyor; doğru parola sayacı sıfırlıyor (ortak sayaç)', async () => {
    const { t, boss } = await freshTenant()
    expect(await code(login({ email: t.adminEmail, password: 'yanlis-giris-123' }, opts))).toBe('INVALID_CREDENTIALS')

    const err = await resetTenantData(boss, WRONG, opts).catch((e: unknown) => e)
    expect(err).toBeInstanceOf(AppError)
    expect((err as AppError).details.remainingAttempts).toBe(3)

    expect(await code(resetTenantData(boss, INPUT, opts))).toBe('OK')
    expect(await failures(t)).toBe(0)
  })

  it('kilit 15 dakika; kilitliyken deneme süreyi uzatmıyor ve sayılmıyor; süre dolunca yeniden 5 hak', async () => {
    const { t, boss } = await freshTenant()
    const before = await counts(t.tenantId)
    const t0 = Date.now()
    // Yalnız `Date` sahte: sayaç zamanı çekirdekten (`Date.now()`) SQL'e parametre
    // olarak gidiyor. Zamanlayıcılar gerçek kalıyor; sürücü ve bekleme etkilenmiyor.
    vi.useFakeTimers({ toFake: ['Date'] })
    const at = (ms: number) => vi.setSystemTime(t0 + ms)
    const attempt = async (raw: unknown) => {
      const e = await resetTenantData(boss, raw, opts).then(
        () => null,
        (x: unknown) => x,
      )
      return e as AppError | null
    }
    const readAt = async (ms: number) =>
      (await readAttempts(db, 'LOGIN_EMAIL', t.adminEmail, LOGIN_EMAIL_POLICY, t0 + ms)).failures
    try {
      at(0)
      for (let i = 1; i <= 4; i++) expect((await attempt(WRONG))?.code).toBe('DATA_RESET_PASSWORD_INVALID')
      const first = await attempt(WRONG)
      expect(first?.code).toBe('DATA_RESET_LOCKED')
      expect(first?.details.retryAfterSeconds).toBe(900)

      // 10. dakikada yanlış ve doğru parola: ikisi de kilit, kalan süre 5 dk.
      // Sayaç büyümüyor: kilitliyken gelen deneme kilidi uzatamıyor.
      at(10 * 60_000)
      const during = await attempt(WRONG)
      expect(during?.code).toBe('DATA_RESET_LOCKED')
      expect(during?.details.retryAfterSeconds).toBe(300)
      expect((await attempt(INPUT))?.code).toBe('DATA_RESET_LOCKED')
      expect(await readAt(10 * 60_000)).toBe(5)
      expect(await code(login({ email: t.adminEmail, password: TEST_PASSWORD }, { db, now: () => t0 + 10 * 60_000 }))).toBe(
        'TOO_MANY_ATTEMPTS',
      )

      // Kilit bitti (15 dk + 1 sn): önceki hatalar yeni hakları azaltmıyor.
      // Kilit 15. dakikada bitti; araya giren denemeler onu 20. dakikaya uzatmadı.
      at(15 * 60_000 + 1000)
      for (let i = 1; i <= 4; i++) {
        const e = await attempt(WRONG)
        expect(e?.code).toBe('DATA_RESET_PASSWORD_INVALID')
        expect(e?.details.remainingAttempts).toBe(5 - i)
      }
      const relock = await attempt(WRONG)
      expect(relock?.code).toBe('DATA_RESET_LOCKED')
      // Tekrarlanan kilit de 15 dakika: ek yaptırım yok.
      expect(relock?.details.retryAfterSeconds).toBe(900)
      expect(await counts(t.tenantId)).toEqual(before)

      // İkinci kilit de bitince doğru parola temizliyor ve sayacı sıfırlıyor.
      at(30 * 60_000 + 2000)
      expect(await attempt(INPUT)).toBeNull()
      expect(await readAt(30 * 60_000 + 2000)).toBe(0)
    } finally {
      vi.useRealTimers()
    }
  })
})

describe('MK-006: mükerrer temizlik isteği', () => {
  it('eski bağlamla gelen ikinci istek sonradan girilen veriyi silmiyor; güncel bağlamla yeniden onay çalışıyor', async () => {
    const { t, boss, staff } = await freshTenant()
    expect(await code(getResetContext(staff, opts))).toBe('FORBIDDEN')
    const [tenant] = await admin.client<{ name: string }[]>`SELECT name FROM tenants WHERE id = ${t.tenantId}`
    const opened = await getResetContext(boss, opts)
    expect(opened).toEqual({ tenantName: tenant!.name, lastResetId: null })

    expect(await code(resetTenantData(boss, { ...INPUT, lastResetId: opened.lastResetId }, opts))).toBe('OK')
    const fresh = await getResetContext(boss, opts)
    expect(fresh.lastResetId).not.toBeNull()

    await createProduct(boss, { sku: 'SONRADAN', name: 'Temizlikten sonra girildi' }, opts)
    // Gecikmiş ya da ikinci sekmeden gelen istek: pencere ilk temizlikten önce açılmıştı.
    expect(await code(resetTenantData(boss, { ...INPUT, lastResetId: opened.lastResetId }, opts))).toBe(
      'DATA_RESET_STALE',
    )
    expect(await code(resetTenantData(boss, { ...INPUT, lastResetId: randomUUID() }, opts))).toBe('DATA_RESET_STALE')
    expect((await counts(t.tenantId)).products).toBe(1)

    expect(await code(resetTenantData(boss, { ...INPUT, lastResetId: fresh.lastResetId }, opts))).toBe('OK')
    const after = await counts(t.tenantId)
    expect(after.products).toBe(0)
    expect(after.tenant_resets).toBe(2)
    // Son kayıt gerçekten en son yazılan (commit sırası).
    const [last] = await admin.client<{ id: string }[]>`
      SELECT id FROM tenant_resets WHERE tenant_id = ${t.tenantId} ORDER BY reset_at DESC LIMIT 1`
    expect((await getResetContext(boss, opts)).lastResetId).toBe(last!.id)
  })

  it('aynı bağlamla eşzamanlı iki istek: yalnız biri siliyor, öteki DATA_RESET_STALE', async () => {
    const { t, boss } = await freshTenant()
    // İki istek de fonksiyonun `tenants` kilidine kadar ilerlesin: advisory kilit
    // olmasaydı ikisi de son kaydı "yok" görür ve ikisi de silerdi.
    const tenantLock = heldAdmin((sql) => sql`SELECT 1 FROM tenants WHERE id = ${t.tenantId} FOR UPDATE`)
    await tenantLock.started
    const both = Promise.all([code(resetTenantData(boss, INPUT, opts)), code(resetTenantData(boss, INPUT, opts))])
    await waitForLockWaiters(2)
    tenantLock.release()
    await tenantLock.done
    expect((await both).sort()).toEqual(['DATA_RESET_STALE', 'OK'])
    expect((await counts(t.tenantId)).tenant_resets).toBe(1)
  })
})

describe('MK-006: depolu işletmenin temizlenmesi', () => {
  it('atama, transfer, transfer geri alma, ters hareket, arşivli depo ve ürün geçmişi siliniyor; öteki işletme ve defter tutarlı', async () => {
    const { t, boss } = await freshTenant()
    const [p0, p1] = Object.values(t.products)
    const at = () => new Date().toISOString()
    // Depolar açılmadan önce girilen stok depoya atanmamış kalıyor.
    await seedOpeningStock(admin.db, t, p0!.id, '10')
    const a = await createDepot(boss, { name: 'A' }, opts)
    const b = await createDepot(boss, { name: 'B' }, opts)
    const c = await createDepot(boss, { name: 'C' }, opts)
    await transferStock(
      boss,
      { idempotencyKey: randomUUID(), productId: p0!.id, fromDepotId: null, toDepotId: a.id, qty: 10, clientCreatedAt: at() },
      opts,
    )
    const transferKey = randomUUID()
    await transferStock(
      boss,
      { idempotencyKey: transferKey, productId: p0!.id, fromDepotId: a.id, toDepotId: b.id, qty: 4, clientCreatedAt: at() },
      opts,
    )
    const [out] = await admin.client<{ id: string }[]>`
      SELECT id FROM stock_movements WHERE transfer_id = ${transferKey} AND reason = 'TRANSFER_OUT'`
    await reverseMovement(boss, { idempotencyKey: randomUUID(), movementId: out!.id, note: 'Yanlış depo', clientCreatedAt: at() }, opts)
    const buy = await createMovement(
      boss,
      { idempotencyKey: randomUUID(), productId: p1!.id, qty: 3, reason: 'PURCHASE', depotId: b.id, clientCreatedAt: at() },
      opts,
    )
    await reverseMovement(boss, { idempotencyKey: randomUUID(), movementId: buy.movementId, note: 'Hatalı giriş', clientCreatedAt: at() }, opts)
    await archiveDepot(boss, c.id, opts)
    await createProduct(boss, { sku: 'YENI-1', name: 'Yeni ürün' }, opts)

    const [shape] = await admin.client<{ reversals: number; transfers: number; archived: number }[]>`
      SELECT (SELECT count(*)::int FROM stock_movements WHERE tenant_id = ${t.tenantId} AND reverses_id IS NOT NULL) AS reversals,
             (SELECT count(*)::int FROM stock_movements WHERE tenant_id = ${t.tenantId} AND transfer_id IS NOT NULL) AS transfers,
             (SELECT count(*)::int FROM depots WHERE tenant_id = ${t.tenantId} AND archived_at IS NOT NULL) AS archived`
    expect(shape!.reversals).toBeGreaterThanOrEqual(3)
    expect(shape!.transfers).toBeGreaterThanOrEqual(4)
    expect(shape!.archived).toBe(1)
    const before = await counts(t.tenantId)
    expect(before.product_changes).toBeGreaterThan(0)
    const otherBefore = await counts(other.tenantId)

    expect(await code(resetTenantData(boss, INPUT, opts))).toBe('OK')

    const after = await counts(t.tenantId)
    for (const table of TABLES) expect(after[table], table).toBe(0)
    expect(after.users).toBe(before.users)
    expect(await checkStockInvariant(t.tenantId, opts)).toEqual([])
    expect(await counts(other.tenantId)).toEqual(otherBefore)
    expect(await checkStockInvariant(other.tenantId, opts)).toEqual([])
  })
})
