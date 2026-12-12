import { randomUUID } from 'node:crypto'
import { pgErrorCode, productChanges, withTenant } from '@stok/db'
import { TEST_PASSWORD, type TestTenant, seedTestTenant, testAdminDb, testAppDb } from '@stok/db/testing'
import { AppError, PRODUCT_CHANGE_FIELD_VALUES } from '@stok/shared'
import { sql } from 'drizzle-orm'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import type { Actor } from './authz'
import { commitImport, parseProductFile, previewImport } from './import'
import {
  appendInventoryRows,
  beginInventoryRun,
  finalizeInventoryPreview,
  processInventoryChunk,
  startInventoryRun,
} from './import-runs'
import { parseInventoryFile } from './inventory-file'
import {
  PRODUCT_FIELD_HISTORY,
  type ProductChangeGroup,
  addBarcode,
  archiveBarcode,
  archiveProduct,
  createProduct,
  listProductChanges,
  listProductPriceChanges,
  restoreProduct,
  setProductThreshold,
  updateProduct,
} from './products'
import { resetTenantData } from './tenant-reset'
import { TEST_DB_NAME } from './test/db-name'
import { runImport } from './test/import-run'

/**
 * T245 (DAT-35) — ÜRÜN DEĞİŞİKLİK GEÇMİŞİ ÇEKİRDEĞİ.
 *
 * Gerçek PostgreSQL, `stok_app` rolüyle: append-only yetkisi, RLS, birleşik
 * yabancı anahtarlar ve biçim CHECK'leri veritabanında; sahte bir DB bunları
 * sınayamazdı. Sınanan: her izlenen alan, değişmeyen alanın satır üretmemesi,
 * işlem gruplaması, fiyatın ayrı kalması, olaylar (oluşturma, barkod), kaynak,
 * transaction bütünlüğü, eşzamanlılık, "son 50 işlem", yetki ve kiracı.
 */

const app = testAppDb(TEST_DB_NAME, 6)
const admin = testAdminDb(TEST_DB_NAME)
const opts = { db: app.db }

let tenant: TestTenant
let other: TestTenant
let boss: Actor
let staff: Actor
let otherBoss: Actor

beforeAll(async () => {
  tenant = await seedTestTenant(admin.db, 'product-changes', [
    // Migration'dan önce var olan ürün: geçmişi UYDURULMAMALI.
    { sku: 'PC-ESKI', name: 'Eski Ürün' },
  ])
  other = await seedTestTenant(admin.db, 'product-changes-other', [{ sku: 'PC-YABANCI', name: 'Yabancı Ürün' }])
  boss = { tenantId: tenant.tenantId, userId: tenant.adminUserId, role: 'ADMIN' }
  staff = { tenantId: tenant.tenantId, userId: tenant.staffUserId, role: 'STAFF' }
  otherBoss = { tenantId: other.tenantId, userId: other.adminUserId, role: 'ADMIN' }
})

afterAll(async () => {
  await app.client.end()
  await admin.client.end()
})

let counter = 0
const uniq = (prefix: string) => `${prefix}-${++counter}-${randomUUID().slice(0, 6)}`
const draft = (overrides: Record<string, unknown> = {}) => ({ sku: uniq('PC'), name: `Ürün ${counter}`, ...overrides })

/** İşlemler, en eski önce. */
async function history(productId: string, actor: Actor = boss): Promise<ProductChangeGroup[]> {
  return (await listProductChanges(actor, productId, opts)).reverse()
}

/** Bir işlemin satırları: `[alan, eski, yeni]`. */
const items = (g: ProductChangeGroup | undefined) => (g?.items ?? []).map((i) => [i.field, i.oldValue, i.newValue])

/** Kiracının bütün geçmiş satırı sayısı, sahip rolüyle (RLS'siz). */
async function totalRows(tenantId: string): Promise<number> {
  const [row] = await admin.db.execute<{ n: number }>(
    sql`SELECT count(*)::int AS n FROM product_changes WHERE tenant_id = ${tenantId}`,
  )
  return row?.n ?? 0
}

/** Konum açar; `label` geçmişe yazılan yazım (ürün formundaki "kod — ad"). */
async function addLocation(name: string): Promise<{ id: string; label: string }> {
  const code = uniq('R')
  const [row] = await admin.client<{ id: string }[]>`
    INSERT INTO locations (tenant_id, code, name) VALUES (${tenant.tenantId}, ${code}, ${name}) RETURNING id`
  return { id: row!.id, label: `${code} — ${name}` }
}

const code = (p: Promise<unknown>) =>
  p.then(
    () => 'OK',
    (e: unknown) => (e instanceof AppError ? e.code : `pg:${pgErrorCode(e) ?? String(e)}`),
  )

const csv = (lines: string[]) => Buffer.from(lines.join('\n'), 'utf8')

describe('ürün oluşturma olayı (T245 Dilim 3)', () => {
  it('tek "oluşturuldu" olayı; alan başına başlangıç satırı yok', async () => {
    const product = await createProduct(
      boss,
      draft({ category: 'Kırtasiye', brand: 'A', minStock: 5, purchasePrice: 10, imageUrl: 'https://ornek.test/a.png' }),
      opts,
    )
    const groups = await history(product.productId)
    expect(groups).toHaveLength(1)
    expect(items(groups[0])).toEqual([['CREATED', null, null]])
    expect(groups[0]).toMatchObject({ source: 'FORM', changedBy: { id: tenant.adminUserId } })
  })

  it('ürünle gelen barkodlar aynı işlemde, türüyle', async () => {
    const unit = uniq('bc')
    const box = uniq('bc')
    const product = await createProduct(
      boss,
      draft({ barcodes: [{ barcode: unit }, { barcode: box, kind: 'CASE', qtyMultiplier: 12 }] }),
      opts,
    )
    const groups = await history(product.productId)
    expect(groups).toHaveLength(1)
    expect(groups[0]!.items.map((i) => [i.field, i.newValue, i.barcodeKind]).sort()).toEqual(
      [
        ['CREATED', null, null],
        ['BARCODE_ADDED', unit, 'UNIT'],
        ['BARCODE_ADDED', box, 'CASE'],
      ].sort(),
    )
    // Olay önce, barkodlar sonra: alan sırası sabit listeden.
    expect(groups[0]!.items[0]!.field).toBe('CREATED')
  })

  it('migration öncesi ürün için geçmiş uydurulmuyor', async () => {
    expect(await history(tenant.products['PC-ESKI']!.id)).toEqual([])
  })

  it('barkod çakışmasıyla düşen oluşturma geçmiş satırı bırakmıyor', async () => {
    const taken = uniq('bc')
    await createProduct(boss, draft({ barcodes: [{ barcode: taken }] }), opts)
    const before = await totalRows(tenant.tenantId)
    expect(await code(createProduct(boss, draft({ barcodes: [{ barcode: taken }] }), opts))).toBe('BARCODE_EXISTS')
    expect(await totalRows(tenant.tenantId)).toBe(before)
  })
})

describe('alan değişiklikleri (T245 Dilim 1)', () => {
  it('izlenen her alan eski ve yeni değeriyle kaydediliyor', async () => {
    const product = await createProduct(
      boss,
      draft({ unit: 'KG', category: 'Eski Kat', brand: 'Eski Marka', minStock: 5 }),
      opts,
    )
    const id = product.productId
    const yeniKod = uniq('PC-YENI')
    const konum = await addLocation('Arka Raf')

    const steps: Array<[Record<string, unknown>, unknown[]]> = [
      [{ sku: yeniKod }, ['SKU', product.sku, yeniKod]],
      [{ name: 'Yeni Ad' }, ['NAME', product.name, 'Yeni Ad']],
      [{ unit: 'LITRE' }, ['UNIT', 'KG', 'LITRE']],
      [{ category: 'Yeni Kat' }, ['CATEGORY', 'Eski Kat', 'Yeni Kat']],
      [{ brand: null }, ['BRAND', 'Eski Marka', null]],
      [{ minStock: 7.5 }, ['MIN_STOCK', '5.000', '7.500']],
      [{ locationId: konum.id }, ['LOCATION', null, konum.label]],
      [{ imageUrl: 'https://ornek.test/g.png' }, ['IMAGE', null, 'ADDED']],
    ]
    for (const [patch] of steps) await updateProduct(boss, id, { imageUrl: undefined, ...patch }, opts)

    const groups = (await history(id)).slice(1)
    expect(groups.map((g) => items(g))).toEqual(steps.map(([, row]) => [row]))

    // Şemadaki her alan için karar verilmiş ve fiyat dışındakilerin hepsi sınandı.
    const tracked = Object.values(PRODUCT_FIELD_HISTORY).filter((f) => f !== null)
    expect(new Set(groups.flatMap((g) => g.items.map((i) => i.field)))).toEqual(new Set(tracked))
    expect(tracked.every((f) => PRODUCT_CHANGE_FIELD_VALUES.includes(f))).toBe(true)
  })

  it('değişmeyen alanlar satır üretmiyor: form bütün alanları aynı değerle gönderiyor', async () => {
    const konum = (await addLocation('Ön Raf')).id
    const values = {
      sku: uniq('PC'),
      name: 'Aynı Kalan',
      unit: 'ADET',
      category: 'Kat',
      brand: 'Marka',
      imageUrl: 'https://ornek.test/ayni.png',
      minStock: 3,
      locationId: konum,
      purchasePrice: 4,
      salePrice: 6,
    }
    const product = await createProduct(boss, values, opts)
    const before = await totalRows(tenant.tenantId)
    await updateProduct(boss, product.productId, values, opts)
    await updateProduct(boss, product.productId, { minStock: 3.0 }, opts)
    expect(await totalRows(tenant.tenantId)).toBe(before)
  })

  it('birlikte değişen alanlar tek işlemde; sonraki değişiklik ayrı işlem', async () => {
    const product = await createProduct(boss, draft({ category: 'A', brand: 'B', minStock: 0 }), opts)
    await updateProduct(
      boss,
      product.productId,
      { name: 'Toplu', category: 'A2', brand: 'B', minStock: 9, imageUrl: undefined },
      opts,
    )
    await updateProduct(boss, product.productId, { brand: 'B2', imageUrl: undefined }, opts)

    const groups = (await history(product.productId)).slice(1)
    expect(groups.map((g) => items(g))).toEqual([
      [
        ['NAME', product.name, 'Toplu'],
        ['CATEGORY', 'A', 'A2'],
        ['MIN_STOCK', '0.000', '9.000'],
      ],
      [['BRAND', 'B', 'B2']],
    ])
    expect(groups[0]!.changeId).not.toBe(groups[1]!.changeId)
  })

  it('aynı adlı iki ayrı konum arasındaki geçiş kaydediliyor; konumu kaldırmak da', async () => {
    const a = await addLocation('Depo Rafı')
    const b = await addLocation('Depo Rafı')
    const product = await createProduct(boss, draft({ locationId: a.id }), opts)
    await updateProduct(boss, product.productId, { locationId: b.id, imageUrl: undefined }, opts)
    await updateProduct(boss, product.productId, { locationId: null, imageUrl: undefined }, opts)

    expect((await history(product.productId)).slice(1).map((g) => items(g))).toEqual([
      [['LOCATION', a.label, b.label]],
      [['LOCATION', b.label, null]],
    ])
    const refs = await admin.client<{ old_ref: string | null; new_ref: string | null }[]>`
      SELECT old_ref, new_ref FROM product_changes
       WHERE product_id = ${product.productId} AND field = 'LOCATION' ORDER BY changed_at`
    expect(refs.map((r) => [r.old_ref, r.new_ref])).toEqual([
      [a.id, b.id],
      [b.id, null],
    ])
  })

  it('konum sonradan yeniden adlandırılsa da geçmiş o günkü adı gösteriyor', async () => {
    const raf = await addLocation('Eski Raf Adı')
    const product = await createProduct(boss, draft(), opts)
    await updateProduct(boss, product.productId, { locationId: raf.id, imageUrl: undefined }, opts)
    await admin.client`UPDATE locations SET name = 'Yeni Raf Adı' WHERE id = ${raf.id}`
    expect(items((await history(product.productId)).at(-1))).toEqual([['LOCATION', null, raf.label]])
  })

  it('görsel: ekleme, değiştirme ve kaldırma ayrılıyor; adres hiçbir sütuna yazılmıyor', async () => {
    const product = await createProduct(boss, draft(), opts)
    await updateProduct(boss, product.productId, { imageUrl: 'https://gizli.test/bir.png' }, opts)
    await updateProduct(boss, product.productId, { imageUrl: 'https://gizli.test/iki.png' }, opts)
    await updateProduct(boss, product.productId, { imageUrl: null }, opts)

    expect((await history(product.productId)).slice(1).map((g) => items(g))).toEqual([
      [['IMAGE', null, 'ADDED']],
      [['IMAGE', null, 'CHANGED']],
      [['IMAGE', null, 'REMOVED']],
    ])
    const [leak] = await admin.db.execute<{ n: number }>(sql`
      SELECT count(*)::int AS n FROM product_changes c
       WHERE c.product_id = ${product.productId} AND to_jsonb(c)::text LIKE '%gizli.test%'`)
    expect(leak!.n).toBe(0)
  })

  it('arşivleme ve arşivden çıkarma kaydediliyor; yeniden arşivleme kaydedilmiyor', async () => {
    const product = await createProduct(boss, draft(), opts)
    await archiveProduct(boss, product.productId, opts)
    await archiveProduct(boss, product.productId, opts)
    await restoreProduct(boss, product.productId, opts)
    await restoreProduct(boss, product.productId, opts)

    expect((await history(product.productId)).slice(1).map((g) => items(g))).toEqual([
      [['ARCHIVED', 'ACTIVE', 'ARCHIVED']],
      [['ARCHIVED', 'ARCHIVED', 'ACTIVE']],
    ])
  })
})

describe('kritik eşik (T244 açığı)', () => {
  it('çalışanın eşik değişikliği kullanıcısıyla kaydediliyor; aynı değer kaydedilmiyor', async () => {
    const product = await createProduct(boss, draft({ minStock: 10 }), opts)
    await setProductThreshold(staff, product.productId, { minStock: 0 }, opts)
    await setProductThreshold(staff, product.productId, { minStock: 0 }, opts)

    const groups = (await history(product.productId)).slice(1)
    expect(groups.map((g) => items(g))).toEqual([[['MIN_STOCK', '10.000', '0.000']]])
    expect(groups[0]).toMatchObject({ source: 'FORM', changedBy: { id: tenant.staffUserId } })
  })

  it('olmayan ürün: hata, kayıt yok', async () => {
    const before = await totalRows(tenant.tenantId)
    expect(await code(setProductThreshold(staff, randomUUID(), { minStock: 1 }, opts))).toBe('NOT_FOUND')
    expect(await code(archiveProduct(boss, randomUUID(), opts))).toBe('NOT_FOUND')
    expect(await totalRows(tenant.tenantId)).toBe(before)
  })
})

describe('fiyat ayrı kalıyor (DAT-35, INV-10)', () => {
  it('fiyat değişikliği yalnız fiyat geçmişine yazılıyor', async () => {
    const product = await createProduct(boss, draft({ purchasePrice: 5, salePrice: 8 }), opts)
    await updateProduct(boss, product.productId, { purchasePrice: 6, salePrice: 9, imageUrl: undefined }, opts)

    expect(await history(product.productId)).toHaveLength(1)
    expect(await listProductPriceChanges(boss, product.productId, opts)).toHaveLength(4)
  })

  it('fiyatla birlikte değişen ad: ad burada, fiyat orada', async () => {
    const product = await createProduct(boss, draft({ salePrice: 8 }), opts)
    await updateProduct(boss, product.productId, { name: 'Zamlı', salePrice: 9, imageUrl: undefined }, opts)
    expect(items((await history(product.productId)).at(-1))).toEqual([['NAME', product.name, 'Zamlı']])
  })

  it('fiyat alanı, bilinmeyen alan ve bilinmeyen kaynak veritabanında reddediliyor', async () => {
    const productId = tenant.products['PC-ESKI']!.id
    const base = {
      tenantId: tenant.tenantId,
      productId,
      changeId: randomUUID(),
      field: 'NAME',
      oldValue: 'a',
      newValue: 'b',
      source: 'FORM',
      changedBy: tenant.adminUserId,
    }
    const bad: Array<Record<string, unknown>> = [
      { field: 'PURCHASE' },
      { field: 'SALE' },
      { field: 'PRICE' },
      { source: 'API' },
      // Değişmeyen değer.
      { newValue: 'a' },
      // Olay ve alan biçimleri.
      { field: 'CREATED' },
      { field: 'IMAGE', oldValue: null, newValue: 'https://ornek.test/x.png' },
      { field: 'ARCHIVED', oldValue: 'ACTIVE', newValue: 'ACTIVE' },
      { field: 'BARCODE_ADDED', oldValue: null, newValue: '123' },
      { field: 'NAME', barcodeKind: 'UNIT' },
      { field: 'NAME', oldRef: randomUUID() },
      { field: 'LOCATION', oldValue: null, newValue: 'Raf', oldRef: null, newRef: null },
      // Formdan gelen değişiklik bir dosyaya bağlanamaz.
      { importRunId: randomUUID() },
    ]
    for (const override of bad) {
      const err = await withTenant(
        tenant.tenantId,
        (tx) => tx.insert(productChanges).values({ ...base, ...override }),
        app.db,
      ).then(
        () => undefined,
        (e: unknown) => e,
      )
      expect(pgErrorCode(err), JSON.stringify(override)).toBe('23514')
    }
    expect(await history(productId)).toEqual([])
  })
})

describe('barkod olayları (T245 Dilim 3)', () => {
  it('ekleme ve kaldırma numara ve türle kaydediliyor', async () => {
    const product = await createProduct(boss, draft(), opts)
    const bc = uniq('bc')
    const rows = await addBarcode(boss, product.productId, { barcode: bc, kind: 'CASE', qtyMultiplier: 6 }, opts)
    await archiveBarcode(boss, rows.find((r) => r.barcode === bc)!.id, opts)

    const groups = (await history(product.productId)).slice(1)
    expect(groups.map((g) => g.items.map((i) => [i.field, i.oldValue, i.newValue, i.barcodeKind]))).toEqual([
      [['BARCODE_ADDED', null, bc, 'CASE']],
      [['BARCODE_REMOVED', bc, null, 'CASE']],
    ])
  })

  it('mükerrer barkod ve ikinci kaldırma kayıt üretmiyor', async () => {
    const product = await createProduct(boss, draft(), opts)
    const bc = uniq('bc')
    const [row] = await addBarcode(boss, product.productId, { barcode: bc }, opts)
    expect(await code(addBarcode(boss, product.productId, { barcode: bc }, opts))).toBe('BARCODE_EXISTS')
    // Aynı anda iki kaldırma isteği: yalnız biri kaydediyor.
    await Promise.all([archiveBarcode(boss, row!.id, opts), archiveBarcode(boss, row!.id, opts)])
    await archiveBarcode(boss, row!.id, opts)

    expect((await history(product.productId)).slice(1).map((g) => g.items.map((i) => i.field))).toEqual([
      ['BARCODE_ADDED'],
      ['BARCODE_REMOVED'],
    ])
  })
})

describe('değişiklik ve geçmiş aynı transaction\'da', () => {
  it('başarısız güncelleme (stok kodu çakışması) geçmiş bırakmıyor', async () => {
    const taken = await createProduct(boss, draft(), opts)
    const product = await createProduct(boss, draft(), opts)
    const before = await totalRows(tenant.tenantId)
    expect(
      await code(updateProduct(boss, product.productId, { sku: taken.sku, name: 'Yarım', imageUrl: undefined }, opts)),
    ).toBe('SKU_EXISTS')
    expect(await totalRows(tenant.tenantId)).toBe(before)
  })

  /**
   * Geçmiş satırı yazılamıyorsa (burada: kullanıcı bu kiracıda yok, birleşik
   * yabancı anahtar reddediyor) ürün değişikliği de geri alınmalı. Geçmiş ayrı
   * transaction'da ya da hata yutularak yazılsaydı ürün değişir, kaydı olmazdı.
   */
  it('geçmiş yazılamazsa ürün değişikliği geri alınıyor', async () => {
    const product = await createProduct(boss, draft({ minStock: 4 }), opts)
    const ghost: Actor = { tenantId: tenant.tenantId, userId: randomUUID(), role: 'ADMIN' }
    const bc = uniq('bc')

    expect(await code(updateProduct(ghost, product.productId, { name: 'Kayıtsız', imageUrl: undefined }, opts))).toBe(
      'pg:23503',
    )
    expect(await code(setProductThreshold(ghost, product.productId, { minStock: 99 }, opts))).toBe('pg:23503')
    expect(await code(archiveProduct(ghost, product.productId, opts))).toBe('pg:23503')
    expect(await code(addBarcode(ghost, product.productId, { barcode: bc }, opts))).toBe('pg:23503')
    expect(await code(createProduct(ghost, draft({ sku: 'PC-HAYALET' }), opts))).toBe('pg:23503')

    const [row] = await admin.client<{ name: string; min_stock: string; archived: boolean; barcodes: number }[]>`
      SELECT p.name, p.min_stock::text, p.archived_at IS NOT NULL AS archived,
             (SELECT count(*)::int FROM product_barcodes b WHERE b.product_id = p.id) AS barcodes
        FROM products p WHERE p.id = ${product.productId}`
    expect(row).toEqual({ name: product.name, min_stock: '4.000', archived: false, barcodes: 0 })
    const [ghostProduct] = await admin.client<{ n: number }[]>`
      SELECT count(*)::int AS n FROM products WHERE tenant_id = ${tenant.tenantId} AND sku = 'PC-HAYALET'`
    expect(ghostProduct!.n).toBe(0)
    expect(await history(product.productId)).toHaveLength(1)
  })

  it('eşzamanlı güncellemeler kopmayan bir zincir bırakıyor', async () => {
    const product = await createProduct(boss, draft({ minStock: 0 }), opts)
    const values = [1, 2, 3, 4, 5, 6, 7, 8]
    await Promise.all(values.map((v) => setProductThreshold(staff, product.productId, { minStock: v }, opts)))

    const chain = (await history(product.productId)).slice(1).map((g) => g.items[0]!)
    expect(chain).toHaveLength(values.length)
    expect(chain[0]!.oldValue).toBe('0.000')
    for (let i = 1; i < chain.length; i += 1) expect(chain[i]!.oldValue).toBe(chain[i - 1]!.newValue)
    const [row] = await admin.client<{ min_stock: string }[]>`
      SELECT min_stock::text FROM products WHERE id = ${product.productId}`
    expect(chain.at(-1)!.newValue).toBe(row!.min_stock)
  })
})

describe('son 50 işlem', () => {
  it('sınır işlem sayıyor, işlemler bölünmüyor, sıra deterministik', async () => {
    const product = await createProduct(boss, draft({ category: 'K0', brand: 'M0' }), opts)
    // 52 işlem, her biri iki satır: satır sayılsaydı 50. satır bir işlemi bölerdi.
    for (let i = 1; i <= 52; i += 1) {
      await updateProduct(boss, product.productId, { category: `K${i}`, brand: `M${i}`, imageUrl: undefined }, opts)
    }

    const page = await listProductChanges(boss, product.productId, opts)
    expect(page).toHaveLength(50)
    expect(page.every((g) => g.items.length === 2)).toBe(true)
    expect(page.map((g) => g.items[0]!.newValue)).toEqual(Array.from({ length: 50 }, (_, i) => `K${52 - i}`))
    expect(await listProductChanges(boss, product.productId, opts)).toEqual(page)

    const three = await listProductChanges(boss, product.productId, { ...opts, limit: 3 })
    expect(three.map((g) => items(g))).toEqual([
      [
        ['CATEGORY', 'K51', 'K52'],
        ['BRAND', 'M51', 'M52'],
      ],
      [
        ['CATEGORY', 'K50', 'K51'],
        ['BRAND', 'M50', 'M51'],
      ],
      [
        ['CATEGORY', 'K49', 'K50'],
        ['BRAND', 'M49', 'M50'],
      ],
    ])
  })

  it('aynı ana düşen işlemler de her okumada aynı sırada', async () => {
    const product = await createProduct(boss, draft(), opts)
    const at = new Date('2026-01-01T10:00:00.000Z')
    const ids = [randomUUID(), randomUUID(), randomUUID()]
    for (const [i, changeId] of ids.entries()) {
      await admin.db.insert(productChanges).values({
        tenantId: tenant.tenantId,
        productId: product.productId,
        changeId,
        field: 'NAME',
        oldValue: `a${i}`,
        newValue: `b${i}`,
        source: 'FORM',
        changedBy: tenant.adminUserId,
        changedAt: at,
      })
    }
    const order = (await listProductChanges(boss, product.productId, opts)).map((g) => g.changeId)
    expect(order.slice(1)).toEqual([...ids].sort().reverse())
    expect((await listProductChanges(boss, product.productId, opts)).map((g) => g.changeId)).toEqual(order)
  })
})

describe('dosyadan aktarım kaynakları', () => {
  it('Mal Kabul: güncelleme, yeni ürün ve eklenen barkod aktarım kaydına bağlı', async () => {
    const sku = uniq('PC-MK')
    const yeni = uniq('PC-MK-YENI')
    const bc = uniq('bc')
    const yeniBc = uniq('bc')
    const product = await createProduct(boss, { sku, name: 'Dosya Ürünü', brand: 'Eski' }, opts)

    const { runId } = await runImport(
      boss,
      await parseProductFile(
        csv(['Stok Kodu;Ürün Adı;Marka;Barkod', `${sku};Dosya Ürünü;Yeni;${bc}`, `${yeni};Dosyadan Açılan;X;${yeniBc}`]),
        'mal-kabul.csv',
      ),
      app.db,
    )

    const updated = (await history(product.productId)).slice(1)
    expect(updated.map((g) => [g.source, items(g)])).toEqual([
      ['PRODUCT_IMPORT', [['BRAND', 'Eski', 'Yeni']]],
      ['PRODUCT_IMPORT', [['BARCODE_ADDED', null, bc]]],
    ])

    const [created] = await admin.client<{ id: string }[]>`
      SELECT id FROM products WHERE tenant_id = ${tenant.tenantId} AND sku = ${yeni}`
    expect((await history(created!.id)).map((g) => [g.source, items(g)])).toEqual([
      [
        'PRODUCT_IMPORT',
        [
          ['CREATED', null, null],
          ['BARCODE_ADDED', null, yeniBc],
        ],
      ],
    ])

    const links = await admin.client<{ import_run_id: string | null }[]>`
      SELECT DISTINCT import_run_id FROM product_changes
       WHERE product_id IN (${product.productId}, ${created!.id}) AND source = 'PRODUCT_IMPORT'`
    expect(links.map((l) => l.import_run_id)).toEqual([runId])
  })

  it('kayıtsız eski aktarım yolu: kaynak dosya, aktarım kaydı boş', async () => {
    const sku = uniq('PC-ESKI-YOL')
    const preview = await previewImport(
      boss,
      await parseProductFile(csv(['Stok Kodu;Ürün Adı', `${sku};Tek İstek`]), 'a.csv'),
      opts,
    )
    await commitImport(boss, preview, opts)
    const rows = await admin.client<{ field: string; source: string; import_run_id: string | null }[]>`
      SELECT c.field, c.source, c.import_run_id FROM product_changes c
        JOIN products p ON p.id = c.product_id WHERE p.tenant_id = ${tenant.tenantId} AND p.sku = ${sku}`
    expect(rows).toEqual([{ field: 'CREATED', source: 'PRODUCT_IMPORT', import_run_id: null }])
  })

  it('Envanteri Güncelle: kaynak INVENTORY_IMPORT; değişmeyen ürün kayıt üretmiyor', async () => {
    const sku = uniq('PC-ENV')
    const ayni = uniq('PC-ENV-AYNI')
    const product = await createProduct(boss, { sku, name: 'Kalem', category: 'Kırtasiye', brand: 'A', minStock: 5 }, opts)
    const same = await createProduct(boss, { sku: ayni, name: 'Aynı Kalır', category: 'X' }, opts)

    const file = await parseInventoryFile(
      new Uint8Array(
        csv(['Malzeme Kodu;Malzeme Açıklaması;Kategori;Marka;Kritik Seviye', `${sku};Mavi Kalem;;B;0`, `${ayni};Aynı Kalır;X;;`]),
      ),
      'envanter.csv',
    )
    const { runId } = await startInventoryRun(
      boss,
      { fileName: 'envanter.csv', fileBytes: 100, totalRows: file.rows.length, columns: file.columns, unreadColumns: file.unreadColumns },
      opts,
    )
    await appendInventoryRows(boss, runId, { rows: file.rows }, opts)
    await finalizeInventoryPreview(boss, runId, opts)
    await beginInventoryRun(boss, runId, {}, opts)
    for (let i = 0; i < 100; i += 1) {
      if ((await processInventoryChunk(boss, runId, opts)).status !== 'RUNNING') break
    }

    const groups = (await history(product.productId)).slice(1)
    expect(groups.map((g) => [g.source, items(g)])).toEqual([
      [
        'INVENTORY_IMPORT',
        [
          ['NAME', 'Kalem', 'Mavi Kalem'],
          ['BRAND', 'A', 'B'],
          ['MIN_STOCK', '5.000', '0.000'],
        ],
      ],
    ])
    expect(await history(same.productId)).toHaveLength(1)
    const [link] = await admin.client<{ import_run_id: string | null }[]>`
      SELECT DISTINCT import_run_id FROM product_changes WHERE product_id = ${product.productId} AND source = 'INVENTORY_IMPORT'`
    expect(link!.import_run_id).toBe(runId)
  })
})

describe('yetki, kiracı ve değişmezlik', () => {
  async function aRow(): Promise<string> {
    const product = await createProduct(boss, draft(), opts)
    await updateProduct(boss, product.productId, { name: 'Satır İçin', imageUrl: undefined }, opts)
    return product.productId
  }

  it('geçmişi yalnız yönetici okuyor (product:readHistory)', async () => {
    const productId = await aRow()
    expect(await code(listProductChanges(staff, productId, opts))).toBe('FORBIDDEN')
    expect(await listProductChanges(boss, productId, opts)).toHaveLength(2)
  })

  it('başka kiracının yöneticisi bu ürünün geçmişini göremiyor', async () => {
    const productId = await aRow()
    expect(await listProductChanges(otherBoss, productId, opts)).toEqual([])
    // Kiracı bağlamı doğru, sorgudaki kiracı süzgeci atlansa da RLS göstermiyor.
    const seen = await withTenant(
      other.tenantId,
      (tx) => tx.execute<{ n: number }>(sql`SELECT count(*)::int AS n FROM product_changes`),
      app.db,
    )
    expect(seen[0]!.n).toBe(await totalRows(other.tenantId))
  })

  it('uygulama rolü geçmiş satırını değiştiremiyor ve silemiyor', async () => {
    const productId = await aRow()
    for (const statement of [
      sql`UPDATE product_changes SET new_value = 'Sahte' WHERE product_id = ${productId}`,
      sql`DELETE FROM product_changes WHERE product_id = ${productId}`,
      sql`TRUNCATE product_changes`,
    ]) {
      const err = await withTenant(tenant.tenantId, (tx) => tx.execute(statement), app.db).then(
        () => undefined,
        (e: unknown) => e,
      )
      expect(pgErrorCode(err)).toBe('42501')
    }
    expect(items((await history(productId)).at(-1))).toEqual([['NAME', expect.any(String), 'Satır İçin']])
  })

  async function insertAs(tenantId: string, values: { rowTenant?: string; productId: string; changedBy: string }) {
    return withTenant(
      tenantId,
      (tx) =>
        tx.insert(productChanges).values({
          tenantId: values.rowTenant ?? tenantId,
          productId: values.productId,
          changeId: randomUUID(),
          field: 'NAME',
          oldValue: 'a',
          newValue: 'b',
          source: 'FORM',
          changedBy: values.changedBy,
        }),
      app.db,
    ).then(
      () => undefined,
      (e: unknown) => e,
    )
  }

  it('başka kiracı adına satır yazılamıyor (RLS WITH CHECK)', async () => {
    const err = await insertAs(tenant.tenantId, {
      rowTenant: other.tenantId,
      productId: other.products['PC-YABANCI']!.id,
      changedBy: other.adminUserId,
    })
    expect(pgErrorCode(err)).toBe('42501')
  })

  it('başka kiracının ürününe ya da kullanıcısına bağlanan satır reddediliyor (birleşik FK)', async () => {
    const productId = await aRow()
    expect(
      pgErrorCode(
        await insertAs(tenant.tenantId, {
          productId: other.products['PC-YABANCI']!.id,
          changedBy: tenant.adminUserId,
        }),
      ),
    ).toBe('23503')
    expect(pgErrorCode(await insertAs(tenant.tenantId, { productId, changedBy: other.adminUserId }))).toBe('23503')
  })
})

describe('işletme verisi temizleme (DAT-30)', () => {
  it('geçmişi olan işletme temizlenebiliyor; öteki işletmenin geçmişi kalıyor', async () => {
    const t = await seedTestTenant(admin.db, `product-changes-reset-${randomUUID().slice(0, 6)}`, [])
    const actor: Actor = { tenantId: t.tenantId, userId: t.adminUserId, role: 'ADMIN' }
    const product = await createProduct(actor, { sku: 'RST-1', name: 'Silinecek', barcodes: [{ barcode: uniq('bc') }] }, opts)
    await updateProduct(actor, product.productId, { name: 'Silinecek 2', imageUrl: undefined }, opts)
    const keep = await createProduct(otherBoss, { sku: uniq('PC-KALAN'), name: 'Kalan' }, opts)
    const otherBefore = await totalRows(other.tenantId)
    expect(await totalRows(t.tenantId)).toBe(3)

    const counts = await resetTenantData(
      { ...actor, tokenVersion: 0 },
      { confirm: true, password: TEST_PASSWORD, lastResetId: null },
      opts,
    )

    expect(counts).toMatchObject({ productChanges: 3, products: 1 })
    expect(await totalRows(t.tenantId)).toBe(0)
    expect(await totalRows(other.tenantId)).toBe(otherBefore)
    expect(await listProductChanges(otherBoss, keep.productId, opts)).toHaveLength(1)
  })
})
