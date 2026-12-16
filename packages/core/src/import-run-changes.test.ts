import { randomUUID } from 'node:crypto'
import { type TestTenant, seedTestTenant, testAdminDb, testAppDb } from '@stok/db/testing'
import { AppError } from '@stok/shared'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import type { Actor } from './authz'
import { createDepot } from './depot-management'
import { parseProductFile } from './import'
import {
  appendInventoryRows,
  beginInventoryRun,
  finalizeInventoryPreview,
  importRunChanges,
  inventoryRunChanges,
  processInventoryChunk,
  startInventoryRun,
} from './import-runs'
import { parseInventoryFile } from './inventory-file'
import { createMovement } from './movements'
import { createProduct, patchProduct } from './products'
import { TEST_DB_NAME } from './test/db-name'
import { confirmAndRun, previewRun, runImport } from './test/import-run'

/**
 * T304 — AKTARIMIN KAYDEDİLEN DEĞİŞİKLİKLERİ.
 *
 * Gerçek PostgreSQL, `stok_app` rolüyle (RLS açık). Sınanan: liste yalnız
 * defter ve geçmiş kayıtlarından geliyor; yazılamayan satır yok; Mal Kabul'de
 * yalnız fark, envanterde güvenilir önceki/yeni; satır silinince ya da
 * tutmayınca tahmin yok; sayfalama; kiracı, tür ve yetki izolasyonu. Fiyat
 * gizliliği ayrı dosyada (`import-run-changes-price.test.ts`, yetki taklidi).
 */

const app = testAppDb(TEST_DB_NAME, 6)
const admin = testAdminDb(TEST_DB_NAME)
const db = app.db
const opts = { db }
const BOTH = { updatePurchasePrices: true, updateSalePrices: true }

let tenant: TestTenant
let other: TestTenant
let boss: Actor
let staff: Actor
let otherBoss: Actor

beforeAll(async () => {
  tenant = await seedTestTenant(admin.db, 'run-changes', [])
  other = await seedTestTenant(admin.db, 'run-changes-other', [])
  boss = { tenantId: tenant.tenantId, userId: tenant.adminUserId, role: 'ADMIN' }
  staff = { tenantId: tenant.tenantId, userId: tenant.staffUserId, role: 'STAFF' }
  otherBoss = { tenantId: other.tenantId, userId: other.adminUserId, role: 'ADMIN' }
  // Tek depo: boş Ambar'lı mal kabulü bu depoya yazılıyor (PRD-26 ortak depo kuralı).
  await createDepot(boss, { name: 'Ana Depo' }, opts)
})

afterAll(async () => {
  await app.client.end()
  await admin.client.end()
})

const uniq = (p: string) => `${p}${randomUUID().slice(0, 8)}`
const RECEIPT_HEADER = 'Stok Kodu;Ürün Adı;Alış Fiyatı;Satış Fiyatı;Gelen Miktar'
const receiptFile = (lines: string[]) =>
  parseProductFile(Buffer.from([RECEIPT_HEADER, ...lines].join('\n'), 'utf8'), 'mal-kabul.csv')

const INVENTORY_HEADER = 'Malzeme Kodu;Malzeme Adı;Ambar;Envanter Miktarı;Birim'
async function inventoryRun(lines: string[]) {
  const file = await parseInventoryFile(
    new Uint8Array(Buffer.from([INVENTORY_HEADER, ...lines].join('\n'), 'utf8')),
    'envanter.csv',
  )
  const { runId } = await startInventoryRun(
    boss,
    { fileName: 'envanter.csv', fileBytes: 1_000, totalRows: file.rows.length, columns: file.columns, unreadColumns: file.unreadColumns },
    opts,
  )
  await appendInventoryRows(boss, runId, { rows: file.rows }, opts)
  await finalizeInventoryPreview(boss, runId, opts)
  return runId
}

async function drainInventory(runId: string) {
  await beginInventoryRun(boss, runId, {}, opts)
  for (let i = 0; i < 1_000; i += 1) {
    const progress = await processInventoryChunk(boss, runId, opts)
    if (progress.status !== 'RUNNING') return progress
  }
  throw new Error('aktarım kapanmadı')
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

describe('Mal Kabul', () => {
  it('yalnız kaydedilen: yeni ürün işaretli, stok yalnız fark ve depo, fiyat önceki → yeni; satır eşleşmesi anahtarla', async () => {
    const mevcut = uniq('RC-')
    const yeni = uniq('RCY-')
    await createProduct(boss, { sku: mevcut, name: 'Mevcut Kalem', purchasePrice: 10, salePrice: 20 }, opts)
    const { runId, progress } = await runImport(
      boss,
      await receiptFile([`${mevcut};Mevcut Kalem;11;20;5`, `${yeni};Yeni Kalem;3;4;2`]),
      db,
      BOTH,
    )
    expect(progress.status).toBe('DONE')

    const page = await importRunChanges(boss, runId, 0, opts)
    expect(page).toMatchObject({ total: 2, offset: 0, nextOffset: null })
    const m = page.products.find((p) => p.sku === mevcut)!
    const y = page.products.find((p) => p.sku === yeni)!
    expect(m.created).toBe(false)
    expect(m.stock).toEqual([{ depotName: 'Ana Depo', delta: '5.000', rowNumber: 2, rowStatus: 'DONE' }])
    // Mal Kabul'de önceki/yeni stok YOK: defter saklamıyor, türetilmiyor.
    expect(m.stock[0]).not.toHaveProperty('before')
    expect(m.prices).toEqual([{ field: 'PURCHASE', oldPrice: '10.00', newPrice: '11.00' }])
    expect(y.created).toBe(true)
    expect(y.stock).toEqual([{ depotName: 'Ana Depo', delta: '2.000', rowNumber: 3, rowStatus: 'DONE' }])
    expect(y.prices?.map((p) => [p.field, p.oldPrice, p.newPrice])).toEqual([
      ['PURCHASE', null, '3.00'],
      ['SALE', null, '4.00'],
    ])
  })

  it('yazılamayan satır listede yok: önizlemeden sonra değişen ürün Çakışma', async () => {
    const sku = uniq('RCC-')
    const created = await createProduct(boss, { sku, name: 'Çakışan Kalem' }, opts)
    const ok = uniq('RCO-')
    const { runId, preview } = await previewRun(boss, await receiptFile([`${sku};Yeni Ad;;;4`, `${ok};Yazılan;;;1`]), db)
    await patchProduct(boss, created.productId, { name: 'Formdan değişti' }, opts)
    const progress = await confirmAndRun(boss, runId, preview, db)
    expect(progress.rows.conflict).toBe(1)

    const page = await importRunChanges(boss, runId, 0, opts)
    expect(page.products.map((p) => p.sku)).toEqual([ok])
  })

  it('sayfalama 100 ürün: ikinci sayfa kalanı veriyor', async () => {
    const prefix = uniq('RP-')
    const lines = Array.from({ length: 103 }, (_, i) => `${prefix}${String(i).padStart(3, '0')};Kalem ${i};;;1`)
    const { runId } = await runImport(boss, await receiptFile(lines), db)
    const first = await importRunChanges(boss, runId, 0, opts)
    expect(first).toMatchObject({ total: 103, offset: 0, nextOffset: 100 })
    expect(first.products).toHaveLength(100)
    const second = await importRunChanges(boss, runId, first.nextOffset!, opts)
    expect(second).toMatchObject({ total: 103, offset: 100, nextOffset: null })
    expect(second.products.map((p) => p.sku)).toEqual([`${prefix}100`, `${prefix}101`, `${prefix}102`])
    // Her yeni ürün hem hareketten hem CREATED satırından kümeye giriyor; iki
    // sayfanın birleşimi tam küme olmalı, ürün de stok satırı da tekrar etmemeli.
    const all = [...first.products, ...second.products]
    const expected = Array.from({ length: 103 }, (_, i) => `${prefix}${String(i).padStart(3, '0')}`)
    expect(all.map((p) => p.sku)).toEqual(expected)
    expect(new Set(all.map((p) => p.productId)).size).toBe(103)
    for (const p of all) expect(p.stock.map((s) => s.delta)).toEqual(['1.000'])
    expect(await code(importRunChanges(boss, runId, -1, opts))).toBe('VALIDATION_FAILED')
  })
})

describe('Envanteri Güncelle', () => {
  it('önceki → yeni yalnız satır ve hareket tutarlıyken; satır silinince ya da tutmayınca yalnız fark', async () => {
    const sku = uniq('INV-')
    const run1 = await inventoryRun([`${sku};Sayım Kalemi;Ana Depo;7;AD`])
    expect((await drainInventory(run1)).status).toBe('DONE')
    const run2 = await inventoryRun([`${sku};Sayım Kalemi;Ana Depo;4;AD`])
    expect((await drainInventory(run2)).status).toBe('DONE')

    const [first] = (await inventoryRunChanges(boss, run2, 0, opts)).products
    expect(first!.stock).toEqual([
      { depotName: 'Ana Depo', delta: '-3.000', before: '7.000', after: '4.000', rowNumber: 2, rowStatus: 'DONE' },
    ])

    // Satır verisi hareketle tutmuyorsa (bozulmuş/eksik kayıt) önceki/yeni tahmin edilmiyor.
    await admin.client`
      UPDATE import_run_rows SET data = jsonb_set(data, '{expectedQty}', '8') WHERE run_id = ${run2}`
    const [mismatch] = (await inventoryRunChanges(boss, run2, 0, opts)).products
    expect(mismatch!.stock).toEqual([{ depotName: 'Ana Depo', delta: '-3.000', rowNumber: 2, rowStatus: 'DONE' }])

    // Saklama süresi satırları sildi: hareket kalıyor, yalnız fark.
    await admin.client`DELETE FROM import_run_rows WHERE run_id = ${run2}`
    const [pruned] = (await inventoryRunChanges(boss, run2, 0, opts)).products
    expect(pruned!.stock).toEqual([{ depotName: 'Ana Depo', delta: '-3.000' }])
  })

  it('başka yoldan yazılan hareket (aktarıma bağlı değil) listeye girmiyor', async () => {
    const sku = uniq('INVM-')
    const runId = await inventoryRun([`${sku};Hareketli Kalem;Ana Depo;5;AD`])
    await drainInventory(runId)
    const product = (await inventoryRunChanges(boss, runId, 0, opts)).products[0]!
    await createMovement(
      boss,
      {
        idempotencyKey: randomUUID(),
        productId: product.productId,
        qty: 2,
        reason: 'PURCHASE',
        depotId: (await admin.client<{ id: string }[]>`SELECT id FROM depots WHERE tenant_id = ${tenant.tenantId} AND name = 'Ana Depo'`)[0]!.id,
        clientCreatedAt: new Date().toISOString(),
      },
      opts,
    )
    const [after] = (await inventoryRunChanges(boss, runId, 0, opts)).products
    expect(after!.stock).toHaveLength(1)
    expect(after!.created).toBe(true)
  })
})

describe('yetki, kiracı ve tür izolasyonu', () => {
  it('başka kiracı NOT_FOUND; tür karışmıyor; çalışan ürün aktarımının değişikliklerini okuyamıyor', async () => {
    const sku = uniq('ISO-')
    const { runId } = await runImport(boss, await receiptFile([`${sku};İzole;;;1`]), db)
    const inv = await inventoryRun([`${uniq('ISOI-')};İzole Sayım;Ana Depo;1;AD`])
    expect(await code(importRunChanges(otherBoss, runId, 0, opts))).toBe('NOT_FOUND')
    expect(await code(inventoryRunChanges(otherBoss, inv, 0, opts))).toBe('NOT_FOUND')
    expect(await code(inventoryRunChanges(boss, runId, 0, opts))).toBe('NOT_FOUND')
    expect(await code(importRunChanges(boss, inv, 0, opts))).toBe('NOT_FOUND')
    expect(await code(importRunChanges(staff, runId, 0, opts))).toBe('FORBIDDEN')
    expect(await code(inventoryRunChanges(staff, inv, 0, opts))).toBe('FORBIDDEN')
    expect(await code(importRunChanges(boss, 'bozuk', 0, opts))).toBe('NOT_FOUND')
  })
})
