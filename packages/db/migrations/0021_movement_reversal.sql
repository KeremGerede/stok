-- ---------------------------------------------------------------------------
-- TERS HAREKET (T127, DAT-10). Yalnız ekleme: hiçbir defter satırı değişmiyor,
-- silinmiyor. `reverses_id` sütunu ve yabancı anahtarı 0001'den beri var;
-- bugüne kadar hiçbir kod yolu yazmadı. Bu migration onu kurallara bağlıyor:
--
--   1. İki yeni sebep kodu (REVERSAL_IN, REVERSAL_OUT); sebep listesi
--      `packages/shared/src/reasons.ts`'ten üretiliyor (INV-9).
--   2. Bir hareket EN FAZLA BİR KEZ geri alınır: kısmi tekil indeks.
--   3. Ters satırın kendi kuralları: CHECK (`reversalCheckConstraint`).
--   4. Ters satırın ÖZGÜN satırla ilişkisi: INSERT tetikleyicisi.
--
-- MEVCUT VERİ: `reverses_id` dolu ve sebebi REVERSAL_* olmayan bir satır
-- varsa 3. adım HATA VERİR ve migration bütünüyle geri alınır; satır sessizce
-- düzeltilmiyor (defter append-only). Uygulamadan önce:
--   SELECT count(*) FROM stock_movements WHERE reverses_id IS NOT NULL;
--
-- GERİ DÖNÜŞ SINIRI: ters hareket yazıldıktan sonra eski web imajına dönülürse
-- eski kod REVERSAL_* sebeplerinin etiketini bilmiyor (hareket listesi hata
-- verir). Stok miktarı etkilenmez: ters satır da sıradan bir defter satırı.
-- ---------------------------------------------------------------------------
ALTER TABLE "stock_movements" DROP CONSTRAINT "movements_reason_ck";--> statement-breakpoint
CREATE UNIQUE INDEX "movements_reverses_uq" ON "stock_movements" USING btree ("tenant_id","reverses_id") WHERE reverses_id IS NOT NULL;--> statement-breakpoint
ALTER TABLE "stock_movements" ADD CONSTRAINT "movements_reversal_ck" CHECK ((reason IN ('REVERSAL_IN', 'REVERSAL_OUT')) = (reverses_id IS NOT NULL) AND (reason <> 'REVERSAL_IN' OR delta > 0) AND (reason <> 'REVERSAL_OUT' OR delta < 0) AND (reverses_id IS NULL OR (note IS NOT NULL AND char_length(btrim(note)) >= 3)) AND (reverses_id IS NULL OR (unit_price IS NULL AND list_price IS NULL AND client_list_price IS NULL AND price_override_reason IS NULL)));--> statement-breakpoint
ALTER TABLE "stock_movements" ADD CONSTRAINT "movements_reason_ck" CHECK (reason IN ('PURCHASE', 'RETURN_IN', 'OPENING', 'OTHER_IN', 'COUNT_ADJUST_UP', 'TRANSFER_IN', 'REVERSAL_IN', 'SALE', 'DAMAGE', 'RETURN_OUT', 'USAGE', 'OTHER_OUT', 'COUNT_ADJUST_DOWN', 'TRANSFER_OUT', 'REVERSAL_OUT'));--> statement-breakpoint

-- ---------------------------------------------------------------------------
-- ÖZGÜN SATIRLA İLİŞKİ. Kural veritabanında, çünkü satırı kimin yazdığından
-- bağımsız korunmalı (uygulama, seed, elle SQL) ve yanlış yazılan bir ters
-- hareket sonradan düzeltilemez. `reverses_id` yabancı anahtarı yalnız "böyle
-- bir satır var" diyor; kiracıyı, ürünü, depoyu ve miktarı görmüyor.
--
--   - özgün satır AYNI kiracıda (FK, RLS'i atlar; başka kiracının hareketine
--     bağlanan satır burada reddediliyor)
--   - aynı ürün ve aynı depo kovası (boş = depoya atanmamış)
--   - miktar özgünün TAM TERSİ (kısmi geri alma yok)
--   - özgün satır kendisi bir ters hareket değil (zincir yok)
--   - özgün satır bir transfer bacağı değil (çift olarak geri alınmalı; ayrı iş)
--
-- SECURITY DEFINER DEĞİL: okuma, yazan rolün yetkisi ve RLS'i ile yapılıyor;
-- kiracı koşulu ayrıca açıkça yazılı, RLS'siz roller (seed, migration) de aynı
-- kurala tabi.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION guard_movement_reversal() RETURNS trigger
  LANGUAGE plpgsql
AS $$
DECLARE
  o record;
BEGIN
  SELECT product_id, depot_id, delta, reason, reverses_id
    INTO o
    FROM stock_movements
   WHERE id = NEW.reverses_id
     AND tenant_id = NEW.tenant_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'ters hareketin ozgun hareketi bu kiracida yok'
      USING ERRCODE = 'check_violation', CONSTRAINT = 'movements_reversal_guard', TABLE = 'stock_movements';
  END IF;
  IF o.reverses_id IS NOT NULL THEN
    RAISE EXCEPTION 'ters hareket geri alinamaz'
      USING ERRCODE = 'check_violation', CONSTRAINT = 'movements_reversal_guard', TABLE = 'stock_movements';
  END IF;
  IF o.reason IN ('TRANSFER_IN', 'TRANSFER_OUT') THEN
    RAISE EXCEPTION 'transfer bacagi tek basina geri alinamaz'
      USING ERRCODE = 'check_violation', CONSTRAINT = 'movements_reversal_guard', TABLE = 'stock_movements';
  END IF;
  IF o.product_id <> NEW.product_id
     OR o.depot_id IS DISTINCT FROM NEW.depot_id
     OR NEW.delta <> -o.delta THEN
    RAISE EXCEPTION 'ters hareket ozgun hareketle ayni urun, ayni depo ve tam ters miktarda olmali'
      USING ERRCODE = 'check_violation', CONSTRAINT = 'movements_reversal_guard', TABLE = 'stock_movements';
  END IF;
  RETURN NEW;
END
$$;
--> statement-breakpoint

CREATE TRIGGER movements_reversal_guard
  BEFORE INSERT ON stock_movements
  FOR EACH ROW
  WHEN (NEW.reverses_id IS NOT NULL)
  EXECUTE FUNCTION guard_movement_reversal();
