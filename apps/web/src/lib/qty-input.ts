import { type Unit, formatQty } from '@stok/shared'

/**
 * Miktar girişinin ÖNİZLEME hesabı (T232'den taşındı; T262 stok işlemi, atama
 * ve transfer formları da kullanıyor). Gösterim binde birlik tamsayıyla:
 * kayan nokta çıkarması "0,30000000000000004" gösterebilirdi (INV-8). Sunucu
 * miktarı kendisi ayrıştırıyor; buradaki değer yalnız ekranda.
 */

/** "7", "7,5", "7.250" → binde bir tamsayı; geçersiz ya da eksiyse null. */
export function toThousandths(raw: string): bigint | null {
  const match = /^(\d{1,7})(?:[.,](\d{1,3}))?$/.exec(raw.trim())
  if (!match) return null
  return BigInt(match[1]!) * 1000n + BigInt((match[2] ?? '').padEnd(3, '0'))
}

/**
 * Sunucudan gelen miktar (eksi olabilir: eksiye izin verilmiş eski çıkış).
 * İşaret ayrı ele alınıyor; yoksa "-3" ayrıştırılamaz ve önizleme 0'dan
 * başlardı.
 */
export function thousandthsOf(qty: number): bigint {
  if (qty < 0) return -(toThousandths(String(-qty)) ?? 0n)
  return toThousandths(String(qty)) ?? 0n
}

export function formatThousandths(scaled: bigint, unit: Unit): string {
  return formatQty(Number(scaled) / 1000, unit)
}
