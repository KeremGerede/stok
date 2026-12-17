import { PERMISSIONS, type Role, canWith } from '@stok/shared'
import { describe, expect, it } from 'vitest'
import { HIDDEN_PATHS, HIDDEN_SECTIONS } from '@/lib/release'
import { visibleNav } from './nav-items'

/**
 * Menü yetkiden süzülüyor (C mimarisi, Dilim B). Menü güvenlik sınırı değil
 * (her sayfa kendi kontrolünü yapıyor); bu test, menünün sayfalarla AYNI
 * kararı verdiğini ve yönetici/çalışan menüsünün değişmediğini sabitliyor.
 *
 * Beklenen listeler YETKİNİN verdiği tam menü; ilk yayında gizli bölümler
 * (PRD-33) ondan düşülüyor. Bölüm geri açılınca (`release.ts`) aynı testler
 * tam menüyü bekler, ayrıca güncellemek gerekmez.
 */
const allowed = (role: Role, authorizedStaff: boolean) => PERMISSIONS.filter((p) => canWith(role, authorizedStaff, p))
const hrefs = (role: Role, authorizedStaff = false) => visibleNav(allowed(role, authorizedStaff)).map((i) => i.href)
const released = (all: string[]) => all.filter((href) => !HIDDEN_PATHS.includes(href))

describe('menü görünürlüğü', () => {
  it('yönetici menüsü değişmedi', () => {
    expect(hrefs('ADMIN')).toEqual(
      released([
        '/panel',
        '/hareket',
        '/barkod',
        '/stok',
        '/kategoriler',
        '/hareketler',
        '/tedarikciler',
        '/depolar',
        '/raporlar',
        '/kullanicilar',
        '/ayarlar',
        '/saglik',
      ]),
    )
  })

  it('çalışan menüsü değişmedi: yönetim ekranları yok', () => {
    expect(hrefs('STAFF')).toEqual(['/panel', '/hareket', '/barkod', '/stok', '/kategoriler', '/hareketler', '/ayarlar'])
  })

  it('yetkili çalışan operasyon ekranlarını görüyor; Kullanıcılar ve Sağlık yok (U6)', () => {
    expect(hrefs('STAFF', true)).toEqual(
      released([
        '/panel',
        '/hareket',
        '/barkod',
        '/stok',
        '/kategoriler',
        '/hareketler',
        '/tedarikciler',
        '/depolar',
        '/raporlar',
        '/ayarlar',
      ]),
    )
  })
})

describe('ilk yayında gizli bölümler (PRD-33)', () => {
  it('Raporlar ve Tedarikçiler, yetkisi olan yöneticinin menüsünde de yok', () => {
    expect(HIDDEN_SECTIONS.reports && HIDDEN_SECTIONS.suppliers).toBe(true)
    expect(HIDDEN_PATHS).toEqual(['/raporlar', '/tedarikciler'])
    for (const role of ['ADMIN', 'STAFF'] as const) {
      for (const staff of [false, true]) {
        const menu = hrefs(role, staff)
        expect(menu).not.toContain('/raporlar')
        expect(menu).not.toContain('/tedarikciler')
      }
    }
  })
})
