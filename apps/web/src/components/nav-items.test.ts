import { PERMISSIONS, type Role, canWith } from '@stok/shared'
import { describe, expect, it } from 'vitest'
import { visibleNav } from './nav-items'

/**
 * Menü yetkiden süzülüyor (C mimarisi, Dilim B). Menü güvenlik sınırı değil
 * (her sayfa kendi kontrolünü yapıyor); bu test, menünün sayfalarla AYNI
 * kararı verdiğini ve yönetici/çalışan menüsünün değişmediğini sabitliyor.
 */
const allowed = (role: Role, authorizedStaff: boolean) => PERMISSIONS.filter((p) => canWith(role, authorizedStaff, p))
const hrefs = (role: Role, authorizedStaff = false) => visibleNav(allowed(role, authorizedStaff)).map((i) => i.href)

describe('menü görünürlüğü', () => {
  it('yönetici menüsü değişmedi', () => {
    expect(hrefs('ADMIN')).toEqual([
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
    ])
  })

  it('çalışan menüsü değişmedi: yönetim ekranları yok', () => {
    expect(hrefs('STAFF')).toEqual(['/panel', '/hareket', '/barkod', '/stok', '/kategoriler', '/hareketler', '/ayarlar'])
  })

  it('yetkili çalışan operasyon ekranlarını görüyor; Kullanıcılar ve Sağlık yok (U6)', () => {
    expect(hrefs('STAFF', true)).toEqual([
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
    ])
  })
})
