/** Ürün sayfasının sekmeleri, ekrandaki sırayla (T262). Sunucu ve istemci aynı listeyi kullanıyor. */
export const TAB_IDS = ['bilgi', 'stok', 'depolar', 'gecmis'] as const
export type TabId = (typeof TAB_IDS)[number]

/** `?sekme=` değeri; bilinmeyen ya da boş değer varsayılan sekme. */
export function toTabId(raw: string | undefined): TabId {
  return TAB_IDS.find((t) => t === raw) ?? 'bilgi'
}
