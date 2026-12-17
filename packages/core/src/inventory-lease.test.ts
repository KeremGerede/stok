import { randomUUID } from 'node:crypto'
import { importRunRows, withTenant } from '@stok/db'
import { type TestTenant, seedTestTenant, testAdminDb, testAppDb } from '@stok/db/testing'
import { AppError } from '@stok/shared'
import { and, eq } from 'drizzle-orm'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import type { Actor } from './authz'
import {
  appendInventoryRows,
  beginInventoryRun,
  cancelInventoryRun,
  discardImportPreview,
  discardInventoryPreview,
  finalizeInventoryPreview,
  getInventoryRunProgress,
  inventoryRunReport,
  processInventoryChunk,
  startInventoryRun,
} from './import-runs'
import { parseInventoryFile } from './inventory-file'
import { applyInventoryRow } from './inventory-import'
import { checkStockInvariant } from './movements'
import { issueRunPriceGrant } from './run-grant'
import { TEST_DB_NAME } from './test/db-name'

/**
 * ============================================================================
 * T254 — ENVANTER AKTARIMINDA CLAIM İLE YAZIM ARASINDA KİRA KAYBI VE İPTAL
 *
 * Satır claim transaction'ında alınıyor, ürün açılışı ve sayım hareketi ayrı
 * transaction'larda yazılıyor. Arada kayıt iptal edilir ya da kira başka
 * işleyiciye geçerse geç kalan işleyici hiçbir şey yazmamalı; yazdıysa rapor
 * bunu söylemeli. Ürün aktarımındaki karşılığı `price-import.test.ts`.
 *
 * Gerçek PostgreSQL ve `stok_app`: kilit sırası, `FOR SHARE` ve RLS
 * veritabanı davranışı. Yarışlar tahminle değil kilit beklemesi ve geçici
 * tetikleyicilerle sıralanıyor.
 * ============================================================================
 */

const app = testAppDb(TEST_DB_NAME, 6)
const admin = testAdminDb(TEST_DB_NAME)
const db = app.db
const opts = { db }
const NONE = { updatePurchasePrices: false, updateSalePrices: false }

let tenant: TestTenant
let boss: Actor

beforeAll(async () => {
  tenant = await seedTestTenant(admin.db, 'env-kira', [])
  boss = { tenantId: tenant.tenantId, userId: tenant.adminUserId, role: 'ADMIN' }
})

afterAll(async () => {
  await app.client.end()
  await admin.client.end()
})

const HEADER = 'Malzeme Kodu;Malzeme Adı;Ambar;Envanter Miktarı;Birim'
const uniq = (p: string) => `${p}${randomUUID().slice(0, 8)}`
const csv = (lines: string[]) => new Uint8Array(Buffer.from([HEADER, ...lines].join('\n'), 'utf8'))

/**
 * Yeni depo açan dosyalar ONAYLI yükleniyor (B4): sınanan şey kira ve iptal.
 * Onay önizleme kimliğiyle; onaysız yol `inventory-update.test.ts`'te.
 */
const depotConsent = new Map<string, { createNewDepots: true; depotConfirmation: string }>()
const consent = (runId: string) => depotConsent.get(runId) ?? {}

/** Tarayıcının yaptığını yapar: dosyayı ayrıştırır, satırları gönderir, önizler. */
async function upload(lines: string[]) {
  const file = await parseInventoryFile(csv(lines), 'kira.csv')
  const { runId } = await startInventoryRun(
    boss,
    { fileName: 'kira.csv', fileBytes: 100, totalRows: file.rows.length, columns: file.columns, unreadColumns: [] },
    opts,
  )
  await appendInventoryRows(boss, runId, { rows: file.rows }, opts)
  const preview = await finalizeInventoryPreview(boss, runId, { ...opts, previewOptions: { createNewDepots: true } })
  depotConsent.set(runId, { createNewDepots: true, depotConfirmation: preview.previewToken })
  return runId
}

async function drain(runId: string) {
  for (let i = 0; i < 100; i += 1) {
    const progress = await processInventoryChunk(boss, runId, opts)
    if (progress.status !== 'RUNNING') return progress
  }
  throw new Error('aktarım kapanmadı')
}

/** Merkez deposunda 10 stoklu mevcut ürün (envanter dosyasıyla açılıyor). */
async function stocked() {
  const sku = uniq('KIRA-')
  const runId = await upload([`${sku};Kiralı Ürün;Merkez;10;AD`])
  await beginInventoryRun(boss, runId, consent(runId), opts)
  expect((await drain(runId)).status).toBe('DONE')
  return sku
}

/**
 * Başlamış (`RUNNING`) ve kirası bilinen bir token'da olan kayıt, satırı ve
 * kira yenilemesinin üreteceği nesnenin aynısı: `applyInventoryRow`'u claim ile
 * yazım arasındaki anda doğrudan sınamak için.
 */
async function leased(line: string) {
  const runId = await upload([line])
  await beginInventoryRun(boss, runId, { confirmNewCount: true, ...consent(runId) }, opts)
  const token = randomUUID()
  await admin.client`UPDATE import_runs SET lease_token = ${token}, lease_until = now() + interval '5 minutes' WHERE id = ${runId}`
  const [row] = await withTenant(
    tenant.tenantId,
    (tx) =>
      tx
        .select()
        .from(importRunRows)
        .where(and(eq(importRunRows.tenantId, tenant.tenantId), eq(importRunRows.runId, runId))),
    db,
  )
  const grant = issueRunPriceGrant(tenant.tenantId, runId, 'INVENTORY', token, NONE)
  const apply = () => applyInventoryRow(boss, { id: runId, fileName: 'kira.csv' }, row!, { db, grant })
  return { runId, row: row!, apply }
}

async function expireLease(runId: string) {
  await admin.client`UPDATE import_runs SET lease_until = now() - interval '1 second' WHERE id = ${runId}`
}

async function qty(sku: string): Promise<number> {
  const [row] = await admin.client<{ q: string }[]>`
    SELECT COALESCE(SUM(m.delta), 0)::text AS q FROM stock_movements m
      JOIN products p ON p.id = m.product_id JOIN depots d ON d.id = m.depot_id
     WHERE m.tenant_id = ${tenant.tenantId} AND p.sku = ${sku} AND d.name = 'Merkez'`
  return Number(row!.q)
}

async function movementsOf(runId: string): Promise<number> {
  const [row] = await admin.client<{ n: number }[]>`
    SELECT count(*)::int AS n FROM stock_movements WHERE import_run_id = ${runId}`
  return row!.n
}

async function productCount(sku: string): Promise<number> {
  const [row] = await admin.client<{ n: number }[]>`
    SELECT count(*)::int AS n FROM products WHERE tenant_id = ${tenant.tenantId} AND sku = ${sku}`
  return row!.n
}

async function waitForLockWait() {
  for (let i = 0; i < 100; i += 1) {
    const [row] = await admin.client<{ n: number }[]>`
      SELECT count(*)::int AS n FROM pg_stat_activity WHERE datname = ${TEST_DB_NAME} AND wait_event_type = 'Lock'`
    if (row!.n >= 1) return
    await new Promise((r) => setTimeout(r, 50))
  }
  throw new Error('kilit beklemesi görülmedi')
}

async function waitForSleep() {
  for (let i = 0; i < 100; i += 1) {
    const [row] = await admin.client<{ n: number }[]>`
      SELECT count(*)::int AS n FROM pg_stat_activity WHERE datname = ${TEST_DB_NAME} AND wait_event = 'PgSleep'`
    if (row!.n >= 1) return
    await new Promise((r) => setTimeout(r, 50))
  }
  throw new Error('uyuyan yazım görülmedi')
}

async function code(p: Promise<unknown>): Promise<string> {
  try {
    await p
    return 'OK'
  } catch (err) {
    if (err instanceof AppError) return err.code
    throw err
  }
}

/** Geçici tetikleyici: `sql` gövdeli, verilen tablo ve koşulda; test bitince siliniyor. */
async function withTrigger(timing: string, table: string, when: string, body: string, run: () => Promise<void>) {
  const fn = `t254_${randomUUID().replaceAll('-', '')}`
  await admin.client.unsafe(`
    CREATE FUNCTION ${fn}() RETURNS trigger LANGUAGE plpgsql AS $$
    BEGIN ${body} RETURN NEW; END $$;
    CREATE TRIGGER ${fn} ${timing} ON ${table} FOR EACH ROW WHEN (${when}) EXECUTE FUNCTION ${fn}();
  `)
  try {
    await run()
  } finally {
    await admin.client.unsafe(`DROP TRIGGER ${fn} ON ${table}; DROP FUNCTION ${fn}();`)
  }
}

const CANCEL_RUN = (runId: string) => `
  UPDATE import_runs SET status = 'CANCELLED', finished_at = now(), lease_until = NULL, lease_token = NULL,
         cancel_requested_at = now()
   WHERE id = '${runId}';`

describe('claim ile yazım arasında kayıt kapandı (T254)', () => {
  it('kayıt CANCELLED: mevcut ürünün sayım hareketi yazılmıyor', async () => {
    const sku = await stocked()
    const { runId, apply } = await leased(`${sku};Kiralı Ürün;Merkez;4;AD`)
    await expireLease(runId)
    expect((await cancelInventoryRun(boss, runId, opts)).status).toBe('CANCELLED')

    expect(await code(apply())).toBe('IMPORT_RUN_LEASE_LOST')
    expect(await qty(sku)).toBe(10)
    expect(await movementsOf(runId)).toBe(0)
  })

  it('kira başka işleyiciye geçti: hareket yazılmıyor', async () => {
    const sku = await stocked()
    const { runId, apply } = await leased(`${sku};Kiralı Ürün;Merkez;4;AD`)
    await admin.client`UPDATE import_runs SET lease_token = ${randomUUID()} WHERE id = ${runId}`

    expect(await code(apply())).toBe('IMPORT_RUN_LEASE_LOST')
    expect(await qty(sku)).toBe(10)
    expect(await movementsOf(runId)).toBe(0)
  })

  it('kayıt CANCELLED: yeni ürün açılmıyor', async () => {
    const sku = uniq('KIRA-YENI-')
    const { runId, apply } = await leased(`${sku};Yeni Ürün;Merkez;5;AD`)
    await expireLease(runId)
    expect((await cancelInventoryRun(boss, runId, opts)).status).toBe('CANCELLED')

    expect(await code(apply())).toBe('IMPORT_RUN_LEASE_LOST')
    expect(await productCount(sku)).toBe(0)
    expect(await movementsOf(runId)).toBe(0)
  })

  it('iptal İSTEĞİ (kira dolu, kayıt RUNNING): alınmış satır tamamlanıyor', async () => {
    const sku = await stocked()
    const { runId, apply } = await leased(`${sku};Kiralı Ürün;Merkez;4;AD`)
    expect((await cancelInventoryRun(boss, runId, opts)).status).toBe('RUNNING')

    expect((await apply()).status).toBe('DONE')
    expect(await qty(sku)).toBe(4)
  })
})

describe('parça işleyicide yarış: veri ile rapor aynı şeyi söylüyor', () => {
  it('claim sırasında iptal: satır işlenmedi, hareket yok, aktarım CANCELLED', async () => {
    const sku = await stocked()
    const runId = await upload([`${sku};Kiralı Ürün;Merkez;4;AD`])
    await beginInventoryRun(boss, runId, { confirmNewCount: true, ...consent(runId) }, opts)

    await withTrigger(
      'AFTER UPDATE',
      'import_run_rows',
      `NEW.status = 'IN_PROGRESS' AND NEW.run_id = '${runId}'`,
      CANCEL_RUN(runId),
      async () => {
        const progress = await processInventoryChunk(boss, runId, opts)
        expect(progress.status).toBe('CANCELLED')
        expect(progress.rows.pending).toBe(1)
      },
    )
    const [row] = await admin.client<{ status: string; claim_token: string | null }[]>`
      SELECT status, claim_token FROM import_run_rows WHERE run_id = ${runId}`
    expect(row).toEqual({ status: 'PENDING', claim_token: null })
    expect(await qty(sku)).toBe(10)
    expect(await movementsOf(runId)).toBe(0)
  })

  it('ürün açıldıktan sonra iptal: ürün kalıyor, stok yazılmıyor, satır ve rapor "ürün eklendi, stok yazılmadı"', async () => {
    const sku = uniq('KIRA-YARIM-')
    const runId = await upload([`${sku};Yarım Ürün;Merkez;5;AD`])
    await beginInventoryRun(boss, runId, { confirmNewCount: true, ...consent(runId) }, opts)

    // Ürün açılışının transaction'ı içinde kayıt kapanıyor: commit olunca ürün
    // var, hareketin kira kontrolü kaydı CANCELLED buluyor.
    let progress: Awaited<ReturnType<typeof processInventoryChunk>> | undefined
    await withTrigger('AFTER INSERT', 'products', `NEW.sku = '${sku}'`, CANCEL_RUN(runId), async () => {
      progress = await processInventoryChunk(boss, runId, opts)
    })
    expect(progress!.status).toBe('CANCELLED')
    expect(progress!.rows.pending).toBe(0)

    expect(await productCount(sku)).toBe(1)
    expect(await movementsOf(runId)).toBe(0)
    const [row] = await admin.client<{ status: string; product_id: string | null; message: string | null }[]>`
      SELECT status, product_id, message FROM import_run_rows WHERE run_id = ${runId}`
    expect(row!.status).toBe('FAILED')
    expect(row!.product_id).not.toBeNull()
    expect(row!.message).toContain('Ürün eklendi; aktarım durdurulduğu için stoğu yazılmadı')
    const report = await inventoryRunReport(boss, runId, opts)
    expect(report).toEqual([
      expect.objectContaining({ sku, message: expect.stringContaining('stoğu yazılmadı') }),
    ])
  })
})

describe('kilit sırası (current_stock → import_runs)', () => {
  it('iptal önce kilitleyip commit ederse hareket yazılmıyor', async () => {
    const sku = await stocked()
    const { runId, apply } = await leased(`${sku};Kiralı Ürün;Merkez;4;AD`)

    let result: Promise<string> | undefined
    await admin.client.begin(async (tx) => {
      await tx`SELECT 1 FROM import_runs WHERE id = ${runId} FOR UPDATE`
      await tx`UPDATE import_runs SET status = 'CANCELLED', finished_at = now(), lease_token = NULL, lease_until = NULL WHERE id = ${runId}`
      result = code(apply())
      await waitForLockWait()
    })
    expect(await result).toBe('IMPORT_RUN_LEASE_LOST')
    expect(await qty(sku)).toBe(10)
    expect(await movementsOf(runId)).toBe(0)
  })

  it('yazım önce kilitlerse iptal bekliyor; satır iptalden önce başlamış sayılıyor', async () => {
    const sku = await stocked()
    const { runId, apply } = await leased(`${sku};Kiralı Ürün;Merkez;4;AD`)
    await expireLease(runId)

    // Hareketi kira kontrolünden SONRA (FOR SHARE tutulurken) durduruyor.
    await withTrigger('BEFORE INSERT', 'stock_movements', `NEW.import_run_id = '${runId}'`, 'PERFORM pg_sleep(2);', async () => {
      const result = code(apply())
      await waitForSleep()
      const cancel = cancelInventoryRun(boss, runId, opts).then((r) => r.status)
      await waitForLockWait()
      expect(await result).toBe('OK')
      expect(await cancel).toBe('CANCELLED')
    })
    expect(await qty(sku)).toBe(4)
    expect(await movementsOf(runId)).toBe(1)
  })

  it('stok satırını bekleyen işleyici iptali bekletmiyor; iptalden sonra yazmıyor', async () => {
    const sku = await stocked()
    const { runId, apply } = await leased(`${sku};Kiralı Ürün;Merkez;4;AD`)
    await expireLease(runId)

    let result: Promise<string> | undefined
    await admin.client.begin(async (tx) => {
      // Stok satırını başka bir hareket tutuyor.
      await tx`SELECT 1 FROM current_stock cs JOIN products p ON p.id = cs.product_id
                WHERE p.tenant_id = ${tenant.tenantId} AND p.sku = ${sku} FOR UPDATE OF cs`
      result = code(apply())
      await waitForLockWait()
      // İşleyici kayıt üzerinde kilit tutmuyor: iptal beklemeden kapanıyor.
      const started = Date.now()
      expect((await cancelInventoryRun(boss, runId, opts)).status).toBe('CANCELLED')
      expect(Date.now() - started).toBeLessThan(2_000)
    })
    expect(await result).toBe('IMPORT_RUN_LEASE_LOST')
    expect(await qty(sku)).toBe(10)
    expect(await movementsOf(runId)).toBe(0)
  })
})

/**
 * "Eşleştirmeyi değiştir" (T229): envanterde yarım kesilen aktarım bazı depoları
 * sayıma eşitlenmiş, bazılarını eski stokta bırakır. Bırakma yalnız önizlemede.
 */
describe('önizlemeyi bırakma (T229)', () => {
  it('önizlemedeki envanter kaydı bırakılıyor; ürün açılmıyor, kayıt yeniden başlamıyor', async () => {
    const sku = uniq('BIRAK-')
    const runId = await upload([`${sku};Bırakılan Ürün;Merkez;5;AD`])

    // Ürün aktarımının eylemi envanter kaydını bulmuyor: tür koşulu sunucuda.
    expect(await code(discardImportPreview(boss, runId, opts))).toBe('NOT_FOUND')
    expect((await discardInventoryPreview(boss, runId, opts)).status).toBe('CANCELLED')
    expect(await code(beginInventoryRun(boss, runId, {}, opts))).toBe('IMPORT_RUN_STATE')
    expect(await productCount(sku)).toBe(0)
    expect(await movementsOf(runId)).toBe(0)
  })

  it('başlamış envanter aktarımı reddediliyor: iptal isteği yazılmıyor, sayım uygulanıyor', async () => {
    const sku = await stocked()
    const runId = await upload([`${sku};Kiralı Ürün;Merkez;4;AD`])
    await beginInventoryRun(boss, runId, { confirmNewCount: true, ...consent(runId) }, opts)

    expect(await code(discardInventoryPreview(boss, runId, opts))).toBe('IMPORT_PREVIEW_NOT_DISCARDABLE')
    expect(await getInventoryRunProgress(boss, runId, opts)).toMatchObject({ status: 'RUNNING', cancelRequested: false })

    expect((await drain(runId)).status).toBe('DONE')
    expect(await qty(sku)).toBe(4)
  })
})

describe('defter', () => {
  it('bu yarışlardan sonra defter ile projeksiyon eşit', async () => {
    expect(await checkStockInvariant(tenant.tenantId, opts)).toEqual([])
  })
})
