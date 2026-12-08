CREATE TABLE "product_changes" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"product_id" uuid NOT NULL,
	"change_id" uuid NOT NULL,
	"field" text NOT NULL,
	"old_value" text,
	"new_value" text,
	"old_ref" uuid,
	"new_ref" uuid,
	"barcode_kind" text,
	"source" text NOT NULL,
	"import_run_id" uuid,
	"changed_by" uuid NOT NULL,
	"changed_at" timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
	CONSTRAINT "product_changes_import_run_ck" CHECK (import_run_id IS NULL OR source <> 'FORM'),
	CONSTRAINT "product_changes_field_ck" CHECK (field IN ('CREATED', 'BARCODE_ADDED', 'BARCODE_REMOVED', 'SKU', 'NAME', 'UNIT', 'CATEGORY', 'BRAND', 'MIN_STOCK', 'LOCATION', 'IMAGE', 'ARCHIVED')),
	CONSTRAINT "product_changes_source_ck" CHECK (source IN ('FORM', 'PRODUCT_IMPORT', 'INVENTORY_IMPORT')),
	CONSTRAINT "product_changes_shape_ck" CHECK (CASE field WHEN 'CREATED' THEN old_value IS NULL AND new_value IS NULL WHEN 'BARCODE_ADDED' THEN old_value IS NULL AND new_value IS NOT NULL WHEN 'BARCODE_REMOVED' THEN old_value IS NOT NULL AND new_value IS NULL WHEN 'IMAGE' THEN old_value IS NULL AND new_value IN ('ADDED', 'CHANGED', 'REMOVED') WHEN 'ARCHIVED' THEN old_value IN ('ACTIVE', 'ARCHIVED') AND new_value IN ('ACTIVE', 'ARCHIVED') AND old_value <> new_value WHEN 'LOCATION' THEN (old_ref IS NULL) = (old_value IS NULL) AND (new_ref IS NULL) = (new_value IS NULL) AND old_ref IS DISTINCT FROM new_ref ELSE old_value IS DISTINCT FROM new_value END),
	CONSTRAINT "product_changes_ref_ck" CHECK (field = 'LOCATION' OR (old_ref IS NULL AND new_ref IS NULL)),
	CONSTRAINT "product_changes_barcode_kind_ck" CHECK ((field IN ('BARCODE_ADDED', 'BARCODE_REMOVED')) = (barcode_kind IS NOT NULL) AND (barcode_kind IS NULL OR barcode_kind IN ('UNIT', 'CASE', 'EAN', 'INTERNAL')))
);
--> statement-breakpoint
ALTER TABLE "product_changes" ADD CONSTRAINT "product_changes_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "product_changes" ADD CONSTRAINT "product_changes_product_fk" FOREIGN KEY ("tenant_id","product_id") REFERENCES "public"."products"("tenant_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "product_changes" ADD CONSTRAINT "product_changes_changed_by_fk" FOREIGN KEY ("tenant_id","changed_by") REFERENCES "public"."users"("tenant_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "product_changes" ADD CONSTRAINT "product_changes_import_run_fk" FOREIGN KEY ("tenant_id","import_run_id") REFERENCES "public"."import_runs"("tenant_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "product_changes_product_idx" ON "product_changes" USING btree ("tenant_id","product_id","changed_at" DESC NULLS LAST);--> statement-breakpoint
CREATE INDEX "product_changes_import_run_idx" ON "product_changes" USING btree ("tenant_id","import_run_id") WHERE import_run_id IS NOT NULL;--> statement-breakpoint

-- ---------------------------------------------------------------------------
-- T245 (DAT-35): ürün değişiklik geçmişi. Yalnız ekleme yapan migration: yeni
-- tablo; mevcut tabloların satırlarına ve sütunlarına dokunmuyor. Geçmiş için
-- satır ÜRETMİYOR: bu tablodan önceki değişiklikler bilinmiyor, uydurulan satır
-- kanıt değil yanıltma olurdu. Tablo boş başlıyor.
--
-- GERİ DÖNÜŞ: eski web imajı bu tabloyu tanımıyor ve yazmıyor; geri dönüşte
-- yalnız o süredeki değişiklikler geçmişe girmez, ürün verisi etkilenmez.
-- `tenant_reset_data` veritabanında yaşadığı için eski imajla da yeni tabloyu
-- temizlemeye devam eder.
-- ---------------------------------------------------------------------------
ALTER TABLE product_changes ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE product_changes FORCE  ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY tenant_isolation ON product_changes
  USING      (tenant_id = current_tenant_id())
  WITH CHECK (tenant_id = current_tenant_id());
--> statement-breakpoint

-- APPEND-ONLY. Varsayılan yetkiler (db/init/01-roles.sql) uygulama rolüne
-- UPDATE ve DELETE de veriyor; burada geri alınıyor. Geçmiş "bunu kim
-- değiştirdi" sorusunun kanıtı: uygulama onu düzeltemez, yalnız yeni satır ekler.
REVOKE UPDATE, DELETE ON product_changes FROM stok_app;
--> statement-breakpoint

-- ---------------------------------------------------------------------------
-- İŞLETME VERİSİ TEMİZLEME (DAT-30, migration 0019). `product_changes` ürüne
-- yabancı anahtarla bağlı: fonksiyon onu ürünlerden ÖNCE silmezse "Tüm Verileri
-- Temizle" yabancı anahtar hatasıyla durur. Fonksiyonun geri kalanı 0019 ile
-- aynı; tek fark yeni DELETE ve `productChanges` sayacı. Sahiplik, SECURITY
-- DEFINER, sabit search_path ve EXECUTE yetkisi `CREATE OR REPLACE` ile
-- korunuyor; sahiplik ve yetkiler yine de açıkça yeniden yazılıyor.
-- ---------------------------------------------------------------------------
GRANT SELECT, DELETE ON product_changes TO stok_reset;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION tenant_reset_data(p_user uuid) RETURNS jsonb
  LANGUAGE plpgsql
  SECURITY DEFINER
  -- Gerekçe 0019'da: `pg_temp` açıkça sonda, yoksa geçici tabloyla atlatılır.
  SET search_path = pg_catalog, public, pg_temp
AS $$
DECLARE
  t uuid := current_tenant_id();
  n bigint;
  counts jsonb := '{}'::jsonb;
BEGIN
  IF t IS NULL THEN
    RAISE EXCEPTION 'tenant context required' USING ERRCODE = '42501';
  END IF;
  -- Kilit beklemesi sınırlı: yoğun bir işletmede istek askıda kalmasın.
  PERFORM set_config('lock_timeout', '10s', true);

  -- 1. İşletme satırı: bu işletmeye yeni INSERT'leri sıraya sokar.
  PERFORM 1 FROM tenants WHERE id = t FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'tenant not visible' USING ERRCODE = '42501';
  END IF;

  -- 2. Aktarım kayıtları: PREVIEWED → RUNNING geçişi bu kilidi bekler.
  PERFORM 1 FROM import_runs WHERE tenant_id = t FOR UPDATE;
  IF EXISTS (SELECT 1 FROM import_runs WHERE tenant_id = t AND status = 'RUNNING') THEN
    RAISE EXCEPTION 'import run in progress' USING ERRCODE = 'SR257';
  END IF;

  -- 3. Tedarikçi kalemleri kalıyor, ürün eşleşmeleri çözülüyor (K2).
  UPDATE supplier_items SET product_id = NULL, match_state = 'UNMATCHED'
   WHERE tenant_id = t AND product_id IS NOT NULL;
  GET DIAGNOSTICS n = ROW_COUNT; counts := counts || jsonb_build_object('supplierLinks', n);

  -- 4. Yabancı anahtar sırasıyla silme.
  DELETE FROM import_run_rows WHERE tenant_id = t;
  GET DIAGNOSTICS n = ROW_COUNT; counts := counts || jsonb_build_object('importRunRows', n);
  DELETE FROM product_price_changes WHERE tenant_id = t;
  GET DIAGNOSTICS n = ROW_COUNT; counts := counts || jsonb_build_object('priceChanges', n);
  DELETE FROM product_changes WHERE tenant_id = t;
  GET DIAGNOSTICS n = ROW_COUNT; counts := counts || jsonb_build_object('productChanges', n);
  DELETE FROM stock_movements WHERE tenant_id = t;
  GET DIAGNOSTICS n = ROW_COUNT; counts := counts || jsonb_build_object('movements', n);
  DELETE FROM current_stock WHERE tenant_id = t;
  GET DIAGNOSTICS n = ROW_COUNT; counts := counts || jsonb_build_object('stockRows', n);
  DELETE FROM product_barcodes WHERE tenant_id = t;
  GET DIAGNOSTICS n = ROW_COUNT; counts := counts || jsonb_build_object('barcodes', n);
  DELETE FROM products WHERE tenant_id = t;
  GET DIAGNOSTICS n = ROW_COUNT; counts := counts || jsonb_build_object('products', n);
  DELETE FROM depots WHERE tenant_id = t;
  GET DIAGNOSTICS n = ROW_COUNT; counts := counts || jsonb_build_object('depots', n);
  DELETE FROM locations WHERE tenant_id = t;
  GET DIAGNOSTICS n = ROW_COUNT; counts := counts || jsonb_build_object('locations', n);
  DELETE FROM import_runs WHERE tenant_id = t;
  GET DIAGNOSTICS n = ROW_COUNT; counts := counts || jsonb_build_object('importRuns', n);

  -- 5. İz (K3): defter silindiği için tek kanıt.
  INSERT INTO tenant_resets (tenant_id, reset_by, counts) VALUES (t, p_user, counts);
  RETURN counts;
END
$$;
--> statement-breakpoint
ALTER FUNCTION tenant_reset_data(uuid) OWNER TO stok_reset;
--> statement-breakpoint
REVOKE ALL ON FUNCTION tenant_reset_data(uuid) FROM PUBLIC;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION tenant_reset_data(uuid) TO stok_app;