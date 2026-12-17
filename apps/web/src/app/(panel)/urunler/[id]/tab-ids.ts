/** Ürün sayfasının sekmeleri, ekrandaki sırayla (T262). Sunucu ve istemci aynı listeyi kullanıyor. */
export const TAB_IDS = ['bilgi', 'stok', 'depolar', 'gecmis', 'degisiklik', 'fiyat'] as const
export type TabId = (typeof TAB_IDS)[number]

/**
 * `?sekme=` değeri; bilinmeyen ya da boş değer varsayılan sekme.
 *
 * `allowed`: kullanıcıya sunulan sekmeler. Sunulmayan bir sekmenin adresi
 * (çalışanın elle yazdığı `?sekme=fiyat`, T255) varsayılana düşüyor; düşmeseydi
 * istemcide hiçbir sekme seçili olmaz ve sayfa boş görünürdü.
 */
export function toTabId(raw: string | undefined, allowed: readonly TabId[] = TAB_IDS): TabId {
  return allowed.find((t) => t === raw) ?? 'bilgi'
}
