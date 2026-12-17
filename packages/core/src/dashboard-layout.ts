import { users, withTenant } from '@stok/db'
import { AppError, type DashboardLayout, dashboardLayoutSchema, readDashboardLayout } from '@stok/shared'
import { and, eq } from 'drizzle-orm'
import type { Actor } from './authz'
import type { UserOptions } from './users'
import { parseOrThrow } from './validate'

/**
 * ============================================================================
 * S8 — PANEL DÜZENİ TERCİHİ (K3)
 *
 * Her kullanıcı YALNIZ KENDİ düzenini okur ve yazar. Hedef parametre yok:
 * satır `actor.userId`'den seçiliyor, çağıran yer başka kullanıcıyı
 * hedefleyemiyor (`currentProfile` ile aynı kalıp). Kiracı sınırı iki kat:
 * sorgu `tenant_id`'ye bağlı ve `withTenant` altında RLS başka kiracıyı kesiyor.
 *
 * Yetki istenmiyor: oturumu olan herkes kendi panelini düzenleyebilir.
 * `user:manage` istenseydi çalışan kendi panelini değiştiremezdi; bu alan
 * yetki taşımadığı için (fiyat kartını yetki belirler, tercih değil)
 * yükselme yolu da açmıyor.
 *
 * Yalnız `dashboard_layout` sütunu yazılıyor: rol, bayrak ve parola bu
 * yoldan değişemez.
 * ============================================================================
 */

export async function getDashboardLayout(actor: Actor, options: UserOptions = {}): Promise<DashboardLayout> {
  const rows = await withTenant(
    actor.tenantId,
    (tx) =>
      tx
        .select({ layout: users.dashboardLayout })
        .from(users)
        .where(and(eq(users.tenantId, actor.tenantId), eq(users.id, actor.userId)))
        .limit(1),
    options.db,
  )
  return readDashboardLayout(rows[0]?.layout ?? null)
}

/** Düzeni kaydeder. Geçersiz girdi `VALIDATION_FAILED`; hiçbir şey yazılmaz. */
export async function saveDashboardLayout(
  actor: Actor,
  raw: unknown,
  options: UserOptions = {},
): Promise<DashboardLayout> {
  const layout = parseOrThrow(dashboardLayoutSchema, raw)
  await writeLayout(actor, layout, options)
  return layout
}

/** "Varsayılana dön": kayıt silinir (`null`), panel bugünkü düzenine döner. */
export async function resetDashboardLayout(actor: Actor, options: UserOptions = {}): Promise<void> {
  await writeLayout(actor, null, options)
}

async function writeLayout(actor: Actor, layout: DashboardLayout | null, options: UserOptions) {
  const rows = await withTenant(
    actor.tenantId,
    (tx) =>
      tx
        .update(users)
        .set({ dashboardLayout: layout })
        .where(and(eq(users.tenantId, actor.tenantId), eq(users.id, actor.userId)))
        .returning({ id: users.id }),
    options.db,
  )
  // Satır yoksa oturum silinmiş bir kullanıcıya ait; sessizce geçseydi ekran
  // "kaydedildi" derdi.
  if (rows.length === 0) throw new AppError('NOT_FOUND', 'user not found', { userId: actor.userId })
}
