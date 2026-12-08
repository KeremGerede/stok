/**
 * Stok hareketi sebep kodları. TEK KAYNAK.
 *
 * PLAN.md D-2.3 / D-2.4:
 *   - Değerler İngilizce. API cevaplarına ve Excel'e gidiyorlar; ileride
 *     Logo/Mikro entegrasyonu bunları tüketecek.
 *   - Türkçe etiketler burada, arayüzde sabit metin yazılmaz.
 *   - DB CHECK constraint bu listeden ÜRETİLİR (bkz. reasonsCheckConstraint).
 *     Üç yerde ayrı ayrı yazılırsa drift kaçınılmaz.
 *
 * `delta`'nın işareti kullanıcıdan DEĞİL, sebebin yönünden türetilir.
 * Kullanıcı her zaman pozitif miktar girer. Bu, "-5 girmek isterken 5 girdi"
 * hatasını yapısal olarak imkansız kılar.
 *
 *   ┌─────────────┐  reason=PURCHASE   ┌──────────────┐
 *   │ qty = 20    │ ─────────────────▶ │ delta = +20  │
 *   │ (her zaman  │                    └──────────────┘
 *   │  pozitif)   │  reason=SALE       ┌──────────────┐
 *   └─────────────┘ ─────────────────▶ │ delta = -20  │
 *                                      └──────────────┘
 */

export type MovementDirection = 'IN' | 'OUT'

/**
 * Bu sebepte "olması gereken fiyat" hangi ürün alanından okunur (T88).
 *
 *   'SALE'     → products.sale_price      — para kasaya giriyor
 *   'PURCHASE' → products.purchase_price  — para kasadan çıkıyor
 *   null       → liste fiyatı YOK
 *
 * `null` olan sebeplerde para el değiştirmiyor (fire, kullanım, sayım
 * düzeltmesi). Onlara liste fiyatı yazmak kasa açığı raporunu çöpe
 * çevirirdi: kırılan bir malın "liste fiyatının altında verildiği" diye
 * bir şey yok, o mal hiç satılmadı.
 */
export type PriceBasis = 'SALE' | 'PURCHASE' | null

export interface MovementReasonMeta {
  /** Stoğu artırır mı azaltır mı. delta'nın işaretini bu belirler. */
  direction: MovementDirection
  /** Arayüzde gösterilen Türkçe etiket. */
  tr: string
  /**
   * Kullanıcı bu sebebi giriş/çıkış ekranından seçebilir mi?
   * Sayım düzeltmeleri false: onları sadece sayım akışı üretir, elle
   * seçilebilseydi denetim izi anlamını kaybederdi.
   */
  userSelectable: boolean
  /** Liste fiyatının kaynağı. Kural sebeple birlikte duruyor ki ikisi
      ayrı düşemesin — `direction` ile aynı gerekçe. */
  priceBasis: PriceBasis
  /**
   * Depo transferinin bir bacağı (T223). Toplam stok değişmiyor; mal yalnız
   * yer değiştiriyor. Günlük giriş/çıkış göstergeleri bu sebepleri sayarsa
   * her atama hem giriş hem çıkış olarak görünür ve işletmenin hareketini
   * olduğundan büyük gösterirdi.
   */
  transfer?: true
  /**
   * Ters hareket (T127): hatalı bir hareketi geri alan satır. Yalnız
   * `reverseMovement` yazıyor, `reverses_id` ile özgün harekete bağlı. Para el
   * değiştirmiyor: fiyat taşısaydı geri alınan satışın kasa açığı ikinci kez
   * sayılırdı.
   */
  reversal?: true
}

export const MOVEMENT_REASONS = {
  // --- GİRİŞ ---
  PURCHASE: { direction: 'IN', tr: 'Satın alma', userSelectable: true, priceBasis: 'PURCHASE' },
  // Müşteri malı geri getirdi: kasadan para ÇIKIYOR ve çıkan tutar malın
  // satıldığı tutar. Bu yüzden dayanak alış değil SATIŞ fiyatı.
  RETURN_IN: { direction: 'IN', tr: 'İade (giriş)', userSelectable: true, priceBasis: 'SALE' },
  OPENING: { direction: 'IN', tr: 'Devir / açılış', userSelectable: true, priceBasis: 'PURCHASE' },
  OTHER_IN: { direction: 'IN', tr: 'Diğer giriş', userSelectable: true, priceBasis: null },
  COUNT_ADJUST_UP: {
    direction: 'IN',
    tr: 'Sayım düzeltmesi (+)',
    userSelectable: false,
    priceBasis: null,
  },
  // Transfer bacakları yalnız `transferStock`'tan, çift olarak ve aynı
  // `transfer_id` ile yazılıyor. Elle seçilebilseydi tek bacaklı "transfer"
  // toplam stoğu sessizce değiştirirdi.
  TRANSFER_IN: {
    direction: 'IN',
    tr: 'Depo transferi (giriş)',
    userSelectable: false,
    priceBasis: null,
    transfer: true,
  },
  // Bir ÇIKIŞIN geri alınması stoğu artırır. Ayrı sebep kodu: özgün sebep ters
  // işaretle yazılsaydı "işaret sebepten türer" kuralı bozulurdu; "İade"
  // kullanılsaydı hata düzeltmesi gerçek iadeyle karışırdı (T127).
  REVERSAL_IN: {
    direction: 'IN',
    tr: 'Geri alma (giriş)',
    userSelectable: false,
    priceBasis: null,
    reversal: true,
  },

  // --- ÇIKIŞ ---
  SALE: { direction: 'OUT', tr: 'Satış', userSelectable: true, priceBasis: 'SALE' },
  // Fire ve kullanımda para el değiştirmiyor (tasarım açık soru 3).
  DAMAGE: { direction: 'OUT', tr: 'Fire / hasar', userSelectable: true, priceBasis: null },
  // Tedarikçiye geri gönderim: alış fiyatı geri geliyor.
  RETURN_OUT: { direction: 'OUT', tr: 'İade (çıkış)', userSelectable: true, priceBasis: 'PURCHASE' },
  USAGE: { direction: 'OUT', tr: 'Kullanım', userSelectable: true, priceBasis: null },
  OTHER_OUT: { direction: 'OUT', tr: 'Diğer çıkış', userSelectable: true, priceBasis: null },
  COUNT_ADJUST_DOWN: {
    direction: 'OUT',
    tr: 'Sayım düzeltmesi (-)',
    userSelectable: false,
    priceBasis: null,
  },
  TRANSFER_OUT: {
    direction: 'OUT',
    tr: 'Depo transferi (çıkış)',
    userSelectable: false,
    priceBasis: null,
    transfer: true,
  },
  REVERSAL_OUT: {
    direction: 'OUT',
    tr: 'Geri alma (çıkış)',
    userSelectable: false,
    priceBasis: null,
    reversal: true,
  },
} as const satisfies Record<string, MovementReasonMeta>

export type MovementReason = keyof typeof MOVEMENT_REASONS

/** Tüm sebep kodları, sabit sırayla. DB constraint ve testler bunu kullanır. */
export const MOVEMENT_REASON_VALUES = Object.keys(MOVEMENT_REASONS) as MovementReason[]

export function reasonDirection(reason: MovementReason): MovementDirection {
  return MOVEMENT_REASONS[reason].direction
}

export function reasonLabel(reason: MovementReason): string {
  return MOVEMENT_REASONS[reason].tr
}

/** Bu sebepte liste fiyatı hangi üründen okunur — yoksa `null` (T88). */
export function reasonPriceBasis(reason: MovementReason): PriceBasis {
  return MOVEMENT_REASONS[reason].priceBasis
}

/** Giriş/çıkış ekranında gösterilecek sebepler. Sayım düzeltmeleri hariç. */
export function selectableReasons(direction: MovementDirection): MovementReason[] {
  return MOVEMENT_REASON_VALUES.filter(
    (r) => MOVEMENT_REASONS[r].direction === direction && MOVEMENT_REASONS[r].userSelectable,
  )
}

/**
 * Kullanıcının girdiği pozitif miktarı, sebebe göre işaretli delta'ya çevirir.
 * Miktar doğrulaması burada YAPILMAZ; bunu zod şeması yapar (schemas.ts).
 */
export function toDelta(qty: number, reason: MovementReason): number {
  return reasonDirection(reason) === 'IN' ? qty : -qty
}

/** Transfer bacakları; günlük giriş/çıkış göstergelerinden dışlanır (T223). */
export const TRANSFER_REASONS: readonly MovementReason[] = MOVEMENT_REASON_VALUES.filter(
  (r) => (MOVEMENT_REASONS[r] as MovementReasonMeta).transfer === true,
)

/** SQL listesi: `('TRANSFER_IN', 'TRANSFER_OUT')`. Sorgular ve CHECK aynı kaynaktan (INV-9). */
export function transferReasonsSqlList(): string {
  return `(${TRANSFER_REASONS.map((r) => `'${r}'`).join(', ')})`
}

/** Transfer satırında `transfer_id` zorunlu, başka satırda yasak (DB CHECK, T223). */
export function transferIdCheckConstraint(): string {
  return `(reason IN ${transferReasonsSqlList()}) = (transfer_id IS NOT NULL)`
}

/** Ters hareket sebepleri (T127). */
export const REVERSAL_REASONS: readonly MovementReason[] = MOVEMENT_REASON_VALUES.filter(
  (r) => (MOVEMENT_REASONS[r] as MovementReasonMeta).reversal === true,
)

/** SQL listesi: `('REVERSAL_IN', 'REVERSAL_OUT')`. Sorgular ve CHECK aynı kaynaktan (INV-9). */
export function reversalReasonsSqlList(): string {
  return `(${REVERSAL_REASONS.map((r) => `'${r}'`).join(', ')})`
}

/** Geri alma nedeninin uzunluk sınırları; şema, form ve DB CHECK aynı sayıları kullanıyor. */
export const REVERSAL_NOTE_MIN = 3
export const REVERSAL_NOTE_MAX = 200

/**
 * Ters hareket satırının DB kuralı (T127): `reverses_id` yalnız REVERSAL_*
 * satırında dolu; yön sebeple uyumlu; neden zorunlu; fiyat alanları boş.
 * Özgün satırla ilişkiyi (aynı ürün, aynı depo, tam ters miktar) CHECK
 * göremez; onu `movements_reversal_guard` tetikleyicisi sınıyor.
 */
export function reversalCheckConstraint(): string {
  return [
    `(reason IN ${reversalReasonsSqlList()}) = (reverses_id IS NOT NULL)`,
    `(reason <> 'REVERSAL_IN' OR delta > 0)`,
    `(reason <> 'REVERSAL_OUT' OR delta < 0)`,
    `(reverses_id IS NULL OR (note IS NOT NULL AND char_length(btrim(note)) >= ${REVERSAL_NOTE_MIN}))`,
    `(reverses_id IS NULL OR (unit_price IS NULL AND list_price IS NULL AND client_list_price IS NULL AND price_override_reason IS NULL))`,
  ].join(' AND ')
}

/**
 * Bu sebepteki hareket geri alınabilir mi (T127, T271). Ters hareketin kendisi
 * geri alınmıyor: zincir denetimi zorlaştırır, kullanıcı hareketi yeniden
 * girer. Transfer bacağı geri alınabilir ama TEK BAŞINA değil: hangi bacaktan
 * başlatılırsa başlatılsın kapı iki bacağı birlikte geri alıyor (T271).
 */
export function isReversibleReason(reason: MovementReason): boolean {
  const meta = MOVEMENT_REASONS[reason] as MovementReasonMeta
  return meta.reversal !== true
}

/** Sayım düzeltmesi mi (T127 onay penceresindeki ek açıklama ve sonraki sayım uyarısı). */
export const COUNT_REASONS: readonly MovementReason[] = ['COUNT_ADJUST_UP', 'COUNT_ADJUST_DOWN']

/**
 * DB CHECK constraint metnini bu listeden üretir.
 * Migration bunu çağırır, T44 testi de aynı fonksiyonu çağırıp
 * veritabanındaki gerçek constraint ile karşılaştırır. Böylece kod ve
 * şema birbirinden ayrı düşemez.
 */
export function reasonsCheckConstraint(column = 'reason'): string {
  const list = MOVEMENT_REASON_VALUES.map((r) => `'${r}'`).join(', ')
  return `${column} IN (${list})`
}
