import { type Unit, formatQty } from '@stok/shared'
import { actorCan, exportStock, listCategories, listStock } from '@stok/core'
import { appDb } from '@stok/db'
import Link from 'next/link'
import { redirect } from 'next/navigation'
import { Badge, stockStatus } from '@/components/badge'
import { EmptyState } from '@/components/empty-state'
import { ProductCell } from '@/components/product-cell'
import { ExportControl } from '@/components/export-control'
import { Pagination } from '@/components/pagination'
import { formatDateTime, formatMoney, formatMoneyInput } from '@/lib/format'
import { type FormParams, errorQuery, messageFrom } from '@/server/form'
import { exportHref, exportPlanFor } from '@/server/export'
import { currentActor } from '@/server/session'
import { PriceCell } from './price-cell'
import { SearchField } from './search-field'
import { StockQuickCell } from './stock-quick'

/**
 * ============================================================================
 * T19 — STOK TABLOSU
 *
 * Filtreleme ve sayfalama SUNUCUDA. On bin ürünü tarayıcıya gönderip orada
 * süzmek, deponun zayıf bağlantısında dakikalar sürer ve telefonun belleğini
 * doldurur.
 *
 * Filtreler adres çubuğunda (`/stok?ara=vida&kritik=1`). Üç sonucu var:
 * kullanıcı sayfayı yer imine ekleyebiliyor, bağlantıyı WhatsApp'tan
 * gönderebiliyor ve geri tuşu beklendiği gibi çalışıyor. İstemci state'inde
 * tutulsaydı üçü de olmazdı.
 *
 * Form GET, JavaScript gerektirmiyor: depodaki eski Android tarayıcıda da
 * arama çalışıyor. JavaScript varsa arama alanı yazma durunca kendisi
 * gönderiyor (T258, `search-field.tsx`); Enter ve Filtrele aynen kalıyor.
 *
 * Kritik satırlar hem RENKLİ hem İKONLU hem de tablonun BAŞINDA (sıralamayı
 * `listStock` yapıyor). Renk tek başına anlam taşımıyor — depoda ışık kötü
 * ve renk körlüğü yaygın.
 * ============================================================================
 */

const PAGE_SIZE = 50

interface StokParams extends FormParams {
  ara?: string
  kategori?: string
  kritik?: string
  stokyok?: string
  atama?: string
  fiyateksik?: string
  arsiv?: string
  atla?: string
  rapor?: string
  eposta?: string
}

/** Adres çubuğundan gelen sayı. Çöp girdi 0'a düşüyor, sayfa çökmüyor. */
function toOffset(raw: string | undefined): number {
  const n = Number(raw)
  return Number.isSafeInteger(n) && n > 0 ? n : 0
}

export default async function StockPage({
  searchParams,
}: {
  searchParams: Promise<StokParams>
}) {
  const actor = await currentActor()
  if (!actor) redirect('/giris')

  const params = await searchParams
  const offset = toOffset(params.atla)
  const onlyCritical = params.kritik === '1'
  const onlyOutOfStock = params.stokyok === '1'
  const awaitingAssignment = params.atama === '1'
  // Süzgeç fiyat yetkisi ister (INV-10, `listStock`); çalışanın adresine elle
  // yazılmış `fiyateksik=1` hata sayfası değil süzgeçsiz liste getiriyor.
  const canSeePrices = actorCan(actor, 'price:read')
  const onlyMissingPrice = canSeePrices && params.fiyateksik === '1'
  const canEditPrices = actorCan(actor, 'product:update')
  // Hızlı stok işlemi (T262 Aşama 2): giriş/çıkış yazabilen her rol; sayım
  // pencerede ayrıca `count:approve` ile. Kural yine yazma kapısında.
  const canMoveStock = actorCan(actor, 'movement:create')
  const includeArchived = params.arsiv === '1'
  const search = params.ara?.trim() || undefined
  const category = params.kategori?.trim() || undefined

  const db = appDb()
  const [page, categories] = await Promise.all([
    listStock(
      actor,
      {
        search,
        category,
        onlyCritical,
        onlyOutOfStock,
        awaitingAssignment,
        onlyMissingPrice,
        includeArchived,
        limit: PAGE_SIZE,
        offset,
      },
      { db },
    ),
    listCategories(actor, { db }),
  ])

  // Fiyat sütunları rolden değil CEVAPTAN türetiliyor: `listStock` yetkisi
  // olmayan role alanı hiç koymuyor. Rolü burada ikinci kez yorumlasaydık
  // iki yer ayrı düşebilirdi (tehdit S7).
  const showPrices = page.rows.some((r) => r.purchasePrice !== undefined)

  const filters = {
    ara: search,
    kategori: category,
    kritik: onlyCritical ? '1' : undefined,
    stokyok: onlyOutOfStock ? '1' : undefined,
    atama: awaitingAssignment ? '1' : undefined,
    fiyateksik: onlyMissingPrice ? '1' : undefined,
    arsiv: includeArchived ? '1' : undefined,
  }
  const hasFilter = Object.values(filters).some(Boolean)

  // Export planı EKRANDAKİ FİLTRELERLE hesaplanıyor: kullanıcı "vida"
  // arayıp 12 satır görüyorsa dosya da 12 satır olmalı. Sayım yetkisiz
  // role hiç yapılmıyor.
  const canExport = actorCan(actor, 'export:excel')
  const canCreateProduct = actorCan(actor, 'product:create')
  // `/urunler/aktar` ile aynı kural: Mal Kabul ya da Envanteri Güncelle'den biri.
  const canImport =
    (canCreateProduct && actorCan(actor, 'barcode:create')) || actorCan(actor, 'count:approve')
  const exportParams = {
    search,
    category,
    onlyCritical,
    onlyOutOfStock,
    awaitingAssignment,
    onlyMissingPrice,
    includeArchived,
  }
  const { plan: exportPlan, error: exportError } = canExport
    ? await exportPlanFor(actor, 'STOCK_EXPORT', exportParams)
    : { plan: null, error: null }

  async function queueExport() {
    'use server'
    const owner = await currentActor()
    if (!owner) redirect('/giris')

    const back = exportHref('/stok', filters)
    const join = back.includes('?') ? '&' : '?'

    // YÖNLENDİRMELER `try` DIŞINDA. Next'in `redirect()` fonksiyonu akış
    // kontrolü için fırlatıyor; içeride bırakılırsa başarı yönlendirmesi
    // kendi catch'ine düşer ve kullanıcı, iş gerçekten yapılmışken
    // "beklenmeyen hata" görür — sonra tekrar dener ve rapor iki kez
    // kuyruğa girer.
    let target: string
    try {
      const result = await exportStock(owner, exportParams, { db: appDb() })
      target =
        result.mode === 'queued'
          ? `${back}${join}rapor=kuyrukta&eposta=${encodeURIComponent(result.notifyEmail)}`
          : // Aradan satır silinip eşiğin altına düşmüş: artık anında inebilir.
            exportHref('/api/rapor/stok', filters)
    } catch (err) {
      target = `${back}${join}${errorQuery(err)}`
    }
    redirect(target)
  }

  const message = messageFrom(params)

  return (
    <>
      {message ? (
        <p
          role="alert"
          className="mb-4 flex gap-2 rounded-control border border-kritik bg-kritik-bg p-3 text-sm text-kritik"
        >
          <span aria-hidden>⚠</span>
          <span>{message}</span>
        </p>
      ) : null}

      {params.rapor === 'kuyrukta' ? (
        <p className="mb-4 flex gap-2 rounded-control border border-giris bg-surface p-3 text-sm text-ink-2">
          <span aria-hidden className="text-giris">
            ✓
          </span>
          <span>
            Rapor hazırlanıyor. Hazır olunca{' '}
            <span className="font-medium">{params.eposta}</span> adresine gönderilecek.
          </span>
        </p>
      ) : null}

      {/* Her düğme kendi yetkisinden (C mimarisi, Dilim B): hedef sayfanın
          kontrolüyle aynı yetki. Tek bir rol kapısı, yetkili çalışana açık
          ekranları gizler ya da bir gün kapalı bir ekranı gösterirdi. */}
      {canExport || canImport || canCreateProduct ? (
        <div className="mb-4 flex flex-wrap items-center justify-end gap-3">
          {canExport ? (
            <ExportControl
              href={exportHref('/api/rapor/stok', filters)}
              plan={exportPlan}
              error={exportError}
              queueAction={queueExport}
            />
          ) : null}
          {/* PRD-26: Mal Kabul ve Envanteri Güncelle tek ekranda; tür orada seçiliyor. */}
          {canImport ? (
            <Link
              href="/urunler/aktar"
              className="h-14 rounded-control border border-line-control bg-surface px-5 text-base font-medium leading-[3.5rem] hover:bg-surface-2"
            >
              Dosyadan Aktar
            </Link>
          ) : null}
          {canCreateProduct ? (
            <Link
              href="/urunler/yeni"
              className="h-14 rounded-control bg-accent px-6 text-base font-medium leading-[3.5rem] text-accent-ink hover:brightness-110"
            >
              + Yeni ürün
            </Link>
          ) : null}
        </div>
      ) : null}

      <form method="get" action="/stok" className="mb-4 flex flex-wrap items-end gap-3">
        <label htmlFor="stok-ara" className="block grow basis-64">
          <span className="text-sm font-medium">Ara</span>
          {/* Yazarken arama (T258); JavaScript'siz Enter/Filtrele aynı. */}
          <SearchField defaultValue={search ?? ''} />
        </label>

        <label className="block basis-48">
          <span className="text-sm font-medium">Kategori</span>
          <select
            name="kategori"
            defaultValue={category ?? ''}
            className="mt-1 h-14 w-full rounded-control border border-line-control bg-surface px-3 text-base"
          >
            <option value="">Tümü</option>
            {categories.map((c) => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
          </select>
        </label>

        <label className="flex h-14 items-center gap-2 text-sm">
          <input
            type="checkbox"
            name="kritik"
            value="1"
            defaultChecked={onlyCritical}
            className="size-5"
          />
          Sadece kritik
        </label>

        {/* Stoğu biten ürün kritik sayılmıyor (T244); ayrı süzgeçle bulunuyor. */}
        <label className="flex h-14 items-center gap-2 text-sm">
          <input
            type="checkbox"
            name="stokyok"
            value="1"
            defaultChecked={onlyOutOfStock}
            className="size-5"
          />
          Sadece stok yok
        </label>

        {/* Deposuz işletmede kutu yok: orada atanmamış stok normal stok (T221). */}
        {page.usesDepots ? (
          <label className="flex h-14 items-center gap-2 text-sm">
            <input
              type="checkbox"
              name="atama"
              value="1"
              defaultChecked={awaitingAssignment}
              className="size-5"
            />
            Sadece depoya atama bekleyen
          </label>
        ) : null}

        {/* Alış ya da satış fiyatı tanımsız ürünler (T260); yalnız fiyatı görebilen rolde. */}
        {canSeePrices ? (
          <label className="flex h-14 items-center gap-2 text-sm">
            <input
              type="checkbox"
              name="fiyateksik"
              value="1"
              defaultChecked={onlyMissingPrice}
              className="size-5"
            />
            Fiyatı eksik
          </label>
        ) : null}

        <label className="flex h-14 items-center gap-2 text-sm">
          <input
            type="checkbox"
            name="arsiv"
            value="1"
            defaultChecked={includeArchived}
            className="size-5"
          />
          Arşiv dahil
        </label>

        <button
          type="submit"
          className="h-14 rounded-control bg-accent px-6 text-base font-medium text-accent-ink hover:brightness-110"
        >
          Filtrele
        </button>

        {hasFilter ? (
          <Link href="/stok" className="h-14 leading-[3.5rem] text-sm text-ink-2 underline">
            Temizle
          </Link>
        ) : null}
      </form>

      {/* Ne yapılacağı yetkiye göre (T221, K4): atamayı yalnız yönetici
          yapabiliyor (`count:approve`, transferStock). Çalışana yapamayacağı
          bir işlem söylenmiyor. */}
      {page.rows.some((r) => r.awaitingAssignment) ? (
        <p className="mb-4 rounded-control border border-warn bg-warn-soft p-3 text-sm text-warn-soft-ink">
          {actorCan(actor, 'count:approve')
            ? '“Depoya atama bekliyor” ürünlerde deposu bilinmeyen eski stok var. Ürün sayfasındaki “Atanmamış stoğu depoya ata” bölümünden bir depoya atayabilirsiniz.'
            : '“Depoya atama bekliyor” ürünlerde deposu bilinmeyen eski stok var. Depoya atamayı yönetici yapar; gerekirse yöneticinize başvurun.'}
        </p>
      ) : null}

      <section aria-label="Stok tablosu" className="rounded-card border border-line bg-surface shadow-card">
        {page.rows.length === 0 ? (
          hasFilter ? (
            // FİLTRE BOŞ DÖNDÜ ile HİÇ ÜRÜN YOK farklı durumlar. Elinde 1.248
            // ürün olan kullanıcıya "ilk ürününüzü ekleyin" demek, sistemin
            // boş olduğunu söylemek olurdu. Buradaki çıkış yolu filtreyi
            // temizlemek.
            <EmptyState
              title="Bu filtrelere uyan ürün yok"
              description="Arama terimini kısaltmayı veya kategori süzmesini kaldırmayı deneyin."
              action={{ href: '/stok', label: 'Filtreyi temizle' }}
              {...(actorCan(actor, 'product:create')
                ? { secondary: { href: '/urunler/yeni', label: 'Yeni ürün ekle' } }
                : {})}
            />
          ) : (
            // İLK GÜN SENARYOSU. Elinde 800 kalemlik liste olan kullanıcıya
            // "tek tek ekle" demek, sistemi hiç kurmaması demek.
            <EmptyState
              title="Henüz ürün yok"
              description="İlk gün 800 kalemi tek tek girmeyeceksiniz. Excel dosyanızı yükleyin, önizleyip onaylayın."
              action={{ href: '/urunler/aktar', label: "Excel'den toplu aktar" }}
              secondary={{ href: '/urunler/yeni', label: 'Tek ürün ekle' }}
            />
          )
        ) : (
          <div className="overflow-x-auto">
            {/*
              `min-w-[1000px]`: sarmalayıcıda `overflow-x-auto` zaten vardı ama
              tablonun asgari genişliği olmadığı için tarayıcı kaydırmak
              yerine HÜCRELERİ SARMALIYORDU. Sonuç: "259,66 ₺" iki satıra
              bölünüp ₺ işareti tek başına alt satıra düşüyordu. Sayıların
              tek satırda kalması pazarlık konusu değil; dar ekranda tablo
              yatay kaysın, rakam bölünmesin.
            */}
            <table className="w-full min-w-[880px] text-sm">
              <thead>
                <tr className="bg-surface-2 text-left text-[11.5px] tracking-wide text-ink-3 uppercase">
                  <th className="px-4 py-2.5 font-semibold">Ürün</th>
                  <th className="px-4 py-2.5 font-semibold">Kategori</th>
                  <th className="px-4 py-2.5 font-semibold">Konum</th>
                  <th className="px-4 py-2.5 text-right font-semibold">Stok</th>
                  <th className="px-4 py-2.5 text-right font-semibold">En az</th>
                  {showPrices ? (
                    <>
                      <th className="px-4 py-2.5 text-right font-semibold">Alış</th>
                      <th className="px-4 py-2.5 text-right font-semibold">Satış</th>
                    </>
                  ) : null}
                  <th className="px-4 py-2.5 font-semibold">Durum</th>
                  <th className="px-4 py-2.5 font-semibold">Son hareket</th>
                </tr>
              </thead>
              <tbody>
                {page.rows.map((row) => {
                  // Durum kararı TEK YERDE (components/badge.tsx). Panel,
                  // stok tablosu ve ürün detayı aynı fonksiyonu çağırıyor;
                  // ayrı yazılsalardı tam eşikteki ürün bir ekranda kritik,
                  // diğerinde normal görünürdü.
                  const status = stockStatus(
                    Number(row.qty),
                    Number(row.minStock),
                    Boolean(row.archivedAt),
                  )
                  return (
                    <tr key={row.productId} className="border-t border-line">
                      <td className="px-4 py-2.5">
                        {/* Ada tıklamak ürün kartına gidiyor: oradan hem
                            hareketlere hem düzenlemeye geçilebiliyor.
                            Doğrudan hareket loguna bağlansaydı, ürünü
                            düzenlemek için ayrı bir yol aramak gerekirdi. */}
                        <ProductCell
                          id={row.productId}
                          name={row.name}
                          sku={row.sku}
                          brand={row.brand}
                          imageUrl={row.imageUrl}
                          archived={Boolean(row.archivedAt)}
                        />
                      </td>
                      <td className="px-4 py-2.5 text-ink-2">{row.category ?? '—'}</td>
                      <td className="tabular px-4 py-2.5 whitespace-nowrap text-ink-2">
                        {row.locationCode ?? '—'}
                      </td>
                      <td
                        className={`tabular px-4 py-2.5 text-right font-semibold whitespace-nowrap ${
                          row.critical ? 'text-crit' : ''
                        }`}
                      >
                        {/* Arşivdeki ürüne hareket yazılamaz: düğme yok, düz miktar. */}
                        {canMoveStock && !row.archivedAt ? (
                          <StockQuickCell
                            productId={row.productId}
                            productName={row.name}
                            qty={row.qty}
                            unit={row.unit as Unit}
                            critical={row.critical}
                          />
                        ) : (
                          formatQty(row.qty, row.unit as Unit)
                        )}
                      </td>
                      <td className="tabular px-4 py-2.5 text-right whitespace-nowrap text-ink-2">
                        {formatQty(row.minStock, row.unit as Unit)}
                      </td>
                      {/* Eksik fiyat (T259) "—" ve küçük uyarı simgesi; fiyat
                          ve simge tıklanınca hücre içinde düzenleniyor (T260).
                          Düzenleme yalnız ürünü güncelleyebilen rolde; fiyatı
                          görüp düzenleyemeyen bir rol bugün yok, olursa düz
                          metin görür. */}
                      {showPrices ? (
                        <>
                          <td className="tabular px-4 py-2.5 text-right whitespace-nowrap text-ink-2">
                            {canEditPrices ? (
                              <PriceCell
                                key={`${row.productId}:${row.purchasePrice}`}
                                productId={row.productId}
                                field="PURCHASE"
                                label="Alış fiyatı"
                                display={row.purchasePrice == null ? null : `${formatMoney(row.purchasePrice)} ₺`}
                                inputValue={row.purchasePrice == null ? '' : formatMoneyInput(row.purchasePrice)}
                              />
                            ) : row.purchasePrice == null ? (
                              '—'
                            ) : (
                              `${formatMoney(row.purchasePrice)} ₺`
                            )}
                          </td>
                          <td className="tabular px-4 py-2.5 text-right whitespace-nowrap text-ink-2">
                            {canEditPrices ? (
                              <PriceCell
                                key={`${row.productId}:${row.salePrice}`}
                                productId={row.productId}
                                field="SALE"
                                label="Satış fiyatı"
                                display={row.salePrice == null ? null : `${formatMoney(row.salePrice)} ₺`}
                                inputValue={row.salePrice == null ? '' : formatMoneyInput(row.salePrice)}
                              />
                            ) : row.salePrice == null ? (
                              '—'
                            ) : (
                              `${formatMoney(row.salePrice)} ₺`
                            )}
                          </td>
                        </>
                      ) : null}
                      {/* Rozet renk + ikon + metin taşıyor. Eskiden durum
                          yalnızca stok sayısının kırmızı olmasıyla
                          anlatılıyordu; renk körü kullanıcı için o sinyal
                          hiç yoktu. */}
                      <td className="px-4 py-2.5">
                        <span className="flex flex-wrap gap-1.5">
                          <Badge tone={status.tone}>{status.label}</Badge>
                          {row.awaitingAssignment ? <Badge tone="warn">Depoya atama bekliyor</Badge> : null}
                        </span>
                      </td>
                      <td className="tabular px-4 py-2.5 whitespace-nowrap text-ink-2">
                        {row.lastMovementAt ? formatDateTime(row.lastMovementAt) : '—'}
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        )}

        <Pagination
          basePath="/stok"
          params={filters}
          offset={page.offset}
          limit={page.limit}
          shown={page.rows.length}
          total={page.total}
          hasNext={page.offset + page.rows.length < page.total}
        />
      </section>
    </>
  )
}
