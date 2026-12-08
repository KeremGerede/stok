import { type Db, depots, isUniqueViolation, stockMovements, withTenant } from '@stok/db'
import { AppError } from '@stok/shared'
import { and, asc, eq, isNull, sql } from 'drizzle-orm'
import { z } from 'zod'
import { type Actor, requirePermission } from './authz'
import { depotKeys, depotNameIssue, depotNameOf } from './depot-keys'

/**
 * ============================================================================
 * T226 — DEPO YÖNETİMİ
 *
 * Depo bugüne kadar yalnız dosya aktarımıyla açılıyordu (`resolveRunDepots`);
 * dosyadaki yanlış bir Ambar hücresi kalıcı bir depo bırakıyordu. Burası elle
 * açma, yeniden adlandırma, arşivleme ve yeniden etkinleştirme.
 *
 * SİLME YOK. Geçmiş hareketler `depot_id` ile depoya bağlı; defter append-only
 * (INV-2). Arşivli depo ad tekilliğinde kalıyor ve geçmişte adıyla görünüyor.
 *
 * ARŞİV KURALI BURADA, HAREKET REDDİ YAZMA KAPISINDA (`movements.ts`,
 * `resolveDepot`). İkisi aynı depo satırı kilidinde buluşuyor:
 *
 *   hareket   depo satırı FOR KEY SHARE  → arşivliyse DEPOT_ARCHIVED
 *   arşiv     depo satırı FOR UPDATE     → sonra stok sayımı → sonra işaret
 *
 * Kilit olmasaydı arşiv "stok yok" dedikten sonra araya giren hareket arşivli
 * depoya stok yazardı; yabancı anahtar yalnız satırın varlığına bakıyor.
 *
 * KİLİT SIRASI. Arşiv önce işletmenin AKTİF depolarını kimlik sırasıyla
 * `FOR NO KEY UPDATE` kilitliyor (iki ayrı deponun aynı anda arşivlenmesi "son
 * aktif depo" kuralını aşamasın), sonra yalnız hedef depoyu `FOR UPDATE`.
 * Hareketlerin `KEY SHARE` kilidi `NO KEY UPDATE` ile çakışmıyor: hareket yalnız
 * hedef deponun `FOR UPDATE` kilidini bekleyebilir ve arşiv o kilidi aldıktan
 * sonra başka kilit istemiyor. Bütün aktif depolar `FOR UPDATE` kilitlenseydi
 * iki depo kilitleyen transferle kilitlenme (deadlock) mümkün olurdu.
 * ============================================================================
 */

export interface DepotOptions {
  db?: Db
}

export interface ManagedDepot {
  id: string
  name: string
  archivedAt: Date | null
  /** Bu depoda stoğu sıfırdan farklı ürün sayısı (eksi stok dahil), defterden. */
  stockedProducts: number
}

const depotIdSchema = z.string().uuid()

/** Bozuk kimlik NOT_FOUND: PostgreSQL'e gitseydi 22P02 olarak patlardı. */
function depotIdOf(raw: string): string {
  const parsed = depotIdSchema.safeParse(raw)
  if (!parsed.success) throw new AppError('NOT_FOUND', 'depot not found', { depotId: raw })
  return parsed.data
}

/** Girilen ad: kırpılmış, iç boşlukları teklenmiş; geçersizse `DEPOT_NAME_INVALID`. */
function nameOf(input: unknown): string {
  const raw = typeof input === 'object' && input !== null ? (input as { name?: unknown }).name : undefined
  const name = depotNameOf(typeof raw === 'string' ? raw : '')
  const issue = name === '' ? 'Depo adı boş olamaz' : depotNameIssue(name)
  if (issue) throw new AppError('DEPOT_NAME_INVALID', 'invalid depot name', { reason: issue })
  return name
}

/** Yönetim ekranının listesi: aktif ve arşivli bütün depolar, ada göre. */
export async function listManagedDepots(actor: Actor, options: DepotOptions = {}): Promise<ManagedDepot[]> {
  requirePermission(actor, 'depot:manage')
  return withTenant(
    actor.tenantId,
    async (tx) => {
      const rows = await tx
        .select({ id: depots.id, name: depots.name, archivedAt: depots.archivedAt })
        .from(depots)
        .where(eq(depots.tenantId, actor.tenantId))
        .orderBy(asc(depots.name))
      // Tek gruplu sorgu: depo başına ayrı sorgu, depo sayısıyla büyürdü.
      const stocked = await tx
        .select({ depotId: stockMovements.depotId, productId: stockMovements.productId })
        .from(stockMovements)
        .where(and(eq(stockMovements.tenantId, actor.tenantId), sql`${stockMovements.depotId} IS NOT NULL`))
        .groupBy(stockMovements.depotId, stockMovements.productId)
        .having(sql`SUM(${stockMovements.delta}) <> 0`)
      const counts = new Map<string, number>()
      for (const s of stocked) counts.set(s.depotId!, (counts.get(s.depotId!) ?? 0) + 1)
      return rows.map((r) => ({ ...r, stockedProducts: counts.get(r.id) ?? 0 }))
    },
    options.db,
  )
}

/** Tekil indeks ihlalini (eşzamanlı aynı ad) kullanıcının anlayacağı hataya çevirir. */
async function nameTaken<T>(name: string, work: () => Promise<T>): Promise<T> {
  try {
    return await work()
  } catch (err) {
    if (isUniqueViolation(err, 'depots_tenant_name_key_uq')) {
      throw new AppError('DEPOT_NAME_TAKEN', `depot name ${name} taken`, { name, archived: false })
    }
    throw err
  }
}

export async function createDepot(
  actor: Actor,
  input: unknown,
  options: DepotOptions = {},
): Promise<{ id: string; name: string }> {
  requirePermission(actor, 'depot:manage')
  const name = nameOf(input)
  return withTenant(
    actor.tenantId,
    async (tx) => {
      // Çakışmayı veritabanı söylüyor (`name_key` orada hesaplanıyor); önce
      // bakıp sonra eklemek iki eşzamanlı istekte ikisini de geçirirdi.
      const [created] = await tx
        .insert(depots)
        .values({ tenantId: actor.tenantId, name })
        .onConflictDoNothing({ target: [depots.tenantId, depots.nameKey] })
        .returning({ id: depots.id, name: depots.name })
      if (created) return created

      const found = await depotKeys(tx, actor.tenantId, [name])
      const existing = found.byKey.get(found.keyOf.get(name) ?? '')
      throw new AppError('DEPOT_NAME_TAKEN', `depot name ${name} taken`, {
        name: existing?.name ?? name,
        archived: existing?.archived ?? false,
      })
    },
    options.db,
  )
}

/**
 * Yeniden adlandırma. Hareketler depoya kimlikle bağlı: geçmiş listeler yeni adı
 * gösterir. Atama ve transfer açıklamalarına YAZILMIŞ eski ad metin olarak kalır
 * (defter değişmez, INV-2).
 */
export async function renameDepot(
  actor: Actor,
  depotIdRaw: string,
  input: unknown,
  options: DepotOptions = {},
): Promise<{ id: string; name: string }> {
  requirePermission(actor, 'depot:manage')
  const depotId = depotIdOf(depotIdRaw)
  const name = nameOf(input)
  return nameTaken(name, () =>
    withTenant(
      actor.tenantId,
      async (tx) => {
        const found = await depotKeys(tx, actor.tenantId, [name])
        const holder = found.byKey.get(found.keyOf.get(name) ?? '')
        // Aynı deponun kendi anahtarı çakışma değil: "merkez" → "Merkez" serbest.
        if (holder && holder.id !== depotId) {
          throw new AppError('DEPOT_NAME_TAKEN', `depot name ${name} taken`, {
            name: holder.name,
            archived: holder.archived,
          })
        }
        const [renamed] = await tx
          .update(depots)
          .set({ name })
          .where(and(eq(depots.tenantId, actor.tenantId), eq(depots.id, depotId)))
          .returning({ id: depots.id, name: depots.name })
        if (!renamed) throw new AppError('NOT_FOUND', `depot ${depotId} not found`, { depotId })
        return renamed
      },
      options.db,
    ),
  )
}

export async function archiveDepot(
  actor: Actor,
  depotIdRaw: string,
  options: DepotOptions = {},
): Promise<{ id: string; name: string }> {
  requirePermission(actor, 'depot:manage')
  const depotId = depotIdOf(depotIdRaw)
  return withTenant(
    actor.tenantId,
    async (tx) => {
      // 1) Arşivler birbirini sıraya sokuyor (kilit sırası: kimlik). Bekleyen
      // ikinci arşiv, birincinin arşivlediği depoyu artık bu listede görmüyor.
      const active = await tx
        .select({ id: depots.id })
        .from(depots)
        .where(and(eq(depots.tenantId, actor.tenantId), isNull(depots.archivedAt)))
        .orderBy(asc(depots.id))
        .for('no key update')

      // 2) Hedef depo: bu depoya yazan hareketler bitene kadar bekliyor; sonraki
      // hareketler de bu kilidi bekleyip arşivi görüyor.
      const [target] = await tx
        .select({ id: depots.id, name: depots.name, archivedAt: depots.archivedAt })
        .from(depots)
        .where(and(eq(depots.tenantId, actor.tenantId), eq(depots.id, depotId)))
        .for('update')
      if (!target) throw new AppError('NOT_FOUND', `depot ${depotId} not found`, { depotId })
      if (target.archivedAt !== null) return { id: target.id, name: target.name }

      if (active.filter((d) => d.id !== depotId).length === 0) {
        throw new AppError('DEPOT_LAST_ACTIVE', `depot ${depotId} is the last active depot`, { depotId })
      }

      // 3) Stok sayımı KİLİTTEN SONRA: READ COMMITTED'da bu sorgu, kilidi
      // beklerken tamamlanmış hareketleri de görüyor. Miktar defterden (DAT-21).
      // Eksi stok da "stok var": arşivlenseydi düzeltme hareketi yazılamazdı.
      const [stock] = await tx.execute<{ products: number }>(sql`
        SELECT count(*)::int AS products FROM (
          SELECT sm.product_id FROM stock_movements sm
           WHERE sm.tenant_id = ${actor.tenantId} AND sm.depot_id = ${depotId}
           GROUP BY sm.product_id
          HAVING SUM(sm.delta) <> 0) stocked`)
      const products = stock?.products ?? 0
      if (products > 0) {
        throw new AppError('DEPOT_HAS_STOCK', `depot ${depotId} has stock`, { depotId, products })
      }

      await tx
        .update(depots)
        .set({ archivedAt: sql`now()` })
        .where(and(eq(depots.tenantId, actor.tenantId), eq(depots.id, depotId)))
      return { id: target.id, name: target.name }
    },
    options.db,
  )
}

export async function restoreDepot(
  actor: Actor,
  depotIdRaw: string,
  options: DepotOptions = {},
): Promise<{ id: string; name: string }> {
  requirePermission(actor, 'depot:manage')
  const depotId = depotIdOf(depotIdRaw)
  return withTenant(
    actor.tenantId,
    async (tx) => {
      const [restored] = await tx
        .update(depots)
        .set({ archivedAt: null })
        .where(and(eq(depots.tenantId, actor.tenantId), eq(depots.id, depotId)))
        .returning({ id: depots.id, name: depots.name })
      if (!restored) throw new AppError('NOT_FOUND', `depot ${depotId} not found`, { depotId })
      return restored
    },
    options.db,
  )
}
