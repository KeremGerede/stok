# TODOS — backlog

Gerçek iş listesi. **Güncel durum burada değil** (→ `CURRENT_STATE.md`),
**kararlar burada değil** (→ `DECISIONS.md`). Yol boyunca bulunan her yeni iş
`gorev-kaydet` skill'iyle buraya yazılır; o anki iş bölünmez.

**Kurallar**

- ID `T<n>`. Arşivdeki görevler numaralarını korur. Yeni görev en büyük
  numaradan devam eder — **sıradaki boş numara: T316**. Numara yeniden
  kullanılmaz.
- Biçim: `- [ ] **T<n> (P0–P3)** - <alan> - **Başlık**`. Altında kısa
  **Neden / Kanıt / Bağlı / Doğrula / Kaynak** satırları.
- Karar bekleyen iş `BLOKE: <DECISIONS ID>` taşır. Kararın kendisi
  `DECISIONS.md`'de durur, burada tekrarlanmaz.
- Öncelik: **P0** devralmayı ya da ürünü durduran · **P1** ilk deploy / ilk
  gerçek müşteriden önce · **P2** yakın vade · **P3** ilgili işe dokunulduğunda.
- Kapanan görev `[x]` + tek satır kanıtla (commit, test) "Kapananlar"a iner.
- Eski ayrıntı: T1–T119 → `docs/archive/PLAN-2026-09.md`, eski E-maddeleri →
  `docs/archive/TODOS-2026-08.md`.

---

## P0

- [ ] **T120 (P0)** - sahiplik - **Repo, IP ve hesap sahipliği netleşsin**
  - Neden: ticari ürün kişisel bir GitHub hesabında (`asadexa/stok`) **public** ve
    **LICENSE'sız**; master korumasız. Karar izlerinin bir kısmı önceki
    geliştiricinin hesabında: ≈47 commit'teki `claude.ai/code` oturum bağlantıları
    ve tasarım artifact'i (`claude.ai/code/artifact/5579f41a…`).
  - Yapılacak (insan): repo transferi + görünürlük kararı, LICENSE / tescilli ürün
    notu, yazılı IP devri, artifact ve oturum dökümlerinin dışa aktarılması,
    hesap/secret sahipliği listesi (GitHub; ileride Vercel, Supabase, SMTP, domain).
  - Durum (2026-11-03): repo `KeremGerede/stok`'a taşındı (aynı depo kimliği); hâlâ public.
    Kararlı dal `main` korumalı (T140). Kalan maddeler açık.
  - Durum (2026-12-17, kullanıcı kararı): repo şimdilik public kalır; T120 ticari yayın görevi
    olarak açık kalır.
  - Referans görseller public Git geçmişinde (doğrulandı 2026-12-17): `design/v2/referans/`
    altındaki 7 PNG (3.713.045 bayt; bir tanıtım videosundan çıkarılmış kareler, kaynak ve kullanım
    izni belgelenmemiş, `design/v2/TASARIM.md` "Kaynak") `14ea424`'te eklendi. Bu commit public
    `origin/feature/tasarim-v2` dalında (uç `68f7245`), yani kareler bugün GitHub'da herkese
    açık. `bf67be6`'da ağaçtan silindi ama geçmişte duruyor; `feature/tasarim-v2-temel`
    geçmişinde de var. Lisans ve kullanım izni ÇÖZÜLMEDİ. Geçmiş yeniden yazılmadı (kullanıcı
    kararı); kaldırmak geçmiş yeniden yazma, force push ve önbellek için GitHub desteği ister,
    ayrı karar.
  - Bağlı: T140. Kaynak: devralma denetimi 2026-10-08; referans görsel bulgusu: push öncesi
    geçmiş taraması, 2026-12-17.

## P1

- [ ] **T290 (P1)** - mobil - **Barkod Oku gerçek cihaz kabulü tamamlanmadı (ölçülmemiş senaryolar)**
  - Neden: gerçek cihaz kabulü yalnız iPhone Safari'de yapıldı. Android Chrome'da kamera izni, arka
    kamera seçimi, yerleşik `BarcodeDetector` yolu (iOS ZXing WASM'a düşüyor) ve Menü yerleşimi
    denenmedi. E2E'deki kamera taklidi gerçek kamerayı sınamıyor. Doğrulanmadı.
  - Kanıt: iPhone kabulü T289'da; Android denemesi yok (WS-SCAN'de de yoktu).
  - Karar: kısa süreli ertelendi; ilk ticari yayından önce tamamlanacak (kullanıcı kararı
    2026-12-14). Ayrı açık kabul görevi: T289 geliştirme düzeyinde kapandı (CI #209), bu görev
    açık kalır. Tamamlanmış gösterilmez. Yayın öncesi geliştirme sırasının 7. maddesinde (nihai
    kabul ve regresyon).
  - Doğrula: Android Chrome'da iPhone senaryolarının aynısı (yönetici ve çalışan): kamera izni verme
    ve reddetme, arka kamera, kayıtlı ve kayıtsız barkod, kameranın kapanması, Menü, yetki, çıkış.
    Yalnız sentetik veri, erişimi parolayla sınırlı geçici ortam; tünel ayrı kullanıcı onayıyla.
  - Durum (v2 yayın öncesi kabulü, kullanıcı raporu, 2026-12-17): yerel HTTPS ile (test CA, LAN
    `https://192.168.1.11:3443` → 3203; internete açılmadı, ön sunucu test sonunda durduruldu).
    iPhone Safari: kamera açıldı, okuma hızlı (gözlem; süre ölçülmedi), doğru okumada doğru ürün;
    küçük barkodlarda zaman zaman yanlış numara (T315), başka kayıtlı ürüne yönlendirme
    gözlenmedi. Android (ek kabul, kullanıcı raporu, 2026-12-17): uygulama çalışıyor; kamera
    erişimi ve gerçek barkod okuma çalıştı (süre ölçülmedi). Raporda olmayan senaryolar geçmiş sayılmaz: ölçülmüş okuma süresi, izin reddi ve
    yeniden izin, barkod türleri, ışık ve mesafe, çalışan rolünde okuma. Görev açık kalır.
  - Bağlı: T289, T169 (kamera yolu CI'da yok), T167, T315.
  - Kaynak: T289 manuel kabul, 2026-12-14.

- [ ] **T248 (P1)** - güvenlik - **Next.js 16.3.4'teki kritik ve yüksek açıklar: `next@16.4.5`'e yükselt**
  - Neden: `next@16.3.4` 11 advisory'nin etkilenen sürüm aralığında; uygulamaya etkileri farklı
    düzeylerde doğrulandı. Bu uygulamada kesin geçerli olan GHSA-p3m5-59mp-jv5r
    (Server Actions DoS, geçici çözümü yok; 18 dosyada `'use server'`). Dışlanamayan GHSA-2464-fhr4-w9xw
    (Image Optimization RCE: glibc imaj + `sharp` 0.35.4 + self-hosted `/_next/image`; GHSA-7qx7-33qx-rqx2
    SVG reddinin aşılabildiğini gösteriyor). `use cache`, `next/og` ve `remotePatterns` kullanılmadığı için
    GHSA-673q, GHSA-vcvr ve GHSA-cjq9 bu uygulamaya uygulanmıyor. GHSA-7qx7'yi yalnız 16.4.5 kapatıyor.
  - Kapsam: yalnız `apps/web` `next` `^16.4.5` ve kilit. Kilitte değişen: `next` ve `@next/*` 16.4.5,
    `sharp` 0.35.5 (`@img/sharp-*`, libvips 1.3.4). React, TypeScript, vitest değişmedi; yapılandırma
    değişmedi. Diğer bağımlılık açıkları T249'da.
  - Durum (2026-11-26): `a23e3b2` olarak commit edildi, PR #22 ile `main`'e birleşti (2026-11-07,
    `bf99ae7`); CI #135 (PR), #136 (`main`) ve #137 (`development`) yeşil. Lightsail `bf99ae7` imajını ve
    Next.js 16.4.5'i çalıştırıyor (kullanıcı doğrulaması, 2026-11-26). CI denetim çıktısındaki `next`/`sharp` satırlarına bakılmadı.
  - Commit öncesi (2026-11-06) yerel kapılar: lint (izlenen yollar, T206) 268
    dosya 0 tanı; typecheck (4 paket); test shared 84, db 327, web 191, core 853/854 (tek kırmızı T207,
    120 sn sınırla 34,4 sn'de geçti); drift "No schema changes"; `next build` 16.4.5 PASS, 29/29 sayfa,
    `zxing_reader.wasm` çıktıda; Playwright **52/52** (izole `stok_test_e2e_n165`, port 4100). Yerel
    `docker build --target runtime` (temiz bağlam: `HEAD` + iki dosya) PASS; imajda yalnız
    `next@16.4.5` ve `sharp@0.35.5`, sharp linux/x64'te yükleniyor (libvips 8.18.7).
  - Manuel kabul (2026-11-07, kullanıcı bildirimi): M1–M7 geçti; izole `stok_uat_n165`, 16.4.5 derlemesi
    port 4300. Aktarım ve tedarikçi dosyalarının satır bazında beklentisi `previewImport` ve
    `previewSupplierRefresh` ile hesaplandı.
  - Doğrula: CI üç iş yeşil ve "Bağımlılık denetimi" çıktısında `next` ile `sharp` satırları yok;
    Lightsail'e dağıtım ayrı onayla (runbook L.3; 0016
    geri dönüş sınırı geçerli). Lightsail dağıtımı yapıldı (yukarıdaki Durum).
  - Kaynak: GitHub Advisory Database ve `vercel/next.js` depo advisory'leri, 2026-11-06.

- [ ] **T244 (P1)** - core - **Stoğu 0 olan ürün kritik sayılıyordu; "Stok yok" ayrı değildi, çalışan eşiği değiştiremiyordu**
  - Neden: kritik kuralı `COALESCE(qty, 0) <= min_stock` dokuz yerde ayrı yazılıydı. Eşiği 0
    olan ve stoğu biten her ürün kritik sayılıyordu; zil, panel ve kritik stok e-postası tükenmiş
    ürünlerle doluyordu. Yeni ürünün varsayılan eşiği 0'dı. Eşiği yalnız yönetici
    (`product:update`) değiştirebiliyordu.
  - Kanıt: kullanıcı geri bildirimi; kod okuması (`stock.ts`, `exports.ts`, `cron.ts`,
    `badge.tsx`, `roles.ts`).
  - Durum (2026-11-06): geliştirildi, `bdf749d` (CI #127); PR #20 ile `main`'de, Lightsail
    `bf99ae7` imajında (kullanıcı doğrulaması, 2026-11-26); `PRD-25`; şema değişikliği yok. Kural tek
    kaynakta (`stock-levels.ts`, `stock-rules.ts`): stok ≤ 0 "Stok yok", 0 < stok ≤ eşik "Kritik".
    Panelde "Stok yok" kartı, stok listesinde "Sadece stok yok" süzgeci (Excel aynı koşul). Yeni
    ürün eşiği 3 (form, API, ürün dosyası, envanter dosyası). Çalışan ürün sayfasındaki dar formla
    eşiği değiştirir (`product:setThreshold`, `setProductThreshold`). Kanıt: `stock-levels.test.ts`
    (örnek tablosu; liste, satır bayrağı, zil, panel, kategori, Excel, gün sonu raporu ve e-posta
    aynı küme; stok yok kümesi; sıralama; varsayılan; çalışan izni, fazla alan, kiracı);
    `import.test.ts` ve `inventory-runs.test.ts` varsayılan eşik; `role-matrix.test.ts` satır 13;
    e2e `t244-kritik-stok.spec.ts` (izole, 3/3) ve tam izole e2e 51/51. `dogrula`: "stok > 0"
    kaldırılınca 6 test, zil eski kurala dönünce 2, varsayılan 0'a dönünce 4, STAFF izni kapanınca
    7, `.strict()` kaldırılınca 1, STAFF `product:update` açılınca 2 test kırmızı; hepsi geri kondu.
  - Kalan (açık tutma gerekçesi): toplu manuel kabul testi.
  - Kapsam dışı: mevcut ürünlere toplu eşik yazma, birime göre varsayılan, eşik değişiklik kaydı
    (T245), T170.
  - Bağlı: `PRD-25`, S6, F-07, T245.
  - Kaynak: kullanıcı geri bildirimi ve T244 PLAN v3 onayı (K1: yalnız yeni ürünler; K2: dar
    izin; K3: kayıt yok), 2026-11-06.

- [ ] **T243 (P1)** - web - **Giriş / Çıkış formunda "Satın alma" varsayılan seçili; çıkış yanlışlıkla giriş yazılabiliyordu**
  - Neden: `ReasonGroup` ilk giriş sebebini seçili getiriyordu, odak miktardaydı ve "Satın alma"
    fiyatsız da kaydediliyor (`resolvePrice` yalnız devirde fiyat ister). Miktar + Enter, satışı
    giriş olarak yazabiliyordu: 5 adet satış stoğu 5 artırır, fark 10. Başarılı kayıttan sonra form
    her okutmada yine "Satın alma" ile açılıyordu. Defterde düzeltme akışı yok (T127).
  - Kanıt: kullanıcı geri bildirimi; kod okuması (`hareket/page.tsx` `ReasonGroup`, `save`
    yönlendirmesi yalnız `urun/onceki/yeni` taşıyor; `movements.ts` `resolvePrice`).
  - Durum (2026-11-06): geliştirildi, `8ca308a`; PR #20 ile `main`'de, Lightsail `bf99ae7`
    imajında (kullanıcı doğrulaması, 2026-11-26); `PRD-24`. Varsayılan
    seçim kaldırıldı; `required` radyo grubu sebepsiz gönderimi tarayıcıda durduruyor; hata
    dönüşünde seçim korunuyor; başarılı kayıttan sonra hatırlanmıyor (K1); Atanmamış Stok seçeneği
    çıkış seçilene kadar gizli. Kanıt: e2e `t243-sebep-secimi.spec.ts` (boş açılış, Enter ve Kaydet
    stok değiştirmiyor, hata dönüşü SALE ve 999'u koruyor, satış 10 → 7, yeni okutma boş);
    `movements.test.ts` sebepsiz istek (boş ve hiç olmayan) reddi, stok aynı; `dogrula`: varsayılan
    geri konunca e2e kırmızı. `t220-depo-hareket.spec.ts` Atanmamış Stok davranışı yeşil.
  - Kalan (açık tutma gerekçesi): toplu manuel kabul testi.
  - Kapsam dışı: T127 (ters hareket), T137 (güvenlik başlıkları), adres çubuğundan hata metni
    üretilmesi bulgusu (kayıtlı değil; ayrı ele alınacak).
  - Bağlı: `PRD-24`, T236, T220, `PRC-05`.
  - Kaynak: kullanıcı geri bildirimi ve T243 PLAN/BUILD onayı, 2026-11-06.

Yol haritasının üstü (kullanıcı kararı 2026-10-27, A2 ve CEO-8; 2026-10-22 sırasının üstüne):
(1) **çok depolu stok ve Envanteri Güncelle** (`PRD-17`, `PRD-18`; F-15): Dilim 1–4 bitti
(T217–T220); manuel kabul testi U0–U12 geçti (kullanıcı bildirimi, 2026-11-03; T222). T221'in
değer kısmı kodda, rozeti açık. T171 kabul testi geçti; kalan Lightsail ölçümü. UAT bulguları
T234–T237. (2) Kullanıcı testinde bulunan eksikler: tek ürün sayım düzeltmesi (T232, kapandı 2026-11-05), eski stoğun depoya
atanması (T223) ve depolar arası transfer (T233); Dilim 5'in kalanı (T221 rozeti). (3) Bu kritik yolun dışında
ve sıraları korunarak: T201 gerçek tedarikçi API'si, sonra T200 Dilim 2; UX iyileştirmeleri uygun
ürün dilimlerinde (T212–T215, T210, T211), tek bir yeniden tasarım olarak değil. T200 PLAN ve
Dilim 1 tamam; Dilim 1 kullanıcı kabul testinde kabul edildi (2026-10-22). HTTPS test ortamı (T144;
üretim T42 ayrı) ayrı operasyon hattında yürüyor; bu ürün sırası onu değiştirmez. Sıra ürün
önceliğidir: kritik veri bütünlüğü ve güvenlik işlerini ertelemenin gerekçesi değildir. Diğer P1
işler ve güvenlik/veri koruma gereklilikleri olduğu gibi geçerli.

- [ ] **T221 (P1)** - core - **Çok depo Dilim 5: değer dürüstlüğü ve "Depoya atama bekliyor" rozeti**
  - Neden: panel ve kategori değeri `qty × COALESCE(alış fiyatı, 0)` (`stock.ts`); dosyadan
    oluşan ürünlerin hiçbirinde alış fiyatı olmayacağı için değer 0 ₺ görünür, `PRC-12`'yi ihlal
    eder.
  - Kapsam: değer kısmı Cuma hedefi (CEO-1): yalnız fiyatı bilinen stoklu ürünler toplanır,
    değerlemeye girmeyen ürün sayısı gösterilir; minimum kapsam. Ürün sayfasında "Depoya atama
    bekliyor" rozeti Cuma'dan sonra (CEO-2).
  - Bağlı: `PRC-12`; rozet T217 ve T219'a bağlı. Fiyat gizliliği (INV-10) korunur.
  - Doğrula: fiyatsız stoklu ürün toplamı 0 yapmıyor ve sayıda görünüyor; çalışan alış fiyatı
    türevi bir değer görmüyor.
  - Durum (2026-11-02): değer kısmı kodda: `7fe8770`, CI #92 yeşil.
  - Durum (2026-11-05): rozet geliştirildi, `bfda40f`; PR #20 ile `main`'de, Lightsail `bf99ae7`
    imajında (kullanıcı doğrulaması, 2026-11-26). Ürün sayfasında
    depo dağılımı satırı ve T223 formu zaten vardı; eksik olan listede bulmaktı. Stok listesinde
    rozet ve süzgeç (`PRD-23` K1), Excel aynı koşulla (`awaitingAssignmentCondition`). Kanıt:
    `awaiting-assignment.test.ts` 7 test; `dogrula`: deposuz koşulu ve "yalnız artı" koşulu
    kaldırılınca kırmızı; e2e `t221-atama-bekleyen.spec.ts`. Ölçüm 20.000 ürün / 98.000 hareket:
    ilk sayfa medyan 66 → 84 ms, süzgeç ~160 ms, süzgeç + kritik + arama ~200 ms.
  - Kalan (açık tutma gerekçesi): toplu manuel kabul testi (T223/T233 ile).
  - Kaynak: K5, CEO-1, CEO-2, 2026-10-27.
- [ ] **T222 (P1)** - doküman - **Çok depo Dilim 6: Cuma senaryosu, tam kapılar ve belge senkronu**
  - Kapsam: T171 kabul testiyle birlikte; taze sentetik kiracıda Cuma senaryosu (iki depolu
    dosya → ikinci dosya yalnız Depo 1 → aynı dosya yeniden: uyarı); tam kapılar (lint,
    typecheck, test, drift, build, izole E2E); Cuma test notu (çalışmayanlar, yanlış dosya
    düzeltme yolu: yanlış depoya yazılan miktarlar o depo için 0 miktarlı dosyayla geri alınır;
    yanlış açılan depo silinemez, T226).
  - Bağlı: T218, T219, T220, T221, T171. Gerçek işletme verisi repoya ve fixture'a girmez.
  - Durum (2026-11-03): senaryo otomatik olarak `t219-envanter`'de var (commit mesajı). Manuel
    kabul testi U0–U12 geçti, 13/13 (kullanıcı bildirimi ve ekran görüntüleri; izole `stok_uat`,
    taze sentetik kiracı; senaryo listesi Faz 0.3.4); Cuma senaryosu U1–U3. Tam kapılar CI #97'de
    (`311c39d`, üç iş yeşil; `f64e716..311c39d` arasında uygulama kodu yok). T218–T220 kapandı.
    Kalan, kapanmasını engelleyen tek madde: kullanıcıya yönelik test notu (bilinen sınırlar,
    yanlış dosya düzeltme yolu) yazılmadı.
  - Kaynak: depo bazlı envanter PLAN'ı ve CEO-8, 2026-10-27.
- [ ] **T171 (P1)** - import - **Büyük içe aktarma tek istekte uzun sürüyor (2.000 satır devirli 47 sn); kullanıcı hedefi 20.000 satır**
  - Neden: satırlar tek tek, her devir kendi `createMovement` transaction'ında yazılıyor
    (bilinçli: tek yazma kapısı ve satır bazlı hata). Yerel `next start`'ta sorun değil;
    Vercel'de sunucu eylemi fonksiyon süre sınırına takılabilir, kullanıcı yarım
    aktarım görür (tekrar çalıştırma eksik devirleri tamamlıyor, ikinci kez yazmıyor).
  - Kanıt: WS-B ölçümü 2026-10-10, ayrı test veritabanı: devirsiz ilk koşu 23,5 sn,
    devirli ilk koşu 47,1 sn, tekrar 32,5 sn; önizleme 125–305 ms.
  - Kullanıcı talebi (T200 UAT, 2026-10-21): `Stok → Toplu aktarma` 20.000 satıra kadar dosya
    almalı. Bugün sınır `IMPORT_ROW_LIMIT = 2_000` (`packages/core/src/import.ts:61`; ekran metni
    `urunler/aktar/page.tsx:56` aynı sabitten). Amaç: büyük işletmelerin dosyalarının güvenilir
    işlenmesi; 20.000 satır ürün gereksinimi, uygulanacak mimari henüz kararlaştırılmadı.
  - Sıra: yol haritasının ilk işi (kullanıcı kararı 2026-10-22; önceki P2).
  - Durum (2026-11-03): geliştirme 2026-10-23'te tamamlandı. Manuel kabul testi geçti (kullanıcı
    bildirimi ve ekran görüntüleri; yerel, izole `stok_uat`): 2.000 satırlık devirli dosya 193
    satırdan sonra iptal edildi, yeniden yüklemede kalan 1.807 satır tamamlandı, 193 devir ikinci
    kez yazılmadı (U10); 20.000 satırlık dosyada 20.000 ürün ve devir hatasız yazıldı, ~25 dk (U11).
    Mimari `ARC-15` (ADR-007), sayı kuralı `DAT-20`, özellik F-02, koruma S21, ölçümler
    `CURRENT_STATE`. Süre bulgusu T235.
  - Kalan (açık tutma gerekçesi): aşağıdaki "Doğrula" üretim platformunda koşu ve bellek ölçümü
    istiyor. UAT yereldi; konteyner sınırları içindeki bellek ve CPU ölçülmedi (runbook L.1). Lightsail
    ölçümü GitHub geçişinden sonraki sunucu doğrulamasıyla birlikte (`OPS-14`).
  - YAPILMAYACAK: yalnız `IMPORT_ROW_LIMIT`'i 20.000'e çıkarmak. Doğrusal tahminle (ölçülmedi)
    devirli 20.000 satır tek istekte ~8 dk sürer; süre sınırına takılan istek yarım aktarım bırakır.
  - PLAN'da değerlendirilecek: dosya boyutu (`MAX_UPLOAD_BYTES` 4 MiB, Vercel 4,5 MB gövde
    sınırı; T208, arşiv T118); önizleme süresi ve bellek; işlem süresi; parçalama ya da iş kuyruğu
    (emsal: dışa aktarmada `planExport` inline/queued + `enqueueJob`, `exports.ts:292-315`,
    `jobs.ts:115`; T138'deki cron turu sınırı); büyük dosyada satır bazlı hatalar ve raporu (T172);
    idempotency (`DAT-18`: devir anahtarı UUID v5, tekrar koşu eksik devirleri tamamlar); kiracı
    izolasyonu (INV-4); stok defteri bütünlüğü (her devir `createMovement` tek kapısından,
    INV-1/2/3); CSV sayı biçimi riski (T205).
  - Bağlı: T42, T138 (aynı sınıf: uzun iş tek istekte), T205, T208, T172, `OPS-01`, `DAT-18`.
  - Doğrula: üretim platformunda 2.000 satırlık devirli dosya; gerekirse iş kuyruğuna
    alma ya da parçalama (tek kapıdan geçme kuralı korunarak). 20.000 satır hedefi için: süre,
    bellek ve istek boyutu ölçümü; yarıda kesilen aktarımın tekrarında mükerrer devir yok;
    defter = projeksiyon (invariant testi).
- [ ] **T200 (P1)** - entegrasyon - **B2B V1: tedarikçi ürün, fiyat ve stok verisini çekme ve karşılaştırma**
  - Neden: tedarikçinin ürün, barkod, fiyat ve stok bilgisi bugün elle yeniden yazılıyor ya da
    hiç görünmüyor; aynı ürün için tedarikçiler karşılaştırılamıyor.
  - Ürün kararı: `PRD-14` (onaylı; Dilim 1'de uygulandı, Dilim 2 kalan). Kabul kriterleri
    `docs/TEKNIK_SARTNAME.md` F-12.
  - İlerleme (2026-10-22): PLAN onaylı (B1–B3, `PRD-15`, `DAT-19`, ADR-006). Dilim 1 tamam ve
    kullanıcı kabul testinde **kabul edildi** (2026-10-22): Dilim 1a (shared, db migration 0012,
    core, testler) `9d4bc8c`, CI #83 yeşil; Dilim 1b (ekranlar, eylemler, ayar düzenleme `PRD-16`,
    e2e; REVIEW'un B1 ve B2 düzeltmeleri dahil) `667512a`, CI #84 yeşil. UAT özeti `CURRENT_STATE`.
    T200 açık: Dilim 2 kalan.
  - Kalan (Dilim 2): genel tedarikçi fiyat karşılaştırma ekranı; kod eşitliğinden kullanıcı onaylı
    eşleşme önerisi (otomatik eşleşme yalnız barkodla kalır, `PRD-15`); tedarikçi dosyası için örnek
    CSV/XLSX şablon indirmenin kapsam değerlendirmesi (UAT isteği 2026-10-21; emsal ürün aktarmada
    "Örnek şablonu indir", `urunler/aktar/page.tsx:58`).
  - UAT bulguları (2026-10-20…22): yeni görev T212–T215; T210 genişletildi; mevcut işlere bağlananlar
    T171 (20.000 satır), T201 (API bağlantısı), T211 (barkodla stok araması). "En düşük fiyat" ve
    artış/azalış göstergelerinin zaman sınırı yok; bu davranış korunur (F-12), iş açılmadı.
  - Yapılacak (V1): sağlayıcıdan bağımsız tedarikçi kalemi modeli; dosya kaynağı ve örnek API
    verisi; ürün ↔ tedarikçi eşleşmesi (bir ürüne birden çok tedarikçi); "Verileri Getir";
    son fiyat ve stok kaydı, fiyat geçmişi yalnız değişimde; tedarikçiler arası karşılaştırma.
  - Sıra: PLAN ve Dilim 1 tamam. Dilim 2, T171 ve T201'den sonra (kullanıcı kararı 2026-10-22);
    Dilim 2 iptal edilmedi, önceliği değişti.
  - Sınırlar: tedarikçi verisi ürün kartının alış/satış fiyatını ve `current_stock`'u
    değiştirmez, hareket üretmez (INV-3). Tedarikçi stoğu "Açılış Stoğu"na (`openingQty`)
    asla eşlenmez: o sütun devir hareketi yazar (`DAT-18`). Farklı para birimi, vergi ya da
    fiyat türü doğrudan karşılaştırılmaz. Kiracı izolasyonu korunur (INV-4); tedarikçi fiyatı
    alış niteliğinde olduğu için varsayılan olarak çalışana gitmez (INV-10).
  - Yeniden kullanım adayı: `packages/core/src/import.ts` (`parseProductFile` → `previewImport`
    → `commitImport`; satır bazlı hata; `COLUMN_ALIASES`), barkod ve stok kodu eşleşmesi.
    `products.brand` zaten var.
  - Açık sorular: ilk gerçek sağlayıcı ve veri biçimi (seçilmedi); belirsiz eşleşmenin nasıl
    onaylanacağı; tedarikçi kataloğundan yeni ürün açılıp açılmayacağı; para birimi ve vergi
    verisinin kaynakta nasıl geldiği; aynı barkodun farklı birim ya da koli çarpanıyla gelmesi
    (`DAT-17`); barkodsuz ürünün eşleşmesi (T177); fiyat geçmişinin saklama süresi.
  - Bağlı: T201, T202, T203, T171, T177. Karıştırılmaz: T53 (bizim sunduğumuz REST), T182 (POS
    satış aktarımı).
  - Doğrula: F-12 kabul kriterleri; özellikle "Verileri Getir" sonrası hareket sayısı,
    `current_stock` ve ürün kartı fiyatları aynı, değişmeyen fiyat geçmiş satırı üretmiyor.
  - Kaynak: kullanıcı önerisi 2026-10-16; ekip kararı 2026-10-17.
- [ ] **T144 (P1)** - operasyon - **İnternetten erişilebilir HTTPS test ortamı (staging) yok**
  - Neden: uygulama yalnız localhost'ta. Giriş, ürün yükleme ve stok hareketlerinin gerçek
    bir alan adında HTTPS ile çalıştığı çevrim içi bir test ortamı gerekiyor (`OPS-12`).
  - Sıra: T200'ün ilk BUILD diliminden sonraki yakın adım; B2B geliştirmesini geciktirmez.
  - Yapılacak: barındırma seçimi (`OPS-01` Open; aday Vercel + Supabase, onaysız
    kesinleşmez); runbook adımlarıyla ayrı test veritabanı ve `stok_app` rolü; yalnız sentetik
    veri; HTTPS alan adı; sağlık ucu ve duman testi.
  - Sınırlar: test ve üretim ayrı ortam ve veritabanı; teste gerçek müşteri verisi girmez.
    Bulut veritabanının yedeği sağlayıcının yedeğidir, yerel `db:backup` (`OPS-10`) değildir;
    tatbikat T129. Telefon köprüsü oturumları süreç belleğinde: çok örnekli dağıtımda
    `ENABLE_PHONE_SCANNER` kapalı kalır (`ARC-14`).
  - Önkoşul: internete açılmadan önce Supabase fonksiyon yetkileri (T124). Bilinen sınırlar:
    UTC sunucuda gün sınırı (T122), cron planı (`OPS-02`, T112), harici izleme yok (T129).
  - Bağlı: T42 (üretim, ayrı iş), `OPS-01`, `OPS-12`, T124, T129, T167. Özellik kaydı
    `docs/TEKNIK_SARTNAME.md` F-13.
  - Doğrula: alan adından HTTPS ile giriş, ürün aktarma ve stok hareketi; `/api/v1/health`
    200; uygulama bağlantısı `stok_app` (superuser değil) ve RLS açık.
  - İlerleme (2026-10-28): AWS Lightsail adayı için S1 (Docker imajı ve production compose)
    yerelde boş volume'le doğrulandı; komutlar runbook "L" bölümünde. Sunucuya dağıtılmadı.
    Kalan: Caddy/HTTPS (S4), cron (T112), yedek ve tatbikat (S6, T129), `OPS-01` kararı.
  - İlerleme (2026-10-28): S4.0 (log döndürme) ve S4.1 (`citech-infra` Caddy yapılandırması,
    yerelde doğrulandı) tamam; sunucuya kurulmadı. Kalan: genel DNS delegasyonunun düzelmesi,
    sunucuda Caddy kurulumu ve XFF'in sunucuda yeniden doğrulanması (runbook L.4).
  - Durum (2026-11-29, kullanıcı bildirimi): Lightsail `94e0f3d`'yi çalıştırıyor (PR #25, migration
    0017–0019); önceki dağıtımlar `bf99ae7` (2026-11-26) ve `7f04c2d` (2026-11-05); ayrıntı
    `CURRENT_STATE` "Deploy". Yedek ve kurtarma kalanı T129'da; cron T112'de.
  - Kanıt (ölçüm, ortak Stok + Dosya Sistemi benchmarkı 2026-10-27; Linux container, ortak 2 vCPU,
    `3db7d81`): Stok boşta app ~100–150 MB, PG ~50–130 MB; 3 kullanıcılı normal kullanımda app
    ≤ 370 MB; 3 eşzamanlı Excel'de app kernel bellek tepesi 864 MB; aktarımda PG ≤ 407 MB. İki ürünün
    ölçülen en yüksek eşzamanlı tüketimi 3.394 MB (3 eşzamanlı Excel + ağır OCR); 30 dk normal yükte
    1.101 MB, CPU ortalaması 0,5 çekirdek, Stok'ta hata yok. Dosya Sistemi'nin tek fotoğraf OCR'ı
    2,6 GB: aynı sunucuda çekirdek OOM'u Stok'un Next.js ya da PostgreSQL sürecini seçebilir. Rapor
    ve ham veri repo dışında: `Desktop/Projeler/_benchmark-kanitlari/2026-10-27-ortak-yerel/FINAL_LOCAL_REPORT.md`.
  - Açık risk: `compose.production.yml` bellek sınırları db 768m, web 1g; benchmark önerisi
    stok-app 1,25 GB, stok-db 1 GB. Ölçülen app tepesine (864 MB) göre 1g'de ~%15 pay kalıyor;
    Windows'taki Tur 1'de (2026-10-26) 3 eşzamanlı dışa aktarmada Next tepesi 1,31 GB. Sınırlar
    AWS'de doğrulanmalı. Kalan güvenlik ve işletim önkoşulları kendi kayıtlarında: T112, T129,
    T135, T137, T166, T167. Varsayılan `stok_app` parolası production kurulumda reddediliyor
    (`db/production/005-app-role.sh`).
  - Doğrulanmadı: AWS'de OS + Docker + reverse proxy ek yükü, Lightsail CPU kredisi davranışı,
    gerçek ağ gecikmesi.
  - Doğrula (ek, AWS'de kısa ölçüm): boşta RAM, 3 eşzamanlı Excel, 30 dk normal yük; container
    sınırlarının `docker inspect` ile uygulandığı; PostgreSQL portunun dışarıdan kapalı olduğu;
    sunucuda çalışan commit'in kaydı.
  - Bağlı (ek): T231 (dışa aktarma blokajı). Önceki yerel kayıt "AWS tek sunucu planı" bu satırlara
    taşındı (Faz 0.2, 2026-11-02).
  - Kaynak: eski P2 kaydı ("Staging ortamı yok"); ekip kararıyla P1, 2026-10-17.
- [ ] **T201 (P1)** - entegrasyon - **B2B harici API kaynağı: yetkili veri çekme, gizli bilgi ve hata yönetimi**
  - Neden: V1 örnek API verisiyle doğrulanacak, gerçek API sağlayıcı seçilince bağlanacak. Her
    sağlayıcı için ayrı ve denetimsiz çekme kodu yazılırsa gizli bilgi, hata ve mükerrer
    kayıt sorunları her seferinde yeniden açılır.
  - Sıra: T171'den sonraki ana iş, T200 Dilim 2'nin önünde (kullanıcı kararı 2026-10-22). İlk
    hedef: erişimi sağlanabilen gerçek bir tedarikçiyle uçtan uca çalışan entegrasyon. Gerçek
    sağlayıcı belirlenmeden "her sağlayıcıyla çalışır" iddiası yok: sözleşme örnek veriyle
    sınanır, gerçek uyum sağlayıcı seçilince kanıtlanır.
  - Kapsam beklentisi (kullanıcı, 2026-10-22): güvenli bağlantı; kimlik doğrulama ve gizli
    anahtarın korunması; tedarikçi ürün kodu ve barkodla eşleştirme (`PRD-15` kuralları); fiyat ve
    tedarikçi stoğu; elle yenileme ("Verileri Getir") ve anlaşılır hata; mevcut veri modeli ve fiyat
    geçmişi kuralları (`DAT-19`, ADR-006); ileride birden çok tedarikçiye açık, sağlayıcıdan bağımsız
    yapı. Sağlayıcı, kimlik doğrulama yöntemi ve teknik yaklaşım PLAN'da kanıtla seçilir.
  - Yapılacak: sağlayıcı bağdaştırıcısının sözleşmesi (çıktısı T200'ün tedarikçi kalemi);
    kimlik doğrulama; gizli bilginin kiracı bazında korunması (log, URL ve hata metnine
    gitmez: `PROJECT_BRAIN` §12.7); hata yönetimi (sessiz başarısızlık yok, §12.5); tekrarlı
    ve idempotent çekme (sayfalama, oran sınırı, yeniden deneme).
  - Sınırlar: hiçbir zaman stok hareketi üretmez; fiziksel stoğu (`current_stock`) ve ürün kartının
    alış/satış fiyatını otomatik değiştirmez (`PRD-14`). Kiracı izolasyonu (INV-4) ve satın alma
    fiyatı yetkisi (INV-10) korunur. Ayrı API sunucusu ya da dış servis varsayılmaz (§14: monolit).
    Yeni kütüphane ya da gizli bilgi deposu seçimi onay ister.
  - Açık sorular: kimlik doğrulama biçimleri; gizli bilginin nerede ve nasıl saklanacağı
    (şifreleme, anahtar yönetimi, döndürme); barındırmanın dış ağ çağrısına etkisi (`OPS-01`);
    kişisel veri gelirse KVKK (T164); yeni tehditler için `SECURITY_MODEL`'e S satırı.
  - Bağlı: `PRD-14`, T200, T203. `ARC-07` (bizim REST yüzeyimiz; bu iş ters yön, istemci
    tarafı). Karıştırılmaz: T53, T182.
  - Doğrula: gizli bilginin log/hata/URL'de görünmediği, tekrarlı çekmenin mükerrer
    üretmediği, hata yolunun veriyi değiştirmediği testler (`dogrula`).
  - Kaynak: kullanıcı önerisi 2026-10-16; ekip kararı 2026-10-17.

- [ ] **T121 (P1)** - cron - **Gün sonu raporu, saatlik zamanlamada yanlış günü raporluyor**
  - Neden: `vercel.json` cron'u saatlik (`0 * * * *`). `runCron` "bugün"ü
    (`dayKey(now)`) DAILY_REPORT olarak planlayıp AYNI turda çalıştırıyor; dedupe
    gün içinde tekrarını engelliyor. Günün ilk turu (00:00) yeni başlamış günün
    boş verisini raporluyor → kasa açığı özeti (T88.1) yöneticiye hiç ulaşmıyor.
    Hata T34 tasarımı ile T42.1'deki saatlik kararın birleşiminden doğmuş.
  - Kanıt: `packages/core/src/cron.ts:500-507`, `apps/web/vercel.json`.
    `cron.test.ts:550-569` bu davranışı "doğru" diye kilitliyor.
  - Bağlı: T122, `DAT-16` (Open).
  - Doğrula: raporun TAMAMLANMIŞ bir günü kapsadığını saatlik tur senaryosuyla
    sınayan test; kilitleyen test düzeltilir; `dogrula`.

- [ ] **T122 (P1)** - zaman - **Saat dilimi politikası yok; gün sınırları üretimde kayar**
  - Neden: repoda hiçbir yerde `TZ` ayarı yok. `dayKey`, `todayIso` ve mesai saati
    (`getHours()`) sunucunun yerel saatine, rapor sorgusu (`created_at::date`) DB
    oturum saatine bakıyor. Vercel ve Supabase UTC → Türkiye için gün sınırı
    03:00'a, mesai alarm penceresi 3 saat kayar; 00–03 arasında bugünün fiyat
    tarihi "ileri tarih" sayılıp reddedilir.
  - Kanıt: `cron.ts:54,133,393`, `movements.ts:365`. Yerel Docker PG
    `SHOW timezone` = UTC (2026-10-08).
  - Bağlı: `DAT-16` (Open), T121.
  - Doğrula: TZ=UTC ve TZ=Europe/Istanbul altında 23:30 / 00:30 / 02:59 vakaları.
  - Yeniden görüldü (2026-12-13 00:36 TSİ, `feature/tasarim-v2`, core koduna dokunulmamıştı):
    `cron.test.ts` "açık e-postanın GÖVDESİNDE" (`expected +0 to be 1`) ve "sapma miktarla
    ÇARPILIYOR" (`expected +0 to be 30`) kırmızı; 23:45'te yeşildi. `dayKey` (`cron.ts`)
    süreç saatiyle, `dailySummary` `created_at::date` ile DB oturum saatinde (UTC) gün
    kuruyor; gece yarısından sonraki satış ve kasa açığı (T88.1) o günün raporunda yok,
    patron bunu fark etmez (`OPS-09`). Tasarım dalı bu bulguyu T285 olarak açmıştı;
    aynı kusur olduğu için birleştirmede (2026-12-16) buraya taşındı.
  - Yeniden üretildi (2026-10-10 00:25 ve 01:36, yerel UTC+3, DB UTC): `cron.test.ts`'in
    üç testi (T88.1 kasa açığı ×2, T36 sağlık alarmı) yerel saatle kırmızı, `TZ=UTC` ile
    19/19 yeşil. Gece 00:00–03:00 arası yerel test koşusu bu yüzden kırılıyor.
  - Ek (2026-10-18): T36 testinin ("her şey yolundayken") kırmızısı saat dilimi değil koşu
    saatiydi: alarm anı sabit bugün 10:00, hareketler "şimdi" yazılıyordu; süreç saatiyle
    08:00'den önce koşunca kırmızı (CI #76, UTC 00:05; `TZ=UTC` de yetmiyordu). Test son
    hareketi alarm anından 1 saat önceye yazacak biçimde düzeltildi; yerel saat 00–21 arası
    sekiz noktada yeşil. Kayıttaki diğer iki test (T88.1) T122'ye bağlı kalıyor.
  - Kısmen ele alındı (WS-C-lite, T173): Excel hücreleri ve dosya adı sabit
    Europe/Istanbul. Hâlâ sunucu saatine bağlı olanlar: ekran `formatDateTime`
    (`apps/web/src/lib/format.ts`, bulutta UTC gösterir), tarih filtresinin gün sınırı
    (`dayStartIso`/`dayEndIso`, ekran ve Excel indirmesi ortak), cron ve rapor günü.

- [ ] **T123 (P1)** - auth - **Aynı e-posta birden fazla kiracıda: web'de çıkmaz + kiracılar arası kilitleme**
  - Neden: `login()` `TENANT_AMBIGUOUS` döndürüyor ve `tenantId` kabul ediyor, ama
    web `startSession` yalnız `{email, password}` gönderiyor; formda kiracı seçimi
    yok → kullanıcı giremiyor. E-posta tekilliği yalnız kiracı içinde ve
    `auth_lookup_user` pasif kullanıcıları da sayıyor: B kiracısının yöneticisi
    A'daki bir e-postayla kullanıcı açarak A'daki kişiyi web'den kilitleyebilir.
    Ayrıca belirsizlik parola doğrulanmadan ve hata sayılmadan dönüyor (sayım).
  - Kanıt: `packages/core/src/auth.ts:281-289`, `apps/web/src/server/session.ts:92-93`,
    `apps/web/src/app/giris/page.tsx:44`, `packages/core/src/users.ts` (`createUser`),
    `packages/db/migrations/0004_auth_lookup.sql:75`.
  - BLOKE: `SEC-14` (global tekillik mi, kiracı seçici mi).
  - Doğrula: iki kiracıda aynı e-postayla tarayıcı testi.

- [ ] **T124 (P1)** - güvenlik - **Supabase'te SECURITY DEFINER fonksiyon yetkileri doğrulanmalı**
  - Neden: migration'lar yetkiyi yalnız `PUBLIC`'ten geri alıyor. Supabase'in
    `public` şemasındaki fonksiyonlara `anon`/`authenticated` için varsayılan
    EXECUTE verdiği biliniyor (**doğrulanmadı**). Doğruysa anahtarı olan biri Data
    API RPC ile `auth_clear_attempts` (kaba kuvvet korumasını sıfırlar),
    `auth_record_failure` (hesap kilitler), `auth_lookup_user` / `cron_tenants`
    (sayım) çağırabilir. Runbook'ta Supavisor pooler kullanıcı adı biçimi
    (`stok_app.<proje-ref>`) da yok.
  - Kanıt: migration 0004 / 0005 / 0010 `REVOKE … FROM PUBLIC`.
    `packages/db/src/rls.test.ts:335` yalnız PUBLIC'e ve yalnız `auth_lookup_user`'a bakıyor.
  - Doğrula: Supabase'de her fonksiyon için
    `select has_function_privilege('anon', '<imza>', 'EXECUTE');`. Düzeltmeden
    sonra test, tüm SECURITY DEFINER fonksiyonlarının ACL'ini anon/authenticated
    dahil taramalı.
  - Bağlı: T42, `OPS-01`.

- [ ] **T126 (P1)** - gözlem - **FAILED işler kalıcı; sağlık alarmı her saat tekrarlıyor**
  - Neden: `queueCheck` tüm zamanların FAILED işlerini sayıyor; onaylama ya da
    yeniden deneme yolu yok. HEALTH_ALARM `error` seviyesinde her saat e-posta
    atıyor → tek kalıcı hata = sonsuza kadar saatlik alarm. SMTP yoksa her saat
    yeni bir FAILED HEALTH_ALARM birikir ve cron 500 döner. `OPS-09`'a aykırı.
  - Kanıt: `packages/core/src/health.ts:129-140`, `cron.ts:426`, `jobs.ts` (onay yok).

- [ ] **T127 (P1)** - defter - **Düzeltme / ters hareket akışı yok**
  - Manuel kabul (2026-12-11, kullanıcı bildirimi ve ekran görüntüleri; `stok_test_manual`,
    `127.0.0.1:3100`): geçti. Stok girişi 29 → 39 → 29, stok çıkışı 29 → 24 → 29; özgün hareketler
    korundu, ters hareketler oluştu. Geliştirme, CI ve temel manuel kabul tamamlandı; görev açık,
    nihai kapanış yayın öncesi doğrulamada (kullanıcı kararı 2026-12-12).
  - Neden: `DAT-10` ve ADR-001 "düzeltme ters hareketle yapılır" diyor; ama
    `reverses_id` hiçbir kod yolunda yazılmıyor ve sayım düzeltme sebepleri elle
    seçilemiyor. Yanlış giriş, bağlantısız bir OTHER_IN/OUT ile düzeltiliyor;
    yanlış fiyatlı satış kasa açığı raporunda kalıcı kalıyor.
  - Kanıt: `reversesId` yalnız `schema.ts` ve `rls.test.ts`'te geçiyor.
  - Doğrula: ters hareket sonrası invariant ve kasa açığı raporu testleri.
  - Durum (2026-12-08): Dilim 1–3 tamamlandı (kurallar `DAT-32`, `DAT-33`, `DAT-34`).
    `development`'ta `058f904`, CI #197 yeşil; manuel kabul bekliyor, T127 açık. Migration 0021
    yerel demo veritabanına uygulandı (2026-12-08, 22/22); canlı veritabanına uygulanmadı.
    - Yerel demo migration 0021 (2026-12-08): yedek `C:\stok-yedek\stok-20261208-182032Z.dump`
      (SHA-256 `c8886beb…4c51`), izole `stok_test_restore_demo_m0021`'e geri yükleme tatbikatı geçti.
      Veri özetleri öncesiyle aynı (5.996 hareket, 1.082 ürün, defter ile projeksiyon uyuşmazlığı 0);
      fark yalnız 0021'in nesneleri. Demo veritabanında depo yok. İzole doğrulama: `reversal.test.ts`
      49/49, geri yükleme kopyasında koruma senaryoları 9/9 (ROLLBACK'li). Demoda salt okunur duman
      testi 18/18; demoya stok hareketi yazılmadı. Kopyada 0021 elle uygulandı: migration tablosu
      21 kayıtta, şema 22 seviyesinde. Ayrıntı ve kanıt yolu CURRENT_STATE "Yerel demo veritabanı".
    - Dilim 1 (çekirdek): `reverseMovement` üçüncü yazma kapısı, `getReversalPreview`,
      `movement:reverse` (yalnız yönetici), `REVERSAL_IN` / `REVERSAL_OUT`, migration 0021 (kısmi
      tekil indeks, CHECK, INSERT tetikleyicisi).
    - Dilim 2 (ekran): Hareketler'de "Geri al" düğmesi ve onay penceresi (`reverse-movement.tsx`,
      `server/reversal.ts`); Hareketler, ürün Geçmiş sekmesi ve panodaki son hareketlerde durum.
    - Dilim 3 (rapor): `activeMovementSql` panoda ve gün sonu özetinde; Excel dökümünde ve gün sonu
      ekinde "Durum" sütunu, dökümde "Bağlı Hareket Tarihi".
    - Kapsam değişikliği (kullanıcı kararı 2026-12-08): PLAN'da kapsam dışı olan tekil sayım
      düzeltmesi (`COUNT_ADJUST_*`) BUILD onayında kapsama alındı. Farkın tersi uygulanıyor,
      stok sayım öncesine eşitlenmiyor.
    - Plana eklenenler: onaylanan stok kontrolü (`expectedQty`; stok değiştiyse yeniden onay),
      sonraki sayım onayı (`acknowledgeLaterCount`), önizleme fonksiyonu.
    - Kanıt: `reversal.test.ts` 49/49; `dogrula` çekirdek 14/14 ve rapor 6/6 mutasyon kırmızı;
      `t127-geri-alma.spec.ts` 7/7 (masaüstü, 375 px, depolu işletme); migration 0021 iki verili kopyada
      (`stok_test_mig_t127a`: 6.004 hareket, 27 depo; `stok_test_mig_t127b`: demo yedeğinin kopyası,
      5.996 hareket) veri özetleri aynı, fark yalnız migration, indeks, kısıt ve tetikleyici.
    - Yerel kapılar (2026-12-08): typecheck 4/4, proje klasörlerinde lint 325 dosya 0 hata, drift
      "No schema changes", derleme temiz, audit'te high/critical yok. Testler: `shared` 110/110,
      `db` 327/327, `web` 222/222, `core` 1.097/1.098 (tek kırmızı T207 zaman aşımı; T127'nin
      veritabanı nesneleri olmadan da aynı süre ölçüldü). Taze izole veritabanında tam E2E 95/95
      (depolu test sonradan eklendi, dosyası ayrıca 7/7). `pnpm lint` yalnız izlenmeyen `~/`
      yüzünden kırmızı (T206).
    - Commit ve CI (2026-12-08): `058f904` `development`'a push edildi; `main`'in 28 commit
      önünde, 0 geride. CI #197 (çalışma `48108013053`) ilk denemede üç işte yeşil: birim
      1.757/1.757 (`shared` 110, `db` 327, `core` 1.098, `web` 222); `reversal.test.ts` 49/49;
      tam E2E 96/96 (4,4 dk), `t127-geri-alma.spec.ts` 7/7; T226 2/2, T229 7/7, T255 3/3, T262 4/4,
      T263 5/5; lint 325 dosya 0 hata, typecheck, derleme temiz, drift "No schema changes";
      üretim audit 2, genel audit 3 orta seviye bulgu, yüksek/kritik 0. Demo yolu işi taze
      veritabanında migration'ları hatasız uyguladı.
    - Kalan: transfer ve atamanın geri alınması T271'de uygulandı (2026-12-09, commit yok, manuel
      kabul bekliyor). Sonraki sayım uyarısı farkı sıfır olan
      sayımı görmüyor (deftere satır yazılmıyor; sayım oturumları T155). Toplu dosya aktarımını
      bütünüyle geri alma yok. `docs/TEKNIK_SARTNAME.md` kaydı toplu manuel kabul sonrasına bırakıldı.

- [ ] **T129 (P1)** - operasyon - **Harici izleme yok; yedek kurtarma kontrolünün kalanı açık**
  - Neden: `/api/v1/health`'i yoklayan uptime izleyici yok; cron'un 500'ü yalnız
    platform loglarında; hata takibi (Sentry vb.) yok. HEALTH_ALARM SMTP'ye bağlı:
    SMTP bozuksa onu haber verecek alarm da gidemiyor. Kayıt açıldığında geri yükleme
    tatbikatı yapılmamıştı (runbook §7); yapılan tatbikatlar aşağıdaki Durum satırlarında.
  - Durum (2026-11-05, kullanıcı bildirimi): Lightsail'de şifreli S3 yedeği alınıyor; izole
    ortamda geri yükleme testleri geçti.
  - Durum (2026-11-25, kullanıcı doğrulaması): şifreli S3 yedeği indirildi, SHA-256 doğrulandı,
    izole PostgreSQL 17 ortamına hatasız geri yüklendi; 15 tablo, temel kayıtlar ve yabancı
    anahtarların doğrulanma durumu kontrol edildi; test ortamı temizlendi.
  - Durum (2026-11-29, kullanıcı bildirimi, `94e0f3d` dağıtımı öncesi): şifreli S3 yedeği alındı,
    indirildi, SHA-256 kontrolleri geçti; izole PostgreSQL 17.11 ortamında gerçek Stok geri yükleme
    testi başarılı. Bu görevin kalanı değişmedi: harici uptime izleme, hata takibi, ayrı S3 okuma
    hesabıyla kurtarma kontrolü.
  - Kalan: harici uptime izleme (tamamlanmadı, kullanıcı bildirimi 2026-11-26) ve hata takibi.
    Ayrı S3 okuma hesabıyla kurtarma kontrolü ve ilk zamanlanmış günlük yedeğin (5 Kasım 04.30
    TSİ) doğrulanması kullanıcı bildiriminde yok; açık.
  - Bağlı: T42.

- [ ] **T167 (P1)** - güvenlik - **Telefon tarama pilotunun tüneli bütün uygulamayı internete açıyor**
  - Neden: `cloudflared tunnel --url http://localhost:3000` yalnız `/tara`'yı değil giriş
    sayfası dahil her yolu dışarı açıyor. Demo hesaplarının parolaları README'de herkese
    açık; gerçek dükkân verisiyle tünel açık kalırsa adresi bulan biri giriş ekranına
    ulaşır (kaba kuvvet kilidi S9 var, tek savunma o ve rastgele tünel adresi).
  - Kanıt: WS-SCAN spike ve Phase 2 (2026-10-09); README "Telefonla barkod okutma" adımları.
  - Yapılacak: tüneli yalnız `/tara`, `/api/tara/*`, `/_next/static/*` yollarına sınırlamak
    (cloudflared ingress yol kuralları ya da Cloudflare Access) ya da sabit adlı, erişim
    kontrollü tünel. O zamana kadar: tünel yalnız test/kullanım süresince açık.
  - Bağlı: `SECURITY_MODEL` S18, `ARC-14`, T137.
  - Doğrula: tünel adresinden `/giris` 403/404, `/tara` ve `/api/tara/*` çalışıyor.
  - Kaynak: WS-SCAN kapanışı, 2026-10-09.

- [ ] **T42 (P1)** - deploy - **Vercel + Supabase üretim kurulumu**
  - Kod tarafı T114–T119 ile hazır. Hesap kurulumu, plan kararı (`OPS-02`) ve ilk
    migration insana ait; adımlar `docs/uretim-runbook.md`'de.
  - Önkoşul: T121–T126, T129. Zamanlayıcının canlıda kurulması (T112) bu işin parçası.
  - Sıra: önce çevrim içi test ortamı (T144, `OPS-12`); üretim ayrı ortam ve veritabanı.

- [ ] **T110 (P1)** - arayüz - **JS kapalıyken formlar kullanılamıyor (streaming Suspense)**
  - BLOKE: `UX-08`. Depodaki tarayıcılar gerçekten JS'sizse P0'a çıkar.

- [ ] **T91 (P1)** - araştırma - **Fiyat senaryolarını gerçek kullanıcıda gözlemle**
  - Kalan iki soru: 5 yıllık ürünün faturası var mıydı (varsa T90'ın endeks yarısı
    gereksiz olabilir); enflasyon zararını satarken mi sonradan mı fark etti.
    T90'dan önce yapılmalı.

## P2

- [ ] **T315 (P2)** - mobil - **Küçük barkodlarda kamera zaman zaman yanlış numara okuyor**
  - Neden: iPhone Safari gerçek cihaz kabulünde küçük barkodlarda zaman zaman etikettekinden farklı
    bir numara ekrana düştü (kullanıcı raporu, 2026-12-17). Başka bir kayıtlı ürüne yönlendirme
    gözlenmedi; ama yanlış değer kayıtlı bir barkoda denk gelirse yanlış ürün açılır ve o ürüne
    hareket yazılabilir. Kayıtsız değerde yönetici yanlış barkodla "Yeni ürün oluştur"a gidebilir.
  - Kanıt (kod incelemesi; neden gerçek cihazda kanıtlanmadı): kabul iki ardışık çözümlemenin aynı
    değeri vermesine bağlı (`nextScanState`, `apps/web/src/app/tara/scan-logic.ts:68`), ardışık
    kareler neredeyse aynı görüntü; barkodsuz kare adayı silmiyor. Biçimler EAN-13, EAN-8, UPC-A,
    UPC-E, Code 128 (`scan-logic.ts:14`); EAN-8 ve UPC-E kısmi EAN-13 okumasının bilinen kaynağı.
    ZXing (iPhone her zaman WASM) varsayılanlarla: `tryHarder`, `tryRotate`, `tryInvert` açık,
    `minLineCount: 2` (barcode-detector 3.2.2). `/barkod` okunan biçimi göstermiyor ve
    kaydetmiyor; yanlış okumanın biçimi bilinmiyor. Yanlış okuma örneği (beklenen/okunan) yok.
  - Seçenekler (karar değil): teyit sayısını ya da teyitler arası süreyi artırmak; kullanılmayan
    biçimleri kapatmak; `tryInvert`/`tryRotate`'i sınamak; okunan biçimi ekranda göstermek;
    bilinmeyen barkodda "Yeni ürün oluştur"dan önce barkodu teyit ettirmek.
  - Bağlı: T290 (gerçek cihaz kabulü), T168, WS-SCAN.
  - Doğrula: küçük ve normal boy etiketlerle gerçek cihazda yanlış okuma örnekleri (beklenen,
    okunan, hane sayısı, sonuç) toplanır; düzeltmeden sonra aynı etiketlerle tekrar; okuma hızı
    ölçülerek gerilemediği gösterilir.
  - Kaynak: v2 yayın öncesi manuel kabul (kullanıcı), 2026-12-17.

- [ ] **T311 (P2)** - test - **`cron.test.ts` "bütün tenant listesi (T34)" grubu tam paket yükünde 30 sn sınırını aşıyor**
  - Neden: yerel `pnpm test`'te core paketi bu gruptaki testlerde 30 sn'de zaman aşımına düşüyor;
    `pnpm -r` ilk hatada durduğu için web paketi hiç koşmuyor. Gerçek bir cron kırmızısı bu
    gürültünün içinde gözden kaçabilir ve web testlerinin koşmadığı fark edilmeyebilir. Cron
    davranışı bozulmuyor: dosya tek başına yeşil.
  - Kanıt: S8a (2026-12-17) ve S9 (2026-12-17, saat 12:32–12:45, T122 penceresi dışında) tam
    koşuda "deneme hakkı bitince tur BAŞARISIZ dönüyor" ve "düşen tenant hatası cron yanıtına sorgu
    değerlerini taşımıyor (T204)" 30,0 sn'de kırmızı; `pnpm exec vitest run src/cron.test.ts`
    20/20 yeşil (12,9 sn). `packages/core/src/cron.test.ts:289`. CI sonucu bu dalda yok.
    2026-12-21 (`feature/ux-metin-animasyon`, yalnız web değişikliği): tam koşuda aynı iki teste ek
    olarak "bir tenant DÜŞERSE diğerleri yine çalışıyor" da kırmızı (biri zaman aşımı değil,
    `expected [ …(25) ] to include 'admin@cron-ikinci.test'`); dosya tek başına yine 20/20.
  - Bağlı: T207 (aynı makinede aynı sınır), T122 (00:00–03:00 cron kırmızısı, ayrı neden), T109
    (kararsız test kapı dışına alınmaz).
  - Doğrula: tam `pnpm --filter @stok/core run test` koşusunda grubun süresi ölçülür; darboğaz
    (paylaşılan veritabanı yükü mü, `seedTestTenant` mı) belirlenmeden sınır gevşetilmez, test kapı
    dışına alınmaz.
  - Kaynak: T299 S9, 2026-12-17.

- [ ] **T299 (P2)** - tasarım - **Tasarım v2 temel dalı iş paketi (S2–S9)**
  - Neden: orijinal v2 görünümü (`68f7245`) development ile birleştirildi (M, `bf67be6`,
    `feature/tasarim-v2-temel`, push yok); ilk yayın öncesi gezinme ve gizli bölümler kalıyor.
  - Dilimler: S2 gezinme (`PRD-34`) — manuel kabul 2026-12-16, yerel commit, push yok; S3 gizli bölümler
    (`PRD-33`: Raporlar, Tedarikçiler, Raf/Konum, ürün detayındaki Tedarikçi fiyatları kartı ve
    tedarikçi kısayolları; veri ve altyapı korunur) — kod ve etkilenen E2E hazır (59 geçti,
    tedarikçi ekranının 4 senaryosu K2 ile atlandı), manuel kabul 2026-12-16, commit alındı; S4 panel
    (yalnız test: yetki kapıları ve hareket azaltma, `panel-yetki.spec.ts`; uygulama kodu değişmedi),
    manuel kabul 2026-12-16, commit alındı; S5 Stok — Excel düğmesi bandın eylem satırına taşındı,
    sıra Excel'e aktar, Dosyadan Aktar, + Yeni ürün (`ExportControl` `tone="band"`; davranış, süzgeç,
    satır sayısı, kuyruk ve yetki aynı), T300 kök neden düzeltmesi, T303 (`/hareketler` aynı kök
    neden), üç rol düğme testleri; manuel inceleme bulgusu B2: boşluksuz uzun ad ve kategori, otomatik
    tablo düzeninde sütunu metnin tam genişliğine açıp diğer sütunları kutunun dışına itiyordu
    (1280 px'te tablo 3479, kutu 1038; development ve v2'de de aynı). Düzeltme: Ürün ve Kategori iç
    öğesine `max-w` ve `[overflow-wrap:anywhere]`; `stok-yerlesim.spec.ts` 1280/1920 px'te bütün
    başlık ve satır değerlerinin kutuda olduğunu ölçüyor, sınır kaldırılınca kırmızı (dogrula). B2'nin
    yan etkisi (manuel inceleme): `anywhere` hücrenin asgari genişliğini tek harfe indirdi; tablo
    `min-w`'ye sıkışınca (320–1024 px) Ürün alanı 62 px'e düştü, "Beyaz Ataç" harf harf kırıldı (satır
    380 px). Düzeltme: Ürün `min-w-[11rem]`, Kategori `min-w-[5rem]`; 1280 px kutuya sığıyor, daha
    darda tablo kendi kutusunda kayıyor. Test süzgeçsiz listede yedi genişlikte; taban kaldırılınca
    kırmızı (dogrula). Manuel kabul 2026-12-16, commit alındı (T300, T303 kapandı). S6 Dosyadan Aktar
    (görsel; kurallar, eylemler, onaylar değişmedi): tür etkisi (Mal Kabul EKLER, Envanteri Güncelle
    EŞİTLER) her zaman açık, ayrıntılı kurallar `<details>` içinde; tekrar dosya onayı "Onay
    gerekiyor" kutusunda (tek engelleyici durum), yeni depo onayı engelleyici gösterilmiyor; sonuçta
    "Kontrol gerektiren satır yok"; T294 `min-w-0`; çift başlık kalktı. S6 geri bildirimi
    (2026-12-16): önizleme özeti kaldırıldı, yerine "Kaydedilen değişiklikler" (T304, `DAT-39`);
    önizlemede tekrarlar sadeleşti (iki kapalı fiyat seçeneği tek not, açık seçeneğin notu panelde;
    Mal Kabul paragrafı yalnız depo; envanter notundaki fiyat cümlesi). Manuel kabul
    2026-12-17, commit alındı (T294, T304 kapandı). İzole veritabanı seed ile sıfırlandıktan sonra
    etkilenen aktarım E2E 39/39 (önceki `t221` kırmızısı manuel kabulde açılan bir deponun veri
    bağımlılığıydı, kod hatası değildi). S7 Kullanıcı yönetimi (K1 core, K2 etiket tablosu, K3 yeni
    kullanıcı; BUILD onayı 2026-12-17): "Değiştir" → "Güncelle" (değişiklik yokken pasif, değişince
    birincil), yetkili çalışan bilgi kutusu `accent-soft` zeminde ve "Verilecek yetkiler" listesi;
    bayrak false → true onay penceresi (eklenen ve verilmeyen yetkiler `PERMISSION_LABELS`'tan),
    core onayı (`SEC-17` eki, `AUTHORIZED_STAFF_UNCONFIRMED`), JS'siz `noscript` onay kutusu.
    Manuel inceleme eki (2026-12-17): bayrağın kaldırılması da aynı pencereyle (kaybedilecek ek
    yetkiler, "Vazgeç" / "Yetkiyi kaldır") ve core onayıyla (`AUTHORIZED_STAFF_REVOKE_UNCONFIRMED`);
    rol yükseltme ve pasifleştirme etkilenmiyor. Pasifleştir/Aktifleştir ayrı form. Testler: core
    K13 7 senaryo (dogrula: verme 3, kaldırma 1 kırmızı), shared 115/115,
    `s7-kullanici-yonetimi.spec.ts` 5/5, `yetkili-calisan`, `t38` yeşil (`mobil-menu` ilk turda).
    Bulgular: T305 (rol yükseltme onayı, gelecek), T306 (JS'siz panel görünmüyor, S7 öncesi).
    Manuel kabul 2026-12-17, commit alındı. S8 ayrı planla ve onayla.
  - S8a (panel düzeni veri katmanı, `DAT-40`): kart listesi ve şema (`shared/dashboard.ts`),
    core okuma/kaydetme/varsayılana dön (`core/dashboard-layout.ts`), migration 0025
    (`users.dashboard_layout` + CHECK). Migration yalnız `stok_test_core`, `stok_test_db`,
    `stok_test_v2_temel`'e uygulandı (kullanıcı onayı 2026-12-17); `stok_test_v2_temel`'de 29
    kullanıcı satırı öncesi/sonrası birebir. Testler: shared 120/120, db 327/327,
    `dashboard-layout.test.ts` 10/10 (dogrula: kullanıcı filtresi kaldırılınca 4 kırmızı). Core
    tam paket 1246/1251: kırmızılar bu işten değil (T122 cron ×2, T207 invariant, T34 cron yük
    altında zaman aşımı; tek başına yeşil). Commit alındı. Sıradaki S8b (çizim), ayrı onayla.
  - S8b (panel düzene göre çiziliyor, `DAT-40`): yalnız `panel/page.tsx`. Bant sabit; gizli kart
    çizilmiyor; özet ızgarası görünen kart sayısına göre (`KPI_GRID`, 5 kartta bugünkü dizge);
    sütun boşalınca kalan sütun tam genişlikte; geniş kartlar iki sütunun altında tam genişlikte
    (K-S8b-1); `--i` yalnız görünen kartlardan. Varsayılan düzende panel yapısı (sınıf, `--i`,
    bölüm, bağlantı) yönetici, çalışan ve yetkili çalışanda BUILD öncesiyle birebir. Testler:
    `s8-panel-duzeni.spec.ts` 5/5 (dogrula: beşli ızgara 4 kartta 275 px delik, kırmızı),
    `panel-yetki`, `yetkili-calisan`, `t244`, `demo-yolu`, `mobil-menu` ile 30/30. Bilinen:
    geniş "Son hareketler"de grafiğin altında boş alan (ray uzun); kullanıcı kararıyla şimdilik
    dokunulmadı. Manuel kabul 2026-12-17 (üç örnek düzen, `s8b-kabul-*` test hesapları), commit
    alındı. Açılış ve kart animasyonları korunacak (kullanıcı notu). Sıradaki S8c (düzenleme modu).
  - S8c ("Paneli düzenle", yerinde düzenleme, `DAT-40`): bantta "Hareket gir" yanında nötr hap;
    `/panel?duzenle=1`. Yerleşim tek yerde (`panel/panel-layout.tsx` `arrangePanel`, normal panel
    ve önizleme ortak); istemci `panel/panel-editor.tsx` taslak tutuyor: Gizle, Geniş/Normal,
    "Gizli kartlar" çipleriyle geri ekleme, Varsayılana dön (yalnız taslak), Vazgeç, Kaydet
    (değişiklik yokken pasif). Kart içeriği `inert`. Kayıt hatası döndürülüyor, taslak duruyor;
    kayıt sürerken denetimler kapalı. Açılış animasyonu düzenleme açılırken bir kez; sonra
    `.kademe` kapsayıcıdan bastırılıyor, sayaç `SayacHareket` bağlamıyla (varsayılan açık, başka
    ekran değişmiyor). Varsayılan düzen NULL yazılıyor. Normal modda panel yapısı yönetici,
    çalışan ve yetkili çalışanda BUILD öncesiyle birebir; tek fark bant düğmesi. Testler:
    `panel-layout.test.ts`, `s8c-panel-duzenleme.spec.ts` 8/8 (dogrula: `inert`, değişiklik
    denetimi, animasyon bastırma, çift gönderim, taslak koruma; beşi de kırmızı), regresyon ile
    38/38; web birim 257/257. Bilinen: düzenlemede kart denetimleri "Tümü" bağlantısının üstüne
    biniyor (bağlantı zaten `inert`). Manuel kabul 2026-12-17, commit alındı. Açılış animasyonu
    karar olarak kayıtlı (`UX-11`). Sıradaki S9 (final doğrulama), önce plan.
  - S9 (final doğrulama, 2026-12-17; uygulama kodu değişmedi): statik kapılar yeşil (lint,
    typecheck, `git diff --check`, `check-pnpm-filter`, drizzle "No schema changes", build).
    `pnpm test`: shared 120/120, db 327/327, core 1248/1251, web 257/257; core kırmızıları bilinen
    yük zaman aşımları: T207 `invariant.test.ts` (120 sn ile 2/2, test 34,6 sn) ve T34
    `cron.test.ts` ×2 (tek başına 20/20; T311). İlk koşu bilgisayar uykusunda bozuldu, yeniden koşuldu.
    Migration 0025 üç test veritabanında yerinde (sütun, CHECK, 26. kaydın hash'i dosyayla aynı).
    Yedek ve geri yükleme: `stok_test_v2_temel` `pg_dump -Fc` → yeni `stok_test_s9_geri`;
    84 kullanıcı, 14 düzen, düzen özeti, `s8b-kabul-2`/`-3` düzenleri, 19 tablonun satır sayısı,
    119 kısıt, 19 politika ve RLS bayrakları aynı; CHECK geri yüklenen veritabanında da reddediyor.
    Döküm silindi; `stok_test_s9_geri` yerinde bırakıldı. Tam E2E seed sonrası izole veritabanında
    `E2E_IZOLE_DB=1` ile 171 geçti, 4 atlandı (`b2b-tedarikci`, `PRD-33`), 0 kırmızı (bayraksız
    ilk koşu 43 izole testi atlıyordu, kanıt sayılmadı). Başarısız iş gerçek satırla (Yılmaz, bir
    `FAILED`): yönetici bantta, zilde (24 = 23 kritik + 1) ve `/saglik`'ta görüyor; çalışan ve
    yetkili çalışan görmüyor (zil 23, `/saglik` → `/panel`). `UX-11` tarayıcıda: ilk yüklemede
    `oynuyor`, yenilemede `goruldu`; kademe `kart-giris` 560 ms, gecikme `--i` × 60 ms, sıra 0–8;
    harf `harf-giris` 480 ms; sayaç `bekliyor` → `bitti`; hareket azaltılınca kademe ve harf
    `none`, sayaç `bitti`. `sr-only` taraması (320/375/768/1280; 8 ekran ve Menü): sayfa taşması
    yok; görünüm dışındaki `sr-only` öğeleri tablo kaydırma kabında. Ürün detayı altı sekmede
    (`bilgi`, `stok`, `depolar`, `gecmis`, `degisiklik`, `fiyat`) aynı dört genişlikte: taşma 0,
    görünüm dışında `sr-only` yok.
    Bağımlılık denetimi 4 orta, yüksek ve kritik yok (T310). Telefonda barkod kabul senaryosu depo
    dışında hazır; HTTPS kurulumu ayrı onay bekliyor (T290). Bulgular T307–T311. Belge:
    TEKNIK_SARTNAME v2 kayıtları, runbook 0024/0025. Push, CI, PR ve merge yok.
  - Yayın öncesi manuel kabul (kullanıcı raporu, 2026-12-17; 3203, izole `stok_test_v2_temel`):
    kontrol listesi A–F geçti (giriş/oturum, gezinme, panel, stok ve ürün, hareket ve geçmiş,
    yönetim). Depolar arası transfer ikinci depoyla çalıştı (T314: tek depoda açıklama yok).
    Uygulama iPhone Safari ve Android'de çalışıyor. Barkod (G): iPhone ve Android'de kamera ve gerçek okuma çalıştı; ölçülmemiş senaryolar T290'da, küçük barkodlarda yanlış okuma T315'te açık. Fiyat
    geçmişi ve stok değeri davranışı onaylandı; gelecek işler T312, T313 (ilk yayın dışında).
  - Yayın (2026-12-17): PR #30 → `development` `8001c82`, PR #31 → `main` `51793e2`; üç CI
    koşusu yeşil (1.955/1.955 test, E2E 171 geçti ve 4 atlandı). Lightsail demo/staging'e dağıtıldı,
    migration 0020–0025 uygulandı, canlı manuel kabul GO (kullanıcı raporu; `CURRENT_STATE.md`
    "Deploy"). Kapanış kullanıcı kararı bekliyor.
  - Doğrula: her dilimde etkilenen E2E; birleştirme öncesi tam E2E izole veritabanında.
  - S9 doğrulama kapsamı:
    - Bilinen test sınırları korunur, kapı dışına alınmaz: T122 (00:00–03:00 arası yerel saatle
      cron kırmızısı; `TZ=UTC` ile yeşil), T207 (`invariant.test.ts` bu makinede 30 sn sınırı;
      120 sn ile yeşil), T34 cron testi tam paket yükünde zaman aşımı (S8a koşusu, tek başına
      yeşil). Final core koşusu 03:00 sonrası ve kırmızılar adıyla raporlanır.
    - S8: migration 0025'in temiz kurulumda ve yerinde uygulanması; yedek ve geri yüklemenin
      sütunu taşıdığı (S8a'da yalnız kod incelemesi).
    - Panel E2E toplu tekrarı (13 dosya): demo-yolu, t219, t244, t257, t127, t223, t232, t233,
      t263, prd26, t171, t109-tema, t258.
    - Taşma taraması: diğer ekranlardaki 11 `sr-only` kullanımı aynı kaçışı yapabilir (T300/T303
      kök nedeni). Ölçüm giriş animasyonları BİTTİKTEN sonra yapılmalı (T303, Kapananlar).
    - Başarısız iş uyarısı GERÇEK veriyle sınanmadı. Kanıt: `stok_test_v2_temel`'de
      `background_jobs` boş (salt okunur sayım, 2026-12-16); core testi (`stock.test.ts`
      "çalışana başarısız iş sayısı alanı HİÇ konulmuyor") da FAILED satırı eklemiyor, yalnız
      alanın yokluğuna bakıyor. Bu yüzden `panel-yetki.spec.ts` ve `yetkili-calisan.spec.ts`'teki
      "arka plan işi uyarısı yok" kontrolü veri olmadan da geçer. S9: izole veritabanında en az bir
      `FAILED` iş varken yönetici panelde ve zilde uyarıyı (`/saglik`) görüyor, çalışan ve yetkili
      çalışan hiçbir yerde görmüyor. Veri hazırlığı ayrı onayla.
  - Kaynak: tasarım v2 temel planı ve kullanıcı onayları, 2026-12-16.

- [ ] **T297 (P2)** - core - **Log sızıntısı testi süre 25 ms çıkınca sebepsiz kırmızı yanıyor**
  - Numara: tasarım dalında önce T283, sonra T286'ydı; `development` iki numarayı da paralelde
    başka görevlere verdiği için `feature/tasarim-v2-temel` birleştirmesinde (2026-12-16)
    T297'ye taşındı. Yalnız tasarım dalında görüldü; `development`'ta yeniden üretilmedi.
  - Neden: test `unitPrice: 25` ile hareket yaratıp log satırındaki hiçbir değerin tam `'25'`
    olmamasını istiyor; aynı satırdaki `latencyMs` (`Date.now() - started`) tam 25 ms
    çıktığında fiyat sızmış sayılıyor. CI'da ara sıra kırmızı yanar, kırmızı CI'da sürüm
    çıkmaz (`OPS-13`); "kararsız" diye kapı dışına alınma riski var (T109'un dersi).
  - Kanıt: `packages/core/src/observability.test.ts:169`, `observability.ts:114`. 2026-12-12
    `pnpm test`: `birim fiyat değer olarak log a sızmış: expected [...] to not include '25'`
    (`feature/tasarim-v2`, core koduna dokunulmamıştı). Süre değerinin tam 25 olduğu doğrudan
    görülmedi; satırdaki 12 değerden sayısal olan yalnız `latencyMs`, bu yüzden çıkarım.
  - Bağlı: T109, `PRC` fiyat gizliliği (D7).
  - Doğrula: değer kontrolünde `latencyMs` hariç tutulur ya da süreyle çakışamayacak bir fiyat
    (ör. `25,37`) kullanılır; `latencyMs`'i 25'e sabitleyen bir saat taklidiyle eski testin
    kırmızı, yenisinin yeşil olduğu görülür.
  - Kaynak: tasarım v2 pilotu test koşusu, 2026-12-12.

- [ ] **T298 (P2)** - web - **`next start` E2E koşusunun sonunda Windows'ta yerel çökmeyle kapandı**
  - Numara: tasarım dalında T284'tü; `development` aynı numarayı başka göreve verdiği için
    `feature/tasarim-v2-temel` birleştirmesinde (2026-12-16) T298'e taşındı. Yalnız tasarım
    dalında görüldü.
  - Neden: sunucu süreci 0xC0000409 (`STATUS_STACK_BUFFER_OVERRUN`, Node'da genellikle hızlı
    sonlandırma) ile çıktı; o an koşan test hata sayfası gördü. Üretimde olursa kapsayıcı yeniden
    başlayana kadar herkes için kesinti, log'da JS yığını yok.
  - Kanıt: 2026-12-12 `test:e2e:ci` (78 geçti), yaklaşık 4. dakikada
    `[WebServer] [ELIFECYCLE] Command failed with exit code 3221226505`, hemen ardından
    `telefon-tarama.spec.ts` Kaydet'te hata kartı. Test tek başına iki kez yeşil; yeniden
    üretilemedi. Kök neden bilinmiyor (bellek, yerel modül ya da SSE köprüsü tahmin, doğrulanmadı).
  - Bağlı: T171 (Lightsail bellek ölçümü), `ARC-14` telefon köprüsü.
  - Doğrula: tam E2E'yi birkaç kez `next start`'a karşı koş; çökme tekrarlarsa
    `NODE_OPTIONS=--report-on-fatalerror` ile rapor al.
  - Kaynak: tasarım v2 pilotu test koşusu, 2026-12-12.

- [ ] **T271 (P2)** - core - **Depo transferi ve depoya atama geri alınamıyor (T127 Dilim 4)**
  - Manuel kabul (2026-12-11, kullanıcı bildirimi ve ekran görüntüleri; `stok_test_manual`,
    `127.0.0.1:3100`): geçti. DEM-0038'de toplam 114 adet korundu: Ana Depo 100 / ikinci depo 14
    iken 30 adet transfer → 70/44; transfer geri alınınca 100/14; 100 adetlik atama geri alınınca
    Ana Depo 0, ikinci depo 14, atanmamış 100. Migration 0023 canlıda yok. Geliştirme, CI ve temel
    manuel kabul tamamlandı; görev açık, nihai kapanış yayın öncesi doğrulamada (kullanıcı kararı
    2026-12-12).
  - Neden: `reverseMovement` tek satırlı hareketi geri alıyor. Transfer iki bacaklı
    (`transfer_id`, `DAT-27`): tek bacağın tersi toplamı değiştirir, iki bacağın tersi tek
    transaction ve iki depo kovasında yeterlilik ister. Yanlış depoya yapılan transfer bugün ancak
    ters yönde ikinci bir transferle düzeltiliyor; iki transfer birbirine bağlı görünmüyor.
  - Kanıt: `reversalTypeBlock` (`movements.ts`) ve `guard_movement_reversal` (migration 0021)
    `TRANSFER_IN` / `TRANSFER_OUT` satırını reddediyor; düğme de çizilmiyor (`isReversibleReason`).
  - Bağlı: T127, `DAT-33`, `DAT-27`. CHECK `movements_reversal_ck` ve tetikleyici transfer sebebini
    sabit listeyle eliyor; ikisi de yeni migration ile değişmeli.
  - Doğrula: iki bacak birlikte geri alınıyor, toplam değişmiyor, tek bacak geri alınamıyor;
    hedef depoda yeterli stok yoksa ret; `dogrula`.
  - Kaynak: T127 BUILD (2026-12-08), kullanıcı kararı: transfer ve atama Dilim 4'e ayrıldı.
  - Durum (2026-12-09): Dilim 1–3 uygulandı (kurallar `DAT-33` T271 eki; kullanıcı kararları
    K1–K5). `development`'ta `51c3140`, CI #201 yeşil; manuel kabul bekliyor, T271 açık. Migration
    0023 CI'da, izole test veritabanlarında ve yerel demoda (`stok`, 24/24) uygulandı; canlı
    veritabanına uygulanmadı.
    - Düzeltme: yukarıdaki "Bağlı" satırındaki tahmin tutmadı. CHECK `movements_reversal_ck`
      değişmedi; yalnız tetikleyici fonksiyonu değişti ve bir tetikleyici eklendi. Yeni sütun,
      sebep kodu ve indeks yok.
    - Dilim 1 (veritabanı): migration 0023. `guard_movement_reversal` transfer bacağını özgün
      hareket olarak kabul ediyor; ertelenmiş kısıt tetikleyicisi
      `movements_transfer_reversal_pair` COMMIT anında özgün transferin iki uyumlu bacağını ve
      ikisinin de geri alındığını sınıyor. Mevcut satırlar okunmuyor ve yazılmıyor.
    - Dilim 2 (çekirdek): `reverseMovement` ve `getReversalPreview` transfer bacağında iki ters
      satırı tek transaction'da yazıyor (`REVERSAL_IN` kaynak kovaya, `REVERSAL_OUT` hedef depoya;
      anahtarlar `:rev-out` / `:rev-in`). Kilit sırası `transferStock` ile aynı. Gösterilen
      toplam, kaynak ve hedef miktarları kilit altında yeniden sınanıyor; sonraki sayım için açık
      onay sunucuda da isteniyor. Tek satırlı hareketin geri alma yolu değişmedi.
    - Sayım onayı düzeltmesi (2026-12-09, commit öncesi denetim bulgusu): onay yalnız "evet/hayır"
      idi; onaylanan sayımdan sonra yapılan ikinci sayım, miktarlar başka hareketle eski değerine
      dönünce fark edilmiyordu. Onay artık kaynak ve hedef kovanın en son sayım satırının kimliğine
      bağlı (`acknowledgedFromCountId` / `acknowledgedToCountId`); kilit altında tutmuyorsa ya da
      eksikse `REVERSAL_CONFIRM_REQUIRED` (`LATER_COUNT`), pencere güncel önizlemeyi gösterip
      kutuyu sıfırlıyor. Migration değişmedi.
    - Dilim 3 (ekran): "Geri al" düğmesi transferin iki satırında; onay penceresi kaynak, hedef,
      miktar, iki kovanın önceki ve sonraki miktarı, "Toplam stok (değişmez)", sayım uyarısı ve
      onay kutusu gösteriyor; atamada kaynak "Atanmamış Stok". Rapor sorguları değişmedi:
      transfer sebepleri ve geri alınan çift faaliyet göstergelerinde zaten yoktu.
    - Kanıt: `transfer-reversal.test.ts` 32/32 (düzeltme öncesi 28/28; dört yeni sayım işaretçisi
      testi, kasa açığı testi sapmalı satışla tutarı da sınıyor); `dogrula` 18/18 ve işaretçi
      düzeltmesi için 3/3 mutasyon kırmızı (çift
      bütünlüğü, ters miktar, kiracı koşulu, yetki, tekil indeks, hedef yeterliliği, tetikleyicinin
      varlığı ve ertelenmesi, depo arşivi ve depo kilidi, anahtar eşleşmesi, onaylanan miktarlar,
      sonraki sayım onayı, rapor süzgeçleri); her mutasyondan sonra dosyalar geri yüklendi, git
      durumu aynı. `t271-transfer-geri-alma.spec.ts` 7/7 (masaüstü, 375 px, yeniden onay). Migration 0023 iki
      verili kopyada (`stok_test_mig_t271a`: 6.020 hareket, 10 transfer satırı, 7 ters satır;
      `stok_test_mig_t271b`: 6.004 hareket, 10 transfer satırı): veri, politika, RLS, yetki,
      indeks, kısıt ve sütun özetleri aynı; fark yalnız migration kaydı, bir tetikleyici, bir
      fonksiyon ve değişen fonksiyon gövdesi. Kopyalarda gerçek COMMIT ile: tek bacak, yanlış
      miktarlı ikinci bacak ve farklı transferlerin bacakları reddedildi, satır kalmadı; iki bacak
      birlikte yazıldı, toplam aynı, defter ile projeksiyon uyuşmazlığı 0. Demo veritabanının
      migration sayısı sınama öncesi ve sonrası 23.
    - Yerel kapılar (2026-12-09): typecheck temiz, proje klasörlerinde lint 332 dosya 0 hata,
      drift "No schema changes", derleme temiz, denetim üretim 2 ve genel 3 orta, yüksek/kritik 0.
      Testler: `shared` 113/113, `db` 327/327, `web` 222/222, `core` 1.155/1.158. Üç kırmızı bilinen
      sorun: T207 zaman aşımı (1) ve T122 gün sınırı (2; koşu yerel saatle 01:16'da başladı,
      `TZ=UTC` ile `cron.test.ts` 20/20). Taze izole veritabanında tam E2E 106/106. `pnpm lint`
      yalnız izlenmeyen `~/` yüzünden kırmızı (T206). Bu sayılar sayım onayı düzeltmesinden önceki
      tam koşudan; düzeltmeden sonra hedefli koşuldu: `transfer-reversal.test.ts` ve
      `reversal.test.ts` 79/79, `shared` 113/113, T271 E2E 7/7, T127 E2E 7/7, typecheck ve lint
      temiz. Tam birim ve tam E2E düzeltmeden sonra yerelde yeniden koşulmadı; CI #201'de koştu.
    - Commit ve CI (2026-12-09): `51c3140` `development`'a push edildi; `main`'in 32 commit önünde,
      0 geride. CI #201 (çalışma `48183908410`) ilk denemede üç işte yeşil: birim 1.824/1.824
      (`shared` 113, `db` 327, `core` 1.162, `web` 222); `transfer-reversal.test.ts` 32/32 (sayım
      işaretçisi testleri dahil); tam E2E 107/107 (4,5 dk, yeniden deneme yok),
      `t271-transfer-geri-alma.spec.ts` 7/7 (yeniden onay testi 6,3 sn). Regresyon: T127 core 47/47
      ve E2E 7/7, T245 core 32/32 ve E2E 4/4, `tenant-reset.test.ts` 15/15, T226 2/2, T229 7/7,
      T255 3/3, T262 4/4, T263 5/5. Lint 332 dosya 0 hata (Linux ve Windows), typecheck, derleme
      temiz, drift "No schema changes"; demo yolu işi taze veritabanında migration'ları (0023 dahil)
      hatasız uyguladı. Denetim: üretim 2, genel 3 orta; yüksek/kritik 0. `dogrula` toplam 21/21
      (yerel). T207 (`invariant`, 6,9 sn) ve T122'nin iki kasa açığı testi CI'da geçti (CI UTC'de
      koşuyor; yerel kırmızı saat dilimi kaynaklı).
    - Sınırlar: depolu işletmede atanmamış kova sayılamadığı için atamada sayım uyarısı yalnız
      hedef depodan gelir. Farkı sıfır olan sayım uyarıda görünmez (T155). Aynı anahtar transferin
      öbür bacağından gelirse aynı işlem sayılır. İki bacağı uyuşmayan transferde önizleme
      "geri alınamaz" hatası verir.
    - Belge commit'i ve CI (2026-12-09): `2df867e` push edildi; `main`'in 33 commit önünde, 0
      geride. CI #202 (çalışma `48315195496`) ilk denemede üç işte yeşil: birim 1.824/1.824, tam
      E2E 107/107, yüksek/kritik denetim bulgusu 0.
    - Yerel demo migration 0023 (2026-12-09): `pnpm migrate` ile hatasız, 23 → 24/24. Kalıcı yedek
      `C:\stok-yedek\stok-20261209-140424Z.dump` izole kopyaya geri yüklenerek doğrulandı. Veri
      özetleri değişmedi; fark yalnız 0023 nesneleri. İzole `stok_test_core`'da T271 ve T127 core
      79/79; salt okunur duman testi 22/22. Demoda depo yok: transfer ve atama senaryoları yalnız
      izole ortamda sınandı. Ayrıntı ve kanıt: CURRENT_STATE "Yerel demo veritabanı".
    - Kalan: manuel kabul; canlı veritabanına migration 0023.
      `docs/TEKNIK_SARTNAME.md` kaydı toplu manuel kabul sonrasına bırakıldı.
  - Sıra (kullanıcı kararı 2026-12-08): manuel kabul öncesindeki son özellik; başlanmadı.

- [ ] **T249 (P2)** - güvenlik - **Next.js dışındaki yüksek/kritik bağımlılık açıkları (`pnpm audit`)**
  - Neden: CI #131 (`afbf870`) "Bağımlılık denetimi" adımı 51 bulgu raporluyor (5 critical, 14 high);
    adım `continue-on-error`, kimse görmüyor. T248 yalnız `next` ve `sharp` satırlarını kapatıyor.
  - Çalışma zamanı (`packages/core`): `nodemailer` <9.1.0 (high), `zod` (high),
    `exceljs > archiver > … > brace-expansion` (high, DoS). Dependabot PR #7 (`nodemailer` 10) ve #8
    (`zod` 4) büyük sürüm; davranış değişikliği ayrıca incelenmeli.
  - Yalnız geliştirme (vitest/coverage üzerinden; üretim imajına girdiği doğrulanmadı): `tinypool`
    (critical ×2), `vite`, `source-map-js`, `brace-expansion`.
  - Yapılacak: her paket için uygulanabilirlik ve yamalı sürüm; en küçük güvenli yükseltme ya da
    gerekçeli kabul. Denetim adımının bloklayıcı olup olmayacağı ayrı karar.
  - Canlı (2026-11-29, kullanıcı bildirimi): Dilim 1–4 PR #25 ile `main`'de ve Lightsail'de
    (`94e0f3d`); CI #164 yeşil.
  - Durum (2026-11-26): Dilim 1–4 `development`'a push edildi; `main`'de ve Lightsail'de yok.
    CI #141 (`b1f569f`, Dilim 1–3 + belge) ve #143 (`1b70fac`, Dilim 4) yeşil, üç iş.
    - Dilim 1 `bfdde11`: `brace-expansion` 1.1.22 / 2.1.8 / 5.1.0, `source-map-js` 1.2.4 (yalnız kilit).
    - Dilim 2 `ea568e3`: `nodemailer` 10.6.1; `@types/nodemailer` kaldırıldı (paket kendi tiplerini
      getiriyor). Yerel sahte SMTP sunucusuyla gönderim, ek ve red yolu (`MAIL_DELIVERY_FAILED`) denendi.
    - Dilim 3 `5cf4b3f`: `zod` 4.6.7. `error` parametresiyle Türkçe mesajlar korundu; boş zorunlu
      sayı alanı artık Türkçe mesaj veriyor. Tedarikçi hücreleri `z.partialRecord` (zod 4'te enum
      anahtarlı `z.record` eksik sütunlu dosyayı reddediyordu; `dogrula` ile 4 test kırmızı).
      Tedarikçi "Güncelleme Zamanı" alanında `+0300` doğrulamadan önce `+03:00`'a çevriliyor; uygulama
      tarihleri zod 4'ün sıkı denetiminde. Sıkı `.uuid()` korunuyor: yerel üç veritabanında 165.075
      kimlikte uyumsuz değer yok; Lightsail verisi taranmadı.
    - Dilim 3 kapıları (commit öncesi, yerel): typecheck, lint (proje klasörleri, T206), test shared
      109, db 327, web 191, core 854/855 (tek kırmızı T207; 120 sn sınırla 34,2 sn'de geçti), drift
      "No schema changes", `next build` 29/29, Playwright **52/52** (izole `stok_test_e2e_t249c`, port 4100).
    - Dilim 4 `1b70fac`: `vitest` ve `@vitest/coverage-v8` 4.1.12 (`tinypool` ve `test-exclude`
      kilitten çıktı). Kökte `vite` `^7.3.8` devDependency: `vitest` 4 `vite`'ı peer olarak istiyor;
      kökten çözülmezse pnpm 8.x'i (Rolldown, yeni major) seçerdi (K3, 7.x hattı). `singleFork`
      yerine `maxWorkers: 1`, izolasyon varsayılanda (K1): ölçümde her dosya ayrı süreçte, aynı anda
      tek çalışan; `dogrula`: core'da koruma kaldırılınca `rate-limit.test.ts` 2 test kırmızı, db'de
      yeşil kaldı (gereklilik db için kanıtlanmadı, koruma korunuyor). `coverage.include: ['src/**']`
      (K2): Vitest 4 varsayılanı test edilmeyen dosyaları rapordan düşürüyordu; shared için yalnız bu
      ayarı içeren yapılandırma eklendi. Kapsam yüzdeleri yeni eşleme yöntemiyle değişti (eşik yok).
      Test sayıları aynı; CI #143'te 1.482/1.482 (T207 dahil). Süre: yerelde core +%37, web +%141
      (dosya başına süreç); CI'da "Testler (kapsamla)" 156 → 134 sn (#141 → #143).
  - Denetim: başlangıçta yerel 39 bulgu (11 high). Dilim 4 sonrası yerel ve CI #143: 0 critical,
    0 high, 2 moderate; `--prod` 1 moderate. Kalanlar:
    - `esbuild` (moderate, yalnız geliştirme, `drizzle-kit > @esbuild-kit`) ve `uuid` (moderate,
      `exceljs` üzerinden, üretimde): gerekçeyle kabul edildi, kullanım yolları ve yeniden
      değerlendirme tetikleyicileri `SEC-15`'te (kullanıcı kararı K1, 2026-11-26).
  - CI politikası (K2-A, `SEC-15`): `test` işine bloklayıcı "Üretim bağımlılık denetimi" adımı
    (`pnpm audit --prod --audit-level=high`); bütün bağımlılıkların denetimi bilgi amaçlı kaldı.
    Yerel çıkış kodları: `--prod --audit-level=high` 0, `--prod --audit-level=moderate` 1 (eşik
    çalışıyor). CI #146 (`9ea548c`) yeşil: bloklayıcı adım "1 moderate", bilgi adımı "2 moderate".
  - Geliştirme ve CI doğrulaması tamamlandı (Dilim 1–4, CI #145; bloklayıcı adım CI #146). Açık
    kalma gerekçesi (K3): `main` PR'ı (ertelendi) ve Lightsail dağıtımının doğrulanması.
  - Doğrula: CI denetim çıktısında ilgili satırlar yok ya da kabul gerekçesi kayıtlı (karşılandı:
    CI #145, `SEC-15`); bloklayıcı denetim adımı CI'da yeşil (karşılandı: CI #146); değişiklikler
    `main`'de ve Lightsail'de doğrulandı (K3).
  - Bağlı: T248, T140. Kaynak: T248 PLAN incelemesi, 2026-11-06.

- [ ] **T234 (P2)** - import - **Ürün aktarımı önizlemesi, çok depolu işletmede yazılamayacak açılış stoğunu yazılacak gibi gösteriyor**
  - Neden: birden çok depolu işletmede devrin deposu bilinmiyor; satır ancak uygulamada
    `DEPOT_REQUIRED` ile "devir yazılamadı" olur (`DAT-23`). Kullanıcı önizlemede stoğun yazılacağını
    görüp onaylıyor, sonuçta devirlerin yazılmadığını raporda öğreniyor. Veri bütünlüğü bozulmuyor
    (devir yazılmıyor); kullanıcı yanlış beklentiyle onay veriyor.
  - Kanıt: UAT U12 (kullanıcı bildirimi, 2026-11-03); `DEPOT_REQUIRED` yalnız uygulamada ele
    alınıyor (`packages/core/src/import.ts:807`). Önizlemenin depo sayısına bakmadığı kod okumasıyla
    doğrulanmadı.
  - Bağlı: T218, T171, `DAT-23`, F-02.
  - Doğrula: birden çok depolu kiracıda devirli ürün dosyasının önizlemesi devrin yazılmayacağını ve
    Envanteri Güncelle yolunu gösteriyor; tek depolu ve depolu olmayan kiracıda önizleme değişmiyor.
  - Durum (2026-11-05): geliştirildi, `bfda40f`; PR #20 ile `main`'de, Lightsail `bf99ae7`
    imajında (kullanıcı doğrulaması, 2026-11-26). Önizleme depo kuralını
    yazma kapısından alıyor (`implicitDepot` → `resolveDepot`); çok depoda satır uyarısı ve
    "atlanacak", sonuç `SKIPPED` (yalnız `DEPOT_REQUIRED`); tek depoda depo adı (`PRD-23` K2, K3).
    Kanıt: `opening-import.test.ts` (çok depo, tek depo, önizlemeden sonra açılan ikinci depo,
    deposuz kiracı değişmiyor), `inventory-runs.test.ts`; `dogrula`: uyarı ve SKIPPED kaldırılınca
    kırmızı; e2e `t221-atama-bekleyen.spec.ts`.
  - Kalan (açık tutma gerekçesi): toplu manuel kabul testi.
  - Kaynak: Faz 0.3.6, UAT bulgusu, 2026-11-03.
- [ ] **T247 (P2)** - import - **Ürün aktarımı sessiz kayıplar: boş hücre değeri siliyor, okunmayan sütun ve barkod çakışması önizlemede görünmüyor**
  - Neden: (1) güncellemede boş Kategori, Marka ve Görsel hücresi mevcut değeri siliyordu
    (`raw.cells.category || null` → `updatePatch`); fiyat ve eşikte boş hücre "dokunma" idi.
    (2) Eş ad listesinde olmayan sütunlar (ör. "Birim Fiyat", "Ortalama Değer") ve aynı alana
    eşlenen ikinci başlık sessizce atlanıyordu; önizleme okunan ve okunmayan sütunları
    göstermiyordu. (3) Başka ürüne ait aktif barkod ve dosyada iki stok koduna verilmiş aynı
    barkod önizlemeden "eklenecek" diye geçiyor, kayıtta başarısız oluyordu. (4) Güncellemede
    ürün yazılıp barkod eklenemeyince satır "yazılamadı" görünüyordu; ürün değişmiş oluyordu.
  - Kanıt: kod okuması (`import.ts` `evaluateRow`, `updatePatch`, `applyRow`;
    `product-file.ts` `mapColumns`); `import.test.ts` "kayıt sırasında çıkan çakışma" testi
    önizlemeden önce var olan barkodu kayıtta yakalıyordu. Toplu ürün aktarımı PLAN'ı, 2026-11-06.
  - Durum (2026-11-06): geliştirildi, `d72e7f4` (CI #128); PR #20 ile `main`'de, Lightsail
    `bf99ae7` imajında (kullanıcı doğrulaması, 2026-11-26); şema değişikliği yok; K1 kararı: boş hücre
    korunur (`DAT-28`). (1) Boş Kategori, Marka ve Görsel hücresi güncellemede dokunulmuyor.
    (2) Okunmayan ve tekrar eden başlıklar önizleme notu; o zaman okunan sütunlar da yazılıyor;
    yalnız başlıklar sunucuya gidiyor. (3) Başka ürüne ait aktif barkod ve dosyada iki stok koduna
    verilmiş barkod önizlemede satır hatası (iki yol: tek istek ve kayıtlı aktarım). (4)
    Güncellemede barkod önizlemeden sonra başkasına geçerse rapor "Ürün bilgisi güncellendi; barkod
    eklenemedi …" (kayıtlı aktarımda `Çakışma`), devir denenmiyor. Kanıt: `import.test.ts` ve
    `import-runs.test.ts` yeni testler (K1 iki yolda, sütun notları iki yolda, barkod sahibi,
    dosya içi aynı barkod, arşivli barkod, kısmi yazım iki yolda); e2e
    `t247-aktarim-sessiz-kayip.spec.ts` (izole, 3/3); `t171-toplu-aktarim.spec.ts` yeni not metni.
    `dogrula`: barkod sahibi denetimi kaldırılınca 3, dosya içi barkod denetimi kaldırılınca 1,
    boş kategori eski davranışa dönünce 2, okunmayan sütun listesi boşalınca 2, kısmi yazım
    açıklaması kaldırılınca 2 test kırmızı; hepsi geri kondu (`cmp`).
  - Kalan riskler (bilerek bırakıldı): (a) tek istekli yolda (`commitImport`) kısmi yazım satırı
    "yazılamadı" sayılıyor, doğru bilgi yalnız mesajda; kayıtlı aktarım "Çakışma" diyor. Ayrı satır
    durumu migration gerektirirdi. (b) Önizleme ile kayıt arasında başkası barkodu alabilir: önizleme
    bunu göremez; satır kayıtta başarısız olur ve rapor dürüstçe söyler, ama önizleme sayıları o
    satır için yanlış kalır.
  - Kalan (açık tutma gerekçesi): toplu manuel kabul testi.
  - Kapsam dışı: birim değişikliği (K2), ABD sayı biçimi, çok sayfalı dosya, güncelleme
    ayrıntısı, performans (T235), ERP fiyatı ve mutabakat (K3, T242), T244–T246.
  - Bağlı: `PRC-14`, `DAT-28`, F-02, T242, T213.
  - Kaynak: kullanıcı kararı K1 ve BUILD onayı, 2026-11-06.

- [ ] **T241 (P2)** - import - **ERP ürün dosyasında ikiden fazla ondalıklı fiyat satırı reddediyordu**
  - Neden: `9,5049` gibi fiyatlar `moneySchema`'nın 2 ondalık kuralına takılıp bütün satırı hata
    yapıyordu; ürün ne açılıyor ne güncelleniyordu.
  - Kanıt: kod okuması (`schemas.ts:82–86`, `import.ts` `evaluateRow`); geçmiş kullanıcı bildirimi
    (30 Ekim ERP testi, 1.268 ürün atlandı; kaynak dosya görülmedi, sayı doğrulanmadı).
  - Durum (2026-11-06): geliştirildi, `0ceeea0`; PR #20 ile `main`'de, Lightsail `bf99ae7`
    imajında (kullanıcı doğrulaması, 2026-11-26); `PRC-15`. Ürün dosyasında
    alış ve satış fiyatı kuruşa yarım yukarı (metin/tamsayı, `roundTurkishPriceToCents`); önizlemede
    hücre sayısı, kaynak → kaydedilecek değer ve ERP farkı notu; 0,00'a inen pozitif fiyat satır
    hatası. Kanıt: `price-rounding.test.ts` 8, `price-rounding-import.test.ts` 7 test (tek istek ve
    kayıtlı aktarım yolu; kullanıcı örnekleri, boş hücre, `0`, üst sınır, eksi, belirsiz, devir);
    `dogrula`: kayan noktalı yuvarlama, sıfır reddi ve hücre sayımı kaldırılınca kırmızı; e2e
    `birim-ve-devir.spec.ts` PRC-15 senaryosu.
  - Kalan (açık tutma gerekçesi): toplu manuel kabul testi.
  - Bağlı: `PRC-12`, `PRC-14`, `PRD-18`, T242.
  - Kaynak: ERP aktarımı PLAN'ı ve BUILD onayı (B seçeneği), 2026-11-06.
- [ ] **T242 (P2)** - import - **ERP toplam maliyeti ile uygulamadaki stok değeri farkı açıklanmadı**
  - Neden: 30 Ekim ERP testinde ERP toplam maliyeti 1.515.714,46 ₺, uygulamadaki değer 40,00 ₺
    bildirildi. Kaynak dosya ve test anının verisi olmadan neden kesinleştirilemiyor.
  - Kanıt: geçmiş kullanıcı bildirimi (doğrulanmadı). Kodla doğrulanan mekanizmalar: değer =
    stok × güncel alış fiyatı, yalnız fiyatı bilinen arşivsiz ürünler (`PRC-12`, `stock.ts:445`);
    envanter dosyası fiyat yazmaz (`PRD-18`); reddedilen fiyatlı satırlar fiyatsız kalır (T241).
  - Olası nedenler (kanıt düzeyine göre): fiyatsız ürünler; tanım farkı (ERP büyük olasılıkla
    Σ `Envanter Tutarı` = miktar × `Ortalama Değer`; maliyet yöntemi `DAT-15` Open); kapsam
    (malzeme türü, depo, atlanan satır, eksi stok); `Envanter Tutarı (RD)` döviz ve KDV belirsizliği.
  - Yapılacak: aynı ERP dosyası ve rapor parametreleri (tarih, depo, döviz, değerleme yöntemi)
    gelince salt okunur mutabakat: dosyada Σ `Envanter Tutarı` depo ve malzeme türüne göre;
    atlanan satır sayısı; uygulamada fiyatlı/fiyatsız stoklu ürün; örnek ürünlerde miktar ve fiyat.
    Gerçek veri repoya, fixture'a ve loglara girmez.
  - Bağlı: T241, `PRC-12`, `DAT-15`, `PRD-18`.
  - Kaynak: ERP aktarımı PLAN'ı, 2026-11-06.
- [ ] **T235 (P2)** - import - **20.000 satırlık devirli aktarım ~25 dk sürüyor; sekme bu süre boyunca açık kalmalı**
  - Neden: satırlar tek yazma kapısından (`createMovement`) birer birer yazılıyor (`ARC-15`); süre
    satır sayısıyla doğrusal. Sekme kapanırsa aktarım durur (yeniden yükleme güvenli, `DAT-18`).
    Büyük işletmede ilk kurulum yarım saate yaklaşıyor.
  - Kanıt: UAT U11 ~25 dk (kullanıcı bildirimi, 2026-11-03); çekirdekte doğrudan ölçüm 1.353 sn
    (~23 dk, T171, `CURRENT_STATE`). Envanter dosyası hattının (T218) süresi ölçülmedi. Lightsail
    konteyner sınırları içinde ölçülmedi (T171 kalanı).
  - Kullanıcı kararı (2026-11-28): geliştirme dilimlerinde 20.000 satırlık performans testi
    çalıştırılmaz; ölçüm gerekirse en fazla 2.000 satır ve gereksiz tekrar yok. Mevcut performans
    testleri silinmez; büyük veri testleri nihai yayın öncesi değerlendirmede (bu görevin kapanışı).
    Fonksiyonel, veri bütünlüğü, kiracı izolasyonu, stok ve envanter değeri testleri eksiksiz sürer.
  - Kullanıcı kararı (2026-11-29): 20.000 satırlık performans testi yayın sonrasına ertelendi;
    PR #25 (`94e0f3d`) bu test yapılmadan canlıya alındı. Görev açık.
  - Mal kabulü (2026-11-28, `PRD-26` Dilim 1, M1): devir kalktı, Gelen Miktar satır başına ~45 ms
    ekliyor (2.000 satır 78,9 → 168,7 sn); 20.000 satırlık mal kabulü bu oranla ~28 dk olur
    (doğrudan ölçülmedi).
  - Yapılacak (onaylanmadı): önce darboğazı ölçmek (satır başına transaction, kilit, parça boyu);
    tek kapı kuralı (INV-1/2/3) ve satır bazlı hata korunur. Yalnız `IMPORT_ROW_LIMIT`'e dokunmak
    çözüm değil.
  - Bağlı: T171, T218, `ARC-15`, ADR-007.
  - Doğrula: aynı 20.000 satırlık sentetik dosyada önce/sonra süre; defter = projeksiyon;
    yarıda kesilen aktarımın tekrarında mükerrer devir yok.
  - Kaynak: Faz 0.3.6, UAT bulgusu, 2026-11-03.
- [ ] **T236 (P2)** - web - **Hareket formunda girişte de "Atanmamış Stok" seçeneği görünüyor; sunucu reddediyor**
  - Neden: `PRD-17`'ye göre Atanmamış Stok yalnız çıkış kaynağı. Form seçeneği hareket türüne
    bakmadan, üründe atanmamış miktar varsa gösteriyor. Sunucu girişi `UNASSIGNED_OUT_ONLY` ile
    reddediyor, yani veri doğru; kullanıcı geçersiz bir seçimi yapıp hata alıyor.
  - Kanıt: UAT U8 (kullanıcı bildirimi, 2026-11-03); `apps/web/src/app/(panel)/hareket/page.tsx:453`
    (`unassignedQty > 0` koşulu), sunucu kuralı `packages/core/src/movements.ts:371`.
  - Bağlı: T220, `PRD-17`, `DAT-23`.
  - Doğrula: girişte seçenek yok; çıkışta var; sunucu reddi korunuyor (koruma kaldırılmadan yalnız
    arayüz değişiyor).
  - Durum (2026-11-05): geliştirildi, `bfda40f`; PR #20 ile `main`'de, Lightsail `bf99ae7`
    imajında (kullanıcı doğrulaması, 2026-11-26). `unassigned-option.tsx`:
    giriş sebebinde gizli ve `disabled`, çıkıştan girişe geçince seçim temizleniyor; sunucu reddi
    yerinde (`depots.test.ts`). Kanıt: e2e `t220-depo-hareket.spec.ts` (arayüzden giriş + Atanmamış
    yolu artık yok; test "girişte seçilemiyor, çıkışta çalışıyor"a döndü); `dogrula`: gizleme ve
    temizleme kaldırılınca e2e kırmızı.
  - Kalan (açık tutma gerekçesi): toplu manuel kabul testi.
  - Kaynak: Faz 0.3.6, UAT bulgusu, 2026-11-03.
- [ ] **T237 (P2)** - web - **Depo seçiminden önceki davranışı anlatan uyarı metinleri güncel değil**
  - Neden: Envanteri Güncelle ekranı "depo seçimi eklenene kadar Giriş / Çıkış ekranından el ile
    hareket girilemez" diyor; depo seçimi T220'de geldi. Yanlış uyarı kullanıcıyı çalışan bir yoldan
    uzaklaştırıyor. Uyarının ikinci yarısı (ürün aktarımı çok depoda açılış stoğu yazmaz) hâlâ doğru.
  - Kanıt: `apps/web/src/app/(panel)/stok/envanter/page.tsx:84`; UAT sırasında kullanıcı fark etti
    (2026-11-03). Diğer ekran metinleri ve kod yorumları taranmadı.
  - Yapılacak: arayüz metinlerini ve ilgili kod yorumlarını T220 sonrası davranışa göre taramak;
    yalnız eskiyen cümleleri düzeltmek.
  - Bağlı: T219, T220, T234.
  - Doğrula: tarama listesi; düzeltilen ekranlar tarayıcıda (`demo-testi`).
  - Durum (2026-11-05): geliştirildi, `bfda40f`; PR #20 ile `main`'de, Lightsail `bf99ae7`
    imajında (kullanıcı doğrulaması, 2026-11-26). Tarama (arayüz metinleri
    ve kod yorumları, `apps/web/src`, `packages/*/src`): eskiyen 3 metin. Envanter ekranı uyarısı
    (depo seçimi cümlesi kalktı), envanter satırı notu ve `STOCK_CHANGED` metni (ikisi yalnız
    yöneticiye; ürün sayfasından depoya atama yolu eklendi, `PRD-23` K4). Kod yorumlarında eskiyen
    yok. Tarayıcı kontrolü izole e2e ile (envanter ekranı t219/t221 akışlarında açılıyor).
  - Kalan (açık tutma gerekçesi): toplu manuel kabul testi.
  - Kaynak: Faz 0.3.6, UAT bulgusu, 2026-11-03.
- [ ] **T238 (P3)** - operasyon - **Lightsail'deki canlı UAT test ürünleri temizlenmedi**
  - Neden: 2026-11-05 canlı UAT'ında barkodlu ve barkodsuz iki test ürünü ve açılış devirleri
    (2 adet) yazıldı. Ortam staging/demo (`OPS-14`), ama sentetik veri birikirse gerçek veriyle
    karışabilir.
  - Sınır: defter append-only (INV-1); hareket silinmez. Temizlik yöntemi (ürünü pasifleştirme,
    düzeltme hareketi ya da ortamı sıfırlama) kullanıcı kararıdır. Sıfırlama veri siler: onaysız
    yapılmaz.
  - Bağlı: T228, T144.
  - Doğrula: seçilen yöntemden sonra test ürünleri listede yok ya da pasif; defter = projeksiyon.
  - Kaynak: canlı UAT, 2026-11-05.
- [ ] **T230 (P2)** - altyapı - **`next build` derleme anında Google Fonts'a bağımlı; ağ aksarsa derleme düşüyor**
  - Neden: `apps/web/src/app/layout.tsx` yazı tiplerini `next/font/google` ile alıyor; Next
    derlemede dosyaları fonts.gstatic.com'dan indiriyor. İndirme aksayınca Turbopack yanıltıcı
    bir hata veriyor: `Can't resolve '@vercel/turbopack-next/internal/font/google/font'`, 24 hata.
    Ağ kısıtlı bir sunucuda derleme hiç geçmeyebilir.
  - Kanıt: S1 Docker derlemesi (2026-10-28, Linux konteyneri): aynı bağlamla ilk derleme geçti,
    ikinci derleme bu hatayla düştü, üçüncü derleme geçti. Kaynak değişmemişti. CI #68
    (`581f291`) aynı hatayla bir kez kırmızıydı; kök nedeni de büyük olasılıkla bu, kanıtı yok.
    CI #99 (`c2f9805`, `master` push, 2026-11-03): ilk denemede yalnız demo işinin "Web
    derlemesi" adımı düştü (API'deki adım sonucu); aynı commit #98'de ve #99'un test işinde
    derlendi. Hata metni kullanıcı bildirimine göre Turbopack'in IBM Plex Sans font çözümleme
    hatası; günlük kimlik doğrulamasız okunamadı. İkinci deneme yeşil. Kök neden kanıtlanmadı.
    CI #102 (`3297af9`, `development` push, 2026-11-03): ilk denemede bu kez Windows işinin "Web
    derlemesi" adımı düştü, diğer iki iş geçti; yeniden çalıştırmada yeşil. Commit uygulama kodunu
    değiştirmiyordu. Hata metni okunamadı; bu sorunla aynı olduğu kanıtlanmadı.
    CI #128 (`d72e7f4`, `development` push, 2026-11-06): ilk denemede yalnız "typecheck + test"
    işinin "Web derlemesi" adımı düştü; aynı denemede demo ve Windows işleri derledi, aynı işte
    lint, typecheck ve testler geçti. Yeniden çalıştırmada (deneme 2) üç iş de yeşil; kaynak
    değişmedi. Hata notu yalnız "exit code 1"; günlük kimlik doğrulamasız okunamadı (HTTP 403).
    Bu sorunla aynı olduğu kanıtlanmadı.
  - Yapılacak: seçenekleri değerlendir: yazı tiplerini depoya alıp `next/font/local` kullanmak
    (ağ bağımlılığı kalkar, görünüm aynı kalmalı) ya da derlemeyi yeniden denemek. Görsel
    değişiklik olduğu için tarayıcıyla kontrol gerekir.
  - Bağlı: T144, S1 (runbook L.2 "Sunucuda derleme yerine").
  - Doğrula: ağsız bir derleme ortamında `next build` geçiyor; sayfalarda yazı tipleri aynı.
  - Kaynak: S1 doğrulaması, 2026-10-28.

- [ ] **T223 (P2)** - core - **Çok depo Dilim 7: deposu bilinmeyen eski stoğun depolara atanması**
  - Neden: bir işletmede depo açılınca eski stok "atanmamış" kalır (`DAT-21`); depoya atama ve
    A1 (T220) olmadan o işletmede bu stok satılamaz, envanter dosyası da o ürünün satırını yazmaz
    (`STOCK_CHANGED`, `DAT-24`).
  - Kapsam (onaylı PLAN): tek transaction'da iki satır: atanmamıştan −q, seçilen depoya +q;
    elle seçilemeyen, fiyat taşımayan yeni bir sebep çifti; q atanmamış miktarı aşamaz; toplam
    değişmez (INV-1). Panelin günlük giriş/çıkış sayısı bu sebepleri dışlar (bayrak
    `reasons.ts`'te, INV-9). Kapının şekli (seçenek mi ayrı fonksiyon mu) ve INV-3 metni bu
    dilimin Engineering Review'unda.
  - Bağlı: T217, T220, T232, T233 (tek çekirdekle tasarlanmalı); `PRD-17`. Kullanıcı testinde
    görüldü: "depoya atanmamış eski stok depoya taşınamıyor" (2026-10-31).
  - Doğrula: atama sonrası `current_stock` aynı, depolar doğru; atanmamışı aşan atama reddi
    (`dogrula`); defter = projeksiyon.
  - Durum (2026-11-05): geliştirme tamamlandı, `25b8023`; PR #20 ile `main`'de, Lightsail `bf99ae7`
    imajında (kullanıcı doğrulaması, 2026-11-26); migration 0016'nın sunucuda uygulandığı
    doğrulanmadı. Kararlar
    `DAT-26` (iki yazma kapısı, DAT-02'nin yerine), `DAT-27` (transfer modeli), `PRD-21` (arayüz);
    migration 0016. Kanıt: `transfers.test.ts` 13 test (kısmi/tam atama, yetersiz ve eksi kaynak,
    yetki, kiracı, kilit altında araya giren çıkış, sıralı ve eşzamanlı çift gönderim, atomiklik,
    DB CHECK, göstergeler, tam atamadan sonra T232); `dogrula` 7 korumada kırmızı; izole E2E 44/44
    (`t223-depoya-atama.spec.ts` dahil). Eski sürüm uyumluluğu ölçüldü: transfer satırından sonra
    0016 öncesi web imajı panel/hareketler/Excel'de hata veriyor (runbook L.3 geri dönüş sınırı).
  - Kalan (açık tutma gerekçesi): manuel kabul testi (K1–K10, izole `stok_test_e2e_t223`);
    kullanıcı kararıyla ertelendi, T233'le birlikte yapılacak (2026-11-05).
  - Manuel kabul, kısmi (2026-12-11, kullanıcı bildirimi ve ekran görüntüleri; `stok_test_manual`,
    `127.0.0.1:3100`, Demir Hırdavat, T271 senaryosu içinde): DEM-0038'in 100 adet atanmamış
    stoğu arayüzden Ana Depo'ya atandı; sonra atama geri alındı (T271) ve 100 adet atanmamışa döndü.
    Toplam 114 adet korundu. Doğrulanmayanlar: K1–K10'un geri kalanı (ör. kısmi atama, atanmamışı
    aşan atama reddi, yetki ve çalışan davranışı) ayrı ayrı elle sınanmadı. Görev açık.
  - Kaynak: depo bazlı envanter PLAN'ı (S2), 2026-10-27.
- [ ] **T233 (P2)** - core - **Depolar arası stok transferi yok**
  - Neden: malı bir depodan ötekine tek işlemde taşımanın yolu yok. Bugün iki ayrı hareket
    gerekiyor (çıkış + giriş); aralarında toplam stok yanlış görünür ve iki satır birbirine bağlı
    değil. Sebep listesinde transfer yok (`packages/shared/src/reasons.ts`).
  - Kanıt: kod okuması 2026-10-31 (`movements.ts`, `reasons.ts`); kullanıcı testi bildirimi.
  - Kapsam (onaylı, 2026-11-05): T223'ün `transferStock` çekirdeği genişletildi (kaynak depo
    kimliği; kaynak ≠ hedef; hedef her zaman gerçek depo; kaynak yeterliliği yalnız kaynak depoda,
    kilit altında). Arayüz ürün sayfasında, yalnız yönetici; not isteğe bağlı, belge no yok (`PRD-22`).
  - Bağlı: T223, T232, `PRD-17`, `DAT-21`, `DAT-23`, INV-9 (yeni sebepler tek kaynaktan).
  - Doğrula: kaynak depo yetmezse red; toplam `current_stock` aynı, iki depo doğru; iki satır
    aynı transfer kimliğiyle bağlı; yarıda kalan transfer yok (`dogrula`).
  - Durum (2026-11-05): geliştirme tamamlandı, `8ab49cd`; PR #20 ile `main`'de, Lightsail `bf99ae7`
    imajında (kullanıcı doğrulaması, 2026-11-26); yeni
    migration yok. Kanıt: `transfers.test.ts` T233 bölümü 12 test (kısmi/tam, aynı kaynak-hedef
    reddi, toplam yetse de kaynak depo yetersiz ve eksi kaynak, yetki ve kiracı, sıralı ve eşzamanlı
    çift gönderim, aynı kaynaktan eşzamanlı iki transfer, kilit altında araya giren çıkış,
    atomiklik ve defter = projeksiyon, T223 atamasıyla birlikte, göstergeler); `dogrula` 4
    korumada kırmızı; e2e `t233-depo-transferi.spec.ts` (izole `stok_test_e2e_t233`, tüm paket 45/45).
  - Kalan (açık tutma gerekçesi): manuel kabul testi; kullanıcı kararıyla ertelendi, T223'le
    birlikte yapılacak.
  - Manuel kabul, kısmi (2026-12-11, kullanıcı bildirimi ve ekran görüntüleri; `stok_test_manual`,
    `127.0.0.1:3100`, Demir Hırdavat, T271 senaryosu içinde): DEM-0038'de Ana Depo 100 / ikinci
    depo 14 iken 30 adet transfer edildi; dağılım 70/44 oldu, toplam 114 aynı kaldı. Transfer
    sonra geri alındı (T271). Doğrulanmayanlar: kaynak depo yetersizken ret, aynı kaynak-hedef
    reddi, yetki ve çalışan davranışı, transfer notu elle sınanmadı. Görev açık.
  - Kaynak: Faz 0 durum analizi ve kullanıcı testi, 2026-10-31.
- [ ] **T239 (P3)** - core - **Eksi atanmamış stok depoya atanamıyor ve düzeltilemiyor**
  - Neden: eski, eksiye izin verilmiş bir çıkış (`allowNegative`) depolu işletmede atanmamış kovayı
    eksiye düşürmüş olabilir. Atama eksi miktarı taşıyamaz (`DAT-27`); sayım düzeltmesi atanmamış
    stok varken kapalı (`DAT-24`); normal giriş depolu işletmede bir depoya yazılır, kovayı
    düzeltmez. Ürün sayfası yalnız durumu anlatıyor (`PRD-21`).
  - Kanıt: kod okuması ve `transfers.test.ts` "yetersiz ve eksi kaynak" (2026-11-05). Gerçek veride
    var olup olmadığı ölçülmedi.
  - Yapılacak (onaylanmadı): önce gerçek veride ölçmek; sonra çözüm için ürün kararı (ör. kovayı
    sıfırlayan, elle seçilemeyen bir düzeltme). Çözüm T223 kapsamında değil.
  - Bağlı: T223, T232, `DAT-08`, `DAT-23`, INV-1.
  - Kaynak: T223 BUILD onayı, ek koşul 1, 2026-11-05.
- [x] **T224 (P2)** - core - **Çok depo Dilim 8: fiyat geçmişi, ardından isteğe bağlı toplu satış fiyatı güncellemesi**
  - Neden: `PRC-13` onaylı ama ürün fiyatı yerinde güncelleniyor, geçmiş yok; geçmiş olmadan
    toplu değişiklik eski fiyatları geri dönülmez biçimde kaybettirir.
  - Kapsam: önce yalnız ekleme yapılan fiyat değişikliği kaydı (ürün, alan, eski, yeni,
    kullanıcı, zaman, kaynak), `patchProduct` içinde yazılır; sonra toplu satış fiyatı (`PRC-13`).
    Boş fiyat hücresi kararı verildi ve ayrı uygulandı (2026-11-05, `PRC-14`): boş hücre mevcut
    fiyatı silmiyor. Bu iş açık: fiyat geçmişi ve toplu satış fiyatı kalıyor.
  - Kapsam güncellemesi (2026-11-27, kullanıcı onayı): `PRC-13` yerine `PRC-16` (alış ve satış,
    iki ekran, K1–K6); geçmiş modeli `DAT-29`, ADR-009; özellik kaydı F-16. Beş dilim: 1 geçmiş
    çekirdeği, 2 ürün aktarımı çekirdeği, 3 ürün aktarımı arayüzü, 4 Envanteri Güncelle, 5 ürün
    sayfasında geçmiş. Ek güvenlik koşulları: fiyat ve geçmiş aynı transaction'da; önizlemeden
    sonra seçenek değişirse onay geçersiz; onay sunucuda önizleme ve seçeneklerle ilişkili; eski
    aktarım kayıtları uyumlu; eski fiyatlar için geçmiş uydurulmaz.
  - Durum (2026-11-27): Dilim 1 `94dee2e`, CI #149 yeşil. Migration 0017
    `product_price_changes` (FORCE RLS, `REVOKE UPDATE, DELETE`, değişmeyen fiyat CHECK'i,
    `clock_timestamp()`, ürün ve kullanıcıya kiracıyla birleşik FK; hedef indeksler
    `products_tenant_id_uq`, `users_tenant_id_uq`); `patchProduct` eski fiyatı `FOR UPDATE`
    altında okuyup aynı transaction'da yazıyor, `insertProduct` başlangıç fiyatını yazıyor; ürün
    aktarımı kaynağı `PRODUCT_IMPORT`; `listProductPriceChanges` (`price:read`). Kullanıcı
    davranışı değişmedi. Kanıt: `price-history.test.ts` 19 test (gerçek PostgreSQL). `dogrula`:
    kilit kaldırılınca zincir testi 3/3 koşuda kırmızı; geçmiş yazımı kaldırılınca 6 test kırmızı;
    RLS ve `REVOKE` kaldırılınca 3 test kırmızı; birleşik FK'ler kaldırılınca 2 test kırmızı;
    `now()` ile zincir testi kırmızıydı (bu yüzden `clock_timestamp()`). Veri içeren kopyada
    (`stok_test_mig_t224b`, 0016'dan) migration: ürün, kullanıcı, aktarım, aktarım satırı, alış ve
    satış toplamı, hareket ve stok toplamı önce ve sonra aynı; 0 geçmiş satırı; başka kiracının
    ürünü ve kullanıcısıyla doğrudan INSERT `23503`.
  - PLAN'dan bilinçli sapmalar (kullanıcı onayı 2026-11-27): `import_run_id` Dilim 1'de yok
    (aşağıda Dilim 2); birleşik FK ilk BUILD'de atlanmıştı, REVIEW'da eklendi.
  - Dilim 2 kabul kriterlerine eklenenler: geçmiş satırı aktarım kaydına bağlı (`import_run_id`,
    kiracıyla birleşik FK, kısmi indeks); fiyat geçmişine bağlı aktarım kaydı 30 günlük temizlikte
    silinmiyor (`DAT-25` deseni, test); M1: fiyat sütunlu ürün aktarımında ek kilitli okuma ve
    geçmiş yazımının süreye etkisi ölçülür (en az 2.000 satır, seçenek kapalı ve açık, Dilim 1
    öncesiyle karşılaştırma).
  - Dilim 5 kabul kriterine eklenen: `listProductPriceChanges` kimlik biçimini doğrular ya da
    sayfa doğrular; UUID olmayan kimlik 500 değil anlaşılır hata (REVIEW L3).
  - Durum Dilim 2 (2026-11-27): `839d680`, CI #150 yeşil (1.548/1.548 test, E2E 52/52, üç iş).
    Migration 0018; ayrıntı F-16.
    Ekranda seçenek yok: bugün ürün aktarımı mevcut ürünlerin fiyatını güncellemiyor (önizleme
    notu söylüyor); Dilim 3 olmadan `main`'e gitmez.
    - Kanıt: `price-import.test.ts` 28 test; tam `pnpm test` 1.534/1.535 (tek kırmızı
      `invariant.test.ts` 30 sn zaman aşımı, T207; `94dee2e` kopyasında da kırmızı, 120 sn sınırla
      yeşil); E2E 52/52 izole DB'de (`E2E_IZOLE_DB=1`, 3100); lint (izlenen dosyalar), typecheck,
      drift ("No schema changes"), build temiz. Lint izlenmeyen `~/` klasöründe 97 hata buluyor;
      klasör repoya ait değil, dokunulmadı.
    - `dogrula` (kaldır → kırmızı → geri koy, dosyalar bayt bayt aynı): token kontrolü 3 test;
      seçenek eşleşmesi 1; yamadan fiyat çıkarma 2; onaylı kayıt filtresi 1; temizlikte bağlı kayıt
      dışlama 5 (FK silmeyi reddetti); bağlı kaydın satır temizliği 2; eski PREVIEWED ve RUNNING
      korumaları 2; birleşik FK, onay CHECK'i ve `FORM` CHECK'i 3; sütunsuz seçenek 1.
    - Migration 0018 veri içeren kopyada (`stok_test_mig_t224d2`: `stok` dökümü, 0017'ye
      yükseltildi, 1 RUNNING kayıt ve 3 geçmiş satırı eklendi, `drizzle-kit migrate`): ürün,
      kullanıcı, aktarım, aktarım satırı, hareket, stok, fiyat toplamı ve geçmiş özetleri (ürün ve
      aktarım `xmin` dahil) önce ve sonra aynı; mevcut kayıtlar seçenek kapalı, token boş; üç kısıt
      doğrulanmış; FK, onay CHECK'i ve `FORM` CHECK'i geri alınan transaction'da reddetti.
    - M1 (2.000 satır, 3 tekrar, medyan, her tekrar taze kiracı ve aynı dosya; Windows + Docker
      Desktop): güncelleme uygulaması `bc356fd` 57,9 sn; `94dee2e` 73,4 sn; Dilim 2 kapalı 78,0 sn;
      Dilim 2 açık 94,2 sn. Yeni ürün uygulaması 58,1 / 66,8 / 67,7 / 67,9 sn; önizleme 0,2 sn,
      fark yok. Ayrıştırma (yalnız ölçüm kopyasında): satır başına `confirmedPriceUpdates`
      SELECT'i kaldırılınca açık seçenek 73,0 sn (≈ Dilim 1); yani Dilim 2'nin ek maliyetinin
      tamamı bu SELECT (~21 sn / 2.000 satır, ~10 ms/satır, seçenek kapalıyken de çalışıyor).
      Parça başına `stopOutdatedRun` UPDATE'i kaldırılınca 94,2 sn: ölçülebilir etkisi yok.
    - Düzeltme (kullanıcı onayı 2026-11-27): seçenekler artık satırı alan kira yenilemesinin
      (`renewLease`) RETURNING'inden geliyor ve `applyRow`'a yalnız `run-grant.ts`'in ürettiği
      onay nesnesiyle geçiyor; `confirmedPriceUpdates` ve ayrı transaction'ı kaldırıldı. Yeniden
      ölçüm (aynı koşullar): seçenekler açık 73,1 sn (önce 94,2; eşik ≤ 76), kapalı 57,7 sn (önce
      78,0; Dilim 1 öncesiyle aynı); fiyat toplamları ve geçmiş satırı sayıları önceki ölçümle
      aynı. Testler: `price-import.test.ts` 31 (taklit ve başka kaydın onayı, kirası başkasında
      kayıt, RUNNING kaydın seçenek değişmezliği eklendi); tam `pnpm test` 1.537/1.538 (yalnız
      T207). `dogrula`: üretilmiş-nesne kontrolü ve kayıt eşleşmesi kaldırılınca taklit/başka kayıt
      testi kırmızı; onay anı şartı DB CHECK'in arkasında ikinci kat: tek başına kaldırılınca 31/31
      yeşil (beklenen), CHECK de kaldırılınca geçici testte onaysız RUNNING kayıt fiyat yazdı
      (kırmızı), şart yerindeyken yazmadı.
    - Commit öncesi doğrulama: `price-import.test.ts` 33 (onay nesnesi değiştirilemiyor, kopyası
      işe yaramıyor; başka kiracının onayı fiyat yazdırmıyor, birleşik FK `FAILED` ve geri alma);
      `dogrula`: `Object.freeze` kaldırılınca değiştirme testi kırmızı. E2E 52/52 izole DB'de.
    - Claim–apply yarışı düzeltmesi (kullanıcı onayı 2026-11-27, D seçeneği): ürün yazımı
      transaction'ının ilk adımında önce ürün satırı `FOR UPDATE`, sonra kayıt `FOR SHARE` ile
      `RUNNING` + kira token'ı kontrolü (`leaseGuard`, `IMPORT_RUN_LEASE_LOST`); kira kaybında satır
      `PENDING`'e dönüyor. İlk sürüm (önce `FOR SHARE`) mevcut kira/iptal testlerini kilitte
      takıyordu; sıra `products` → `import_runs` yapıldı. Kanıt: `price-import.test.ts` 41,
      `import-runs.test.ts` 32 (kira devri testinin beklentisi değişti: takılı satır artık yazılmıyor,
      `PENDING`); tam `pnpm test` 1.547/1.548 (yalnız T207); E2E 52/52 izole DB'de. `dogrula`:
      kontrol `patchProduct`'tan kaldırılınca 6, `insertProduct`'tan 1, `FOR SHARE` kaldırılınca 2,
      ürün kilidi kaldırılınca 1 test kırmızı. M1 yeniden ölçüm (aynı koşullar): seçenekler açık
      83,9 sn (önce 73,1; eşik ≤ 78 TUTMADI), kapalı 70,3 sn (önce 57,7; eşik ≤ 63 TUTMADI), yeni
      ürün 76,4 / 71,8 sn (önce ~66,8). Sebep doğrulanmadı (olası: satır kilidi satıra yazıyor, satır
      başına 1–2 ek tur). Kullanıcı kararı 2026-11-27: maliyet kabul edildi (doğruluk önce); advisory
      kilit varyantı denenmedi.
    - REVIEW bulgusu (yukarıdaki düzeltmeyle kapandı): onay claim anında üretiliyor; eski kod durumu
      apply anında okuyordu. Satır alındıktan sonra işleyici kira süresini (30 sn) aşacak kadar
      durursa ve bu arada iptal kaydı hemen `CANCELLED` yaparsa, yeni kod o satırın onaylı fiyatını
      yazıyor; eski kod fiyatı yazmıyor ama ad, kategori gibi alanları yine yazıyordu (geçici
      gözlem testi, iki sürüm; kalıcı test eklenmedi). Kira başka işleyiciye geçtiğinde ve kira
      doluyken iptal isteğinde iki sürüm aynı: fiyat yazılıyor ("başlamış satır tamamlanır").
  - Dilim 3 kabul kriterlerine eklenenler: `IMPORT_PREVIEW_OUTDATED` alan kullanıcıya yeniden
    önizleme yolu; eski sürüm yüzünden iptal edilen aktarımın sebebi (`OUTDATED_RUN_NOTICE`)
    sonuç ekranında ve raporda gösterilir.
  - Durum Dilim 3 (2026-11-27): `39b0391`, CI #152 yeşil (1.552/1.552 test, E2E 57/57, üç iş;
    üretim denetiminde high/critical yok, 1 moderate `uuid` `SEC-15` kabulünde); ayrıntı F-16. Kullanıcı kararları:
    K1 modal onay, K2 bir seçenek açıksa her zaman onay, K3 sonuçta gerçekleşen sayılar (fiyat
    geçmişinden), K4 eski sürüm iptali core testi ve elle arayüz doğrulamasıyla. Core'a
    `ImportRunProgress.priceOptions`, `priceUpdated`, `stopReason` ve raporda iptal sebebi eklendi.
    Kanıt: E2E 57/57 izole DB'de (yeni `t224-fiyat-aktarim.spec.ts` 5 test: varsayılan kapalı,
    yalnız satış + Vazgeç/Escape/Tab, sütunsuz fiyat, 0,00 + 375 px modal, aç-kapat); core
    `price-import.test.ts` 44 (gerçekleşen sayılar: çakışan satır ve yeni ürün sayılmıyor; iptal
    sebebi ve rapor metni); `actions.test.ts` 6; tam `pnpm test` 1.551/1.552 (yalnız T207).
    `dogrula`: sayımdaki "yalnız güncellenen ürün" süzgeci kaldırılınca 2 test kırmızı. K4 elle:
    800 satırlık aktarım sürerken izole DB'de kayıt eski sürüm yapıldı; sonuç ekranı "uygulama
    güncellendiği için durduruldu… 754 satır işlenmedi" ve rapor satırları sebebi gösterdi
    (ekran görüntüsüyle, 2026-11-27).
  - Kapsam güncellemesi (2026-11-28, kullanıcı onayı, `PRD-26`): aktarım iki işlem türüne iniyor
    (Mal Kabul, Envanteri Güncelle), tek ekran. Eski Dilim 4 ve T225 bunun içinde. Yeni dilimler,
    her biri ayrı onayla: 0 `createMovement` kira kontrolü (T254); 1 Mal Kabul çekirdeği (Gelen
    Miktar, hedef depo, aynı içerik onayı); 2 Envanteri Güncelle çekirdeği (stok sütunu isteğe
    bağlı, ürün alanları, fiyat seçenekleri); 3 tek ekran ve E2E; 4 belgeler. Dilim 5 (geçmiş
    ekranı) ertelendi. Açık: sütun eşleştirme ekranı yok (T229); Gelen Miktar seçimi ayrıştırıcıda
    (`receiptQtyHeader`); ekrandaki seçim kutusu Dilim 3'ten çıkarıldı, T229'a ertelendi (kullanıcı
    kararı 2026-11-28, Dilim 3 PLAN karar 3).
  - Dilim 0 bitti: `0de4558`, CI #154 yeşil (1.562/1.562 test, E2E 57/57; denetim: high/critical
    yok, 2 moderate `SEC-15` kapsamında). Kanıt T254'te.
  - Dilim 1 PLAN kararları (2026-11-28, kullanıcı onayı): migration yok, hedef depo onayda satır
    verisine (`receiptDepotId`); aynı içerik izi yalnız stok kodu + Gelen Miktar (depo dahil değil);
    devir kullanan E2E'ler Gelen Miktar'a geçecek, `t221`'in çok depoda devir testi kalkacak; Dilim
    1–3 arası çok depolu işletmede bugünkü ekran depo gönderemiyor (kabul edildi). Ek kabul
    kriterleri: hedef depo başladıktan sonra değişmez ve kiracı içinde; teknik tekrar ve kesinti
    mükerrer hareket üretmez; stok, alış fiyatı ve panel değeri gerçek PG ile; eski devir kayıtları
    uyumlu.
  - **Dilim 1 DURUMU (2026-11-28): `4451283`, CI #155 yeşil** (1.549/1.549 test, E2E 56/56,
    denetimde high/critical yok). Genel hedef depo Dilim 2'de kaldırıldı (aşağıda). Yazılanlar:
    ayrıştırıcı (Gelen Miktar, açık seçim `receiptQtyHeader`, Açılış Stoğu okunmuyor ve
    yönlendiriliyor); önizleme (hücre kuralları, boş ad mevcut üründe korunuyor, arşivli ürün
    hatası, içerik izi, `receipt`/`repeatOf` alanları); onay (`targetDepotId`, `confirmRepeat`,
    `resolveDepot` ile kiracı içinde depo sabitleme, başlamış aktarımda depo kilidi
    `IMPORT_RECEIPT_DEPOT_LOCKED`, devir planlı önizleme `IMPORT_PREVIEW_OUTDATED`); uygulama
    (`writeReceipt`: `PURCHASE`, anahtar `receiptKey`, kira kontrolü, fiyat K7); kesinti doğrulaması
    (hareket anahtarıyla DONE, yoksa Belirsiz + stok FAILED); temizlik; `commitImport` reddi; yeni
    hata kodları; ekranda en küçük değişiklik (önizleme satırı, sonuç kutuları). Testler:
    `receipt-import.test.ts` 22 yeni test; eski devir testleri Gelen Miktar'a çevrildi;
    `opening-import.test.ts` silindi (yerini `receipt-import.test.ts` aldı). Çalıştırılan: yeni dosya
    22/22, etkilenen 8 core test dosyası 217/217, typecheck ve lint yeşil.
  - **Dilim 1 kanıtı (2026-11-28, ikinci oturum):**
    - `dogrula` (her koruma kaldırıldı, kırmızı görüldü, geri kondu): hareketin kira kontrolü → 1
      kırmızı (iptalden sonra stok ekleniyordu); aynı içerik onayı → 2; onaydaki depo çözümü → 3
      (tek depo sabitlenmiyor, yabancı depo onayda reddedilmiyor, çok depoda zorunluluk yok; kapı
      içindeki ikinci savunma testi yeşil kaldı); depo kilidi → 1; hareket fiyatsız → 3; hareket
      seçilmemiş dosya fiyatını alırsa → 5; kesintide hareket kanıtı → 1.
    - E2E uyarlandı: `birim-ve-devir`, `t232-stok-duzeltme`, `t243-sebep-secimi` Gelen Miktar'a
      geçti; `t221-atama-bekleyen`'in çok depoda devir testi kalktı. İzole DB'de (`stok_test_e2e_pr26d1`,
      port 3100, `E2E_IZOLE_DB=1`) 56/56, atlanan yok.
    - Tam `pnpm test` 1.548/1.549 (yalnız T207 zaman aşımı; 120 sn sınırla yeşil): shared 109, db
      327, core 918, web 195. Lint, typecheck, drift ("No schema changes"), web build yeşil.
    - M1 (2.000 satır, 3 tekrar, medyan): Gelen Miktar'sız yeni ürün 80,0 sn / güncelleme 78,9 sn;
      Gelen Miktar'lı 170,6 / 168,7 sn (satır başına ~45 ms; ürün yazımı + fiyat okuması + hareket
      transaction'ı). Veri doğru: 4.000 hareket, toplam 10.000. Optimize edilmedi (T235).
    - Ekran değişikliği gerçek tarayıcıda: `birim-ve-devir` önizlemenin "Mal kabulü…" satırını ve
      sonuçtaki "Stok eklendi" kutusunu doğruluyor.
  - Dilim 2 PLAN kararları (2026-11-28, kullanıcı onayı): Karar 2 (önizlemeden sonra değişen ürün
    → `Çakışma`, stok da yazılmaz), Karar 3 (atanmamış stoklu üründe ürün güncellenir, stok satırı
    atlanır), Karar 4 (boş hücre çelişmez; farklı dolu değer kodun bütün satırlarını hatalı yapar),
    K4 (boş miktar stoğu değiştirmez), K5 (ad, kategori, marka, görsel, kritik seviye; birim ve
    barkod değişmez). Depo kararı: iki tür aynı kuralı kullanır, genel hedef depo yok, Ambar satır
    satır; çok depoda boş Ambar stoğu değiştirmez ve önizlemede bildirilir; Y1 (dosyadaki yeni depo
    onayda açılır, önizlemede "yeni"); Y2 (tek depo ve deposuz işletmede `DAT-23`).
  - **Dilim 2 DURUMU (2026-11-28): `b370dfd`, CI #156 yeşil** (1.567/1.567 test: shared 109, db
    327, core 936, web 195; E2E 56/56; üç iş). Ayrıntı F-15, F-02, S21,
    S22. Ortak depo kuralı `depot-keys.ts`; Mal Kabul'den `targetDepotId`, depo kilidi ve
    `IMPORT_RECEIPT_DEPOT_LOCKED` kalktı. Envanteri Güncelle: Malzeme Kodu tek zorunlu sütun; ürün
    adımı `applyProductStep` (ürün aktarımıyla ortak), fiyat onayı `checkPriceConfirmation` (ortak),
    `priceSummary` ortak. Ekranda en küçük değişiklik (önizleme kutuları ve "stoğu değişmeyecek
    satırlar" tabloları); fiyat kutuları Dilim 3'te.
    - Testler: `inventory-update.test.ts` 15 yeni test; `receipt-import.test.ts` 25 (ortak depo
      kuralına göre yeniden yazıldı); `inventory-runs.test.ts` 24, `header-row.test.ts`, web
      `stok/envanter/actions.test.ts` ve E2E `t219-envanter` yeni kurala uyarlandı (Ambar ve miktar
      zorunlu değil, boş miktar hata değil).
    - Bulunan ve düzeltilen: zorunlu sütun bire inince Malzeme Kodu'suz dosyada hata mesajı rapor
      başlığını "bulunan sütunlar" diye gösteriyordu; skor eşitlikte tanınan sütun sayısına bakıyor
      (`inventory-file.ts`). Eski skorla `header-row.test.ts` kırmızı.
    - `dogrula` (kaldır → kırmızı → geri koy): envanter fiyat onayı → 1; seçilmeyen fiyat seçilmiş
      sayılırsa → 1 (değer testi yeşil kaldı: yetki nesnesi ikinci kat); ürün adımı kirası → 3;
      depo satırları arası çelişki → 1; çok depo boş Ambar kuralı (iki tür) → 6; değişmeyen ürün
      atlama → 4; kesinti sürüm kontrolü → 1. Geri konduktan sonra ilgili 151 test yeşil.
    - Tam `pnpm test`: shared 109, db 327, core 934/936 (T207 zaman aşımı, 120 sn sınırla 2/2
      yeşil; `header-row` yukarıdaki düzeltmeyle yeşil, envanter ve mal kabulü dosyaları yeniden
      74/74), web 195/195. Lint (değişen dosyalar), typecheck, drift ("No schema changes"), web
      build yeşil. E2E izole DB'de (`stok_test_e2e_pr26d2b`, port 3100, `E2E_IZOLE_DB=1`, son
      değişiklikten sonra yeniden build) 56/56, atlanan yok. İlk deneme (`stok_test_e2e_pr26d2`)
      eski build'le başladığı için durduruldu; o DB kısmen yazılmış durumda.
    - Performans ölçümü yapılmadı (kullanıcı kuralı: en çok 2.000 satır, gerekmedikçe yok; T235).
  - Dilim 3 PLAN kararları (2026-11-28, kullanıcı onayı): 1 `/urunler/aktar` ortak ekran,
    `/stok/envanter` → `?tur=envanter`; 2 varsayılan tür yok; 3 Gelen Miktar seçim kutusu T229'a;
    4 stok sayfasında tek "Dosyadan Aktar" butonu. Ek: yüklemeden sonra tür değişmez; envanterde
    fiyat kutuları varsayılan kapalı ve onay penceresi; Mal Kabul'de aynı içerik onayı; dört ana kutu
    her zaman, ikincil kutu yalnız sıfırdan büyükse.
  - **Dilim 3 DURUMU (2026-11-28): `cab08f8`, CI #157 yeşil** (1.568/1.568 test: shared 109, db
    327, core 936, web 196; E2E 58/58; üç iş). Ayrıntı F-15 "Ekran".
    Yeni `transfer-screen.tsx` (tür seçimi, kilit); `urunler/aktar/page.tsx` iki türün açıklamasını
    ve son envanter dosyasını gösteriyor; `stok/envanter/page.tsx` yalnız yönlendirme. Ortak
    bileşenler `wizard.tsx`'ten: `usePriceApproval` (fiyat seçimi, yeniden önizleme, onay
    penceresi durumu; iki önizleme panelinde tek kopya), `PriceOptionsPanel`, `PriceConfirmDialog`,
    `PriceResult` (`PricePreview` alanlarıyla). Envanter eylemleri fiyat seçeneklerini ve onay
    girdisini (nesne) taşıyor. Migration ve core değişikliği yok. Eski metinler güncellendi
    ("açılış stoğu barkodsuz da yazılır", "fiyatlar değişmez", "ürün aktarımı açılış stoğu
    yazmaz" kalktı). Mal Kabul kutularının etiketleri korundu.
    - Testler: yeni e2e `prd26-dosyadan-aktar.spec.ts` 2 test (tür seçimi, kilit, yönlendirme, tek
      buton; mal kabulü → fiyat onaylı sayım → onaylı tekrar: kategori stok değeri 50 → 96 → 156 ₺,
      seçilmemiş dosya fiyatı ürüne yazılmıyor); web `stok/envanter/actions.test.ts` +1 (açık
      seçenek onay kimliği olmadan başlamıyor). 8 e2e dosyası ortak ekrana uyarlandı
      (`?tur=mal-kabul`; t219 tek buton; t221 eski uyarı cümlesi).
    - `dogrula`: envanter önizleme eylemi fiyat seçeneklerini geçirmeyince yeni eylem testi kırmızı;
      geri konunca 5/5.
    - Kapılar: typecheck yeşil; lint proje klasörlerinde (`apps packages scripts`) temiz (kök `pnpm
      lint` yalnız izlenmeyen `~/.claude/skills/gstack` yüzünden kırmızı, T206); `pnpm test`: shared
      109, db 327, core 935/936 (T207 zaman aşımı; 120 sn sınırla 2/2 yeşil), web 196/196; drift "No
      schema changes"; web build yeşil. E2E izole DB'de (`stok_test_e2e_pr26d3b`, port 3100,
      `E2E_IZOLE_DB=1`) 58/58, atlanan yok. İlk tam koşu (`stok_test_e2e_pr26d3`) 57/58: t221 eski
      cümleyi arıyordu, test düzeltildi.
    - Bulgu (değişiklik yapılmadı): Envanteri Güncelle'de içerik izi fiyatı kapsamıyor; yalnız
      fiyatı değişen ve miktarları aynı dosya "yeni sayım" onayı istiyor. Miktarların yeniden
      uygulanması sonraki hareketleri geri alabildiği için doğru davranış.
  - **Dilim 4 ve KAPANIŞ (2026-11-28):** belge senkronu (CI #157 kanıtı). T224 ve `PRD-26`'nın
    onaylı işleri bitti; açık kalanlar ayrı kayıtlarda: fiyat geçmişi ekranı T255, sütun
    eşleştirme ve Gelen Miktar seçim kutusu T229, büyük dosya süresi T235; bağlı açıklar T253,
    T227 (doğrulanmadı: ERP sıfır stoğu boş hücre olarak yazıyorsa bu stoklar artık sıfırlanmaz,
    eski değerde kalır). T225 `PRD-26` Mal Kabul'le kapandı.
    - Test sayısı (CI log'undaki test adlarıyla doğrulandı): #154 → #155 core 931 → 918 (−13):
      `opening-import.test.ts` silindi (36 test; dosyadan devir kalktı, `PRD-26` K1),
      `receipt-import.test.ts` eklendi (22), `import-runs.test.ts` +1. E2E 57 → 56: `t221`'in çok
      depoda devir testi kalktı (devir yok). Kapsam kaybı değil: devrin yerine Gelen Miktar; eski
      devir kayıtlarının yolu `receipt-import.test.ts` "eski devir kayıtları" bölümünde (3 test).
      Sonra #156 core 936 (Dilim 2), #157 web 196 ve E2E 58 (Dilim 3).
    - Kabul kriterleri ve kanıt: `PRC-16` (seçenekler, sunucu onayı, kimlik, seçenek değişince
      geçersiz, sayılar, yeni ürün, boş/0/hatalı fiyat, çakışma, `import_run_id`, temizlik, eski
      kayıtlar) → `price-import.test.ts`, `price-rounding-import.test.ts`, e2e
      `t224-fiyat-aktarim`, `prd26-dosyadan-aktar`; Mal Kabul (Gelen Miktar, Açılış Stoğu ve
      "Miktar" okunmuyor, K7 hareket fiyatı, aynı içerik onayı, ortak depo kuralı, kısmi satırda veri
      = rapor, panel değeri) → `receipt-import.test.ts`, `price-import.test.ts`; Envanteri Güncelle
      (stok sütunu isteğe bağlı, boş miktar, K5 alanları, çelişen bilgi, fiyat onayı, Çakışma,
      kesinti, depo kuralı, panel değeri) → `inventory-update.test.ts`, `inventory-runs.test.ts`,
      web `stok/envanter/actions.test.ts`, e2e `t219-envanter`; kira (K6) → T254 testleri; tek ekran
      → e2e `prd26-dosyadan-aktar`. Ölçülmeyen: Envanteri Güncelle süresi (T235); fiyatlı ama stok
      sütunsuz dosyanın tekrarı yalnız kod okumasıyla (`contentHashOf` miktarsız dosyada iz
      üretmiyor; stoksuz ve fiyatsız tekrar `inventory-update.test.ts`'te sınanıyor).
  - Bağlı: `PRC-16`, `DAT-29`, `PRD-26`, ADR-009, F-16, F-02, F-15, F-04.
  - Kaynak: depo bazlı envanter PLAN'ı §3.6, 2026-10-27; fiyat güncelleme PLAN'ı, 2026-11-27.
- [ ] **T255 (P3)** - web - **Ürün sayfasında fiyat geçmişi ekranı (T224'ün ertelenen Dilim 5'i, `PRC-16` K4-A)**
  - Manuel kabul (2026-12-11, kullanıcı bildirimi ve ekran görüntüleri; `stok_test_manual`,
    `127.0.0.1:3100`): geçti. Elle ve Excel kaynaklı alış/satış fiyatı değişiklikleri, eski/yeni
    fiyatlar ve yüzde değişimler doğrulandı. Çalışan fiyat geçmişini görmüyor. Ayrı gösterim
    önerisi T281 (MK-010). Geliştirme, CI ve temel manuel kabul tamamlandı; görev açık, nihai
    kapanış yayın öncesi doğrulamada (kullanıcı kararı 2026-12-12).
  - Neden: fiyat geçmişi yazılıyor (`DAT-29`; form, Mal Kabul, Envanteri Güncelle) ama ekranda
    görünmüyor; yönetici kimin, ne zaman, neyi neye değiştirdiğini göremiyor.
  - Kapsam: ürün sayfasında yalnız yöneticiye son değişiklikler (alan, eski → yeni, kaynak,
    kullanıcı, zaman). Okuma `listProductPriceChanges` (`price:read`, INV-10) hazır.
  - Kabul kriteri (T224 REVIEW L3): `listProductPriceChanges` kimlik biçimini doğrular ya da sayfa
    doğrular; UUID olmayan kimlik 500 değil anlaşılır hata. Çalışanın sayfasında fiyat geçmişi yok
    (e2e).
  - Bağlı: T224, `PRC-16`, `DAT-29`, ADR-009, F-16.
  - Kaynak: T224 kapsam güncellemesi (2026-11-27) ve `PRD-26` sadeleştirmesi (2026-11-28; Dilim 5
    ertelendi).
  - Kararlar (kullanıcı, 2026-12-07): sekme sırası Ürün Bilgileri, Stok, Depolar, Geçmiş, Fiyat
    Geçmişi (`PRD-27` eki); güncel alış ve satış fiyatı ile son 50 değişiklik; yüzde PostgreSQL
    `numeric` ile bir ondalık, eski ya da yeni fiyat boş ya da sıfırsa yüzde yok; kaynak adları
    "Elle güncelleme", "Dosyadan aktarım" (eski `PRODUCT_IMPORT` satırları Mal Kabul sayılmaz),
    "Envanteri Güncelle". Grafik, sayfalama, süzgeç ve Excel kapsam dışı.
  - BUILD (2026-12-07): migration ve yeni bağımlılık yok. `listProductPriceChanges` satır kimliği
    ve `changePct` döndürüyor; bozuk kimlikte boş liste, yetki kontrolü önce
    (`packages/core/src/products.ts`). Etiket sözlükleri `packages/shared/src/prices.ts`. Sayfa
    sorguyu yalnız `price:read` ile çalıştırıyor; çalışan için panel ve sekme düğmesi hiç
    basılmıyor, `?sekme=fiyat` Ürün Bilgileri'ne düşüyor (`urunler/[id]/page.tsx`, `tab-ids.ts`,
    `product-tabs.tsx`, yeni `price-history-table.tsx`). Dar ekran için seçili sekme görünür alana
    kaydırılıyor ve tablo hücreleri kırılmıyor.
  - Doğrulama (yerel, 2026-12-07): `price-history.test.ts` 24/24 (5 yeni), `prices.test.ts` 1/1;
    `pnpm test` shared 110, db 327, core 989/990 (tek kırmızı T207 zaman aşımı), web 222/222;
    izlenen klasörlerde lint 309 dosya 0 hata (`pnpm lint` yalnız `~/` yüzünden kırmızı, T206);
    typecheck ve derleme temiz, drift "No schema changes"; tam E2E taze izole
    `stok_test_e2e_t255b`'de 80/80 (`t255-fiyat-gecmisi.spec.ts` 3/3, T262 testleri 4/4). Aynı
    veritabanındaki ikinci tam koşuda yalnız T223 testi kırmızı (T265, bilinen). Tarayıcıda
    yönetici, çalışan, boş durum ve 375 px görünümleri kontrol edildi.
  - `dogrula` (her biri kaldırıldı, kırmızı görüldü, geri kondu): bozuk kimlik koruması (22P02);
    kimlik kontrolünü yetkinin önüne alma (çalışan boş liste aldı); yüzdede yeni fiyat > 0 koşulu
    (0'a inişte "-100.0"); sayfadaki `price:read` koşulu (çalışanın sayfası çöktü); çalışan için
    sekme listesinin daraltılması (hiçbir sekme seçili değil); `ProductTabs` süzgeci (çalışanda
    beşinci düğme). Çalışan testi yöneticinin ham cevabında aynı izleri bulduğunu da doğruluyor.
  - Test notu: bozuk kimlikte durum kodu 404 değil 200; sayfa akışla başladığı için Next
    "Sayfa bulunamadı" ekranını 200 ile gönderiyor (mevcut davranış). Test 500 ve hata ekranı
    olmadığını sınıyor. `t262-urun-sekmeleri.spec.ts`'te "Geçmiş" seçicisi `exact` yapıldı.
  - Kalan: `INVENTORY_IMPORT` etiketi E2E'de değil; yazımı `inventory-update.test.ts`'te, etiketi
    `prices.test.ts`'te. 50'den eski değişiklikler ekranda yok (sayfalama kapsam dışı).
    TEKNIK_SARTNAME F-16 toplu manuel kabulden sonra güncellenecek (kullanıcı kararı).
  - Commit ve CI (2026-12-07): `9abbe7f`, `development`'ta. CI #187 ilk denemede yeşil (çalışma
    `47793116508`; üç iş): 1.649/1.649 test (shared 110, db 327, core 990, web 222; yerelde zaman
    aşımına uğrayan T207 testi CI'da geçti), lint 309 dosya 0 hata, typecheck ve derleme temiz,
    drift "No schema changes", tam E2E 80/80 (`t255-fiyat-gecmisi.spec.ts` 3/3, T262 testleri 4/4,
    T263 testleri 5/5).
  - Durum (2026-12-07): geliştirme tamamlandı, CI doğrulandı; manuel kabul bekliyor, T255 açık.
- [ ] **T256 (P2)** - web - **Panelde toplam stok miktarı (ürün çeşidinden bağımsız)**
  - Neden: panel ürün çeşidi sayısını gösteriyor ("Toplam ürün"), stoktaki toplam miktarı
    göstermiyor; A'dan 10, B'den 5 varken kullanıcı 15'i göremiyor.
  - Kapsam (kullanıcı kararı 2026-11-28, K1-B, K2-A): "Özet" şeridinde ayrı kart; birime göre ayrı
    toplamlar (yalnız adetli ürün varsa tek toplam); eksi stok gerçek değeriyle; arşivli ürün hariç.
    Hesap `current_stock` (depolar + atanmamış = ürün toplamı, mükerrer yok); transfer toplamı
    değiştirmez. Migration, refactor ve performans ölçümü yok.
  - Kabul: A 10 + B 5 = 15; depolar ve atanmamış stok bir kez; hareketten sonra güncel; transfer
    toplamı değiştirmez; kiracı izolasyonu; mevcut panel bileşeni (`KpiCard`) ve sayaç sorgusu.
  - Durum (2026-11-28): `56a339e`, CI #159 yeşil (1.572/1.572 test, E2E 58/58); manuel kabul
    bekliyor (aşağıda M1, M2). Core `dashboardSummary().stockTotals`
    (birime göre `SUM(current_stock.qty)`, arşiv hariç, `UNIT_VALUES` sırası); panel "Toplam stok"
    kartı (`KpiCard`): büyük sayı ilk birim (varsa adet), öteki birimler alt satırda; "Özet"
    ızgarası 2 → 3 (lg) → 5 (2xl) sütun.
    - Testler: `stock.test.ts` 4 yeni (A 10 + B 5 = 15 ve tek toplam; arşivli ürün ve başka kiracı
      sayılmıyor; birimler ayrı, eksi stok gerçek değeriyle, hareketten sonra güncel; depolar ve
      atanmamış stok bir kez; boş kiracı ve çalışan); `transfers.test.ts` iki "göstergeler"
      testinde transferden önce ve sonra `stockTotals` aynı; e2e `prd26-dosyadan-aktar` panel
      toplamı işlemler sonunda tam +13.
    - `dogrula`: toplam sorgusunda arşiv süzmesi kaldırılınca 1 test kırmızı; geri konunca 85/85.
    - Kapılar: typecheck, lint (proje klasörleri), drift "No schema changes", web build yeşil;
      `pnpm test` shared 109, db 327, core 939/940 (T207 zaman aşımı, 120 sn ile 2/2), web 196;
      E2E izole DB'de (`stok_test_e2e_t256`, port 3100) 58/58. Ekran görüntüsü 1440 ve 1920 px
      (yalnız adetli demo verisi; çok birimli kart yalnız core testiyle sınandı).
  - Canlı (2026-11-29, kullanıcı bildirimi): PR #25 ile `main`'de ve Lightsail'de (`94e0f3d`);
    panel canlıda görüntülendi. Manuel kabul ertelendi (kullanıcı kararı 2026-11-29); M1 ve M2
    yapılmadı, görev açık.
  - Manuel kabul (bekliyor; kullanıcı kararı 2026-11-28):
    - M1 karışık birimler: adet, kg ve metre ürünleri olan işletmede kartın büyük sayısı adet
      toplamı, alt satırı "Ayrıca … kg · … m"; birimler toplanmıyor; ondalık birimin hassasiyetinde.
    - M2 adetsiz işletme: yalnız kg, metre ya da litre birimli ürün varken büyük sayı ilk birimin
      toplamı ve birimi (ör. "34,5 kg"), "adet" yazmıyor; öteki birimler alt satırda.
  - Kaynak: kullanıcı isteği, 2026-11-28 (Jira bağlayıcısı bu oturumda yok; durum yalnız burada).
- [ ] **T258 (P3)** - web - **Enter gerektirmeyen ürün arama (yazarken sonuç)**
  - Manuel kabul (2026-12-11, kullanıcı bildirimi ve ekran görüntüleri; `stok_test_manual`,
    `127.0.0.1:3100`): geçti. Yazarken arama, kısmi stok kodu ve büyük/küçük harf uyumu
    doğrulandı. Geliştirme, CI ve temel manuel kabul tamamlandı; görev açık, nihai kapanış yayın
    öncesi doğrulamada (kullanıcı kararı 2026-12-12).
  - Neden: arama bugün Enter ya da düğmeyle çalışıyor.
  - Kapsam (kullanıcı kararı 2026-12-04, PLAN onayı): yalnız `/stok`; 300 ms bekleme, en az
    karakter sınırı yok; `router.replace` + `scroll: false`; adres formun o anki değerlerinden
    (süzgeçler korunur, `atla` düşer); boş alan süzgeçli listeye döner; odak alanda kalır; Enter,
    Filtrele ve JavaScript'siz GET formu aynen. Barkodla arama kapsam dışı (T211). Sorgu, yetki,
    şema değişmedi; migration ve bağımlılık yok.
  - Durum (2026-12-04): `0c59982`, `development`'a push edildi; CI #176 yeşil (çalışma
    `47384792955`; üç iş: typecheck + test, Windows lint + typecheck + derleme, demo yolu).
    1.634/1.634 birim testi (shared 109, db 327, core 976, web 222); drift "No schema changes";
    E2E 71/71 tek tam koşuda, T258 testleri 5/5. Yerelde görülen standart lint kırmızısı (`~/`
    klasörü) ve T207 zaman aşımı CI'da görülmedi. Manuel kabul bekliyor. Bileşen `stok/search-field.tsx`
    (`page.tsx` yalnız input'u ona verdi). Bekleyen arama Enter/Filtrele'de (`submit`), sayfadan
    ayrılınca (unmount) ve adres dışarıdan değişince (Temizle, geri tuşu) iptal; dış değişiklikte
    form alanları adresten yeniden doldurulur (denetimsiz alan, eski cevap yazılanı ezmez).
    - Testler: e2e `t258-anlik-arama` 5 (yavaş eski cevap: ilk aramanın cevabı 3 sn
      geciktirilir, sonraki arama sonucu, adres ve alan değişmez; aramadan sonra T260 fiyat
      hücresinden alış fiyatı girilir, adres ve alan aynı kalır; tek gezinme ve Türkçe büyük/küçük harf, süzgeç korunur,
      sayfa sıfırlanır, odak kalır, yazıp silmede yarım arama gitmez, Enter ve Filtrele'de RSC
      gezinmesi yok, Temizle ve sayfadan ayrılmada geç gezinme yok, T262 penceresinden sonra adres
      ve alan aynı, mobil 375 px çalışan). Odak kaybı (`loading.tsx`) gözlenmedi: test yanıt
      geldikten sonra odağı sınıyor.
    - `dogrula`: `submit` iptali kaldırılınca Enter ve Filtrele testleri kırmızı (yavaş form
      cevabı taklidiyle; yerelde cevap 300 ms'den hızlı olduğu için taklitsiz test yeşil kalıyordu);
      dış değişiklikte iptal kaldırılınca Temizle sonrası adres `?ara=…&arsiv=1`'e geri döndü;
      yalnız form eşitlemesi kaldırılınca alan eski metni gösterdi. Üçü geri kondu.
    - Ölçüm (izole `stok_test_e2e_t258`, Yılmaz 2.000 ürün, yönetici, `next start`): tam sayfa
      `/stok?ara=` 140–350 ms; "a", "ş", "ka" tek/çift karakter tam kelimeden yavaş değil. Ek
      sorgular (kategoriler, yöneticide Excel planı) her aramada yeniden çalışıyor; sorun gözlenmedi.
    - Yerel kapılar (2026-12-04), TAMAMI yeşil DEĞİL:
      - `pnpm lint` (standart koşu) KIRMIZI: 97 hatanın tamamı izlenmeyen `~/.claude/skills/gstack`
        kopyasında (biome `.` ile tarıyor). Depo dosyaları ayrıca lint'lendi (kök altındaki her
        yol, `~` ve `node_modules` hariç; 304 dosya = 1.161 − 857): 0 hata, çıkış 0.
      - `pnpm test` (standart koşu) KIRMIZI: core 975/976, tek kırmızı bilinen T207 zaman aşımı
        (`invariant.test.ts`, 30 sn sınır); `--testTimeout=120000` ile yeşil (32,3 sn). Core'da
        değişiklik yok. Kırmızı yüzünden web testleri ayrı koşturuldu: 222/222. shared 109, db 327.
      - typecheck yeşil; drift "No schema changes"; build yeşil. E2E tek bir 71/71 koşusu DEĞİL,
        iki koşunun toplamı (izole veritabanı): önceki tam koşu 70 test (53 + `E2E_IZOLE_DB=1` ile
        20; 4 testlik T258 dosyası dahil) ve test eklendikten sonra yalnız `t258-anlik-arama` 5/5.
        Güncel T258 dosyasıyla yerel tam koşu yapılmadı; tam koşu CI #176'da (71/71).
      - Manuel kabul yapılmadı.
  - Doğrula: manuel kabul (yerel, gerçek telefon dahil): yazarken arama, Türkçe klavye kelime
    tamamlama, Temizle, geri tuşu. Görev manuel kabul tamamlanana kadar açık.
  - Kaynak: kullanıcı isteği, 2026-11-28.
- [ ] **T259 (P2)** - web - **Yeni ürün formunda başlangıç stoğu; fiyatsız ürün ve eksik fiyat simgesi**
  - Neden: günlük kullanım manuel; ürün açıldıktan sonra stok için ayrı hareket girmek gerekiyordu.
    Alış fiyatı bilinmeyen ürün açılış stoğuyla girilemiyordu (`PRC-05`).
  - Kapsam (kullanıcı kararı 2026-12-02): isteğe bağlı "Başlangıç stoğu"; boş ya da 0 hareket
    üretmez; pozitif OPENING. Fiyatlar isteğe bağlı, boş fiyat `NULL` (0 değil). Depo `DAT-23`.
    Stok listesinde eksik fiyat simgesi ("Alış fiyatı girin" / "Satış fiyatı girin"). Fiyat sonradan
    ürün sayfasından. Toplu aktarım değişmedi. Migration yok.
  - Durum (2026-12-02): `8773242`, CI #168 yeşil (üç iş; 1.604/1.604 test: shared 109, db 327,
    core 970, web 198; E2E 61/61). `writeInitialStock` (`movements.ts`, aynı
    kapının içi `writeMovement`, `requireFirstMovement`); `insertProduct` aynı transaction'da çağırıyor;
    `PRC-05` istisnası yalnız bu yolda. Form `urunler/yeni`, simge `stok/page.tsx`.
    - Testler: `initial-stock.test.ts` 13 (boş, 0, fiyatsız ve fiyatlı OPENING, INV-1; kesirli ve
      eksi miktarda ürün yazılmıyor; tek depo otomatik, çok depoda seçimsiz `DEPOT_REQUIRED` ve ürün
      yok, seçili depo; başka işletmenin deposu `NOT_FOUND` ve ürün yok; hareket ekranında fiyatsız
      OPENING hâlâ `PRICE_REQUIRED`; fiyatsız stok değere girmiyor, sayılıyor, fiyat girilince
      değere giriyor, hareketin fiyatı değişmiyor). e2e `t38-kritik-akislar` +1.
    - `dogrula`: stok yazımı ayrı transaction'a alınınca dört atomiklik testi kırmızı (beşinci
      kırmızı fiyatlı test: geçici kopya fiyatı taşımıyordu); hareket
      ekranında istisna açılınca `PRICE_REQUIRED` testi kırmızı (1). Geri konunca 13/13, dosyalar
      yedekle birebir aynı.
  - Doğrula: manuel kabul (yerel): boş, 0 ve pozitif stokla ürün; fiyatsız kayıt; simgeler; fiyatı
    ürün sayfasından girme; çok depolu işletmede depo seçimi. Manuel kabul ertelendi (kullanıcı
    kararı 2026-12-02); görev kabul tamamlanana kadar açık.
  - Kaynak: kullanıcı isteği, 2026-12-02.
- [ ] **T260 (P2)** - web - **Stok listesinden hızlı alış/satış fiyatı güncelleme; "Fiyatı eksik" süzgeci; 1.000 ₺ form hatası**
  - Neden: fiyat yalnız ürün sayfasının en altındaki "Ürün bilgileri" formundan değişiyordu (ürün
    başına liste → ürün → kaydır → kaydet → geri). Eksik fiyat simgesi tıklanmıyordu. HATA: form
    fiyatı "1.234,50" diye dolduruyordu; ayrıştırıcı NaN üretiyor, 1.000 ₺ ve üstündeki ürün fiyata
    dokunulmadan kaydedilemiyordu ("Tutar sayı olmalı").
  - Kapsam (kullanıcı kararı 2026-12-03, seçenek B): fiyata, kalem simgesine ya da eksik fiyat
    simgesine tıklanınca hücre içi form (Kaydet, İptal; fiyat varsa "Fiyatı kaldır" + onay). Alış ve
    satış bağımsız; yalnız düzenlenen alan `updateProduct`'a gidiyor. 0 ₺ geçerli; boş giriş
    kaydedilmiyor; kaldırma `NULL` yazıyor ve geçmişe giriyor. "Fiyatı eksik" süzgeci (alış ya da
    satış `NULL`), ekran ve Excel aynı koşul (`missingPriceCondition`), `price:read` ister (INV-10).
    Kayıttan sonra sayfa yerinde yenileniyor; arama, süzgeç ve sayfa korunuyor. Ürün formunun ön
    değeri binlik ayırıcısız (`formatMoneyInput`). Migration yok; toplu aktarım değişmedi.
  - Durum (2026-12-03): `6025c87`, CI #170 yeşil (üç iş; 1.612/1.612 test: shared 109, db 327,
    core 973, web 203; E2E 62/62 ikinci denemede, ilk denemedeki kırmızı ilgisiz T261). Eylem `stok/actions.ts`
    (`updatePriceAction`, `guarded`), hücre `stok/price-cell.tsx`, süzgeç `core/stock.ts` +
    `core/exports.ts` + `api/rapor/shared.ts` (`fiyateksik`).
    - Testler: `missing-price.test.ts` 3 (süzgeç kümesi, 0 ₺ ve arşiv hariç; Excel aynı sayı;
      çalışan `FORBIDDEN`), `stok/actions.test.ts` 4 (çalışan reddi; boş ve "1.234,50" reddi;
      yalnız düzenlenen alan, 0 ₺, kaldırma `NULL`, geçmiş üç satır `FORM`, stok ve hareket sayısı
      aynı; kaldırma + fiyat birlikte reddi), `form.test.ts` +1 (ön değer geri okunuyor, 1.000 ₺ ve
      üstü), e2e `t38-kritik-akislar` +1 (T259 testi düğme rolüne güncellendi).
    - `dogrula`: ön değer `formatMoney`'e dönünce form testi kırmızı (NaN); boş giriş kontrolü
      kaldırılınca boş kayıt 0 ₺ yazdı ve iki eylem testi kırmızı; core yetki kapısı kaldırılınca
      çalışan testi kırmızı. Üçü geri kondu ve doğrulandı. `exportStock`/`planExport`'taki aynı
      kapı bugün `export:excel` yalnız yöneticide olduğu için tetiklenemiyor; ayrıca sınanmadı.
  - Doğrula: manuel kabul (yerel): eksik fiyatı listeden girme, fiyat düzenleme ve iptal, fiyatı
    kaldırma, süzgeç, 1.000 ₺ üstü ürünü ürün sayfasından kaydetme; çalışan görünümü. Manuel kabul
    ertelendi (kullanıcı kararı 2026-12-03); görev kabul tamamlanana kadar açık.
  - Kaynak: kullanıcı isteği, 2026-12-03.
- [ ] **T261 (P2)** - test - **E2E "PASİFLEŞTİRİLEN kullanıcı GİREMİYOR" pasifleştirmenin bitmesini beklemiyor**
  - Neden: CI #170 (`6025c87`, deneme 1) kırmızı. Test "Pasifleştir"e basıp sonucu beklemeden
    (`main` adı zaten içeriyor) çerezleri siliyor ve `/giris`'e gidiyor. Trace: pasifleştirme
    POST'u ÇEREZSİZ çıktı ve durumu -1 (iptal); kullanıcı aktif kaldı, giriş başarılı oldu, ekran
    panel. Ürün hatası değil: pasif kullanıcının girişi engellenmiş değil, pasifleştirme hiç
    yetkili olarak sunucuya ulaşmadı (S4 korunuyor). T260 değişikliğiyle ilgisi yok.
  - Düzeltme önerisi: tıklamadan sonra `guncellendi=1` adresini ya da satırdaki "Pasif" rozetini
    bekle, sonra çıkış yap. Kapsam dışı (kullanıcı kararı 2026-12-03: bu görevde test altyapısına
    ek geliştirme yok); başarısız iş yeniden koşturuldu.
  - Kaynak: T260 CI doğrulaması, 2026-12-03.
- [ ] **T266 (P2)** - test - **T263 E2E "ürün sayfası" testi aralıklı takılıyor: `ikinci.kaldir()` yeni sayfa yüklenmeden çağrılıyor**
  - Neden: `t263-mukerrer-kayit.spec.ts:163` testinin "ayrıl" adımında `page.unroute` dönmüyor, test
    60 s'de düşüyor; `development` CI'ı aynı kodla kırmızı olabiliyor. Kök neden (test tarafı,
    doğrulandı): `yenilemeSorulur(page, 'ayril')` iletişim kutusunu kabul ettikten sonra
    `waitForLoadState('load')` ile bekliyor, ama eski belgenin `load`'u zaten olmuş; iz: "not
    waiting, load event already fired". `ikinci.kaldir()` (satır 201) yenileme sürerken ve
    `await kapi`'de bekletilen sunucu eylemi isteği hâlâ duraklatılmışken çalışıyor. Playwright
    1.62.1'de varsayılan `unroute` işleyiciyi beklemiyor; sunucu tarafında yönlendirme kaldırılınca
    duraklatılmış istek `continue` ile ağa bırakılıyor ve `Fetch.disable` gönderiliyor
    (`coreBundle.js` `Route.removeHandler`, `_updateProtocolRequestInterceptionForSession`). Başarısız
    koşularda `Page.setNetworkInterceptionPatterns` çağrısı hiç dönmüyor (süre sınırı `kNoTimeout`).
    Bu CDP çağrısının neden takıldığı doğrulanmadı (Chromium/Playwright iç davranışı, yenileme ile
    yarışı olası). Saat bağımlılığı doğrulanmadı: 3. deneme 18:35 UTC'de geçti.
  - Ürün hatası değil (T109 ayrımı): testin ürün adımları geçti (yenileme sorusu çıktı, kabul
    edildi). Yönlendirmenin kaldırılmasıyla bırakılan istek sunucuya aynı anahtarla ikinci kez
    gitti ve `duplicate: true` döndü; ikinci hareket yazılmadı (INV-6 çalışıyor). Bu ikinci istek
    geçen koşularda da var (CI #180 15:33:04, 3. deneme 18:39:47), yani başarısızlığı ayıran o değil.
  - Kanıt: CI #181 (çalışma `47683224346`, `e29b382`, yalnız belge commit'i): deneme 1 (18:12 UTC)
    ve deneme 2 (18:25 UTC) demo işinde 76/77, aynı test aynı satırda `page.unroute` zaman aşımı;
    deneme 3 (18:35–18:40 UTC) 77/77, test 4,1 s. CI #180 (`2cf3233`, aynı test kodu) geçti.
    Ortam üç denemede ve CI #180'de aynı (ubuntu-26.04 20261129.15.1, Node 22.23.5, Chromium
    151.0.7922.34, Playwright 1.62.1). İz `duman-testi-izleri` (deneme 1 ve 2): `Dialog.accept` →
    2 ms sonra `setNetworkInterceptionPatterns {"patterns":[]}` başlıyor, `after` kaydı yok;
    tarayıcının POST'u bu sırada 200 alıyor ve eski sayfa RSC istekleri atıyor (yenileme henüz
    gerçekleşmemiş). Sunucu günlüğü: anahtar `d2725ccb…` önce `duplicate:false`, 17 ms sonra
    `duplicate:true`.
  - Düzeltme önerisi (yalnız test): "ayrıl"da yeni belgenin yüklenmesini gerçekten bekle (kabulden
    önce kurulan `page.waitForEvent('load')` ya da eşdeğeri) ve bekletilen isteği `unroute`'a
    bırakmadan sonlandır (kapıyı `abort` ile kapatan bir yol); ardından `kaldir()`. Zaman aşımı
    artırmak ya da testi `@kararsiz` yapmak çözüm değil.
  - Bağlı: T263, T264, INV-6, T109 (kararsız test ürün hatası çıkmıştı), T261 (benzer bekleme
    eksikliği), T148.
  - Doğrula: düzeltmeden önce izole veritabanında `--repeat-each` ile aralıklı takılmayı yerelde
    yeniden üret; düzeltmeden sonra aynı sayıda tekrarda 0 takılma, ardından tam E2E ve CI.
  - Kaynak: T211 belge commit'i CI doğrulaması, 2026-12-06.
  - BUILD (2026-12-07, yerelde, commit yok; yalnız `t263-mukerrer-kayit.spec.ts`): `eylemiBoz`'a
    `kes()` (kapıdaki isteği `route.abort` ile sonlandırır, işleyicinin bitmesini bekler);
    `kaldir()` karar verilmemiş kapıda bekleyen istek varsa açık hatayla duruyor, sonra süren
    işleyicileri bekleyip `unroute` ediyor. `yenilemeSorulur(…, 'ayril', kapiyiKes)`: `load`
    dinleyicisi yenilemeden önce kuruluyor; kabulden sonra önce kapı kesiliyor, sonra yeni belge
    bekleniyor (biri ötekini beklemiyor), belge değişimi `performance.timeOrigin` ile doğrulanıyor.
    "Ayrıl" öncesine "Kaydediliyor…" kontrolü eklendi. Stok (8 ve 9 adet) ve defter (3 hareket)
    doğrulamaları aynı; zaman aşımı değişmedi, test işaretlenmedi, uygulama kodu değişmedi.
  - Ölçüm (yerel Windows, Chromium 151, Playwright 1.62.1, her küme yeni izole veritabanında):
    düzeltmeden önce 10 tekrar 10/10 geçti (`stok_test_e2e_t266a`): CI'daki takılma yerelde
    YENİDEN ÜRETİLEMEDİ. Her tekrar kendi ürününü açtı (10 `MKR-*`, her biri 3 hareket: 5, 3, 1).
    Bırakılan isteğin ikinci gidişi her tekrarda oldu (`duplicate:true` 10). Düzeltmeden sonra 10
    tekrar 10/10 (`stok_test_e2e_t266b`), aynı veri; `duplicate:true` 0 (istek artık `unroute`'a
    kalmadan kesiliyor). T263 beş testi 5/5 (`stok_test_e2e_t266c`). Tam E2E 77/77
    (`stok_test_e2e_t266d`, 4,8 dk). Typecheck yeşil; lint depo yolları 306 dosya 0 hata, standart
    `pnpm lint` 97 hata (tümü `~/`, T206). Birim testleri, drift ve build yeniden koşulmadı
    (yalnız E2E dosyası değişti; build düzeltmeden önce bu kodla alındı).
  - `dogrula` (tek koşu, `stok_test_e2e_t266c`): M1 `kes` çağrısı yok → kırmızı, `kaldir()`
    korumasının hatası; M2 yeni belge beklemesi yok → kırmızı (`page.evaluate`: execution context
    destroyed); M3 eski `waitForLoadState('load')` → kırmızı, aynı hata (eski bekleme yerelde de
    yenileme bitmeden dönüyor; CI izindeki bulguyu doğruluyor). Hepsi geri alındı.
  - Kalan belirsizlik: takılma yerelde üretilemediği için düzeltmenin CI'daki takılmayı kesin
    giderdiği kanıtlanmadı; `setNetworkInterceptionPatterns`'ın neden dönmediği doğrulanmadı.
    Düzeltme, takılmadan önceki koşulları (bekletilen istek ve yenileme sürerken `unroute`)
    ortadan kaldırıyor. Kanıt CI koşularında birikecek.
  - Commit ve CI (2026-12-07): `1590670` `development`'a push edildi. CI #182 (çalışma
    `47705505761`) ilk denemede üç işte yeşil: birim 1.643/1.643; tam E2E 77/77 (2,8 dk); T263
    testleri 5/5, önceden zaman aşımına uğrayan "ürün sayfası" testi 3,6 s; lint 306 dosya 0 hata;
    drift "No schema changes". Gözlem: CI sunucu günlüğünde bu testin `delta 3` `duplicate:true`
    kaydı yok (CI #180 ve #181'in üç denemesinde vardı); bekletilen istek sunucuya ikinci kez
    gitmedi. Kalan iki `duplicate:true` (delta 5 ve 2) diğer testlerin bilinçli "tekrar kaydet"
    adımları.
  - Durum: geliştirme tamamlandı, CI doğrulandı, gözlem sürüyor. Tek yeşil koşu kesin çözüm
    kanıtı değil: takılma önceden de aralıklıydı (CI #180 yeşil, CI #181'de üç denemenin ikisi
    kırmızı). Açık tutma gerekçesi: yukarıdaki kalan belirsizlik; sonraki CI koşularında T263
    "ürün sayfası" testinin süresi ve sonucu izlenecek.
  - Gözlem (2026-12-08, CI #197, `058f904`): "ürün sayfası" testi ilk denemede geçti (4,5 s);
    T263 testleri 5/5, tam E2E 96/96, yeniden deneme yok. Kesin çözüm kanıtı değil; gözlem
    sürüyor, T266 açık.
  - Gözlem (2026-12-08, CI #199, `42519d0`): "ürün sayfası" testi ilk denemede geçti (4,5 s);
    T263 testleri 5/5, tam E2E 100/100, yeniden deneme yok. Kesin çözüm kanıtı değil; gözlem
    sürüyor, T266 açık.
  - Gözlem (2026-12-09, CI #200, `97636af`): aynı test ilk denemede geçti (4,1 s); tam E2E
    100/100. Gözlem sürüyor, T266 açık.
  - Gözlem (2026-12-09, CI #201, `51c3140`): aynı test ilk denemede geçti (3,4 s); tam E2E
    107/107. Gözlem sürüyor, T266 açık.
- [ ] **T262 (P2)** - web - **Sekmeli ürün yönetim ekranı ve hızlı stok işlemi (Aşama 1: ürün sayfası; Aşama 2: stok listesi penceresi)**
  - Neden: ürün sayfası tek uzun sayfaydı; stok girişi/çıkışı yalnız `/hareket` ekranında, sayım
    sayfanın ortasında; kayıttan sonra sayfa baştan çiziliyor, hareket geçmişi ayrı ekranda.
  - Kapsam (kullanıcı kararı 2026-12-03, Aşama 1): üstte özet kartları (yönetici: toplam stok,
    envanter değeri, alış, satış; çalışan: toplam stok, kritik eşik, son hareket), altta dört
    sekme (Ürün Bilgileri varsayılan, Stok, Depolar, Geçmiş). Sekme geçişi istemcide, `?sekme=`
    adreste. Stok sekmesi `StockOperation` (giriş/çıkış/sayım): varsayılan sebep yok, devir hariç;
    açılabilir isteğe bağlı fiyat (girilmezse NULL, ürün fiyatını değiştirmez; sapma sebebi kuralı
    kapıda); isteğe bağlı not; depo yalnız depolu işletmede, Atanmamış Stok yalnız çıkışta; sayım
    yalnız yönetici. Depolar sekmesi her zaman var (deposuz işletmede boş durum + genel envanter).
    Geçmiş son 20 hareket + "Tümünü gör". Üstteki "Hareket gir" bağlantısı kalktı; Stok sekmesinde
    "Detaylı hareket ekranı" bağlantısı. Migration yok; toplu aktarım değişmedi. Aşama 2 (stok
    listesinden pencere) ayrı BUILD onayıyla.
  - Durum (2026-12-03): `b069781`, CI #172 yeşil (üç iş; 1.629/1.629 test: shared 109, db 327,
    core 976, web 217; tam E2E 64/64 tek denemede). Commit mesajındaki "web 216" yanlış, doğrusu
    217. Yerel izole tam E2E koşusunda 58/64 (kırmızılar yeni/uyarlanan testlerde: gizli radyo
    tıklanamıyordu; düzeltildi, etkilenen 7 dosya 17/17). Eylemler `server/stock-operation.ts`
    (`recordStockMovement`, `recordStockCount`; ikisi de `createMovement`), bileşen
    `components/stock-operation.tsx`, sekmeler `urunler/[id]/product-tabs.tsx`, değer
    `getProductDetail.stockValue` (SQL `numeric`, yalnız `price:read`). `stock-adjust.tsx` kalktı
    (sayım bileşene taşındı); önizleme yardımcıları `lib/qty-input.ts` (eksi miktar da doğru).
    - Testler: `server/stock-operation.test.ts` 12 (çalışanın fiyat sapması hatası alış fiyatını
      göstermiyor dahil), `lib/qty-input.test.ts` 2, `core/product-value.test.ts` 3; e2e
      `t262-urun-sekmeleri` 2 yeni; t219, t220, t223, t232, t233, t244 sekmelere uyarlandı.
    - `dogrula`: eylemdeki hızlı sebep listesi kaldırılınca devir/ters yön testi kırmızı; değerin
      yetki kapısı kaldırılınca çalışan testi kırmızı. İkisi geri kondu.
    - T236 `/hareket` tarafı zaten `bfda40f` ile düzeltilmiş; ek değişiklik gerekmedi.
  - Aşama 2 (kullanıcı BUILD onayı 2026-12-03; `3a54183`, CI #174 yeşil: üç iş, 1.634/1.634 test
    (shared 109, db 327, core 976, web 222), tam E2E 66/66 tek denemede): stok listesinde miktar ve
    yanındaki simge pencereyi açıyor (`stok/stock-quick.tsx`; masaüstünde ortada, mobilde alttan
    panel; `body`'ye portal). İçerik aynı `StockOperation` ve aynı eylemler; yeni yazma yolu yok.
    Açılışta `loadStockOperation` depo miktarlarını, atanmamış stoğu, sayım engelini, fiyatları
    (yalnız `price:read`) ve sunucuda üretilen anahtarı getiriyor; arşivli ürün açılmıyor.
    Başarıda pencere kapanıyor ve liste yerinde yenileniyor (adres, süzgeç, sayfa aynı); hatada
    pencere ve girdi kalıyor. Sayım notu "Stok listesinden sayım düzeltmesi". Düğme
    `movement:create` ile ve arşivli ürünlerde yok. Ortak sayım engeli metni
    `lib/stock-operation.ts`'e taşındı (ürün sayfası da oradan alıyor).
    - Testler: `server/stock-operation.test.ts` 17 (+5: çalışan yüklemesinde fiyat alanı yok,
      sayım kapalı, her açılışta yeni anahtar; yönetici fiyatları; depolu işletmede bütün depolar
      ve sayım engeli; arşiv ve başka kiracı; listeden sayımın notu). e2e `t262-urun-sekmeleri` +2
      (pencereden giriş/hata/sayım, süzgeç korunuyor, liste güncel, defterde iki hareket; çalışan
      sayım görmüyor, kapanınca odak düğmede); `t38-kritik-akislar` çalışan satırı denetimi
      daraltıldı (satırda artık stok düğmesi var, fiyat düğmesi yok).
    - `dogrula`: yükleme eylemindeki arşiv kontrolü kaldırılınca arşiv testi kırmızı; geri kondu.
    - Mükerrer risk (commit öncesi değerlendirme, 2026-12-03): kayıt sürerken pencere kapatılıp
      yeniden açılsaydı sunucu kaydı yine yazardı, yeni açılış yeni anahtar getirirdi; kullanıcı
      onayı görmeden aynı giriş/çıkışı yeniden girerse kapı ikinciyi yutmazdı (sayımda
      `STOCK_CHANGED` korur, giriş/çıkışta korumaz). Düzeltme: kayıt sürerken pencere kapanmıyor
      (Escape, arka plan, × kapalı; `onBusyChange`). e2e: kayıt isteği 2 sn bekletilip Escape ve
      arka plan tıklaması deneniyor, pencere açık kalıyor, sonunda tek hareket. `dogrula`: kontrol
      kaldırılınca bu adım kırmızı; geri kondu. Sayfa yenileme/gezinme ile kayıt yarıda bırakılırsa
      aynı risk kalıyor (kapsam dışı).
    - Yerel: typecheck, biome, drizzle "No schema changes", web 222/222 (core, db, shared bu
      aşamada değişmedi, yeniden koşulmadı); son kodla izole tam E2E 66/66.
    - Tarayıcıda yakalanıp düzeltilen: pencere tablo hücresinin stilini (sağa yaslı, kalın,
      kritik kırmızısı) miras alıyordu → portal; kayıt sırasında odak düşünce Escape çalışmıyordu
      → belge düzeyinde dinleyici.
  - Doğrula: manuel kabul (yerel): sekmeler, giriş/çıkış/sayım, özet kartları, stok listesi
    penceresi, mobil, çalışan görünümü. Manuel kabul ertelendi (kullanıcı kararı 2026-12-03).
  - Kaynak: kullanıcı isteği, 2026-12-03.
- [ ] **T263 (P2)** - web - **Kayıt sürerken sayfa yenilenir ya da terk edilirse aynı stok hareketi ikinci kez yazılabilir**
  - Manuel kabul (2026-12-11, kullanıcı bildirimi ve ekran görüntüleri; `stok_test_manual`,
    `127.0.0.1:3100`): temel senaryo geçti. Hızlı çift tıklamada stok 30 → 40, mükerrer kayıt yok;
    sonraki işlem 40 → 45. Kayıt sürerken ayrılma uyarısı elle üretilemedi; bu senaryo için kanıt
    yalnız E2E (`t263` testleri). Kalan mükerrer hareket riskleri T264'te, T264 açık kalır.
    Geliştirme, CI ve temel manuel kabul tamamlandı; görev açık, nihai kapanış yayın öncesi
    doğrulamada (kullanıcı kararı 2026-12-12).
  - Durum (2026-12-06): `eb26072` `development`'a push edildi; CI #178 yeşil (çalışma
    `47652775114`; üç iş, 1.634/1.634 birim testi, lint 305 dosya 0 hata, drizzle "No schema
    changes", tek tam koşuda E2E 76/76, T263 testleri 5/5). Yerelde görülen T206 (lint `~/`),
    T207 (invariant zaman aşımı) ve gece cron saat dilimi (T121) kırmızıları CI'da görülmedi.
    Manuel kabul bekliyor (ertelendi), T263 açık. Risk azaltıldı, tamamen kapanmadı: kalanlar T264.
  - Neden: idempotency anahtarı sayfa ya da pencere çizilirken üretiliyor (`urunler/[id]/page.tsx`
    `randomUUID()`, pencerede `loadStockOperation`, `/hareket`, atama, transfer). Aynı ekranda
    tekrar basış güvenliydi (kapı `findByIdempotencyKey` ile ilk hareketi döndürüyor,
    `movements.ts:672`; yarışta `movements_tenant_idem_uq`). Kayıt sürerken yenileme ya da
    sekme kapatma YENİ anahtarlı sayfa getiriyordu; kullanıcı işlemi tekrar girerse iki hareket.
    Ağ hatası metni ("İşlem kaydedilmedi") kesin konuşuyordu; değer değiştirilip aynı anahtarla
    gönderilen istek kapıda ilk hareketi döndürüp ekranda yeni miktarı "kaydedildi" gösterirdi.
  - Yapılan: (A) `components/leave-warning.tsx`: kayıt sürerken `beforeunload` uyarısı;
    `StockOperation` (ürün sayfası, stok listesi penceresi) ve `LeaveWarningWhileSubmitting` ile
    `/hareket`, depoya atama, transfer. Uyarı istek bitince kalkıyor (`sending`; `useTransition`
    bekleme durumu kayıttan sonraki `router.refresh()`'i de kapsıyordu, E2E'de yakalandı).
    (B) Cevap gelmezse sonuç belirsiz: istek saklanıyor, alanlar kilitli, "Tekrar kaydet" aynı
    isteği aynı anahtarla gönderiyor, uyarı ve pencere kilidi sürüyor; "Vazgeç" kilidi açıyor,
    anahtarı harcanmış sayıyor (yenileme ya da pencereyi yeniden açma yeni anahtar getiriyor).
    Sunucu cevap verip reddederse (`ok: false`) kesin: kilit yok. Metin: "Sunucudan cevap
    alınamadı. İşlem kaydedilmiş olabilir. Değerleri değiştirmeden tekrar Kaydet'e
    basabilirsiniz." Sunucu, çekirdek, şema, yetki ve kiracı değişmedi.
  - Test: `e2e/t263-mukerrer-kayit.spec.ts` (5): gecikmede yenileme sorusu, "kal"da kayıt
    tamamlanıyor, "ayrıl"da yeni sayfa güncel stok; kayıt yokken ve kayıttan hemen sonra soru
    yok; cevapsız (sunucu yazdı) ve ulaşmayan istekte tekrar kaydet → tek hareket; kilitli
    alanlar; vazgeç; kesin ret kilitlemiyor; pencere; `/hareket`; atama ve transfer (izole).
    İzole `stok_test_e2e_t263`'te 5/5; hareket sayıları veritabanından da doğrulandı (MKR 3,
    BLR 5, PMK 3, HRK 1, transfer 2 bacak, atama koşu başına 1 çift; anahtarlar benzersiz).
    Vazgeç metni (2026-12-06) gönderilen işlemin geri alınmadığını açıkça söylüyor; metin
    değişikliğinden sonra yalnız typecheck, depo lint, build ve hedefli E2E (T262 4 + T263 5,
    9/9) koştu; aşağıdaki tam kapı sonuçları önceki metne ait.
  - dogrula: uyarı kaldırılınca (M1) ürün/belirsiz/pencere testleri kırmızı; belirsiz durum
    kurulmayınca (M2) kilit ve pencere testleri kırmızı; alan kilidi kaldırılınca (M3) kırmızı;
    vazgeç anahtarı harcamayınca (M4) pencere testi kırmızı; form uyarısı kapatılınca (M5)
    `/hareket` ve atama/transfer kırmızı. Hepsi geri kondu. Saklanan isteğin gönderilmesi
    (ekrandaki değerler yerine) kilit varken gözlenemiyor; ikinci savunma, mutasyonla sınanmadı.
  - Yerel kapılar (2026-12-05, TAMAMI yeşil DEĞİL): typecheck, build, drizzle "No schema
    changes" yeşil. Standart `pnpm lint` kırmızı (97 hata, hepsi izlenmeyen `~/`, T206); depo
    dosyaları `biome lint apps packages scripts` 305/0. Standart `pnpm test` kırmızı (02:50
    yerel): shared 109, db 327, core 973/976 — T207 zaman aşımı ve iki `cron.test` T88.1
    gece 00–03 saat dilimi kırmızısı (T121); web koşmadı. Alternatif: core `TZ=UTC
    --testTimeout=120000` 976/976, web ayrıca 222/222. Tam E2E izole `stok_test_e2e_t263`'te
    tek koşu, `E2E_IZOLE_DB=1`: 76/76 (T258 5, T262 4, T263 5, T223, T233 dahil).
  - Bağlı: INV-6, `PRD-27`, T262, T264. Elenen: anahtarı `sessionStorage`'da tutmak, uygulama
    içi gezinmeyi engellemek (kullanıcı kararı 2026-12-05).
  - Doğrula: manuel kabul (ertelendi): yavaş bağlantıda kayıt sırasında yenileme ve sekme kapatma.
  - Kaynak: T258 PLAN oturumu önerisi, kayıt 2026-12-04; PLAN ve BUILD 2026-12-05.
- [ ] **T264 (P2)** - web - **T263 sonrası kalan mükerrer stok hareketi riskleri**
  - Neden: T263 uyarısı yalnız tarayıcı düzeyindeki ayrılmayı yakalıyor. Kalan yollar:
    (1) uygulama içi bağlantı ve geri tuşu `beforeunload` tetiklemiyor; kayıt sürerken üst
    menüden çıkılırsa sonuç kayboluyor, dönülen sayfa yeni anahtar alıyor (ürün sayfası,
    `/hareket`, atama, transfer; pencere arka planı kapattığı için orada dar). (2) Tarayıcı
    uyarıyı her zaman göstermiyor: sayfayla etkileşim yoksa, mobil tarayıcılarda sekme arka
    planda öldürülürse, uygulama ya da cihaz kapanırsa soru yok. (3) "Vazgeç"ten sonra kullanıcı
    güncel stoğa bakmadan işlemi yeniden girerse yeni anahtarla ikinci hareket yazılır (metin
    uyarıyor, engellemiyor). (4) Bağlantı sunucu yazmadan koparsa sunucunun isteği tamamlayıp
    tamamlamadığı sınanmadı; E2E yalnız "sunucu yazdı, cevap gecikti/kayboldu" durumunu kuruyor.
  - Kanıt: T263 PLAN raporu (2026-12-05); `components/leave-warning.tsx` başlığı;
    `e2e/t263-mukerrer-kayit.spec.ts` başlığı. (1)–(3) kod okumasıyla; (4) doğrulanmadı.
  - Bağlı: T263, INV-6. Elenen çözümler (kullanıcı kararı 2026-12-05): `sessionStorage`'da anahtar,
    uygulama içi gezinmeyi engelleyen mekanizma. Yeniden açmak yeni karar ister.
  - Doğrula: saha geri bildirimi ve hareket geçmişinde aynı ürün/miktar/kullanıcıyla kısa aralıklı
    çift kayıt araması; gerekirse ayrı PLAN.
  - Kaynak: T263 BUILD, kayıt 2026-12-05.
- [x] **T225 (P2)** - core - **Çok depo Dilim 9: dosyayla toplu mal kabulü (Stoğa Ekle)**
  - Neden: `PRD-18`'in Stoğa Ekle tarafı yalnız manuel; dosyayla toplu giriş yok.
  - Kapsam: aynı aktarım hattı, ayrı tür; miktar topladığı için aynı içerik açık onay olmadan
    uygulanmaz; mevcut fiyatlar değişmez; depo seçilir.
  - Bağlı: T218 (hat ve parmak izi), T220.
  - Yeni kapsam (2026-11-28): `PRD-26` Mal Kabul olarak T224'ün yeni Dilim 1'inde yapılacak.
  - Kapandı (2026-11-28): `PRD-26` Mal Kabul — Gelen Miktar mevcut stoğa `PURCHASE`, aynı içerik
    açık onayla, depo ortak kuraldan (`4451283` CI #155, `b370dfd` CI #156, ekran `cab08f8` CI
    #157). Kapsamdaki "mevcut fiyatlar değişmez" yerine `PRC-16` geçerli: fiyat yalnız seçilip
    onaylanırsa. Kanıt `receipt-import.test.ts`, e2e `prd26-dosyadan-aktar`.
  - Kaynak: depo bazlı envanter PLAN'ı, 2026-10-27.
- [ ] **T227 (P2)** - import - **ERP envanter çıktısı stoğu sıfır olan ürünleri atlıyorsa toplam sessizce şişer**
  - Neden: `PRD-18` gereği dosyada olmayan ürün değişmez. Stoğu sıfıra düşen ürün dosyada hiç yer
    almazsa sistemde eski miktarıyla kalır; toplam stok ve değer gerçekten yüksek görünür.
  - Kanıt: doğrulanmadı; gerçek dosyanın sıfır satırları içerip içermediği bilinmiyor (sentetik
    örnek bekleniyor).
  - Kapsam: önizlemede "bu depoda stoğu olup dosyada olmayan N ürün" bilgisi ertelendi (CEO-7);
    otomatik sıfırlama yok. Örnek dosya sıfır satırları atlıyorsa öncelik yükselir.
  - Ek (2026-11-28, `PRD-26` Dilim 2, K4): boş Envanter Miktarı artık stoğu değiştirmiyor (önce
    satır hatalıydı). ERP sıfır stoğu boş hücreyle yazıyorsa aynı şişme bu yoldan da olur; önizleme
    "Miktarı boş (stok değişmez)" sayısını gösteriyor. Örnek dosyada bu da kontrol edilecek.
  - Bağlı: T218, T219.
  - Kaynak: CEO Review bulgu 6 ve CEO-7, 2026-10-27.
- [ ] **T216 (P2)** - cron - **Kuyruğa alınan büyük dışa aktarma hiç çalışmıyor: cron'da `STOCK_EXPORT`/`MOVEMENT_EXPORT` işleyicisi yok**
  - Neden: `planExport` büyük raporu kuyruğa atıp e-postayla göndermeyi vaat ediyor, ama
    `runCron` `runQueuedJobs`'a yalnız `DAILY_REPORT`, `LOW_STOCK_SCAN`, `HEALTH_ALARM`
    işleyicilerini veriyor. İşleyicisi olmayan iş `SERVER_ERROR` ("no handler") ile başarısız
    sayılıyor: kullanıcı raporu hiç almıyor. Ekran ise "Bu boyuttaki rapor arka planda
    hazırlanıp e-posta ile gönderilir" diyor (`apps/web/src/components/export-control.tsx:71`);
    README bu sınırı ve sorunu açıkça yazıyor (T171 belge senkronu).
  - Kanıt: `packages/core/src/cron.ts:529-537` (işleyici haritası); `packages/core/src/jobs.ts:333-345`
    (işleyicisiz iş başarısız); kuyruğa alma `apps/web/src/server/export.ts:21`,
    `packages/core/src/exports.ts:357`, `:390`. `createExportJobHandler` yalnız `exports.test.ts`'te
    kullanılıyor. Kod okumasıyla bulundu; tarayıcıda ya da üretimde denenmedi.
  - Bağlı: T138 (cron turu sınırı), `OPS-02`, T291 (rapor ekranının kuyruk metni), T285 (kapandı:
    işleyici artık isteyenin güncel yetkisiyle çalışıyor, `SEC-18`; bağlanınca etkin olur).
  - Doğrula: kuyruğa giden bir stok raporu için `runCron` turundan sonra işin `DONE` olduğu ve
    e-postanın gönderildiği bir test (gerçek PostgreSQL, sahte posta taşıyıcısı).
  - Kaynak: T171 BUILD sırasında kod okuması, 2026-10-23.
- [ ] **T231 (P2)** - export - **Excel dışa aktarma istek içinde üretiliyor: sürerken aynı süreçteki bütün istekler 1,5–5 sn bekliyor, eşzamanlı dışa aktarmalar sıraya giriyor**
  - Neden: 20.000 satıra kadar rapor istekte üretiliyor (`INLINE_ROW_LIMIT`,
    `packages/core/src/exports.ts:63`, `:340`). Tek `next start` sürecinde (VPS, T144) bir kullanıcı
    rapor indirirken diğer kullanıcıların sayfa, arama ve stok hareketi istekleri de bekliyor; iki üç
    eşzamanlı rapor her birinin süresini katlıyor. Kullanıcı bunu "sistem dondu" diye görür.
  - Kanıt (ölçüm, 2026-10-27; bench DB 11.985 ürün / 17.936 hareket; stok raporu 482 KB, hareket
    raporu 912 KB): tek dışa aktarma hareket 2,8 sn, stok 1,3 sn; bu sırada `/api/v1/health` p95
    1,67 sn (2 vCPU) ve 1,48 sn (4 vCPU): çekirdek eklemek düzeltmiyor. 3 eşzamanlı dışa aktarmada
    hareket 7,1 sn, stok 3,8 sn (tek başına sürenin ~2,6–2,9 katı), health en fazla 4,45 sn,
    stok-app ~1,5 çekirdekte doyuyor, kernel bellek tepesi 864 MB. Aynı sunucuda ağır OCR ile
    birlikte hareket 10,3–10,8 sn, health 4,8–5,1 sn.
  - Olası neden (doğrulanmadı, profil alınmadı): exceljs çalışma kitabını Node ana iş parçacığında
    senkron üretiyor.
  - Bilerek yapılmayan: benchmark kapsamında düzeltme denenmedi.
  - Bağlı: T216 (kuyruk yolu çalışmıyor; büyük rapor için alternatif yol), T138, T144.
  - Doğrula: dışa aktarma sürerken health p95'in ve 3 eşzamanlı dışa aktarmada süre ile health'in
    yeniden ölçülmesi (benchmark araçları repo dışında, T144'teki kanıt klasörü).
  - Kaynak: ortak benchmark D1, D1 4 vCPU, E4a, E4c, 2026-10-27. Yerel kayıtta numarası T218'di;
    çakışma yüzünden T231 oldu (Faz 0.2, 2026-11-02).
- [ ] **T205 (P2)** - core - **Virgülsüz noktalı sayı ("1.234") ondalık okunuyor; Türkçe binlik ayırıcı olabilir**
  - Neden: `parseTurkishNumber` virgül yoksa noktayı ondalık sayıyor. Türkçe hazırlanmış bir CSV'de
    "1.234" bin iki yüz otuz dört demek olabilir; fiyat bin kat düşük, sessizce kaydedilir. xlsx'in
    sayı hücresi etkilenmez (hücre sayı olarak gelir); risk metin hücrelerinde ve CSV'de.
  - Kanıt: `packages/core/src/import.ts` `parseTurkishNumber`. Ürün içe aktarma (F-02) ve tedarikçi
    dosyası (F-12) aynı fonksiyonu kullanıyor. Gerçek bir dosyada görülmedi (tahmini bulgu).
  - Yapılacak: biçim kararı (belirsiz yazımı satır hatası mı saymalı) ve iki içe aktarmada aynı kural.
    Tedarikçi tarafında 1b önizlemesi okunan fiyatı gösterecek; bu tek başına kalıcı çözüm değil.
  - Bağlı: F-02, F-12, T200.
  - Doğrula: "1.234" ve "1.234,00" içeren CSV'nin önizlemesi.
  - Kaynak: T200 Dilim 1a, 2026-10-19.
  - Durum (2026-10-23): T171 K1 ile çözüldü: `DAT-20` (belirsiz yazım satır hatası, iki içe
    aktarmada aynı kural `isAmbiguousTurkishNumber`); testler `import.test.ts`,
    `supplier-feed.test.ts`. T171'in manuel UAT'siyle birlikte kapanacak.
- [ ] **T207 (P2)** - test - **`invariant.test.ts` (1000 hareket) bu makinede 30 sn sınırını aşıyor; yerel `pnpm test` kırmızı**
  - Neden: test ~32 sn sürüyor, vitest sınırı 30 sn. Invariant BOZULMUYOR (sınır yükseltilince
    defter = projeksiyon, yeşil); sorun süre payı. Yerel kapı kırmızı göründüğünde gerçek bir
    kırmızı gözden kaçabilir. CI #82 (Linux) yeşil.
  - Kanıt: 2026-10-19, Windows 11 + Docker Desktop. HEAD `93b38f6` kodunda (T200 değişiklikleri
    stash'te) 32,3 sn ve 32,5 sn; T200 1a ile 31,5 sn. Yani T200 kaynaklı değil.
  - Yapılacak: bu teste açık bir zaman sınırı mı, hareket başına maliyetin ölçümü mü (ör. T171 ile
    ortak darboğaz) karar. Kararsız test sayıp kapı dışına almak YOK (T109).
  - Doğrula: yerel `pnpm --filter @stok/core run test` yeşil; süre ölçümü kayıtlı.
  - Yeniden görüldü (2026-11-27, T224 Dilim 2 kapıları): çalışma ağacında ve `94dee2e` kopyasında
    30,0 sn'de kırmızı; 120 sn sınırla yeşil (invariant tutuyor).
  - Yeniden görüldü (2026-12-08, T127 kapıları): yerelde 30,0 sn'de kırmızı; uzun sınırla 32,5 sn
    (T127'nin veritabanı nesneleri olmadan 32,7 sn, yani T127 kaynaklı değil). CI #197'de geçti
    (`core` 1.098/1.098).
  - Yeniden görüldü (2026-12-08, T245 kapıları): yerelde 30,0 sn'de kırmızı; 120 sn sınırla
    yeşil. CI #199'da geçti (7,6 sn; `core` 1.132/1.132).
  - Yeniden görüldü (2026-12-12, T257 MK-006 ve manuel kabul eki kapıları): yerelde 30 sn'de
    kırmızı (core 1.174/1.175, tek kırmızı bu). Kalan doğrulama değişmedi: süre sınırı ya da
    maliyet ölçümü kararı; yerel `@stok/core` yeşil ve süre kayıtlı.
  - Yeniden görüldü (2026-12-14, T289 kapıları): yerel tam koşuda 30 sn'de kırmızı; `--testTimeout=120000`
    ile 2/2 yeşil (tek başına ~33 sn). Test yalnız `movements.ts`'i kullanıyor; T289 o dosyaya
    dokunmuyor. CI'da görülmedi (T289 commit edilmedi, CI koşmadı).
  - Kaynak: T200 Dilim 1a kapıları, 2026-10-19.
- [ ] **T190 (P2)** - operasyon - **Zamanlanmış yedekten (WS-1.3b) önce: kuşak koruması ve `pg_dump` bekleme sınırı**
  - Neden: WS-1.3a'nın saklaması volume kuşağı ayırmıyor; kazara `db:reset` (ya da Docker Desktop
    verisinin silinmesi) sonrası 14 başarılı koşu reset öncesi bütün dökümleri döndürür. Elle
    kullanımda boş uygulama hemen fark edilir; gözetimsiz günlük koşuda iki hafta içinde sessizce
    olur. Ayrıca `pg_dump` tablo kilidini sınırsız bekliyor (ör. süren bir migration): elle koşuda
    Ctrl+C yeter, zamanlanmış koşu asılı kalır.
  - Kanıt: WS-1.3a planı (hazy-humming-flurry) E-8 ve E-11, 1.3b'ye ertelendi;
    `packages/db/src/backup-policy.ts` `planRetention`, `dumpCommand`.
  - Bağlı: WS-1.3b, `OPS-10`.
  - Doğrula: reset öncesi ve sonrası damgalı sahte dökümlerle saklama testi (eski kuşak silinmez);
    kilit tutan bir oturum açıkken `--lock-wait-timeout` ile yedeğin süre içinde reddedilmesi.
  - Kaynak: WS-1.3a planı, 2026-10-16.

- [ ] **T188 (P2)** - db - **`tenant:create`, tablolar başka şemaya çözülürse oraya yazabilir**
  - Neden: T187'de seed'e eklenen şema kontrolü (`search_path` veritabanı/rol ayarı ya da rolle
    aynı adlı şema) `tenant:create`'te yok; `provisionTenant` tablo adlarını şemasız yazıyor.
    Yalnız ekleme yapıyor (veri kaybı yok) ve şema gölgesi veritabanı sahibinin işlemiyle
    oluşuyor; gösterilen veritabanı ise artık doğrulanıyor.
  - Kanıt: **doğrulanmadı (çıkarım)**. Mekanizma seed için ölçüldü: `seed-guard.test.ts`
    "gölge veritabanında tablolar public dışına çözülüyor (kontrol)".
  - Bağlı: T187, S12. **Gerçek pilotta yeni kiracı oluşturulmadan önce düzeltilmeli**
    (kullanıcı kararı, 2026-10-13).
  - Doğrula: gölge şemalı izole bir `stok_test_*` veritabanında `tenant:create` çalıştırılıp
    kaydın nereye yazıldığı ölçülür; risk doğrulanırsa seed'deki çözümleme kontrolü
    (`seed.ts` `schemaShadowed`) burada da uygulanır.
  - Kaynak: T187 uygulaması, 2026-10-13.

- [ ] **T132 (P2)** - defter - **`current_stock` uygulama rolünce yazılabilir**
  - Neden: `stok_app`'ten yalnız DELETE geri alınmış; INSERT/UPDATE serbest (trigger
    çağıranın yetkisiyle çalışıyor). Tek yazma kapısı (`DAT-02`) bir konvansiyon;
    ihlal ancak sonradan invariant'la görülür. Seçenek: SECURITY DEFINER trigger +
    REVOKE.
  - Kanıt: `packages/db/migrations/0002_ledger_projection_rls.sql:64`.

- [ ] **T134 (P2)** - auth - **Çıkış refresh token'ı iptal etmiyor; rotasyon yok**
  - Neden: `endSession` yalnız çerezi siliyor; `tokenVersion` artmıyor. Refresh
    token 30 gün geçerli ve dönmüyor.
  - Kanıt: `apps/web/src/server/session.ts:102`.
  - Güncelleme (2026-12-14, T289 REVIEW): dar ekrandaki Menü paneli masaüstüyle aynı `logout`
    eylemini kullanıyor; yeni çıkış yolu yok, açık aynen sürüyor. Çıkış yapılan cihazda çerezler
    siliniyor; çerezi başka yere kopyalanmış bir refresh token 30 gün geçerli kalıyor. Bu işte
    düzeltilmedi.

- [ ] **T284 (P2)** - auth - **Rol değişikliği ve hesap pasifleştirme açık oturumlarda 15 dakikaya kadar etkisiz**
  - Neden: access token 15 dk ve yalnız imzadan doğrulanıyor; rol ve aktiflik yalnız refresh'te
    veritabanından okunuyor (S5 "bilinçli takas"). Yetkisi düşürülen ya da pasifleştirilen kullanıcı
    o süre içinde eski rolüyle işlem yapabiliyor. Veri temizleme bu yüzden ayrıca veritabanından
    güncel yönetici ve `token_version` denetliyor (`DAT-30` MK-006 eki); öteki yönetici eylemleri
    denetlemiyor. Yetkili çalışan özelliği gelince yetki kaldırma da aynı gecikmeye düşer.
  - Güncelleme (2026-12-14, T292): yetkili çalışan bayrağı bu gecikmeye düşmüyor; belirteçte yok,
    her istekte veritabanından okunuyor ve yalnız aktif STAFF satırında açılıyor (ADR-011). Rol
    değişikliği ve pasifleştirme gecikmesi aynen açık; bu işte düzeltilmedi.
  - Kanıt: `apps/web/src/server/session.ts:18` (`stok_at` 15 dk), `docs/SECURITY_MODEL.md` S5
    "Açık"; ölçüm yapılmadı.
  - Karar (kullanıcı, 2026-12-14): ayrı bir güvenlik iyileştirmesi olarak takip edilir; T289 ve
    T290 kapsamında geliştirilmez. Çözüm yolu (ör. yetki duyarlı eylemlerde veritabanı denetimi,
    bedeli istek başına bir okuma) o işin PLAN'ında seçilir.
  - Doğrula: rol düşürüldükten ya da hesap pasifleştirildikten hemen sonra eski oturumla yönetici
    eylemi; seçilen davranış gerçek PostgreSQL testinde.
  - Bağlı: S5, T134, T165, T285, `DAT-30`.
  - Kaynak: Yetkili çalışan + Barkod Oku PLAN incelemesi, 2026-12-13.

- [ ] **T135 (P2)** - auth - **`x-forwarded-for`'un ilk değerine güveniliyor**
  - Neden: kendi sunucusunda / LAN kurulumunda IP sayacı sahtelenebilir ya da
    kurbanın IP'si kilitlenebilir. Vercel'de başlık platformca yazılır (doğrulanmalı).
  - Kanıt: `apps/web/src/app/giris/page.tsx:40`.

- [ ] **T136 (P2)** - ürün - **Ürün görseli modeli: http, üçüncü taraf istek, yükleme yok**
  - Neden: `http` kabul ediliyor (HTTPS sayfada otomatik yükseltilir, sunucu HTTPS
    desteklemiyorsa kırılır). Tarayıcı görseli doğrudan tedarikçi sunucusundan
    çekiyor: çalışanın IP'si, UA'sı ve origin referer'ı karşıya gidiyor (KVKK).
    `referrerPolicy` yok. Kırık/hotlink görsel yalnız tarayıcının kırık ikonu.
    T83'ün "yükleme + boyutlandırma" kısmı açık kalmış ama görevi yoktu.
  - Kanıt: `packages/shared/src/schemas.ts:237`, `apps/web/src/components/product-cell.tsx:59`,
    commit `f57fdcb`.
  - BLOKE (yükleme/depolama kısmı): `OPS-01`.

- [ ] **T137 (P2)** - güvenlik - **Güvenlik başlıkları yok (CSP, frame-ancestors)**
  - Neden: panel başka bir sitenin iframe'ine konabilir (clickjacking); CSP yok.
  - Not (WS-SCAN): CSP eklenirken `/tara` için `script-src 'wasm-unsafe-eval'` (ZXing WASM
    derlemesi) ve `Permissions-Policy: camera=(self)` gerekiyor; yoksa iPhone'da okutma
    sessizce başlamaz. WASM kendi origin'imizden (`/_next/static/media/`) geliyor, CDN yok.

- [ ] **T138 (P2)** - export - **Büyük export bellekte üretilip cron içinde e-postayla gidiyor**
  - Neden: 20 bin satıra kadar bellekte xlsx. 200 bin satıra kadar iş, 60 sn'lik
    cron turunda üretilip e-posta EKİ olarak gönderiliyor; hem süre hem SMTP ek
    boyutu sınırı aşılabilir.
  - Kanıt: `packages/core/src/exports.ts:63,70`, `apps/web/vercel.json` (`maxDuration: 60`).

- [ ] **T139 (P2)** - cron - **Kiracılar tek çağrıda sırayla; bazı kiracılar sessizce atlanıyor**
  - Neden: bütün kiracılar tek 60 sn'lik çağrıda sırayla işleniyor (ölçek sınırı).
    `cron_tenants()` aktif yöneticisi olmayan kiracıyı hiç döndürmüyor (o kiracı
    için rapor, invariant kontrolü ve alarm yok). Raporun tek alıcısı en eski aktif
    yönetici.
  - Kanıt: `packages/db/migrations/0010_cron_tenants.sql`, `cron.ts` (`reportRecipient`).

- [ ] **T140 (P2)** - repo - **Repo yönetişimi: Dependabot birikimi, branch koruması, yayın**
  - Neden: 9 Dependabot PR açık; minor grup, zod 4 ve coverage-v8 5 CI'da kırmızı
    (2026-09-14'ten beri kimse bakmıyor). Master korumasız, zorunlu kontrol yok
    (CI atlanabilir). Tag/release/changelog, CODEOWNERS ve SECURITY.md yok.
  - Durum (2026-11-03): dal koruması kuruldu (`OPS-13`): `main` PR + üç zorunlu CI işi + silme
    ve force-push yasağı; `development` ve `backup/*` silme ve force-push yasağı. `development`'a
    doğrudan push serbest, zorunlu CI kuralı bilinçli olarak yok (`OPS-13` koruma modeli). Üç ruleset'in
    bypass listesi boş (kullanıcı API kontrolü). Kalan: eski Dependabot PR'ları (güncel liste
    aşağıda), tag/release, CODEOWNERS, SECURITY.md.
  - Dependabot (2026-11-26, GitHub): `main`'i hedefleyen 7 eski PR açık (#2, #7–#10, #13, #14);
    #3 kapandı. #7 (`nodemailer` 10.0.7) ve #8 (`zod` 4.6.2) T249 Dilim 2–3 ile gereksizleşti; #8'in
    sürümü açığı da kapatmıyor (yama 4.6.6). `development`'ı hedefleyen #23 (`pnpm/action-setup`
    6.1.1) ve #24 (`minor-ve-yama`, 16 güncelleme) açık, CI yeşil; #15 ve #21 kapandı.
    T249 Dilim 4 (`vitest` 4.1.12) sonrası #9 (`@vitest/coverage-v8` 5.0.0) gereksizleşti ve
    GitHub'da çakışmalı (`CONFLICTING`); `coverage-v8` 5, `vitest` 4 ile eşleşmez. #24 `vitest`
    satırına dokunmuyor, GitHub `MERGEABLE` gösteriyor; kilit yeniden üretilmeden doğrulanmadı.
    Kapatma kararı kullanıcıda.
  - Bağlı: T120.

- [ ] **T141 (P2)** - denetim - **Admin eylemleri için audit log yok**
  - Neden: ürün fiyatı, rol ve parola sıfırlama değişiklikleri kayıt altında değil.
    Kasa açığı kontrolünde (`PROJECT_BRAIN` §7, `SECURITY_MODEL` S13) bypass yolu:
    admin `sale_price`'ı düşürüp satıp geri yükseltirse fark kayda geçmez.

- [ ] **T142 (P2)** - CI - **Windows'ta DB testleri ve e2e koşmuyor**
  - Neden: geliştirme platformu Windows; Windows işi yalnız lint + typecheck + build.

- [ ] **T143 (P2)** - doküman - **Yaşayan MD dışındaki doküman/yorum drift'i**
  - 2026-10-08 göçünde kod ve config'e dokunulmadığı için bırakıldı:
    - ≈50 kod dosyasındaki 64 `PLAN.md …` yorum referansı. Kökteki `PLAN.md`
      yönlendirici bunları arşive götürüyor; kırık değil. Dokunulan dosyada
      doğrudan hedefe (PROJECT_BRAIN / SECURITY_MODEL / arşiv) çevrilebilir.
    - `.env.example`: `PLAN.md` referansları; çerezin `secure` bayrağını
      `NODE_ENV`'e bağlayan bayat yorum (gerçekte `APP_URL`'e bağlı).
    - `ci.yml`: webpack / `extensionAlias` / `./movements.js` / "@kararsiz dışarıda"
      yorumları bayat (T105, T109 sonrası).
    - `0010_cron_tenants.sql` yorumu "`requested_by` NOT NULL" diyor; sütun nullable.
    - ADR-005'in "mobil geri alınamaz" bağlamı ile `ARC-13` (EAS OTA) çelişiyor.
    - Runbook komutları POSIX `VAR=… komut` söz dizimiyle yazılmış; PowerShell/CMD'de çalışmaz.

- [ ] **T106 (P2)** - tasarım - **Dokunma hedefi kuralı ile kod ayrışık**
  - BLOKE: `UX-04`. Kodda 44 px (`h-11`) butonlar da var (kullanıcılar, boş durum,
    arama kutusu).

- [ ] **T108 (P2)** - hareket - **Fiyat alanı sebebe göre açılıp kapanmıyor**
  - BLOKE: `UX-09` (önce ölçüm: fire girişinde kullanıcı fiyat yazmaya kalkıyor mu).

- [ ] **T112 (P2)** - cron - **Zamanlayıcının kendisi canlıda kurulmadı** — T42'nin parçası.
  - Durum (2026-11-29, kullanıcı bildirimi): Lightsail'de (`94e0f3d`) `CRON_SECRET` yapılandırılmadı;
    `/api/cron` tetiklenemiyor, zamanlanmış işler (gün sonu raporu, kritik stok e-postası, sağlık
    alarmı) canlıda çalışmıyor. Yapılandırma runbook §5 ve L bölümünde; adı tam `CRON_SECRET`.
  - Durum (2026-12-17, kullanıcı raporu): `51793e2` dağıtımından sonra da aynı; web günlüğündeki
    tek uyarı `CRON_SECRET`.

- [ ] **T90 (P2)** - fiyat - **Yenileme maliyeti (son alış → Yİ-ÜFE endeksli → alış fiyatı)**
  - BLOKE: T91, `PRC-11`. Tasarım: `docs/designs/fiyat-defteri.md` Adım 3 (uyarı,
    engel değil; VUK 298/A uyarısı); mühendislik kararları `PRC-08`. T92'nin kalan
    kısmı (`replacementCost`'un dört kolu ve `price_index` RLS testleri) bu işe ait.

- [ ] **T16 (P2)** - baskı - **Yazıcı zaman aşımı + PDF'e düşme** — T156 (E5) ile birlikte yapılır, önce değil.

- [ ] **T165 (P2)** - auth - **Parolasını değiştiren kullanıcı panele geri düşüyor; o tarayıcının oturumu ≤15 dk açık kalıyor**
  - Neden: `savePassword` refresh oturumlarını iptal edip `/giris?bilgi=parola`'ya
    yönlendiriyor ama çerezleri silmiyor. Access token yalnız imzadan doğrulandığı
    için `/giris` oturumu geçerli görüp `/panel`'e atıyor. "Parolanız değiştirildi"
    bildirimi hiç görünmüyor; ekrandaki "tüm oturumlar kapanır ve yeniden giriş
    yapmanız gerekir" vaadi, parolayı şüpheyle değiştiren kullanıcının kendi
    tarayıcısında ≤15 dk gecikiyor.
  - Kanıt: `apps/web/src/app/(panel)/ayarlar/page.tsx:85-109` (çerez silinmiyor),
    `apps/web/src/app/giris/page.tsx:24`, vaat `ayarlar/page.tsx:255`. Tarayıcı
    teşhisi 3/3 tur: gezinme `/giris?bilgi=parola` → `/panel`, ardından `/stok`
    açılıyor; eski parola reddediliyor, yeni parola giriyor.
  - Bağlı: S5, T134.
  - Doğrula: e2e; parola değişince bildirim görünüyor ve korumalı sayfa `/giris`'e
    yönleniyor. Muhtemel düzeltme yönlendirmeden önce `endSession()` (doğrulanmadı).
  - Kaynak: WS-A tarayıcı doğrulaması, 2026-10-09.

- [ ] **T168 (P2)** - web - **Telefonla okutmada UPC-A 12 hane, kayıtlı barkod 13 hane olabilir**
  - Neden: ZXing UPC-A'yı 12 hane döndürüyor; aynı ürünün sistemdeki barkodu (USB
    okuyucunun yazdığı ya da Excel'den aktarılan) başında 0 olan 13 hane olabilir. O
    durumda telefon okuması laptopta "barkod tanımlı değil" gösterir. Türkiye'deki
    ürünlerin çoğu EAN-13 (869…) olduğu için sıklığı bilinmiyor; **doğrulanmadı**.
  - Kanıt: `apps/web/src/app/tara/scan-logic.ts` (`SCAN_FORMATS` UPC-A ve EAN-13 ayrı
    biçim); iPhone kabul testinde UPC'li ürün denenmedi.
  - Doğrula: gerçek bir UPC-A ürünü telefonla ve USB okuyucuyla okut, iki değeri ve kayıtlı
    barkodu karşılaştır. Normalizasyon gerekiyorsa sessiz değil, ölçülmüş bir kuralla.
  - Kaynak: WS-SCAN spike bulgusu, 2026-10-09.
  - Güncelleme (2026-12-14, T289): Barkod Oku ekranı 12 haneli UPC-A okununca, kontrol hanesi
    geçerliyse başına 0 eklenmiş EAN-13 eşdeğerini (`upcAToEan13`) ikinci sorguyla arıyor ve yalnız
    uyarı gösteriyor; eşdeğer varsa "Yeni ürün oluştur" bağlantısı çıkmıyor. Koruma yalnız bu
    ekranda. Sunucu katmanında yok: `createProduct` ve barkod ekleme, kayıtlı 13 haneli barkodun
    12 haneli eşdeğerini (ya da tersini) ayrı ürün olarak kabul ediyor. Giriş/Çıkış, Excel aktarımı
    ve doğrudan ürün formu eşdeğeri aramıyor. Sunucu tarafı kural (ret mi, uyarı mı, normalizasyon
    mu) bu görevde değerlendirilecek. Gerçek UPC-A ürünüyle ölçüm hâlâ yok.

- [ ] **T183 (P2)** - güvenlik - **Uygulama sunucusu yerel ağda HTTP ile bütün arayüzlerde açık**
  - Neden: `next start` varsayılan olarak bütün arayüzlerde dinliyor; yerel ağdaki herkes
    giriş ekranına şifresiz HTTP ile ulaşıyor (parola ağda açık metin; `APP_URL` yoksa çerez
    `Secure`, varsa şemaya bağlı). Veritabanı portu WS-1.1'de kapatıldı, uygulama portu açık
    kaldı. WS-1 kapsamı dışında bırakılan açık risk (K9).
  - Kanıt: `apps/web/package.json:9` (`"start": "next start"`, `-H` yok); ölçülmedi.
  - Bağlı: S19 (Açık), T167 (tünel kapısı yalnız `127.0.0.1`'e bağlanacak), T175 (telefondan
    ürün yönetimi yerel ağ erişimine dayanmamalı).
  - Doğrula: ölçüm (`netstat`, başka cihazdan `:3000`), sonra karar (`-H 127.0.0.1` ya da
    bilinçli yerel ağ erişimi + HTTPS).
  - Kaynak: WS-1 Engineering Review A-3, 2026-10-13.
- [ ] **T211 (P2)** - core - **Stok listesi araması ürün barkodunu kapsamıyor; yalnız ad ve SKU**
  - Manuel kabul (2026-12-11, kullanıcı bildirimi ve ekran görüntüleri; `stok_test_manual`,
    `127.0.0.1:3100`): geçti. `989979` barkoduyla ürün bulundu; kısmi barkod `9899` sonuç döndürmedi
    (beklenen: tam eşleşme). Geliştirme, CI ve temel manuel kabul tamamlandı; görev açık, nihai
    kapanış yayın öncesi doğrulamada (kullanıcı kararı 2026-12-12).
  - Neden: `/stok`'ta barkodu (ör. `86910000150`) yazıp Filtrele'ye basan kullanıcı "ürün
    bulunamadı" görüyor; aynı ürün SKU ile (`YIL-0016`) bulunuyor. Etiketten ya da okuyucuyla
    barkod girerek stok arayan kişi ürünün kayıtlı olmadığını sanar, mükerrer ürün açabilir.
  - Kanıt: T200 UAT Senaryo 2, kullanıcı gözlemi (2026-10-20, yerel `next dev`, Yılmaz demo
    kiracısı). Kod: `packages/core/src/stock.ts:76-83` (`whereClause`: yalnız `name_norm` ve `sku`
    üzerinde `LIKE`; `product_barcodes` yok; yorum okutulanın "çoğu zaman kod" olduğunu varsayıyor).
    Ctrl+K paleti (`searchAll`, `stock.ts:268-288`) barkodu ayrı yoldan tam eşleşmeyle buluyor;
    `/stok` o yolu kullanmıyor.
  - Yapılacak: `listStock` aramasına ürünün aktif barkodları. Barkodda tam mı parça eşleşme mi:
    BUILD planında (palet tam eşleşme kullanıyor, gerekçe `stock.ts:264-266`).
  - Kabul: ad, SKU ve aktif barkodla arama; arşivlenmiş barkod eşleşmez, arşivli ürün yalnız
    "arşiv" süzgeciyle gelir; başka kiracının barkodu eşleşmez (INV-4, `tenant_id` + RLS); birden
    çok barkodu eşleşen ürün TEK satır (JOIN değil EXISTS), toplam ve sayfalama doğru; aynı arama ve
    süzgeç koşullarında stok listesinin eşleşen ürün kümesi ile Excel dışa aktarmasının ürün kümesi
    tutarlı, sayfalama ve yetki kuralları korunur; regresyon testleri gerçek PostgreSQL'de.
  - Etki: stok listesi araması `stock.ts` → `whereClause` / `listStock`; `listStock`'u `/stok`,
    panelin kritik listesi, `getProduct` (`stock.ts:687`; yalnız `productId`, arama yok) ve
    `searchAll` (Ctrl+K `/api/arama`, tedarikçi bağlama paneli) çağırıyor. Excel dışa aktarma
    araması `exports.ts:113-125` → `exportStock`: aynı koşulun KOPYASI, `listStock`'u çağırmıyor
    (stok sayfasındaki Excel düğmesi, raporlar, `/api/rapor/stok`); yalnız `whereClause` değişirse
    liste ile Excel ayrışır. Palette barkod isabeti ürün listesinde ikinci kez görünebilir; kararı
    BUILD'de. (Graphify `affected` + grep, 2026-10-21.)
  - Ek kapsam (2026-12-04, T258 BUILD'de kullanıcı isteği): üst şeritteki genel arama
    (`components/shell.tsx`, yer tutucu "Ürün, stok kodu veya barkod") `/stok?ara=`'ya gidiyor,
    ama liste barkodda aramıyor: arayüz barkod vaat ediyor, sonuç boş geliyor. Tutarsızlık bu
    görevde birlikte kapanır: ya barkod listeye girer ya da yer tutucu düzeltilir. Excel dışa
    aktarımı aynı koşulu kullanmalı (yukarıdaki Kabul). T258'in yazarken araması bu sorguyu
    kullanıyor; barkod desteği gelince anlık arama da barkodu bulur, ayrıca değişiklik gerekmez.
  - Bağlı: F-07, T200 (UAT'de bulundu), T258. Arşiv: T19 (stok tablosu araması), T85/T86 (birleşik
    arama, Ctrl+K).
  - Doğrula: core testi: adla, SKU ile, barkodla arama; arşivlenmiş barkod; iki barkodlu ürün tek
    satır; başka kiracının barkodu; aynı aramayla `exportStock` aynı ürün kümesini verir
    (`exports.test.ts`). Tarayıcıda `/stok?ara=86910000150` Mavi Klasör'ü gösterir.
  - Kaynak: T200 UAT Senaryo 2, 2026-10-20.
  - BUILD (2026-12-06, yerelde, commit yok; karar `DAT-31`): `stockSearchCondition` (`stock.ts`)
    ad ve stok koduna kısmi, aktif barkoda `EXISTS` ile tam eşleşme; `whereClause` ve `exports.ts`
    `stockWhere` aynı fonksiyonu kullanıyor (kopya koşul kalktı). `searchAll` barkod isabetindeki
    ürünü ürün listesinden süzüyor (yoksa T85 testi kırmızı: liste artık barkodu da buluyor). `/stok`
    yer tutucusu "Ürün adı, stok kodu veya barkod"; T258 testi alanı `#stok-ara` ile buluyor. Yeni
    testler: `stock.test.ts` T211 (8), `exports.test.ts` T211 (1, liste ve Excel aynı küme),
    `t211-barkod-arama.spec.ts` (1: adres, baştaki sıfır, Excel bağlantısı ve indirme, anlık arama
    ve odak, Enter, üst şerit, Ctrl+K'da tek satır). `b2b-tedarikci.spec.ts`'e bir adım eklendi:
    tedarikçi bağlama panelinde barkodla arama ürünü tek satırda ve tek "Bu ürüne bağla" düğmesiyle
    veriyor (önceden panelde yalnız stok koduyla aranıyordu). Migration, index, bağımlılık yok.
  - `searchAll` süzgeci: tedarikçi paneli barkod isabetini ve ürün listesini `productId` ile
    birleştiriyor; arşivli ürünün isabeti panelde zaten gizli ve liste arşivliyi getirmiyor, isabet
    yoksa süzgeç hiçbir satırı çıkarmıyor; bağlama davranışı aynı. Limit: liste 8 satır istiyor,
    süzgeç barkoddaki ürünü çıkarıyor. Toplam görünen sonuç en çok 8 (isabet + 7), önceden barkodla
    yalnız eşleşen üründe en çok 9'du. Fark yalnız tam barkod metni 8'den çok başka ürünün adında
    ya da stok kodunda geçtiğinde görülür; o durumda bir ürün ilk sayfadan düşer. Değiştirilmedi.
  - `dogrula` (çekirdek): altı mutasyon uygulandı; beşi testleri kırmızıya düşürdü, M3 yeşil kaldı.
    M1 barkod koşulu yok → 4 kırmızı; M2 `archived_at IS NULL` yok → 1
    kırmızı; M3 alt sorgudaki kiracı filtresi yok → YEŞİL kaldı (RLS `product_barcodes`'u süzüyor ve
    barkod `product_id` ile zaten kiracıya süzülmüş ürüne bağlı; filtre ek savunma katmanı, RLS
    kapatılmadı); M4 tam yerine kısmi eşleşme → 2 kırmızı; M5 `searchAll` süzgeci yok → 2 kırmızı;
    M6 Excel'e farklı arama metni → 2 kırmızı. E2E'de M1 → T211 testi kırmızı (satır 66). Hepsi
    geri alındı; kaynakta iz yok.
  - Performans (ölçüldü, izole `stok_test_perf_t211`, 2.000 ürün / 2.525 barkod, `stok_app` + RLS,
    tek koşu): eski koşul 5,58–5,64 ms, yeni 5,76–6,07 ms (ad, barkod ve sayım sorguları). Barkod
    alt sorgusu mevcut `barcodes_tenant_barcode_uq` index'inden (hashed SubPlan). Rakamlar ölçülen
    arama sorgusuna (ürün tablosu + arama koşulu) ait; tam `listStock` sorgusu (stok birleştirmesi)
    ölçülmedi.
  - Yerel kapılar (hepsi yeşil değil; iki standart koşu bilinen yerel istisnalarla kırmızı):
    typecheck yeşil; lint depo yolları 306 dosya 0 hata, standart `pnpm lint` 97
    hata (tümü izlenmeyen `~/`, T206); standart `pnpm test` shared 109/109, db 327/327, core
    984/985 (T207 `invariant.test` 30 s zaman aşımı); alternatif core (`TZ=UTC`,
    `--testTimeout=120000`) 985/985, web 222/222; drift "No schema changes"; build yeşil. Tam E2E
    temiz seed'li izole `stok_test_e2e_t211`'de 77/77 (T211 1, T258 5, T262 4, T263 5, T38 içinde
    T260 dahil). Aynı kodla eski `stok_test_e2e_t263`'te 76/77: T223 testi önceki koşunun verisine
    takıldı, T211'le ilgisi yok (T265). Tam E2E'den sonra `searchAll`'da yalnız girinti değişti ve
    tedarikçi adımı eklendi; yeniden derlemeyle `b2b-tedarikci` 4/4 ve T211 1/1 koşuldu, tam E2E
    yeniden koşulmadı.
  - Commit ve CI (2026-12-06): `2cf3233` `development`'a push edildi. CI #180 yeşil (çalışma
    `47667196758`; üç iş): birim 1.643/1.643 (shared 109, db 327, core 985, web 222); tek tam koşuda
    E2E 77/77 (T211 1/1, güncellenen `b2b-tedarikci` 4/4); lint 306 dosya 0 hata; drift "No schema
    changes". T206, T207, T121 ve T265 CI'da görülmedi (CI temiz veritabanı ve `~/`'sız çalışma
    alanı kullanıyor); görevler açık kalıyor.
  - Kalan (açık tutma gerekçesi): manuel kabul bekliyor (ertelendi). Seed barkodu
    `86910000150` tarayıcıda ayrıca denenmedi (E2E kendi ürününü açıyor). Bilinmeyen barkod için
    "yeni ürün" önerisi kapsam dışı (kullanıcı kararı).
  - Belge tutarsızlıkları (bulundu 2026-12-13, T289 PLAN): "Kalan" maddesindeki "manuel kabul
    bekliyor (ertelendi)" ifadesi eskidi; temel manuel kabul 2026-12-11'de geçti (görevin ilk
    maddesi). Aynı eski ifade `CURRENT_STATE.md`'nin T211 satırında da vardı; 2026-12-14 belge
    senkronunda düzeltildi. `docs/TEKNIK_SARTNAME.md` hâlâ eski davranışı yazıyor: satır 90 "Stok
    listesi araması barkodu kapsamıyor (T211)", satır 317 "Barkodla arama yok (T211)"; dosya bu senkronda bilerek değiştirilmedi (ticari yayın öncesinde yeni şartname
    hazırlanacak, kullanıcı kararı 2026-12-14). Bilinmeyen barkodda "yeni ürün" önerisi artık
    Barkod Oku ekranında var (T289); `/stok` araması için kapsam dışı kararı değişmedi.
  - Doğrula (tutarsızlık): yeni şartnamede T211 davranışı (aktif barkodla tam eşleşme, `DAT-31`)
    doğru yazılı; yaşayan belgelerde "barkodla arama yok" ifadesi kalmıyor.

- [ ] **T250 (P2)** - güvenlik - **Yakalanmamış sunucu hatalarını Next.js ham yazıyor; Drizzle mesajı sorgu parametrelerini taşır**
  - Neden: T204 uygulamanın kendi `console.error` yollarını kapattı. Bir sunucu bileşeninin
    render'ında ya da `try/catch` olmayan bir eylemde DB hatası yakalanmazsa hatayı Next.js kendi
    logunda yazar; `DrizzleQueryError` mesajı `Failed query: … params: [...]` ile sorgu
    değerlerini (barkod, arama metni, fiyat) taşır. Bağlantı kopması ya da zaman aşımı da bu hatayı
    üretir. Yazma eylemleri `errorQuery` / `guarded` / `safeErrorQuery` ile yakalanıyor; açık kalan
    yol çoğunlukla okuma.
  - Kanıt: `drizzle-orm` 0.45.2 `errors.js` (`DrizzleQueryError` mesajı ve numaralandırılabilir
    `params`); T204 gerçek PG testi ham hatada işaretleyicileri gördü. Next.js'in üretimde bu
    hatayı tam olarak hangi biçimde yazdığı bu projede gözlenmedi (tahmini bulgu); yakalanmayan
    yolların listesi çıkarılmadı.
  - Bilerek yapılmayan: `instrumentation.ts`'de global `console.error` sarmalaması (T204 K1-A,
    kullanıcı kararı 2026-11-27): gizli davranış ekler, Next'in kendi konsol yamasıyla etkileşimi
    belirsiz.
  - Doğrula: `next start` altında yakalanmamış bir DB hatası üretilir (izole veritabanı, sahte
    değerler); sunucu çıktısında değerler görünmüyor.
  - Bağlı: T204, S7, INV-10.
  - Kaynak: T204 PLAN, 2026-11-26.

- [ ] **T251 (P2)** - core - **`failJob` ham hata mesajını `background_jobs.last_error_message` sütununa yazıyor**
  - Neden: `packages/core/src/jobs.ts` `failJob` `err.message`'ın ilk 500 karakterini saklıyor.
    Bir arka plan işi (rapor, dışa aktarma) DB hatasıyla düşerse Drizzle mesajındaki sorgu
    parametreleri (fiyat, barkod) tabloya girer. Bu log değil, kiracının kendi satırı (RLS); bugün
    hiçbir ekran bu sütunu göstermiyor. Bir panel onu gösterirse alış fiyatı çalışana ulaşabilir
    (INV-10). E-posta hataları T204'ten sonra adres taşımıyor (`mail.ts`).
  - Kanıt: `jobs.ts:267-278`; sütunu okuyan web kodu yok (`grep lastErrorMessage`, 2026-11-26).
  - Doğrula: DB hatasıyla düşen işin `last_error_message` değerinde sorgu değeri yok; kod ve
    SQLSTATE var.
  - Bağlı: T204, INV-10, T126.
  - Kaynak: T204 PLAN, 2026-11-26.

## P3

- [ ] **T314 (P3)** - web - **Tek depolu işletmede depolar arası transferin neden görünmediği anlatılmıyor**
  - Neden: transfer bölümü yalnız en az iki depo ve depoda artı stok varken çiziliyor; tek depolu
    işletmede Depolar sekmesinde hiçbir açıklama yok. Kullanıcı özelliğin olmadığını sanıyor:
    v2 kabulünde transfer önce bulunamadı (Yılmaz'da tek depo), ikinci depoyla çalıştı (2026-12-17).
  - Kanıt: `apps/web/src/app/(panel)/urunler/[id]/page.tsx:185–189` (`canTransfer`: `count:approve`,
    arşivsiz ürün, ≥ 2 depo, bir depoda artı stok), `:649` (bölüm yalnız `canTransfer`'da).
    Deposuz işletme için açıklama var ("Depo tanımlı değil"), tek depolu için yok.
  - Öneri (karar değil): yetkili kullanıcıya tek depoda kısa açıklama ve `/depolar` bağlantısı;
    çalışana gösterilmez (yapamayacağı işlem söylenmez, T221 deseni). Davranış ve yetki değişmez.
  - Doğrula: tek depolu, iki depolu ve deposuz işletmede Depolar sekmesi (yönetici, yetkili,
    çalışan); demo-testi.
  - Kaynak: v2 yayın öncesi manuel kabul (kullanıcı), 2026-12-17. Kod değişikliği yapılmadı.

- [ ] **T307 (P3)** - tasarım - **375 px'te panelde "Hareket hacmi" açıklaması kesiliyor**
  - Neden: dar ekranda "Hareket hacmi" kartının grafik açıklaması (lejant) kartın sağ kenarında
    kırpılıyor ("Çıkış (çizginin a…"); son eksen etiketi de "11/1…" diye kesiliyor. Kullanıcı
    çıkış serisinin açıklamasını tam okuyamıyor. Sayfa taşmıyor,
    yalnız kart içi metin kesiliyor. Düzenleme modunda da normal modda da aynı.
  - Kanıt: S8c manuel inceleme ekran görüntüleri `normal-375.png`, `duzenle-375.png` (depo dışı,
    oturum scratchpad'i, 2026-12-17). Kart `apps/web/src/app/(panel)/panel/page.tsx:406`, grafik
    `components/activity-chart.tsx`. S9 taramasında `/panel` 375 px `scrollWidth` farkı 0.
  - Sınır: v2 görünümü kullanıcıca onaylı; düzeltme görünümü değiştirir, ayrı onayla. `UX-11`
    (kart animasyonları) korunur.
  - Doğrula: 320 ve 375 px'te açıklamanın bütün metni görünür, kart ve sayfa taşmaz.
  - Kaynak: T299 S8c manuel inceleme, S9'da kaydedildi, 2026-12-17.

- [ ] **T309 (P3)** - web - **Bildirim zilinin erişilebilirlik rolü doğrulanmalı (`<summary>`)**
  - Neden: zil bir `<details>/<summary>`; Playwright'ın hesapladığı rol "button" değil "generic"
    (`getByRole('button', { name: /^Bildirimler/ })` bulamıyor). Ekran okuyucu zili açılır düğme
    olarak duyurmuyorsa, kör kullanıcı uyarı sayısını duyar ama açabileceğini anlamaz. Tahmini
    bulgu: Chromium `summary`'yi kendi açılır rolüyle sunuyor olabilir; ekran okuyucuyla
    doğrulanmadı. Bu dalda değişmedi (son değişiklik T95).
  - Kanıt: S9 geçici testi, `error-context.md` erişilebilirlik ağacında
    `generic "Bildirimler: 24 uyarı"` (2026-12-17); `apps/web/src/components/alert-bell.tsx:33`.
  - Doğrula: NVDA (Windows) ve VoiceOver'da zil "düğme, daraltılmış" gibi duyuruluyor ve
    klavyeyle açılıyor; duyurulmuyorsa rol düzeltmesi ayrı onayla.
  - Kaynak: T299 S9, 2026-12-17.

- [ ] **T310 (P3)** - güvenlik - **Bağımlılık denetimindeki 4 orta bulgu (yüksek ve kritik yok)**
  - Neden: `pnpm audit` 4 orta bulgu veriyor. Üretim yolunda üçü var; kod incelemesine göre bu
    uygulamadan ulaşılmıyor, ama üst paket güncellenince kendiliğinden kapanmazlarsa sonraki
    denetimde yeniden sorulur.
    - uuid <11.1.1 (GHSA-w5hq-g745-h8pq), `core › exceljs › uuid` 8.3.2: açık v3/v5/v6'nın
      `buf` argümanında; exceljs yalnız `uuidv4` kullanıyor.
    - glob <=14.0.5 (GHSA-c6wh-w8c3-cv3g), `core › exceljs › archiver › archiver-utils › glob`
      7.2.3: exceljs archiver'ın `glob`/`directory` çağrılarını kullanmıyor (0 çağrı).
    - semver <7.8.6 (GHSA-rfgr-cjwv-66j6, ReDoS), `web › next › sharp › semver` 7.8.5 ve
      vitest kapsam araçları: sharp yalnız kendi `package.json` aralıklarını ve
      `process.versions`'ı ayrıştırıyor, kullanıcı girdisi yok.
    - Geliştirme: esbuild <=0.24.2 (GHSA-67mh-4wv8-2f99), `db › drizzle-kit › @esbuild-kit`;
      yalnız geliştirme sunucusu açıkken, uygulama bunu çalıştırmıyor.
  - Kanıt: `pnpm audit --json` (2026-12-17, 368 bağımlılık; yalnız paket adı ve sürümü
    gönderildi). Ulaşılabilirlik yalnız kod incelemesi; çalışma zamanında ölçülmedi.
  - Doğrula: exceljs, next ve drizzle-kit güncellemesinden sonra `pnpm audit`; paket güncellemesi
    ayrı onay ister.
  - Kaynak: T299 S9 bağımlılık denetimi, 2026-12-17.

- [ ] **T306 (P3)** - web - **JavaScript kapalı tarayıcıda panel görünmüyor (açılış perdesi ve akış kabı)**
  - Neden: iki kabuk davranışı JS'siz tarayıcıda paneli kapatıyor. (1) Açılış perdesini (`.acilis-perde`)
    yalnız satır içi betik (`acilis-betik.ts`) `data-acilis` ile gizliyor; betik çalışmayınca perde
    ekranı kaplıyor. (2) `loading.tsx`'li sayfaların içeriği Next akışında `<div hidden id="S:…">`
    kabında geliyor; kabı görünür yapan betik çalışmayınca içerik gizli kalıyor. Formların sunucu
    eylemi yolu JS'siz de çalışıyor; sorun yalnız görünürlük.
  - Kanıt: S7 E2E, JS kapalı bağlamda `/kullanicilar` ekran görüntüsünde yalnız perde; HTML'de
    kullanıcı listesi `div hidden id="S:0"` içinde (2026-12-17). S7'den önce de böyleydi (perde v2
    kabuğunda, `loading.tsx` T69'dan beri). `s7-kullanici-yonetimi.spec.ts` JS kapalı testi iki
    engeli test aracıyla açıp gerçek SSR formunu sınıyor.
  - Bağlı: `UX-08` (Open: JS'siz çalışma hedef mi). BLOKE: `UX-08`.
  - Doğrula: JS kapalı bağlamda `/panel`, `/kullanicilar`, `/hareket` görünür ve form gönderilir.
  - Kaynak: S7 BUILD, 2026-12-17.

- [ ] **T301 (P3)** - tasarım - **320 px'te üst şeritteki sayfa başlığı kırpılıyor**
  - Neden: S2 (`PRD-34`) dar ekran üst şeridine Giriş / Çıkış düğmesini koydu; 320 px'te başlık
    "Ka…" gibi kırpılıyor (`truncate`). Kullanıcı hangi sayfada olduğunu alt çubuktan ya da
    içerikten anlıyor, ama başlık okunmuyor. 375 px'te sorun daha az.
  - Kanıt: `feature/tasarim-v2-temel` 2026-12-16, 320×640 `/kategoriler` ekran görüntüsü; kabuk
    taşmıyor (`scrollWidth` 320).
  - Sınır: S2 görünümü kullanıcıca onaylandı (2026-12-16); düzeltme görünümü değiştirir, ayrı
    onayla yapılır.
  - Doğrula: 320 px'te en uzun başlık ("Kullanıcılar", "Kategoriler") okunur ve kabuk taşmaz.
  - Kaynak: S2 manuel kabulü, 2026-12-16.

- [ ] **T291 (P3)** - web - **Rapor ekranı yetkili çalışanı açamadığı Sistem Sağlığı'na yönlendiriyor**
  - Neden: `/raporlar` sayfasının alt notu büyük raporların kuyruk durumu için "Sistem Sağlığı"
    bağlantısını veriyor. Yetkili çalışan artık rapor kuyruğa alabiliyor (`export:excel`), ama
    `/saglik` `user:manage` istiyor (`SEC-17` U6) ve onu `/panel`'e atıyor. Bağlantı ölü görünüyor.
    Kuyruk yolu zaten çalışmıyor (T216); veri sızıntısı yok, yalnız arayüz.
  - Kanıt: `apps/web/src/app/(panel)/raporlar/page.tsx` alt paragraf (`Link href="/saglik"`);
    `apps/web/src/app/(panel)/saglik/page.tsx:33`. Kod okumasıyla bulundu (T292 REVIEW, N3);
    tarayıcıda tıklanmadı.
  - Bağlı: T216, T292, `SEC-17`.
  - Doğrula: yetkili çalışanla `/raporlar`; not ya da bağlantı yalnız `user:manage` sahibine
    görünür veya metin yetkiye göre değişir; yönetici görünümü aynı.
  - Kaynak: T292 REVIEW (N3), 2026-12-14. Kullanıcı kararıyla bu işte geliştirilmedi.

**Manuel kabul bulguları (2026-12-11):** T274–T282 kullanıcının `stok_test_manual` ortamındaki
manuel kabul turunda bulduğu iyileştirmeler (MK-001…MK-011; MK-002 → T270, MK-006 → T257). Jira
kayıtlarını kullanıcı açtı; numaraları burada yok. Öncelikler ve yayın kapsamı kullanıcı kararı
bekliyor: aşağıdaki P3 geçici sınıftır (MK-010 için kullanıcı "düşük öncelik" dedi). MK-009'un
yaklaşımı onaylı; teknik plan ve BUILD onayı yok.

- [ ] **T274 (P3)** - web - **İşletme ve kullanıcı kimliği arayüzde görünmüyor (MK-001)**
  - Neden: panel kimin hangi işletmede oturum açtığını göstermiyor; üst şeritte yalnız rol etiketi
    (Yönetici/Çalışan) var. Birden çok işletme ya da hesapla çalışan kişi yanlış hesapta işlem
    yaptığını fark etmeyebilir.
  - Kanıt: manuel kabul (2026-12-11, kullanıcı). Ortam hazırlığında giriş denemesi de panel
    metninde işletme adını bulamadı (2026-12-09).
  - Doğrula: her panel sayfasında işletme adı ve kullanıcı adı/e-postası görünüyor.
  - Kaynak: MK-001, manuel kabul 2026-12-11.

- [ ] **T275 (P3)** - web - **Kullanıcılar ekranı sadeleştirilmeli (MK-003)**
  - Neden: kullanıcı ekranı karmaşık buldu. Hangi öğelerin sadeleşeceği belirlenmedi.
  - Bağlı: T270 (Kullanıcılar sayfasında tekrarlanan başlık).
  - Doğrula: kapsam kullanıcıyla netleşince tanımlanacak.
  - Kaynak: MK-003, manuel kabul 2026-12-11.

- [ ] **T276 (P3)** - web - **Panelde son hareketlerin tarihi görünmüyor (MK-004)**
  - Neden: paneldeki son hareketler listesinde hareketin ne zaman yapıldığı okunamıyor.
  - Bağlı: T215 (ürün sayfasında son fiyat değişiminin tarihi; benzer eksik, farklı ekran).
  - Doğrula: panelde her son hareket satırında tarih (ve gerekirse saat) var.
  - Kaynak: MK-004, manuel kabul 2026-12-11.

- [ ] **T277 (P3)** - web - **Kategorisiz ürünlerin kategori sayısına dahil edilmesi (MK-005)**
  - Neden: kategori sayısının kategorisiz ürünleri nasıl ele aldığı kullanıcıya yanıltıcı geldi.
    Doğru davranış değerlendirilecek; hata olduğu kanıtlanmadı.
  - Doğrula: karar sonrası sayım kuralı ve ekrandaki metin uyumlu.
  - Kaynak: MK-005, manuel kabul 2026-12-11.

- [ ] **T293 (P3)** - ci - **t223 E2E senaryosu seed verisini tüketiyor; aynı veritabanında ikinci koşu kırmızı**
  - Neden: `t223-depoya-atama.spec.ts` seed'deki DEM-0005 ürününün atanmamış stoğunu iki depoya
    atıyor. İkinci koşuda atanacak stok kalmıyor; "Depoya atama bekliyor" satırı gelmiyor ve test
    60 sn zaman aşımıyla düşüyor. Ürün hatası değil, test verisi bağımlılığı. Temiz seed'le geçiyor;
    CI her koşuda temiz veritabanı kurduğu için CI'da görünmez.
  - Kanıt: izole `stok_test_e2e_excel` (2026-12-15): 1. tam koşu geçti, 2. koşu zaman aşımı.
    `stok_test_e2e_excel_v3` (2026-12-16): 133/134, tek kırmızı t223
    (`t223-depoya-atama.spec.ts:64`, `miktar` yardımcı fonksiyonu).
  - Çözüm önerisi (uygulanmadı): test kendi atanmamış stoğunu sentetik ürünle üretsin (t224 deseni).
  - Doğrula: aynı veritabanında tam E2E'yi arka arkaya iki kez koş; t223 ikisinde de geçmeli.
  - Kaynak: Excel aktarımı bütünleşik doğrulaması, 2026-12-15.

- [ ] **T296 (P3)** - güvenlik - **Sütun eşleştirme kuralları sunucuda yeniden doğrulanmıyor**
  - Neden: eşleştirme denetimi (`reviewProductMapping`, `reviewInventoryMapping`) yalnız tarayıcı
    işçisinde çalışıyor (`parse.worker.ts`). Sunucu eşlenmiş `columns` listesini alıyor, başlık ile
    alan eşleşmesini yeniden denetlemiyor. Doğrudan istek gönderen biri "Ortalama Değer" gibi
    belirsiz bir sütunu fiyata ya da tanınmayan bir sütunu miktara onaysız eşleyebilir (`PRC-17`,
    `PRD-28`). Etki düşük: yalnız aktarım yetkisi olan kullanıcı (yönetici, yetkili çalışan),
    kendi işletmesinde; fiyat güncellemesi yine sunucudaki önizleme onayını istiyor (`PRC-16`) ve
    bu kişi fiyatı ürün formundan da değiştirebiliyor. Eski fiyat onay kutusu da yalnız istemcideydi;
    yeni açık değil, bilinçli kabul edilen sınır (Excel BUILD planı R3).
  - Çözüm önerisi (uygulanmadı): başlık satırını ve eşleştirmeyi sunucuya göndermek ve aynı core
    denetimini başlatma şemasında çalıştırmak.
  - Doğrula: belirsiz başlığı fiyata eşleyen doğrudan `startImportRun` çağrısı reddediliyor; koruma
    kaldırılınca test kırmızı (`dogrula`).
  - Bağlı: S21, `PRC-17`, `PRD-28`, T278.
  - Kaynak: Excel aktarımı REVIEW, 2026-12-16.

- [ ] **T281 (P3)** - web - **Alış ve satış fiyatı geçmişi ayrı gösterilmeli (MK-010)**
  - Neden: fiyat geçmişinde alış ve satış değişiklikleri aynı listede. Ayrı tablolar ya da süzgeç
    değerlendirilecek. Kullanıcı önceliği: düşük.
  - Bağlı: T255 (Fiyat Geçmişi sekmesi).
  - Doğrula: alış ve satış geçmişi ayrı okunabiliyor; fiyat gizliliği (INV-10) değişmiyor.
  - Kaynak: MK-010, manuel kabul 2026-12-11.

- [ ] **T282 (P3)** - web - **Depo terimleri: "Depoyu aç" → "Depo oluştur", "Depo açıldı" → "Depo oluşturuldu" (MK-011)**
  - Neden: "aç" fiili depoyu oluşturmak yerine görüntülemek gibi okunuyor.
  - Bağlı: T226 (Depolar sayfası), T237 (depo uyarı metinleri).
  - Doğrula: arayüz metinleri ve E2E seçicileri yeni terimlerle güncel.
  - Kaynak: MK-011, manuel kabul 2026-12-11.

- [ ] **T286 (P3)** - core - **Ürün görseli adresinin değişikliği geçmişe yazılmıyor; yalnız türü kaydediliyor**
  - Neden: ürün değişiklik geçmişi görsel için yalnız `ADDED` / `REMOVED` / `CHANGED` yazıyor; eski
    ve yeni adres saklanmıyor (`DAT-35` K4, bilinçli). Görsel yanlış ya da uygunsuz bir adresle
    değiştirilirse geçmişten neyin gösterildiği ve geri dönülecek adres bulunamaz. Yetkili çalışan
    görsel adresini değiştirebilirse risk büyür.
  - Kanıt: `packages/core/src/products.ts:274-279` ("adres geçmişe yazılmıyor (K4)").
  - Karar gerekiyor: K4 korunur mu, yoksa adres (ör. yalnız yöneticinin gördüğü alan) saklanır mı.
    Dış adres yöneticinin tarayıcısında yüklendiği için gösterim biçimi T136 ile birlikte düşünülür.
  - Doğrula: seçilen davranış `product-changes.test.ts`'te; görsel değişikliği geçmişte görünür.
  - Bağlı: `DAT-35`, T245, T136.
  - Kaynak: Yetkili çalışan + Barkod Oku PLAN incelemesi (P2-5), 2026-12-13.

- [ ] **T287 (P3)** - web - **Panel düzeninde profil sorgusu hatası loglanmadan yutuluyor**
  - Neden: `(panel)/layout.tsx` `currentProfile(...).catch(() => null)` ile hatayı yutuyor; sayfa
    düşmüyor (bilinçli), ama hata hiçbir yere yazılmıyor. Profil sorgusu bozulursa Menü panelinde ve
    masaüstü kartında ad ve işletme adı sessizce kaybolur, yalnız rol görünür; kimse fark etmez.
  - Kanıt: `apps/web/src/app/(panel)/layout.tsx:47`. Projede hazır yardımcı var:
    `apps/web/src/server/safe-log.ts:34` `logUnexpected` (T204, sorgu değerlerini yazmıyor).
  - Doğrula: profil sorgusu hata verince sayfa açılıyor ve sunucu çıktısında tek, değer içermeyen
    log satırı var.
  - Bağlı: T289, T204, T250.
  - Kaynak: T289 REVIEW (bulgu 1, güven 7/10), 2026-12-14.

- [ ] **T288 (P3)** - web - **Giriş/Çıkış ekranındaki "Bu barkodla yeni ürün ekleyin" bağlantısı barkodu aktarmıyor**
  - Neden: bağlantı `/urunler/yeni`'ye barkodsuz gidiyor; kullanıcı okuttuğu barkodu formda yeniden
    yazmak zorunda, yanlış yazım mükerrer ya da hatalı ürün üretebilir. Ürün formu `?barkod=`
    ön doldurmayı artık destekliyor (T289). Bağlantı ayrıca `actor.role === 'ADMIN'` ile
    gösteriliyor; Barkod Oku `actorCan(product:create) && actorCan(barcode:create)` kullanıyor.
    Yetkili çalışan gelince iki ekran ayrışır.
  - Kanıt: `apps/web/src/app/(panel)/hareket/page.tsx:349-352`.
  - Doğrula: bilinmeyen barkodla Giriş/Çıkış → bağlantı → formda barkod dolu (E2E); bağlantı izin
    kontrolüyle görünür.
  - Bağlı: T289, T285, T243.
  - Kaynak: T289 BUILD, 2026-12-13.

- [ ] **T283 (P3)** - auth - **Kilit denetimi ile parola sayacı artışı arasında eşzamanlı denemeler eşiği aşabiliyor (R1)**
  - Neden: giriş (`auth.ts`) ve veri temizleme (`tenant-reset.ts`) önce sayacı okuyor
    (`assertNotLocked`), sonra scrypt (~100 ms), sonra sayacı artırıyor (`recordFailure`). Aynı
    hesaba aynı anda gelen N istek okumayı birlikte geçer ve N parola tahmini yapar; 5 hatalık eşik
    paralel isteklerde aşılabilir. Temizlikte gösterilen kalan hak bu yüzden üst sınır: başka
    sekmedeki ya da girişteki eşzamanlı hata onu yanıt gelene kadar düşürmüş olabilir.
  - Kanıt: `rate-limit.ts` `assertNotLocked`/`recordFailure` ayrı çağrılar; sayaç artışı atomik
    (`auth_record_failure`, migration 0005, `INSERT … ON CONFLICT DO UPDATE`) ama okuma ile artış
    arasında kilit yok. Eşzamanlı istekle yeniden üretilmedi (tahmini bulgu, kod okumasından).
  - Bağlı: `SEC-16`, S9, S23, T257 (REVIEW bulgusu R1). Çözüm (tek atomik "denetle ve say"
    fonksiyonu ya da denemeyi önce sayıp başarıda geri alma) migration ister; kullanıcı kararı
    2026-12-12: bu turda uygulanmıyor.
  - Doğrula: aynı hesaba eşzamanlı 10 yanlış parola isteği; scrypt'e ulaşan istek sayısı eşiği
    geçmemeli; giriş ve temizlik için ayrı test.
  - Kaynak: T257 MK-006 REVIEW, 2026-12-12.

- [x] **T254 (P3)** - core - **Envanter aktarımında claim ile apply arasında kira kaybı ya da iptal: geç kalan işleyici yine yazıyor**
  - Kapandı (2026-11-28, T224 sadeleştirme Dilim 0, kırmızı çizgi kullanıcı onayıyla; `0de4558`,
    CI #154 yeşil: 1.562/1.562 test, E2E 57/57): `createMovement`'a sunucuya özel `guard` seçeneği, stok satırı kilitlendikten hemen
    sonra (kilit sırası `current_stock` → `import_runs`); envanterde ürün açılışı `insertProduct`
    `guard`'ıyla. `RunPriceGrant` kayıt türünü taşıyor. Ürünü açtıktan sonra kira kaybedilen satır
    `FAILED` "ürün eklendi, stok yazılmadı". Kanıt: `inventory-lease.test.ts` 10 test (gerçek PG).
    `dogrula`: hareket kontrolü kaldırılınca 7 kırmızı; kilitten önceye alınınca kilit sırası testi
    kırmızı (iptal 30 sn bekledi); ürün açılış kontrolü kaldırılınca 1 kırmızı; "ürün eklendi" dalı
    kaldırılınca 1 kırmızı. Tam `pnpm test` 1.561/1.562 (yalnız T207 zaman aşımı; 120 sn sınırla
    yeşil), lint, typecheck, drift ("No schema changes"), web build yeşil.
  - Neden: aktarım satırı claim transaction'ında alınıyor, `applyInventoryRow` ayrı transaction'da
    yazıyor. İşleyici satırı aldıktan sonra kira süresini (30 sn) aşacak kadar durursa ve bu arada
    iptal kaydı `CANCELLED` yaparsa ya da kira başka işleyiciye geçerse, geç kalan işleyici sayım
    düzeltmesini (`COUNT_ADJUST`, defter) yine yazıyor. Ürün aktarımında T224 Dilim 2 bunu ürün
    yazımında kira kontrolüyle (`leaseGuard`, `FOR SHARE`) kapattı; envanter tarafı kapsam dışı.
  - Kanıt: kod okuması, `packages/core/src/inventory-import.ts` `applyInventoryRow`,
    `import-runs.ts` `runChunk`. Envanterde test edilmedi. Olası hafifletici (doğrulanmadı):
    yazım beklenen depo miktarına bağlı (`DAT-24`, `STOCK_CHANGED`), aynı satırın iki kez
    yazılması bu yüzden zor olabilir; iptal edilmiş kayda yazımı engellemiyor.
  - Dikkat: düzeltme defterin tek yazma kapısına (`createMovement`, INV-1/2/3, `DAT-26`)
    dokunacaksa önce kullanıcı kararı gerekir.
  - Bağlı: T224, T171, `ARC-15`, `DAT-24`, `DAT-26`.
  - Doğrula: claim sonrası kayıt `CANCELLED` iken envanter satırı uygulanınca hareket yazılmıyor
    (gerçek PostgreSQL, deterministik kilit sırası; `price-import.test.ts`'teki yarış testleri gibi).
  - Kaynak: T224 Dilim 2 claim–apply yarışı PLAN'ı, 2026-11-27.

- [ ] **T253 (P3)** - core - **Terk edilmiş (RUNNING kalan) ürün aktarımı fiyat geçmişine bağlıysa ham satırları süresiz saklanıyor**
  - Neden: aktarımı kullanıcının sekmesi sürüyor (`ARC-15`); sekme kapanırsa kayıt `RUNNING`
    kalıyor, kayıt durumları arasında FAILED yok. T224 Dilim 2'den önce böyle bir kayıt 30 gün sonra
    başlığı ve satırlarıyla siliniyordu. Dilim 2'de fiyat geçmişine bağlı kayıt (fiyatlı yeni ürün
    açan ya da fiyat güncelleyen her aktarım) silinmiyor; ham satırları yalnız `DONE`/`CANCELLED`
    ise 30 gün sonra siliniyor. Terk edilmiş bağlı kaydın satırları, yani dosyadaki alış fiyatları
    (S21, INV-10), kiracının yöneticilerine süresiz açık kalıyor. Kiracılar arası sızıntı yok (FORCE RLS).
  - Kanıt: kod okuması, `packages/core/src/import-runs.ts` `pruneImportRuns` (satır temizliği
    `inArray(status, ['DONE', 'CANCELLED'])`). Test yok; gerçek ortamda böyle bir kayıt sayılmadı.
  - Bilerek yapılmayan: otomatik iptal ya da silme mekanizması T224 kapsamında geliştirilmedi
    (kullanıcı kararı 2026-11-27). Seçenekler: süresi dolmuş `RUNNING` kaydı temizlikte iptal
    sayıp satırlarını silmek; ya da terk edilmiş kaydı kullanıcıya gösterip kapatmasını istemek.
    Karar gerekiyor; işlenmiş satırların raporu ve kesinti doğrulaması (`UNCERTAIN`) korunmalı.
  - Bağlı: T224, T171, `ARC-15`, `DAT-25`, `DAT-29`, S21.
  - Doğrula: 31 günlük, fiyat geçmişine bağlı `RUNNING` kayıt için temizlikten sonra ham satır
    sayısı (beklenen davranış kararına göre), başlık ve geçmiş satırı yerinde (gerçek PostgreSQL).
  - Kaynak: T224 Dilim 2 durum tespiti, 2026-11-27.

- [ ] **T252 (P3)** - altyapı - **`seed.ts` beklenmeyen hatayı ham yazıyor**
  - Neden: `packages/db/src/seed.ts:620` `console.error(err)`. Yalnız geliştirme ve demo verisiyle
    elle çalıştırılan bir CLI; çıktı operatörün terminaline gidiyor, log toplayıcıya değil. Risk
    düşük; tutarlılık için kayıtlı.
  - Kanıt: `seed.ts:620` (T204 taraması, 2026-11-26).
  - Doğrula: seed hatasında çıktıda sorgu değeri yok.
  - Bağlı: T204.
  - Kaynak: T204 PLAN, 2026-11-26.

- [ ] **T246 (P3)** - db - **Demo seed çıktısındaki "Kritik seviyedeki ürün" sayısı uygulamanın kuralından farklı**
  - Neden: `packages/db/src/seed.ts:583` `cs.qty < p.min_stock` sayıyor; uygulama `PRD-25` ile
    0 < stok ≤ eşik sayıyor (eşiğe eşit ürün kritik, stoğu biten değil). Yalnız kurulum konsol
    çıktısı; ekran ve e-posta etkilenmiyor. `@stok/db` core'daki kuralı içe aktaramıyor (katman yönü).
  - Kanıt: kod okuması, T244 BUILD sırasında (2026-11-06).
  - Doğrula: seed çıktısındaki sayı, aynı veride paneldeki "Kritik seviyede" sayısına eşit olmalı.
  - Kaynak: T244 BUILD, 2026-11-06.

- [ ] **T245 (P3)** - core - **Ürün alanlarındaki değişikliklerin (kritik eşik dahil) kim/ne zaman kaydı yok**
  - Manuel kabul (2026-12-11, kullanıcı bildirimi ve ekran görüntüleri; `stok_test_manual`,
    `127.0.0.1:3100`): geçti. Ürün adı, kritik eşik, barkod ekleme ve Excel kaynaklı marka
    değişikliği geçmişe yazıldı. Çalışan değişiklik geçmişini görmüyor. Geliştirme, CI ve temel
    manuel kabul tamamlandı; görev açık, nihai kapanış yayın öncesi doğrulamada (kullanıcı kararı
    2026-12-12).
  - Neden: şemada ürün değişiklik geçmişi (audit) tablosu yok. T244 ile çalışan da kritik eşiği
    değiştirebiliyor; eşiği kimin ne zaman değiştirdiği izlenemiyor. Yönetici düzenlemeleri de
    bugün kaydedilmiyor. Eşik stok defterini değiştirmez, yalnız uyarıyı etkiler; bu yüzden P3.
  - Kanıt: `packages/db/src/schema.ts` içinde audit tablosu yok; `patchProduct` ve
    `setProductThreshold` yalnız `products` satırını güncelliyor.
  - Bağlı: T244 (K3: kayıt tutulmasın kararı), `PRD-25`.
  - Doğrula: değişiklik kaydı eklenirse çalışan eşik değişikliği kullanıcı ve zamanla görünmeli.
  - Kaynak: T244 PLAN v3, K3 kararı, 2026-11-06.
  - **Durum (2026-12-08): Dilim 1–3 uygulandı (`42519d0`, CI #199 yeşil); manuel kabul bekliyor, görev AÇIK.**
    Karar `DAT-35`, sekme `PRD-27` T245 eki, güvenlik S6. Kullanıcı kararları K1–K6 (PLAN onayı).
    - Kapsam: `product_changes` (migration 0022); stok kodu, ad, birim, kategori, marka, kritik
      eşik, konum, görsel ve arşiv durumu değişiklikleri; "Ürün oluşturuldu", barkod ekleme ve
      kaldırma olayları; kaynak (form, Mal Kabul, Envanteri Güncelle) ve aktarım kaydı bağlantısı.
      Ürün sayfasında "Değişiklikler" sekmesi (Geçmiş ile Fiyat Geçmişi arasında), yalnız
      `product:readHistory` (yönetici), son 50 işlem.
    - Kanıt (yerel): `product-changes.test.ts` 32/32, shared 113/113, db 327/327, web 222/222;
      tam `pnpm test` core 1.131/1.132 (tek kırmızı T207; ilk koşuda ayrıca T273). Tam E2E izole
      `stok_test_e2e_t245b`'de 100/100 (T245 4/4, T255 3/3). Lint proje dosyalarında 0 tanı
      (T206 sürüyor), typecheck, derleme, drift "No schema changes", `git diff --check` temiz.
      Denetim: üretim 2, genel 3 orta; yüksek/kritik 0 (T269; kilit dosyası değişmedi).
    - `dogrula` (9 mutasyon, hepsi kırmızı, dosyalar SHA-1 ile geri kondu): RLS politikası,
      UPDATE/DELETE yasağı, servis yetkisi, rol matrisi, sayfa + servis yetkisi (E2E), değişmeyen
      alan süzgeci, fiyat alanı CHECK'i, transaction bütünlüğü, `tenant_reset_data` kapsamı.
    - Migration 0022 iki dolu izole kopyada (`stok_test_mig_t245a`, `_t245b`; kaynak 0021
      seviyesi): veri özetleri, eski tabloların RLS, yetki, indeks, kısıt ve sütunları aynı; yeni
      tablo boş; korumalar yerinde. Yerel demo ve canlı veritabanına UYGULANMADI.
    - Performans (2.000 satır, Mal Kabul, tek koşu, aynı şema): yeni ürün 78,0 → 86,3 sn (+%10,6;
      4.000 geçmiş satırı), güncelleme 99,3 → 112,5 sn (+%13,3; 2.000 geçmiş satırı).
    - Sınırlar: geriye dönük geçmiş yok; geri alma ve Excel dökümü yok; kategori ve marka düz
      metin (kimlik yok); 50 işlemden eskisi ekranda görünmüyor; TEKNIK_SARTNAME kaydı
      açılmadı (K6: yeni şartname dosyası beklenecek). Görev dışı düzeltme: ürün sayfası
      başlığındaki uzun ad 375 px'te sayfayı taşırıyordu (`h1` satır kırıyor).
    - Commit ve CI (2026-12-08): `42519d0` `development`'a push edildi; `main`'in 30 commit
      önünde, 0 geride. CI #199 (çalışma `48157251662`) ilk denemede üç işte yeşil: birim
      1.794/1.794 (`shared` 113, `db` 327, `core` 1.132, `web` 222); `product-changes.test.ts`
      32/32; tam E2E 100/100 (4,6 dk), `t245-degisiklikler.spec.ts` 4/4, yeniden deneme yok.
      Regresyon: `reversal.test.ts` 49/49, `price-history.test.ts` 24/24, `tenant-reset.test.ts`
      15/15; E2E T127 7/7, T211 1/1, T224 5/5, T226 2/2, T229 7/7, T255 3/3, T258 5/5, T262 4/4,
      T263 5/5. Lint 330 dosya 0 hata (Linux ve Windows), typecheck, derleme temiz, drift "No
      schema changes"; migration 0022 CI demo kurulumunda uygulandı. Denetim: üretim 2, genel 3
      orta; yüksek/kritik 0. T207 CI'da geçti (7,6 sn).
    - Belge commit'i ve CI (2026-12-09): `97636af`; `main`'in 31 commit önünde, 0 geride. CI #200
      (çalışma `48159712014`) ilk denemede üç işte yeşil: birim 1.794/1.794, tam E2E 100/100,
      T245 core 32/32 ve E2E 4/4, lint 330 dosya 0 hata, drift temiz; denetim üretim 2, genel 3
      orta, yüksek/kritik 0.
    - Yerel demo migration 0022 (2026-12-09): `stok` 22 → 23/23, `pnpm migrate` hatasız. Yedek
      `C:\stok-yedek\stok-20261208-210837Z.dump` (1.217.930 bayt, SHA-256
      `5a8b9de4c7b81d451a6cc588dd1a234a8a39195919f13d9fc5525ce4d49b28e4`); izole
      `stok_test_restore_demo_m0022`'ye geri yükleme `pg_restore` çıkış 0, tablo özetleri aynı (tek
      fark iki CHECK'in parantez yazımı). Migration öncesi ve sonrası bütün mevcut veri tabloları,
      stok miktarları, fiyat geçmişi ve eski tabloların RLS, yetki, indeks ve kısıt özetleri aynı;
      defter ile projeksiyon uyuşmazlığı 0. `product_changes` boş, geriye dönük kayıt yok. İzole:
      `product-changes.test.ts` 32/32, `tenant-reset.test.ts` 15/15, koruma senaryoları 8/8
      (`stok_test_mig_t245b`). Salt okunur duman turu 22/22; tur sonrası özetler aynı.
    - Sapma (2026-12-09): koruma betiği `t245-after.sql` bir kez yanlışlıkla demo veritabanında
      çalıştı (talimat: yalnız izole). Betik tek işlemde satır dener ve işlemi geri sarar. Kanıt:
      `product_changes` 0 satır; `pg_stat_user_tables` eklenen 2, canlı 0, ölü 2; betikten sonra
      alınan veri özetleri migration öncesiyle aynı. Kalıcı veri değişikliği yok. Kural (kullanıcı
      kararı): yazma ya da koruma sınaması yalnız doğrulanmış izole `stok_test_*` veritabanında;
      hedef doğrulanamazsa ya da demo/canlı ise çalıştırılmaz.
    - Kalan: manuel kabul; canlı veritabanına migration 0022 (uygulanmadı).

- [ ] **T273 (P3)** - ci - **`cron.test.ts` "bütün tenant listesi" testleri tam koşuda 13–26 sn sürüyor; 30 sn sınırına bir kez takıldı**
  - Neden: dört test paylaşılan test veritabanındaki BÜTÜN kiracıları dolaşıyor. Süre, o anda
    başka test dosyalarının açtığı kiracılara ve yüke bağlı; tek başına 0,4–0,9 sn. Sınıra yakın
    süre, yerelde ya da CI'da ilgisiz bir değişiklikte kırmızı üretebilir.
  - Kanıt: 2026-12-08, T245 BUILD. Tam `pnpm test`: "deneme hakkı bitince tur BAŞARISIZ dönüyor"
    30.021 ms'de zaman aşımı; hemen sonraki tam çekirdek koşusunda aynı test 26.486 ms'de geçti
    (öteki üç test 14,8–16,2 sn). T245 kodundan DEĞİL: aynı 13 dosyalık alt kümede HEAD
    çekirdeğiyle (`products.ts` ve `import.ts` HEAD) 13,4–26,2 sn, çalışma ağacıyla 0,7–1,4 sn;
    yeni test dosyası çıkarılınca da 14,2–25,5 sn. T127 koşusunda (2026-12-08 18:44) 0,35–0,94 sn.
    Kök neden doğrulanmadı (tahmini: turun, ağır dosyaların kiracılarıyla aynı ana denk gelmesi).
  - Gözlem (2026-12-08, CI #199, `42519d0`): `cron.test.ts` 20/20 geçti; dosya toplamı 30.003 ms
    (aynı koşuda `reversal.test.ts` 49 test 2.958 ms). CI günlüğü test başına süre vermiyor;
    hiçbir test 30 sn sınırını aşmadı. Yavaşlık CI'da da var; önceki CI koşularıyla süre
    karşılaştırması yapılmadı. T273 açık.
  - Gözlem (2026-12-09, CI #200, `97636af`): `cron.test.ts` 20/20 geçti; dosya toplamı 24.192 ms.
    Yavaşlık sürüyor. T273 açık.
  - Gözlem (2026-12-09, CI #201, `51c3140`): `cron.test.ts` 20/20 geçti; dosya toplamı 21.777 ms.
    Yavaşlık sürüyor. T273 açık.
  - Gözlem (2026-12-12, T257 MK-006, R2): `tenant-reset.test.ts` her testte kendi kiracısını
    açıyor (`freshTenant`, çoğu `fill` ile dolu); MK-006 ile 15 → 23, manuel kabul ekiyle 26 test.
    Bu ek kiracılar "bütün tenant listesi" turlarının dolaştığı kiracı sayısını artırıyor ve süreyi
    etkileyebilir. MK-006'nın ilk tam koşusunda bu testte zaman aşımı görüldü, ikinci koşuda geçti;
    2026-12-12 23:36 tam çekirdek koşusunda `cron.test.ts` geçti (süre ölçülmedi). Neden
    doğrulanmadı; ek kiracılar yalnız olası bir etken.
  - Gözlem (2026-12-12, CI #204, çalışma `49038552866`, `b79dab2`): `cron.test.ts` 20/20 geçti;
    dosya toplamı 32.982 ms, şimdiye kadarki en yüksek CI değeri (önceki 30.003 / 24.192 /
    21.777 ms). Günlük test başına süre vermiyor; tek bir testin 30 sn sınırını aşıp aşmadığı
    görünmüyor (koşu yeşil). Aynı commit `tenant-reset.test.ts`'i 26 teste çıkardı; artışın nedeni
    doğrulanmadı, R2 yalnız olası bir etken. T273 açık.
  - Gözlem (2026-12-14, T289 kapıları, yerel): tam core koşusunda "deneme hakkı bitince" 30 sn
    zaman aşımı; `cron.test.ts` tek başına 20/20 geçti. T289 cron koduna dokunmuyor. T273 açık.
  - Bağlı: T207 (aynı sınıf: yerel 30 sn sınırı), T240.
  - Doğrula: yavaş koşuda kiracı başına süre ölçülür; test yalnız kendi kiracılarını dolaşacak
    biçimde daraltılabiliyorsa tam koşuda süre 2 sn altında kalmalı.
  - Kaynak: T245 BUILD genel kapıları, 2026-12-08.

- [ ] **T240 (P3)** - ci - **`db-reset.test.ts` dry-run senaryoları yük altında bir kez kırmızı yandı; nedeni bilinmiyor**
  - Neden: yerel kapıda iki "dry-run reddeder ve kesinti yapmaz" senaryosu (large object; demo
    dışı kiracı) kırmızı yandı. Tekrarlanırsa ve nedeni test değil koruma ise, `db:reset`'in
    reddetmesi gereken bir durumu yük altında kaçırması anlamına gelir (veri kaybı yolu); bu
    yüzden "kararsız test" diye geçilmiyor (T109 dersi).
  - Kanıt: 2026-11-06 ~00:35, tam `pnpm test` koşusu, izole tam E2E'nin hemen ardından (yük
    altında). Tek başına `db-reset.test.ts` 33/33, `@stok/db` paketi yeniden 327/327 yeşil. Hata
    mesajı yakalanmadı; neden doğrulanmadı (tahmini: Docker izole projesinin süre/kaynak sınırı).
    Senaryo `packages/db/src/db-reset.test.ts:298`.
  - Bağlı: T207 (yük altında core invariant zaman aşımı), T122 (aynı koşudaki cron kırmızısı,
    saat dilimi; bununla ilgisiz).
  - Doğrula: tekrar görülürse tam hata çıktısını sakla; zaman aşımı mı, beklenmeyen kabul mü
    ayır. Beklenmeyen kabul ise P0'a yükselt.
  - Kaynak: T221/T234/T236/T237 BUILD kapıları, 2026-11-06.

- [ ] **T226 (P3)** - core - **Depo arşivleme ve yeniden adlandırma yok; depoyu kimin açtığı izlenmiyor**
  - Manuel kabul (2026-12-11, kullanıcı bildirimi ve ekran görüntüleri; `stok_test_manual`,
    `127.0.0.1:3100`, Demir Hırdavat): geçti. Arayüzde depo oluşturma, yeniden adlandırma,
    arşivleme, yeniden etkinleştirme, aynı ad koruması, stoklu depo ve son etkin depo arşivleme
    korumaları doğrulandı. Çalışan Depolar sayfasına doğrudan adresle giremedi. Terim düzeltmesi
    T282 (MK-011). Geliştirme, CI ve temel manuel kabul tamamlandı; görev açık, nihai kapanış
    yayın öncesi doğrulamada (kullanıcı kararı 2026-12-12).
  - Neden: dosyadaki yanlış bir `Ambar` değeri kalıcı bir depo açar; Dilim 1–3'te depo silme,
    arşivleme ve yeniden adlandırma yok (`DAT-21`). Depo satırında açan kullanıcı tutulmuyor.
  - Bağlı: T218, T219. Kapsamlı depo yönetimi şimdilik ürün kapsamı dışında (`PRD-17`); açılmadan
    önce kapsam kararı gerekir.
  - Kaynak: CEO Review (WARNING), 2026-10-27.
  - Kararlar (kullanıcı, 2026-12-08): `PRD-29`. Bağımsız "Depolar" sayfası; açma, yeniden
    adlandırma, arşivleme, etkinleştirme; yalnız yönetici; silme yok; ad arşivliler dahil tekil;
    stoklu depo ve son aktif depo arşivlenemez. Denetim kaydı ayrı iş: T267.
  - BUILD (2026-12-08): migration 0020 (`depots.archived_at`, boş = aktif; eklemeli, mevcut
    satırlara dokunmaz). Yeni bağımlılık yok. Yeni yetki `depot:manage` ve hata kodları
    `DEPOT_ARCHIVED`, `DEPOT_NAME_INVALID`, `DEPOT_NAME_TAKEN`, `DEPOT_HAS_STOCK`,
    `DEPOT_LAST_ACTIVE`. Kural core'da yeni `packages/core/src/depot-management.ts`; hareket
    reddi tek yazma kapısında (`movements.ts`, `resolveDepot`). Aktif depo filtresi: `listDepots`
    (`stock.ts`), `implicitRowDepot` (`depot-keys.ts`); dosya aktarımında arşivli depo adı stok
    adımını atlatıyor (`import.ts`, `inventory-import.ts`). Ekran:
    `apps/web/src/app/(panel)/depolar/` ve menü maddesi; ürün sayfasındaki dağılımda "(arşivli)" etiketi.
  - Eşzamanlılık: hareket depo satırını `FOR KEY SHARE` okur; arşiv önce aktif depoları kimlik
    sırasıyla `FOR NO KEY UPDATE`, sonra hedefi `FOR UPDATE` kilitler, stoğu kilitten sonra sayar
    (READ COMMITTED). `KEY SHARE` ile `NO KEY UPDATE` çakışmadığı için iki depo kilitleyen
    transferle kilitlenme (deadlock) yolu yok; arşiv hedef kilidinden sonra başka kilit istemiyor.
    Depo açma tekil indekse dayanıyor (`ON CONFLICT DO NOTHING`). Etkinleştirme ya da açma ile
    yarışan depo vermeyen hareket: karar anındaki aktif depo sayısına göre ya tek depoya yazılır
    ya `DEPOT_REQUIRED` alır; arşivli depoya yazılmaz. Karar ile yazım arasına giren depo açma ya
    da etkinleştirme hareketi karar anındaki duruma göre yazdırır (deposuz işletmede atanmamış,
    tek depoluda o depo); depolar + atanmamış = toplam (`DAT-21`) korunur. Beş kilit sıralı test
    (son doğrulama, 2026-12-08); kod düzeltmesi gerekmedi. Deposuz işletmede ilk depoyla yarışan
    hareketin atanmamış yazılması T226 öncesinde de vardı (dosya aktarımının açtığı depo,
    `DAT-24` notu); ürün "Depoya atama bekliyor" uyarısı alır, veri bozulmaz.
  - Migration kanıtı (2026-12-08): 0019 seviyesindeki verili `stok_test_e2e_t229c`'nin kopyası
    `stok_test_mig_t226`'da 0020 uygulandı (396 ürün, 21 depo, 5.999 hareket). Öncesi ve sonrası
    özetleri aynı: ürün, depo (yeni sütun hariç), hareket, `current_stock`, depo bazlı miktarlar,
    RLS politikaları ve bayrakları, indeksler, kısıtlar, `stok_app` yetkileri; defter ile
    projeksiyon farkı 0. 21 deponun hepsi aktif (`archived_at` boş). Değişen tek değer migration
    kayıt sayısı (20 → 21).
  - Doğrulama (yerel, 2026-12-08): `depot-management.test.ts` 21/21 (yeni; son doğrulamada beş
    yarış testiyle 26/26, bütün paket yeniden koşulmadı); shared 110/110, db
    327/327, core 1.041/1.042 (tek kırmızı T207 zaman aşımı), web 222/222; izlenen klasörlerde
    lint 319 dosya 0 hata (`pnpm lint` yalnız `~/` yüzünden kırmızı, T206); typecheck ve derleme
    temiz, drift "No schema changes"; migration taze `stok_test_e2e_t226b`'de 21 kayıt olarak
    uygulandı; tam E2E aynı veritabanında 89/89 (`t226-depo-yonetimi.spec.ts` 2/2). Tarayıcıda
    masaüstü ve 375 px görünümleri kontrol edildi. İlk tam birim koşusunda core'da 4 ek kırmızı
    görüldü (`cron.test.ts` 2, `import.test.ts` 2; test süreleri saatlerle ölçüldü, bilgisayar
    koşu sırasında uykuya geçti); iki dosya ve ardından bütün core paketi yeniden koşuldu, yeşil.
  - `dogrula` (her biri kaldırıldı, kırmızı görüldü, geri kondu, sha1 aynı): kapıdaki arşiv reddi
    (4 test); kapıdaki `KEY SHARE` kilidi (2); arşivin hedef kilidi (1); stok kontrolü (3); son
    aktif depo kontrolü (2); arşivleri sıraya sokan kilit (1); `depot:manage` kontrolü (1);
    `listDepots` aktif filtresi (2); envanter aktarımındaki arşiv dalı (1); sayfadaki yönetici
    yönlendirmesi (E2E çalışan testi); depo vermeyen hareketin tek depoyu kilitli yoldan çözmesi
    (2 yarış testi).
  - Bulunan ürün hatası (düzeltildi): hata ayrıntısı adres çubuğunda metin olarak taşındığı için
    `DEPOT_NAME_TAKEN` arşivli depo mesajını hiç göstermiyordu (`=== true` karşılaştırması);
    `errors.ts` metni de kabul ediyor, core testi eklendi.
  - Plandan sapmalar: dosyadaki arşivli depo için ayrı bir satır türü açılmadı, mevcut "depo
    belirlenemedi" atlama yolu kendi mesajıyla kullanıldı (sayım o grupta görünür). Yeniden
    adlandırma yalnız aktif listeden. "Depoya atama bekliyor" koşulu ve stok listesi rozeti
    değişmedi (en az bir aktif depo her zaman kaldığı için eşdeğer). İlk depo açılırken ekranda
    uyarı var (mevcut stok atanmamış sayılır).
  - Kalan: denetim kaydı yok (T267). Eski atama ve transfer açıklamaları eski depo adını metin
    olarak taşır (defter değişmez). Depo özeti sorgusu büyük defterde ölçülmedi (depo sütununda
    indeks yok). `stok_app` rolünün `depots` DELETE yetkisi duruyor (S22). Geri dönüş sınırı:
    0020'den önceki imaj arşivi tanımaz (`PRD-29`). TEKNIK_SARTNAME toplu manuel kabulden sonra
    güncellenecek (kullanıcı kararı).
  - CI (2026-12-08): `development`'ta `e76add1`. CI #192 (çalışma `48029663722`) KIRMIZI, sebep
    T226 değil: "Üretim bağımlılık denetimi" adımı aynı gün yayımlanan `unzipper` açığını
    bildirdi (T268). T226 kapıları günlükte yeşil: shared 110/110, db 327/327, core 1.047/1.047
    (T207 CI'da geçti; `depot-management.test.ts` 26/26), web 222/222; lint 319 dosya 0 hata
    (Linux ve Windows), typecheck, derleme ve drift temiz; tam E2E 89/89
    (`t226-depo-yonetimi.spec.ts` 2/2, T229 7/7, T255 3/3, T262 5/5, `t263-mukerrer-kayit.spec.ts`
    5/5); migration 0020 CI veritabanına uygulandı.
  - CI #193 (çalışma `48042625331`, `20c502e`; T268 düzeltmesi) KIRMIZI: güvenlik kapısı geçti,
    birim testleri 1.706/1.706, ancak tam E2E 88/89. Kırılan `t226-depo-yonetimi.spec.ts:66`,
    sebep ürün değil test: başlık seçicisi (`getByRole('heading', { name: 'Depolar', level: 1 })`)
    üst şeritteki ve içerikteki iki `h1`'e uydu (strict mode violation). Seçici, içerik gelmeden
    bakınca tek öğe görüp geçiyordu; önceki dört koşu (yerel üç, CI #192) bu yüzden yeşildi.
  - E2E düzeltmesi (`331ee34`, yalnız test dosyası): (1) başlık `#icerik` alanında aranıyor ve
    içeriğin yüklendiği "Aktif depolar" bölümüyle doğrulanıyor; (2) test kendi ikinci aktif
    deposunu açıyor, çünkü yeni ürün formu depo seçim kutusunu yalnız birden çok aktif depoda
    gösteriyor ve dosya tek başına taze veritabanında koşunca kutu basılmıyordu (tam koşuda önceki
    testlerin depoları bunu gizliyordu). Yerel kanıt: içerik yüklendikten sonra eski seçici iki
    öğeye uydu, yenisi tek öğeye (7 koşu); dosya taze `stok_test_e2e_t226d`'de tek başına 2/2,
    altı tekrarda 12/12. Çift `h1` ayrı iş: T270.
  - CI #195 (çalışma `48047750915`, `331ee34`) YEŞİL, üç iş: shared 110/110, db 327/327, core
    1.047/1.047 (`depot-management.test.ts` 26/26), web 222/222; lint 320 dosya 0 hata (Linux ve
    Windows), typecheck, derleme ve drift temiz; üretim ve genel bağımlılık denetimi yüksek/kritik
    0; tam E2E 89/89 (`t226-depo-yonetimi.spec.ts` 2/2, T229 7/7, T255 3/3, T262 5/5,
    `t263-mukerrer-kayit.spec.ts` 5/5). T226 E2E testi CI'da tek koşuda geçti; tekrarlı kanıt yerelde.
  - Durum (2026-12-08): geliştirme `development`'ta (`e76add1`, test düzeltmesi `331ee34`), CI
    #195 yeşil. `main`'de ve canlıda yok. Yerel demo veritabanı 20/20 migration'da; 0020
    uygulanmadı (canlıya da uygulanmadı). Manuel kabul bekliyor, T226 açık.
- [ ] **T229 (P3)** - import - **Envanter dosyasında manuel sütun eşleştirme**
  - Manuel kabul (2026-12-11, kullanıcı bildirimi ve ekran görüntüleri; `stok_test_manual`,
    `127.0.0.1:3100`): geçti. Standart dışı Excel başlıklarının elle eşleştirilmesi, miktar ve
    fiyat onayları, Mal Kabul ve Envanteri Güncelle doğrulandı. Mal Kabul: stok 29 → 44, fiyatlar
    210/370 TL. Envanteri Güncelle: stok 44 → 30, marka "Gıpta Test", fiyatlar korundu, −14 sayım
    düzeltmesi oluştu. İyileştirme bulguları T278 (MK-007), T279 (MK-008), T280 (MK-009).
    Geliştirme, CI ve temel manuel kabul tamamlandı; görev açık, nihai kapanış yayın öncesi
    doğrulamada (kullanıcı kararı 2026-12-12).
  - Neden: ilk sürüm gerçek dosyanın başlıklarını otomatik tanıyor (S4); farklı başlıklı dosya
    kritik sütun eksik diye reddedilir.
  - Kapsam eki (2026-11-28, `PRD-26` Dilim 3 PLAN karar 3): Mal Kabul'de okunmayan "Miktar" /
    "Adet" sütununu bilerek Gelen Miktar seçme kutusu da burada. Çekirdek hazır
    (`receiptQtyHeader`, ayrıştırıcıda); ortak "Dosyadan aktar" ekranında kutu yok.
  - Bağlı: T218, `PRD-26`. Cuma'dan sonra (S4).
  - Kaynak: depo bazlı envanter PLAN'ı, 2026-10-27.
  - Kararlar (kullanıcı, 2026-12-07): `PRD-28`. Kapsam iki tür (Mal Kabul ve Envanteri Güncelle);
    eşleştirme her aktarımda gösterilir; eşleştirme saklanmaz (manuel kabulden sonra yeniden
    değerlendirilecek).
  - BUILD (2026-12-07): migration, yeni bağımlılık ve sunucu sözleşmesi değişikliği yok. Kural
    core'da yeni `packages/core/src/column-mapping.ts` (sütun dökümü, eşleştirme denetimi, açık
    eşleştirmeyle ayrıştırma); `product-file.ts` ve `inventory-file.ts` otomatik yolu da aynı
    işlevden geçiriyor (`parseProductMatrix`, `parseInventoryMatrix`, `inspect…`, `review…`).
    `parseProductFile`'ın `receiptQtyHeader` seçeneği ve dört başlık listesi kalktı; hata kodu
    `IMPORT_RECEIPT_COLUMN_INVALID` yerine `IMPORT_MAPPING_INVALID`. İşçi (`parse.worker.ts`)
    hücre matrisini aklında tutuyor ve dört istek yanıtlıyor (incele, başlık satırı, denetle,
    ayrıştır). Ekran: yeni `urunler/aktar/column-mapping.tsx`; `wizard.tsx`'te `mapping` aşaması,
    "Eşleştirmeyi değiştir" (kayıt `CANCELLED` dönmeden ekran dönmüyor) ve önizlemedeki üç işlemi
    sıraya sokan kilit. Seçme düğmesinin adı "Dosyayı oku" oldu.
  - Güvenlik düzeltmesi (2026-12-07): "Eşleştirmeyi değiştir" artık iptal eylemini çağırmıyor.
    İptal, başlamış aktarıma da iptal isteği yazıyor; önizleme başka sekmede ya da yanıtı
    kaybolan bir onayla başlamışsa aktarım yarıda kesilirdi. Yeni `discardImportPreview` ve
    `discardInventoryPreview` (`import-runs.ts`): tek koşullu `UPDATE … WHERE status =
    'PREVIEWED'`, onayın satır kilidiyle yarışta yalnız biri kazanıyor. Diğer durumlarda
    `IMPORT_PREVIEW_NOT_DISCARDABLE` (409), kayıt değişmiyor. Normal iptal (`cancelRun`) aynı.
  - Doğrulama (yerel, 2026-12-07): `column-mapping.test.ts` 22/22 (yeni); shared 110/110, db
    327/327, core 1.018/1.019 (tek kırmızı T207 zaman aşımı), web 222/222; izlenen klasörlerde
    lint 314 dosya 0 hata (`pnpm lint` yalnız `~/` yüzünden kırmızı, T206); typecheck ve derleme
    temiz, drift "No schema changes"; tam E2E izole `stok_test_e2e_t229c`'de 87/87
    (`t229-sutun-eslestirme.spec.ts` 7/7). 16 mevcut E2E dosyası yeni adıma uyarlandı (ortak
    yardımcı `e2e/aktarim-adimlari.ts`). Tarayıcıda masaüstü ve 375 px görünümleri kontrol edildi.
  - `dogrula` (her biri kaldırıldı, kırmızı görüldü, geri kondu): çift eşleme engeli; zorunlu
    alan engeli; ayrıştırıcıdaki onay denetimi (miktar ve belirsiz fiyat testleri kırmızı);
    toplam tutar yasağı; açılış stoğu yasağı; ekranda "Devam" kilidi; başlık satırı değişince
    seçim ve onayların silinmesi; iptal doğrulanmadan eşleştirmeye dönmeme; bırakmadaki
    `PREVIEWED` koşulu (5 core testi kırmızı: `import-runs.test.ts` 4, `inventory-lease.test.ts`
    1); ekranın bırakma yerine iptal eylemini çağırması (yeni E2E testi kırmızı).
  - Test notu: ilk tam E2E koşusunda (`stok_test_e2e_t229a`, 85/86) yeni envanter testi kırmızıydı;
    sebep testteki varsayımdı (Ambar sütunsuz dosyada stoğun artması işletmenin depo sayısına
    bağlı). Beklenti düzeltildi. İptal edilmiş önizlemenin başlatılamaması sunucuda zaten sınanıyor
    (`import-runs.test.ts`, `IMPORT_RUN_STATE`).
  - Kalan: Envanteri Güncelle'de elle eşlenen miktar sütununun adı kayıt notuna yazılmıyor (Mal
    Kabul'de yazılıyor; sunucu şeması değişmedi). "Eşleştirmeyi değiştir" başlamış kayıtta
    reddedilince ekran önizlemede kalır; aktarım oradan yeniden onaylanarak sürdürülebilir.
    Başlık satırı ilk 20 satırla sınırlı. Hem çift eşleme hem toplam tutar
    engeli olan sütunda önce çift eşleme uyarısı görünür. Büyük dosyada süre ölçülmedi (T235).
    TEKNIK_SARTNAME F-02 ve F-15 toplu manuel kabulden sonra güncellenecek (kullanıcı kararı).
  - CI (2026-12-07): `development`'ta `85fd8d0`. CI #190 yeşil (çalışma `47910982145`; üç iş):
    shared 110/110, db 327/327, core 1.019/1.019 (T207 CI'da geçti), web 222/222; lint 314 dosya
    0 hata (Linux ve Windows), typecheck, derleme ve drift temiz; tam E2E 87/87
    (`t229-sutun-eslestirme.spec.ts` 7/7, T255 3/3, T262 5/5, `t263-mukerrer-kayit.spec.ts` 5/5).
    Koşu, içeriği aynı boş commit `7c1b170` üzerinde: `85fd8d0`'ın kendi koşusu CI #189 GitHub
    Actions kesintisinde (2026-12-07, 19:12 UTC) kuyrukta kaldı; iptal ve yeniden başlatma
    reddedildi, sonuç üretmedi.
  - Durum (2026-12-07): geliştirme `development`'ta, CI yeşil. `main`'de ve canlıda yok. Manuel
    kabul bekliyor, T229 açık.
- [ ] **T272 (P3)** - web - **Pencere kabuğu dört bileşende ayrı ayrı yazılı (odak tuzağı, Escape, kayıt kilidi)**
  - Neden: arka plan katmanı, Tab döngüsü, belge düzeyinde Escape ve "kayıt sürerken kapanma"
    kuralı her pencerede kopya. Bir kopyada düzeltilen hata (örnek: Escape'in odak gövdedeyken
    çalışmaması, T262) diğerlerinde kalabilir.
  - Kanıt: `stok/stock-quick.tsx`, `hareketler/reverse-movement.tsx` (T127) ve `PriceConfirmDialog`
    kullanan `urunler/aktar/wizard.tsx`, `stok/envanter/inventory-wizard.tsx`, `ayarlar/reset-data.tsx`.
  - Doğrula: ortak kabuğa geçişten sonra T262, T263, T127 ve T257 E2E testleri yeşil.
  - Kaynak: T127 BUILD (2026-12-08); kapsam dışı olduğu için refactor yapılmadı.

- [ ] **T270 (P3)** - web - **Panel sayfalarında iki `h1` var: üst şerit başlığı ve sayfanın kendi başlığı**
  - Manuel kabul bulgusu MK-002 (2026-12-11, kullanıcı; Jira kaydını kullanıcı açtı): tekrarlanan
    sayfa başlıkları kaldırılmalı. Aynı sorun; ayrı görev açılmadı. Kapsam ve öncelik kullanıcı
    kararı bekliyor.
  - Neden: üst şerit her panel sayfasında bir `h1` basıyor (`PageHeading`: menü etiketi, yoksa
    yedek metin ya da "Stok Takip"). Dokuz sayfa içerikte ikinci bir `h1` basıyor. Sayfa başına
    iki `h1`, ekran okuyucuda başlık hiyerarşisini belirsizleştirir (hangisi sayfanın başlığı).
    Depolar ve Kullanıcılar'da iki başlık aynı metni taşıyor; görsel olarak da tekrar.
  - Kanıt: `apps/web/src/components/panel-nav.tsx` (`PageHeading`); içerik `h1`'leri
    `(panel)/depolar`, `kullanicilar`, `hareket`, `saglik`, `tedarikciler`, `tedarikciler/[id]`,
    `urunler/aktar`, `urunler/yeni`, `urunler/[id]` `page.tsx`. CI #193'te `t226-depo-yonetimi`
    testi bu yüzden iki öğeye uyan seçiciyle kırıldı (test düzeltildi, sayfa değişmedi).
    Erişilebilirlik aracıyla ölçülmedi; kod incelemesi.
  - Bağlı: T226 (Depolar sayfası aynı kalıbı izledi; Kullanıcılar T226'dan önce de böyleydi).
    Karar gerekir: içerik başlıkları `h2` mi olur, üst şerit başlığı mı `h1` olmaktan çıkar, aynı
    metinli içerik başlığı kalkar mı.
  - Doğrula: her panel sayfasında tek `h1`; başlık seviyeleri atlamıyor; başlığa rolle bakan E2E
    seçicileri (`getByRole('heading', …)`) güncel.
  - Kaynak: CI #193 incelemesi ve T226 E2E düzeltmesi, 2026-12-08.
- [ ] **T269 (P3)** - güvenlik - **`glob` orta seviye bulgusu (GHSA-c6wh-w8c3-cv3g) incelenmedi; `exceljs` akışlı okuyucusu `unzipper` 0.12.5 ile sınanmadı**
  - Neden: `pnpm audit --prod` orta seviye `glob` bulgusu veriyor (≤ 14.0.5; `ignore` deseninin
    atlanması). Kurulu sürüm `glob@7.2.3`, yol `packages/core > exceljs > archiver >
    archiver-utils > glob`. Bulgu bloklamıyor (`SEC-15` yalnız high/critical'i durdurur) ama
    uygulanabilirliği değerlendirilmedi; `SEC-15`'teki gerekçeli kabul listesinde değil.
  - İkinci konu: `exceljs`'in akışlı okuyucusu (`stream.xlsx.WorkbookReader`), `exceljs`'in kendi
    yazdığı dosyada hata verdi (`workbook.xml` sayfadan sonra geliyor). `unzipper.Parse` 0.12.5
    girişleri doğru okudu; hatanın `unzipper` 0.10.14 ile de oluştuğu DOĞRULANMADI. Uygulama bu
    yolu kullanmıyor (`xlsx.load`).
  - Kanıt: `pnpm audit --prod` çıktısı 2026-12-08; T268 betik denemesi.
  - Bağlı: T268, `SEC-15`, T249.
  - Doğrula: `glob` için `archiver`'ın `ignore` ve `root`/`cwd` kullanımı incelenir; kabul
    edilirse gerekçesi `SEC-15`'e yazılır, edilmezse yükseltme yolu planlanır. Uygulama akışlı
    okuyucuyu kullanmaya başlarsa önce 0.12.5 ile okuma testi yazılır.
  - Kaynak: T268 BUILD ve COMMIT doğrulaması, 2026-12-08.
- [ ] **T267 (P3)** - core - **Depo denetim kaydı yok: depoyu kimin açtığı, yeniden adlandırdığı ve arşivlediği izlenmiyor**
  - Neden: `depots` satırında yalnız `created_at` ve `archived_at` var; kullanıcı kimliği yok.
    Yanlış arşivlenen ya da yeniden adlandırılan depoda "kim, ne zaman" sorusu cevapsız kalır.
    Yeniden adlandırmada eski ad hiçbir yerde tutulmuyor (yalnız atama ve transfer
    açıklamalarına yazılmış metinlerde kalıyor). Dosya aktarımının açtığı depo aktarım kaydına
    bağlı değil.
  - Kanıt: `packages/db/src/schema.ts` (`depots`), `packages/core/src/depot-management.ts`.
  - Bağlı: T226, `PRD-29`; S22'nin açığı. Kapsam kararı gerekir: satırda `created_by` /
    `archived_by` mi, ayrı bir olay tablosu mu (yeniden adlandırma geçmişi için ikincisi gerekir).
  - Doğrula: depo açma, yeniden adlandırma, arşivleme ve etkinleştirmeden sonra işlemi yapan
    kullanıcı ve zaman kaydı okunabiliyor; başka kiracının kaydı görünmüyor.
  - Kaynak: T226 PLAN ve BUILD kararı (kullanıcı, 2026-12-08: ayrı geliştirme).
- [ ] **T209 (P3)** - web - **Başarısız kayıttan sonra hata, yeni önizlemede de görünüyor (tedarikçi sihirbazı)**
  - Neden: `tedarikciler/[id]/refresh-wizard.tsx` hata metnini `sizeError ?? saved.error ??
    state.error` ile seçiyor ve kayıt eyleminin durumu yeni önizlemede sıfırlanmıyor. Kayıt bir
    kez hata verirse (oturum düşmesi, eşzamanlı değişiklik), kullanıcı yeni dosyayı başarıyla
    önizlese de eski kayıt hatası önizlemenin üstünde kalıyor; dosyanın hâlâ hatalı olduğunu
    sanabilir. Veri etkisi yok.
  - Kanıt: kod okuması (T200 1b REVIEW, D1); tarayıcıda yeniden üretilmedi.
  - Öneri: kayıt durumunu önizlemeye bağlamak (ör. kayıt formu, önizlemenin kimliğiyle
    anahtarlanmış bir alt bileşende).
  - Doğrula: e2e: kaydı hatayla bitir → yeni dosyayı önizle → eski hata görünmüyor.
  - Kaynak: T200 Dilim 1b REVIEW, 2026-10-20.
- [ ] **T210 (P3)** - web - **T200 1b ekranlarında ertelenen küçük kullanılabilirlik ve test boşlukları**
  - Neden ve kanıt (REVIEW: kod okuması ve tarayıcı turu, 2026-10-20):
    - Kalem tablosunun sayfalayıcısında çapa yok: sayfa değişince ekran en üste dönüyor, tablo
      ise sayfanın en altında.
    - "Bağlantıyı kaldır" sonrası bildirim "Kalem yok sayıldı" diyor. Davranış doğru (kalem
      IGNORED olur, otomatik eşleşmeye dönmez); metin düğmenin adıyla örtüşmüyor.
    - Ürün sayfasındaki "beyan edilirse … karşılaştırılır" cümlesi `PRD-16` gereği "sonraki
      Verileri Getir'den sonra" demeli; boş durum metni elle bağlanan kalemleri anmıyor.
    - Mobil tedarikçi listesinde "Eşleşme bekleyen" sütunu yatay kaydırmanın arkasında.
    - Test boşlukları: ayar düzenleme (K1) ile "Yok say" / "Bağlantıyı kaldır" e2e'de sürülmüyor
      (core testleri var); eylemdeki "dosya okunmadan önce" yetki kapısı core kapısından ayrı
      kanıtlanmadı; çalışanın masaüstü ürün sayfası yerleşimi görsel olarak denenmedi. UAT'de elle
      denendi (2026-10-21/22): "Yok say" (S6.2), çalışanın ürün sayfasında tedarikçi bölümünün
      olmaması (S10.1); e2e boşluğu duruyor.
  - UAT ekleri (kullanıcı, 2026-10-21):
    - UX-4: önizlemedeki "Eşleşme bekleyen: 2" kaydedilirse oluşacak durumu, alttaki "Eşleşme
      bekleyenler (0)" kayıtlı durumu gösteriyor; iki yer aynı sözcüğü kullanıyor, farkı yazmıyor
      (`refresh-wizard.tsx:200`, `[id]/page.tsx:297`).
    - UX-5: sıfır fiyatlı satırın hatası "Fiyat: Fiyat sıfırdan büyük olmalı"; alan etiketi zod
      mesajının önüne ekleniyor (`supplier-feed.ts:564-566`), mesaj zaten "Fiyat" ile başlıyor
      (`schemas.ts:374`). Davranış doğru, yalnız metin.
  - Doğrula: her madde için tarayıcı turu ya da e2e.
  - Kaynak: T200 Dilim 1b REVIEW, 2026-10-20; UAT ekleri T200 UAT, 2026-10-21.
- [ ] **T212 (P3)** - web - **Tedarikçi listesinde arama ve süzgeç yok (UX-1)**
  - Neden: tedarikçi sayısı arttıkça aranan firma zor bulunuyor (demo kiracısında 61 tedarikçi);
    liste yalnız ada göre sıralı, sayfalamasız ve aramasız.
  - Kanıt: T200 UAT S1 ve S4.8, kullanıcı geri bildirimi (2026-10-20/21). `tedarikciler/page.tsx`
    (arama alanı yok); sıralama `suppliers.ts:124` (`name_norm`); tedarikçi başına eşleşme bekleyen
    sayısı zaten hesaplanıyor (`suppliers.ts:110`, `unmatchedCount`).
  - Yapılacak: önce adla arama (Türkçe normalizasyon, `name_norm`), ardından "eşleşme bekleyeni
    olanlar" süzgeci.
  - Bağlı: F-12, T200.
  - Doğrula: ad parçasıyla arama doğru tedarikçiyi getirir; süzgeç yalnız eşleşme bekleyeni
    olanları gösterir; başka kiracının tedarikçisi görünmez.
  - Kaynak: T200 UAT, 2026-10-21.
- [ ] **T213 (P3)** - web - **Ürün toplu aktarma ile tedarikçi fiyat listesi yükleme yeterince ayrışmıyor (UX-3)**
  - Neden: kullanıcı tedarikçi CSV'sini önce `Stok → Toplu aktarma`'ya yükledi. Ekranın hatası
    ("Dosyada "Stok Kodu" ve "Ürün Adı" sütunları olmalı. Bulunanlar: Tedarikçi Kodu, …") doğru ama
    kullanıcıyı Tedarikçiler → Verileri Getir'e yönlendirmiyor. Veri etkisi yok: çözümleme reddetti.
  - Kanıt: T200 UAT S2, 2026-10-21; sunucu günlüğünde yalnız `analyzeAction`, kayıt eylemi yok.
  - Öneri: iki ekranın başlık ve açıklamasında amaç ayrımı; tedarikçi başlıkları (ör. "Tedarikçi
    Kodu") tanınınca tedarikçi ekranına yönlendiren ipucu. Seçim PLAN'da.
  - Bağlı: F-02, F-12.
  - Doğrula: tarayıcıda tedarikçi dosyası ürün aktarmaya yüklenince yönlendirme görünür.
  - Kaynak: T200 UAT, 2026-10-21.
- [ ] **T214 (P3)** - web - **Eşleşme bekleyen tedarikçi kalemleri görsel olarak ayrışmıyor; aynı durum için iki terim (UX-6)**
  - Neden: eşleşmemiş kalem bugün gri düz metin; durum etiketi "Eşleşmedi", süzgeç ve başlıklar
    "Eşleşme bekleyen" diyor. Yapılacak iş gözden kaçabilir.
  - Kanıt: `packages/shared/src/suppliers.ts:55` (`UNMATCHED`: "Eşleşmedi"); `[id]/page.tsx`
    kalem satırı (`text-ink-2`, vurgu yok). Kullanıcı isteği, T200 UAT S4.8, 2026-10-21.
  - Öneri: eşleşme bekleyen satıra hafif sarı arka plan (`bg-warn-soft`) ve metinli, simgeli
    `Badge tone="warn"` etiketi (ör. "Eşleşme bekliyor"); renk tek başına gösterge olmaz (WCAG 1.4.1);
    tek terim. Belirteçler hazır (`--warn-soft` / `--warn-soft-ink`, 6,69:1; koyu tema tanımlı).
  - Bağlı: F-12, T210.
  - Doğrula: satırdaki ikincil metnin `warn-soft` üstünde kontrastı (WCAG 1.4.3) açık ve koyu
    temada; tarayıcı turu.
  - Kaynak: T200 UAT, 2026-10-21.
- [ ] **T215 (P3)** - web - **Ürün sayfasında son fiyat değişiminin tarihi görünmüyor (UX-7)**
  - Neden: "▲ %7,7 arttı" rozeti son değişimi gösteriyor ama tarihini göstermiyor. Yanındaki
    "Son alındı" verinin alınma zamanı ve değişmeyen bir yenilemede ileri gidiyor (UAT S8.3); rozet
    o tarihte değişmiş gibi okunabilir.
  - Kanıt: `listProductOffers` `lastChange.createdAt` döndürüyor; `supplier-offers.tsx:114-119`
    yalnız tür, yön ve yüzde iletiyor. Tedarikçi sayfasındaki "Son fiyat değişimleri" tarih
    gösteriyor ama tedarikçi başına son 50 satırla sınırlı (`[id]/page.tsx:142`).
  - Korunacak: "En düşük fiyat" ve artış/azalış göstergelerinin zaman sınırı yok (kullanıcı onayı
    2026-10-22, F-12); bu iş yalnız tarihi ekler.
  - Bağlı: F-12, T200.
  - Doğrula: tarayıcıda değişmeyen bir yenilemeden sonra rozetin yanındaki tarih değişimin tarihi kalır.
  - Kaynak: T200 UAT, 2026-10-22.
- [ ] **T208 (P3)** - web - **Tam 4 MB'lık dosya istemci denetimini geçip Next'in gövde sınırına çarpıyor**
  - Neden: `next.config.ts` `bodySizeLimit`'i dosya sınırıyla aynı (`MAX_UPLOAD_BYTES`, 4 MiB) ve
    Next bu sınırı BÜTÜN isteğe uyguluyor. Çok parçalı form ek yükü (~0,9 KB) yüzünden 4 MiB'a
    1 KB'tan yakın bir dosya istemcideki `size > maxUploadBytes` denetimini geçiyor, Next ise isteği
    eyleme ulaşmadan reddediyor. Kullanıcı "Dosya çok büyük" yerine panelin genel hata ekranını
    görüyor ("Bu ekran yüklenemedi … yalnızca okuma yapıyor"); sunucudaki Türkçe boyut mesajına
    hiç ulaşılmıyor. Veri kaybı ya da sızıntı yok; pencere ~1 KB.
  - Kanıt: 2026-10-20 tarayıcı ölçümü, tedarikçi sihirbazı: 4.192.256 B dosya → istek 4.193.191 B,
    önizleme geldi; 4.194.304 B → istek 4.195.242 B, sunucu logu `Body exceeded 4194304 limit`,
    yanıt 500, hata sınırı göründü; 4.194.305 B → istemci denetimi durdurdu, istek gitmedi.
    Ürün içe aktarma (`urunler/aktar`) T171'den sonra dosyayı yüklemiyor (tarayıcıda okuyor,
    satırları ~1,5 MB'lık parçalarla gönderiyor); bu görev artık yalnız tedarikçi sihirbazını etkiliyor.
  - Öneri: `bodySizeLimit = MAX_UPLOAD_BYTES + zarf payı` (ör. 64 KB; Vercel'in 4,5 MB sınırının
    altında kalır). Böylece 4 MB'a kadar her dosya eyleme ulaşır, üstünü Türkçe kontrol karşılar.
  - Bağlı: T118 (sınırın tek kaynağı, arşiv), T200.
  - Doğrula: iki sayfada tam 4 MiB ve 4 MiB + 1 B dosyayla tarayıcı testi; genel hata ekranı
    görülmemeli.
  - Kaynak: T200 Dilim 1b ölçümü, 2026-10-20.
- [ ] **T206 (P3)** - altyapı - **Repo kökünde izlenmeyen `~/` klasörü yerel `pnpm lint`'i düşürüyor**
  - Neden: kökte `~/.claude/skills/gstack` kopyası duruyor (git'te izlenmiyor, `.gitignore`'da yok).
    Biome onu da tarıyor: yerelde `pnpm lint` 1.072 dosyaya bakıp 97 hatayla düşüyor; CI temiz
    checkout'ta etkilenmiyor. Yerel kapı kırmızı göründüğü için gerçek bir lint hatası gözden kaçabilir.
  - Kanıt: 2026-10-19 `pnpm lint` → 1.072 dosya, hataların hepsi `~\.claude\skills\gstack\…`;
    proje klasörleriyle `biome lint apps packages scripts db design .github` → 215 dosya, 0 tanı.
    Klasör 2026-08-27 tarihli; muhtemelen bir araç `~`'yi yerel yol olarak açtı (doğrulanmadı).
  - Yapılacak: klasörün sahibine sorup kaldırmak ya da `.gitignore`/Biome `files.ignore` ile dışlamak.
    Silme kullanıcı onayı ister.
  - Doğrula: `pnpm lint` yerelde 215 civarı dosyayla temiz.
  - Yeniden görüldü (2026-12-14, T289 kapıları): `pnpm lint` yalnız `~/` yüzünden kırmızı;
    `pnpm exec biome lint apps packages scripts` 340 dosya 0 hata. Klasöre dokunulmadı. Commit
    açık yollarla yapılmalı; `git add -A` klasörü ekler.
  - Kaynak: T200 Dilim 1a kapıları, 2026-10-19.
- [ ] **T145 (P3)** - güvenlik - scrypt N=2¹⁴ → 2¹⁷ (girişte yeniden özetleme ile). `packages/db/src/password.ts:31`
- [ ] **T146 (P3)** - migration - Additive kuralını (`DAT-13`) zorlayan otomatik kontrol yok; 0009 `RENAME COLUMN` ihlal etmiş.
- [ ] **T147 (P3)** - gizlilik - Hareket formunun hata yolunda girilen fiyatlar URL'de taşınıyor (tarayıcı geçmişi, erişim logları).
- [ ] **T148 (P3)** - test - `test:e2e:ci`'daki `--grep-invert @kararsiz` ölü filtre; artık hiçbir test etiketli değil.
- [ ] **T149 (P3)** - deploy - `apps/web/package.json`'da `engines` yok; Root Directory `apps/web` olunca Vercel'in Node sürümü sabit değil.
- [ ] **T150 (P3)** - test - E2E testleri demo veritabanını kalıcı değiştiriyor (2026-10-08 koşusu: +4 ürün, +4 hareket, +2 kullanıcı) ve seed verisine bağımlı. T171'in `t171-toplu-aktarim.spec.ts`'i koşu başına ~40 + iptal testinde birkaç yüz ürün ekliyor (iptal anına bağlı). T171 doğrulamasında E2E ayrı bir `stok_test_*` veritabanına ve 3100 portuna yönlendirilerek koşuldu (`DATABASE_URL`/`MIGRATION_DATABASE_URL` ortamdan, `PORT`/`SMOKE_PORT`); çözüm için olası yol.
- [ ] **T151 (P3)** - test - `pnpm test` `stok_test_*` veritabanlarını silmeden bırakıyor (zararsız).
  - Genişletildi (2026-12-14, T289): izole E2E ve kabul veritabanları da birikiyor. Bu işte
    kalanlar: `stok_test_e2e_barkod`, `stok_test_e2e_barkodb`, `stok_test_e2e_barkodc`,
    `stok_test_e2e_menu`, `stok_test_e2e_menub`; ayrıca kabul ortamı `stok_test_t257` (3101 sunucusu
    hâlâ bağlı) ve daha önceki görevlerin `stok_test_e2e_*` / `stok_test_mig_*` veritabanları. Disk
    kullanır, `db:reset` ön kontrolünü reddettirir (S12) ve hangisinin hâlâ kanıt ya da kabul
    ortamı olduğu belirsizleşir.
  - Yapılacak: kontrollü bakım: hangi veritabanının tutulacağını (kanıt, kabul ortamı) listele,
    silinecekleri kullanıcıya göster, her silme ayrı kullanıcı onayıyla. Demo `stok` ve canlı
    veritabanı kapsam dışı. Silme yalnız adı `stok_test_` ile başlayan ve hiçbir sunucunun bağlı
    olmadığı veritabanında.
  - Doğrula: bakım öncesi ve sonrası `pg_database` listesi; demo veritabanının özeti değişmedi.
- [ ] **T152 (P3)** - repo - `.claude/gstack-main/bin/gstack-global-discover.ts` lisanssız artık üçüncü taraf dosyası; 32 MB'lık vendor kopyası git geçmişinde.
- [ ] **T153 (P3)** - db - FK'lar kiracı-bileşik değil (RI kontrolü RLS'i atlıyor); bugün uygulama kontrolleriyle kapalı, savunma derinliği yok.
  - Ölçüm (2026-11-27, T224 REVIEW): basit FK'li `product_price_changes`'a, kendi kiracısının
    bağlamında başka kiracının ürün ve kullanıcı kimliğiyle doğrudan INSERT kabul edildi
    (`INSERT 0 1`, geri alınan transaction). Bu tablo 0017'de birleşik FK'ye geçti; hedef indeksler
    `products_tenant_id_uq` ve `users_tenant_id_uq` artık var.
  - Kalan, öncelikli: `stock_movements` (`product_id`, `user_id`, `barcode_id`, `location_id`,
    `depot_id` basit FK; migration 0001 ve 0014). Defter append-only (INV-1): yanlış bağlanan satır
    düzeltilemez. Bugünkü güvence tek yazma kapısı (`DAT-26`) ve depo kontrolü (`DAT-23`).
    `stock_movements` için ayrıca denenmedi; öteki tablolar incelenmedi.
  - Yapılacak: hedef tablolarda `(tenant_id, id)` tekil indeksleri ve birleşik FK; canlı veride
    önce tutarsız satır taraması (varsa migration düşer). T224 kapsamında düzeltilmedi
    (kullanıcı kararı 2026-11-27).
  - Doğrula: başka kiracının ürün, kullanıcı, barkod ve depo kimliğiyle hareket INSERT'i `23503`;
    `dogrula`.
- [ ] **T154 (P3)** - bakım - Satır içi action'lı çok büyük sayfa dosyaları (ör. `hareket/page.tsx` 549 satır). Yalnız ilgili işe dokunulurken ele alınır.
- [ ] **T78 (P3)** - performans - Aylık stok değeri özet tablosu. BLOKE: `DAT-15`.
- [ ] **T166 (P3)** - operasyon - Kalan `openssl` önerileri: `CRON_SECRET` uyarısı (`apps/web/src/server/config.ts:173`, `.env.example:72`) ve runbook'taki `stok_app` parolası (`docs/uretim-runbook.md:47`). openssl Windows'ta varsayılan olarak yok; `AUTH_SECRET` için node komutuna geçildi (T133), bunlar WS-A kapsamı dışında kaldı.
- [ ] **T169 (P3)** - ci - Telefon kamerası ve çözücü yolu otomatik testte yok. `e2e/telefon-tarama.spec.ts` telefonu API istemcisiyle taklit ediyor; Playwright'ın headless shell'inde `getUserMedia` yok (`NotSupportedError`), geliştirme makinesinde Playwright'ın tam Chromium'u açılmıyor (`spawn UNKNOWN`). Yerelde kurulu Edge + sahte kamera aygıtı + sentetik EAN-13 Y4M ile uçtan uca geçti (2026-10-09, repoda değil). Seçenek: CI'da (Linux) tam Chromium + `--use-file-for-fake-video-capture` ile tek senaryo. Tetikleyici: çözücü ya da Next/Turbopack yükseltmesi.
- [ ] **T170 (P3)** - ürün - Ürünün birimi sonradan değiştirilince (KG → ADET) eski koli çarpanları ve kesirli hareketler denetlenmiyor; birim kuralı (T130, `DAT-17`) yalnız yeni yazımlarda. Kritik seviye (`minStock`) da birim hassasiyetine bağlı değil (adetli üründe 0,5 kabul). Kaynak: WS-B, 2026-10-10.
- [ ] **T172 (P3)** - import - İçe aktarma devrinde fiyatın ekonomik tarihi ("Açılış Fiyat Tarihi", `PRC-05`) ve "Tahmini" sütunu yok; devir bugünün alış fiyatıyla yazılıyor. (Satır notlarının indirilebilir raporda olmaması T171 ile çözüldü: aktarım raporu devri atlanan ve yazılamayan satırları da içeriyor.) Plan polish'i; tetikleyici: eski stoğu geçmiş fiyatla değerlemek isteyen müşteri. Kaynak: WS-B, 2026-10-10.
- [ ] **T189 (P3)** - test - **`db:reset`'in iki kurtarma yolu kalıcı testte yok**
  - Neden: `docker stop` hatası ve asıl kapsayıcı silindikten sonra `docker volume rm` hatası
    `db-reset.test.ts`'te üretilemiyor (CLI `docker`'ı kabuksuz çağırıyor, araya girecek bir
    kanca yok). Bu yolların kodu değişirse gerileme fark edilmez.
  - Kanıt: 2026-10-14'te geçici mutasyonla (çağrıya geçersiz bayrak) dört senaryo gerçek
    Docker'da, ayrı `stok_test_reset_*` projelerinde doğrulandı: durdurma hiç gerçekleşmeden
    hata → kapsayıcı kesintisiz çalışıyor; durdurup hata → aynı kapsayıcı yeniden açıldı;
    volume silinemedi → aynı volume'le kapsayıcı yeniden kuruldu, başlangıçta çalışıyorsa
    çalışır, duruyorsa başlatılmamış; her durumda volume `CreatedAt` ve veri işareti aynı.
  - Doğrula: üretim koduna test kancası eklemeden hata enjeksiyonu (ör. yerel soket/pipe
    üzerinden Docker API vekili) bulunursa bu dört senaryo `db-reset.test.ts`'e taşınır.
  - Kaynak: WS-1.2b commit öncesi inceleme, 2026-10-14.
  - Ek (WS-1.3a, 2026-10-16): Docker katmanı `docker.ts`'e taşındı; `db-reset-target.test.ts`
    dört reti sabitledi (compose araması, kapsayıcı yok, CLI yok, volume projeye ait değil).
    Hâlâ testsiz: "birden çok kapsayıcı" ve "compose servisi değil" (`compose ps` süzgeci
    yüzünden kancasız üretilemiyor), "veri dizini volume değil" (ayrı bind kurulumu ister).
- [ ] **T191 (P3)** - test - Geçici compose projesi kuran üç test dosyası (`db-reset.test.ts`, `db-reset-target.test.ts`, `backup.test.ts`) fikstürü kopya olarak taşıyor: compose JSON'u ve "gözden çıkarılabilir proje" ön koşulu ayrışabilir. `db-reset.test.ts`, WS-1.3a refactor'ünün davranış kanıtı olduğu için bilerek değiştirilmedi. WS-1.4 (tatbikat) dördüncü kullanıcı olunca ortak test modülüne alınır. Kaynak: WS-1.3a, 2026-10-16.
- [ ] **T193 (P3)** - güvenlik - Yedek dizini kuralı yalnız OneDrive'ı (ortam değişkenleri) tanıyor; Dropbox, Google Drive ve benzeri senkron klasörleri algılanmıyor. `STOK_BACKUP_DIR` böyle bir klasörü gösterirse döküm (parola özetleri, kişisel veri, alış fiyatları) buluta gider. Doğrulanmadı (bu makinede başka istemci yok). `SECURITY_MODEL` S20. Kaynak: WS-1.3a, 2026-10-16.
- [ ] **T194 (P3)** - db - `pg_dump` çıktısı akışla alındığı için arşivde veri ofseti yok: `pg_restore -j` (paralel geri yükleme) kullanılamıyor, sıralı geri yükleme çalışır. 12 MB'ta önemsiz; veritabanı büyürse geri yükleme süresi uzar. Seçenek: kapsayıcıda dosyaya döküm + `docker cp` (WS-1.3a planı Soru 4, alternatif a). Doğrula: WS-1.4'te sıralı geri yükleme süresi ölçülür. Kaynak: WS-1.3a, 2026-10-16.
- [ ] **T197 (P3)** - test - **Doğrulamanın CLI'da son adı engellediği entegrasyon testiyle kanıtlı değil**
  - Neden: `backup.test.ts`'in 2. testi `verifyDump`'ı doğrudan çağırıyor, 7. testi `pg_dump`
    aşamasında düşüyor. `backup()` içindeki `verifyDump` çağrısı kaldırılsa ya da sonucu yok
    sayılsa bütün testler yeşil kalır. Bugün sıra doğru; ileride bir düzenleme doğrulanmamış
    dökümü son adla ve `.sha256`'yla kaydedebilir, saklama da sağlam eskileri silebilir.
  - Kanıt: kod okuması, koşulmadı. `packages/db/src/backup.ts:384` (`verifyDump`, `renameNew`'den
    önce); `backup.test.ts` test 2 ve 7. WS-1.3a `dogrula` D1 yalnız `verifyDump`'ın içini sınadı.
  - Doğrula: kancasız entegrasyon testi. Geçici projede `current_stock`'un adını değiştir, CLI'ı
    koş: çıkış 1, içindekiler reti, son adlı döküm ve `.partial` yok, `failed` log satırı var; adı
    geri al. `dogrula`: `verifyDump` çağrısı kaldırılınca bu test kırmızı yanmalı.
  - Bağlı: `OPS-10`, `SECURITY_MODEL` S20.
  - Kaynak: WS-1.3a bağımsız REVIEW (Y2), 2026-10-16.
- [ ] **T198 (P3)** - güvenlik - **Yedek kaynağının `DATABASE_URL` kontrolü sunucunun kimliğini değil port numarasını karşılaştırıyor**
  - Neden: `assertAppDatabase` uygulama adresinin yerel olduğuna, portunun compose `db`'nin
    yayımladığı portla aynı olduğuna ve veritabanı adının `stok` olduğuna bakıyor. `localhost` ya
    da `::1` adresi, aynı port numarasında başka bir loopback adresinde dinleyen ikinci bir
    PostgreSQL'e gidebilir. Uygulama oraya bağlıyken komut Docker'daki veritabanını
    "uygulamanınki" diye yedekler.
  - Kanıt: doğrulanmadı (çıkarım). `packages/db/src/backup.ts:214-216`. Bu makinede tetikleyici
    yok: S19 ölçümünde tek dinleyici `127.0.0.1:5433`; `.env.example` `127.0.0.1` kullanıyor.
  - Doğrula: pilottan önce `DATABASE_URL`'in `127.0.0.1` olduğunu denetle. Daha güçlü kontrol
    gerekirse uygulamanın bağlantısından ve kapsayıcıdan aynı sunucu kimliği okunup karşılaştırılır.
    Sınama: aynı portta `::1`'de ikinci bir PostgreSQL dinlerken komut reddetmeli.
  - Bağlı: `OPS-10`, `SECURITY_MODEL` S19, S20.
  - Kaynak: WS-1.3a bağımsız REVIEW (Y3), 2026-10-16.
- [ ] **T199 (P3)** - operasyon - **`db:backup --status`, log'un son satırı okunamazsa "Son koşu" satırını hiç basmıyor**
  - Neden: `lastLogEntry` bozuk son satırda `null` dönüyor; yorumu "durum 'bilinmiyor' der"
    diyor. Ama `statusReport` "Son koşu" satırını yalnız `lastRun` varsa basıyor. Bozuk bir son
    satır başarısız bir koşuyu gizler. Çıkış kodu bu satıra bakmıyor.
  - Kanıt: `packages/db/src/backup-policy.ts:322` (yorum) ve `:400` (`if (s.lastRun)`).
  - Doğrula: saf durum testi. Log boş değil ama son satırı bozuksa "Son koşu : bilinmiyor (log
    okunamadı)" görünür; log yoksa satır yine yok.
  - Bağlı: `OPS-10`, WS-1.3b (gözetimsiz koşuda son koşunun görünürlüğü).
  - Kaynak: WS-1.3a bağımsız REVIEW (Y4), 2026-10-16.

- [ ] **T265 (P3)** - test - **T223 E2E testi aynı veritabanında ikinci kez koşulamıyor**
  - Neden: `t223-depoya-atama.spec.ts` "kısmi, sonra tam atama" testi seed ürünü `DEM-0005`'in
    depoya atanmamış stoğu olduğunu varsayıyor ve testin sonunda bu stoğun tamamını depolara
    atıyor. Aynı veritabanında ikinci tam koşuda "Depoya atama bekliyor" satırı yok; test 60 s
    zaman aşımıyla düşüyor. Tam E2E'yi aynı izole veritabanında yeniden koşan kişi ürün hatası
    sanabilir.
  - Kanıt: 2026-12-06, izole `stok_test_e2e_t263`'te ikinci tam koşu: 76 geçti, 1 kırmızı
    (`t223-depoya-atama.spec.ts:100`, `miktar(bekleyen)`). Veritabanında 2026-12-05 koşusunun
    `Atama A/B 9178526` depoları var; `DEM-0005`'in 38 adedi bu depolara atanmış. Aynı kod temiz
    seed'li `stok_test_e2e_t211`'de tam koşuldu (sonuç TODOS T211'de). T211'le ilgisi yok.
  - Bağlı: T150 (E2E'nin seed verisine bağımlılığı), T223.
  - Doğrula: aynı izole veritabanında tam E2E'yi iki kez arka arkaya koş; ikincide de yeşil.
  - Kaynak: T211 BUILD, 2026-12-06.

## Product / Future

- [ ] **T312 (P3)** - web - **Geçmiş ekranında stok hareketleri ve fiyat değişiklikleri birlikte (yetkiye uygun)**
  - Neden: yönetici bir ürünün fiyatını değiştirince bunu Geçmiş'te (`/hareketler`) arıyor ama
    göremiyor; değişiklik yalnız ürünün Fiyat Geçmişi sekmesinde. "Bu üründe ne oldu?" sorusu iki
    ekrana bölünüyor. Bugünkü davranış kullanıcıca onaylandı (2026-12-17); bu bir hata değil,
    gelecek geliştirme.
  - Kanıt: Geçmiş yalnız `stock_movements` okuyor (`listMovements`, `packages/core/src/movements.ts:2695`);
    fiyat değişiklikleri `product_price_changes`'te (`recordPriceChanges`, `products.ts:107`;
    `listProductPriceChanges`, `products.ts:823`; `DAT-29`). Örnek: "Beyaz Ataç" alış fiyatı
    191,46 → 211,00 (2026-12-17 14:13) Fiyat Geçmişi'nde var, Geçmiş'te yok (`stok_test_v2_temel`, salt okunur).
  - Sınırlar (tasarlanırken korunacak): fiyat satırları yalnız `price:read` sahibine (INV-10;
    çalışan ne satırı ne "fiyat değişti" bilgisini görür); çalışanın yalnız kendi hareketleri kuralı
    (`movementUserScope`) aynen; defter ve fiyat geçmişi ayrı tablolar olarak kalır (INV-1/2,
    `DAT-29`), yalnız okuma birleşir; Geçmiş'in Excel dışa aktarımı ekranla aynı kapsamı izler.
    Fiyat dışı ürün değişikliklerinin (`product_changes`, `DAT-35`) de girip girmeyeceği ayrıca
    karar.
  - Bağlı: T255 (Fiyat Geçmişi ekranı), T245 (Değişiklikler), `PRC-12`, `DAT-29`, `DAT-35`.
  - Doğrula: yönetici aynı listede hareket ve fiyat satırını tarih sırasıyla görür; çalışan aynı
    adreste fiyat satırı görmez (HTML ve RSC yükünde de yok); sayfalama ve süzgeçler bozulmaz.
  - Kaynak: kullanıcı kararı, S9 sonrası salt okunur inceleme, 2026-12-17. İlk yayın kapsamında değil.

- [ ] **T313 (P3)** - core - **Eksi stokların envanter değeri hesabına etkisinin değerlendirilmesi**
  - Neden: panel ve kategori "Stoktaki değer"i fiyatı bilinen her ürün için `stok × alış fiyatı`
    topluyor; stok eksiye düşmüşse (eksi stoğa izinli çıkış) bu ürün toplamı DÜŞÜRÜYOR. Eksi stok
    çoğu zaman kaydı gecikmiş bir giriştir; değerden düşmek mi, 0 saymak mı, ayrıca göstermek mi
    doğru, karar verilmedi. Bugünkü hesap kullanıcıca onaylandı (2026-12-17).
  - Kanıt: `VALUE_SQL` (`packages/core/src/stock.ts:510`) `SUM(COALESCE(cs.qty, 0) * p.purchase_price)`,
    miktara alt sınır yok. Test yalnız birim toplamında eksi stoğu sınıyor
    (`stock.test.ts:737`); değer testinde (`stock.test.ts:660–686`) eksi stoklu ürün yok.
    `PRC-12` eksi stoktan söz etmiyor. Bugünkü veride etkisi yok: `stok_test_v2_temel`'de eksi
    stoklu fiyatlı ürün 0; panel 19.905.103,02 ₺ = SQL hesabı.
  - Seçenekler (karar değil): (a) bugünkü gibi düş, kartta eksi stoklu ürün sayısını göster;
    (b) değere 0 kat, ayrıca say (fiyatsız ürün deseni); (c) eksi katkıyı ayrı satırda göster.
    Hangisi seçilirse panel ve kategori özeti aynı ifadeden (`VALUE_SQL`) kalır; değer taşıyan
    başka ekran ya da dışa aktarım varsa aynı karara bağlanır (doğrulanmadı).
  - Bağlı: `PRC-12` (karar gerekirse yeni satır ya da ek), T221, F-07.
  - Doğrula: eksi stoklu fiyatlı ürünle değer testi; panel toplamı kategori toplamlarına eşit kalır.
  - Kaynak: kullanıcı kararı, S9 sonrası salt okunur inceleme, 2026-12-17. İlk yayın kapsamında değil.

- [ ] **T305 (P3)** - güvenlik - **Çalışan → Yönetici yükseltmesi için onay penceresi**
  - Neden: K13 (S7) yalnız yetkili çalışan bayrağını onaya bağladı. Rol seçiminden Yönetici'ye
    yükseltme daha geniş yetki verir (kullanıcı yönetimi, veri temizleme, eksi stok) ama tek
    "Güncelle" ile kaydediliyor; yanlış satırda seçilen rol fark edilmeden kalabilir.
  - Kanıt: `users.ts` `updateUser` rol değişikliğinde onay aramıyor; `kullanicilar/page.tsx` rol
    seçimi `GrantGuardForm` penceresini yalnız bayrak için açıyor.
  - Öneri (karar değil): K13 deseniyle core'da açık onay alanı + pencere; son yönetici ve kendini
    düşürme korumaları aynen kalır.
  - Doğrula: onaysız STAFF → ADMIN reddediliyor; onayla kaydediliyor; dogrula.
  - Kaynak: S7 BUILD onayı (kullanıcı kararı, gelecek geliştirme), 2026-12-17.

**Mobil (Faz 5)** — kullanıcı kararıyla en sona bırakıldı (`PRD-03`). Ayrıntı arşivde.

- [ ] **T53 (P1)** - api - `/api/v1` REST uçları (mobilin önkoşulu). Sözleşmede "alanın YOKLUĞU yetki yokluğu, `null` girilmemiş" açıkça yazılmalı (`PROJECT_BRAIN` §7, `SECURITY_MODEL` S7); `MIN_CLIENT_VERSION` bugün hiçbir kodda okunmuyor.
- [ ] **T26 (P1)** - mobil - Expo iskeleti, auth, güvenli token saklama
- [ ] **T27 (P1)** - mobil - Barkod okutma ekranı: kamera hep açık, 800 ms debounce
- [ ] **T28 (P1)** - mobil - Offline outbox (`ARC-10`, ADR-003)
- [ ] **T29 (P1)** - mobil - Senkron sağlık rozeti (E3)
- [ ] **T30 (P1)** - mobil - Sesli + titreşimli geri bildirim (E4)
- [ ] **T31 (P1)** - mobil - Ürün arama + stok görüntüleme
- [ ] **T32 (P2)** - mobil - PIN ile hızlı kullanıcı geçişi + kilit (E10; `PIN` sayaç kapsamı ve `pin_hash` hazır)
- [ ] **T33 (P1)** - mobil - `X-Client-Version` + zorunlu güncelleme (`ARC-09`, ADR-005)
- [ ] **T43 (P1)** - deploy - EAS Update + EAS Build kanalları (`ARC-13`)
- [ ] **T48 (P1)** - test - Outbox saf mantık testleri (sahte transport, tüm durum geçişleri) + yazılı cihaz kontrol listesi (arka plan, OS'un öldürmesi, uçak modu, düşük pil). Cihaz otomasyonu yerine bilinçli seçim (eski D8); otomasyon T160.
- [ ] **T49 (P1)** - mobil - Offline ürün önbelleği + çevrimdışı tanınmayan barkod (`ARC-10`)

**Ürün**

Öncelik sırası kullanıcı kararıyla belirlendi (2026-10-13; ürün araştırması
`~/.claude/plans/urun-yol-haritasi-2026-10-13.md`). Temel kararlar: stok doğruluğu ve
operasyonel kullanım kolaylığı birinci öncelik; ürün barkodu isteğe bağlı; sistem çok
kullanıcılı ama ortak laptop kullanımına özel hedef yok; önce kritik stok uyarıları,
tükenme tahmini sonra; öncelik günlük stok takibi, 2026 yıl sonu envanteri zorunlu hedef
değil. Kayıtlarda "Ürün kararı" onaylı kapsamdır; "Teknik not" henüz onaylanmamış tasarım girdisidir.

- En üst öncelik (kullanıcı kararı 2026-10-27): çok depolu stok ve Envanteri Güncelle (T218–T222;
  Dilim 1 bitti, T217) ve T171 kabul testi; sonra T201 (gerçek tedarikçi API'si), sonra T200
  Dilim 2; UX iyileştirmeleri uygun dilimlerde. T200 Dilim 1 kabul edildi (2026-10-22). T144
  (HTTPS test ortamı, `OPS-12`) ayrı operasyon hattında. Sıra ve kayıtlar P1'de. Cuma sonrası
  çok depo işleri (T223–T229) P2 ve P3'te; bu öncelikler önerilen iş sıralamasıdır, kesinleşmiş
  ürün kararı değildir.
- Öncelikli: T155 (sayım), T175 (telefondan ürün yönetimi), T176 (uygulama içi gün sonu
  raporu), T177 (barkodsuz ürün; çekirdeği bitti).
- Kritik stok takibi mevcut, yeniden geliştirilmeyecek (doğrulandı 2026-10-13): ürün bazlı
  eşik `products.min_stock` (`packages/db/src/schema.ts:157-158`, ürün formunda "Kritik eşik"),
  kritik liste `/stok?kritik=1`, panel uyarısı ve "Kritik stok" listesi
  (`apps/web/src/app/(panel)/panel/page.tsx:65-80,286-297`), bildirim zili (`alert-bell.tsx`),
  kritik stok e-postası (`packages/core/src/cron.ts:283`). Açık kalan: T170. Not (2026-11-06):
  kritik kuralı T244 ile değişti; stoğu biten ürün "Stok yok" bölümünde, kritik sayılmıyor (`PRD-25`).
- Değerlendirilecek: T178 (seri barkod okutma). Mevcut hâli yeterli, iş açılmadı: barkoddan
  hızlı ürün tanımlama.
- Ertelendi: T179 (tükenme tahmini), T180 (geçmiş tarihli stok), T181 (web'de PIN geçişi), T156
  (etiket). Koşullu: T182 (satış aktarımı). Sonraki sürüm: T202 (B2B sipariş), T203 (B2B
  periyodik senkron).

- [ ] **T155** - Sayım (stocktake) akışı (eski E2, P1; ürün önceliği 2026-10-13). Sayım tabloları o gün eklenir (`PROJECT_BRAIN` §12.10).
  - Ürün kararı: barkodlu ve barkodsuz ürün sayımı; ürün ya da kategori bazlı kısmi sayım;
    sayıma ara verip devam etme; sistem ve fiziksel miktar karşılaştırması; yetkili onayıyla
    fark düzeltmesi; append-only defter korunur; sayım sırasındaki hareketler doğru hesaba
    katılır; telefondan sayım seçeneği değerlendirilir.
  - Not (2026-10-27): Dilim 1'den beri kapıda sunucuya özel envanter seçeneği var (`DAT-24`:
    `count:approve`, beklenen depo miktarı, işaret sunucuda). Envanter dosyası (T218) sayım
    oturumu değildir ama aynı kapıyı kullanır; `count_session_id` sayım oturumlarına ayrılmış,
    aktarım bağlantısı `import_run_id`'de (`DAT-25`).
  - Teknik not (onaylanmadı; Dilim 1'den önce yazıldı): `COUNT_ADJUST_*` bugün tek yazma kapısından geçemiyor
    (`packages/shared/src/schemas.ts:128`, `userSelectable` refine); aday desen
    `requireFirstMovement` gibi sunucu tarafı çağıran seçeneği (`movements.ts:86-92`). Fark,
    satırın sayıldığı andaki sistem miktarına göre delta olarak yazılmalı ("sayılanı yaz"
    aradaki satışı siler); farkı 0 satır hareket üretmez (`schema.ts:343`). STAFF `stock:read`
    ile sistem miktarını görüyor, kör sayım ürün kararı ister (`roles.ts:78`). Büyük onay
    T171 süresine yakın (2.000 satır ~47 sn).
  - Not (2026-12-08, T127): tekil sayım farkı artık geri alınabiliyor (`DAT-33`). Geri alma
    penceresindeki "sonraki sayım" uyarısı yalnız defterdeki `COUNT_ADJUST_*` satırlarını görüyor;
    farkı 0 olan sayım satır yazmadığı için uyarıda görünmüyor. Sayım oturumu kaydı tutulunca
    uyarı oturumdan beslenmeli; bu görevin kapsamında ele alınır.
  - Bağlı: T177 (barkodsuz), T175 / `PRD-12` (telefondan sayım), T127, T171.
  - Doğrula: sayım sırasında satış ve çift onay yarışı testleri, `dogrula`; elle
    `COUNT_ADJUST` reddi testleri (`movements.test.ts:244`, `dusman-qa.test.ts:209`,
    `reasons.test.ts:46`) yeşil kalır.
- [ ] **T175** - ürün - **Telefondan ürün yönetimi** (ürün önceliği 2026-10-13)
  - Ürün kararı: telefonla barkod okutma korunur; telefondan ürün arama ve ürün bilgisi
    güncelleme; yetkili kullanıcı telefondan stok giriş/çıkışı yapar; barkodsuz ürün
    desteklenir; güvenli kimlik doğrulama ve yetkilendirme; mevcut telefon köprüsünün güvenlik
    modeli izinsiz genişletilmez.
  - Çakışma: `PRD-12` (Active) "telefonla okutma stok hareketi değildir; telefona
    ürün/fiyat/stok gitmez" diyor. Bu iş yeni bir karar ister: köprüyü genişletmek değil,
    telefonda kimliği doğrulanmış ayrı bir istemci. Karar verilene kadar köprü (`ARC-14`,
    `SECURITY_MODEL` S18) olduğu gibi kalır.
  - Teknik not (onaylanmadı): kamera güvenli bağlam (HTTPS) istiyor; T167'nin tünel kısıtı
    telefonda tam uygulamayı kapatacağı için yol ya erişim kontrollü kalıcı HTTPS ya da mobil
    istemci (`PRD-03`, T53, T26–T49). T167'nin çözümü bu yolu kapatmamalı.
  - Bağlı: `PRD-12`, `ARC-14`, T167, T177, T53.
- [ ] **T176** - rapor - **Uygulama içi gün sonu raporu** (ürün önceliği 2026-10-13)
  - Ürün kararı: günlük stok özeti; günlük giriş/çıkış hareketleri; en çok hareket gören
    ürünler; kullanıcı bazlı işlem özeti; kritik seviyeye düşen ürünler; Europe/Istanbul gün
    sınırı; eksik satış verisi kasa açığı ya da ciroda yanıltıcı sonuç üretmez. Excel/PDF
    indirme ileride değerlendirilir.
  - Teknik not (onaylanmadı): bugünkü özet yalnız e-postada (`cron.ts:102-176`), gün filtresi
    DB oturum saatinde (`cron.ts:133`, UTC), kasa açığı toplamı TypeScript `Number` ile
    (`cron.ts:157,177`, INV-8 sapması). Fiyatı girilmemiş satış "0 açık" gösterilmemeli; alış
    fiyatı yalnız yetkiliye (INV-10).
  - Bağlı: T122 / `DAT-16` (gün sınırı), T121 (e-posta raporu ayrı iş).
- [ ] **T177** - ürün - **Barkodsuz ürün desteği** (ürün kararı 2026-10-13: barkod isteğe bağlı)
  - Neden: yeni ürün için barkod bugün zorunlu (`schemas.ts:280` "En az bir barkod gerekli",
    `import.ts:609-611`) ve hareket girişi barkodla (`schemas.ts:126`).
  - Teknik not (onaylanmadı): seçenekler iç kod üretimi (T156 ile) ya da ürün kimliğiyle
    hareket yolu; `DAT-18` devri, `PRD-12` köprüsü ve içe aktarma etkilenir.
  - Durum (2026-10-27): karar `PRD-19` (sahte/iç barkod yok). Yalnız çekirdek kısmı bitti:
    barkodsuz ürün oluşturuluyor ve ürün kimliğiyle hareket alıyor (Dilim 1, T217, `DAT-22`).
  - Durum (2026-11-02): ürün formu ve elle hareket (T220, `1b759a6`) ile envanter dosyasından
    barkodsuz yeni ürün (T218, `a09157d`) kodda; ikisinin de manuel kabul testi bekliyor. Kalan:
    ürün aktarımı (T228). T228 bitince ve UAT sonrası kapanır.
  - Durum (2026-11-04): T228 kodda ve manuel kabul testi geçti. Kalan: T220 ve T218 yollarının
    kabul testi kaydı.
  - Bağlı: T155, T175, T156.
- [ ] **T178** - hareket - **Seri barkod okutma** (değerlendirilecek, 2026-10-13). Kayıttan sonra
  sebep sıfırlanıyor (`hareket/page.tsx:145-148`), mal kabulünde her kalemde yeniden seçiliyor.
  Yanlış sebebin sessizce tekrarlanma riski tasarımda ele alınmalı.
- [ ] **T156** - Barkod üretme + etiket basma (eski E5, P2); T16 bununla birlikte. Ertelendi (2026-10-13); barkodsuz ürün kararı (T177) bu işe dayanabilir.
- [ ] **T179** - ürün - **Stok tükenme tahmini ve satın alma önerisi** (ertelendi, 2026-10-13: önce
  kritik stok uyarıları). Tetikleyici: birkaç haftalık hareket verisi ve satışların eksiksiz
  girildiğinin bilinmesi.
- [ ] **T180** - rapor - **Geçmiş tarihli stok raporu** (ertelendi, 2026-10-13: 2026 yıl sonu
  envanteri zorunlu hedef değil). Değerleme kısmı T78 / `DAT-15` ile çakışır.
- [ ] **T181** - auth - **Web'de PIN ile hızlı kullanıcı geçişi** (ertelendi, 2026-10-13: ortak laptop
  kullanımına özel hedef yok). Teknik not: `PIN` sayaç kapsamı var ama PIN kilit politikası yok
  (`packages/core/src/rate-limit.ts:52,68` yalnız `LOGIN_EMAIL`/`LOGIN_IP`); şema 4 haneli PIN
  kabul ediyor (`schemas.ts:383`). Mobil karşılığı T32.
- [ ] **T182** - entegrasyon - **POS / satış programından satış aktarımı** (koşullu, 2026-10-13).
  Pilot işletmenin satışı nerede kaydettiği öğrenilene kadar açılmaz. Önkoşul: T127.
- [ ] **T202** - entegrasyon - **B2B üzerinden sipariş** (sonraki sürüm, 2026-10-17). V1'de yok
  (`PRD-14`). Tam sipariş yönetimi `PROJECT_BRAIN` §14'te kapsam dışı; açılmadan önce ayrı ürün
  kararı ister. Önkoşul: T200, T201.
- [ ] **T203** - entegrasyon - **B2B verisinin otomatik periyodik senkronu** (sonraki sürüm,
  2026-10-17). V1'de yenileme yalnız "Verileri Getir" düğmesiyle (`PRD-14`). Bağlı: T201,
  `OPS-02` (zamanlayıcı), T139 (cron kiracıları sırayla işliyor).
- [ ] **T157** - Maliyet takibi + kâr raporu (eski E8, P2). BLOKE: `DAT-15`. Geçmiş hareketlerde fiyat verisi yok.
- [ ] **T158** - Raf/konum yönetimi arayüzü (eski E9, P3). Şema hazır. Raf (`locations`) depo değildir; depo ayrı kavram (`DAT-21`, 2026-10-27).
- [ ] **T159** - Mobilde tam katalog senkronu (P2). Tetikleyici: sahada "ürün adını göremiyorum" şikâyeti.
- [ ] **T160** - Mobil cihaz test otomasyonu, Maestro (P3). Tetikleyici: elle kontrol listesinin atlanması.
- [ ] **T161** - Çok katmanlı paketleme hiyerarşisi (P3). Tetikleyici: ikiden fazla paket seviyesi isteyen müşteri.
- [ ] **T295** - import - **Mal Kabul'de otomatik mükerrer satır koruması** (yayın sonrası geliştirme
  adayı, 2026-12-16). Bugün aynı dosya yeni bir aktarım olarak yüklenirse önceki kayıtta işlenmiş
  satırlar tanınmıyor: hareket anahtarı aktarım kaydına bağlı (`receiptKey(runId, rowNumber)`,
  `import.ts`). Koruma yalnız açık uyarı ve varsayılan kapalı tekrar onayı (`DAT-38`); kullanıcı
  onaylarsa önceki satırların stoğu ikinci kez eklenir. En olası yol: onaysız yeni depo yüzünden
  kısmen işlenen dosyanın (`PRD-32`) yeniden yüklenmesi. Aday çözüm: aynı içerikte önceki kayıtta
  `DONE` olan satırları önizlemede ayrı göstermek ve atlamak. Defter ve idempotency mantığına
  dokunur (INV-5/6): önce ayrı PLAN. Envanteri Güncelle etkilenmiyor (stoğu eşitliyor, eklemiyor).
  Bağlı: `DAT-38`, `PRD-26`, T278.

**Ürünleştirme**

- [ ] **T163** - Parola kurtarma. Son yönetici parolasını unutursa veritabanına elle müdahale gerekiyor.
- [ ] **T164** - KVKK: aydınlatma metni, saklama süresi, kiracı verisini dışa aktarma ve silme (tehdit S10).

**Yön (henüz madde değil):** depolar arası transfer (çok depo T217–T229'da), satın alma siparişi (B2B tedarikçi verisi
T200'de, B2B sipariş T202'de),
e-Fatura / e-Arşiv, Logo / Mikro / Paraşüt köprüsü, SaaS kayıt / abonelik / faturalama,
FIFO maliyet.

## Kapananlar

_(Bu dosyada açılıp kapanan görevler buraya iner. T1–T119'un kapanış kayıtları arşivde.)_

- [x] **T302 (P3)** - tasarım - **Geçmiş (`/hareketler`) sayfası için açılış animasyonu değerlendirmesi**
  - Kapanış (2026-12-21, kullanıcı manuel kabulü): `feature/ux-metin-animasyon` (d7dd503 üzerinde,
    yerel commit, push yok). Kapsam kullanıcı kararıyla tanımlandı: Stok ekranındaki giriş
    animasyonları örnek alınır, altyapı yeniden kullanılır (`UX-11`). Süzgeç formu ve tablo
    `.kademe` (`--i` 0, 1), satırlar `.satir-giris` (sıra 12'de kesilir). Uyarı ve bilgi şeritleri
    bilerek animasyonsuz. Yeni CSS yok; hareket azaltma kuralı `globals.css`'teki mevcut blok.
  - Aynı dal: `/barkod` giriş animasyonu (metin, düğme satırı, sonuç bölümü `.kademe` 0–2; kamera
    önizlemesi ve uyarılar bilerek animasyonsuz) ve `/hareket` barkod alanı yer tutucusu "Okutun
    veya elle yazın" → "Barkodu girin" (bu metne bağlı test yok).
  - Kapanış koşulları: (1) hareket azaltma korunuyor: `reducedMotion: 'reduce'` ile üç ekranda
    `getAnimations()` boş, bütün `.kademe` / `.satir-giris` öğelerinde `animation-name: none`.
    (2) Uzun tablonun ilk çizimi: değişiklik yalnız CSS sınıfı; veri sorgusu, sayfa boyutu (50) ve
    JS değişmedi. 50 satırda en büyük satır gecikmesi 384 ms (120 + 12 × 22), `/stok` ile birebir
    aynı; 1,5 sn sonra çalışan animasyon yok. İlk çizim ve LCP süresi ayrıca ölçülmedi.
  - Kanıt (yerel, 2026-12-21): lint 373 dosya 0 hata; typecheck 4 paket; test shared 120/120,
    db 327/327, web 257/257, core 1.247/1.251 (kırmızılar T207 ve T311, ikisi de bu değişiklikten
    bağımsız: core web dosyalarını import etmiyor; `cron.test.ts` tek başına 20/20); drift
    "No schema changes"; `next build` başarılı. İzole `stok_test_ux_metin_animasyon` (26/26
    migration, seed) üzerinde port 4100'de E2E `barkod-oku.spec.ts` + `t127-geri-alma.spec.ts`
    15/15, 0 atlanan (`E2E_IZOLE_DB=1`). Playwright Chromium ölçümü masaüstü 1440×900, mobil
    iPhone 13 emülasyonu ve hareket azaltma: zamanlama `/stok` ile aynı, yatay taşma yok, konsol
    hatası yok. CI sonucu yok (push yok).
  - Doğrulanmayan: gerçek telefon, Safari ve kamera açıkken `/barkod` tarayıcı gözlemi (E2E sahte
    kamerayla geçti).
  - Kaynak: S2 manuel kabulü, 2026-12-16; kapanış manuel kabulü 2026-12-21.

- [x] **T308 (P2)** - doküman - **Runbook'ta 0018 ve 0020–0023 migration kayıtları yok**
  - Kapanış (2026-12-17, Aşama 0, yalnız belge): `docs/uretim-runbook.md` L.3'e 0018 ve 0020–0023
    kayıtları, "Geri dönüş ölçümü" ve "Web'i geri alma kriterleri" (K0 yetki, K1 ters hareket, K2
    arşivli depo, K3 arşivden sonra hareket; salt okunur sorgular, önce `stokc stop web`, sahip
    rolüyle) eklendi.
  - Ölçüm (yerel, izole `stok_test_asama0`; `94e0f3d` web'i ve `16bffde` migration'ları):
    0020–0025 tek transaction'da 3,6 sn, veri özetleri aynı. Eski web yeni şemada, yeni özellik
    verisi yokken çalıştı.
    İlk `REVERSAL_*` satırından sonra eski web panelde ve Geçmiş'te "Bu ekran yüklenemedi",
    hareket Excel'i HTTP 500 (eski `reasonLabel`). Eski web arşivlenmiş depoya hareket yazdı.
    0022/0024/0025 verisi eski ekranları bozmadı. Yeni web aynı veriyle çalıştı. Migration öncesi
    döküm boş veritabanına geri yüklendi, 0019 durumuyla aynı geldi.
  - Bağlı: T299 (S9), T129 (canlı geri yükleme tatbikatı açık), `OPS-13`, `OPS-14`.
  - Kaynak: T299 S9 belge senkronu, 2026-12-17.

- [x] **T304 (P2)** - import - **Aktarım sonucunda "Kaydedilen değişiklikler"**
  - Kapanış (2026-12-17, kullanıcı manuel kabulü): S6 commit'i, `feature/tasarim-v2-temel` (yerel,
    push yok). `DAT-39`, `SECURITY_MODEL` S7.
  - Neden: S6 manuel incelemesinde kullanıcı onaydan önceki önizleme özetini istemedi; aktarım
    bittikten sonra gerçekten kaydedilen değişiklikleri (ürün, depo, alan, önceki/yeni) görmek istedi.
  - Kapsam: yeni salt okunur core okuma `importRunChanges` / `inventoryRunChanges` (ek sözleşme;
    `progress`, rapor ve yazma yolu değişmedi, migration yok), eylemler `importChangesAction` /
    `inventoryChangesAction`, ekran `saved-changes.tsx` (`Sonuç` içinde kapalı `<details>`, ilk
    açılışta 100 ürün, "Sonraki N ürünü göster"). Önizleme özeti (`PreviewRecap`) kaldırıldı.
  - Kanıt: core `import-run-changes.test.ts` + `-price.test.ts` 7/7; etkilenen core dosyaları
    226/226; dogrula: fiyat süzgeci ve envanter tutarlılık kontrolü kaldırılınca iki test kırmızı.
    Sayfalama: 103 üründe iki sayfanın birleşimi tam küme, ürün ve stok satırı tekrarsız. Tekrarı
    `products.id IN (…)` yapısı engelliyor; UNION → UNION ALL denemesi testi kırmızıya düşürmedi,
    yani UNION koruma değil. Sıfırlanmış izole veritabanında etkilenen aktarım E2E 39/39 (S6 dahil).
  - Sınır: liste ürün bazında, satır bazında değil; ürün adı ve depo adı bugünkü değer. Sonradan
    geri alınan hareket listede kalır (geri alma işareti yok). Aktarımın açtığı depolar listelenmez
    (`depots`'ta aktarım bağı yok). Rapor dosyasına ekleme kapsam dışı. TEKNIK_SARTNAME son belge
    senkronunda.
  - Kaynak: S6 BUILD onayı, 2026-12-16.

- [x] **T294 (P3)** - web - **375 px'te fiyat bölümü yatay taşıyor (alış ve satış seçenekleri birlikte açık)**
  - Kapanış (2026-12-17, kullanıcı manuel kabulü): S6 commit'i, `feature/tasarim-v2-temel` (yerel,
    push yok). `PriceOptionsPanel` `fieldset`'ine `min-w-0`; `s6-aktarim-ekrani.spec.ts` T294 testi
    düzeltmesiz 127 px taşmayla kırmızı, düzeltmeyle yeşil (dogrula); son koşu temiz veride yeşil.
  - Kök neden: `fieldset`'in varsayılan `min-inline-size: min-content` değeri "Değişecek fiyatlar"
    tablosunun genişliğini bölüme taşıyordu (394 px); tablonun `overflow-x-auto` sarmalı etkisizdi.
    Taşma `cb2ddcd`'de de vardı; Excel işinin regresyonu değildi.
  - Kaynak: Excel aktarımı manuel kabul hazırlığı, 2026-12-15.

- [x] **T303 (P2)** - web - **`/hareketler` (Geçmiş) dar ekranda yatay taşıyor**
  - Kapanış (2026-12-16, kullanıcı manuel kabulü): S5 commit'i, `feature/tasarim-v2-temel` (yerel,
    push yok). Tablo kutusuna `relative`; `gezinme.spec.ts` 320/375 düzeltmesiz 939 ile kırmızı,
    düzeltmeyle yeşil (son koşu 8/8). Diğer ekranlardaki `sr-only` kullanımları T299 S9 taramasında.
  - Kök neden (T300 ile aynı): tablo başlığındaki "Geri alma" `sr-only` alanı `position: absolute`;
    `overflow-x-auto` kutusu konumlu olmadığı için alanın kutusu sayfanın kendisi oluyor ve kırpmadan kaçıyor.
  - Kanıt: 375 px'te `scrollWidth` 939, taşan tek öğe `SPAN.sr-only` ("Geri alma", `offsetParent`
    BODY). Eski `gezinme.spec.ts` ölçümü animasyon bitmeden yapıldığı için görmüyordu.
  - Kaynak: S5 BUILD dogrula, 2026-12-16.

- [x] **T300 (P2)** - web - **`/stok` 375 px'te yatay taşıyor**
  - Kapanış (2026-12-16, kullanıcı manuel kabulü): S5 commit'i, `feature/tasarim-v2-temel` (yerel,
    push yok). Tablo kutusuna `relative`; 320–1920 px yedi genişlikte sayfa taşması 0.
    `stok-yerlesim.spec.ts` 4/4, `gezinme.spec.ts` `/stok` ölçümü dahil 8/8; düzeltme kaldırılınca
    ikisi de kırmızı (dogrula). Aynı işte B2 (uzun ad/kategori sütunu) ve onun yan etkisi (dar
    ekranda harf harf kırılma) düzeltildi, ayrıntı T299 S5.
  - Kök neden: satırlardaki `absolute` `sr-only` alanı (`stock-quick.tsx`) konumsuz `overflow-x-auto`
    kutusundan kaçıp sayfayı genişletiyordu (375 px'te 461, 1280 px'te 600 px yana kayma; development
    tabanında da aynı).
  - Kaynak: S2 planı (K5), 2026-12-16.

- [x] **T278 (P3)** - import - **Excel aktarımında zorunlu alanlar Mal Kabul ve Envanteri Güncelle'ye göre değerlendirilmeli (MK-007)**
  - Kapanış (2026-12-16, kullanıcı kararı): kod `52b5025`, belge `1732807`; ikisi de
    `origin/development`'ta. CI #211 (çalışma `49670246421`, `1732807`) yeşil, üç iş: 1.915/1.915
    test (shared 115, db 327, core 1.227, web 246), E2E 134/134 (temiz kurulum; t223 dahil); lint,
    typecheck, Linux ve Windows web derlemesi geçti; drift "No schema changes"; bağımlılık
    denetimi `--audit-level=high` kapısı geçti (orta seviye açıklar açık, aşağıda). Canlıda ve
    `main`'de yok. T279, T280 ve aynı işte yapılan B1, B2, B4 ile tek değişiklik; ortak kanıt bu
    kayıtta.
  - Neden: iki senaryonun ihtiyacı farklı; aynı zorunlu alanlar her ikisine uymayabilir. Mevcut
    ürünlerin stok kodu ya da barkod üzerinden güncellenebilmesi tartışılacak.
  - Uygulanan: Mal Kabul'de zorunlu sütun yalnız Stok Kodu (`PRODUCT_REQUIRED_FIELDS`; sunucu
    `startSchema` aynı listeyi kullanıyor). Ürün Adı yalnız yeni üründe gerekli; ad sütunu yoksa
    önizleme notu. Karar `PRD-30`. Aynı işin diğer kararları: `PRC-17` (KK1), `PRD-31` (KK3),
    `PRD-32` (B4, KK2), `DAT-36` (B1), `DAT-37` (B2), `DAT-38` (mükerrer aktarım uyarısı).
  - Kanıt (yerel, izole `stok_test_*`): core 1.227/1.227, web 246/246, shared 115/115; biome lint,
    typecheck, `git diff --check`, `check-pnpm-filter` temiz; drift "No schema changes", migration
    yok. `dogrula`: B1, B2 (Dilim 1), B4 4/4, KK1 2/2, KK2 2/2 ve önizleme planı düzeltmesi
    kaldırılınca kırmızı; hepsi geri kondu. Tam E2E izole `stok_test_e2e_excel_v3`'te 133/133
    (2026-12-15, diff parmak izi `faca68a8a312df3b`). Manuel kabul K1–K7 (kullanıcı bildirimi,
    2026-12-15, `127.0.0.1:3101`, `stok_test_excel_kabul`; sonuçlar salt okunur sorgularla
    doğrulandı). REVIEW (2026-12-16, `/review`, kod okuması): engelleyen kod hatası yok; tek orta
    bulgu (kısmi Mal Kabul'ün yeniden aktarımında yanıltıcı "güvenlidir" metni) düzeltildi
    (`DAT-38`). Düzeltmeden sonra lint ve typecheck temiz; tam E2E aynı veritabanında 133/134:
    yeni senaryo geçti, tek kırmızı t223 (veri bağımlılığı, T293; ürün hatası değil).
  - Sınır: onaylı ikinci K4 aktarımı elle çalıştırılmadı; istemcide kalan eşleştirme kuralları
    doğrudan sunucu isteğiyle sınanmadı (T296). TEKNIK_SARTNAME kaydı güncellenmedi (kullanıcı
    kararı, 2026-12-16). CI #211 bağımlılık denetiminde orta seviye açıklar sürüyor (üretim
    bağımlılıklarında 2, tümünde 3); bu kapanış onları çözmez, incelenmedi.
  - Açık kalan: T293, T294, T295, T296.
  - Bağlı: T229, `DAT-28` (aktarımda boş hücre ve okunmayan sütun kuralları).
  - Kaynak: MK-007, manuel kabul 2026-12-11.

- [x] **T279 (P3)** - import - **Malzeme İsmi ile Malzeme Açıklaması ayrımı; ürün adı için açık eşleştirme (MK-008)**
  - Kapanış (2026-12-16): kod `52b5025`, CI #211 yeşil; kanıt T278'de. Ad eş adları "Malzeme
    İsmi", "Ürün İsmi" vb.; "Malzeme Açıklaması" otomatik okunmuyor, elle eşlenebilir; Envanteri
    Güncelle alan etiketi "Ürün Adı" (`PRD-30`). Açıklama alanı ve migration yok.
  - Neden: sütun eşleştirmede ürün adını ifade eden açık bir seçenek yok; "Malzeme İsmi" ile
    "Malzeme Açıklaması" karışıyor.
  - Bağlı: T229 (elle sütun eşleştirme).
  - Kaynak: MK-008, manuel kabul 2026-12-11.

- [x] **T280 (P3)** - import - **Fiyat onayları önizleme ekranında toplanmalı (MK-009)**
  - Kapanış (2026-12-16): kod `52b5025`, CI #211 yeşil; kanıt T278'de. İlk ekrandaki fiyat onay
    kutusu kalktı; belirsiz fiyat başlığı fiyata eşlenemiyor (`PRC-17`). Eşlenmemiş fiyatın
    seçeneği önizlemede gösterilmiyor; seçenekler varsayılan kapalı. Son onay penceresi her
    aktarımda (`PRD-31`).
  - Neden: fiyatla ilgili onaylar ilk ekranla önizleme arasında dağınık.
  - Onaylı yaklaşım (kullanıcı, 2026-12-11): ilk ekran yalnız sütun eşleştirmeye ayrılır; fiyat
    onayları önizlemede toplanır. Birim fiyat doğrulaması ve yanlış aktarım korumaları korunur.
    Mevcut ürünlerin fiyat güncellemesi varsayılan olarak kapalı kalır. Son fiyat güncelleme onay
    penceresi kesinlikle korunur. İlk ekrandaki onayın ikinci ekranı otomatik işaretlemesi
    tercih edilmiyor.
  - Bağlı: T229, `PRC-15`, `PRC-16`, T241.
  - Kaynak: MK-009, manuel kabul 2026-12-11.

- [x] **T292 (P1)** - güvenlik - **Yetkili çalışan (C mimarisi, Dilim A+B)**
  - Kapanış (2026-12-16, kullanıcı kararı): kod `3e6c788`, belge `cb2ddcd`; ikisi de
    `origin/development`'ta. CI #210 (çalışma `49341437478`, `cb2ddcd`) yeşil, üç iş: 1.896/1.896
    test (shared 115, db 327, core 1.208, web 246), E2E 132/132. Canlıda ve `main`'de yok;
    migration 0024 yerel demoda ve canlıda uygulanmadı.
  - Neden: yayın öncesi geliştirme sırasının 1. maddesi. Ürün, fiyat, sayım, tedarikçi ve depo işini
    yapan ama kullanıcı ve veri yönetmeyen ara kişi. Karar `SEC-17` (U1–U6), `SEC-18`, ADR-011.
  - Kapsam: migration 0024 (`users.authorized_staff`, CHECK `users_authorized_staff_ck`; yalnız
    ekleme, varsayılan false); `AUTHORIZED_STAFF_PERMISSIONS` ve `canWith`; bayrağın istek başına
    okunması (`readUserAuthorization`, `withCurrentAuthorization`, `session.ts`); kullanıcı
    ekranında kutucuk ve "Yetkili çalışan" etiketi; menü ve sayfa kapıları `actorCan` ile; ürün
    sayfası, stok, hareket ve hareketler ekranları yetkiden; paylaşılan FORBIDDEN metni yöneticiye
    yönlendiriyor; T285 düzeltmesi (`SEC-18`). Yeni bağımlılık yok.
  - Kanıt (yerel, 2026-12-14): biome lint proje klasörleri temiz; typecheck 4 paket temiz; drift "No
    schema changes"; `check-pnpm-filter` temiz; test shared 115/115, web 246/246, core yetki alt kümesi
    (`authorized-staff`, `users`, `exports`) 89/89; son tam core koşusu 1.207/1.208 (tek kırmızı bilinen
    yerel zaman aşımı T207; T273 bu koşuda kırmızı değil). Web build geçti. Tam E2E izole
    `stok_test_e2e_yetkili`'de 132/132, 0 atlanan (`yetkili-calisan.spec.ts` 6/6); sunucu logunda
    `error` 0. Tarayıcı (`/browse`, 4100): üç rolde menü, rol etiketi, fiyat sütunları, doğrudan URL
    reddi, 375 px Menü, form açıkken yetki kaldırma; konsol hatası 0. `dogrula` 13/13 kırmızı (web
    W1–W3: istek başına okuma, okuma hatasında false, menü süzgeci dahil); dosyalar geri kondu.
    Migration yalnız izole test veritabanlarında (`stok_test_e2e_yetkili`, `stok_test_yetkili_kabul`);
    demo `stok`, `stok_test_t257` ve `stok_test_manual` değişmedi.
  - Manuel kabul (kullanıcı bildirimi, 2026-12-14; `127.0.0.1:3101`, `stok_test_yetkili_kabul`,
    parola kapılı geçici HTTPS tüneli): yetkili çalışan 7/7, yönetici 3/3, çalışan 3/3. Tünel aynı
    gün kapatıldı (dış adres 530).
  - REVIEW (2026-12-14, gstack `/review`, tek çekirdek geçiş, kod okuması): commit'i engelleyen kod
    hatası yok. N2 (geri alma bileşeninde eski "yalnız yönetici" yorumu) düzeltildi; N3 → T291.
    Sınır: uzman alt ajanlar, ayrı adversarial geçiş ve gate taraması çalışmadı; CSO ya da bağımsız
    dış denetim yapılmadı.
  - Bilerek yapılmayan: rol ve pasifleştirme gecikmesi (T284); TEKNIK_SARTNAME kaydı (ticari yayın
    öncesi yeni şartname, kullanıcı kararı 2026-12-14).
  - Bağlı: T284, T285 (kapandı), T291, T216, T134, `SEC-17`, `SEC-18`, ADR-011, INV-10, S6, S7.
  - Kaynak: Yayın öncesi geliştirme sırası (2026-12-14 sürümü) madde 1; PLAN, BUILD ve REVIEW
    2026-12-14.

- [x] **T285 (P2)** - güvenlik - **Kuyruktaki Excel işi aktörü iş kaydındaki rolden kuruyor; rol yoksa ADMIN varsayılıyor**
  - Kapanış (2026-12-14, kullanıcı kararı): T292 kapsamında düzeltildi; karar `SEC-18`. İşleyici
    isteyeni çalışma anında veritabanından okuyor (`currentRequester` → `readUserAuthorization`,
    `packages/core/src/exports.ts`); `params.role` saklanmıyor ve okunmuyor; ADMIN varsayılanı
    kaldırıldı. İsteyen yoksa, bulunamıyorsa (başka kiracı dahil), pasifse ya da `export:excel`
    kalmadıysa FORBIDDEN, dosya gönderilmez; "Fiyatı eksik" süzgeci `price:read`'i yeniden istiyor.
    Test `authorized-staff.test.ts` "T285" bölümü 6/6 ve `exports.test.ts` (core yetki alt kümesi
    89/89, gerçek PostgreSQL); Dilim A `dogrula` 10/10 (`exports.ts` mutasyon kapsamındaydı; tek
    tek hangi satırların kaldırıldığı bu kayıtta yazılı değil). Kod commit'i `3e6c788` (T292 ile);
    push edildi, CI #210 (`cb2ddcd`) yeşil, core 1.208/1.208. Kuyruk yolu hâlâ çalışmıyor (T216);
    koruma o zaman etkin olur.
  - Neden (özgün): `createExportJobHandler` aktörü `params.role ?? 'ADMIN'` ile kuruyordu; çalışma
    anındaki rol, aktiflik ve izin okunmuyordu; `role` alanı olmayan iş kaydı yönetici yetkisiyle
    (fiyatlarla) üretilirdi (INV-10). Kanıt `packages/core/src/exports.ts:463` (eski satır).
  - Bağlı: T292, T216, T112, T284, INV-10, S7.
  - Kaynak: Yetkili çalışan + Barkod Oku PLAN incelemesi, 2026-12-13.

- [x] **T289 (P1)** - web - **Barkod Oku (Aşama 1) ve dar ekran Menü paneli**
  - Kapanış (2026-12-14, kullanıcı kararı): geliştirme düzeyinde tamamlandı ve CI ile doğrulandı.
    Kod `4b59f47`, belge `a781286`; ikisi de `origin/development`'ta. CI #209 (çalışma
    `49243643569`, `a781286`) yeşil: 1.860/1.860 test, tam E2E 126/126. Laptop ve iPhone kabulü
    geçti. **Android gerçek cihaz kabulü bu görevin kapanışına dahil değil:** ayrı açık kabul
    görevi T290, ilk ticari yayından önce tamamlanacak. Canlıya dağıtılmadı; `main` PR'ı yok.
  - Neden: yayın öncesi geliştirme sırasının 2. maddesi (kullanıcı kararı 2026-12-12). Telefon
    kamerasıyla barkod okuma, ürün bulma ve ürün detayına yönlendirme. Manuel kabulde 1024 px altında
    hesap bilgisi ve çıkış bulunmadığı görüldü (yalnız masaüstü kenar çubuğunda vardı); bu yüzden
    aynı işte alt çubuğa Menü paneli eklendi.
  - Kapsam (`6d43351` üzerinde):
    - `/barkod` ekranı (`(panel)/barkod/`): girişli; `lookupScannedBarcodeAction` `stock:read` ister,
      fiyat alanları seçilmez (INV-10), yalnız `BARCODE_UNKNOWN` "bulunamadı" sayılır, "Yeni ürün
      oluştur" `actorCan(product:create) && actorCan(barcode:create)` ile görünür, barkod
      `/urunler/yeni?barkod=` ile forma yalnız ön doldurma olarak gider. 12 haneli UPC-A için EAN-13
      eşdeğeri yalnız uyarı amaçlı ikinci sorguyla aranır (T168).
    - Ortak kamera altyapısı `lib/scan/use-barcode-camera.ts`: `/tara` ve `/barkod` aynı hook'u
      kullanıyor; oturum sayacı durdurmadan sonra gelen sonucu yok sayıyor. Hizalama çerçevesi yalnız
      görsel rehber.
    - Kamera okumadan sonra, sayfa arka plana alınınca, sayfadan çıkınca ve Menü açılınca
      (`MENU_OPEN_EVENT`) kapanıyor; kendiliğinden yeniden açılmıyor.
    - Alt çubuk: Panel, Giriş/Çıkış, Barkod, Stok, Menü. Menü paneli (`components/mobile-menu.tsx`):
      ad, işletme adı ve rol; rolün gördüğü bölümler; masaüstüyle aynı `logout` eylemi. 1024 px'te
      kapanıyor. `currentProfile` işletme adını da döndürüyor (kiracı ve kullanıcıya bağlı).
    - Yetki kontrolleri sunucuda: `guarded`, `stock:read`, `actorCan`, `createProduct`. Eşzamanlı aynı
      barkodla ürün oluşturmada tekil index tek kazanan bırakıyor (`products.test.ts`).
  - Kanıt (yerel): typecheck temiz; lint proje klasörleri 340 dosya 0 hata (`pnpm lint` yalnız `~/`
    yüzünden kırmızı, T206); test shared 115/115, db 327/327, web 239/239, core 1.177/1.179 (T207
    ve T273); web build 31/31 sayfa; tam E2E izole `stok_test_e2e_menub`'de 126/126 (7,6 dk;
    `mobil-menu.spec.ts` 11/11, `barkod-oku.spec.ts` dahil). `dogrula`: fiyat alanı seçimi,
    `BARCODE_UNKNOWN` ayrımı, `actorCan`, UPC kontrol hanesi ve tekil index kaldırılınca kırmızı;
    kamera korumaları K1 (okumadan sonra), K2 (arka plan), K3 (sayfadan çıkış) ve Menü olayı
    kaldırılınca E2E kırmızı. Kaynak dosyalar geri kondu ve doğrulandı. Drift kontrolü uygulanmadı
    (`packages/db` değişmedi). Derlemeden sonra değişen kaynak dosya yok.
  - Manuel kabul (kullanıcı bildirimi): laptop (gerçek barkod okundu; kayıtlı olmayan barkod
    algılandı ve yeni ürün formuna aktarıldı; ürün kaydedildi ve yeniden okutularak bulundu; ürün
    detayına yönlendirme çalıştı; okuma mesafesi yeterli). iPhone Safari (2026-12-14, parola kapılı
    geçici HTTPS tüneli, `127.0.0.1:3101`, `stok_test_t257`): yönetici 8/8, çalışan 6/6; barkod
    okuma, kameranın kapanması, Menü, yetki kontrolleri ve çıkış geçti; Menü ekrana sığıyor,
    kaydırma gerekmedi.
  - REVIEW (2026-12-14, tek ana geçiş, gstack `/review` kontrol listesi): yayını engelleyen kod hatası
    yok. Bulgular: T287 (profil hatası loglanmıyor); her panel sayfasında paralel tek satırlık ek
    sorgu (kabul edildi). Kapsam sınırı: uzman alt ajanlar, adversarial inceleme ve dış ses (Codex)
    çalışmadı (harici veri aktarımı onaysız yapılmaz).
  - Kapanış dışında kalan: Android gerçek cihaz kabulü (T290, açık); TEKNIK_SARTNAME kaydı (ticari
    yayın öncesinde yeni şartname hazırlanacak, kullanıcı kararı 2026-12-14).
  - Bilerek yapılmayan: raf yönetimi, raf barkodu, laptop senkronizasyonu, yetkili çalışan (Aşama 1
    sınırları).
  - Bağlı: T290, T168, T134, T287, T288, T285, T211, INV-10, F-06, F-07.
  - Kaynak: Yayın öncesi geliştirme sırası madde 2, 2026-12-13…14.

- [x] **T257 (P2)** - web - **Tek butonla veri temizleme**
  - Kapanış (2026-12-13, kullanıcı kararı): `b79dab2` (`development`, push edildi; yerel ve uzak
    SHA aynı). CI #204 (çalışma `49038552866`) üç işiyle yeşil: 1.843/1.843 test (shared 115, db
    327, core 1.177, web 224), tam E2E 107/107 (T257 2/2), lint 332 dosya 0 hata, drift "No schema
    changes", denetim üretim 2 orta, genel 3 orta, yüksek/kritik 0. Manuel kabul: MK-006 GO
    (2026-12-12) ve ek kabul 5/5 GO (2026-12-13), ikisi de kullanıcı bildirimi; veri doğrulaması
    aşağıda. **Canlıya dağıtılmadı:** `main` PR'ı yok; canlıdaki (`94e0f3d`) sürüm MK-006 ve kabul
    ekini taşımıyor. TEKNIK_SARTNAME F-17 güncellemesi toplu şartname hazırlığında (kullanıcı
    kararı). Açık kalan bilinen sınırlar: T283 (eşzamanlı denemeler), `SEC-16` tam bitiş anı.
  - Manuel kabul bulgusu MK-006 (2026-12-11, kullanıcı; Jira kaydını kullanıcı açtı): "Tüm
    Verileri Temizle" işleminin güvenlik ve onay mekanizmaları incelenecek. O turda yalnız
    seçeneğin çalışan hesabında görünmediği doğrulandı; temizlik ayrı turda kabul edildi (aşağıda,
    MK-006 manuel kabulü GO).
  - MK-006 BUILD (2026-12-12, kullanıcı onayı; yerelde, commit yok): PLAN bulguları B1 (belirteçteki
    rol 15 dk eski kalabiliyor; yetkisi düşürülen ya da pasif yönetici silebiliyordu) ve B2 (ekrandaki
    "Silinecek" listesinde ürün değişiklik geçmişi yoktu) kapatıldı. Kapı ayrıca: veritabanından
    aktif yönetici ve güncel `token_version`; hesabın parolası (giriş ile ortak `LOGIN_EMAIL`
    sayacı); transaction'da advisory kilit, kullanıcı satırı `FOR SHARE`, parola özeti
    karşılaştırması; `lastResetId` ile mükerrer istek reddi (`DATA_RESET_STALE`). Pencere işletme
    adını gösteriyor; listeler `tenant_reset_data` (0022) ile birebir. Migration ve bağımlılık yok.
    Ayrıntı `DAT-30` eki, S23.
    - Dosyalar: core `tenant-reset.ts` (`getResetContext` eklendi), `authz.ts` (`Actor.tokenVersion`),
      `auth.ts` (`actorFromAccessToken` sürümü taşıyor); shared `errors.ts`
      (`DATA_RESET_PASSWORD_INVALID`, `DATA_RESET_STALE`); web `session.ts` (yenileme yolunda aktör
      yeni erişim belirtecinden), `ayarlar/page.tsx`, `reset-data.tsx`, `actions.ts`.
    - Testler: `tenant-reset.test.ts` 15 → 23; web `ayarlar/actions.test.ts` 2 → 4; e2e
      `t257-veri-temizleme` (işletme adı, liste, parolasız pasif düğme, yanlış parola); `auth.test.ts`
      ve `provisioned-login.test.ts` beklenen aktöre `tokenVersion`; `product-changes` ve `reversal`
      temizlik çağrıları yeni girdiyle.
    - `dogrula` (yalnız `stok_test_core`, `stok_test_web`; hedef adı, sunucu kimliği ve oid
      doğrulandı): 13/13 mutasyon kırmızı; dosyalar yedekle birebir geri kondu. Ayrıntı S23.
    - Kapılar: typecheck yeşil; lint (proje klasörleri) 332 dosya 0 hata 0 uyarı (`biome lint .`
      takip edilmeyen `~/` klasörünü de tarıyor); drift "No schema changes"; web build yeşil;
      denetim üretim 2 orta, genel 3 orta, yüksek/kritik 0. `pnpm test`: shared 113, db 327, web 224,
      core 1.167/1.170: 3 kırmızı bilinen ve bu değişiklikle ilgisiz (T122 gün sınırı ×2, koşu yerel
      01:50'de; T207 30 sn zaman aşımı, 120 sn sınırla 2/2 geçti). İlk tam koşuda ayrıca T273
      zaman aşımı görüldü; ikinci koşuda geçti. Tam E2E yeni izole `stok_test_e2e_t257mk`'de
      (oid 655499, 24 migration, demo seed'i) 107/107, 7,0 dk; T257 testleri 2/2.
  - MK-006 manuel kabulü (2026-12-12, kullanıcı bildirimi; bu oturumda yeniden doğrulanmadı):
    **GO**. Ortam `127.0.0.1:3101` (`next start`, ortak `apps/web/.next`), veritabanı
    `stok_test_t257` (oid 656224, PostgreSQL sistem kimliği 7698449410655236131). İki sekmeli
    STALE koruması başarılı; ikinci temizleme kullanıcının yeniden açık onayıyla yapıldı. İşletmeler
    arası izolasyon ve stok tutarlılığı doğrulandı. Ortam ve kanıtlar korunuyor. İki iyileştirme
    bulundu: kalan deneme hakkı ve başarı bildirimi (aşağıda).
  - Manuel kabul eki BUILD (2026-12-12, kullanıcı onayı; yerelde, commit yok; migration ve
    bağımlılık yok):
    - Kalan deneme hakkı: core yanlış parola hatasına `remainingAttempts` (eşik − ortak
      `LOGIN_EMAIL` sayacı; istemcide sayaç yok); metin iki satır ("Kalan deneme hakkınız: N").
      Kilit `TOO_MANY_ATTEMPTS` → `DATA_RESET_LOCKED` (K1-A): hiçbir verinin silinmediği, giriş
      ve temizliğin kilitli olduğu ve sunucudaki kilit bitişinden kalan dakika.
    - Kilit politikası (`SEC-16`): e-posta kilidi 5. hatada 15 dk sabit (önce 60 sn'den üstel);
      `LOGIN_EMAIL_POLICY.baseLockSeconds` 900. Giriş de etkilenir; giriş ekranı süreyi zaten
      sunucudan gösteriyor, metni değişmedi. Kilitliyken deneme sayılmıyor (mevcut davranış).
      Revizyon (kullanıcı kararı 2026-12-13, B): pencere 60 → 15 dk (`windowSeconds` 900); kilit
      bitince sayaç SQL içinde atomik düşüyor, yeniden 5 hak; tekrarlanan kilit yine 15 dk.
      Eşik altındaki hatalar 15 dk sessizlikte unutuluyor (kabul edildi). Tam bitiş milisaniyesinde
      gelen hata yeniden kilitliyor (testte belgeli; ortak `throwIfLocked` değişmedi). `LOGIN_IP`
      değişmedi. Migration yok.
    - Başarı bildirimi: başarıda sekmeye özel `sessionStorage` işareti (işletme adı, ekrandaki
      bağlamdan); panelde `ResetDoneNotice` okuyup siliyor, mevcut `Notice` ile `role="status"`
      kabında gösteriyor. Depo hatası yönlendirmeyi engellemiyor. Yenilemede ve başka sekmede yok.
    - Ağ hatası: yanıt gelmezse "Sunucudan işlem sonucu alınamadı. Yeniden denemeden önce
      işletmenizin verilerini kontrol edin."; "Hiçbir veri silinmedi" denmiyor (sonuç bilinmiyor).
    - Dosyalar: core `tenant-reset.ts`, `rate-limit.ts`; shared `errors.ts`; web
      `ayarlar/reset-data.tsx`, `panel/page.tsx`. Testler: `tenant-reset.test.ts` 23 → 26 (tedarikçi
      fiyat geçmişi birebir korunuyor; girişteki hata kalan hakkı düşürüyor; 15 dk kilit, kilitliyken
      süre uzamıyor, süre dolunca yeniden deneme, sahte `Date` ile) ve kilit testinde kalan hak
      4→1 ve kilit metni; `rate-limit.test.ts` 15 dk e-posta kilidi, değişmeyen adres eğrisi;
      `errors.test.ts` +2; web `actions.test.ts` iki satırlı metin; e2e `t257-veri-temizleme` kalan
      hak, ağ hatası (`page.route` ile kesilen POST), başarı bildirimi ve yenilemede yokluğu.
    - `dogrula` (yalnız `stok_test_core`, `stok_test_web`; dosyalar yedekten aynı SHA-256 ile geri
      kondu): kalan hakkın kaldırılması core 2 + web 1 kırmızı; kilit kodu dönüşümünün kaldırılması
      2; kilit tabanını 60 sn'ye döndürmek 7; pencereyi 60 dk'ya döndürmek 4 (2026-12-13).
      Başarı işaretinin silinmemesi mutasyonu E2E ile (aşağıdaki kapılar).
    - Kapılar (2026-12-13, pencere revizyonundan sonra; kullanıcı onayıyla 3101 PID 8856 durduruldu):
      typecheck yeşil; lint 332 dosya 0 hata; drift "No schema changes", dosya yok; `git diff
      --check` temiz. Tam `pnpm test` (00:15 başladı, T122 penceresi içinde): shared 115/115, db
      327/327, core 1.173/1.177; dört kırmızı bilinen: T207 zaman aşımı, T122 kasa açığı ×2 (cron,
      `TZ=UTC` ile `cron.test.ts` 20/20), T273 "deneme hakkı bitince" 30 sn zaman aşımı (tek başına
      geçti). `pnpm -r` core'da durduğu için web ayrı koşuldu: 224/224. T207 120 sn sınırla 2/2 (33 sn).
      Web build yeşil. Tam E2E yeni izole `stok_test_e2e_t257ek`'te (oid 669960, sistem kimliği
      7698449410655236131, 24 migration, demo seed'i; port 3000, `E2E_IZOLE_DB=1`): 107/107, 7,2 dk.
    - E2E `dogrula` (başarı işaretinin silinmesi kaldırıldı): ilk sürümde test YEŞİL kaldı; "bildirim
      yok" denetimi hydration'dan önce geçiyordu. Test güçlendirildi: işaretin depodan silindiği
      `expect.poll` ile, yenilemeden sonra `networkidle` beklenip durum bölgesinde bildirim yok.
      Mutasyonla kırmızı (depo denetimi: işaret kaldı); depo denetimi çıkarılınca arayüz denetimi de
      tek başına kırmızı (`Expected 0, Received 1`). Spec ve bileşen yedekten aynı SHA-256 ile geri
      kondu. Nihai build `RVTXh58ZfMo0T3SFUeukz`; T257 E2E 2/2. Tam E2E güçlendirmeden önceki
      spec'le koştu; spec yalnız bu testin son adımında değişti.
    - Manuel kabul ortamı yeniden açıldı (2026-12-13, mevcut başlatıcı, terminal sekmesi): yalnız
      `127.0.0.1:3101` (PID 3316), `/giris` HTTP 200, sayfa nihai BUILD_ID'yi taşıyor; başlatıcı
      doğrulaması `stok_test_t257` oid 656224, sistem kimliği 7698449410655236131, 24 migration,
      bekleyen iş 0, SMTP ve `CRON_SECRET` boş; `/api/cron` iş çalıştırmadan 500 (`route.ts:92-97`).
      Veri (salt okunur sayım): 2 işletme, 27 kullanıcı, 1.042 ürün, 5.357 hareket, 2 temizlik kaydı
      (son 2026-12-12 19:46 UTC). Yeniden manuel kabule hazır.
  - Ek manuel kabul (2026-12-13, kullanıcı bildirimi): **GO, 5/5**, arayüz kabul edildi. Yanlış
    parolada "Kalan deneme hakkınız: 4"; parola alanı ve kutucuk sıfırlandı; doğru parolayla
    temizlik yapıldı; panelde doğru işletme adıyla başarı bildirimi; yenilemede bildirim yok.
  - Nihai veri doğrulaması (2026-12-13, bu oturumda, `stok_test_t257` oid 656224, salt okunur
    transaction; kanıt özeti `C:\stok-yedek\manuel-kabul\kanit-t257\ozet.sql` ile):
    - Son temizlik `0c362f61…` 2026-12-12 22:38:41 UTC, Demir Hırdavat, `admin@demir.example`;
      sayım: 1 ürün, 1 hareket, 1 stok satırı, 1 ürün değişikliği (kabul öncesi eklenen veri);
      Demir'in temizlik kaydı 3.
    - Demir'de silinmesi gereken tablolar boş (ürün, barkod, hareket, projeksiyon, depo, konum,
      fiyat ve ürün değişiklik geçmişi, aktarım). Korunan: kullanıcılar (2) ve tedarikçi (1)
      özetleri hazırlık sonrası özetle aynı; tedarikçi kataloğu 2 satır, yalnız eşleşme çözüldü
      (`product_id` boş, `UNMATCHED`; K2); işletme satırı duruyor.
    - Yılmaz Kırtasiye: 12 tablonun satır sayısı ve içerik özeti (md5) hazırlık sonrası özetle
      birebir (`ozet-1-hazirlik-sonrasi.txt`).
    - Defter-projeksiyon farkı: iki işletmede 0 satır.
    - `auth_attempts` boş: kabuldeki yanlış parola sayaç satırı yazdı, doğru parola onu sildi.
      Satırı silen öteki yol `auth_prune_attempts` yalnız cron'dan çağrılıyor; bu ortamda cron kapalı.
    - Mutasyon yedekleri: `rate-limit.ts`, `tenant-reset.ts`, `reset-data.tsx`, T257 spec'i
      yedekleriyle bayt bayt aynı; diff'te `.only`, `.skip`, mutasyon kalıntısı yok.
  - Neden: kullanıcı isteği; T256'dan sonraki iş (2026-11-28).
  - Kapsam (kullanıcı kararı 2026-11-28): K1-A fiziksel silme (INV-2/DAT-10'un tek istisnası,
    `DAT-30`, ADR-010), K2 tedarikçiler kalır ve eşleşmeler çözülür, K3 `tenant_resets` kaydı, K4
    işlenmekte olan aktarım varken ret, K5 konumlar silinir. Güvenlik ekleri: istisna taklit
    edilemez (rol, oturum değişkeni değil), aynı işletmenin yazmaları sıralanır, öteki işletmeler
    etkilenmez, SECURITY DEFINER yetkileri ve search_path doğrulanır, sunucuda yetki ve onay,
    geri alınamazlık açıkça söylenir.
  - Durum (2026-11-28): `632fe6e` + `ac6cfeb`, CI #161 yeşil (1.591/1.591 test, E2E 60/60);
    #160 yalnız yeni E2E'nin kurulumunda kırmızıydı ("Invalid URL": demo yolu işinde
    `MIGRATION_DATABASE_URL` Playwright sürecine gelmiyordu; kök `.env` dotenv ile yükleniyor).
    Kullanıcı kabulü bekliyor. Migration 0019 (`stok_reset` rolü,
    `tenant_resets`, defter tetikleyicisi istisnası, `tenant_reset_data`); core `resetTenantData`,
    izin `data:reset`; Ayarlar'da yalnız yöneticiye bölüm ve modal onay. Ayrıntı F-17, S23.
    - Testler: `tenant-reset.test.ts` 14 (temizlik ve korunanlar, öteki işletme aynı, panel sıfır,
      aynı stok koduyla yeniden kurulum; çalışan ve onaysız ret; RUNNING ret; commit edilmemiş ürün
      ve hareket kalmıyor; bekleyen ürün oluşturma temizlikten sonra sıralanıyor, öteki işletme
      beklemiyor; PREVIEWED aktarım RUNNING'e geçemiyor; onayın commit anıyla yarış; uygulama ve
      sahip rolüyle DELETE reddi; bağlamsız çağrı; `tenant_resets` yazılamıyor; fonksiyon sahibi,
      SECURITY DEFINER, search_path, ACL; rol bayrakları); web `ayarlar/actions.test.ts` 2; e2e
      `t257-veri-temizleme` 2 (kendi açtığı işletmede: çalışan bölümü görmüyor; kutucuk
      işaretlenmeden silme pasif, vazgeç siliyor değil, onayla silince panel sıfır); rol matrisi +1
      satır; `rls.test.ts` politika listesi; `wipe-guard.ts` bilinen rol ve tablo listeleri.
    - `dogrula` (yalnız `stok_test_core`): işletme satırı kilidi → 2 kırmızı; aktarım kaydı kilidi
      → 1 (ilk denemede yeşil kaldı; onayın commit anıyla yarışan test eklendi, sonra kırmızı);
      tetikleyici rol koşulu → 1; RUNNING reddi → 1; yetki → 1; sunucu onayı → 1. Geri konunca
      14/14; dosyalar yedekle birebir aynı.
    - Kritik diff incelemesi (commit öncesi) bulgusu ve düzeltmesi: `search_path`'te `pg_temp`
      yazılı değildi; PostgreSQL tabloları önce oturumun geçici şemasında aradığı için `stok_app`
      (TEMPORARY yetkisi var) aynı adlı geçici tabloyla kilidi atlatıp silmeyi yarım bırakabilirdi.
      `pg_temp` sona eklendi; test eklendi (geçici `tenants`, `current_stock`, `products` ile çağrı
      yine her şeyi siliyor). `dogrula`: `pg_temp` kaldırılınca 2 kırmızı; geri konunca 15/15.
    - Kapılar: typecheck, lint (proje klasörleri), drift "No schema changes", web build yeşil;
      `pnpm test` shared 109, db 327, core 953/954 (T207 zaman aşımı, 120 sn ile yeşil), web 198;
      E2E izole DB'de (`stok_test_e2e_t257`, port 3100) 60/60. Performans ölçümü yapılmadı.
    - Bulunan ve düzeltilen: `db:reset` kapısı (`wipe-guard.ts`) yeni rolü ve tabloyu tanımadığı
      için reddediyordu (7 test kırmızı); listeler güncellendi.
  - Canlı (2026-11-29, kullanıcı bildirimi): PR #25 ile `main`'de ve Lightsail'de (`94e0f3d`).
    Migration 0019 başarılı; veritabanı rol ve fonksiyon güvenlik kontrolleri başarılı. Tüm
    Verileri Temizle ekranı canlıda görüntülendi; temizliğin canlıda çalıştırıldığı bildirilmedi.
    Manuel kabul ertelendi (kullanıcı kararı 2026-11-29); görev açık.
  - Kaynak: kullanıcı isteği, 2026-11-28.
- [x] **T268 (P1)** - güvenlik - **`unzipper` Zip Slip açığı (GHSA-2756-j7rr-9464 / CVE-2026-59972) CI güvenlik kapısını kırıyor**
  - Kapanış (2026-12-08): `20c502e` (`development`). CI #193 (çalışma `48042625331`) "Üretim
    bağımlılık denetimi (bloklayıcı)" ve "Bağımlılık denetimi" adımları yeşil, yüksek/kritik 0;
    CI #195 (çalışma `48047750915`, `331ee34`) üç işiyle yeşil. `main`'de ve canlıda yok;
    düzeltme normal yayınla gider. Açık kalanlar T269'da.
  - Neden: kayıt 2026-12-07 22:12 UTC'de yayımlandı (high, CVSS 8.1; `unzipper` ≤ 0.12.3, `Extract`
    ve `Open`). `packages/core > exceljs@4.4.0 > unzipper@0.10.14`. CI #192 (`e76add1`) yalnız
    "Üretim bağımlılık denetimi (bloklayıcı)" adımında kırmızıydı; `SEC-15` gereği `main`'e
    birleştirme duruyordu. `main` ve canlı (`94e0f3d`) eski sürümü taşıyor.
  - Gerçek etki: uygulama açık olan yolu çalıştırmıyor. `exceljs` `unzipper`'ı yalnız akışlı
    okuyucuda (`Parse`) kullanıyor; uygulama `xlsx.load` (JSZip) ve `writeBuffer` kullanıyor,
    arşivi diske açmıyor. Canlıda acil dağıtım gerekmiyor.
  - BUILD (2026-12-08): `pnpm-workspace.yaml`'da `exceljs>unzipper` kesin `0.12.5` override
    (`SEC-15`). `exceljs` güncellemesi yok: son kararlı 4.4.0, ön sürüm de açık aralıkta. Lockfile
    farkı yalnız `unzipper` alt ağacı (6 paket geldi, 13 çıktı; başka sürüm değişmedi). 0.12.5
    `Open.s3_v3` içinde bildirmediği `@aws-sdk/client-s3`'ü istiyor ve Turbopack derlemesi
    "Module not found" ile duruyordu: `next.config.ts` `turbopack.resolveAlias` ile açık hata
    veren yer tutucuya yönlendirildi (`apps/web/src/server/aws-sdk-s3-unavailable.ts`). AWS SDK
    eklenmedi; uygulamada başka AWS kullanımı yok.
  - Doğrulama (yerel, 2026-12-08): `pnpm why unzipper` yalnız 0.12.5; frozen lockfile kurulumu
    başarılı; `pnpm audit --prod --audit-level=high` ve `pnpm audit --audit-level=high` çıkış 0,
    yüksek/kritik 0. Lint 320 dosya 0 hata, typecheck temiz, drift "No schema changes", derleme
    temiz ve uyarısız. shared 110/110, db 327/327, core 1.046/1.047 (tek kırmızı T207 zaman
    aşımı; `excel`, `import`, `receipt-import`, `inventory-*`, `column-mapping`, `supplier-feed`
    dosyaları yeşil), web 222/222. Tam E2E taze izole `stok_test_e2e_t268`'de 89/89 (T229 7/7,
    rapor indirme testleri dahil). Betikle: yer tutucunun iki sınıfı açık hata veriyor; ExcelJS
    yazıp okuyor; `unzipper.Parse({ forceStream })` 0.12.5 arşiv girişlerini okuyor.
  - Docker: üretim imajı (`--target runtime`) temiz bağlamdan (`HEAD` + dört değişen dosya)
    derlendi; izole veritabanına bağlı çalıştı (`/giris` ve `/api/v1/health` 200); aktarım, envanter
    ve T229 testlerinden 7'si imaja karşı 7/7; imajda yalnız `unzipper@0.12.5`, AWS SDK yok;
    konteyner günlüğünde hata yok.
  - CI: #193'te (`20c502e`) güvenlik kapısı geçti, birim testleri 1.706/1.706; koşu yine de
    kırmızıydı, sebep T268 değil (T226 E2E testindeki seçici hatası, T226 kaydında). #195'te
    (`331ee34`) üç iş yeşil: üretimde 2, genelde 3 orta seviye bulgu, yüksek/kritik 0.
  - Kalan: orta seviye bulgular `uuid`, `glob` (`exceljs` üzerinden, üretim) ve `esbuild`
    (geliştirme) duruyor (`SEC-15`). `exceljs`'in kendi akışlı okuyucusu, kendi yazdığı dosyada
    giriş sırası yüzünden hata veriyor (sayfa `workbook.xml`'den önce); `unzipper`'dan bağımsız,
    uygulama kullanmıyor; 0.10.14 ile karşılaştırılmadı (T269). `glob` bulgusunun
    uygulanabilirliği incelenmedi (T269). Yerelde pnpm 11.0.8 `pnpm install`
    override değişikliğini görmedi ("Already up to date"); lockfile
    `--config.optimistic-repeat-install=false` ile yenilendi, temiz kurulum (CI, Docker) etkilenmiyor.
    Override kalıcı görünüyor: `exceljs` 2023'ten beri kararlı sürüm çıkarmadı.
  - Kaldırma koşulu: `SEC-15`.
  - Kaynak: CI #192, 2026-12-08.

- [x] **T204 (P2)** - güvenlik - **Web eylemleri ham hatayı logluyor; Drizzle hata mesajı sorgu parametrelerini (fiyat, barkod) taşıyor**
  - Neden: beklenmeyen bir veritabanı hatasında Drizzle'ın hata mesajı `Failed query: …` ile
    birlikte `params: [...]` satırını da içeriyor. `console.error('[import action]', err)` gibi
    ham hata loglayan bir eylem, içe aktarılan alış/satış fiyatlarını ve barkodları stdout'a, oradan
    log toplayıcıya yazar. `PROJECT_BRAIN` §12.7 ve `observability.ts` "fiyat ve barkod loglanmaz"
    diyor; INV-10'un log yolu bu durumda açık.
  - Kanıt: T200 1a'da `dogrula` sırasında fark filtresi kaldırılınca `suppliers.test.ts` hata
    çıktısında `params: [{"supplier_code":"A","barcode":"sup-P-1-U",…,"price":"9.0000",…}]`
    görüldü (2026-10-19). Ham hata loglayan yerler: `apps/web/src/app/(panel)/urunler/aktar/actions.ts:45`,
    `hareket/phone-scan-actions.ts:35`, `server/export.ts:26`, `server/form.ts` (`errorQuery`), `server/http.ts:35`.
    Hangisinin fiyat taşıyan sorguya ulaştığı tek tek doğrulanmadı.
  - Yapılacak: beklenmeyen hatada yalnız SQLSTATE/constraint ve hata sınıfı loglanır
    (`pgErrorCode`, `pgConstraint`).
  - İlerleme (T200 1b, 2026-10-20): tedarikçi eylemleri bu kuralla yazıldı
    (`server/safe-log.ts` `logUnexpected`, `server/form.ts` `safeErrorQuery`; `safe-log.test.ts`,
    `dogrula` ile kırmızısı görüldü). PostgreSQL'in "Failing row contains (…)" ayrıntısı da satır
    değerlerini taşıyor; testte o da var. Kalan ham yerler yukarıdakiler; `errorQuery` öteki
    sayfaların formlarında hâlâ ham yazıyor.
  - Kapandı (2026-11-27): `5d64af7`, CI #147 yeşil (üç iş; shared 109, db 327, core 858, web 194).
    O tarihte `main`'de ve Lightsail'de yoktu; 2026-11-29'da PR #25 ile ikisinde de (`94e0f3d`,
    kullanıcı bildirimi). `urunler/aktar` zaten `guarded` →
    `logUnexpected` kullanıyordu. Kalan dört yol `logUnexpected`'e bağlandı: `errorQuery`
    (18 form çağrısı), `errorResponse` (API uçları), `exportPlanFor`, telefon tarama `fail`.
    Kullanıcı çıktıları aynı (`hata=SERVER_ERROR`, 500 gövdesi, Türkçe metinler). Cron yanıtındaki
    kiracı hatası artık `AppError` kodu ya da sınıf + SQLSTATE + constraint (`cron.ts`
    `tenantErrorSummary`). `mail.ts`: `MAIL_DELIVERY_FAILED` mesajı ve ayrıntısı alıcı adresi
    taşımıyor (yalnız SMTP kodu, yanıt kodu, reddedilen sayısı); `logServerFault` ve `failJob` bu
    hatayı yazıyordu. Özet yığın ve ham mesaj içermiyor (K2-A).
  - Kanıt: `safe-log.test.ts` gerçek PostgreSQL hatası (`stok_test_web`, 22P02 önkoşulu, ham hatada
    işaretleyiciler var) `errorQuery` ve `errorResponse`'tan geçince logda değer ve `Failed query`
    yok; kaynak taraması (`console.error` yalnız `safe-log.ts`, `logServerFault`, `instrumentation.ts`);
    `cron.test.ts` gerçek parametreli 22P02 hatasında yanıt gövdesinde değer yok; `mail.test.ts`
    süreç içi SMTP sunucusuyla iki red yolunda adres yok. `dogrula`: `errorQuery`, `errorResponse`,
    `cron.ts` ve `mail.ts` eski hale döndürülünce 6 test kırmızı; hepsi geri kondu.
  - Kapsam dışı (K1-A, K3-A): T250 (Next.js'in yakalanmamış hata logu), T251 (`failJob` DB
    sütunu), T252 (`seed.ts` CLI).
  - Bağlı: S7, INV-10, T200, T250, T251, T252.
  - Doğrula: kayıtta DB hatası üreten bir test, log yazıcısında fiyat ve barkod geçmediğini sınar
    (karşılandı, yukarıdaki kanıt); CI yeşil (karşılandı, CI #147).
  - Kaynak: T200 Dilim 1a, `dogrula`, 2026-10-19.

- [x] **T232 (P1)** - web - **Ürün detayından manuel stok/sayım düzeltmesi yok; tek ürünün miktarı yalnız dosyayla düzeltilebiliyor**
  - Neden: sayılan miktarı tek ürün için girmenin yolu yoktu; `COUNT_ADJUST` yalnız envanter
    dosyasından yazılıyordu, kullanıcı "Diğer giriş/çıkış"la sayım farkını sıradan harekete karıştırıyordu.
  - Kapandı (2026-11-05, kullanıcı kabulü): ürün sayfasında "Stoğu düzelt (sayım)" (`PRD-20`); kapı
    `DAT-24`, deposuz işletmede hedef toplam stok. Kanıt: `depots.test.ts` "deposuz envanter düzeltmesi"
    (eski miktarla red, çift gönderimde tek hareket, fark 0 ve çalışan reddi, depolu işletmede boş depo
    reddi, depo oluşturmayla yarışta çift sayım yok); `dogrula`: boş depo koruması, atanmamış stok
    kontrolü ve beklenen miktar karşılaştırması kaldırılınca ilgili testler kırmızı; E2E
    `t232-stok-duzeltme.spec.ts` (depolu kısım izole veritabanında ve CI'da). Manuel kabul testi
    (kullanıcı, izole `stok_test_e2e_t232`, 2026-11-05): U1–U6 ve U8–U10 geçti; isteğe bağlı U7
    (hızlı çift tıklama) yapılmadı, çift gönderim yalnız otomatik testle kanıtlı.
  - Açık kalan: depolu işletmede atanmamış stoklu üründe düzeltme kapalı; depoya atama T223.
  - Kaynak: Faz 0 durum analizi ve kullanıcı testi, 2026-10-31.

- [x] **T195 (P3)** - altyapı - **`wait-for-db.mjs` imajın geçici init sunucusunu "hazır" sayabilir**
  - Neden: Docker kipinde betik kapsayıcının içinden `pg_isready` (Unix soketi) ve host'tan TCP
    portuna bakıyor. Taze volume'de imajın `docker-entrypoint.sh`'ı `db/init/*.sql`'i
    `listen_addresses=''` ile yalnız sokette dinleyen geçici bir sunucuda koşturuyor: bu sırada
    `pg_isready` "hazır" diyor, Linux'ta `docker-proxy` de portu arkasında dinleyen olmadan kabul
    ediyor. Betik bu pencerede dönerse ardından koşan `migrate` geçici sunucunun kapanmasına denk
    gelip `ECONNRESET` ya da `57P03` alabilir.
  - Kanıt: CI #72 (`backup.test.ts`, migration'da `ECONNRESET`; `1e47741` yalnız o testte `SELECT 1`
    kapısıyla kapattı) ve CI #113 ilk denemesi (`db-reset.test.ts:204`, `CREATE SCHEMA IF NOT EXISTS
    "drizzle"`'da `read ECONNRESET`; aynı ağaç main CI #112'de yeşil; kullanıcının GitHub günlüğü
    doğrulaması, 2026-11-04).
  - Bağlı: `db:up`, `db:reset` (volume yeniden kurulunca), `scripts/demo.mjs`, `db-reset.test.ts`;
    WS-1.4 tatbikatı taze kümede bekleyecekse o da. Arşivdeki T59 (kapalı) açık port biçimini kapatmıştı.
  - Kapandı (2026-11-04): Docker kipinde `pg_isready -h 127.0.0.1` (TCP; geçici init sunucusu TCP
    açmıyor), üretim compose'unun sağlık kontrolüyle aynı kural. Kanıt: `wait-for-db.test.ts` izole
    projede init'i `pg_sleep(8)` ile uzatıp betik döndüğü an tek TCP sorgusuyla init sonrasını
    sınıyor (belirlenimci); `dogrula`: `-h` kaldırılınca kırmızı (`the database system is starting
    up`, Windows Docker Desktop'ta da). Bilerek değişmeyenler (kullanıcı kararı): `backup.test.ts`'teki
    `waitForQuery` korunuyor; geliştirme `docker-compose.yml` sağlık kontrolü hâlâ soketten soruyor
    (hiçbir betik o durumu beklemiyor, bugün etkisiz; hizalanması ayrı iş).
  - Canlı (2026-11-05, kullanıcı bildirimi): düzeltme `7f04c2d` ile Lightsail'de; konteynerler
    healthy. Değişen betik yalnız geliştirme ve CI yolunda koşuyor; üretim compose kendi sağlık
    kontrolünü kullanıyor. Bu yüzden canlıda ayrıca doğrulanacak davranış yok.
  - Kaynak: WS-1.3a CI #72 analizi, 2026-10-16; CI #113, 2026-11-04.

- [x] **T228 (P2)** - import - **Ürün aktarımında barkodu isteğe bağlı yapmak: barkodsuz yeni satırın Açılış Stoğu sessizce düşüyor**
  - Neden: bugün ürün aktarımı barkodsuz yeni satırı hata yapıyor (`import.ts`). Kural kalkarsa
    fiyatı olan barkodsuz yeni satırda devir yazılmadan ve hatasız geçer: devir planı tekli
    barkod istiyor, yeni satırda barkod boşsa ne plan ne satır hatası oluşuyor (`import.ts`,
    `openingBarcode` kontrolü).
  - Kapsam: devir ürün kimliğiyle (`DAT-22`) yazılmalı ya da açıkça raporlanmalı; ardından
    barkod zorunluluğu kalkar (`PRD-19`). CEO-4 gereği bu çözülene kadar ertelendi.
  - Bağlı: T177, `DAT-18`, `PRD-19`.
  - Doğrula: barkodsuz yeni satırın devri ya yazılıyor ya da satır sonucunda görünüyor; sessiz
    kayıp yok.
  - Kapandı (2026-11-04): barkod zorunluluğu kalktı; tekli barkodu olmayan üründe devir ürün
    kimliğiyle yazılıyor (`import.ts`, `writeOpening`). Barkodsuz satırda Barkod Türü ya da Koli İçi
    Adet doluysa satır hata. Kanıt: `opening-import.test.ts` "T228" bloğu (barkod sütunu olmayan CSV
    ve XLSX dahil); `dogrula` üç korumayı kaldırınca 8, 8 ve 2 test kırmızı. Manuel kabul testi
    (kullanıcı, yerel demo, 2026-11-04): barkodsuz ürün oluştu, devir 7 adet yazıldı, aynı dosyanın
    tekrarı ikinci devir yazmadı, stok koduyla 2 adet çıkış 7 → 5.
  - Canlı UAT (kullanıcı, Lightsail, `7f04c2d`, 2026-11-05): barkodlu ve barkodsuz iki ürün
    aktarıldı, açılış stoğu 2 adet. Aynı CSV'nin tekrarı yeni ürün ve mükerrer devir üretmedi; stok
    2 adette kaldı. Test ürünleri temizlenmedi (T238).
  - Kaynak: CEO Review bulgu 4 ve CEO-4, 2026-10-27; 30 Ekim 2026 ERP testi (3.541 barkodsuz satır).

- [x] **T218 (P1)** - core - **Çok depo Dilim 2: envanter dosyası aktarımı ve ilk kurulum (arayüz yok)**
  - Neden: `PRD-18`'in dosya hattı yok. Dilim 1'in kapısı (`DAT-24`) ve aktarım bağlantısı
    (`DAT-25`) hazır, ama onları çağıran üretim yolu yok; depo açan bir yol da yok.
  - Kapsam (onaylı PLAN, CEO ve ENG kararları 2026-10-27): T171 hattına ikinci aktarım türü
    (`import_runs.kind`) ve sunucuda hesaplanan içerik parmak izi; sütunlar `Malzeme Kodu`,
    `Envanter Miktarı`, `Ambar` her satırda, yeni üründe ayrıca `Malzeme Açıklaması` ve tanınan
    `Birim`; diğer sütunlar "okunmadı" (fiyat sütunları sunucuya gitmez). Birim eş adları `AD`,
    `LT`, `MT` (ENG-2) ve `import.ts`'teki "AD tanınıyor" yorumunun düzeltilmesi. Satır türleri:
    değişecek (eski → yeni), değişmeyecek, yeni ürün, yeni depo, hata, belirsiz eşleşme (ne
    eşleştirilir ne oluşturulur), depoya atama bekliyor (yalnız o satır; dosyanın geri kalanı
    işlenir). Boş miktar, boş `Ambar` ve negatif miktar satır hatası (CEO-6). Yeni ürün stok kodu
    başına bir kez, barkodsuz ve fiyatsız; yeni depo eşzamanlı açılışa dayanıklı. Fark hareketi
    `createMovement`'ın `inventory` seçeneğiyle, anahtar aktarım + satırdan, `import_run_id` dolu;
    kilit altındaki uyuşmazlık satırı `Çakışma` yapar. "Bu yeni bir sayım" onayı sunucuda zorunlu;
    son yüklenen dosyanın adı ve tarihi; envanter aktarım başlıkları 30 günlük temizlikte
    korunur. Ürün aktarımında birden çok depolu işletmede devrin `DEPOT_REQUIRED` mesajı
    kullanıcıyı Envanteri Güncelle'ye yönlendirmeli. Kesinti doğrulaması T171'deki gibi.
  - Bağlı: T217, T171 (hat), T219, T155; `PRD-18`, `DAT-24`, `DAT-25`, `ARC-15`, `DAT-20`.
  - Doğrula: taze kiracıda tek dosya ürün, depo ve stokları oluşturuyor; kısmi depo dosyası
    diğer depoları koruyor; dosyada olmayan ürün değişmiyor; belirsiz eşleşme işlenmiyor; fiyat
    hiçbir yere yazılmıyor. `dogrula`: aynı aktarımın tekrarında 0 yeni hareket, önizleme ile onay
    arası çakışma, atanmamış stoklu ürünün atlanması, yeni ürünün bir kez oluşması, boş miktar ve
    boş Ambar, sunucudaki aynı içerik onayı. Parçanın ortasında kesinti. Süre ölçümü (T171'den
    sonraki hat için ölçülmedi).
  - Risk: ilk depo bu dilimle açılır: demo kiracısında depo açılmamalı, kabul testi taze kiracıda
    (`pnpm tenant:create`).
  - Kapanış (2026-11-03): kod `a09157d`, CI #90 yeşil (ikinci denemede); commit mesajına göre
    1.305 test ve `dogrula` ile dokuz koruma. Manuel kabul testi (kullanıcı bildirimi ve ekran
    görüntüleri, izole `stok_uat`, taze sentetik kiracı): U1–U5 ve U12 geçti (ilk kurulum, kısmi
    depo dosyası, aynı içerik onayı, satır hataları, `Çakışma`, ürün aktarımında `DEPOT_REQUIRED`
    yönlendirmesi); UAT sonunda 22.006 üründe defter = projeksiyon, 0 tutarsızlık. Parçanın
    ortasında kesinti manuel denenmedi; kanıtı otomatik test (`inventory-runs.test.ts`, "tekrar ve
    kesinti"). Envanter hattının süresi ölçülmedi: T235. Bulgular T234, T237.
  - Kaynak: depo bazlı envanter PLAN'ı, CEO ve Engineering Review, 2026-10-27.
- [x] **T219 (P1)** - web - **Çok depo Dilim 3: Envanteri Güncelle ekranı ve ürün sayfasında depo dağılımı**
  - Neden: T218 arayüzsüz; kullanıcı dosyayı yükleyemez ve bir deponun güncellenmesinden sonra
    diğerlerinin değişmediğini ekranda göremez (stok listesi yalnız toplamı gösteriyor).
  - Kapsam: Stok menüsünde yeni ekran (yalnız yönetici): yükleme → sütun tablosu → depo listesi
    → önizleme → onay ("Bu yeni bir sayım" ek onayı) → ilerleme → rapor; mevcut sihirbazın
    iskeleti, kopyası değil. Dosyada olmayan ürünlerin stoğunun değişmeyeceğini söyleyen metin
    (CEO-7); boş dosya ya da hepsi hatalı durumu. Ürün sayfasında salt okunur, depo bazında miktar
    bölümü (CEO-2; kapsamlı ürün sayfası ya da depo yönetim ekranı yok; "Depoya atama bekliyor"
    rozeti T221). `DEPOT_REQUIRED` mesajı ve Cuma test notu: birden çok depolu işletmede manuel
    hareket Dilim 4'e kadar çalışmıyor.
  - Bağlı: T218 (önkoşul), T217, T150 (E2E demo veritabanına yazıyor).
  - Doğrula: Playwright, sentetik dosyayla, izole veritabanı ve portta; çalışan ekranı açamıyor.
  - Kapanış (2026-11-03): kod `f9a8bef`, CI #91 yeşil; commit mesajına göre izole Playwright
    33/33 (`t219-envanter`). Manuel kabul testi (kullanıcı bildirimi, `stok_uat`): U1–U6 geçti
    (ekran akışı, depo dağılımı, "dosyada olmayan değişmez" metni, çalışanın ekranı ve fiyat
    türevi değeri görmemesi). Bulgu: ekrandaki eski depo uyarısı T237.
  - Kaynak: depo bazlı envanter PLAN'ı ve CEO Review, 2026-10-27.
- [x] **T220 (P1)** - web - **Çok depo Dilim 4: manuel harekette depo seçimi, Atanmamış Stok ve barkodsuz ürün seçimi**
  - Neden: hareket formunda depo alanı yok. Bir işletmede birden çok depo açılınca manuel hareket
    `DEPOT_REQUIRED` ile reddedilir; deposu bilinmeyen eski stoktan çıkış yapılamaz; barkodsuz
    ürüne manuel hareket girilemez.
  - Kapsam: hareket formunda depo seçimi (tek depo önceden seçili); A1: çıkışta "Atanmamış Stok"
    kaynağı (sunucu kuralı + arayüz; gerçek depo değil, yalnız mevcut atanmamış miktardan, açık
    seçimle, girişte yok; `PRD-17`); ürün sayfasından `urunId` ile harekete geçiş; ürün formunda
    barkodun isteğe bağlı olması (`PRD-19`). `LAST_BARCODE` ("ürünün son barkodu kaldırılamaz")
    kuralı ve onun eskiyen yorumları gözden geçirilir (`errors.ts`, `products.ts`,
    `products.test.ts`: "barkodsuz ürün okutulamaz" artık tam doğru değil).
  - Bağlı: T217 (önkoşul), T177, T218 (depo açan yol); `DAT-22`, `DAT-23`.
  - Doğrula: satış yalnız seçilen depoyu azaltıyor; depoda yetmeyen miktar açık mesajla
    reddediliyor; Atanmamış Stok'tan atanmamış miktarı aşan çıkış reddediliyor (`dogrula`).
  - Kapanış (2026-11-03): kod `1b759a6`, CI #93 yeşil; depo seçimi, Atanmamış Stok
    (`fromUnassigned`), `?urunId=` ile hareket, ürün formunda isteğe bağlı barkod, `LAST_BARCODE`
    kaldırıldı. Commit mesajına göre izole Playwright 38/38 (`t220-depo-hareket`). Manuel kabul
    testi (kullanıcı bildirimi, `stok_uat`): U0 ve U7–U9 geçti (yalnız seçilen depo azalıyor,
    depoda yetmeyen ve atanmamış miktarı aşan çıkış reddediliyor, barkodsuz ürün ve ürün
    kimliğiyle hareket). Sapma: girişte Atanmamış Stok seçeneği görünüyor, sunucu reddediyor (T236).
  - Kaynak: depo bazlı envanter PLAN'ı, A1/A2 ve CEO-3, 2026-10-27.

- [x] **T217 (P1)** - core - **Çok depo Dilim 1: depo modeli ve depo farkındalıklı hareket kapısı (arayüz yok)**
  - Kapsam: migration 0014 (yalnız ekleme): `depots` (FORCE RLS, `tenant_isolation`, `name_key`
    tekil, ad CHECK), `stock_movements.depot_id` ve `import_run_id` (kiracıyla birleşik FK),
    `import_runs (tenant_id, id)` tekil indeksi. `createMovement`: barkod ya da ürün kimliği,
    depo kuralı (0 / 1 / 2+ depo, `DEPOT_REQUIRED`), toplamdan sonra depo bazlı yetersiz stok,
    sunucuya özel envanter seçeneği (`count:approve`, işaret sunucuda, `STOCK_CHANGED`).
    Barkodsuz ürün çekirdekte. Temizlik deftere bağlı aktarım kaydını atlıyor. Kararlar `DAT-21`–
    `DAT-25`, ADR-008.
  - Kapanış (2026-10-27): `50b6dd9`, CI #88 (3/3 iş yeşil). Yerel: lint, typecheck, test
    **1.284/1.284** (shared 83, db 326, core 688, web 187; gerçek PostgreSQL), drift "No schema
    changes", web build; arayüz değişmediği için E2E yok. `depots.test.ts` 28 test. `dogrula`
    (yalnız `stok_test_*`): `count:approve`, depo kiracı filtresi + `depots` RLS (yalnız filtre
    kaldırılınca FORCE RLS koruyor), depo bazlı yetersiz stok, beklenen depo miktarı (kilit
    testi dahil), atanmamış stok, `DEPOT_REQUIRED`, işaretin ters çevrilmesi, temizlikteki
    `NOT EXISTS` kaldırılınca testler kırmızı yandı; ürün kimliği yolunda kiracı filtresi
    kaldırılınca `products` RLS koruyor (yeşil, `rls.test.ts` kanıtlıyor).
  - Devredilen: T218–T229; T177 kısmen.

- [x] **T196 (P2)** - operasyon - **CLI, junction/symlink içeren ya da uzantısız yoldan çağrılınca hiçbir şey yapmadan 0 dönüyordu**
  - Sorun: `backup.ts` ve `db-reset.ts` `main`'i `resolve(process.argv[1])` ile `import.meta.url`
    eşitse koşturuyordu. Node ana modülü realpath ile çözüyor, `argv[1]`'i çözmüyor. Yol bir
    junction ya da symlink içerince `node`/`tsx` ile doğrudan çağrılan `db:backup`, `--status` ve
    `db:reset` çıktısız 0 dönüyordu: yedekte "yedek var" yanılgısının sessiz biçimi (S20). Uzantısız
    çağrı da (`tsx src/backup`) aynı sonucu veriyordu: tsx yolu `.ts`'e çözüyor, `argv[1]` uzantısız
    kalıyor. CI duman adımı yalnız çıkış koduna baktığı için bunu göremezdi. pnpm üzerinden çağrı
    etkilenmiyordu: pnpm paket dizinini gerçek yola çeviriyor (ölçüldü).
  - Kapanış (2026-10-16): ortak `packages/db/src/cli-entry.ts` iki tarafı da JS `realpathSync` ile
    çözüyor; `argv[1]` yoksa modülün uzantısıyla yeniden deniyor. `cli-entry.test.ts` iki CLI'ı
    gerçek yol, bağlantı (Windows'ta junction, CI'da symlink) ve uzantısız bağlantı üzerinden
    koşuyor, içe aktarmanın CLI başlatmadığını gösteriyor. Eski kodda 3 bağlantı testi kırmızıydı
    (çıkış 0). `dogrula`: realpath kaldırılınca 4, yalnız `argv[1]` çözülünce 1, iki CLI eski
    kontrole dönünce 3, uzantı eki kaldırılınca 4, uzantı her zaman eklenince 1, dış `try`
    kaldırılınca 1 test kırmızı yandı. CI demo adımı artık başarı satırlarını da arıyor. Kaynak:
    WS-1.3a bağımsız REVIEW (Y1).

- [x] **T192 (P2)** - operasyon - **Varsayılan yedek dizini normal bir terminalde doğrulanmadı (paketli uygulama yönlendirmesi)**
  - Sorun: Claude masaüstü uygulamasının (MSIX paketi) alt süreçlerinde `%LOCALAPPDATA%` altına
    yeni yazılan klasör paketin özel `LocalCache`'ine yönleniyor; WS-1.3a'nın elle doğrulaması (W1)
    bu yüzden gerçek `%LOCALAPPDATA%\stok\yedek`'i değil paket klasörünü sınadı. Komut bunu
    "Hedef" satırında ve bir uyarıyla söylüyor (`relocationNote`).
  - Kapanış (2026-10-16): kullanıcı Claude dışındaki normal bir Windows terminalinde
    `pnpm db:backup` ve `pnpm db:backup --status`'u çalıştırdı, ikisi de beklenen sonucu verdi
    (kullanıcı bildirimi; çıktı oturuma aktarılmadı).

- [x] **T187 (P1)** - güvenlik - **Silme kapısının gösterdiği hedef ile seed'in bağlandığı hedef ayrışabiliyordu**
  - Sorun: `describeTarget` hedefi adresin ana makine, port ve yolundan okuyordu; postgres.js
    tanımadığı sorgu parametrelerini başlangıç mesajına koyuyor (`?database=` başka veritabanı,
    `?search_path=`/`?options=` başka şema), yolu çözmeden kullanıyor (`%`), port yoksa `PGPORT`'u
    alıyor. Ayrıca `search_path` veritabanı/rol ayarıyla ya da rolle aynı adlı şemayla (`"$user"`)
    değişince seed'in saydığı `tenants` ile CASCADE'in sildiği defter ayrı şemalarda olabiliyordu.
    `PGOPTIONS` postgres.js'i etkilemiyor (ölçüldü).
  - Kapanış (2026-10-13): (A) `target.ts` sorgu parametresi, `%` kodlu yol ya da
    eksik port varsa hedefi yerel saymıyor; (B) `wipe-guard.ts` bağlanılan veritabanı
    (`current_database()`) yazılan hedef değilse silmeyi reddediyor; seed'in tabloları `public`'e
    çözülmüyorsa da reddediyor (`schemaShadowed`, silinen tablo listesiyle tek kaynak); `tenant:create`
    gösterilen ile bağlanılan veritabanı ayrışınca soru sormadan duruyor.
    Test: `target.test.ts` +6, `wipe-guard.test.ts` +5, `seed-guard.test.ts` `?database=` ve
    gölge şema alt süreç testleri (her biri kontrol testiyle), yeni `tenant-create.test.ts` 3.
    `dogrula` (yalnız `stok_test_*`): A kaldırılınca B reddetti (bağlanılan ≠ gösterilen); A+B
    kaldırılınca seed gösterilen adla verilen onayla `stok_test_seeddivert`'i sildi; şema kuralı
    ya da seed'in şema ölçümü kaldırılınca pilotun `public.locations` kaydı silindi, kiracısı
    kaldı (ayrışma ölçüldü); A kapalıyken seed B'ye adresin adını verince silme oldu (B'nin
    bağlantısı gerçek); `tenant:create` kontrolü kaldırılınca araç izole veritabanına yazdı.
    Kapı: lint 199 dosya, typecheck, test 911/911, drift "No schema changes", build PASS; e2e
    koşulmadı (UI değişmedi, T150).
  - Kalan: veritabanı sahibinin `pg_catalog`'u yolda sona koyup katalog fonksiyonlarını
    gölgelemesi kapsam dışı (öyle bir aktör veriyi doğrudan silebilir); `tenant:create` şema
    gölgesi T188; rol düzeyinde `ALTER ROLE … SET search_path` (veritabanı belirtmeden) paylaşılan
    kümeyi değiştireceği için ayrıca denenmedi, aynı mekanizma `ALTER DATABASE` ve
    `ALTER ROLE … IN DATABASE` ile ölçüldü ve kontrol çözümlemeye baktığı için kaynaktan bağımsız.

- [x] **T186 (P3)** - test - **`seed-guard.test.ts`'in uzak hedef testleri yerelde gerçek bir veritabanına ulaşmıyordu**
  - Sorun: WS-1.1'den beri `127.0.0.2:5433` yerelde reddediliyor; testler korumadan değil bağlantı
    hatasından kırmızı/yeşil olabiliyordu. 1.2a'nın adsız hedef testleri de koruma bozulunca
    `postgres` veritabanına gidiyordu.
  - Kapanış (2026-10-13): test `127.0.0.2`'de bağlantı sayan bir TCP yönlendirici
    açıp test kümesine iletiyor; kontrol testi adresin `stok_test_seedguard`'a gerçekten ulaştığını
    ölçüyor; "bağlantı açmadan" sayaçla kanıtlanıyor. Seed asenkron koşuyor (`spawnSync` olay
    döngüsünü kilitleyip yönlendiriciyi durdururdu). Adsız hedef testleri `PGDATABASE` ile izole
    `stok_test_seeddivert`'e yönleniyor. Mevcut 7 testin amacı ve kontrolleri aynı; 1–2. testlere
    adres ve sayaç, hepsine `await` eklendi. `dogrula`: uzak hedef kuralı kaldırılınca seed
    `127.0.0.2` üzerinden `stok_test_seedguard`'ı GERÇEKTEN sildi (çıkış 0); bağlantı öncesi
    çağrı kaldırılınca ret mesajı aynı kaldı ama sayaç kırmızı yaktı.

- [x] **T185 (P1)** - veri - **Seed, adreste veritabanı adı yokken boş onayla demo dışı veriyi silebiliyordu**
  - Sorun: `postgresql://…:5433` gibi adsız bir adreste hedefin adı `""` oluyor ve
    `--wipe-non-demo-data=` (boş onay) bu adla eşleşiyordu. PostgreSQL adsız adreste
    kullanıcı adıyla aynı adlı veritabanına bağlandığı için silinen veritabanı adreste yazmıyordu.
  - Kapanış (WS-1.2a, 2026-10-13): kural `packages/db/src/wipe-guard.ts`'e taşındı.
    Adsız hedef bağlantı açılmadan reddediliyor; boş onay hiçbir adı onaylamıyor.
    Seed'in diğer davranışı ve mesajları aynı. Test: `wipe-guard.test.ts` 17,
    `seed-guard.test.ts` mevcut 7 değişmeden ve 2 yeni (adsız hedef). `dogrula`: adsız kapı
    kaldırılınca 7 kırmızı; boş onay kapısı da birlikte kaldırılınca eski açık `{ allowed: true }`
    olarak yeniden üretildi. RLS kapısı, ad eşleşmesi ve seed'in bağlantı öncesi çağrısı da
    ayrı ayrı kaldırılınca kırmızı yandı. Kapı: lint, typecheck, test 891/891, drift
    "No schema changes", build PASS. e2e koşulmadı (UI değişmedi, T150).

- [x] **T184 (P1)** - güvenlik - **Veritabanı portu yerel ağa ve IPv6'ya açıktı**
  - Sorun: `docker-compose.yml` `'5433:5432'` portu bütün arayüzlerde yayınlıyordu; repodaki
    varsayılan parolalarla aynı ağdaki herkes süper kullanıcı olarak bağlanabiliyordu (S19).
  - Kapanış (WS-1.1, 2026-10-13): port `'127.0.0.1:5433:5432'`,
    `.env.example` adresleri `127.0.0.1`, `wait-for-db.mjs` Docker'da host portunu da sınıyor.
    Ölçüm: önce yerel ağ IPv4'ü, iki küresel IPv6 adresi, WSL arayüzü ve `::1` açıktı; sonra
    yalnız `127.0.0.1:5433`, `::1` reddediyor, diğerleri ulaşılamıyor. Volume (oluşturma
    2026-10-08T12:40:28Z), küme kimliği ve 8 tablonun satır sayıları değişmedi; eski
    `localhost` `.env`'i ve `127.0.0.1` ile uygulama rolü bağlanıyor. `dogrula`: host kontrolü
    kaldırılınca erişilemeyen portta (5499) "hazır" dedi, geri konunca çıkış 1. Kapı: lint,
    typecheck, test 872/872, drift "No schema changes", build PASS; e2e koşulmadı (UI değişmedi, T150).
  - Kalan: varsayılan parolalar (WS-1 dışı), gerçek ikinci cihazdan deneme yapılmadı, T183.

- [x] **T173 (P1)** - export - **Excel'deki tarih-saatler UTC görünüyor**
  - Sorun: exceljs seriyi anın UTC duvar saatinden üretiyor, Excel hücresinde saat dilimi
    yok. 12:15'teki hareket 09:15, 00:30'daki ÖNCEKİ günde görünüyordu (sunucu TZ'sinden
    bağımsız; pilot laptopta da). Dosya adı damgası sunucu yerel saatine bağlıydı.
  - Kapanış (WS-C-lite, 2026-10-10): `excel.ts` `buildWorkbook` her `Date` hücresini,
    `exportFileName` damgayı `Intl` + IANA `Europe/Istanbul` duvar saatine çeviriyor;
    stok "Son Hareket", hareket "Tarih", gün sonu "Saat" kapsanıyor. Kanıt: `excel.test.ts`
    (normal, gün farkı, yıl sınırı, 2015 kışı +02, süreç TZ'si UTC/New_York/Tokyo, girdi
    değişmiyor), `exports.test.ts` gerçek PG (hücre = `created_at` + 3 sa, `listMovements`
    UTC anı aynı); `dogrula` D1–D4 kırmızıya döndü; gerçek tarayıcıda 16/16 satır.

- [x] **T174 (P1)** - export - **Hareketler ekranında tarih filtreli "Excel'e aktar" 400 dönüyor**
  - Sorun: sayfa `YYYY-MM-DD`'yi `dayStartIso`/`dayEndIso` ile sayıp "N satır" gösteriyor,
    indirme rotası aynı değeri ham şemaya veriyordu (`from: Invalid datetime`).
  - Kapanış (WS-C-lite, 2026-10-10): `apps/web/src/app/api/rapor/shared.ts` geçerli tarih-only
    değeri sayfayla aynı sınıra çeviriyor; çevrilemeyen değer ham gidip 400 almaya devam
    ediyor (validation gevşemedi). Kanıt: `shared.test.ts`, `route-authz.test.ts` (200 ve
    `xyz` → 400), E2E `faz10-fiyat.spec.ts`; `dogrula` D5 (birim, rota, E2E 400) ve D6.

- [x] **T130 (P2)** - doğrulama - **Birim hassasiyeti zorlanmıyor; çok küçük miktar 500 veriyor**
  - Sorun: "0,5 adet" kabul ediliyordu; `decimalsOf` `toString()` ile `1e-7`'yi 0 basamak
    sayıyor, değer 0.000'a ölçeklenip DB CHECK'ine 500 olarak çarpıyordu; hata metni her
    durumda "sıfırdan büyük olmalı" diyordu.
  - Kapanış (WS-B, 2026-10-10): `decimalsOf` üstel gösterime dayanıklı (miktar, para,
    çarpan); birim kuralı efektif miktarda (miktar × çarpan) `createMovement`'ta, ölçekli
    bigint üzerinde, kilitten önce (`DAT-17`); adetli üründe koli çarpanı tam sayı
    (oluşturma, `addBarcode`, içe aktarma); `INVALID_QUANTITY` metni sebebi söylüyor.
    Kanıt: `unit-precision.test.ts` 8/8, `schemas.test.ts`, `errors.test.ts`,
    `products.test.ts`; `dogrula` dört koruma kırmızıya döndü; E2E `birim-ve-devir.spec.ts`
    (0,5 adet Türkçe hata, miktar korunuyor, stok değişmiyor).

- [x] **T128 (P1)** - import - **Açılış stoğu toplu girilemiyor**
  - Sorun: içe aktarma yalnız ürün yaratıyordu; 800 ürünlük müşteri 800 ayrı devir girmek zorundaydı.
  - Kapanış (WS-B, 2026-10-10): "Açılış Stoğu" sütunu (`DAT-18`); "Miktar/Stok/Adet" okunmuyor
    ve önizlemede söyleniyor; devir `createMovement` ile OPENING (fiyat Alış Fiyatı, tekli
    barkod, kilit altında `requireFirstMovement`, UUID v5 deterministik anahtar); tekrar
    çalıştırma ikinci devri yazmıyor, hareketli üründe devir atlanıp ürün güncelleniyor.
    Kanıt: `opening-import.test.ts` 21/21, `first-movement.test.ts` 8/8, `uuid-v5.test.ts`
    4/4 (RFC 9562 vektörü); `dogrula` sekiz koruma kırmızıya döndü; eşzamanlı aynı-anahtar
    çağrısının `duplicate` yerine `PRODUCT_HAS_MOVEMENTS` aldığı yarış bulunup düzeltildi;
    E2E devirli CSV; 2.000 satır devirli ilk koşu 47,1 sn (T171).

- [x] **T131 (P2)** - CI - **Migration drift adımı sessizce geçebiliyor**
  - Sorun: adım başarıyı yalnız çıkış kodu + temiz `migrations` ile ölçüyordu; araç
    sonuç üretmeden 0 dönerse yeşil kalırdı (yanlış pozitif). "Çökmede 0" önceki
    gözlemdi, 2026-10-09'da yeniden üretilemedi (eksik ve hata fırlatan config: çıkış 1).
  - Kapanış (PRE, 2026-10-09): adım drizzle-kit'in no-op satırını da istiyor (fail
    closed). Kanıt: `dogrula`, çıktısız stub'da eski adım yeşil, yeni adım kırmızı;
    scratch depoda gerçek drift kırmızı. Yan not, doğrulanmadı: drizzle-kit
    Windows'ta mutlak `out` yolunu çalışma dizinine ekliyor.

- [x] **T125 (P1)** - veri - **Seed, ortam koruması olmadan defter dahil her şeyi TRUNCATE ediyor**
  - Sorun: hedef kontrolü yoktu; yanlış kabuktaki `pnpm seed` / `pnpm demo --seed`
    üretimi silerdi. Yeniden üretildi: `127.0.0.2` hedefi ve yerel pilot kiracı
    siliniyordu, `stok_app` ile TRUNCATE'e kadar gidiyordu.
  - Kapanış (WS-A, 2026-10-09): üç kapı (`packages/db/src/seed.ts`, hedef çözümü
    `target.ts`): uzak hedef bağlantıdan önce ve bayraksız reddediliyor; RLS'e tabi
    rol reddediliyor; seed'e ait olmayan kiracı varsa yalnız yerelde ve hedefin
    adıyla (`--wipe-non-demo-data=<ad>`) siliyor. Kanıt: `seed-guard.test.ts` 7/7,
    `target.test.ts` 10/10; `dogrula` iki kapı için (uzak kapı kaldırılınca 5,
    yerel kapı kaldırılınca 3 kırmızı); `pnpm demo --seed --no-server` ayrı test
    veritabanında temizken geçiyor, pilot kiracı varken reddediyor. TRUNCATE'in
    trigger dışında kalması DB gerçeği olarak sürüyor (S3).

- [x] **T133 (P2)** - güvenlik - **`.env.example`'daki `AUTH_SECRET` üretimde kabul ediliyor**
  - Sorun: kontrol yalnız uzunluğa bakıyordu; depoda açık yazan sır + kiracı
    UUID'si = sahte yönetici token'ı.
  - Kapanış (WS-A, 2026-10-09): `NODE_ENV=production`'da `.env.example` ve CI
    değerleri reddediliyor, mesaj sırrı yazmıyor (`apps/web/src/server/config.ts`
    `PUBLIC_EXAMPLE_SECRETS`); liste, değerleri o iki dosyadan okuyan testle senkron.
    `pnpm demo` yeni `.env`'e Node ile rastgele anahtar yazıyor, var olana
    dokunmuyor (örnekse uyarıyor). Kanıt: `config.test.ts` 12/12; `dogrula` (2
    kırmızı); `next start` iki örnek sırla da çıkış 1, sır çıktıda yok; rastgele
    sırla açılıyor. CI'ın `next build`'i kontrolü çalıştırmıyor, smoke işi demo'nun
    ürettiği rastgele sırla açılıyor.

- [x] **T162** - Kiracı açma / onboarding aracı. Bugün yalnız seed ya da elle SQL (`SEC-03`).
  - Kapanış (WS-A, 2026-10-09): `pnpm tenant:create` (`packages/db/src/tenant-create.ts`,
    `provision.ts`). Sahip rolüyle, tek transaction, `withTenant` ile; hedef ve kiracı
    sayısı gösterilip "evet" isteniyor; parola üretiliyor ve bir kez gösteriliyor;
    başka kiracıdaki e-posta (`auth_lookup_user`) advisory lock altında reddediliyor
    (geçici kural, `SEC-14`). Kanıt: `provision.test.ts` 9/9,
    `provisioned-login.test.ts` (gerçek giriş yolu, `stok_app`); `dogrula` üç koruma
    (e-posta kontrolü, atomiklik, kilit). Tarayıcıda: CLI'la açılan iki sentetik
    yönetici üretim derlemesinde giriyor, ürün izolasyonu korunuyor.
