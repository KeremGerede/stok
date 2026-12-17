import {
  ADET_MULTIPLIER_MESSAGE,
  AppError,
  type AddBarcodeInput,
  type BarcodeKind,
  type ProductArchiveState,
  type ProductChangeField,
  type ProductImageChange,
  type ProductPriceChangeSource,
  type ProductPriceField,
  type Unit,
  PRODUCT_CHANGE_FIELD_VALUES,
  addBarcodeSchema,
  createProductSchema,
  productThresholdSchema,
  unitDecimals,
  updateProductSchema,
} from '@stok/shared'
import {
  type Db,
  type Tx,
  isUniqueViolation,
  locations,
  pgConstraint,
  productBarcodes,
  productChanges,
  productPriceChanges,
  products,
  users,
  withTenant,
} from '@stok/db'
import { randomUUID } from 'node:crypto'
import { and, asc, desc, eq, inArray, isNull, sql } from 'drizzle-orm'
import { z } from 'zod'
import { type Actor, actorCan, requirePermission } from './authz'
import { formatScaled, parseScaled, scaledFromNumber, scaledToNumber } from './numeric'
import { writeInitialStock } from './movements'
import { getProduct, type StockRow } from './stock'
import { parseOrThrow, validationError } from './validate'

/**
 * ============================================================================
 * T21 — ÜRÜN TANIMI VE ÇOKLU BARKOD
 *
 * SİLME YOK, ARŞİVLEME VAR. Hem ürün hem barkod için ve iki ayrı sebeple:
 *
 *   ürün   → hareketi olan bir ürün silinirse denetim logu "kim ne yaptı"
 *            sorusuna cevap veremez; ekran boş satırlar gösterir.
 *   barkod → stock_movements.barcode_id bu satıra FK ile bağlı, gerçek
 *            DELETE 23503 ile patlar (bkz. migration 0007).
 *
 * ÇAKIŞMA HATALARI SQLSTATE'DEN OKUNUYOR, önden SELECT ile değil. Önden
 * kontrol yarış durumunu kapatmaz: iki admin aynı anda aynı stok koduyla
 * kaydederse ikisi de "boşta" görür, ikisi de INSERT eder, biri 500 alır.
 * Unique index zaten atomik; tek doğru yer o.
 *
 * FİYAT ALANLARI BU DOSYADA GİZLENMİYOR. Ürün yazma yetkisi (`product:*`)
 * zaten sadece admin'de ve fiyat da sadece admin'de; ikisi aynı role
 * bağlı olduğu için ayrıca `redactPrices` çağırmak ölü kod olurdu.
 * Okuma yolu (listStock/getProduct) gizlemeyi kendisi yapıyor.
 * ============================================================================
 */

export interface ProductOptions {
  db?: Db
  /**
   * Fiyat geçmişine yazılacak kaynak (T224): değişikliğin hangi akıştan geldiği.
   * Varsayılan `FORM`; toplu aktarım kendi kaynağını veriyor. Kullanıcı ayrı:
   * her zaman `actor.userId`.
   */
  priceChangeSource?: ProductPriceChangeSource
  /**
   * Değişikliği yazan toplu aktarım kaydı (T224 Dilim 2). Geçmiş satırına fiyatla
   * aynı transaction'da yazılıyor; kiracıyla birleşik FK başka kiracının kaydını
   * reddediyor ve o zaman fiyat da geri alınıyor.
   */
  priceChangeImportRunId?: string
  /**
   * Yazımdan ÖNCE, aynı transaction'ın ilk adımı olarak çalışan kontrol (T224):
   * toplu aktarım burada kirasını kilit altında doğruluyor. Ayrı transaction'da
   * yapılsaydı kontrol ile yazım arasında iptal ya da kira devri araya girebilirdi.
   * Atarsa transaction geri alınıyor: ad, fiyat ve geçmiş dahil hiçbir şey yazılmıyor.
   */
  guard?: (tx: Tx) => Promise<void>
  /**
   * Yeni ürün formunun başlangıç stoğu (T259). Ürünle AYNI transaction'da
   * `writeInitialStock` ile yazılıyor: stok reddedilirse ürün de yazılmıyor.
   * 0 hareket üretmiyor, ürün sıfır stokla açılıyor. Toplu aktarım vermiyor.
   */
  initialStock?: { qty: number; depotId?: string }
}

interface PriceChange {
  field: ProductPriceField
  oldPrice: string | null
  newPrice: string | null
}

/**
 * Fiyat geçmişi satırlarını, fiyatı değiştiren transaction'ın İÇİNDE yazar (T224).
 *
 * Ayrı transaction'da yazılsaydı biri düşüp öteki kalabilirdi: geçmişsiz fiyat
 * değişikliği ya da gerçekleşmemiş bir değişikliğin geçmişi. Değerler
 * veritabanının `numeric` metni (aynı ölçek): eşit metin eşit fiyat demek;
 * değişmeyen fiyat satır üretmez (DB'de de `product_price_changes_distinct_ck`).
 */
async function recordPriceChanges(
  tx: Tx,
  actor: Actor,
  productId: string,
  changes: PriceChange[],
  options: ProductOptions,
): Promise<void> {
  const source = options.priceChangeSource ?? 'FORM'
  const importRunId = options.priceChangeImportRunId ?? null
  const rows = changes
    .filter((c) => c.oldPrice !== c.newPrice)
    .map((c) => ({
      tenantId: actor.tenantId,
      productId,
      field: c.field,
      oldPrice: c.oldPrice,
      newPrice: c.newPrice,
      source,
      changedBy: actor.userId,
      importRunId,
    }))
  if (rows.length > 0) await tx.insert(productPriceChanges).values(rows)
}

/** `product_changes`'a yazılacak tek satır; biçim kuralları `productChangeShapeCheckConstraint`'te. */
interface ProductChangeEntry {
  field: ProductChangeField
  oldValue?: string | null
  newValue?: string | null
  oldRef?: string | null
  newRef?: string | null
  barcodeKind?: BarcodeKind
}

/**
 * Ürün değişiklik geçmişini, ürünü değiştiren transaction'ın İÇİNDE yazar (T245,
 * DAT-35). Gerekçe `recordPriceChanges` ile aynı: ayrı transaction'da biri düşüp
 * öteki kalabilirdi. Buradaki INSERT düşerse (yabancı anahtar, CHECK) ürün
 * değişikliği de geri alınıyor: kaydı tutulamayan değişiklik yapılmış sayılmaz.
 *
 * Bir çağrı = bir işlem (`change_id`): çağıran, aynı yazma işleminin bütün
 * satırlarını tek listede veriyor. Boş liste hiçbir şey yazmıyor.
 *
 * Kaynak ve aktarım kaydı fiyat geçmişinin seçeneklerinden okunuyor
 * (`priceChangeSource`, `priceChangeImportRunId`): iki geçmiş aynı akışın iki
 * yüzü, ayrı seçenek ikisinin ayrışmasına izin verirdi.
 */
async function recordProductChanges(
  tx: Tx,
  actor: Actor,
  productId: string,
  entries: ProductChangeEntry[],
  options: ProductOptions,
): Promise<void> {
  if (entries.length === 0) return
  const changeId = randomUUID()
  await tx.insert(productChanges).values(
    entries.map((e) => ({
      tenantId: actor.tenantId,
      productId,
      changeId,
      field: e.field,
      oldValue: e.oldValue ?? null,
      newValue: e.newValue ?? null,
      oldRef: e.oldRef ?? null,
      newRef: e.newRef ?? null,
      barcodeKind: e.barcodeKind ?? null,
      source: options.priceChangeSource ?? 'FORM',
      changedBy: actor.userId,
      importRunId: options.priceChangeImportRunId ?? null,
    })),
  )
}

/** Geçmişi tutulan ürün sütunları; `patchProduct` yazımdan önce ve sonra bunları okuyor. */
const TRACKED_COLUMNS = {
  sku: products.sku,
  name: products.name,
  unit: products.unit,
  category: products.category,
  brand: products.brand,
  imageUrl: products.imageUrl,
  minStock: products.minStock,
  locationId: products.locationId,
  purchasePrice: products.purchasePrice,
  salePrice: products.salePrice,
}

interface TrackedProduct {
  sku: string
  name: string
  unit: string
  category: string | null
  brand: string | null
  imageUrl: string | null
  minStock: string
  locationId: string | null
  purchasePrice: string | null
  salePrice: string | null
}

/**
 * `updateProductSchema` alanı → geçmiş alanı. Fiyatlar `null`: geçmişleri
 * `product_price_changes`'ta. `satisfies` tam kapsama zorluyor: şemaya yeni bir
 * alan eklenirse burada karar verilmeden typecheck geçmez (sessizce geçmişsiz
 * kalan bir alan olmasın).
 */
export const PRODUCT_FIELD_HISTORY = {
  sku: 'SKU',
  name: 'NAME',
  unit: 'UNIT',
  category: 'CATEGORY',
  brand: 'BRAND',
  imageUrl: 'IMAGE',
  minStock: 'MIN_STOCK',
  locationId: 'LOCATION',
  purchasePrice: null,
  salePrice: null,
} as const satisfies Record<keyof z.infer<typeof updateProductSchema>, ProductChangeField | null>

/**
 * Yazımdan önceki ve sonraki satırdan geçmiş satırlarını çıkarır. İki değer de
 * VERİTABANINDAN: kritik eşik `numeric` metni olarak aynı ölçekte geliyor, eşit
 * metin eşit miktar demek (INV-8; `Number`'a çevrilmiyor). Değişmeyen alan satır
 * üretmiyor: ürün formu her kayıtta bütün alanları gönderiyor.
 */
async function diffTrackedProduct(
  tx: Tx,
  tenantId: string,
  before: TrackedProduct,
  after: TrackedProduct,
): Promise<ProductChangeEntry[]> {
  const entries: ProductChangeEntry[] = []
  const text = (field: ProductChangeField, oldValue: string | null, newValue: string | null) => {
    if (oldValue !== newValue) entries.push({ field, oldValue, newValue })
  }
  text('SKU', before.sku, after.sku)
  text('NAME', before.name, after.name)
  text('UNIT', before.unit, after.unit)
  text('CATEGORY', before.category, after.category)
  text('BRAND', before.brand, after.brand)
  text('MIN_STOCK', before.minStock, after.minStock)

  // KONUM: karşılaştırma KİMLİKLE. Ad karşılaştırılsaydı aynı adlı iki ayrı
  // konum arasındaki geçiş (ad tekil değil, yalnız kod tekil) kaydedilmezdi.
  // Gösterim için konumun bugünkü kodu ve adı satıra kopyalanıyor (ürün
  // formundaki yazımla aynı: "kod — ad"): konum sonradan yeniden adlandırılsa
  // da geçmiş o günkü yazımı gösterir.
  if (before.locationId !== after.locationId) {
    const ids = [before.locationId, after.locationId].filter((id): id is string => id !== null)
    const names = new Map(
      (
        await tx
          .select({ id: locations.id, code: locations.code, name: locations.name })
          .from(locations)
          .where(and(eq(locations.tenantId, tenantId), inArray(locations.id, ids)))
      ).map((l) => [l.id, `${l.code} — ${l.name}`]),
    )
    entries.push({
      field: 'LOCATION',
      oldRef: before.locationId,
      newRef: after.locationId,
      oldValue: before.locationId === null ? null : (names.get(before.locationId) ?? ''),
      newValue: after.locationId === null ? null : (names.get(after.locationId) ?? ''),
    })
  }

  // GÖRSEL: adres geçmişe yazılmıyor (K4); yalnız ne olduğu.
  if (before.imageUrl !== after.imageUrl) {
    const kind: ProductImageChange =
      before.imageUrl === null ? 'ADDED' : after.imageUrl === null ? 'REMOVED' : 'CHANGED'
    entries.push({ field: 'IMAGE', newValue: kind })
  }
  return entries
}

/**
 * Ürün satırının sürümü: PostgreSQL'in `xmin`'i, metin olarak (T171, K3).
 *
 * Satıra yazılan HER UPDATE yeni bir satır sürümü ve yeni `xmin` üretiyor;
 * okuma üretmiyor. Ürün satırını yalnız `updateProduct` ve arşivleme
 * güncelliyor, stok hareketleri ürün satırına yazmıyor (stok `current_stock`'ta).
 * Bu yüzden "önizlemeden beri değişti mi" sorusuna yanlış çakışma üretmeden
 * cevap veriyor ve şemaya sütun eklemeyi gerektirmiyor. Dakikalar içindeki
 * eşitlik karşılaştırması için güvenli; sıralama ya da kalıcı kimlik olarak
 * KULLANILMAZ (yedekten geri yüklemede değişir).
 */
export const PRODUCT_VERSION = sql<string>`${products}.xmin::text`

export interface UpdateProductOptions extends ProductOptions {
  /**
   * Verilirse güncelleme yalnız ürün bu sürümdeyse yapılır; değilse
   * `PRODUCT_CHANGED`. Toplu aktarım veriyor: önizleme ile yazım arasında başka
   * bir kullanıcının değişikliği dosyadaki değerle sessizce ezilmesin.
   */
  expectedVersion?: string
}

export interface BarcodeRow {
  id: string
  barcode: string
  kind: BarcodeKind
  /** Okutulunca miktarın çarpılacağı sayı. Koli dışında her zaman 1 (D7). */
  qtyMultiplier: number
  archivedAt: Date | null
  createdAt: Date
}

export interface ProductDetail extends StockRow {
  barcodes: BarcodeRow[]
  /**
   * Ürünün bugünkü stok değeri: eldeki miktar × alış fiyatı (T262, ürün
   * sayfasının özet kartı). Panel toplamıyla (`VALUE_SQL`) aynı tanım,
   * çarpım veritabanında `numeric` ile; JavaScript'te çarpılsaydı INV-8
   * bozulurdu. Alış fiyatı yoksa `null` ("fiyat yok", 0 değil). `price:read`
   * yoksa alan HİÇ yok (INV-10, `redactPrices` kalıbı).
   */
  stockValue?: number | null
}

// ---------------------------------------------------------------------------
// OKUMA
// ---------------------------------------------------------------------------

/**
 * Ürünün barkodları.
 *
 * Arşivlenmişler de dönüyor: düzenleme ekranı "bu barkod kaldırıldı"
 * diyebilmeli. Sadece aktifleri döndürseydik, kullanıcı arşivlediği bir
 * barkodu yeniden eklemeye çalışıp anlamsız bir çakışma hatası alırdı.
 */
export async function listBarcodes(
  actor: Actor,
  productId: string,
  options: ProductOptions = {},
): Promise<BarcodeRow[]> {
  requirePermission(actor, 'product:read')

  const rows = await withTenant(
    actor.tenantId,
    (tx) =>
      tx
        .select({
          id: productBarcodes.id,
          barcode: productBarcodes.barcode,
          kind: productBarcodes.kind,
          qtyMultiplier: productBarcodes.qtyMultiplier,
          archivedAt: productBarcodes.archivedAt,
          createdAt: productBarcodes.createdAt,
        })
        .from(productBarcodes)
        .where(
          and(
            eq(productBarcodes.tenantId, actor.tenantId),
            eq(productBarcodes.productId, productId),
          ),
        )
        // Aktifler önce, sonra eskiden yeniye.
        .orderBy(
          sql`(${productBarcodes.archivedAt} IS NOT NULL)`,
          asc(productBarcodes.createdAt),
        ),
    options.db,
  )

  return rows.map((r) => ({
    id: r.id,
    barcode: r.barcode,
    kind: r.kind as BarcodeKind,
    qtyMultiplier: scaledToNumber(parseScaled(r.qtyMultiplier)),
    archivedAt: r.archivedAt,
    createdAt: r.createdAt,
  }))
}

/** Düzenleme ekranının tek sorgusu: ürün + stok + barkodlar. */
export async function getProductDetail(
  actor: Actor,
  productId: string,
  options: ProductOptions = {},
): Promise<ProductDetail> {
  const [row, barcodes] = await Promise.all([
    getProduct(actor, productId, options),
    listBarcodes(actor, productId, options),
  ])
  if (!actorCan(actor, 'price:read')) return { ...row, barcodes }
  return { ...row, barcodes, stockValue: await productStockValue(actor, productId, options) }
}

async function productStockValue(actor: Actor, productId: string, options: ProductOptions): Promise<number | null> {
  const [r] = await withTenant(
    actor.tenantId,
    (tx) =>
      tx.execute<{ value: string | null }>(sql`
        SELECT (COALESCE(cs.qty, 0) * p.purchase_price)::text AS value
          FROM products p
          LEFT JOIN current_stock cs ON cs.tenant_id = p.tenant_id AND cs.product_id = p.id
         WHERE p.tenant_id = ${actor.tenantId} AND p.id = ${productId}
      `),
    options.db,
  )
  return r?.value == null ? null : Number(r.value)
}

export interface LocationRow {
  id: string
  code: string
  name: string
}

/** Ürün formundaki konum açılır listesi. */
export async function listLocations(
  actor: Actor,
  options: ProductOptions = {},
): Promise<LocationRow[]> {
  requirePermission(actor, 'product:read')

  return withTenant(
    actor.tenantId,
    (tx) =>
      tx
        .select({ id: locations.id, code: locations.code, name: locations.name })
        .from(locations)
        .where(eq(locations.tenantId, actor.tenantId))
        // Raf kodu Türkçe harf içerebiliyor ("Çelik Raf"); sıralama
        // `tr_norm` üzerinden, veritabanı collation'ı C.UTF-8 olduğu için
        // ham ORDER BY listeyi bozardı.
        .orderBy(sql`tr_norm(${locations.code})`),
    options.db,
  )
}

// ---------------------------------------------------------------------------
// YAZMA
// ---------------------------------------------------------------------------

export async function createProduct(
  actor: Actor,
  raw: unknown,
  options: ProductOptions = {},
): Promise<ProductDetail> {
  return getProductDetail(actor, await insertProduct(actor, raw, options), options)
}

/**
 * Ürünü ve barkodlarını yazar, kimliğini döndürür; `createProduct`'ın yazma
 * yarısı. Toplu aktarım (T171) satır başına bunu çağırıyor: yazılanı ayrıca
 * yeniden okumak her satıra iki transaction ekliyordu (ölçüm: satır başına
 * ~10 ms, 20.000 satırda ~3 dk) ve aktarım okunan detayı kullanmıyor.
 */
export async function insertProduct(
  actor: Actor,
  raw: unknown,
  options: ProductOptions = {},
): Promise<string> {
  requirePermission(actor, 'product:create')

  const input = parseOrThrow(createProductSchema, raw)
  // Barkod ayrı bir yetki. Barkodsuz ürün (S3) ürün kimliğiyle hareket alıyor,
  // yani barkod yazmayan oluşturmada bu yetki aranmıyor. Barkod gönderildiyse
  // aranıyor: `product:create` verilmiş ama `barcode:create` verilmemiş bir
  // rol başka türlü barkod tanımlamış olurdu.
  if (input.barcodes.length > 0) requirePermission(actor, 'barcode:create')

  const productId = await withTenant(
    actor.tenantId,
    async (tx) => {
      // İlk adım: kilit sırası her yerde önce aktarım kaydı, sonra ürün.
      if (options.guard) await options.guard(tx)
      if (input.locationId) await assertLocation(tx, actor.tenantId, input.locationId)

      const [inserted] = await tx
        .insert(products)
        .values({
          tenantId: actor.tenantId,
          sku: input.sku,
          name: input.name,
          unit: input.unit,
          category: input.category ?? null,
          brand: input.brand ?? null,
          imageUrl: input.imageUrl ?? null,
          purchasePrice: money(input.purchasePrice),
          salePrice: money(input.salePrice),
          minStock: qty(input.minStock),
          locationId: input.locationId ?? null,
        })
        .returning({
          id: products.id,
          purchasePrice: products.purchasePrice,
          salePrice: products.salePrice,
        })
        .catch((err: unknown) => {
          throw translateProductConflict(err, { sku: input.sku })
        })

      const id = inserted!.id

      // Başlangıç fiyatı geçmişe giriyor (K3-A): önceki değer yok. Fiyatsız
      // açılan ürün satır üretmiyor. Barkod INSERT'i aşağıda düşerse bu satır
      // da geri alınıyor (aynı transaction).
      await recordPriceChanges(
        tx,
        actor,
        id,
        [
          { field: 'PURCHASE', oldPrice: null, newPrice: inserted!.purchasePrice },
          { field: 'SALE', oldPrice: null, newPrice: inserted!.salePrice },
        ],
        options,
      )

      // Boş listeyle INSERT çağrılamaz (drizzle `values([])` hata verir).
      if (input.barcodes.length > 0) {
        await tx
          .insert(productBarcodes)
          .values(
            input.barcodes.map((b) => ({
              tenantId: actor.tenantId,
              productId: id,
              barcode: b.barcode,
              kind: b.kind,
              qtyMultiplier: qty(b.qtyMultiplier),
            })),
          )
          .catch((err: unknown) => {
            // Tek INSERT: barkodlardan biri çakışırsa ÜRÜN DE yazılmıyor.
            // Ayrı transaction'larda olsaydı barkodsuz bir ürün kalırdı ve
            // o ürün depoda hiçbir zaman okutulamazdı.
            throw translateBarcodeConflict(err, input.barcodes.map((b) => b.barcode))
          })
      }

      // GEÇMİŞ (T245): tek "oluşturuldu" olayı ve ürünle gelen barkodlar, tek
      // işlem. Alan başına başlangıç satırı YOK: ürünün ilk değerleri ürün
      // satırının kendisinde, geçmiş yalnız sonraki değişiklikleri anlatıyor.
      await recordProductChanges(
        tx,
        actor,
        id,
        [
          { field: 'CREATED' },
          ...input.barcodes.map(
            (b): ProductChangeEntry => ({ field: 'BARCODE_ADDED', newValue: b.barcode, barcodeKind: b.kind }),
          ),
        ],
        options,
      )

      // Başlangıç stoğu en sonda: ürün ve barkod yazıldıktan sonra, aynı
      // transaction'da. Reddedilirse (depo, birim, yetki) her şey geri alınıyor.
      const initial = options.initialStock
      if (initial && initial.qty !== 0) {
        await writeInitialStock(tx, actor, {
          productId: id,
          qty: initial.qty,
          ...(initial.depotId ? { depotId: initial.depotId } : {}),
          ...(inserted!.purchasePrice !== null ? { unitPrice: Number(inserted!.purchasePrice) } : {}),
        })
      }

      return id
    },
    options.db,
  )

  return productId
}

export async function updateProduct(
  actor: Actor,
  productId: string,
  raw: unknown,
  options: UpdateProductOptions = {},
): Promise<ProductDetail> {
  await patchProduct(actor, productId, raw, options)
  return getProductDetail(actor, productId, options)
}

/** `updateProduct`'ın yazma yarısı; yeniden okumuyor (bkz. `insertProduct`). */
export async function patchProduct(
  actor: Actor,
  productId: string,
  raw: unknown,
  options: UpdateProductOptions = {},
): Promise<void> {
  requirePermission(actor, 'product:update')
  const input = parseOrThrow(updateProductSchema, raw)

  // `undefined` = dokunma, `null` = temizle. Şema ikisini ayırıyor, burada
  // da ayrı kalmalı: `input.category ?? null` yazsaydık gönderilmeyen bir
  // alan sessizce silinirdi.
  const patch: Record<string, unknown> = {}
  if ('sku' in input) patch.sku = input.sku
  if ('name' in input) patch.name = input.name
  if ('unit' in input) patch.unit = input.unit
  if ('category' in input) patch.category = input.category
  if ('brand' in input) patch.brand = input.brand
  if ('imageUrl' in input) patch.imageUrl = input.imageUrl
  if ('purchasePrice' in input) patch.purchasePrice = money(input.purchasePrice)
  if ('salePrice' in input) patch.salePrice = money(input.salePrice)
  if ('minStock' in input) patch.minStock = qty(input.minStock)
  if ('locationId' in input) patch.locationId = input.locationId

  if (Object.keys(patch).length === 0) return

  await withTenant(
    actor.tenantId,
    async (tx) => {
      // İlk adım: kilit sırası her yerde önce aktarım kaydı, sonra ürün.
      if (options.guard) await options.guard(tx)
      if (typeof patch.locationId === 'string') {
        await assertLocation(tx, actor.tenantId, patch.locationId)
      }

      // GEÇMİŞ İÇİN ESKİ DEĞERLER, KİLİT ALTINDA (T224, T245). Satır kilitlenmeden
      // okunsaydı aynı anda iki güncelleme aynı "eski" değeri görür ve geçmiş
      // zincirinde bir değişiklik kaybolurdu. Kilit `xmin`'i değiştirmiyor;
      // aşağıdaki sürüm karşılaştırması etkilenmiyor. T245'ten beri HER
      // güncellemede okunuyor (önceden yalnız fiyat yamadaysa): her alanın
      // geçmişi tutuluyor. Maliyeti satır başına bir birincil anahtar okuması.
      const [before] = await tx
        .select(TRACKED_COLUMNS)
        .from(products)
        .where(and(eq(products.tenantId, actor.tenantId), eq(products.id, productId)))
        .for('update')

      const expected = options.expectedVersion
      const updated = await tx
        .update(products)
        .set(patch)
        .where(
          and(
            eq(products.tenantId, actor.tenantId),
            eq(products.id, productId),
            // Karşılaştırma UPDATE'in kendisinde: önce okuyup sonra yazmak,
            // aradaki değişikliği yine kaçırırdı (TOCTOU).
            expected === undefined ? undefined : sql`${PRODUCT_VERSION} = ${expected}`,
          ),
        )
        .returning({ id: products.id, ...TRACKED_COLUMNS })
        .catch((err: unknown) => {
          throw translateProductConflict(err, { sku: String(patch.sku ?? '') })
        })

      const [after] = updated
      if (after && before) {
        const changes: PriceChange[] = []
        if ('purchasePrice' in patch) {
          changes.push({ field: 'PURCHASE', oldPrice: before.purchasePrice, newPrice: after.purchasePrice })
        }
        if ('salePrice' in patch) {
          changes.push({ field: 'SALE', oldPrice: before.salePrice, newPrice: after.salePrice })
        }
        await recordPriceChanges(tx, actor, productId, changes, options)
        // Fiyat dışındaki alanlar ayrı tabloda (DAT-35); fiyat oraya yazılmıyor.
        await recordProductChanges(
          tx,
          actor,
          productId,
          await diffTrackedProduct(tx, actor.tenantId, before, after),
          options,
        )
      }

      if (updated.length === 0) {
        if (expected !== undefined) {
          const [still] = await tx
            .select({ id: products.id })
            .from(products)
            .where(and(eq(products.tenantId, actor.tenantId), eq(products.id, productId)))
          if (still) {
            throw new AppError('PRODUCT_CHANGED', `product ${productId} changed since preview`, {
              productId,
            })
          }
        }
        throw new AppError('NOT_FOUND', `product ${productId} not found`, { productId })
      }
    },
    options.db,
  )
}

export interface ProductChangeItem {
  /** Geçmiş satırının kimliği; aynı işlemde aynı alandan birden çok satır olabiliyor (barkodlar). */
  id: string
  field: ProductChangeField
  /** Değişiklik anındaki değer; kodlar (birim, arşiv durumu, görsel) ekranda etikete çevriliyor. */
  oldValue: string | null
  newValue: string | null
  /** Yalnız barkod olaylarında. */
  barcodeKind: BarcodeKind | null
}

/** Tek yazma işlemi: aynı anda değişen alanlar ve olaylar. */
export interface ProductChangeGroup {
  changeId: string
  changedAt: Date
  changedBy: { id: string; name: string }
  source: ProductPriceChangeSource
  items: ProductChangeItem[]
}

/**
 * Ürünün değişiklik geçmişi (T245): en yeni İŞLEM üstte.
 *
 * Yetki `product:readHistory` (yalnız yönetici, K1), `product:read` DEĞİL:
 * geçmiş kimin neyi ne zaman yaptığını gösteriyor. Fiyat içermiyor; fiyat
 * geçmişi `listProductPriceChanges`'ta ve `price:read` ister.
 *
 * `limit` İŞLEM sayısı, satır sayısı değil: önce son işlemler seçiliyor, sonra
 * o işlemlerin BÜTÜN satırları okunuyor. Satır sayılsaydı sınırdaki işlem
 * ortasından bölünür ve ekranda yarım görünürdü. Sıra `changed_at` ve eşitlikte
 * `change_id`: aynı mikrosaniyeye düşen iki işlem her okumada aynı sırada.
 */
export async function listProductChanges(
  actor: Actor,
  productId: string,
  options: ProductOptions & { limit?: number } = {},
): Promise<ProductChangeGroup[]> {
  requirePermission(actor, 'product:readHistory')
  const limit = options.limit ?? 50
  const scope = and(eq(productChanges.tenantId, actor.tenantId), eq(productChanges.productId, productId))

  return withTenant(
    actor.tenantId,
    async (tx) => {
      const at = sql`max(${productChanges.changedAt})`
      const groups = await tx
        .select({ changeId: productChanges.changeId, at: at.mapWith(productChanges.changedAt) })
        .from(productChanges)
        .where(scope)
        .groupBy(productChanges.changeId)
        .orderBy(sql`${at} DESC`, desc(productChanges.changeId))
        .limit(limit)
      if (groups.length === 0) return []

      const rows = await tx
        .select({
          id: productChanges.id,
          changeId: productChanges.changeId,
          field: productChanges.field,
          oldValue: productChanges.oldValue,
          newValue: productChanges.newValue,
          barcodeKind: productChanges.barcodeKind,
          source: productChanges.source,
          userId: users.id,
          userName: users.name,
        })
        .from(productChanges)
        .innerJoin(users, and(eq(users.tenantId, productChanges.tenantId), eq(users.id, productChanges.changedBy)))
        .where(
          and(
            scope,
            inArray(
              productChanges.changeId,
              groups.map((g) => g.changeId),
            ),
          ),
        )

      const order = (field: string) => PRODUCT_CHANGE_FIELD_VALUES.indexOf(field as ProductChangeField)
      return groups.map((g) => {
        const own = rows
          .filter((r) => r.changeId === g.changeId)
          // Alan sırası sabit listeden; aynı alandan birden çok satır (ürünle
          // gelen barkodlar) değere, o da eşitse kimliğe göre.
          .sort(
            (a, b) =>
              order(a.field) - order(b.field) ||
              (a.newValue ?? a.oldValue ?? '').localeCompare(b.newValue ?? b.oldValue ?? '') ||
              a.id.localeCompare(b.id),
          )
        const first = own[0]!
        return {
          changeId: g.changeId,
          changedAt: g.at,
          changedBy: { id: first.userId, name: first.userName },
          source: first.source as ProductPriceChangeSource,
          items: own.map((r) => ({
            id: r.id,
            field: r.field as ProductChangeField,
            oldValue: r.oldValue,
            newValue: r.newValue,
            barcodeKind: r.barcodeKind as BarcodeKind | null,
          })),
        }
      })
    },
    options.db,
  )
}

export interface ProductPriceChange {
  id: string
  field: ProductPriceField
  oldPrice: number | null
  newPrice: number | null
  source: ProductPriceChangeSource
  changedAt: Date
  changedBy: { id: string; name: string }
  /**
   * Yüzde değişim, işaretli ve bir ondalıklı ("25.0", "-12.5"). Yalnız iki
   * fiyat da sıfırdan büyükken dolu: ilk fiyat, kaldırılan fiyat ve 0,00
   * için oran ya tanımsız ya da yanıltıcı (0'dan her artış sonsuz, 0'a her
   * iniş −%100 görünürdü). Veritabanında `numeric` ile hesaplanıyor (INV-8);
   * ekranda `Number` ile bölünseydi kuruş farkları kayan nokta hatası taşırdı.
   */
  changePct: string | null
}

/**
 * Ürünün fiyat geçmişi, en yeni önce (T224). `price:read` ister: satırlar alış
 * fiyatı taşıyor (INV-10), çalışana alan gizlenmiş bir okuma da yok. Başka
 * kiracının ürünü RLS ile görünmüyor; boş liste döner, ürünün varlığı sızmıyor.
 */
export async function listProductPriceChanges(
  actor: Actor,
  productId: string,
  options: ProductOptions & { limit?: number } = {},
): Promise<ProductPriceChange[]> {
  requirePermission(actor, 'price:read')
  // Bozuk kimlik boş liste: PostgreSQL'e gitseydi 22P02 olarak patlar ve
  // çağıran 500 verirdi (T255). Yetki kontrolü bunun ÖNÜNDE kalmalı; yoksa
  // çalışan bozuk kimlikle "boş liste" alıp ucun açık olduğunu sanardı.
  if (!z.string().uuid().safeParse(productId).success) return []
  const limit = Math.min(Math.max(options.limit ?? 50, 1), 500)
  const rows = await withTenant(
    actor.tenantId,
    (tx) =>
      tx
        .select({
          id: productPriceChanges.id,
          field: productPriceChanges.field,
          oldPrice: productPriceChanges.oldPrice,
          newPrice: productPriceChanges.newPrice,
          source: productPriceChanges.source,
          changedAt: productPriceChanges.changedAt,
          changePct: sql<string | null>`CASE WHEN ${productPriceChanges.oldPrice} > 0 AND ${productPriceChanges.newPrice} > 0
            THEN round((${productPriceChanges.newPrice} - ${productPriceChanges.oldPrice}) * 100 / ${productPriceChanges.oldPrice}, 1)::text END`,
          userId: users.id,
          userName: users.name,
        })
        .from(productPriceChanges)
        .innerJoin(users, eq(users.id, productPriceChanges.changedBy))
        .where(
          and(eq(productPriceChanges.tenantId, actor.tenantId), eq(productPriceChanges.productId, productId)),
        )
        .orderBy(desc(productPriceChanges.changedAt), desc(productPriceChanges.id))
        .limit(limit),
    options.db,
  )
  return rows.map((r) => ({
    id: r.id,
    field: r.field as ProductPriceField,
    oldPrice: r.oldPrice === null ? null : Number(r.oldPrice),
    newPrice: r.newPrice === null ? null : Number(r.newPrice),
    source: r.source as ProductPriceChangeSource,
    changedAt: r.changedAt,
    changedBy: { id: r.userId, name: r.userName },
    changePct: r.changePct,
  }))
}

/**
 * Yalnız kritik eşiği yazar (T244, PRD-25). Çalışanın `product:setThreshold`
 * iznine karşılık gelen TEK yol.
 *
 * `patchProduct`'a "girdi yalnız minStock ise dar izin yeter" koşulu
 * eklenmedi: yetki o zaman girdinin içeriğine bağlanırdı ve `patchProduct`'a
 * eklenecek her yeni alan bu kontrolü yeniden düşünmeyi gerektirirdi; biri
 * unutulduğunda çalışan o alanı da yazardı. Burada yazılabilen alan yapısal
 * olarak tek kolon; şema da fazla alanı reddediyor (`strict`).
 *
 * Arşivli ürünün eşiği de yazılabiliyor: arşivli ürün uyarı üretmiyor, ekran
 * formu orada göstermiyor; sunucuda ayrıca yasaklamak bir koruma eklemezdi.
 */
export async function setProductThreshold(
  actor: Actor,
  productId: string,
  raw: unknown,
  options: ProductOptions = {},
): Promise<void> {
  requirePermission(actor, 'product:setThreshold')
  const input = parseOrThrow(productThresholdSchema, raw)

  await withTenant(
    actor.tenantId,
    async (tx) => {
      // Eski eşik kilit altında (T245): gerekçe `patchProduct`'ta.
      const [before] = await tx
        .select({ minStock: products.minStock })
        .from(products)
        .where(and(eq(products.tenantId, actor.tenantId), eq(products.id, productId)))
        .for('update')
      const updated = await tx
        .update(products)
        .set({ minStock: qty(input.minStock) })
        .where(and(eq(products.tenantId, actor.tenantId), eq(products.id, productId)))
        .returning({ id: products.id, minStock: products.minStock })
      const [after] = updated
      if (!before || !after) {
        throw new AppError('NOT_FOUND', `product ${productId} not found`, { productId })
      }
      // Çalışanın yazabildiği tek ürün alanı; kim, ne zaman değiştirdi burada.
      if (before.minStock !== after.minStock) {
        await recordProductChanges(
          tx,
          actor,
          productId,
          [{ field: 'MIN_STOCK', oldValue: before.minStock, newValue: after.minStock }],
          options,
        )
      }
    },
    options.db,
  )
}

/**
 * Arşivleme. Stoğu olan ürün de arşivlenebiliyor.
 *
 * Engellenseydi "artık satmıyoruz ama depoda 3 tane kaldı" durumundaki
 * ürünü listeden çıkarmanın tek yolu sahte bir çıkış hareketi yazmak
 * olurdu — yani defteri kirletmek. Arşivli ürün stok tablosunda "arşiv
 * dahil" filtresiyle görünmeye devam ediyor, sayısı kaybolmuyor.
 */
export async function archiveProduct(
  actor: Actor,
  productId: string,
  options: ProductOptions = {},
): Promise<ProductDetail> {
  return setArchived(actor, productId, new Date(), options)
}

/** Arşivden çıkarma. Yanlışlıkla arşivlemek geri alınabilir olmalı. */
export async function restoreProduct(
  actor: Actor,
  productId: string,
  options: ProductOptions = {},
): Promise<ProductDetail> {
  return setArchived(actor, productId, null, options)
}

async function setArchived(
  actor: Actor,
  productId: string,
  at: Date | null,
  options: ProductOptions,
): Promise<ProductDetail> {
  requirePermission(actor, 'product:archive')

  await withTenant(
    actor.tenantId,
    async (tx) => {
      // Önceki durum kilit altında (T245): gerekçe `patchProduct`'ta.
      const [before] = await tx
        .select({ archivedAt: products.archivedAt })
        .from(products)
        .where(and(eq(products.tenantId, actor.tenantId), eq(products.id, productId)))
        .for('update')
      const rows = await tx
        .update(products)
        .set({ archivedAt: at })
        .where(and(eq(products.tenantId, actor.tenantId), eq(products.id, productId)))
        .returning({ id: products.id })

      if (!before || rows.length === 0) {
        throw new AppError('NOT_FOUND', `product ${productId} not found`, { productId })
      }
      // Durum gerçekten değiştiyse kayıt: zaten arşivli ürünü yeniden arşivlemek
      // (çift tıklama) yalnız tarihi yeniler, yeni bir olay değildir.
      const was: ProductArchiveState = before.archivedAt === null ? 'ACTIVE' : 'ARCHIVED'
      const now: ProductArchiveState = at === null ? 'ACTIVE' : 'ARCHIVED'
      if (was !== now) {
        await recordProductChanges(tx, actor, productId, [{ field: 'ARCHIVED', oldValue: was, newValue: now }], options)
      }
    },
    options.db,
  )

  return getProductDetail(actor, productId, options)
}

// ---------------------------------------------------------------------------
// BARKOD YÖNETİMİ
// ---------------------------------------------------------------------------

/**
 * Ürüne barkod ekler.
 *
 * Yetki `barcode:create`: yanlış barkod eşlemesi SESSİZ bir stok hatası
 * üretir — okutan kişi doğru ürünü okuttuğunu sanır, sayı başka üründen
 * düşer ve fark ancak sayımda ortaya çıkar. Bu yüzden çalışanda yok.
 */
export async function addBarcode(
  actor: Actor,
  productId: string,
  raw: unknown,
  options: ProductOptions = {},
): Promise<BarcodeRow[]> {
  requirePermission(actor, 'barcode:create')
  const input: AddBarcodeInput = parseOrThrow(addBarcodeSchema, raw)

  await withTenant(
    actor.tenantId,
    async (tx) => {
      const unit = await productUnit(tx, actor.tenantId, productId)
      // Adetle sayılan üründe koli çarpanı tam sayı (T130); gerekçe
      // `createProductSchema`'da. Birim burada DB'den, barkod yükünde yok.
      if (unitDecimals(unit) === 0 && !Number.isInteger(input.qtyMultiplier)) {
        throw validationError([{ path: 'qtyMultiplier', message: ADET_MULTIPLIER_MESSAGE }])
      }

      await tx
        .insert(productBarcodes)
        .values({
          tenantId: actor.tenantId,
          productId,
          barcode: input.barcode,
          kind: input.kind,
          qtyMultiplier: qty(input.qtyMultiplier),
        })
        .catch((err: unknown) => {
          throw translateBarcodeConflict(err, [input.barcode])
        })

      // Çakışan (mükerrer) barkod yukarıda atıyor: buraya yalnız yazılan gelir.
      await recordProductChanges(
        tx,
        actor,
        productId,
        [{ field: 'BARCODE_ADDED', newValue: input.barcode, barcodeKind: input.kind }],
        options,
      )
    },
    options.db,
  )

  return listBarcodes(actor, productId, options)
}

/**
 * Barkodu kaldırır — arşivleyerek.
 *
 * Son aktif barkod da kaldırılabiliyor (PRD-19): barkodsuz ürün
 * okutulamıyor ama kimliğiyle ya da stok koduyla harekete katılıyor.
 *
 * Geçmiş etkilenmiyor: hareketler `barcode_id` ile bu satıra bağlı kalıyor
 * ve "koli mu birim mi okutuldu" bilgisi denetimde okunabilir durumda.
 */
export async function archiveBarcode(
  actor: Actor,
  barcodeId: string,
  options: ProductOptions = {},
): Promise<BarcodeRow[]> {
  requirePermission(actor, 'barcode:create')

  const productId = await withTenant(
    actor.tenantId,
    async (tx) => {
      const [target] = await tx
        .select({
          productId: productBarcodes.productId,
          archivedAt: productBarcodes.archivedAt,
          barcode: productBarcodes.barcode,
          kind: productBarcodes.kind,
        })
        .from(productBarcodes)
        .where(
          and(eq(productBarcodes.tenantId, actor.tenantId), eq(productBarcodes.id, barcodeId)),
        )
        .limit(1)

      if (!target) {
        throw new AppError('NOT_FOUND', `barcode ${barcodeId} not found`, { barcodeId })
      }
      // Zaten arşivliyse sessizce başarılı: kullanıcı çift tıkladıysa
      // ikinci tıklamanın hata göstermesi için bir sebep yok.
      if (target.archivedAt !== null) return target.productId

      // SON BARKOD DA KALDIRILABİLİYOR (PRD-19, T220). Barkod isteğe bağlı:
      // ürün barkodsuz da oluşturulabiliyor ve kimliğiyle ya da stok koduyla
      // harekete katılıyor. Eski kural yanlış girilmiş tek barkodu düzeltmeyi
      // imkânsız kılıyordu (ancak başka bir barkod eklenerek).
      // `archived_at IS NULL` koşulu UPDATE'te (T245): aynı barkodu aynı anda
      // kaldıran iki istekten yalnız biri satırı değiştiriyor ve yalnız o geçmişe
      // yazıyor. Koşul olmasaydı ikisi de "kaldırıldı" kaydı üretirdi.
      const archived = await tx
        .update(productBarcodes)
        .set({ archivedAt: new Date() })
        .where(
          and(
            eq(productBarcodes.tenantId, actor.tenantId),
            eq(productBarcodes.id, barcodeId),
            isNull(productBarcodes.archivedAt),
          ),
        )
        .returning({ id: productBarcodes.id })

      if (archived.length > 0) {
        await recordProductChanges(
          tx,
          actor,
          target.productId,
          [{ field: 'BARCODE_REMOVED', oldValue: target.barcode, barcodeKind: target.kind as BarcodeKind }],
          options,
        )
      }

      return target.productId
    },
    options.db,
  )

  return listBarcodes(actor, productId, options)
}

// ---------------------------------------------------------------------------
// YARDIMCILAR
// ---------------------------------------------------------------------------

/** NUMERIC(14,3) sütunu için metin. Float doğrudan yazılırsa 0.1+0.2 sorunu. */
function qty(value: number | undefined): string | undefined {
  return value === undefined ? undefined : formatScaled(scaledFromNumber(value))
}

/** NUMERIC(12,2) sütunu. `null` ile `undefined` ayrımı korunuyor. */
function money(value: number | null | undefined): string | null | undefined {
  if (value === undefined) return undefined
  if (value === null) return null
  return value.toFixed(2)
}

async function assertLocation(tx: Tx, tenantId: string, locationId: string): Promise<void> {
  const [row] = await tx
    .select({ id: locations.id })
    .from(locations)
    .where(and(eq(locations.tenantId, tenantId), eq(locations.id, locationId)))
    .limit(1)

  if (!row) {
    throw new AppError('NOT_FOUND', `location ${locationId} not found`, { locationId })
  }
}

/** Ürünün birimi; ürün yoksa (ya da başka kiracınınsa) NOT_FOUND. */
async function productUnit(tx: Tx, tenantId: string, productId: string): Promise<Unit> {
  const [row] = await tx
    .select({ unit: products.unit })
    .from(products)
    .where(and(eq(products.tenantId, tenantId), eq(products.id, productId)))
    .limit(1)

  if (!row) {
    throw new AppError('NOT_FOUND', `product ${productId} not found`, { productId })
  }
  return row.unit as Unit
}

/**
 * 23505'i iş hatasına çevirir.
 *
 * Constraint ADINA bakıyor, mesaj metnine değil: mesaj PostgreSQL sürümüne
 * ve diline göre değişir, index adı şemadan gelir ve sabittir.
 */
function translateProductConflict(err: unknown, ctx: { sku: string }): unknown {
  if (isUniqueViolation(err) && pgConstraint(err) === 'products_tenant_sku_uq') {
    return new AppError('SKU_EXISTS', `sku ${ctx.sku} already exists`, { sku: ctx.sku })
  }
  return err
}

function translateBarcodeConflict(err: unknown, barcodes: string[]): unknown {
  if (isUniqueViolation(err) && pgConstraint(err) === 'barcodes_tenant_barcode_uq') {
    // Toplu eklemede hangi barkodun çakıştığını sürücü söylemiyor; hepsini
    // veriyoruz ki arayüz "şunlardan biri" diyebilsin. Tek barkod eklerken
    // liste zaten tek elemanlı ve mesaj kesin.
    return new AppError('BARCODE_EXISTS', `barcode conflict: ${barcodes.join(', ')}`, {
      barcode: barcodes.join(', '),
    })
  }
  return err
}
