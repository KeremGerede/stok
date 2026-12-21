# CURRENT_STATE

Yalnız BUGÜNÜN gerçeği. Her merge'te ya da durum değiştiğinde güncellenir; eski
satırlar silinir (tarihçe git'te). Ayrıntı yazılmaz: işler → `TODOS.md`,
kararlar → `DECISIONS.md`, model → `PROJECT_BRAIN.md`.

**Tarih:** 2026-12-21 · **Depo:** `KeremGerede/stok` (eski adres `asadexa/stok` GitHub'da
yönlendiriliyor) · **Çalışma branch'i:** `development` · **Kararlı dal:** `main` (varsayılan dal).
`origin/main` = `origin/development` = `d7dd503` (PR #33 merge commit'i, `development` → `main`,
2026-12-21; içinde PR #32, `feature/tasarim-v2-temel` belgeleri). `51793e2` → `d7dd503` farkı yalnız
belge (`CURRENT_STATE.md`, `README.md`, `TODOS.md`, `docs/uretim-runbook.md`); kod ve migration
aynı. `d7dd503` CI'ı (GitHub Actions'ta doğrulandı, 2026-12-21): `main` push çalışması `50748555077`
ve `development` push çalışması `50754075282`, ikisi de 3/3 iş başarılı (Windows lint + typecheck +
derleme, typecheck + test, demo yolu). Aşağıdaki ayrıntılı CI sonuçları
`51793e2`'ye ait.
`main` push CI'ı (çalışma `50094074222`, `51793e2`) üç işiyle
yeşil; PR #31 CI'ı (`50091470610`) ve PR #30 CI'ı (`50080701126`) da yeşil. Her koşuda
1.955/1.955 test (shared 120, db 327, core 1.251, web 257), tam E2E 171 geçti ve 4 atlandı
(`PRD-33`), drift "No schema changes", bağımlılık denetiminin `--audit-level=high` kapısı geçti;
orta seviye bulgular açık (üretimde 3, tümünde 4; T310).
PR #31'in kapsamı: `94e0f3d`'den bu yana bütün `development` işleri (T259, T260, T262, T127,
T245, T271, T278–T280, T292, tasarım v2 T299 S2–S9 ve diğerleri); migration 0020–0025.
**Canlı:** Lightsail `51793e2`'de, migration 0025'e kadar (2026-12-17; ayrıntı "Deploy").
**Ticari yayın: NO-GO** (2026-12-17 ön kontrol kararı; Lightsail yalnız demo/staging, `OPS-14`).
Engeller: T120 (P0), T42 / `OPS-01` (üretim ortamı), `OPS-12` (ayrı test ortamı), T129 ve aşağıdaki
P0 / P1 blocker tablosu.
**Aktif iş (2026-12-02):** T259 yeni ürün formunda başlangıç stoğu ve eksik fiyat simgesi; yerelde
`development`'ta `8773242`, CI #168 yeşil (1.604/1.604 test, E2E 61/61); manuel kabul ertelendi (kullanıcı kararı 2026-12-02), T259
açık (TODOS T259, `PRC-05` istisnası). `main` PR'ı ve dağıtım yok.
**Aktif iş (2026-12-03):** T260 stok listesinden alış/satış fiyatı güncelleme, "Fiyatı eksik"
süzgeci ve 1.000 ₺ üstü ürün formu hatasının düzeltmesi; `development`'ta `6025c87`, CI #170 yeşil
(1.612/1.612 test, E2E 62/62; ilk denemedeki E2E kırmızısı ilgisiz test yarışı T261, yeniden
koşuda yeşil); manuel kabul ertelendi (kullanıcı kararı 2026-12-03), T260 açık.
**Aktif iş (2026-12-03):** T262 Aşama 1, sekmeli ürün ekranı ve ürün sayfasından giriş/çıkış/sayım
(`PRD-27`); `development`'ta `b069781`, CI #172 yeşil (1.629/1.629 test, tam E2E 64/64); manuel
kabul ertelendi (kullanıcı kararı 2026-12-03), T262 açık. Aşama 2 (stok listesinden hızlı stok
işlemi penceresi) `3a54183`, CI #174 yeşil (1.634/1.634 test, tam E2E 66/66); manuel kabul
ertelendi. `main` PR'ı ve dağıtım yok.
**Aktif iş (2026-12-04):** T258 `/stok`'ta yazarken arama; `development`'ta `0c59982`, CI #176
yeşil (çalışma `47384792955`; üç iş, 1.634/1.634 test, tam E2E 71/71, T258 testleri 5/5); manuel
kabul bekliyor (ertelendi), T258 açık. Yerelde standart `pnpm lint` (izlenmeyen `~/` klasörü) ve
`pnpm test` (T207 zaman aşımı) kırmızı; ikisi de CI'da görülmedi. E2E izole `stok_test_e2e_t258`'de
koştu. Yerel demo veritabanının güncel durumu aşağıdaki "Yerel demo veritabanı" satırında.
**Aktif iş (2026-12-05):** T263 kayıt sürerken ayrılma uyarısı ve sonucu belirsiz kayıt (`PRD-27`
eki); `development`'ta `eb26072`, CI #178 yeşil (çalışma `47652775114`; üç iş, 1.634/1.634 test,
lint 305 dosya 0 hata, drift temiz, tek tam koşuda E2E 76/76, T263 testleri 5/5); manuel kabul
bekliyor (ertelendi), T263 açık. Mükerrer kayıt riski azaldı, kapanmadı: dört kalan risk T264'te.
Yerelde görülen T206, T207 ve gece cron saat dilimi (T121) kırmızıları CI'da görülmedi; yerel kapı
sonuçları TODOS T263'te, yerel E2E izole `stok_test_e2e_t263`'te koştu.
**Aktif iş (2026-12-06):** T211 stok listesi aramasında aktif barkodla tam eşleşme (`DAT-31`); liste,
yazarken arama, üst şerit, Ctrl+K ve Excel aynı koşulu kullanıyor. `development`'ta `2cf3233`,
CI #180 yeşil (çalışma `47667196758`; üç iş, 1.643/1.643 test, lint 306 dosya 0 hata, drift temiz,
tek tam koşuda E2E 77/77, T211 1/1, `b2b-tedarikci` 4/4). `2cf3233` itibarıyla `development`,
`main`'in 14 commit önünde, 0 geride; bu sayıya sonraki belge commit'leri dahil değil. Temel
manuel kabul 2026-12-11'de geçti (aşağıdaki "Temel manuel kabul" satırı), T211 açık;
TEKNIK_SARTNAME'deki eski ifade TODOS T211'de. Yerelde görülen T206, T207, T121 ve T265 CI'da görülmedi;
performans kapsamı, sonuç limiti ve kalan riskler TODOS T211'de.
**Aktif iş (2026-12-07):** T266 T263 E2E "ürün sayfası" testinin aralıklı takılması (CI #181
deneme 1–2 kırmızı, deneme 3 yeşil; `e29b382` yalnız belge). Yalnız test dosyası değişti;
`development`'ta `1590670`, CI #182 ilk denemede yeşil (çalışma `47705505761`; üç iş, 1.643/1.643
test, lint 306 dosya 0 hata, drift temiz, tam E2E 77/77, T263 testleri 5/5, önceden takılan test
3,6 s; bekletilen istek sunucuya ikinci kez gitmedi). Takılma yerelde üretilemedi (önce 10/10,
sonra 10/10). Geliştirme tamamlandı, CI doğrulandı, gözlem sürüyor: tek yeşil koşu kesin çözüm
kanıtı değil, T266 açık; ayrıntı TODOS T266'da. T263 ve T264 ürün riskleri ve manuel kabul
durumları değişmedi.
**Yerel demo veritabanı (2026-12-09):** `stok` (`127.0.0.1:5433`) 24/24 migration'da (0000–0023).
Migration 0023 (T271, `movements_transfer_reversal_pair`; `51c3140`) 2026-12-09'da `pnpm migrate`
ile hatasız uygulandı; canlı veritabanına uygulanmadı. Öncesinde migration 23, açık bağlantı ve
`stock_movements` kilidi 0; demoda depo, transfer satırı ve ters hareket 0. Kalıcı doğrulanmış yedek:
`C:\stok-yedek\stok-20261209-140424Z.dump` (1.224.850 bayt), SHA-256
`baf95bffa85b4600fdea316f510955ebc638badc203ac91c1e087c886c99c41f` (dosyadan yeniden hesaplandı,
`.sha256` ile aynı); izole `stok_test_restore_demo_m0023` veritabanına geri yüklendi (`pg_restore`
çıkış 0), bütün tablo özetleri aynı, tek fark iki CHECK kısıtının parantez yazımı. Aynı gün
`STOK_BACKUP_DIR` verilmeden alınan `stok-20261209-140359Z.dump` uygulamanın özel klasörüne düştü;
kalıcı yedek sayılmaz. Mevcut veri korundu: migration öncesi ve sonrası bütün veri tablolarının özeti
aynı; ürün 1.082, barkod 1.174, stok hareketi 5.996, projeksiyon 267 satır, defter ile projeksiyon
uyuşmazlığı 0, ürün değişikliği ve fiyat geçmişi 0 kayıt; politika 19, RLS bayrağı 18, yetki 77,
indeks 55, CHECK kısıtı 116, sütun 210 ve eski 3 tetikleyici ile 42 fonksiyonun özetleri aynı. Fark
yalnız 0023'ün nesneleri: migration kaydı 23 → 24, ertelenmiş (`DEFERRABLE INITIALLY DEFERRED`)
`movements_transfer_reversal_pair` tetikleyicisi, yeni `guard_transfer_reversal_pair` fonksiyonu,
güncellenen `guard_movement_reversal` gövdesi. İzole doğrulama (`stok_test_core`, hedef sınandıktan
sonra): `transfer-reversal.test.ts` ve `reversal.test.ts` 79/79 (T271 32, T127 47; tek bacak COMMIT
reddi, iki bacak kabulü, ikinci bacak hatasında geri sarma, mükerrer geri alma, yanlış miktar, başka
kiracı, toplam stok); test öncesi ve sonrası demo hareket özeti aynı. Salt okunur duman testi
`2df867e` geliştirme sunucusunda 22/22 (0022 turuyla aynı kapsam); tur sonrası özetler aynı. Demoda
depo olmadığından T271 transfer ve atama senaryoları yalnız izole ortamda sınandı. İşlem güvenliği:
her yazmadan önce veritabanı adı, sunucu, sistem kimliği ve oid doğrulandı; demoda yalnız migration
yazıldı, koruma betiği demoda çalışmadı. Kanıt: `C:\stok-yedek\migration-0023-oncesi-20261209` ve
`migration-0023-sonrasi-20261209`.
Önceki adım (2026-12-09): migration 0022 (T245, `product_changes`; `42519d0`) `pnpm migrate` ile
hatasız uygulandı; canlı veritabanına uygulanmadı. Öncesinde migration 22, açık bağlantı ve kilit 0.
Doğrulanmış yedek: `C:\stok-yedek\stok-20261208-210837Z.dump` (1.217.930 bayt), SHA-256
`5a8b9de4c7b81d451a6cc588dd1a234a8a39195919f13d9fc5525ce4d49b28e4`; izole
`stok_test_restore_demo_m0022` veritabanına geri yüklendi (`pg_restore` çıkış 0), bütün tablo
özetleri aynı, tek fark aynı iki CHECK kısıtının parantez yazımı. Mevcut veri korundu: migration
öncesi ve sonrası bütün veri tablolarının özeti aynı; ürün 1.082, barkod 1.174, stok hareketi 5.996,
projeksiyon 267 satır, toplam stok 118.119, defter ile projeksiyon uyuşmazlığı 0, fiyat geçmişi 0
kayıt; eski tabloların RLS, politika, yetki, indeks, kısıt ve sütun özetleri aynı. Fark yalnız
0022'nin nesneleri: migration kaydı 22 → 23, tablo 17 → 18, kısıt 105 → 116, indeks 52 → 55,
`product_changes` politikası ve yetkileri, yeniden tanımlanan `tenant_reset_data`. `product_changes`
BOŞ (0 satır); geriye dönük kayıt üretilmedi. İzole doğrulama: `product-changes.test.ts` 32/32 ve
`tenant-reset.test.ts` 15/15 (`stok_test_core`); `stok_test_mig_t245b` kopyasında ROLLBACK'li tek
işlemde koruma senaryoları 8/8. Salt okunur duman testi `97636af` geliştirme sunucusunda proje
Playwright'ı ile 22/22 (giriş, 9 panel sayfası, "Geri al" önizlemesi ve onaysız kapanışı, ürün
sayfası sekmeleri ve sırası, Değişiklikler boş durumu, Fiyat Geçmişi; konsol, sayfa ve 5xx hatası
0); tur sonrası durum kaydı aynı. **Sapma:** koruma betiği (`t245-after.sql`) migration'dan hemen
sonra bir kez yanlışlıkla demo veritabanında çalıştı; tek işlemde satır denedi ve işlem geri
sarıldı. Kalıcı değişiklik yok: `product_changes` 0 satır (`pg_stat_user_tables`: eklenen 2, canlı
0, ölü 2), betikten sonra alınan özetler migration öncesiyle aynı. Kural (kullanıcı kararı
2026-12-09): yazma ya da koruma sınaması yalnız doğrulanmış izole `stok_test_*` veritabanında.
Sınanmayanlar: üretim derlemesi, ikinci kiracı, demo veritabanında gerçek ürün değişikliği kaydı.
Kanıt: `C:\stok-yedek\migration-0022-oncesi-20261209` ve `migration-0022-sonrasi-20261209`.
Önceki adım (2026-12-08): migration 0021 (T127, ters hareket; `058f904`) `pnpm migrate` ile hatasız
uygulandı; canlı veritabanına uygulanmadı. Öncesinde `reverses_id` dolu satır 0, açık bağlantı 0.
`pnpm db:backup` ile doğrulanmış yedek alındı: `C:\stok-yedek\stok-20261208-182032Z.dump`
(1.215.046 bayt), SHA-256 `c8886bebf1a6802f7e90d9b7292b74ce127a1dec6aa2e6f422d6ed23ba9b4c51`.
Yedek izole `stok_test_restore_demo_m0021` veritabanına geri yüklendi (`pg_restore` çıkış 0) ve
tatbikat geçti: durum kaydında tek fark aynı iki CHECK kısıtının parantez yazımı. Mevcut veri
korundu: migration öncesi ve sonrası bütün veri tablolarının özeti aynı; ürün 1.082 (1.042 + 40),
stok hareketi 5.996, projeksiyon 267 satır, toplam stok 118.119 (104.539 + 13.580), defter ile
projeksiyon uyuşmazlığı 0, negatif stok 0; RLS, politikalar ve yetkiler aynı. Fark yalnız 0021'in
nesneleri: migration kaydı 21 → 22, kısıt 104 → 105 (`movements_reversal_ck`; `movements_reason_ck`
genişledi), indeks 51 → 52 (`movements_reverses_uq`), `guard_movement_reversal()` ve
`movements_reversal_guard`. Demo veritabanında depo yok; bütün stok "atanmamış" kovasında.
İzole doğrulama: `reversal.test.ts` 49/49 (`stok_test_core`); geri yükleme kopyasında ROLLBACK'li
tek işlemde koruma senaryoları 9/9 (geçerli ters hareket yazıldı, stok 5 → 6; ikinci geri alma,
ters hareketin geri alınması, yanlış miktar, başka kiracı, yanlış sebep, nedensiz, fiyatlı ve
bağsız ters sebep reddedildi). Kayıt farkı: 0021 o kopyaya `psql` ile elle uygulandı; kopyanın
`drizzle.__drizzle_migrations` tablosu 21 kayıtta, şeması 22 seviyesinde (`pnpm migrate` bu kopyada
0021'i yeniden dener). Salt okunur duman testi `c8e3f0c` geliştirme sunucusunda proje Playwright'ı
ile 18/18 (giriş, 9 panel sayfası, Hareketler satırları, "Geri al" penceresinin önizlemesi ve
onaysız kapanışı, ürün sayfasının üç sekmesi; konsol, sayfa ve 5xx hatası 0); test sonrası durum
kaydı aynı, demo veritabanına stok hareketi yazılmadı. Sınanmayanlar: üretim derlemesi, ikinci
kiracı (Demir Hırdavat), demo veritabanında gerçek geri alma kaydı. Kanıt:
`C:\stok-yedek\migration-0021-oncesi-20261208` ve `migration-0021-sonrasi-20261208`.
Önceki adım (2026-12-08): migration 0020 (`depots.archived_at`, T226) 2026-12-08'de `pnpm migrate` ile hatasız uygulandı;
21 kaydın özeti depodaki dosyalarla eşleşiyor. Öncesinde `pnpm db:backup` ile doğrulanmış yedek
alındı: `C:\stok-yedek\stok-20261208-120156Z.dump` (1.214.945 bayt), SHA-256
`5f1538b90691c238a244867b9902481c3f1dba4df8353c108410750073bb2564`. Yedek izole
`stok_test_restore_demo_20261208` veritabanına geri yüklendi ve tatbikat geçti: 191 satırlık durum
kaydında tek fark iki CHECK kısıtının parantez yazımı (PostgreSQL geri yüklemede iç içe AND/OR'u
düzleştiriyor; koşullar aynı). Mevcut veri korundu: migration öncesi ve sonrası durum kaydında tek
fark migration tablosu (20 → 21); ürün 1.082, stok hareketi 5.996, projeksiyon 267 satır, RLS,
politikalar, indeksler, kısıtlar ve yetkiler aynı; 267 üründe defter ile projeksiyon tutarlı, toplam
stok 118.119. Demo veritabanında depo yok (0 satır), arşivli depo 0. Salt okunur duman testi
`ef41ac8` geliştirme sunucusunda 10/10 sayfa hatasız (panel, stok, ürün bilgi / stok / geçmiş,
Depolar, yeni ürün, hareketler, Giriş / Çıkış, envanter aktarımı; konsol, sayfa ve 5xx hatası 0);
test sonrası durum kaydı aynı, veri yazılmadı. Sınanmayanlar: üretim derlemesi, ikinci kiracı
(Demir Hırdavat), demo veritabanında depo açma / arşivleme ve stok hareketi yazımı. Kanıt:
`C:\stok-yedek\migration-oncesi-20261208` ve `migration-sonrasi-20261208`.
Önceki adım (2026-12-07): 0016–0019 `pnpm migrate` ile hatasız uygulandı.
Öncesinde doğrulanmış yedek alındı (`C:\stok-yedek\stok-20261206-221243Z.dump`, SHA-256
`1b1f6567…5773`) ve izole `stok_test_restore_demo` veritabanına geri yükleme tatbikatı geçti
(tatbikat veritabanları ve yedekler korunuyor). Mevcut 16 tablonun verisi korundu (satır sayıları ve
eski sütun özetleri aynı). RLS,
kiracı izolasyonu, defter değişmezliği, fiyat geçmişinin append-only yetkileri ve
`tenant_reset_data` / `stok_reset` yetkileri ROLLBACK'li işlemlerle doğrulandı; sıfırlama
fonksiyonu çalıştırılmadı. Salt okunur duman testi (panel, stok, ürün ayrıntısı, hareketler,
Giriş / Çıkış ekranı) hatasız. Demo veritabanında gerçek stok hareketi yazımı henüz sınanmadı.
Geri yükleme tatbikatlarının ayrımı: 2026-11-25'te canlı S3 yedeği izole ortamda geri yüklendi
(kullanıcı doğrulaması, "Deploy" bölümü); 2026-12-07 ve 2026-12-08'de yerel demo veritabanı
yedeklerinin geri yükleme tatbikatları başarıyla tamamlandı; WS-1.4 kapsamındaki tekrarlanabilir geri yükleme tatbikatı henüz
tamamlanmadı. T129 açık.
**Aktif iş (2026-12-07):** T255 ürün sayfasında yalnız `price:read` sahibine Fiyat Geçmişi sekmesi
(`PRD-27` eki, `PRC-16` K4-A): güncel fiyatlar ve son 50 değişiklik; migration yok.
`development`'ta `9abbe7f`, CI #187 ilk denemede yeşil (çalışma `47793116508`; üç iş,
1.649/1.649 test, lint 309 dosya 0 hata, typecheck, derleme ve drift temiz, tam E2E 80/80, T255
testleri 3/3). Manuel kabul bekliyor, T255 açık; ayrıntı TODOS T255'te. T266 gözlemi sürüyor:
önceden takılan test bu koşuda da geçti (3,2 s); bu kesin çözüm kanıtı değil, T266 açık.
**Aktif iş (2026-12-07):** T229 dosya aktarımında elle sütun eşleştirme (`PRD-28`): Mal Kabul ve
Envanteri Güncelle'de her aktarımda eşleştirme adımı, başlık satırı seçimi, miktar ve fiyat
eşleştirme korumaları, önizlemede "Eşleştirmeyi değiştir"; migration ve sunucu sözleşmesi
değişikliği yok. `development`'ta `85fd8d0`; CI #190 yeşil (çalışma `47910982145`, içeriği aynı
boş commit `7c1b170` üzerinde; üç iş, 1.678/1.678 test, lint 314 dosya 0 hata, typecheck, derleme
ve drift temiz, tam E2E 87/87, T229 testleri 7/7). `85fd8d0`'ın kendi koşusu CI #189 GitHub
Actions kesintisinde kuyrukta takılı kaldı, sonuç üretmedi. Manuel kabul bekliyor, T229 açık;
ayrıntı TODOS T229'da.
**Aktif iş (2026-12-08):** T226 depo yönetimi (`PRD-29`): yöneticiye "Depolar" sayfası (açma,
yeniden adlandırma, arşivleme, etkinleştirme), arşivli depoya hareket reddi, migration 0020
(`depots.archived_at`). `development`'ta `e76add1`, E2E test düzeltmesi `331ee34`; migration 0020 yerel demo
veritabanına uygulandı (2026-12-08), canlı veritabanına uygulanmadı. CI üç koşuda: #192 (çalışma `48029663722`, `e76add1`) kırmızı,
sebep yalnız bağımlılık denetimi (T268); #193 (çalışma `48042625331`, `20c502e`) kırmızı, sebep
T226 E2E testinin başlık seçicisi (iki `h1`, test hatası; ürün değil), tam E2E 88/89; #195 (çalışma
`48047750915`, `331ee34`) yeşil, üç iş: 1.706/1.706 test, lint 320 dosya 0 hata, typecheck, derleme
ve drift temiz, tam E2E 89/89, T226 testleri 26/26 ve 2/2. Migration 0019 seviyesindeki verili
kopyada da sınandı (veri, RLS, indeks ve stok miktarları aynı). Manuel kabul bekliyor, T226 açık;
ayrıntı TODOS T226'da. Çift `h1` ayrı iş: T270.
**Aktif iş (2026-12-08):** T127 ters stok hareketi, Dilim 1–3 (`DAT-32`, `DAT-33`, `DAT-34`):
yönetici tek satırlı giriş/çıkışı ve tekil sayım farkını Hareketler ekranından geri alıyor; özgün
satır değişmiyor, deftere bağlı ters satır ekleniyor; geri alınan çift faaliyet göstergelerinde
sayılmıyor, stok hesaplarında kalıyor. Migration 0021 (`movements_reverses_uq`,
`movements_reversal_ck`, `movements_reversal_guard`) yerel demo veritabanına uygulandı
(2026-12-08), canlı veritabanına uygulanmadı. `development`'ta `058f904`. CI #197 (çalışma
`48108013053`) ilk denemede üç işte yeşil: 1.757/1.757 test, tam E2E 96/96, T127 core 49/49 ve
E2E 7/7, lint 325 dosya 0 hata, typecheck, derleme ve drift temiz; yerelde zaman aşımına uğrayan
T207 testi CI'da geçti. Transfer ve depoya atamanın geri alınması ayrı iş: T271 (aşağıda). Dilim 1–3
tamamlandı, manuel kabul bekliyor, T127 açık; kanıt ve sınırlar TODOS T127'de. T266 gözlemi
sürüyor: önceden takılan test bu koşuda da geçti (4,5 s); bu kesin çözüm kanıtı değil, T266 açık.
**Aktif iş (2026-12-08):** T245 ürün değişiklik geçmişi, Dilim 1–3 (`DAT-35`, `PRD-27` eki):
fiyat dışındaki ürün alanları, ürün oluşturma ve barkod olayları `product_changes`'a yazılıyor;
ürün sayfasında yalnız yöneticiye "Değişiklikler" sekmesi. `development`'ta `42519d0`. Migration
0022 yerel demo veritabanına uygulandı (2026-12-09, 23/23); canlı veritabanına uygulanmadı: kod
yayınlanmadan önce canlıda 0022 uygulanmalı (ürün yazımı tabloya bağlı). CI #199
(çalışma `48157251662`) ilk denemede üç işte yeşil: 1.794/1.794 test, tam E2E 100/100, T245 core
32/32 ve E2E 4/4, lint 330 dosya 0 hata, typecheck, derleme ve drift temiz; yerelde zaman aşımına
uğrayan T207 testi CI'da geçti (7,6 sn). Manuel kabul bekliyor, T245 açık; kanıt ve sınırlar
TODOS T245'te. T266 gözlemi sürüyor: önceden takılan test bu koşuda da geçti (4,5 s); kesin çözüm
kanıtı değil, T266 açık. T273 açık: `cron.test.ts` CI'da geçti, dosya toplamı 30,0 sn. Belge
commit'i `97636af`: CI #200 (çalışma `48159712014`) ilk denemede üç işte yeşil, 1.794/1.794 test,
tam E2E 100/100, T245 core 32/32 ve E2E 4/4; T207 geçti (7,7 sn), T266 testi geçti (4,1 s),
`cron.test.ts` dosya toplamı 24,2 sn (T273).
**Aktif iş (2026-12-09):** T271 depo transferi ve depoya atamanın geri alınması, Dilim 1–3
(`DAT-33` T271 eki): yönetici transferi ya da atamayı Hareketler ekranında iki satırdan birinden
geri alıyor; iki ters satır tek transaction'da yazılıyor, toplam stok değişmiyor; tek bacağı geri
alan işlemi veritabanı COMMIT anında reddediyor. Sonraki sayım onayı kullanıcının gördüğü sayım
satırlarının kimliğine bağlı. `development`'ta `51c3140`. Migration 0023
(`movements_transfer_reversal_pair`) CI'da, izole test veritabanlarında ve yerel demoda (`stok`,
24/24, 2026-12-09) uygulandı; canlı veritabanına uygulanmadı. CI #201 (çalışma `48183908410`) ilk denemede üç
işte yeşil: 1.824/1.824 test, tam E2E 107/107, T271 core 32/32 (sayım işaretçisi testleri dahil) ve
E2E 7/7 (yeniden onay testi dahil), T127 core 47/47 ve E2E 7/7, T245 core 32/32 ve E2E 4/4, lint
332 dosya 0 hata, typecheck, derleme ve drift temiz. Yerelde `dogrula` 21/21 (18 + sayım işaretçisi
3). T207 (`invariant`, 6,9 sn) ve T122 (`cron.test.ts` kasa açığı testleri; CI UTC'de koşuyor)
CI'da geçti. T266 ve T273 gözlemi sürüyor (TODOS). Manuel kabul bekliyor, T271 açık; kanıt ve
sınırlar TODOS T271'de.
**Planlanan özellik geliştirmeleri tamamlandı (2026-12-09):** T271 manuel kabul öncesindeki son
özellikti. Ertelenen kapsam değişmedi: T176, T175, T155, T200, T201.
**Manuel kabul ortamı (2026-12-09):** izole `stok_test_manual` (oid 637912), demonun 24/24
seviyesindeki yedeğinden (`C:\stok-yedek\stok-20261209-145344Z.dump`) yüklendi; veri özetleri
demoyla aynı, demo değişmedi. Başlangıç dökümü
`C:\stok-yedek\manuel-kabul\stok_test_manual-baslangic-20261209.dump` (SHA-256 `2b07220d…3cc3`).
Uygulama `2df867e` üretim derlemesiyle `http://127.0.0.1:3100` adresinde, repo dışındaki
`C:\stok-yedek\manuel-kabul\baslat.mjs` ile açılıyor: bağlantı hedefini (ad, sunucu kimliği, oid)
doğrulamadan sunucuyu başlatmıyor; SMTP, e-posta göndereni ve `CRON_SECRET` boş (e-posta, cron ve
arka plan işleri kapalı). Başlangıca dönüş: veritabanını silip başlangıç dökümünden yüklemek; her
sıfırlama ayrı kullanıcı onayıyla.
**Temel manuel kabul (2026-12-11, kullanıcı bildirimi ve ekran görüntüleri; `stok_test_manual`):**
9/9 geçti: T258, T211, T255, T245, T127, T229, T263 (temel senaryo), T226, T271. Ek kontroller:
Sistem Sağlığı'nda defter ile stok tablosu uyuşuyor; bekleyen ya da başarısız arka plan işi yok;
çalışan hesabında yöneticiye özel menüler, alış fiyatları, ürün değişiklik ve fiyat geçmişi, geri
alma düğmeleri ve "Tüm Verileri Temizle" görünmüyor; çalışan yalnız kendi hareketlerini görüyor ve
Depolar sayfasına doğrudan adresle giremiyor. T271 senaryosu içinde T223 (100 adetlik atama) ve
T233 (30 adetlik transfer) birer kez elle sınandı; iki görevin öteki alt senaryoları sınanmadı
(TODOS). Görev başına sonuçlar TODOS'ta. Dokuz görevin geliştirmesi, CI'ı ve temel manuel kabulü
tamamlandı; görevler açık kalıyor, nihai kapanış yayın öncesi doğrulama aşamasında
değerlendirilecek (kullanıcı kararı 2026-12-12). Bu turda doğrulanmayanlar: T263'ün kayıt sürerken
ayrılma uyarısı (yalnız E2E kanıtı) ve T264'ün kalan mükerrer hareket riskleri (T264 açık); T259,
T260 ve T262'nin ayrıntılı kabul eksikleri (aşağıdaki aktif iş satırları ve TODOS); "Manuel kabul
eksikleri" satırındaki öteki görevler; T257 bu turda değil, ayrı turda kabul edildi (aşağıdaki "T257
kapandı" satırı); cron, gerçek e-posta gönderimi,
telefon kamerasıyla barkod okuma, kuyruklu rapor çalıştırma. Manuel kabul canlıya dağıtım değildir:
`main` PR'ı açılmadı, canlı veritabanı ve Lightsail değişmedi. Canlı son bildirilen sürümde
(`94e0f3d`) migration 0019 seviyesindeydi; 0020–0023 canlıya 2026-12-17'de uygulandı ("Deploy"). Bulgular MK-001…MK-011: T274–T282 (yeni),
MK-002 → T270, MK-006 → T257; Jira kayıtlarını kullanıcı açtı. Öncelik ve yayın kapsamı kullanıcı
kararı bekliyor; MK-009 (T280) yaklaşımı onaylı, teknik plan ve BUILD onayı yok.
**T257 kapandı (2026-12-13):** MK-006 veri temizleme güvenliği ve manuel kabul eki `b79dab2` ile
`development`'ta (migration yok); CI #204 yeşil. Manuel kabul GO (MK-006 2026-12-12, ek kabul 5/5
2026-12-13; kullanıcı bildirimi; ortam `127.0.0.1:3101`, `stok_test_t257`). Hesap kilidi `SEC-16`
(5 hata → 15 dk, kilit sonrası yeniden 5 hak) girişi de etkiliyor. **Canlıya dağıtılmadı.**
Bilinen sınırlar: T283, `SEC-16` tam bitiş anı. Ayrıntı TODOS T257 (Kapananlar).
**T289 kapandı (2026-12-14, geliştirme düzeyinde; Android kabulü ayrı açık görev T290, ilk ticari
yayından önce):** Barkod Oku (Aşama 1) ve dar ekran Menü paneli (2026-12-12 tarihli
"Yayın öncesi geliştirme sırası"nın 2. maddesi; yeni sırada tamamlananlar arasında). Kod `4b59f47`, belge `a781286`; ikisi de push edildi. CI #209
(çalışma `49243643569`, `a781286`) yeşil: 1.860/1.860 test, tam E2E 126/126. Canlı ve `main`
değişmedi; migration ve yeni bağımlılık yok. Laptop ve iPhone kabulü geçti; Android kabulü T290'da
açık.
- Kapsam: girişli `/barkod` ekranı (okuma → ürün kartı → ürün detayı; bilinmeyen barkodda yetkiliye
  barkodu dolu yeni ürün formu); `/tara` ile ortak kamera altyapısı (`lib/scan/use-barcode-camera.ts`);
  hizalama çerçevesi; alt çubuk Panel, Giriş/Çıkış, Barkod, Stok, **Menü**; Menü panelinde ad,
  işletme adı, rol, rolün gördüğü bölümler ve masaüstüyle aynı çıkış eylemi. Kamera okumadan sonra,
  arka planda, sayfadan çıkınca ve Menü açılınca kapanıyor; kendiliğinden açılmıyor.
- Yetki: sunucuda `stock:read`; fiyat alanı istemciye gitmiyor (INV-10); "Yeni ürün oluştur"
  `actorCan` ile; ürün oluşturma kontrolü `createProduct`'ta. Çalışan yöneticiye özel bölümleri ve
  fiyatları görmüyor.
- Yerel kapılar (2026-12-14): typecheck temiz; lint proje klasörleri 340 dosya 0 hata (standart
  `pnpm lint` yalnız izlenmeyen `~/` yüzünden kırmızı, T206); test shared 115/115, db 327/327, web
  239/239, core 1.177/1.179. Core'un iki kırmızısı bilinen yerel zaman aşımları: T207 (`invariant`,
  120 sn sınırla 2/2 yeşil) ve T273 (`cron.test.ts` tek başına 20/20). Web build 31/31. Tam E2E izole
  `stok_test_e2e_menub`'de 126/126 (`mobil-menu.spec.ts` 11/11, `barkod-oku.spec.ts` dahil). Drift
  kontrolü uygulanmadı (`packages/db` değişmedi). `dogrula`: beş sunucu/çekirdek koruması (fiyat
  alanı seçimi, `BARCODE_UNKNOWN` ayrımı, `actorCan`, UPC kontrol hanesi, tekil index) ve dört
  kamera koruması (okuma sonrası, arka plan, sayfadan çıkış, Menü olayı) kaldırılınca kırmızı; hepsi
  geri kondu.
- Manuel kabul (kullanıcı bildirimi): laptop geçti (gerçek barkod, kayıtsız barkod → yeni ürün
  formu, yeniden okutma, ürün detayı, okuma mesafesi). iPhone Safari geçti: yönetici 8/8, çalışan
  6/6; Menü ekrana sığıyor, kaydırma gerekmedi. **Android gerçek cihaz kabulü yapılmadı**: kısa süreli
  ertelendi, ticari yayından önce tamamlanacak (T290).
- REVIEW (2026-12-14): yayını engelleyen kod hatası yok. Bulgular T287 (profil hatası loglanmıyor)
  ve panel başına paralel tek satırlık ek sorgu (kabul). Sınır: tek ana geçiş; uzman alt ajanlar,
  adversarial inceleme ve dış ses (Codex) çalışmadı. İlgili açık riskler: T134 (çıkış refresh
  token'ı iptal etmiyor), T284 (rol ve pasifleştirme ≤15 dk gecikme), T285 (kapandı, T292),
  T168 (UPC-A korumasının sunucu tarafı), T286, T288.
- Kalan: Android kabulü (T290). TEKNIK_SARTNAME kaydı yok: ticari yayın öncesinde yeni şartname
  hazırlanacak (kullanıcı kararı 2026-12-14).
**Aktif iş (2026-12-14):** T292 Yetkili çalışan (C mimarisi, Dilim A+B; `SEC-17` U1–U6, `SEC-18`,
ADR-011). **Kod `3e6c788`, belge `cb2ddcd`; ikisi de push edildi, CI #210 yeşil; canlı ve `main`
değişmedi.**
- Kapsam: migration 0024 (`users.authorized_staff`, CHECK `users_authorized_staff_ck`; yalnız ekleme,
  varsayılan false); rol STAFF kalır, sabit izin grubu bayrakla seçilir; bayrak her istekte
  veritabanından; menü, sayfa ve fiyat kararları aktörden; T285 düzeltmesi (kuyruktaki Excel işi
  güncel yetkiyle). Yeni bağımlılık yok. Migration yalnız izole test veritabanlarında
  (`stok_test_e2e_yetkili`, `stok_test_yetkili_kabul`); yerel demo `stok` 24/24'te kaldı,
  `stok_test_t257` ve `stok_test_manual` değişmedi.
- Yerel kapılar (2026-12-14): biome lint proje klasörleri temiz (standart `pnpm lint` yalnız `~/`
  yüzünden kırmızı, T206); typecheck temiz; drift "No schema changes"; test shared 115/115, web
  246/246, core yetki alt kümesi 89/89; son tam core koşusu 1.207/1.208, tek kırmızı bilinen yerel
  zaman aşımı T207 (T273 bu koşuda görülmedi, yerelde ara sıra kırmızı). Web build geçti. Tam E2E
  izole `stok_test_e2e_yetkili`'de 132/132, 0 atlanan (`yetkili-calisan.spec.ts` 6/6). Tarayıcı
  (`/browse`): üç rol, 375 px Menü, doğrudan URL reddi, yetki kaldırma; konsol hatası 0. `dogrula`
  13/13 kırmızı (Dilim A 10, web 3); geri kondu.
- Manuel kabul (kullanıcı bildirimi): yetkili çalışan 7/7, yönetici 3/3, çalışan 3/3; parola kapılı
  geçici HTTPS tüneliyle gerçek telefon dahil.
- REVIEW (2026-12-14, `/review` tek çekirdek geçiş, kod okuması): commit'i engelleyen kod hatası yok.
  N2 (eski yorum) düzeltildi; N3 → T291. Uzman alt ajanlar, ayrı adversarial geçiş ve gate taraması
  çalışmadı; CSO ya da bağımsız dış denetim yapılmadı.
- Kabul ortamı: geçici HTTPS tüneli ve parola kapısı 2026-12-14'te kapatıldı (cloudflared süreci
  yok, 3102 ve 20241 kapalı, dış adres 530). `http://127.0.0.1:3101` açık (kullanıcı kararı): yalnız
  yerel, veritabanı `stok_test_yetkili_kabul`. İzole test veritabanları silinmedi (T151).
- Kapandı (2026-12-16, kullanıcı kararı): push ve CI #210 tamam. Migration 0024 canlıda
  (2026-12-17). Açık güvenlik işleri değişmedi: T284, T134, T216.
**Aktif iş (2026-12-21):** `feature/ux-metin-animasyon` (`origin/development` d7dd503'ten; yerel
commit, push yok): `/barkod` ve `/hareketler` giriş animasyonları, `/hareket` barkod yer tutucusu.
Manuel kabul 2026-12-21; T302 kapandı, kanıt TODOS T302. Kabul veritabanı `stok_test_ux_metin_animasyon`
(yalnız yerel); canlı ve migration yok.
**Aktif iş (2026-12-16):** tasarım v2 temel dalı (T299). `feature/tasarim-v2-temel` = orijinal
v2 `68f7245` + development `53a54ec` birleştirmesi (M, `bf67be6`; PR #30 ile `development`'a birleşti). Temiz izole
veritabanında E2E 134/134. S2 gezinme (`PRD-34`) manuel kabul 2026-12-16, yerel commit, push yok; etkilenen E2E 35/35. S3
gizli bölümler (`PRD-33`) kod ve etkilenen E2E hazır, manuel kabul 2026-12-16, commit alındı. S4 panel testleri commit alındı. S5 Stok (T300, T303 kapandı) manuel kabul 2026-12-16, commit alındı. S6 (Dosyadan Aktar, görsel) ve T304 ("Kaydedilen değişiklikler", `DAT-39`) manuel kabul 2026-12-17, commit alındı (T294, T304 kapandı); seed ile sıfırlanan izole veritabanında etkilenen aktarım E2E 39/39. S7 (kullanıcı yönetimi, K13 onayı) manuel kabul 2026-12-17, commit alındı. S8a (panel düzeni veri katmanı, `DAT-40`, migration 0025) commit alındı; migration 2026-12-17'den beri canlıda da. S8b (panel düzene göre çiziliyor) manuel kabul 2026-12-17, commit alındı. S8c (Paneli düzenle modu) manuel kabul 2026-12-17, commit alındı; açılış animasyonu `UX-11` ile korunuyor. S9 final doğrulama 2026-12-17: tam E2E izole veritabanında 171 geçti, 0 kırmızı (4 atlama `PRD-33`); birim ve entegrasyon testlerinde yalnız bilinen T207 ve T34 zaman aşımları; ayrıntı TODOS T299, bulgular T307–T311. Yayın öncesi manuel kabul 2026-12-17 (kullanıcı raporu): A–F geçti, transfer ikinci depoyla çalıştı, uygulama, kamera ve gerçek barkod okuma iPhone ve Android'de çalışıyor; ölçülmemiş barkod senaryoları ve küçük barkodlarda yanlış okuma açık (T290, T315); bulgular T312–T315 (T312, T313 ilk yayın dışında). PR #30 (`development`, `8001c82`) ve PR #31 (`main`, `51793e2`) ile birleşti, CI yeşil; 2026-12-17'den beri canlıda ("Deploy").

**Excel iyileştirmeleri — kapandı (2026-12-16, kullanıcı kararı):** T278, T279, T280 ve aynı işte
B1, B2, B4 (Mal Kabul ve Envanteri Güncelle). Kararlar `PRD-30`–`PRD-32`, `PRC-17`,
`DAT-36`–`DAT-38`; görev ve ayrıntılı kanıt TODOS T278 (Kapananlar). **Kod `52b5025`, belge
`1732807`; push edildi, CI #211 yeşil. Canlı ve `main` değişmedi.** Migration yok. Açık kalan:
T293, T294, T295, T296.
- Davranış: Mal Kabul'de zorunlu sütun yalnız Stok Kodu; "Malzeme Açıklaması" otomatik ad değil;
  belirsiz fiyat başlığı fiyata eşlenemiyor; son onay penceresi her aktarımda; yeni depo yalnız
  önizlemeye bağlı açık onayla açılıyor, onay yoksa o depoya atıf yapan satır tamamen atlanıyor;
  farklı birim ve belirsiz stok kodu satır hatası; yeniden aktarım uyarısı mükerrer stok riskini
  açıkça söylüyor.
- Yerel kapılar (izole `stok_test_*`): core 1.227/1.227, web 246/246, shared 115/115; lint,
  typecheck, `git diff --check`, filtre temiz; drift "No schema changes". `dogrula`: B1, B2, B4
  4/4, KK1 2/2, KK2 2/2 kırmızı, geri kondu.
- E2E (izole `stok_test_e2e_excel_v3`, ayrı çalışma kopyası `stok-excel-dogrulama`):
  - 2026-12-15, REVIEW öncesi kod: **133/133**, atlanan ve yeniden denenen yok.
  - 2026-12-16, mükerrer aktarım uyarısı düzeltmesinden sonra aynı veritabanında: **133/134**.
    Yeni kısmi yeniden aktarım senaryosu geçti. Tek kırmızı t223: seed verisini tüketen test,
    aynı veritabanında ikinci koşuda düşüyor (T293); ürün hatası değil.
  - CI #211 (temiz kurulum): **134/134**, t223 dahil.
- Manuel kabul (kullanıcı bildirimi, 2026-12-15): K1–K7, `127.0.0.1:3101`,
  `stok_test_excel_kabul`; sonuçlar salt okunur sorgularla doğrulandı. Onaylı ikinci K4 aktarımı
  elle çalıştırılmadı.
- REVIEW (2026-12-16, `/review`, kod okuması): engelleyen kod hatası yok. Orta bulgu (kısmi Mal
  Kabul'ün yeniden aktarımında yanıltıcı "güvenlidir" metni) düzeltildi (`DAT-38`). Kalan risk:
  kullanıcı tekrar onayı verirse önceki satırlar ikinci kez eklenir; otomatik koruma yayın sonrası
  aday (T295). Diğer bulgular: istemcide kalan eşleştirme kuralları (T296), 375 px fiyat bölümü
  taşması (T294, HEAD'de de var).
- TEKNIK_SARTNAME kaydı güncellenmedi (kullanıcı kararı 2026-12-16).
**Güvenlik (2026-12-08):** T268 kapandı: `unzipper` Zip Slip açığı (GHSA-2756-j7rr-9464, high;
`exceljs` üzerinden) `exceljs>unzipper` 0.12.5 override ve derleme için `@aws-sdk/client-s3` yer
tutucusuyla giderildi (`20c502e`; gerekçe ve kaldırma koşulu `SEC-15`). CI #193'te güvenlik kapısı
geçti, CI #195 yeşil: üretimde 2, genelde 3 orta seviye bulgu, yüksek/kritik 0. Düzeltme
2026-12-17'den beri `main`'de ve canlıda (`51793e2`). Uygulama açık olan yolu çalıştırmıyordu. Kalan orta
seviye bulgular ve akışlı okuyucu notu T269'da.
**Ertelenen testler (kullanıcı kararı, 2026-11-29):** ayrıntılı manuel kabul testleri (T256
açık; T257'ninki 2026-12-13'te yapıldı ve görev kapandı) ve 20.000 satırlık performans testi (T235) yayın sonrasına ertelendi; yapılmadı.
Geliştirme dilimlerinde ölçüm en fazla 2.000 satır (karar 2026-11-28). Kullanıcı kararı
2026-12-13: 20.000 ürün gibi büyük ölçekli performans, yük ve stres testleri ilk ticari sürüme
kadar ertelendi; yeni büyük test verisi üretilmez. Zorunlu CI, güvenlik, veri bütünlüğü,
fonksiyonel ve regresyon testleri korunur; mevcut testler silinmez, kapsamı daraltılmaz.
Açık kalanlar: T255 (fiyat geçmişi ekranı), T229, T226, T235, T238, T112 (`CRON_SECRET` canlıda yok).
Dal modeli `OPS-13`: `master` fast-forward ile ilerletilip `main` olarak yeniden
adlandırıldı; `development` → `main` PR'ları merge commit ile birleşir. Ruleset'ler: `main` PR, üç zorunlu CI işi, silme ve force-push yasağı; `development`
silme ve force-push yasağı; `backup/*` silme ve force-push yasağı. Yedek dallar
`backup/master-pre-migration` (`dac05ff`) ve `backup/development-pre-migration` (`5199069`).

## Deploy

**AWS Lightsail staging/demo (`OPS-14`):** müşteri üretim ortamı değil. Stok ve Dosya Sistemi
aynı sunucuda.

Bugün (2026-12-17; dağıtımı kullanıcı elle yaptı, komutları ve beklenen çıktıları Claude
hazırladı; sonuçlar kullanıcı raporu, sunucu bu repodan doğrulanamıyor):
- Canlı sürüm `51793e2` (= `main`, PR #31). Sunucu kaynağı `51793e2`'de (detached HEAD, temiz
  ağaç); `.env.production`'da `STOK_IMAGE_TAG=51793e2`.
- Ön kontrol (salt okunur, 2026-12-17): eski sürüm `94e0f3d`, otomatik dağıtım yok, 54 GB boş
  disk, 2.712 MB kullanılabilir RAM. Canlı migration kayıtlarının son üç hash'i Git'teki LF
  kaynaklarıyla (0017–0019) eşleşti. RLS 17/17, defter–projeksiyon farkı 0, `reverses_id` 0.
  Karar: **yalnız demo/staging güncellemesine GO**, ticari yayına NO-GO (üstteki engeller).
- İlk yedek (web çalışırken): `/opt/citech/backups/stok-20261217-162217Z-pre-0020-0025.dump`
  (2.493.328 bayt, SHA-256 `369bff354a143ccd9ee54b4dcbdf5ade626a7de85718f24fc30aaa70f7ecd76e`,
  `600 root:root`). SHA-256 ve `pg_restore --list` geçti. **İzole geri yükleme ile doğrulandı:**
  ağsız, tek kullanımlık PostgreSQL 17.11 konteynerinde `pg_restore` çıkış 0; sayılar, RLS 17/17,
  defter farkı ve son migration hash'i aynı.
- Son migration öncesi yedek (web durdurulduktan sonra):
  `/opt/citech/backups/stok-20261217-164942Z-pre-0020-0025-son.dump` (2.493.328 bayt). **Yalnız
  SHA-256 ve `pg_restore --list` ile doğrulandı; geri yüklenmedi.** İki döküm arasında zaman
  damgalı yazma görülmedi (Aşama 5B).
- Bu yedek denetimleri T129'u kapatmaz: harici izleme hâlâ yok.
- Migration 0020–0025: yazma trafiği durdurularak (`stokc stop web`) `stok-tools:51793e2` ile
  uygulandı; 2,978 sn, çıkış 0. 26 kayıt, son hash `7ab42aa750f16b20`. RLS 18/18, `stok_app` ve
  `stok_reset` ayrıcalıksız, `product_changes`'e `stok_app` yalnız ekleme yapabiliyor.
  Migration öncesi ve sonrası sayılar aynı: 3 işletme, 4 kullanıcı, 7.085 ürün, 3.047 stok kaydı,
  3.047 hareket, 2 depo, 2 veri temizliği kaydı.
- Yeni web healthy; HTTPS sağlık ve giriş 200; altı konteyner healthy; web belleği 108,3 MiB
  (duman testinden sonra). Canlı manuel kabul (duman testi) GO. Duman testinde hareket geri
  alma, transfer geri alma, depo arşivleme ve veri temizliği yapılmadı.
- Duman testinden sonra: 7.088 ürün, 3.050 stok kaydı, 3.052 hareket, 3 depo. Artışlar
  kullanıcının test sırasında oluşturduğu kayıtlar. K1 (ters hareket) = 0, K2 (arşivli depo) = 0,
  defter farkı 0. Web günlüğünde hata yok.
- Geri dönüş imajları `stok-web:rollback-20261217-94e0f3d` ve `stok-tools:rollback-20261217-94e0f3d`;
  etiket yedeği `.env.production.bak-20261217-94e0f3d`. Web geri alınmadan önce runbook L.3
  kriterleri (K0–K3) çalışır; ilk ters hareketten sonra web geri alınmaz. Şema geri alınmaz.
  Canlıda veri temizliği geri alınamaz; yedekten yalnız bütün veritabanı gelir.
- **`CRON_SECRET` yapılandırılmadı:** `/api/cron` canlıda tetiklenemiyor (T112). Günlükteki tek
  uyarı bu.
- Yeni özellikler (ters hareket, transfer geri alma, depo arşivi, yetkili çalışan) canlıda açık;
  manuel kabulleri T127 ve T271'de bekliyor.

Önceki dağıtım `94e0f3d` (2026-11-29, kullanıcı bildirimi): migration 0017–0019, geri dönüş imajı
`stok-web:rollback-20261129`. O günkü kayıt "ekranlarda işlem yapılmadı" diyordu; 2026-12-17 ön
kontrolü Citech demo işletmesinde aynı gün iki veri temizliği (`tenant_resets`, 02:45 ve 03:01
UTC) buldu. 2026-11-29 sayılarından (7.097 ürün, 3.056 stok kaydı, 3.057 hareket) 12 ürün, 9 stok
kaydı ve 10 hareketlik fark bu iki temizlikle tam açıklanıyor.
Daha önceki dağıtımlar (kullanıcı bildirimi): `bf99ae7` (PR #20 ve #22; Next.js 16.4.5, T248;
2026-11-26 doğrulaması) ve `7f04c2d` (2026-11-05; geri dönüş imajı `stok-web:rollback-20261105`).
- **Canlı test ürünleri temizlenmedi** (T238; 2026-11-05 canlı UAT'inin iki ürünü).

Yedek geri yükleme tatbikatı (2026-11-25, kullanıcı doğrulaması; T129): şifreli S3 yedeği
indirildi, SHA-256 doğrulandı, izole PostgreSQL 17 ortamına hatasız geri yüklendi; 15 tablo, temel
kayıtlar ve yabancı anahtarların doğrulanma durumu kontrol edildi; test ortamı temizlendi.

Açık kalanlar: harici uptime izleme tamamlanmadı ve hata takibi yok (T129); ayrı S3 okuma
hesabıyla kurtarma kontrolü ve ilk zamanlanmış günlük yedeğin (5 Kasım 04.30 TSİ) doğrulanması
kullanıcı bildiriminde yok (T129); derlemenin Google Fonts bağımlılığı (T230). Sunucuda
otomatik çekme ya da dağıtım olmadığı bu repoda kayıtlı değil. Repoda sürüm etiketi ya da deploy
iş akışı yok. Üretim (gerçek müşteri verisi) yok; önkoşullar TODOS T42. Vercel/Supabase hesabı yok.

**Docker staging hazırlığı (S1, 2026-10-28):** AWS Lightsail staging
(T144) için `Dockerfile`, `compose.production.yml` ve `.env.production.example` hazır.
Komutlar runbook "L" bölümünde. Doğrulama yerelde, Docker 29.9 linux/amd64 üzerinde,
boş bir test volume'üyle yapıldı:
- 16 migration uygulandı; 15 tablonun 15'inde RLS ve FORCE açık.
- `stok_app` rolünün superuser ve BYPASSRLS bayrakları false. Geliştirme parolası ağdan reddedildi.
- `/api/v1/health` 200 döndü.
- Gerçek tarayıcıda giriş, ürün, alış 10 ve satış 3 çalıştı: defter toplamı 7, projeksiyon 7.
- Kiracı bağlamı olmadan 0 satır görünüyor. Defterde UPDATE ve DELETE reddedildi.
- `APP_URL` https iken çerezler Secure. Örnek `AUTH_SECRET` ile açılış reddedildi.
- Portlar yayınlanmıyor. Veritabanının internete çıkışı yok.
- Bu doğrulama yereldi; sunucudaki kurulumun aynı adımlarla yapıldığı repodan doğrulanamıyor.

Barındırma kararı `OPS-01` hâlâ Open. Derleme Google Fonts'a bağımlı (T230).
S1 `4472fa5` olarak commit edildi; CI #94 yeşil (üç iş). Log döndürme `f64e716`, CI #95 yeşil.

**Caddy/HTTPS hazırlığı (S4.0 + S4.1, 2026-10-28, yerel):**
- S4.0: production compose'a log döndürme eklendi (servis başına 3 × 10 MB).
- S4.1: ortak Caddy yapılandırması bu reponun dışında, `citech-infra` dizininde (sürüm
  denetimi altında değil). Caddy
  arkasında Stok girişi ve hareketi çalıştı. X-Forwarded-For koruması koruma
  kaldırılarak sınandı; ayrıntı runbook L.4'te.
- 2026-10-28 itibarıyla sunucuya kurulmamıştı; bugünkü sunucu yapılandırması repodan
  doğrulanamıyor (yukarıda). Genel DNS delegasyonu doğrulanmadı.

## Doğrulanmış baseline — 2026-10-10, WS-C-lite (`dcf46d1`), Windows 11, Node 24.20

| Kontrol | Sonuç |
|---|---|
| lint (Biome) | PASS — 196 dosya, 0 tanı |
| typecheck (4 paket) | PASS |
| test | PASS — **872/872** (shared 69, db 85, core 550, web 168), yerel saat 14:3x, `TZ` zorlanmadan |
| migration drift | PASS — "No schema changes", dosya üretilmedi |
| `next build` | PASS — 29 rota |
| Playwright | PASS — **24/24** |

Yerel saatle 00:00–03:00 arasında `cron.test.ts`'in üç testi kırmızı: T122'nin
yeniden üretimi (yerel UTC+3, DB UTC); `TZ=UTC` ile yeşil.

Excel saatleri (WS-C-lite, gerçek tarayıcı, `next dev`): `/hareketler` bugünün
filtresiyle "Excel'e aktar 16 satır" → 16 satırlık dosya; her "Tarih" hücresi DB
`created_at`'in Europe/Istanbul duvar saati (UTC'de 9 Ekim 22:33 olan satır
`10.10.2026 01:33`), dosya adı `hareket-20261010-1439.xlsx`.

İçe aktarma, 2.000 satır (ayrı test veritabanı, 2026-10-10, eski tek istekli yol): devirli ilk
koşu 47,1 sn, tekrar 32,5 sn (ikinci devir yazılmadı), önizleme 125–305 ms; devirsiz taban 23,5 sn.

T171 kapıları (2026-10-23, commit öncesi yerel koşu; `TZ=UTC`, saat T122 penceresinde): lint (proje
klasörleri, T206) 235 dosya 0 tanı, typecheck (4 paket), test **1254/1254** (shared 82, db 326,
core 659, web 187; T207 bu koşuda geçti), drift "No schema changes", `next build` PASS, Playwright
**30/30** (izole `stok_test_e2e_t171` veritabanı ve 3100 portu; demo veritabanına yazılmadı).

Çok depo Dilim 1 kapıları (2026-10-27, `50b6dd9`, commit öncesi yerel koşu): lint temiz, typecheck
(4 paket), test **1284/1284** (shared 83, db 326, core 688, web 187; gerçek PostgreSQL), drift "No
schema changes", `next build` PASS; arayüz değişmediği için Playwright koşulmadı. Yerel
`apps/web/.next/dev` önbelleği T171'de silinen bir rotaya işaret ettiği için typecheck'i kırıyordu;
silinmedi, proje dışına taşındı (`next dev` yeniden üretir).

T171 ölçümü (2026-10-23, izole `stok_test_perf`, core doğrudan, yarı yeni yarı güncelleme). Bu
makine bugün 2026-10-10'dan ~2,5–3 kat yavaş: tek sorgu 1,9 ms, boş `withTenant` transaction'ı
9,8 ms; kontrol olarak eski yol (`commitImport`) 2.000 satırda devirsiz 20 ms/satır, devirli
59,5 ms/satır. Yeni yol, satır başına işlem süresi:

| Satır | Devirsiz | Devirli | Önizleme | Gönderim |
|---|---|---|---|---|
| 300 | 12,4 sn (41 ms/satır) | 23,9 sn (80) | 0,1 sn | 0,2 sn |
| 2.000 | 85,6 sn (43) | 160 sn (80) | 0,3 sn | 0,4 sn |
| 5.000 | 186 sn (37) | 355 sn (71) | 0,5 sn | 1,0 sn |
| 10.000 | 357 sn (36) | 701 sn (70) | 1,0–1,2 sn | 1,7 sn |
| 20.000 | 692 sn (35) | 1.353 sn (68) | 2,1–2,2 sn | 3,4 sn |

Hepsi `DONE`, defter = projeksiyon, mükerrer devir yok; en uzun parça 2,18 sn; ölçüm sürecinin
en yüksek belleği 417 MiB (20.000 devirli). Tarayıcı (yerel `next start`): 97,6 MiB'lık, 20.000
satırlı, görselli xlsx okuma 2,0 sn, okuma + gönderim + önizleme 8,2 sn, ana iş parçacığında en uzun
blok 94 ms; 101 MiB'lık dosya okunmadan reddedildi. Yeni yolun eski yola ek maliyeti satır başına
alma transaction'ı (devirsizde ~15 ms, devirlide ~10–20 ms).

Gerçek cihaz kabulü (WS-SCAN, iPhone Safari, HTTPS tünel, laptop `next start`):
gerçek barkod telefon kamerasıyla okunuyor, ürün laptopta `/hareket`te açılıyor,
Kaydet ile stok güncelleniyor, aynı ürün yeniden okutulabiliyor, kirli form
koruması çalışıyor, "Bağlantıyı kes" telefon oturumunu kapatıyor. Android
denenmedi. Yerelde ayrıca Edge + sahte kamera aygıtı + sentetik EAN-13 ile
uçtan uca geçti (kamera yolu CI'da yok: T169).

T200 1b kapıları (2026-10-20, yerel; saat T122 penceresinde olduğu için `TZ=UTC`): lint (proje
klasörleri; kökteki `~/` yüzünden, T206) 228 dosya 0 tanı, typecheck (4 paket), test **1211/1212**
(shared 82, db 325, core 622/623, web 182; tek kırmızı T207: `invariant.test.ts` 30 sn sınırını
aşıyor, tek başına 31,8 sn'de geçiyor), drift "No schema changes", `next build` PASS, Playwright
**28/28** (24 + 4 tedarikçi). REVIEW B1 (önizleme/kayıt uzunluk uyumu) ve B2 (uzun adda ürün
arama) düzeltmeleri dahil. Yerel geliştirme veritabanına 0012 uygulandı (öncesi/sonrası stok
parmak izi aynı). E2E ve ölçüm demo kiracısına tedarikçi yazdı (T150); ölçümün 2 tedarikçisinde
5.000'er eşleşmemiş kalem var.

Tedarikçi dosyası, 5.000 satır (T200 1b, 2026-10-20). Tipik satır (kod 10, ad 60 karakter): xlsx
208 KB, kayıtta geri gönderilen blob 1,11 MB. Uzun satır (kod 100, ad 300, marka 100; doğrulama
sınırları): xlsx 213 KB, blob 3,63 MB. Core (`stok_test_core`, tipik/uzun): önizleme 0,83/0,91 sn,
ilk kayıt 0,76/0,87 sn, değişmeyen kayıt 0,59/0,78 sn, 5.000 fiyatı değişen kayıt 1,05/1,20 sn.
Tarayıcı (yerel `next start`, tıklamadan sonuca): önizleme 1,5/2,0–2,3 sn, kayıt 1,6/2,1–2,3 sn.
Gerçek istek: önizleme = dosya + ~0,5–0,9 KB; kayıt = blob + ~0,5 KB (uzun: 3.626.825 B, 4 MiB
sınırından geçti). Önizleme yanıtı blob'u tarayıcıya taşıyor (uzun: 3,63 MB). Blob'u
`SUPPLIER_SAVE_BLOB_LIMIT`'i (3.670.016 B) aşan dosyada (3,71 MB) kayıt düğmesi kapalı, uyarı
görünüyor. 4 MiB − 2 KB dosya eyleme ulaştı; tam 4 MiB dosya istemci denetimini geçip Next'in
gövde sınırına çarptı (500, genel hata ekranı; T208); 4 MiB + 1 B istemcide durdu.

GitHub CI (2026-12-03): `development` koşusu #170 (`6025c87`, T260) yeşil, üç iş (1.612/1.612
test: shared 109, db 327, core 973, web 203; E2E 62/62). İlk denemede "demo yolu" işi kırmızıydı:
"PASİFLEŞTİRİLEN kullanıcı GİREMİYOR" testinde test yarışı (pasifleştirme isteği çerezsiz çıkıp
iptal oldu; T261); yalnız başarısız iş yeniden koşturuldu, yeşil.
Önceki kayıt (2026-12-02): `development` koşusu #168 (`8773242`, T259) yeşil, üç iş (1.604/1.604 test:
shared 109, db 327, core 970, web 198; E2E 61/61). #166 (`ee5306b`, belge) yeşil.
Önceki kayıt (2026-11-29): PR #25 koşusu #163 (`83d566f`) ve `main` koşusu #164 (`94e0f3d`) yeşil,
üç iş. #162 (`83d566f`, `development`, belge) yeşil. #165 (`94e0f3d`, `development` fast-forward
push'u) bu kayıt yazılırken sürüyordu.
Önceki kayıt (2026-11-28): `development` koşusu #161 (`ac6cfeb`, T257) yeşil, üç iş (1.591/1.591
test: shared 109, db 327, core 957, web 198; E2E 60/60; denetim: üretimde 1 moderate, tamamında 2
moderate, high/critical yok). #160 (`632fe6e`) kırmızı: yalnız `t257-veri-temizleme` E2E kurulumu
("Invalid URL", `MIGRATION_DATABASE_URL` Playwright sürecinde yoktu), `ac6cfeb` ile düzeltildi.
#159 (`56a339e`, T256) 1.572/1.572, E2E 58/58; öncesinde #158 (`0035707`, belge) ve #157 (`cab08f8`, `PRD-26` Dilim 3) yeşil; #156 (`b370dfd`) ve #155 (`4451283`) yeşil. 2026-11-26
kaydı: #143 (`1b70fac`, T249 Dilim 4) ve #141 (`b1f569f`) yeşil. Önceki `main` koşusu #136 (`bf99ae7`, PR #22, 2026-11-07) yeşil.
#138–#140 yalnız Dependabot PR'ları için, yeşil. Önceki kayıt: #104 (`6ac17a7`, `main` push, PR #16, 2026-11-03) yeşil; #102 (`3297af9`,
`development`) ikinci denemede yeşil (T230). #101 (`c2f9805`, `main` push) yeşil; #98 (`c2f9805`,
`development`) yeşil, #99 (`c2f9805`, `master`) ikinci denemede yeşil. #97 (`311c39d`, CI
tetikleyicisi ve Dependabot hedefi, OPS-13, 2026-11-02) yeşil. #95 (`f64e716`, log döndürme, 2026-10-28) yeşil. #90–#94 de yeşil: #90
`a09157d` (Dilim 2, ikinci denemede), #91 `f9a8bef` (Dilim 3), #92 `7fe8770` (T221), #93 `1b759a6`
(Dilim 4), #94 `4472fa5` (S1 Docker; CI Docker imajını derlemiyor). Öncesinde #88 (`50b6dd9`, çok depo Dilim 1, 2026-10-27) yeşil, üç iş de geçti; öncesinde
#87 (`3db7d81`, T171, 2026-10-23) yeşil. #84 (`667512a`, T200 1b, 2026-10-20) yeşil; üç iş de adım adım geçti (Linux
test işinde lint, drift, testler ve derleme; demo işinde temiz kurulum ve Playwright duman testi;
Windows'ta temiz checkout'ta lint, typecheck ve derleme). Öncesinde #83 (`9d4bc8c`, T200 1a,
2026-10-19) ve #82 (`93b38f6`) yeşil. Önceki
ayrıntılı kayıt: `development` `8a96c74` (T196) koşu #75 yeşil; üç iş de geçti, demo işindeki "Yedek ve
durum" adımı artık başarı satırlarını da arıyor (test sayıları herkese açık API'de görünmüyor).
Öncesinde `1e47741` (WS-1.3a test düzeltmesi) koşu #73 yeşil; üç iş de geçti
(typecheck + test, Windows lint + typecheck + derleme, demo yolu). Test işinin günlüğünde
`backup.test.ts` 8/8, `backup-policy.test.ts` 78/78, `@stok/db` 294/294; demo işinde "Yedek ve
durum" adımı (`pnpm db:backup` ve `--status`) yeşil. Öncesinde `4fef58f` (#71) yeşil, `94c1151`
(#72) kırmızıydı: `backup.test.ts`'in hazırlığı migration'da `ECONNRESET` aldı, 8 test atlandı.
Neden test düzeneğiydi (geçici compose projesi bekleme betiğine aktarılmıyordu, Linux
`docker-proxy`'si portu PostgreSQL hazır olmadan kabul etti); `1e47741` ortamı aktarıp migration'dan
önce `SELECT 1` kapısı ekledi. Ortak `wait-for-db.mjs`'teki benzer pencere (CI #113,
`db-reset.test.ts`) T195 ile kapandı: Docker kipinde `pg_isready` TCP'den soruyor.
`581f291` (#68) ilk denemede
Linux web derlemesinde Turbopack font çözümleme hatasıyla kırmızıydı, ikinci deneme yeşil; kök
neden bilinmiyor. `c2f9805`'te aynı tür hata tekrar etti: `master` push'unun CI #99'unda ilk
denemede yalnız demo işinin "Web derlemesi" adımı düştü, ikinci deneme yeşil; #102'de bu kez
Windows işinin "Web derlemesi" adımı (T230). Açık Dependabot PR'ları (2026-11-26): #23 ve #24
`development`'ı hedefliyor, CI yeşil; eski tabandaki 7 büyük sürüm PR'ı (#2, #7–#10, #13, #14)
`main`'i hedefliyor ve ayrı karar bekliyor; #7, #8 ve #9 T249 ile gereksizleşti (T140).

## Çalışan ana kapsam (web)

Giriş · panel · stok tablosu (Türkçe arama) · barkodla elle hareket girişi ve
fiyat defteri · hareket logu · ürün/barkod yönetimi · Excel/CSV ürün aktarma
(açılış stoğuyla, `DAT-18`) · birim hassasiyeti (`DAT-17`) ·
Excel export · kullanıcı yönetimi · ayarlar · kategoriler · raporlar · sistem
sağlığı · Ctrl+K · bildirim zili. RLS çok kiracılı veri katmanı, append-only
defter, kaba kuvvet kilidi, elle tetiklenen `/api/cron`, `/api/v1/health`,
`pnpm demo` (Windows/macOS/Linux). Tedarikçi fiyat ve stok verisi, yalnız yönetici (F-12;
Dilim 1, kullanıcı kabul testinde kabul edildi 2026-10-22; Dilim 2 ve gerçek API T201 açık). Pilot, varsayılan kapalı: telefon kamerasıyla
okutup `/hareket`te açma (`ENABLE_PHONE_SCANNER`, `PRD-12`, `ARC-14`). Kodda, kabul testi
bekleyen yok. Çok depo ve Envanteri Güncelle (F-15) manuel kabul testinde kabul edildi
(2026-11-03); eksikleri aşağıda "Kısmi / bozuk".

## Kısmi / bozuk

- **Gün sonu raporu**: saatlik zamanlamada günün ilk turunda boş günü raporluyor (T121).
- **Saat dilimi**: tanımsız; UTC'de gün sınırları kayar (T122). Excel hücreleri ve
  dosya adı WS-C-lite'tan beri sabit Europe/Istanbul; ekran saati, tarih filtresinin
  gün sınırı ve cron hâlâ sunucu saatine bağlı.
- **Çok kiracıda aynı e-posta**: web'de giriş çıkmazı (T123).
- **Sağlık alarmı**: bir kez FAILED olan iş kalıcı, alarm her saat tekrar eder (T126).
- **Düzeltme / ters hareket**: tek satırlı hareket ve tekil sayım geri alınıyor (T127 Dilim 1–3,
  `058f904`, CI #197 yeşil, manuel kabul bekliyor); depo transferi ve depoya atamanın geri alınması
  T271 ile geldi (`51c3140`, CI #201 yeşil, manuel kabul bekliyor; migration 0023 canlıda, 2026-12-17).
- **İçe aktarma**: T171 (20.000 satır, 100 MB, ilerleme, iptal) manuel kabul testinde geçti
  (kullanıcı bildirimi, 2026-11-03, yerel `stok_uat`): 2.000 satırda iptal ve yeniden yükleme
  mükerrer devirsiz tamamlandı; 20.000 devirli satır ~25 dk, hatasız (çekirdekte ölçüm ~23 dk).
  Sekme açık kalmalı; süre T235. Lightsail'de bellek ölçümü yok (T171 açık). Çok depolu işletmede
  önizleme devri "atlanacak" sayıyor, tek depoluda depo adını söylüyor (T234, `main`'de; manuel
  kabul bekliyor). T171 çalışmasında
  yerel demo veritabanına migration uygulanmadı; ekran için 0013 gerekir (`pnpm demo` uygular). Devirde geçmiş tarihli fiyat yok (T172); birim değişimi sonrası eski veri denetlenmiyor (T170).
- **Kuyruğa alınan büyük dışa aktarma**: cron'da işleyicisi yok, çalışmıyor (T216, kod okumasıyla).
- **Çok depo ve Envanteri Güncelle** (`PRD-17`, `PRD-18`, F-15): Dilim 1–4 ve değer dürüstlüğü
  kodda; manuel kabul testi U0–U12 geçti (T218–T220 kapandı; T222'de kalan test notu). UAT
  bulguları girişte görünen Atanmamış Stok seçeneği (T236) ve eski depo uyarısı (T237)
  düzeltildi (`main`'de); manuel kabul bekliyor. Var: envanter dosyası (depo açan tek
  yol), Envanteri Güncelle ekranı, ürün sayfasında depo dağılımı, harekette depo seçimi, Atanmamış
  Stok'tan çıkış, barkodsuz ürün formu ve ürün kimliğiyle hareket; panel ve kategori değeri fiyatı
  bilinmeyen ürünü 0 saymıyor, sayısını gösteriyor. PR #20 ile `main`'de ve Lightsail'deki
  `bf99ae7` imajında: tek ürün sayım düzeltmesi (T232, kabul edildi); depoya atama (T223), depolar
  arası transfer (T233), stok listesinde "Depoya atama bekliyor" rozeti ve süzgeci (T221) (manuel
  kabul bekliyor). Depo yönetimi (Depolar sayfası: açma, yeniden adlandırma, arşivleme,
  etkinleştirme; `PRD-29`, T226) `development`'ta (`e76add1`); `main`'de ve canlıda
  yok. Dosyayla toplu mal kabulü `PRD-26` Mal Kabul (T225 kapandı).
- **Fiyat geçmişi ve dosyadan fiyat güncellemesi (T224, F-16)**: `main`'de ve canlıda (`94e0f3d`).
  Dilim 1 (geçmiş çekirdeği) `94dee2e`, CI #149. Dilim 2 (ürün aktarımı çekirdeği, migration
  0018) `839d680`, CI #150. Dilim 3 (Ürün Toplu Aktarma ekranında fiyat kutuları, önizleme, modal
  onay, sonuç sayıları) `39b0391`, CI #152 (1.552/1.552 test, E2E 57/57). Geçmiş ekranı (Dilim 5)
  ertelendi (T255).
- **Dosya aktarımının sadeleştirilmesi (`PRD-26`, T224)**: iki işlem türü (Mal Kabul, Envanteri
  Güncelle), tek ekran. Dilim 0 (`createMovement` kira kontrolü, T254) `0de4558`, CI #154
  (1.562/1.562 test, E2E 57/57). Dilim 1 (Mal Kabul çekirdeği: Gelen Miktar mevcut stoğa
  `PURCHASE` olarak, aynı içerik onayı; dosyadan devir yok) `4451283`, CI #155 (1.549/1.549 test,
  E2E 56/56). Dilim 2 (Envanteri Güncelle çekirdeği: stok sütunu isteğe bağlı, ürün bilgisi ve
  seçilen fiyatlar; genel hedef depo seçimi kalktı, iki tür ortak satır depo kuralını kullanıyor)
  `b370dfd`, CI #156 (1.567/1.567 test, E2E 56/56). Dilim 3 (tek "Dosyadan aktar" ekranı
  `/urunler/aktar`: varsayılansız tür seçimi, yüklemeden sonra kilit; `/stok/envanter` yönleniyor;
  Envanteri Güncelle'de fiyat kutuları ve onay penceresi; Mal Kabul'de aynı içerik onayı)
  `cab08f8`, CI #157 (1.568/1.568 test, E2E 58/58). Dilim 4 (belge senkronu) yapıldı; T224 ve
  T225 kapandı. Sütun eşleştirme ve Gelen Miktar seçimi T229 ile, fiyat geçmişi ekranı T255 ile
  geldi; ikisi de 2026-12-17'den beri `main`'de ve canlıda (`51793e2`). Büyük dosya
  süresi ölçülmedi (T235). `main`'de ve canlıda (`94e0f3d`); manuel kabul
  testleri ertelendi.
- **Panelde toplam stok (T256) ve tüm verileri temizleme (T257, F-17)**: `main`'de ve canlıda
  (`94e0f3d`); ekranlar canlıda görüntülendi; T256'nın manuel kabul testleri ertelendi. T257'nin
  parola, güncel yönetici ve mükerrer istek koruması (MK-006) ve `SEC-16` yalnız `development`'ta
  (`b79dab2`); canlıdaki temizlik ekranı bu korumaları taşımıyor.
- **Ürün görseli**: yalnız URL; yükleme yok (T136).
- **Kritik stok**: yalnız e-posta, push yok.
- **Konum yönetimi**: arayüz yok.
- **Mobil ve `/api/v1` REST**: yok (Faz 5, en sona bırakıldı).
- **Telefonla okutma pilotu**: oturum süreç belleğinde (yeniden başlatmada düşer,
  yalnız tek süreçli `next start`, `ARC-14`); tünel açıkken bütün uygulama dışarıda
  (T167); UPC-A 12/13 hane ölçülmedi (T168).- **Ağ açıklığı**: geliştirme compose'unda veritabanı portu yalnız `127.0.0.1` (WS-1.1, S19), ama
  parolalar repodaki varsayılanlar; uygulama sunucusu (`next start`) yerel ağda HTTP ile açık
  (T183). Production compose port yayınlamıyor ve geliştirme parolasını reddediyor (S1).
- **Excel dışa aktarma**: rapor istek içinde üretiliyor; sürerken diğer istekler 1,5–5 sn
  bekliyor (T231, ölçüm 2026-10-27).
- **Yedek / geri yükleme**: yerel yedek var (`pnpm db:backup`, WS-1.3a, `OPS-10`): içindekiler +
  tam okuma + SHA-256 ile doğrulanmış döküm, son 14 tanesi saklanıyor, `--status` durumu
  gösteriyor. Yerel demo dökümü için tek seferlik geri yükleme tatbikatı 2026-12-07'de geçti
  (üstteki "Yerel demo veritabanı" satırı); WS-1.4 kapsamında tekrarlanabilir tatbikat ve
  zamanlama (WS-1.3b) yok. Döküm şifresiz (S20). Paketli bir uygulamanın (Claude
  masaüstü) terminalinden varsayılan dizin uygulamanın özel klasörüne yönleniyor (komut
  uyarıyor); normal terminalde varsayılan dizin doğrulandı (T192, 2026-10-16).

## P0 / P1 blocker'lar

| ID | Konu |
|---|---|
| T120 (P0) | Repo / IP / hesap sahipliği; repo public ve lisanssız |
| T121 | Cron gün sonu raporu semantiği |
| T122 | Saat dilimi politikası (`DAT-16` Open) |
| T123 | `TENANT_AMBIGUOUS` çıkmazı + kiracılar arası kilitleme (`SEC-14` Open) |
| T124 | Supabase SECURITY DEFINER yetkileri — deploy öncesi doğrulama |
| T126 | Kalıcı FAILED işler / alarm tekrarı |
| T127 | Düzeltme (ters hareket) akışı: Dilim 1–3 tamamlandı (`058f904`, CI #197 yeşil); manuel kabul bekliyor |
| T271 | Transfer ve depoya atamanın geri alınması (`51c3140`, CI #201 yeşil); migration 0023 canlıda (2026-12-17); manuel kabul bekliyor |
| T129 | Harici izleme (geri yükleme tatbikatı 2026-11-25'te geçti, kullanıcı doğrulaması) |
| T167 | Telefon pilotunun tüneli bütün uygulamayı internete açıyor |
| T290 | Barkod Oku gerçek cihaz kabulü: iPhone ve Android'de kamera ve okuma çalıştı; ölçülmemiş senaryolar (okuma süresi, izin reddi, barkod türleri, ışık/mesafe, çalışan rolü) ve küçük barkodlarda yanlış okuma (T315) açık; ilk ticari yayından önce |

Kullanıcı kararı bekleyen `Open` kararlar: `DECISIONS.md`'de `Open` olarak
işaretli (öne çıkanlar `DAT-15`, `DAT-16`, `SEC-14`, `OPS-01`, `OPS-02`, `UX-04`, `UX-08`).

## Son tamamlanan workstream

**Kararlı sürüm öncesi kabul testi** (2026-11-03; T222, T171): U0–U12, 13/13 geçti. Kanıt
kullanıcının kendi testi ve ekran görüntüleri; testleri kullanıcı yaptı, Claude koşmadı. Ortam: yerel,
izole `stok_uat` veritabanı, taze sentetik kiracı; demo ve geliştirme verisine yazılmadı. 2.000
satırda 193 satırdan sonra iptal, yeniden yüklemede kalan 1.807 satır, 193 devir ikinci kez
yazılmadı; 20.000 satırda 20.000 ürün ve devir, hatasız, ~25 dk; UAT sonunda 22.006 üründe hareket
toplamı = projeksiyon, 0 tutarsızlık. Bulgular T234–T237. Test edilen kod `f64e716` ile `311c39d`
arasında aynı.

Öncesinde **Çok depo Dilim 2–4 ve değer dürüstlüğü** (2026-10-27…28; kabul 2026-11-03):
Dilim 2 envanter dosyası çekirdeği `a09157d` (T218, migration 0015, CI #90); Dilim 3 Envanteri
Güncelle ekranı ve depo dağılımı `f9a8bef` (T219, CI #91); değer dürüstlüğü `7fe8770` (T221'in
değer kısmı, CI #92); Dilim 4 harekette depo seçimi, Atanmamış Stok ve barkodsuz ürün `1b759a6`
(T220, CI #93). Commit mesajlarına göre son yerel kapı 1.323 test ve izole Playwright 38/38; her
dilimde korumalar `dogrula` ile kırmızıya düşürüldü. Ardından AWS staging hazırlığı `4472fa5` (S1)
ve `f64e716` (log döndürme), CI #94–#95.

Öncesinde **Çok depo Dilim 1 — depo modeli ve hareket kapısı** (T217, 2026-10-27; `DAT-21`–`DAT-25`, ADR-008):
`50b6dd9`, CI #88 yeşil; 1.284 yerel test, `dogrula` ile sekiz koruma kırmızıya düşürüldü (T217
kaydı). Uygulananlar: ayrı `depots` tablosu (FORCE RLS; `locations` raf olarak kaldı); defterde
`depot_id` ve `import_run_id` (`count_session_id` sayıma ayrıldı); depo miktarı defterden türetiliyor,
toplam `current_stock` değişmedi; depo kuralı ve depo bazlı yetersiz stok; barkod ya da ürün
kimliğiyle hareket; barkodsuz ürün çekirdekte; sunucu kontrollü `COUNT_ADJUST`; deposu bilinmeyen
eski stok olduğu gibi korunuyor. Migration yalnız ekleme yapıyor. Arayüz değişmedi.

Öncesinde **T200 Dilim 1 — B2B V1 tedarikçi verisi** (kabul 2026-10-22, F-12, `PRD-14`): 1a `9d4bc8c` (CI #83),
1b `667512a` (CI #84). Kullanıcı kabul testi 2026-10-20…22, yerel `next dev`, demo kiracısı Yılmaz;
işlemleri kullanıcı arayüzden yaptı, her adım salt okunur DB parmak iziyle doğrulandı: **10/10 senaryo
geçti, kanıtlanmış yeni teknik hata yok.** Doğrulananlar: tedarikçi oluşturma ve ayarlar; CSV/XLSX
okuma, önizleme (yazmıyor) ve kayıt; hatalı satır ve dosya düzeyi redler; barkodla otomatik, elle
bağlama ve yok sayma (yenilemede korunuyor); değişen fiyatta geçmiş, aynı dosyanın ikinci kaydında 0
yeni geçmiş satırı; iki tedarikçinin karşılaştırması, KDV koşulu farklı teklifler ayrı grupta; çalışan
tedarikçi fiyatını görmüyor (INV-10); başka kiracının tedarikçi adresi 404. UAT boyunca ve sonda hareket,
`current_stock`, ürün kartı ve barkod özetleri başlangıçla aynı. Kanıt ayrımı: 9.1–9.3'ü kullanıcı yaptı
(ekran görüntüleri kullanıcının kendi incelemesinde; DB ile doğrulandı); Demir'in boş tedarikçi listesi
ekranda görülmedi, veri katmanında doğrulandı (`stok_app` + Demir kiracı ayarı: 0 tedarikçi, 0 kalem,
0 geçmiş); JSON kaynağı, ayar değişiminin "koşul değişimi" üretmesi (`PRD-16`) ve 390 px mobil UAT'de
elle denenmedi, kanıtları otomatik testler (F-12). Demo kiracısında kalıcı UAT kayıtları (V1'de silme
yok): UAT-A (5 kalem: 3 AUTO, 1 MANUAL, 1 IGNORED), UAT-B (3 kalem, AUTO), 2 fiyat geçmişi satırı,
kullanıcının açtığı "Burik Teknoloji A.Ş" (0 kalem). Bulgular: T212–T215, T210 genişletildi; bağlananlar
T171, T201, T211.

Öncesinde **WS-1.3a — Doğrulanmış yerel yedek** (2026-10-16, `OPS-10`): `pnpm db:backup` compose `db`'deki
`stok`'u `pg_dump` ile akışla `.partial`'a alıyor; içindekiler (`dbname`, beş temel tablonun TABLE ve
TABLE DATA girdileri) ve baştan sona okuma geçmeden döküm son adını ve `.sha256`'sını almıyor.
`pg_restore --list` tek başına yetmiyor: kesik ve baytı bozulmuş arşivi geçirdi (M1 ölçümü). Kaynak
yalnız yerel Docker ve uygulamanın `DATABASE_URL`'inin gösterdiği veritabanı; dizin kuralı repo içi,
OneDrive, göreli ve ağ yollarını reddediyor; saklama yalnız başarılı koşudan sonra, son 14.
`--status` "kayıtlı" ile "şimdi doğrulanan"ı (yalnız en yeni, SHA-256) ayırıyor. Commit'ler:
`4fef58f` hazırlık (Docker katmanı `db-reset.ts`'ten `docker.ts`'e taşındı, `db:reset` çıktısı
bayt bayt aynı), `94c1151` yedek, `1e47741` test hazırlığı düzeltmesi; CI #73 yeşil. Ayrıntı:
`SECURITY_MODEL` S20, README. Bağımsız REVIEW: PASS WITH RISKS; bulgusu T196 (CLI'ın bağlantılı ya
da uzantısız yoldan sessizce 0 dönmesi) düzeltildi. Açık: T190 (1.3b'den önce), T191, T193–T195,
T197–T199.

Öncesinde **WS-1.2b — Güvenli `db:reset`** (`b12f5b3`, CI #70): volume adıyla onay, ağsız
geçici kapsayıcıda izole inceleme, yalnız tanınan kümede silme. Geliştirme volume'ünde ön kontrol
`stok_test_*` veritabanları yüzünden reddediyor (beklenen). Ayrıntı: `SECURITY_MODEL` S12.

## Sıradaki workstream

**Ana aşama (2026-12-12):** özellik geliştirme tamamlandı; yerel demo 24/24 migration'da. Temel
manuel kabul 2026-12-11'de 9/9 geçti (üstteki "Temel manuel kabul" satırı). Açık kalanlar: kabul
edilen görevlerin kapanış kararı; T259, T260, T262'nin ayrıntılı kabul eksikleri ve aşağıdaki
"Manuel kabul eksikleri" satırı; manuel kabul bulgularının (T274–T282, T270) önceliği ve
yayın kapsamı (MK-006 → T257 kapandı, 2026-12-13). Canlıya dağıtım yapılmadı.

**Yayın öncesi geliştirme sırası** (kullanıcı kararı 2026-12-14; 2026-12-12 sırasının yerine).
Tamamlananlar: T257 iyileştirmeleri (`b79dab2`, CI #204); T289 Barkod Oku ve Menü paneli
(`4b59f47`, CI #209; Android kabulü T290 ticari yayından önce). Kalan sıra:
1. Yetkili Çalışan geliştirmesinin kapanışı (T292). **Kapandı (2026-12-16): CI #210 yeşil.**
2. Raf yönetimi ve raf bazlı stok.
3. Raf barkodu entegrasyonu.
4. Excel iyileştirmeleri (T278, T279, T280). **Kapandı (2026-12-16): `52b5025`, CI #211 yeşil.**
5. Yeni tasarım entegrasyonu. **Sıradaki aktif geliştirme (2026-12-16):** `feature/tasarim-v2`
   dalının analizi (dal `origin`'de `68f7245`; içeriği bu kayıtta incelenmedi).
6. Kalan güvenlik ve arayüz iyileştirmeleri (ör. T284, T134, T291).
7. Nihai kabul ve regresyon (T290 Android kabulü dahil).
8. Yeni teknik şartname.
9. Ticari yayın (PR, merge ve kontrollü dağıtım).

**Yayın öncesi değerlendirilecek (kesinleşmiş ürün kararı değil, 2026-12-16):** Raporlar ve
Tedarikçiler bölümlerinin ilk ticari yayında gizlenmesi mi, açık kalması mı. Karar verilmedi;
`DECISIONS`'a yazılmadı.

**Faz 0.3 `master` → `main` geçişi (`OPS-13`)**: kapanış PR'ı #17 birleşti (2026-11-03); sonraki
sürümler PR #18–#20, #22 ve #25 ile `main`'e geçti (`main` = `94e0f3d`; `development` önde, üstteki
dal satırı). Kalan işler:
- Eski 7 Dependabot PR'ı için karar: `development`'a yönlendirme ya da kapatma (T140).
- Bilinen sınırlar listesinin kullanıcı tarafından kabulü (kayıtlı değil): T221 rozeti, T223, T226, T227, T233, T216, T208,
  T234–T237.
- Lightsail sunucu doğrulamaları (`OPS-14`, T171 bellek ölçümü), T222 test notu.
Kullanıcı testinde bulunan eksikler T223 (eski stoğun depoya atanması) ve T233 (depolar arası
transfer); T232 (tek ürün sayım düzeltmesi) kapandı.

**Yol haritası sırası** (kullanıcı kararı 2026-10-27; 2026-10-22 sırasının üstüne):
1. **Çok depo ve Envanteri Güncelle**: Dilim 1–4 ve T221'in değer kısmı kodda ve kabul testinde
   geçti (2026-11-03). T171 (20.000 satır; `ARC-15`, ADR-007, `DAT-20`, S21, F-02) kabul testinde
   geçti; kalan Lightsail ölçümü. Çok depo işleri T223, T233, T221 rozeti, T234, T236 ve T237
   geliştirildi (aşağıda); toplu manuel kabul bekliyor.
   Aşağıdaki işler PR #20 ile `main`'e geçti (`afbf870`, 2026-11-06; CI #131 yeşil) ve Lightsail'deki
   `bf99ae7` imajında (kullanıcı doğrulaması, 2026-11-26):
   - T232 (tek ürün sayım düzeltmesi, `653696b`): kullanıcı kabul testi geçti (2026-11-05, izole
     veritabanı).
   - T223 (atanmamış stoğu depoya atama, `25b8023`; migration 0016): manuel kabul testi ertelendi
     (T233 ile birlikte). Migration 0016'nın sunucuda uygulandığı doğrulanmadı; web geri dönüş
     sınırı var (runbook L.3).
   - T233 (depolar arası transfer, `8ab49cd`; yeni migration yok): manuel kabul testi T223'le birlikte.
   - T221 rozeti, T234, T236 ve T237 (`bfda40f`; şema değişikliği yok).
   - ERP ürün dosyasında fiyatın kuruşa yuvarlanması (T241, `PRC-15`, `0ceeea0`). ERP toplam farkı
     kaynak dosya olmadan açıklanamıyor (T242).
   - Giriş / Çıkış formunda varsayılan sebep kaldırıldı (T243, `PRD-24`, `8ca308a`).
   - Kritik stok ve "Stok yok" ayrıldı, yeni ürün eşiği 3, çalışan eşiği dar izinle değiştirir
     (T244, `PRD-25`, `bdf749d`, CI #127; şema değişikliği yok).
   - Ürün aktarımında sessiz kayıplar kapatıldı: boş hücre kategori/marka/görseli silmiyor, okunmayan
     sütunlar ve barkod çakışması önizlemede (T247, `DAT-28`, `d72e7f4`, CI #128).
   Manuel kabul eksikleri: toplu manuel kabul (T223, T233, T221, T234, T236, T237, T241, T243,
   T244, T247) bekliyor; başlatıldığı kayıtlı değil. T232 kabul edildi.
2. **T201 gerçek tedarikçi API'si**: ilk hedef, erişimi sağlanabilen bir sağlayıcıyla uçtan uca.
   Sağlayıcı, kimlik doğrulama ve yaklaşım PLAN'da kanıtla seçilir; gerçek sağlayıcı seçilmeden genel
   entegrasyon iddia edilmez. Çok depo kritik yolunun dışında.
3. **T200 Dilim 2**: genel karşılaştırma ekranı, kod eşitliğinden onaylı eşleşme önerisi, şablon
   indirme değerlendirmesi. İptal değil; önceliği değişti.
4. **UX iyileştirmeleri** uygun ürün dilimlerinde, tek bir yeniden tasarım olarak değil: T212–T215,
   T210, T211.
Tamamlanan: T200 PLAN (2026-10-19; `PRD-15`, `DAT-19`, ADR-006) ve Dilim 1 (kabul 2026-10-22,
yukarıda). HTTPS test ortamı (T144, `OPS-12`) ayrı operasyon hattında; bu ürün sırası onu değiştirmez.
Barındırma `OPS-01` (Open); üretim ayrı iş (T42). Sıra ürün önceliğidir: kritik veri bütünlüğü ve
güvenlik işlerini ertelemenin gerekçesi değildir. Özellik kayıtları `docs/TEKNIK_SARTNAME.md` F-12,
F-13. Diğer P1 işler ve güvenlik/veri koruma gereklilikleri olduğu gibi geçerli.

**WS-1 — Güvenlik ve Veri Koruma** (kullanıcı onaylı R-1 planı, 2026-10-13; kalan dilimler ve
öncelikleri korunuyor): sıra
1.1 ✓ → 1.2a ✓ → 1.2b ✓ → 1.3a ✓ (yedek) → **1.4 (geri yükleme tatbikatı)** → 1.3b (zamanlama);
ayrı şerit 1.5a/1.5b (tünel kapısı, T167). Her dilim ayrı onayla başlar. R-1'in 1.5b'si de var
olmayan `scripts/pilot.mjs`'e dayanıyor; kendi planında yeniden değerlendirilecek.
**Pilot ortamı** (`OPS-11`): doğrulanmış yedek ve geri yükleme tatbikatı pilot laptopunda yeşil
geçmeden oraya hiçbir WS-1 değişikliği uygulanmaz; tatbikat henüz yok. Tam saat dilimi işi (T122,
`DAT-16`) bulut öncesi ayrıca.

## Production blocker düzeltmeleri

1. Önce kararlar: `DAT-16` (saat dilimi), `SEC-14` (e-posta tekilliği).
2. Sonra T121 + T122 → T126 → T124 → T123. Her biri minimum değişiklik
   + test + `dogrula`.

Paralelde, insan işi ve kod dışı: T120 (sahiplik), T140 (Dependabot triyajı, yayın; dal
koruması ve zorunlu CI kontrolleri 2026-11-03'te kuruldu).

Ardından ürün hazırlığı (T127; kapsam kararıyla), en son üretim deploy'u (T42, T129). Çevrim
içi test ortamı (T144) P1'e çıktı; önkoşulu (T124) ve bilinen sınırları T144 kaydında.
