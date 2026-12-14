-- ---------------------------------------------------------------------------
-- YETKİLİ ÇALIŞAN (C mimarisi, Dilim A). Yalnız ekleme: sütun NOT NULL
-- DEFAULT false, yani mevcut her kullanıcı false ile başlar ve hiçbir yetki
-- değişmez. Sabit varsayılanlı ADD COLUMN tabloyu yeniden yazmıyor.
-- CHECK mevcut satırlarda doğrulanır; bütün satırlar false olduğu için geçer.
-- RLS ve yetkiler tabloya bağlı (FORCE RLS, 0002); yeni sütun için ek satır yok.
--
-- GERİ DÖNÜŞ SINIRI: bu migration'dan önceki web imajı sütunu bilmiyor ve
-- yetkili çalışanı düz çalışan sayar (yetki DARALIR, genişlemez). Veri bozulmaz.
-- ---------------------------------------------------------------------------
ALTER TABLE "users" ADD COLUMN "authorized_staff" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "users" ADD CONSTRAINT "users_authorized_staff_ck" CHECK ("users"."role" = 'STAFF' OR "users"."authorized_staff" = false);
