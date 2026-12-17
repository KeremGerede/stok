import { randomUUID } from 'node:crypto'
import { pgErrorCode, productPriceChanges, withTenant } from '@stok/db'
import { type TestTenant, seedTestTenant, testAdminDb, testAppDb } from '@stok/db/testing'
import { AppError } from '@stok/shared'
import { eq, sql } from 'drizzle-orm'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import type { Actor } from './authz'
import { commitImport, parseProductFile, previewImport } from './import'
import {
  PRODUCT_VERSION,
  createProduct,
  listProductPriceChanges,
  patchProduct,
  updateProduct,
} from './products'
import { TEST_DB_NAME } from './test/db-name'
import { runImport } from './test/import-run'

/**
 * T224 Dilim 1 — ÜRÜN FİYAT GEÇMİŞİ ÇEKİRDEĞİ.
 *
 * Gerçek PostgreSQL, `stok_app` rolüyle: append-only, RLS ve CHECK kuralları
 * veritabanında; sahte bir DB bunları sınayamazdı. Kullanıcı davranışı
 * değişmiyor: testler yalnız geçmişin DOĞRU ve fiyatla AYNI transaction'da
 * yazıldığını sınıyor.
 */

const app = testAppDb(TEST_DB_NAME)
const admin = testAdminDb(TEST_DB_NAME)
const opts = { db: app.db }

let tenant: TestTenant
let other: TestTenant
let boss: Actor
let staff: Actor
let otherBoss: Actor

beforeAll(async () => {
  tenant = await seedTestTenant(admin.db, 'price-history', [
    // Migration'dan önce var olan, fiyatlı bir ürün: geçmişi UYDURULMAMALI.
    { sku: 'PH-ESKI', name: 'Eski Fiyatlı Ürün', purchasePrice: '10.00', salePrice: '15.00' },
  ])
  other = await seedTestTenant(admin.db, 'price-history-other')
  boss = { tenantId: tenant.tenantId, userId: tenant.adminUserId, role: 'ADMIN' }
  staff = { tenantId: tenant.tenantId, userId: tenant.staffUserId, role: 'STAFF' }
  otherBoss = { tenantId: other.tenantId, userId: other.adminUserId, role: 'ADMIN' }
})

afterAll(async () => {
  await app.client.end()
  await admin.client.end()
})

let counter = 0
function draft(overrides: Record<string, unknown> = {}) {
  counter += 1
  return { sku: `PH-${counter}-${randomUUID().slice(0, 6)}`, name: `Fiyat Ürünü ${counter}`, ...overrides }
}

/** Geçmiş satırları, en eski önce (zincir kontrolü için). */
async function history(productId: string) {
  return (await listProductPriceChanges(boss, productId, opts)).reverse()
}

/** Kiracının bütün geçmiş satırı sayısı, sahip rolüyle (RLS'siz) sayılıyor. */
async function totalRows(tenantId: string): Promise<number> {
  const [row] = await admin.db.execute<{ n: number }>(
    sql`SELECT count(*)::int AS n FROM product_price_changes WHERE tenant_id = ${tenantId}`,
  )
  return row?.n ?? 0
}

describe('fiyat geçmişi yazımı (T224 Dilim 1)', () => {
  it('yeni ürünün başlangıç fiyatları önceki değersiz yazılıyor (K3-A)', async () => {
    const product = await createProduct(boss, draft({ purchasePrice: 12.5, salePrice: 20 }), opts)
    const rows = await history(product.productId)

    expect(rows.map((r) => [r.field, r.oldPrice, r.newPrice, r.source]).sort()).toEqual([
      ['PURCHASE', null, 12.5, 'FORM'],
      ['SALE', null, 20, 'FORM'],
    ])
    expect(rows.every((r) => r.changedBy.id === tenant.adminUserId)).toBe(true)
    expect(rows.every((r) => r.changedAt instanceof Date)).toBe(true)
  })

  it('fiyatsız açılan ürün satır üretmiyor', async () => {
    const product = await createProduct(boss, draft(), opts)
    expect(await history(product.productId)).toEqual([])
  })

  it('yalnız değişen alan yazılıyor; aynı fiyat ve fiyatsız güncelleme satır üretmiyor', async () => {
    const product = await createProduct(boss, draft({ purchasePrice: 5, salePrice: 8 }), opts)

    await updateProduct(boss, product.productId, { salePrice: 9.5 }, opts)
    await updateProduct(boss, product.productId, { salePrice: 9.5, purchasePrice: 5 }, opts)
    await updateProduct(boss, product.productId, { name: 'Yeni Ad' }, opts)

    // İki başlangıç satırı + tek değişiklik. Aynı fiyatla güncelleme ve yalnız
    // adı değiştiren güncelleme satır eklemedi.
    const rows = await history(product.productId)
    expect(rows.map((r) => `${r.field}:${r.oldPrice}->${r.newPrice}:${r.source}`).sort()).toEqual([
      'PURCHASE:null->5:FORM',
      'SALE:8->9.5:FORM',
      'SALE:null->8:FORM',
    ])
  })

  it('formdan temizlenen fiyat yeni değeri boş satır olarak yazılıyor', async () => {
    const product = await createProduct(boss, draft({ salePrice: 7 }), opts)
    await updateProduct(boss, product.productId, { salePrice: null }, opts)

    const last = (await history(product.productId)).at(-1)
    expect(last).toMatchObject({ field: 'SALE', oldPrice: 7, newPrice: null })
  })

  it('sıfır fiyat boş değildir: 8 → 0 değişikliği yazılıyor (K6)', async () => {
    const product = await createProduct(boss, draft({ purchasePrice: 8 }), opts)
    await updateProduct(boss, product.productId, { purchasePrice: 0 }, opts)

    expect((await history(product.productId)).at(-1)).toMatchObject({ field: 'PURCHASE', oldPrice: 8, newPrice: 0 })
  })

  it('ürün aktarımı kaynağı "PRODUCT_IMPORT" olarak yazılıyor', async () => {
    const sku = `PH-AKT-${randomUUID().slice(0, 6)}`
    const ilk = await previewImport(
      boss,
      await parseProductFile(Buffer.from(`Stok Kodu,Ürün Adı,Alış Fiyatı\n${sku},Aktarılan,4`), 'a.csv'),
      opts,
    )
    await commitImport(boss, ilk, opts)
    // Mevcut ürünün fiyatı yalnız kayıtlı aktarımda, seçenek ve onayla (T224 Dilim 2).
    const { preview: ikinci } = await runImport(
      boss,
      await parseProductFile(Buffer.from(`Stok Kodu,Ürün Adı,Alış Fiyatı\n${sku},Aktarılan,6`), 'a.csv'),
      app.db,
      { updatePurchasePrices: true, updateSalePrices: false },
    )

    expect(ikinci.priceChanges.purchase.changed).toBe(1)
    const [{ id: productId } = { id: undefined }] = await admin.client<{ id: string }[]>`
      SELECT id FROM products WHERE tenant_id = ${tenant.tenantId} AND sku = ${sku}
    `
    expect(productId).toBeTruthy()
    expect((await history(productId!)).map((r) => [r.field, r.oldPrice, r.newPrice, r.source])).toEqual([
      ['PURCHASE', null, 4, 'PRODUCT_IMPORT'],
      ['PURCHASE', 4, 6, 'PRODUCT_IMPORT'],
    ])
  })
})

describe('fiyat ve geçmiş aynı transaction\'da (T224)', () => {
  it('barkod çakışmasıyla düşen oluşturma geçmiş satırı bırakmıyor', async () => {
    const taken = `bc-${randomUUID().slice(0, 8)}`
    await createProduct(boss, draft({ barcodes: [{ barcode: taken }] }), opts)
    const before = await totalRows(tenant.tenantId)

    await expect(
      createProduct(boss, draft({ purchasePrice: 3, barcodes: [{ barcode: taken }] }), opts),
    ).rejects.toBeInstanceOf(AppError)
    expect(await totalRows(tenant.tenantId)).toBe(before)
  })

  it('sürüm çakışmasıyla (PRODUCT_CHANGED) düşen güncelleme ne fiyatı ne geçmişi değiştiriyor', async () => {
    const product = await createProduct(boss, draft({ salePrice: 10 }), opts)
    const before = await history(product.productId)

    await expect(
      patchProduct(boss, product.productId, { salePrice: 11 }, { ...opts, expectedVersion: '1' }),
    ).rejects.toMatchObject({ code: 'PRODUCT_CHANGED' })

    expect(await history(product.productId)).toEqual(before)
    const [row] = await admin.db.execute<{ p: string }>(
      sql`SELECT sale_price AS p FROM products WHERE id = ${product.productId}`,
    )
    expect(row?.p).toBe('10.00')
  })

  it('sürüm doğruysa güncelleme ve geçmiş birlikte yazılıyor (kilit xmin\'i bozmuyor)', async () => {
    const product = await createProduct(boss, draft({ salePrice: 10 }), opts)
    const [v] = await withTenant(
      tenant.tenantId,
      (tx) => tx.execute<{ v: string }>(sql`SELECT ${PRODUCT_VERSION} AS v FROM products WHERE id = ${product.productId}`),
      app.db,
    )
    await patchProduct(boss, product.productId, { salePrice: 12 }, { ...opts, expectedVersion: v!.v })
    expect((await history(product.productId)).at(-1)).toMatchObject({ oldPrice: 10, newPrice: 12 })
  })

  it('eşzamanlı güncellemeler kopmayan bir zincir bırakıyor', async () => {
    const product = await createProduct(boss, draft({ purchasePrice: 1 }), opts)
    const prices = [2, 3, 4, 5, 6, 7]
    await Promise.all(prices.map((p) => updateProduct(boss, product.productId, { purchasePrice: p }, opts)))

    // Sıra belirsiz ama zincir değil: her satırın eskisi bir öncekinin yenisi.
    // Kilitsiz okumada iki güncelleme aynı "eski" fiyatı görür, zincir kopardı.
    const rows = (await history(product.productId)).filter((r) => r.field === 'PURCHASE')
    expect(rows).toHaveLength(prices.length + 1)
    for (let i = 1; i < rows.length; i++) expect(rows[i]?.oldPrice).toBe(rows[i - 1]?.newPrice)
    const [row] = await admin.db.execute<{ p: string }>(
      sql`SELECT purchase_price AS p FROM products WHERE id = ${product.productId}`,
    )
    expect(Number(row?.p)).toBe(rows.at(-1)?.newPrice)
  })
})

describe('geçmiş uydurulmuyor (T224)', () => {
  // Uygulama dışından (sahip rolüyle) fiyatlı yazılan ürün geçmiş üretmiyor.
  // Migration'ın eski fiyatlar için satır üretmediği, veri içeren kopyada
  // ayrıca doğrulandı (TODOS T224); bu test o denemenin yerine geçmez.
  it('uygulama dışından fiyatlı yazılan ürünün geçmişi boş', async () => {
    const eski = tenant.products['PH-ESKI']!
    expect(await listProductPriceChanges(boss, eski.id, opts)).toEqual([])
  })
})

describe('veritabanı kuralları (gerçek PostgreSQL, stok_app)', () => {
  async function aRow(): Promise<string> {
    const product = await createProduct(boss, draft({ salePrice: 2 }), opts)
    return product.productId
  }

  it('geçmiş satırı güncellenemiyor ve silinemiyor (append-only)', async () => {
    const productId = await aRow()
    for (const statement of [
      sql`UPDATE product_price_changes SET new_price = 99 WHERE product_id = ${productId}`,
      sql`DELETE FROM product_price_changes WHERE product_id = ${productId}`,
    ]) {
      const err = await withTenant(tenant.tenantId, (tx) => tx.execute(statement), app.db).then(
        () => undefined,
        (e: unknown) => e,
      )
      expect(pgErrorCode(err)).toBe('42501')
    }
    expect((await history(productId)).at(-1)).toMatchObject({ newPrice: 2 })
  })

  it('değişmeyen fiyat, bilinmeyen alan ya da kaynak DB\'de de reddediliyor', async () => {
    const productId = await aRow()
    const base = {
      tenantId: tenant.tenantId,
      productId,
      field: 'SALE',
      oldPrice: '2.00',
      newPrice: '3.00',
      source: 'FORM',
      changedBy: tenant.adminUserId,
    }
    for (const bad of [{ newPrice: '2.00' }, { field: 'COST' }, { source: 'API' }, { newPrice: '-1.00' }]) {
      const err = await withTenant(
        tenant.tenantId,
        (tx) => tx.insert(productPriceChanges).values({ ...base, ...bad }),
        app.db,
      ).then(
        () => undefined,
        (e: unknown) => e,
      )
      expect(pgErrorCode(err), JSON.stringify(bad)).toBe('23514')
    }
  })

  /**
   * KİRACIYLA BİRLEŞİK FK (T224, `DAT-29`). Satır kendi kiracısının adına
   * yazılıyor (RLS WITH CHECK geçer), ama başka kiracının ürününe ya da
   * kullanıcısına bağlanmaya çalışıyor. Basit FK bunu kabul ediyordu: FK
   * denetimi RLS'i atlıyor (ölçüldü, 2026-11-27). Beklenen 23503.
   */
  async function insertAs(tenantId: string, values: { productId: string; changedBy: string }) {
    return withTenant(
      tenantId,
      (tx) =>
        tx.insert(productPriceChanges).values({
          tenantId,
          field: 'SALE',
          oldPrice: null,
          newPrice: '1.00',
          source: 'FORM',
          ...values,
        }),
      app.db,
    ).then(
      () => undefined,
      (e: unknown) => e,
    )
  }

  it('başka kiracının ürününe bağlanan satır reddediliyor (birleşik FK)', async () => {
    const foreignProduct = await createProduct(otherBoss, draft({ salePrice: 4 }), opts)
    const err = await insertAs(tenant.tenantId, {
      productId: foreignProduct.productId,
      changedBy: tenant.adminUserId,
    })
    expect(pgErrorCode(err)).toBe('23503')
  })

  it('başka kiracının kullanıcısıyla yazılan satır reddediliyor (birleşik FK)', async () => {
    const productId = await aRow()
    const err = await insertAs(tenant.tenantId, { productId, changedBy: other.adminUserId })
    expect(pgErrorCode(err)).toBe('23503')
  })

  it('kendi kiracısının ürünü ve kullanıcısıyla doğrudan yazım kabul ediliyor (testin dengesi)', async () => {
    const productId = await aRow()
    expect(await insertAs(tenant.tenantId, { productId, changedBy: tenant.adminUserId })).toBeUndefined()
  })

  it('başka kiracı adına satır yazılamıyor (RLS WITH CHECK)', async () => {
    const productId = await aRow()
    const err = await withTenant(
      other.tenantId,
      (tx) =>
        tx.insert(productPriceChanges).values({
          tenantId: tenant.tenantId,
          productId,
          field: 'SALE',
          oldPrice: null,
          newPrice: '1.00',
          source: 'FORM',
          changedBy: other.adminUserId,
        }),
      app.db,
    ).then(
      () => undefined,
      (e: unknown) => e,
    )
    expect(pgErrorCode(err)).toBe('42501')
  })
})

describe('okuma: yetki ve kiracı izolasyonu (INV-10)', () => {
  it('çalışan geçmişi okuyamıyor', async () => {
    const product = await createProduct(boss, draft({ purchasePrice: 9 }), opts)
    await expect(listProductPriceChanges(staff, product.productId, opts)).rejects.toMatchObject({ code: 'FORBIDDEN' })
  })

  it('başka kiracının yöneticisi boş liste görüyor; satırlar RLS ile gizli', async () => {
    const product = await createProduct(boss, draft({ purchasePrice: 9 }), opts)
    expect(await listProductPriceChanges(otherBoss, product.productId, opts)).toEqual([])

    const visible = await withTenant(
      other.tenantId,
      (tx) => tx.select().from(productPriceChanges).where(eq(productPriceChanges.productId, product.productId)),
      app.db,
    )
    expect(visible).toEqual([])
  })

  it('bozuk kimlik boş liste; yetki kontrolü kimlik kontrolünden önce (T255)', async () => {
    // PostgreSQL'e gitseydi 22P02 olarak patlardı ve çağıran 500 verirdi.
    expect(await listProductPriceChanges(boss, 'uuid-degil', opts)).toEqual([])
    // Çalışan bozuk kimlikle "boş liste" almıyor: uç ona kapalı.
    await expect(listProductPriceChanges(staff, 'uuid-degil', opts)).rejects.toMatchObject({ code: 'FORBIDDEN' })
  })
})

describe('ekran okuması: yüzde, sınır ve sıra (T255)', () => {
  it('yüzde yalnız iki fiyat da sıfırdan büyükken dolu', async () => {
    const product = await createProduct(boss, draft({ purchasePrice: 10 }), opts)
    for (const purchasePrice of [12.5, 10, 0, 5, null]) {
      await updateProduct(boss, product.productId, { purchasePrice }, opts)
    }

    expect((await history(product.productId)).map((r) => [r.oldPrice, r.newPrice, r.changePct])).toEqual([
      [null, 10, null], // ilk fiyat
      [10, 12.5, '25.0'],
      [12.5, 10, '-20.0'],
      [10, 0, null], // 0'a iniş: −%100 yazılmıyor
      [0, 5, null], // 0'dan çıkış: oran tanımsız
      [5, null, null], // fiyat kaldırıldı
    ])
  })

  it('alış ve satış ayrı satırlarda, kendi yüzdeleriyle', async () => {
    const product = await createProduct(boss, draft({ purchasePrice: 40, salePrice: 50 }), opts)
    await updateProduct(boss, product.productId, { purchasePrice: 30, salePrice: 60 }, opts)

    const changed = (await history(product.productId)).filter((r) => r.oldPrice !== null)
    expect(changed.map((r) => [r.field, r.changePct]).sort()).toEqual([
      ['PURCHASE', '-25.0'],
      ['SALE', '20.0'],
    ])
  })

  it('bir ondalığa yuvarlanınca sıfır çıkan fark "0.0" dönüyor (ekran yalnız yön yazıyor)', async () => {
    const product = await createProduct(boss, draft({ salePrice: 100 }), opts)
    await updateProduct(boss, product.productId, { salePrice: 100.01 }, opts)

    expect((await history(product.productId)).at(-1)).toMatchObject({ oldPrice: 100, newPrice: 100.01, changePct: '0.0' })
  })

  it('varsayılan sınır 50 satır; en yeni değişiklik ilk sırada', async () => {
    const product = await createProduct(boss, draft({ salePrice: 1 }), opts)
    // Başlangıç satırı + 51 değişiklik = 52 satır.
    for (let price = 2; price <= 52; price += 1) {
      await updateProduct(boss, product.productId, { salePrice: price }, opts)
    }

    const rows = await listProductPriceChanges(boss, product.productId, opts)
    expect(rows).toHaveLength(50)
    expect(rows.map((r) => r.newPrice)).toEqual(Array.from({ length: 50 }, (_, i) => 52 - i))
  })
})
