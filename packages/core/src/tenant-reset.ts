import { AppError } from '@stok/shared'
import { type Db, pgErrorCode, withTenant } from '@stok/db'
import { sql } from 'drizzle-orm'
import { z } from 'zod'
import { type Actor, requirePermission } from './authz'
import { parseOrThrow } from './validate'

/**
 * ============================================================================
 * T257, ADR-010 — İŞLETME VERİSİNİ TEMİZLEME ("Tüm Verileri Temizle")
 *
 * Ürünler, barkodlar, stok defteri ve projeksiyonu, fiyat geçmişi, aktarım
 * kayıtları, depolar ve konumlar silinir; işletme, kullanıcılar ve tedarikçiler
 * kalır (tedarikçi eşleşmeleri çözülür). GERİ ALINAMAZ: yedekten yalnız bütün
 * veritabanı geri yüklenebilir, tek işletmenin verisi geri getirilemez.
 *
 * Silmenin kendisi veritabanında, tek transaction'da: `tenant_reset_data()`
 * (migration 0019; rol `stok_reset`, kilit sırası ve kiracı kapsamı orada). Bu
 * fonksiyon yalnız kapı: yetki (`data:reset`, yalnız yönetici), sunucu tarafı
 * onay (`confirm: true`; ekrandaki kutucuk tek başına güvence değil) ve aktörün
 * kendi kiracısı. Kiracı parametre olarak gitmiyor; `withTenant` kuruyor.
 * ============================================================================
 */

const resetSchema = z
  .object({
    // Ekrandaki "Eminim…" kutucuğu. `literal(true)`: eksik, `false` ya da başka
    // bir değer silme yapmaz; istek elle gönderilse de onay gerekir.
    confirm: z.literal(true),
  })
  .strict()

export type TenantResetCounts = Record<string, number>

export async function resetTenantData(
  actor: Actor,
  raw: unknown,
  options: { db?: Db } = {},
): Promise<TenantResetCounts> {
  requirePermission(actor, 'data:reset')
  parseOrThrow(resetSchema, raw)
  try {
    return await withTenant(
      actor.tenantId,
      async (tx) => {
        const [row] = await tx.execute<{ counts: TenantResetCounts }>(
          sql`SELECT public.tenant_reset_data(${actor.userId}::uuid) AS counts`,
        )
        return row!.counts
      },
      options.db,
    )
  } catch (err) {
    const code = pgErrorCode(err)
    if (code === 'SR257') throw new AppError('DATA_RESET_IMPORT_RUNNING', 'import run in progress')
    // Kilit beklemesi doldu (55P03) ya da eşzamanlı işlemle kilitlenme (40P01):
    // transaction geri alındı, hiçbir satır silinmedi; yeniden denenebilir.
    if (code === '55P03' || code === '40P01') throw new AppError('DATA_RESET_BUSY', `reset blocked (${code})`)
    throw err
  }
}
