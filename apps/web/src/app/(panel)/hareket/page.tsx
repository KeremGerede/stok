import { randomUUID } from 'node:crypto'
import {
  type MovementReason,
  PRICE_OVERRIDE_REASON_VALUES,
  type Unit,
  formatQty,
  priceOverrideReasonLabel,
  reasonLabel,
  selectableReasons,
} from '@stok/shared'
import {
  actorCan,
  createMovement,
  getProductDepotStock,
  listDepots,
  lookupMovementCode,
  lookupProduct,
} from '@stok/core'
import { appDb } from '@stok/db'
import Link from 'next/link'
import { redirect } from 'next/navigation'
import { Alert, SubmitButton } from '@/components/field'
import { LeaveWarningWhileSubmitting } from '@/components/leave-warning'
import { formatMoney } from '@/lib/format'
import { HarfHarf } from '@/components/harf-harf'
import { initials } from '@/components/product-cell'
import { SaveFeedback } from '@/components/save-feedback'
import { phoneScannerEnabled } from '@/server/config'
import {
  type FormParams,
  errorQuery,
  messageFrom,
  numberOr,
  optionalNumber,
  optionalText,
  preserveFields,
  text,
} from '@/server/form'
import { currentActor } from '@/server/session'
import { readSoundEnabled } from '@/server/theme'
import { UnassignedOption } from './unassigned-option'
import { PhoneScanPanel } from './phone-scan-panel'

/**
 * ============================================================================
 * T52 — ELLE HAREKET GİRİŞİ
 *
 * PLAN.md Bölüm 11'deki mobil akışın web karşılığı, aynı üç adım:
 *
 *   okut ──▶ ürün + mevcut stok görünür ──▶ miktar + yön ──▶ "35 → 55"
 *
 * ÜRÜN ADI VE MEVCUT STOK ONAYDAN ÖNCE GÖRÜNÜYOR (D9). Görünmeseydi
 * kullanıcı doğru ürüne yazdığını doğrulayamazdı — ve yanlış ürüne yazılan
 * bir hareket, sayım gününe kadar fark edilmez.
 *
 * BARKOD ADIMI `GET`, YAZMA ADIMI `POST`. Barkod çözümleme salt okunur, o
 * yüzden adres çubuğunda taşınabiliyor: sayfa yenilenebilir, geri tuşu
 * çalışır, tarayıcı önceden çekse bile zarar yok.
 *
 * BURADA "JAVASCRIPT DE GEREKMİYOR" YAZIYORDU — DOĞRU DEĞİLDİ (ölçüldü
 * 2026-09-03, T110). Sayfa akışla (streaming) geliyor ve akan içeriği
 * yerine koyan şey SATIR İÇİ SCRIPT'LER. JavaScript kapalıyken ekranda
 * "Sayfa yükleniyor" iskeleti kalıyor ve "Kaydet" düğmesi hiç oluşmuyor,
 * yani form kullanılamıyor. Barkod adımının GET olması hâlâ değerli
 * (adres taşınabilir, geri tuşu çalışır) ama JS'siz çalışma iddiası
 * kaldırıldı.
 *
 * BARKOD OKUYUCU = KLAVYE. Alan `autoFocus` ve okuyucu satır sonu
 * gönderdiğinde form kendiliğinden gönderiliyor. Kaydettikten sonra
 * kullanıcı yine barkod alanında oluyor: arka arkaya okutma akışı bozulmuyor.
 *
 * IDEMPOTENCY ANAHTARI OKUTMA ANINDA ÜRETİLİYOR (D-1.3), gönderim anında
 * değil. Barkod çözümlendiğinde üretilip gizli alanda taşınıyor; kullanıcı
 * "Kaydet"e iki kez basarsa aynı anahtar gider ve ikinci istek sessizce
 * yutulur. Gönderim anında üretilseydi çift kayıt oluşurdu.
 *
 * BARKODSUZ ÜRÜN (T220, PRD-19): alan barkoda ve TAM stok koduna bakıyor;
 * ürün sayfasındaki "Hareket gir" `?urunId=` ile açıyor. Değer bir ürünün
 * barkodu, başka bir ürünün stok kodu ise hiçbiri seçilmiyor, kullanıcı
 * seçiyor (`lookupMovementCode`).
 *
 * DEPO (T220, PRD-17): işletmede depo varsa depo soruluyor; tek depo önceden
 * seçili, birden çok depoda kullanıcı seçiyor (sunucu tahmin etmiyor,
 * DAT-23). Üründe deposu bilinmeyen eski stok varsa "Atanmamış Stok"
 * seçeneği yalnız çıkış için çıkıyor (A1); gerçek bir depo değil.
 * ============================================================================
 */

interface HareketParams extends FormParams {
  barkod?: string
  /** Barkodsuz ürün: ürün sayfasından ya da stok koduyla (T220, PRD-19). */
  urunId?: string
  /** Seçilen depo kimliği ya da `atanmamis` (A1). */
  depo?: string
  /** `barkod`: çakışma ekranında barkodlu ürün seçildi; değer yalnız barkod. */
  kaynak?: string
  /** Hata sonrası geri doldurulan alanlar — kullanıcı baştan yazmasın. */
  fiyat?: string
  sebep?: string
  sapma?: string
  fiyatTarihi?: string
  tahmini?: string
  miktar?: string
  not?: string
  /** Kayıt sonrası onay şeridi. */
  urun?: string
  onceki?: string
  yeni?: string
  birim?: string
}

export default async function MovementEntryPage({
  searchParams,
}: {
  searchParams: Promise<HareketParams>
}) {
  const actor = await currentActor()
  if (!actor) redirect('/giris')

  const params = await searchParams
  const message = messageFrom(params)
  const soundEnabled = await readSoundEnabled()
  const barcode = params.barkod?.trim()
  const productIdParam = params.urunId?.trim()

  const db = appDb()
  // Barkod ile başka bir ürünün stok kodu çakışırsa hiçbiri seçilmiyor;
  // kullanıcı aşağıdaki iki seçenekten birini açıyor (`lookupMovementCode`).
  const byCode = !productIdParam && barcode
    ? await lookupMovementCode(actor, barcode, { db, barcodeOnly: params.kaynak === 'barkod' })
    : null
  const ambiguous = byCode?.kind === 'ambiguous' ? byCode : null
  const found = productIdParam
    ? await lookupProduct(actor, { productId: productIdParam }, { db }).catch(() => null)
    : byCode?.kind === 'found'
      ? byCode.product
      : null

  // Depo yoksa ikisi de boş kalıyor ve form bugünkü gibi depo sormuyor.
  const depotList = found ? await listDepots(actor, { db }) : []
  const productDepots = found && depotList.length > 0 ? await getProductDepotStock(actor, found.productId, { db }) : null
  const depotQty = new Map(productDepots?.depots.map((d) => [d.depotId, d.qty]) ?? [])
  const unassignedQty = productDepots?.unassigned ?? 0
  // Hata dönüşünde seçim korunuyor; yoksa tek depo önceden seçili.
  const selectedDepot = params.depo ?? (depotList.length === 1 ? depotList[0]!.id : undefined)

  // Anahtar HER ÇÖZÜMLEMEDE yeniden üretiliyor, yani her okutma kendi
  // anahtarını alıyor. Aynı sayfayı yenilemek yeni anahtar üretir ve bu
  // doğru: kullanıcı gerçekten ikinci bir hareket girmek istiyor olabilir.
  const idempotencyKey = randomUUID()

  async function save(form: FormData) {
    'use server'
    const owner = await currentActor()
    if (!owner) redirect('/giris')

    const scanned = optionalText(form, 'barkod')
    const productId = optionalText(form, 'urunId')
    const depot = optionalText(form, 'depo')
    const reason = text(form, 'sebep')
    const unitPrice = optionalNumber(form, 'fiyat')
    const overrideReason = optionalText(form, 'sapma')
    let target: string
    try {
      const result = await createMovement(
        owner,
        {
          idempotencyKey: text(form, 'anahtar'),
          // Barkodla bulunan ürün barkoduyla gidiyor (koli çarpanı barkodda);
          // barkodsuz seçilen ürün kimliğiyle. Kapı ikisinden tam birini istiyor.
          ...(scanned ? { barcode: scanned } : { productId }),
          // Depo kararı sunucuda (DAT-23): boşsa depo yok ya da tek depo;
          // "atanmamis" yalnız çıkışta geçerli (A1, UNASSIGNED_OUT_ONLY).
          ...(depot === 'atanmamis' ? { fromUnassigned: true } : depot ? { depotId: depot } : {}),
          qty: numberOr(form, 'miktar', 0),
          reason,
          ...(optionalText(form, 'not') ? { note: optionalText(form, 'not') } : {}),
          ...(unitPrice === undefined ? {} : { unitPrice }),
          // Ekranda GÖRÜLEN liste fiyatı da gidiyor. Sunucu bunu
          // karşılaştırmada kullanmıyor — kendi okuduğunu kullanıyor —
          // ama ayrı sütuna yazıyor: fiyat aradan değiştiyse fiş ile
          // sistemin ayrıştığı ancak iki sayı yan yana durunca görülür.
          ...(optionalNumber(form, 'liste') === undefined
            ? {}
            : { clientListPrice: optionalNumber(form, 'liste') }),
          ...(overrideReason ? { priceOverrideReason: overrideReason } : {}),
          ...(optionalText(form, 'fiyatTarihi')
            ? { priceDate: optionalText(form, 'fiyatTarihi') }
            : {}),
          priceEstimated: form.get('tahmini') === 'on',
          // Cihaz saati yok: web tarayıcısı "cihaz" değil ve sunucu saati
          // zaten doğru. Mobil bu alanı gerçek cihaz saatiyle dolduracak.
          clientCreatedAt: new Date().toISOString(),
        },
        { db: appDb() },
      )

      const previous = result.newQty - result.delta
      target =
        `/hareket?urun=${encodeURIComponent(result.productName)}` +
        `&onceki=${previous}&yeni=${result.newQty}`
    } catch (err) {
      /**
       * HATA DÖNÜŞÜNDE FORMUN TAMAMI KORUNUYOR.
       *
       * MİKTAR EN KRİTİĞİ ve tarayıcı testinde yakalandı: kullanıcı 5
       * yazıp "fiyat zorunlu" hatası alıyor, fiyatı dolduruyor, ama
       * miktar sessizce varsayılana (1) dönmüş oluyordu — ve ikinci
       * gönderim BAŞARILI olduğu için hiçbir uyarı çıkmıyordu. Yani
       * hata mesajı, sessiz bir YANLIŞ KAYIT üretiyordu. Depoda bunun
       * farkı sayım gününe kadar görünmez.
       */
      const keep = preserveFields(
        form,
        // Formdaki KULLANICI GİRDİSİ olan her alan. Listeden bir ad
        // düşerse o alan sessizce sıfırlanır — bkz. `preserveFields`.
        ['miktar', 'sebep', 'not', 'fiyat', 'sapma', 'fiyatTarihi', 'depo'],
        {
          // Form barkodla çözülmüş ürünü taşıyorsa dönüşte de yalnız barkod:
          // çakışmalı değerde seçim ekranına geri düşüp girdiyi kaybettirmesin.
          ...(scanned ? { barkod: scanned, kaynak: 'barkod' } : { urunId: productId }),
          // Onay kutusu işaretsizken FormData'da hiç bulunmuyor; taşınacak
          // değer de "on" değil, sayfanın beklediği "1".
          tahmini: form.get('tahmini') === 'on' ? '1' : undefined,
        },
      )
      target = `/hareket?${keep.toString()}&${errorQuery(err)}`
    }
    redirect(target)
  }

  return (
    <div className="mx-auto max-w-3xl space-y-4">
      {/*
        ── v2 KOYU BANT (design/v2/TASARIM.md) ─────────────────────────
        Barkod alanı BANDIN İÇİNDE: bu ekranın tek işi okutmak ve sayfanın
        ilk okunan, en karşıt yeri de bant. Alan bantın altında düz bir
        kutu olsaydı göz önce koyu banda, sonra aşağıdaki küçük alana
        gidip gelirdi.

        Odak halkası bant içinde karamel (`.bant` → globals.css): genel
        odak rengi koyu kahve ve koyu zeminde görünmüyor; barkod okuyucuyla
        çalışan kişi hangi alana yazdığını göremezdi.
      */}
      <section className="bant kademe relative overflow-hidden rounded-card bg-band p-5 text-band-ink shadow-[0_18px_40px_-16px_rgb(43_29_20/0.55)] sm:p-6" style={{ '--i': 0 } as React.CSSProperties}>
        <span
          aria-hidden
          className="pointer-events-none absolute -top-16 -right-10 size-56 rounded-full bg-[radial-gradient(circle,rgb(226_176_122/0.28),transparent_70%)]"
        />
        <div className="relative flex flex-wrap items-start justify-between gap-3">
          <div>
            <p className="text-[13px] text-band-ink-2">Giriş / Çıkış</p>
            <h1 className="mt-1 font-display text-2xl font-semibold tracking-tight sm:text-3xl">
              <HarfHarf text="Stok hareketi" />
            </h1>
          </div>
          <Link
            href="/hareketler"
            className="inline-flex h-10 items-center gap-1.5 rounded-full bg-white/10 px-4 text-sm font-semibold text-band-ink transition-colors hover:bg-white/15"
          >
            Geçmiş hareketler <span aria-hidden>→</span>
          </Link>
        </div>

        {/* 1. ADIM — BARKOD. Salt okunur, GET. */}
        <form method="get" action="/hareket" className="relative mt-5">
          <label className="block">
            <span className="text-sm font-medium text-band-ink-2">Barkod veya stok kodu</span>
            <span className="relative mt-1.5 block">
              <svg
                aria-hidden
                width="22"
                height="22"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.8"
                strokeLinecap="round"
                className="pointer-events-none absolute top-1/2 left-4 -translate-y-1/2 text-ink-3"
              >
                <path d="M3 5v14M7 5v14M11 5v14M14 5v14M18 5v14M21 5v14" />
              </svg>
              <input
                // `key` HER DURUM DEĞİŞİMİNDE farklı: React alanı yeniden
                // kuruyor ve `autoFocus` tekrar çalışıyor.
                //
                // Gerekli çünkü sunucu eylemi yönlendirmesi App Router'da
                // YUMUŞAK gezinme — sayfa yeniden yüklenmiyor, `autoFocus`
                // yalnızca ilk montajda ateşleniyor. Bu olmadan kayıttan sonra
                // odak hiçbir yerde kalıyor ve kullanıcı her okutmadan önce
                // alana tıklamak zorunda. Depoda eldivenli elle bu, akışı
                // bitiren bir sürtünme. (Tarayıcı testinde yakalandı.)
                key={params.yeni ?? params.barkod ?? params.urunId ?? params.hata ?? 'bos'}
                name="barkod"
                type="text"
                required
                autoFocus={!found}
                defaultValue=""
                placeholder="Okutun veya elle yazın"
                className="tabular h-16 w-full rounded-control border-2 border-band-accent/70 bg-surface pr-4 pl-13 text-xl text-ink shadow-[inset_0_2px_6px_rgb(43_29_20/0.12)] placeholder:text-ink-3"
              />
            </span>
          </label>
        </form>
      </section>

      {/* ONAY ŞERİDİ — "35 → 55". Sadece yeni sayıyı göstermek yetmez:
          kullanıcı doğru miktarın işlendiğini ancak farktan anlar. */}
      {/*
        KAYIT ONAYI — T79.

        `role="status"`: ekran okuyucu için bu bir durum bildirimi, süs değil.
        Sayfanın EN BAŞINDA duruyor ki kayıttan sonraki gezinmede ilk okunan
        şey olsun.

        GÖRSEL PARÇALAR `aria-hidden`, ALTINDA TEK BİR CÜMLE VAR. Eskiden ok
        işareti gizli, sayılar açıktaydı; ekran okuyucu "446 496" diye
        ilişkisiz iki sayı okuyordu ve hangisinin yeni stok olduğu
        anlaşılmıyordu. Şimdi "... kaydedildi. Stok 446'dan 496'ya değişti."
        diye tam bir cümle duyuluyor.

        ODAK BURAYA ALINMIYOR. Alınsaydı barkod alanından çalınırdı ve arka
        arkaya okutma akışı bozulurdu (Kural 05). Sesli geri bildirim T81'in
        işi; bu şerit gözle ve ekran okuyucuyla okunan kanal.
      */}
      {/* Sesli + titreşimli geri bildirim (T81). Şeridin yanında, çünkü aynı
          olayı iki farklı kanaldan anlatıyorlar: göz ve kulak. */}
      {params.yeni !== undefined && params.urun ? (
        <SaveFeedback tone="ok" enabled={soundEnabled} signature={params.yeni} />
      ) : null}
      {message ? (
        <SaveFeedback tone="error" enabled={soundEnabled} signature={message} />
      ) : null}

      {params.yeni !== undefined && params.urun ? (
        // v2: cam kart, solda büyüyerek yerine oturan onay dairesi
        // (`.onay-isaret`), sağda büyük "önce → sonra". `key` yeni değer:
        // arka arkaya iki kayıtta şerit yeniden takılıp animasyon tekrar
        // oynuyor; aynı kalsaydı ikinci kayıt görsel olarak fark edilmezdi.
        <p
          key={`${params.urun}-${params.yeni}`}
          role="status"
          className="cam-yogun onay-giris flex flex-wrap items-center gap-4 border-ok/40 p-4 text-ink sm:p-5"
        >
          <span aria-hidden className="flex w-full flex-wrap items-center gap-4">
            <span className="onay-isaret grid size-11 shrink-0 place-items-center rounded-full bg-ok text-xl text-surface">
              ✓
            </span>
            <span className="min-w-0 flex-1">
              <span className="block text-[13px] font-medium text-ok">Kaydedildi</span>
              <span className="block truncate font-display text-lg font-semibold">{params.urun}</span>
            </span>
            <span className="tabular flex items-baseline gap-2 font-display">
              <span className="text-lg text-ink-3">{params.onceki}</span>
              <span className="text-ink-3">→</span>
              <span className="text-[30px] leading-none font-semibold text-ok">{params.yeni}</span>
              {params.birim ? <span className="text-sm text-ink-3">{params.birim}</span> : null}
            </span>
          </span>
          <span className="sr-only">
            {params.urun} kaydedildi. Stok {params.onceki} birimden {params.yeni}
            {params.birim ? ` ${params.birim}` : ''} birime değişti.
          </span>
        </p>
      ) : null}

      {message ? <Alert>{message}</Alert> : null}

      {/* WS-SCAN: telefonla okutulan barkod bu sayfayı yukarıdaki formun
          gönderdiği adresle (`?barkod=`) açıyor; gerisi aynı akış. */}
      {phoneScannerEnabled() ? <PhoneScanPanel /> : null}

      {/* 2. ADIM — ÜRÜN GÖRÜNÜR, MİKTAR VE YÖN SEÇİLİR. */}
      {productIdParam && !found ? <Alert>Ürün bulunamadı.</Alert> : null}

      {ambiguous ? (
        <div role="alert" className="kademe rounded-card border border-warn bg-warn-soft p-4 text-warn-soft-ink" style={{ '--i': 1 } as React.CSSProperties}>
          <p className="font-medium">
            ⚠ <span className="tabular">{barcode}</span> iki farklı ürünü gösteriyor. Hangisi?
          </p>
          <ul className="mt-2 space-y-2 text-sm">
            <li>
              <a href={`/hareket?barkod=${encodeURIComponent(barcode!)}&kaynak=barkod`} className="underline">
                {ambiguous.byBarcode.productName}
              </a>{' '}
              — barkodu bu ({ambiguous.byBarcode.sku})
            </li>
            <li>
              <a href={`/hareket?urunId=${ambiguous.bySku.productId}`} className="underline">
                {ambiguous.bySku.productName}
              </a>{' '}
              — stok kodu bu
            </li>
          </ul>
        </div>
      ) : null}

      {barcode && !productIdParam && !found && !ambiguous ? (
        <div className="kademe rounded-card border border-crit bg-crit-soft p-4" style={{ '--i': 1 } as React.CSSProperties}>
          <p className="flex gap-2 text-kritik">
            <span aria-hidden>⚠</span>
            <span>
              <span className="tabular font-medium">{barcode}</span> barkodu ya da stok kodu tanımlı değil.
            </span>
          </p>
          {actorCan(actor, 'product:create') ? (
            <Link href="/urunler/yeni" className="mt-2 inline-block text-sm underline">
              Bu barkodla yeni ürün ekleyin
            </Link>
          ) : (
            <p className="mt-2 text-sm text-ink-2">Yöneticinizden ürünü tanımlamasını isteyin.</p>
          )}
        </div>
      ) : null}

      {found ? (
        // Form bir cam kart; içindeki bölümler sırayla iniyor (H8). Sıra
        // okuma sırası: ürün → miktar → işlem → depo → fiyat → not.
        <form action={save} className="cam-yogun kademe space-y-6 p-5 sm:p-6" style={{ '--i': 1 } as React.CSSProperties}>
          {found.barcode === null ? (
            <input type="hidden" name="urunId" value={found.productId} />
          ) : (
            <input type="hidden" name="barkod" value={found.barcode} />
          )}
          <input type="hidden" name="anahtar" value={idempotencyKey} />
          {/* Yenilenen sayfa yeni anahtar getirir: kayıt sürerken ayrılma uyarısı (T263). */}
          <LeaveWarningWhileSubmitting />

          <div className="kademe" style={{ '--i': 2 } as React.CSSProperties}>
            <div className="flex items-start gap-4">
              {/* Baş harf jetonu: stok listesindeki satırla aynı yüz; kullanıcı
                  ürünü iki ekranda aynı işaretle tanıyor. */}
              <span
                aria-hidden
                className="grid size-13 shrink-0 place-items-center rounded-chip bg-accent-soft font-display text-lg font-semibold text-accent-soft-ink"
              >
                {initials(found.productName)}
              </span>
              <div className="min-w-0 flex-1">
                <p className="font-display text-2xl font-semibold tracking-tight">{found.productName}</p>
                <p className="tabular font-mono text-sm text-ink-3">{found.sku}</p>
              </div>
            </div>
            <p className="mt-4 inline-flex flex-wrap items-baseline gap-x-2 rounded-full bg-surface-2 px-4 py-2 text-ink-2">
              Mevcut stok:{' '}
              <span className="tabular font-display text-xl font-semibold text-ink">
                {formatQty(found.qty, found.unit as Unit)}
              </span>
            </p>
            {found.qtyMultiplier !== 1 ? (
              // Koli barkodu okutulduğunda girilen miktar çarpanla
              // çarpılacak. Söylenmezse kullanıcı 5 yazıp 60 girmiş olur
              // ve farkı ancak sayımda görür (D7).
              <p className="mt-2 rounded-control bg-surface-2 px-3 py-2 text-sm">
                Koli barkodu: girdiğiniz miktar{' '}
                <span className="tabular font-semibold">×{found.qtyMultiplier}</span> ile çarpılacak.
              </p>
            ) : null}
            {found.archivedAt ? (
              <p className="mt-2 flex gap-2 text-sm text-kritik">
                <span aria-hidden>⚠</span>
                <span>Bu ürün arşivde; hareket yazılamaz.</span>
              </p>
            ) : null}
          </div>

          {found.archivedAt ? null : (
            <>
              <label className="kademe block" style={{ '--i': 3 } as React.CSSProperties}>
                <span className="text-sm font-medium">Miktar</span>
                <input
                  name="miktar"
                  type="text"
                  inputMode="decimal"
                  required
                  autoFocus
                  defaultValue={params.miktar ?? '1'}
                  className="tabular mt-1 h-16 w-full rounded-control border-2 border-line-control bg-surface px-4 font-display text-2xl"
                />
              </label>

              {/* YÖN SEBEPTEN TÜRÜYOR, ayrı bir giriş/çıkış düğmesi yok.
                  İşaret kullanıcıdan değil sebepten geliyor (reasons.ts) —
                  "-5 girmek isterken 5 girdi" hatası yapısal olarak
                  imkansız. */}
              <fieldset className="kademe" style={{ '--i': 4 } as React.CSSProperties}>
                <legend className="text-sm font-medium">İşlem</legend>
                <div className="mt-2 grid gap-3 sm:grid-cols-2">
                  <ReasonGroup
                    title="Giriş"
                    tone="giris"
                    reasons={selectableReasons('IN')}
                    selected={params.sebep}
                  />
                  <ReasonGroup
                    title="Çıkış"
                    tone="cikis"
                    reasons={selectableReasons('OUT')}
                    selected={params.sebep}
                  />
                </div>
              </fieldset>

              {/* DEPO (T220). Her seçeneğin yanında o depodaki miktar: "depoda
                  yetmiyor" hatasını kaydetmeden önce görmek mümkün. Atanmamış
                  Stok yalnız üründe öyle bir miktar varsa ve yalnız çıkış
                  sebebi seçiliyken seçilebiliyor (A1, `UnassignedOption`);
                  sunucu girişi yine reddediyor (UNASSIGNED_OUT_ONLY). */}
              {depotList.length > 0 ? (
                <fieldset className="kademe" style={{ '--i': 5 } as React.CSSProperties}>
                  <legend className="text-sm font-medium">Depo</legend>
                  <div className="mt-2 space-y-1 rounded-card border border-line bg-surface/60 p-2">
                    {depotList.map((d) => (
                      <label key={d.id} className={SECIM_SATIRI}>
                        <input
                          type="radio"
                          name="depo"
                          value={d.id}
                          required
                          defaultChecked={selectedDepot === d.id}
                          className="size-5 shrink-0 accent-accent"
                        />
                        <span>{d.name}</span>
                        <span className="tabular ml-auto text-sm text-ink-2">
                          {formatQty(depotQty.get(d.id) ?? 0, found.unit as Unit)}
                        </span>
                      </label>
                    ))}
                    {unassignedQty > 0 ? (
                      <UnassignedOption
                        outReasons={selectableReasons('OUT')}
                        // Sebep seçili değilse çıkış da değil: seçenek gizli (T243).
                        initialOut={selectableReasons('OUT').includes(params.sebep as MovementReason)}
                        defaultChecked={selectedDepot === 'atanmamis'}
                      >
                        <span>
                          Atanmamış Stok{' '}
                          <span className="text-sm text-ink-2">(yalnız çıkış; deposu bilinmeyen eski stok)</span>
                        </span>
                        <span className="tabular ml-auto text-sm text-ink-2">
                          {formatQty(unassignedQty, found.unit as Unit)}
                        </span>
                      </UnassignedOption>
                    ) : null}
                  </div>
                  {depotList.length > 1 ? (
                    <p className="mt-1 text-sm text-ink-2">
                      Yalnız seçilen deponun stoğu değişir; diğer depolar etkilenmez.
                    </p>
                  ) : null}
                </fieldset>
              ) : null}

              {/*
                ── KASA AÇIĞI KONTROLÜ (T88) ────────────────────────────

                Senaryo: liste 110 ₺, tanıdığa 100 ₺ verildi, kasada 10 ₺
                açık. Amaç açığı ENGELLEMEK DEĞİL, GİZLENEMEZ yapmak.

                LİSTE FİYATI ÖNCE OKUNUR HALDE YAZIYOR. Yazmasaydı çalışan
                sapıp sapmadığını bilemezdi ve "sebep seçin" uyarısı
                anlamsız bir engel gibi görünürdü.

                ALANLAR KOŞULLU GİZLENMİYOR. Gerekçe "form JS'siz çalışıyor"
                DEĞİL — o iddia yanlış çıktı (T110). Gerekçe daha basit:
                hangi işlemlerde fiyat girildiği etiketin İÇİNDE yazıyor ve
                sunucu yanlış eşleşmeyi zaten reddediyor, yani koşullu
                gizleme olmadan da kullanıcı ne yapacağını biliyor.
                Alanları sebebe göre açıp kapatmak ölçülmüş bir ihtiyaç
                değil; ölçülmeden yapılırsa T108'in uyardığı gereksiz iş.
              */}
              <fieldset className="kademe rounded-card border border-line bg-surface/60 p-4" style={{ '--i': 6 } as React.CSSProperties}>
                <legend className="px-1 text-sm font-medium">Fiyat</legend>

                <p className="text-sm text-ink-2">
                  Liste satış fiyatı:{' '}
                  <span className="tabular font-semibold text-ink">
                    {found.salePrice === null ? 'girilmemiş' : `${formatMoney(found.salePrice)} ₺`}
                  </span>
                  {found.purchasePrice == null ? null : (
                    <>
                      {' · alış: '}
                      <span className="tabular font-semibold text-ink">
                        {formatMoney(found.purchasePrice)} ₺
                      </span>
                    </>
                  )}
                </p>
                {/* Ekranda görülen liste fiyatı sunucuya da gidiyor; sunucu
                    kendi okuduğuyla karşılaştırmıyor ama ayrı sütuna yazıyor
                    ki ekran bayatladıysa kanıt kalsın. */}
                {found.salePrice === null ? null : (
                  <input type="hidden" name="liste" value={found.salePrice} />
                )}

                <label className="mt-3 block">
                  <span className="text-sm font-medium">
                    Birim fiyat{' '}
                    <span className="font-normal text-ink-2">
                      (alış, satış ve iadelerde; fire/kullanımda girilmez)
                    </span>
                  </span>
                  <input
                    name="fiyat"
                    type="text"
                    inputMode="decimal"
                    defaultValue={params.fiyat ?? ''}
                    placeholder={found.salePrice === null ? '' : String(found.salePrice)}
                    className="mt-1 h-14 w-full rounded-control border border-line-control bg-surface px-3 text-base"
                  />
                </label>

                <label className="mt-3 block">
                  <span className="text-sm font-medium">
                    Sapma sebebi{' '}
                    <span className="font-normal text-ink-2">
                      (liste fiyatından farklı yazdıysanız zorunlu)
                    </span>
                  </span>
                  {/*
                    SERBEST METİN DEĞİL, LİSTE. Takip toplanabilirlik demek:
                    "bu ay tanıdık indirimine kaç lira gitti" sorusunu
                    serbest metin cevaplayamaz.
                  */}
                  <select
                    name="sapma"
                    defaultValue={params.sapma ?? ''}
                    className="mt-1 h-14 w-full rounded-control border border-line-control bg-surface px-3 text-base"
                  >
                    <option value="">— Sapma yok —</option>
                    {PRICE_OVERRIDE_REASON_VALUES.map((r) => (
                      <option key={r} value={r}>
                        {priceOverrideReasonLabel(r)}
                      </option>
                    ))}
                  </select>
                </label>

                {/*
                  ── AÇILIŞ DEĞERLEMESİ (T89) ──────────────────────────

                  KRİTİK ALAN FİYAT DEĞİL TARİH. 5 yıldır rafta duran malın
                  devri bugün yazılıyor ama fiyatı 5 yıl öncesine ait. İkisi
                  aynı sayılsaydı enflasyon düzeltmesi (T90) o fiyatı bugünün
                  parası sanar ve yenileme maliyetini düşük hesaplardı.

                  YÖNLENDİRME METNİ FORMUN İÇİNDE, yardım sayfasında değil:
                  kullanıcının tıkandığı yer tam olarak burası ve "eski
                  fatura yoksa ne yazacağım" sorusunun cevabı, sorunun
                  sorulduğu anda görünmek zorunda.
                */}
                <div className="mt-4 rounded-control bg-surface-2 p-3">
                  <p className="text-sm text-ink-2">
                    <span className="font-medium text-ink">Eski mal mı giriyorsunuz?</span>{' '}
                    Elinizde eski fatura varsa o tutarı ve fatura tarihini girin — sistem
                    bugüne taşır. Fatura yoksa bugün aynısını kaça alacağınızı yazıp
                    “tahmini” işaretleyin.
                  </p>

                  <label className="mt-3 block">
                    <span className="text-sm font-medium">
                      Fiyat tarihi{' '}
                      <span className="font-normal text-ink-2">
                        (boş = bugün; satışta geçmiş tarih girilemez)
                      </span>
                    </span>
                    <input
                      name="fiyatTarihi"
                      type="date"
                      defaultValue={params.fiyatTarihi ?? ''}
                      className="mt-1 h-14 w-full rounded-control border border-line-control bg-surface px-3 text-base"
                    />
                  </label>

                  <label className="mt-3 flex min-h-14 items-center gap-3">
                    <input
                      type="checkbox"
                      name="tahmini"
                      defaultChecked={params.tahmini === '1'}
                      className="size-5 shrink-0"
                    />
                    <span className="text-sm">
                      <span className="font-medium">Tahmini fiyat</span>
                      <span className="block text-ink-2">
                        Faturam yok, bugünkü değerini tahmin ettim
                      </span>
                    </span>
                  </label>
                </div>
              </fieldset>

              <label className="kademe block" style={{ '--i': 7 } as React.CSSProperties}>
                <span className="text-sm font-medium">Not (isteğe bağlı)</span>
                <input
                  name="not"
                  type="text"
                  maxLength={500}
                  defaultValue={params.not ?? ''}
                  className="mt-1 h-14 w-full rounded-control border border-line-control bg-surface px-3 text-base"
                />
              </label>

              <div className="kademe" style={{ '--i': 8 } as React.CSSProperties}>
                <SubmitButton>Kaydet</SubmitButton>
              </div>
            </>
          )}
        </form>
      ) : null}
    </div>
  )
}

/**
 * Seçilebilir satır (sebep, depo). Seçilince satırın TAMAMI renkleniyor
 * (`has-[:checked]`, JS yok): yalnız 20 px'lik daire dolsaydı kötü ışıkta
 * hangi satırın seçili olduğu uzaktan okunmazdı. Radyo yine görünür ve
 * yerinde; ekran okuyucu ve testler onu buluyor.
 */
const SECIM_SATIRI =
  'flex min-h-11 cursor-pointer items-center gap-3 rounded-control px-3 transition-colors hover:bg-surface-2 has-[:checked]:bg-accent-soft has-[:checked]:font-semibold has-[:checked]:text-accent-soft-ink'

function ReasonGroup({
  title,
  tone,
  reasons,
  selected,
}: {
  title: string
  tone: 'giris' | 'cikis'
  reasons: MovementReason[]
  /** Hatadan sonra geri gelen seçim; yoksa hiçbir sebep seçili değil (T243). */
  selected?: string
}) {
  // Yön rengi seçilen satırı da boyuyor: "Satış"ı seçen kişi satırın
  // tuğla rengine döndüğünü görüyor; yanlışlıkla giriş seçtiyse adaçayı
  // yeşili uzaktan fark ediliyor (T243'ün korktuğu hata). Renk tek başına
  // değil: ok + başlık + sebep adı aynı şeyi söylüyor.
  const giris = tone === 'giris'
  const baslik = giris ? 'text-ok' : 'text-crit'
  const isaret = giris ? 'bg-ok-soft text-ok-soft-ink' : 'bg-crit-soft text-crit-soft-ink'
  const secili = giris
    ? 'has-[:checked]:bg-ok-soft has-[:checked]:text-ok-soft-ink'
    : 'has-[:checked]:bg-crit-soft has-[:checked]:text-crit-soft-ink'
  return (
    <div className="rounded-card border border-line bg-surface/60 p-2">
      <p className={`flex items-center gap-2 px-2 pt-1 text-sm font-semibold ${baslik}`}>
        <span aria-hidden className={`grid size-6 place-items-center rounded-full text-[13px] ${isaret}`}>
          {giris ? '↑' : '↓'}
        </span>
        {title}
      </p>
      <div className="mt-1.5 space-y-0.5">
        {reasons.map((reason) => (
          <label
            key={reason}
            className={`flex min-h-11 cursor-pointer items-center gap-3 rounded-control px-3 transition-colors hover:bg-surface-2 has-[:checked]:font-semibold ${secili}`}
          >
            <input
              type="radio"
              name="sebep"
              value={reason}
              // VARSAYILAN SEBEP YOK (T243, PRD-24). "Satın alma" hazır
              // seçiliyken odak miktardaydı: miktar yazıp Enter'a basan
              // kullanıcı çıkışı giriş olarak kaydedebiliyordu (satışta 5
              // adet stoğu 5 artırır, fark 10) ve defterde düzeltme yok
              // (T127). `required` grup, sebep seçilmeden göndermeyi
              // tarayıcıda durduruyor; sunucu da sebepsiz isteği reddediyor.
              // Hata dönüşünde kullanıcının seçtiği sebep korunuyor;
              // başarılı kayıttan sonra hatırlanmıyor (K1).
              defaultChecked={selected === reason}
              required
              className={`size-5 shrink-0 ${giris ? 'accent-ok' : 'accent-crit'}`}
            />
            <span>{reasonLabel(reason)}</span>
          </label>
        ))}
      </div>
    </div>
  )
}
