import { randomUUID } from 'node:crypto'
import { parseInventoryFile } from '@stok/core/inventory-file'
import { closeAppDb } from '@stok/db'
import { TEST_PASSWORD, type TestTenant, seedTestTenant, testAdminDb } from '@stok/db/testing'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { startSession } from '@/server/session'
import { resetCookieJar } from '@/test/cookie-jar'
import { TEST_DB_NAME } from '@/test/db-name'
import {
  appendInventoryRowsAction,
  beginInventoryAction,
  inventoryReportAction,
  previewInventoryAction,
  processInventoryChunkAction,
  startInventoryAction,
} from './actions'

/**
 * ============================================================================
 * T219 — ENVANTERİ GÜNCELLE EYLEMLERİ, GERÇEK OTURUM VE GERÇEK VERİTABANIYLA
 *
 * Satır kuralları core'da (`inventory-runs.test.ts`). Burada sınanan kapı:
 * oturum aktöre dönüşüyor mu, akış eylemler üzerinden yürüyor mu, ekrandaki
 * "yeni sayım" onayı sunucuya gerçekten taşınıyor mu (taşınmasaydı aynı
 * dosya ya hiç uygulanamaz ya da onaysız uygulanırdı).
 * ============================================================================
 */
const admin = testAdminDb(TEST_DB_NAME)
let tenant: TestTenant

beforeAll(async () => {
  tenant = await seedTestTenant(admin.db, 'envantereylem')
})

afterAll(async () => {
  await admin.client.end()
  await closeAppDb()
})

async function login(email: string) {
  resetCookieJar()
  await startSession(email, TEST_PASSWORD)
}

function unwrap<T>(result: { ok: true; value: T } | { ok: false; error: string }): T {
  if (!result.ok) throw new Error(`eylem hata döndü: ${result.error}`)
  return result.value
}

const HEADER = 'Malzeme Kodu;Malzeme Adı;Ambar;Envanter Miktarı;Birim;Ortalama Değer'

/**
 * Ekranın yaptığı gibi: yeni depo kutusu işaretli önizleme (B4) ve başlatmada o
 * önizlemenin kimliği. Onaysız yol core'daki B4 testlerinde.
 */
const depotConsent = new Map<string, { createNewDepots: true; depotConfirmation: string }>()

/** Tarayıcının yaptığı: dosyayı oku, satırları gönder, önizle. */
async function upload(lines: string[], fileName = 'envanter.csv') {
  const file = await parseInventoryFile(new Uint8Array(Buffer.from([HEADER, ...lines].join('\n'), 'utf8')), fileName)
  const { runId } = unwrap(
    await startInventoryAction({
      fileName,
      fileBytes: 100,
      totalRows: file.rows.length,
      columns: file.columns,
      unreadColumns: file.unreadColumns,
    }),
  )
  unwrap(await appendInventoryRowsAction(runId, file.rows))
  const preview = unwrap(await previewInventoryAction(runId, { createNewDepots: true }))
  depotConsent.set(runId, { createNewDepots: true, depotConfirmation: preview.previewToken })
  return { runId, preview }
}

async function drain(runId: string, confirmNewCount?: boolean) {
  let progress = unwrap(await beginInventoryAction(runId, { confirmNewCount, ...depotConsent.get(runId) }))
  while (progress.status === 'RUNNING') progress = unwrap(await processInventoryChunkAction(runId))
  return progress
}

describe('envanter eylemleri', () => {
  it('yükle → önizle → uygula → rapor eylemler üzerinden yürüyor; fiyat sütunu okunmuyor', async () => {
    await login(tenant.adminEmail)
    const sku = `EV-${randomUUID().slice(0, 8)}`
    const { runId, preview } = await upload([
      `${sku};Eylem Kalemi;Eylem Merkez;10;AD;12,50`,
      `${sku};Eylem Kalemi;Eylem Şube;20;AD;12,50`,
      `${sku}-B;Boş Miktarlı;Eylem Merkez;;AD;1`,
    ])
    // PRD-26 Dilim 2, K4: boş miktar hata değil; stok değişmez, yeni ürün yine açılır.
    expect(preview.counts).toMatchObject({ newProducts: 2, create: 3, error: 0, emptyQty: 1, increase: 2 })
    expect(preview.depots).toEqual([
      { name: 'Eylem Merkez', isNew: true },
      { name: 'Eylem Şube', isNew: true },
    ])
    expect(preview.notices.join(' ')).toContain('Ortalama Değer')
    expect(preview.newDepots).toEqual({
      names: ['Eylem Merkez', 'Eylem Şube'],
      opens: ['Eylem Merkez', 'Eylem Şube'],
      skippedRows: 0,
      confirmed: true,
    })

    // B4: eyleme elle gönderilen onay, önizlemenin kimliği olmadan depo açtırmıyor.
    const refused = await beginInventoryAction(runId, { createNewDepots: true })
    expect(refused.ok ? '' : refused.error).toContain('onaylanmadı')

    const progress = await drain(runId)
    expect(progress).toMatchObject({ status: 'DONE', rows: { created: 3, invalid: 0 } })
    const report = unwrap(await inventoryReportAction(runId))
    expect(report.map((r) => r.rowNumber)).toEqual([])

    const [product] = await admin.client<{ purchase: string | null; sale: string | null }[]>`
      SELECT purchase_price::text AS purchase, sale_price::text AS sale FROM products
       WHERE tenant_id = ${tenant.tenantId} AND sku = ${sku}`
    expect(product).toEqual({ purchase: null, sale: null })
  })

  it('aynı içerik: onaysız başlamıyor, ekrandaki onayla başlıyor', async () => {
    await login(tenant.adminEmail)
    const sku = `RP-${randomUUID().slice(0, 8)}`
    const first = await upload([`${sku};Tekrar Kalemi;Eylem Merkez;5;AD;1`], 'sayim-1.csv')
    await drain(first.runId)

    // Arada stok değişti: aynı dosya yeniden yazılacak bir fark taşıyor.
    const second = await upload([`${sku};Tekrar Kalemi;Eylem Merkez;8;AD;1`], 'sayim-2.csv')
    await drain(second.runId)

    const again = await upload([`${sku};Tekrar Kalemi;Eylem Merkez;5;AD;1`], 'sayim-1-kopya.csv')
    expect(again.preview.repeatOf).toMatchObject({ fileName: 'sayim-1.csv' })

    const refused = await beginInventoryAction(again.runId)
    expect(refused.ok).toBe(false)
    expect(refused.ok ? '' : refused.error).toContain('daha önce uygulandı')

    const progress = await drain(again.runId, true)
    expect(progress).toMatchObject({ status: 'DONE', rows: { updated: 1 } })
  })

  it('fiyat seçenekleri eylemden taşınıyor; açık seçenek ekrandaki onay kimliği olmadan başlamıyor (PRD-26)', async () => {
    await login(tenant.adminEmail)
    const sku = `FY-${randomUUID().slice(0, 8)}`
    const header = 'Malzeme Kodu;Malzeme Adı;Envanter Miktarı;Birim;Alış Fiyatı'
    const read = async (line: string, fileName: string) => {
      const file = await parseInventoryFile(new Uint8Array(Buffer.from([header, line].join('\n'), 'utf8')), fileName)
      const { runId } = unwrap(
        await startInventoryAction({ fileName, fileBytes: 1, totalRows: 1, columns: file.columns, unreadColumns: [] }),
      )
      unwrap(await appendInventoryRowsAction(runId, file.rows))
      return runId
    }
    const created = await read(`${sku};Fiyat Kalemi;3;AD;10`, 'fiyat-1.csv')
    unwrap(await previewInventoryAction(created))
    await drain(created)

    const runId = await read(`${sku};Fiyat Kalemi;3;AD;12,50`, 'fiyat-2.csv')
    const options = { updatePurchasePrices: true, updateSalePrices: false }
    const preview = unwrap(await previewInventoryAction(runId, options))
    expect(preview.priceOptions).toEqual(options)
    expect(preview.priceChanges.purchase.changed).toBe(1)

    expect(preview.repeatOf).toMatchObject({ fileName: 'fiyat-1.csv' })
    const refused = await beginInventoryAction(runId, { ...options, confirmNewCount: true })
    expect(refused.ok).toBe(false)
    const price = async () =>
      (
        await admin.client<{ p: string }[]>`
          SELECT purchase_price::text AS p FROM products WHERE tenant_id = ${tenant.tenantId} AND sku = ${sku}`
      )[0]!.p
    expect(await price()).toBe('10.00')

    let progress = unwrap(
      await beginInventoryAction(runId, { ...options, confirmNewCount: true, priceConfirmation: preview.previewToken }),
    )
    while (progress.status === 'RUNNING') progress = unwrap(await processInventoryChunkAction(runId))
    expect(progress.priceUpdated?.purchase).toBe(1)
    expect(await price()).toBe('12.50')
  })

  it('çalışan envanter aktarımı başlatamıyor', async () => {
    await login(tenant.staffEmail)
    const result = await startInventoryAction({
      fileName: 'a.csv',
      fileBytes: 1,
      totalRows: 1,
      columns: ['sku', 'qty', 'depot'],
    })
    expect(result).toEqual({ ok: false, error: 'Bu işlemi gerçekleştirmek için gerekli yetkiye sahip değilsiniz. Yetkileriniz hakkında yöneticinizle iletişime geçebilirsiniz.', retryable: false })
  })

  it('oturumsuz çağrı fırlatmıyor, Türkçe hata dönüyor', async () => {
    resetCookieJar()
    const result = await previewInventoryAction(randomUUID())
    expect(result).toEqual({ ok: false, error: 'Oturum geçersiz, tekrar giriş yapın', retryable: false })
  })
})
