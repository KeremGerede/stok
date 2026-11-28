import { randomUUID } from 'node:crypto'
import { pgErrorCode } from '@stok/db'
import { type TestTenant, seedOpeningStock, seedTestTenant, testAdminDb, testAppDb } from '@stok/db/testing'
import { AppError } from '@stok/shared'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import type { Actor } from './authz'
import { parseProductFile } from './import'
import { appendImportRows, beginImportRun, finalizeImportPreview, startImportRun } from './import-runs'
import { createProduct } from './products'
import { dashboardSummary } from './stock'
import { resetTenantData } from './tenant-reset'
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
const CONFIRM = { confirm: true }

let other: TestTenant
let otherBoss: Actor

beforeAll(async () => {
  other = await seedTestTenant(admin.db, `reset-diger-${randomUUID().slice(0, 6)}`)
  otherBoss = { tenantId: other.tenantId, userId: other.adminUserId, role: 'ADMIN' }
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
  const boss: Actor = { tenantId: t.tenantId, userId: t.adminUserId, role: 'ADMIN' }
  const staff: Actor = { tenantId: t.tenantId, userId: t.staffUserId, role: 'STAFF' }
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
  await admin.client`
    INSERT INTO supplier_items (tenant_id, supplier_id, supplier_code, name, price, currency, tax_mode,
                                price_type, fetched_at, product_id, match_state)
    VALUES (${t.tenantId}, ${supplierId}, 'K-1', 'Kalem', 10, 'TRY', 'EXCLUDED', 'NET', now(), ${first!.id}, 'MANUAL')`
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

    const result = await resetTenantData(boss, CONFIRM, opts)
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

  it('aynı stok koduyla yeniden kurulum çalışıyor', async () => {
    const { t, boss } = await freshTenant()
    const sku = Object.values(t.products)[0]!.sku
    await resetTenantData(boss, CONFIRM, opts)
    await expect(createProduct(boss, { sku, name: 'Yeniden' }, opts)).resolves.toBeTruthy()
  })

  it('çalışan temizleyemiyor; onaysız ya da eksik onaylı istek reddediliyor; hiçbir şey silinmiyor', async () => {
    const { t, boss, staff } = await freshTenant()
    const before = await counts(t.tenantId)
    expect(await code(resetTenantData(staff, CONFIRM, opts))).toBe('FORBIDDEN')
    expect(await code(resetTenantData(boss, {}, opts))).toBe('VALIDATION_FAILED')
    expect(await code(resetTenantData(boss, { confirm: false }, opts))).toBe('VALIDATION_FAILED')
    expect(await code(resetTenantData(boss, { confirm: 'true' }, opts))).toBe('VALIDATION_FAILED')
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
    expect(await code(resetTenantData(boss, CONFIRM, opts))).toBe('DATA_RESET_IMPORT_RUNNING')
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
    const reset = resetTenantData(boss, CONFIRM, opts)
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
    const reset = code(resetTenantData(boss, CONFIRM, opts))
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
