-- ---------------------------------------------------------------------------
-- TRANSFERİN VE DEPOYA ATAMANIN GERİ ALINMASI (T271, DAT-33 eki).
-- Yalnız iki fonksiyon ve bir tetikleyici: tablo, sütun, CHECK, indeks ve
-- mevcut satırlar DEĞİŞMİYOR. Yeni sebep kodu ve yeni sütun yok: ters satırlar
-- yine REVERSAL_IN / REVERSAL_OUT, her biri kendi özgün bacağına `reverses_id`
-- ile bağlı. İki ters satır birbirini özgün bacakların `transfer_id`'si
-- üzerinden buluyor.
--
--   1. `guard_movement_reversal` artık transfer bacağını özgün hareket olarak
--      kabul ediyor. Diğer bütün kuralları (aynı kiracı, ürün, depo kovası;
--      tam ters miktar; zincir yok) aynen duruyor.
--   2. Yeni ERTELENMİŞ kısıt tetikleyicisi COMMIT anında çifti sınıyor: bir
--      transfer bacağı geri alındıysa diğer bacağı da geri alınmış olmalı.
--
-- MEVCUT VERİ: bugüne kadar hiçbir ters hareket transfer bacağına bağlanamadı
-- (0021 reddediyordu); bu migration hiçbir satırı okumuyor, yazmıyor.
--
-- GERİ DÖNÜŞ SINIRI: bir transfer geri alındıktan sonra eski web imajına
-- dönülürse eski kod o iki bacakta düğme çizmez ve kapıda reddeder; yazılmış
-- ters satırlar sıradan defter satırı olarak kalır, stok etkilenmez. Eski
-- fonksiyona dönmek için 0021'deki tanım yeniden çalıştırılır ve
-- `movements_transfer_reversal_pair` düşürülür.
-- ---------------------------------------------------------------------------

-- ---------------------------------------------------------------------------
-- ÖZGÜN SATIRLA İLİŞKİ (satır eklenirken). 0021'deki tanımın aynısı; tek fark
-- "transfer bacağı geri alınamaz" reddinin kalkması. O kural kaybolmadı,
-- aşağıdaki ertelenmiş tetikleyiciye taşındı: tek satıra bakan bu fonksiyon
-- "diğer bacak da geri alındı mı" sorusunu cevaplayamaz, çünkü iki ters satır
-- art arda yazılıyor ve ilki yazılırken ikincisi henüz yok.
--
-- SECURITY DEFINER DEĞİL (0021 ile aynı gerekçe).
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

-- ---------------------------------------------------------------------------
-- ÇİFT BÜTÜNLÜĞÜ (COMMIT anında). Transfer iki satırdır: kaynaktan −q, hedefe
-- +q. Yalnız biri geri alınsaydı toplam stok q kadar değişirdi ve append-only
-- defterde bu satır silinemezdi. Kural veritabanında, çünkü satırı kimin
-- yazdığından bağımsız korunmalı (uygulama, seed, elle SQL).
--
-- ERTELENMİŞ, çünkü iki ters satır aynı transaction'da ART ARDA yazılıyor:
-- satır eklenirken sınansaydı ilk satır her zaman "diğer bacak geri alınmamış"
-- ile reddedilirdi. COMMIT'te sınanınca tek bacak yazan transaction COMMIT
-- edemiyor ve yazdığı satır da geri alınıyor.
--
-- Sınananlar:
--   - özgün hareket bu kiracıda görünüyor (görünmüyorsa REDDET: kiracı bağlamı
--     transaction içinde değiştiyse "satır yok" sessizce "sorun yok" olmasın)
--   - özgün transferin TAM İKİ bacağı var: bir TRANSFER_OUT (−), bir
--     TRANSFER_IN (+), aynı ürün, toplamları sıfır
--   - iki bacağın İKİSİ DE geri alınmış. Farklı transferlerin birer bacağını
--     birlikte geri alan transaction burada iki kez reddedilir: her birinin
--     kendi kardeş bacağı geri alınmamıştır.
--
-- Her bacağın ters satırının kendi bacağıyla uyumu (kova, tam ters miktar)
-- yukarıdaki `movements_reversal_guard`'da; "bir bacak bir kez" kuralı
-- `movements_reverses_uq` indeksinde.
--
-- SECURITY DEFINER DEĞİL: okuma, yazan rolün yetkisi ve RLS'i ile; kiracı
-- koşulu ayrıca açıkça yazılı.
-- ---------------------------------------------------------------------------
CREATE FUNCTION guard_transfer_reversal_pair() RETURNS trigger
  LANGUAGE plpgsql
AS $$
DECLARE
  original_transfer uuid;
  legs integer;
  outs integer;
  ins integer;
  product_count integer;
  net numeric;
  unreversed integer;
BEGIN
  SELECT transfer_id
    INTO original_transfer
    FROM stock_movements
   WHERE id = NEW.reverses_id
     AND tenant_id = NEW.tenant_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'ters hareketin ozgun hareketi commit aninda bu kiracida gorunmuyor'
      USING ERRCODE = 'check_violation', CONSTRAINT = 'movements_transfer_reversal_pair', TABLE = 'stock_movements';
  END IF;
  IF original_transfer IS NULL THEN
    RETURN NULL;
  END IF;

  SELECT count(*),
         count(*) FILTER (WHERE l.reason = 'TRANSFER_OUT' AND l.delta < 0),
         count(*) FILTER (WHERE l.reason = 'TRANSFER_IN' AND l.delta > 0),
         count(DISTINCT l.product_id),
         COALESCE(sum(l.delta), 0),
         count(*) FILTER (WHERE NOT EXISTS (
           SELECT 1 FROM stock_movements r
            WHERE r.tenant_id = l.tenant_id AND r.reverses_id = l.id))
    INTO legs, outs, ins, product_count, net, unreversed
    FROM stock_movements l
   WHERE l.tenant_id = NEW.tenant_id
     AND l.transfer_id = original_transfer;

  IF legs <> 2 OR outs <> 1 OR ins <> 1 OR product_count <> 1 OR net <> 0 THEN
    RAISE EXCEPTION 'ozgun transfer iki uyumlu bacaga sahip degil'
      USING ERRCODE = 'check_violation', CONSTRAINT = 'movements_transfer_reversal_pair', TABLE = 'stock_movements';
  END IF;
  IF unreversed <> 0 THEN
    RAISE EXCEPTION 'transfer bacagi tek basina geri alinamaz'
      USING ERRCODE = 'check_violation', CONSTRAINT = 'movements_transfer_reversal_pair', TABLE = 'stock_movements';
  END IF;
  RETURN NULL;
END
$$;
--> statement-breakpoint

CREATE CONSTRAINT TRIGGER movements_transfer_reversal_pair
  AFTER INSERT ON stock_movements
  DEFERRABLE INITIALLY DEFERRED
  FOR EACH ROW
  WHEN (NEW.reverses_id IS NOT NULL)
  EXECUTE FUNCTION guard_transfer_reversal_pair();
