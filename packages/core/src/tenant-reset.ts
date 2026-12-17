import { AppError, type Role, can } from '@stok/shared'
import {
  type Db,
  type Tx,
  appDb,
  pgErrorCode,
  tenantResets,
  tenants,
  users,
  verifySecret,
  withTenant,
} from '@stok/db'
import { desc, eq, sql } from 'drizzle-orm'
import { z } from 'zod'
import { type Actor, requirePermission } from './authz'
import { LOGIN_EMAIL_POLICY, assertNotLocked, clearAttempts, recordFailure, throwIfLocked } from './rate-limit'
import { parseOrThrow } from './validate'

/**
 * ============================================================================
 * T257, ADR-010 — İŞLETME VERİSİNİ TEMİZLEME ("Tüm Verileri Temizle")
 *
 * Ürünler, barkodlar, stok defteri ve projeksiyonu, fiyat ve ürün değişiklik
 * geçmişi, aktarım kayıtları, depolar ve konumlar silinir; işletme, kullanıcılar
 * ve tedarikçiler kalır (tedarikçi eşleşmeleri çözülür). GERİ ALINAMAZ: yedekten
 * yalnız bütün veritabanı geri yüklenebilir, tek işletmenin verisi geri gelmez.
 *
 * Silmenin kendisi veritabanında, tek transaction'da: `tenant_reset_data()`
 * (migration 0019/0022; rol `stok_reset`, kilit sırası ve kiracı kapsamı orada).
 * Bu fonksiyon kapı. Kiracı parametre olarak gitmiyor; `withTenant` kuruyor.
 *
 * KAPI SIRASI (T257 MK-006):
 *
 *  1. Belirteçteki rol (`data:reset`) ve sunucu tarafı onay (`confirm: true`).
 *  2. Kullanıcı satırı veritabanından: hâlâ aktif yönetici mi, belirteç sürümü
 *     güncel mi. Belirteçteki rol 15 dakika eski kalabiliyor; yetkisi alınmış ya
 *     da pasifleştirilmiş bir yönetici o süre içinde geri alınamaz silmeyi
 *     çalıştırabilirdi. Parola sayacından ÖNCE: eski ya da yetkisiz bir oturum
 *     hesabın giriş sayacını artırıp sahibini dışarıda bırakamasın.
 *  3. Hesabın kendi parolası; giriş ekranıyla ORTAK kaba kuvvet sayacı
 *     (`LOGIN_EMAIL`). Ayrı sayaç, aynı parolaya ikinci bir deneme kapısı açardı.
 *     scrypt kilit DIŞINDA: işletmenin kilidi ~100 ms CPU işi boyunca tutulmasın.
 *     Yanlış parola kalan hakkı, kilit `DATA_RESET_LOCKED` ile bekleme süresini taşır.
 *  4. Transaction içinde, silmeden hemen önce:
 *     - Temizliğe özel advisory kilit: aynı işletmenin temizlik istekleri sıraya
 *       giriyor. `stok_app` `tenants` satırını kilitleyemiyor (yalnız SELECT).
 *     - Kullanıcı satırı `FOR SHARE`: 2. adım yeniden yapılıyor ve satır commit'e
 *       kadar kilitli; eşzamanlı rol değişikliği ya da pasifleştirme temizlik
 *       bitene kadar bekliyor, denetimle silme arasında yetki değişemiyor. Parola
 *       özeti 3. adımda doğrulananla aynı olmalı: parola değişikliği ile oturum
 *       iptali (`token_version`) ayrı transaction'larda, aradaki anda yalnız özet
 *       farkı görünüyor.
 *     - Son temizlik kaydı, pencerenin gördüğüyle (`lastResetId`) aynı olmalı.
 *       Gecikmiş ya da ikinci sekmeden gelen istek, arada yapılmış bir
 *       temizlikten SONRA girilen veriyi silmesin. `reset_at` kaydın yazıldığı
 *       an (`clock_timestamp()`) ve kayıt `tenants` satır kilidi altında
 *       yazılıyor: sıralama commit sırasıyla aynı.
 * ============================================================================
 */

const resetSchema = z
  .object({
    // Ekrandaki "Eminim…" kutucuğu. `literal(true)`: eksik, `false` ya da başka
    // bir değer silme yapmaz; istek elle gönderilse de onay gerekir.
    confirm: z.literal(true),
    // Giriş şemasıyla aynı sınır. Değer hiçbir hata metnine girmiyor: zod
    // mesajları yalnız uzunluk ve tür söylüyor.
    password: z.string().min(1).max(200),
    // Pencere açılırken görülen son temizlik kaydı; hiç yoksa `null`.
    lastResetId: z.string().uuid().nullable(),
  })
  .strict()

export type TenantResetCounts = Record<string, number>

export interface ResetContext {
  tenantName: string
  lastResetId: string | null
}

/** Advisory kilit anahtarının öneki; kiracı kimliğiyle birlikte özetleniyor. */
const RESET_LOCK_PREFIX = 'stok:tenant-reset:'

/**
 * Onay penceresinin gösterdiği bağlam: hangi işletme ve son temizlik kaydı.
 * Kayıt kimliği isteğe geri dönüyor; temizlik ancak bu bağlam hâlâ güncelse yapılıyor.
 */
export async function getResetContext(actor: Actor, options: { db?: Db } = {}): Promise<ResetContext> {
  requirePermission(actor, 'data:reset')
  return withTenant(
    actor.tenantId,
    async (tx) => {
      const [tenant] = await tx.select({ name: tenants.name }).from(tenants).where(eq(tenants.id, actor.tenantId)).limit(1)
      return { tenantName: tenant?.name ?? '', lastResetId: await latestResetId(tx, actor.tenantId) }
    },
    options.db,
  )
}

export async function resetTenantData(
  actor: Actor,
  raw: unknown,
  options: { db?: Db } = {},
): Promise<TenantResetCounts> {
  requirePermission(actor, 'data:reset')
  const input = parseOrThrow(resetSchema, raw)
  const db = options.db ?? appDb()
  const now = Date.now()

  const user = await withTenant(actor.tenantId, (tx) => readResetUser(tx, actor.userId), db)
  assertLiveAdmin(actor, user)

  // Sayaç anahtarı girişteki gibi normalleştirilmiş e-posta: iki kapı aynı sayacı paylaşsın.
  const subject = user.email.trim().toLowerCase()
  const verifiedHash = user.passwordHash
  try {
    await assertNotLocked(db, 'LOGIN_EMAIL', subject, LOGIN_EMAIL_POLICY, now)
    if (!verifiedHash || !(await verifySecret(input.password, verifiedHash))) {
      const state = await recordFailure(db, 'LOGIN_EMAIL', subject, LOGIN_EMAIL_POLICY, now)
      throwIfLocked(state, 'LOGIN_EMAIL', now)
      // Kilit yoksa `failures` eşiğin altında: kalan hak en az 1. Sayı sayacın bu
      // isteğin artırdığı değeri; eşzamanlı denemeler onu yanıt gelene kadar
      // düşürmüş olabilir (TODOS R1), yani gösterilen değer bir üst sınır.
      throw new AppError('DATA_RESET_PASSWORD_INVALID', 'reset password mismatch', {
        remainingAttempts: LOGIN_EMAIL_POLICY.threshold - state.failures,
      })
    }
  } catch (err) {
    // Kilit girişle ortak ama metin temizliğe özel: kullanıcı hiçbir verinin
    // silinmediğini ve girişinin de kilitli olduğunu bilmeli (K1-A).
    if (err instanceof AppError && err.code === 'TOO_MANY_ATTEMPTS') {
      throw new AppError('DATA_RESET_LOCKED', err.message, { retryAfterSeconds: err.details.retryAfterSeconds })
    }
    throw err
  }
  // Parola doğru: bu bir tahmin değil, girişteki gibi sayaç temizleniyor.
  await clearAttempts(db, 'LOGIN_EMAIL', subject)

  try {
    return await withTenant(
      actor.tenantId,
      async (tx) => {
        // Kilit beklemesi sınırlı: takılı bir temizlik ya da kullanıcı güncellemesi
        // isteği süresiz bekletmesin; 55P03 aşağıda DATA_RESET_BUSY oluyor.
        await tx.execute(sql`SELECT set_config('lock_timeout', '10s', true)`)
        await tx.execute(
          sql`SELECT pg_advisory_xact_lock(hashtextextended(${RESET_LOCK_PREFIX + actor.tenantId}, 0))`,
        )
        const locked = await readResetUser(tx, actor.userId, true)
        assertLiveAdmin(actor, locked)
        if (locked.passwordHash !== verifiedHash) {
          throw new AppError('FORBIDDEN', 'password changed after verification', { permission: 'data:reset' })
        }
        if ((await latestResetId(tx, actor.tenantId)) !== input.lastResetId) {
          throw new AppError('DATA_RESET_STALE', 'a reset happened after the dialog was opened')
        }
        const [row] = await tx.execute<{ counts: TenantResetCounts }>(
          sql`SELECT public.tenant_reset_data(${actor.userId}::uuid) AS counts`,
        )
        return row!.counts
      },
      db,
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

interface ResetUser {
  email: string
  role: string
  active: boolean
  tokenVersion: number
  passwordHash: string | null
}

async function readResetUser(tx: Tx, userId: string, lock = false): Promise<ResetUser | undefined> {
  const query = tx
    .select({
      email: users.email,
      role: users.role,
      active: users.active,
      tokenVersion: users.tokenVersion,
      passwordHash: users.passwordHash,
    })
    .from(users)
    .where(eq(users.id, userId))
    .limit(1)
  const [row] = lock ? await query.for('share') : await query
  return row
}

/**
 * Belirteçteki değil, veritabanındaki durum. Hata metni tek: kullanıcıya hangi
 * koşulun tutmadığını söylemek, yetkisi alınmış birine neyi düzeltmesi
 * gerektiğini anlatmak olurdu.
 */
function assertLiveAdmin(actor: Actor, user: ResetUser | undefined): asserts user is ResetUser {
  if (
    !user?.active ||
    !can(user.role as Role, 'data:reset') ||
    actor.tokenVersion === undefined ||
    user.tokenVersion !== actor.tokenVersion
  ) {
    throw new AppError('FORBIDDEN', 'reset actor is not a live admin session', { permission: 'data:reset' })
  }
}

async function latestResetId(tx: Tx, tenantId: string): Promise<string | null> {
  const [row] = await tx
    .select({ id: tenantResets.id })
    .from(tenantResets)
    .where(eq(tenantResets.tenantId, tenantId))
    .orderBy(desc(tenantResets.resetAt), desc(tenantResets.id))
    .limit(1)
  return row?.id ?? null
}
