'use server'

import {
  type ImportRunChangesPage,
  type ImportRunProgress,
  type ImportRunReportRow,
  type InventoryRunPreview,
  appendInventoryRows,
  beginInventoryRun,
  cancelInventoryRun,
  discardInventoryPreview,
  finalizeInventoryPreview,
  inventoryRunChanges,
  inventoryRunReport,
  processInventoryChunk,
  startInventoryRun,
} from '@stok/core'
import { type ActionResult, guarded } from '@/server/import-action'

/**
 * ============================================================================
 * T219 — ENVANTERİ GÜNCELLE: SUNUCU EYLEMLERİ
 *
 * Ürün aktarımının eylemleriyle aynı ince kapı (`urunler/aktar/actions.ts`):
 * dosya sunucuya gelmiyor, yalnız tanınan beş sütunun hücreleri parça parça
 * geliyor. Yetki core'da (`count:approve`, yeni ürün varsa onayda ayrıca
 * `product:create`); burada yalnız oturum aktöre çevriliyor.
 *
 * "YENİ SAYIM" ONAYI SUNUCUDA. Aynı içerik daha önce uygulandıysa
 * `beginInventoryRun` `confirmNewCount` olmadan başlamıyor; ekrandaki onay
 * kutusu yalnız bu bayrağı taşıyor. Kutu atlanarak doğrudan istek
 * gönderilse de kural aynı.
 * ============================================================================
 */

export async function startInventoryAction(meta: unknown): Promise<ActionResult<{ runId: string }>> {
  return guarded('inventory start', (actor, db) => startInventoryRun(actor, meta, { db }))
}

export async function appendInventoryRowsAction(
  runId: string,
  rows: unknown,
): Promise<ActionResult<{ received: number; total: number }>> {
  return guarded('inventory append', (actor, db) => appendInventoryRows(actor, runId, { rows }, { db }))
}

/**
 * Önizleme: ürün, depo ve stok verisine HİÇBİR ŞEY yazılmıyor. `priceOptions`
 * fiyat seçim kutuları (PRD-26, PRC-16); doğrulama core'da (katı şema).
 */
export async function previewInventoryAction(
  runId: string,
  priceOptions?: unknown,
): Promise<ActionResult<InventoryRunPreview>> {
  return guarded('inventory preview', (actor, db) =>
    finalizeInventoryPreview(actor, runId, { db, previewOptions: priceOptions ?? {} }),
  )
}

/**
 * Onay. Depolar ve yeni ürünler ancak buradan sonra açılıyor. Girdi: yeni sayım
 * onayı, önizlemenin fiyat seçenekleri ve, bir seçenek açıksa, ikinci onay
 * penceresinin önizleme kimliği. Sunucu hepsini kayıttaki önizlemeyle karşılaştırıyor.
 */
export async function beginInventoryAction(runId: string, input?: unknown): Promise<ActionResult<ImportRunProgress>> {
  return guarded('inventory begin', (actor, db) => beginInventoryRun(actor, runId, input ?? {}, { db }))
}

export async function processInventoryChunkAction(runId: string): Promise<ActionResult<ImportRunProgress>> {
  return guarded('inventory chunk', (actor, db) => processInventoryChunk(actor, runId, { db }))
}

export async function cancelInventoryAction(runId: string): Promise<ActionResult<ImportRunProgress>> {
  return guarded('inventory cancel', (actor, db) => cancelInventoryRun(actor, runId, { db }))
}

/** "Eşleştirmeyi değiştir" (T229): yalnız önizlemedeki kaydı bırakır; çalışan aktarıma dokunmaz. */
export async function discardInventoryPreviewAction(runId: string): Promise<ActionResult<ImportRunProgress>> {
  return guarded('inventory discard', (actor, db) => discardInventoryPreview(actor, runId, { db }))
}

/** Sonuç ekranındaki ilk sorunlu satırlar; tamamı rapor dosyasında. */
export async function inventoryReportAction(runId: string): Promise<ActionResult<ImportRunReportRow[]>> {
  return guarded('inventory report', (actor, db) => inventoryRunReport(actor, runId, { db, limit: 50 }))
}

/** Sonuçtaki "Kaydedilen değişiklikler" (T304); kural `importChangesAction` ile aynı, yetki `count:approve`. */
export async function inventoryChangesAction(runId: string, offset: number): Promise<ActionResult<ImportRunChangesPage>> {
  return guarded('inventory changes', (actor, db) => inventoryRunChanges(actor, runId, offset, { db }))
}
