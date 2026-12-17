# Teknik şartname — özellik kataloğu

Her özelliğin tek noktadan anlaşıldığı yaşayan katalog: hangi ihtiyacı çözüyor,
nasıl çalışıyor, hangi katmanda ne kullanılıyor, kabul kriterleri ve bilinen
sınırları. Ayrıntıyı tekrar etmez, kaynağı gösterir:

| Ne | Nerede |
|---|---|
| Model, katmanlar, invariant'lar (INV-1…INV-10) | `PROJECT_BRAIN.md` (katmanlar §5) |
| Kararın kendisi ve durumu | `DECISIONS.md` (ID ile) |
| Bugün ne çalışıyor, ne bozuk | `CURRENT_STATE.md` |
| Yapılacak işler | `TODOS.md` (T numarasıyla) |
| Tehdit ve korumalar | `docs/SECURITY_MODEL.md` (S numarasıyla) |

**Durum:** `Planlandı` (karar var, kod yok) · `Geliştiriliyor` · `Uygulandı`.
Uygulanmış bir özelliğin eksikleri "Sınırlar" satırında T numarasıyla durur.
Güncelleme kuralı: `CLAUDE.md` → "Doküman senkronu".

## Ortak teknoloji

| Teknoloji | Nerede | Neden |
|---|---|---|
| TypeScript, pnpm monorepo | `packages/shared`, `db`, `core`, `apps/web` | Web ve planlanan mobil aynı şemaları ve sözlükleri paylaşır |
| Next.js App Router, Server Action | `apps/web` | Tek uygulama, ayrı API sunucusu yok; dış REST yalnız gerektiğinde (`ARC-07`) |
| PostgreSQL 17 | veri | Kural veritabanında da durur: RLS, append-only tetikleyici, CHECK, NUMERIC |
| Drizzle + elle yazılmış SQL migration | `packages/db` | Tipli sorgu; RLS ve tetikleyici gibi ORM'in ifade etmediği kurallar SQL'de |
| zod | `packages/shared` | Aynı doğrulama formda ve sunucuda |
| Vitest (gerçek PostgreSQL), Playwright | testler | Doğruluk veritabanında olduğu için DB mock'lanmaz; arayüz gerçek tarayıcıda |
| Biome | lint | Katman sınırları import kuralıyla zorlanır |
| Docker compose | geliştirme veritabanı | CI ile aynı PostgreSQL sürümü |

Katman kuralları `PROJECT_BRAIN` §5, ilkeler §12. Kayıtlarda yalnız özelliğe özgü teknoloji yazılır.

Bütün ekranlar için (`feature/tasarim-v2-temel`, T299; push yok): görsel dil v2 `UX-10`
(`design/v2/TASARIM.md`); açılış perdesi, kart, başlık ve sayaç animasyonları açık onaysız
değişmez (`UX-11`); gezinme rayı ve alt çubuk `PRD-34` (`nav-items.tsx`); ilk yayında gizli
bölümler `PRD-33` (tek kaynak `apps/web/src/lib/release.ts`).

## Katalog

| ID | Özellik | Durum |
|---|---|---|
| F-01 | Ürün, barkod ve kategori yönetimi | Uygulandı (başlangıç stoğu T259: Geliştiriliyor, `development`'ta `8773242`, CI #168; manuel kabul ertelendi. Sekmeli ürün ekranı T262 Aşama 1: Geliştiriliyor, `development`'ta `b069781`, CI #172; manuel kabul ertelendi) |
| F-02 | Excel/CSV toplu ürün aktarma | Uygulandı (T171: 20.000 satır, kabul 2026-11-03; Lightsail ölçümü açık). `PRD-26` ile Mal Kabul, tek "Dosyadan aktar" ekranında (CI #157) |
| F-03 | Stok hareketleri ve append-only defter | Uygulandı (ürün sayfasından giriş/çıkış/sayım T262 Aşama 1: Geliştiriliyor, `development`'ta `b069781`, CI #172; manuel kabul ertelendi) |
| F-04 | Fiyat defteri ve kasa açığı | Uygulandı (kısmi) |
| F-05 | Çok kiracılılık ve RLS | Uygulandı |
| F-06 | Giriş, oturum, roller ve kullanıcı yönetimi | Uygulandı (yetkili çalışan `SEC-17`, migration 0024) |
| F-07 | Panel, stok listesi, kritik stok ve bildirim | Uygulandı (listeden fiyat güncelleme T260: Geliştiriliyor, `development`'ta `6025c87`, CI #170; manuel kabul ertelendi. Listeden hızlı stok işlemi T262 Aşama 2: Geliştiriliyor, `development`'ta `3a54183`, CI #174; manuel kabul ertelendi. Yazarken arama T258: Geliştiriliyor, yerelde, commit yok. Panel düzeni `DAT-40`: `feature/tasarim-v2-temel` S8a–S8c, manuel kabul 2026-12-17, migration 0025, push yok) |
| F-08 | Raporlar ve Excel dışa aktarma | Uygulandı |
| F-09 | Arka plan işleri, cron, e-posta ve sistem sağlığı | Uygulandı (kısmi) |
| F-10 | Telefonla barkod okutma köprüsü (pilot) | Uygulandı (pilot, varsayılan kapalı) |
| F-11 | Yerel yedek ve güvenli veritabanı sıfırlama | Uygulandı |
| F-14 | Windows tek tıkla başlatma (`BASLAT.bat`) | Uygulandı |
| F-12 | B2B tedarikçi verisi V1 | **Geliştiriliyor** (Dilim 1 bitti, UAT kabul 2026-10-22; Dilim 2 T201'den sonra) |
| F-13 | İnternetten erişilebilir test ortamı | **Geliştiriliyor** (S1 imajı ve compose kodda; Lightsail staging/demo'da `94e0f3d` çalışıyor (kullanıcı bildirimi 2026-11-29, `OPS-14`); `CRON_SECRET` yok (T112); sunucu Git HEAD'i ve otomatik dağıtım yokluğu bu dağıtım için doğrulanmadı) |
| F-15 | Envanteri Güncelle: depo bazlı envanter dosyası ve tek dosyayla ilk kurulum | **Geliştiriliyor** (Dilim 1–4 kabul edildi 2026-11-03; T232 kabul edildi 2026-11-05; T223 ve T233 geliştirildi, manuel kabul bekliyor; kalan T221 rozeti; `PRD-26` Envanteri Güncelle ve tek ekran CI #157) |
| F-16 | Excel ile kontrollü alış ve satış fiyatı güncellemesi ve fiyat geçmişi | **Uygulandı** (Dilim 1 fiyat geçmişi çekirdeği, CI #149; Dilim 2 ürün aktarımı çekirdeği, CI #150; Dilim 3 ürün aktarımı arayüzü, CI #152; Envanteri Güncelle `PRD-26`, CI #156–#157. Geçmiş ekranı ertelendi: T255. Canlıda `94e0f3d`, 2026-11-29) |
| F-17 | Tüm verileri temizleme (işletme verisini sıfırlama) | **Uygulandı** (T257 `632fe6e`, CI #161; canlıda `94e0f3d`, migration 0019 ve güvenlik kontrolleri başarılı (kullanıcı bildirimi 2026-11-29); manuel kabul ertelendi; ADR-010) |

---

## Uygulanan özellikler

### F-01 — Ürün, barkod ve kategori yönetimi
- **İhtiyaç:** ürünü barkodla tanımak; koli ve adet gibi birden çok barkodu tek ürüne bağlamak.
- **Akış:** ürün formu → `core/products.ts` (doğrulama `shared/schemas.ts`) → `withTenant` içinde yazma.
  Barkod türü ve koli çarpanı, harekette miktarı ürünün birimine çevirir.
- **Neden böyle:** USB barkod okuyucu klavye gibi yazar, ürünü barkodla bulmak girişi hızlandırır;
  koli barkodu çarpanla adede çevrildiği için stok tek birimde tutulur.
- **Başlangıç stoğu (T259, Geliştiriliyor):** yeni ürün formunda isteğe bağlı "Başlangıç stoğu". Boş
  ya da 0: hareket yok. Pozitif: `createProduct` → `insertProduct` aynı `withTenant` içinde
  `writeInitialStock` (`movements.ts`, INV-3) ile OPENING yazar; stok reddedilirse ürün de yazılmaz.
  Depo `DAT-23`: depo yoksa atanmamış, tek depo otomatik, birden çok depoda seçim zorunlu
  (`DEPOT_REQUIRED`). Fiyatlar isteğe bağlı, fiyatsız OPENING yalnız bu yolda (`PRC-05` istisnası).
  Stok listesinde eksik alış/satış fiyatının yanında açıklamalı uyarı simgesi (yalnız fiyatı gören
  rol, INV-10); simge T260'tan beri tıklanır ve fiyatı listede düzenletir (F-07). Ürün formu fiyatı
  binlik ayırıcısız doldurur (`formatMoneyInput`, T260): "1.234,50" ayrıştırılamıyor, 1.000 ₺ üstü
  ürün kaydedilemiyordu. Kanıt `initial-stock.test.ts`, e2e `t38-kritik-akislar`.
- **Sekmeli ürün ekranı (T262 Aşama 1, Geliştiriliyor):** üstte her sekmede görünen özet kartları:
  yönetici toplam stok, envanter değeri (`getProductDetail.stockValue`, SQL `numeric`, alış fiyatı
  yoksa "Alış fiyatı yok"), alış ve satış fiyatı; çalışan toplam stok, kritik eşik, son hareket
  (INV-10). Sekmeler: Ürün Bilgileri (varsayılan; ürün formu, çalışanın eşik formu, barkodlar,
  tedarikçi fiyatları, arşiv), Stok (`StockOperation`, F-03), Depolar (depo dağılımı, atama ve
  transfer; deposuz işletmede boş durum ve genel envanter), Geçmiş (son 20 hareket, kapsam
  `listMovements`'ta; "Tümünü gör" → `/hareketler?urun=`). Sekmeler bir kez basılır, geçiş
  istemcide (`product-tabs.tsx`); seçim `?sekme=` ile adreste, yönlendiren eylemler (atama,
  transfer) aynı sekmeye döner. Kabul: e2e `t262-urun-sekmeleri` (sekme geçişinde sunucu isteği
  yok; giriş/çıkış sonrası kartlar güncel), `product-value.test.ts`.
- **Kararlar:** `DAT-17` (birim hassasiyeti, koli çarpanı); `PRD-19` (barkod isteğe bağlı, sahte barkod yok);
  `PRC-05` (başlangıç stoğu istisnası); listeler tek kaynaktan (INV-9).
- **Dosyalar:** `packages/core/src/products.ts`, `packages/db/src/schema.ts`, `apps/web/src/app/(panel)/urunler/`.
- **Sınırlar:** ürün formu barkodsuz ürünü kabul ediyor ve son barkod da kaldırılabiliyor
  (`LAST_BARCODE` kaldırıldı; T220, `1b759a6`, manuel kabul 2026-11-03); ürün aktarımı yeni üründe hâlâ
  barkod istiyor (T228). Stok listesi araması barkodu kapsamıyor (T211). Görsel yalnız URL (T136);
  birim değişimi sonrası eski veri denetlenmiyor (T170).

### F-02 — Excel/CSV toplu ürün aktarma (Uygulandı: T171 kabul testi 2026-11-03)
- **İhtiyaç:** ilk kurulumda yüzlerce, büyük işletmede 20.000'e kadar ürünü tek tek girmemek.
- **Akış:** yükle → önizle → aktar (ilerleme, iptal) → sonuç ve rapor.
  - Tarayıcı dosyayı Web Worker'da `parseProductFile` ile okur; dosya sunucuya gitmez.
  - Hücreler parça parça aktarım kaydına gider (`startImportRun`, `appendImportRows`).
  - `finalizeImportPreview` bütün dosya üzerinden `previewImport`'u bir kez çalıştırır: satır
    başına karar, Türkçe sebep, güncellenecek ürünün sürümü. Ürün ve stok verisi yazılmaz.
  - Onaydan sonra (`beginImportRun`) sekme `processImportChunk`'ı ~2 sn'lik parçalarla çağırır;
    her satır `applyRow`: ürün ve barkod, sonra mal kabulü (Gelen Miktar) tek yazma kapısından
    (`createMovement`, `PURCHASE`; `PRD-26`, Dilim 1).
  - İptal `cancelImportRun`; sonuç ve rapor kayıttan (`importRunReport`,
    `GET /api/rapor/aktarim?kayit=`): hatalı, yazılamayan, çakışan, belirsiz, işlenmeyen satırlar
    ve stoğu eklenemeyen satırlar.
  - **Mal kabulü (`PRD-26`, Dilim 1, 2026-11-28; `4451283`, CI #155):** "Gelen Miktar" (eş adlar
    "Kabul Miktarı", "Giriş Miktarı") mevcut stoğa eklenir. "Miktar", "Stok", "Adet" otomatik
    okunmaz; okunmayan "Miktar" ya da "Adet" sütunu yalnız açık seçimle Gelen Miktar olur
    (`receiptQtyHeader`; seçim kayıt notunda). Boş ya da 0 stoğu değiştirmez; eksi, belirsiz,
    kesirli adet ve arşivli ürün satır hatası. Depo ortak kuraldan (`PRD-26`, Dilim 2;
    `depot-keys.ts`): Ambar dolu satır o depoya, dosyadaki yeni depo onayda açılır; Ambar boşsa
    deposuzda atanmamış, tek depoda o depo, çok depoda stok eklenmez ve önizleme listeler (ürün yine
    yazılır). Genel hedef depo seçimi yok (Dilim 1'deki onayda seçim kaldırıldı). Aynı içerik (stok kodu + Gelen
    Miktar; depo dahil değil) açık onay (`confirmRepeat`) olmadan başlamaz. Hareket anahtarı
    (aktarım, satır); kesintide hareket varsa satır `DONE`. Hareketin birim fiyatı ürün adımından
    sonraki alış fiyatı; seçilmemiş dosya fiyatı deftere girmez; fiyat yoksa fiyatsız. Stoğu
    eklenemeyen satır "yeniden yükleyin" demez (eklenmiş satırlar ikilenirdi). Tek istekli
    `commitImport` Gelen Miktar satırını reddeder. Açılış Stoğu sütunu okunmaz ve yönlendirilir;
    devir planlı eski önizleme başlamaz, başlamış eski kayıt eski yolla (`writeOpening`) biter.
    Güncellemede boş Ürün Adı mevcut adı korur. Ekranda aynı içerik onay kutusu (Dilim 3).
  - Satır bazlı hata; güncellemede dosyada olmayan sütuna dokunulmaz.
  - Boş hücre mevcut değeri değiştirmez: alış ve satış fiyatı (`PRC-14`), kritik seviye, kategori,
    marka ve görsel (`DAT-28`, T247). `0` fiyatı sıfıra günceller. İlgili sütun varsa önizleme
    hangi sütunlarda boş hücrenin korunduğunu söyler. Silmek ürün formundandır.
  - Okunmayan sütunlar (eş ad listesinde olmayan başlıklar, ör. "Ortalama Değer") ve aynı alana
    eşlenen ikinci başlık önizlemede adıyla söylenir; o zaman okunan sütunlar da listelenir.
    Sunucuya yalnız başlıklar gider (T247).
  - Barkod çakışması önizlemede satır hatası: barkod başka bir ürünün aktif barkoduysa ya da
    dosyada iki farklı stok koduna verilmişse. Ürünün kendi barkodu ve arşivli barkod çakışma
    değil. Önizlemeden sonra başkası barkodu alırsa: yeni ürün satırı yazılamaz; güncellemede ürün
    bilgisi yazılmış olur, rapor "Ürün bilgisi güncellendi; barkod eklenemedi" der (kayıtlı
    aktarımda `Çakışma`) ve devir denenmez (T247).
  - İkiden fazla ondalıklı alış ve satış fiyatı kuruşa yarım yukarı yuvarlanır (`PRC-15`; metin ve
    tamsayıyla, `roundTurkishPriceToCents`): önizleme değişecek fiyat hücresi sayısını, satırda
    dosyadaki ve kaydedilecek değeri ve ERP toplamıyla fark olabileceğini söyler. Pozitif olup
    0,00'a inen fiyat satır hatası; eksi, belirsiz ve üst sınırı aşan değer yuvarlanmadan reddedilir.
    Devir yuvarlanmış alış fiyatıyla yazılır. Ürün ve hareket formları ile tedarikçi fiyatı
    değişmedi (T241; manuel kabul bekliyor).
- **Neden böyle:** dosyalar çoğu zaman sütunları kayık ve birimleri karışık gelir; önizleme
  zorunlu, hatalar satır bazlı (tek bozuk satır yüzlerce doğru satırı düşürmesin). Eksik sütun
  "temizle" değil "dokunma": yalnız ad ve kod içeren düzeltme dosyası fiyatları silmesin.
  20.000 satır ve 100 MB tek isteğin gövde ve süre sınırına sığmaz (ADR-007).
- **Kurallar:**
  - Başlık, zorunlu sütunları (Stok Kodu ve Ürün Adı; ERP adlarıyla Malzeme Kodu ve Malzeme
    Açıklaması) taşıyan ilk satırdır; ilk 20 satırda aranır (`findHeaderRow`). Üstündeki rapor
    satırları okunmaz ve önizleme bunu söyler. 1. satırın altında kısa adlar ("Kod", "Ad", "Ürün",
    "İsim", "Tür") ne başlık seçiminde ne eşlemede sayılır (`SHORT_HEADERS`): ERP'nin "Kod | 001 |
    Ad | Merkez" parametre satırı başlık sanılmasın. Bu üç dosya okuyucusunda (F-02, F-12, F-15) ortak.
    `Envanter Miktarı` sütunu okunmaz; önizleme envanter ekranını gösterir.
  - En fazla 20.000 veri satırı ve 100 MB; hücre en fazla 1.000 karakter. XLSX'ten yalnız hücre
    verisi açılır (görseller açılmaz); açılan veri 64 MiB'ı aşarsa dosya reddedilir.
  - Belirsiz Türkçe sayı ("1.234") satır hatasıdır; Excel'in sayı hücresi belirsiz değildir (`DAT-20`).
  - Önizlemeden sonra başkası ürünü değiştirdiyse ya da "yeni" satırın stok kodu açıldıysa satır
    `Çakışma` olur; dosyadaki değer yazılmaz.
  - İptal: yeni satır başlamaz, işlenenler geri alınmaz. Aynı sekmeden iptal en geç bir parça sonra.
    Satırın başlangıcı ürün yazımının commit'idir; ürün yazımı aynı transaction'da kayıt `RUNNING`
    ve kira bu işleyicideyken (`FOR SHARE`) yapılır (T224). İptal isteği alınmış satırı
    tamamlatır; tamamlanmış iptal (`CANCELLED`) ya da kira devrinden sonra geç kalan işleyici
    ürünü yazmaz, satır "işlenmedi" olarak geri konur. Envanter aktarımında aynı kontrol ürün
    açılışında ve sayım hareketinde (`createMovement` `guard`, stok kilidinden sonra; T254, F-15).
  - Kesinti: sonucu yazılamamış satır 2 dakika sonra veritabanına bakılarak çözülür; uygulanmadığı
    kanıtlanırsa yeniden denenir, kanıtlanamazsa `Belirsiz`. Gelen Miktar'sız dosyayı yeniden
    yüklemek güvenli; mal kabulünde aynı içerik açık onay ister (`PRD-26`).
  - Aynı aktarımı aynı anda tek işleyici işler; ikinci sekme "işleniyor" yanıtı alır.
  - Aktarım kayıtları 30 gün, yarıda kalmış yüklemeler 24 saat sonra silinir. Fiyat geçmişine
    bağlı kaydın başlığı silinmez (F-16, `DAT-29`).
  - Mevcut ürünün alış ve satış fiyatı yalnız açık ve sunucuda onaylanmış seçenekle değişir
    (F-16, `PRC-16`; T224 Dilim 2). Tek istekli eski yol `commitImport` mevcut fiyata hiç
    dokunmaz; ekran bu yolu kullanmıyor.
- **Teknoloji:** ExcelJS ve JSZip (tarayıcıda; değerler-yalnız çalışma kitabı), kendi CSV
  ayrıştırıcısı, Web Worker; sütun eş adları `COLUMN_ALIASES`. ExcelJS önekli SpreadsheetML'i
  (`<x:workbook>`, .NET Open XML SDK ve ChatGPT çıktısı) okuyamıyor; bu parçaların öneki ExcelJS'ten
  önce JSZip ile atılıyor.
- **Kararlar:** `ARC-15` (ADR-007), `PRD-26` (mal kabulü; `DAT-18`'in dosyadan devir kuralının
  yerine), `DAT-20` (belirsiz sayı), `PRC-14` ve `DAT-28` (boş hücre).
- **Dosyalar:** `packages/core/src/product-file.ts`, `sheet.ts` (tarayıcıda da çalışır),
  `import.ts` (önizleme, `applyRow`), `import-runs.ts`; `packages/shared/src/import-runs.ts`;
  `packages/db/migrations/0013_import_runs.sql`; `apps/web/src/app/(panel)/urunler/aktar/`
  (`parse.worker.ts`, `actions.ts`, `wizard.tsx`), `apps/web/src/app/api/rapor/aktarim/route.ts`.
- **Kabul:** önizleme ürün ve stok verisini değiştirmez; bozuk satır diğerlerini düşürmez;
  ≤20.000 satır, ≤100 MB; okuma sırasında sayfa donmaz; ilerleme ve iptal çalışır; mal kabulünde
  aynı içerik açık onaysız uygulanmaz ve teknik tekrar ikinci hareket yazmaz; panel değeri
  Σ stok × güncel alış fiyatına eşit; defter = projeksiyon (`receipt-import.test.ts`). Ölçümler `CURRENT_STATE`'te. Manuel kabul testi
  2026-11-03 (kullanıcı, yerel `stok_uat`): 2.000 satırda iptal ve yeniden yükleme mükerrer
  devirsiz, 20.000 satır ~25 dk hatasız (T171). Lightsail'de bellek ölçümü yapılmadı.
- **Sınırlar:** sekme kapanırsa aktarım durur, kaldığı yerden devam ekranı yok (ürün kapsamı);
  dosyadan açılış stoğu (devir) yok (`PRD-26`). Bir satır veritabanında 2 dakikadan uzun takılırsa
  ikinci işleyici onu yeniden deneyebilir: veri bozulmaz, sonucu `Çakışma` görünebilir (ADR-007).
  Barkod isteğe bağlı (PRD-19, T228): barkodsuz ürün stok koduyla tanınır; mal kabulü ürün
  kimliğiyle yazılır. Barkodsuz satırda Barkod Türü ya da Koli İçi Adet doluysa satır hatadır.
  Bugünkü ekran aynı içerik onayını gönderemiyor (Dilim 3). Ambar adı yanlış yazılırsa yeni depo
  açılır; önizleme bunu "yeni depo" diye gösterir.
  Mal kabulü satırının ürün yazımı ile hareketi ayrı transaction: arada kira kaybedilirse ürün
  yazılmış, stok eklenmemiş kalır ve sonuç bunu söyler.
  Aktarım sonucundaki "Kaydedilen değişiklikler" yalnız aktarıma bağlı kayıtlardan okunur; önizleme
  tahmini gerçekleşen değişiklik sayılmaz (`DAT-39`).
  20.000 satır ~25 dk sürüyor (T235). Deftere bağlı aktarım kaydı 30 günde silinmez
  (`DAT-25`); başlamış mal kabulünün başlığı kalır, ham satırları 30 gün sonra silinir.

### F-03 — Stok hareketleri ve append-only defter
- **İhtiyaç:** "elimde kaç tane var"dan çok "neden bu kadar": kim, ne zaman, hangi sebeple.
- **Akış:** barkod okuyucu (klavye) → hareket formu → `createMovement` (tek yazma kapısı):
  kilit altında stok kontrolü, idempotency, defter satırı; `current_stock` tetikleyiciyle güncellenir.
- **Depo altyapısı (çekirdek, Dilim 1, `50b6dd9`):** kapı ürünü barkodla ya da ürün kimliğiyle
  çözer (`DAT-22`); depo kuralı: depo yoksa hareket atanmamış, tek depoda o depo, birden çok depoda
  depo zorunlu (`DEPOT_REQUIRED`, `DAT-23`); çıkışta toplamdan sonra depo bazlı yeterlilik, aynı
  kilit altında; sunucuya özel envanter seçeneği (`count:approve`; sebep ve işaret farktan,
  önizlemeden sonra değişen depo ya da atanmamış stok `STOCK_CHANGED`, `DAT-24`). Depo miktarı
  defterden türetilir, `current_stock` toplam kalır (`DAT-21`, ADR-008).
- **Depo arayüzü (Dilim 4, `1b759a6`, T220; manuel kabul 2026-11-03):** hareket formu depo soruyor
  (depo yoksa eskisi gibi, tek depo önceden seçili, birden çok depoda zorunlu; seçenekte o depodaki
  miktar). Çıkışta Atanmamış Stok kaynağı (`fromUnassigned`; yalnız çıkış, yalnız mevcut atanmamış
  miktardan, `allowNegative` aşamaz). Çıkış sebebi seçilene kadar seçenek gizli ve `disabled`,
  çıkıştan girişe geçince seçim temizlenir (`unassigned-option.tsx`; sunucu reddi
  `UNASSIGNED_OUT_ONLY` yerinde; T236, manuel kabul bekliyor). Formda varsayılan sebep yok:
  her okutmada hiçbir sebep seçili gelmez, sebep seçilmeden Enter ya da Kaydet hareket yazmaz;
  hata dönüşünde seçim korunur, başarılı kayıttan sonra hatırlanmaz (`PRD-24`; T243, manuel kabul
  bekliyor). Barkodsuz ürün stok koduyla ya da ürün sayfasından
  `?urunId=` ile harekete geçer. Eski stoğun depoya atanması (T223) ve depolar arası transfer
  (T233) ürün sayfasında, ikinci yazma kapısı `transferStock` ile (`DAT-26`, `DAT-27`, F-15); tek
  ürün sayım düzeltmesi de ürün sayfasında (T232, `PRD-20`).
- **Ürün sayfasından stok işlemi (T262 Aşama 1, Geliştiriliyor):** "Stok" sekmesindeki
  `components/stock-operation.tsx` giriş, çıkış ve sayım kiplerini taşır (sayım yalnız
  `count:approve`). Eylemler `server/stock-operation.ts`: `recordStockMovement` sebebi seçilen yönün
  hızlı listesinde (`quickReasons` = `selectableReasons` − OPENING) arar, `allowNegative` göndermez,
  `createMovement`'a gider; `recordStockCount` `inventory: true` ile (`DAT-24`) ve sabit açıklamayla
  (`COUNT_NOTE_PREFIX`). Varsayılan sebep yok (`PRD-24`); fiyat açılabilir ve isteğe bağlı
  (girilmezse NULL; ürünün liste fiyatını değiştirmez; sapma sebebi kuralı kapıda); not isteğe bağlı;
  depo yalnız depolu işletmede, Atanmamış Stok yalnız çıkışta (A1). Önizleme "mevcut → sonra"
  binde birlik tamsayıyla. Kayıttan sonra `router.refresh()`; idempotency anahtarı sunucuda
  üretilir, yenileme yeni anahtarı getirene kadar "Kaydet" kapalı. Devir ve fiyat tarihi için
  "Detaylı hareket ekranı" (`/hareket?urunId=`). Aşama 2: aynı bileşen stok listesindeki pencerede
  (F-07). Kabul: `server/stock-operation.test.ts` (yetki, devir ve ters yön reddi, yetersiz
  stok, kesirli adet, fiyat ve sapma, idempotency, kiracı, depo kuralı, bayat sayım, INV-1),
  e2e `t262-urun-sekmeleri`, `t232-stok-duzeltme`.
- **Neden böyle:** stok bir sayı değil, değiştirilemez defterin toplamı; geçmiş ancak böyle
  sorgulanabilir. Tek yazma kapısı ve DB tetikleyicisi defter ile stoğun ayrışmasını önler;
  satır kilidi eşzamanlı çıkışların stoğu yetkisiz eksiye düşürmesini engeller.
- **Kararlar:** ADR-001, ADR-008; INV-1…INV-6 (`PROJECT_BRAIN` §6, §11); `DAT-21`–`DAT-25`.
- **Dosyalar:** `packages/core/src/movements.ts`, `packages/shared/src/reasons.ts`, `packages/shared/src/schemas.ts`,
  `apps/web/src/components/stock-operation.tsx`, `apps/web/src/server/stock-operation.ts`, `apps/web/src/lib/stock-operation.ts`,
  `packages/db/migrations/0014_depots.sql`, `apps/web/src/app/(panel)/hareket/`, `hareketler/`.
- **Kabul (depo):** `depots.test.ts`: deposu olmayan işletmede davranış aynı; tek/çok depo kuralı;
  başka kiracının depo ve ürün kimliği NOT_FOUND; toplam yetse de depo yetmiyorsa çıkış reddi;
  K1 örneği (10 + 20 → 5 + 20 = 25); `STOCK_CHANGED`; tekrar anahtarı ikinci hareket üretmiyor;
  defter = projeksiyon.
- **Sınırlar:** düzeltme / ters hareket akışı yok (T127); sayım yok (T155). Depo yalnız envanter
  dosyasıyla açılır (T218); elle açma, silme ve arşiv yok (T226).

### F-04 — Fiyat defteri ve kasa açığı
- **İhtiyaç:** liste fiyatından sapmayı engellemek değil, gizlenemez yapmak.
- **Akış:** liste fiyatı sunucuda üründen okunup harekete dondurulur; sapma sebebi zorunlu
  (DB CHECK); gün sonu raporu açığı kullanıcı bazında toplar. Alış fiyatı çalışana gitmez.
- **Neden böyle:** liste fiyatı istemciden alınmaz ki değiştirilemesin; dondurulur ki ürün sonradan
  zamlansa da geçmiş fark değişmesin. Kural DB'de de durduğu için uygulama hatası atlatamaz.
- **Kararlar:** `PRC-03`, `PRC-05`; INV-7, INV-10; tasarım `docs/designs/fiyat-defteri.md`.
- **Sınırlar:** yenileme maliyeti yok (T90, `PRC-11` Open); fiyat düzenlemesi audit'lenmiyor (T141).

### F-05 — Çok kiracılılık ve RLS
- **İhtiyaç:** bir işletmenin verisi başka işletmeye hiçbir yoldan görünmesin.
- **Akış:** uygulama `stok_app` rolüyle bağlanır; her tabloda FORCE RLS; kiracı bağlamı yalnız `withTenant`.
- **Neden böyle:** kiracı filtresi yalnız uygulama kodunda olsaydı tek unutulan `WHERE` veriyi
  sızdırırdı; RLS'te ayarsız bağlam boş sonuç döner (güvenli varsayılan kapalı taraf).
- **Kararlar:** ADR-002, `SEC-01` (`PRD-01`'in yerine `PRD-17`), INV-4; tehditler S1, S2, S12, S22.
- **Dosyalar:** `packages/db/src/client.ts`, `packages/db/migrations/`, `db/init/`.
- **Sınırlar:** Supabase fonksiyon yetkileri doğrulanmadı (T124, deploy öncesi).

### F-06 — Giriş, oturum, roller ve kullanıcı yönetimi
- **İhtiyaç:** iki rol (`ADMIN`, `STAFF`); çalışan alış fiyatını ve başkasının hareketini görmez.
- **Akış:** e-posta + parola → scrypt → JWT çifti (httpOnly çerez); yetki sunucuda `requirePermission`.
- **Neden böyle:** 15 dakikalık access token yalnız imzadan doğrulanır (her istekte DB yok);
  refresh her kullanımda DB'den denetlenir: hız ile oturum iptali arasında bilinçli takas.
  Yetki istemciden değil token'dan; arayüzde düğme gizlemek yetki sayılmaz.
- **Yetkili çalışan:** üçüncü rol yok; rol `STAFF` kalır, `users.authorized_staff` sabit bir izin
  grubunu açar (`SEC-17`, migration 0024). Bayrağı açmak ve çalışan kalan kişide kaldırmak
  yöneticinin açık onayını ister (rol yükseltme ve pasifleştirme hariç); kuyruktaki Excel işi
  çalıştığı andaki yetkiyle üretilir (`SEC-18`).
- **Kararlar:** `PRD-06`, `SEC-14` (Open), `SEC-17`, `SEC-18`; ayrıntı `PROJECT_BRAIN` §9; S5, S6, S9.
- **Dosyalar:** `packages/core/src/auth.ts`, `authz.ts`, `users.ts`, `packages/shared/src/roles.ts`, `apps/web/src/server/session.ts`.
- **Sınırlar:** aynı e-posta birden çok kiracıda (T123); parola kurtarma yok (T163); refresh rotasyonu yok (T134).

### F-07 — Panel, stok listesi, kritik stok ve bildirim
- **İhtiyaç:** "bir sorun var mı?" sorusuna tek bakışta cevap.
- **Akış:** panel uyarılar → bugün → son hareketler; ürün bazlı `min_stock` eşiği; bildirim zili ve e-posta.
  Kritik: 0 < stok ≤ eşik; "Stok yok": stok ≤ 0, ayrı panel kartı ve "Sadece stok yok" süzgeci; zil,
  kritik sayılar ve kritik stok e-postası stok yok ürünlerini saymaz. Kural tek kaynakta
  (`packages/shared/src/stock-levels.ts`, `packages/core/src/stock-rules.ts`). Yeni ürünün eşiği 3
  (yalnız yeni ürünler); çalışan eşiği ürün sayfasındaki dar formdan değiştirir (`PRD-25`; T244,
  manuel kabul bekliyor).
  "Toplam stok" kartı (T256, 2026-11-28; `56a339e`, CI #159): ürün çeşidinden bağımsız toplam miktar,
  birime göre ayrı (adet ile kg toplanmaz; yalnız adetli ürün varsa tek toplam, öteki birimler
  kartın alt satırında). Kaynak `current_stock` (depolar + atanmamış = ürün toplamı, mükerrer yok;
  transfer değiştirmez), arşivli ürün hariç, eksi stok gerçek değeriyle; miktar olduğu için çalışana
  da açık. Core `dashboardSummary().stockTotals`; Kategoriler sayfasının `totalQty`'siyle aynı
  birleşim. Kanıt `stock.test.ts` "panelde toplam stok", `transfers.test.ts` "göstergeler", e2e
  `prd26-dosyadan-aktar`. Manuel kabul bekliyor: karışık birimler ve adetsiz (yalnız kg, metre
  ya da litre) işletme (TODOS T256).
  Listeden fiyat güncelleme (T260, Geliştiriliyor): alış ve satış hücresi düz metin; fiyata, kalem
  simgesine ya da eksik fiyat simgesine tıklanınca hücre içi form (Kaydet, İptal, fiyat varsa onaylı
  "Fiyatı kaldır"). Yalnız düzenlenen alan `updateProduct`'a gider (yetki `product:update`, fiyat
  geçmişi `FORM`, değer `PRC-12`); stok ve hareket değişmez. 0 ₺ geçerli, boş giriş kaydedilmez,
  kaldırma `NULL` yazar. Kayıttan sonra sayfa yerinde yenilenir (arama, süzgeç, sayfa korunur).
  "Fiyatı eksik" süzgeci: alış ya da satış `NULL`; ekran ve Excel aynı koşul; `price:read` ister
  (INV-10), çalışan ne süzgeci ne fiyatı ne düğmeyi görür. Kanıt `missing-price.test.ts`,
  `stok/actions.test.ts`, e2e `t38-kritik-akislar`.
  Listeden hızlı stok işlemi (T262 Aşama 2, Geliştiriliyor; `PRD-27`): Stok hücresindeki miktar ve
  yanındaki simge (`movement:create`; arşivli üründe yok) pencereyi açar: masaüstünde ortada,
  mobilde alttan panel (`stok/stock-quick.tsx`, `body`'ye portal; Escape, arka plan ve kapat
  düğmesi kapatır, odak düğmeye döner). İçerik ürün sayfasının Stok sekmesindeki `StockOperation`
  (F-03): giriş, çıkış, yöneticiye sayım; aynı eylemler, yeni yazma yolu yok. Açılışta
  `loadStockOperation` ürün adı, mevcut stok, depo miktarları, sayım engeli, fiyatlar (yalnız
  `price:read`) ve sunucuda üretilen idempotency anahtarını getirir. Başarıda pencere kapanır, liste
  yerinde yenilenir (arama, süzgeç, sayfa korunur); hatada pencere ve girdi kalır. Kayıt sürerken
  pencere kapanmaz: kapanıp yeniden açılsaydı yeni anahtarla aynı hareket ikinci kez yazılabilirdi.
  Kanıt
  `server/stock-operation.test.ts`, e2e `t262-urun-sekmeleri`.
  Yazarken arama (T258, Geliştiriliyor; yerelde, commit yok): arama alanı yazma durduktan 300 ms
  sonra adresi `router.replace` (`scroll: false`) ile değiştirir; sorgu sunucuda aynı
  (`listStock`, `DAT-11`). Adres formun o anki değerlerinden kurulur (süzgeçler korunur, sayfa
  sıfırlanır), en az karakter sınırı yok, odak alanda kalır. Enter, Filtrele ve JavaScript'siz
  GET formu aynı. Bekleyen arama gönderimde, sayfadan ayrılınca ve adres dışarıdan değişince
  (Temizle, geri tuşu) iptal olur; form adresten yeniden doldurulur (`stok/search-field.tsx`).
  Barkodla arama yok (T211). Kanıt e2e `t258-anlik-arama`.
  Panel düzeni (`DAT-40`, S8a–S8c): her kullanıcı kendi panelinde özet kartlarını gizler, gövde
  ve ray kartlarını gizler ya da geniş yapar; sıra sabit, sürükle-bırak yok; koyu bant sabit.
  "Paneli düzenle" (`/panel?duzenle=1`) yerinde düzenleme açar: taslak yalnız Kaydet'te yazılır
  ("Varsayılana dön" dahil), kayıt sürerken ikinci gönderim yok, hata olursa taslak kalır, kart
  içeriği `inert`. Düzen yetki vermez (fiyat kartı `price:read`'e bağlı). Açılış ve kart
  animasyonları `UX-11`; düzenlemede yeniden oynamaz. Kanıt `dashboard-layout.test.ts`,
  `panel-layout.test.ts`, e2e `s8-panel-duzeni`, `s8c-panel-duzenleme`.
- **Neden böyle:** yönetici önce sorunu görmeli, sonra tabloyu; tasarım ilkeleri `PROJECT_BRAIN` §13.
- **Dosyalar:** `apps/web/src/app/(panel)/panel/`, `stok/`, `apps/web/src/components/alert-bell.tsx`,
  `components/badge.tsx`, `urunler/[id]/` (eşik formu), `packages/core/src/products.ts`
  (`setProductThreshold`); panel düzeni `panel/panel-layout.tsx`, `panel/panel-editor.tsx`,
  `packages/core/src/dashboard-layout.ts`, `packages/shared/src/dashboard.ts`.
- **Sınırlar:** push bildirimi yok; tükenme tahmini ertelendi (T179). Panel ve kategori değeri
  yalnız alış fiyatı bilinen ürünleri topluyor, fiyatı olmayan stoklu ürün sayısını gösteriyor
  (`PRC-12`; `7fe8770`, T221). Stok listesi yalnız toplamı gösteriyor; depo dağılımı ürün
  sayfasında (T219). Depolu işletmede artı atanmamış stoklu ürün listede "Depoya atama bekliyor"
  rozeti alır, "Sadece depoya atama bekleyen" süzgeciyle bulunur; Excel aynı koşulu kullanır
  (`awaitingAssignmentCondition`); açıklama yetkiye göre (`PRD-23`; T221, manuel kabul bekliyor).
  Ölçüm (20.000 ürün, 98.000 hareket, 2026-11-05): ilk sayfa 66 → 84 ms, süzgeç ~160 ms.

### F-08 — Raporlar ve Excel dışa aktarma
- **İhtiyaç:** muhasebeciye ve yöneticiye Excel.
- **Akış:** `core/excel.ts`, `exports.ts`; büyük dışa aktarma iş kuyruğunda. Excel saatleri Europe/Istanbul.
- **Neden böyle:** muhasebeci Excel ile çalışır; hücre saatleri sabit Europe/Istanbul çünkü sunucu UTC
  olabilir. Stok raporunun başlıkları içe aktarmayla uyumlu: rapor düzenlenip geri yüklenebilir.
- **Dosyalar:** `packages/core/src/excel.ts`, `exports.ts`, `apps/web/src/app/(panel)/raporlar/`.
- **Sınırlar:** saat dilimi politikası yok (T122, `DAT-16` Open); büyük export bellekte (T138).

### F-09 — Arka plan işleri, cron, e-posta ve sistem sağlığı
- **İhtiyaç:** sessiz arızayı (defter ayrışması, çürüyen iş, hareketsizlik) görünür kılmak.
- **Akış:** `/api/cron` (`CRON_SECRET`) kiracı başına işleri planlar ve kuyruğu işler; `/api/v1/health`.
- **Neden böyle:** ayrı işçi süreci yok (monolit); iş kuyruğu tabloda, başarısız iş satır olarak
  görünür kalır. Sorun yoksa e-posta gitmez: gürültü yapan alarm, alarmı öldürür.
- **Kararlar:** `OPS-09`, `OPS-02` (Open); `PROJECT_BRAIN` §10; S16.
- **Dosyalar:** `packages/core/src/cron.ts`, `jobs.ts`, `mail.ts`, `health.ts`, `apps/web/src/app/api/cron/`.
- **Sınırlar:** gün sonu raporu yanlış gün (T121); kalıcı FAILED alarmı (T126); harici izleme yok (T129).

### F-10 — Telefonla barkod okutma köprüsü (pilot)
- **İhtiyaç:** USB okuyucu yokken telefon kamerasıyla okutmak.
- **Akış:** QR ile eşleşme; telefon yalnız barkod metnini laptoptaki `/hareket` akışına taşır;
  stok yalnız laptopta Kaydet'le değişir. Oturum süreç belleğinde.
- **Neden böyle:** telefon giriş yapmadan eşleşiyor, bu yüzden yetkisi en dar tutuldu: yalnız barkod
  metni taşır, ürün/fiyat/stok almaz. Süreç belleği ve polling, pilot için DB tablosu ya da
  WebSocket açmadan en basit çalışan yol.
- **Teknoloji:** barcode-detector + zxing-wasm (tarayıcıda); laptop salt okunur polling.
- **Kararlar:** `PRD-12`, `ARC-14`; S18. `ENABLE_PHONE_SCANNER` varsayılan kapalı.
- **Dosyalar:** `apps/web/src/server/scan-sessions.ts`, `apps/web/src/app/api/tara/`, `apps/web/src/app/tara/`.
- **Sınırlar:** yalnız tek süreçli `next start`; çok örnekli dağıtımda kapalı kalmalı (`ARC-14`); tünel bütün uygulamayı açıyor (T167).

### F-11 — Yerel yedek ve güvenli veritabanı sıfırlama
- **İhtiyaç:** geliştirme ve pilot laptopunda veriyi kaybetmeden yedek almak ve sıfırlamak.
- **Akış:** `pnpm db:backup` → doğrulanmış döküm (içindekiler + tam okuma + SHA-256), son 14;
  `--status` durum. `pnpm db:reset` volume adıyla onay ve izole inceleme ister.
- **Neden böyle:** döküm yalnız doğrulamadan sonra son adını alır, yarım döküm "yedek var"
  yanılgısı doğurmasın; `pg_restore --list` kesik arşivi geçirdiği için tam okuma şart. Silme
  geri alınamaz olduğu için reset önce durdurur, sonra izole inceler.
- **Teknoloji:** Docker CLI kabuksuz çağrılır, döküm akışla yazılır (ikili veri bozulmasın).
- **Kararlar:** `OPS-10`, `OPS-11`; S12, S20.
- **Dosyalar:** `packages/db/src/backup.ts`, `backup-policy.ts`, `db-reset.ts`, `docker.ts`, `cli-entry.ts`.
- **Sınırlar:** yalnız yerel Docker; bulut veritabanının yedeği değildir. Geri yükleme tatbikatı (WS-1.4)
  ve zamanlama (WS-1.3b) yok; T190, T197–T199.

### F-14 — Windows tek tıkla başlatma (`BASLAT.bat`)
- **İhtiyaç:** yerel uygulamayı terminal açmadan, çift tıklayarak başlatmak.
- **Akış:** kendi klasörüne geçer → Node 22–24 denetimi → `packageManager`'daki pnpm sürümü yoksa
  `npm install -g` ile kullanıcı hesabına kurar → `pnpm demo` (F-02/F-03'ün veritabanını hazırlar,
  sunucuyu açar) → adres `http://localhost:3000`. Hata olursa Türkçe mesaj, pencere açık kalır,
  çıkış kodu korunur.
- **Neden böyle:** kurulum adımları tek yerde (`scripts/demo.mjs`); başlatıcı yalnız onun
  çalışacağı ortamı denetler. `--seed` ve `db:reset` bilerek yok, ikisi de veri siler. Demo, `.env`
  uzak bir veritabanını gösterirse hiçbir adımı uygulamadan durur.
- **Dosyalar:** `BASLAT.bat`, `scripts/demo.mjs`, `.gitattributes` (`.bat` her checkout'ta CRLF).
- **Sınırlar:** yalnız geliştirme ve demo; gerçek işletme verisi olan bir bilgisayarda yerel
  veritabanına migration uygular (pilot için `OPS-11` geçerli). Docker Desktop ve Node.js
  otomatik kurulmaz; açık değilse demo nedeni yazar.

---

## Planlanan özellikler

### F-12 — B2B tedarikçi verisi V1 (Geliştiriliyor: Dilim 1 bitti ve kabul edildi, Dilim 2 bekliyor)
- **İhtiyaç:** tedarikçilerin ürün, fiyat ve stok bilgisini elle yeniden yazmadan görmek;
  aynı ürün için tedarikçileri güncel fiyat ve stokla karşılaştırmak.
- **Onaylı ürün kararları:** `PRD-14`, `PRD-15`. Özetle: bir ürün birden çok tedarikçiye
  bağlanabilir; yenileme "Verileri Getir" (Önizle → Kaydet) ile; fiyat ve stok değişimleri tek
  tek onaylanmaz; tedarikçi verisi ürün kartının fiyatlarını ve fiziksel stoğu değiştirmez,
  hareket üretmez; V1'de sipariş ve otomatik periyodik senkron yok.
- **Akış:** dosya (.xlsx/.csv ya da JSON sözleşmesi = "örnek API verisi") → `parseSupplierFile`
  (dosya düzeyi kontrol, ham hücreler) → `normalizeSupplierRows` (tedarikçinin varsayılan
  koşulları, satır doğrulaması) → `previewSupplierRefresh` (yenilemenin aynısı, transaction geri
  alınır) → `refreshSupplier` (tedarikçi satırı `FOR UPDATE`; barkodla eşleşme; tek SQL'de fark
  → `supplier_price_changes`, sonra `supplier_items` upsert). Elle eşleştirme `bindSupplierItem` /
  `ignoreSupplierItem`; karşılaştırma `listProductOffers`; ayarlar `updateSupplier`.
- **Ekranlar (yalnız yönetici):** `/tedarikciler` liste ve ekleme. `/tedarikciler/[id]`: ayarlar,
  "Verileri Getir" (dosya → önizleme: okunan ve okunmayan sütunlar, sayılar, ilk 10 satır, hatalı
  satırlar → kaydet), eşleşme bekleyenler (ürün ara → bağla, yok say), son fiyat değişimleri,
  süzgeçli kalem tablosu. Ürün sayfasında "Tedarikçi fiyatları" bölümü: koşul gruplarına göre
  teklifler, belirsiz miktarlılar ayrı.
- **Kurallar:**
  - Tablo dosyasında başlık, zorunlu sütunları taşıyan ilk satırdır (ilk 20 satır; F-02 ile ortak
    kural). Dosyanın tamamı reddedilir: başlık yok, zorunlu sütun yok (Ürün Adı, Fiyat ve Tedarikçi
    Kodu ya da Barkod), aynı alana iki sütun, en fazla 5.000 satır aşıldı, veri satırı yok.
    Geçersiz satır yalnız kendisi atlanır ve listelenir. Metin stok satırı reddetmez.
  - Belirsiz Türkçe sayı ("1.234", `DAT-20`): fiyat ya da fiyat miktarında satır hatası, stokta
    satır kalır ve stok boş bırakılıp "belirsiz" notu düşülür. Excel'in sayı hücresi belirsiz değil.
  - Değerler kesilmez: uzun kod, ad, marka ya da barkod o satırda Türkçe hata olur; önizleme ve
    kayıt aynı kuralı (`supplierFeedItemSchema`) kullanır. Okunmayan sütunlardan en fazla 200 ad
    listelenir, 200 karakteri aşan ad "…" ile kısaltılır, kalanın sayısı söylenir
    (`SUPPLIER_IGNORED_COLUMN_LIMIT`, `SUPPLIER_HEADER_LIMIT`; ayrıştırıcı ve kayıt şeması ortak).
  - "Koli İçi Adet" ve "KDV" (oran) sütunları okunmaz; tablo dosyasında tarih okunmaz (`DAT-16`).
  - Otomatik eşleşme yalnız aktif barkod ve arşivlenmemiş ürünle; elle bağlama ve yok sayma
    yenilemede korunur. Fiyat miktarı yalnız açık beyandan; koli barkodu miktar üretmez (`PRD-15`).
  - Dosyada olmayan kalem değişmez ve işaretlenmez; hata olursa hiçbir şey yazılmaz (`DAT-19`).
  - Geçmişte üç tür: fiyat değişimi (yön ve yüzde), koşul değişimi ve miktar belirsiz (ikisinde
    yön ve yüzde yok). Kural veritabanında, üretilen sütunla (ADR-006).
  - Karşılaştırma grubu: para birimi + KDV + fiyat türü + bilinen miktar; "en düşük" yalnız
    birden çok teklifli grupta. Belirsiz miktar ayrı ve sırasız.
  - Göstergelerin zaman sınırı yok: "En düşük fiyat" teklif grubun en ucuzu olduğu sürece görünür;
    artış/azalış rozeti kalemin son değişimini gösterir ve sonraki değişimde güncellenir (kullanıcı
    onayı, UAT 2026-10-22). Ürün sayfasında son değişimin tarihi yok (T215).
  - Tedarikçi ayarlarını düzenlemek yalnız sonraki yenilemeleri etkiler; kalemler ve fiyat
    geçmişi geriye dönük değişmez (`PRD-16`).
  - Önizlenen dosya kayıtta tarayıcıdan geri gönderiliyor. Çözümlenmiş hâli
    `SUPPLIER_SAVE_BLOB_LIMIT`'i (3,5 MB) aşarsa kayıt düğmesi kapanır ve "dosyayı bölün" denir;
    sunucu da aynı sınırı uygular. Ölçüm `CURRENT_STATE`'te.
  - Tedarikçi eylemlerinde beklenmeyen hata içeriği dökülmeden loglanır (`logUnexpected`,
    `safeErrorQuery`; T204).
- **Teknoloji:** F-02'nin dosya okuyucusu (`readSheet`, `normalizeHeader`, `parseTurkishNumber`);
  ayrı sütun eş ad tablosu. Yeni bağımlılık yok. Tedarikçi fiyatı NUMERIC(14,4), metin olarak döner.
- **Kararlar:** `PRD-14`, `PRD-15`, `DAT-19`, ADR-006.
- **Dosyalar:** `packages/shared/src/suppliers.ts`, `schemas.ts`, `roles.ts`
  (`supplier:read`, `supplier:manage`: yalnız yönetici); `packages/db/src/schema.ts`,
  `migrations/0012_suppliers.sql`; `packages/core/src/supplier-feed.ts`, `suppliers.ts`.
  `apps/web`: `app/(panel)/tedarikciler/` (`page.tsx`, `supplier-form.tsx`, `[id]/page.tsx`,
  `[id]/actions.ts`, `[id]/refresh-wizard.tsx`), `app/(panel)/urunler/[id]/supplier-offers.tsx`,
  `components/supplier-price.tsx`, `components/count-tile.tsx`, `server/safe-log.ts`,
  `server/config.ts` (`SUPPLIER_SAVE_BLOB_LIMIT`).
- **Kabul kriterleri:**
  - "Verileri Getir" sonrası tedarikçi fiyatı ve stoğu güncel; değişmeyen fiyat geçmiş satırı üretmez.
  - Değişen fiyatta önceki ve yeni değer ile artış/azalış görünür.
  - Ürün kartının alış/satış fiyatı, `current_stock` ve hareket sayısı değişmez.
  - Para birimi, vergi ya da fiyat türü farklı fiyatlar doğrudan karşılaştırılmaz, ayrı gösterilir.
  - Kiracı izolasyonu (INV-4) korunur; tedarikçi fiyatı alış fiyatı niteliğinde olduğu için
    varsayılan olarak çalışana gitmez (INV-10; aksi ürün kararı ister).
  - Sağlayıcıdan bağımsız model, dosya kaynağı ve örnek API verisiyle doğrulanır.
  - 1a kanıtı: `suppliers.test.ts`, `supplier-feed.test.ts`, `schema-sync.test.ts`,
    `rls.test.ts` (gerçek PostgreSQL, `stok_app`).
  - REVIEW B1/B2 kanıtı: `supplier-feed.test.ts` (CSV, XLSX, JSON: önizleme ile kayıt aynı
    sınıflandırır), `actions.test.ts` (uzun değerli dosya kaydediliyor), e2e "uzun adlı kalemde
    ürün arama" (150 ve 300 karakterlik adda hata ekranı yok).
  - 1b kanıtı: `tedarikciler/[id]/actions.test.ts` (önizleme yazmaz, kayıt, bozuk ya da büyük
    blob, çalışan reddi), `safe-log.test.ts`, `e2e/b2b-tedarikci.spec.ts` (yönetici akışı;
    çalışanın menüsünde, adresinde ve ürün sayfasının HTML'inde tedarikçi fiyatı yok; 390 px'te
    yatay kayma yok).
  - Kullanıcı kabul testi (Dilim 1, 2026-10-20…22, yerel demo kiracısı, kullanıcı elle + salt okunur
    DB doğrulaması): 10/10 senaryo geçti, kanıtlanmış yeni teknik hata yok; Dilim 1 kabul edildi.
    Yukarıdaki kriterler elle sınandı; kiracı izolasyonunda başka kiracının tedarikçi adresi 404, boş
    liste veri katmanında (`stok_app` + RLS) doğrulandı. UAT'de elle denenmeyenler: JSON kaynağı,
    `PRD-16` koşul değişimi, 390 px mobil; kanıtları yukarıdaki otomatik testler. Özet `CURRENT_STATE`.
- **Sınırlar:** tedarikçi arşivleme ve silme yok. Fiyat geçmişinin saklama süresi kararsız.
  Noktalı ama virgülsüz sayı ("1.234") ondalık okunur (F-02 ile aynı `parseTurkishNumber`;
  T205). Önizleme yanıtı ve kayıt isteği blob kadar veri taşıyor (5.000 uzun satırda ~3,6 MB).
  Tam 4 MB'lık dosya genel hata ekranına düşüyor (T208).
- **Açık sorular:** ilk gerçek sağlayıcı (seçilmedi); tedarikçi kataloğundan işletmeye yeni ürün
  açılıp açılmayacağı (V1'de yok); fiyat geçmişinin saklama süresi.
- **İşler ve sıra:** T200 Dilim 1a (çekirdek, `9d4bc8c`) ve 1b (ekranlar, eylemler, e2e,
  `667512a`) bitti, UAT'de kabul edildi (2026-10-22). Sıra (kullanıcı kararı 2026-10-22): T171,
  sonra T201 (gerçek tedarikçi API'si, gizli bilgi; gerçek sağlayıcı seçilmeden genel entegrasyon
  iddia edilmez), sonra Dilim 2 (kod eşitliğinden kullanıcı onaylı eşleşme önerisi, genel
  karşılaştırma listesi, tedarikçi dosyası şablonu indirmenin kapsam değerlendirmesi). UX
  iyileştirmeleri: T210, T212–T215. Sonraki sürüm T202 (B2B sipariş), T203 (otomatik
  periyodik senkron). T53 (bizim sunduğumuz REST) ayrı iştir.

### F-13 — İnternetten erişilebilir test ortamı (Geliştiriliyor)
- **İhtiyaç:** uygulamayı localhost dışında, HTTPS ve gerçek bir alan adıyla denemek.
- **Kapsam:** ilk hedef giriş, ürün yükleme (F-02) ve stok hareketlerinin (F-03) çevrim içi çalışması.
- **Kararlar:** `OPS-12` (test ve üretim ayrı; teste gerçek müşteri verisi girmez); barındırma
  seçimi `OPS-01` (Open; aday Vercel + Supabase); kurulum adımları `docs/uretim-runbook.md`.
- **Kabul kriterleri:** HTTPS alan adından giriş, ürün aktarma ve hareket; uygulama `stok_app`
  rolüyle ve RLS altında; yalnız sentetik veri; sağlık ucu 200.
- **Sınırlar ve önkoşullar:** internete açılmadan önce Supabase fonksiyon yetkileri (T124);
  telefon köprüsü çok örnekli dağıtımda kapalı (`ARC-14`); cron planı (`OPS-02`); UTC sunucuda
  gün sınırı kayar (T122); bulut veritabanının yedeği sağlayıcının yedeğidir, yerel `db:backup`
  değildir, tatbikat T129.
- **Uygulanan:** AWS Lightsail adayı için Docker imajı ve production compose (S1, `4472fa5`) ile
  log döndürme (S4.0, `f64e716`); yerelde boş volume'le doğrulandı (runbook "L"). Kullanıcı
  bildirimi (2026-11-02): uygulama Lightsail'de çalışıyor; çalışan commit doğrulanmadı; otomatik
  şifreli S3 yedeği sürüyor, tamamlanmadı. Güncel dağıtım (2026-11-29, kullanıcı bildirimi):
  `94e0f3d`; yedek, geri yükleme testi ve geri dönüş imajı `CURRENT_STATE` "Deploy"da.
- **İşler ve sıra:** T144, B2B V1'in ilk BUILD diliminden sonraki yakın adım (B2B'yi geciktirmez);
  üretim ayrı iş T42.

### F-15 — Envanteri Güncelle: depo bazlı envanter dosyası ve tek dosyayla ilk kurulum (Geliştiriliyor: Dilim 1–4 kabul edildi 2026-11-03)
- **İhtiyaç:** işletmenin envanter raporunu depo başına yükleyip yalnız o deponun miktarlarını
  güncellemek; ilk kurulumda ürünleri, depoları ve stokları binlerce ürünü elle girmeden tek
  dosyayla oluşturmak; toplam stoğu doğru görmek.
- **Onaylı ürün kararları:** `PRD-17` (çok depo, eski stok, Atanmamış Stok), `PRD-18` (Envanteri
  Güncelle ile Stoğa Ekle ayrımı, tekrar yükleme, ilk kurulum), `PRD-19` (barkod isteğe bağlı),
  `PRC-12` (değer). Örnek: Depo 1 = 10, Depo 2 = 20; Depo 1 dosyasında 5 → Depo 1 = 5, Depo 2 = 20,
  toplam 25.
- **Dosya:** gerçek başlıklar `Malzeme Türü`, `Malzeme Kodu`, `Malzeme Açıklaması`, `Ambar`,
  `Envanter Miktarı`, `Birim`, `Ortalama Değer`, `Envanter Tutarı`, `Envanter Tutarı (RD)`. Her
  satırda zorunlu: `Malzeme Kodu`, `Envanter Miktarı`, `Ambar`; yeni üründe ayrıca `Malzeme
  Açıklaması` ve tanınan `Birim`. Başlığın üstünde rapor satırları olabilir (F-02 ile ortak kural).
  Kritik sütun eksikse dosya sessizce geçilmez. `Ambar` arayüzde
  "Depo". Fiyat sütunları okunmaz, sunucuya gitmez. Testte yalnız aynı biçimde sentetik dosya.
- **Uygulanan (Dilim 1, `50b6dd9`, T217):** yalnız veri modeli ve hareket kapısı (F-03):
  `depots`, `depot_id`, `import_run_id`, sunucuya özel envanter seçeneği (`DAT-24`), ürün kimliğiyle
  hareket, barkodsuz ürün çekirdekte.
- **Uygulanan (Dilim 2–4, 2026-10-27…28; kabul 2026-11-03):** envanter dosyası çekirdeği
  (`a09157d`, T218; migration 0015, `inventory-file.ts`, `inventory-import.ts`); Stok → Envanteri
  güncelle ekranı ve ürün sayfasında salt okunur depo dağılımı (`f9a8bef`, T219;
  `apps/web/src/app/(panel)/stok/envanter/`); harekette depo seçimi ve Atanmamış Stok (`1b759a6`,
  T220, F-03). Depo bugün yalnız envanter dosyasıyla açılıyor (elle açma/arşiv T226).
- **Uygulanan (T232, 2026-11-05, `development`; kullanıcı kabulü 2026-11-05; dağıtılmadı):** ürün sayfasında "Stoğu düzelt
  (sayım)" bölümü (`PRD-20`): yönetici depo seçip sayılan miktarı girer, kaydetmeden önce
  "mevcut → hedef, fark" görünür; kapı `DAT-24` (deposuz işletmede hedef toplam stok). Sayfa
  açıldıktan sonra stok değiştiyse düzeltme yazılmaz; aynı form iki kez gönderilirse tek hareket.
  Dosyalar `apps/web/src/app/(panel)/urunler/[id]/page.tsx`, `stock-adjust.tsx`; testler
  `depots.test.ts` "deposuz envanter düzeltmesi", e2e `t232-stok-duzeltme.spec.ts`.
- **Akış (onaylı PLAN 2026-10-27; Dilim 2–3'te uygulandı):** T171 hattı (`ARC-15`) ikinci aktarım türüyle →
  önizleme: değişecek (eski → yeni), değişmeyecek, yeni ürün, yeni depo, hata, belirsiz eşleşme,
  depoya atama bekliyor → onay (aynı içerikte "Bu yeni bir sayım", sunucuda zorunlu) → parça parça
  uygulama: yeni ürün stok kodu başına bir kez (barkodsuz, fiyatsız) ve depo, sonra fark hareketi
  `createMovement`'ın envanter seçeneğiyle (`import_run_id` dolu) → rapor. Ekran Stok menüsünde,
  yalnız yönetici; ürün sayfasında salt okunur depo dağılımı.
- **Kabul kriterleri:** taze kiracıda tek dosya ürünleri, depoları ve stokları oluşturur; kısmi
  depo dosyası diğer depoları korur; dosyada olmayan ürün değişmez ve bu kullanıcıya söylenir;
  belirsiz eşleşme ne eşleştirilir ne oluşturulur; fiyat hiçbir yere yazılmaz; aynı aktarımın
  tekrarı 0 yeni hareket yazar; aynı içerik uyarı verir; önizlemeden sonra değişen stok `Çakışma`
  olur; boş miktar, boş `Ambar` ve negatif miktar satır hatasıdır; çalışan ekranı açamaz; defter
  = projeksiyon.
- **Uygulanan (T223, 2026-11-05, `development`; kullanıcı kabulü bekliyor; dağıtılmadı):** ürün
  sayfasında "Atanmamış stoğu depoya ata" (`PRD-21`): yönetici hedef depoyu ve miktarı (varsayılan
  tamamı) seçer, kaydetmeden önce iki kova ve değişmeyen toplam görünür. Kapı `transferStock`
  (`DAT-26`, `DAT-27`; migration 0016). Tam atamadan sonra "Stoğu düzelt" açılır. Dosyalar
  `urunler/[id]/page.tsx`, `assign-form.tsx`; testler `transfers.test.ts`, e2e
  `t223-depoya-atama.spec.ts`. Manuel kabul ertelendi; T233'le birlikte yapılacak.
- **Uygulanan (T233, 2026-11-05, `development`; manuel kabul bekliyor; dağıtılmadı):** ürün
  sayfasında "Depolar arası transfer" (`PRD-22`): yönetici artı stoklu bir kaynak depo, ondan
  farklı bir hedef depo ve miktarı seçer; kaydetmeden önce iki depo ve değişmeyen toplam görünür. Aynı kapı `transferStock` (`DAT-27`), yeni migration yok. Kaynak
  yeterliliği yalnız kaynak depoda, ürün kilidi altında. Dosyalar `urunler/[id]/page.tsx`,
  `transfer-form.tsx`, `packages/shared/src/schemas.ts` (not öneki ve payı form ile sunucu için tek
  yerde); testler `transfers.test.ts` (T233 bölümü), e2e `t233-depo-transferi.spec.ts`.
- **Uygulanan (`PRD-26` Dilim 2, 2026-11-28; `b370dfd`, CI #156):** Envanteri Güncelle stok, ürün
  bilgisi ve fiyatı birlikte güncelliyor.
  - Gerekli sütun yalnız Malzeme Kodu. Envanter Miktarı yoksa yalnız ürün bilgisi ve fiyat; Ambar
    sütunu okunmaz. Boş miktar stoğu değiştirmez (K4), 0 sıfırlar.
  - Ürün alanları Malzeme Açıklaması, Kategori, Marka, Görsel URL, Kritik Seviye; Birim ve barkod
    değişmez (K5). Fiyat yalnız açık "Alış Fiyatı" / "Satış Fiyatı" sütunlarından, ürün aktarımının
    seçenek, önizleme kimliği ve sunucu onayıyla (`PRC-16`); geçmiş `INVENTORY_IMPORT` kaynağıyla
    kayda bağlı. Ortalama Değer ve Envanter Tutarı okunmaz.
  - Ürün adımı ürün aktarımının kendisi (`previewImport`, `applyProductStep`): boş hücre, kuruşa
    yuvarlama, kira ve sürüm şartı aynı. Kodun satırlarındaki çelişmeyen dolu bilgiler birleşir;
    çelişen bilgi kodun bütün satırlarını hatalı yapar. Değişmeyen ürün yazılmaz. Ürün önizlemeden
    sonra değiştiyse satır `Çakışma`, stok da yazılmaz.
  - Depo ortak kuraldan (F-02, `depot-keys.ts`): boş Ambar deposuzda toplam, tek depoda o depo, çok
    depoda stok değişmez ve önizleme listeler. Atanmamış stoklu üründe ürün güncellenir, stok satırı
    yazılmaz.
  - Kesinti: hareket varsa `DONE`; ürün adımlı satırda sürüm aynıysa yeniden dene, değiştiyse
    `Belirsiz`. Stoğa dokunmayan dosyada "yeni sayım" sorusu yok (içerik izi yok).
  - Ekranda fiyat kutuları ve onay penceresi (Dilim 3); ikisi de varsayılan kapalı.
  - Kanıt `inventory-update.test.ts`, `inventory-runs.test.ts` (gerçek PostgreSQL, `dogrula`).
- **Ekran (`PRD-26` Dilim 3, 2026-11-28; `cab08f8`, CI #157):** Mal Kabul (F-02) ve Envanteri
  Güncelle tek "Dosyadan aktar" ekranında (`/urunler/aktar`, `transfer-screen.tsx`). Varsayılan
  tür yok; tür seçilmeden dosya seçilemez, yüklemeden sonra tür kilitli. `/stok/envanter` ve
  `?tur=envanter` türü seçili açar; stok sayfasında tek "Dosyadan Aktar" butonu. Envanteri
  Güncelle'de bağımsız alış ve satış fiyatı kutuları (varsayılan kapalı), "mevcut → yeni" örnekleri
  ve ikinci onay penceresi Mal Kabul'ün bileşenleri (`usePriceApproval`, `PriceOptionsPanel`,
  `PriceConfirmDialog`); Mal Kabul'de aynı içerik onay kutusu (`confirmRepeat`). Önizlemede dört ana
  kutu her zaman, ikincil kutular yalnız değeri sıfırdan büyükse. Gelen Miktar seçim kutusu ve sütun
  eşleştirme yok (T229). Yetki aynı: ekranda yalnız yapılabilen tür görünür; kural core'da. Kanıt
  e2e `prd26-dosyadan-aktar.spec.ts`, web `stok/envanter/actions.test.ts`.
- **Sınırlar:** deposu bilinmeyen eski stoğu olan ürünün envanter satırı yazılmaz ve ürün
  sayfasından düzeltilemez; önce depoya atanır (T223). Eksi atanmamış stok atanamaz (T239);
  dosyada olmayan stoklu ürün sayısı gösterilmez ve ERP çıktısının sıfır satırları atlama riski
  açık (T227; ERP sıfırı boş hücreyle yazıyorsa o stok artık eski değerde kalır, doğrulanmadı);
  manuel sütun eşleştirme yok (T229);
  depo silme ya da arşivleme yok (T226); ERP açıklaması uygulamada düzeltilmiş adın üzerine yazılır
  (K5); sekme kapanırsa aktarım durur (`ARC-15`).
- **Kabul durumu:** manuel kabul testi 2026-11-03, U0–U12 13/13 geçti (kullanıcının testi; izole
  `stok_uat`, taze sentetik kiracı; 22.006 üründe defter = projeksiyon). Sapmalar: girişte görünen
  Atanmamış Stok seçeneği (T236) ve eski depo uyarısı (T237); ikisi de `development`'ta düzeltildi,
  manuel kabul bekliyor.
- **İşler ve sıra:** Dilim 1–4 (T217–T220) bitti; değer dürüstlüğü (T221'in değer kısmı) kodda.
  Dilim 6 (T222) test notu bekliyor. Tek ürün sayım düzeltmesi (T232) kabul edildi. Eski stoğun
  depoya atanması (T223), depolar arası transfer (T233), stok listesinde "Depoya atama bekliyor"
  rozeti ve süzgeci (T221), aktarım önizlemesinde devrin deposu (T234) ve T236/T237 geliştirildi;
  manuel kabulleri birlikte yapılacak. T224 ve T225 `PRD-26` ile kapandı.
  Tehdit ve korumalar `SECURITY_MODEL` S22.

### F-16 — Excel ile kontrollü alış ve satış fiyatı güncellemesi ve fiyat geçmişi (Uygulandı; geçmiş ekranı T255)
- **İhtiyaç:** fiyatları dosyayla toplu ve bilerek güncellemek; yanlış bir dosyanın eski fiyatları
  geri dönülmez biçimde silmesini önlemek; kimin, ne zaman, neyi neye değiştirdiğini görmek.
- **Onaylı ürün kararları:** `PRC-16` (seçenekler, ikinci onay, K1–K6), `DAT-29` ve ADR-009 (geçmiş
  modeli). `PRC-14` (boş hücre) ve `PRC-15` (kuruşa yuvarlama) aynen geçerli.
- **Sadeleştirme (2026-11-28, `PRD-26`):** Dilim 4 ve T225, iki işlem türlü tek aktarım ekranına
  (Mal Kabul, Envanteri Güncelle) dönüştü; dilimler TODOS T224'te. Dilim 5 (geçmiş ekranı) ertelendi.
  Dilim 0 (`0de4558`, T254), Dilim 1 (Mal Kabul çekirdeği, F-02; `4451283`, CI #155) ve Dilim 2
  (Envanteri Güncelle çekirdeği ve ortak depo kuralı, F-15; `b370dfd`, CI #156) yapıldı. Dilim 3
  (tek "Dosyadan aktar" ekranı, F-15 "Ekran") `cab08f8`, CI #157. T224 kapandı. Aşağıdaki
  Dilim 2'nin devir fiyatı kuralı artık mal kabulü hareketinde: birim fiyat ürün adımından sonraki
  alış fiyatı, seçilmemiş dosya fiyatı deftere girmez (K7); dosyadan devir yok.
- **Dilimler:** 1 geçmiş çekirdeği; 2 ürün aktarımı çekirdeği (seçenekler ve onay sunucuda, aktarım
  kaydında); 3 ürün aktarımı arayüzü (iki kutu, mevcut → yeni, ikinci onay penceresi); 4 Envanteri
  Güncelle (açık fiyat sütunları); 5 ürün sayfasında geçmiş (yönetici).
- **Uygulanan (Dilim 1, 2026-11-27; CI #149 yeşil):** migration 0017 `product_price_changes`
  (ürün ve kullanıcıya kiracıyla birleşik FK);
  `patchProduct` eski fiyatı satır kilidi altında okuyup yalnız değişen alanı aynı transaction'da
  yazıyor, `insertProduct` başlangıç fiyatını (eski değer boş) yazıyor; kaynak `FORM` (form),
  `PRODUCT_IMPORT` (ürün aktarımı), `INVENTORY_IMPORT` (envanter; bugün fiyatsız ürün açtığı için
  satır üretmiyor). Okuma `listProductPriceChanges` (`price:read`). Kullanıcı davranışı değişmedi:
  ürün aktarımı mevcut fiyatları bugünkü gibi güncelliyor; otomatik güncellemenin kaldırılması
  Dilim 2–3'te.
- **Uygulanan (Dilim 2, 2026-11-27; `839d680`, CI #150 yeşil):** migration 0018 (yalnız ekleme).
  - Seçenekler `updatePurchasePrices`, `updateSalePrices` önizlemede verilir ve aktarım kaydında
    saklanır; ikisi de varsayılan kapalı. Sütunu olmayan fiyat için açık seçenek
    `IMPORT_PRICE_COLUMN_MISSING`.
  - Her önizleme yeni bir `previewToken` üretir; PREVIEWED kayıt yeniden önizlenebilir.
    `beginImportRun` kilit altında seçeneklerin önizlemeyle aynı olmasını
    (`IMPORT_PRICE_OPTIONS_CHANGED`) ve açık seçenekte onayın bu token olmasını
    (`IMPORT_PRICE_UNCONFIRMED`) ister; onay anı `prices_confirmed_at`. DB CHECK
    `import_runs_price_confirmed_ck` onaysız açık seçenekli kaydın işlenmesini reddeder.
  - `applyRow` mevcut ürünün seçeneklerini düz parametreden almaz. Seçenekler satırı alan kira
    yenilemesinin (`renewLease`, kiracı + `RUNNING` + kira token'ı) ürettiği onay nesnesinden
    (`RunPriceGrant`, `run-grant.ts`, paket dışına açık değil) gelir. Onay anı yoksa ikisi de
    kapalı. Taklit nesne ya da başka kaydın onayı fiyatı kapalı bırakır. Aynı nesne kira
    token'ını taşır: ürün yazımı (`insertProduct`/`patchProduct` `guard`) transaction'ın ilk
    adımında önce ürün satırını `FOR UPDATE`, sonra kaydı `FOR SHARE` ile kilitleyip `RUNNING` ve
    token'ı doğrular (`leaseGuard`, `IMPORT_RUN_LEASE_LOST`); F-02 iptal kuralı. Bedeli 2.000
    satırda ~11 sn (M1, T224; kullanıcı kabulü).
    Seçilmeyen fiyat hücresi değerlendirilmez, hatalıysa satırı reddetmez; yalnız sayılır.
    Kullanılacak fiyat hatalıysa satır hatası (K5-a). Yeni ürün geçerli fiyatlarıyla açılır.
  - Devir: mevcut üründe alış seçeneği kapalıysa üründe kayıtlı alış fiyatıyla; dosyadaki
    seçilmemiş fiyat deftere girmez.
  - Önizleme fiyat türüne göre değişecek ürün sayısını, 0,00'a inenleri, seçeneği kapalı olduğu
    için uygulanmayan farkları ve örnek satırları (`priceSamples`) döndürür; notlar da bunu söyler.
  - Geçmiş satırı `import_run_id` ile aktarım kaydına bağlı (kiracıyla birleşik FK, kısmi indeks);
    `FORM` kaynaklı satır kayda bağlanamaz (CHECK). Fiyat geçmişine bağlı kaydın başlığı kalıcı
    saklanır; `DONE`/`CANCELLED` ise ham satırları 30 gün sonra silinir. Fiyatlı yeni ürün açan her
    aktarım da bu yüzden kalıcı başlık bırakır. `RUNNING` kalan bağlı kaydın satırları silinmez (T253).
  - Eski sürümün kaydı (`preview_token` boş): PREVIEWED kayıt başlamaz
    (`IMPORT_PREVIEW_OUTDATED`, yeniden önizleme ister); RUNNING kayıt bir sonraki parçada iptal
    edilir, işlenmiş satırlar korunur, sebep kayıt notlarına yazılır (`OUTDATED_RUN_NOTICE`).
  - Tek istekli `commitImport` mevcut ürünün fiyatına hiçbir seçenekle dokunmaz (onaylı kayıt
    yok); ekran bu yolu kullanmıyor.
- **Uygulanan (Dilim 3, 2026-11-27; `39b0391`, CI #152 yeşil):** Ürün Toplu Aktarma ekranı.
  - Önizlemede "Alış fiyatlarını güncelle" ve "Satış fiyatlarını güncelle" kutuları; ikisi de
    varsayılan kapalı. Sütunu dosyada olmayan kutu devre dışı ve sebebi yazıyor. Kutu değişince
    önizleme sunucuda yeniden hesaplanıyor; bu sırada kutular ve "Aktar" kapalı (`aria-busy`).
  - Açık seçenekte fiyat türüne göre değişecek ürün sayısı, 0,00'a inenler (vurgulu) ve ilk 50
    ürünün eski → yeni tablosu.
  - İkinci onay (K1: modal, K2: bir seçenek açıksa her zaman): sayılar, 0,00 uyarısı, "eski fiyatlar
    geçmişte kalır, toplu geri alma yok". Odak "Vazgeç"te, Tab pencere içinde, Escape ve arka plan
    kapatıyor, odak tetikleyen düğmeye dönüyor; dar ekranda alttan tam genişlik, düğmeler ≥ 48 px.
    Onay, gösterilen önizlemenin seçenekleri ve kimliğiyle gidiyor.
  - Onay reddedilirse (seçenek değişti, önizleme eski) "Önizlemeyi yenile" düğmesi; dosya yeniden
    yüklenmiyor.
  - Sonuç: uygulanan seçenekler ve GERÇEKLEŞEN fiyat güncellemesi (K3; `ImportRunProgress.priceUpdated`,
    aktarıma bağlı geçmişten, yalnız güncellenen ürünler, bitmiş aktarımda). Eski sürüm yüzünden
    durdurulan aktarımda sebep sonuç ekranında ve raporda (`stopReason`, K4).
- **Katman:** `packages/db/src/schema.ts`, migration 0017 ve 0018; `packages/core/src/products.ts`,
  `import.ts`, `import-runs.ts`, `run-grant.ts`; hata kodları `packages/shared/src/errors.ts`; sözlükler
  `packages/shared/src/prices.ts`; ekran `apps/web/src/app/(panel)/urunler/aktar/` (`wizard.tsx`,
  `actions.ts`, `page.tsx`).
- **Kabul kriterleri (Dilim 1):** değişmeyen fiyat satır üretmez; form, aktarım ve yeni ürün doğru
  kaynakla yazılır; düşen işlem (barkod çakışması, sürüm çakışması) ne fiyatı ne geçmişi değiştirir;
  eşzamanlı güncellemeler kopmayan bir zincir bırakır; UPDATE/DELETE reddedilir; kiracılar arası
  okuma ve yazma yok, başka kiracının ürün ya da kullanıcı kimliği DB'de reddedilir; çalışan
  okuyamaz; eski fiyatlar için satır yok. Dilim 2'nin ek kriterleri (aktarım bağlantısı, temizlik,
  süre ölçümü) TODOS T224'te. Kanıt `price-history.test.ts`
  (gerçek PostgreSQL, `dogrula`).
- **Kabul kriterleri (Dilim 2):** seçenekler bağımsız ve varsayılan kapalı; seçilmeyen fiyat ve boş
  hücre değişmez, `0` sıfıra indirir; açık seçenek onaysız, başka token'la ya da değişmiş
  seçenekle başlamaz; onayı atlayan yol yok (DB CHECK, `applyRow`, `commitImport`); geçmiş satırı
  başka kiracının kaydına ve `FORM` kaynağıyla kayda bağlanamaz; bağlı kayıt temizlikte silinmez;
  eski sürümün kayıtları yeni kurallarla sessizce sürmez. Kanıt `price-import.test.ts` (gerçek
  PostgreSQL, `dogrula`); migration 0018 veri içeren kopyada; süre ölçümü (M1) TODOS T224'te.
- **Kabul kriterleri (Dilim 3):** kutular varsayılan kapalı ve sütunsuz fiyatta devre dışı;
  yeniden hesaplama sırasında kutular ve "Aktar" kapalı; açık seçenekte eski → yeni ve 0,00 uyarısı;
  her açık seçenekte modal onay, Vazgeç/Escape hiçbir şey yazmıyor; klavye ve dar ekranda
  kullanılabilir; sonuç gerçekleşen sayıları gösteriyor; reddedilen onayda yeniden önizleme yolu;
  eski sürüm iptalinin sebebi ekranda ve raporda. Kanıt E2E `t224-fiyat-aktarim.spec.ts`, core
  `price-import.test.ts`, eylemler `actions.test.ts`.
- **Sınırlar:** eski fiyata dönüş ve saklama süresi yok; işletmeye özel şablon yok.
  Tehdit ve korumalar `SECURITY_MODEL` S7 ve S21.

### F-17 — Tüm verileri temizleme (Uygulandı: T257, CI #161; kullanıcı kabulü bekliyor)
- **İhtiyaç:** deneme verisiyle başlayan yönetici, işletmesinin stok verisini tek işlemle silip
  aynı dosyalarla sıfırdan kurabilsin; kullanıcılar ve işletme kalsın.
- **Kararlar:** `DAT-30` (INV-2 ve DAT-10'un tek istisnası), ADR-010; kullanıcı kararları K1-A
  (fiziksel silme), K2 (tedarikçiler kalır, eşleşmeler çözülür), K3 (`tenant_resets` kaydı), K4
  (işlenmekte olan aktarım varken ret), K5 (konumlar silinir).
- **Akış:** Ayarlar → "Tüm verileri temizle" (yalnız `data:reset`, yönetici) → modal pencere:
  silinecek ve korunacak veriler, "Bu işlem geri alınamaz" uyarısı, rapor indirme bağlantıları,
  "Verileri silmek istediğinize emin misiniz?" ve varsayılan boş "Eminim…" kutucuğu; kutucuk
  işaretlenmeden silme düğmesi pasif → `resetDataAction` → `resetTenantData` (`confirm: true`) →
  `tenant_reset_data` (tek transaction) → panel.
- **Silinen:** ürünler (kategori ürünün alanı), barkodlar, stok hareketleri ve projeksiyon, fiyat
  geçmişi, aktarım kayıtları ve satırları, depolar, raf konumları. **Korunan:** işletme,
  kullanıcılar, giriş sayacı, arka plan işleri, tedarikçiler ve katalogları, `tenant_resets`, öteki
  işletmeler.
- **Dosyalar:** `packages/db/migrations/0019_tenant_reset.sql`, `packages/db/src/schema.ts`
  (`tenantResets`), `packages/core/src/tenant-reset.ts`, `packages/shared/src/roles.ts`, `errors.ts`;
  `apps/web/src/app/(panel)/ayarlar/` (`reset-data.tsx`, `actions.ts`, `page.tsx`).
- **Kabul kriterleri:** yetkisiz ve onaysız silme yok; kısmi silme yok (tek transaction); temizlik
  sırasında başlamış yazma kalmıyor, sonradan gelen sıralanıyor; PREVIEWED aktarım RUNNING'e
  geçemiyor; öteki işletmeler beklemiyor ve değişmiyor; temizlikten sonra panelde ürün, toplam
  stok ve stok değeri sıfır; aynı stok koduyla yeniden kurulum çalışıyor. Kanıt
  `tenant-reset.test.ts`, `ayarlar/actions.test.ts`, e2e `t257-veri-temizleme`.
- **Sınırlar:** geri alınamaz (tek işletmeye özel geri yükleme yok); temizlik ekranda
  listelenmiyor (`tenant_resets` yalnız veritabanında). Tehdit ve korumalar `SECURITY_MODEL` S23.
