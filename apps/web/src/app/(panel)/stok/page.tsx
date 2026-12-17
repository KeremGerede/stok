import { type Unit, formatQty } from '@stok/shared'
import { actorCan, exportStock, listCategories, listStock } from '@stok/core'
import { appDb } from '@stok/db'
import Link from 'next/link'
import { redirect } from 'next/navigation'
import { Badge, stockStatus } from '@/components/badge'
import { Alert, Notice } from '@/components/field'
import { HarfHarf } from '@/components/harf-harf'
import { EmptyState } from '@/components/empty-state'
import { ProductCell } from '@/components/product-cell'
import { ExportControl } from '@/components/export-control'
import { Pagination } from '@/components/pagination'
import { formatDateTime, formatMoney, formatMoneyInput } from '@/lib/format'
import { type FormParams, errorQuery, messageFrom } from '@/server/form'
import { exportHref, exportPlanFor } from '@/server/export'
import { HIDDEN_SECTIONS } from '@/lib/release'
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

/**
 * Bant üstündeki süzgeç hapı. 48 px: eldivenle basılabilir (PLAN.md Bölüm 11).
 * Odak halkası hapın kendisinde: seçili hap karamel, bantın karamel odak
 * rengi (`.bant :focus-visible`) onun üstünde kutucukta görünmezdi.
 */
const HAP_TABAN =
  'inline-flex h-12 cursor-pointer items-center gap-2 rounded-full bg-white/10 px-4 text-sm font-medium text-band-ink transition-colors hover:bg-white/15 has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-band-ink'
/**
 * Seçilince boyanan hap. `has-[:checked]` yalnız onay kutulu haplarda: seçili
 * `<option>` da `:checked` sayılıyor, Kategori hapına verilseydi o hap her an
 * "seçili" görünürdü.
 */
const HAP = `${HAP_TABAN} has-[:checked]:bg-band-accent has-[:checked]:text-band`
const HAP_KUTU = 'size-4 accent-band'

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
  // Eski kural aynen: yetki VE ekranda satır varsa. Boş sonucu indirmek anlamsız.
  const showExport = canExport && page.rows.length > 0

  return (
    <div className="space-y-4">
      {/*
        v2 BANDI: başlık, arama ve süzgeçler tek koyu yüzeyde. Ekranın işi
        "ürünü bul"; en karşıt yer de bant, göz önce oraya gidiyor. Süzgeçler
        bantın altında ayrı bir şerit olsaydı arama ile onu daraltan kutular
        iki ayrı yerde dururdu.

        Excel düğmesi "Dosyadan Aktar"ın yanında (S5, kullanıcı kararı
        2026-12-16): içeri ve dışarı aktarım tek eylem satırında. Tek yerde;
        tablo başlığında ikinci bir düğme yok. `ExportControl` bant zemininde
        `tone="band"` ile çiziliyor, açık zemin metni koyu bantta okunmazdı.
      */}
      <section
        className="bant kademe relative overflow-hidden rounded-card bg-band p-5 text-band-ink shadow-[0_18px_40px_-16px_rgb(43_29_20/0.55)] sm:p-6"
        style={{ '--i': 0 } as React.CSSProperties}
      >
        <span
          aria-hidden
          className="pointer-events-none absolute -top-16 -right-10 size-56 rounded-full bg-[radial-gradient(circle,rgb(226_176_122/0.28),transparent_70%)]"
        />
        <div className="relative flex flex-wrap items-start justify-between gap-3">
          <div>
            <p className="text-[13px] text-band-ink-2">Envanter</p>
            <h1 className="mt-1 font-display text-2xl font-semibold tracking-tight sm:text-3xl">
              <HarfHarf text="Stok listesi" />
            </h1>
            <p className="tabular mt-1 text-sm text-band-ink-2">
              {page.total.toLocaleString('tr-TR')} ürün{hasFilter ? ' · süzgeç açık' : ''}
            </p>
          </div>
          {/* Her düğme kendi yetkisinden (C mimarisi, Dilim B): hedef sayfanın
              kontrolüyle aynı yetki. Tek bir rol kapısı, yetkili çalışana açık
              ekranları gizler ya da bir gün kapalı bir ekranı gösterirdi. */}
          {canImport || canCreateProduct || showExport ? (
            <div className="flex flex-wrap gap-2">
              {/* Sıra soldan sağa: Excel'e aktar, Dosyadan Aktar, + Yeni ürün
                  (S5, kullanıcı kararı 2026-12-16). Birincil eylem en sağda. */}
              {showExport ? (
                <ExportControl
                  href={exportHref('/api/rapor/stok', filters)}
                  plan={exportPlan}
                  error={exportError}
                  queueAction={queueExport}
                  tone="band"
                  title="Excel dosyası ekrandaki süzgeçlerle aynı satırları içerir."
                />
              ) : null}
              {/* PRD-26: Mal Kabul ve Envanteri Güncelle tek ekranda; tür orada seçiliyor. */}
              {canImport ? (
                <Link
                  href="/urunler/aktar"
                  className="inline-flex h-12 items-center rounded-full bg-white/10 px-5 text-sm font-semibold text-band-ink transition-colors hover:bg-white/15"
                >
                  Dosyadan Aktar
                </Link>
              ) : null}
              {canCreateProduct ? (
                <Link
                  href="/urunler/yeni"
                  className="inline-flex h-12 items-center rounded-full bg-band-accent px-5 text-sm font-semibold text-band transition-[filter,transform] hover:brightness-110 active:scale-[.97]"
                >
                  + Yeni ürün
                </Link>
              ) : null}
            </div>
          ) : null}
        </div>

        <form method="get" action="/stok" className="relative mt-5 space-y-3">
          <label htmlFor="stok-ara" className="block">
            <span className="text-sm font-medium text-band-ink-2">Ara</span>
            <span className="relative mt-1.5 block">
              <svg
                aria-hidden
                width="20"
                height="20"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
                className="pointer-events-none absolute top-1/2 left-4 -translate-y-1/2 text-ink-3"
              >
                <circle cx="11" cy="11" r="7" />
                <path d="m20 20-3.5-3.5" />
              </svg>
              {/* Yazarken arama (T258); JavaScript'siz Enter/Filtrele aynı. */}
              <SearchField
                defaultValue={search ?? ''}
                className="h-14 w-full rounded-control border-2 border-band-accent/70 bg-surface pr-4 pl-12 text-base text-ink placeholder:text-ink-3"
              />
            </span>
          </label>

          {/* Süzgeçler hap biçiminde ama GERÇEK onay kutusu: JavaScript'siz GET
              formu ve `getByLabel` aynen çalışıyor. Seçili hap `has-[:checked]`
              ile boyanıyor; durum için betik yok. */}
          <div className="flex flex-wrap items-center gap-2">
            <label className={`${HAP_TABAN} pr-2`}>
              <span className="text-band-ink-2">Kategori</span>
              <select
                name="kategori"
                defaultValue={category ?? ''}
                className="h-9 w-auto max-w-56 rounded-full border-0 bg-surface px-3 text-sm text-ink"
              >
                <option value="">Tümü</option>
                {categories.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
            </label>

            <label className={HAP}>
              <input type="checkbox" name="kritik" value="1" defaultChecked={onlyCritical} className={HAP_KUTU} />
              Sadece kritik
            </label>

            {/* Stoğu biten ürün kritik sayılmıyor (T244); ayrı süzgeçle bulunuyor. */}
            <label className={HAP}>
              <input type="checkbox" name="stokyok" value="1" defaultChecked={onlyOutOfStock} className={HAP_KUTU} />
              Sadece stok yok
            </label>

            {/* Deposuz işletmede kutu yok: orada atanmamış stok normal stok (T221). */}
            {page.usesDepots ? (
              <label className={HAP}>
                <input
                  type="checkbox"
                  name="atama"
                  value="1"
                  defaultChecked={awaitingAssignment}
                  className={HAP_KUTU}
                />
                Sadece depoya atama bekleyen
              </label>
            ) : null}

            {/* Alış ya da satış fiyatı tanımsız ürünler (T260); yalnız fiyatı görebilen rolde. */}
            {canSeePrices ? (
              <label className={HAP}>
                <input
                  type="checkbox"
                  name="fiyateksik"
                  value="1"
                  defaultChecked={onlyMissingPrice}
                  className={HAP_KUTU}
                />
                Fiyatı eksik
              </label>
            ) : null}

            <label className={HAP}>
              <input type="checkbox" name="arsiv" value="1" defaultChecked={includeArchived} className={HAP_KUTU} />
              Arşiv dahil
            </label>

            <span className="ml-auto flex items-center gap-3">
              {hasFilter ? (
                <Link href="/stok" className="text-sm text-band-ink-2 underline hover:text-band-ink">
                  Temizle
                </Link>
              ) : null}
              <button
                type="submit"
                className="h-12 rounded-full bg-band-accent px-6 text-sm font-semibold text-band transition-[filter,transform] hover:brightness-110 active:scale-[.97]"
              >
                Filtrele
              </button>
            </span>
          </div>
        </form>
      </section>

      {message ? <Alert>{message}</Alert> : null}

      {params.rapor === 'kuyrukta' ? (
        <Notice>
          Rapor hazırlanıyor. Hazır olunca <span className="font-medium">{params.eposta}</span>{' '}
          adresine gönderilecek.
        </Notice>
      ) : null}

      {/* Ne yapılacağı yetkiye göre (T221, K4): atamayı yalnız yönetici
          yapabiliyor (`count:approve`, transferStock). Çalışana yapamayacağı
          bir işlem söylenmiyor. */}
      {page.rows.some((r) => r.awaitingAssignment) ? (
        <p className="rounded-control border border-warn bg-warn-soft p-3 text-sm text-warn-soft-ink">
          {actorCan(actor, 'count:approve')
            ? '“Depoya atama bekliyor” ürünlerde deposu bilinmeyen eski stok var. Ürün sayfasındaki “Atanmamış stoğu depoya ata” bölümünden bir depoya atayabilirsiniz.'
            : '“Depoya atama bekliyor” ürünlerde deposu bilinmeyen eski stok var. Depoya atamayı yönetici yapar; gerekirse yöneticinize başvurun.'}
        </p>
      ) : null}

      <section
        aria-label="Stok tablosu"
        className="cam-yogun kademe overflow-hidden"
        style={{ '--i': 1 } as React.CSSProperties}
      >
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
          // `relative`: satırlardaki `sr-only` durum alanı (`stock-quick.tsx`)
          // `position: absolute`. Konumlu bir atası olmayınca kutusu sayfanın
          // kendisi oluyor, `overflow-x-auto` kırpmasından kaçıp BÜTÜN sayfayı
          // genişletiyordu (T300: 1280 px'te 600 px yana kayma). Böylece
          // tablo yalnız kendi kutusunda kayıyor.
          <div className="relative overflow-x-auto">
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
                <tr className="bg-surface-2/70 text-left text-[11.5px] tracking-wide text-ink-3 uppercase">
                  <th className="px-4 py-2.5 font-semibold">Ürün</th>
                  <th className="px-4 py-2.5 font-semibold">Kategori</th>
                  {/* Raf/Konum ilk yayında gizli (PRD-33); veri `locationCode` olarak duruyor. */}
                  {HIDDEN_SECTIONS.locations ? null : <th className="px-4 py-2.5 font-semibold">Konum</th>}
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
                {page.rows.map((row, sira) => {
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
                    // Satırlar sırayla iniyor (H8'in hafif hâli: bulanıklık
                    // yok, bkz. globals.css `.satir-giris`). Sıra 12'de kesiliyor: ekranın altındaki
                    // satır görünmeden yarım saniye beklemesin. Anahtar ürün
                    // kimliği olduğu için yazarken aramada yerinde kalan satır
                    // yeniden oynamıyor, yalnız yeni gelen satır iniyor.
                    <tr
                      key={row.productId}
                      data-kritik={row.critical ? '' : undefined}
                      className="satir-giris border-t border-line transition-colors hover:bg-surface-2/60 data-kritik:shadow-[inset_3px_0_0_var(--color-crit)]"
                      style={{ '--i': Math.min(sira, 12) } as React.CSSProperties}
                    >
                      <td className="px-4 py-2.5">
                        {/* Ada tıklamak ürün kartına gidiyor: oradan hem
                            hareketlere hem düzenlemeye geçilebiliyor.
                            Doğrudan hareket loguna bağlansaydı, ürünü
                            düzenlemek için ayrı bir yol aramak gerekirdi. */}
                        {/* Üst sınır ve kelime içi kırma (S5, B2): tablo otomatik
                            düzende; boşluksuz 200 karakterlik bir ad (Excel'den
                            gelebilir) sütunu metnin tam genişliğine açıp diğer
                            sütunları kutunun dışına itiyordu. Ad kırılıyor,
                            kesilmiyor: bilgi kaybolmuyor. Sınır `td`'de değil iç
                            öğede, çünkü tablo hücresinde `max-width` güvenilir
                            uygulanmıyor.
                            `min-w`: `anywhere` hücrenin asgari genişliğini TEK
                            harfe indiriyor. Tablo `min-w`'ye sıkışınca (≤1024 px)
                            otomatik düzen Ürün sütununu oraya kadar daraltıyor,
                            "Beyaz Ataç" harf harf alt satıra düşüyordu (S5). Taban
                            ve diğer sütunlar 1280 px kutusuna (1038) sığacak
                            kadar; daha dar ekranda tablo kendi kutusunda kayıyor. */}
                        <div className="min-w-[11rem] max-w-[22rem] [overflow-wrap:anywhere]">
                          <ProductCell
                            id={row.productId}
                            name={row.name}
                            sku={row.sku}
                            brand={row.brand}
                            imageUrl={row.imageUrl}
                            archived={Boolean(row.archivedAt)}
                          />
                        </div>
                      </td>
                      <td className="px-4 py-2.5 text-ink-2">
                        <span className="block min-w-[5rem] max-w-[14rem] [overflow-wrap:anywhere]">{row.category ?? '—'}</span>
                      </td>
                      {HIDDEN_SECTIONS.locations ? null : (
                        <td className="tabular px-4 py-2.5 whitespace-nowrap text-ink-2">
                          {row.locationCode ?? '—'}
                        </td>
                      )}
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
    </div>
  )
}
