-- ===========================================================================
-- T257, ADR-010: İŞLETME VERİSİ TEMİZLEME (yöneticinin "Tüm Verileri Temizle")
--
-- INV-2 ve DAT-10'a KONTROLLÜ İSTİSNA. Defter (`stock_movements`) bugüne kadar
-- hiçbir rolde silinemiyordu; şimdi yalnız tek bir yoldan silinebiliyor:
--
--   * `stok_reset`: NOLOGIN, superuser değil, BYPASSRLS yok. Kimse onunla
--     bağlanamıyor; `stok_app` onun üyesi değil, `SET ROLE` ile geçemiyor.
--   * `tenant_reset_data()`: sahibi `stok_reset`, SECURITY DEFINER. Fonksiyonun
--     içinde `current_user = 'stok_reset'`; başka hiçbir yerde değil.
--   * Defter tetikleyicisi DELETE'e yalnız `current_user = 'stok_reset'` VE satır
--     o anki kiracınınsa izin veriyor. Oturum değişkeni KULLANILMIYOR: `stok_app`
--     her `app.*` ayarını kendisi kurabilir, rolü kuramaz. UPDATE her zaman kapalı;
--     sahip rolü ve migration oturumu da yine silemez.
--   * `stok_app`'in DELETE yetkisi yine geri alınmış (0002, 0017): istisna yetki
--     katmanını açmıyor.
--
-- KİRACI KAPSAMI ÜÇ KATMAN: fonksiyon kiracıyı parametre olarak almıyor,
-- `withTenant`'ın kurduğu bağlamdan okuyor; `stok_reset` FORCE RLS'e tabi
-- (politikalar PUBLIC'e tanımlı); her DELETE ayrıca `tenant_id = t` süzüyor.
--
-- EŞZAMANLILIK: ilk adım işletmenin `tenants` satırını FOR UPDATE kilitliyor.
-- Her kiracı tablosuna INSERT, `tenant_id` yabancı anahtar denetiminde bu satıra
-- FOR KEY SHARE alıyor ve FOR UPDATE ile çakışıyor: başlamış yazmalar önce
-- bitiyor (sonra siliniyor), yenileri temizlik commit olana kadar bekliyor.
-- Yalnız bu işletmenin satırı kilitleniyor; tablo kilidi, TRUNCATE ya da
-- tetikleyici kapatma yok, öteki işletmeler etkilenmiyor. Aktarım kayıtları da
-- FOR UPDATE kilitleniyor: PREVIEWED kayıt bu arada RUNNING'e geçemiyor; zaten
-- RUNNING olan varsa temizlik reddediliyor (K4).
--
-- Silinen: aktarım satırları ve kayıtları, fiyat geçmişi, hareketler, stok
-- projeksiyonu, barkodlar, ürünler (kategori ürünün alanı), depolar, konumlar.
-- Korunan: işletme, kullanıcılar, giriş sayacı, arka plan işleri, tedarikçiler ve
-- katalogları (ürün eşleşmeleri çözülüyor, K2). İz: `tenant_resets` (K3).
-- Geri dönüş: şema geri alınmaz; silinen veri yalnız bütün veritabanı yedeğiyle
-- geri gelir (tek işletmeye özel geri yükleme yok).
-- ===========================================================================
CREATE TABLE "tenant_resets" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"reset_by" uuid NOT NULL,
	"counts" jsonb NOT NULL,
	"reset_at" timestamp with time zone DEFAULT clock_timestamp() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "tenant_resets" ADD CONSTRAINT "tenant_resets_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "tenant_resets" ADD CONSTRAINT "tenant_resets_reset_by_fk" FOREIGN KEY ("tenant_id","reset_by") REFERENCES "public"."users"("tenant_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "tenant_resets_tenant_idx" ON "tenant_resets" USING btree ("tenant_id","reset_at" DESC NULLS LAST);--> statement-breakpoint
ALTER TABLE tenant_resets ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE tenant_resets FORCE  ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY tenant_isolation ON tenant_resets
  USING      (tenant_id = current_tenant_id())
  WITH CHECK (tenant_id = current_tenant_id());
--> statement-breakpoint
-- Kayıt APPEND-ONLY ve yalnız fonksiyondan: uygulama okuyabilir, yazamaz.
REVOKE INSERT, UPDATE, DELETE ON tenant_resets FROM stok_app;
--> statement-breakpoint

-- Rol küme düzeyinde: test veritabanları aynı kümeyi paylaşıyor, idempotent.
DO $$
BEGIN
  IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname = 'stok_reset') THEN
    CREATE ROLE stok_reset NOLOGIN NOSUPERUSER NOBYPASSRLS NOCREATEDB NOCREATEROLE NOREPLICATION;
  END IF;
END
$$;
--> statement-breakpoint
GRANT USAGE ON SCHEMA public TO stok_reset;
--> statement-breakpoint
-- En dar yetkiler. FOR UPDATE satır kilidi en az bir sütunda UPDATE yetkisi
-- istiyor; `tenants` ve `import_runs`'ta yalnız kilit için tek sütun.
GRANT SELECT, UPDATE (name) ON tenants TO stok_reset;
--> statement-breakpoint
GRANT SELECT, UPDATE (status), DELETE ON import_runs TO stok_reset;
--> statement-breakpoint
GRANT SELECT, UPDATE (product_id, match_state) ON supplier_items TO stok_reset;
--> statement-breakpoint
GRANT SELECT, DELETE ON import_run_rows, product_price_changes, stock_movements, current_stock,
  product_barcodes, products, depots, locations TO stok_reset;
--> statement-breakpoint
GRANT SELECT, INSERT ON tenant_resets TO stok_reset;
--> statement-breakpoint

-- Defter tetikleyicisi: tek istisna. Fonksiyon SECURITY DEFINER DEĞİL; içinde
-- `current_user` silmeyi yapan rol.
CREATE OR REPLACE FUNCTION raise_immutable_ledger() RETURNS trigger
  LANGUAGE plpgsql
AS $$
BEGIN
  IF TG_OP = 'DELETE'
     AND current_user = 'stok_reset'
     AND OLD.tenant_id = current_tenant_id() THEN
    RETURN OLD;
  END IF;
  RAISE EXCEPTION
    'stock_movements append-only bir defterdir, % islemi engellendi', TG_OP
    USING ERRCODE   = 'restrict_violation',
          HINT      = 'Duzeltme icin ters hareket yazin (reverses_id).',
          TABLE     = 'stock_movements';
END
$$;
--> statement-breakpoint

CREATE OR REPLACE FUNCTION tenant_reset_data(p_user uuid) RETURNS jsonb
  LANGUAGE plpgsql
  SECURITY DEFINER
  -- SECURITY DEFINER'da search_path sabit: çağıranın şemasındaki aynı adlı bir
  -- tablo ya da fonksiyon bu rolün yetkisiyle çalıştırılamasın. `pg_temp` AÇIKÇA
  -- SONDA: yazılmasaydı PostgreSQL tabloları önce oturumun geçici şemasında arar;
  -- `stok_app` TEMPORARY yetkisiyle `tenants` ya da `products` adlı geçici tablo
  -- açıp kilidi atlatabilir, silmeyi yarım bırakabilirdi (defter silinir,
  -- projeksiyon kalır).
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
