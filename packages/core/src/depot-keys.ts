import { type Tx, depots } from '@stok/db'
import { eq, sql } from 'drizzle-orm'

/**
 * ============================================================================
 * DOSYA AKTARIMINDA SATIRIN DEPOSU (PRD-26, ortak kural; 2026-11-28 kararı)
 *
 * Mal Kabul ve Envanteri Güncelle aynı kuralı kullanıyor; genel hedef depo
 * seçimi yok:
 *
 *   Ambar hücresi dolu        satır o depoya; depo yoksa onayda açılıyor (Y1)
 *   Ambar boş, sonuçta depo yok      toplam (atanmamış) stok (DAT-23, Y2)
 *   Ambar boş, sonuçta TEK depo      o depo (DAT-23, Y2)
 *   Ambar boş, sonuçta ÇOK depo      stok DEĞİŞMİYOR, önizleme bildiriyor
 *
 * "Sonuçta" = işletmenin bugünkü depoları + bu dosyanın onayda açacakları.
 * Yalnız bugünküne bakılsaydı deposuz sayılan satır, yazım anında dosyanın
 * açtığı depolar yüzünden işletmeyi depolu bulurdu: mal kabulü o depoya düşer,
 * sayım reddedilirdi.
 * ============================================================================
 */

/** Depo adı üst sınırı; veritabanında `depots_name_ck` aynısını zorluyor. */
export const DEPOT_NAME_MAX = 100

function hasControlChar(text: string): boolean {
  for (const ch of text) {
    const code = ch.charCodeAt(0)
    if (code < 32 || (code >= 127 && code <= 159)) return true
  }
  return false
}

/** Hücredeki depo adı: kırpılmış, iç boşlukları teklenmiş. Boşsa ''. */
export function depotNameOf(cell: string | undefined): string {
  return (cell ?? '').trim().replace(/\s+/g, ' ')
}

/** Depo adının satır hatası; geçerliyse `undefined`. */
export function depotNameIssue(name: string): string | undefined {
  if (name.length > DEPOT_NAME_MAX) return `Depo adı en fazla ${DEPOT_NAME_MAX} karakter olabilir`
  if (hasControlChar(name)) return 'Depo adında görünmeyen (kontrol) karakter var'
  return undefined
}

export interface DepotKeys {
  /** Dosyadaki depo adı → depo anahtarı (veritabanı ifadesiyle). */
  keyOf: Map<string, string>
  /** Kiracının mevcut depoları, anahtarla. */
  byKey: Map<string, { id: string; name: string }>
}

/**
 * Depo anahtarı VERİTABANINDA hesaplanıyor: `depots.name_key`'in aynı ifadesi.
 * JS'te ikinci bir kopyası bir gün ayrışır ve "Merkez Depo" ikinci bir depo açardı.
 */
export async function depotKeys(tx: Tx, tenantId: string, names: readonly string[]): Promise<DepotKeys> {
  const keyed =
    names.length === 0
      ? []
      : [
          // `\\s`: şablon dizgesinde tek ters bölü düşer ve SQL'e 's+' gider;
          // "Deposu" "depo u" olur, anahtar `name_key` ile eşleşmezdi.
          ...(await tx.execute<{ name: string; key: string }>(sql`
            SELECT n.name, tr_norm(regexp_replace(btrim(n.name), '\\s+', ' ', 'g')) AS key
              FROM jsonb_array_elements_text(${JSON.stringify(names)}::jsonb) AS n(name)
          `)),
        ]
  const existing = await tx
    .select({ id: depots.id, name: depots.name, key: depots.nameKey })
    .from(depots)
    .where(eq(depots.tenantId, tenantId))
  return {
    keyOf: new Map(keyed.map((d) => [d.name, d.key])),
    byKey: new Map(existing.map((d) => [d.key as string, { id: d.id, name: d.name }])),
  }
}

/** Ambar hücresi boş satırın deposu; `newKeys` dosyanın onayda açacağı depolar. */
export type ImplicitRowDepot =
  | { kind: 'none' }
  | { kind: 'single'; key: string; name: string; id?: string }
  | { kind: 'multi' }

export function implicitRowDepot(found: DepotKeys, newDepots: ReadonlyMap<string, string>): ImplicitRowDepot {
  const total = found.byKey.size + [...newDepots.keys()].filter((k) => !found.byKey.has(k)).length
  if (total === 0) return { kind: 'none' }
  if (total > 1) return { kind: 'multi' }
  const [key, existing] = [...found.byKey][0] ?? []
  if (key && existing) return { kind: 'single', key, name: existing.name, id: existing.id }
  const [newKey, newName] = [...newDepots][0]!
  return { kind: 'single', key: newKey, name: newName }
}

export const NO_DEPOT_MESSAGE =
  'Depo belirlenemedi: işletmede birden fazla depo var ve Ambar hücresi boş. Bu satırın stoğu değişmez; ürün bilgisi ve fiyatı yine güncellenir.'
