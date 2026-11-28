-- T224 Dilim 2: dosyadan kontrollü fiyat güncellemesi. Yalnız ekleme yapan
-- migration: sabit varsayılanlı sütunlar tabloyu yeniden yazmıyor, mevcut
-- satırlar `false` / NULL alıyor, hiçbir satır değişmiyor. Mevcut kayıtların
-- seçenekleri kapalı ve onayı yok: CHECK yalnız seçeneği AÇIK kayıtları
-- bağlıyor, eski kayıtların hepsi geçiyor. `preview_token` boş kayıt eski
-- sürümün önizlemesi: kod onu yeni fiyat kurallarıyla sessizce sürdürmüyor
-- (PREVIEWED yeniden önizleme ister, RUNNING durdurulur; T224 D2).
ALTER TABLE "import_runs" ADD COLUMN "update_purchase_prices" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "import_runs" ADD COLUMN "update_sale_prices" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "import_runs" ADD COLUMN "preview_token" uuid;--> statement-breakpoint
ALTER TABLE "import_runs" ADD COLUMN "prices_confirmed_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "product_price_changes" ADD COLUMN "import_run_id" uuid;--> statement-breakpoint
ALTER TABLE "product_price_changes" ADD CONSTRAINT "product_price_changes_import_run_fk" FOREIGN KEY ("tenant_id","import_run_id") REFERENCES "public"."import_runs"("tenant_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "product_price_changes_import_run_idx" ON "product_price_changes" USING btree ("tenant_id","import_run_id") WHERE import_run_id IS NOT NULL;--> statement-breakpoint
ALTER TABLE "import_runs" ADD CONSTRAINT "import_runs_price_confirmed_ck" CHECK (NOT (update_purchase_prices OR update_sale_prices) OR status IN ('UPLOADING', 'PREVIEWED', 'CANCELLED') OR prices_confirmed_at IS NOT NULL);--> statement-breakpoint
ALTER TABLE "product_price_changes" ADD CONSTRAINT "product_price_changes_import_run_ck" CHECK (import_run_id IS NULL OR source <> 'FORM');
