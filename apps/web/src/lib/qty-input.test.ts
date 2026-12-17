import { describe, expect, it } from 'vitest'
import { thousandthsOf, toThousandths } from './qty-input'

/**
 * T262 — önizleme yardımcıları. Yalnız gösterim; sunucu miktarı kendisi
 * ayrıştırıyor. Eksi sunucu miktarı (eksiye izin verilmiş eski çıkış) artık
 * önizlemede 0'dan değil kendi değerinden başlıyor.
 */
describe('miktar önizlemesi', () => {
  it('kullanıcı girdisi: ondalık virgül/nokta, eksi ve fazla ondalık reddediliyor', () => {
    expect(toThousandths('7,5')).toBe(7500n)
    expect(toThousandths('7.250')).toBe(7250n)
    expect(toThousandths('-3')).toBeNull()
    expect(toThousandths('1,2345')).toBeNull()
  })

  it('sunucu miktarı işaretini koruyor', () => {
    expect(thousandthsOf(2.5)).toBe(2500n)
    expect(thousandthsOf(0)).toBe(0n)
    expect(thousandthsOf(-3)).toBe(-3000n)
    expect(thousandthsOf(-0.25)).toBe(-250n)
  })
})
