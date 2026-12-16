'use server'

import {
  type ImportRunChangesPage,
  type ImportRunPreview,
  type ImportRunProgress,
  type ImportRunReportRow,
  appendImportRows,
  beginImportRun,
  cancelImportRun,
  discardImportPreview,
  finalizeImportPreview,
  importRunChanges,
  importRunReport,
  processImportChunk,
  startImportRun,
} from '@stok/core'
import { type ActionResult, guarded } from '@/server/import-action'

/**
 * ============================================================================
 * T23 / T171 — TOPLU AKTARIM SUNUCU EYLEMLERİ
 *
 * DOSYA SUNUCUYA GELMİYOR (T171, T1-A). Tarayıcı dosyayı kendi içinde
 * çözümlüyor ve yalnız hücre metinlerini küçük parçalar halinde gönderiyor:
 * 100 MB'lık bir Excel dosyası (çoğu görsel) ne istek gövdesi sınırına ne de
 * sunucu belleğine sığar. Sunucu her parçayı şemayla sınırlıyor; önizleme ve
 * yazma kararlarını istemciye hiç sormadan kendisi veriyor.
 *
 * Akış: başlat → satır ekle (parça parça) → önizle → onayla → parça işle
 * (tekrar tekrar) → iptal ya da tamam → rapor. Aktarımın durumu
 * veritabanındaki kayıtta (`import_runs`); bu eylemler yalnız ince bir kapı.
 *
 * BU EKRAN JAVASCRIPT GEREKTİRİYOR. Bilinçli istisna: uygulamanın geri kalanı
 * JavaScript kapalıyken de çalışıyor çünkü depodaki eski Android tarayıcılarda
 * barkod okutuluyor. Toplu aktarma ise kurulum günü, masa başında, gerçek bir
 * bilgisayarda yapılan bir iş.
 * ============================================================================
 */

/** Aktarım kaydını açar. Dosyanın kendisi değil, tarayıcının okuduğu özet geliyor. */
export async function startImportAction(meta: unknown): Promise<ActionResult<{ runId: string }>> {
  return guarded('import start', (actor, db) => startImportRun(actor, meta, { db }))
}

export async function appendImportRowsAction(
  runId: string,
  rows: unknown,
): Promise<ActionResult<{ received: number; total: number }>> {
  return guarded('import append', (actor, db) => appendImportRows(actor, runId, { rows }, { db }))
}

/**
 * Önizleme: ürün ve stok verisine HİÇBİR ŞEY yazılmıyor. `priceOptions` fiyat
 * seçim kutuları (T224, PRC-16); seçenek değişince önizleme yeniden hesaplanıyor.
 * Doğrulama core'da (katı şema): burada ayrıca yapılsaydı iki kural ayrışırdı.
 */
export async function previewImportAction(
  runId: string,
  priceOptions?: unknown,
): Promise<ActionResult<ImportRunPreview>> {
  return guarded('import preview', (actor, db) => finalizeImportPreview(actor, runId, priceOptions ?? {}, { db }))
}

/**
 * Onay: önizlemenin seçenekleri ve, bir fiyat seçeneği açıksa, ikinci onay
 * penceresinden gelen önizleme kimliği (`priceConfirmation`). Sunucu ikisini
 * kayıttaki önizlemeyle karşılaştırıyor; pencere atlanırsa aktarım başlamıyor.
 */
export async function beginImportAction(runId: string, input?: unknown): Promise<ActionResult<ImportRunProgress>> {
  return guarded('import begin', (actor, db) => beginImportRun(actor, runId, input ?? {}, { db }))
}

/** Birkaç saniyelik satır grubu; istemci aktarım kapanana kadar çağırıyor. */
export async function processImportChunkAction(runId: string): Promise<ActionResult<ImportRunProgress>> {
  return guarded('import chunk', (actor, db) => processImportChunk(actor, runId, { db }))
}

export async function cancelImportAction(runId: string): Promise<ActionResult<ImportRunProgress>> {
  return guarded('import cancel', (actor, db) => cancelImportRun(actor, runId, { db }))
}

/**
 * "Eşleştirmeyi değiştir" (T229): yalnız önizlemedeki kaydı bırakır. İptal eylemi
 * kullanılsaydı başka sekmede başlamış bir aktarım yarıda kesilirdi.
 */
export async function discardImportPreviewAction(runId: string): Promise<ActionResult<ImportRunProgress>> {
  return guarded('import discard', (actor, db) => discardImportPreview(actor, runId, { db }))
}

/** Sonuç ekranındaki ilk sorunlu satırlar; tamamı rapor dosyasında. */
export async function importReportAction(runId: string): Promise<ActionResult<ImportRunReportRow[]>> {
  return guarded('import report', (actor, db) => importRunReport(actor, runId, { db, limit: 50 }))
}

/**
 * Sonuçtaki "Kaydedilen değişiklikler": aktarımın defter ve geçmiş kayıtlarına
 * gerçekten yazdığı değişiklikler, 100 ürünlük sayfalar (T304). Fiyat süzgeci core'da.
 */
export async function importChangesAction(runId: string, offset: number): Promise<ActionResult<ImportRunChangesPage>> {
  return guarded('import changes', (actor, db) => importRunChanges(actor, runId, offset, { db }))
}
