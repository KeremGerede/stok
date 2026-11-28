import type { Db } from '@stok/db'
import type { Actor } from '../authz'
import { type ParsedFile, type PriceUpdateOptions, NO_PRICE_UPDATES } from '../import'
import {
  type ImportRunPreview,
  type ImportRunProgress,
  appendImportRows,
  beginImportRun,
  finalizeImportPreview,
  processImportChunk,
  startImportRun,
} from '../import-runs'

/** Tarayıcının yaptığı gibi: kayıt açar, satırları gönderir, verilen seçeneklerle önizler. */
export async function previewRun(
  actor: Actor,
  file: ParsedFile,
  db: Db,
  prices: PriceUpdateOptions = NO_PRICE_UPDATES,
): Promise<{ runId: string; preview: ImportRunPreview }> {
  const { runId } = await startImportRun(
    actor,
    { fileName: 'fiyat.csv', fileBytes: 1, totalRows: file.rows.length, columns: file.columns },
    { db },
  )
  for (let i = 0; i < file.rows.length; i += 1_000) {
    await appendImportRows(actor, runId, { rows: file.rows.slice(i, i + 1_000) }, { db })
  }
  return { runId, preview: await finalizeImportPreview(actor, runId, prices, { db }) }
}

/** Önizlemeyi kendi seçenekleri ve kimliğiyle onaylar, aktarım kapanana kadar parça ister. */
export async function confirmAndRun(
  actor: Actor,
  runId: string,
  preview: ImportRunPreview,
  db: Db,
): Promise<ImportRunProgress> {
  const on = preview.priceOptions.updatePurchasePrices || preview.priceOptions.updateSalePrices
  await beginImportRun(
    actor,
    runId,
    { ...preview.priceOptions, ...(on ? { priceConfirmation: preview.previewToken } : {}) },
    { db },
  )
  for (let i = 0; i < 1_000; i += 1) {
    const progress = await processImportChunk(actor, runId, { db })
    if (progress.status !== 'RUNNING') return progress
  }
  throw new Error('aktarım kapanmadı')
}

/** Önizle + onayla + uygula: kayıtlı aktarımın bütün yolu (ekranın yaptığı). */
export async function runImport(
  actor: Actor,
  file: ParsedFile,
  db: Db,
  prices: PriceUpdateOptions = NO_PRICE_UPDATES,
): Promise<{ runId: string; preview: ImportRunPreview; progress: ImportRunProgress }> {
  const { runId, preview } = await previewRun(actor, file, db, prices)
  return { runId, preview, progress: await confirmAndRun(actor, runId, preview, db) }
}
