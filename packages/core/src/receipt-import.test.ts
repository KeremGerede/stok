import { randomUUID } from 'node:crypto'
import { importRunRows, withTenant } from '@stok/db'
import { type TestTenant, seedTestTenant, testAdminDb, testAppDb } from '@stok/db/testing'
import { AppError } from '@stok/shared'
import { and, eq } from 'drizzle-orm'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import type { Actor } from './authz'
import {
  type PreviewRow,
  type PriceUpdateOptions,
  NO_PRICE_UPDATES,
  applyRow,
  commitImport,
  openingKey,
  parseProductFile,
  previewImport,
} from './import'
import {
  type ColumnAssignment,
  type ImportField,
  inspectProductMatrix,
  parseProductMatrix,
  readImportMatrix,
  reviewProductMapping,
} from './product-file'
import {
  appendImportRows,
  beginImportRun,
  finalizeImportPreview,
  importRunReport,
  processImportChunk,
  startImportRun,
} from './import-runs'
import { checkStockInvariant, createMovement } from './movements'
import { createProduct } from './products'
import { issueRunPriceGrant } from './run-grant'
import { dashboardSummary } from './stock'
import { TEST_DB_NAME } from './test/db-name'

/**
 * ============================================================================
 * PRD-26 DİLİM 1 — MAL KABUL: ürün aktarımında Gelen Miktar mevcut stoğa ekleniyor
 *
 * Gerçek PostgreSQL ve `stok_app`. Sınanan:
 *   - sütun: Gelen Miktar okunuyor; Miktar/Adet otomatik okunmuyor, yalnız açık
 *     seçimle; Açılış Stoğu okunmuyor ve yönlendiriliyor
 *   - hücre: boş ve 0 stok değiştirmiyor; eksi, belirsiz, kesirli adet, arşiv hata
 *   - stok: seçilen depoya ekleniyor, diğer depolar ve dosyada olmayan ürün değişmiyor
 *   - depo (ortak kural, genel hedef depo seçimi yok): Ambar dolu satır o depoya,
 *     yeni ad onayda açılıyor; boş Ambar deposuzda atanmamış, tek depoda o depo,
 *     çok depoda stok değişmiyor ve bildiriliyor; kiracı içinde
 *   - tekrar: aynı içerik açık onaysız başlamıyor; teknik tekrar ikinci hareket yazmıyor
 *   - fiyat ve değer: panel değeri = Σ stok × güncel alış fiyatı
 *   - kısmi uygulama: ürün yazıldıktan sonra kira kaybı rapor ve veride aynı
 *   - eski devir kayıtları: önizlenmiş eski plan başlamıyor, başlamış olan eski yolla bitiyor
 * ============================================================================
 */

const app = testAppDb(TEST_DB_NAME, 6)
const admin = testAdminDb(TEST_DB_NAME)
const db = app.db
const opts = { db }
const PURCHASE_ONLY = { updatePurchasePrices: true, updateSalePrices: false }

let multi: TestTenant // iki depo
let single: TestTenant // tek depo
let plain: TestTenant // depo yok
let other: TestTenant // başka kiracı, kendi deposu var
let boss: Actor
let singleBoss: Actor
let plainBoss: Actor
let depotA: string
let depotB: string
let singleDepot: string
let foreignDepot: string

async function depot(t: TestTenant, name: string): Promise<string> {
  const [row] = await admin.client<{ id: string }[]>`
    INSERT INTO depots (tenant_id, name) VALUES (${t.tenantId}, ${name}) RETURNING id`
  return row!.id
}

beforeAll(async () => {
  multi = await seedTestTenant(admin.db, 'mal-kabul-cok', [])
  single = await seedTestTenant(admin.db, 'mal-kabul-tek', [])
  plain = await seedTestTenant(admin.db, 'mal-kabul-deposuz', [])
  other = await seedTestTenant(admin.db, 'mal-kabul-diger', [])
  boss = { tenantId: multi.tenantId, userId: multi.adminUserId, role: 'ADMIN' }
  singleBoss = { tenantId: single.tenantId, userId: single.adminUserId, role: 'ADMIN' }
  plainBoss = { tenantId: plain.tenantId, userId: plain.adminUserId, role: 'ADMIN' }
  depotA = await depot(multi, 'Depo A')
  depotB = await depot(multi, 'Depo B')
  singleDepot = await depot(single, 'Tek Depo')
  foreignDepot = await depot(other, 'Yabancı Depo')
})

afterAll(async () => {
  await app.client.end()
  await admin.client.end()
})

const uniq = (p: string) => `${p}${randomUUID().slice(0, 8)}`
const HEADER = 'Stok Kodu;Ürün Adı;Birim;Alış Fiyatı;Gelen Miktar'
/** Ambar sütunlu dosya (PRD-26 ortak depo kuralı): çok depolu işletmede satırın deposu. */
const HEADER_D = 'Stok Kodu;Ürün Adı;Birim;Alış Fiyatı;Ambar;Gelen Miktar'

/**
 * `receiptQtyHeader`: kullanıcının eşleştirme ekranında Gelen Miktar seçtiği
 * başlık (T229). Otomatik öneriye o sütun eklenir ve istenen onaylar verilir.
 */
async function parse(lines: string[], receiptQtyHeader?: string) {
  const data = Buffer.from(lines.join('\n'), 'utf8')
  if (!receiptQtyHeader) return parseProductFile(data, 'gelen.csv')
  const matrix = await readImportMatrix(data, 'gelen.csv')
  const seen = inspectProductMatrix(matrix)
  const assignments: ColumnAssignment<ImportField>[] = seen.columns.flatMap((c) =>
    c.header === receiptQtyHeader
      ? [{ index: c.index, field: 'receiptQty' as const }]
      : c.suggested
        ? [{ index: c.index, field: c.suggested }]
        : [],
  )
  const consents = reviewProductMapping(seen.columns, assignments).consents.map((c) => c.key)
  return parseProductMatrix(matrix, { headerRowNumber: seen.headerRowNumber, assignments, consents })
}

/**
 * Yeni depo açan dosyalar bu dosyada varsayılan olarak ONAYLI yükleniyor (B4):
 * çoğu test depo açıldıktan sonraki davranışı sınıyor. Onaysız yol `depots: false`
 * ile B4 testlerinde. Onay önizleme kimliğiyle (`run` ekliyor).
 */
const depotConsent = new Map<string, { createNewDepots: true; depotConfirmation: string }>()
const consent = (runId: string) => depotConsent.get(runId) ?? {}

/** Tarayıcının yaptığı: dosyayı okur, kaydı açar, satırları gönderir, önizler. */
async function upload(
  actor: Actor,
  lines: string[],
  {
    receiptQtyHeader,
    prices = NO_PRICE_UPDATES,
    depots = true,
  }: { receiptQtyHeader?: string; prices?: PriceUpdateOptions; depots?: boolean } = {},
) {
  const file = await parse(lines, receiptQtyHeader)
  const { runId } = await startImportRun(
    actor,
    {
      fileName: 'gelen.csv',
      fileBytes: 100,
      totalRows: file.rows.length,
      columns: file.columns,
      ignoredQtyColumns: file.ignoredQtyColumns ?? [],
      ...(file.receiptQtyHeader ? { receiptQtyHeader: file.receiptQtyHeader } : {}),
    },
    opts,
  )
  await appendImportRows(actor, runId, { rows: file.rows }, opts)
  const preview = await finalizeImportPreview(actor, runId, { ...prices, createNewDepots: depots }, opts)
  if (depots) depotConsent.set(runId, { createNewDepots: true, depotConfirmation: preview.previewToken })
  return { runId, preview }
}

async function drain(actor: Actor, runId: string) {
  for (let i = 0; i < 1_000; i += 1) {
    const progress = await processImportChunk(actor, runId, opts)
    if (progress.status !== 'RUNNING') return progress
  }
  throw new Error('aktarım kapanmadı')
}

async function run(actor: Actor, runId: string, begin: Record<string, unknown> = {}) {
  await beginImportRun(actor, runId, { ...consent(runId), ...begin }, opts)
  return drain(actor, runId)
}

/** Ürünün deposundaki miktar defterden; `null` = depoya atanmamış. */
async function qtyIn(t: TestTenant, sku: string, depotId: string | null): Promise<number> {
  const [row] = await admin.client<{ q: string }[]>`
    SELECT COALESCE(SUM(m.delta), 0)::text AS q FROM stock_movements m JOIN products p ON p.id = m.product_id
     WHERE m.tenant_id = ${t.tenantId} AND p.sku = ${sku}
       AND ${depotId === null ? admin.client`m.depot_id IS NULL` : admin.client`m.depot_id = ${depotId}`}`
  return Number(row!.q)
}

async function receipts(t: TestTenant, sku: string) {
  return admin.client<
    { delta: string; unit_price: string | null; list_price: string | null; depot_id: string | null; import_run_id: string | null; note: string | null }[]
  >`
    SELECT m.delta::text, m.unit_price::text, m.list_price::text, m.depot_id, m.import_run_id, m.note
      FROM stock_movements m JOIN products p ON p.id = m.product_id
     WHERE m.tenant_id = ${t.tenantId} AND p.sku = ${sku} AND m.reason = 'PURCHASE'
     ORDER BY m.created_at`
}

async function seedStock(actor: Actor, productId: string, qty: number, depotId?: string) {
  await createMovement(
    actor,
    {
      idempotencyKey: randomUUID(),
      productId,
      qty,
      reason: 'PURCHASE',
      ...(depotId ? { depotId } : {}),
      clientCreatedAt: new Date().toISOString(),
    },
    opts,
  )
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

const issues = (row: PreviewRow) => row.issues.map((i) => `${i.column}: ${i.message}`)

describe('sütun ve hücre kuralları (önizleme, hiçbir şey yazmıyor)', () => {
  it('Gelen Miktar okunuyor; Miktar otomatik okunmuyor; Açılış Stoğu okunmuyor ve yönlendiriliyor', async () => {
    const file = await parse(['Stok Kodu;Ürün Adı;Gelen Miktar;Miktar;Açılış Stoğu', `${uniq('S-')};Ad;5;99;12`])
    expect(file.columns).toContain('receiptQty')
    expect(file.ignoredQtyColumns).toEqual(['Miktar', 'Açılış Stoğu'])
    expect(file.rows[0]!.cells.receiptQty).toBe('5')

    const preview = await previewImport(plainBoss, file, opts)
    expect(preview.rows[0]!.data?.receiptQty).toBe(5)
    expect(preview.notices.join('\n')).toContain('"Miktar" sütunu Gelen Miktar olarak okunmadı')
    expect(preview.notices.join('\n')).toContain('"Açılış Stoğu" sütunu okunmadı: açılış stoğu artık dosyadan yazılmıyor')
  })

  it('Miktar ya da Adet yalnız AÇIK seçimle Gelen Miktar oluyor; açılış stoğu ve ikinci sütun seçilemiyor', async () => {
    const chosen = await parse(['Stok Kodu;Ürün Adı;Adet', `${uniq('S-')};Ad;4`], 'Adet')
    expect(chosen.columns).toContain('receiptQty')
    expect(chosen.rows[0]!.cells.receiptQty).toBe('4')
    expect(chosen.ignoredQtyColumns).toEqual([])

    // Seçim kayda not olarak geçiyor: raporda hangi sütunun eklendiği belli.
    const { preview } = await upload(plainBoss, ['Stok Kodu;Ürün Adı;Miktar', `${uniq('S-')};Ad;4`], { receiptQtyHeader: 'Miktar' })
    expect(preview.notices).toContain('"Miktar" sütunu sizin seçiminizle Gelen Miktar olarak okunuyor: miktarlar mevcut stoğa eklenecek.')

    // T229: dört başlık sınırı kalktı; onay verilince başka adlı sütun da seçilebiliyor.
    const stock = await parse(['Stok Kodu;Ürün Adı;Mevcut Stok', 'X;Ad;1'], 'Mevcut Stok')
    expect(stock.receiptQtyHeader).toBe('Mevcut Stok')

    // Açılış ve devir başlıkları onayla da seçilemiyor: eski kurulum dosyası stoğu ikilerdi.
    for (const header of ['Açılış Stoğu', 'Devir', 'Devir Miktarı']) {
      expect(await code(parse([`Stok Kodu;Ürün Adı;${header}`, 'X;Ad;1'], header))).toBe('IMPORT_MAPPING_INVALID')
    }
    // Dosyada zaten Gelen Miktar varsa ikinci bir sütun seçilemiyor.
    const two = Buffer.from(['Stok Kodu;Ürün Adı;Gelen Miktar;Miktar', 'X;Ad;1;2'].join('\n'), 'utf8')
    const matrix = await readImportMatrix(two, 'gelen.csv')
    expect(() =>
      parseProductMatrix(matrix, {
        headerRowNumber: 1,
        assignments: [
          { index: 0, field: 'sku' },
          { index: 1, field: 'name' },
          { index: 2, field: 'receiptQty' },
          { index: 3, field: 'receiptQty' },
        ],
        consents: ['QTY:receiptQty:3'],
      }),
    ).toThrowError(expect.objectContaining({ code: 'IMPORT_MAPPING_INVALID' }))
  })

  it('boş ve 0 stok değiştirmiyor; eksi, belirsiz, kesirli adet ve arşivli ürün satır hatası; kiloda kesir kabul', async () => {
    const archived = uniq('ARS-')
    const p = await createProduct(plainBoss, { sku: archived, name: 'Arşivli' }, opts)
    await admin.client`UPDATE products SET archived_at = now() WHERE id = ${p.productId}`
    const file = await parse([
      'Stok Kodu;Ürün Adı;Birim;Gelen Miktar',
      `${uniq('S-')};Boş;Adet;`,
      `${uniq('S-')};Sıfır;Adet;0`,
      `${uniq('S-')};Eksi;Adet;-3`,
      `${uniq('S-')};Belirsiz;Adet;1.234`,
      `${uniq('S-')};Kesirli;Adet;2,5`,
      `${uniq('S-')};Kilo;KG;2,5`,
      `${archived};Arşivli;;5`,
    ])
    const rows = (await previewImport(plainBoss, file, opts)).rows

    expect(rows.map((r) => r.action)).toEqual(['create', 'create', 'error', 'error', 'error', 'create', 'error'])
    expect(rows[0]!.data?.receiptQty).toBeUndefined()
    expect(rows[1]!.data?.receiptQty).toBeUndefined()
    expect(issues(rows[2]!)[0]).toContain('sıfırdan büyük')
    expect(issues(rows[3]!)[0]).toContain('belirsiz')
    expect(issues(rows[4]!)[0]).toContain('tam sayı')
    expect(rows[5]!.data?.receiptQty).toBe(2.5)
    expect(issues(rows[6]!)[0]).toContain('arşivlenmiş')
  })

  it('boş ürün adı mevcut üründe adı koruyor, yeni üründe hata (PRD-26)', async () => {
    const sku = uniq('AD-')
    await createProduct(plainBoss, { sku, name: 'Kayıtlı Ad' }, opts)
    const rows = (await previewImport(plainBoss, await parse(['Stok Kodu;Ürün Adı;Gelen Miktar', `${sku};;2`, `${uniq('AD-')};;2`]), opts)).rows
    expect(rows.map((r) => r.action)).toEqual(['update', 'error'])

    const { runId } = await upload(plainBoss, ['Stok Kodu;Ürün Adı;Gelen Miktar', `${sku};;2`])
    await run(plainBoss, runId)
    const [row] = await admin.client<{ name: string }[]>`SELECT name FROM products WHERE tenant_id = ${plain.tenantId} AND sku = ${sku}`
    expect(row!.name).toBe('Kayıtlı Ad')
    expect(await qtyIn(plain, sku, null)).toBe(2)
  })

  it('tek istekli commitImport Gelen Miktar satırını reddediyor; hiçbir şey yazılmıyor', async () => {
    const sku = uniq('CI-')
    const preview = await previewImport(plainBoss, await parse(['Stok Kodu;Ürün Adı;Gelen Miktar', `${sku};Ad;3`]), opts)
    expect(await code(commitImport(plainBoss, preview, opts))).toBe('IMPORT_RECEIPT_REQUIRES_RUN')
    expect(await admin.client`SELECT 1 FROM products WHERE tenant_id = ${plain.tenantId} AND sku = ${sku}`).toHaveLength(0)
  })
})

describe('stok satırın deposuna ekleniyor (ortak depo kuralı)', () => {
  it('Depo A = 10, Depo B = 20; dosyada Ambar = Depo A, 5 → Depo A = 15, Depo B = 20; dosyada olmayan ürün değişmiyor', async () => {
    const sku = uniq('MK-')
    const untouched = uniq('MK-')
    const p = await createProduct(boss, { sku, name: 'Mevcut', purchasePrice: 4 }, opts)
    const u = await createProduct(boss, { sku: untouched, name: 'Dosyada Yok' }, opts)
    await seedStock(boss, p.productId, 10, depotA)
    await seedStock(boss, p.productId, 20, depotB)
    await seedStock(boss, u.productId, 7, depotA)

    const { runId, preview } = await upload(boss, [HEADER_D, `${sku};Mevcut;Adet;4;Depo A;5`])
    expect(preview.receipt).toEqual({ rows: 1, emptyRows: 0, noDepotRows: 0, depots: [{ name: 'Depo A', isNew: false }] })
    const progress = await run(boss, runId)

    expect(progress).toMatchObject({ status: 'DONE', rows: { updated: 1 }, openings: { written: 1, failed: 0 }, receipt: true })
    expect(await qtyIn(multi, sku, depotA)).toBe(15)
    expect(await qtyIn(multi, sku, depotB)).toBe(20)
    expect(await qtyIn(multi, untouched, depotA)).toBe(7)
    const [m] = (await receipts(multi, sku)).slice(-1)
    expect(m).toMatchObject({ delta: '5.000', depot_id: depotA, import_run_id: runId, note: 'Toplu mal kabul (dosya aktarımı)' })
    expect(await checkStockInvariant(multi.tenantId, opts)).toEqual([])
  })

  it('yeni ürün açılıyor ve stoğu satırın deposuna giriyor; boş ve 0 satırda hareket yok', async () => {
    const created = uniq('YN-')
    const empty = uniq('YN-')
    const zero = uniq('YN-')
    const { runId, preview } = await upload(boss, [
      HEADER_D,
      `${created};Yeni;Adet;3;Depo B;6`,
      `${empty};Boş;Adet;3;;`,
      `${zero};Sıfır;Adet;3;;0`,
    ])
    expect(preview.receipt).toMatchObject({ rows: 1, emptyRows: 2, noDepotRows: 0 })
    const progress = await run(boss, runId)

    expect(progress).toMatchObject({ rows: { created: 3 }, openings: { written: 1 } })
    expect(await qtyIn(multi, created, depotB)).toBe(6)
    expect(await receipts(multi, empty)).toEqual([])
    expect(await receipts(multi, zero)).toEqual([])
  })

  it('çok depolu işletmede Ambar boşsa stok değişmiyor, önizleme bildiriyor; ürün yine güncelleniyor', async () => {
    const sku = uniq('ND-')
    const p = await createProduct(boss, { sku, name: 'Eski Ad', purchasePrice: 4 }, opts)
    await seedStock(boss, p.productId, 10, depotA)
    const { runId, preview } = await upload(boss, [HEADER_D, `${sku};Yeni Ad;Adet;;;5`])
    expect(preview.receipt).toMatchObject({ rows: 0, noDepotRows: 1, depots: [] })
    expect(preview.warnings).toEqual([expect.objectContaining({ sku, message: expect.stringContaining('Depo belirlenemedi') })])
    const progress = await run(boss, runId)

    expect(progress).toMatchObject({ status: 'DONE', rows: { updated: 1 }, openings: { written: 0, skipped: 1 } })
    expect(await qtyIn(multi, sku, depotA)).toBe(10)
    expect(await receipts(multi, sku)).toHaveLength(1) // yalnız tohum hareketi
    const [row] = await admin.client<{ name: string }[]>`SELECT name FROM products WHERE id = ${p.productId}`
    expect(row!.name).toBe('Yeni Ad')
    const [line] = await importRunReport(boss, runId, opts)
    expect(line).toMatchObject({ sku, message: expect.stringContaining('depo belirlenemedi') })
  })

  it('dosyadaki yeni depo adı onayda açılıyor (Y1) ve önizlemede "yeni" görünüyor', async () => {
    const sku = uniq('YD-')
    const name = `Yeni Depo ${randomUUID().slice(0, 6)}`
    const { runId, preview } = await upload(boss, [HEADER_D, `${sku};Yeni Depolu;Adet;1;${name};3`])
    expect(preview.receipt?.depots).toEqual([{ name, isNew: true }])
    const before = await admin.client`SELECT 1 FROM depots WHERE tenant_id = ${multi.tenantId} AND name = ${name}`
    expect(before).toHaveLength(0)
    await run(boss, runId)
    const [d] = await admin.client<{ id: string }[]>`SELECT id FROM depots WHERE tenant_id = ${multi.tenantId} AND name = ${name}`
    expect(await qtyIn(multi, sku, d!.id)).toBe(3)
  })

  it('Gelen Miktar sütunu olmayan dosya yalnız ürünü güncelliyor; depo gerekmiyor', async () => {
    const sku = uniq('SZ-')
    await createProduct(boss, { sku, name: 'Eski' }, opts)
    const { runId, preview } = await upload(boss, ['Stok Kodu;Ürün Adı', `${sku};Yeni`])
    expect(preview.receipt).toBeNull()
    const progress = await run(boss, runId)
    expect(progress).toMatchObject({ status: 'DONE', rows: { updated: 1 }, receipt: false })
    expect(await receipts(multi, sku)).toEqual([])
  })

  it('tek depolu işletmede boş Ambar o depoya (Y2); aktarım sürerken açılan ikinci depo kalan satırları düşürmüyor', async () => {
    const a = uniq('TD-')
    const b = uniq('TD-')
    const { runId, preview } = await upload(singleBoss, [HEADER, `${a};Bir;Adet;1;2`, `${b};İki;Adet;1;3`])
    expect(preview.receipt?.depots).toEqual([{ name: 'Tek Depo', isNew: false }])
    await beginImportRun(singleBoss, runId, {}, opts)
    await processImportChunk(singleBoss, runId, { ...opts, maxRows: 1 })
    await depot(single, 'Sonradan Açılan')
    const progress = await drain(singleBoss, runId)

    expect(progress).toMatchObject({ status: 'DONE', openings: { written: 2, failed: 0 } })
    expect(await qtyIn(single, a, singleDepot)).toBe(2)
    expect(await qtyIn(single, b, singleDepot)).toBe(3)
  })

  it('deposuz işletmede boş Ambar: stok depoya atanmamış (DAT-23, Y2)', async () => {
    const sku = uniq('DZ-')
    const { runId, preview } = await upload(plainBoss, [HEADER, `${sku};Deposuz;Adet;1;4`])
    expect(preview.receipt).toMatchObject({ rows: 1, noDepotRows: 0, depots: [] })
    await run(plainBoss, runId)
    expect(await qtyIn(plain, sku, null)).toBe(4)
  })

  it('kural dosyanın açacağı depoları da sayıyor: deposuz işletmede tek yeni depo boş Ambar satırını da alıyor, iki yeni depo almıyor', async () => {
    const t = await seedTestTenant(admin.db, `mal-kabul-yeni-${randomUUID().slice(0, 6)}`, [])
    const actor: Actor = { tenantId: t.tenantId, userId: t.adminUserId, role: 'ADMIN' }
    const one = await upload(actor, [HEADER_D, 'YD-1;Bir;Adet;1;İlk Depo;2', 'YD-2;İki;Adet;1;;3'])
    expect(one.preview.receipt).toMatchObject({ rows: 2, noDepotRows: 0, depots: [{ name: 'İlk Depo', isNew: true }] })
    await run(actor, one.runId)
    const [d] = await admin.client<{ id: string }[]>`SELECT id FROM depots WHERE tenant_id = ${t.tenantId}`
    expect(await qtyIn(t, 'YD-1', d!.id)).toBe(2)
    expect(await qtyIn(t, 'YD-2', d!.id)).toBe(3)

    // İşletmede artık bir depo var; dosya ikinci bir depo açıyor: boş Ambar satırı belirsiz.
    const two = await upload(actor, [HEADER_D, 'YD-3;Üç;Adet;1;İkinci Depo;2', 'YD-4;Dört;Adet;1;;3'])
    expect(two.preview.receipt).toMatchObject({ rows: 1, noDepotRows: 1 })
    await run(actor, two.runId)
    expect(await admin.client`SELECT 1 FROM stock_movements m JOIN products p ON p.id = m.product_id WHERE p.tenant_id = ${t.tenantId} AND p.sku = 'YD-4'`).toHaveLength(0)
    expect(await checkStockInvariant(t.tenantId, opts)).toEqual([])
  })
})

describe('depo: kiracı izolasyonu', () => {
  it('başka kiracıdaki aynı adlı depo kullanılmıyor: bu kiracıda yeni depo açılıyor, yabancı depo değişmiyor', async () => {
    const sku = uniq('KI-')
    const { runId, preview } = await upload(boss, [HEADER_D, `${sku};Kiracı;Adet;1;Yabancı Depo;5`])
    expect(preview.receipt?.depots).toEqual([{ name: 'Yabancı Depo', isNew: true }])
    await run(boss, runId)
    const [own] = await admin.client<{ id: string }[]>`
      SELECT id FROM depots WHERE tenant_id = ${multi.tenantId} AND name = 'Yabancı Depo'`
    expect(own!.id).not.toBe(foreignDepot)
    expect(await qtyIn(multi, sku, own!.id)).toBe(5)
    const [n] = await admin.client<{ n: number }[]>`SELECT count(*)::int AS n FROM stock_movements WHERE depot_id = ${foreignDepot}`
    expect(n!.n).toBe(0)
  })

  it('satır verisine yabancı depo yazılsa da kapı reddediyor: stok o depoya girmiyor, sonuç söylüyor', async () => {
    const sku = uniq('KI-')
    const { runId } = await upload(boss, [HEADER_D, `${sku};Kurcalanmış;Adet;1;Depo A;5`])
    await beginImportRun(boss, runId, {}, opts)
    await admin.client`
      UPDATE import_run_rows SET data = data || jsonb_build_object('depotId', ${foreignDepot}::text)
       WHERE run_id = ${runId}`
    const progress = await drain(boss, runId)

    expect(progress.openings).toEqual({ written: 0, skipped: 0, failed: 1 })
    const [n] = await admin.client<{ n: number }[]>`
      SELECT count(*)::int AS n FROM stock_movements WHERE depot_id = ${foreignDepot} OR import_run_id = ${runId}`
    expect(n!.n).toBe(0)
    const [line] = await importRunReport(boss, runId, opts)
    expect(line).toMatchObject({ column: 'Gelen Miktar', message: expect.stringContaining('stok eklenmedi') })
  })

  it('genel hedef depo seçimi yok: onaya depo gönderilemiyor', async () => {
    const { runId } = await upload(boss, [HEADER_D, `${uniq('KL-')};Seçimsiz;Adet;1;Depo A;5`])
    expect(await code(beginImportRun(boss, runId, { targetDepotId: depotB }, opts))).toBe('VALIDATION_FAILED')
  })
})

describe('tekrar', () => {
  it('aynı içerik açık onaysız başlamıyor; onayla yeniden eklenir; sayı yazımı ve depo farkı aynı içerik', async () => {
    const sku = uniq('TK-')
    await run(boss, (await upload(boss, [HEADER_D, `${sku};Tekrar;Adet;1;Depo A;5`])).runId)

    // Aynı stok kodu ve miktar, farklı yazım ("5,000"), fiyat ve depo: aynı mal kabulü içeriği (Dilim 1 PLAN kararı: depo dahil değil).
    const second = await upload(boss, [HEADER_D, `${sku};Tekrar;Adet;9;Depo B;5,000`])
    expect(second.preview.repeatOf).toMatchObject({ fileName: 'gelen.csv' })
    expect(await code(beginImportRun(boss, second.runId, {}, opts))).toBe('IMPORT_RECEIPT_REPEAT_UNCONFIRMED')
    expect(await qtyIn(multi, sku, depotB)).toBe(0)

    await run(boss, second.runId, { confirmRepeat: true })
    expect(await qtyIn(multi, sku, depotA)).toBe(5)
    expect(await qtyIn(multi, sku, depotB)).toBe(5)
  })

  it('teknik tekrar: aynı satır iki kez uygulanırsa ikinci hareket yazılmıyor (INV-6)', async () => {
    const sku = uniq('TT-')
    await createProduct(boss, { sku, name: 'Teknik' }, opts)
    const { runId } = await upload(boss, [HEADER_D, `${sku};Teknik;Adet;;Depo A;5`])
    await beginImportRun(boss, runId, {}, opts)
    const token = randomUUID()
    await admin.client`UPDATE import_runs SET lease_token = ${token}, lease_until = now() + interval '5 minutes' WHERE id = ${runId}`
    const grant = issueRunPriceGrant(multi.tenantId, runId, 'PRODUCT', token, NO_PRICE_UPDATES)
    const [stored] = await withTenant(
      multi.tenantId,
      (tx) => tx.select().from(importRunRows).where(and(eq(importRunRows.tenantId, multi.tenantId), eq(importRunRows.runId, runId))),
      db,
    )
    const row: PreviewRow = {
      rowNumber: stored!.rowNumber,
      action: 'update',
      sku,
      name: 'Teknik',
      issues: [],
      data: stored!.data as unknown as PreviewRow['data'],
      productId: stored!.productId!,
    }

    const first = await applyRow(boss, row, { ...opts, importRunId: runId, priceGrant: grant })
    const second = await applyRow(boss, row, { ...opts, importRunId: runId, priceGrant: grant })
    expect(first.opening).toEqual({ outcome: 'WRITTEN' })
    expect(second.opening).toEqual({ outcome: 'WRITTEN' })
    expect(await receipts(multi, sku)).toHaveLength(1)
    expect(await qtyIn(multi, sku, depotA)).toBe(5)
  })
})

describe('kısmen uygulanmış satır: veri ile rapor aynı', () => {
  it('ürün güncellendikten sonra aktarım kapandı: ürün yeni, stok eklenmedi, satır ve rapor bunu söylüyor', async () => {
    const sku = uniq('KS-')
    const p = await createProduct(boss, { sku, name: 'Eski Ad' }, opts)
    const { runId } = await upload(boss, [HEADER_D, `${sku};Yeni Ad;Adet;;Depo A;5`])
    await beginImportRun(boss, runId, {}, opts)

    // Ürün yazımının transaction'ında kayıt kapanıyor: ürün commit oluyor,
    // hareketin kira kontrolü kaydı CANCELLED buluyor (T254).
    const fn = `pr26_${randomUUID().replaceAll('-', '')}`
    await admin.client.unsafe(`
      CREATE FUNCTION ${fn}() RETURNS trigger LANGUAGE plpgsql AS $$
      BEGIN
        UPDATE import_runs SET status = 'CANCELLED', finished_at = now(), lease_until = NULL, lease_token = NULL,
               cancel_requested_at = now()
         WHERE id = '${runId}';
        RETURN NEW;
      END $$;
      CREATE TRIGGER ${fn} AFTER UPDATE ON products FOR EACH ROW WHEN (NEW.id = '${p.productId}') EXECUTE FUNCTION ${fn}();
    `)
    let progress: Awaited<ReturnType<typeof processImportChunk>>
    try {
      progress = await processImportChunk(boss, runId, opts)
    } finally {
      await admin.client.unsafe(`DROP TRIGGER ${fn} ON products; DROP FUNCTION ${fn}();`)
    }

    expect(progress).toMatchObject({ status: 'CANCELLED', rows: { updated: 1, pending: 0 }, openings: { failed: 1 } })
    const [row] = await admin.client<{ name: string }[]>`SELECT name FROM products WHERE id = ${p.productId}`
    expect(row!.name).toBe('Yeni Ad')
    expect(await receipts(multi, sku)).toEqual([])
    const [line] = await importRunReport(boss, runId, opts)
    expect(line).toMatchObject({
      status: 'Aktarıldı',
      column: 'Gelen Miktar',
      message: expect.stringContaining('Ürün güncellendi; aktarım durdurulduğu için stok eklenmedi'),
    })
    // Yeniden yükleme önerilmiyor: mal kabulü ekliyor, eklenmiş satırlar ikilenirdi.
    expect(line!.message).toContain('Giriş / Çıkış ekranından ekleyin')
    expect(await checkStockInvariant(multi.tenantId, opts)).toEqual([])
  })
})

describe('stok, alış fiyatı ve panel değeri (PRC-12)', () => {
  it('her mal kabulünden sonra panel değeri Σ stok × güncel alış fiyatına eşit', async () => {
    const t = await seedTestTenant(admin.db, `mal-kabul-deger-${randomUUID().slice(0, 6)}`, [])
    const actor: Actor = { tenantId: t.tenantId, userId: t.adminUserId, role: 'ADMIN' }
    const value = async () => {
      const s = await dashboardSummary(actor, new Date(0), opts)
      const [truth] = await admin.client<{ v: string }[]>`
        SELECT COALESCE(SUM(cs.qty * p.purchase_price) FILTER (WHERE p.purchase_price IS NOT NULL), 0)::text AS v
          FROM products p LEFT JOIN current_stock cs ON cs.product_id = p.id
         WHERE p.tenant_id = ${t.tenantId} AND p.archived_at IS NULL`
      expect(s.stockValue).toBe(Number(truth!.v))
      return { value: s.stockValue, unpriced: s.unpricedStockCount }
    }
    const runFile = async (lines: string[], prices: PriceUpdateOptions = NO_PRICE_UPDATES) => {
      const { runId, preview } = await upload(actor, lines, { prices })
      const on = prices.updatePurchasePrices || prices.updateSalePrices
      return run(actor, runId, { ...prices, ...(on ? { priceConfirmation: preview.previewToken } : {}) })
    }

    const a = await createProduct(actor, { sku: 'DG-A', name: 'Değerli', purchasePrice: 4 }, opts)
    await seedStock(actor, a.productId, 10)
    expect(await value()).toEqual({ value: 40, unpriced: 0 })

    // Alış seçeneği açık: fiyat 6'ya çıkıyor, 5 ekleniyor → 15 × 6.
    await runFile(['Stok Kodu;Ürün Adı;Alış Fiyatı;Gelen Miktar', 'DG-A;Değerli;6;5'], PURCHASE_ONLY)
    expect(await value()).toEqual({ value: 90, unpriced: 0 })

    // Alış seçeneği kapalı: dosyadaki 8 kullanılmıyor, 7 ekleniyor → 22 × 6.
    await runFile(['Stok Kodu;Ürün Adı;Alış Fiyatı;Gelen Miktar', 'DG-A;Değerli;8;7'])
    expect(await value()).toEqual({ value: 132, unpriced: 0 })

    // Fiyatsız yeni ürün değere 0 olarak girmiyor, ayrıca sayılıyor; fiyatlı yeni ürün giriyor.
    await runFile(['Stok Kodu;Ürün Adı;Alış Fiyatı;Gelen Miktar', 'DG-B;Fiyatsız;;3', 'DG-C;Fiyatlı;2;5'])
    expect(await value()).toEqual({ value: 142, unpriced: 1 })
    expect(await checkStockInvariant(t.tenantId, opts)).toEqual([])
  })
})

describe('eski devir kayıtları (PRD-26 K1, geriye uyumluluk)', () => {
  const OPENING_PLAN = { qty: 3, unit: 'ADET', unitPrice: 4 }

  it('önizlenmiş eski devir planı başlamıyor; yeniden önizleme planı temizliyor ve devir yazılmıyor', async () => {
    const sku = uniq('ED-')
    const { runId } = await upload(plainBoss, ['Stok Kodu;Ürün Adı;Alış Fiyatı', `${sku};Eski Plan;4`])
    await admin.client`UPDATE import_run_rows SET opening = ${JSON.stringify(OPENING_PLAN)}::jsonb WHERE run_id = ${runId}`

    expect(await code(beginImportRun(plainBoss, runId, {}, opts))).toBe('IMPORT_PREVIEW_OUTDATED')
    await finalizeImportPreview(plainBoss, runId, {}, opts)
    await run(plainBoss, runId)
    const moves = await admin.client`
      SELECT 1 FROM stock_movements m JOIN products p ON p.id = m.product_id WHERE p.tenant_id = ${plain.tenantId} AND p.sku = ${sku}`
    expect(moves).toHaveLength(0)
  })

  it('başlamış eski devir kaydı eski yolla bitiyor: OPENING, ürün başına anahtar (DAT-18)', async () => {
    const sku = uniq('ED-')
    const { runId } = await upload(plainBoss, ['Stok Kodu;Ürün Adı;Alış Fiyatı', `${sku};Eski Başlamış;4`])
    await beginImportRun(plainBoss, runId, {}, opts)
    // Yeni sürüm yayınlanmadan önce başlamış kaydın satırı: devir planı satırda.
    await admin.client`UPDATE import_run_rows SET opening = ${JSON.stringify(OPENING_PLAN)}::jsonb WHERE run_id = ${runId}`
    const progress = await drain(plainBoss, runId)

    expect(progress).toMatchObject({ status: 'DONE', openings: { written: 1 }, receipt: false })
    const [m] = await admin.client<{ reason: string; delta: string; unit_price: string; idempotency_key: string; product_id: string }[]>`
      SELECT m.reason, m.delta::text, m.unit_price::text, m.idempotency_key, m.product_id
        FROM stock_movements m JOIN products p ON p.id = m.product_id
       WHERE p.tenant_id = ${plain.tenantId} AND p.sku = ${sku}`
    expect(m).toMatchObject({ reason: 'OPENING', delta: '3.000', unit_price: '4.00' })
    expect(m!.idempotency_key).toBe(openingKey(plain.tenantId, m!.product_id))
  })

  it('yarıda yüklenmiş eski kaydın Açılış Stoğu sütunu önizlemede söyleniyor, stok yazılmıyor', async () => {
    const sku = uniq('ED-')
    const file = await parse(['Stok Kodu;Ürün Adı', `${sku};Eski Yükleme`])
    const { runId } = await startImportRun(
      plainBoss,
      { fileName: 'eski.csv', fileBytes: 1, totalRows: 1, columns: file.columns },
      opts,
    )
    await appendImportRows(plainBoss, runId, { rows: file.rows }, opts)
    // Eski istemcinin yazdığı sütun ve hücre (yeni şema bunları kabul etmiyor).
    await admin.client`UPDATE import_runs SET columns = columns || '["openingQty"]'::jsonb WHERE id = ${runId}`
    await admin.client`UPDATE import_run_rows SET cells = cells || '{"openingQty": "5"}'::jsonb WHERE run_id = ${runId}`

    const preview = await finalizeImportPreview(plainBoss, runId, {}, opts)
    expect(preview.notices.join('\n')).toContain('Açılış Stoğu sütunu okunmadı')
    expect(preview.receipt).toBeNull()
    await run(plainBoss, runId)
    expect(await qtyIn(plain, sku, null)).toBe(0)
  })
})

describe('openingKey', () => {
  it('aynı kiracı+ürün aynı anahtar; farklı ürün ya da kiracı farklı', () => {
    const t = randomUUID()
    const p = randomUUID()
    expect(openingKey(t, p)).toBe(openingKey(t, p))
    expect(openingKey(t, randomUUID())).not.toBe(openingKey(t, p))
    expect(openingKey(randomUUID(), p)).not.toBe(openingKey(t, p))
  })
})

/** Ürünün kayıtlı adı ve birimi; ürün yoksa `undefined`. */
async function productOf(t: TestTenant, sku: string) {
  const [row] = await admin.client<{ name: string; unit: string }[]>`
    SELECT name, unit FROM products WHERE tenant_id = ${t.tenantId} AND sku = ${sku}`
  return row
}

describe('Excel iyileştirmeleri Dilim 1 (T278, B1, B2)', () => {
  it('T278: Ürün Adı sütunu olmadan mevcut ürüne stok ekleniyor, adı değişmiyor; yeni ürün satırı hata; boş/0/eksi kuralları aynı', async () => {
    const known = uniq('T278-')
    const empty = uniq('T278-')
    const zero = uniq('T278-')
    const minus = uniq('T278-')
    for (const sku of [known, empty, zero, minus]) await createProduct(plainBoss, { sku, name: `Kayıtlı ${sku}` }, opts)
    const unknown = uniq('T278-')

    const { runId, preview } = await upload(plainBoss, [
      'Stok Kodu;Gelen Miktar',
      `${known};4`,
      `${empty};`,
      `${zero};0`,
      `${minus};-2`,
      `${unknown};3`,
    ])
    expect(preview.notices).toContain('Ürün Adı sütunu yok: dosyadaki yeni ürünler açılmaz, mevcut ürünlerin adı değişmez.')
    expect(preview.counts).toEqual({ create: 0, update: 3, error: 2 })
    expect(preview.receipt).toMatchObject({ rows: 1, emptyRows: 2 })
    const messages = preview.errors.map((e) => [e.sku, e.issues.map((i) => i.message).join(' | ')])
    expect(messages).toContainEqual([unknown, 'Yeni ürün için Ürün Adı gerekli'])
    expect(messages.find(([sku]) => sku === minus)?.[1]).toContain('sıfırdan büyük')

    await run(plainBoss, runId)
    expect(await qtyIn(plain, known, null)).toBe(4)
    for (const sku of [empty, zero, minus]) expect(await qtyIn(plain, sku, null)).toBe(0)
    expect((await productOf(plain, known))?.name).toBe(`Kayıtlı ${known}`)
    expect(await productOf(plain, unknown)).toBeUndefined()
  })

  it('B1: birim farklıysa satırın tamamı reddediliyor; ürün ve stok değişmiyor; aynı birim ve yeni ürünün birimi geçiyor', async () => {
    const counted = uniq('B1-')
    const same = uniq('B1-')
    const created = uniq('B1-')
    await createProduct(plainBoss, { sku: counted, name: 'Adetli', unit: 'ADET', purchasePrice: 4 }, opts)
    await createProduct(plainBoss, { sku: same, name: 'Aynı Birim', unit: 'KG' }, opts)

    const { runId, preview } = await upload(plainBoss, [
      HEADER,
      `${counted};Yeni Ad;KG;9;5`,
      `${same};Aynı Birim;KG;;2,5`,
      `${created};Yeni Kilo;KG;;1,5`,
    ])
    expect(preview.counts).toEqual({ create: 1, update: 1, error: 1 })
    expect(preview.errors).toEqual([
      expect.objectContaining({
        sku: counted,
        issues: [{ column: 'Birim', message: 'Birim ürünün biriminden farklı (ürün: Adet)' }],
      }),
    ])

    await run(plainBoss, runId)
    expect(await productOf(plain, counted)).toEqual({ name: 'Adetli', unit: 'ADET' })
    expect(await qtyIn(plain, counted, null)).toBe(0)
    expect(await qtyIn(plain, same, null)).toBe(2.5)
    expect(await productOf(plain, created)).toEqual({ name: 'Yeni Kilo', unit: 'KG' })
    expect(await qtyIn(plain, created, null)).toBe(1.5)
  })

  it('B2: belirsiz kod yeni ürün açmıyor, mevcut ürüne de yazılmıyor; dosya içi kardeş kodlar da belirsiz; tam eşleşme aynı', async () => {
    const base = uniq('b2-')
    const zeros = `00${base}`
    const upper = uniq('B2U-')
    const exact = uniq('B2E-')
    const sibling = uniq('b2s-')
    await createProduct(plainBoss, { sku: zeros, name: 'Sıfırlı' }, opts)
    await createProduct(plainBoss, { sku: upper, name: 'Büyük Harf' }, opts)
    await createProduct(plainBoss, { sku: exact, name: 'Tam' }, opts)

    const { runId, preview } = await upload(plainBoss, [
      'Stok Kodu;Ürün Adı;Gelen Miktar',
      `${base};Sıfırsız;3`,
      `${upper.toLowerCase()};Küçük Harf;3`,
      `${exact};Tam;3`,
      `${sibling};Kardeş Bir;1`,
      `0${sibling};Kardeş İki;1`,
    ])
    expect(preview.counts).toEqual({ create: 0, update: 1, error: 4 })
    const messageOf = (sku: string) => preview.errors.find((e) => e.sku === sku)?.issues.map((i) => i.message)
    expect(messageOf(base)).toEqual([`Belirsiz eşleşme: sistemde "${zeros}" kodlu ürün var; kod tam aynı değil. Kodu düzeltin.`])
    expect(messageOf(upper.toLowerCase())).toEqual([
      `Belirsiz eşleşme: sistemde "${upper}" kodlu ürün var; kod tam aynı değil. Kodu düzeltin.`,
    ])
    expect(messageOf(sibling)).toEqual([
      `Belirsiz eşleşme: dosyada "0${sibling}" kodu da var; aynı ürün mü anlaşılmıyor. Kodu düzeltin.`,
    ])
    expect(messageOf(`0${sibling}`)?.[0]).toContain(`dosyada "${sibling}" kodu da var`)

    await run(plainBoss, runId)
    for (const sku of [base, upper.toLowerCase(), sibling, `0${sibling}`]) expect(await productOf(plain, sku)).toBeUndefined()
    expect(await qtyIn(plain, zeros, null)).toBe(0)
    expect(await qtyIn(plain, upper, null)).toBe(0)
    expect(await qtyIn(plain, exact, null)).toBe(3)
  })
})

describe('yeni depo onayı (B4, KK2): Mal Kabul', () => {
  /** Her test kendi işletmesinde: depo listesi başka testlerin açtıklarıyla karışmasın. */
  async function fresh(label: string) {
    const t = await seedTestTenant(admin.db, `b4-kabul-${label}-${randomUUID().slice(0, 6)}`, [])
    const actor: Actor = { tenantId: t.tenantId, userId: t.adminUserId, role: 'ADMIN' }
    return { t, actor, merkez: await depot(t, 'Merkez') }
  }
  const depotNames = async (t: TestTenant) =>
    (await admin.client<{ name: string }[]>`SELECT name FROM depots WHERE tenant_id = ${t.tenantId} ORDER BY name`).map(
      (d) => d.name,
    )
  async function productRow(t: TestTenant, sku: string) {
    const [row] = await admin.client<{ name: string; purchase_price: string | null }[]>`
      SELECT name, purchase_price::text FROM products WHERE tenant_id = ${t.tenantId} AND sku = ${sku}`
    return row ? { name: row.name, purchasePrice: row.purchase_price === null ? null : Number(row.purchase_price) } : undefined
  }
  const skipped = (name: string) => ({
    column: 'Ambar (Depo)',
    message: `"${name}" deposu sistemde yok ve yeni depo oluşturulması onaylanmadı; satır işlenmedi.`,
  })

  it('onay yoksa yeni depo açılmıyor; o satırların ürünü, adı, fiyatı ve stoğu değişmiyor; diğer satır işleniyor; sonuç gerekçeyi söylüyor', async () => {
    const { t, actor, merkez } = await fresh('onaysiz')
    const kept = uniq('B4K-')
    const moved = uniq('B4M-')
    const created = uniq('B4Y-')
    await createProduct(actor, { sku: kept, name: 'Merkezdeki', purchasePrice: 4 }, opts)
    await createProduct(actor, { sku: moved, name: 'Eski Ad', purchasePrice: 4 }, opts)

    const { runId, preview } = await upload(
      actor,
      [HEADER_D, `${kept};Merkezdeki;Adet;6;Merkez;5`, `${moved};Yeni Ad;Adet;9;Ek Depo;3`, `${created};Yeni Ürün;Adet;2;Ankara Depo;4`],
      { prices: PURCHASE_ONLY, depots: false },
    )
    expect(preview.newDepots).toEqual({ names: ['Ek Depo', 'Ankara Depo'], opens: [], skippedRows: 2, confirmed: false })
    expect(preview.counts).toEqual({ create: 0, update: 1, error: 2 })
    expect(preview.receipt?.depots).toEqual([{ name: 'Merkez', isNew: false }])
    expect(preview.errors.map((e) => [e.sku, e.issues])).toEqual([
      [moved, [skipped('Ek Depo')]],
      [created, [skipped('Ankara Depo')]],
    ])
    // Atlanan satırın fiyatı "değişecek" sayılmıyor: onay penceresi yalnız işlenecek satırı gösteriyor.
    expect(preview.priceChanges.purchase.changed).toBe(1)

    const progress = await run(actor, runId, { ...PURCHASE_ONLY, priceConfirmation: preview.previewToken })
    expect(progress).toMatchObject({ status: 'DONE', rows: { updated: 1, invalid: 2 } })
    expect(await depotNames(t)).toEqual(['Merkez'])
    expect(await qtyIn(t, kept, merkez)).toBe(5)
    expect(await productRow(t, kept)).toEqual({ name: 'Merkezdeki', purchasePrice: 6 })
    expect(await productRow(t, moved)).toEqual({ name: 'Eski Ad', purchasePrice: 4 })
    expect(await receipts(t, moved)).toEqual([])
    expect(await productRow(t, created)).toBeUndefined()
    const report = await importRunReport(actor, runId, opts)
    expect(report.filter((r) => r.message.includes('onaylanmadı')).map((r) => r.sku)).toEqual([moved, created])
    expect(await checkStockInvariant(t.tenantId, opts)).toEqual([])
  })

  it('onay verilince yeni depolar açılıyor ve satırlar o depolara yazılıyor', async () => {
    const { t, actor } = await fresh('onayli')
    const moved = uniq('B4M-')
    const created = uniq('B4Y-')
    await createProduct(actor, { sku: moved, name: 'Eski Ad' }, opts)
    const { runId, preview } = await upload(actor, [
      HEADER_D,
      `${moved};Yeni Ad;Adet;;Ek Depo;3`,
      `${created};Yeni Ürün;Adet;;Ankara Depo;4`,
    ])
    expect(preview.newDepots).toEqual({
      names: ['Ek Depo', 'Ankara Depo'],
      opens: ['Ek Depo', 'Ankara Depo'],
      skippedRows: 0,
      confirmed: true,
    })
    expect(preview.counts).toEqual({ create: 1, update: 1, error: 0 })

    expect(await run(actor, runId)).toMatchObject({ status: 'DONE', rows: { created: 1, updated: 1 } })
    expect(await depotNames(t)).toEqual(['Ankara Depo', 'Ek Depo', 'Merkez'])
    const [ek] = await admin.client<{ id: string }[]>`SELECT id FROM depots WHERE tenant_id = ${t.tenantId} AND name = 'Ek Depo'`
    const [ankara] = await admin.client<{ id: string }[]>`SELECT id FROM depots WHERE tenant_id = ${t.tenantId} AND name = 'Ankara Depo'`
    expect(await qtyIn(t, moved, ek!.id)).toBe(3)
    expect(await qtyIn(t, created, ankara!.id)).toBe(4)
    expect((await productRow(t, moved))?.name).toBe('Yeni Ad')
  })

  it('yeni depo yoksa bölüm yok ve onay istenmiyor (mevcut davranış)', async () => {
    const { t, actor, merkez } = await fresh('yok')
    const sku = uniq('B4N-')
    const { runId, preview } = await upload(actor, [HEADER_D, `${sku};Var Olan Depo;Adet;;Merkez;2`], { depots: false })
    expect(preview.newDepots).toBeNull()
    expect(await run(actor, runId)).toMatchObject({ status: 'DONE', rows: { created: 1 } })
    expect(await qtyIn(t, sku, merkez)).toBe(2)
  })

  it('doğrudan istekle onay atlanamıyor: kimliksiz, yanlış ya da eski kimlikle depo açılmıyor; yeniden denemede de', async () => {
    const { t, actor } = await fresh('istek')
    const sku = uniq('B4D-')
    const { runId, preview } = await upload(actor, [HEADER_D, `${sku};Doğrudan;Adet;;Ek Depo;2`])
    for (const body of [
      {},
      { createNewDepots: true },
      { createNewDepots: true, depotConfirmation: randomUUID() },
      { depotConfirmation: preview.previewToken },
    ]) {
      expect(await code(beginImportRun(actor, runId, body, opts))).toBe('IMPORT_DEPOT_UNCONFIRMED')
    }
    // Reddedilen onay kaydı başlatmadı: işleyici çağrısı (yeniden deneme) hiçbir şey yazmıyor.
    expect(await code(processImportChunk(actor, runId, opts))).toBe('IMPORT_RUN_STATE')
    expect(await depotNames(t)).toEqual(['Merkez'])

    // Yeni önizleme eski kimliği geçersiz kılıyor.
    const again = await finalizeImportPreview(actor, runId, { createNewDepots: true }, opts)
    expect(again.newDepots?.confirmed).toBe(true)
    expect(
      await code(beginImportRun(actor, runId, { createNewDepots: true, depotConfirmation: preview.previewToken }, opts)),
    ).toBe('IMPORT_DEPOT_UNCONFIRMED')
    expect(await depotNames(t)).toEqual(['Merkez'])

    // Onaysız önizlemeye sonradan onay göndermek depo açmıyor: satır önizlemede atlandı.
    const off = await finalizeImportPreview(actor, runId, { createNewDepots: false }, opts)
    const progress = await run(actor, runId, { createNewDepots: true, depotConfirmation: off.previewToken })
    expect(progress).toMatchObject({ status: 'DONE', rows: { invalid: 1 } })
    expect(await depotNames(t)).toEqual(['Merkez'])
    expect(await productRow(t, sku)).toBeUndefined()
  })

  it('KK2 sınırı: Gelen Miktar boş ya da 0 olsa da onaysız yeni depoya atıf yapan satır tamamen atlanıyor; ürün ve fiyat değişmiyor', async () => {
    const { t, actor, merkez } = await fresh('sinir')
    const empty = uniq('B4E-')
    const zero = uniq('B4Z-')
    const noDepot = uniq('B4D-')
    const kept = uniq('B4K-')
    await createProduct(actor, { sku: empty, name: 'Eski Ad', purchasePrice: 4 }, opts)
    const { runId, preview } = await upload(
      actor,
      [
        HEADER_D,
        `${empty};Yeni Ad;Adet;9;Ek Depo;`,
        `${zero};Sıfır Miktarlı;Adet;;Ek Depo;0`,
        // Ambar boş: atıf yok, satır işleniyor.
        `${noDepot};Depo Yazmayan;Adet;;;`,
        `${kept};Merkezde;Adet;;Merkez;3`,
      ],
      { prices: PURCHASE_ONLY, depots: false },
    )
    expect(preview.newDepots).toEqual({ names: ['Ek Depo'], opens: [], skippedRows: 2, confirmed: false })
    expect(preview.counts).toEqual({ create: 2, update: 0, error: 2 })
    expect(preview.errors.map((e) => [e.sku, e.issues])).toEqual([
      [empty, [skipped('Ek Depo')]],
      [zero, [skipped('Ek Depo')]],
    ])
    expect(preview.priceChanges.purchase.changed).toBe(0)
    const progress = await run(actor, runId, { ...PURCHASE_ONLY, priceConfirmation: preview.previewToken })
    expect(progress).toMatchObject({ status: 'DONE', rows: { created: 2, invalid: 2 } })
    expect(await depotNames(t)).toEqual(['Merkez'])
    expect(await productRow(t, empty)).toEqual({ name: 'Eski Ad', purchasePrice: 4 })
    expect(await productRow(t, zero)).toBeUndefined()
    expect((await productRow(t, noDepot))?.name).toBe('Depo Yazmayan')
    expect(await qtyIn(t, kept, merkez)).toBe(3)
  })

  it('KK2 sınırı: onayla Gelen Miktarı boş satır işleniyor ama depo açmıyor (eklenecek stok yok)', async () => {
    const { t, actor } = await fresh('sinir-onay')
    const empty = uniq('B4C-')
    await createProduct(actor, { sku: empty, name: 'Eski Ad', purchasePrice: 4 }, opts)
    const { runId, preview } = await upload(actor, [HEADER_D, `${empty};Yeni Ad;Adet;9;Başka Depo;`], {
      prices: PURCHASE_ONLY,
    })
    expect(preview.errors).toEqual([])
    // Plan onaydan sonra da dönüyor (ekran onayı buradan okuyor; dönmeseydi fiyat
    // seçeneği değişince onay düşerdi); depo onayın konusu ama açılmıyor.
    expect(preview.newDepots).toEqual({ names: ['Başka Depo'], opens: [], skippedRows: 0, confirmed: true })
    // Ekranın fiyat değişikliğinde gönderdiği istek: onay korunuyor. Onaysız
    // istek ise satırı yeniden atlıyor (onay sunucuda taşınmıyor).
    const NO_PRICES = { updatePurchasePrices: false, updateSalePrices: false }
    const toggled = await finalizeImportPreview(actor, runId, { ...NO_PRICES, createNewDepots: true }, opts)
    expect(toggled.newDepots).toMatchObject({ confirmed: true, opens: [] })
    expect(toggled.errors).toEqual([])
    const off = await finalizeImportPreview(actor, runId, { ...NO_PRICES, createNewDepots: false }, opts)
    expect(off.newDepots).toMatchObject({ confirmed: false, skippedRows: 1 })
    const again = await finalizeImportPreview(actor, runId, { ...PURCHASE_ONLY, createNewDepots: true }, opts)
    const progress = await run(actor, runId, {
      ...PURCHASE_ONLY,
      priceConfirmation: again.previewToken,
      createNewDepots: true,
      depotConfirmation: again.previewToken,
    })
    expect(progress).toMatchObject({ status: 'DONE', rows: { updated: 1, invalid: 0 } })
    expect(await depotNames(t)).toEqual(['Merkez'])
    expect(await productRow(t, empty)).toEqual({ name: 'Yeni Ad', purchasePrice: 9 })
  })

  it('yetkili çalışan da yeni depoyu yalnız onayla açıyor; çalışan aktarım başlatamıyor', async () => {
    const { t } = await fresh('yetkili')
    await admin.client`UPDATE users SET authorized_staff = true WHERE id = ${t.staffUserId}`
    const staff: Actor = { tenantId: t.tenantId, userId: t.staffUserId, role: 'STAFF', authorizedStaff: true }
    const sku = uniq('B4S-')

    const off = await upload(staff, [HEADER_D, `${sku};Yetkili;Adet;;Ek Depo;2`], { depots: false })
    expect(await run(staff, off.runId)).toMatchObject({ status: 'DONE', rows: { invalid: 1 } })
    expect(await depotNames(t)).toEqual(['Merkez'])

    const on = await upload(staff, [HEADER_D, `${sku};Yetkili;Adet;;Ek Depo;5`])
    expect(await run(staff, on.runId)).toMatchObject({ status: 'DONE', rows: { created: 1 } })
    expect(await depotNames(t)).toEqual(['Ek Depo', 'Merkez'])

    const plainStaff: Actor = { tenantId: t.tenantId, userId: t.staffUserId, role: 'STAFF' }
    expect(
      await code(startImportRun(plainStaff, { fileName: 'a.csv', fileBytes: 1, totalRows: 1, columns: ['sku', 'receiptQty'] }, opts)),
    ).toBe('FORBIDDEN')
  })
})

describe('defter', () => {
  it('bütün bu aktarımlardan sonra defter ile projeksiyon eşit', async () => {
    for (const t of [multi, single, plain, other]) {
      expect(await checkStockInvariant(t.tenantId, opts)).toEqual([])
    }
  })
})
