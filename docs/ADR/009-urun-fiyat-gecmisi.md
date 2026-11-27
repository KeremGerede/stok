# ADR-009: Ürün fiyat geçmişi: append-only tablo, fiyatla aynı transaction'da uygulama yazar

- **Tarih:** 2026-11-27
- **Durum:** Kabul edildi
- **İlgili:** DECISIONS DAT-29, PRC-16 · TODOS T224 · `docs/TEKNIK_SARTNAME.md` F-16 · ADR-006

## Bağlam

Ürün kartındaki alış ve satış fiyatı yerinde güncelleniyordu; eski değer hiçbir
yerde kalmıyordu. Excel ile toplu fiyat güncellemesi (PRC-16) yanlış bir dosyada
yüzlerce fiyatı geri dönülmez biçimde değiştirebilir. PRC-13 bu yüzden "toplu
güncelleme fiyat geçmişinden önce yapılmaz" diyordu.

Sorular: geçmiş nerede tutulur, kim yazar, sıra nasıl korunur, eski fiyatlar ne olur.

## Karar

- Ayrı tablo `product_price_changes` (migration 0017): kiracı, ürün, alan
  (`PURCHASE`/`SALE`), eski ve yeni değer (`numeric(12,2)`, boş olabilir), kaynak
  (`FORM`/`PRODUCT_IMPORT`/`INVENTORY_IMPORT`), kullanıcı, zaman. Yalnız değişimde
  satır; değişmeyen fiyat DB CHECK'iyle de reddedilir.
- Yazan uygulama: fiyatın tek yazıcısı `patchProduct` (ve başlangıç fiyatı için
  `insertProduct`), fiyat değişikliğiyle AYNI transaction'da. Eski değer satır
  kilidi altında (`FOR UPDATE`) okunur; değer veritabanının `numeric` metniyle
  karşılaştırılır.
- Zaman `clock_timestamp()`: satırın kilit altında yazıldığı an. Sıra uygulama
  sırasıyla aynı.
- Append-only: FORCE RLS + `tenant_isolation`, `stok_app`'ten UPDATE/DELETE
  geri alınmış (ADR-006 ile aynı desen). Okuma `price:read` ister (INV-10).
- Ürün ve kullanıcı FK'leri kiracıyla birleşik: `(tenant_id, product_id)` →
  `products(tenant_id, id)`, `(tenant_id, changed_by)` → `users(tenant_id, id)`.
  FK denetimi RLS'i atlıyor ve politika yalnız `tenant_id`'ye bakıyor; satır
  kendi kiracısı adına yazılıp başka kiracının ürününe bağlanabilirdi. Hedef
  için iki tekil indeks eklendi (yalnız indeks; `id` zaten PK).
- Aktarım bağlantısı (`import_run_id`) bu migration'da yok: yazanı Dilim 2 ve
  aktarım kaydı temizliği (DAT-25) ile birlikte tasarlanacak. Güncelleme
  (2026-11-27, Dilim 2, migration 0018): sütun eklendi; FK kiracıyla birleşik,
  `FORM` satırı kayda bağlanamaz, bağlı kaydın başlığı temizlikte silinmez
  (DAT-29).
- Geriye dönük doldurma yok: bu tablodan önceki fiyatlar için satır yazılmaz.

## Elenen yollar

- **DB tetikleyicisi (`AFTER UPDATE ON products`).** Her yazıcıyı kapsardı ama
  kullanıcıyı ve kaynağı bilmiyor. Bilmesi için uygulamanın her transaction'da
  ayrı bir oturum değişkeni kurması gerekirdi; bu `withTenant` sözleşmesine
  (INV-4) dokunur ya da unutulunca geçmiş kullanıcısız kalırdı. Bugün fiyatın tek
  yazıcısı `patchProduct`; tetikleyicinin kazancı yok, bedeli var.
- **`products` üzerinde "önceki fiyat" sütunu.** Yalnız son değişikliği tutar;
  toplu güncellemede ikinci yükleme ilkini siler.
- **`now()` ile zaman.** `now()` transaction'ın başlangıç anı. Aynı ürüne
  eşzamanlı iki güncellemede kilidi bekleyen ikinci transaction daha erken zaman
  alıyor ve geçmişin sırası uygulama sırasına ters düşüyordu (eşzamanlılık
  testinde ölçüldü, `price-history.test.ts`).
- **Kilitsiz eski değer okuması.** Eşzamanlı iki güncelleme aynı "eski" fiyatı
  görür ve geçmiş zincirinde bir değişiklik kaybolur (`dogrula` ile kırmızı).
- **Basit FK (`stock_movements` deseni).** Mevcut tablolara indeks eklemeyi
  gerektirmiyordu, ama kendi kiracısı bağlamında başka kiracının ürün ve
  kullanıcı kimliğiyle INSERT'i kabul ediyordu (ölçüldü, 2026-11-27). Güvence
  yalnız kodda kalırdı; aynı açık `stock_movements` için T153'te kayıtlı.
- **Eski fiyatlar için "başlangıç" satırı (backfill).** Tarihi ve kullanıcısı
  bilinmeyen bir satır kanıt değil yanıltma olurdu.

## Sonuçlar

- Fiyatı değiştiren yeni bir yol `patchProduct`'tan geçmezse geçmiş eksik kalır.
  Bugün ürün tablosunun fiyat sütunlarına başka yazan yok; yeni yazıcı bu ADR'ye
  uymalı.
- Saklama süresi kararlaştırılmadı; silme gerekirse sahip rolüyle ayrı bir iştir.
- Eski web imajına dönülürse o süredeki fiyat değişiklikleri geçmişe girmez;
  şema geri alınmaz.
