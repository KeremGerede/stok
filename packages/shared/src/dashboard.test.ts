import { describe, expect, it } from 'vitest'
import { DASHBOARD_CARDS, DEFAULT_DASHBOARD_LAYOUT, dashboardLayoutSchema, readDashboardLayout } from './dashboard'

describe('S8 — panel düzeni şeması', () => {
  it('kart kimlikleri tekil; bant listede yok', () => {
    const ids = DASHBOARD_CARDS.map((c) => c.id)
    expect(new Set(ids).size).toBe(ids.length)
    expect(ids.some((id) => id.includes('bant') || id.includes('uyari'))).toBe(false)
  })

  it('varsayılan düzen hiçbir kartı gizlemiyor, genişletmiyor', () => {
    expect(DEFAULT_DASHBOARD_LAYOUT).toEqual({ hidden: [], wide: [] })
  })

  it('kaydetme: geçerli düzen kabul', () => {
    expect(dashboardLayoutSchema.parse({ hidden: ['deger', 'kategori'], wide: ['son-hareketler'] })).toEqual({
      hidden: ['deger', 'kategori'],
      wide: ['son-hareketler'],
    })
  })

  it('kaydetme: bilinmeyen kart, tekrar, geniş özet kartı ve fazla alan reddediliyor', () => {
    for (const bad of [
      { hidden: ['bant'], wide: [] },
      { hidden: ['urun', 'urun'], wide: [] },
      { hidden: [], wide: ['urun'] },
      { hidden: [], wide: [], order: ['urun'] },
      { hidden: [] },
    ]) {
      expect(dashboardLayoutSchema.safeParse(bad).success, JSON.stringify(bad)).toBe(false)
    }
  })

  it('okuma: bilinmeyen kimlik yok sayılıyor, bozuk kayıt varsayılana düşüyor', () => {
    expect(readDashboardLayout({ hidden: ['urun', 'eski-kart', 'urun'], wide: ['urun', 'kategori'] })).toEqual({
      hidden: ['urun'],
      wide: ['kategori'],
    })
    expect(readDashboardLayout(null)).toEqual(DEFAULT_DASHBOARD_LAYOUT)
    expect(readDashboardLayout('bozuk')).toEqual(DEFAULT_DASHBOARD_LAYOUT)
    expect(readDashboardLayout({ hidden: 'urun' })).toEqual(DEFAULT_DASHBOARD_LAYOUT)
  })
})
