import { randomUUID } from 'node:crypto'
import { pgErrorCode, withTenant } from '@stok/db'
import { sql } from 'drizzle-orm'
import { type TestTenant, seedTestTenant, testAdminDb, testAppDb } from '@stok/db/testing'
import { AppError } from '@stok/shared'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import type { Actor } from './authz'
import { applyRow, commitImport, parseProductFile, previewImport } from './import'
import {
  OUTDATED_RUN_NOTICE,
  beginImportRun,
  cancelImportRun,
  finalizeImportPreview,
  getImportRunProgress,
  importRunReport,
  processImportChunk,
  pruneTenantImportRuns,
} from './import-runs'
import { createProduct, patchProduct } from './products'
import { createMovement } from './movements'
import { issueRunPriceGrant } from './run-grant'
import { TEST_DB_NAME } from './test/db-name'
import { confirmAndRun, previewRun, runImport } from './test/import-run'

/**
 * T224 Dilim 2 — ÜRÜN AKTARIMINDA KONTROLLÜ FİYAT GÜNCELLEMESİ (PRC-16).
 *
 * Gerçek PostgreSQL, `stok_app` rolüyle: onay kilidi, birleşik FK, CHECK ve
 * temizlik veritabanı davranışı; sahte bir DB bunları kanıtlayamazdı.
 */

const app = testAppDb(TEST_DB_NAME, 6)
const admin = testAdminDb(TEST_DB_NAME)
const db = app.db
const opts = { db }
const BOTH = { updatePurchasePrices: true, updateSalePrices: true }
const PURCHASE_ONLY = { updatePurchasePrices: true, updateSalePrices: false }
const NONE = { updatePurchasePrices: false, updateSalePrices: false }

let tenant: TestTenant
let other: TestTenant
let boss: Actor
let otherBoss: Actor

beforeAll(async () => {
  tenant = await seedTestTenant(admin.db, 'price-import')
  other = await seedTestTenant(admin.db, 'price-import-other')
  boss = { tenantId: tenant.tenantId, userId: tenant.adminUserId, role: 'ADMIN' }
  otherBoss = { tenantId: other.tenantId, userId: other.adminUserId, role: 'ADMIN' }
})

afterAll(async () => {
  await app.client.end()
  await admin.client.end()
})

const HEADER = 'Stok Kodu;Ürün Adı;Alış Fiyatı;Satış Fiyatı'
const uniq = (p: string) => `${p}${randomUUID().slice(0, 8)}`

async function file(lines: string[], header = HEADER) {
  return parseProductFile(Buffer.from([header, ...lines].join('\n'), 'utf8'), 'fiyat.csv')
}

/** Mevcut ürün: verilen fiyatlarla açılıyor (formdan, geçmişe `FORM`). */
async function product(purchasePrice: number | null, salePrice: number | null) {
  const sku = uniq('PI-')
  const created = await createProduct(
    boss,
    {
      sku,
      name: 'Fiyatlı Ürün',
      ...(purchasePrice !== null ? { purchasePrice } : {}),
      ...(salePrice !== null ? { salePrice } : {}),
    },
    opts,
  )
  return { sku, id: created.productId }
}

async function prices(sku: string) {
  const [row] = await admin.client<{ purchase_price: string | null; sale_price: string | null }[]>`
    SELECT purchase_price::text, sale_price::text FROM products WHERE tenant_id = ${tenant.tenantId} AND sku = ${sku}
  `
  return row
}

async function historyOf(productId: string) {
  return admin.client<{ field: string; old_price: string | null; new_price: string | null; source: string; import_run_id: string | null }[]>`
    SELECT field, old_price::text, new_price::text, source, import_run_id
      FROM product_price_changes WHERE tenant_id = ${tenant.tenantId} AND product_id = ${productId}
     ORDER BY changed_at, id
  `
}

async function runRow(runId: string) {
  const [row] = await admin.client<
    { status: string; preview_token: string | null; prices_confirmed_at: Date | null; notices: string[] }[]
  >`SELECT status, preview_token, prices_confirmed_at, notices FROM import_runs WHERE id = ${runId}`
  return row!
}

/**
 * Onaylanmış, `RUNNING` ve kirası bilinen bir token'da olan kayıt; kira
 * yenilemesinin üreteceği onay nesnesinin aynısı. `applyRow`'u claim ile
 * apply arasındaki anda doğrudan sınamak için.
 */
async function leasedRun(sku: string, opt: typeof BOTH) {
  const { runId, preview } = await previewRun(boss, await file([`${sku};Ad;12;22`]), db, opt)
  const on = opt.updatePurchasePrices || opt.updateSalePrices
  await beginImportRun(boss, runId, { ...opt, ...(on ? { priceConfirmation: preview.previewToken } : {}) }, opts)
  const token = randomUUID()
  await admin.client`UPDATE import_runs SET lease_token = ${token}, lease_until = now() + interval '5 minutes' WHERE id = ${runId}`
  return { runId, token, grant: issueRunPriceGrant(tenant.tenantId, runId, 'PRODUCT', token, opt) }
}

/** En az `n` oturum kilit bekleyene kadar (en çok 5 sn): yarış testlerinin sırası tahmin değil. */
async function waitForLockWait(n = 1) {
  for (let i = 0; i < 100; i += 1) {
    const [row] = await admin.client<{ n: number }[]>`
      SELECT count(*)::int AS n FROM pg_stat_activity
       WHERE datname = ${TEST_DB_NAME} AND wait_event_type = 'Lock'
    `
    if (row!.n >= n) return
    await new Promise((r) => setTimeout(r, 50))
  }
  throw new Error(`${n} kilit beklemesi görülmedi`)
}

async function waitFor(check: () => Promise<boolean>) {
  for (let i = 0; i < 100; i += 1) {
    if (await check()) return
    await new Promise((r) => setTimeout(r, 50))
  }
  throw new Error('koşul 5 sn içinde gerçekleşmedi')
}

async function names(sku: string) {
  const [row] = await admin.client<{ name: string }[]>`
    SELECT name FROM products WHERE tenant_id = ${tenant.tenantId} AND sku = ${sku}
  `
  return row!.name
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

describe('seçenekler kapalı (varsayılan, K1)', () => {
  it('mevcut ürünün fiyatı değişmiyor, geçmiş yazılmıyor; önizleme bunu söylüyor', async () => {
    const p = await product(10, 20)
    const before = await historyOf(p.id)
    const { preview, progress } = await runImport(boss, await file([`${p.sku};Yeni Ad;11;21`]), db)

    expect(progress.status).toBe('DONE')
    expect(progress.rows.updated).toBe(1)
    expect(await prices(p.sku)).toEqual({ purchase_price: '10.00', sale_price: '20.00' })
    expect(await historyOf(p.id)).toEqual(before)
    expect(preview.priceOptions).toEqual(NONE)
    expect(preview.priceChanges).toEqual({ purchase: { changed: 0, zeroed: 0 }, sale: { changed: 0, zeroed: 0 }, products: 0 })
    expect(preview.unappliedPriceChanges).toEqual({ purchase: 1, sale: 1 })
    expect(preview.notices.some((n) => n.includes('alış fiyatı güncellemesi kapalı') && n.includes('1 üründe'))).toBe(true)
    expect(preview.notices.some((n) => n.includes('satış fiyatı güncellemesi kapalı'))).toBe(true)
  })

  it('seçilmeyen fiyatın hatalı hücresi mevcut ürünü reddetmiyor; yeni üründe reddediyor', async () => {
    const p = await product(10, 20)
    const newSku = uniq('PI-YENI-')
    const { preview } = await previewRun(boss, await file([`${p.sku};Ad;-5;1.234`, `${newSku};Yeni;-5;3`]), db)
    expect(preview.counts).toEqual({ create: 0, update: 1, error: 1 })
    expect(preview.errors[0]!.sku).toBe(newSku)
  })

  it('yeni ürün dosyadaki fiyatlarla açılıyor; geçmiş satırı aktarım kaydına bağlı', async () => {
    const sku = uniq('PI-YENI-')
    const { runId } = await runImport(boss, await file([`${sku};Yeni;3,50;5`]), db)
    expect(await prices(sku)).toEqual({ purchase_price: '3.50', sale_price: '5.00' })
    const [found] = await admin.client<{ id: string }[]>`SELECT id FROM products WHERE tenant_id = ${tenant.tenantId} AND sku = ${sku}`
    expect((await historyOf(found!.id)).map((h) => [h.field, h.old_price, h.new_price, h.source, h.import_run_id])).toEqual([
      ['PURCHASE', null, '3.50', 'PRODUCT_IMPORT', runId],
      ['SALE', null, '5.00', 'PRODUCT_IMPORT', runId],
    ])
  })
})

describe('sonuçtaki fiyat sayıları (Dilim 3, K3)', () => {
  it('gerçekleşen güncellemeler: çakışan satır ve yeni ürün sayılmıyor', async () => {
    const both = await product(10, 20) // iki fiyatı da değişecek
    const saleOnly = await product(10, 20) // yalnız satış değişecek
    const conflicted = await product(10, 20) // önizlemeden sonra formdan değişecek: Çakışma
    const newSku = uniq('PI-YENI-')
    const { runId, preview } = await previewRun(
      boss,
      await file([
        `${both.sku};Ad;11;21`,
        `${saleOnly.sku};Ad;10;25`,
        `${conflicted.sku};Ad;11;21`,
        `${newSku};Yeni;3;5`,
      ]),
      db,
      BOTH,
    )
    // Önizleme tahmini: 3 ürün; gerçekleşen 2 olmalı.
    expect(preview.priceChanges.products).toBe(3)
    await patchProduct(boss, conflicted.id, { name: 'Formdan' }, opts)

    const progress = await confirmAndRun(boss, runId, preview, db)
    expect(progress.rows.conflict).toBe(1)
    expect(progress.priceOptions).toEqual(BOTH)
    expect(progress.priceUpdated).toEqual({ purchase: 1, sale: 2, products: 2 })
  })

  it('seçenekler kapalıyken sayılar sıfır; aktarım sürerken sayılmıyor', async () => {
    const p = await product(10, 20)
    const { runId } = await previewRun(boss, await file([`${p.sku};Ad;11;21`, `${uniq('Y-')};Yeni;1;2`]), db)
    await beginImportRun(boss, runId, {}, opts)
    let progress = await processImportChunk(boss, runId, { ...opts, maxRows: 1 })
    expect(progress.status).toBe('RUNNING')
    expect(progress.priceUpdated).toBeUndefined()
    while (progress.status === 'RUNNING') progress = await processImportChunk(boss, runId, opts)
    expect(progress.status).toBe('DONE')
    expect(progress.priceOptions).toEqual(NONE)
    // Yeni ürünün başlangıç fiyatı geçmişe bu kayıtla yazıldı ama güncelleme değil.
    expect(progress.priceUpdated).toEqual({ purchase: 0, sale: 0, products: 0 })
  })
})

describe('seçenekler açık, onaylı', () => {
  it('alış ve satış bağımsız: yalnız seçilen değişiyor, geçmiş kaynağı ve aktarımıyla', async () => {
    const p = await product(10, 20)
    const { runId, preview } = await runImport(boss, await file([`${p.sku};Ad;12;25`]), db, PURCHASE_ONLY)
    expect(preview.priceChanges.purchase.changed).toBe(1)
    expect(preview.priceChanges.sale.changed).toBe(0)
    expect(preview.unappliedPriceChanges).toEqual({ purchase: 0, sale: 1 })
    expect(preview.priceSamples[0]!.changes).toEqual([{ field: 'PURCHASE', from: '10,00', to: '12,00' }])
    expect(await prices(p.sku)).toEqual({ purchase_price: '12.00', sale_price: '20.00' })
    const last = (await historyOf(p.id)).at(-1)!
    expect([last.field, last.old_price, last.new_price, last.source, last.import_run_id]).toEqual([
      'PURCHASE', '10.00', '12.00', 'PRODUCT_IMPORT', runId,
    ])
    expect((await runRow(runId)).prices_confirmed_at).not.toBeNull()
  })

  it('boş hücre korunuyor, 0 sıfıra indiriyor, hatalı fiyat satır hatası (PRC-14, K5-a, K6)', async () => {
    const keep = await product(10, 20)
    const zero = await product(10, 20)
    const bad = await product(10, 20)
    const { preview } = await runImport(
      boss,
      await file([`${keep.sku};Ad;;`, `${zero.sku};Ad;0;0`, `${bad.sku};Ad;-1;30`]),
      db,
      BOTH,
    )
    expect(preview.counts).toEqual({ create: 0, update: 2, error: 1 })
    expect(preview.priceChanges).toEqual({ purchase: { changed: 1, zeroed: 1 }, sale: { changed: 1, zeroed: 1 }, products: 1 })
    expect(await prices(keep.sku)).toEqual({ purchase_price: '10.00', sale_price: '20.00' })
    expect(await prices(zero.sku)).toEqual({ purchase_price: '0.00', sale_price: '0.00' })
    expect(await prices(bad.sku)).toEqual({ purchase_price: '10.00', sale_price: '20.00' })
  })

  it('sayılar yalnız uygulanabilir ve gerçekten değişen ürünler; örnek liste toplamdan ayrı', async () => {
    const rows: string[] = []
    for (let i = 0; i < 55; i += 1) {
      const p = await product(10, 20)
      rows.push(`${p.sku};Ad;11;21`) // iki fiyatı da değişiyor: ürün bir kez sayılıyor
    }
    const same = await product(10, 20)
    rows.push(`${same.sku};Ad;10;20`) // değişmiyor
    const broken = await product(10, 20)
    rows.push(`${broken.sku};Ad;99;abc`) // hatalı: sayılmıyor
    const { preview } = await previewRun(boss, await file(rows), db, BOTH)
    expect(preview.priceChanges).toEqual({ purchase: { changed: 55, zeroed: 0 }, sale: { changed: 55, zeroed: 0 }, products: 55 })
    expect(preview.priceSamples).toHaveLength(50)
    expect(preview.counts.error).toBe(1)
  })

  it('aynı dosyanın tekrarı değişiklik ve geçmiş satırı üretmiyor', async () => {
    const p = await product(10, 20)
    await runImport(boss, await file([`${p.sku};Ad;12;22`]), db, BOTH)
    const after = await historyOf(p.id)
    const { preview } = await runImport(boss, await file([`${p.sku};Ad;12;22`]), db, BOTH)
    expect(preview.priceChanges.products).toBe(0)
    expect(await historyOf(p.id)).toEqual(after)
  })

  it('önizlemeden sonra formdan değişen ürün Çakışma; dosyadaki fiyat yazılmıyor', async () => {
    const p = await product(10, 20)
    const { runId, preview } = await previewRun(boss, await file([`${p.sku};Ad;12;22`]), db, BOTH)
    await patchProduct(boss, p.id, { salePrice: 30 }, opts)
    const progress = await confirmAndRun(boss, runId, preview, db)
    expect(progress.rows.conflict).toBe(1)
    expect(await prices(p.sku)).toEqual({ purchase_price: '10.00', sale_price: '30.00' })
    expect((await historyOf(p.id)).filter((h) => h.import_run_id === runId)).toEqual([])
  })
})

describe('sunucu onayı (PRC-16)', () => {
  it('açık seçenek onaysız ya da başka bir kimlikle başlamıyor; ürün değişmiyor', async () => {
    const p = await product(10, 20)
    const { runId } = await previewRun(boss, await file([`${p.sku};Ad;12;22`]), db, BOTH)
    const another = await previewRun(boss, await file([`${p.sku};Ad;12;22`]), db, BOTH)

    expect(await code(beginImportRun(boss, runId, BOTH, opts))).toBe('IMPORT_PRICE_UNCONFIRMED')
    expect(
      await code(beginImportRun(boss, runId, { ...BOTH, priceConfirmation: another.preview.previewToken }, opts)),
    ).toBe('IMPORT_PRICE_UNCONFIRMED')
    expect(
      await code(beginImportRun(boss, runId, { ...BOTH, priceConfirmation: randomUUID() }, opts)),
    ).toBe('IMPORT_PRICE_UNCONFIRMED')
    expect((await runRow(runId)).status).toBe('PREVIEWED')
    expect(await prices(p.sku)).toEqual({ purchase_price: '10.00', sale_price: '20.00' })
  })

  it('seçenek değişince önceki onay geçersiz: eski kimlik ve eski seçenekler reddediliyor', async () => {
    const p = await product(10, 20)
    const { runId, preview: first } = await previewRun(boss, await file([`${p.sku};Ad;12;22`]), db, BOTH)
    const second = await finalizeImportPreview(boss, runId, PURCHASE_ONLY, opts)
    expect(second.previewToken).not.toBe(first.previewToken)

    // Ekran eski seçenekleri gösteriyor: seçenekler kayıtla uyuşmuyor.
    expect(
      await code(beginImportRun(boss, runId, { ...BOTH, priceConfirmation: first.previewToken }, opts)),
    ).toBe('IMPORT_PRICE_OPTIONS_CHANGED')
    // Yeni seçenekler, eski kimlik.
    expect(
      await code(beginImportRun(boss, runId, { ...PURCHASE_ONLY, priceConfirmation: first.previewToken }, opts)),
    ).toBe('IMPORT_PRICE_UNCONFIRMED')
    // Kapalıya dönüş de bir seçenek değişikliği: açık onay artık geçmiyor.
    expect(await code(beginImportRun(boss, runId, NONE, opts))).toBe('IMPORT_PRICE_OPTIONS_CHANGED')

    const progress = await confirmAndRun(boss, runId, second, db)
    expect(progress.status).toBe('DONE')
    expect(await prices(p.sku)).toEqual({ purchase_price: '12.00', sale_price: '20.00' })
  })

  it('sütunu olmayan fiyat seçeneği reddediliyor', async () => {
    const p = await product(10, 20)
    const parsed = await file([`${p.sku};Ad;12`], 'Stok Kodu;Ürün Adı;Alış Fiyatı')
    expect(await code(previewRun(boss, parsed, db, { updatePurchasePrices: false, updateSalePrices: true }))).toBe(
      'IMPORT_PRICE_COLUMN_MISSING',
    )
    expect(await code(finalizeImportPreview(boss, randomUUID(), { bilinmeyen: true }, opts))).toBe('VALIDATION_FAILED')
  })

  it('başka kiracı kaydı onaylayamıyor ve önizleyemiyor', async () => {
    const p = await product(10, 20)
    const { runId, preview } = await previewRun(boss, await file([`${p.sku};Ad;12;22`]), db, BOTH)
    expect(
      await code(beginImportRun(otherBoss, runId, { ...BOTH, priceConfirmation: preview.previewToken }, opts)),
    ).toBe('NOT_FOUND')
    expect(await code(finalizeImportPreview(otherBoss, runId, BOTH, opts))).toBe('NOT_FOUND')
  })
})

describe('onayı atlayan yol yok', () => {
  it('onaysız açık seçenekli kaydı RUNNING yapmayı veritabanı reddediyor (CHECK)', async () => {
    const p = await product(10, 20)
    const { runId } = await previewRun(boss, await file([`${p.sku};Ad;12;22`]), db, BOTH)
    const err = await withTenant(boss.tenantId, (tx) => tx.execute(sql`UPDATE import_runs SET status = 'RUNNING', started_at = now() WHERE id = ${runId}`), db).catch(
      (e: unknown) => e,
    )
    expect(pgErrorCode(err)).toBe('23514')
  })

  it('işleyici onaylanmamış kaydı işlemiyor; applyRow onaysız kayıtla fiyat yazmıyor', async () => {
    const p = await product(10, 20)
    const { runId, preview } = await previewRun(boss, await file([`${p.sku};Ad;12;22`]), db, BOTH)
    expect(await code(processImportChunk(boss, runId, opts))).toBe('IMPORT_RUN_STATE')

    // Önizleme satırını doğrudan uygulamak: kira yenilemesinin onayı olmadan
    // fiyat yazılmıyor; kayıt PREVIEWED (onaysız).
    const plan = await previewImport(boss, await file([`${p.sku};Ad;12;22`]), { ...opts, priceUpdates: BOTH })
    expect(plan.rows[0]!.data).toMatchObject({ purchasePrice: 12, salePrice: 22 })
    await applyRow(boss, plan.rows[0]!, { ...opts, importRunId: runId })
    expect(await prices(p.sku)).toEqual({ purchase_price: '10.00', sale_price: '20.00' })
    expect(preview.priceChanges.products).toBe(1)
  })

  it('applyRow taklit onayla ya da başka kaydın onayıyla fiyat yazmıyor; gerçek onayla yazıyor', async () => {
    const p = await product(10, 20)
    const { runId, token, grant } = await leasedRun(p.sku, BOTH)
    const other = await leasedRun(p.sku, BOTH)
    const plan = await previewImport(boss, await file([`${p.sku};Ad;12;22`]), { ...opts, priceUpdates: BOTH })
    // `checkVersion` verilmiyor: aynı satır üç kez uygulanabiliyor, fark yalnız onayda.
    const row = plan.rows[0]!

    // Aynı biçimde ama kira yenilemesinin üretmediği nesne.
    const forged = { tenantId: tenant.tenantId, runId, kind: 'PRODUCT' as const, leaseToken: token, prices: BOTH }
    await applyRow(boss, row, { ...opts, importRunId: runId, priceGrant: forged })
    expect(await prices(p.sku)).toEqual({ purchase_price: '10.00', sale_price: '20.00' })

    // Gerçek ama BAŞKA kaydın onayı.
    await applyRow(boss, row, { ...opts, importRunId: runId, priceGrant: other.grant })
    expect(await prices(p.sku)).toEqual({ purchase_price: '10.00', sale_price: '20.00' })

    // Kontrol: aynı kaydın gerçek onayı fiyatı yazıyor (test boşa geçmiyor).
    await applyRow(boss, row, { ...opts, importRunId: runId, priceGrant: grant })
    expect(await prices(p.sku)).toEqual({ purchase_price: '12.00', sale_price: '22.00' })
  })

  it('onay nesnesi değiştirilemiyor; kopyası ya da değiştirilmiş kopyası işe yaramıyor', async () => {
    const p = await product(10, 20)
    const { runId, grant } = await leasedRun(p.sku, PURCHASE_ONLY)
    // Dondurulmuş: ESM katı kipte atama hata atıyor, değer değişmiyor.
    expect(() => {
      ;(grant.prices as { updateSalePrices: boolean }).updateSalePrices = true
    }).toThrow(TypeError)
    expect(() => {
      ;(grant as { runId: string }).runId = randomUUID()
    }).toThrow(TypeError)
    expect(grant.prices).toEqual(PURCHASE_ONLY)

    const plan = await previewImport(boss, await file([`${p.sku};Ad;12;22`]), { ...opts, priceUpdates: BOTH })
    const row = plan.rows[0]!
    for (const copy of [{ ...grant }, { ...grant, prices: BOTH }, Object.assign(Object.create(null), grant)]) {
      await applyRow(boss, row, { ...opts, importRunId: runId, priceGrant: copy })
      expect(await prices(p.sku)).toEqual({ purchase_price: '10.00', sale_price: '20.00' })
    }
    // Kontrol: asıl nesne yalnız alış fiyatını yazıyor.
    await applyRow(boss, row, { ...opts, importRunId: runId, priceGrant: grant })
    expect(await prices(p.sku)).toEqual({ purchase_price: '12.00', sale_price: '20.00' })
  })

  it('başka kiracının kaydına ait onay fiyat yazdırmıyor', async () => {
    const mine = await product(10, 20)
    const plan = await previewImport(boss, await file([`${mine.sku};Ad;12;22`]), { ...opts, priceUpdates: BOTH })
    // Öteki kiracıda gerçekten çalışan, kirası bilinen kayıt.
    const foreignSku = uniq('X-')
    const foreign = await previewRun(otherBoss, await file([`${foreignSku};Ad;1;1`]), db, BOTH)
    await beginImportRun(otherBoss, foreign.runId, { ...BOTH, priceConfirmation: foreign.preview.previewToken }, opts)
    const foreignToken = randomUUID()
    await admin.client`UPDATE import_runs SET lease_token = ${foreignToken}, lease_until = now() + interval '5 minutes' WHERE id = ${foreign.runId}`
    const foreignGrant = issueRunPriceGrant(other.tenantId, foreign.runId, 'PRODUCT', foreignToken, BOTH)

    // Kendi kaydım + yabancı onay: kayıt eşleşmiyor, fiyat kapalı.
    const own = await leasedRun(mine.sku, BOTH)
    await applyRow(boss, plan.rows[0]!, { ...opts, importRunId: own.runId, priceGrant: foreignGrant })
    expect(await prices(mine.sku)).toEqual({ purchase_price: '10.00', sale_price: '20.00' })

    // Yabancı kayıt + onu eşleyen onay: kira kontrolü kendi kiracısının
    // bağlamında koşuyor, RLS yabancı kaydı göstermiyor; hiçbir şey yazılmıyor.
    expect(
      await code(applyRow(boss, plan.rows[0]!, { ...opts, importRunId: foreign.runId, priceGrant: foreignGrant })),
    ).toBe('IMPORT_RUN_LEASE_LOST')
    expect(await prices(mine.sku)).toEqual({ purchase_price: '10.00', sale_price: '20.00' })
  })

  it('claim sonrası kayıt CANCELLED olduysa ürünün hiçbir alanı yazılmıyor', async () => {
    const p = await product(10, 20)
    const { runId, grant } = await leasedRun(p.sku, BOTH)
    const plan = await previewImport(boss, await file([`${p.sku};Yeni Ad;12;22`]), { ...opts, priceUpdates: BOTH })
    // İşleyici kira süresini aşacak kadar durdu: iptal kaydı hemen kapatıyor.
    await admin.client`UPDATE import_runs SET lease_until = now() - interval '1 second' WHERE id = ${runId}`
    expect((await cancelImportRun(boss, runId, opts)).status).toBe('CANCELLED')

    expect(await code(applyRow(boss, plan.rows[0]!, { ...opts, importRunId: runId, priceGrant: grant }))).toBe(
      'IMPORT_RUN_LEASE_LOST',
    )
    expect(await prices(p.sku)).toEqual({ purchase_price: '10.00', sale_price: '20.00' })
    expect(await names(p.sku)).toBe('Fiyatlı Ürün')
    expect((await historyOf(p.id)).filter((h) => h.import_run_id === runId)).toEqual([])
  })

  it('claim sonrası kayıt CANCELLED olduysa yeni ürün açılmıyor', async () => {
    const p = await product(10, 20)
    const { runId, grant } = await leasedRun(p.sku, BOTH)
    const newSku = uniq('PI-YENI-')
    const plan = await previewImport(boss, await file([`${newSku};Yeni;3;5`]), { ...opts, priceUpdates: BOTH })
    expect(plan.rows[0]!.action).toBe('create')
    await admin.client`UPDATE import_runs SET lease_until = now() - interval '1 second' WHERE id = ${runId}`
    expect((await cancelImportRun(boss, runId, opts)).status).toBe('CANCELLED')

    expect(await code(applyRow(boss, plan.rows[0]!, { ...opts, importRunId: runId, priceGrant: grant }))).toBe(
      'IMPORT_RUN_LEASE_LOST',
    )
    const found = await admin.client`SELECT 1 FROM products WHERE tenant_id = ${tenant.tenantId} AND sku = ${newSku}`
    expect(found).toHaveLength(0)
  })

  it('claim sonrası kira başka işleyiciye geçtiyse ürünün hiçbir alanı yazılmıyor', async () => {
    const p = await product(10, 20)
    const { runId, grant } = await leasedRun(p.sku, BOTH)
    const plan = await previewImport(boss, await file([`${p.sku};Yeni Ad;12;22`]), { ...opts, priceUpdates: BOTH })
    await admin.client`UPDATE import_runs SET lease_token = ${randomUUID()} WHERE id = ${runId}`

    expect(await code(applyRow(boss, plan.rows[0]!, { ...opts, importRunId: runId, priceGrant: grant }))).toBe(
      'IMPORT_RUN_LEASE_LOST',
    )
    expect(await prices(p.sku)).toEqual({ purchase_price: '10.00', sale_price: '20.00' })
    expect(await names(p.sku)).toBe('Fiyatlı Ürün')
  })

  it('iptal İSTEĞİ (kira dolu, kayıt RUNNING): alınmış satır tamamlanıyor', async () => {
    const p = await product(10, 20)
    const { runId, grant } = await leasedRun(p.sku, BOTH)
    const plan = await previewImport(boss, await file([`${p.sku};Yeni Ad;12;22`]), { ...opts, priceUpdates: BOTH })
    expect((await cancelImportRun(boss, runId, opts)).status).toBe('RUNNING')

    const out = await applyRow(boss, plan.rows[0]!, { ...opts, importRunId: runId, priceGrant: grant })
    expect(out.status).toBe('DONE')
    expect(await prices(p.sku)).toEqual({ purchase_price: '12.00', sale_price: '22.00' })
    expect(await names(p.sku)).toBe('Yeni Ad')
  })

  it('işleyicide iptal yarışı: satır işlenmemiş olarak geri konuyor, aktarım CANCELLED', async () => {
    const p = await product(10, 20)
    const { runId, preview } = await previewRun(boss, await file([`${p.sku};Yeni Ad;12;22`]), db, BOTH)
    await beginImportRun(boss, runId, { ...BOTH, priceConfirmation: preview.previewToken }, opts)
    // Claim transaction'ı satırı alırken kaydı iptal eden geçici tetikleyici:
    // iptal claim ile apply arasına deterministik olarak giriyor.
    const fn = `t224_cancel_${randomUUID().replaceAll('-', '')}`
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
      const progress = await processImportChunk(boss, runId, opts)
      expect(progress.status).toBe('CANCELLED')
      expect(progress.rows.pending).toBe(1)
    } finally {
      await admin.client.unsafe(`DROP TRIGGER ${fn} ON import_run_rows; DROP FUNCTION ${fn}();`)
    }
    const [row] = await admin.client<{ status: string; claim_token: string | null }[]>`
      SELECT status, claim_token FROM import_run_rows WHERE run_id = ${runId}
    `
    expect(row).toEqual({ status: 'PENDING', claim_token: null })
    expect(await prices(p.sku)).toEqual({ purchase_price: '10.00', sale_price: '20.00' })
    expect(await names(p.sku)).toBe('Fiyatlı Ürün')
  })

  it('kilit yarışı: iptal önce kilitleyip commit ederse yazım yok', async () => {
    const p = await product(10, 20)
    const { runId, grant } = await leasedRun(p.sku, BOTH)
    const plan = await previewImport(boss, await file([`${p.sku};Yeni Ad;12;22`]), { ...opts, priceUpdates: BOTH })

    let apply: Promise<string> | undefined
    await admin.client.begin(async (tx) => {
      await tx`SELECT 1 FROM import_runs WHERE id = ${runId} FOR UPDATE`
      await tx`UPDATE import_runs SET status = 'CANCELLED', finished_at = now(), lease_token = NULL, lease_until = NULL WHERE id = ${runId}`
      apply = code(applyRow(boss, plan.rows[0]!, { ...opts, importRunId: runId, priceGrant: grant }))
      await waitForLockWait()
    })
    expect(await apply).toBe('IMPORT_RUN_LEASE_LOST')
    expect(await prices(p.sku)).toEqual({ purchase_price: '10.00', sale_price: '20.00' })
    expect(await names(p.sku)).toBe('Fiyatlı Ürün')
  })

  it('kilit yarışı: yazım önce kilitlerse iptal bekliyor, satır iptalden önce başlamış sayılıyor', async () => {
    const p = await product(10, 20)
    const { runId, grant } = await leasedRun(p.sku, BOTH)
    const plan = await previewImport(boss, await file([`${p.sku};Yeni Ad;12;22`]), { ...opts, priceUpdates: BOTH })
    await admin.client`UPDATE import_runs SET lease_until = now() - interval '1 second' WHERE id = ${runId}`

    // Yazımı kira kontrolünden SONRA (FOR SHARE tutulurken) durduran geçici
    // tetikleyici: ürün UPDATE'inde 2 sn uyuyor.
    const fn = `t224_sleep_${randomUUID().replaceAll('-', '')}`
    await admin.client.unsafe(`
      CREATE FUNCTION ${fn}() RETURNS trigger LANGUAGE plpgsql AS $$
      BEGIN PERFORM pg_sleep(2); RETURN NEW; END $$;
      CREATE TRIGGER ${fn} BEFORE UPDATE ON products FOR EACH ROW
        WHEN (NEW.id = '${p.id}') EXECUTE FUNCTION ${fn}();
    `)
    try {
      const apply = code(applyRow(boss, plan.rows[0]!, { ...opts, importRunId: runId, priceGrant: grant }))
      await waitFor(async () => {
        const [row] = await admin.client<{ n: number }[]>`
          SELECT count(*)::int AS n FROM pg_stat_activity WHERE datname = ${TEST_DB_NAME} AND wait_event = 'PgSleep'
        `
        return row!.n > 0
      })
      const cancel = cancelImportRun(boss, runId, opts).then((r) => r.status)
      await waitForLockWait()
      expect(await apply).toBe('OK')
      expect(await cancel).toBe('CANCELLED')
    } finally {
      await admin.client.unsafe(`DROP TRIGGER ${fn} ON products; DROP FUNCTION ${fn}();`)
    }
    expect(await prices(p.sku)).toEqual({ purchase_price: '12.00', sale_price: '22.00' })
    expect(await names(p.sku)).toBe('Yeni Ad')
  })

  it('ürün kilidini bekleyen işleyici iptali bekletmiyor; iptal sonrası yazmıyor', async () => {
    const p = await product(10, 20)
    const { runId, grant } = await leasedRun(p.sku, BOTH)
    const plan = await previewImport(boss, await file([`${p.sku};Yeni Ad;12;22`]), { ...opts, priceUpdates: BOTH })
    await admin.client`UPDATE import_runs SET lease_until = now() - interval '1 second' WHERE id = ${runId}`

    let apply: Promise<string> | undefined
    await admin.client.begin(async (tx) => {
      // Ürünü başka bir transaction tutuyor (ör. formdan uzun süren bir yazım).
      await tx`SELECT 1 FROM products WHERE id = ${p.id} FOR UPDATE`
      apply = code(applyRow(boss, plan.rows[0]!, { ...opts, importRunId: runId, priceGrant: grant }))
      await waitForLockWait()
      // İşleyici kayıt üzerinde kilit tutmuyor: iptal beklemeden kapanıyor.
      const started = Date.now()
      expect((await cancelImportRun(boss, runId, opts)).status).toBe('CANCELLED')
      expect(Date.now() - started).toBeLessThan(2_000)
    })
    expect(await apply).toBe('IMPORT_RUN_LEASE_LOST')
    expect(await prices(p.sku)).toEqual({ purchase_price: '10.00', sale_price: '20.00' })
    expect(await names(p.sku)).toBe('Fiyatlı Ürün')
  })

  it('kirası başka işleyicide olan kayıt işlenmiyor; fiyat değişmiyor', async () => {
    const p = await product(10, 20)
    const { runId, preview } = await previewRun(boss, await file([`${p.sku};Ad;12;22`]), db, BOTH)
    await beginImportRun(boss, runId, { ...BOTH, priceConfirmation: preview.previewToken }, opts)
    await admin.client`UPDATE import_runs SET lease_token = ${randomUUID()}, lease_until = now() + interval '5 minutes' WHERE id = ${runId}`
    expect(await code(processImportChunk(boss, runId, opts))).toBe('IMPORT_RUN_BUSY')
    expect(await prices(p.sku)).toEqual({ purchase_price: '10.00', sale_price: '20.00' })
  })

  it('başlamış kaydın seçenekleri değişmiyor: RUNNING kayıt yeniden önizlenemiyor', async () => {
    const p = await product(10, 20)
    const { runId, preview } = await previewRun(boss, await file([`${p.sku};Ad;12;22`]), db, PURCHASE_ONLY)
    await beginImportRun(boss, runId, { ...PURCHASE_ONLY, priceConfirmation: preview.previewToken }, opts)
    expect(await code(finalizeImportPreview(boss, runId, BOTH, opts))).toBe('IMPORT_RUN_STATE')
    const [run] = await admin.client<{ p: boolean; s: boolean }[]>`
      SELECT update_purchase_prices AS p, update_sale_prices AS s FROM import_runs WHERE id = ${runId}
    `
    expect(run).toEqual({ p: true, s: false })
    while ((await processImportChunk(boss, runId, opts)).status === 'RUNNING') {}
    expect(await prices(p.sku)).toEqual({ purchase_price: '12.00', sale_price: '20.00' })
  })

  it('tek istekli commitImport mevcut fiyatı hiçbir seçenekle değiştirmiyor', async () => {
    const p = await product(10, 20)
    const plan = await previewImport(boss, await file([`${p.sku};Ad;12;22`]), { ...opts, priceUpdates: BOTH })
    await commitImport(boss, plan, { ...opts, priceUpdates: BOTH })
    expect(await prices(p.sku)).toEqual({ purchase_price: '10.00', sale_price: '20.00' })
  })

  it('geçmiş satırı başka kiracının aktarımına bağlanamıyor; fiyat da geri alınıyor (aynı transaction)', async () => {
    const p = await product(10, 20)
    const foreign = await previewRun(otherBoss, await file([`${uniq('X-')};Ad;1;1`]), db)
    const err = await patchProduct(boss, p.id, { purchasePrice: 15 }, {
      ...opts,
      priceChangeSource: 'PRODUCT_IMPORT',
      priceChangeImportRunId: foreign.runId,
    }).catch((e: unknown) => e)
    expect(pgErrorCode(err)).toBe('23503')
    expect(await prices(p.sku)).toEqual({ purchase_price: '10.00', sale_price: '20.00' })
  })

  it('formdan gelen değişiklik bir aktarım kaydına bağlanamıyor (CHECK)', async () => {
    const p = await product(10, 20)
    const own = await previewRun(boss, await file([`${uniq('X-')};Ad;1;1`]), db)
    const err = await patchProduct(boss, p.id, { purchasePrice: 15 }, { ...opts, priceChangeImportRunId: own.runId }).catch(
      (e: unknown) => e,
    )
    expect(pgErrorCode(err)).toBe('23514')
    expect(await prices(p.sku)).toEqual({ purchase_price: '10.00', sale_price: '20.00' })
  })
})

describe('eşzamanlılık', () => {
  it('yeniden önizleme ile onay yarışında ikisi birden başarılı olmuyor; başlayan kayıt onaylananla aynı', async () => {
    for (let i = 0; i < 8; i += 1) {
      const p = await product(10, 20)
      const { runId, preview } = await previewRun(boss, await file([`${p.sku};Ad;12;22`]), db, BOTH)
      const [begun, repreviewed] = await Promise.all([
        code(beginImportRun(boss, runId, { ...BOTH, priceConfirmation: preview.previewToken }, opts)),
        code(finalizeImportPreview(boss, runId, NONE, opts)),
      ])
      const run = await runRow(runId)
      if (begun === 'OK') {
        expect(repreviewed).toBe('IMPORT_RUN_STATE')
        expect(run.status).toBe('RUNNING')
        expect(run.preview_token).toBe(preview.previewToken)
      } else {
        expect(repreviewed).toBe('OK')
        expect(['IMPORT_PRICE_OPTIONS_CHANGED', 'IMPORT_PRICE_UNCONFIRMED']).toContain(begun)
        expect(run.status).toBe('PREVIEWED')
        expect(run.preview_token).not.toBe(preview.previewToken)
      }
    }
  })

  it('iki önizleme yarışında yalnız kaydedilen kimlik geçerli', async () => {
    const p = await product(10, 20)
    const { runId } = await previewRun(boss, await file([`${p.sku};Ad;12;22`]), db)
    const [a, b] = await Promise.all([
      finalizeImportPreview(boss, runId, BOTH, opts),
      finalizeImportPreview(boss, runId, BOTH, opts),
    ])
    const stored = (await runRow(runId)).preview_token
    const loser = stored === a.previewToken ? b : a
    expect([a.previewToken, b.previewToken]).toContain(stored)
    expect(
      await code(beginImportRun(boss, runId, { ...BOTH, priceConfirmation: loser.previewToken }, opts)),
    ).toBe('IMPORT_PRICE_UNCONFIRMED')
  })

  it('aynı onay iki kez gelirse aktarım bir kez başlıyor', async () => {
    const p = await product(10, 20)
    const { runId, preview } = await previewRun(boss, await file([`${p.sku};Ad;12;22`]), db, BOTH)
    const body = { ...BOTH, priceConfirmation: preview.previewToken }
    const [x, y] = await Promise.all([beginImportRun(boss, runId, body, opts), beginImportRun(boss, runId, body, opts)])
    expect([x.status, y.status]).toEqual(['RUNNING', 'RUNNING'])
  })
})

describe('devir fiyatı (PRC-05, PRC-16)', () => {
  const OPENING = 'Stok Kodu;Ürün Adı;Alış Fiyatı;Açılış Stoğu'

  it('alış seçeneği kapalıyken devir üründe kayıtlı fiyatla; dosyadaki seçilmeyen fiyat kullanılmıyor', async () => {
    const p = await product(4, null)
    const { progress } = await runImport(boss, await file([`${p.sku};Ad;9;5`], OPENING), db)
    expect(progress.openings.written).toBe(1)
    const [m] = await admin.client<{ unit_price: string; list_price: string }[]>`
      SELECT unit_price::text, list_price::text FROM stock_movements WHERE tenant_id = ${tenant.tenantId} AND product_id = ${p.id}
    `
    expect(m).toEqual({ unit_price: '4.00', list_price: '4.00' })
    expect(await prices(p.sku)).toMatchObject({ purchase_price: '4.00' })
  })

  it('alış seçeneği açıkken devir dosyadaki fiyatla ve ürün fiyatı da o oluyor', async () => {
    const p = await product(4, null)
    const { progress } = await runImport(boss, await file([`${p.sku};Ad;9;5`], OPENING), db, PURCHASE_ONLY)
    expect(progress.openings.written).toBe(1)
    const [m] = await admin.client<{ unit_price: string }[]>`
      SELECT unit_price::text FROM stock_movements WHERE tenant_id = ${tenant.tenantId} AND product_id = ${p.id}
    `
    expect(m!.unit_price).toBe('9.00')
    expect(await prices(p.sku)).toMatchObject({ purchase_price: '9.00' })
  })

  it('fiyatsız mevcut ürün: devir yazılacaksa satır hatası, devir atlanacaksa (hareketli ürün) değil', async () => {
    const fresh = await product(null, null)
    const moved = await product(null, null)
    await createMovement(
      boss,
      { idempotencyKey: randomUUID(), productId: moved.id, qty: 1, reason: 'COUNT_ADJUST_UP', clientCreatedAt: new Date().toISOString() },
      opts,
    ).catch(async () => {
      // Normal şemadan sayım seçilemiyor: hareketi sahip rolüyle yazıyoruz (yalnız "hareketi var" durumu için).
      await admin.client`
        INSERT INTO stock_movements (tenant_id, product_id, user_id, delta, reason, idempotency_key)
        VALUES (${tenant.tenantId}, ${moved.id}, ${tenant.adminUserId}, 1, 'PURCHASE', ${randomUUID()})
      `
    })
    const { preview } = await previewRun(boss, await file([`${fresh.sku};Ad;9;5`, `${moved.sku};Ad;9;5`], OPENING), db)
    expect(preview.counts).toEqual({ create: 0, update: 1, error: 1 })
    expect(preview.errors[0]!.sku).toBe(fresh.sku)
    expect(preview.errors[0]!.issues[0]!.message).toContain('alış fiyatı güncellemesini açın')
    expect(preview.warnings[0]!.sku).toBe(moved.sku)
  })
})

describe('eski aktarım kayıtları (D2) ve temizlik (D3)', () => {
  it('eski sürümün PREVIEWED kaydı başlamıyor; yeniden önizleme sonrası başlıyor', async () => {
    const p = await product(10, 20)
    const { runId } = await previewRun(boss, await file([`${p.sku};Yeni Ad;12;22`]), db)
    await admin.client`UPDATE import_runs SET preview_token = NULL WHERE id = ${runId}`
    expect(await code(beginImportRun(boss, runId, {}, opts))).toBe('IMPORT_PREVIEW_OUTDATED')
    expect((await runRow(runId)).status).toBe('PREVIEWED')

    const again = await finalizeImportPreview(boss, runId, {}, opts)
    expect((await confirmAndRun(boss, runId, again, db)).status).toBe('DONE')
  })

  it('eski sürümde başlamış RUNNING kayıt durduruluyor: işlenen satır kalıyor, kalanlar işlenmiyor', async () => {
    const a = await product(10, 20)
    const b = await product(10, 20)
    const { runId, preview } = await previewRun(boss, await file([`${a.sku};A2;12;22`, `${b.sku};B2;12;22`]), db)
    await beginImportRun(boss, runId, {}, opts)
    await processImportChunk(boss, runId, { ...opts, maxRows: 1 })
    expect(preview.counts.update).toBe(2)
    // Dağıtım: kayıt eski sürümde önizlenip başlatılmış gibi.
    await admin.client`UPDATE import_runs SET preview_token = NULL WHERE id = ${runId}`

    const progress = await processImportChunk(boss, runId, opts)
    expect(progress.status).toBe('CANCELLED')
    expect(progress.rows.updated).toBe(1)
    expect(progress.rows.pending).toBe(1)
    expect((await runRow(runId)).notices).toContain(OUTDATED_RUN_NOTICE)
    const names = await admin.client<{ name: string }[]>`
      SELECT name FROM products WHERE tenant_id = ${tenant.tenantId} AND sku IN (${a.sku}, ${b.sku}) ORDER BY name
    `
    expect(names.map((n) => n.name)).toEqual(['A2', 'Fiyatlı Ürün'])
    // Sebep ekranda ve raporda (T224 Dilim 3, K4): kullanıcı iptal etmedi.
    expect(progress.stopReason).toBe('OUTDATED_VERSION')
    const report = await importRunReport(boss, runId, opts)
    expect(report.map((r) => r.message)).toEqual([
      'Uygulama güncellendiği için durduruldu; işlenmedi. Dosyayı yeniden yükleyin.',
    ])
  })

  it('kullanıcının iptalinde sebep "güncelleme" değil', async () => {
    const p = await product(10, 20)
    const { runId } = await previewRun(boss, await file([`${p.sku};Ad;12;22`]), db)
    await beginImportRun(boss, runId, {}, opts)
    const progress = await cancelImportRun(boss, runId, opts)
    expect(progress.status).toBe('CANCELLED')
    expect(progress.stopReason).toBeUndefined()
    expect((await importRunReport(boss, runId, opts)).map((r) => r.message)).toEqual(['İptal edildiği için işlenmedi'])
  })

  it('tamamlanmış eski kayıt değişmiyor', async () => {
    const p = await product(10, 20)
    const { runId } = await runImport(boss, await file([`${p.sku};Ad;12;22`]), db)
    await admin.client`UPDATE import_runs SET preview_token = NULL WHERE id = ${runId}`
    const before = await runRow(runId)
    expect((await processImportChunk(boss, runId, opts)).status).toBe('DONE')
    expect((await getImportRunProgress(boss, runId, opts)).status).toBe('DONE')
    expect(await runRow(runId)).toEqual(before)
  })

  it('fiyat geçmişine bağlı bitmiş kaydın başlığı kalıyor, ham satırları 30 gün sonra siliniyor', async () => {
    const p = await product(10, 20)
    const linked = await runImport(boss, await file([`${p.sku};Ad;13;23`]), db, BOTH)
    const plain = await runImport(boss, await file([`${p.sku};Ad;13;23`]), db) // geçmiş satırı yok
    await admin.client`UPDATE import_runs SET created_at = now() - interval '31 days' WHERE id IN (${linked.runId}, ${plain.runId})`

    await pruneTenantImportRuns(tenant.tenantId, opts)

    const left = await admin.client<{ id: string }[]>`SELECT id FROM import_runs WHERE id IN (${linked.runId}, ${plain.runId})`
    expect(left.map((r) => r.id)).toEqual([linked.runId])
    const [rows] = await admin.client<{ n: number }[]>`SELECT count(*)::int AS n FROM import_run_rows WHERE run_id = ${linked.runId}`
    expect(rows!.n).toBe(0)
    expect((await historyOf(p.id)).filter((h) => h.import_run_id === linked.runId)).toHaveLength(2)
  })

  it('süresi dolmamış fiyat bağlı kaydın satırları kalıyor', async () => {
    const p = await product(10, 20)
    const linked = await runImport(boss, await file([`${p.sku};Ad;14;24`]), db, BOTH)
    await pruneTenantImportRuns(tenant.tenantId, opts)
    const [rows] = await admin.client<{ n: number }[]>`SELECT count(*)::int AS n FROM import_run_rows WHERE run_id = ${linked.runId}`
    expect(rows!.n).toBe(1)
  })
})
