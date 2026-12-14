import { closeAppDb } from '@stok/db'
import { TEST_PASSWORD, type TestTenant, seedOpeningStock, seedTestTenant, testAdminDb } from '@stok/db/testing'
import { randomUUID } from 'node:crypto'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { startSession } from '@/server/session'
import { resetCookieJar } from '@/test/cookie-jar'
import { TEST_DB_NAME } from '@/test/db-name'
import { loadStockOperation, recordStockCount, recordStockMovement } from './stock-operation'

/**
 * T262 — ürün sayfasındaki stok işlemi (giriş, çıkış, sayım), gerçek oturum ve
 * gerçek veritabanıyla. Eylem ince: kurallar yazma kapısında (INV-3). Burada
 * sınanan, eylemin kapıyı atlamadığı ve kendi iki daraltmasının (hızlı sebep
 * listesi, sayımın yalnız `inventory` ile gitmesi) yerinde olduğu; her
 * reddedilen istekte defter değişmiyor.
 */
const admin = testAdminDb(TEST_DB_NAME)
let plain: TestTenant
let multi: TestTenant
let other: TestTenant
let plainId: string
let multiId: string
let d1: string
let d2: string

beforeAll(async () => {
  const stamp = Date.now()
  plain = await seedTestTenant(admin.db, `stok-islem-${stamp}`, [
    { sku: 'SI-1', name: 'Stok işlemi', purchasePrice: '10', salePrice: '20' },
    { sku: 'SI-ARS', name: 'Arşivdeki', archived: true },
  ])
  multi = await seedTestTenant(admin.db, `stok-islem-depo-${stamp}`, [{ sku: 'SD-1', name: 'Depolu', salePrice: '20' }])
  other = await seedTestTenant(admin.db, `stok-islem-diger-${stamp}`, [{ sku: 'SO-1', name: 'Başka kiracı' }])
  plainId = plain.products['SI-1']!.id
  multiId = multi.products['SD-1']!.id
  await seedOpeningStock(admin.db, plain, plainId, '10')

  // Depolu işletme: iki depo; üründe D1'de 5, deposu bilinmeyen 3 (eski stok).
  const depot = async (name: string) =>
    (await admin.client<{ id: string }[]>`
      INSERT INTO depots (tenant_id, name) VALUES (${multi.tenantId}, ${name}) RETURNING id`)[0]!.id
  d1 = await depot('Ana Depo')
  d2 = await depot('Yan Depo')
  await seedOpeningStock(admin.db, multi, multiId, '3')
  await admin.client`
    INSERT INTO stock_movements (tenant_id, product_id, user_id, delta, reason, idempotency_key, depot_id)
    VALUES (${multi.tenantId}, ${multiId}, ${multi.adminUserId}, '5', 'PURCHASE', ${randomUUID()}, ${d1})`
})

afterAll(async () => {
  await admin.client.end()
  await closeAppDb()
})

async function login(email: string) {
  resetCookieJar()
  await startSession(email, TEST_PASSWORD)
}

async function ledger(productId: string) {
  const [s] = await admin.client<{ qty: string; sum: string; moves: number; purchase: string | null; sale: string | null }[]>`
    SELECT (SELECT qty::text FROM current_stock WHERE product_id = ${productId}) AS qty,
           (SELECT COALESCE(sum(delta), 0)::text FROM stock_movements WHERE product_id = ${productId}) AS sum,
           (SELECT count(*)::int FROM stock_movements WHERE product_id = ${productId}) AS moves,
           (SELECT purchase_price::text FROM products WHERE id = ${productId}) AS purchase,
           (SELECT sale_price::text FROM products WHERE id = ${productId}) AS sale`
  return s!
}

async function lastMovement(productId: string) {
  const [m] = await admin.client<{ reason: string; delta: string; unit_price: string | null; note: string | null; depot_id: string | null }[]>`
    SELECT reason, delta::text, unit_price::text, note, depot_id FROM stock_movements
     WHERE product_id = ${productId} ORDER BY created_at DESC, id DESC LIMIT 1`
  return m!
}

const move = (over: Partial<Parameters<typeof recordStockMovement>[0]>) =>
  recordStockMovement({
    productId: plainId,
    direction: 'IN',
    reason: 'PURCHASE',
    qty: '1',
    idempotencyKey: randomUUID(),
    ...over,
  })

describe('stok girişi ve çıkışı', () => {
  it('çalışan fiyatsız giriş ve çıkış yapabiliyor; fiyat NULL yazılıyor', async () => {
    await login(plain.staffEmail)
    const added = await move({ qty: '5' })
    expect(added).toEqual({ ok: true, value: { previousQty: 10, newQty: 15 } })
    expect((await lastMovement(plainId)).unit_price).toBeNull()

    const removed = await move({ direction: 'OUT', reason: 'SALE', qty: '2', note: '  Raf satışı ' })
    expect(removed).toEqual({ ok: true, value: { previousQty: 15, newQty: 13 } })
    const last = await lastMovement(plainId)
    expect([last.reason, last.delta, last.unit_price, last.note]).toEqual(['SALE', '-2.000', null, 'Raf satışı'])
  })

  it('devir, ters yönde sebep ve sebepsiz istek reddediliyor; defter değişmiyor', async () => {
    await login(plain.adminEmail)
    const before = await ledger(plainId)
    for (const r of [
      await move({ reason: 'OPENING', unitPrice: '10' }),
      await move({ direction: 'IN', reason: 'SALE' }),
      await move({ reason: '' }),
    ]) {
      expect(r.ok).toBe(false)
      expect(!r.ok && r.error).toContain('sebebini seçin')
    }
    expect(await ledger(plainId)).toEqual(before)
  })

  it('stoktan fazla çıkış ve kesirli adet yazılmıyor', async () => {
    await login(plain.adminEmail)
    const before = await ledger(plainId)
    const tooMuch = await move({ direction: 'OUT', reason: 'SALE', qty: '1000' })
    expect(!tooMuch.ok && tooMuch.error).toContain('çıkışı yapılamaz')
    const fraction = await move({ qty: '1,5' })
    expect(fraction.ok).toBe(false)
    expect(await ledger(plainId)).toEqual(before)
  })

  it('fiyat yalnız harekete yazılıyor; sapma sebebi ve fiyat taşımayan sebep kuralı yerinde', async () => {
    await login(plain.adminEmail)
    const before = await ledger(plainId)
    const noReason = await move({ direction: 'OUT', reason: 'SALE', unitPrice: '25' })
    expect(!noReason.ok && noReason.error).toContain('Sapma sebebi')
    const damage = await move({ direction: 'OUT', reason: 'DAMAGE', unitPrice: '5' })
    expect(!damage.ok && damage.error).toContain('birim fiyat girilmez')
    expect(await ledger(plainId)).toEqual(before)

    const priced = await move({ direction: 'OUT', reason: 'SALE', unitPrice: '25', priceOverrideReason: 'KAMPANYA' })
    expect(priced.ok).toBe(true)
    expect((await lastMovement(plainId)).unit_price).toBe('25.00')
    // Ürün kartının fiyatları değişmedi.
    const after = await ledger(plainId)
    expect([after.purchase, after.sale]).toEqual(['10.00', '20.00'])
  })

  it('çalışan fiyat girebiliyor ama sapma hatası alış fiyatını söylemiyor (INV-10, S7)', async () => {
    await login(plain.staffEmail)
    const before = await ledger(plainId)
    // Liste alış fiyatı 10; çalışan 11 yazıyor. Hata metni 10'u göstermemeli.
    const r = await move({ unitPrice: '11' })
    expect(r.ok).toBe(false)
    expect(!r.ok && r.error).toBe('Girilen fiyat liste fiyatından farklı. Sapma sebebi seçmelisiniz.')
    expect(!r.ok && r.error).not.toContain('10')
    expect(await ledger(plainId)).toEqual(before)

    // Liste fiyatıyla aynı fiyat geçiyor; ürün kartı değişmiyor.
    expect((await move({ unitPrice: '10' })).ok).toBe(true)
    expect((await lastMovement(plainId)).unit_price).toBe('10.00')
    const after = await ledger(plainId)
    expect([after.purchase, after.sale]).toEqual(['10.00', '20.00'])
  })

  it('aynı anahtar iki kez gelirse tek hareket yazılıyor', async () => {
    await login(plain.adminEmail)
    const before = await ledger(plainId)
    const key = randomUUID()
    expect((await move({ idempotencyKey: key, qty: '2' })).ok).toBe(true)
    expect((await move({ idempotencyKey: key, qty: '2' })).ok).toBe(true)
    const after = await ledger(plainId)
    expect(after.moves).toBe(before.moves + 1)
    expect(Number(after.qty)).toBe(Number(before.qty) + 2)
  })

  it('başka kiracının ürünü bulunamıyor', async () => {
    await login(plain.adminEmail)
    const before = await ledger(other.products['SO-1']!.id)
    const r = await move({ productId: other.products['SO-1']!.id })
    expect(r.ok).toBe(false)
    expect(await ledger(other.products['SO-1']!.id)).toEqual(before)
  })

  it('depolu işletmede depo kuralı: depo zorunlu, Atanmamış Stok yalnız çıkışta', async () => {
    await login(multi.staffEmail)
    const before = await ledger(multiId)
    const noDepot = await move({ productId: multiId })
    expect(!noDepot.ok && noDepot.error).toContain('depo seçilmeli')
    const unassignedIn = await move({ productId: multiId, depot: 'atanmamis' })
    expect(!unassignedIn.ok && unassignedIn.error).toContain('yalnız çıkışta')
    expect(await ledger(multiId)).toEqual(before)

    const out = await move({ productId: multiId, direction: 'OUT', reason: 'USAGE', qty: '2', depot: 'atanmamis' })
    expect(out).toEqual({ ok: true, value: { previousQty: 8, newQty: 6 } })
    expect((await lastMovement(multiId)).depot_id).toBeNull()
    const toD2 = await move({ productId: multiId, qty: '4', depot: d2 })
    expect(toD2.ok).toBe(true)
    expect((await lastMovement(multiId)).depot_id).toBe(d2)
  })
})

describe('sayım', () => {
  const count = (over: Partial<Parameters<typeof recordStockCount>[0]>) =>
    recordStockCount({
      productId: plainId,
      depotId: '',
      expectedQty: 0,
      targetQty: '0',
      origin: 'PRODUCT',
      idempotencyKey: randomUUID(),
      ...over,
    })

  it('çalışan sayım yapamıyor', async () => {
    await login(plain.staffEmail)
    const before = await ledger(plainId)
    const r = await count({ expectedQty: Number(before.qty), targetQty: '1' })
    expect(r).toEqual({ ok: false, error: 'Bu işlemi gerçekleştirmek için gerekli yetkiye sahip değilsiniz. Yetkileriniz hakkında yöneticinizle iletişime geçebilirsiniz.', retryable: false })
    expect(await ledger(plainId)).toEqual(before)
  })

  it('yönetici sayımı farkı yazıyor; bayat beklenen miktar reddediliyor', async () => {
    await login(plain.adminEmail)
    const before = await ledger(plainId)
    const stale = await count({ expectedQty: Number(before.qty) + 1, targetQty: '3' })
    expect(!stale.ok && stale.error).toContain('ekran açıldıktan sonra değişti')
    expect(await ledger(plainId)).toEqual(before)

    const done = await count({ expectedQty: Number(before.qty), targetQty: '3', note: 'Raf sayımı' })
    expect(done).toEqual({ ok: true, value: { previousQty: Number(before.qty), newQty: 3 } })
    const last = await lastMovement(plainId)
    expect([last.reason, last.note]).toEqual(['COUNT_ADJUST_DOWN', 'Ürün sayfasından sayım düzeltmesi: Raf sayımı'])
  })

  it('depolu işletmede atanmamış stok varken sayım yazılmıyor', async () => {
    await login(multi.adminEmail)
    const before = await ledger(multiId)
    const r = await count({ productId: multiId, depotId: d1, expectedQty: 5, targetQty: '4' })
    expect(!r.ok && r.error).toContain('depoya atanmamış stok var')
    expect(await ledger(multiId)).toEqual(before)
  })

  it('stok listesinden sayımın sabit açıklaması ayrı', async () => {
    await login(plain.adminEmail)
    const before = await ledger(plainId)
    const done = await count({ expectedQty: Number(before.qty), targetQty: String(Number(before.qty) + 1), origin: 'LIST' })
    expect(done.ok).toBe(true)
    expect((await lastMovement(plainId)).note).toBe('Stok listesinden sayım düzeltmesi')
  })

  it('defter toplamı projeksiyona eşit (INV-1)', async () => {
    for (const id of [plainId, multiId]) {
      const s = await ledger(id)
      expect(Number(s.sum)).toBe(Number(s.qty))
    }
  })
})

describe('stok listesi penceresinin yüklemesi (Aşama 2)', () => {
  it('çalışan: fiyat alanı yok, sayım kapalı, her açılışta yeni anahtar', async () => {
    await login(plain.staffEmail)
    const first = await loadStockOperation(plainId)
    expect(first.ok).toBe(true)
    if (!first.ok) return
    const v = first.value
    expect([v.productName, v.sku, v.unit, v.depots, v.canCount, v.countBlockedText]).toEqual([
      'Stok işlemi',
      'SI-1',
      'ADET',
      null,
      false,
      null,
    ])
    expect('purchasePrice' in v).toBe(false)
    expect('salePrice' in v).toBe(false)
    const second = await loadStockOperation(plainId)
    expect(second.ok && second.value.idempotencyKey).not.toBe(v.idempotencyKey)
  })

  it('yönetici: fiyatlar ve sayım; miktar defterle aynı', async () => {
    await login(plain.adminEmail)
    const r = await loadStockOperation(plainId)
    expect(r.ok).toBe(true)
    if (!r.ok) return
    expect([r.value.purchasePrice, r.value.salePrice, r.value.canCount]).toEqual([10, 20, true])
    expect(r.value.totalQty).toBe(Number((await ledger(plainId)).qty))
  })

  it('depolu işletme: bütün depolar (hareketsiz olan 0 ile), atanmamış stok ve sayım engeli', async () => {
    await login(multi.adminEmail)
    const r = await loadStockOperation(multiId)
    expect(r.ok).toBe(true)
    if (!r.ok) return
    const s = await admin.client<{ depot_id: string | null; qty: string }[]>`
      SELECT depot_id, sum(delta)::text AS qty FROM stock_movements WHERE product_id = ${multiId} GROUP BY depot_id`
    const qtyOf = (id: string | null) => Number(s.find((x) => x.depot_id === id)?.qty ?? 0)
    expect(r.value.depots).toEqual([
      { id: d1, name: 'Ana Depo', qty: qtyOf(d1) },
      { id: d2, name: 'Yan Depo', qty: qtyOf(d2) },
    ])
    expect(r.value.unassigned).toBe(qtyOf(null))
    expect(r.value.countBlockedText).toContain('henüz bir depoya atanmamış stok var')
  })

  it('arşivdeki ve başka kiracının ürünü açılmıyor', async () => {
    await login(plain.adminEmail)
    const archived = await loadStockOperation(plain.products['SI-ARS']!.id)
    expect(!archived.ok && archived.error).toBe('"Arşivdeki" arşivde, hareket yazılamaz')
    const foreign = await loadStockOperation(other.products['SO-1']!.id)
    expect(foreign.ok).toBe(false)
  })
})
