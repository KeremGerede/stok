CREATE TABLE "product_price_changes" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"product_id" uuid NOT NULL,
	"field" text NOT NULL,
	"old_price" numeric(12, 2),
	"new_price" numeric(12, 2),
	"source" text NOT NULL,
	"changed_by" uuid NOT NULL,
	"changed_at" timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
	CONSTRAINT "product_price_changes_field_ck" CHECK (field IN ('PURCHASE', 'SALE')),
	CONSTRAINT "product_price_changes_source_ck" CHECK (source IN ('FORM', 'PRODUCT_IMPORT', 'INVENTORY_IMPORT')),
	CONSTRAINT "product_price_changes_distinct_ck" CHECK (old_price IS DISTINCT FROM new_price),
	CONSTRAINT "product_price_changes_old_price_ck" CHECK (old_price IS NULL OR old_price >= 0),
	CONSTRAINT "product_price_changes_new_price_ck" CHECK (new_price IS NULL OR new_price >= 0)
);
--> statement-breakpoint
-- Birleşik FK hedefleri FK'lerden ÖNCE (drizzle-kit sonra üretiyor; PostgreSQL
-- birleşik FK'yi hedefte tekil indeks olmadan kurmuyor). Yalnız indeks ekleniyor;
-- `id` zaten PK olduğu için tekillik her satırda sağlanıyor, veri değişmiyor.
CREATE UNIQUE INDEX "products_tenant_id_uq" ON "products" USING btree ("tenant_id","id");--> statement-breakpoint
CREATE UNIQUE INDEX "users_tenant_id_uq" ON "users" USING btree ("tenant_id","id");--> statement-breakpoint
ALTER TABLE "product_price_changes" ADD CONSTRAINT "product_price_changes_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "product_price_changes" ADD CONSTRAINT "product_price_changes_product_fk" FOREIGN KEY ("tenant_id","product_id") REFERENCES "public"."products"("tenant_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "product_price_changes" ADD CONSTRAINT "product_price_changes_changed_by_fk" FOREIGN KEY ("tenant_id","changed_by") REFERENCES "public"."users"("tenant_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "product_price_changes_product_idx" ON "product_price_changes" USING btree ("tenant_id","product_id","changed_at" DESC NULLS LAST);--> statement-breakpoint

-- T224 Dilim 1: ürün fiyat geçmişi. Yalnız ekleme yapan migration; mevcut
-- tablolara yalnız iki tekil indeks ekliyor, satırlarına dokunmuyor, eski fiyatlar
-- için satır üretmiyor (bilinmeyen geçmiş uydurulmaz). Eski web imajı bu tabloyu
-- tanımıyor ve yazmıyor; geri dönüşte yalnız o süredeki değişiklikler geçmişe girmez.
ALTER TABLE product_price_changes ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE product_price_changes FORCE  ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY tenant_isolation ON product_price_changes
  USING      (tenant_id = current_tenant_id())
  WITH CHECK (tenant_id = current_tenant_id());
--> statement-breakpoint

-- Fiyat geçmişi APPEND-ONLY. Varsayılan yetkiler (db/init/01-roles.sql)
-- uygulama rolüne UPDATE ve DELETE de veriyor; burada geri alınıyor.
-- Geçmiş fiyat itirazında kanıttır: uygulama onu düzeltemez, yalnız yeni satır ekler.
REVOKE UPDATE, DELETE ON product_price_changes FROM stok_app;