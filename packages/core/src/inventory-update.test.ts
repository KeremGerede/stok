import { randomUUID } from 'node:crypto'
import { type TestTenant, seedOpeningStock, seedTestTenant, testAdminDb, testAppDb } from '@stok/db/testing'
import { AppError } from '@stok/shared'
import { afterAll, describe, expect, it } from 'vitest'
import type { Actor } from './authz'
import type { PriceUpdateOptions } from './import'
import {
  appendInventoryRows,
  beginInventoryRun,
  finalizeInventoryPreview,
  getInventoryRunProgress,
  inventoryRunReport,
  processInventoryChunk,
  startInventoryRun,
} from './import-runs'
import { parseInventoryFile } from './inventory-file'
import { checkStockInvariant, createMovement } from './movements'
import { createProduct, patchProduct } from './products'
import { dashboardSummary } from './stock'
import { TEST_DB_NAME } from './test/db-name'

/**
 * ============================================================================
 * PRD-26 DİLİM 2 — ENVANTERİ GÜNCELLE: stok, ürün bilgisi ve fiyat
 *
 * Gerçek PostgreSQL ve `stok_app`. Sınanan:
 *   - stok sütunu olmayan dosya: yalnız ürün bilgisi ve fiyat, hareket yok
 *   - ürün alanları: güncelleniyor; boş hücre ve dosyada olmayan sütun korunuyor;
 *     birim değişmiyor; değişmeyen ürün yeniden yazılmıyor
 *   - aynı ürünün depo satırları: çelişmeyen dolu bilgi kaybolmuyor, çelişen hata
 *   - fiyat: seçenek kapalıyken değişmiyor; açıkken sunucu onayı; geçmiş
 *     INVENTORY_IMPORT kaynağıyla kayda bağlı; Ortalama Değer fiyat değil
 *   - panel değeri: Σ stok × güncel alış fiyatı
 *   - ortak depo kuralı: deposuz, tek depo, çok depo, dosyanın açtığı depo
 *   - atanmamış stok, sürüm çakışması, kira kaybı, kesinti, eski kayıtlar
 * ============================================================================
 */

const app = testAppDb(TEST_DB_NAME, 6)
const admin = testAdminDb(TEST_DB_NAME)
const opts = { db: app.db }
const PURCHASE_ONLY: PriceUpdateOptions = { updatePurchasePrices: true, updateSalePrices: false }
const NONE: PriceUpdateOptions = { updatePurchasePrices: false, updateSalePrices: false }

afterAll(async () => {
  await app.client.end()
  await admin.client.end()
})

let tenantSeq = 0
async function freshTenant(depotNames: string[] = []) {
  const t = await seedTestTenant(admin.db, `env-guncelle-${++tenantSeq}-${randomUUID().slice(0, 6)}`, [])
  const actor: Actor = { tenantId: t.tenantId, userId: t.adminUserId, role: 'ADMIN' }
  const depots: Record<string, string> = {}
  for (const name of depotNames) {
    const [row] = await admin.client<{ id: string }[]>`
      INSERT INTO depots (tenant_id, name) VALUES (${t.tenantId}, ${name}) RETURNING id`
    depots[name] = row!.id
  }
  return { t, actor, depots }
}

const csv = (lines: string[]) => new Uint8Array(Buffer.from(lines.join('\n'), 'utf8'))

/**
 * Yeni depo açan dosyalar bu dosyada varsayılan olarak ONAYLI yükleniyor (B4):
 * sınanan şey depo açıldıktan sonraki davranış. Onaysız yol `depots: false`
 * ile B4 testlerinde. Onay önizleme kimliğiyle.
 */
const depotConsent = new Map<string, { createNewDepots: true; depotConfirmation: string }>()
const consent = (runId: string) => depotConsent.get(runId) ?? {}

/** Tarayıcının yaptığı: dosyayı okur, kaydı açar, satırları gönderir, önizler. */
async function upload(actor: Actor, lines: string[], prices: PriceUpdateOptions = NONE, depots = true) {
  const file = await parseInventoryFile(csv(lines), 'envanter.csv')
  const { runId } = await startInventoryRun(
    actor,
    { fileName: 'envanter.csv', fileBytes: 100, totalRows: file.rows.length, columns: file.columns, unreadColumns: file.unreadColumns },
    opts,
  )
  await appendInventoryRows(actor, runId, { rows: file.rows }, opts)
  const preview = await finalizeInventoryPreview(actor, runId, {
    ...opts,
    previewOptions: { ...prices, createNewDepots: depots },
  })
  if (depots) depotConsent.set(runId, { createNewDepots: true, depotConfirmation: preview.previewToken })
  return { runId, preview }
}

async function drain(actor: Actor, runId: string) {
  for (let i = 0; i < 1_000; i += 1) {
    const progress = await processInventoryChunk(actor, runId, opts)
    if (progress.status !== 'RUNNING') return progress
  }
  throw new Error('aktarım kapanmadı')
}

async function run(actor: Actor, runId: string, begin: Record<string, unknown> = {}) {
  await beginInventoryRun(actor, runId, { ...consent(runId), ...begin }, opts)
  return drain(actor, runId)
}

async function product(t: TestTenant, sku: string) {
  const [row] = await admin.client<
    {
      id: string
      name: string
      unit: string
      category: string | null
      brand: string | null
      min_stock: string
      purchase_price: string | null
      sale_price: string | null
    }[]
  >`SELECT id, name, unit, category, brand, min_stock::text, purchase_price::text, sale_price::text
      FROM products WHERE tenant_id = ${t.tenantId} AND sku = ${sku}`
  return row
}

async function qtyIn(t: TestTenant, sku: string, depotId: string | null): Promise<number> {
  const [row] = await admin.client<{ q: string }[]>`
    SELECT COALESCE(SUM(m.delta), 0)::text AS q FROM stock_movements m JOIN products p ON p.id = m.product_id
     WHERE m.tenant_id = ${t.tenantId} AND p.sku = ${sku}
       AND ${depotId === null ? admin.client`m.depot_id IS NULL` : admin.client`m.depot_id = ${depotId}`}`
  return Number(row!.q)
}

async function movementsOf(runId: string): Promise<number> {
  const [row] = await admin.client<{ n: number }[]>`SELECT count(*)::int AS n FROM stock_movements WHERE import_run_id = ${runId}`
  return row!.n
}

async function seedStock(actor: Actor, productId: string, qty: number, depotId?: string) {
  await createMovement(
    actor,
    { idempotencyKey: randomUUID(), productId, qty, reason: 'PURCHASE', ...(depotId ? { depotId } : {}), clientCreatedAt: new Date().toISOString() },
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

/** Panel değeri ve veritabanındaki gerçek Σ stok × alış fiyatı. */
async function value(t: TestTenant, actor: Actor) {
  const s = await dashboardSummary(actor, new Date(0), opts)
  const [truth] = await admin.client<{ v: string }[]>`
    SELECT COALESCE(SUM(cs.qty * p.purchase_price) FILTER (WHERE p.purchase_price IS NOT NULL), 0)::text AS v
      FROM products p LEFT JOIN current_stock cs ON cs.product_id = p.id
     WHERE p.tenant_id = ${t.tenantId} AND p.archived_at IS NULL`
  expect(s.stockValue).toBe(Number(truth!.v))
  return s.stockValue
}

describe('stok sütunu olmayan dosya (PRD-26)', () => {
  it('yalnız ürün bilgisi güncelleniyor; hareket yok, "yeni sayım" sorusu yok, not söylüyor', async () => {
    const { t, actor } = await freshTenant(['Merkez'])
    await createProduct(actor, { sku: 'SZ-1', name: 'Eski Ad', category: 'Eski Kat', brand: 'Eski Marka' }, opts)
    const lines = ['Malzeme Kodu;Malzeme Adı;Kategori;Ambar', 'SZ-1;Yeni Ad;;Merkez']
    const { runId, preview } = await upload(actor, lines)

    expect(preview.counts).toMatchObject({ productUpdates: 1, update: 1, emptyQty: 0, increase: 0, decrease: 0 })
    expect(preview.changes).toEqual([])
    expect(preview.notices.join('\n')).toContain('Envanter Miktarı sütunu yok: stok değişmez')
    expect(preview.notices.join('\n')).toContain('Ambar sütunu bu yüzden okunmadı')
    await run(actor, runId)

    expect(await product(t, 'SZ-1')).toMatchObject({ name: 'Yeni Ad', category: 'Eski Kat', brand: 'Eski Marka' })
    expect(await movementsOf(runId)).toBe(0)
    // Aynı dosya yeniden: stoğa dokunmadığı için "yeni sayım" onayı istenmiyor.
    const again = await upload(actor, lines)
    expect(again.preview.repeatOf).toBeNull()
    expect(await code(beginInventoryRun(actor, again.runId, {}, opts))).toBe('OK')
  })
})

describe('ürün bilgisi', () => {
  it('alanlar güncelleniyor; boş hücre ve dosyada olmayan sütun korunuyor; birim değişmiyor; değişmeyen ürün yazılmıyor', async () => {
    const { t, actor } = await freshTenant(['Merkez'])
    await createProduct(actor, { sku: 'PB-1', name: 'Kalem', unit: 'ADET', category: 'Kırtasiye', brand: 'A', minStock: 5 }, opts)
    await createProduct(actor, { sku: 'PB-2', name: 'Aynı Kalır', category: 'X' }, opts)
    const { runId, preview } = await upload(actor, [
      'Malzeme Kodu;Malzeme Adı;Kategori;Marka;Kritik Seviye;Birim',
      'PB-1;Mavi Kalem;;B;0;AD',
      'PB-2;Aynı Kalır;X;;;',
    ])
    expect(preview.counts).toMatchObject({ productUpdates: 1, update: 1, unchanged: 1, error: 0 })
    await run(actor, runId)

    // Ad ve marka değişti; boş Kategori korundu; 0 boş değil (kritik seviye 0).
    expect(await product(t, 'PB-1')).toMatchObject({ name: 'Mavi Kalem', category: 'Kırtasiye', brand: 'B', unit: 'ADET', min_stock: '0.000' })
    expect(await product(t, 'PB-2')).toMatchObject({ name: 'Aynı Kalır', category: 'X' })
  })

  it('aynı ürünün depo satırlarında çelişmeyen dolu bilgi kaybolmuyor; çelişen bilgi kodun bütün satırlarını hatalı yapıyor', async () => {
    const { t, actor, depots } = await freshTenant(['D1', 'D2'])
    const a = await createProduct(actor, { sku: 'BR-1', name: 'Bir' }, opts)
    await createProduct(actor, { sku: 'BR-2', name: 'İki' }, opts)
    await seedStock(actor, a.productId, 1, depots.D1)
    const { runId, preview } = await upload(actor, [
      'Malzeme Kodu;Malzeme Adı;Kategori;Marka;Ambar;Envanter Miktarı',
      'BR-1;Bir;Kat A;;D1;4',
      'BR-1;;;Marka B;D2;6',
      'BR-2;İki X;;;D1;1',
      'BR-2;İki Y;;;D2;1',
    ])
    expect(preview.counts.error).toBe(2)
    expect(preview.errors.map((e) => e.rowNumber)).toEqual([4, 5])
    expect(preview.errors[0]!.issues[0]!.message).toContain('farklı Ürün Adı var (satır 4, 5)')
    await run(actor, runId)

    // İki satırın bilgisi birleşti: Kategori 2. satırdan, Marka 3. satırdan.
    expect(await product(t, 'BR-1')).toMatchObject({ name: 'Bir', category: 'Kat A', brand: 'Marka B' })
    expect(await qtyIn(t, 'BR-1', depots.D1!)).toBe(4)
    expect(await qtyIn(t, 'BR-1', depots.D2!)).toBe(6)
    expect(await product(t, 'BR-2')).toMatchObject({ name: 'İki' })
  })
})

describe('fiyat (PRC-16, ürün aktarımıyla aynı kurallar)', () => {
  it('seçenek kapalı: fiyat değişmiyor; açık: onaysız başlamıyor, onayla değişiyor ve geçmişe INVENTORY_IMPORT ile yazılıyor', async () => {
    const { t, actor } = await freshTenant(['Merkez'])
    await createProduct(actor, { sku: 'FY-1', name: 'Fiyatlı', purchasePrice: 4, salePrice: 9 }, opts)
    const lines = [
      'Malzeme Kodu;Malzeme Adı;Alış Fiyatı;Satış Fiyatı;Ortalama Değer;Ambar;Envanter Miktarı',
      'FY-1;Fiyatlı;6;12;99,99;Merkez;3',
    ]

    const off = await upload(actor, lines)
    expect(off.preview.unappliedPriceChanges).toEqual({ purchase: 1, sale: 1 })
    expect(off.preview.priceColumns).toEqual({ purchase: true, sale: true })
    await run(actor, off.runId)
    expect(await product(t, 'FY-1')).toMatchObject({ purchase_price: '4.00', sale_price: '9.00' })

    const on = await upload(actor, [lines[0]!, 'FY-1;Fiyatlı;6;12;99,99;Merkez;5'], PURCHASE_ONLY)
    expect(on.preview.priceChanges.purchase.changed).toBe(1)
    expect(await code(beginInventoryRun(actor, on.runId, PURCHASE_ONLY, opts))).toBe('IMPORT_PRICE_UNCONFIRMED')
    expect(await code(beginInventoryRun(actor, on.runId, { ...NONE, priceConfirmation: on.preview.previewToken }, opts))).toBe(
      'IMPORT_PRICE_OPTIONS_CHANGED',
    )
    const progress = await run(actor, on.runId, { ...PURCHASE_ONLY, priceConfirmation: on.preview.previewToken })
    expect(progress.priceUpdated).toEqual({ purchase: 1, sale: 0, products: 1 })

    // Yalnız alış seçildi; Ortalama Değer (99,99) hiçbir fiyata yazılmadı.
    expect(await product(t, 'FY-1')).toMatchObject({ purchase_price: '6.00', sale_price: '9.00' })
    const history = await admin.client<{ field: string; new_price: string; source: string; import_run_id: string | null }[]>`
      SELECT field, new_price::text, source, import_run_id FROM product_price_changes
       WHERE tenant_id = ${t.tenantId} AND import_run_id = ${on.runId}`
    expect(history).toEqual([{ field: 'PURCHASE', new_price: '6.00', source: 'INVENTORY_IMPORT', import_run_id: on.runId }])
  })

  it('sütunu olmayan fiyat seçeneği reddediliyor; yeni ürün dosyadaki fiyatlarla açılıyor', async () => {
    const { t, actor } = await freshTenant(['Merkez'])
    expect(await code(upload(actor, ['Malzeme Kodu;Malzeme Adı', 'X;Ad'], PURCHASE_ONLY))).toBe('IMPORT_PRICE_COLUMN_MISSING')
    const { runId } = await upload(actor, [
      'Malzeme Kodu;Malzeme Adı;Birim;Alış Fiyatı;Satış Fiyatı;Ambar;Envanter Miktarı',
      'YF-1;Yeni Fiyatlı;AD;3,5049;7;Merkez;2',
    ])
    await run(actor, runId)
    expect(await product(t, 'YF-1')).toMatchObject({ purchase_price: '3.50', sale_price: '7.00' })
  })
})

describe('stok, alış fiyatı ve panel değeri (PRC-12)', () => {
  it('her envanter güncellemesinden sonra panel değeri Σ stok × güncel alış fiyatına eşit', async () => {
    const { t, actor, depots } = await freshTenant(['Merkez'])
    const p = await createProduct(actor, { sku: 'DG-1', name: 'Değerli', purchasePrice: 4 }, opts)
    await seedStock(actor, p.productId, 10, depots.Merkez)
    expect(await value(t, actor)).toBe(40)

    const header = 'Malzeme Kodu;Malzeme Adı;Alış Fiyatı;Ambar;Envanter Miktarı'
    // Stok 10 → 5, alış 4 → 6 (seçenek açık): 5 × 6.
    const a = await upload(actor, [header, 'DG-1;Değerli;6;Merkez;5'], PURCHASE_ONLY)
    await run(actor, a.runId, { ...PURCHASE_ONLY, priceConfirmation: a.preview.previewToken })
    expect(await value(t, actor)).toBe(30)

    // Seçenek kapalı: dosyadaki 9 kullanılmıyor, stok 5 → 8: 8 × 6.
    const b = await upload(actor, [header, 'DG-1;Değerli;9;Merkez;8'])
    await run(actor, b.runId)
    expect(await value(t, actor)).toBe(48)

    // Stok sütunsuz, fiyat güncellemesi: stok aynı, alış 6 → 2,5: 8 × 2,5.
    const c = await upload(actor, ['Malzeme Kodu;Alış Fiyatı', 'DG-1;2,5'], PURCHASE_ONLY)
    await run(actor, c.runId, { ...PURCHASE_ONLY, priceConfirmation: c.preview.previewToken })
    expect(await value(t, actor)).toBe(20)
    expect(await checkStockInvariant(t.tenantId, opts)).toEqual([])
  })
})

describe('ortak depo kuralı (Y1, Y2)', () => {
  it('deposuz işletmede Ambar yoksa hedef toplam stok; tek depolu işletmede o depo', async () => {
    const plain = await freshTenant()
    const p = await createProduct(plain.actor, { sku: 'DZ-1', name: 'Deposuz' }, opts)
    await seedStock(plain.actor, p.productId, 10)
    const a = await upload(plain.actor, ['Malzeme Kodu;Envanter Miktarı', 'DZ-1;4'])
    expect(a.preview.changes).toEqual([expect.objectContaining({ depot: '', oldQty: 10, newQty: 4 })])
    await run(plain.actor, a.runId)
    expect(await qtyIn(plain.t, 'DZ-1', null)).toBe(4)

    const single = await freshTenant(['Tek'])
    const s = await createProduct(single.actor, { sku: 'TD-1', name: 'Tek Depolu' }, opts)
    await seedStock(single.actor, s.productId, 3, single.depots.Tek)
    const b = await upload(single.actor, ['Malzeme Kodu;Envanter Miktarı;Ambar', 'TD-1;7;'])
    expect(b.preview.depots).toEqual([{ name: 'Tek', isNew: false }])
    await run(single.actor, b.runId)
    expect(await qtyIn(single.t, 'TD-1', single.depots.Tek!)).toBe(7)
  })

  it('çok depolu işletmede boş Ambar stoğu değiştirmiyor, önizleme listeliyor; ürün bilgisi yine güncelleniyor', async () => {
    const { t, actor, depots } = await freshTenant(['D1', 'D2'])
    const p = await createProduct(actor, { sku: 'CD-1', name: 'Eski' }, opts)
    await seedStock(actor, p.productId, 5, depots.D1)
    const { runId, preview } = await upload(actor, ['Malzeme Kodu;Malzeme Adı;Ambar;Envanter Miktarı', 'CD-1;Yeni;;9'])
    expect(preview.counts).toMatchObject({ noDepot: 1, productUpdates: 1 })
    expect(preview.noDepot).toEqual([expect.objectContaining({ sku: 'CD-1', message: expect.stringContaining('Depo belirlenemedi') })])
    await run(actor, runId)

    expect(await qtyIn(t, 'CD-1', depots.D1!)).toBe(5)
    expect(await movementsOf(runId)).toBe(0)
    expect(await product(t, 'CD-1')).toMatchObject({ name: 'Yeni' })
    const report = await inventoryRunReport(actor, runId, opts)
    expect(report).toEqual([expect.objectContaining({ sku: 'CD-1', message: expect.stringContaining('Depo belirlenemedi') })])
  })

  it('deposuz işletmede dosya iki depo açıyorsa boş Ambar satırı belirsiz; tek depo açıyorsa o depoya', async () => {
    const one = await freshTenant()
    const a = await upload(one.actor, [
      'Malzeme Kodu;Malzeme Adı;Birim;Ambar;Envanter Miktarı',
      'YD-1;Bir;AD;Ana;2',
      'YD-2;İki;AD;;3',
    ])
    expect(a.preview.counts.noDepot).toBe(0)
    await run(one.actor, a.runId)
    const [ana] = await admin.client<{ id: string }[]>`SELECT id FROM depots WHERE tenant_id = ${one.t.tenantId}`
    expect(await qtyIn(one.t, 'YD-2', ana!.id)).toBe(3)

    const two = await freshTenant()
    const b = await upload(two.actor, [
      'Malzeme Kodu;Malzeme Adı;Birim;Ambar;Envanter Miktarı',
      'YD-1;Bir;AD;Ana;2',
      'YD-2;İki;AD;Yan;2',
      'YD-3;Üç;AD;;3',
    ])
    expect(b.preview.counts.noDepot).toBe(1)
    await run(two.actor, b.runId)
    expect(await qtyIn(two.t, 'YD-3', null)).toBe(0)
    expect(await checkStockInvariant(two.t.tenantId, opts)).toEqual([])
  })
})

describe('kısıtlar ve tutarlılık', () => {
  it('depoya atanmamış stoklu ürün: ürün bilgisi güncelleniyor, stok satırı yazılmıyor ve bildiriliyor', async () => {
    const { t, actor } = await freshTenant()
    const p = await createProduct(actor, { sku: 'AT-1', name: 'Eski' }, opts)
    await seedOpeningStock(admin.db, t, p.productId, '10.000')
    await admin.client`INSERT INTO depots (tenant_id, name) VALUES (${t.tenantId}, 'Sonra')`
    const { runId, preview } = await upload(actor, ['Malzeme Kodu;Malzeme Adı;Ambar;Envanter Miktarı', 'AT-1;Yeni;Sonra;4'])
    expect(preview.counts).toMatchObject({ unassigned: 1, update: 1 })
    expect(preview.unassigned).toHaveLength(1)
    const progress = await run(actor, runId)

    expect(progress.rows.updated).toBe(1)
    expect(await product(t, 'AT-1')).toMatchObject({ name: 'Yeni' })
    expect(await qtyIn(t, 'AT-1', null)).toBe(10)
    expect(await movementsOf(runId)).toBe(0)
  })

  it('önizlemeden sonra ürün değiştiyse satır Çakışma; ne ürün bilgisi ne stok yazılıyor (Karar 2)', async () => {
    const { t, actor, depots } = await freshTenant(['Merkez'])
    const p = await createProduct(actor, { sku: 'CK-1', name: 'Eski' }, opts)
    await seedStock(actor, p.productId, 2, depots.Merkez)
    const { runId } = await upload(actor, ['Malzeme Kodu;Malzeme Adı;Ambar;Envanter Miktarı', 'CK-1;Dosyadaki;Merkez;9'])
    await patchProduct(actor, p.productId, { brand: 'Formdan' }, opts)
    const progress = await run(actor, runId)

    expect(progress.rows.conflict).toBe(1)
    expect(await product(t, 'CK-1')).toMatchObject({ name: 'Eski', brand: 'Formdan' })
    expect(await qtyIn(t, 'CK-1', depots.Merkez!)).toBe(2)
  })

  it('claim sonrası kayıt CANCELLED: ürün bilgisi de stok da yazılmıyor, satır işlenmedi (T254)', async () => {
    const { t, actor, depots } = await freshTenant(['Merkez'])
    const p = await createProduct(actor, { sku: 'KC-1', name: 'Eski' }, opts)
    await seedStock(actor, p.productId, 2, depots.Merkez)
    const { runId } = await upload(actor, ['Malzeme Kodu;Malzeme Adı;Ambar;Envanter Miktarı', 'KC-1;Yeni;Merkez;9'])
    await beginInventoryRun(actor, runId, {}, opts)
    // Claim transaction'ı satırı alırken kaydı iptal eden geçici tetikleyici.
    const fn = `pr26d2c_${randomUUID().replaceAll('-', '')}`
    await admin.client.unsafe(`
      CREATE FUNCTION ${fn}() RETURNS trigger LANGUAGE plpgsql AS $$
      BEGIN
        UPDATE import_runs SET status = 'CANCELLED', finished_at = now(), lease_until = NULL, lease_token = NULL,
               cancel_requested_at = now()
         WHERE id = NEW.run_id;
        RETURN NEW;
      END $$;
      CREATE TRIGGER ${fn} AFTER UPDATE ON import_run_rows FOR EACH ROW
        WHEN (NEW.status = 'IN_PROGRESS' AND NEW.run_id = '${runId}') EXECUTE FUNCTION ${fn}();
    `)
    try {
      const progress = await processInventoryChunk(actor, runId, opts)
      expect(progress).toMatchObject({ status: 'CANCELLED', rows: { pending: 1 } })
    } finally {
      await admin.client.unsafe(`DROP TRIGGER ${fn} ON import_run_rows; DROP FUNCTION ${fn}();`)
    }
    expect(await product(t, 'KC-1')).toMatchObject({ name: 'Eski' })
    expect(await qtyIn(t, 'KC-1', depots.Merkez!)).toBe(2)
  })

  it('ürün yazıldıktan sonra kayıt kapandı: ürün yeni, stok yazılmadı; sonuç ve rapor bunu söylüyor', async () => {
    const { t, actor, depots } = await freshTenant(['Merkez'])
    const p = await createProduct(actor, { sku: 'KS-1', name: 'Eski' }, opts)
    await seedStock(actor, p.productId, 2, depots.Merkez)
    const { runId } = await upload(actor, ['Malzeme Kodu;Malzeme Adı;Ambar;Envanter Miktarı', 'KS-1;Yeni;Merkez;9'])
    await beginInventoryRun(actor, runId, {}, opts)
    const fn = `pr26d2_${randomUUID().replaceAll('-', '')}`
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
    try {
      await processInventoryChunk(actor, runId, opts)
    } finally {
      await admin.client.unsafe(`DROP TRIGGER ${fn} ON products; DROP FUNCTION ${fn}();`)
    }

    const progress = await getInventoryRunProgress(actor, runId, opts)
    expect(progress).toMatchObject({ status: 'CANCELLED', rows: { failed: 1, pending: 0 } })
    expect(await product(t, 'KS-1')).toMatchObject({ name: 'Yeni' })
    expect(await qtyIn(t, 'KS-1', depots.Merkez!)).toBe(2)
    const [line] = await inventoryRunReport(actor, runId, opts)
    expect(line!.message).toContain('Ürün bilgisi güncellendi; aktarım durdurulduğu için stoğu yazılmadı')
  })

  it('kesinti: ürün adımlı satırda sürüm aynıysa yeniden deneniyor ve bir kez yazılıyor; değiştiyse Belirsiz', async () => {
    const { t, actor, depots } = await freshTenant(['Merkez'])
    const a = await createProduct(actor, { sku: 'KE-1', name: 'Eski A' }, opts)
    const b = await createProduct(actor, { sku: 'KE-2', name: 'Eski B' }, opts)
    await seedStock(actor, a.productId, 1, depots.Merkez)
    await seedStock(actor, b.productId, 1, depots.Merkez)
    const { runId } = await upload(actor, [
      'Malzeme Kodu;Malzeme Adı;Ambar;Envanter Miktarı',
      'KE-1;Yeni A;Merkez;3',
      'KE-2;Yeni B;Merkez;4',
    ])
    await beginInventoryRun(actor, runId, {}, opts)
    // İki satır da alınmış ama sonucu yazılamamış; KE-2'nin ürünü arada başkasınca değişti.
    await admin.client`
      UPDATE import_run_rows SET status = 'IN_PROGRESS', claimed_at = now() - interval '10 minutes', claim_token = ${randomUUID()}
       WHERE run_id = ${runId}`
    await patchProduct(actor, b.productId, { brand: 'Başkası' }, opts)
    const progress = await drain(actor, runId)

    expect(progress.rows).toMatchObject({ updated: 1, uncertain: 1 })
    expect(await qtyIn(t, 'KE-1', depots.Merkez!)).toBe(3)
    expect(await product(t, 'KE-1')).toMatchObject({ name: 'Yeni A' })
    expect(await qtyIn(t, 'KE-2', depots.Merkez!)).toBe(1)
    expect(await movementsOf(runId)).toBe(1)
  })

  it('eski sürümün önizlenmiş kaydı (kimlik yok, seçenek kapalı) yeni sürümde başlıyor', async () => {
    const { t, actor, depots } = await freshTenant(['Merkez'])
    const p = await createProduct(actor, { sku: 'ES-1', name: 'Eski Kayıt' }, opts)
    await seedStock(actor, p.productId, 1, depots.Merkez)
    const { runId } = await upload(actor, ['Malzeme Kodu;Ambar;Envanter Miktarı', 'ES-1;Merkez;6'])
    await admin.client`UPDATE import_runs SET preview_token = NULL WHERE id = ${runId}`
    await run(actor, runId)
    expect(await qtyIn(t, 'ES-1', depots.Merkez!)).toBe(6)
  })
})

describe('yeni depo onayı (B4, KK2): Envanteri Güncelle', () => {
  const HEADER_B4 = 'Malzeme Kodu;Malzeme Adı;Ambar;Envanter Miktarı;Birim;Alış Fiyatı'
  const depotNames = async (t: TestTenant) =>
    (await admin.client<{ name: string }[]>`SELECT name FROM depots WHERE tenant_id = ${t.tenantId} ORDER BY name`).map(
      (d) => d.name,
    )
  const depotId = async (t: TestTenant, name: string) =>
    (await admin.client<{ id: string }[]>`SELECT id FROM depots WHERE tenant_id = ${t.tenantId} AND name = ${name}`)[0]!.id
  const skipped = (name: string) => ({
    column: 'Ambar (Depo)',
    message: `"${name}" deposu sistemde yok ve yeni depo oluşturulması onaylanmadı; satır işlenmedi.`,
  })

  it('onay yoksa yeni depo açılmıyor; atlanan satırın adı ve fiyatı aynı ürünün geçerli satırına karışmıyor; diğer satırlar işleniyor', async () => {
    const { t, actor, depots } = await freshTenant(['Merkez'])
    const p = await createProduct(actor, { sku: 'B4E-P', name: 'Eski Ad', purchasePrice: 4 }, opts)
    await seedStock(actor, p.productId, 2, depots.Merkez)

    const { runId, preview } = await upload(
      actor,
      [
        HEADER_B4,
        // Yeni ürün M'nin İLK satırı atlanıyor: ürünü ikinci (geçerli) satır açmalı.
        'B4E-M;Yeni M;Ek Depo;2;AD;',
        'B4E-M;Yeni M;Merkez;1;AD;',
        // Atlanan satırın adı ve fiyatı birleştirilseydi geçerli satırla çelişir ya da ona yazılırdı.
        'B4E-P;Başka Ad;Ek Depo;3;AD;9',
        'B4E-P;Dosya Adı;Merkez;7;AD;',
        'B4E-N;Yeni N;Ankara Depo;4;AD;',
      ],
      PURCHASE_ONLY,
      false,
    )
    expect(preview.newDepots).toEqual({ names: ['Ek Depo', 'Ankara Depo'], opens: [], skippedRows: 3, confirmed: false })
    expect(preview.counts).toMatchObject({ create: 1, newProducts: 1, update: 1, error: 3 })
    expect(preview.depots).toEqual([{ name: 'Merkez', isNew: false }])
    expect(preview.errors.map((e) => [e.rowNumber, e.issues])).toEqual([
      [2, [skipped('Ek Depo')]],
      [4, [skipped('Ek Depo')]],
      [6, [skipped('Ankara Depo')]],
    ])
    expect(preview.priceChanges.purchase.changed).toBe(0)

    const progress = await run(actor, runId, { ...PURCHASE_ONLY, priceConfirmation: preview.previewToken })
    expect(progress).toMatchObject({ status: 'DONE', rows: { created: 1, updated: 1, invalid: 3 } })
    expect(await depotNames(t)).toEqual(['Merkez'])
    expect(await product(t, 'B4E-M')).toMatchObject({ name: 'Yeni M' })
    expect(await qtyIn(t, 'B4E-M', depots.Merkez!)).toBe(1)
    expect(await product(t, 'B4E-P')).toMatchObject({ name: 'Dosya Adı' })
    expect(Number((await product(t, 'B4E-P'))!.purchase_price)).toBe(4)
    expect(await qtyIn(t, 'B4E-P', depots.Merkez!)).toBe(7)
    expect(await product(t, 'B4E-N')).toBeUndefined()
    const report = await inventoryRunReport(actor, runId, opts)
    expect(report.filter((r) => r.message.includes('onaylanmadı')).map((r) => r.rowNumber)).toEqual([2, 4, 6])
    expect(await checkStockInvariant(t.tenantId, opts)).toEqual([])
  })

  it('onay verilince yeni depolar açılıyor; aynı ürün iki depoda doğru miktarla', async () => {
    const { t, actor, depots } = await freshTenant(['Merkez'])
    const { runId, preview } = await upload(actor, [
      HEADER_B4,
      'B4O-M;Yeni M;Ek Depo;2;AD;',
      'B4O-M;Yeni M;Merkez;1;AD;',
      'B4O-N;Yeni N;Ankara Depo;4;AD;',
    ])
    expect(preview.newDepots).toEqual({
      names: ['Ek Depo', 'Ankara Depo'],
      opens: ['Ek Depo', 'Ankara Depo'],
      skippedRows: 0,
      confirmed: true,
    })

    expect(await run(actor, runId)).toMatchObject({ status: 'DONE', rows: { created: 3 } })
    expect(await depotNames(t)).toEqual(['Ankara Depo', 'Ek Depo', 'Merkez'])
    expect(await qtyIn(t, 'B4O-M', await depotId(t, 'Ek Depo'))).toBe(2)
    expect(await qtyIn(t, 'B4O-M', depots.Merkez!)).toBe(1)
    expect(await qtyIn(t, 'B4O-N', await depotId(t, 'Ankara Depo'))).toBe(4)
  })

  it('yeni depo yoksa bölüm yok ve onay istenmiyor (mevcut davranış)', async () => {
    const { t, actor, depots } = await freshTenant(['Merkez'])
    const { runId, preview } = await upload(actor, [HEADER_B4, 'B4Y-1;Var Olan Depo;Merkez;3;AD;'], NONE, false)
    expect(preview.newDepots).toBeNull()
    expect(await run(actor, runId)).toMatchObject({ status: 'DONE', rows: { created: 1 } })
    expect(await qtyIn(t, 'B4Y-1', depots.Merkez!)).toBe(3)
  })

  it('doğrudan istekle onay atlanamıyor; reddedilen onaydan sonra işleyici depo açmıyor', async () => {
    const { t, actor } = await freshTenant(['Merkez'])
    const { runId, preview } = await upload(actor, [HEADER_B4, 'B4D-1;Doğrudan;Ek Depo;2;AD;'])
    for (const body of [
      {},
      { createNewDepots: true },
      { createNewDepots: true, depotConfirmation: randomUUID() },
      { depotConfirmation: preview.previewToken },
    ]) {
      expect(await code(beginInventoryRun(actor, runId, body, opts))).toBe('IMPORT_DEPOT_UNCONFIRMED')
    }
    expect(await code(processInventoryChunk(actor, runId, opts))).toBe('IMPORT_RUN_STATE')
    expect(await depotNames(t)).toEqual(['Merkez'])
    expect(await product(t, 'B4D-1')).toBeUndefined()
  })

  it('KK2 sınırı: onaysız yeni depoya atıf yapan boş ve sıfır miktarlı satırlar da tamamen atlanıyor; ürün ve fiyat değişmiyor', async () => {
    const { t, actor } = await freshTenant(['Merkez'])
    await createProduct(actor, { sku: 'B4B-P', name: 'Eski Ad', purchasePrice: 4 }, opts)
    const { runId, preview } = await upload(
      actor,
      [
        HEADER_B4,
        // Miktar boş: stok yazmıyor ama adı ve fiyatı değiştirirdi.
        'B4B-P;Yeni Ad;Ek Depo;;AD;9',
        'B4B-Z;Sıfır Miktarlı;Ek Depo;0;AD;',
        'B4B-M;Merkezde;Merkez;2;AD;',
      ],
      PURCHASE_ONLY,
      false,
    )
    expect(preview.newDepots).toEqual({ names: ['Ek Depo'], opens: [], skippedRows: 2, confirmed: false })
    expect(preview.errors.map((e) => [e.rowNumber, e.issues])).toEqual([
      [2, [skipped('Ek Depo')]],
      [3, [skipped('Ek Depo')]],
    ])
    expect(preview.counts).toMatchObject({ create: 1, productUpdates: 0, error: 2 })
    expect(preview.priceChanges.purchase.changed).toBe(0)
    const progress = await run(actor, runId, { ...PURCHASE_ONLY, priceConfirmation: preview.previewToken })
    expect(progress).toMatchObject({ status: 'DONE', rows: { created: 1, invalid: 2 } })
    expect(await depotNames(t)).toEqual(['Merkez'])
    expect(await product(t, 'B4B-P')).toMatchObject({ name: 'Eski Ad', purchase_price: '4.00' })
    expect(await product(t, 'B4B-Z')).toBeUndefined()
  })

  it('KK2 sınırı: onayla boş miktarlı satır işleniyor ama depo açmıyor (yazılacak stok yok)', async () => {
    const { t, actor } = await freshTenant(['Merkez'])
    await createProduct(actor, { sku: 'B4C-P', name: 'Eski Ad', purchasePrice: 4 }, opts)
    const { runId, preview } = await upload(actor, [HEADER_B4, 'B4C-P;Yeni Ad;Başka Depo;;AD;9'], PURCHASE_ONLY)
    expect(preview.errors).toEqual([])
    // Plan onaydan sonra da dönüyor (ekran onayı buradan okuyor; dönmeseydi fiyat
    // seçeneği değişince onay düşerdi); depo onayın konusu ama açılmıyor.
    expect(preview.newDepots).toEqual({ names: ['Başka Depo'], opens: [], skippedRows: 0, confirmed: true })
    const progress = await run(actor, runId, { ...PURCHASE_ONLY, priceConfirmation: preview.previewToken })
    expect(progress).toMatchObject({ status: 'DONE', rows: { updated: 1, invalid: 0 } })
    expect(await depotNames(t)).toEqual(['Merkez'])
    expect(await product(t, 'B4C-P')).toMatchObject({ name: 'Yeni Ad', purchase_price: '9.00' })
  })

  it('yetkili çalışan da yeni depoyu yalnız onayla açıyor; çalışan envanter başlatamıyor', async () => {
    const { t } = await freshTenant(['Merkez'])
    await admin.client`UPDATE users SET authorized_staff = true WHERE id = ${t.staffUserId}`
    const staff: Actor = { tenantId: t.tenantId, userId: t.staffUserId, role: 'STAFF', authorizedStaff: true }

    const off = await upload(staff, [HEADER_B4, 'B4S-1;Yetkili;Ek Depo;2;AD;'], NONE, false)
    expect(await run(staff, off.runId)).toMatchObject({ status: 'DONE', rows: { invalid: 1 } })
    expect(await depotNames(t)).toEqual(['Merkez'])

    const on = await upload(staff, [HEADER_B4, 'B4S-1;Yetkili;Ek Depo;5;AD;'])
    expect(await run(staff, on.runId)).toMatchObject({ status: 'DONE', rows: { created: 1 } })
    expect(await depotNames(t)).toEqual(['Ek Depo', 'Merkez'])

    const plainStaff: Actor = { tenantId: t.tenantId, userId: t.staffUserId, role: 'STAFF' }
    expect(
      await code(
        startInventoryRun(plainStaff, { fileName: 'a.csv', fileBytes: 1, totalRows: 1, columns: ['sku', 'qty'], unreadColumns: [] }, opts),
      ),
    ).toBe('FORBIDDEN')
  })
})
