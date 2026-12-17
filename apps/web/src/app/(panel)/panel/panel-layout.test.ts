import { DEFAULT_DASHBOARD_LAYOUT, type DashboardCardId } from '@stok/shared'
import { describe, expect, it } from 'vitest'
import { KPI_GRID, arrangePanel, defaultOrder } from './panel-layout'

const ADMIN_KPIS: DashboardCardId[] = ['urun', 'stok', 'kritik', 'giris', 'deger']
const STAFF_KPIS: DashboardCardId[] = ['urun', 'stok', 'kritik', 'giris', 'cikis']
const ids = (cards: { id: string; i: number }[]) => cards.map((c) => `${c.id}:${c.i}`)

describe('S8 — panel yerleşimi', () => {
  it('varsayılan düzen bugünkü panel: özet 1–5, sol sütun ve ray 6’dan', () => {
    const a = arrangePanel(DEFAULT_DASHBOARD_LAYOUT, ADMIN_KPIS)
    expect(ids(a.kpis)).toEqual(['urun:1', 'stok:2', 'kritik:3', 'giris:4', 'deger:5'])
    expect(ids(a.left)).toEqual(['hareket-hacmi:6', 'son-hareketler:7'])
    expect(ids(a.rail)).toEqual(['kritik-stok:6', 'stok-yok:7', 'kategori:8'])
    expect(a.wide).toEqual([])
  })

  it('beşli ızgara dizgesi S8b öncesiyle aynı; her kart sayısının sınıfı var', () => {
    expect(KPI_GRID[5]).toBe(
      'mb-4 grid gap-4 sm:grid-cols-2 sm:[&>*:last-child]:col-span-2 lg:grid-cols-6 lg:[&>*]:col-span-2 lg:[&>*:nth-child(n+4)]:col-span-3 2xl:grid-cols-5 2xl:[&>*]:col-span-1 2xl:[&>*:nth-child(n+4)]:col-span-1',
    )
    for (const n of [1, 2, 3, 4]) expect(KPI_GRID[n]).toBeTruthy()
  })

  it('gizli kart sırada boşluk bırakmıyor; geniş kart sütunlardan sonra sayılıyor', () => {
    const a = arrangePanel({ hidden: ['giris', 'kategori'], wide: ['son-hareketler'] }, ADMIN_KPIS)
    expect(ids(a.kpis)).toEqual(['urun:1', 'stok:2', 'kritik:3', 'deger:4'])
    expect(ids(a.left)).toEqual(['hareket-hacmi:5'])
    expect(ids(a.rail)).toEqual(['kritik-stok:5', 'stok-yok:6'])
    expect(ids(a.wide)).toEqual(['son-hareketler:7'])
  })

  it('gösterilemeyen kimlik yerleşmiyor: çalışanda "deger" yok', () => {
    const a = arrangePanel({ hidden: ['cikis'], wide: [] }, STAFF_KPIS)
    expect(a.kpis.map((c) => c.id)).toEqual(['urun', 'stok', 'kritik', 'giris'])
    expect(defaultOrder(STAFF_KPIS).has('deger')).toBe(false)
  })

  it('her şey gizli: boş yerleşim', () => {
    const all: DashboardCardId[] = [...ADMIN_KPIS, 'hareket-hacmi', 'son-hareketler', 'kritik-stok', 'stok-yok', 'kategori']
    const a = arrangePanel({ hidden: all, wide: [] }, ADMIN_KPIS)
    expect([...a.kpis, ...a.left, ...a.rail, ...a.wide]).toEqual([])
  })
})
