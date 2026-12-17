# SECURITY_MODEL — aktif tehdit modeli

Bugün geçerli tehditler, onlara karşı duran korumalar ve bilinen açıklar.
Güvenlik, kiracı izolasyonu, auth, fiyat gizliliği ya da yönetim uçları üzerinde
çalışırken okunur. Genel model (roller, RLS akışı, token akışı) `PROJECT_BRAIN.md`
§8–§9'da; açıkların işi `TODOS.md`'de; geçerli kararlar `DECISIONS.md`'de.

Kod yorumlarındaki "tehdit S7" gibi ID'ler bu dosyaya işaret eder. S1–S12'nin
ilk hali ve o günkü olasılık/etki puanları arşivde
(`docs/archive/PLAN-2026-09.md` Bölüm 4). S13–S17 2026-10-08 denetiminde, S18
2026-10-09'da WS-SCAN ile eklendi.

**Güncelleme kuralı:** yeni koruma eklenince ya da açık kapanınca ilgili satır
güncellenir. Yeni tehdit yeni ID alır; ID yeniden kullanılmaz.

---

### S1 — Kiracılar arası veri sızıntısı (A, B'nin stoğunu görür)
- **Koruma:** uygulama `stok_app` ile bağlanır; her tabloda ENABLE + FORCE RLS;
  bağlam yalnız `withTenant()` (`SET LOCAL`); ayarsız sorgu boş döner.
- **Katman:** PostgreSQL (migration 0002), `packages/db/src/client.ts`.
- **Test:** `packages/db/src/rls.test.ts` (okuma/yazma reddi, SET LOCAL sızıntısı, FORCE ve politika taraması).
- **Açık:** FK'lar kiracı-bileşik değil, RI kontrolü RLS'i atlar (T153; ölçüldü 2026-11-27).
  İstisnalar: `stock_movements.import_run_id` (DAT-25), `product_price_changes` (0017, DAT-29) ve
  `product_changes` (0022, DAT-35) birleşik FK. Supabase'e özgü rol yetkileri doğrulanmadı (S15).

### S2 — IDOR: kimliği değiştirerek başkasının kaydına erişmek
- **Koruma:** RLS başka kiracının satırını görünmez yapar; işlemler core'da
  `requirePermission`; kullanıcıdan gelen yabancı kimlikler (ör. `locationId`)
  kiracı içinde ayrıca doğrulanır.
- **Katman:** DB + `packages/core`.
- **Test:** `rls.test.ts` ("B ürününü kimliğiyle istemek boş döner"), `apps/web/src/app/api/route-authz.test.ts`.
  Tedarikçi kalemini ürüne bağlarken ürün kiracı içinde aranıyor (`bindSupplierItem`):
  `suppliers.test.ts` başka kiracının ürününe bağlamayı NOT_FOUND ile reddediyor; kontrol
  kaldırılınca bağlama FK'dan geçti (`dogrula`, 2026-10-19).
- **Açık:** S1'in FK notu.

### S3 — Hareket kaydının silinmesi ya da değiştirilmesi (kendi hatasını gizleme)
- **Koruma:** `stock_movements` append-only: `stok_app`'ten UPDATE/DELETE geri
  alınmış + istisna fırlatan trigger. Düzeltme ters hareketle. Tek istisna bütün
  işletme temizliği (S23, ADR-010): DELETE yalnız `stok_reset` rolüyle ve kendi kiracısında;
  tek hareket silme ve UPDATE hiçbir rolde yok.
- **Katman:** DB (migration 0002).
- **Test:** `rls.test.ts` (T5: uygulama rolü ve sahip rolü UPDATE/DELETE edemez).
- **Açık:** TRUNCATE trigger kapsamında değil; sahip rolü defteri TRUNCATE
  edebilir. Bunu yapan tek kod `seed` ve hedef korumasına bağlı (S12).
- **Ters hareket (T127, `DAT-33`):** yalnız `reverseMovement`, `movement:reverse` istiyor (yönetici
  ve yetkili çalışan, `SEC-17` U5; düz çalışan FORBIDDEN, düğme de çizilmiyor). Geri alan kişi ters
  satırın `user_id`'sinde, özgün satır yerinde (`authorized-staff.test.ts` U5). Özgün hareket kapıda kiracı içinde aranıyor,
  yoksa NOT_FOUND. `REVERSAL_*` normal hareket şemasından seçilemiyor. Kapı atlansa da veritabanı
  reddediyor: aynı hareketin ikinci ters satırı (kısmi tekil indeks), bağsız `REVERSAL_*` ya da
  fiyat taşıyan ters satır (CHECK), başka kiracının, başka ürünün ya da başka deponun hareketine
  bağlanan, miktarı tutmayan ve ters hareketi geri alan satır (INSERT tetikleyicisi;
  özgün satır `tenant_id` ile aranıyor). Test: `reversal.test.ts`; `dogrula` (2026-12-08): yetki,
  yeterlilik, arşiv, tür engeli, onaylanan stok, sonraki sayım onayı, anahtar eşleşmesi, kilit
  altındaki ikinci bakış, tekil indeks, tetikleyici, CHECK ve şema süzgeci tek tek kaldırılınca
  kırmızı (14/14); rapor süzgeçleri 6/6.
- **Transferin ve atamanın geri alınması (T271, `DAT-33` eki):** aynı kapı ve aynı yetki; iki
  bacak tek transaction'da birlikte geri alınıyor. Özgün transfer ve iki bacağı kiracı içinde
  aranıyor; başka işletme NOT_FOUND alıyor. Hedef depo yeterliliği, arşivli ürün ve arşivli depo
  kapıda, ürün kilidi altında sınanıyor. Kapı atlansa da veritabanı reddediyor (migration 0023):
  ertelenmiş kısıt tetikleyicisi `movements_transfer_reversal_pair` COMMIT anında tek bacağı geri
  alan, farklı transferlerin bacaklarını eşleyen ve iki uyumlu bacağı olmayan transfere bağlanan
  işlemi geri sarıyor; özgün satır `tenant_id` ile aranıyor, görünmüyorsa ret (fail-closed).
  Test: `transfer-reversal.test.ts`; `dogrula` (2026-12-09): çift bütünlüğü, ters miktar, kiracı
  koşulu, yetki, tekil indeks, hedef yeterliliği, tetikleyicinin varlığı ve ertelenmesi, depo
  arşivi ve depo kilidi, anahtar eşleşmesi, onaylanan miktarlar, sonraki sayım onayı ve rapor
  süzgeçleri tek tek kaldırılınca kırmızı (18/18). Sayım onayı kullanıcının gördüğü sayım
  satırlarının kimliğine bağlı: onaydan sonra yapılan yeni sayım, miktarlar aynı kalsa da yeniden
  onay istiyor; eksik ya da uyuşmayan kimlik onay sayılmıyor (`dogrula`: kaynak kimliği, hedef
  kimliği ve sunucu kontrolü kaldırılınca kırmızı, 3/3).
- **Açık (T127, T271):** onay penceresindeki "sonraki sayım" uyarısı farkı sıfır olan sayımı
  göremiyor (deftere satır yazılmıyor; sayım oturumu kaydıyla kapanır: T155).

### S4 — Paylaşılan cihazda "kim yaptı" bilgisinin bozulması
- **Koruma (web):** her kullanıcının kendi girişi; hareket `user_id`'yi token'dan
  alır, istemciden değil. Çıkış çerezleri siler.
- **Katman:** `packages/core/src/movements.ts`, `apps/web/src/server/session.ts`.
- **Açık:** mobildeki hızlı PIN geçişi (E10) yazılmadı (T32). Paylaşılan bir PC'de
  çıkış yapılmazsa oturum 30 güne kadar sürer.

### S5 — Çalınan / ele geçen token ile işlem yapmak
- **Koruma:** access token 15 dk ve yalnız imzadan doğrulanır; refresh 30 gün ve
  her kullanımda DB'den `tokenVersion` + aktiflik kontrol edilir; pasifleştirme,
  rol değişikliği ve parola değişimi oturumları iptal eder; HS256 sabit; refresh
  token access olarak kullanılamaz. Kendi parolasını değiştirmek mevcut parolayı
  ister: başında kimse olmayan açık bir oturum parolayı değiştirip sahibini
  kilitleyemez. Yöneticinin başkası için yaptığı sıfırlama istemez. Üretimde
  (`NODE_ENV=production`) depoda açık yazan örnek `AUTH_SECRET` değerleriyle
  (`.env.example`, CI) sunucu açılmaz (T133).
- **Katman:** `packages/core/src/auth.ts`, httpOnly çerezler, `apps/web/src/server/config.ts`.
- **Test:** `packages/core/src/auth.test.ts`, `apps/web/src/server/config.test.ts`
  (örnek değerleri o iki dosyadan okur).
- **Yetkili çalışan bayrağı (ADR-011):** belirteçte yok; her istekte veritabanından okunur, kaldırma
  bir sonraki istekte etkili. Bayrağın gecikmesi yok; rol ve aktiflik gecikmesi aşağıda (T284).
- **Açık:** pasifleştirmenin ve rol değişikliğinin etkisi ≤15 dk gecikir (bilinçli takas, T284). Çıkış refresh
  token'ı iptal etmiyor, rotasyon yok (T134). Kendi parolasını değiştirenin
  çerezleri silinmiyor; o tarayıcı ≤15 dk açık kalıyor (T165). Örnek dışındaki
  zayıf ama uzun anahtarlar ayırt edilmiyor.

### S6 — Çalışanın yetkisini aşması (ürün/kullanıcı yönetimi, negatif stok, başkasının geçmişi)
- **Koruma:** rol matrisi tek kaynak (`packages/shared/src/roles.ts`), her yazma
  yolunda sunucuda `requirePermission`; sayfalar da yetkisiz rolü yönlendirir;
  çalışanın `userId` filtresi yok sayılır; `allowNegative` yalnız yöneticide.
  Yönetici kendini düşüremez, son aktif yönetici korunur. Çalışanın tek ürün
  yazma yetkisi kritik eşik (`product:setThreshold`, `PRD-25`): ayrı servis
  (`setProductThreshold`) yalnız `min_stock` kolonunu yazar, şema fazla alanı
  reddeder (`strict`); `product:update` çalışana kapalı. Eşik değişikliği
  kullanıcı ve zamanla kaydediliyor (T245, `DAT-35`): `product_changes`
  append-only, FORCE RLS ve `tenant_isolation`, `stok_app` satırı güncelleyemez
  ve silemez, ürün ve kullanıcıya kiracıyla birleşik FK. Geçmişi yönetici ve yetkili çalışan
  okur (`listProductChanges` → `product:readHistory`, `SEC-17` U1); düz çalışanda sorgu çalışmaz,
  sekme ve veri HTML ve RSC yüküne girmez. Fiyat ve görsel adresi bu tabloya
  yazılmaz (INV-10; alan ve biçim CHECK'leri).
- **Yetkili çalışan (`SEC-17`, ADR-011, migration 0024):** rol `STAFF` kalır; `users.authorized_staff`
  sabit izin grubunu (`AUTHORIZED_STAFF_PERMISSIONS`) seçer. Matris U1–U6: ürün açma/düzenleme/arşiv,
  barkod, fiyat, Excel, tedarikçi, depo, sayım onayı ve transfer, bütün hareketler ve geri alma,
  ürün geçmişi açık; `user:manage`, `data:reset`, `movement:allowNegative` kapalı. Grup her izni
  açıkça yazan tam kayıt: yeni izin typecheck'te karar ister, kendiliğinden açılmaz.
  - **Yükseltme yolu yok:** bayrağı yalnız `user:manage` (yönetici) verir ve kaldırır
    (`createUser`, `updateUser`); istemcinin gönderdiği değer yetki sayılmaz (bayrak hep
    veritabanından okunur). Yöneticiye yükseltmede servis bayrağı false yazar; DB CHECK
    `users_authorized_staff_ck` ADMIN satırında true'yu reddeder.
  - **Açık onay (K13, S7):** bayrak false → true (yeni kullanıcı dahil, yönetici → çalışan + bayrak
    dahil) yalnız `authorizedStaffConfirmed: true` ile; yoksa `AUTHORIZED_STAFF_UNCONFIRMED`, hiçbir
    alan yazılmaz. Çalışan kalan kişide bayrağın açıkça kaldırılması (true → false) da aynı alanla
    onay ister (`AUTHORIZED_STAFF_REVOKE_UNCONFIRMED`, kullanıcı kararı 2026-12-17); yöneticiye
    yükseltmede bayrağın kendiliğinden düşmesi ve pasifleştirme bu kuralın dışında. Önceki değer
    veritabanından (`updateUser` hedef satırı), formdan değil. true → true onay istemez. Kontrol
    core'da (`users.ts`); ekrandaki pencere atlanabilir. Test `authorized-staff.test.ts` "K13":
    verme kontrolleri kaldırılınca 3, kaldırma kontrolü kaldırılınca 1 test kırmızı (dogrula,
    2026-12-17).
    Çalışan → Yönetici yükseltmesi onay istemiyor (T305).
  - **Yönetici sayılmaz:** son yönetici sorgusu (`role = 'ADMIN'`), veri temizleme kapısı
    (`tenant-reset.ts`, DB'deki rol) ve `cron_tenants()` bayrağa bakmıyor.
  - **Tazelik:** bayrak belirteçte yok; `resolveSession` istek başına bir kez okur (FORCE RLS,
    `withTenant`); başka kiracının kullanıcısı `null`. Yalnız aktif `STAFF` satırında açılır.
    Okuma başarısızsa ek yetki yok ve hata loglanır. Menü ve sayfa kapıları aynı aktörden
    (`actorCan`), yetki listesi sunucuda süzülür.
  - **Kullanıcı bilgisi yönetim değildir:** `movement:read:all` hareket süzgeci için kullanıcı adı,
    rol ve aktifliği açar (U3); kullanıcı ekleme, düzenleme, parola ve `/kullanicilar` `user:manage`
    ister.
- **Katman:** `packages/core/src/authz.ts`, `users.ts`, `apps/web` sayfaları, `apps/web/src/server/session.ts`.
- **Test:** `role-matrix.test.ts`, `route-authz.test.ts`, `users.test.ts`,
  `stock-levels.test.ts` (eşik izni: genel güncelleme reddi, fazla alan, kiracı),
  `e2e/t38-kritik-akislar.spec.ts` (çalışan yönetim ekranlarına giremiyor),
  `authorized-staff.test.ts` (gerçek PostgreSQL: açık liste, CHECK, verme ve kaldırma, pasif,
  başka kiracı, istemci bayrağı, yükseltme, son yönetici, U3–U5, veri temizleme reddi),
  `authorized-staff-session.test.ts`, `nav-items.test.ts`, `e2e/yetkili-calisan.spec.ts` (form
  açıkken yetki kaldırma: bir sonraki istek reddediliyor). `dogrula` (2026-12-14): 13/13 kırmızı,
  aralarında web'de istek başına okuma, okuma hatasında false dönüşü ve menü süzgeci; geri kondu.
- **Açık:** rol ve aktiflik değişikliği 15 dk gecikmeyle (T284, S5). Yetkili çalışan rapor ekranında
  kendisine kapalı Sistem Sağlığı'na yönlendiriliyor (yalnız arayüz, T291).

### S7 — Alış fiyatının çalışana görünmesi
- **Koruma:** fiyat alanı cevaptan SİLİNİR (`null` değil). Hareketlerde kural satır
  bazında: satış dayanaklı fiyat açık, alış/devir kapalı. Sapma hatasının metni alış
  fiyatını içermez. Log fiyat yazmaz. Excel fiyat sütununu yetkiye göre çıkarır.
  Ekran rolü yeniden yorumlamaz, cevabın şeklinden türetir. Karar aktörden: `canSeePrices(actor)`
  rol ve yetkili çalışan bayrağını birlikte okur (`SEC-17`); yetkili çalışan fiyatı görür, düz
  çalışan görmez. API cevabı, stok ve hareket listeleri, ürün araması ve Excel aynı fonksiyonu
  kullanır.
- **Kuyruktaki Excel işi (T285, `SEC-18`):** iş, isteyenin çalışma anındaki rolü, aktifliği ve
  bayrağıyla üretilir (`currentRequester` → `readUserAuthorization`). İş kaydındaki rol saklanmıyor
  ve okunmuyor; ADMIN varsayılanı kaldırıldı. İsteyen yoksa, bulunamıyorsa (başka kiracı dahil),
  pasifse ya da `export:excel` kalmadıysa iş FORBIDDEN, dosya gönderilmez. "Fiyatı eksik" süzgeçli
  iş `price:read`'i yeniden ister; hareket kapsamı (`movementUserScope`) çalışma anında. Test
  `authorized-staff.test.ts` "T285" bölümü (6 senaryo), `exports.test.ts`. Kuyruk yolu hâlâ
  çalışmıyor (T216); koruma T216 açıldığında hazır.
- **Tedarikçi fiyatı (T200):** alış fiyatı niteliğinde. `supplier:read` ve `supplier:manage`
  yönetici ve yetkili çalışanda (`SEC-17`); düz çalışana alan gizlenmiş bir okuma da yok, her
  tedarikçi fonksiyonu 403 döner. Ekranda menü bağlantısı ve `/tedarikciler` sayfaları yalnız bu
  yetkiye sahip olana; düz çalışan panele döner.
  Ürün sayfası tedarikçi fiyatını yalnız `supplier:read` varsa sorgular, yoksa sayfanın HTML ve
  RSC verisine hiç girmez. Ekran kapısı akışı düzenler; asıl koruma core'da.
- **Hata logu (T204):** web'in beklenmeyen hata logu fiyat ve barkod taşımaz: form eylemleri
  (`errorQuery`, `safeErrorQuery`), API uçları (`errorResponse`), dışa aktarma planı, telefon tarama
  ve içe aktarma (`guarded`) yalnız sınıf, SQLSTATE ve constraint yazar (`logUnexpected`). Cron
  ucunun yanıtındaki kiracı hatası da aynı özet. `MAIL_DELIVERY_FAILED` alıcı adresi taşımaz
  (yalnız SMTP kodu ve sayı). Yeni ham `console.error` çağrısını kaynak taraması yakalar.
- **Ürün fiyat geçmişi (T224, `DAT-29`):** `product_price_changes` alış fiyatı taşıyor. Okuma
  `listProductPriceChanges` → `price:read` (yönetici ve yetkili çalışan); FORCE RLS ve `tenant_isolation`;
  `stok_app` satırı güncelleyemez ve silemez (append-only); ürün ve kullanıcıya kiracıyla birleşik
  FK, başka kiracının kimliği `23503`.
- **Aktarımın kaydedilen değişiklikleri (T304, `DAT-39`):** `importRunChanges` /
  `inventoryRunChanges` aktarım yetkisini aynen ister (`product:create`+`barcode:create` /
  `count:approve`), kayıt kiracı, kimlik ve türle aranır (başka kiracı ya da tür `NOT_FOUND`).
  `price:read` yoksa fiyat geçmişi hiç sorgulanmaz: `prices` alanı cevapta YOK ve yalnız fiyatı
  değişen ürün listeye girmez (girseydi "fiyatı değişti" bilgisi sızardı); hareketin fiyat
  sütunları hiç seçilmez. Test `import-run-changes-price.test.ts` (yetki taklidiyle; bugün
  aktarım yapan her rol `price:read` taşıyor), süzgeç kaldırılınca kırmızı (dogrula, 2026-12-16).
  Ürün alanı değişiklikleri ayrıca `product:readHistory` istemiyor: bugün aktarım yapan her rolde
  açık ve liste yalnız bu aktarımın değerlerini gösterir (kim/ne zaman yok); aktarım yetkisi
  readHistory'siz bir role verilirse bu karar yeniden düşünülür.
- **"Fiyatı eksik" süzgeci (T260):** sonuç fiyatın kendisini değil VARLIĞINI söylüyor; yine de
  alış fiyatından türeyen bilgi. `listStock`, `planExport` ve `exportStock` süzgeç açıksa
  `price:read` ister (çalışana `FORBIDDEN`, süzgeçsiz sessiz liste değil). Ekran kutuyu ve hücre
  içi fiyat düzenlemesini yalnız yetkili role çiziyor; düzenleme `updateProduct`
  (`product:update`) üzerinden. Test `missing-price.test.ts` (`dogrula` ile kanıtlı),
  `stok/actions.test.ts`.
- **Ürün envanter değeri (T262):** miktar × alış fiyatı, yani alış fiyatından türeyen bilgi.
  `getProductDetail` alanı (`stockValue`) yalnız `price:read` ile ekler; çalışanın cevabında alan
  yok. Ürün sayfası fiyat ve değer kartlarını yalnız yetkili role çiziyor; çalışan kritik eşik ve
  son hareketi görüyor. Stok işlemindeki liste fiyatı ipucu da yalnız `price:read` ile gidiyor.
  Test `product-value.test.ts` (`dogrula` ile kanıtlı). Stok listesi penceresinin yüklemesi
  (`loadStockOperation`, T262 Aşama 2) fiyatları `getProduct` cevabından alır; çalışanın cevabında
  alan yoksa pencere verisinde de yok (`server/stock-operation.test.ts`).
- **Katman:** `packages/core/src/authz.ts`, `movements.ts`, `excel.ts`, `observability.ts`,
  `suppliers.ts`, `cron.ts`, `mail.ts`, `products.ts`; `apps/web/src/server/safe-log.ts`,
  `server/form.ts`, `server/http.ts`; migration 0017.
- **Test:** `role-matrix.test.ts`, `prices.test.ts`, `observability.test.ts`, `suppliers.test.ts`
  (çalışan on fonksiyonun hepsinde FORBIDDEN; `dogrula` ile kanıtlı),
  `tedarikciler/[id]/actions.test.ts` (çalışan önizleyemez), `safe-log.test.ts` (gerçek PostgreSQL
  hatası, 22P02; kaynak taraması; `dogrula` ile kanıtlı), `cron.test.ts` ve `mail.test.ts` (T204,
  `dogrula` ile kanıtlı), `price-history.test.ts` (çalışan FORBIDDEN, kiracılar arası 0 satır,
  UPDATE/DELETE 42501, başka kiracının ürün ve kullanıcı kimliği 23503; `dogrula` ile kanıtlı), `e2e/demo-yolu.spec.ts`, `e2e/faz10-fiyat.spec.ts`, `e2e/b2b-tedarikci.spec.ts`
  (çalışanın sayfa içeriğinde tedarikçi fiyatı ve adı yok).
- **Açık:** "alan yok = yetki yok, `null` = girilmemiş" sözleşmesi `/api/v1` yazılırken
  açıkça belgelenmeli (T53). Hata yolunda yöneticinin girdiği fiyatlar URL'de taşınıyor (T147).
  Potansiyel, doğrulanmamış risk: yakalanmamış bir sunucu hatasını Next.js kendi logunda ham
  yazıyor olabilir; Drizzle mesajı sorgu parametrelerini taşır. Next'in üretimde ne yazdığı bu
  projede gözlenmedi (T250). Arka plan işinin `last_error_message` sütunu ham mesaj saklar (T251).

### S8 — Girdi alanlarından enjeksiyon (barkod, not, arama)
- **Koruma:** parametreli sorgular (Drizzle `sql` şablonu); zod uzunluk sınırları
  (barkod 64, not 500, arama 100); sebep ve sözlükler enum + DB CHECK.
- **Katman:** `packages/shared/src/schemas.ts`, `packages/core`.
- **Test:** `packages/core/src/dusman-qa.test.ts` (kaçırma denemesinden sonra tablo duruyor; her ret "stok değişmedi" kontrolüyle).

### S9 — Girişte kaba kuvvet
- **Koruma:** kalıcı sayaç tablosu (uygulama rolüne kapalı, yalnız SECURITY
  DEFINER fonksiyonları). E-posta 5 hata → 15 dk kilit, sabit; pencere 15 dk, kilit bitince
  yeniden 5 hak; kilitliyken deneme sayılmaz (`SEC-16`, 2026-12-12/13; sayaç veri temizlemeyle
  ortak, S23). Tavan hız saatte 20 tahmin. IP 50 hata → 60 sn, üstel, 15 dk tavan, pencere 60 dk.
  Kilit scrypt'ten ÖNCE kontrol edilir. Bilinmeyen e-postada da scrypt süresi
  harcanır ve hata sayılır. Parola en az 8 en fazla 200 karakter.
- **Katman:** migration 0005, `packages/core/src/rate-limit.ts`, `auth.ts`.
- **Test:** `rate-limit.test.ts`, `auth.test.ts`.
- **Açık:**
  - IP, `x-forwarded-for`'un ilk değerinden okunuyor; kendi sunucusunda sahtelenebilir (T135).
  - E-posta kilidi kasıtlı olarak başkası tarafından tetiklenebilir; 15 dk tavanla sınırlı.
  - Kilit sonrası yeniden 5 hak (`SEC-16`): tek hesaba tahmin hızı saatte en fazla 20; eşik
    altındaki hatalar 15 dk sessizlikte unutuluyor (kullanıcı kabulü 2026-12-13).
  - Bilinen teknik sınırlama (`SEC-16`): kilidin bittiği tam milisaniyede (son hata + 900 sn)
    gelen hatalı deneme yeniden 15 dk kilitliyor (kilit `<=`, pencere `<` ile karşılaştırılıyor).
    Daha sıkı tarafta; testte belgeli; kod değişikliği yapılmayacak, yayın engeli değil
    (kullanıcı kararı 2026-12-13).
  - Kilit denetimi ile sayaç artışı arasında eşzamanlı denemeler eşiği aşabiliyor (T283).
  - `TENANT_AMBIGUOUS` yolu hata saymıyor (T123).
  - Supabase'de sayaç fonksiyonları dışarıdan çağrılabilir olabilir (S15).
  - scrypt N=2¹⁴ (T145).

### S10 — Kişisel veri (KVKK): çalışan adı + zaman + işlem
- **Koruma:** log satırlarında barkod ve fiyat yok; kişisel veri yalnız kiracı içinde, RLS altında.
- **Açık:** aydınlatma metni, saklama süresi, kiracı verisini dışa aktarma ve silme
  yok (T164). Ürün görselleri üçüncü taraf sunuculardan doğrudan çekiliyor;
  çalışanın IP'si oraya gidiyor (S17).

### S11 — PIN kaba kuvveti (paylaşılan telefon)
- **Koruma:** sayaç deposunda `PIN` kapsamı ve `users.pin_hash` (scrypt) hazır.
- **Açık:** PIN girişi ve kilit politikası yazılmadı (T32). Tehdit mobil gelince devreye girer.

### S12 — RLS'i atlayan rolle bağlanmak (sahip / `service_role`)
- **Koruma:** `stok_app`'te BYPASSRLS yok, superuser değil, sahip değil; FORCE RLS
  sahibi de bağlar; Biome kuralı uygulama kodunda `adminDbUnsafe`'i yasaklar;
  `MIGRATION_DATABASE_URL` uygulamanın çalışma ortamına konmaz (runbook §3).
  Sahip rolüyle koşan iki araç: `seed` uzak hedefte ve adreste veritabanı adı
  yokken hiçbir bayrakla çalışmaz, RLS'e tabi rolle çalışmaz, seed'e ait olmayan
  kiracı varken yalnız yerelde ve hedefin adı yazılınca siler; boş onay hiçbir
  adı onaylamaz (T125, T185). Gösterilen hedef ile bağlanılan hedef ayrışamaz
  (T187): sorgu parametreli, `%` kodlu ya da portsuz adres yerel sayılmaz; silmeden
  önce bağlanılan veritabanı (`current_database()`) yazılan adla, seed'in tabloları
  `public` ile karşılaştırılır. `pnpm db:reset` (WS-1.2b) bütün volume'ü siler ve
  aynı kuralın üstüne kümeyi sınıflandırır: Docker yerel değilse, volume compose
  `db` kapsayıcısına ait değilse ya da başka kapsayıcı kullanıyorsa, volume adı
  onaylanmamışsa kapsayıcıya hiç dokunmaz; onaylıysa kapsayıcıyı durdurup volume'ü
  ağsız, TCP dinlemeyen, salt okunur geçici bir kapsayıcıda inceler. Yalnız
  `stok`/`postgres`/şablonlar, bilinen roller ve tablespace'ler, açık izin
  listesindeki uygulama tabloları (FORCE RLS ve politikasıyla) varsa ve hedef
  inceleme sonrası değişmediyse siler; aksi halde kapsayıcıyı geri açar. Docker ya
  da katalog çıktısı beklenen biçimde değilse (eksik alan dahil) sonuç ret.
  `--dry-run` canlı ve salt okunurdur, nihai onay değildir. `pnpm tenant:create`
  yalnız ekler; bağlanılan veritabanı gösterilenle aynı değilse durur, değilse
  hedefi (YEREL/UZAK) ve kiracı sayısını gösterip "evet" ister (T162, T187).
- **Katman:** `db/init/01-roles.sql`, migration 0002, `biome.json`, runbook,
  `packages/db/src/wipe-guard.ts`, `seed.ts`, `target.ts`, `tenant-create.ts`,
  `db-reset.ts`, `docker.ts` (compose `db` → volume hedef zinciri; yedekle ortak).
- **Test:** `rls.test.ts` (T46.4), `packages/db/src/smoke.test.ts` (uygulama ve
  sahip bağlantısı gerçekten farklı), `pnpm lint`, `wipe-guard.test.ts`,
  `seed-guard.test.ts` (uzak adres test içi yönlendiriciyle gerçekten erişilebilir,
  bağlantı sayılıyor: T186), `target.test.ts`, `tenant-create.test.ts`,
  `db-reset.test.ts` (gerçek Docker, her koşuda geçici `stok_test_reset_*` projesi),
  `db-reset-target.test.ts` (Docker katmanının retleri: compose araması, kapsayıcı
  yok, CLI yok, volume projeye ait değil), `schema-sync.test.ts` (reset izin
  listesi migration'larla senkron), `cli-entry.test.ts` (reset junction/symlink ve uzantısız
  yoldan da çalışıyor, çıktısız 0 dönmüyor: T196).
- **Açık:** "yerel" adrese bakılarak belirleniyor: `localhost`'a tünellenmiş bir
  üretim veritabanı YEREL görünür; orada seed'i yalnız seed'e ait olmayan kiracı
  kapısı durdurur. Veritabanı sahibinin `pg_catalog`'u arama yolunda sona koyup
  katalog fonksiyonlarını gölgelemesi kapsam dışı (öyle bir aktör veriyi doğrudan
  silebilir). `tenant:create` şema gölgesinde başka şemaya yazabilir (T188).
  `db:reset`'te inceleme sonrası kontrol ile silme arasındaki milisaniyelerde kasıtlı
  paralel Docker müdahalesi. `docker volume rm` geri alınamaz; silmeden önce
  `pnpm db:backup` ile doğrulanmış döküm alınabiliyor (S20), ama geri yükleme kanıtı
  WS-1.4 tatbikatına kadar yok. Durdurma ve volume silme hatasındaki kurtarma yolları
  gerçek Docker'da geçici hata enjeksiyonuyla doğrulandı, kalıcı testte yok (T189).

### S13 — Kasa açığının gizlenmesi (fiyat manipülasyonu)
- **Koruma:** liste fiyatını sunucu üründen okur ve harekete dondurur; istemcinin
  gönderdiği liste fiyatı karşılaştırmaya girmez. Sapma sebebi DB CHECK ile zorunlu.
  İstemci fiyat kaynağı olarak yalnız `RECEIPT`/`ESTIMATED` iddia edebilir. İleri
  tarihli fiyat her sebepte, geçmiş tarihli fiyat satış dayanaklı sebeplerde
  reddedilir (karşılaştırmayı atlatma kaçağı). "Bugün" sunucu saatinden.
- **Katman:** DB (migration 0009), `packages/core/src/movements.ts`, `packages/shared/src/schemas.ts`.
- **Test:** `prices.test.ts`, `e2e/faz10-fiyat.spec.ts`.
- **Açık:** ürün fiyatı düzenlemeleri audit'lenmiyor; yönetici liste fiyatını
  düşürüp satıp geri yükseltirse fark kayda geçmez (T141). Saat dilimi tanımsız;
  UTC sunucuda "bugün" 03:00'a kadar dün (T122).

### S14 — Kiracılar arası giriş engelleme ve e-posta sayımı
- **Koruma:** bilinmeyen e-posta ile yanlış parola aynı hatayı verir. Kiracı açma
  aracı başka kiracıda kayıtlı e-postayla yönetici açmıyor (geçici kural, T162);
  uygulama içinden kullanıcı eklemek bu kontrolü yapmıyor.
- **Açık:** e-posta tekilliği yalnız kiracı içinde. B kiracısının yöneticisi aynı
  e-postayla kullanıcı açarak A'daki kişinin web girişini engelleyebilir (web
  `TENANT_AMBIGUOUS`'ı çözemiyor). Belirsizlik parola doğrulanmadan döndüğü için
  e-postanın birden fazla kiracıda olduğu sayaçsız öğrenilebilir (T123; karar `SEC-14`).

### S15 — Supabase Data API üzerinden SECURITY DEFINER fonksiyonlarına erişim
- **Koruma:** migration'lar fonksiyon yetkisini `PUBLIC`'ten geri alıp yalnız `stok_app`'e verir; `search_path` sabit.
- **Açık:** **doğrulanmadı.** Supabase `anon`/`authenticated` rollerine varsayılan
  EXECUTE veriyorsa `auth_clear_attempts` (S9'u devre dışı bırakır),
  `auth_record_failure`, `auth_lookup_user` ve `cron_tenants` dışarıdan
  çağrılabilir. Test yalnız PUBLIC'e bakıyor (T124). Deploy öncesi zorunlu.

### S16 — Yönetim uçlarının kötüye kullanımı (`/api/cron`, `/api/v1/health`)
- **Koruma:** `CRON_SECRET` ≥32 karakter; tanımsızsa uç kapalı; sabit zamanlı
  karşılaştırma; dedupe sayesinde tekrar tetikleme yeni iş üretmez. Sağlık ucu
  yalnız `{status}` döner, bağlantı hatasının metnini sızdırmaz.
- **Katman:** `apps/web/src/app/api/cron/route.ts`, `api/v1/health/route.ts`.
- **Test:** `route-authz.test.ts` (cron: sırsız/kısa/yanlış sır, GET ve POST), `api/v1/health/route.test.ts`.

### S17 — Dışarıdan gelen ürün görseli adresleri
- **Koruma:** yalnız `http(s)` şeması (`javascript:` / `data:` reddi); adres `<img src>` ile basılır, HTML olarak değil.
- **Katman:** `packages/shared/src/schemas.ts` (`imageUrlSchema`), `apps/web/src/components/product-cell.tsx`.
- **Test:** `products.test.ts`, `import.test.ts`.
- **Açık:** tarayıcı görseli doğrudan üçüncü taraftan çekiyor; çalışanın IP'si,
  UA'sı ve origin referer'ı gidiyor; `referrerPolicy` yok; `http` kabul ediliyor (T136).

### S18 — Telefon tarama köprüsü (girişsiz telefon → laptop ekranı)
- **Tehdit:** girişsiz `/tara` ve `/api/tara/*` üzerinden başkasının laptop ekranına
  barkod koymak, başka kullanıcının okumasını görmek, okutmayla stok değiştirmek,
  tünelden ürün/fiyat verisi okumak.
- **Koruma:**
  - Varsayılan kapalı: `ENABLE_PHONE_SCANNER` açıkça `true` değilse sayfa ve dört uç
    404; geçersiz değerle sunucu açılmaz.
  - Telefonun yetkisi yalnız "bu laptop kullanıcısının ekranına barkod metni koy":
    telefon kiracı, kullanıcı, ürün, miktar ya da fiyat göndermiyor; cevapta yalnız
    sıra numarası var, ürün/fiyat/stok yok (INV-10).
  - Okutma stok hareketi değil: uçlar veritabanına gitmiyor, `createMovement`
    çağırmıyor. Stok yalnız laptopta Kaydet'le, laptop kullanıcısının yetkisiyle
    değişiyor (`PRD-12`).
  - Oturum sunucudaki aktörden kuruluyor (`movement:create`); laptop polling'i yalnız
    aktörün kendi oturumunu görüyor, parametrede oturum kimliği yok. Kullanıcı başına
    tek oturum.
  - QR token'ı 256 bit, tek kullanımlık, 2 dk; adresin fragment'inde (loga ve
    Referer'a düşmüyor). Telefon token'ı 256 bit, `Authorization` başlığıyla (çerez
    yok, CORS yok → CSRF yok). İkisinin de yalnız SHA-256 özeti saklanıyor.
  - QR tabanı yalnız `https:` origin. Barkod `barcodeSchema` + yazdırılabilir ASCII;
    oturum başına saniyede 5 okuma; aynı okuma kimliği ikinci kez sayılmıyor. Telefon
    10 dk sessiz kalırsa oturum kapanıyor, mutlak sınır 12 sa; Kes hemen iptal ediyor.
- **Katman:** `apps/web/src/server/scan-sessions.ts`, `apps/web/src/app/api/tara/*`,
  `apps/web/src/app/(panel)/hareket/phone-scan-*.ts(x)`, `apps/web/src/server/config.ts`.
- **Test:** `scan-sessions.test.ts`, `api/tara/tara.test.ts` (IDOR, tek kullanım,
  süre, geçersiz token, bayrak, "okumalar defteri ve stoğu değiştirmiyor" gerçek PG
  ile), `e2e/telefon-tarama.spec.ts`; `dogrula` ile 8 koruma (2026-10-09).
- **Açık:**
  - Tünel açıkken uygulamanın tamamı (giriş sayfası dahil) internetten erişilebilir (T167).
  - Eşleştirmede deneme sayacı yok; 256 bit entropiye güveniliyor.
  - Laptop kullanıcısı çıkış yapsa ya da pasifleştirilse de telefon oturumu en geç
    boşta kalma süresine kadar yaşıyor; etkisi yalnız o kullanıcının ekranına barkod
    koymak.
  - QR ekranda görünür: süresi içinde fotoğraflayan ilk cihaz eşleşir; laptop
    "Telefon bağlı" gösterir, Kes iptal eder.
  - Oturum süreç belleğinde: yalnız tek süreçli `next start` (`ARC-14`).

### S19 — Veritabanı portunun ağa açık olması
- **Tehdit:** yerel ağdaki (küresel IPv6 adresi varsa ve modem izin veriyorsa
  internetteki) biri 5433'e repodaki varsayılan parolalarla süper kullanıcı olarak
  bağlanır: bütün kiracıların verisi, RLS'in atlanması, `COPY … TO PROGRAM` ile
  konteynerde komut çalıştırma.
- **Koruma:** compose portu yalnız `127.0.0.1` (`'127.0.0.1:5433:5432'`, WS-1.1);
  `.env.example` bağlantı adresleri `127.0.0.1`. `wait-for-db.mjs` Docker'da içeriden
  `pg_isready`'e (TCP, `-h 127.0.0.1`, T195) ek olarak host portunu da sınıyor; yayın bozulursa
  "hazır" demiyor.
- **Ölçüm (2026-10-13, geliştirme laptopu):** önce `0.0.0.0`, `[::]` (Docker Desktop) ve
  `[::1]` (`wslrelay.exe`) dinliyordu; yerel ağ IPv4'ü, iki küresel IPv6 adresi ve WSL
  arayüzünden TCP bağlantısı açıktı. Sonra tek dinleyici `127.0.0.1:5433`; `::1` reddediyor,
  diğer adresler ulaşılamıyor. Volume, küme kimliği ve satır sayıları değişmedi.
- **Katman:** `docker-compose.yml`, `.env.example`, `scripts/wait-for-db.mjs`.
- **Test:** elle ölçüm (netstat + adres başına TCP denemesi); `wait-for-db` host kontrolü
  `dogrula` ile (kaldırılınca erişilemeyen portta "hazır" diyor); CI demo işi kurulumu
  `.env.example`'daki `127.0.0.1` ile yapıyor.
- **Açık:**
  - Parolalar repodaki varsayılanlar (`postgres/postgres`, `stok_app/stok_app_dev`): bu
    makinedeki her süreç, başka yerel kullanıcı ve aynı Docker ağındaki konteynerler
    bağlanabilir. Parola rotasyonu WS-1 dışında.
  - Gerçek ikinci bir cihazdan deneme yapılmadı; ret aynı makineden ağ adresleriyle ölçüldü.
  - Uygulama sunucusu (`next start`) yerel ağda HTTP ile bütün arayüzlerde açık (T183).

### S20 — Yerel yedek dökümü (`pnpm db:backup`, WS-1.3a)
- **Tehdit:** döküm bütün kiracıların verisini taşıyor (süper kullanıcıyla alınıyor, RLS'e
  takılmıyor): parola özetleri, kişisel veri, alış fiyatları (INV-10). Yanlış yere yazılırsa
  sızar (public repo, buluta senkron klasör); yanlış veritabanından alınırsa ya da yarım
  kalırsa "yedek var" yanılgısı doğar; saklama yanlış çalışırsa sağlam yedeği siler.
- **Koruma:**
  - Dizin `%LOCALAPPDATA%\stok\yedek` ya da `STOK_BACKUP_DIR`. Gerçek yol (`realpath`,
    junction/`subst`/eşlenmiş sürücü çözülerek) repo içiyse, OneDrive altındaysa, göreli,
    sürücüsüz ya da `\\` önekliyse ret; dizin yaratılmadan önce ve sonra denetleniyor.
    Gerçek konum istenenden farklıysa (paketli uygulama yönlendirmesi) çıktıda söyleniyor.
  - Kaynak: yalnız yerel Docker ucu, compose `db` kapsayıcısı (`docker.ts` zinciri) ve
    uygulamanın `DATABASE_URL`'inin gösterdiği yerel port ile `stok` veritabanı (`OPS-10`).
  - Döküm `.partial`'a yazılıyor; içindekiler (`dbname: stok`, temel tabloların `TABLE` ve
    `TABLE DATA` girdileri) ve tam okuma geçmeden son adını ve `.sha256`'sını almıyor.
    Doğrulama veritabanına bağlanmıyor (`-d` yok); geri yükleme değil.
  - Saklama yalnız başarılı koşudan sonra, en yeni 14 kayıtlı döküm; bu koşunun dökümü,
    desen dışı dosyalar ve `.sha256`'sız dökümler silinmez. Yeni dosyalar `wx` ile.
  - Log ve çıktı yalnız meta veri: satır verisi, parola ve bağlantı adresi yazılmıyor.
  - Komut, junction/symlink içeren ya da uzantısız yoldan çağrılsa da gerçekten çalışıyor;
    çıktısız 0 dönmüyor. CI duman adımı çıkış kodunun yanında başarı satırlarını da arıyor (T196).
- **Katman:** `packages/db/src/backup.ts`, `backup-policy.ts`, `docker.ts`, `cli-entry.ts`.
- **Test:** `backup-policy.test.ts` (dizin kuralı win32 ve posix, TOC, saklama, kalıntı,
  durum), `backup.test.ts` (gerçek Docker, geçici `stok_test_backup_*` projesi: kesik ve
  bozuk arşiv reddi, yanlış veritabanı arşivi, yasak dizin, uzak uç, yanlış
  `DATABASE_URL`, saklama, `pg_dump` hatası, durmuş kapsayıcı, `--status` bozulmayı
  görüyor). On koruma `dogrula` ile kaldırılınca kırmızı görüldü (WS-1.3a). M1 ölçümü:
  kesik ve baytı bozulmuş arşivde `pg_restore --list` çıkış 0, tam okuma ret.
  `cli-entry.test.ts` (iki CLI gerçek yol, bağlantı ve uzantısız yol üzerinden; içe aktarma CLI
  başlatmıyor).
- **Açık:**
  - Döküm şifresiz; diskte okunabilir. Pilot makinesinde BitLocker kontrolü P-0'ın
    parçası (`OPS-11`). Özel bir `STOK_BACKUP_DIR`'in erişim yetkileri denetlenmiyor.
  - Yedek ve volume aynı diskte: disk arızasına ve cihaz kaybına karşı korumuyor (başka
    yere yedek kapsam dışı, `OPS-10`).
  - Döküm roller ve küme geneli nesneleri içermiyor; gerçek kurtarma prosedürü yazılmadı
    (`OPS-10`, T129).
  - Dropbox, Google Drive gibi diğer senkron klasörleri algılanmıyor (T193). Elle repoya
    kopyalanan döküm araç dışında.
  - Paketli bir uygulamanın (ör. Claude masaüstü) alt sürecinde varsayılan dizin paketin
    özel klasörüne yönleniyor (uygulama kaldırılınca silinir); komut bunu "Hedef" satırında ve
    bir uyarıyla söylüyor. Normal terminalde varsayılan dizin doğrulandı (T192, kapandı).
  - Saklama volume kuşağını ayırmıyor: kazara reset sonrası 14 başarılı koşu eski dökümleri
    döndürür; zamanlamadan (WS-1.3b) önce ele alınacak (T190).
  - `--status` yalnız en yeni dökümün SHA-256'sını yeniden hesaplıyor; geri
    yüklenebilirliğin kanıtı WS-1.4 tatbikatı.
  - Kaynağın uygulamanınki olduğu port numarasıyla doğrulanıyor, sunucu kimliğiyle değil:
    `localhost`/`::1` aynı portta başka bir loopback adresindeki ikinci bir PostgreSQL'e
    gidebilir (T198, doğrulanmadı).

### S21 — Toplu aktarım dosyası ve aktarım kayıtları (T171)
- **Tehdit:**
  - Kötü niyetli ya da bozuk Excel dosyası: küçük görünüp açılınca GB'larca büyüyen
    sıkıştırma bombası, dev görseller, ilişkili parçalar; tarayıcıyı ya da sunucuyu düşürür.
  - Tarayıcıda okunan satırlar istemci verisidir: kurcalanmış istek bilinmeyen alan,
    sınırsız hücre ya da beyandan fazla satır yazdırabilir; istemcinin sınıflandırmasına
    ("yeni/güncelleme, hangi ürün") güvenmek yanlış ürünü güncelletir.
  - Aktarım kayıtları ham hücreleri, yani alış fiyatlarını saklıyor (INV-10): başka
    kiracıya ya da çalışana görünmesi, uzun süre birikmesi.
  - Beklenmeyen hata günlüğe sorgu parametrelerini (fiyat, barkod) döker (T204).
- **Koruma:**
  - Dosya sunucuya gelmiyor. XLSX'ten yalnız hücre parçaları (çalışma kitabı, paylaşılan
    metinler, stiller, sayfalar) açılıyor; görsel ve diğer parçalar hiç açılmıyor, açılan
    toplam 64 MiB'ı aşarsa dosya reddediliyor (`XLSX_PARTS_BYTE_LIMIT`). Dosya en fazla
    100 MB, 20.000 satır, hücre 1.000 karakter.
  - Sunucu her eklemeyi şemayla sınırlıyor (`rawRowSchema`: yalnız tanınan alanlar, sınırlı
    metin; çağrı başına en fazla 5.000 satır, toplam beyandan fazla değil, aynı satır iki kez
    değil). Önizleme ve satır kararları sunucuda hesaplanıyor; istemcinin gönderdiği yalnız
    hücre metni.
  - `import_runs`, `import_run_rows`: FORCE RLS + `tenant_isolation` (migration 0013); her
    işlev `product:create` + `barcode:create` istiyor (yönetici ve yetkili çalışan, `SEC-17`). Rapor kayıttan
    okunuyor (`GET /api/rapor/aktarim?kayit=`); başka kiracının kaydı NOT_FOUND.
  - Kayıtlar 30 gün, yarıda kalmış yüklemeler 24 saat sonra siliniyor (cron bakımı ve yeni
    aktarım başı). Silme gerçek veriye ulaşamıyor: kayıtlardan gerçek tablolara yabancı anahtar
    yok. Ters yönde defterden `import_runs`'a FK var (0014, `DAT-25`): deftere bağlı kayıt
    silinemez ve temizlik onu atlıyor (`import-runs.test.ts`); bugün kayda bağlanan hareket yok.
    Fiyat geçmişi de kayda bağlanıyor (0018, `DAT-29`, kiracıyla birleşik FK): bağlı kaydın
    başlığı kalıcı, `DONE`/`CANCELLED` ise ham satırları 30 gün sonra siliniyor
    (`price-import.test.ts`, T224).
  - Dosyadan fiyat güncellemesi (T224, `PRC-16`): açık seçenek sunucuda önizleme token'ı ve
    seçeneklerle onaylanmadan uygulanmıyor; `applyRow` seçenekleri yalnız kira yenilemesinin
    ürettiği onay nesnesinden alıyor (`run-grant.ts`; taklit ya da başka kaydın onayı kapalı); DB
    CHECK onaysız açık seçenekli kaydın işlenmesini reddediyor. Korumalar `dogrula` ile
    kaldırılınca kırmızı görüldü (2026-11-27).
  - Mal kabulü (`PRD-26`, Dilim 1–2): genel hedef depo yok; satırın deposu kendi Ambar hücresinden
    ve envanterle ortak kuraldan (`depot-keys.ts`). Depo adı kiracı içinde `tr_norm` anahtarıyla
    aranıyor; yoksa onayda aynı kiracıda açılıyor (`resolveRunDepots`). Kapı depo kimliğini yazımda
    yeniden kiracı içinde arıyor: satır verisine yabancı depo yazılsa da stok o depoya girmiyor.
    Çok depolu işletmede boş Ambar stoğu değiştirmiyor (satır `SKIPPED`, önizlemede bildiriliyor).
    Aynı içerik sunucuda açık onay istiyor; hareket kiraya bağlı (`leaseGuard`). "Miktar"/"Adet"
    yalnız açık seçimle okunuyor; mevcut stok ve envanter miktarı seçilemiyor. Test
    `receipt-import.test.ts`; `dogrula`: Dilim 1'de aynı içerik onayı, hareket kira kontrolü ve
    hareket kanıtı; Dilim 2'de (2026-11-28) çok depo kuralı kaldırılınca kırmızı.
  - Yeni depo onayı (`PRD-32`, B4; kodda `52b5025`, push ve CI yok): dosyanın açacağı depo yalnız
    başlatma isteğinde `createNewDepots: true` ve `depotConfirmation` = o önizlemenin
    `previewToken`'ı ile açılıyor (`depotsConfirmed`, `import-runs.ts`). Her önizleme yeni bir
    kimlik üretiyor; başka sekmedeki ya da eski önizlemenin onayı geçmiyor. Alan gönderilmezse
    varsayılan `false`. Kontrol depoyu açan tek yolda: `resolveRunDepots(..., allowNew)`
    (`inventory-import.ts`) onay yokken açılacak depoya yazan bekleyen satır varsa hiçbir depo
    açmıyor ve `IMPORT_DEPOT_UNCONFIRMED` (409) dönüyor. Böylece ekrandaki kutu ve önizleme
    doğrudan istekle atlanamıyor. Onaysız önizlemede o depoya atıf yapan satır (miktarı boş ya da
    0 olan dahil) tamamen atlanıyor; ürün ve fiyat da yazılmıyor. Önizleme şeması `.strict()`;
    depo araması kiracı içinde (`withTenant`, `tenant_id`). Test `receipt-import.test.ts`,
    `inventory-update.test.ts`, `inventory-runs.test.ts`; `dogrula` (2026-12-15, yalnız `stok_test_*`)
    4/4 ve KK2 2/2 kırmızı, geri kondu.
  - Mal Kabul'de belirsiz stok kodu (`DAT-37`) ve farklı birim (`DAT-36`) satırı sunucuda
    reddediliyor; `dogrula` ile kaldırılınca kırmızı (2026-12-15).
  - Beklenmeyen hata yalnız sınıf, SQLSTATE ve constraint adıyla loglanıyor (`messageOf`,
    `logUnexpected`).
- **Katman:** `packages/core/src/sheet.ts`, `product-file.ts`, `import.ts`, `import-runs.ts`,
  `depot-keys.ts`, `sku-keys.ts`, `inventory-import.ts` (`resolveRunDepots`);
  `packages/db/migrations/0013_import_runs.sql`; `apps/web/src/app/(panel)/urunler/aktar/`,
  `apps/web/src/app/api/rapor/aktarim/route.ts`.
- **Test:** `import.test.ts` (değerler-yalnız okuma, 70 MB görsel açılmıyor, sıkıştırma bombası,
  zip olmayan dosya, 100 MB sınırı, hücre kesme); `import-runs.test.ts` (şema reddi, beyandan
  fazla ve mükerrer satır, çalışan reddi, başka kiracı NOT_FOUND, temizlik yalnız süresi dolan
  kayıtları siliyor ve ürün/barkod/hareket sayıları değişmiyor); `rls.test.ts` FORCE taraması;
  `route-authz.test.ts` (rapor: oturumsuz, çalışan, başka kiracı). Korumalar `dogrula` ile
  kaldırılınca kırmızı görüldü (T171).
- **Açık:**
  - Kayıtlar 30 gün boyunca kiracının yöneticilerine açık; aktarımı başlatan kullanıcıyla
    sınırlı değil (rapor bağlantısı paylaşılabilir, yalnız aynı işletmenin yöneticisi açar).
  - Fiyat geçmişine bağlı ama `RUNNING` kalmış (terk edilmiş) kaydın ham satırları, yani alış
    fiyatları, süresiz kalıyor (T253).
  - Mükerrer Mal Kabul (`DAT-38`): aynı içerik yeni bir aktarım kaydı olarak yeniden
    uygulanırsa önceki kayıtta işlenen satırlar tanınmıyor; hareket anahtarı kayda bağlı
    (`receiptKey(runId, rowNumber)`). Sunucu yalnız açık tekrar onayı (`confirmRepeat`) istiyor;
    ekran riski açıkça söylüyor ve kutu varsayılan kapalı. Onaylanırsa önceki satırların stoğu
    ikinci kez eklenir; geri alma yalnız düzeltme hareketiyle (`DAT-33`). Otomatik satır atlama
    yok (T295, yayın sonrası aday). Aynı kaydın sürdürülmesi satırı yeniden yazmıyor.
  - Sütun eşleştirme kuralları (belirsiz fiyat başlığı engeli `PRC-17`, miktar onayı `PRD-28`)
    yalnız tarayıcı işçisinde; sunucu başlık ile alan eşleşmesini yeniden denetlemiyor (T296).
    Doğrudan istek gönderen aktarım yetkilisi kendi işletmesinde maliyet sütununu fiyata
    eşleyebilir; fiyat yine sunucudaki önizleme onayıyla yazılıyor (`PRC-16`).
  - Depo açma ayrı `depot:manage` kontrolü istemiyor; aktarım yetkisi olan roller bugün
    `depot:manage`'a da sahip (`roles.ts`, `SEC-17`). Uyum yalnız rol tablosundan geliyor.
  - Tarayıcıda 100 MB'lık dosya belleğe okunuyor; çok düşük bellekli cihazda işçi düşerse
    kullanıcı "dosya bu tarayıcıda okunamadı" görür (veri yazılmaz).
  - Arşiv açma kütüphanesi `unzipper` (`exceljs` üzerinden): GHSA-2756-j7rr-9464 /
    CVE-2026-59972 (Zip Slip, `Extract` ve `Open`; ≤ 0.12.3). Uygulama o yolu çalıştırmıyor:
    Excel okuma `xlsx.load` (JSZip), yazma `writeBuffer`; yüklenen dosya diske açılmıyor.
    `exceljs` düzeltilmiş sürümü isteyen kararlı sürüm çıkarmadığı için `exceljs>unzipper`
    0.12.5'e override edildi (T268, `SEC-15`; `pnpm-workspace.yaml`). 0.12.5'in istediği ama
    bildirmediği `@aws-sdk/client-s3` derlemede bir yer tutucuya yönleniyor
    (`apps/web/src/server/aws-sdk-s3-unavailable.ts`); çağrılırsa açık hata veriyor. `exceljs`
    2023'ten beri kararlı sürüm çıkarmıyor; kalan orta seviye bulguları (`uuid`, `glob`)
    `SEC-15`'te; `glob` henüz değerlendirilmedi (T269).

### S22 — Depo kimlikleri ve envanter düzeltmesi (çok depo Dilim 1)
- **Tehdit:**
  - Başka kiracının depo, ürün ya da aktarım kaydı kimliğiyle hareket yazmak: yabancı anahtar
    RLS'i atlıyor, hareket başka işletmenin deposuna bağlanır ya da başka işletmenin stoğu
    hakkında bilgi sızar.
  - Çalışanın sayım düzeltmesi (`COUNT_ADJUST`) yazarak stoğu istediği değere getirmesi ve
    açığı gizlemesi.
  - Çağıranın işaret hatası (artış yerine azalış) ya da önizlemeden sonra araya giren satışın
    envanter dosyasıyla ezilmesi; deposu bilinmeyen eski stoğun iki kez sayılması.
  - Depo adında görünmez fark ("Merkez  Depo") ya da kontrol karakteriyle ikinci bir depo açmak.
- **Koruma:**
  - `depots`: ENABLE + FORCE RLS + `tenant_isolation` (migration 0014). Verilen depo kimliği kapıda
    kiracı içinde aranıyor, yoksa NOT_FOUND (varlığı sızmıyor); ürün kimliği de kiracı içinde.
  - `import_run_id` kiracıyla birleşik FK ile `import_runs(tenant_id, id)`'ye bağlı: başka
    kiracının kaydına bağlanan hareket veritabanında reddediliyor. `depot_id` tek sütunlu FK;
    kiracı kontrolü kapıda ve RLS'te (ADR-008).
  - Envanter düzeltmesi yalnız `createMovement`'ın sunucuya özel seçeneğiyle; seçenek
    `count:approve` istiyor (yönetici ve yetkili çalışan, `roles.ts`, `SEC-17` U2). `COUNT_ADJUST` normal hareket şemasından
    seçilemiyor. Sebep ve işaret sunucuda hedef ile beklenen miktarın farkından türüyor. Kilit
    altında depo miktarı beklenenden farklıysa ya da üründe atanmamış stok varsa `STOCK_CHANGED`,
    hareket yazılmıyor.
  - Envanter aktarımında geç kalan işleyici (T254): satırı aldıktan sonra kayıt iptal edildiyse ya
    da kira başka işleyiciye geçtiyse ne ürün açılıyor ne sayım hareketi yazılıyor.
    `createMovement`'ın sunucuya özel `guard` seçeneği stok satırı kilitlendikten hemen sonra
    kaydı `FOR SHARE` ile `RUNNING` ve kira token'ı için sınıyor (`leaseGuard`,
    `IMPORT_RUN_LEASE_LOST`); ürün açılışı aynı kontrolü `insertProduct`'ın `guard`'ıyla yapıyor.
    Ürünü açtıktan sonra kira kaybedilen satır `FAILED` ("ürün eklendi, stok yazılmadı"), işlenmemiş
    görünmüyor. Test: `inventory-lease.test.ts`.
  - Envanteri Güncelle ürün adımı (`PRD-26` Dilim 2): ürün bilgisi ve fiyat ürün aktarımının
    `applyProductStep`'i ile yazılıyor; kira (`guard`), önizlemedeki ürün sürümü ve fiyat yetkisi
    (`RunPriceGrant`) aynı. Fiyat yalnız seçilen sütundan ve sunucudaki önizleme kimliği onayıyla
    (`checkPriceConfirmation`, ürün aktarımıyla ortak). Ürün önizlemeden sonra değiştiyse satır
    `Çakışma`, stok da yazılmıyor. Ürün adımından sonra kira kaybedilen satır `FAILED` ("ürün bilgisi
    güncellendi, stok yazılmadı"). Test `inventory-update.test.ts`; `dogrula` (2026-11-28): fiyat
    onayı, seçilmeyen fiyat, ürün adımı kirası, depo satırı çelişkisi, değişmeyen ürün ve kesinti
    sürümü kaldırılınca kırmızı.
  - Depo adı anahtarı kırpılmış, iç boşlukları teklenmiş `tr_norm` (üretilmiş sütun, kiracı içinde
    tekil); ad 1–100 karakter, kontrol karakteri yok (CHECK).
  - Depo transferi (atama T223, depodan depoya T233; `DAT-27`): yalnız `transferStock`, `count:approve`
    istiyor (çalışan FORBIDDEN). Kaynak ve hedef depo kimlikleri kapıda kiracı içinde aranıyor,
    yoksa NOT_FOUND. `TRANSFER_*` normal hareket şemasından seçilemiyor; "transfer sebebi ⇔
    `transfer_id` dolu" DB CHECK'i tek bacaklı transferi veritabanında reddediyor. Test:
    `transfers.test.ts`; `dogrula` (2026-11-05): kaynak depo kiracı araması kaldırılınca başka
    kiracının deposu NOT_FOUND yerine INSUFFICIENT_STOCK aldı (kırmızı).
  - Depo yönetimi (T226, `PRD-29`): açma, yeniden adlandırma, arşivleme ve etkinleştirme yalnız
    `depot:manage` ile (yönetici ve yetkili çalışan, `roles.ts`, `SEC-17`); kontrol core'da (`depot-management.ts`),
    `/depolar` sayfasındaki yönlendirme ek katman. Depo kiracı içinde aranıyor; başka kiracının
    depo kimliği `NOT_FOUND`. Arşivli depoya hareket tek yazma kapısında reddediliyor
    (`resolveDepot`, `DEPOT_ARCHIVED`): hareket depo satırını `FOR KEY SHARE` okuyor; arşiv önce
    aktif depoları kimlik sırasıyla `FOR NO KEY UPDATE`, sonra hedefi `FOR UPDATE` kilitliyor ve
    stoğu kilitten sonra sayıyor. Böylece arşivle yarışan hareket arşivli depoya stok yazamıyor,
    eşzamanlı iki arşiv son aktif depoyu arşivleyemiyor. Dosyadaki arşivli depo adı depoyu
    etkinleştirmiyor ve yeniden açmıyor. Test: `depot-management.test.ts`,
    `t226-depo-yonetimi.spec.ts`. `dogrula` (2026-12-08, yalnız `stok_test_*`; her biri
    kaldırıldı, kırmızı görüldü, geri kondu): kapıdaki arşiv reddi; kapıdaki `KEY SHARE` kilidi;
    arşivin hedef kilidi; stok kontrolü; son aktif depo kontrolü; arşivleri sıraya sokan kilit;
    `depot:manage` kontrolü; seçim listesindeki aktif filtresi; envanter aktarımındaki arşiv
    dalı; sayfadaki yönetici yönlendirmesi (E2E); depo vermeyen hareketin tek depoyu kilitli
    yoldan çözmesi (kaldırılınca etkinleştirme ve arşivle yarışan hareket arşivli depoya yazdı).
- **Katman:** `packages/core/src/movements.ts`, `depot-management.ts`;
  `packages/shared/src/schemas.ts`, `roles.ts`; `packages/db/migrations/0014_depots.sql`,
  `0020_depot_archive.sql`.
- **Test:** `depots.test.ts` (başka kiracının depo, ürün ve aktarım kimliği; çalışan reddi; normal
  şemadan `COUNT_ADJUST` reddi; `STOCK_CHANGED`, kilit altında araya giren satış dahil; ad
  normalizasyonu ve CHECK; uygulama rolüyle başka kiracının deposu görünmüyor); `rls.test.ts`
  FORCE taraması yeni tabloyu kapsıyor. `dogrula` (2026-10-27, yalnız `stok_test_*`):
  `count:approve` kaldırılınca kırmızı; depo kiracı filtresi tek başına kaldırılınca FORCE RLS
  koruyor (yeşil), filtre ve `depots` RLS birlikte kaldırılınca 2 test kırmızı; beklenen depo
  miktarı ve atanmamış stok kontrolleri kaldırılınca kırmızı. Ürün kimliği yolunda kiracı filtresi
  kaldırılınca `products` RLS koruyor (yeşil).
- **Açık:**
  - Bugün kapıyı envanter seçeneğiyle çağıran üretim yolu ve depo açan yol yok; dosya hattının
    korumaları (fiyat sütunlarının sunucuya gitmemesi, aynı içerik onayının sunucuda zorunlu
    olması) Dilim 2'de yazılacak (T218).
  - Depoyu kimin açtığı, yeniden adlandırdığı ve arşivlediği izlenmiyor (T267). Arşivleme
    `PRD-29` ile geldi (T226).
  - Geri dönüş sınırı: migration 0020'den önceki uygulama imajı `archived_at` sütununu tanımaz;
    o imaja dönülürse arşivli depolar yeniden seçilebilir ve hareket alır (`PRD-29`).
  - `stok_app` rolünün `depots` üzerinde DELETE yetkisi duruyor; uygulamada depo silen yol yok
    ve hareketi olan depoyu yabancı anahtar korur. Yetki daraltılmadı.
  - FK'ların genel kiracı-bileşik olmaması S1'in açığı olarak duruyor (T153).

---

### S23 — Tüm verileri temizleme (T257, ADR-010)
- **Tehdit:**
  - Çalışanın ya da yetkisiz bir isteğin işletmenin bütün stok verisini silmesi; ekrandaki onayın
    atlanması (istek elle gönderilir).
  - Uygulama rolünün defter istisnasını taklit edip tek tek hareket silerek açığı gizlemesi (S3).
  - Temizliğin başka işletmenin verisine ulaşması ya da başka işletmeleri kilitlemesi.
  - Temizlik sürerken süren yazmaların silinen işletmeye eski veri bırakması; işlenmekte olan
    aktarımın kalanının boş işletmeye yazılması.
  - Defter silindiği için temizliğin izsiz kalması.
  - (MK-006) Yetkisi düşürülmüş, pasifleştirilmiş ya da oturumu iptal edilmiş bir yöneticinin
    15 dakikalık erişim belirteciyle silmesi; açık bırakılmış bir ekrandan silme; gecikmiş ya da
    ikinci sekmeden gelen isteğin, arada yapılmış temizlikten sonra girilen veriyi silmesi.
- **Koruma:**
  - Kapı `resetTenantData`: `data:reset` yalnız yönetici (`roles.ts`, rol matrisi); şema
    `confirm: true` istiyor (`z.literal(true)`); aktör oturumdan, kullanıcı kimliği kayda yazılıyor.
  - (MK-006, 2026-12-12) Şema `.strict()`: `confirm`, `password`, `lastResetId`; istemciden gelen
    `tenantId` doğrulama hatası. Sıra: (1) kullanıcı satırı veritabanından: aktif, rolü `data:reset`
    veriyor, `token_version` erişim belirtecindeki `ver` ile aynı (`Actor.tokenVersion`; yoksa ret);
    parola sayacından ÖNCE, eski ya da yetkisiz oturum hesabın sayacını artıramıyor. (2) Hesabın
    kendi parolası, giriş ile ORTAK `LOGIN_EMAIL` sayacı (5. hatada 15 dk kilit, `SEC-16`;
    kilitliyken doğru parola da ret, giriş de kilitli); scrypt transaction dışında. Yanlış parola
    kalan hakkı sunucudaki sayaçtan döndürüyor (istemcide sayaç yok); kilit `DATA_RESET_LOCKED`. Parola hiçbir hata metnine, günlüğe ya da
    kayda girmiyor. (3) Transaction'da: `lock_timeout` 10 sn; kiracıya özel
    `pg_advisory_xact_lock` (temizlik istekleri sıraya giriyor; `stok_app` `tenants`'ı
    kilitleyemiyor); kullanıcı satırı `FOR SHARE` ile yeniden denetleniyor (eşzamanlı rol değişikliği
    ya da pasifleştirme temizlik bitene kadar bekliyor) ve parola özeti doğrulanan özetle aynı
    olmalı (parola değişikliği ile oturum iptali ayrı transaction'lar); son `tenant_resets` kaydı
    pencerenin gördüğüyle (`lastResetId`) aynı değilse `DATA_RESET_STALE`. `reset_at`
    `clock_timestamp()` ve `tenants` satır kilidi altında yazıldığı için son kayıt commit sırasıyla
    belirleniyor. Ekran işletme adını gösteriyor; hatada parola ve kutucuk boşalıyor, bağlam
    tazeleniyor, istek kendiliğinden tekrar gönderilmiyor.
  - Silme tek SQL fonksiyonunda (`tenant_reset_data`, migration 0019): SECURITY DEFINER, sabit
    `search_path = pg_catalog, public, pg_temp` (`pg_temp` sonda: geçici tabloyla gölgeleme yok), sahibi NOLOGIN `stok_reset` (superuser değil, BYPASSRLS yok,
    `stok_app` üyesi değil), `EXECUTE` yalnız `stok_app`'te. Kiracı parametre değil,
    `current_tenant_id()`; bağlamsız çağrı 42501. `stok_reset` FORCE RLS'e tabi, her DELETE kiracı
    süzüyor.
  - Defter tetikleyicisi DELETE'e yalnız `current_user = 'stok_reset'` ve kendi kiracısında izin
    veriyor; `stok_app` `app.*` ayarı kursa da DELETE yetkisi yok (42501); sahip rolü yine 23001.
  - Kilit sırası: işletmenin `tenants` satırı FOR UPDATE (FK denetiminin FOR KEY SHARE'iyle
    çakışıyor: başlamış INSERT'ler önce bitip siliniyor, yenileri bekliyor); aktarım kayıtları FOR
    UPDATE (PREVIEWED → RUNNING geçişi bekliyor; RUNNING varsa ret). Tablo kilidi yok; öteki
    işletmeler beklemiyor. `lock_timeout` 10 sn; kilitlenme ya da zaman aşımında hiçbir şey silinmiyor.
  - İz: `tenant_resets` (kim, ne zaman, satır sayıları); FORCE RLS, `stok_app` yazamıyor.
- **Katman:** `packages/db/migrations/0019_tenant_reset.sql`, `packages/core/src/tenant-reset.ts`,
  `packages/shared/src/roles.ts`; `apps/web/src/app/(panel)/ayarlar/` (bölüm yalnız `data:reset`
  olana).
- **Test:** `tenant-reset.test.ts` (yönetici onayla siler, öteki işletme aynı; çalışan FORBIDDEN;
  onaysız ret; RUNNING ret; commit edilmemiş ürün ve hareket kalmıyor; bekleyen yazma sonra ve
  öteki işletme beklemiyor; PREVIEWED → RUNNING yarışı; uygulama ve sahip rolüyle DELETE reddi;
  bağlamsız çağrı; `tenant_resets` yazılamıyor; fonksiyon sahibi, SECURITY DEFINER, search_path,
  ACL; rol bayrakları ve üyelik), web `ayarlar/actions.test.ts`, e2e `t257-veri-temizleme`.
  `dogrula` (2026-11-28, yalnız `stok_test_core`): işletme satırı kilidi → 2 kırmızı; aktarım kaydı
  kilidi → 1; tetikleyici rol koşulu → 1; RUNNING reddi → 1; yetki → 1; sunucu onayı → 1.
  MK-006 testleri (`tenant-reset.test.ts` +8, web +2): yetkisi düşürülen, pasif ve iptal edilmiş
  oturum; denetim ile silme arasında yetki, sürüm ve parola değişikliği; eşzamanlı rol değişikliği
  bekliyor; yanlış, eksik parola ve kilit; parola sızmıyor; `tenantId` reddi; sıralı ve eşzamanlı
  mükerrer istek; depolu işletme (atama, transfer, geri alma, arşivli depo, ürün geçmişi). `dogrula`
  (2026-12-12, yalnız `stok_test_core` ve `stok_test_web`): 13 mutasyonun 13'ü kırmızı (rol,
  aktiflik, sürüm, parola, sayaç kilidi, işaretçi, advisory kilit, `FOR SHARE`, transaction içi
  denetim, özet karşılaştırması, parola öncesi denetim, `.strict()`, belirteçten ve yenilemeden
  sürüm taşıma); dosyalar yedekle birebir geri kondu.
  Manuel kabul eki (2026-12-12): kalan hak 4→1, 5. hatada `DATA_RESET_LOCKED` 900 sn, girişteki
  hatanın kalan hakkı düşürmesi, kilitliyken deneme süreyi uzatmıyor, süre dolunca yeniden 5 hak
  (4→1, 5. hatada yine 900 sn), tedarikçi fiyat geçmişi birebir korunuyor; `rate-limit.test.ts`
  15 dk sabit e-posta kilidi, kilit sonrası yeni 5 hak, bitiş sınırı (1 ms önce kilitli, tam anda
  yeniden kilit, 1 ms sonra yeni tur), pencere ≥ en uzun kilit değişmezi ve değişmeyen adres
  politikası. `dogrula` (yalnız `stok_test_core`, `stok_test_web`): kalan hakkın kaldırılması 3
  kırmızı, kilit kodu dönüşümünün kaldırılması 2, kilit tabanını 60 sn'ye döndürmek 7, pencereyi
  60 dk'ya döndürmek 4; dosyalar yedekle aynı özetle geri kondu.
- **Açık:**
  - Kilit denetimi ile sayaç artışı arasında eşzamanlı denemeler eşiği aşabilir; gösterilen kalan
    hak bir üst sınır (T283).
  - Geri alınamaz: tek işletmeye özel geri yükleme yok; yedekten yalnız bütün veritabanı gelir.
  - Temizlik sırasında bekleyip sonra yazılan istek yeni veri olarak kalır (sıralanır).
  - Parola sayacı girişle ortak (kullanıcı kararı 2026-12-12): temizlik penceresindeki yanlış
    parolalar giriş kilidini de tetikler. Temizlik isteğinde adres (`LOGIN_IP`) sayacı yok; hesap
    sayacı tek hesaba denemeyi kesiyor.
  - Advisory kilit yalnız `resetTenantData` yolunu sıralar; fonksiyonu doğrudan çağıran başka bir
    yol yok (`tenants` satır kilidi yine sıralıyor, ama işaretçi denetimi o yolda yok).
  - Uygulama sunucusu ele geçirilirse kiracı bağlamını seçebilir: RLS ile aynı güven modeli (ADR-002).

## Katmandan bağımsız açıklar

- **Güvenlik başlıkları yok:** CSP yok, `frame-ancestors`/X-Frame-Options yok; panel iframe'e konabilir (T137). CSP eklenirken telefon okutması için `'wasm-unsafe-eval'` ve kamera izni gerekecek (T137 notu).
- **Yönetici eylemleri için denetim izi yok** (T141).
- **Harici izleme ve alarm yok:** güvenlik olayları dahil (T129).
- **Repo public:** güvenlik tasarımı ve demo kimlik bilgileri herkese açık (T120). Kararlı dal `main` 2026-11-03'ten beri ruleset ile korumalı (PR + zorunlu CI). `development`'a doğrudan push serbest ve orada kırmızı CI'ı ruleset durdurmaz (`OPS-13` koruma modeli); bu düzen PR öncesi güvenlik incelemesinin yerine geçmez (T140).
