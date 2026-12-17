import { randomUUID } from 'node:crypto'
import {
  AppError,
  BARCODE_KINDS,
  BARCODE_KIND_VALUES,
  UNITS,
  UNIT_VALUES,
  type Unit,
  formatQty,
  isOutOfStock,
  transferNoteRoom,
} from '@stok/shared'
import {
  actorCan,
  addBarcode,
  archiveBarcode,
  archiveProduct,
  getProductDepotStock,
  getProductDetail,
  listDepots,
  listLocations,
  listMovements,
  listProductChanges,
  listProductOffers,
  listProductPriceChanges,
  restoreProduct,
  setProductThreshold,
  transferStock,
  updateProduct,
} from '@stok/core'
import { appDb } from '@stok/db'
import Link from 'next/link'
import { notFound, redirect } from 'next/navigation'
import { MIN_STOCK_HINT } from '@/components/badge'
import { Alert, Notice, SelectField, SubmitButton, TextField } from '@/components/field'
import { StockOperation } from '@/components/stock-operation'
import { NEGATIVE_UNASSIGNED_TEXT, countBlockedText } from '@/lib/stock-operation'
import { formatDate, formatMoney, formatMoneyInput } from '@/lib/format'
import {
  errorQuery,
  messageFrom,
  numberOr,
  optionalNumber,
  optionalText,
  text,
  type FormParams,
} from '@/server/form'
import { HIDDEN_SECTIONS } from '@/lib/release'
import { productDetailsInput } from '@/server/product-form'
import { currentActor } from '@/server/session'
import { type AssignDepot, AssignForm } from './assign-form'
import { ChangesList } from './changes-list'
import { HistoryTable } from './history-table'
import { PriceHistoryTable } from './price-history-table'
import { ProductTabs } from './product-tabs'
import { SupplierOffers } from './supplier-offers'
import { TAB_IDS, toTabId } from './tab-ids'
import { TransferForm } from './transfer-form'

/** Geçmiş sekmesindeki satır sayısı; tamamı `/hareketler?urun=` ekranında. */
const HISTORY_LIMIT = 20

/** Fiyat Geçmişi sekmesindeki satır sayısı (T255); sayfalama yok. */
const PRICE_HISTORY_LIMIT = 50

/** Değişiklikler sekmesindeki İŞLEM sayısı (T245); sayfalama yok. */
const CHANGE_HISTORY_LIMIT = 50

/**
 * ============================================================================
 * T21 — ÜRÜN DÜZENLEME + BARKOD PANELİ; T262 — SEKMELİ ÜRÜN EKRANI
 *
 * Üstte özet kartları (her sekmede görünür), altta sekmeler: Ürün Bilgileri,
 * Stok, Depolar, Geçmiş ve yalnız `price:read` sahibine Fiyat Geçmişi (T255).
 * Sekme içerikleri bir kez basılıyor, geçiş istemcide
 * (`ProductTabs`). Stok işlemi kayıttan sonra sayfayı yerinde yeniliyor
 * (`router.refresh`); kartlar sunucudan yeniden okunuyor. Diğer formlar
 * yönlendirmeyle çalışıyor ve hangi sekmede kalınacağını `?sekme=` söylüyor.
 *
 * ÜÇ AYRI FORM, tek dev form değil. Barkod ekleme ile ürün bilgisi
 * kaydetme aynı gönderime bağlansaydı, "gönderilen listede olmayan barkodu
 * sil" anlamına gelirdi ve tarayıcıda açık kalmış eski bir sekmeden gelen
 * kaydetme, aradaki eklemeleri sessizce silerdi.
 *
 * "SİL" DEĞİL "ARŞİVLE" yazıyor — hem üründe hem barkodda. Kullanıcıya
 * sildiğini söyleyip arşivlemek de bir hatadır: geri almak isteyen kişi
 * aramaya bile kalkışmaz.
 *
 * Çalışan bu ekranı GÖREBİLİR (barkodları, rafı, kritik eşiği okumak
 * işine yarar) ve stok girişi/çıkışı yapabilir; düzenleme formları ve sayım
 * basılmaz. Asıl kontrol yine servis katmanında: menüden gizlemek adresi
 * elle yazanı durdurmaz (S6).
 * ============================================================================
 */

/** Bu ekranın kendi bildirim parametreleri + ortak hata alanları. */
interface UrunParams extends FormParams {
  yeni?: string
  kaydedildi?: string
  barkod?: string
  arsiv?: string
  atama?: string
  transfer?: string
  esik?: string
  sekme?: string
}

export default async function ProductPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>
  searchParams: Promise<UrunParams>
}) {
  const actor = await currentActor()
  if (!actor) redirect('/giris')

  const { id } = await params
  const query = await searchParams
  const message = messageFrom(query)

  const db = appDb()
  const product = await getProductDetail(actor, id, { db }).catch(() => null)
  if (!product) notFound()

  const unit = product.unit as Unit
  // Her form kendi servisinin yetkisinden (C mimarisi, Dilim B): rol kapısı
  // yetkili çalışandan açık işlemleri gizlerdi.
  const canEdit = actorCan(actor, 'product:update')
  const canManageBarcodes = actorCan(actor, 'barcode:create')
  const canArchive = actorCan(actor, 'product:archive')
  const canSeePrices = actorCan(actor, 'price:read')
  // Çalışanın dar eşik formu (T244, PRD-25). Yönetici eşiği tam ürün
  // formundan yazıyor; ikinci bir form ona aynı alanı iki kez gösterirdi.
  // Arşivli ürün uyarı üretmediği için form orada yok.
  const canSetThreshold =
    !canEdit && actorCan(actor, 'product:setThreshold') && !product.archivedAt
  // Depo kullanmayan işletmede `null`: Depolar sekmesi boş durumu gösteriyor (T219).
  const [locations, depotStock, offers, history, priceChanges, changes] = await Promise.all([
    canEdit && !HIDDEN_SECTIONS.locations ? listLocations(actor, { db }) : [],
    getProductDepotStock(actor, product.productId, { db }),
    // Tedarikçi fiyatı alış fiyatı niteliğinde (INV-10, T200): çalışan için
    // sorgu HİÇ çalışmıyor. Çalışsaydı core 403 fırlatır ve sayfa çökerdi.
    // İlk yayında Tedarikçiler gizli (PRD-33): kart ve içindeki kısayollar
    // ("Tedarikçilere git", tedarikçi bağlantıları) kimseye çizilmiyor.
    actorCan(actor, 'supplier:read') && !HIDDEN_SECTIONS.suppliers
      ? listProductOffers(actor, product.productId, { db })
      : null,
    // Kapsam kapıda: çalışan yalnız kendi hareketlerini alıyor (movement:read:own).
    listMovements(actor, { productId: product.productId, limit: HISTORY_LIMIT }, { db }),
    // Fiyat geçmişi alış fiyatı taşıyor (INV-10, T255): `price:read` yoksa
    // sorgu HİÇ çalışmıyor ve `null` kalıyor; panel de sekme de basılmıyor.
    canSeePrices ? listProductPriceChanges(actor, product.productId, { db, limit: PRICE_HISTORY_LIMIT }) : null,
    // Değişiklik geçmişi kimin neyi ne zaman değiştirdiğini gösteriyor (T245, K1):
    // `product:readHistory` yoksa sorgu HİÇ çalışmıyor ve `null` kalıyor; panel
    // de sekme de basılmıyor, HTML ve RSC yüküne veri girmiyor.
    actorCan(actor, 'product:readHistory')
      ? listProductChanges(actor, product.productId, { db, limit: CHANGE_HISTORY_LIMIT })
      : null,
  ])
  const tenantDepots = depotStock ? await listDepots(actor, { db }) : []
  const activeBarcodes = product.barcodes.filter((b) => b.archivedAt === null)
  const depotQty = (depotId: string) => depotStock?.depots.find((s) => s.depotId === depotId)?.qty ?? 0

  // STOK DÜZELTMESİ (T232) artık Stok sekmesindeki işlemin "Sayım" kipi.
  // Depolu işletmede üründe depoya atanmamış stok varsa sayım yerine açıklama
  // (K6): kapı bu düzeltmeyi zaten reddeder (çift sayım olurdu).
  const canCount = actorCan(actor, 'count:approve')
  const negativeUnassigned = depotStock !== null && depotStock.unassigned < 0
  const blockedText = countBlockedText(depotStock)
  // DEPOYA ATAMA (T223): yalnız depolu işletmede ve atanmamış stok artıyken
  // (K7). Eksi atanmamış stok bir depoya taşınamaz; depolu işletmede normal
  // giriş de onu düzeltmez (giriş bir depoya yazılır). Bu yüzden yanlış bir
  // yol önerilmiyor, yalnız durum anlatılıyor (T239).
  const canManageDepots = canCount && !product.archivedAt
  const canAssign = canManageDepots && depotStock !== null && depotStock.unassigned > 0
  const assignDepots: AssignDepot[] = canAssign
    ? tenantDepots.map((d) => ({
        id: d.id,
        name: d.name,
        qty: depotQty(d.id),
        noteMax: transferNoteRoom(null, d.name),
      }))
    : []
  // DEPOLAR ARASI TRANSFER (T233): yalnız yönetici, en az iki depolu
  // işletmede ve ürünün artı stoğu olan bir depo varken. Eksi ya da sıfır
  // depo kaynak olarak listelenmiyor; kapı aynı kuralı kilit altında zorluyor.
  const transferDepots = canManageDepots && depotStock ? tenantDepots.map((d) => ({ id: d.id, name: d.name, qty: depotQty(d.id) })) : []
  const canTransfer = transferDepots.length >= 2 && transferDepots.some((d) => d.qty > 0)

  // -------------------------------------------------------------------------
  // Sunucu eylemleri. Yetki kontrolü servislerde; buradaki `canEdit` sadece
  // ekranı sadeleştiriyor. Stok girişi/çıkışı ve sayım `StockOperation`'ın
  // eylemlerinde (`server/stock-operation.ts`).
  // -------------------------------------------------------------------------

  async function saveDetails(form: FormData) {
    'use server'
    const owner = await currentActor()
    if (!owner) redirect('/giris')

    try {
      await updateProduct(
        owner,
        id,
        // Raf gizliyken anahtar gitmiyor: mevcut raf korunuyor (PRD-33).
        productDetailsInput(form, { locationField: !HIDDEN_SECTIONS.locations }),
        { db: appDb() },
      )
    } catch (err) {
      redirect(`/urunler/${id}?${errorQuery(err)}`)
    }
    redirect(`/urunler/${id}?kaydedildi=1`)
  }

  async function attachBarcode(form: FormData) {
    'use server'
    const owner = await currentActor()
    if (!owner) redirect('/giris')

    const kind = text(form, 'tur')
    try {
      await addBarcode(
        owner,
        id,
        {
          barcode: text(form, 'barkod'),
          kind,
          // Koli dışındaki türlerde çarpan her zaman 1 (D7). Formdaki
          // alanı yok saymak yerine burada sabitliyoruz: kullanıcı türü
          // "Tekli"ye çevirip çarpanı 12 bırakırsa niyeti tekli barkoddur.
          qtyMultiplier: kind === 'CASE' ? numberOr(form, 'carpan', 0) : 1,
        },
        { db: appDb() },
      )
    } catch (err) {
      redirect(`/urunler/${id}?${errorQuery(err)}`)
    }
    redirect(`/urunler/${id}?barkod=eklendi`)
  }

  async function detachBarcode(form: FormData) {
    'use server'
    const owner = await currentActor()
    if (!owner) redirect('/giris')

    try {
      await archiveBarcode(owner, text(form, 'barkodId'), { db: appDb() })
    } catch (err) {
      redirect(`/urunler/${id}?${errorQuery(err)}`)
    }
    redirect(`/urunler/${id}?barkod=kaldirildi`)
  }

  async function assignStock(form: FormData) {
    'use server'
    const owner = await currentActor()
    if (!owner) redirect('/giris')

    try {
      // Yetki, kiracı, birim, not sınırı ve kilit altındaki kaynak kontrolü
      // `transferStock`'ta (T223); burada yalnız form çevrimi.
      await transferStock(
        owner,
        {
          idempotencyKey: text(form, 'anahtar'),
          productId: id,
          fromDepotId: null,
          toDepotId: text(form, 'depo'),
          qty: optionalNumber(form, 'miktar'),
          note: optionalText(form, 'not'),
          clientCreatedAt: new Date().toISOString(),
        },
        { db: appDb() },
      )
    } catch (err) {
      if (err instanceof AppError && err.code === 'INSUFFICIENT_STOCK') {
        redirect(`/urunler/${id}?sekme=depolar&atama=yetersiz`)
      }
      redirect(`/urunler/${id}?sekme=depolar&${errorQuery(err)}`)
    }
    redirect(`/urunler/${id}?sekme=depolar&atama=kaydedildi`)
  }

  async function moveStock(form: FormData) {
    'use server'
    const owner = await currentActor()
    if (!owner) redirect('/giris')

    try {
      // Yetki, kiracı, kaynak ≠ hedef, birim, not sınırı ve kilit altındaki
      // kaynak depo kontrolü `transferStock`'ta (T233); burada yalnız form çevrimi.
      await transferStock(
        owner,
        {
          idempotencyKey: text(form, 'anahtar'),
          productId: id,
          fromDepotId: text(form, 'kaynak'),
          toDepotId: text(form, 'hedef'),
          qty: optionalNumber(form, 'miktar'),
          note: optionalText(form, 'not'),
          clientCreatedAt: new Date().toISOString(),
        },
        { db: appDb() },
      )
    } catch (err) {
      if (err instanceof AppError && err.code === 'INSUFFICIENT_STOCK') {
        redirect(`/urunler/${id}?sekme=depolar&transfer=yetersiz`)
      }
      redirect(`/urunler/${id}?sekme=depolar&${errorQuery(err)}`)
    }
    redirect(`/urunler/${id}?sekme=depolar&transfer=kaydedildi`)
  }

  async function saveThreshold(form: FormData) {
    'use server'
    const owner = await currentActor()
    if (!owner) redirect('/giris')

    try {
      // Yalnız eşik gidiyor; servis başka alanı reddediyor (`strict`).
      // Boş alan 0 = "takip yok", yöneticinin ürün formuyla aynı.
      await setProductThreshold(owner, id, { minStock: numberOr(form, 'minStok', 0) }, { db: appDb() })
    } catch (err) {
      redirect(`/urunler/${id}?${errorQuery(err)}`)
    }
    redirect(`/urunler/${id}?esik=kaydedildi`)
  }

  async function toggleArchive(form: FormData) {
    'use server'
    const owner = await currentActor()
    if (!owner) redirect('/giris')

    const restore = text(form, 'islem') === 'geri'
    try {
      if (restore) await restoreProduct(owner, id, { db: appDb() })
      else await archiveProduct(owner, id, { db: appDb() })
    } catch (err) {
      redirect(`/urunler/${id}?${errorQuery(err)}`)
    }
    redirect(`/urunler/${id}?arsiv=${restore ? 'geri' : 'alindi'}`)
  }

  // -------------------------------------------------------------------------
  // SEKME İÇERİKLERİ
  // -------------------------------------------------------------------------

  const infoPanel = (
    // Masaüstünde iki sütun: solda var olan formlar (max-w-2xl), sağda
    // yöneticiye tedarikçi fiyatları (T200 1b). Mobilde tek sütun; sıra
    // formlar → barkodlar → tedarikçi fiyatları → arşiv. Sağ sütun yoksa
    // (çalışan) yerleşim eskisiyle aynı.
    <div className="lg:grid lg:grid-cols-[minmax(0,42rem)_minmax(18rem,1fr)] lg:items-start lg:gap-x-6">
      <div>
        {canSetThreshold ? (
          <form
            action={saveThreshold}
            aria-label="Kritik eşik"
            className="mb-6 max-w-2xl space-y-4 rounded-card border border-line bg-surface shadow-card p-5"
          >
            <h2 className="font-semibold">Kritik eşik</h2>
            <TextField
              name="minStok"
              label="Kritik eşik"
              type="number"
              defaultValue={String(product.minStock)}
              hint={MIN_STOCK_HINT}
            />
            <SubmitButton>Eşiği kaydet</SubmitButton>
          </form>
        ) : null}

        {canEdit ? (
          <form
            action={saveDetails}
            className="mb-6 max-w-2xl space-y-5 rounded-card border border-line bg-surface shadow-card p-5"
          >
            <h2 className="font-semibold">Ürün bilgileri</h2>

            <div className="grid gap-5 sm:grid-cols-2">
              <TextField name="sku" label="Stok kodu" required defaultValue={product.sku} />
              <TextField name="ad" label="Ürün adı" required defaultValue={product.name} />
            </div>

            <div className="grid gap-5 sm:grid-cols-2">
              <TextField name="kategori" label="Kategori" defaultValue={product.category} />
              <TextField name="marka" label="Marka" defaultValue={product.brand} />
              <TextField
                name="gorsel"
                label="Görsel adresi"
                defaultValue={product.imageUrl}
                placeholder="https://..."
                hint="Tedarikçi kataloğundaki adres. Boş bırakırsanız ürün adının baş harfleri gösterilir."
              />
            </div>

            <div className={`grid gap-5 ${HIDDEN_SECTIONS.locations ? 'sm:grid-cols-2' : 'sm:grid-cols-3'}`}>
              <SelectField
                name="birim"
                label="Birim"
                defaultValue={product.unit}
                options={UNIT_VALUES.map((u) => ({ value: u, label: UNITS[u].tr }))}
              />
              <TextField
                name="minStok"
                label="Kritik eşik"
                type="number"
                defaultValue={String(product.minStock)}
                hint={MIN_STOCK_HINT}
              />
              {/* İlk yayında gizli (PRD-33). Alan yokken eylem raf anahtarını
                  göndermiyor; mevcut raf korunuyor (server/product-form.ts). */}
              {HIDDEN_SECTIONS.locations ? null : (
                <SelectField
                  name="konum"
                  label="Raf / konum"
                  emptyLabel="Belirtilmedi"
                  defaultValue={locations.find((l) => l.code === product.locationCode)?.id ?? ''}
                  options={locations.map((l) => ({ value: l.id, label: `${l.code} — ${l.name}` }))}
                />
              )}
            </div>

            <div className="grid gap-5 sm:grid-cols-2">
              <TextField
                name="alis"
                label="Alış fiyatı (₺)"
                type="number"
                defaultValue={product.purchasePrice == null ? '' : formatMoneyInput(product.purchasePrice)}
                hint="Boş bırakırsanız temizlenir."
              />
              <TextField
                name="satis"
                label="Satış fiyatı (₺)"
                type="number"
                defaultValue={product.salePrice == null ? '' : formatMoneyInput(product.salePrice)}
              />
            </div>

            <SubmitButton>Kaydet</SubmitButton>
          </form>
        ) : null}

        {/* BARKODLAR */}
        <section
          aria-label="Barkodlar"
          className="mb-6 max-w-2xl rounded-card border border-line bg-surface shadow-card"
        >
          <h2 className="border-b border-line px-4 py-3 font-semibold">Barkodlar</h2>

          {activeBarcodes.length === 0 ? (
            <p className="border-b border-line px-4 py-3 text-sm text-ink-2">
              Bu ürünün barkodu yok; okutulamaz. Hareketi “Stok” sekmesinden ya da Giriş / Çıkış ekranında stok
              koduyla girin.
            </p>
          ) : null}

          <ul>
            {product.barcodes.map((b) => (
              <li
                key={b.id}
                className="flex flex-wrap items-center gap-3 border-b border-line px-4 py-3 text-sm"
              >
                <span
                  className={`tabular font-medium ${b.archivedAt ? 'text-ink-3 line-through' : ''}`}
                >
                  {b.barcode}
                </span>
                <span className="text-ink-2">{BARCODE_KINDS[b.kind].tr}</span>
                {b.qtyMultiplier !== 1 ? (
                  <span className="tabular rounded-md bg-surface-2 px-2 py-1 text-xs">
                    ×{b.qtyMultiplier}
                  </span>
                ) : null}
                {b.archivedAt ? (
                  <span className="text-xs text-ink-2">
                    {formatDate(b.archivedAt)} tarihinde kaldırıldı
                  </span>
                ) : null}

                {canManageBarcodes && !b.archivedAt ? (
                  <form action={detachBarcode} className="ml-auto">
                    <input type="hidden" name="barkodId" value={b.id} />
                    <button
                      type="submit"
                      // "Sil" demiyor: barkod arşivleniyor, geçmişteki
                      // hareketler hangi barkodun okutulduğunu göstermeye
                      // devam ediyor.
                      // Son barkod da kaldırılabiliyor (PRD-19): ürün barkodsuz
                      // kalır, kimliğiyle ya da stok koduyla harekete katılır.
                      className="rounded-control border border-line-control px-3 py-2 text-sm hover:bg-surface-2"
                    >
                      Kaldır
                    </button>
                  </form>
                ) : null}
              </li>
            ))}
          </ul>

          {canManageBarcodes ? (
            <form action={attachBarcode} className="space-y-4 p-4">
              <div className="grid gap-4 sm:grid-cols-3">
                <TextField name="barkod" label="Yeni barkod" required placeholder="Okutun" />
                <SelectField
                  name="tur"
                  label="Tür"
                  defaultValue="UNIT"
                  options={BARCODE_KIND_VALUES.map((k) => ({
                    value: k,
                    label: BARCODE_KINDS[k].tr,
                  }))}
                />
                <TextField
                  name="carpan"
                  label="Koli içi adet"
                  type="number"
                  hint="Sadece koli barkodunda. 12'li koli için 12."
                />
              </div>
              <SubmitButton tone="secondary">Barkod ekle</SubmitButton>
            </form>
          ) : null}
        </section>
      </div>

      {offers ? <SupplierOffers offers={offers} unit={unit} /> : null}

      {canArchive ? (
        <form action={toggleArchive} className="max-w-2xl">
          <input type="hidden" name="islem" value={product.archivedAt ? 'geri' : 'al'} />
          <SubmitButton tone={product.archivedAt ? 'secondary' : 'danger'}>
            {product.archivedAt ? 'Arşivden çıkar' : 'Ürünü arşivle'}
          </SubmitButton>
          <p className="mt-2 text-xs text-ink-2">
            {product.archivedAt
              ? 'Ürün yeniden okutulabilir hale gelir.'
              : 'Arşivlenen ürüne hareket yazılamaz. Geçmişi ve stoğu silinmez, listede "arşiv dahil" filtresiyle görünür.'}
          </p>
        </form>
      ) : null}
    </div>
  )

  const stockPanel = (
    <section aria-label="Stok işlemi" className="max-w-2xl rounded-card border border-line bg-surface shadow-card p-5">
      {product.archivedAt ? (
        <p className="text-sm text-ink-2">Arşivdeki ürüne hareket yazılamaz. Önce ürünü arşivden çıkarın.</p>
      ) : (
        <StockOperation
          productId={product.productId}
          unit={unit}
          totalQty={product.qty}
          depots={depotStock ? tenantDepots.map((d) => ({ id: d.id, name: d.name, qty: depotQty(d.id) })) : null}
          unassigned={depotStock?.unassigned ?? 0}
          canCount={canCount}
          countBlockedText={blockedText}
          {...(canSeePrices ? { purchasePrice: product.purchasePrice, salePrice: product.salePrice } : {})}
          // Her basımda yeni anahtar: kayıttan sonraki yenileme bir sonraki
          // hareketin anahtarını getiriyor (idempotency, D-1.3).
          idempotencyKey={randomUUID()}
          origin="PRODUCT"
        />
      )}
    </section>
  )

  const depotsPanel = (
    <div className="max-w-2xl">
      {/* DEPO DAĞILIMI (T219, PRD-17) — salt okunur. Depoya atanmamış eski
          stok ayrı satırda: gizlenseydi depoların toplamı ürünün toplamını
          tutmazdı ve kullanıcı stok kayboldu sanardı. */}
      {depotStock ? (
        <section
          aria-label="Depolara göre stok"
          className="mb-6 rounded-card border border-line bg-surface shadow-card"
        >
          <h2 className="border-b border-line px-4 py-3 font-semibold">Depolara göre stok</h2>
          {depotStock.depots.length === 0 && depotStock.unassigned === 0 ? (
            <p className="px-4 py-3 text-sm text-ink-2">Bu ürünün henüz hiçbir depoda stok hareketi yok.</p>
          ) : (
            <table className="w-full text-sm">
              <tbody>
                {depotStock.depots.map((d) => (
                  <tr key={d.depotId} className="border-b border-line">
                    <th scope="row" className="px-4 py-2 text-left font-normal">
                      {d.name}
                      {d.archived ? <span className="ml-2 text-xs text-ink-2">(arşivli)</span> : null}
                    </th>
                    <td className="tabular px-4 py-2 text-right">{formatQty(d.qty, unit)}</td>
                  </tr>
                ))}
                {depotStock.unassigned !== 0 ? (
                  <tr className="border-b border-line">
                    <th scope="row" className="px-4 py-2 text-left font-normal text-ink-2">
                      Depoya atama bekliyor (deposu bilinmeyen eski stok)
                    </th>
                    <td className="tabular px-4 py-2 text-right">{formatQty(depotStock.unassigned, unit)}</td>
                  </tr>
                ) : null}
                <tr>
                  <th scope="row" className="px-4 py-2 text-left font-semibold">
                    Toplam
                  </th>
                  <td className="tabular px-4 py-2 text-right font-semibold">{formatQty(depotStock.total, unit)}</td>
                </tr>
              </tbody>
            </table>
          )}
        </section>
      ) : (
        // Deposuz işletme: sekme gizlenmiyor (kullanıcı kararı, T262); bütün
        // stok tek bir genel envanterde. Depo oluşturma bu kapsamda yok (T226).
        <section aria-label="Depolara göre stok" className="mb-6 rounded-card border border-line bg-surface shadow-card p-5">
          <h2 className="font-semibold">Depo tanımlı değil</h2>
          <p className="mt-2 text-sm text-ink-2">
            Bu işletmede depo yok; ürünün bütün stoğu tek bir genel envanterde tutuluyor.
          </p>
          <p className="mt-3 text-sm">
            Genel envanter: <span className="tabular font-semibold">{formatQty(product.qty, unit)}</span>
          </p>
        </section>
      )}

      {canAssign && depotStock ? (
        <section aria-label="Depoya ata" className="mb-6 rounded-card border border-line bg-surface shadow-card">
          <h2 className="border-b border-line px-4 py-3 font-semibold">Atanmamış stoğu depoya ata</h2>
          <p className="px-4 pt-3 text-sm text-ink-2">
            Deposu bilinmeyen eski stoğu bir depoya taşıyın. Toplam stok ve fiyatlar değişmez.
          </p>
          <AssignForm
            action={assignStock}
            depots={assignDepots}
            unassigned={depotStock.unassigned}
            total={depotStock.total}
            unit={unit}
            idempotencyKey={randomUUID()}
          />
        </section>
      ) : null}

      {canManageDepots && negativeUnassigned ? (
        <p className="mb-6 rounded-control border border-line-control bg-surface-2 p-3 text-sm text-ink-2">
          {NEGATIVE_UNASSIGNED_TEXT}
        </p>
      ) : null}

      {canTransfer && depotStock ? (
        <section
          aria-label="Depolar arası transfer"
          className="mb-6 rounded-card border border-line bg-surface shadow-card"
        >
          <h2 className="border-b border-line px-4 py-3 font-semibold">Depolar arası transfer</h2>
          <p className="px-4 pt-3 text-sm text-ink-2">Malı bir depodan ötekine taşıyın. Toplam stok ve fiyatlar değişmez.</p>
          <TransferForm
            action={moveStock}
            depots={transferDepots}
            total={depotStock.total}
            unit={unit}
            idempotencyKey={randomUUID()}
          />
        </section>
      ) : null}
    </div>
  )

  const historyPanel = (
    <section aria-label="Son hareketler" className="rounded-card border border-line bg-surface shadow-card">
      <div className="flex flex-wrap items-baseline justify-between gap-2 border-b border-line px-4 py-3">
        <h2 className="font-semibold">Son hareketler</h2>
        <Link href={`/hareketler?urun=${product.productId}`} className="text-sm underline">
          Tümünü gör
        </Link>
      </div>
      {!actorCan(actor, 'movement:read:all') ? (
        <p className="px-4 pt-3 text-sm text-ink-2">Yalnız sizin girdiğiniz hareketler gösteriliyor.</p>
      ) : null}
      {history.length === 0 ? (
        <p className="px-4 py-3 text-sm text-ink-2">Bu ürünün henüz hareketi yok.</p>
      ) : (
        <HistoryTable rows={history} />
      )}
    </section>
  )

  // FİYAT GEÇMİŞİ (T255): yalnız `price:read`. `priceChanges` çalışan için
  // `null`; panel `undefined` kalıyor ve `ProductTabs` sekmeyi hiç basmıyor.
  const pricePanel = priceChanges ? (
    <section aria-label="Fiyat geçmişi" className="rounded-card border border-line bg-surface shadow-card">
      <div className="border-b border-line px-4 py-3">
        <h2 className="font-semibold">Fiyat geçmişi</h2>
        <dl className="mt-2 flex flex-wrap gap-x-8 gap-y-1 text-sm">
          <div className="flex gap-2">
            <dt className="text-ink-2">Güncel alış fiyatı</dt>
            <dd className="tabular font-medium">{priceText(product.purchasePrice)}</dd>
          </div>
          <div className="flex gap-2">
            <dt className="text-ink-2">Güncel satış fiyatı</dt>
            <dd className="tabular font-medium">{priceText(product.salePrice)}</dd>
          </div>
        </dl>
      </div>
      {priceChanges.length === 0 ? (
        <p className="px-4 py-3 text-sm text-ink-2">
          Bu ürünün kayıtlı fiyat değişikliği yok. Fiyat değişiklikleri, kayıt altına alınmaya
          başlandığı tarihten sonra burada görünür.
        </p>
      ) : (
        <>
          <PriceHistoryTable rows={priceChanges} />
          {priceChanges.length >= PRICE_HISTORY_LIMIT ? (
            <p className="border-t border-line px-4 py-3 text-sm text-ink-2">
              Son {PRICE_HISTORY_LIMIT} değişiklik gösteriliyor.
            </p>
          ) : null}
        </>
      )}
    </section>
  ) : undefined

  // DEĞİŞİKLİKLER (T245): yalnız `product:readHistory`. `changes` yetkisiz
  // kullanıcı için `null`; panel `undefined` kalıyor ve sekme hiç basılmıyor.
  const changesPanel = changes ? (
    <section aria-label="Değişiklikler" className="rounded-card border border-line bg-surface shadow-card">
      <div className="border-b border-line px-4 py-3">
        <h2 className="font-semibold">Değişiklikler</h2>
        <p className="mt-1 text-sm text-ink-2">
          Ürün bilgilerinde, arşiv durumunda ve barkodlarda yapılan değişiklikler.
          {canSeePrices ? ' Fiyat değişiklikleri “Fiyat Geçmişi” sekmesinde.' : ''}
        </p>
      </div>
      {changes.length === 0 ? (
        <p className="px-4 py-3 text-sm text-ink-2">
          Bu ürünün kayıtlı değişikliği yok. Değişiklikler, kayıt altına alınmaya başlandığı
          tarihten sonra burada görünür.
        </p>
      ) : (
        <>
          <ChangesList groups={changes} />
          {changes.length >= CHANGE_HISTORY_LIMIT ? (
            <p className="border-t border-line px-4 py-3 text-sm text-ink-2">
              Son {CHANGE_HISTORY_LIMIT} işlem gösteriliyor.
            </p>
          ) : null}
        </>
      )}
    </section>
  ) : undefined
  const visibleTabs = TAB_IDS.filter(
    (t) => (t !== 'fiyat' || pricePanel !== undefined) && (t !== 'degisiklik' || changesPanel !== undefined),
  )

  const outOfStock = isOutOfStock(product.qty)
  return (
    <>
      <h2 className="mb-4 font-display text-lg font-semibold">Ürün</h2>
      <div className="mb-4 flex flex-wrap items-baseline gap-3">
        {/* Boşluksuz uzun ad (200 karaktere kadar) dar ekranda bütün sayfayı yatay taşırıyordu (T245). */}
        <h1 className="min-w-0 break-words text-xl font-semibold">{product.name}</h1>
        <span className="tabular text-sm text-ink-3">{product.sku}</span>
        <Link href="/stok" className="text-sm text-ink-2 underline">
          Stok tablosuna dön
        </Link>
      </div>

      <div className="mb-4 space-y-3">
        {message ? <Alert>{message}</Alert> : null}
        {query.yeni ? <Notice>Ürün oluşturuldu. İsterseniz koli barkodu ekleyin.</Notice> : null}
        {query.kaydedildi ? <Notice>Değişiklikler kaydedildi.</Notice> : null}
        {query.barkod === 'eklendi' ? <Notice>Barkod eklendi.</Notice> : null}
        {query.barkod === 'kaldirildi' ? <Notice>Barkod kaldırıldı.</Notice> : null}
        {query.arsiv === 'alindi' ? <Notice>Ürün arşive alındı.</Notice> : null}
        {query.arsiv === 'geri' ? <Notice>Ürün arşivden çıkarıldı.</Notice> : null}
        {query.atama === 'kaydedildi' ? <Notice>Stok depoya atandı.</Notice> : null}
        {query.atama === 'yetersiz' ? (
          <Alert>Atanmamış stok bu arada azaldı; atama yazılmadı. Güncel miktara bakıp yeniden deneyin.</Alert>
        ) : null}
        {query.transfer === 'kaydedildi' ? <Notice>Stok depolar arasında taşındı.</Notice> : null}
        {query.esik === 'kaydedildi' ? <Notice>Kritik eşik kaydedildi.</Notice> : null}
        {query.transfer === 'yetersiz' ? (
          <Alert>Kaynak depodaki stok bu arada azaldı; transfer yazılmadı. Güncel miktara bakıp yeniden deneyin.</Alert>
        ) : null}

        {product.archivedAt ? (
          <p className="flex gap-2 rounded-control border border-line-control bg-surface-2 p-3 text-sm text-ink-2">
            <span aria-hidden>📦</span>
            <span>
              Bu ürün {formatDate(product.archivedAt)} tarihinde arşive alındı. Hareket
              yazılamaz; geçmişi ve stoğu duruyor.
            </span>
          </p>
        ) : null}
      </div>

      {/* ÖZET KARTLARI — her sekmede görünür; stok işleminden sonra sayfa
          yerinde yenilendiğinde sunucudan yeniden okunuyor. Fiyat ve değer
          yalnız `price:read` ile (INV-10); çalışan kritik eşik ve son
          hareketi görüyor. */}
      <section aria-label="Özet" className="mb-6 grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat
          label="Toplam stok"
          value={formatQty(product.qty, unit)}
          tone={product.critical || outOfStock ? 'kritik' : 'normal'}
          suffix={outOfStock ? '⚠ stok yok' : product.critical ? '⚠ kritik' : undefined}
        />
        {canSeePrices ? (
          <>
            <Stat
              label="Envanter değeri"
              value={product.stockValue == null ? 'Alış fiyatı yok' : `${formatMoney(product.stockValue)} ₺`}
              muted={product.stockValue == null}
            />
            <Stat label="Alış fiyatı" value={priceText(product.purchasePrice)} muted={product.purchasePrice == null} />
            <Stat label="Satış fiyatı" value={priceText(product.salePrice)} muted={product.salePrice == null} />
          </>
        ) : (
          <>
            <Stat label="Kritik eşik" value={formatQty(product.minStock, unit)} />
            <Stat
              label="Son hareket"
              value={product.lastMovementAt ? formatDate(product.lastMovementAt) : 'Hiç'}
            />
          </>
        )}
      </section>

      <ProductTabs
        initial={toTabId(query.sekme, visibleTabs)}
        panels={{
          bilgi: infoPanel,
          stok: stockPanel,
          depolar: depotsPanel,
          gecmis: historyPanel,
          degisiklik: changesPanel,
          fiyat: pricePanel,
        }}
      />
    </>
  )
}

function priceText(value: number | null | undefined): string {
  return value == null ? 'Girilmemiş' : `${formatMoney(value)} ₺`
}

function Stat({
  label,
  value,
  tone = 'normal',
  suffix,
  muted = false,
}: {
  label: string
  value: string
  tone?: 'normal' | 'kritik'
  suffix?: string
  muted?: boolean
}) {
  return (
    <div className="rounded-card border border-line bg-surface p-4 shadow-card">
      <p className="text-sm text-ink-2">{label}</p>
      <p
        className={`tabular mt-1 font-semibold ${muted ? 'text-base text-ink-3' : 'text-xl sm:text-2xl'} ${
          tone === 'kritik' ? 'text-kritik' : ''
        }`}
      >
        {value}
      </p>
      {suffix ? <p className="text-sm text-kritik">{suffix}</p> : null}
    </div>
  )
}
