import {
  AppError,
  type CreateMovementInput,
  type CreateMovementResponse,
  type MovementReason,
  type PriceSource,
  type Unit,
  createMovementSchema,
  inventoryAdjustmentSchema,
  listMovementsSchema,
  type StockTransferResponse,
  COUNT_REASONS,
  REVERSAL_REASONS,
  type ReverseMovementInput,
  type ReverseMovementResponse,
  priceOverrideRequiresReason,
  reasonLabel,
  reasonPriceBasis,
  reverseMovementSchema,
  stockTransferSchema,
  toDelta,
  transferNotePrefix,
  transferNoteRoom,
  unitDecimals,
} from '@stok/shared'
import {
  type Db,
  type Tx,
  currentStock,
  depots,
  isDeadlock,
  isUniqueViolation,
  locations,
  productBarcodes,
  products,
  stockMovements,
  users,
  withTenant,
} from '@stok/db'
import { randomUUID } from 'node:crypto'
import { and, desc, eq, gte, inArray, isNull, lte, sql } from 'drizzle-orm'
import { alias } from 'drizzle-orm/pg-core'
import { z } from 'zod'
import { type LogFields, logged } from './observability'
import {
  type Actor,
  canSeePrices,
  movementUserScope,
  redactMovementPricesAll,
  requirePermission,
} from './authz'
import { issuesOf, parseOrThrow, validationError } from './validate'
import {
  NumericFormatError,
  QTY_SCALE,
  fitsDecimals,
  formatScaled,
  multiplyScaled,
  parseScaled,
  scaledFromNumber,
  scaledToNumber,
} from './numeric'

/**
 * ============================================================================
 * TEK YAZMA KAPISI (T9)
 *
 * Stoğu değiştiren TEK fonksiyon. Web de mobil de aynı kapıdan geçer.
 * İki ayrı implementasyon iki ayrı hata kümesi demektir: biri idempotency'yi
 * unutur, diğeri koli çarpanını, ve ikisi de doğru görünür.
 *
 * Sıra önemli, her adım bir hata yolunu kapatıyor:
 *
 *   1. rol kontrolü          → FORBIDDEN        (arayüzde buton gizlemek yetki değildir)
 *      (envanter seçeneğinde ayrıca `count:approve`)
 *   2. zod doğrulaması       → VALIDATION_FAILED / INVALID_QUANTITY
 *   3. idempotency okuması   → duplicate:true   (kullanıcı hiçbir şey görmez)
 *   4. barkod ya da kimlik → ürün → BARCODE_UNKNOWN / NOT_FOUND
 *   5. arşiv kontrolü        → PRODUCT_ARCHIVED
 *   5a. depo çözümü          → NOT_FOUND / DEPOT_REQUIRED
 *       (Atanmamış Stok seçildiyse depo yok; girişte UNASSIGNED_OUT_ONLY)
 *   5b. birim hassasiyeti    → INVALID_QUANTITY (efektif miktar, T130)
 *   6. SATIR KİLİDİ + kontrol→ INSUFFICIENT_STOCK (atanmamış, toplam, sonra depo)
 *      (+ toplu aktarımda kira kontrolü → IMPORT_RUN_LEASE_LOST, T254)
 *      (+ istenirse ilk hareket → PRODUCT_HAS_MOVEMENTS, T128)
 *      (+ envanterde depo miktarı ve atanmamış stok → STOCK_CHANGED)
 *   7. ledger insert         → trigger projeksiyonu günceller
 *
 * 6. adım neden kilitli (D-1.2): stok okuyup sonra yazmak klasik bir TOCTOU
 * yarışıdır. İki eşzamanlı çıkış isteği ikisi de "yeterli stok var"
 * kontrolünden geçer ve stok negatife düşer. Kilit ürün bazlı olduğu için
 * farklı ürünlere yazanlar birbirini beklemez.
 *
 * DEPO MİKTARI aynı kilidin altında defterden okunuyor (READ COMMITTED: her
 * ifade kendi anlık görüntüsünü alıyor, yani kilidi bırakan transaction'ın
 * yazdığı hareket görünüyor). Ürünün bütün hareketleri bu kilitten geçtiği
 * için depo bazında ayrı bir kilit ya da projeksiyon gerekmiyor.
 * ============================================================================
 */

interface CreateMovementOptions {
  /** Test ve cron için: varsayılan uygulama havuzu yerine başka bağlantı. */
  db?: Db
  /**
   * Log'a yazılan kanal (T36). Varsayılan 'web'; `/api/v1` mobil isteklerde
   * 'mobile' geçirecek. Ayrı bir alan çünkü "mobilde reddedilme oranı web'in
   * iki katı" sorusu ancak kanal ayrıysa sorulabilir.
   */
  source?: 'web' | 'mobile'
  /**
   * Hareket yalnız ürünün İLK hareketi olabilir; değilse `PRODUCT_HAS_MOVEMENTS`
   * (T128, toplu açılış stoğu). Kullanıcı girdisi DEĞİL, sunucudaki çağıranın
   * seçeneği: istemci bu kapıyı açıp kapatamaz.
   *
   * Kontrol satır kilidinden SONRA, aynı transaction'da yapılıyor. Önce
   * yapılsaydı kontrol "hareket yok" der, araya bir satış girer ve devir
   * satıştan sonra yazılırdı: satılan mal stoğa ikinci kez girerdi.
   */
  requireFirstMovement?: boolean
  /**
   * Girdi bir ENVANTER DÜZELTMESİ (`inventoryAdjustmentSchema`): dosyadaki
   * miktar deponun yeni toplamı, hareket farkı kadar COUNT_ADJUST. Kullanıcı
   * girdisi DEĞİL, sunucudaki çağıranın seçeneği: COUNT_ADJUST normal hareket
   * şemasından geçemiyor, istemci bu kapıyı açamıyor. `count:approve` ister.
   */
  inventory?: boolean
  /**
   * Hareketi yazan toplu aktarım kaydı (DAT-25): "bu sayım hangi dosyadan
   * geldi". Sunucudaki çağıranın seçeneği, kullanıcı girdisi değil. Başka
   * kiracının kaydı verilse bile (kiracı, aktarım) yabancı anahtarı reddeder.
   */
  importRunId?: string
  /**
   * Toplu aktarımın kira kontrolü (T254; `run-grant.ts` `leaseGuard`). Sunucudaki
   * çağıranın seçeneği, kullanıcı girdisi değil. Stok satırı kilitlendikten
   * HEMEN SONRA, hareket yazılmadan önce aynı transaction'da çağrılıyor; hata
   * atarsa (`IMPORT_RUN_LEASE_LOST`) hiçbir şey yazılmıyor.
   *
   * Neden kilitten sonra, transaction'ın başında değil: kontrol kayıt satırını
   * `FOR SHARE` tutuyor ve iptal ile kira devri o satırı bekliyor. Başta
   * kilitleseydi, stok satırını tutan başka bir hareketi bekleyen işleyici bu
   * sürede iptali de bekletirdi. Böylece kayıt kilidi yalnız asıl yazım
   * süresince tutuluyor; kilit sırası `current_stock` → `import_runs`, kaydı
   * kilitleyip sonra stok satırına dokunan transaction yok.
   *
   * Neden kontrol yoksa iptal edilmiş kayda yazım: işleyici satırı aldıktan
   * sonra kira süresini aşacak kadar durursa iptal kaydı kapatıyor; geç kalan
   * işleyici sayımı (ya da mal kabulünü) yine deftere yazar, rapor ise satırı
   * "işlenmedi" gösterirdi.
   */
  guard?: (tx: Tx) => Promise<void>
}

/** Envanter düzeltmesinin kilit altında sınanan değerleri (ölçekli). */
interface InventoryCheck {
  /** `null`: deposuz işletme, hedef depoya atanmamış (= toplam) stok. */
  depotId: string | null
  expected: bigint
  target: bigint
}

/** Deadlock ve serileştirme hatalarında kaç kez tekrar denenir. */
const MAX_ATTEMPTS = 3

export async function createMovement(
  actor: Actor,
  raw: unknown,
  options: CreateMovementOptions = {},
): Promise<CreateMovementResponse> {
  /**
   * YAPISAL LOG BURADA, DAHA İÇERİDE DEĞİL (T36).
   *
   * Sarmalayıcı `parseInput`'tan ÖNCE başlıyor: doğrulama hataları da
   * ölçülmek zorunda. PLAN Bölüm 8'in iki metriği ("reddedilen hareket
   * oranı", "`BARCODE_UNKNOWN` oranı") YALNIZCA buradan çıkabiliyor —
   * reddedilen hareket hiçbir tabloya yazılmıyor, defterde izi yok.
   * `writeMovement` içine konsaydı reddedilenlerin çoğu oraya hiç
   * ulaşmadığı için sayılmazdı ve oran her zaman %0 görünürdü.
   *
   * `barcode` LOG'A YAZILMIYOR: ürün kimliği zaten sonuçta var, barkod
   * ise fişten okunan bir müşteri verisi olabilir.
   */
  /**
   * ALANLAR ÇAĞRI BOYUNCA DOLUYOR, başta değil. `logged` bu nesneyi log
   * yazarken açıyor, yani `createMovementInner` içinde eklenen alanlar
   * BAŞARISIZLIK satırında da görünüyor. Girdi baştan çözümlenip alanlar
   * doldurulsaydı, doğrulamayı iki kez yapmak gerekirdi.
   */
  const alanlar: LogFields = {
    tenantId: actor.tenantId,
    userId: actor.userId,
    source: options.source ?? 'web',
  }

  return logged(
    'hareket',
    alanlar,
    () => createMovementInner(actor, raw, options, alanlar),
    (result) => ({
      productId: result.productId,
      delta: result.delta.toString(),
      duplicate: result.duplicate,
    }),
  )
}

async function createMovementInner(
  actor: Actor,
  raw: unknown,
  options: CreateMovementOptions,
  alanlar: LogFields,
): Promise<CreateMovementResponse> {
  requirePermission(actor, 'movement:create')
  // Envanter düzeltmesi stoğu dosyadaki sayıya ÇEKİYOR; satış ya da mal
  // kabulünden ağır bir yetki. Sunucudaki çağıran zaten kontrol etse de kapı
  // kendisi de arıyor: yetki kontrolü tek yazma kapısının işi.
  if (options.inventory) requirePermission(actor, 'count:approve')

  const { input, inventory } = options.inventory
    ? parseInventoryInput(raw)
    : { input: parseInput(raw), inventory: undefined }
  alanlar.reason = input.reason
  alanlar.idempotencyKey = input.idempotencyKey

  // Reddetmek yerine bayrağı sessizce yok saymak daha kötü olurdu:
  // çalışan "yine de yap" dediğini sanır, sistem başka bir şey yapar.
  if (input.allowNegative) requirePermission(actor, 'movement:allowNegative')

  for (let attempt = 1; ; attempt++) {
    try {
      return await withTenant(
        actor.tenantId,
        (tx) =>
          writeMovement(tx, actor, input, {
            requireFirstMovement: options.requireFirstMovement === true,
            inventory,
            importRunId: options.importRunId ?? null,
            guard: options.guard,
            allowUnpricedOpening: false,
          }),
        options.db,
      )
    } catch (err) {
      // Aynı idempotency_key ikinci kez geldi. 3. adımdaki okuma bunu
      // yakalayamadıysa iki istek aynı anda gelmiş demektir; yarışı
      // veritabanının UNIQUE index'i çözdü, cevabı biz veriyoruz.
      if (isUniqueViolation(err, 'movements_tenant_idem_uq')) {
        return readExistingMovement(actor, input, options)
      }
      // Deadlock: iki istek iki ürünü ters sırada kilitlemiş. Tekrar
      // denemek doğru davranış, kullanıcıya hata göstermek değil.
      if (isDeadlock(err) && attempt < MAX_ATTEMPTS) continue
      if (isDeadlock(err)) {
        throw new AppError('SERIALIZATION_FAILURE', `deadlock after ${attempt} attempts`, {
          attempts: attempt,
        })
      }
      throw err
    }
  }
}

// ---------------------------------------------------------------------------

/**
 * ============================================================================
 * DEPO TRANSFERİ — İKİNCİ YAZMA KAPISI (T223 atama, T233 depodan depoya)
 *
 * Stoğu değiştiren ikinci ve son fonksiyon, BİLEREK bu modülde (DAT-26,
 * INV-3): `createMovement` ile aynı ürün kilidini, kiracı bağlamını,
 * idempotency ve yeniden deneme kurallarını kullanıyor. `createMovement`'a
 * seçenek olarak eklenmedi: transfer bir değil İKİ satır yazıyor ve fiyat,
 * barkod, eksi stok dallarının hiçbiri onu ilgilendirmiyor.
 *
 *   kaynak: atanmamış (atama) ya da depo  −q   TRANSFER_OUT  depo boş / kaynak depo
 *   hedef depo (her zaman gerçek depo)    +q   TRANSFER_IN   hedef depo
 *
 * Atama ile depodan depoya taşıma aynı yol: atama, kaynağı "atanmamış" olan
 * transferdir. Ayrı bir fonksiyon yazılsaydı kilit, idempotency ve toplam
 * kontrolü iki kopyada ayrışabilirdi.
 *
 * İki satır AYNI transaction'da ve aynı `transfer_id` ile; biri yazılamazsa
 * ikisi de yok. Toplam stok değişmiyor; fiyat taşımıyor (PRC-12 değeri aynı).
 * Satırların idempotency anahtarları istek anahtarından türüyor (`:out`,
 * `:in`): aynı istek ikinci kez gelirse ilk satır bulunuyor ve ikinci çift
 * yazılmıyor (INV-6). `transfer_id` istek anahtarının kendisi.
 * ============================================================================
 */

const transferKeys = (key: string) => ({ out: `${key}:out`, in: `${key}:in` })

export async function transferStock(
  actor: Actor,
  raw: unknown,
  options: { db?: Db } = {},
): Promise<StockTransferResponse> {
  const alanlar: LogFields = { tenantId: actor.tenantId, userId: actor.userId, source: 'web' }
  return logged(
    'transfer',
    alanlar,
    () => transferStockInner(actor, raw, options, alanlar),
    (result) => ({ productId: result.productId, delta: String(result.qty), duplicate: result.duplicate }),
  )
}

async function transferStockInner(
  actor: Actor,
  raw: unknown,
  options: { db?: Db },
  alanlar: LogFields,
): Promise<StockTransferResponse> {
  requirePermission(actor, 'movement:create')
  // Atama ve depodan depoya taşıma depo dağılımını değiştiren yönetim
  // işlemleri; sayım onayıyla aynı rol (T223 K3, T233 kullanıcı kararı).
  requirePermission(actor, 'count:approve')

  const parsed = stockTransferSchema.safeParse(raw)
  if (!parsed.success) {
    const issues = issuesOf(parsed.error)
    throw validationError(issues, issues.every((i) => i.path === 'qty') ? 'INVALID_QUANTITY' : 'VALIDATION_FAILED')
  }
  const input = parsed.data
  alanlar.reason = 'TRANSFER'
  alanlar.idempotencyKey = input.idempotencyKey

  for (let attempt = 1; ; attempt++) {
    try {
      return await withTenant(actor.tenantId, (tx) => writeTransfer(tx, actor, input), options.db)
    } catch (err) {
      // Eşzamanlı aynı istek: kazananın çiftini dön. Bulunamazsa (ör. yalnız
      // `:in` anahtarı başka satırda) transaction geri alındı, kısmi kayıt yok.
      if (isUniqueViolation(err, 'movements_tenant_idem_uq')) {
        const found = await withTenant(
          actor.tenantId,
          (tx) => findTransfer(tx, actor.tenantId, input.idempotencyKey),
          options.db,
        )
        if (found) return found
        throw new AppError('SERVER_ERROR', 'transfer key conflict without a matching transfer', {
          idempotencyKey: input.idempotencyKey,
        })
      }
      if (isDeadlock(err) && attempt < MAX_ATTEMPTS) continue
      if (isDeadlock(err)) {
        throw new AppError('SERIALIZATION_FAILURE', `deadlock after ${attempt} attempts`, { attempts: attempt })
      }
      throw err
    }
  }
}

async function writeTransfer(
  tx: Tx,
  actor: Actor,
  input: z.infer<typeof stockTransferSchema>,
): Promise<StockTransferResponse> {
  const duplicate = await findTransfer(tx, actor.tenantId, input.idempotencyKey)
  if (duplicate) return duplicate

  const target = await resolveProduct(tx, actor.tenantId, input.productId)
  if (target.archivedAt !== null) {
    throw new AppError('PRODUCT_ARCHIVED', `product ${target.productId} is archived`, {
      productId: target.productId,
      name: target.productName,
    })
  }
  // Depolar kiracı içinde doğrulanıyor (FK RLS'i atlıyor): başka kiracının
  // deposu NOT_FOUND. Kaynak `null` = atanmamış stok (atama, T223).
  const depot = await resolveDepot(tx, actor.tenantId, input.toDepotId)
  if (!depot) throw new AppError('SERVER_ERROR', 'transfer target depot did not resolve')
  let from: { id: string; name: string } | null = null
  if (input.fromDepotId !== null) {
    from = await resolveDepot(tx, actor.tenantId, input.fromDepotId)
    if (!from) throw new AppError('SERVER_ERROR', 'transfer source depot did not resolve')
  }

  const qty = scaledFromNumber(input.qty)
  const decimals = unitDecimals(target.unit as Unit)
  if (!fitsDecimals(qty, decimals)) {
    throw new AppError('INVALID_QUANTITY', `qty ${formatScaled(qty)} does not fit unit ${target.unit}`, {
      unit: target.unit,
      decimals,
    })
  }

  const prefix = transferNotePrefix(from?.name ?? null, depot.name)
  const room = transferNoteRoom(from?.name ?? null, depot.name)
  const note = input.note ? `${prefix}: ${input.note}` : prefix
  if (input.note && input.note.length > room) {
    throw validationError([{ path: 'note', message: `Not en fazla ${room} karakter olabilir` }], 'VALIDATION_FAILED')
  }

  const before = await lockStockRow(tx, actor.tenantId, target.productId)

  // Kilit altında ikinci bakış: aynı anahtarlı eşzamanlı istek kilidi bırakıp
  // COMMIT ettiyse onun çifti artık görünür. Bakılmasaydı ikinci istek
  // "yetersiz stok" alırdı; aynı istek iki farklı cevap almış olurdu.
  const committed = await findTransfer(tx, actor.tenantId, input.idempotencyKey)
  if (committed) return committed

  // KAYNAK YETERLİLİĞİ KİLİT ALTINDA (K4, K5): okuma ile yazma arasına başka
  // hareket giremiyor. Bakılan YALNIZ kaynak kova: toplam yetiyor diye Depo
  // A'da olmayan mal A'dan taşınsaydı A eksiye düşer, toplam doğru göründüğü
  // için kimse fark etmezdi (DAT-23'teki depo bazlı çıkış kuralının aynısı).
  // Eksi kaynakta da (eski `allowNegative`) transfer yok: eksi bir kovadan mal
  // taşınamaz; transferde `allowNegative` seçeneği bilerek yok.
  const available = await sumDelta(tx, actor.tenantId, target.productId, from?.id ?? null)
  if (available < qty) {
    throw new AppError('INSUFFICIENT_STOCK', `requested ${formatScaled(qty)} > source ${formatScaled(available)}`, {
      productId: target.productId,
      name: target.productName,
      ...(from ? { source: 'DEPOT', depotId: from.id, depotName: from.name } : { source: 'UNASSIGNED' }),
      available: scaledToNumber(available),
      requested: scaledToNumber(qty),
    })
  }

  const keys = transferKeys(input.idempotencyKey)
  const common = {
    tenantId: actor.tenantId,
    productId: target.productId,
    userId: actor.userId,
    note,
    transferId: input.idempotencyKey,
    clientCreatedAt: new Date(input.clientCreatedAt),
  }
  await tx.insert(stockMovements).values({
    ...common,
    delta: formatScaled(-qty),
    reason: 'TRANSFER_OUT',
    depotId: from?.id ?? null,
    idempotencyKey: keys.out,
  })
  await tx.insert(stockMovements).values({
    ...common,
    delta: formatScaled(qty),
    reason: 'TRANSFER_IN',
    depotId: depot.id,
    idempotencyKey: keys.in,
  })

  // Toplam değişmemeli; değiştiyse projeksiyon ile defter ayrıştı (INV-1).
  const after = await readStockQty(tx, actor.tenantId, target.productId)
  if (after !== before) {
    throw new AppError('SERVER_ERROR', 'transfer changed the total stock', {
      before: scaledToNumber(before),
      after: scaledToNumber(after),
    })
  }

  return {
    transferId: input.idempotencyKey,
    productId: target.productId,
    productName: target.productName,
    qty: scaledToNumber(qty),
    newQty: scaledToNumber(after),
    duplicate: false,
  }
}

/** Aynı istek anahtarlı transferin çifti; ilk satırı (`:out`) aranıyor. */
async function findTransfer(
  tx: Tx,
  tenantId: string,
  key: string,
): Promise<StockTransferResponse | undefined> {
  const [row] = await tx
    .select({
      productId: stockMovements.productId,
      productName: products.name,
      delta: stockMovements.delta,
      qty: currentStock.qty,
    })
    .from(stockMovements)
    .innerJoin(products, eq(products.id, stockMovements.productId))
    .leftJoin(
      currentStock,
      and(eq(currentStock.tenantId, stockMovements.tenantId), eq(currentStock.productId, stockMovements.productId)),
    )
    .where(and(eq(stockMovements.tenantId, tenantId), eq(stockMovements.idempotencyKey, transferKeys(key).out)))
    .limit(1)
  if (!row) return undefined
  const delta = parseScaled(row.delta)
  return {
    transferId: key,
    productId: row.productId,
    productName: row.productName,
    qty: scaledToNumber(-delta),
    newQty: scaledToNumber(row.qty ? parseScaled(row.qty) : 0n),
    duplicate: true,
  }
}

// ---------------------------------------------------------------------------

/**
 * ============================================================================
 * TERS HAREKET — ÜÇÜNCÜ YAZMA KAPISI (T127, DAT-10)
 *
 * Hatalı hareket silinmiyor, değiştirilmiyor: aynı ürüne, aynı depo kovasına,
 * TAM TERS miktarda yeni bir satır yazılıyor ve `reverses_id` ile özgün satıra
 * bağlanıyor. BİLEREK bu modülde (INV-3): aynı ürün kilidi, kiracı bağlamı,
 * idempotency ve yeniden deneme kuralları.
 *
 * `createMovement`'a seçenek olarak eklenmedi: o kapı pozitif miktarı koli
 * çarpanıyla çarpıyor, seçilebilir sebep istiyor, fiyat çözüyor ve depo
 * verilmeyince tek depoyu kendisi seçiyor. Ters hareketin hiçbiri kullanıcı
 * girdisi değil; hepsi özgün satırdan okunuyor. İstemci yalnız hareket
 * kimliğini ve nedeni gönderiyor.
 *
 * Sıra:
 *   1. yetki (`movement:reverse`)            → FORBIDDEN
 *   2. zod                                    → VALIDATION_FAILED
 *   3. idempotency                            → duplicate:true
 *   4. özgün satır (kiracı içinde)            → NOT_FOUND
 *   5. tür: ters hareket                      → MOVEMENT_NOT_REVERSIBLE
 *      transfer bacağı                        → çift olarak geri alınır (aşağıda)
 *   6. ürün ve depo arşivi                    → PRODUCT_ARCHIVED / DEPOT_ARCHIVED
 *   7. ÜRÜN KİLİDİ, sonra kilit altında:
 *      zaten geri alınmış mı                  → MOVEMENT_ALREADY_REVERSED
 *      onaylanan stok hâlâ aynı mı            → REVERSAL_CONFIRM_REQUIRED
 *      sayımsa sonraki sayım onaylandı mı     → REVERSAL_CONFIRM_REQUIRED
 *      girişin geri alınmasında yeterlilik    → REVERSAL_INSUFFICIENT_STOCK
 *   8. INSERT (tetikleyici projeksiyonu yazar; `movements_reversal_guard`
 *      özgün satırla ilişkiyi veritabanında da sınar)
 *
 * SAYIM (kullanıcı kararı 2026-12-08): COUNT_ADJUST da geri alınıyor ve kural
 * aynı: sayımın yazdığı FARKIN tersi. Stok sayım öncesindeki sayıya
 * EŞİTLENMİYOR; eşitlenseydi sayımdan sonraki mal kabulü ve satış silinirdi.
 *
 * ATANMAMIŞ STOK İSTİSNASI: atanmamış kova normalde yalnız küçülür (PRD-17).
 * Atanmamış stoktan yapılmış bir çıkışın geri alınması kovayı o çıkıştan
 * önceki haline döndürür; deposu bilinmeyen YENİ mal üretmez. İstisna yalnız
 * bu kapıda, yalnız özgün miktar kadar.
 *
 * EKSİ STOK: `allowNegative` yok. Girişin geri alınması kovayı ya da toplamı
 * eksiye düşürecekse reddediliyor; eksi stok bir düzeltmeyle üretilmez.
 *
 * TRANSFER VE DEPOYA ATAMA (T271). Transfer iki satırdır; yalnız biri geri
 * alınsaydı toplam stok değişirdi. İstek iki bacaktan HANGİSİNİ gösterirse
 * göstersin kapı çifti `transfer_id` ile buluyor ve İKİ ters satırı aynı
 * transaction'da yazıyor (`writeTransferReversal`):
 *
 *   TRANSFER_OUT (kaynak, −q)  →  REVERSAL_IN  kaynak kovaya +q
 *   TRANSFER_IN  (hedef, +q)   →  REVERSAL_OUT hedef depodan −q
 *
 * Ayrı bir kapı açılmadı: yetki, kilit, yeniden deneme ve "bir kez" kuralı
 * burada zaten var; ikinci bir kopya zamanla ayrışırdı. Tek bacak yazan bir
 * hata veritabanında COMMIT edemiyor (`movements_transfer_reversal_pair`,
 * migration 0023).
 *
 * Depoya atamanın geri alınması atanmamış kovayı BÜYÜTÜR; yukarıdaki istisnanın
 * aynısı ve sınırı aynı: yalnız özgün atamanın miktarı kadar, yalnız o atamanın
 * geri alınmasıyla (kullanıcı kararı 2026-12-09, K1). Başka hiçbir yol
 * atanmamış kovaya stok yazamıyor (`resolveDepot`, `UNASSIGNED_OUT_ONLY`).
 * ============================================================================
 */

export async function reverseMovement(
  actor: Actor,
  raw: unknown,
  options: { db?: Db } = {},
): Promise<ReverseMovementResponse> {
  const alanlar: LogFields = { tenantId: actor.tenantId, userId: actor.userId, source: 'web' }
  return logged(
    'geri-alma',
    alanlar,
    () => reverseMovementInner(actor, raw, options, alanlar),
    (result) => ({ productId: result.productId, delta: String(result.delta), duplicate: result.duplicate }),
  )
}

async function reverseMovementInner(
  actor: Actor,
  raw: unknown,
  options: { db?: Db },
  alanlar: LogFields,
): Promise<ReverseMovementResponse> {
  requirePermission(actor, 'movement:reverse')
  const input = parseOrThrow(reverseMovementSchema, raw)
  alanlar.reason = 'REVERSAL'
  alanlar.idempotencyKey = input.idempotencyKey

  for (let attempt = 1; ; attempt++) {
    try {
      return await withTenant(actor.tenantId, (tx) => writeReversal(tx, actor, input), options.db)
    } catch (err) {
      // Aynı anahtarla eşzamanlı ikinci istek: kazananın yazdığı ters hareket
      // (transferde çift; önce ona bakılıyor, satır anahtarları türetilmiş).
      if (isUniqueViolation(err, 'movements_tenant_idem_uq')) {
        const found = await withTenant(
          actor.tenantId,
          async (tx) =>
            (await findTransferReversalByKey(tx, actor.tenantId, input)) ??
            (await findReversalByKey(tx, actor.tenantId, input)),
          options.db,
        )
        if (found) return found
        throw new AppError('SERVER_ERROR', 'reversal key conflict without a matching reversal', {
          idempotencyKey: input.idempotencyKey,
        })
      }
      // Farklı anahtarla eşzamanlı ikinci geri alma. Kilit altındaki kontrol
      // bunu normalde yakalıyor; indeks son savunma hattı.
      if (isUniqueViolation(err, 'movements_reverses_uq')) {
        throw new AppError('MOVEMENT_ALREADY_REVERSED', `movement ${input.movementId} is already reversed`, {
          movementId: input.movementId,
        })
      }
      if (isDeadlock(err) && attempt < MAX_ATTEMPTS) continue
      if (isDeadlock(err)) {
        throw new AppError('SERIALIZATION_FAILURE', `deadlock after ${attempt} attempts`, { attempts: attempt })
      }
      throw err
    }
  }
}

/** Geri alınacak özgün hareket; kiracı içinde okunuyor (FK ve RLS ayrı şeyler). */
interface ReversalOriginal {
  id: string
  productId: string
  productName: string
  productSku: string
  productArchived: boolean
  unit: string
  userName: string
  delta: bigint
  reason: MovementReason
  note: string | null
  depotId: string | null
  depotName: string | null
  depotArchived: boolean
  barcodeId: string | null
  locationId: string | null
  importRunId: string | null
  reversesId: string | null
  /** Dolu ise satır bir transfer bacağı; çift bu kimlikle bulunuyor (T271). */
  transferId: string | null
  createdAt: Date
}

async function readReversalOriginal(
  tx: Tx,
  tenantId: string,
  movementId: string,
): Promise<ReversalOriginal | undefined> {
  const [row] = await tx
    .select({
      id: stockMovements.id,
      productId: stockMovements.productId,
      productName: products.name,
      productSku: products.sku,
      productArchivedAt: products.archivedAt,
      unit: products.unit,
      userName: users.name,
      delta: stockMovements.delta,
      reason: stockMovements.reason,
      note: stockMovements.note,
      depotId: stockMovements.depotId,
      depotName: depots.name,
      depotArchivedAt: depots.archivedAt,
      barcodeId: stockMovements.barcodeId,
      locationId: stockMovements.locationId,
      importRunId: stockMovements.importRunId,
      reversesId: stockMovements.reversesId,
      transferId: stockMovements.transferId,
      createdAt: stockMovements.createdAt,
    })
    .from(stockMovements)
    .innerJoin(products, eq(products.id, stockMovements.productId))
    .innerJoin(users, eq(users.id, stockMovements.userId))
    .leftJoin(depots, and(eq(depots.tenantId, stockMovements.tenantId), eq(depots.id, stockMovements.depotId)))
    .where(and(eq(stockMovements.tenantId, tenantId), eq(stockMovements.id, movementId)))
    .limit(1)
  if (!row) return undefined
  return {
    id: row.id,
    productId: row.productId,
    productName: row.productName,
    productSku: row.productSku,
    productArchived: row.productArchivedAt !== null,
    unit: row.unit,
    userName: row.userName,
    delta: parseScaled(row.delta),
    reason: row.reason as MovementReason,
    note: row.note,
    depotId: row.depotId,
    depotName: row.depotName,
    depotArchived: row.depotArchivedAt != null,
    barcodeId: row.barcodeId,
    locationId: row.locationId,
    importRunId: row.importRunId,
    reversesId: row.reversesId,
    transferId: row.transferId,
    createdAt: row.createdAt,
  }
}

/**
 * Kilit ve stok gerektirmeyen engeller; önizleme ile yazma aynı sırayı
 * kullanıyor. Transfer bacağı burada reddedilmiyor: çift olarak geri alınıyor
 * ve bu fonksiyon iki bacak için ayrı ayrı çağrılıyor (ürün ve her iki depo
 * için arşiv kontrolü).
 */
function reversalTypeBlock(original: ReversalOriginal): AppError | null {
  if (original.reversesId !== null || REVERSAL_REASONS.includes(original.reason)) {
    return new AppError('MOVEMENT_NOT_REVERSIBLE', `movement ${original.id} is a reversal`, { reason: 'REVERSAL' })
  }
  if (original.productArchived) {
    return new AppError('PRODUCT_ARCHIVED', `product ${original.productId} is archived`, {
      productId: original.productId,
      name: original.productName,
    })
  }
  if (original.depotArchived) {
    return new AppError('DEPOT_ARCHIVED', `depot ${original.depotId} is archived`, {
      depotId: original.depotId,
      name: original.depotName,
    })
  }
  return null
}

async function isAlreadyReversed(tx: Tx, tenantId: string, movementId: string): Promise<boolean> {
  const [row] = await tx
    .select({ id: stockMovements.id })
    .from(stockMovements)
    .where(and(eq(stockMovements.tenantId, tenantId), eq(stockMovements.reversesId, movementId)))
    .limit(1)
  return row !== undefined
}

/**
 * Girişin geri alınması stoğu düşürür: önce toplam, sonra özgün hareketin
 * kovası (DAT-23'teki çıkış kuralının aynısı). Çıkışın geri alınması giriştir,
 * her zaman serbest.
 */
function reversalStockBlock(
  original: ReversalOriginal,
  delta: bigint,
  total: bigint,
  bucket: bigint,
): AppError | null {
  if (delta >= 0n) return null
  const base = { productId: original.productId, name: original.productName, requested: scaledToNumber(-delta) }
  if (total + delta < 0n) {
    return new AppError('REVERSAL_INSUFFICIENT_STOCK', `reversal ${formatScaled(-delta)} > total ${formatScaled(total)}`, {
      ...base,
      available: scaledToNumber(total),
    })
  }
  if (bucket + delta < 0n) {
    return new AppError('REVERSAL_INSUFFICIENT_STOCK', `reversal ${formatScaled(-delta)} > bucket ${formatScaled(bucket)}`, {
      ...base,
      ...(original.depotId
        ? { depotId: original.depotId, depotName: original.depotName ?? '' }
        : { source: 'UNASSIGNED' }),
      available: scaledToNumber(bucket),
    })
  }
  return null
}

/**
 * Bu sayımdan SONRA aynı ürünün aynı kovasında, geri alınmamış başka bir sayım
 * var mı. Varsa o sayım stoğu kendi saydığı miktara eşitledi; eski farkı
 * tersine çevirmek o sonucu da kaydırır. Engel değil, açık onay gerektiren
 * uyarı.
 *
 * SINIR: farkı sıfır çıkan sayım deftere satır yazmıyor (`delta <> 0`), bu
 * yüzden "sayıldı, doğru çıktı" burada görünmez.
 */
async function hasLaterCount(tx: Tx, tenantId: string, original: ReversalOriginal): Promise<boolean> {
  if (!COUNT_REASONS.includes(original.reason)) return false
  const rows = await tx.execute<{ found: number }>(sql`
    SELECT 1 AS found
      FROM stock_movements m
     WHERE m.tenant_id = ${tenantId}
       AND m.product_id = ${original.productId}
       AND m.depot_id IS NOT DISTINCT FROM ${original.depotId}
       AND m.reason IN ('COUNT_ADJUST_UP', 'COUNT_ADJUST_DOWN')
       AND m.id <> ${original.id}
       AND m.created_at > ${original.createdAt.toISOString()}::timestamptz
       AND NOT EXISTS (
             SELECT 1 FROM stock_movements r
              WHERE r.tenant_id = m.tenant_id AND r.reverses_id = m.id)
     LIMIT 1
  `)
  return [...rows].length > 0
}

async function writeReversal(
  tx: Tx,
  actor: Actor,
  input: ReverseMovementInput,
): Promise<ReverseMovementResponse> {
  // Transferin ters satırları türetilmiş anahtar taşıyor (`:rev-out`,
  // `:rev-in`); düz anahtarla aranan `findReversalByKey` onları görmez. İkisine
  // de bakılıyor: bir anahtar yalnız TEK bir işlemin olabilir.
  const pairDuplicate = await findTransferReversalByKey(tx, actor.tenantId, input)
  if (pairDuplicate) return pairDuplicate
  const duplicate = await findReversalByKey(tx, actor.tenantId, input)
  if (duplicate) return duplicate

  const original = await readReversalOriginal(tx, actor.tenantId, input.movementId)
  if (!original) {
    throw new AppError('NOT_FOUND', `movement ${input.movementId} not found`, { movementId: input.movementId })
  }
  if (original.transferId !== null) return writeTransferReversal(tx, actor, input, original)

  const typeBlock = reversalTypeBlock(original)
  if (typeBlock) throw typeBlock

  // Depo satırı `FOR KEY SHARE` ile yeniden okunuyor ve transaction sonuna
  // kadar tutuluyor (`resolveDepot`): arşivleme aynı satırı kilitleyip stoğu
  // ondan sonra sayıyor. Yukarıdaki kilitsiz okuma yetseydi arşiv "stok yok"
  // dedikten sonra bu geri alma arşivli depoya stok yazabilirdi.
  if (original.depotId !== null) await resolveDepot(tx, actor.tenantId, original.depotId)

  const before = await lockStockRow(tx, actor.tenantId, original.productId)

  // Kilit altında ikinci bakış: aynı anahtarlı eşzamanlı istek COMMIT ettiyse
  // onun satırı artık görünür; aynı istek iki farklı cevap almasın (INV-6).
  const committed = await findReversalByKey(tx, actor.tenantId, input)
  if (committed) return committed

  // ZATEN GERİ ALINMIŞ MI, KİLİT ALTINDA. Kilitten önce bakılsaydı iki istek
  // de "geri alınmamış" görür, ikincisi tekil indekse çarpardı; kullanıcı
  // anlaşılır hata yerine ham bir veritabanı hatası görürdü.
  if (await isAlreadyReversed(tx, actor.tenantId, original.id)) {
    throw new AppError('MOVEMENT_ALREADY_REVERSED', `movement ${original.id} is already reversed`, {
      movementId: original.id,
    })
  }

  const delta = -original.delta
  const expected = before + delta

  // Kullanıcı onay penceresinde "120 → 20" gördü. Arada stok değiştiyse başka
  // bir sonucu onaylamış olur; yazmak yerine güncel sayıyla yeniden soruluyor.
  if (input.expectedQty !== undefined && scaledFromNumber(input.expectedQty) !== before) {
    throw new AppError('REVERSAL_CONFIRM_REQUIRED', `stock ${formatScaled(before)} != shown ${input.expectedQty}`, {
      reason: 'STOCK',
      actual: scaledToNumber(before),
    })
  }
  if (!input.acknowledgeLaterCount && (await hasLaterCount(tx, actor.tenantId, original))) {
    throw new AppError('REVERSAL_CONFIRM_REQUIRED', `movement ${original.id} has a later count`, {
      reason: 'LATER_COUNT',
    })
  }

  const bucket = delta < 0n ? await sumDelta(tx, actor.tenantId, original.productId, original.depotId) : 0n
  const stockBlock = reversalStockBlock(original, delta, before, bucket)
  if (stockBlock) throw stockBlock

  const [inserted] = await tx
    .insert(stockMovements)
    .values({
      tenantId: actor.tenantId,
      productId: original.productId,
      userId: actor.userId,
      barcodeId: original.barcodeId,
      delta: formatScaled(delta),
      reason: delta > 0n ? 'REVERSAL_IN' : 'REVERSAL_OUT',
      note: input.note,
      locationId: original.locationId,
      depotId: original.depotId,
      reversesId: original.id,
      idempotencyKey: input.idempotencyKey,
      clientCreatedAt: new Date(input.clientCreatedAt),
    })
    .returning({ id: stockMovements.id })
  if (!inserted) throw new AppError('SERVER_ERROR', 'ledger insert returned no row')

  const after = await readStockQty(tx, actor.tenantId, original.productId)
  if (after !== expected) {
    throw new AppError('SERVER_ERROR', 'projection diverged from ledger', {
      productId: original.productId,
      expected: formatScaled(expected),
      actual: formatScaled(after),
    })
  }

  return {
    movementId: inserted.id,
    reversesId: original.id,
    productId: original.productId,
    productName: original.productName,
    delta: scaledToNumber(delta),
    newQty: scaledToNumber(after),
    duplicate: false,
  }
}

/**
 * Aynı anahtarla yazılmış ters hareket. Anahtar başka bir hareketin ya da
 * başka bir hareketin geri almasınınsa bu istek o kayıt DEĞİL: "başarılı"
 * dönmek, yazılmamış bir geri almayı yazılmış gösterirdi.
 */
async function findReversalByKey(
  tx: Tx,
  tenantId: string,
  input: ReverseMovementInput,
): Promise<ReverseMovementResponse | undefined> {
  const [row] = await tx
    .select({
      movementId: stockMovements.id,
      reversesId: stockMovements.reversesId,
      productId: stockMovements.productId,
      productName: products.name,
      delta: stockMovements.delta,
      qty: currentStock.qty,
    })
    .from(stockMovements)
    .innerJoin(products, eq(products.id, stockMovements.productId))
    .leftJoin(
      currentStock,
      and(eq(currentStock.tenantId, stockMovements.tenantId), eq(currentStock.productId, stockMovements.productId)),
    )
    .where(and(eq(stockMovements.tenantId, tenantId), eq(stockMovements.idempotencyKey, input.idempotencyKey)))
    .limit(1)
  if (!row) return undefined
  if (row.reversesId !== input.movementId) {
    throw validationError(
      [{ path: 'idempotencyKey', message: 'Bu işlem anahtarı başka bir kayıtta kullanılmış; sayfayı yenileyip yeniden deneyin' }],
      'VALIDATION_FAILED',
    )
  }
  return {
    movementId: row.movementId,
    reversesId: row.reversesId,
    productId: row.productId,
    productName: row.productName,
    delta: scaledToNumber(parseScaled(row.delta)),
    newQty: scaledToNumber(row.qty ? parseScaled(row.qty) : 0n),
    duplicate: true,
  }
}

// ---------------------------------------------------------------------------
// TRANSFERİN VE DEPOYA ATAMANIN GERİ ALINMASI (T271)
// ---------------------------------------------------------------------------

/**
 * Ters satırların anahtarları. Transferin kendi satırları `:out` / `:in`
 * kullanıyor (`transferKeys`); aynı ek kullanılsaydı transferin istek anahtarı
 * ile gelen bir geri alma isteği özgün bacakların anahtarına çarpar, "aynı
 * istek" sanılırdı. Ek, hangi ÖZGÜN bacağın geri alındığını söylüyor.
 */
const transferReversalKeys = (key: string) => ({ out: `${key}:rev-out`, in: `${key}:rev-in` })

/** Özgün transferin iki bacağı: kaynaktan çıkan (`out`) ve hedefe giren (`in`). */
interface TransferLegs {
  out: ReversalOriginal
  in: ReversalOriginal
  /** Hedef her zaman gerçek bir depo (`in.depotId`, boş olamaz). */
  toDepotId: string
}

/**
 * Transferin iki bacağını `transfer_id` ile okur ve birbirleriyle uyumunu
 * sınar: tam iki satır, biri çıkış biri giriş, aynı ürün, tam ters miktar,
 * hedef gerçek bir depo. `writeTransfer` başka bir şey yazmıyor; uyumsuz çift
 * bozuk veridir ve yalnız bir bacağı geri almak toplamı değiştirirdi, bu yüzden
 * REDDEDİLİYOR (tahminle onarılmıyor). Aynı kural veritabanında da var
 * (`movements_transfer_reversal_pair`).
 */
async function readTransferLegs(tx: Tx, tenantId: string, original: ReversalOriginal): Promise<TransferLegs> {
  const broken = (why: string) =>
    new AppError('MOVEMENT_NOT_REVERSIBLE', `transfer ${original.transferId} is not a valid pair: ${why}`, {
      reason: 'TRANSFER_PAIR',
      transferId: original.transferId,
    })
  if (original.transferId === null) throw broken('not a transfer leg')

  const rows = await tx
    .select({ id: stockMovements.id })
    .from(stockMovements)
    .where(and(eq(stockMovements.tenantId, tenantId), eq(stockMovements.transferId, original.transferId)))
    .limit(3)
  if (rows.length !== 2) throw broken(`${rows.length} legs`)

  const legs: ReversalOriginal[] = []
  for (const row of rows) {
    const leg = row.id === original.id ? original : await readReversalOriginal(tx, tenantId, row.id)
    if (!leg) throw broken('leg not readable')
    legs.push(leg)
  }
  const out = legs.find((l) => l.reason === 'TRANSFER_OUT')
  const into = legs.find((l) => l.reason === 'TRANSFER_IN')
  if (!out || !into) throw broken('legs are not one OUT and one IN')
  if (out.productId !== into.productId) throw broken('legs are on different products')
  if (into.delta <= 0n || out.delta !== -into.delta) throw broken('legs are not exact opposites')
  if (into.depotId === null || into.depotId === out.depotId) throw broken('target is not a distinct depot')
  return { out, in: into, toDepotId: into.depotId }
}

/** Arşiv engelleri: ürün, sonra hedef depo, sonra kaynak depo. */
function transferReversalTypeBlock(legs: TransferLegs): AppError | null {
  return reversalTypeBlock(legs.in) ?? reversalTypeBlock(legs.out)
}

/**
 * Geri alma hedef depodan q düşürür. Bakılan YALNIZ hedef kova: toplam stok
 * değişmediği için toplam kontrolü burada bir şey söylemez (`reversalStockBlock`
 * önce toplama bakıyor ve "Elde x var" derdi). Kaynak kova q artıyor, her zaman
 * serbest. `allowNegative` yok.
 */
function transferReversalStockBlock(legs: TransferLegs, toQty: bigint): AppError | null {
  const qty = legs.in.delta
  if (toQty - qty >= 0n) return null
  return new AppError('REVERSAL_INSUFFICIENT_STOCK', `transfer reversal ${formatScaled(qty)} > target ${formatScaled(toQty)}`, {
    productId: legs.in.productId,
    name: legs.in.productName,
    requested: scaledToNumber(qty),
    depotId: legs.in.depotId,
    depotName: legs.in.depotName ?? '',
    available: scaledToNumber(toQty),
  })
}

/**
 * Transferden SONRA iki kovadan birinde, geri alınmamış bir sayım var mı
 * (kullanıcı kararı 2026-12-09, K4). Sayım o kovayı saydığı miktara eşitledi;
 * transferi geri almak o sonucu q kadar kaydırır. Engel değil, açık onay
 * gerektiren uyarı.
 *
 * Zaman, özgün bacağın SATIRINDAN okunuyor (JS `Date` milisaniyeye yuvarlar;
 * aynı milisaniyede transferden ÖNCE yapılmış bir sayım "sonra" sayılmasın).
 *
 * SINIR (`hasLaterCount` ile aynı, T155): farkı sıfır çıkan sayım deftere satır
 * yazmıyor; "sayıldı, doğru çıktı" burada görünmez.
 *
 * NEDEN "VAR MI" DEĞİL, KİMLİK: kullanıcı pencerede BELİRLİ bir sayımı görüp
 * onaylıyor. Yalnız "sonraki sayım var" bilgisi dönseydi, onaydan sonra yapılan
 * İKİNCİ bir sayım, miktarlar başka bir hareketle eski değerine döndüğünde
 * (sayım +2, satış −2) fark edilmezdi: gösterilen miktarlar tutar, onay "evet"
 * kalır, kullanıcı görmediği sayımın üstüne geri alırdı. Kovanın en son sayım
 * satırının kimliği onayın NEYE verildiğini söylüyor.
 */
interface TransferCountMarkers {
  /** Kaynak kovadaki en son sonraki sayım satırı; yoksa `null`. */
  from: string | null
  /** Hedef depodaki en son sonraki sayım satırı; yoksa `null`. */
  to: string | null
}

async function latestLaterCountId(
  tx: Tx,
  tenantId: string,
  legs: TransferLegs,
  depotId: string | null,
): Promise<string | null> {
  const rows = await tx.execute<{ id: string }>(sql`
    SELECT m.id
      FROM stock_movements m
     WHERE m.tenant_id = ${tenantId}
       AND m.product_id = ${legs.in.productId}
       AND m.depot_id IS NOT DISTINCT FROM ${depotId}
       AND m.reason IN ('COUNT_ADJUST_UP', 'COUNT_ADJUST_DOWN')
       AND m.created_at > (SELECT o.created_at FROM stock_movements o
                            WHERE o.tenant_id = ${tenantId} AND o.id = ${legs.in.id})
       AND NOT EXISTS (
             SELECT 1 FROM stock_movements r
              WHERE r.tenant_id = m.tenant_id AND r.reverses_id = m.id)
     ORDER BY m.created_at DESC, m.id DESC
     LIMIT 1
  `)
  return [...rows][0]?.id ?? null
}

async function transferCountMarkers(tx: Tx, tenantId: string, legs: TransferLegs): Promise<TransferCountMarkers> {
  return {
    from: await latestLaterCountId(tx, tenantId, legs, legs.out.depotId),
    to: await latestLaterCountId(tx, tenantId, legs, legs.toDepotId),
  }
}

async function writeTransferReversal(
  tx: Tx,
  actor: Actor,
  input: ReverseMovementInput,
  original: ReversalOriginal,
): Promise<ReverseMovementResponse> {
  const legs = await readTransferLegs(tx, actor.tenantId, original)
  const typeBlock = transferReversalTypeBlock(legs)
  if (typeBlock) throw typeBlock

  // KİLİT SIRASI `writeTransfer` İLE AYNI: önce hedef depo, sonra kaynak depo
  // (`FOR KEY SHARE`, transaction sonuna kadar), en son ürün kilidi. Depo
  // kilitleri birbirini bekletmiyor; yalnız arşivlemeyi (tek depo, `FOR UPDATE`)
  // bekletiyor ve arşiv ürün kilidi almıyor. Sıra değişseydi ters yönlü bir
  // transferle çapraz bekleme mümkün olurdu.
  await resolveDepot(tx, actor.tenantId, legs.toDepotId)
  if (legs.out.depotId !== null) await resolveDepot(tx, actor.tenantId, legs.out.depotId)

  const before = await lockStockRow(tx, actor.tenantId, legs.in.productId)

  // Kilit altında ikinci bakış: aynı anahtarlı eşzamanlı istek COMMIT ettiyse
  // onun çifti artık görünür; aynı istek iki farklı cevap almasın (INV-6).
  const committed = await findTransferReversalByKey(tx, actor.tenantId, input)
  if (committed) return committed

  // İKİ BACAĞA DA BAKILIYOR. İstek diğer bacaktan gelmiş olabilir; yalnız
  // istenen bacağa bakılsaydı ikinci istek tekil indekse çarpardı.
  if (
    (await isAlreadyReversed(tx, actor.tenantId, legs.out.id)) ||
    (await isAlreadyReversed(tx, actor.tenantId, legs.in.id))
  ) {
    throw new AppError('MOVEMENT_ALREADY_REVERSED', `transfer ${original.transferId} is already reversed`, {
      movementId: original.id,
    })
  }

  const qty = legs.in.delta
  const fromQty = await sumDelta(tx, actor.tenantId, legs.in.productId, legs.out.depotId)
  const toQty = await sumDelta(tx, actor.tenantId, legs.in.productId, legs.toDepotId)

  // Kullanıcı pencerede "A: 6 → 10, B: 4 → 0" gördü. Toplam değişmediği için
  // toplamı karşılaştırmak yetmez: iki kovanın gösterilen miktarı da aynı
  // olmalı. Biri değiştiyse hareket yazılmıyor, güncel sayıyla yeniden soruluyor.
  const shown: [number | undefined, bigint][] = [
    [input.expectedQty, before],
    [input.expectedFromQty, fromQty],
    [input.expectedToQty, toQty],
  ]
  if (shown.some(([seen, actual]) => seen !== undefined && scaledFromNumber(seen) !== actual)) {
    throw new AppError('REVERSAL_CONFIRM_REQUIRED', `transfer ${original.transferId}: shown stock is stale`, {
      reason: 'STOCK',
      actual: scaledToNumber(before),
      actualFrom: scaledToNumber(fromQty),
      actualTo: scaledToNumber(toQty),
    })
  }
  // Onay, kullanıcının GÖRDÜĞÜ sayımlara bağlı. İşaretçi gönderilmemişse ya da
  // kovalardan birinin güncel sayımı farklıysa onay geçersiz: eksik işaretçiyi
  // "onaylandı" saymak, kutuyu işaretleyen ama sayımı hiç görmemiş bir isteği
  // geçirirdi. Sayım yoksa (iki işaretçi de `null`) onay aranmıyor.
  const counts = await transferCountMarkers(tx, actor.tenantId, legs)
  const acknowledged =
    input.acknowledgeLaterCount === true &&
    (input.acknowledgedFromCountId ?? null) === counts.from &&
    (input.acknowledgedToCountId ?? null) === counts.to
  if ((counts.from !== null || counts.to !== null) && !acknowledged) {
    throw new AppError('REVERSAL_CONFIRM_REQUIRED', `transfer ${original.transferId} has a later count`, {
      reason: 'LATER_COUNT',
      kind: 'TRANSFER',
    })
  }

  const stockBlock = transferReversalStockBlock(legs, toQty)
  if (stockBlock) throw stockBlock

  // ÖNCE GİRİŞ, SONRA ÇIKIŞ: projeksiyon her satırda güncelleniyor; çıkış önce
  // yazılsaydı toplam bir an için q eksilirdi. İki satır aynı transaction'da:
  // biri yazılamazsa ikisi de yok. Veritabanı da COMMIT'te çifti sınıyor.
  const keys = transferReversalKeys(input.idempotencyKey)
  const common = {
    tenantId: actor.tenantId,
    productId: legs.in.productId,
    userId: actor.userId,
    note: input.note,
    clientCreatedAt: new Date(input.clientCreatedAt),
  }
  const [backToSource] = await tx
    .insert(stockMovements)
    .values({
      ...common,
      delta: formatScaled(qty),
      reason: 'REVERSAL_IN',
      depotId: legs.out.depotId,
      reversesId: legs.out.id,
      idempotencyKey: keys.out,
    })
    .returning({ id: stockMovements.id })
  const [outOfTarget] = await tx
    .insert(stockMovements)
    .values({
      ...common,
      delta: formatScaled(-qty),
      reason: 'REVERSAL_OUT',
      depotId: legs.in.depotId,
      reversesId: legs.in.id,
      idempotencyKey: keys.in,
    })
    .returning({ id: stockMovements.id })
  if (!backToSource || !outOfTarget) throw new AppError('SERVER_ERROR', 'ledger insert returned no row')

  // Toplam değişmemeli; değiştiyse projeksiyon ile defter ayrıştı (INV-1).
  const after = await readStockQty(tx, actor.tenantId, legs.in.productId)
  if (after !== before) {
    throw new AppError('SERVER_ERROR', 'transfer reversal changed the total stock', {
      before: scaledToNumber(before),
      after: scaledToNumber(after),
    })
  }

  const requestedOut = original.id === legs.out.id
  return {
    movementId: requestedOut ? backToSource.id : outOfTarget.id,
    reversesId: original.id,
    productId: legs.in.productId,
    productName: legs.in.productName,
    delta: scaledToNumber(requestedOut ? qty : -qty),
    newQty: scaledToNumber(after),
    duplicate: false,
    pairMovementId: requestedOut ? outOfTarget.id : backToSource.id,
  }
}

/**
 * Aynı anahtarla yazılmış transfer geri alma çifti. İstek, yazılmış çiftle
 * AYNI işlem olmalı: aynı transfer (iki bacaktan herhangi biri) ve aynı neden.
 * Anahtar başka bir transferin geri almasınınsa ya da neden farklıysa
 * "başarılı" dönmek, yazılmamış bir geri almayı yazılmış gösterirdi.
 */
async function findTransferReversalByKey(
  tx: Tx,
  tenantId: string,
  input: ReverseMovementInput,
): Promise<ReverseMovementResponse | undefined> {
  const keys = transferReversalKeys(input.idempotencyKey)
  const rows = await tx
    .select({
      movementId: stockMovements.id,
      reversesId: stockMovements.reversesId,
      note: stockMovements.note,
      productId: stockMovements.productId,
      productName: products.name,
      delta: stockMovements.delta,
      qty: currentStock.qty,
    })
    .from(stockMovements)
    .innerJoin(products, eq(products.id, stockMovements.productId))
    .leftJoin(
      currentStock,
      and(eq(currentStock.tenantId, stockMovements.tenantId), eq(currentStock.productId, stockMovements.productId)),
    )
    .where(and(eq(stockMovements.tenantId, tenantId), inArray(stockMovements.idempotencyKey, [keys.out, keys.in])))
    .limit(2)
  if (rows.length === 0) return undefined

  const requested = rows.find((r) => r.reversesId === input.movementId)
  const pair = rows.find((r) => r !== requested)
  if (!requested || !pair || requested.reversesId === null || requested.note !== input.note) {
    throw validationError(
      [{ path: 'idempotencyKey', message: 'Bu işlem anahtarı başka bir kayıtta kullanılmış; sayfayı yenileyip yeniden deneyin' }],
      'VALIDATION_FAILED',
    )
  }
  return {
    movementId: requested.movementId,
    reversesId: requested.reversesId,
    productId: requested.productId,
    productName: requested.productName,
    delta: scaledToNumber(parseScaled(requested.delta)),
    newQty: scaledToNumber(requested.qty ? parseScaled(requested.qty) : 0n),
    duplicate: true,
    pairMovementId: pair.movementId,
  }
}

/**
 * Onay penceresinin gösterdiği durum (T127). YALNIZ OKUR. Engel varsa `blocked`
 * dolu ve pencere onay düğmesini kapatıyor. Karar burada verilmiyor:
 * `reverseMovement` her şeyi kilit altında yeniden sınıyor; önizleme yalnız
 * kullanıcının neyi onayladığını gösteriyor.
 */
export interface ReversalPreview {
  movementId: string
  productId: string
  productName: string
  productSku: string
  unit: string
  userName: string
  createdAt: Date
  reason: MovementReason
  /** Özgün hareketin işaretli miktarı. */
  delta: number
  note: string | null
  /** `null`: hareket depoya atanmamış stokta. */
  depotName: string | null
  /** İşletmede depo var ve hareket depoya atanmamış kovada. */
  unassigned: boolean
  /** Dosya aktarımından gelen hareket; aktarım kaydı değişmez. */
  fromImport: boolean
  totalBefore: number
  totalAfter: number
  /** Kova (depo ya da atanmamış) miktarı; işletmede depo yoksa `null`. */
  bucketBefore: number | null
  bucketAfter: number | null
  isCount: boolean
  laterCount: boolean
  blocked: { code: string; details: Record<string, unknown> } | null
  /**
   * Hareket bir transfer ya da depoya atama bacağıysa dolu (T271): geri alma
   * iki bacağı birlikte kapsıyor. `totalAfter` bu durumda `totalBefore`'a eşit;
   * `laterCount` iki kovadan birindeki sonraki sayımı söylüyor.
   */
  transfer: {
    /** `null`: kaynak depoya atanmamış stok (depoya atama). */
    fromDepotName: string | null
    toDepotName: string
    /** Taşınan pozitif miktar. */
    qty: number
    fromBefore: number
    fromAfter: number
    toBefore: number
    toAfter: number
    /**
     * Kaynak ve hedef kovadaki en son sonraki sayım satırı; yoksa `null`.
     * Kullanıcının onayı bu iki kimliğe bağlanıyor ve kapıya geri gönderiliyor.
     */
    fromCountId: string | null
    toCountId: string | null
  } | null
}

export async function getReversalPreview(
  actor: Actor,
  movementId: string,
  options: { db?: Db } = {},
): Promise<ReversalPreview> {
  requirePermission(actor, 'movement:reverse')
  const id = parseOrThrow(z.string().uuid(), movementId)

  return withTenant(
    actor.tenantId,
    async (tx) => {
      const original = await readReversalOriginal(tx, actor.tenantId, id)
      if (!original) throw new AppError('NOT_FOUND', `movement ${id} not found`, { movementId: id })
      if (original.transferId !== null) return transferReversalPreview(tx, actor.tenantId, original)

      const delta = -original.delta
      const total = await readStockQty(tx, actor.tenantId, original.productId)
      const bucket = await sumDelta(tx, actor.tenantId, original.productId, original.depotId)
      const [anyDepot] = await tx
        .select({ id: depots.id })
        .from(depots)
        .where(eq(depots.tenantId, actor.tenantId))
        .limit(1)
      const hasDepots = anyDepot !== undefined

      const block =
        ((await isAlreadyReversed(tx, actor.tenantId, original.id))
          ? new AppError('MOVEMENT_ALREADY_REVERSED', `movement ${original.id} is already reversed`)
          : null) ??
        reversalTypeBlock(original) ??
        reversalStockBlock(original, delta, total, bucket)

      return {
        movementId: original.id,
        productId: original.productId,
        productName: original.productName,
        productSku: original.productSku,
        unit: original.unit,
        userName: original.userName,
        createdAt: original.createdAt,
        reason: original.reason,
        delta: scaledToNumber(original.delta),
        note: original.note,
        depotName: original.depotName,
        unassigned: hasDepots && original.depotId === null,
        fromImport: original.importRunId !== null,
        totalBefore: scaledToNumber(total),
        totalAfter: scaledToNumber(total + delta),
        bucketBefore: hasDepots ? scaledToNumber(bucket) : null,
        bucketAfter: hasDepots ? scaledToNumber(bucket + delta) : null,
        isCount: COUNT_REASONS.includes(original.reason),
        laterCount: await hasLaterCount(tx, actor.tenantId, original),
        blocked: block ? { code: block.code, details: block.details } : null,
        transfer: null,
      }
    },
    options.db,
  )
}

/** Transfer ya da depoya atama bacağının önizlemesi; yazma yoluyla aynı engeller, aynı sıra. */
async function transferReversalPreview(tx: Tx, tenantId: string, original: ReversalOriginal): Promise<ReversalPreview> {
  const legs = await readTransferLegs(tx, tenantId, original)
  const qty = legs.in.delta
  const total = await readStockQty(tx, tenantId, legs.in.productId)
  const fromQty = await sumDelta(tx, tenantId, legs.in.productId, legs.out.depotId)
  const toQty = await sumDelta(tx, tenantId, legs.in.productId, legs.toDepotId)
  const isOut = original.id === legs.out.id
  const counts = await transferCountMarkers(tx, tenantId, legs)

  const reversed =
    (await isAlreadyReversed(tx, tenantId, legs.out.id)) || (await isAlreadyReversed(tx, tenantId, legs.in.id))
  const block =
    (reversed ? new AppError('MOVEMENT_ALREADY_REVERSED', `transfer ${original.transferId} is already reversed`) : null) ??
    transferReversalTypeBlock(legs) ??
    transferReversalStockBlock(legs, toQty)

  return {
    movementId: original.id,
    productId: original.productId,
    productName: original.productName,
    productSku: original.productSku,
    unit: original.unit,
    userName: original.userName,
    createdAt: original.createdAt,
    reason: original.reason,
    delta: scaledToNumber(original.delta),
    note: original.note,
    depotName: original.depotName,
    // Transfer yalnız depolu işletmede yazılabiliyor.
    unassigned: original.depotId === null,
    fromImport: false,
    totalBefore: scaledToNumber(total),
    totalAfter: scaledToNumber(total),
    bucketBefore: scaledToNumber(isOut ? fromQty : toQty),
    bucketAfter: scaledToNumber(isOut ? fromQty + qty : toQty - qty),
    isCount: false,
    laterCount: counts.from !== null || counts.to !== null,
    blocked: block ? { code: block.code, details: block.details } : null,
    transfer: {
      fromDepotName: legs.out.depotId === null ? null : (legs.out.depotName ?? ''),
      toDepotName: legs.in.depotName ?? '',
      qty: scaledToNumber(qty),
      fromBefore: scaledToNumber(fromQty),
      fromAfter: scaledToNumber(fromQty + qty),
      toBefore: scaledToNumber(toQty),
      toAfter: scaledToNumber(toQty - qty),
      fromCountId: counts.from,
      toCountId: counts.to,
    },
  }
}

// ---------------------------------------------------------------------------

/**
 * ============================================================================
 * BİRİM HASSASİYETİ — EFEKTİF MİKTARDA (T130)
 *
 * Kural YAZILAN sayıya bakıyor: girilen miktar × barkod çarpanı, ürünün
 * biriminde. Adetli üründe 0,5 tekli barkodla reddediliyor; 0,5 koli × 12 =
 * 6 adet geçiyor, 0,1 koli × 12 = 1,2 adet reddediliyor. Kontrol ölçekli
 * bigint üzerinde (INV-8) ve satır kilidinden ÖNCE: reddedilen istek kilit
 * tutmuyor, defterde iz bırakmıyor.
 *
 * ŞEMADA DEĞİL, BURADA: birim ürünün özelliği ve barkod çözülmeden
 * bilinmiyor. İçe aktarma önizlemesi aynı kuralı erken gösteriyor ama karar
 * burada veriliyor; ikisi çelişirse geçerli olan bu.
 *
 * Çarpım 3 ondalığı aşarsa (`multiplyScaled` fırlatır) bu da kullanıcı
 * girdisi hatası: eskiden ham hata olarak 500'e düşüyordu.
 * ============================================================================
 */
function effectiveQuantity(qty: number, qtyMultiplier: string, unit: Unit): bigint {
  const multiplier = parseScaled(qtyMultiplier)
  let effective: bigint
  try {
    effective = multiplyScaled(scaledFromNumber(qty), multiplier)
  } catch (err) {
    if (!(err instanceof NumericFormatError)) throw err
    throw validationError(
      [{ path: 'qty', message: `En fazla ${QTY_SCALE} ondalık basamak` }],
      'INVALID_QUANTITY',
    )
  }

  const decimals = unitDecimals(unit)
  if (!fitsDecimals(effective, decimals)) {
    throw new AppError(
      'INVALID_QUANTITY',
      `effective qty ${formatScaled(effective)} does not fit unit ${unit}`,
      {
        unit,
        decimals,
        multiplier: scaledToNumber(multiplier),
        effectiveQty: scaledToNumber(effective),
      },
    )
  }
  return effective
}

function parseInput(raw: unknown): CreateMovementInput {
  const parsed = createMovementSchema.safeParse(raw)
  if (parsed.success) return parsed.data

  const issues = issuesOf(parsed.error)
  // Miktar hatası kendi koduna sahip: kullanıcıya "girilen bilgilerde hata
  // var" yerine "miktar sıfırdan büyük olmalı" gösterilebilsin.
  const onlyQty = issues.every((i) => i.path === 'qty')
  throw validationError(issues, onlyQty ? 'INVALID_QUANTITY' : 'VALIDATION_FAILED')
}

/**
 * Envanter düzeltmesini olağan hareket girdisine çevirir. Sebep ve miktar
 * FARKTAN türüyor, çağırandan gelmiyor: fark ölçekli tamsayıda hesaplanıyor
 * (INV-8), işaret sebebi seçiyor. Fark sıfırsa hareket yok; defterde
 * `delta <> 0` CHECK'i de bunu zorluyor ama kullanıcıya anlaşılır hata burada.
 */
function parseInventoryInput(raw: unknown): {
  input: CreateMovementInput
  inventory: InventoryCheck
} {
  const parsed = inventoryAdjustmentSchema.safeParse(raw)
  if (!parsed.success) {
    const issues = issuesOf(parsed.error)
    const onlyQty = issues.every((i) => i.path === 'targetQty' || i.path === 'expectedQty')
    throw validationError(issues, onlyQty ? 'INVALID_QUANTITY' : 'VALIDATION_FAILED')
  }
  const adj = parsed.data
  const expected = scaledFromNumber(adj.expectedQty)
  const target = scaledFromNumber(adj.targetQty)
  const diff = target - expected
  if (diff === 0n) {
    throw validationError(
      [{ path: 'targetQty', message: 'Depodaki miktar zaten bu değerde; hareket gerekmiyor' }],
      'VALIDATION_FAILED',
    )
  }

  return {
    input: {
      idempotencyKey: adj.idempotencyKey,
      productId: adj.productId,
      ...(adj.depotId !== null ? { depotId: adj.depotId } : {}),
      qty: scaledToNumber(diff < 0n ? -diff : diff),
      reason: diff > 0n ? 'COUNT_ADJUST_UP' : 'COUNT_ADJUST_DOWN',
      ...(adj.note ? { note: adj.note } : {}),
      clientCreatedAt: adj.clientCreatedAt,
      priceEstimated: false,
      allowNegative: false,
      fromUnassigned: false,
    },
    inventory: { depotId: adj.depotId, expected, target },
  }
}

interface WriteFlags {
  requireFirstMovement: boolean
  inventory: InventoryCheck | undefined
  importRunId: string | null
  guard: ((tx: Tx) => Promise<void>) | undefined
  /** Fiyatsız OPENING yalnız yeni ürünün başlangıç stoğunda (PRC-05, `writeInitialStock`). */
  allowUnpricedOpening: boolean
}

/** Yeni ürün formunun başlangıç stoğu: ürün, miktar ve isteğe bağlı depo. */
export interface InitialStockInput {
  productId: string
  qty: number
  depotId?: string
  /** Ürünün alış fiyatı; yoksa hareket fiyatsız yazılıyor (PRC-05 istisnası). */
  unitPrice?: number
}

/**
 * ============================================================================
 * YENİ ÜRÜNÜN BAŞLANGIÇ STOĞU — çağıranın transaction'ında (T259)
 *
 * Ürün formu ürünü ve başlangıç stoğunu TEK transaction'da yazıyor: `createMovement`
 * kendi transaction'ını açtığı için ayrı çağrılsaydı, stok reddedildiğinde (depo
 * seçilmedi, birime uymayan miktar) ürün stoksuz kalırdı ve kullanıcı aynı stok
 * koduyla yeniden deneyemezdi. Bu yüzden aynı kapının içi (`writeMovement`) burada,
 * aynı modülde (INV-3) çağrılıyor: yetki, şema, depo kuralı, birim hassasiyeti,
 * kilit, ilk hareket ve idempotency `createMovement` ile aynı.
 *
 * Sebep her zaman OPENING ve sunucu seçiyor; istemci sebep ya da fiyat seçemiyor.
 * Fiyatsız OPENING YALNIZ burada (PRC-05, kullanıcı kararı 2026-12-02): yeni ürünün
 * alış fiyatı bilinmeyebilir ve ürün oluşturmayı engellememeli. Değer kaybolmuyor:
 * stok değeri hareketin değil ürünün güncel alış fiyatından (PRC-12), fiyat
 * sonradan girilince değere giriyor; o zamana kadar "fiyatı bilinmeyen" sayılıyor.
 * Hareket ekranındaki OPENING'de fiyat zorunluluğu değişmedi.
 *
 * Deadlock yeniden denemesi yok: ürün bu transaction'da açıldı, satırını başka
 * kimse kilitleyemiyor.
 * ============================================================================
 */
export async function writeInitialStock(
  tx: Tx,
  actor: Actor,
  initial: InitialStockInput,
): Promise<CreateMovementResponse> {
  const alanlar: LogFields = { tenantId: actor.tenantId, userId: actor.userId, source: 'web' }
  return logged(
    'hareket',
    alanlar,
    async () => {
      requirePermission(actor, 'movement:create')
      const input = parseInput({
        idempotencyKey: randomUUID(),
        productId: initial.productId,
        ...(initial.depotId ? { depotId: initial.depotId } : {}),
        qty: initial.qty,
        reason: 'OPENING',
        ...(initial.unitPrice !== undefined ? { unitPrice: initial.unitPrice } : {}),
        clientCreatedAt: new Date().toISOString(),
      })
      alanlar.reason = input.reason
      alanlar.idempotencyKey = input.idempotencyKey
      return writeMovement(tx, actor, input, {
        requireFirstMovement: true,
        inventory: undefined,
        importRunId: null,
        guard: undefined,
        allowUnpricedOpening: true,
      })
    },
    (result) => ({ productId: result.productId, delta: result.delta.toString(), duplicate: result.duplicate }),
  )
}

async function writeMovement(
  tx: Tx,
  actor: Actor,
  input: CreateMovementInput,
  flags: WriteFlags,
): Promise<CreateMovementResponse> {
  const duplicate = await findByIdempotencyKey(tx, actor.tenantId, input.idempotencyKey)
  if (duplicate) return duplicate

  const target =
    input.barcode !== undefined
      ? await resolveBarcode(tx, actor.tenantId, input.barcode)
      : await resolveProduct(tx, actor.tenantId, input.productId)

  if (target.archivedAt !== null) {
    throw new AppError('PRODUCT_ARCHIVED', `product ${target.productId} is archived`, {
      productId: target.productId,
      name: target.productName,
    })
  }

  if (input.locationId) await assertLocationExists(tx, actor.tenantId, input.locationId)

  // Atanmamış Stok (A1) bir depo değil: seçildiyse hareket depoya atanmamış
  // kovadan düşüyor, depo çözümü hiç yapılmıyor.
  const depot = input.fromUnassigned ? null : await resolveDepot(tx, actor.tenantId, input.depotId)

  // DEPOSUZ ENVANTER DÜZELTMESİ yalnız hiç deposu olmayan işletmede. Depo
  // kimliği verilmeyince `resolveDepot` tek depoyu kendisi seçiyor (DAT-23);
  // burada izin verilseydi sayım, kullanıcının gördüğü toplam yerine o depoya
  // yazılırdı. İki ve daha çok depoda `resolveDepot` zaten DEPOT_REQUIRED.
  if (flags.inventory && flags.inventory.depotId === null && depot !== null) {
    throw new AppError('DEPOT_REQUIRED', 'tenant has a depot; inventory adjustment needs one', {
      reason: 'INVENTORY_HAS_DEPOT',
    })
  }

  const effectiveQty = effectiveQuantity(input.qty, target.qtyMultiplier, target.unit as Unit)
  const delta = toDelta(1, input.reason) === 1 ? effectiveQty : -effectiveQty

  // Atanmamış kova yalnız küçülüyor (PRD-17): mal kabulü buraya yazılsaydı
  // yeni stoğun deposu da bilinmez olurdu. Mal kabulü gerçek bir depoya.
  if (input.fromUnassigned && delta > 0n) {
    throw new AppError('UNASSIGNED_OUT_ONLY', 'unassigned stock can only be reduced', {
      reason: input.reason,
    })
  }

  // Fark tam sayı olsa bile HEDEF ürünün biriminde olmalı: adetli üründe
  // 0,5'ten 2,5'e çıkan bir sayım farkı (2) geçerdi ama depoya 2,5 adet yazardı.
  if (flags.inventory) {
    const decimals = unitDecimals(target.unit as Unit)
    if (!fitsDecimals(flags.inventory.target, decimals)) {
      throw new AppError(
        'INVALID_QUANTITY',
        `target qty ${formatScaled(flags.inventory.target)} does not fit unit ${target.unit}`,
        { unit: target.unit, decimals },
      )
    }
  }

  const before = await lockStockRow(tx, actor.tenantId, target.productId)
  // Kira kontrolü kilitten sonraki ilk adım: sonraki kontrollerin hatası
  // (STOCK_CHANGED gibi) iptal edilmiş kayıtta "işlenmedi"nin önüne geçmesin.
  if (flags.guard) await flags.guard(tx)
  const expected = before + delta

  if (flags.requireFirstMovement) {
    const [prior] = await tx
      .select({ id: stockMovements.id })
      .from(stockMovements)
      .where(
        and(
          eq(stockMovements.tenantId, actor.tenantId),
          eq(stockMovements.productId, target.productId),
        ),
      )
      .limit(1)
    if (prior) {
      // Aynı anahtarla eşzamanlı ikinci çağrı (iki sekme, çift tıklama):
      // önceki hareket İLK çağrının yazdığı devirin kendisi. Hata değil,
      // duplicate (INV-6). Kilit altındayız ve ilk çağrı COMMIT etti; arama
      // onu görüyor. Bu satır olmasaydı aynı istek iki farklı cevap alırdı.
      const same = await findByIdempotencyKey(tx, actor.tenantId, input.idempotencyKey)
      if (same) return same
      throw new AppError('PRODUCT_HAS_MOVEMENTS', `product ${target.productId} already has movements`, {
        productId: target.productId,
        name: target.productName,
      })
    }
  }

  if (flags.inventory) {
    // ÖNİZLEME İLE UYGULAMA ARASI. Dosya önizlenirken depo 10'du; kilit
    // alınana kadar 3 satıldıysa depo 7. Hedefe (5) yazmak satışı geri almak
    // olurdu: kullanıcı önizlemede 10 → 5 gördü, 7 → 5'i hiç onaylamadı.
    const depotQty = await sumDelta(tx, actor.tenantId, target.productId, flags.inventory.depotId)
    if (depotQty !== flags.inventory.expected) {
      throw new AppError(
        'STOCK_CHANGED',
        `depot qty ${formatScaled(depotQty)} != expected ${formatScaled(flags.inventory.expected)}`,
        {
          reason: 'DEPOT_QTY',
          productId: target.productId,
          name: target.productName,
          expected: scaledToNumber(flags.inventory.expected),
          actual: scaledToNumber(depotQty),
        },
      )
    }
    // DEPOYA ATANMAMIŞ STOK. Eski stoğun hangi depoda olduğu bilinmiyor;
    // yanına depo sayımı yazılsaydı aynı mal iki kez sayılırdı (toplam
    // şişerdi). Ürün önce depoya atanmalı; satır yazılmıyor. Deposuz
    // düzeltmede hedef zaten atanmamış miktarın kendisi: yukarıda sınandı.
    const unassigned =
      flags.inventory.depotId === null ? 0n : await sumDelta(tx, actor.tenantId, target.productId, null)
    if (unassigned !== 0n) {
      throw new AppError('STOCK_CHANGED', `unassigned stock ${formatScaled(unassigned)}`, {
        reason: 'UNASSIGNED',
        productId: target.productId,
        name: target.productName,
        unassigned: scaledToNumber(unassigned),
      })
    }
    // Envanterde yetersiz stok kontrolü YOK: hedef negatif olamaz ve depo
    // kilit altında tam beklenen değerde, yani depo tam hedefe iniyor.
  }

  // ATANMAMIŞ STOKTAN ÇIKIŞ yalnız mevcut atanmamış miktardan, kilit altında.
  // `allowNegative` bunu AŞAMIYOR: atanmamış kova eksiye düşseydi deposu
  // bilinmeyen "eksi stok" doğardı; hiçbir sayım onu bir depoya bağlayamaz
  // ve toplam, depoların toplamından sessizce ayrışırdı.
  if (input.fromUnassigned) {
    const unassigned = await sumDelta(tx, actor.tenantId, target.productId, null)
    if (unassigned + delta < 0n) {
      throw new AppError(
        'INSUFFICIENT_STOCK',
        `requested ${formatScaled(-delta)} > unassigned ${formatScaled(unassigned)}`,
        {
          productId: target.productId,
          name: target.productName,
          source: 'UNASSIGNED',
          available: scaledToNumber(unassigned),
          requested: scaledToNumber(-delta),
        },
      )
    }
  }

  if (!flags.inventory && delta < 0n && !input.allowNegative) {
    // Kontrol SADECE çıkışlara uygulanıyor. `expected < 0` tek başına
    // yetmez: stok zaten -5 iken +3'lük bir MAL KABULÜ de -2'de kalır ve
    // reddedilirdi. O zaman negatife düşmüş bir ürünü mal girişiyle
    // düzeltmek imkansız olur, tek çare admin'in her seferinde
    // `allowNegative` ile giriş yapması olurdu. Giriş her zaman serbest:
    // stoğu gerçeğe yaklaştırıyor.
    if (expected < 0n) {
      throw new AppError(
        'INSUFFICIENT_STOCK',
        `requested ${formatScaled(-delta)} > available ${formatScaled(before)}`,
        {
          productId: target.productId,
          name: target.productName,
          available: scaledToNumber(before),
          requested: scaledToNumber(-delta),
        },
      )
    }
    // DEPO BAZINDA. Toplam yetiyor diye depo 1'den, depo 2'deki mal
    // satılamaz: depo 1 eksiye düşer, toplam doğru göründüğü için kimse fark
    // etmez ve bir sonraki depo sayımında fark "kayıp" diye yazılır.
    if (depot !== null) {
      const depotQty = await sumDelta(tx, actor.tenantId, target.productId, depot.id)
      if (depotQty + delta < 0n) {
        const unassigned = await sumDelta(tx, actor.tenantId, target.productId, null)
        throw new AppError(
          'INSUFFICIENT_STOCK',
          `requested ${formatScaled(-delta)} > depot available ${formatScaled(depotQty)}`,
          {
            productId: target.productId,
            name: target.productName,
            depotId: depot.id,
            depotName: depot.name,
            available: scaledToNumber(depotQty),
            requested: scaledToNumber(-delta),
            unassigned: scaledToNumber(unassigned),
          },
        )
      }
    }
  }

  // Liste fiyatı hata metnine YALNIZCA görmeye yetkili role konuyor
  // (tehdit S7). Bkz. `resolvePrice`.
  //
  // "Bugün" SUNUCU saatinden: istemciden gelseydi ileri tarihli fiyat
  // kontrolü (T89) istemcinin saatini geri alarak atlanırdı.
  const price = resolvePrice(input, target, canSeePrices(actor.role), todayIso(), flags.allowUnpricedOpening)

  const [inserted] = await tx
    .insert(stockMovements)
    .values({
      tenantId: actor.tenantId,
      productId: target.productId,
      userId: actor.userId,
      barcodeId: target.barcodeId,
      delta: formatScaled(delta),
      reason: input.reason,
      note: input.note ?? null,
      locationId: input.locationId ?? null,
      depotId: depot?.id ?? null,
      importRunId: flags.importRunId,
      unitPrice: price.unitPrice,
      listPrice: price.listPrice,
      clientListPrice: price.clientListPrice,
      priceSource: price.priceSource,
      priceOverrideReason: price.priceOverrideReason,
      priceDate: price.priceDate,
      idempotencyKey: input.idempotencyKey,
      clientCreatedAt: new Date(input.clientCreatedAt),
    })
    .returning({ id: stockMovements.id })

  if (!inserted) throw new AppError('SERVER_ERROR', 'ledger insert returned no row')

  // Projeksiyonu trigger yazdı. Hesabımızla karşılaştırıyoruz: eşit
  // değilse invariant kırıldı ve bunu kullanıcıya yanlış sayı göstererek
  // öğrenmektense burada patlamak iyidir (PLAN.md T37).
  const after = await readStockQty(tx, actor.tenantId, target.productId)
  if (after !== expected) {
    throw new AppError('SERVER_ERROR', 'projection diverged from ledger', {
      productId: target.productId,
      expected: formatScaled(expected),
      actual: formatScaled(after),
    })
  }

  return {
    movementId: inserted.id,
    productId: target.productId,
    productName: target.productName,
    effectiveQty: scaledToNumber(effectiveQty),
    delta: scaledToNumber(delta),
    newQty: scaledToNumber(after),
    duplicate: false,
  }
}

/**
 * ============================================================================
 * KASA AÇIĞI KONTROLÜ — FİYATIN SUNUCUDA KARARA BAĞLANMASI (T88)
 *
 * Senaryo: fiş liste fiyatından 110 ₺ yazıyor, müşteri tanıdık diye 100 ₺
 * ödüyor, kasada 10 ₺ açık kalıyor. Amaç açığı ENGELLEMEK DEĞİL, GİZLENEMEZ
 * yapmak.
 *
 *   list_price         110  sunucunun üründen OKUDUĞU, harekete dondurulan
 *   client_list_price  110  istemcinin gördüğünü İDDİA ETTİĞİ
 *   unit_price         100  gerçekte ne olduğu
 *   fark                10  ürün sonradan düzenlense de değişmez
 *
 * OTORİTE SUNUCUDA. İstemcinin gönderdiği liste fiyatı karşılaştırmaya HİÇ
 * girmiyor; girseydi kontrolün tamamı kağıt üzerinde kalırdı: fiyatı elle
 * yazan bir istemci `listPrice: 100` gönderip sapmayı sıfırlar, sebep hiç
 * sorulmaz, açık da hiç görünmezdi.
 *
 * LİSTE FİYATI HAREKETE DONDURULUYOR. `products.sale_price` sonradan
 * 110 → 120 olursa geçmişteki 10 ₺'lik açık geriye dönük 20 ₺'ye dönüşürdü.
 * Defter tam da bunun için append-only; o günkü liste fiyatı da hareketle
 * birlikte donmalı.
 * ============================================================================
 */
interface ResolvedPrice {
  unitPrice: string | null
  listPrice: string | null
  clientListPrice: string | null
  priceSource: PriceSource | null
  priceOverrideReason: string | null
  priceDate: string | null
}

/**
 * ============================================================================
 * AÇILIŞ DEĞERLEMESİ — FİYATIN EKONOMİK TARİHİ (T89)
 *
 * 5 yıldır rafta duran mal bugün sisteme giriliyor. Hareketin tarihi bugün,
 * fiyatın tarihi 5 yıl önce. Bu iki tarih AYRI olmak zorunda: aynı sayılsaydı
 * enflasyon düzeltmesi (T90) o fiyatı bugünün parası sanar ve yenileme
 * maliyetini olduğundan düşük hesaplardı.
 *
 * GEÇMİŞ TARİHLİ FİYAT LİSTE FİYATIYLA KARŞILAŞTIRILMIYOR. 5 yıl önceki
 * 45 ₺'yi bugünkü 80 ₺'lik listeyle kıyaslamak kategori hatası: aradaki
 * fark bir indirim değil, enflasyon. Sapma sebebi sormak kullanıcıyı her
 * devir satırında anlamsız bir seçime zorlardı.
 *
 * AMA BU BİR KAÇAK OLAMAZ. Satışta geçmiş tarih serbest bırakılsaydı kasa
 * açığı kontrolü (T88) tek alanla atlanırdı: çalışan fiyat tarihine dünü
 * yazar, karşılaştırma düşer, 10 ₺'lik açık sebepsiz kaydedilir. Bu yüzden
 * geçmiş tarih YALNIZCA satış dayanağı OLMAYAN sebeplerde kabul ediliyor —
 * satış ve müşteri iadesinde fiyatın anı, işlemin anıdır.
 * ============================================================================
 */
function resolvePriceDate(input: CreateMovementInput, today: string): string | null {
  if (input.priceDate === undefined) return null
  if (input.priceDate > today) {
    throw new AppError('PRICE_DATE_INVALID', `price date ${input.priceDate} is in the future`, {
      reason: 'FUTURE',
      priceDate: input.priceDate,
    })
  }
  if (input.priceDate < today && reasonPriceBasis(input.reason) === 'SALE') {
    throw new AppError(
      'PRICE_DATE_INVALID',
      `past price date ${input.priceDate} not allowed for sale-based ${input.reason}`,
      { reason: 'PAST_ON_SALE', priceDate: input.priceDate },
    )
  }
  // Bugünse yazmaya değmez: sütunun sözleşmesi "boş = hareket tarihi".
  return input.priceDate === today ? null : input.priceDate
}

interface PriceContext {
  purchasePrice: string | null
  salePrice: string | null
}

/** `numeric(12,2)` metnini sayıya çevirir. Kuruş sınırlı, güvenli. */
function money(value: string | null): number | null {
  return value === null ? null : Number(value)
}

/**
 * Bugünün tarihi `YYYY-MM-DD`, YEREL saat diliminde.
 *
 * `toISOString()` UTC'ye çeviriyor ve Türkiye'de (UTC+3) gece yarısından
 * 03:00'e kadar DÜNÜ döndürürdü. O aralıkta girilen "bugün" tarihli bir
 * fiyat geçmiş sayılır, liste karşılaştırması sessizce düşer ve kasa
 * açığı kontrolü her gece üç saat kapalı kalırdı.
 */
function todayIso(now = new Date()): string {
  const p = (n: number) => String(n).padStart(2, '0')
  return `${now.getFullYear()}-${p(now.getMonth() + 1)}-${p(now.getDate())}`
}

function resolvePrice(
  input: CreateMovementInput,
  product: PriceContext,
  canSeeAllPrices: boolean,
  today: string,
  allowUnpricedOpening: boolean,
): ResolvedPrice {
  const basis = reasonPriceBasis(input.reason)
  const priceDate = resolvePriceDate(input, today)

  // Para el değiştirmeyen sebepler (fire, kullanım, sayım düzeltmesi).
  // Fiyat SESSİZCE YUTULMUYOR: kullanıcı yazdığı tutarın kaydedildiğini
  // sanır, oysa raporda hiç görünmezdi.
  if (basis === null) {
    if (input.unitPrice !== undefined) {
      throw new AppError('PRICE_NOT_APPLICABLE', `reason ${input.reason} carries no price`, {
        reason: input.reason,
        reasonLabel: reasonLabel(input.reason as MovementReason),
      })
    }
    return {
      unitPrice: null,
      listPrice: null,
      clientListPrice: null,
      priceSource: null,
      priceOverrideReason: null,
      priceDate: null,
    }
  }

  const listPrice = money(basis === 'SALE' ? product.salePrice : product.purchasePrice)

  if (input.unitPrice === undefined) {
    // DEVİRDE FİYAT ZORUNLU (T89). Defter append-only: fiyatsız yazılan
    // bir devir satırının değeri sonradan EKLENEMEZ, yani o stok sonsuza
    // kadar değersiz görünür. Tek şansı bu ekran.
    //
    // Diğer sebeplerde zorunlu DEĞİL: bugünün akışını kıran bir
    // zorunluluk, veri toplanmaya başlamadan kullanıcıyı formdan
    // kaçırırdı (T88).
    //
    // İstisna (PRC-05, T259): yeni ürünün başlangıç stoğu (`writeInitialStock`).
    if (input.reason === 'OPENING' && !allowUnpricedOpening) {
      throw new AppError('PRICE_REQUIRED', 'OPENING movements must carry a unit price', {
        reason: input.reason,
        reasonLabel: reasonLabel(input.reason as MovementReason),
      })
    }
    return {
      unitPrice: null,
      // Fiyat yoksa liste fiyatı da yazılmıyor: tek başına bir liste
      // fiyatı "bu fiyattan işlem gördü" gibi okunur, oysa hiçbir fiyat
      // kaydedilmedi.
      listPrice: null,
      clientListPrice: null,
      priceSource: null,
      priceOverrideReason: null,
      priceDate: null,
    }
  }

  /**
   * Fiyat BAŞKA BİR ANA ait mi. İki durumda liste fiyatı dondurulmuyor ve
   * sapma sebebi sorulmuyor, çünkü kıyaslanacak bir "olması gereken" yok:
   *
   *   geçmiş tarihli  → aradaki fark indirim değil ENFLASYON
   *   tahmini         → kullanıcı zaten "bilmiyorum, tahminim bu" diyor
   *
   * `list_price` NULL kaldığı için DB CHECK de sessiz kalıyor; kural ile
   * veri aynı şeyi söylüyor.
   */
  const detached = priceDate !== null || input.priceEstimated

  if (detached) {
    return {
      unitPrice: input.unitPrice.toFixed(2),
      listPrice: null,
      clientListPrice:
        input.clientListPrice === undefined ? null : input.clientListPrice.toFixed(2),
      priceSource: input.priceEstimated ? 'ESTIMATED' : (input.priceSource ?? 'MANUAL'),
      priceOverrideReason: null,
      priceDate,
    }
  }

  if (priceOverrideRequiresReason(input.unitPrice, listPrice) && !input.priceOverrideReason) {
    /**
     * LİSTE FİYATI HATA DETAYINA HER ZAMAN KONMUYOR (tehdit S7).
     *
     * Detaylar Türkçe hata metnine giriyor ve o metin kullanıcıya, adres
     * çubuğuna ve ağ sekmesine düşüyor. Alış fiyatından sapan bir GİRİŞ
     * yazan çalışan, "Liste fiyatı 168,34 ₺" uyarısından ürünün alış
     * fiyatını öğrenirdi — listeden gizlediğimiz sayıyı forma yanlış
     * fiyat yazarak sorgulamak mümkün olurdu. Satış fiyatı için kısıt
     * yok: raf etiketinde zaten yazıyor.
     *
     * `message` (İngilizce, yalnızca log) tam sayıyı taşımaya devam
     * ediyor: hata ayıklarken gereken bilgi orada.
     */
    const mayReveal = canSeeAllPrices || basis === 'SALE'
    throw new AppError(
      'PRICE_OVERRIDE_REASON_REQUIRED',
      `unit price ${input.unitPrice} deviates from list ${listPrice} without a reason`,
      mayReveal
        ? { unitPrice: input.unitPrice, listPrice, reason: input.reason }
        : { reason: input.reason },
    )
  }

  return {
    unitPrice: input.unitPrice.toFixed(2),
    listPrice: listPrice === null ? null : listPrice.toFixed(2),
    clientListPrice:
      input.clientListPrice === undefined ? null : input.clientListPrice.toFixed(2),
    // İstemci yalnızca sunucunun gözlemleyemeyeceğini iddia edebiliyor
    // (fiş / tahmin); gerisini burada türetiyoruz. Şema da bunu zorluyor.
    priceSource: input.priceSource ?? (input.unitPrice === listPrice ? 'LIST' : 'MANUAL'),
    // Sapma yokken gelen sebep DÜŞÜRÜLÜYOR: "110'a sattım ama tanıdık
    // indirimi yaptım" diye bir satır rapora girer ve indirim toplamını
    // şişirirdi. DB CHECK bunu yakalamaz — sebep fazlalık olduğunda da
    // geçerli sayılıyor.
    priceOverrideReason: priceOverrideRequiresReason(input.unitPrice, listPrice)
      ? (input.priceOverrideReason ?? null)
      : null,
    priceDate,
  }
}

/**
 * Barkodu ürüne çevirir. `tenant_id` filtresi RLS'e EK olarak yazılıyor:
 * RLS zaten süzüyor ama açık filtre `barcodes_tenant_barcode_uq` index'ini
 * kullandırıyor ve niyeti okuyana gösteriyor.
 */
/**
 * ============================================================================
 * BARKOD ÖNİZLEME (T52)
 *
 * Hareket yazmadan ÖNCE "hangi ürün, elde kaç tane" sorusunu cevaplıyor.
 * PLAN.md D9: "çalışan barkodu okuttuğunda ekranda ürün adı ve mevcut stok
 * görmeli, yoksa doğru ürüne yazdığını doğrulayamaz."
 *
 * Bu, yazma yolundan AYRI ve salt okunur. Aynı fonksiyonu kullanmak cazip
 * ama yanlış olurdu: yazma yolu satırı kilitliyor (`FOR UPDATE`) ve sadece
 * bakmak için kilit almak, gerçekten yazan istekleri bekletirdi.
 * ============================================================================
 */
export interface BarcodeLookup {
  barcode: string
  productId: string
  productName: string
  sku: string
  unit: Unit
  /** Barkodun çarpanı. Koli barkodunda > 1 (D7). */
  qtyMultiplier: number
  /** Şu anki stok. Kilit ALINMADAN okundu, yani yazma anında değişebilir. */
  qty: number
  /**
   * Ürünün liste satış fiyatı. HERKESE AÇIK: raf etiketinde yazıyor,
   * müşteri zaten görüyor. Gizlenseydi çalışan sapmayı hesaplayamaz,
   * "kaça satıyorum" sorusunu ekranda cevaplayamazdı (T88).
   */
  salePrice: number | null
  /** Alış fiyatı — ticari sır (tehdit S7). Yetkisiz rolde ALAN HİÇ YOK. */
  purchasePrice?: number | null
  archivedAt: Date | null
}

export async function lookupBarcode(
  actor: Actor,
  barcode: string,
  options: CreateMovementOptions = {},
): Promise<BarcodeLookup> {
  requirePermission(actor, 'stock:read')
  const trimmed = barcode.trim()
  if (trimmed === '') {
    throw new AppError('BARCODE_UNKNOWN', 'empty barcode', { barcode: trimmed })
  }

  return withTenant(
    actor.tenantId,
    async (tx) => {
      const [row] = await tx
        .select({
          productId: products.id,
          productName: products.name,
          sku: products.sku,
          unit: products.unit,
          archivedAt: products.archivedAt,
          purchasePrice: products.purchasePrice,
          salePrice: products.salePrice,
          qtyMultiplier: productBarcodes.qtyMultiplier,
          qty: currentStock.qty,
        })
        .from(productBarcodes)
        .innerJoin(products, eq(products.id, productBarcodes.productId))
        .leftJoin(
          currentStock,
          and(
            eq(currentStock.tenantId, products.tenantId),
            eq(currentStock.productId, products.id),
          ),
        )
        .where(
          and(
            eq(productBarcodes.tenantId, actor.tenantId),
            eq(productBarcodes.barcode, trimmed),
            isNull(productBarcodes.archivedAt),
          ),
        )
        .limit(1)

      if (!row) {
        throw new AppError('BARCODE_UNKNOWN', `barcode ${trimmed} not found`, { barcode: trimmed })
      }

      return {
        ...lookupOf(actor, row),
        barcode: trimmed,
        qtyMultiplier: scaledToNumber(parseScaled(row.qtyMultiplier)),
      }
    },
    options.db,
  )
}

/** Barkodsuz seçim (PRD-19): ürün kimliğiyle ya da tam stok koduyla. Çarpan 1. */
export interface ProductLookup extends Omit<BarcodeLookup, 'barcode' | 'qtyMultiplier'> {
  barcode: null
  qtyMultiplier: 1
}

/**
 * Ürünü kimliğiyle ya da stok koduyla bulur (T220): barkodsuz ürün de
 * elle harekete katılıyor, sahte barkod üretilmiyor. Stok kodu TAM eşleşme
 * (kiracı içinde tekil): "içeren" arama yanlış ürüne hareket yazdırırdı.
 * Yazma kapısı aynı ürünü yine kendisi çözüyor; bu yalnız ekranın okuması.
 */
export async function lookupProduct(
  actor: Actor,
  ref: { productId: string } | { sku: string },
  options: CreateMovementOptions = {},
): Promise<ProductLookup> {
  requirePermission(actor, 'stock:read')
  const byId = 'productId' in ref
  const key = byId ? ref.productId : ref.sku.trim()
  // Bozuk kimlik NOT_FOUND: PostgreSQL'e gitseydi 22P02 olarak patlardı.
  if (key === '' || (byId && !z.string().uuid().safeParse(key).success)) {
    throw new AppError('NOT_FOUND', 'product not found', {})
  }

  return withTenant(
    actor.tenantId,
    async (tx) => {
      const [row] = await tx
        .select({
          productId: products.id,
          productName: products.name,
          sku: products.sku,
          unit: products.unit,
          archivedAt: products.archivedAt,
          purchasePrice: products.purchasePrice,
          salePrice: products.salePrice,
          qty: currentStock.qty,
        })
        .from(products)
        .leftJoin(
          currentStock,
          and(eq(currentStock.tenantId, products.tenantId), eq(currentStock.productId, products.id)),
        )
        .where(and(eq(products.tenantId, actor.tenantId), byId ? eq(products.id, key) : eq(products.sku, key)))
        .limit(1)
      if (!row) throw new AppError('NOT_FOUND', 'product not found', {})
      return { ...lookupOf(actor, row), barcode: null, qtyMultiplier: 1 }
    },
    options.db,
  )
}

export type MovementCodeLookup =
  | { kind: 'found'; product: BarcodeLookup | ProductLookup }
  | { kind: 'ambiguous'; byBarcode: BarcodeLookup; bySku: ProductLookup }
  | { kind: 'none' }

/**
 * Giriş / Çıkış alanına yazılan değeri çözer: barkod ya da TAM stok kodu.
 *
 * ÇAKIŞMA SEÇİLMİYOR. Barkod ve stok kodu ayrı ayrı tekil ama birbirinden
 * bağımsız: A'nın barkodu B'nin stok koduna eşit olabilir. Barkod sessizce
 * kazansaydı B'yi arayan kullanıcı A'ya hareket yazardı ve bu ancak sayımda
 * görülürdü. İki farklı ürün eşleşirse ekran ikisini gösterip seçtiriyor.
 *
 * `barcodeOnly`: kullanıcı çakışma ekranında barkodlu ürünü seçti; değer
 * barkod olarak çözülüyor (koli çarpanı barkodda).
 */
export async function lookupMovementCode(
  actor: Actor,
  code: string,
  options: CreateMovementOptions & { barcodeOnly?: boolean } = {},
): Promise<MovementCodeLookup> {
  const byBarcode = await lookupBarcode(actor, code, options).catch(notFoundAsNull)
  if (options.barcodeOnly) return byBarcode ? { kind: 'found', product: byBarcode } : { kind: 'none' }
  const bySku = await lookupProduct(actor, { sku: code }, options).catch(notFoundAsNull)
  if (byBarcode && bySku && byBarcode.productId !== bySku.productId) {
    return { kind: 'ambiguous', byBarcode, bySku }
  }
  const product = byBarcode ?? bySku
  return product ? { kind: 'found', product } : { kind: 'none' }
}

/** Yalnız "bulunamadı" null; yetki ve diğer hatalar yukarı çıkıyor. */
function notFoundAsNull(err: unknown): null {
  if (err instanceof AppError && (err.code === 'NOT_FOUND' || err.code === 'BARCODE_UNKNOWN')) return null
  throw err
}

/** İki aramanın ortak kısmı; alış fiyatı gizleme (S7) tek yerde. */
function lookupOf(
  actor: Actor,
  row: {
    productId: string
    productName: string
    sku: string
    unit: string
    archivedAt: Date | null
    purchasePrice: string | null
    salePrice: string | null
    qty: string | null
  },
): Omit<BarcodeLookup, 'barcode' | 'qtyMultiplier'> {
  const lookup: Omit<BarcodeLookup, 'barcode' | 'qtyMultiplier'> = {
    productId: row.productId,
    productName: row.productName,
    sku: row.sku,
    unit: row.unit as Unit,
    // Hiç hareketi olmayan ürünün projeksiyon satırı yok; 0 göstermeli,
    // boş değil. Boş hücre "bilinmiyor" der, oysa cevap "sıfır".
    qty: row.qty === null ? 0 : scaledToNumber(parseScaled(row.qty)),
    salePrice: money(row.salePrice),
    archivedAt: row.archivedAt,
  }
  // Alan YALNIZCA yetkiliye ekleniyor; `null` atayıp geçmek "alış
  // fiyatı girilmemiş" gibi okunur ve ekran ikisini ayıramaz.
  if (canSeePrices(actor.role)) lookup.purchasePrice = money(row.purchasePrice)
  return lookup
}

async function resolveBarcode(tx: Tx, tenantId: string, barcode: string) {
  const [row] = await tx
    .select({
      barcodeId: productBarcodes.id,
      qtyMultiplier: productBarcodes.qtyMultiplier,
      productId: products.id,
      productName: products.name,
      // Birim hassasiyeti (T130) ürünün biriminden.
      unit: products.unit,
      archivedAt: products.archivedAt,
      // Liste fiyatları SUNUCUDA okunuyor, istemciden gelmiyor (T88).
      purchasePrice: products.purchasePrice,
      salePrice: products.salePrice,
    })
    .from(productBarcodes)
    .innerJoin(products, eq(products.id, productBarcodes.productId))
    .where(
      and(
        eq(productBarcodes.tenantId, tenantId),
        eq(productBarcodes.barcode, barcode),
        // ARŞİVLENMİŞ BARKOD ÇÖZÜLMÜYOR (T21). Yanlış ürüne bağlandığı
        // için kaldırılmış bir barkod hâlâ çözülseydi, kaldırma işlemi
        // hiçbir şey yapmamış olurdu: etiket rafta duruyor, okutan kişi
        // yine yanlış üründen düşürüyor. "Bu barkod tanımlı değil" demek
        // doğru cevap — kullanıcı yeniden tanımlamaya gider.
        isNull(productBarcodes.archivedAt),
      ),
    )
    .limit(1)

  if (!row) {
    throw new AppError('BARCODE_UNKNOWN', `barcode ${barcode} not found`, { barcode })
  }
  return row
}

/**
 * Konum bu tenant'a ait mi. Yabancı anahtar kontrolü BUNU YAPMAZ:
 * PostgreSQL'de referans bütünlüğü tetikleyicileri RLS'i atlar, yani
 * başka bir tenant'ın konum kimliği gönderilse FK'dan geçerdi.
 */
async function assertLocationExists(tx: Tx, tenantId: string, locationId: string) {
  const [row] = await tx
    .select({ id: locations.id })
    .from(locations)
    .where(and(eq(locations.tenantId, tenantId), eq(locations.id, locationId)))
    .limit(1)

  if (!row) {
    throw new AppError('NOT_FOUND', `location ${locationId} not found`, { locationId })
  }
}

/**
 * Ürünü KİMLİĞİYLE çözer: barkodsuz ürünün (S3) tek yolu. Sahte barkod
 * üretilmiyor; hareket temel birimde (çarpan 1) yazılıyor ve `barcode_id` boş
 * kalıyor, yani denetimde "kimlikle seçildi" diye okunuyor.
 *
 * `tenant_id` filtresi RLS'e EK: başka kiracının ürün kimliği gönderilirse
 * cevap "bulunamadı", varlığı hakkında hiçbir şey sızmıyor.
 */
async function resolveProduct(tx: Tx, tenantId: string, productId: string | undefined) {
  // Şema barkod ile kimlikten tam olarak birini zorluyor; buraya ikisi de
  // olmadan gelmek bir programlama hatası, kullanıcı hatası değil.
  if (productId === undefined) {
    throw new AppError('SERVER_ERROR', 'movement input has neither barcode nor productId')
  }
  const [row] = await tx
    .select({
      productId: products.id,
      productName: products.name,
      unit: products.unit,
      archivedAt: products.archivedAt,
      purchasePrice: products.purchasePrice,
      salePrice: products.salePrice,
    })
    .from(products)
    .where(and(eq(products.tenantId, tenantId), eq(products.id, productId)))
    .limit(1)

  if (!row) throw new AppError('NOT_FOUND', `product ${productId} not found`, { productId })
  return { ...row, barcodeId: null, qtyMultiplier: '1' }
}

/**
 * Hareketin deposunu belirler.
 *
 *   depo verildi        → bu kiracıda olmalı, yoksa NOT_FOUND
 *   kiracıda depo yok   → NULL (bugünkü davranış: depo kullanmayan işletme)
 *   tek depo            → o depo
 *   birden çok depo     → DEPOT_REQUIRED
 *
 * Depo kullanılmaya başlandıktan sonra yeni hareket depoya ATANMAMIŞ kovaya
 * yazılamıyor: o kova yalnız eski stoğu tutuyor ve yalnız küçülüyor. Birden
 * çok depoda sunucu seçim yapmıyor; yanlış depodan düşen stok, toplam doğru
 * göründüğü için ancak bir sonraki sayımda "kayıp" olarak ortaya çıkardı.
 *
 * Yabancı anahtar kiracıyı kontrol etmiyor (RLS'i atlar); kontrol burada.
 *
 * ARŞİVLİ DEPO (T226). Arşivli depoya hareket yazılmıyor ve arşivli depolar
 * sayılmıyor ("tek depo" = tek AKTİF depo). Depo satırı `FOR KEY SHARE` ile
 * okunuyor ve transaction sonuna kadar tutuluyor: arşiv aynı satırı `FOR UPDATE`
 * ile alıp stoğu ondan SONRA sayıyor (`depot-management.ts`). Kilitsiz okunsaydı
 * arşiv "stok yok" dedikten sonra bu hareket arşivli depoya stok yazardı.
 * Arşiv kilidi tutuyorsa bu okuma bekliyor ve satırın güncel halini görüyor.
 * `KEY SHARE`: yeniden adlandırmayı ve diğer hareketleri bekletmiyor.
 */
async function resolveDepot(
  tx: Tx,
  tenantId: string,
  depotId: string | undefined,
): Promise<{ id: string; name: string } | null> {
  if (depotId !== undefined) {
    const [row] = await tx
      .select({ id: depots.id, name: depots.name, archivedAt: depots.archivedAt })
      .from(depots)
      .where(and(eq(depots.tenantId, tenantId), eq(depots.id, depotId)))
      .limit(1)
      .for('key share')
    if (!row) throw new AppError('NOT_FOUND', `depot ${depotId} not found`, { depotId })
    if (row.archivedAt !== null) {
      throw new AppError('DEPOT_ARCHIVED', `depot ${depotId} is archived`, { depotId, name: row.name })
    }
    return { id: row.id, name: row.name }
  }

  const rows = await tx
    .select({ id: depots.id })
    .from(depots)
    .where(and(eq(depots.tenantId, tenantId), isNull(depots.archivedAt)))
    .limit(2)
  if (rows.length === 0) return null
  // Tek depo: aynı kilitli yoldan. Bu sorgu ile yazım arasında arşivlenmiş
  // olabilir; o durumda sessizce atanmamış stoğa yazmak yerine reddediliyor.
  if (rows.length === 1) return resolveDepot(tx, tenantId, rows[0]!.id)
  throw new AppError('DEPOT_REQUIRED', 'tenant has several depots; depot is required')
}

/**
 * Ürünün bir depodaki (ya da `null` ile depoya atanmamış) miktarı, defterden.
 * Ayrı bir projeksiyon yok: depo toplamları ile atanmamış miktarın toplamı
 * tanım gereği `current_stock`'a eşit. Çağıran ürün satırının kilidini
 * tutuyor; bu yüzden okuma ile yazma arasında başka hareket giremiyor.
 */
async function sumDelta(
  tx: Tx,
  tenantId: string,
  productId: string,
  depotId: string | null,
): Promise<bigint> {
  const [row] = await tx
    .select({ total: sql<string>`COALESCE(SUM(${stockMovements.delta}), 0)::text` })
    .from(stockMovements)
    .where(
      and(
        eq(stockMovements.tenantId, tenantId),
        eq(stockMovements.productId, productId),
        depotId === null ? isNull(stockMovements.depotId) : eq(stockMovements.depotId, depotId),
      ),
    )
  return parseScaled(row?.total ?? '0')
}

/**
 * Ürünün stok satırını kilitler ve mevcut miktarı döner.
 *
 * İlk hareket için satır henüz yoktur; `ON CONFLICT DO NOTHING` ile
 * atomik olarak sıfırdan oluşturulur. Satır silinemez (migration'da
 * `REVOKE DELETE`), bu yüzden araya giren `SELECT ... FOR UPDATE`
 * her zaman satırı bulur.
 */
async function lockStockRow(tx: Tx, tenantId: string, productId: string): Promise<bigint> {
  await tx
    .insert(currentStock)
    .values({ tenantId, productId, qty: '0' })
    .onConflictDoNothing({ target: [currentStock.tenantId, currentStock.productId] })

  const [row] = await tx
    .select({ qty: currentStock.qty })
    .from(currentStock)
    .where(and(eq(currentStock.tenantId, tenantId), eq(currentStock.productId, productId)))
    .for('update')

  if (!row) throw new AppError('SERVER_ERROR', 'current_stock row vanished after upsert')
  return parseScaled(row.qty)
}

async function readStockQty(tx: Tx, tenantId: string, productId: string): Promise<bigint> {
  const [row] = await tx
    .select({ qty: currentStock.qty })
    .from(currentStock)
    .where(and(eq(currentStock.tenantId, tenantId), eq(currentStock.productId, productId)))

  return row ? parseScaled(row.qty) : 0n
}

/**
 * Aynı anahtarla daha önce yazılmış hareketi bulur.
 *
 * Bulursa istek BAŞARILI sayılır ve `duplicate: true` döner. Hata
 * dönmek yanlış olurdu: mobil outbox 201 alamadığı için tekrar
 * gönderiyor, hareket zaten yazılmış, yapılacak bir şey yok.
 */
async function findByIdempotencyKey(
  tx: Tx,
  tenantId: string,
  idempotencyKey: string,
): Promise<CreateMovementResponse | undefined> {
  const [row] = await tx
    .select({
      movementId: stockMovements.id,
      productId: stockMovements.productId,
      productName: products.name,
      delta: stockMovements.delta,
      qty: currentStock.qty,
    })
    .from(stockMovements)
    .innerJoin(products, eq(products.id, stockMovements.productId))
    .leftJoin(
      currentStock,
      and(
        eq(currentStock.tenantId, stockMovements.tenantId),
        eq(currentStock.productId, stockMovements.productId),
      ),
    )
    .where(
      and(
        eq(stockMovements.tenantId, tenantId),
        eq(stockMovements.idempotencyKey, idempotencyKey),
      ),
    )
    .limit(1)

  if (!row) return undefined

  const delta = parseScaled(row.delta)
  return {
    movementId: row.movementId,
    productId: row.productId,
    productName: row.productName,
    effectiveQty: scaledToNumber(delta < 0n ? -delta : delta),
    delta: scaledToNumber(delta),
    newQty: scaledToNumber(row.qty ? parseScaled(row.qty) : 0n),
    duplicate: true,
  }
}

/** UNIQUE ihlali sonrası: kazanan isteğin yazdığı kaydı okuyup döner. */
async function readExistingMovement(
  actor: Actor,
  input: CreateMovementInput,
  options: CreateMovementOptions,
): Promise<CreateMovementResponse> {
  const found = await withTenant(
    actor.tenantId,
    (tx) => findByIdempotencyKey(tx, actor.tenantId, input.idempotencyKey),
    options.db,
  )
  if (found) return found
  // Buraya düşmek, UNIQUE ihlalinin başka bir index'ten geldiği anlamına
  // gelir. Sessizce yutmak yerine görünür olsun.
  throw new AppError('SERVER_ERROR', 'unique violation without a matching movement', {
    idempotencyKey: input.idempotencyKey,
  })
}

/** Test ve rapor kodu için: ürünün projeksiyondaki güncel miktarı. */
export async function getStockQty(
  actor: Pick<Actor, 'tenantId'>,
  productId: string,
  options: CreateMovementOptions = {},
): Promise<number> {
  const qty = await withTenant(
    actor.tenantId,
    (tx) => readStockQty(tx, actor.tenantId, productId),
    options.db,
  )
  return scaledToNumber(qty)
}

/**
 * Invariant kontrolü (T11 / T37): her ürün için
 * `SUM(stock_movements.delta) == current_stock.qty`.
 *
 * Uygulama kodunda duruyor çünkü sadece test değil, "Sistem Sağlığı"
 * kartı ve kırmızı alarm da bunu çağıracak.
 */
export interface InvariantBreach {
  productId: string
  ledgerSum: string
  projection: string
}

export async function checkStockInvariant(
  tenantId: string,
  options: CreateMovementOptions = {},
): Promise<InvariantBreach[]> {
  return withTenant(
    tenantId,
    async (tx) => {
      const rows = await tx.execute<{
        product_id: string
        ledger_sum: string
        projection: string
      }>(sql`
        SELECT COALESCE(m.product_id, s.product_id)     AS product_id,
               COALESCE(m.total, 0)::text               AS ledger_sum,
               COALESCE(s.qty, 0)::text                 AS projection
          FROM (SELECT product_id, SUM(delta) AS total
                  FROM stock_movements
                 GROUP BY product_id) m
          FULL OUTER JOIN current_stock s USING (product_id)
         WHERE COALESCE(m.total, 0) <> COALESCE(s.qty, 0)
      `)

      return [...rows].map((r) => ({
        productId: r.product_id,
        ledgerSum: r.ledger_sum,
        projection: r.projection,
      }))
    },
    options.db,
  )
}

/**
 * ============================================================================
 * HAREKET LİSTESİ
 *
 * Rol matrisi (PLAN.md Bölüm 4): "Hareket geçmişi (tüm kullanıcılar) →
 * admin ✓, çalışan SADECE KENDİ".
 *
 * Kapsam kısıtı `movementUserScope()` ile uygulanıyor ve istemcinin
 * gönderdiği `userId` filtresi çalışan için YOK SAYILIYOR. Filtreyi
 * doğrudan sorguya koysaydık `?userId=<patron>` yazan çalışan patronun
 * hareketlerini okurdu — arayüzde o kutuyu göstermemek bunu engellemez.
 *
 * Fiyat alanları çalışan cevabından SATIR BAZINDA çıkarılıyor (T88 / D7):
 * satış fiyatı kalıyor, alış fiyatı gidiyor (tehdit S7). Gerekçe
 * `authz.ts` → `redactMovementPricesAll`.
 * ============================================================================
 */

export interface MovementRow {
  id: string
  productId: string
  productName: string
  productSku: string
  userId: string
  userName: string
  delta: number
  reason: string
  note: string | null
  /** Gerçekleşen birim fiyat. ALAN YOKSA yetki yok, `null` ise girilmemiş. */
  unitPrice?: number | null
  /** O günkü liste fiyatı, harekete dondurulmuş (T88). */
  listPrice?: number | null
  /** İstemcinin gördüğünü iddia ettiği liste fiyatı; uyuşmazlık kanıtı. */
  clientListPrice?: number | null
  /** Sapma sebebi. Yalnızca `unitPrice !== listPrice` olan satırlarda dolu. */
  priceOverrideReason?: string | null
  /** Fiyatın ekonomik tarihi (T89). Boş = hareket tarihi. */
  priceDate?: string | null
  /** Fiyat nereden geldi: liste / elle / tahmini … (T89). */
  priceSource?: string | null
  createdAt: Date
  /**
   * Bu satır GERİ ALINDIYSA onu geri alan ters hareket (T127). Kim, ne zaman,
   * neden: çalışan kendi hareketinin neden etkisiz kaldığını görebilsin.
   */
  reversedBy: { at: Date; userName: string; note: string | null } | null
  /** Bu satır bir TERS HAREKETSE geri aldığı özgün hareket. */
  reverses: { id: string; at: Date; reason: string } | null
}

/**
 * FAALİYET SÜZGECİ (T127, Dilim 3). Geri alınmış hareket ile onu geri alan
 * ters hareket net faaliyet göstergelerinde (günlük giriş/çıkış, kasa açığı)
 * BİRLİKTE sayılmıyor: hatalı girilen 100'lük alım hem giriş hem çıkış olarak
 * görünseydi işletmenin o günkü hareketi olduğundan büyük çıkardı. İkisi de
 * defterde, hareket listesinde ve Excel'de duruyor; stok miktarı hesabı bu
 * süzgeci KULLANMAZ. Sonuç: bir hareket geri alınınca geçmiş günlerin
 * göstergeleri de değişir.
 *
 * `alias`, sorgudaki `stock_movements` takma adı (yoksa tablo adı).
 */
export function activeMovementSql(alias = 'stock_movements') {
  const m = sql.raw(alias)
  return sql`${m}.reverses_id IS NULL AND NOT EXISTS (
    SELECT 1 FROM stock_movements rv
     WHERE rv.tenant_id = ${m}.tenant_id AND rv.reverses_id = ${m}.id)`
}

export async function listMovements(
  actor: Actor,
  raw: unknown = {},
  options: CreateMovementOptions = {},
): Promise<MovementRow[]> {
  const q = parseOrThrow(listMovementsSchema, raw)
  // Yetki kontrolü burada: movementUserScope, read:all olmayan role
  // read:own arar ve ikisi de yoksa 403 fırlatır.
  const scopedUserId = movementUserScope(actor, q.userId)
  const reversal = alias(stockMovements, 'reversal')
  const reversalUser = alias(users, 'reversal_user')
  const reversedOriginal = alias(stockMovements, 'reversed_original')

  const rows = await withTenant(
    actor.tenantId,
    (tx) =>
      tx
        .select({
          id: stockMovements.id,
          productId: stockMovements.productId,
          productName: products.name,
          productSku: products.sku,
          userId: stockMovements.userId,
          userName: users.name,
          delta: stockMovements.delta,
          reason: stockMovements.reason,
          note: stockMovements.note,
          unitPrice: stockMovements.unitPrice,
          listPrice: stockMovements.listPrice,
          clientListPrice: stockMovements.clientListPrice,
          priceOverrideReason: stockMovements.priceOverrideReason,
          priceDate: stockMovements.priceDate,
          priceSource: stockMovements.priceSource,
          createdAt: stockMovements.createdAt,
          reversalAt: reversal.createdAt,
          reversalUser: reversalUser.name,
          reversalNote: reversal.note,
          originalId: reversedOriginal.id,
          originalAt: reversedOriginal.createdAt,
          originalReason: reversedOriginal.reason,
        })
        .from(stockMovements)
        .innerJoin(products, eq(products.id, stockMovements.productId))
        .innerJoin(users, eq(users.id, stockMovements.userId))
        // Kiracı koşulu birleştirmelerde de yazılı; RLS zaten süzüyor, bu
        // satırlar `movements_reverses_uq` indeksini kullandırıyor.
        .leftJoin(
          reversal,
          and(eq(reversal.tenantId, stockMovements.tenantId), eq(reversal.reversesId, stockMovements.id)),
        )
        .leftJoin(reversalUser, eq(reversalUser.id, reversal.userId))
        .leftJoin(
          reversedOriginal,
          and(
            eq(reversedOriginal.tenantId, stockMovements.tenantId),
            eq(reversedOriginal.id, stockMovements.reversesId),
          ),
        )
        .where(
          and(
            eq(stockMovements.tenantId, actor.tenantId),
            scopedUserId ? eq(stockMovements.userId, scopedUserId) : undefined,
            q.productId ? eq(stockMovements.productId, q.productId) : undefined,
            q.reason ? eq(stockMovements.reason, q.reason) : undefined,
            q.from ? gte(stockMovements.createdAt, new Date(q.from)) : undefined,
            q.to ? lte(stockMovements.createdAt, new Date(q.to)) : undefined,
          ),
        )
        // Sıralama HER ZAMAN sunucu saatiyle: telefon saati yanlış olabilir
        // ve cihaz saatine göre sıralanan bir log denetimde işe yaramaz.
        .orderBy(desc(stockMovements.createdAt))
        .limit(q.limit)
        .offset(q.offset),
    options.db,
  )

  return redactMovementPricesAll(
    actor,
    rows.map(({ reversalAt, reversalUser, reversalNote, originalId, originalAt, originalReason, ...r }) => ({
      ...r,
      reversedBy: reversalAt ? { at: reversalAt, userName: reversalUser ?? '', note: reversalNote } : null,
      reverses:
        originalId && originalAt && originalReason
          ? { id: originalId, at: originalAt, reason: originalReason }
          : null,
      delta: scaledToNumber(parseScaled(r.delta)),
      unitPrice: money(r.unitPrice),
      listPrice: money(r.listPrice),
      clientListPrice: money(r.clientListPrice),
    })),
  )
}
