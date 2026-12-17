/**
 * Hata sözleşmesi. TEK KAYNAK.
 *
 * PLAN.md D-2.2: sunucu SABİT bir `code` döner, kullanıcıya gösterilen Türkçe
 * metin İSTEMCİDE üretilir.
 *
 *   { "code": "INSUFFICIENT_STOCK",         // makine okur, asla değişmez
 *     "message": "qty 5 > available 3",     // İngilizce, sadece log
 *     "details": { "available": 3, "requested": 5 } }
 *
 * Sunucu Türkçe metin dönseydi metni değiştirmek için deploy gerekirdi ve
 * mobil uygulama kendi diline çeviremezdi. `message` ASLA doğrudan ekrana
 * basılmaz.
 *
 * `retryable` alanı outbox durum makinesini besler (PLAN.md Bölüm 2):
 *
 *   retryable: true   → [sending] → [pending], backoff ile tekrar dene
 *   retryable: false  → [sending] → [rejected], kullanıcıya göster
 *
 * Bu ayrımı istemcide "status >= 500 mü" diye tahmin etmek yerine burada
 * açıkça yazmak, açık olanı zekice olana tercih etme ilkesi.
 */

import { formatMoneyTr } from './prices'

export type ErrorDetails = Record<string, unknown>

/**
 * Eksik sütun metinlerinin ortak eki: başlığın kaç satırda arandığı ve 1. satırın
 * altındaki kısa adlar ("Kod", "Ad"). Kısa ad orada bilerek tanınmıyor
 * (`SHORT_HEADERS`); söylenmeseydi kullanıcı "Kod sütunu var ama bulunamadı"
 * diye takılırdı.
 */
function scannedNote(d: ErrorDetails): string {
  const scanned = typeof d.scanned === 'number' ? ` Başlık ilk ${d.scanned} satırda arandı.` : ''
  const short =
    typeof d.shortNames === 'string'
      ? ` Başlık 1. satırda değilse kısa adlar (${d.shortNames}) tanınmaz; sütunun açık adını yazın.`
      : ''
  return scanned + short
}

export interface ErrorMeta {
  http: number
  /** Outbox tekrar denemeli mi, yoksa kullanıcıya mı sormalı. */
  retryable: boolean
  /** Kullanıcıya gösterilecek Türkçe metin. */
  tr: (d: ErrorDetails) => string
}

/**
 * `validationError()` ayrıntılara `issues: [{ path, message }]` koyuyor.
 * Metin üretimi burada, çünkü hata sözleşmesi (D-2.2) Türkçe metnin tek
 * kaynağının bu dosya olduğunu söylüyor.
 */
function firstIssueMessage(details: ErrorDetails): string | undefined {
  const issues = details.issues
  if (!Array.isArray(issues)) return undefined
  for (const issue of issues) {
    if (
      typeof issue === 'object' &&
      issue !== null &&
      typeof (issue as { message?: unknown }).message === 'string'
    ) {
      return (issue as { message: string }).message
    }
  }
  return undefined
}

/** Hata metnindeki sayı Türkçe yazılsın: 1.2 değil 1,2. */
function trNumber(value: unknown): string {
  return typeof value === 'number' ? String(value).replace('.', ',') : String(value)
}

export const ERROR_CODES = {
  // --- İş kuralı: tekrar denemek işe yaramaz, kullanıcı müdahalesi gerek ---
  BARCODE_UNKNOWN: {
    http: 404,
    retryable: false,
    tr: () => 'Bu barkod sistemde tanımlı değil',
  },
  PRODUCT_ARCHIVED: {
    http: 409,
    retryable: false,
    tr: (d) => `"${d.name ?? 'Ürün'}" arşivde, hareket yazılamaz`,
  },
  INSUFFICIENT_STOCK: {
    http: 409,
    retryable: false,
    // Depo bazlı kontrolde depo adı ve atanmamış miktar da söyleniyor: toplam
    // stok yetiyorken "elde 0 var" demek kullanıcıyı şaşırtır; malın bir kısmı
    // henüz hiçbir depoya atanmamış olabilir.
    tr: (d) => {
      const where =
        d.source === 'UNASSIGNED'
          ? 'Atanmamış Stokta '
          : typeof d.depotName === 'string'
            ? `${d.depotName} deposunda `
            : 'Elde '
      const base = `${where}${d.available} adet var, ${d.requested} adet çıkışı yapılamaz`
      const unassigned = typeof d.unassigned === 'number' && d.unassigned > 0 ? d.unassigned : 0
      return unassigned > 0 ? `${base} (${unassigned} adet depoya atama bekliyor)` : base
    },
  },
  DEPOT_REQUIRED: {
    http: 400,
    retryable: false,
    // Birden çok depo varken hangisinden çıkıldığını sunucu tahmin edemez;
    // tahmin etseydi stok yanlış depodan düşerdi.
    tr: (d) =>
      d.reason === 'INVENTORY_HAS_DEPOT'
        ? 'Bu işletmede depo var; stok düzeltmesi için depo seçilmeli'
        : 'Bu işletmede birden fazla depo var; hareket için depo seçilmeli',
  },
  // T226 — depo yönetimi. Depo silinmiyor, arşivleniyor; adlar arşivliler dahil tekil.
  DEPOT_ARCHIVED: {
    http: 409,
    retryable: false,
    tr: (d) => `"${d.name ?? 'Depo'}" deposu arşivde; bu depoya stok hareketi yazılamaz`,
  },
  DEPOT_NAME_INVALID: {
    http: 400,
    retryable: false,
    tr: (d) => (typeof d.reason === 'string' ? d.reason : 'Depo adı geçersiz'),
  },
  DEPOT_NAME_TAKEN: {
    http: 409,
    retryable: false,
    // `String(...)`: form hataları adres çubuğunda taşınıyor ve ayrıntı metne dönüyor;
    // yalnız `=== true` sınansaydı ekranda arşiv bilgisi kaybolurdu.
    tr: (d) =>
      String(d.archived) === 'true'
        ?`"${d.name ?? ''}" adında arşivlenmiş bir depo var. Yeni depo açmak yerine onu yeniden etkinleştirin`
        : `"${d.name ?? ''}" adında bir depo zaten var`,
  },
  DEPOT_HAS_STOCK: {
    http: 409,
    retryable: false,
    // Arşivli depoya hareket yazılamıyor: stok orada kalsaydı çıkışı da transferi de yapılamazdı.
    tr: (d) =>
      `Bu depoda stoğu olan ${d.products ?? ''} ürün var. Önce stoğu başka bir depoya aktarın ya da sayımla sıfırlayın`,
  },
  DEPOT_LAST_ACTIVE: {
    http: 409,
    retryable: false,
    // Aktif depo kalmasaydı yeni hareketler depoya atanmamış stoğa yazılırdı (DAT-23).
    tr: () => 'Son aktif depo arşivlenemez. Önce başka bir depo açın ya da etkinleştirin',
  },
  // T127 — ters hareket. Özgün hareket silinmiyor; geri alma yeni bir satır.
  MOVEMENT_ALREADY_REVERSED: {
    http: 409,
    retryable: false,
    tr: () => 'Bu hareket zaten geri alınmış',
  },
  MOVEMENT_NOT_REVERSIBLE: {
    http: 409,
    retryable: false,
    tr: (d) =>
      d.reason === 'REVERSAL'
        ? 'Geri alma hareketi geri alınamaz. Gerekirse hareketi yeniden girin'
        : // T271: transferin iki kaydı (kaynak ve hedef) birlikte geri alınır.
          // Çift eksik ya da uyumsuzsa yalnız birini geri almak toplamı bozardı.
          'Bu transferin kaynak ve hedef kayıtları birbiriyle uyuşmuyor; geri alınamaz',
  },
  REVERSAL_INSUFFICIENT_STOCK: {
    http: 409,
    retryable: false,
    // Girişin geri alınması stoğu düşürür; mal sonradan satıldıysa kova eksiye
    // inerdi. `allowNegative` yok: eksi stok bir düzeltme hareketiyle üretilmez.
    tr: (d) => {
      const where =
        d.source === 'UNASSIGNED'
          ? 'Atanmamış Stokta '
          : typeof d.depotName === 'string'
            ? `${d.depotName} deposunda `
            : 'Elde '
      return `Geri alma stoğu eksiye düşürür: ${where}${trNumber(d.available)} var, ${trNumber(d.requested)} gerekiyor`
    },
  },
  REVERSAL_CONFIRM_REQUIRED: {
    http: 409,
    retryable: false,
    // Kullanıcı onay penceresinde başka bir sonuç gördü; hareket yazılmadı.
    tr: (d) =>
      d.reason === 'LATER_COUNT'
        ? d.kind === 'TRANSFER'
          ? 'Bu transferden sonra ilgili depolardan birinde sayım yapılmış. Uyarıyı okuyup onay kutusunu işaretleyin'
          : 'Bu sayımdan sonra aynı ürün için başka bir sayım yapılmış. Uyarıyı okuyup yeniden onaylayın'
        : 'Stok, pencere açıldıktan sonra değişti. Güncel miktarı kontrol edip yeniden onaylayın',
  },
  UNASSIGNED_OUT_ONLY: {
    http: 400,
    retryable: false,
    // A1: atanmamış kova eski stoğu tutuyor ve yalnız küçülüyor; girişi
    // kabul etseydi yeni malın deposu da bilinmez olurdu.
    tr: () => 'Atanmamış Stok yalnız çıkışta seçilebilir; mal kabulü için bir depo seçin',
  },
  STOCK_CHANGED: {
    http: 409,
    retryable: false,
    // Envanter güncellemesi: önizlemeden sonra depoda hareket oldu ya da üründe
    // depoya atanmamış stok var. Dosyadaki değer sessizce yazılsaydı aradaki
    // satış ya da mal kabulü kaybolurdu. Bu hatayı yalnız yönetici alır
    // (envanter düzeltmesi `count:approve` ister); depoya atama yolu da onun.
    tr: (d) =>
      d.reason === 'UNASSIGNED'
        ? 'Bu üründe depoya atama bekleyen stok var; envanter satırı yazılmadı. Önce ürün sayfasından depoya atayın'
        : 'Depodaki miktar önizlemeden sonra değişti; dosyadaki değer yazılmadı',
  },
  INVALID_QUANTITY: {
    http: 400,
    retryable: false,
    // Metin SEBEBİ söylüyor (T130). Eskiden her durumda "sıfırdan büyük
    // olmalı" yazıyordu: 1,2345 girene de, adetli ürüne 0,5 girene de. Kullanıcı
    // girdiği sayının neden reddedildiğini anlamadan tekrar deniyordu.
    tr: (d) => {
      if (d.decimals === 0) {
        return typeof d.multiplier === 'number' && d.multiplier !== 1
          ? `Bu ürün adetle sayılıyor; koli içi ${trNumber(d.multiplier)} ile ${trNumber(d.effectiveQty)} adet ediyor, tam sayı olmalı`
          : 'Bu ürün adetle sayılıyor; miktar tam sayı olmalı'
      }
      return firstIssueMessage(d) ?? 'Miktar sıfırdan büyük bir sayı olmalı'
    },
  },
  VALIDATION_FAILED: {
    http: 400,
    retryable: false,
    // zod mesajları ZATEN TÜRKÇE ve alana özgü ("Koli barkodunun çarpanı
    // birden büyük olmalı"). Bunu yutup "Girilen bilgilerde hata var"
    // demek, kullanıcıyı formda hangi alanın yanlış olduğunu tahmin
    // etmeye zorluyordu — üç sayı alanı olan bir formda bu, denemeyle
    // bulunacak bir bilmece.
    //
    // İLK sorunu gösteriyoruz, hepsini değil: liste hâlinde altı satır
    // hata, tek satırlık bir yönlendirmeden daha az okunur.
    tr: (d) => firstIssueMessage(d) ?? 'Girilen bilgilerde hata var',
  },
  FORBIDDEN: {
    http: 403,
    retryable: false,
    // Yetkili çalışan yetkisi kaldırılınca bir sonraki istek buraya düşer
    // (C mimarisi, Dilim B). "Yetkiniz yok" tek başına bir hata gibi okunuyor;
    // kişi neyin değiştiğini ve kime soracağını bilmeli. Sebep (hangi izin)
    // bilerek yazılmıyor: yetki matrisini dışarıya anlatmanın gereği yok.
    tr: () =>
      'Bu işlemi gerçekleştirmek için gerekli yetkiye sahip değilsiniz. Yetkileriniz hakkında yöneticinizle iletişime geçebilirsiniz.',
  },
  NOT_FOUND: {
    http: 404,
    retryable: false,
    tr: () => 'Kayıt bulunamadı',
  },
  SKU_EXISTS: {
    http: 409,
    retryable: false,
    // Çakışan kaydın ADI da veriliyor: "bu kod kullanımda" mesajı tek
    // başına kullanıcıyı ürünü aramaya gönderir, adı görürse zaten
    // eklemiş olduğunu anında anlar.
    tr: (d) => `"${d.sku}" stok kodu zaten kullanılıyor${d.name ? `: ${d.name}` : ''}`,
  },
  BARCODE_EXISTS: {
    http: 409,
    retryable: false,
    tr: (d) => `${d.barcode} barkodu başka bir üründe tanımlı${d.name ? `: ${d.name}` : ''}`,
  },
  // --- Kasa açığı kontrolü (T88) ---
  PRICE_OVERRIDE_REASON_REQUIRED: {
    http: 409,
    retryable: false,
    // İki sayı da metinde: kullanıcı "sebep seçin" uyarısını gördüğünde
    // önce "hangi sapma?" diye sorar. Farkı burada göstermek o soruyu
    // baştan cevaplıyor — ve bayat bir ekran yüzünden çıkan sapmayı da
    // görünür kılıyor (listedeki fiyat kullanıcının gördüğünden farklıysa).
    // `listPrice` YETKİSİZ ROLE HİÇ GÖNDERİLMİYOR (tehdit S7): alış
    // fiyatından sapan bir giriş yazan çalışan, hata metninden ürünün
    // alış fiyatını öğrenirdi. Sunucu o alanı detaylara koymuyor,
    // metin de onsuz anlamlı kalmak zorunda.
    tr: (d) =>
      typeof d.listPrice === 'number'
        ? `Liste fiyatı ${formatMoneyTr(d.listPrice)} ₺, girilen ${formatMoneyTr(Number(d.unitPrice))} ₺. Sapma sebebi seçmelisiniz.`
        : 'Girilen fiyat liste fiyatından farklı. Sapma sebebi seçmelisiniz.',
  },
  PRICE_NOT_APPLICABLE: {
    http: 400,
    retryable: false,
    // Fire/kullanım/sayım düzeltmesinde para el değiştirmiyor. Fiyatı
    // sessizce yutmak yerine reddediyoruz: kullanıcı fiyatı yazdığını ve
    // kaydedildiğini sanırdı, oysa rapora hiç girmezdi.
    tr: (d) => `"${d.reasonLabel ?? 'Bu işlem'}" için birim fiyat girilmez`,
  },

  // --- Açılış değerlemesi (T89) ---
  PRICE_REQUIRED: {
    http: 400,
    retryable: false,
    // Devir hareketi fiyatsız yazılabilseydi, sisteme giren eski stoğun
    // değeri SONSUZA KADAR bilinmez kalırdı: defter append-only, sonradan
    // eklenemez. Tek şansı bu ekran.
    tr: (d) => `"${d.reasonLabel ?? 'Bu işlem'}" için birim fiyat zorunlu`,
  },
  PRICE_DATE_INVALID: {
    http: 400,
    retryable: false,
    tr: (d) =>
      d.reason === 'FUTURE'
        ? 'Fiyat tarihi bugünden ileri olamaz'
        : 'Satış ve müşteri iadesinde fiyat tarihi bugünden eski olamaz',
  },


  // --- Kullanıcı yönetimi (T24) ---
  EMAIL_EXISTS: {
    http: 409,
    retryable: false,
    tr: (d) => `${d.email} adresi bu işletmede zaten kayıtlı`,
  },
  // Yalnız kiracı açmada (T162). Aynı e-posta iki işletmede olursa web girişi
  // TENANT_AMBIGUOUS çıkmazına düşüyor (T123); kalıcı karar SEC-14'e kadar
  // yeni kiracı bu çıkmazı üretmesin diye reddediliyor.
  EMAIL_IN_OTHER_TENANT: {
    http: 409,
    retryable: false,
    tr: (d) =>
      `${d.email} adresi başka bir işletmede kayıtlı; bu adresle yeni işletme yöneticisi açılamıyor. Başka bir e-posta kullanın.`,
  },
  LAST_ADMIN: {
    http: 409,
    retryable: false,
    // Son yöneticiyi düşürmek işletmeyi kendi sisteminden kilitler ve
    // geri dönüşü veritabanına elle müdahale gerektirir.
    tr: () => 'Son yöneticinin rolü değiştirilemez veya pasifleştirilemez',
  },
  SELF_LOCKOUT: {
    http: 409,
    retryable: false,
    // Kendi rolünü düşüren veya kendini pasifleştiren yönetici, bir
    // sonraki sayfa yenilemesinde dışarıda kalır.
    tr: () => 'Kendi rolünüzü düşüremez veya kendinizi pasifleştiremezsiniz',
  },
  AUTHORIZED_STAFF_UNCONFIRMED: {
    http: 409,
    retryable: false,
    // K13 (S7): yetkili çalışan yetkisi fiyat, ürün ve stok yönetimini açar;
    // kutucuğun yanlışlıkla işaretlenip kaydedilmesi yeterli olmasın. Kontrol
    // core'da: ekrandaki onay penceresi atlanabilirdi.
    tr: () =>
      'Yetkili çalışan yetkisi kaydedilmedi. Verilecek yetkileri okuyup onaylayın, sonra yeniden kaydedin.',
  },
  AUTHORIZED_STAFF_REVOKE_UNCONFIRMED: {
    http: 409,
    retryable: false,
    // K13 eki: yetkiyi kaldırmak çalışanın açık ekranlarını bir sonraki istekte
    // kapatır; kutunun yanlışlıkla boşaltılması yeterli olmasın.
    tr: () =>
      'Yetkili çalışan yetkisi kaldırılmadı. Kaybedilecek yetkileri okuyup onaylayın, sonra yeniden kaydedin.',
  },

  // --- Toplu içe aktarma (T23 / E1) ---
  // Başlık ilk `scanned` satırda aranıyor (`findHeaderRow`); metin bunu söylüyor,
  // yoksa üstünde uzun bir rapor bloğu olan dosyada kullanıcı neden
  // bulunamadığını anlayamazdı. Sayfası olmayan xlsx'te `scanned` yok.
  IMPORT_NO_HEADER: {
    http: 400,
    retryable: false,
    tr: (d) =>
      typeof d.scanned === 'number'
        ? `Dosyanın ilk ${d.scanned} satırında sütun başlıkları bulunamadı`
        : 'Dosyada sütun başlıkları bulunamadı',
  },
  IMPORT_MISSING_COLUMN: {
    http: 400,
    retryable: false,
    // Bulunan başlıklar metinde: kullanıcı sütunu yanlış adlandırmışsa
    // hangi adı yazdığını görmeden düzeltemez. "Bulunanlar", zorunlu sütunlara
    // en yakın satırın başlıkları.
    tr: (d) =>
      `Dosyada "Stok Kodu" (ya da "Malzeme Kodu") sütunu olmalı.${scannedNote(d)} Bulunanlar: ${d.found ?? '—'}`,
  },
  IMPORT_TOO_LARGE: {
    http: 413,
    retryable: false,
    tr: (d) =>
      `Dosyada ${Number(d.limit).toLocaleString('tr-TR')} satırdan fazla var. Dosyayı bölerek yükleyin.`,
  },
  IMPORT_FILE_TOO_LARGE: {
    http: 413,
    retryable: false,
    tr: (d) => `Dosya çok büyük. En fazla ${d.limitMb} MB yükleyebilirsiniz.`,
  },
  IMPORT_XLSX_TOO_LARGE: {
    http: 413,
    retryable: false,
    // Sıkıştırılmış dosya küçük görünüp açılınca çok büyüyebilir (T171).
    // Görseller sayılmıyor; sınırı hücre verisi aşıyor.
    tr: (d) =>
      `Dosyadaki tablo açıldığında ${d.limitMb} MB'ı aşıyor. Gereksiz sayfaları ya da sütunları silip tekrar deneyin veya dosyayı bölün.`,
  },
  IMPORT_UNREADABLE: {
    http: 400,
    retryable: false,
    tr: () => 'Dosya okunamadı. Excel (.xlsx) ya da CSV (.csv) dosyası seçin.',
  },
  IMPORT_RUN_STATE: {
    http: 409,
    retryable: false,
    // Aktarım bu adıma uygun değil: önizleme tamamlanmadan onay, eksik satırla
    // önizleme, iptal edilmiş aktarıma satır ekleme gibi.
    tr: () => 'Aktarım bu adıma uygun durumda değil. Dosyayı yeniden yükleyip tekrar deneyin.',
  },
  IMPORT_PREVIEW_NOT_DISCARDABLE: {
    http: 409,
    retryable: false,
    // T229: "Eşleştirmeyi değiştir" yalnız önizlemedeki kaydı bırakır. Kayıt başka
    // sekmede başlatıldıysa kullanıcı aktarımın sürdüğünü bilmeli; kesilmedi.
    tr: () =>
      'Bu aktarım başlamış, tamamlanmış ya da iptal edilmiş; eşleştirmesi değiştirilemez. Aktarım etkilenmedi.',
  },
  IMPORT_RUN_BUSY: {
    http: 409,
    retryable: true,
    // Aynı aktarım başka bir sekmede ya da ikinci bir istekle işleniyor (T171, T5).
    tr: () => 'Bu aktarım şu anda işleniyor. Birkaç saniye sonra tekrar deneyin.',
  },
  IMPORT_RUN_LEASE_LOST: {
    http: 409,
    retryable: true,
    // T224: işleyici satırı aldıktan sonra kirayı kaybetti ya da aktarım
    // iptal edildi; ürün yazılmadı, satır işlenmemiş sayıldı. Normalde
    // `runChunk` yakalıyor; kullanıcıya ulaşırsa ilerleme yeniden okunmalı.
    tr: () => 'Aktarım bu satırdan önce iptal edildi ya da başka bir sekmede sürüyor. Sayfayı yenileyin.',
  },
  INVENTORY_MISSING_COLUMN: {
    http: 400,
    retryable: false,
    // T218: kod, miktar ya da depo sütunu olmadan hiçbir satır anlamlandırılamaz.
    // Sütun sessizce yok sayılsaydı "Ambar"sız dosya bütün miktarları
    // depoya atanmamış stok sanardı.
    tr: (d) =>
      `Envanter dosyasında "Malzeme Kodu", "Envanter Miktarı" ve "Ambar" sütunları olmalı. Eksik: ${d.missing ?? '—'}.${scannedNote(d)} Bulunanlar: ${d.found ?? '—'}`,
  },
  IMPORT_REPEAT_UNCONFIRMED: {
    http: 409,
    retryable: false,
    // K3: aynı içerik daha önce uygulandı. Eski dosyayı yeniden uygulamak arada
    // girilen satışları ve mal kabullerini geri alır; meşru yeni sayım da
    // olabilir, bu yüzden engel değil, açık onay.
    tr: (d) =>
      `Bu dosyanın içeriği daha önce uygulandı ("${d.fileName ?? '—'}"). Bu yeni bir sayımsa onaylayarak devam edin.`,
  },
  IMPORT_PRICE_COLUMN_MISSING: {
    http: 400,
    retryable: false,
    // T224, PRC-16: seçenek yalnız ilgili sütun dosyada tanındıysa açılabilir.
    // Sütunsuz açık seçenek "fiyatlar güncellendi" sanısı bırakırdı.
    tr: (d) => `Dosyada ${d.column ?? 'fiyat'} sütunu yok; bu fiyat güncellenemez.`,
  },
  IMPORT_PRICE_OPTIONS_CHANGED: {
    http: 409,
    retryable: false,
    // T224, PRC-16: onaylanan seçenekler önizlemenin seçenekleri değil. Ekranda
    // başka seçenek görünürken verilen onay başka bir değişiklik kümesini uygulatırdı.
    tr: () => 'Fiyat seçenekleri önizlemeden sonra değişti. Önizlemeyi yenileyip yeniden onaylayın.',
  },
  IMPORT_PRICE_UNCONFIRMED: {
    http: 409,
    retryable: false,
    // T224, PRC-16: fiyat güncellemesi açık; onay bu önizlemeye ait değil ya
    // da hiç yok. Kontrol sunucuda: ekrandaki onay penceresi atlanabilirdi.
    tr: () => 'Fiyat değişikliklerini bu önizleme için onaylamanız gerekiyor. Önizlemeyi yenileyip yeniden onaylayın.',
  },
  IMPORT_DEPOT_UNCONFIRMED: {
    http: 409,
    retryable: false,
    // B4 (KK2): dosya yeni depo açacak ama onay bu önizlemeye ait değil ya da
    // hiç yok. Kontrol depoyu açan tek yolda (`resolveRunDepots`): ekrandaki
    // kutu istek doğrudan gönderilerek atlanabilirdi. Hiçbir depo açılmadı.
    tr: (d) =>
      `Yeni depo${typeof d.depot === 'string' ? ` ("${d.depot}")` : ''} oluşturulması bu önizleme için onaylanmadı. Hiçbir depo açılmadı. Önizlemeyi yenileyip yeniden onaylayın.`,
  },
  DATA_RESET_IMPORT_RUNNING: {
    http: 409,
    retryable: false,
    // T257 K4: işlenmekte olan aktarım varken temizlik yapılmıyor; yarısı yazılmış
    // bir dosyanın kalanı temizlikten sonra boş işletmeye yazılmasın.
    tr: () =>
      'Devam eden bir dosya aktarımı var. Aktarım bitince ya da iptal edildikten sonra temizlemeyi yeniden deneyin. Hiçbir veri silinmedi.',
  },
  DATA_RESET_BUSY: {
    http: 409,
    retryable: true,
    // T257: işletmede süren bir işlem kilidi bırakmadı (lock_timeout) ya da
    // eşzamanlı bir işlemle kilitlenme oldu. Temizlik tek transaction: hiçbir şey silinmedi.
    tr: () => 'İşletmede süren işlemler var. Birkaç saniye sonra yeniden deneyin. Hiçbir veri silinmedi.',
  },
  DATA_RESET_PASSWORD_INVALID: {
    http: 401,
    retryable: false,
    // T257 MK-006: temizlik hesabın kendi parolasını istiyor; açık bırakılmış bir
    // ekran geri alınamaz silmeye yetmesin. Yanlış parola girişle ortak sayacı artırır.
    // Kalan hak sunucudaki sayaçtan (`remainingAttempts`); istemci kendisi saymıyor,
    // yoksa başka sekmedeki ya da girişteki hatalı denemeleri görmezdi.
    tr: (d) =>
      typeof d.remainingAttempts === 'number'
        ? `Parola hatalı. Hiçbir veri silinmedi.\nKalan deneme hakkınız: ${d.remainingAttempts}`
        : 'Parola hatalı. Hiçbir veri silinmedi.',
  },
  DATA_RESET_LOCKED: {
    http: 429,
    // Otomatik tekrar kilidi uzatmaz ama boşuna istek; kullanıcı beklemeli.
    retryable: false,
    // T257 MK-006 (K1-A): kilit girişle ORTAK. Genel `TOO_MANY_ATTEMPTS` metni ne
    // verinin silinmediğini ne de girişin de kilitlendiğini söylüyordu. Süre
    // sunucudaki gerçek kilit bitişinden (`retryAfterSeconds`).
    tr: (d) => {
      const s = typeof d.retryAfterSeconds === 'number' ? d.retryAfterSeconds : 15 * 60
      const dk = Math.max(1, Math.ceil(s / 60))
      return `Çok fazla hatalı parola denemesi. Hiçbir veri silinmedi. Hesabınıza giriş ve veri temizleme işlemleri geçici olarak kilitlendi. ${dk} dakika sonra tekrar deneyin.`
    },
  },
  DATA_RESET_STALE: {
    http: 409,
    // Otomatik tekrar YOK: bu onay, pencere açıldıktan sonra yapılmış bir temizlikten
    // önceki duruma aitti; tekrar göndermek o temizlikten sonra girilen veriyi silerdi.
    retryable: false,
    // T257 MK-006: pencere açıldıktan sonra başka bir temizlik yapıldı.
    tr: () =>
      'Bu pencere açıldıktan sonra işletmenin verileri zaten temizlendi. Hiçbir veri silinmedi. Ekranı kontrol edip gerekirse yeniden onaylayın.',
  },
  IMPORT_PREVIEW_OUTDATED: {
    http: 409,
    retryable: false,
    // T224 D2: önizleme fiyat seçeneklerinden önceki sürümle hesaplandı. Eski
    // kurallarla sürmesi, kullanıcının görmediği fiyat davranışını uygulatırdı.
    // Dosyayı yeniden yüklemek gerekmiyor: ham satırlar kayıtta, PREVIEWED kayıt
    // yeniden önizlenebiliyor (`finalizeImportPreview`).
    // PRD-26 K1: devir planlı önizleme de eski; açılış stoğu dosyadan artık yazılmıyor.
    tr: (d) =>
      d.reason === 'OPENING'
        ? 'Bu önizleme açılış stoğu (devir) içeriyor; açılış stoğu artık dosyadan yazılmıyor. Önizlemeyi yenileyin: stok eklemek için Gelen Miktar sütununu kullanın.'
        : 'Bu önizleme uygulamanın önceki sürümüyle hazırlandı ve fiyat kuralları değişti. Önizlemeyi yenileyip yeniden onaylayın.',
  },
  IMPORT_RECEIPT_REPEAT_UNCONFIRMED: {
    http: 409,
    retryable: false,
    // PRD-26 (PRD-18'in mal kabul kuralı): mal kabulü miktarı mevcut stoğa
    // EKLİYOR; aynı içeriğin ikinci kez uygulanması stoğu ikiler. Yeni bir
    // teslimat da olabilir, bu yüzden engel değil, sunucuda zorunlu açık onay.
    tr: (d) =>
      `Bu dosyanın içeriği daha önce mal kabul olarak uygulandı ("${d.fileName ?? '—'}"). Yeniden uygulanırsa miktarlar mevcut stoğa ikinci kez eklenir. Yeni bir teslimatsa onaylayarak devam edin.`,
  },
  IMPORT_RECEIPT_REQUIRES_RUN: {
    http: 400,
    retryable: false,
    // Tek istekli eski yol (`commitImport`) aktarım kaydı taşımıyor: hareketin
    // tekrar anahtarı ve aynı içerik onayı olmadan stok ikilenebilirdi.
    tr: () => 'Gelen Miktar sütunu olan dosya yalnız aktarım ekranından aktarılabilir.',
  },
  IMPORT_MAPPING_INVALID: {
    http: 400,
    retryable: false,
    // T229: eşleştirme ekranı engeli ve eksik onayı zaten gösteriyor ve "Devam"ı
    // kapatıyor; bu metin yalnız ekran atlanırsa görünür. Ayrıştırıcı onaysız
    // miktar ya da toplam tutar eşleştirmesiyle satır üretmiyor.
    tr: () => 'Sütun eşleştirmesi geçersiz. Eşleştirme ekranındaki uyarıları giderip tekrar deneyin.',
  },
  PRODUCT_CHANGED: {
    http: 409,
    retryable: false,
    // T171, K3: aktarım önizlemesinden sonra başka biri ürünü değiştirdi.
    // Dosyadaki değer onu sessizce ezmiyor.
    tr: () => 'Ürün önizlemeden sonra başka bir kullanıcı tarafından değiştirildi; dosyadaki değer yazılmadı',
  },

  // --- Tedarikçi verisi (T200, PRD-14) ---
  SUPPLIER_NAME_EXISTS: {
    http: 409,
    retryable: false,
    tr: (d) => `"${d.name}" adlı bir tedarikçi zaten var`,
  },
  SUPPLIER_FEED_UNREADABLE: {
    http: 400,
    retryable: false,
    tr: () => 'Dosya okunamadı. Yalnız .xlsx, .csv ve .json dosyaları desteklenir.',
  },
  SUPPLIER_FEED_MISSING_COLUMN: {
    http: 400,
    retryable: false,
    // Bulunan başlıklar metinde: IMPORT_MISSING_COLUMN ile aynı gerekçe.
    tr: (d) =>
      'Dosyada "Ürün Adı", "Fiyat" ve "Tedarikçi Kodu" ya da "Barkod" sütunları olmalı.' +
      `${scannedNote(d)} Bulunanlar: ${d.found || '—'}`,
  },
  SUPPLIER_FEED_DUPLICATE_COLUMN: {
    http: 400,
    retryable: false,
    // Reddediliyor, ilki seçilmiyor: "Liste Fiyatı" ile "Net Fiyat" yan
    // yanaysa hangisinin okunduğunu kullanıcı göremez ve yanlış fiyat
    // sessizce kaydedilirdi.
    tr: (d) =>
      `"${d.field}" için birden fazla sütun var: ${d.columns}. Birini silip dosyayı tekrar yükleyin.`,
  },
  SUPPLIER_FEED_NO_VALID_ROWS: {
    http: 400,
    retryable: false,
    tr: () => 'Dosyada kaydedilebilecek geçerli satır yok',
  },

  // --- Şeffaf: kullanıcı hiçbir şey görmez, doğru davranış budur ---
  DUPLICATE_MOVEMENT: {
    http: 200,
    retryable: false,
    tr: () => '', // gösterilmez: aynı kayıt zaten işlenmiş
  },

  // --- Geçici: tekrar denenebilir ---
  POOL_EXHAUSTED: {
    http: 503,
    retryable: true,
    tr: () => 'Sistem yoğun, tekrar deneniyor',
  },
  SERIALIZATION_FAILURE: {
    http: 503,
    retryable: true,
    tr: () => 'Sistem yoğun, tekrar deneniyor',
  },
  SERVER_ERROR: {
    http: 500,
    retryable: true,
    tr: () => 'Beklenmeyen bir hata oluştu, tekrar deneniyor',
  },

  // --- Kimlik doğrulama ---
  INVALID_CREDENTIALS: {
    http: 401,
    retryable: false,
    // Metin BİLEREK "e-posta bulunamadı" demiyor: hangi e-postaların kayıtlı
    // olduğunu söylemek, kaba kuvvet saldırısına hedef listesi vermektir.
    tr: () => 'E-posta veya parola hatalı',
  },
  ACCOUNT_INACTIVE: {
    http: 403,
    retryable: false,
    tr: () => 'Hesabınız pasif durumda, yöneticinize başvurun',
  },
  TENANT_AMBIGUOUS: {
    http: 409,
    retryable: false,
    tr: () => 'Bu e-posta birden fazla işletmede kayıtlı, hangisine gireceğinizi seçin',
  },
  TOO_MANY_ATTEMPTS: {
    http: 429,
    // Outbox için tekrar denenebilir DEĞİL: kullanıcının beklemesi gerek,
    // otomatik tekrar sadece kilidi uzatır.
    retryable: false,
    tr: (d) => {
      const s = typeof d.retryAfterSeconds === 'number' ? d.retryAfterSeconds : 60
      if (s < 60) return `Çok fazla hatalı deneme. ${s} saniye sonra tekrar deneyin`
      const dk = Math.ceil(s / 60)
      return `Çok fazla hatalı deneme. ${dk} dakika sonra tekrar deneyin`
    },
  },
  TOKEN_INVALID: {
    http: 401,
    retryable: false,
    tr: () => 'Oturum geçersiz, tekrar giriş yapın',
  },

  // --- Oturum ve sürüm ---
  TOKEN_EXPIRED: {
    http: 401,
    retryable: false, // önce yenile, sonra tekrar dene: özel akış
    tr: () => 'Oturum süresi doldu, tekrar giriş yapın',
  },
  CLIENT_TOO_OLD: {
    http: 426,
    retryable: false,
    tr: () => 'Uygulamanın yeni sürümü gerekli',
  },

  // Açılış stoğu yalnız ürünün İLK hareketi olabilir (T128): sonradan yazılan
  // devir, arada satılan malı ikinci kez stoğa koyardı.
  PRODUCT_HAS_MOVEMENTS: {
    http: 409,
    retryable: false,
    tr: () => 'Bu ürünün zaten hareketi var; açılış stoğu yazılmadı',
  },

  // --- Telefonla okutma (WS-SCAN) ---
  // Metin kullanıcıya ne yapacağını söylüyor: iki durumda da çare laptopta
  // yeni QR oluşturmak. Sunucu yeniden başlayınca bütün telefon token'ları
  // bilinmez olur; o durum da "bağlantı kapandı" sayılıyor, çünkü çare aynı.
  SCAN_PAIRING_INVALID: {
    http: 410,
    retryable: false,
    tr: () => 'Bu QR kodunun süresi dolmuş ya da kullanılmış. Laptopta yeni QR oluşturun',
  },
  SCAN_SESSION_CLOSED: {
    http: 410,
    retryable: false,
    tr: () => 'Laptop bağlantısı kapandı. Laptopta yeni QR oluşturup tekrar okutun',
  },

  // --- Rapor ve donanım ---
  EXPORT_TOO_LARGE: {
    http: 413,
    retryable: false,
    // Metin "arka planda hazırlanıp e-posta ile gönderilecek" diyordu ve bu
    // YANLIŞTI: bu kod SADECE istek REDDEDİLDİĞİNDE fırlıyor (satır sayısı
    // sert sınırın üstünde). Kullanıcı hiç gelmeyecek bir e-postayı
    // beklerdi. Kuyruğa alınan durumun ayrı bir yolu var ve hata bile
    // değil.
    //
    // Sayılar metinde: "çok büyük" tek başına kullanıcıya ne kadar
    // daraltması gerektiğini söylemiyor.
    tr: (d) =>
      `Rapor çok büyük: ${d.rowCount} satır, üst sınır ${d.limit}. ` +
      'Tarih aralığını veya filtreleri daraltın.',
  },
  PRINTER_UNAVAILABLE: {
    http: 503,
    retryable: false,
    tr: () => 'Yazıcıya ulaşılamadı, PDF olarak indirebilirsiniz',
  },
  MAIL_DELIVERY_FAILED: {
    http: 502,
    retryable: true,
    tr: () => 'E-posta gönderilemedi',
  },
} as const satisfies Record<string, ErrorMeta>

export type ErrorCode = keyof typeof ERROR_CODES

export interface ApiErrorBody {
  code: ErrorCode
  /** İngilizce, sadece log ve hata ayıklama. Ekrana basılmaz. */
  message: string
  details?: ErrorDetails
}

/**
 * Sunucuda fırlatılan, adlandırılmış hata.
 * PLAN.md kuralı: genel `catch (e)` yasak, her istisna adıyla yakalanır.
 */
export class AppError extends Error {
  readonly code: ErrorCode
  readonly details: ErrorDetails

  constructor(code: ErrorCode, message: string, details: ErrorDetails = {}) {
    super(message)
    this.name = 'AppError'
    this.code = code
    this.details = details
  }

  get http(): number {
    return ERROR_CODES[this.code].http
  }

  toBody(): ApiErrorBody {
    return { code: this.code, message: this.message, details: this.details }
  }
}

/**
 * İstemci tarafı: hata kodunu kullanıcıya gösterilecek Türkçe metne çevirir.
 *
 * Parametre bilerek `string`, `ErrorCode` değil. Sunucu, istemcinin
 * tanımadığı yeni bir kod gönderebilir (eski mobil sürüm, yeni sunucu).
 * Tip sistemi bunu göremez, çalışma zamanı görür.
 */
export function errorText(code: string, details: ErrorDetails = {}): string {
  const meta = (ERROR_CODES as Record<string, ErrorMeta | undefined>)[code]
  if (!meta) return 'Beklenmeyen bir hata oluştu'
  return meta.tr(details)
}

/**
 * Outbox: bu hata tekrar denenmeli mi, yoksa kullanıcıya mı sorulmalı.
 * Tanınmayan kod için varsayılan `true`: bilmediğimiz bir hatada kaydı
 * atmaktansa tekrar denemek daha güvenli. Veri kaybetmemek önceliklidir.
 */
export function isRetryable(code: string): boolean {
  const meta = (ERROR_CODES as Record<string, ErrorMeta | undefined>)[code]
  return meta?.retryable ?? true
}
