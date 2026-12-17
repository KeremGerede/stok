'use server'

import { type TenantResetCounts, resetTenantData } from '@stok/core'
import { type ActionResult, guarded } from '@/server/import-action'

/**
 * T257, ADR-010 — "Tüm Verileri Temizle". İnce kapı: aktör oturumdan, yetki
 * (`data:reset`, yalnız yönetici) ve zorunlu onay (`confirm: true`) core'da.
 * Ekrandaki kutucuk yalnız onayı taşıyor; istek elle gönderilse de onaysız
 * silme yapılmıyor. Parola, güncel yönetici denetimi ve mükerrer istek koruması
 * da core'da (MK-006). Girdi günlüğe yazılmıyor: `guarded` yalnız beklenmeyen
 * hatayı içeriksiz yazıyor, girdide parola var.
 */
export async function resetDataAction(input: unknown): Promise<ActionResult<TenantResetCounts>> {
  return guarded('data reset', (actor, db) => resetTenantData(actor, input, { db }))
}
