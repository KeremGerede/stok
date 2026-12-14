import { actorCan, alertSummary, currentProfile } from '@stok/core'
import { PERMISSIONS, roleLabelFor } from '@stok/shared'
import { appDb } from '@stok/db'
import { redirect } from 'next/navigation'
import { SessionKeepAlive } from '@/components/session-keepalive'
import { Shell } from '@/components/shell'
import { currentActor, sessionNeedsPersist } from '@/server/session'

/**
 * ============================================================================
 * PANEL DÜZENİ — T66 / T69
 *
 * `(panel)` bir ROTA GRUBU: parantezli klasör adı adrese girmiyor, yani
 * `/panel`, `/stok`, `/hareket` adresleri değişmedi. Grup yalnızca ortak bir
 * düzen paylaşmak için var.
 *
 * KABUK NEDEN SAYFADAN BURAYA TAŞINDI: `loading.tsx` yalnızca kendi
 * düzeninin içinde render edilir. Kabuk sayfanın içindeyken "Stok"a
 * basıldığında yükleme durumu kenar çubuğunu da kaplardı — kullanıcı
 * menüsünü kaybeder, ekran tamamen boşalırdı. Şimdi çubuk ve üst şerit
 * yerinde kalıyor, sadece `<main>` içeriği iskelete dönüyor.
 *
 * OTURUM KONTROLÜ BURADA AMA SAYFALARDAKİLER KALDIRILMADI. Düzen, sayfayı
 * korumak için yeterli DEĞİL: Next.js düzenleri sayfadan bağımsız
 * önbelleklenebiliyor ve gelecekte eklenecek bir rota bu klasörün dışında
 * kalabilir. Yetki kontrolü her zaman veriye EN YAKIN yerde: sayfa kendi
 * `currentActor()` çağrısını ve `requirePermission()`'ını yapmaya devam
 * ediyor. Buradaki kontrol bir kolaylık (kabuğa rol lazım), güvenlik sınırı
 * değil. `currentActor()` `cache()` ile sarmalı, yani çift çağrı tek
 * sorguya iniyor (yetkili çalışan bayrağının okunması dahil).
 * ============================================================================
 */
export default async function PanelLayout({ children }: { children: React.ReactNode }) {
  const actor = await currentActor()
  if (!actor) redirect('/giris')

  // Bu istekte oturum yenilendi ama render çerez yazamadıysa, istemci bir kez
  // route handler'a gidip çerezi kalıcılaştırıyor (T87). Aksi hâlde salt
  // gezinen kullanıcıda her sayfa bir yenileme sorgusu tetiklerdi.
  const needsPersist = await sessionNeedsPersist()

  // Zilin sayısı düzende hesaplanıyor: her sayfada gerekiyor ve kabuk
  // sunucu bileşeni. İki ince sayım sorgusu, satır döndürmüyor.
  // Profil (ad + işletme adı) dar ekran menüsünün başlığı için; zille paralel.
  // Okunamazsa sayfa düşmüyor: menü yalnız rolü gösteriyor, çıkış yine orada.
  const [alerts, profile] = await Promise.all([
    alertSummary(actor, { db: appDb() }),
    currentProfile(actor, { db: appDb() }).catch(() => null),
  ])

  return (
    <Shell
      // Yetki listesi sunucuda, `actorCan` ile: yetkili çalışan bayrağı yalnız
      // burada (veritabanından) biliniyor. İstemciye yalnız sonuç gidiyor.
      allowed={PERMISSIONS.filter((p) => actorCan(actor, p))}
      roleText={roleLabelFor(actor.role, actor.authorizedStaff === true)}
      alerts={alerts}
      account={profile ? { name: profile.name, tenantName: profile.tenantName } : null}
    >
      {needsPersist ? <SessionKeepAlive /> : null}
      {children}
    </Shell>
  )
}
