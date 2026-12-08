import { randomUUID } from 'node:crypto'
import { type TestTenant, seedTestTenant, testAdminDb, testAppDb } from '@stok/db/testing'
import { AppError, errorText } from '@stok/shared'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import type { Actor } from './authz'
import { archiveDepot, createDepot, listManagedDepots, renameDepot, restoreDepot } from './depot-management'
import { parseProductFile } from './import'
import {
  appendImportRows,
  appendInventoryRows,
  beginImportRun,
  beginInventoryRun,
  finalizeImportPreview,
  finalizeInventoryPreview,
  importRunReport,
  inventoryRunReport,
  processImportChunk,
  processInventoryChunk,
  startImportRun,
  startInventoryRun,
} from './import-runs'
import { parseInventoryFile } from './inventory-file'
import { checkStockInvariant, createMovement, listMovements, transferStock } from './movements'
import { getProductDepotStock, listDepots } from './stock'
import { TEST_DB_NAME } from './test/db-name'

/**
 * ============================================================================
 * T226 — DEPO YÖNETİMİ
 *
 * Gerçek PostgreSQL ve `stok_app`: ad tekilliği veritabanı indeksinde, arşiv
 * kuralı depo satırı kilidinde. Sahte bir veritabanı ikisini de kanıtlamazdı.
 *
 * Yarışlar süreyle değil KİLİTLE sıralanıyor (T109): bir işlem bilinen bir
 * kilitte bekletiliyor, diğeri o sırada başlatılıyor.
 * ============================================================================
 */

const app = testAppDb(TEST_DB_NAME, 8)
const admin = testAdminDb(TEST_DB_NAME)
const opts = { db: app.db }

const PRODUCTS = Array.from({ length: 12 }, (_, i) => ({
  sku: `DY-${String(i).padStart(2, '0')}`,
  name: `Depo Yönetim Ürünü ${i}`,
  salePrice: '20.00',
}))

let seq = 0
const uniq = (prefix: string) => `${prefix} ${++seq}-${randomUUID().slice(0, 6)}`

/** Her test kendi işletmesinde: depo sayısı kuralın girdisi, paylaşılsaydı testler sıraya bağlanırdı. */
async function tenantOf(label: string): Promise<{ tenant: TestTenant; boss: Actor; staff: Actor }> {
  const tenant = await seedTestTenant(admin.db, `dy-${label}`, PRODUCTS)
  return {
    tenant,
    boss: { tenantId: tenant.tenantId, userId: tenant.adminUserId, role: 'ADMIN' },
    staff: { tenantId: tenant.tenantId, userId: tenant.staffUserId, role: 'STAFF' },
  }
}

afterAll(async () => {
  await app.client.end()
  await admin.client.end()
})

const errorOf = (p: Promise<unknown>) =>
  p.then(
    () => null,
    (e: unknown) => (e instanceof AppError ? e : new AppError('SERVER_ERROR', String(e))),
  )
const codeOf = async (p: Promise<unknown>) => (await errorOf(p))?.code ?? 'OK'

const move = (productId: string, reason: string, qty: number, extra: Record<string, unknown> = {}) => ({
  idempotencyKey: randomUUID(),
  productId,
  qty,
  reason,
  clientCreatedAt: new Date().toISOString(),
  ...extra,
})

const transfer = (productId: string, fromDepotId: string | null, toDepotId: string, qty: number) => ({
  idempotencyKey: randomUUID(),
  productId,
  fromDepotId,
  toDepotId,
  qty,
  clientCreatedAt: new Date().toISOString(),
})

async function depotQty(productId: string, depotId: string): Promise<number> {
  const [row] = await admin.client<{ q: string }[]>`
    SELECT COALESCE(SUM(delta), 0)::text AS q FROM stock_movements
     WHERE product_id = ${productId} AND depot_id = ${depotId}`
  return Number(row!.q)
}

async function archivedAt(depotId: string): Promise<Date | null> {
  const [row] = await admin.client<{ archived_at: Date | null }[]>`
    SELECT archived_at FROM depots WHERE id = ${depotId}`
  return row!.archived_at
}

async function depotCount(tenantId: string): Promise<number> {
  const [row] = await admin.client<{ n: number }[]>`
    SELECT count(*)::int AS n FROM depots WHERE tenant_id = ${tenantId}`
  return row!.n
}

async function waitFor(check: () => Promise<boolean>, what: string) {
  const deadline = Date.now() + 15_000
  while (Date.now() < deadline) {
    if (await check()) return
    await new Promise((r) => setTimeout(r, 10))
  }
  throw new Error(`beklenen durum oluşmadı: ${what}`)
}

/** Depo satırında kilit bekleyen bir oturum var mı (yarış testlerinin sıralama işareti). */
async function someoneWaitsOnDepots(): Promise<boolean> {
  const [row] = await admin.client<{ n: number }[]>`
    SELECT count(*)::int AS n FROM pg_stat_activity
     WHERE wait_event_type = 'Lock' AND query ILIKE '%depots%' AND pid <> pg_backend_pid()`
  return row!.n > 0
}

/**
 * Depo satırını ya da ona yabancı anahtarla bağlı hareket satırını bekleyen oturum.
 * Hareket depoyu kilitsiz okursa bekleme depo sorgusunda değil hareket INSERT'inde
 * (yabancı anahtar) olur; ikisi de "hareket arşivi bekliyor" demek.
 */
async function someoneWaitsOnLock(): Promise<boolean> {
  const [row] = await admin.client<{ n: number }[]>`
    SELECT count(*)::int AS n FROM pg_stat_activity
     WHERE wait_event_type = 'Lock' AND pid <> pg_backend_pid()
       AND (query ILIKE '%depots%' OR query ILIKE '%stock_movements%')`
  return row!.n > 0
}

describe('depo açma ve ad tekilliği', () => {
  let boss: Actor
  let tenant: TestTenant
  beforeAll(async () => {
    ;({ boss, tenant } = await tenantOf('ad'))
  })

  it('ad kırpılıp boşlukları teklenerek kaydediliyor; depo seçim listesinde görünüyor', async () => {
    const depot = await createDepot(boss, { name: '  Merkez   Depo ' }, opts)
    expect(depot.name).toBe('Merkez Depo')
    expect((await listDepots(boss, opts)).map((d) => d.name)).toContain('Merkez Depo')
    expect(await listManagedDepots(boss, opts)).toEqual([
      { id: depot.id, name: 'Merkez Depo', archivedAt: null, stockedProducts: 0 },
    ])
  })

  it('büyük/küçük harf ve boşluk farkıyla aynı ad ikinci kez açılamıyor', async () => {
    for (const name of ['Merkez Depo', 'merkez depo', 'MERKEZ DEPO', ' Merkez  Depo ', 'MERKEZ\tDEPO']) {
      const err = await errorOf(createDepot(boss, { name }, opts))
      expect(err?.code, name).toBe('DEPOT_NAME_TAKEN')
      expect(errorText(err!.code, err!.details)).toBe('"Merkez Depo" adında bir depo zaten var')
    }
    expect(await depotCount(tenant.tenantId)).toBe(1)
  })

  it('aynı adı aynı anda açan iki istekten yalnız biri depo açıyor', async () => {
    const name = uniq('Yarış')
    const results = await Promise.all([1, 2, 3, 4].map(() => codeOf(createDepot(boss, { name }, opts))))
    expect(results.filter((r) => r === 'OK')).toHaveLength(1)
    expect(results.filter((r) => r === 'DEPOT_NAME_TAKEN')).toHaveLength(3)
  })

  it('boş, çok uzun ve kontrol karakterli ad reddediliyor', async () => {
    for (const name of ['', '   ', 'x'.repeat(101), 'Depo\u0007Zil']) {
      expect(await codeOf(createDepot(boss, { name }, opts)), JSON.stringify(name)).toBe('DEPOT_NAME_INVALID')
    }
    expect(await codeOf(createDepot(boss, {}, opts))).toBe('DEPOT_NAME_INVALID')
    expect((await createDepot(boss, { name: 'x'.repeat(100) }, opts)).name).toHaveLength(100)
  })

  it('arşivli deponun adıyla yeni depo açılamıyor; hata etkinleştirmeyi söylüyor', async () => {
    const old = await createDepot(boss, { name: 'Eski Şube' }, opts)
    await archiveDepot(boss, old.id, opts)

    const err = await errorOf(createDepot(boss, { name: 'eski şube' }, opts))
    expect(err?.code).toBe('DEPOT_NAME_TAKEN')
    expect(err?.details).toMatchObject({ name: 'Eski Şube', archived: true })
    expect(errorText(err!.code, err!.details)).toContain('yeniden etkinleştirin')
    // Form hatası adres çubuğunda taşınınca ayrıntı metne dönüyor; mesaj aynı kalmalı.
    expect(errorText('DEPOT_NAME_TAKEN', { name: 'Eski Şube', archived: 'true' })).toContain('yeniden etkinleştirin')
    expect(await archivedAt(old.id)).not.toBeNull()
  })
})

describe('yeniden adlandırma', () => {
  let boss: Actor
  let tenant: TestTenant
  beforeAll(async () => {
    ;({ boss, tenant } = await tenantOf('rename'))
  })

  it('ad değişiyor; geçmiş hareketler depoya bağlı kalıyor ve yeni adı gösteriyor', async () => {
    const productId = tenant.products['DY-00']!.id
    const depot = await createDepot(boss, { name: 'Yanlis Yazilan' }, opts)
    await createMovement(boss, move(productId, 'PURCHASE', 5, { depotId: depot.id }), opts)

    expect((await renameDepot(boss, depot.id, { name: ' Doğru  Ad ' }, opts)).name).toBe('Doğru Ad')
    const stock = await getProductDepotStock(boss, productId, opts)
    expect(stock?.depots).toEqual([{ depotId: depot.id, name: 'Doğru Ad', qty: 5, archived: false }])
    // Yalnız yazım düzeltmesi (aynı anahtar) kendi adıyla çakışmıyor.
    expect((await renameDepot(boss, depot.id, { name: 'DOĞRU AD' }, opts)).name).toBe('DOĞRU AD')
  })

  it('başka deponun (arşivli dahil) adı alınamıyor; bilinmeyen ve bozuk kimlik NOT_FOUND', async () => {
    const a = await createDepot(boss, { name: 'Depo A' }, opts)
    const b = await createDepot(boss, { name: 'Depo B' }, opts)
    expect(await codeOf(renameDepot(boss, b.id, { name: 'depo a' }, opts))).toBe('DEPOT_NAME_TAKEN')
    await archiveDepot(boss, a.id, opts)
    const err = await errorOf(renameDepot(boss, b.id, { name: 'DEPO A' }, opts))
    expect(err?.details).toMatchObject({ archived: true })
    expect(await codeOf(renameDepot(boss, b.id, { name: '' }, opts))).toBe('DEPOT_NAME_INVALID')
    expect(await codeOf(renameDepot(boss, randomUUID(), { name: 'Yok' }, opts))).toBe('NOT_FOUND')
    expect(await codeOf(renameDepot(boss, 'bozuk-kimlik', { name: 'Yok' }, opts))).toBe('NOT_FOUND')
  })
})

describe('arşivleme kuralları', () => {
  let boss: Actor
  let tenant: TestTenant
  beforeAll(async () => {
    ;({ boss, tenant } = await tenantOf('arsiv'))
  })

  it('stoğu olan depo arşivlenemiyor; stok sıfırlanınca arşivleniyor; geçmiş yerinde', async () => {
    const productId = tenant.products['DY-00']!.id
    const keep = await createDepot(boss, { name: 'Kalan' }, opts)
    const depot = await createDepot(boss, { name: 'Kapanacak' }, opts)
    await createMovement(boss, move(productId, 'PURCHASE', 3, { depotId: depot.id }), opts)

    const err = await errorOf(archiveDepot(boss, depot.id, opts))
    expect(err?.code).toBe('DEPOT_HAS_STOCK')
    expect(err?.details).toMatchObject({ products: 1 })
    expect(await archivedAt(depot.id)).toBeNull()
    expect((await listManagedDepots(boss, opts)).find((d) => d.id === depot.id)?.stockedProducts).toBe(1)

    await transferStock(boss, transfer(productId, depot.id, keep.id, 3), opts)
    await archiveDepot(boss, depot.id, opts)
    expect(await archivedAt(depot.id)).not.toBeNull()

    // Geçmiş: hareketler silinmedi, depo dağılımı arşivli depoyu adıyla gösteriyor.
    const history = (await listMovements(boss, {}, opts)).filter((m) => m.productId === productId)
    expect(history).toHaveLength(3)
    const stock = await getProductDepotStock(boss, productId, opts)
    expect(stock?.depots).toEqual([
      { depotId: keep.id, name: 'Kalan', qty: 3, archived: false },
      { depotId: depot.id, name: 'Kapanacak', qty: 0, archived: true },
    ])
    expect(stock?.total).toBe(3)
    // Seçim listesinde yok, yönetim listesinde var.
    expect((await listDepots(boss, opts)).map((d) => d.name)).toEqual(['Kalan'])
    expect((await listManagedDepots(boss, opts)).map((d) => [d.name, d.archivedAt !== null])).toEqual([
      ['Kalan', false],
      ['Kapanacak', true],
    ])
    // İkinci arşivleme zararsız.
    await archiveDepot(boss, depot.id, opts)
  })

  it('eksi stok da stok sayılıyor', async () => {
    const productId = tenant.products['DY-01']!.id
    const depot = await createDepot(boss, { name: 'Eksi Depo' }, opts)
    await createMovement(boss, move(productId, 'SALE', 2, { depotId: depot.id, allowNegative: true }), opts)
    expect(await depotQty(productId, depot.id)).toBe(-2)
    expect(await codeOf(archiveDepot(boss, depot.id, opts))).toBe('DEPOT_HAS_STOCK')
  })

  it('son aktif depo arşivlenemiyor', async () => {
    const { boss: owner } = await tenantOf('son')
    const only = await createDepot(owner, { name: 'Tek Depo' }, opts)
    expect(await codeOf(archiveDepot(owner, only.id, opts))).toBe('DEPOT_LAST_ACTIVE')

    const second = await createDepot(owner, { name: 'İkinci' }, opts)
    await archiveDepot(owner, second.id, opts)
    // Arşivli depo "aktif" sayılmıyor: kalan tek depo yine korunuyor.
    expect(await codeOf(archiveDepot(owner, only.id, opts))).toBe('DEPOT_LAST_ACTIVE')
    expect(await archivedAt(only.id)).toBeNull()
  })
})

describe('arşivli depoya stok hareketi', () => {
  let boss: Actor
  let tenant: TestTenant
  let active: string
  let archived: string
  let productId: string
  beforeAll(async () => {
    ;({ boss, tenant } = await tenantOf('hareket'))
    productId = tenant.products['DY-00']!.id
    active = (await createDepot(boss, { name: 'Açık Depo' }, opts)).id
    archived = (await createDepot(boss, { name: 'Arşiv Depo' }, opts)).id
    await createMovement(boss, move(productId, 'PURCHASE', 10, { depotId: active }), opts)
    await archiveDepot(boss, archived, opts)
  })

  it('giriş, çıkış, transfer (kaynak ve hedef) ve atama reddediliyor; stok değişmiyor', async () => {
    const attempts = [
      () => createMovement(boss, move(productId, 'PURCHASE', 1, { depotId: archived }), opts),
      () => createMovement(boss, move(productId, 'SALE', 1, { depotId: archived, allowNegative: true }), opts),
      () => transferStock(boss, transfer(productId, active, archived, 1), opts),
      () => transferStock(boss, transfer(productId, archived, active, 1), opts),
      () => transferStock(boss, transfer(productId, null, archived, 1), opts),
    ]
    for (const attempt of attempts) {
      const err = await errorOf(attempt())
      expect(err?.code).toBe('DEPOT_ARCHIVED')
      expect(errorText(err!.code, err!.details)).toBe('"Arşiv Depo" deposu arşivde; bu depoya stok hareketi yazılamaz')
    }
    expect(await depotQty(productId, archived)).toBe(0)
    expect(await depotQty(productId, active)).toBe(10)
    expect(await checkStockInvariant(tenant.tenantId, opts)).toEqual([])
  })

  it('depo verilmeyen hareket tek AKTİF depoya gidiyor: arşivli depo sayılmıyor', async () => {
    const other = tenant.products['DY-01']!.id
    await createMovement(boss, move(other, 'PURCHASE', 4), opts)
    expect(await depotQty(other, active)).toBe(4)
  })

  it('yeniden etkinleştirilen depo seçim listesine dönüyor ve hareket kabul ediyor', async () => {
    await restoreDepot(boss, archived, opts)
    expect(await archivedAt(archived)).toBeNull()
    expect((await listDepots(boss, opts)).map((d) => d.name).sort()).toEqual(['Arşiv Depo', 'Açık Depo'].sort())
    await createMovement(boss, move(productId, 'PURCHASE', 2, { depotId: archived }), opts)
    expect(await depotQty(productId, archived)).toBe(2)
    expect(await codeOf(restoreDepot(boss, randomUUID(), opts))).toBe('NOT_FOUND')
  })
})

describe('eşzamanlı işlemler', () => {
  it('iki ayrı deponun aynı anda arşivlenmesi son aktif depo kuralını aşamıyor', async () => {
    const { boss } = await tenantOf('yaris-iki')
    const a = await createDepot(boss, { name: 'A' }, opts)
    const b = await createDepot(boss, { name: 'B' }, opts)
    for (let i = 0; i < 5; i += 1) {
      const results = await Promise.all([codeOf(archiveDepot(boss, a.id, opts)), codeOf(archiveDepot(boss, b.id, opts))])
      expect([...results].sort()).toEqual(['DEPOT_LAST_ACTIVE', 'OK'])
      expect((await listDepots(boss, opts)).length).toBe(1)
      await restoreDepot(boss, a.id, opts)
      await restoreDepot(boss, b.id, opts)
    }
  })

  it('hareket önce: arşiv hareketin bitmesini bekliyor, stoğu görüyor ve reddediyor', async () => {
    const { boss, tenant } = await tenantOf('yaris-hareket')
    const productId = tenant.products['DY-00']!.id
    await createDepot(boss, { name: 'Diğer' }, opts)
    const depot = await createDepot(boss, { name: 'Hedef' }, opts)
    await createMovement(boss, move(productId, 'PURCHASE', 1, { depotId: tenantDepotId(await listDepots(boss, opts), 'Diğer') }), opts)

    let writing: Promise<unknown> | undefined
    let archiving: Promise<string> | undefined
    await admin.client.begin(async (tx) => {
      // Hareket depo satırını okudu (KEY SHARE) ve ürünün stok satırında bekliyor.
      await tx`SELECT 1 FROM current_stock WHERE product_id = ${productId} FOR UPDATE`
      writing = createMovement(boss, move(productId, 'PURCHASE', 6, { depotId: depot.id }), opts)
      await waitFor(async () => {
        const [row] = await admin.client<{ n: number }[]>`
          SELECT count(*)::int AS n FROM pg_stat_activity
           WHERE wait_event_type = 'Lock' AND query ILIKE '%current_stock%' AND pid <> pg_backend_pid()`
        return row!.n > 0
      }, 'hareket stok satırında bekliyor')
      // Arşiv beklemeden biterse (kilit yoksa) test asıl beklentide kırmızı yansın,
      // zaman aşımında değil.
      let settled = false
      archiving = codeOf(archiveDepot(boss, depot.id, opts)).finally(() => {
        settled = true
      })
      await waitFor(async () => settled || (await someoneWaitsOnDepots()), 'arşiv depo satırında bekliyor')
    })

    await writing
    expect(await archiving).toBe('DEPOT_HAS_STOCK')
    expect(await archivedAt(depot.id)).toBeNull()
    expect(await depotQty(productId, depot.id)).toBe(6)
  })

  it('arşiv önce: hareket arşivin bitmesini bekliyor ve reddediliyor; arşivli depoya stok yazılmıyor', async () => {
    const { boss, tenant } = await tenantOf('yaris-arsiv')
    const productId = tenant.products['DY-00']!.id
    await createDepot(boss, { name: 'Diğer' }, opts)
    const depot = await createDepot(boss, { name: 'Hedef' }, opts)

    let writing: Promise<string> | undefined
    await admin.client.begin(async (tx) => {
      // Arşivin aldığı kilit ve yazdığı işaret, henüz commit edilmemiş.
      await tx`SELECT 1 FROM depots WHERE id = ${depot.id} FOR UPDATE`
      await tx`UPDATE depots SET archived_at = now() WHERE id = ${depot.id}`
      let settled = false
      writing = codeOf(createMovement(boss, move(productId, 'PURCHASE', 6, { depotId: depot.id }), opts)).finally(() => {
        settled = true
      })
      await waitFor(async () => settled || (await someoneWaitsOnLock()), 'hareket depo satırında bekliyor')
    })

    expect(await writing).toBe('DEPOT_ARCHIVED')
    expect(await depotQty(productId, depot.id)).toBe(0)
    expect(await checkStockInvariant(tenant.tenantId, opts)).toEqual([])
  })
})

async function unassignedQty(productId: string): Promise<number> {
  const [row] = await admin.client<{ q: string }[]>`
    SELECT COALESCE(SUM(delta), 0)::text AS q FROM stock_movements
     WHERE product_id = ${productId} AND depot_id IS NULL`
  return Number(row!.q)
}

/**
 * Hareketi depo kararından SONRA, ürünün stok satırı kilidinde bekletir ve o
 * sırada `during`'i çalıştırır. Kapı depoyu ürün kilidinden önce çözüyor: bekleyen
 * hareket kararını vermiş, henüz yazmamış durumda.
 */
async function whileMovementWaits(productId: string, start: () => Promise<unknown>, during: () => Promise<void>) {
  let writing: Promise<unknown> | undefined
  await admin.client.begin(async (tx) => {
    await tx`SELECT 1 FROM current_stock WHERE product_id = ${productId} FOR UPDATE`
    writing = start()
    await waitFor(async () => {
      const [row] = await admin.client<{ n: number }[]>`
        SELECT count(*)::int AS n FROM pg_stat_activity
         WHERE wait_event_type = 'Lock' AND query ILIKE '%current_stock%' AND pid <> pg_backend_pid()`
      return row!.n > 0
    }, 'hareket stok satırında bekliyor')
    await during()
  })
  return writing
}

/**
 * Depo açma ve etkinleştirme, depo VERİLMEYEN hareketin kararını ("depo yok /
 * tek depo / çok depo", DAT-23) değiştirebilir. Karar ile yazım arasına giren
 * depo işlemi hareketi karar anındaki duruma göre yazdırıyor; hiçbir durumda
 * arşivli depoya stok yazılmıyor ve depolar + atanmamış = toplam (DAT-21) bozulmuyor.
 */
describe('depo açma ve etkinleştirme ile depo verilmeyen hareketin yarışı', () => {
  it('deposuz işletme: hareket atanmamış yazılıyor, o sırada açılan ilk depoya stok düşmüyor', async () => {
    const { boss, tenant } = await tenantOf('yaris-ilk-depo')
    const productId = tenant.products['DY-00']!.id
    await createMovement(boss, move(productId, 'PURCHASE', 3), opts)

    let first: { id: string } | undefined
    await whileMovementWaits(
      productId,
      () => createMovement(boss, move(productId, 'PURCHASE', 5), opts),
      async () => {
        first = await createDepot(boss, { name: 'İlk Depo' }, opts)
      },
    )

    expect(await unassignedQty(productId)).toBe(8)
    expect(await depotQty(productId, first!.id)).toBe(0)
    expect(await checkStockInvariant(tenant.tenantId, opts)).toEqual([])
    // Sonraki hareket artık tek depoya gidiyor; atanmamış stok yerinde.
    await createMovement(boss, move(productId, 'PURCHASE', 2), opts)
    expect(await depotQty(productId, first!.id)).toBe(2)
    expect(await unassignedQty(productId)).toBe(8)
  })

  it('tek depolu işletme: hareket seçtiği depoya yazılıyor, o sırada açılan ikinci depoya değil', async () => {
    const { boss, tenant } = await tenantOf('yaris-ikinci-depo')
    const productId = tenant.products['DY-00']!.id
    const only = await createDepot(boss, { name: 'Tek' }, opts)
    await createMovement(boss, move(productId, 'PURCHASE', 3), opts)

    let second: { id: string } | undefined
    await whileMovementWaits(
      productId,
      () => createMovement(boss, move(productId, 'PURCHASE', 5), opts),
      async () => {
        second = await createDepot(boss, { name: 'İkinci' }, opts)
      },
    )

    expect(await depotQty(productId, only.id)).toBe(8)
    expect(await depotQty(productId, second!.id)).toBe(0)
    expect(await unassignedQty(productId)).toBe(0)
    expect(await checkStockInvariant(tenant.tenantId, opts)).toEqual([])
    expect(await codeOf(createMovement(boss, move(productId, 'PURCHASE', 1), opts))).toBe('DEPOT_REQUIRED')
  })

  it('etkinleştirme: hareket seçtiği aktif depoya yazılıyor, o sırada etkinleşen depoya değil', async () => {
    const { boss, tenant } = await tenantOf('yaris-etkin')
    const productId = tenant.products['DY-00']!.id
    const active = await createDepot(boss, { name: 'Açık' }, opts)
    const sleeping = await createDepot(boss, { name: 'Uyuyan' }, opts)
    await archiveDepot(boss, sleeping.id, opts)
    await createMovement(boss, move(productId, 'PURCHASE', 3), opts)

    await whileMovementWaits(
      productId,
      () => createMovement(boss, move(productId, 'PURCHASE', 5), opts),
      async () => {
        await restoreDepot(boss, sleeping.id, opts)
      },
    )

    expect(await depotQty(productId, active.id)).toBe(8)
    expect(await depotQty(productId, sleeping.id)).toBe(0)
    expect(await unassignedQty(productId)).toBe(0)
    expect(await checkStockInvariant(tenant.tenantId, opts)).toEqual([])
    expect(await codeOf(createMovement(boss, move(productId, 'PURCHASE', 1), opts))).toBe('DEPOT_REQUIRED')
  })

  it('etkinleştirme + arşiv: kendiliğinden seçilen depo, hareket yazılmadan arşivlenemiyor', async () => {
    const { boss, tenant } = await tenantOf('yaris-etkin-arsiv')
    const productId = tenant.products['DY-00']!.id
    const chosen = await createDepot(boss, { name: 'Seçilen' }, opts)
    const sleeping = await createDepot(boss, { name: 'Uyuyan' }, opts)
    await archiveDepot(boss, sleeping.id, opts)
    // Ürünün stok satırı oluşsun; stok başka üründe değil, sıfırlanıyor ki depo boş kalsın.
    await createMovement(boss, move(productId, 'PURCHASE', 1), opts)
    await createMovement(boss, move(productId, 'SALE', 1), opts)

    let archiving: Promise<string> | undefined
    await whileMovementWaits(
      productId,
      () => createMovement(boss, move(productId, 'PURCHASE', 5), opts),
      async () => {
        // Etkinleştirme "son aktif depo" engelini kaldırıyor; geriye yalnız depo kilidi kalıyor.
        await restoreDepot(boss, sleeping.id, opts)
        let settled = false
        archiving = codeOf(archiveDepot(boss, chosen.id, opts)).finally(() => {
          settled = true
        })
        await waitFor(async () => settled || (await someoneWaitsOnDepots()), 'arşiv depo satırında bekliyor')
      },
    )

    expect(await archiving).toBe('DEPOT_HAS_STOCK')
    expect(await archivedAt(chosen.id)).toBeNull()
    expect(await depotQty(productId, chosen.id)).toBe(5)
    expect(await checkStockInvariant(tenant.tenantId, opts)).toEqual([])
  })

  it('tek depo okunduktan sonra arşivlenirse hareket reddediliyor; atanmamış stoğa da yazılmıyor', async () => {
    const { boss, tenant } = await tenantOf('yaris-okuma-arsiv')
    const productId = tenant.products['DY-00']!.id
    const chosen = await createDepot(boss, { name: 'Seçilen' }, opts)
    const sleeping = await createDepot(boss, { name: 'Uyuyan' }, opts)
    await archiveDepot(boss, sleeping.id, opts)

    let writing: Promise<string> | undefined
    await admin.client.begin(async (tx) => {
      // Arşivin kilidi alınmış: hareket aktif depo listesini (kilitsiz) okuyup tek
      // depoyu görüyor, sonra o deponun satırında bekliyor.
      await tx`SELECT 1 FROM depots WHERE id = ${chosen.id} FOR UPDATE`
      let settled = false
      writing = codeOf(createMovement(boss, move(productId, 'PURCHASE', 5), opts)).finally(() => {
        settled = true
      })
      await waitFor(async () => settled || (await someoneWaitsOnLock()), 'hareket depo satırında bekliyor')
      await tx`UPDATE depots SET archived_at = NULL WHERE id = ${sleeping.id}`
      await tx`UPDATE depots SET archived_at = now() WHERE id = ${chosen.id}`
    })

    expect(await writing).toBe('DEPOT_ARCHIVED')
    expect(await depotQty(productId, chosen.id)).toBe(0)
    expect(await depotQty(productId, sleeping.id)).toBe(0)
    expect(await unassignedQty(productId)).toBe(0)
    expect(await checkStockInvariant(tenant.tenantId, opts)).toEqual([])
  })
})

const tenantDepotId = (list: { id: string; name: string }[], name: string) => list.find((d) => d.name === name)!.id

describe('dosya aktarımında arşivli depo', () => {
  const csv = (lines: string[]) => new Uint8Array(Buffer.from(lines.join('\n'), 'utf8'))
  const INVENTORY_HEADER = 'Malzeme Kodu;Malzeme Açıklaması;Ambar;Envanter Miktarı;Birim'
  const RECEIPT_HEADER = 'Stok Kodu;Ürün Adı;Birim;Gelen Miktar;Ambar'

  async function inventoryPreview(boss: Actor, lines: string[]) {
    const file = await parseInventoryFile(csv([INVENTORY_HEADER, ...lines]), 'depo.csv')
    const { runId } = await startInventoryRun(
      boss,
      { fileName: 'depo.csv', fileBytes: 100, totalRows: file.rows.length, columns: file.columns, unreadColumns: [] },
      opts,
    )
    await appendInventoryRows(boss, runId, { rows: file.rows }, opts)
    return { runId, preview: await finalizeInventoryPreview(boss, runId, opts) }
  }

  async function receiptPreview(boss: Actor, lines: string[]) {
    const file = await parseProductFile(csv([RECEIPT_HEADER, ...lines]), 'kabul.csv')
    const { runId } = await startImportRun(
      boss,
      { fileName: 'kabul.csv', fileBytes: 100, totalRows: file.rows.length, columns: file.columns },
      opts,
    )
    await appendImportRows(boss, runId, { rows: file.rows }, opts)
    return { runId, preview: await finalizeImportPreview(boss, runId, {}, opts) }
  }

  async function drain(step: () => Promise<{ status: string }>) {
    for (let i = 0; i < 100; i += 1) {
      const progress = await step()
      if (progress.status !== 'RUNNING') return progress
    }
    throw new Error('aktarım kapanmadı')
  }

  it('Envanteri Güncelle: arşivli depo adı sessizce etkinleşmiyor ve yeniden açılmıyor; stok yazılmıyor', async () => {
    const { boss, tenant } = await tenantOf('dosya-env')
    await createDepot(boss, { name: 'Merkez' }, opts)
    const old = await createDepot(boss, { name: 'Eski Depo' }, opts)
    await archiveDepot(boss, old.id, opts)

    const sku = `ENV-${randomUUID().slice(0, 6)}`
    const { runId, preview } = await inventoryPreview(boss, [`${sku};Arşivli Depo Ürünü;eski  depo;7;AD`])
    expect(preview.counts.noDepot).toBe(1)
    expect(preview.depots).toEqual([])
    expect(preview.noDepot[0]?.message).toContain('"Eski Depo" deposu arşivde')

    await beginInventoryRun(boss, runId, {}, opts)
    expect((await drain(() => processInventoryChunk(boss, runId, opts))).status).toBe('DONE')
    expect(await archivedAt(old.id)).not.toBeNull()
    expect(await depotCount(tenant.tenantId)).toBe(2)
    const [moved] = await admin.client<{ n: number }[]>`
      SELECT count(*)::int AS n FROM stock_movements WHERE import_run_id = ${runId}`
    expect(moved!.n).toBe(0)
    expect((await inventoryRunReport(boss, runId, opts))[0]?.message).toContain('arşivde')
  })

  it('Mal Kabul: arşivli depo adı önizlemede bildiriliyor; ürün yazılıyor, stok eklenmiyor', async () => {
    const { boss, tenant } = await tenantOf('dosya-kabul')
    await createDepot(boss, { name: 'Merkez' }, opts)
    const old = await createDepot(boss, { name: 'Eski Depo' }, opts)
    await archiveDepot(boss, old.id, opts)

    const sku = `KBL-${randomUUID().slice(0, 6)}`
    const { runId, preview } = await receiptPreview(boss, [`${sku};Kabul Ürünü;Adet;5;ESKİ DEPO`])
    expect(preview.receipt).toMatchObject({ rows: 0, noDepotRows: 1, depots: [] })

    await beginImportRun(boss, runId, {}, opts)
    expect((await drain(() => processImportChunk(boss, runId, opts))).status).toBe('DONE')
    expect(await archivedAt(old.id)).not.toBeNull()
    expect(await depotCount(tenant.tenantId)).toBe(2)
    const [moved] = await admin.client<{ n: number }[]>`
      SELECT count(*)::int AS n FROM stock_movements WHERE import_run_id = ${runId}`
    expect(moved!.n).toBe(0)
    expect((await importRunReport(boss, runId, opts))[0]?.message).toContain('"Eski Depo" deposu arşivde')
  })

  it('önizlemeden sonra arşivlenen depo: yazma kapısı reddediyor, rapor nedeni söylüyor', async () => {
    const { boss, tenant } = await tenantOf('dosya-yaris')
    await createDepot(boss, { name: 'Merkez' }, opts)
    const target = await createDepot(boss, { name: 'Şube' }, opts)

    const sku = `YRS-${randomUUID().slice(0, 6)}`
    const { runId, preview } = await inventoryPreview(boss, [`${sku};Yarış Ürünü;Şube;7;AD`])
    expect(preview.counts.noDepot).toBe(0)
    await archiveDepot(boss, target.id, opts)

    await beginInventoryRun(boss, runId, {}, opts)
    await drain(() => processInventoryChunk(boss, runId, opts))
    const [moved] = await admin.client<{ n: number }[]>`
      SELECT count(*)::int AS n FROM stock_movements WHERE import_run_id = ${runId}`
    expect(moved!.n).toBe(0)
    expect(await archivedAt(target.id)).not.toBeNull()
    expect((await inventoryRunReport(boss, runId, opts))[0]?.message).toContain('arşivde')
    expect(await checkStockInvariant(tenant.tenantId, opts)).toEqual([])
  })
})

describe('yetki ve kiracı izolasyonu', () => {
  it('çalışan depo yönetemiyor', async () => {
    const { boss, staff } = await tenantOf('yetki')
    const depot = await createDepot(boss, { name: 'Depo' }, opts)
    for (const call of [
      () => listManagedDepots(staff, opts),
      () => createDepot(staff, { name: 'Çalışan Deposu' }, opts),
      () => renameDepot(staff, depot.id, { name: 'Başka' }, opts),
      () => archiveDepot(staff, depot.id, opts),
      () => restoreDepot(staff, depot.id, opts),
    ]) {
      expect(await codeOf(call())).toBe('FORBIDDEN')
    }
    // Çalışan seçim listesini görmeye devam ediyor (hareket formu).
    expect((await listDepots(staff, opts)).map((d) => d.name)).toEqual(['Depo'])
  })

  it('başka işletmenin deposu görünmüyor, değiştirilemiyor; adı bu işletmede serbest', async () => {
    const { boss } = await tenantOf('kiraci-a')
    const { boss: stranger } = await tenantOf('kiraci-b')
    const mine = await createDepot(boss, { name: 'Ortak Ad' }, opts)
    await createDepot(boss, { name: 'İkinci' }, opts)

    expect(await listManagedDepots(stranger, opts)).toEqual([])
    expect(await codeOf(renameDepot(stranger, mine.id, { name: 'Ele Geçti' }, opts))).toBe('NOT_FOUND')
    expect(await codeOf(archiveDepot(stranger, mine.id, opts))).toBe('NOT_FOUND')
    expect(await codeOf(restoreDepot(stranger, mine.id, opts))).toBe('NOT_FOUND')
    // Tekillik işletme içinde: aynı ad başka işletmede açılabiliyor.
    expect((await createDepot(stranger, { name: 'Ortak Ad' }, opts)).name).toBe('Ortak Ad')
    expect((await listManagedDepots(boss, opts)).find((d) => d.id === mine.id)).toMatchObject({
      name: 'Ortak Ad',
      archivedAt: null,
    })
  })
})
