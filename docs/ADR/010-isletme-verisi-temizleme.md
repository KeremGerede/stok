# ADR-010: İşletme verisini temizleme: defterde tek ve dar silme istisnası

- **Tarih:** 2026-11-28
- **Durum:** Kabul edildi
- **İlgili:** DECISIONS DAT-30 (DAT-10 ve INV-2'nin istisnası) · TODOS T257 · ADR-001 (append-only
  defter), ADR-002 (RLS) · `docs/SECURITY_MODEL.md` S23 · migration 0019

## Bağlam

Yönetici deneme verisiyle başlayıp sonra gerçek veriye geçiyor; "Tüm Verileri Temizle" ile
işletmesinin ürün, stok, hareket, aktarım, fiyat geçmişi, kategori ve depo verisini silip aynı
dosyalarla sıfırdan kurmak istiyor. Kullanıcılar, işletme ve öteki işletmeler kalmalı.

Engeller: defter append-only (INV-2, ADR-001; tetikleyici sahip rolünü de durduruyor), DAT-10
"silme yok, arşivle" diyor, `products_tenant_sku_uq` arşivli ürünü de kapsıyor (arşivleme aynı
stok koduyla yeniden kurulumu imkânsız kılıyor). Tek işletmeye özel geri yükleme yok: yedekten
yalnız bütün veritabanı geri gelir.

## Karar

- **Fiziksel silme, tek SQL fonksiyonunda, tek transaction'da:** `tenant_reset_data(p_user)`
  (`SECURITY DEFINER`, `SET search_path = pg_catalog, public, pg_temp`: `pg_temp` açıkça sonda, yoksa
  oturumun geçici tabloları fonksiyonun tablolarını gölgeleyebilirdi).
- **Ayrı rol:** fonksiyonun sahibi `stok_reset` (NOLOGIN, superuser değil, BYPASSRLS yok). Kimse
  onunla bağlanamıyor; `stok_app` üyesi değil, `SET ROLE` ile geçemiyor. Yetkileri yalnız silinen
  tablolarda DELETE, kilit için `tenants(name)` ve `import_runs(status)` üzerinde UPDATE, tedarikçi
  eşleşmesini çözmek için `supplier_items(product_id, match_state)`, kayıt için `tenant_resets` INSERT.
  `EXECUTE` yalnız `stok_app`'te.
- **Defter tetikleyicisinde tek istisna:** DELETE yalnız `current_user = 'stok_reset'` ve satır o
  anki kiracınınsa. UPDATE her zaman kapalı; sahip rolü ve migration oturumu yine silemiyor;
  `stok_app`'in DELETE yetkisi yine geri alınmış.
- **Kiracı kapsamı üç katman:** kiracı parametre değil, `withTenant` bağlamından
  (`current_tenant_id()`); `stok_reset` FORCE RLS'e tabi; her DELETE `tenant_id = t` süzüyor.
- **Kilit sırası:** (1) işletmenin `tenants` satırı `FOR UPDATE`: her kiracı tablosuna INSERT
  yabancı anahtar denetiminde bu satıra `FOR KEY SHARE` aldığı için başlamış yazmalar önce bitiyor,
  yenileri temizlik commit olana kadar bekliyor; yalnız bu satır kilitleniyor, öteki işletmeler
  etkilenmiyor. (2) İşletmenin aktarım kayıtları `FOR UPDATE`: PREVIEWED kayıt bu arada RUNNING'e
  geçemiyor; RUNNING kayıt varsa temizlik reddediliyor. (3) Tedarikçi eşleşmeleri çözülüyor.
  (4) FK sırasıyla silme. (5) `tenant_resets` kaydı. `lock_timeout` 10 sn.
- **Kapı core'da:** `resetTenantData` `data:reset` (yalnız yönetici) ve `confirm: true` istiyor;
  aktör kimliği kayda yazılıyor.

## Elenen yollar

- **Mantıksal sıfırlama (arşivle + ters hareket).** Defteri koruyordu ama aynı stok koduyla yeniden
  kurulum imkânsızdı (tekillik arşivliyi kapsıyor); fiyat geçmişi, hareketler ve depolar kalıyordu;
  ters hareketler için deftere üçüncü bir yazma kapısı (INV-3) gerekiyordu.
- **Oturum değişkeniyle istisna (`app.reset` gibi).** `stok_app` her `app.*` ayarını kendisi
  kurabiliyor; istisna rol üzerinden, taklit edilemez.
- **Fonksiyon sahibi `postgres`.** Superuser RLS'i atlar; kiracı kapsamı yalnız WHERE'e kalırdı.
- **Tetikleyiciyi geçici kapatmak ya da TRUNCATE.** Tablo düzeyinde kilit: bütün işletmeleri
  durdururdu; TRUNCATE kiracı süzemez.
- **Yazan her kodda ortak bir kilit (advisory lock).** Bütün yazma yollarına dokunmak gerekirdi;
  `tenants` satır kilidi aynı sıralamayı yazan koda dokunmadan veriyor.
- **İşletmeyi silip yeniden açmak.** Kullanıcılar ve oturumlar kaybolurdu.

## Sonuçlar

- INV-2 ve DAT-10 artık "tek istisna dışında" geçerli; istisna yalnız bu fonksiyon. Defterden silen
  yeni bir yol açılmaz; gerekirse yeni ADR.
- Temizlik geri alınamaz; ekran bunu açıkça söylüyor ve raporların indirilmesini öneriyor.
- Defter silindiği için temizliğin tek kanıtı `tenant_resets` (kim, ne zaman, satır sayıları).
- Temizlik sırasında bekleyip ardından yazılan istek (ör. ürün oluşturma) temizlikten SONRA
  sıralanır ve yeni veri olarak kalır; temizlikten önce başlamış, commit edilmemiş yazma silinir.
- `stok_reset` küme düzeyinde bir rol: migration'ı çalıştıran rolün `CREATE ROLE` yetkisi olmalı
  (Docker ve Lightsail'de `postgres`). Başka barındırmada bu yeniden kontrol edilmeli.
- Yerel volume sıfırlama kapısı (`wipe-guard.ts`) yeni rolü ve tabloyu bilinenler listesinde tutuyor.
