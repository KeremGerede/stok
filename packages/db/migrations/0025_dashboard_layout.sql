-- ---------------------------------------------------------------------------
-- PANEL DÜZENİ (S8a, K3). Yalnız ekleme: sütun NULL ve varsayılansız; mevcut
-- her kullanıcı NULL ile başlar = bugünkü panel. Varsayılansız ADD COLUMN
-- tabloyu yeniden yazmıyor. CHECK mevcut satırlarda doğrulanır; hepsi NULL.
-- RLS ve yetkiler tabloya bağlı (FORCE RLS, 0002); yeni sütun için ek satır yok.
-- Yedek bütün veritabanını aldığı için sütun yedeğe kendiliğinden girer;
-- işletme verisi temizliği (`tenant_reset_data`) users satırına dokunmuyor.
--
-- GERİ DÖNÜŞ: eski web imajı sütunu okumaz; panel varsayılan düzende açılır.
-- Veri bozulmaz. Sütunu kaldırmak gerekirse önce kısıt, sonra sütun düşürülür
-- (tercihler kaybolur, başka veri etkilenmez).
-- ---------------------------------------------------------------------------
ALTER TABLE "users" ADD COLUMN "dashboard_layout" jsonb;--> statement-breakpoint
ALTER TABLE "users" ADD CONSTRAINT "users_dashboard_layout_ck" CHECK ("users"."dashboard_layout" IS NULL OR (jsonb_typeof("users"."dashboard_layout") = 'object' AND length("users"."dashboard_layout"::text) <= 2000));