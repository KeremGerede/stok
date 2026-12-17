import { SkCard, SkRegion, SkRows } from '@/components/skeleton'

/**
 * Yükleme durumu — T69 (karar TD3). Stok: filtre şeridi + yoğun tablo. En yavaş ekran, sayım sorgusu yüzünden.
 *
 * Kabuk düzende olduğu için kenar çubuğu ve üst şerit YERİNDE KALIYOR;
 * yalnızca içerik alanı iskelete dönüyor. Kullanıcı nerede olduğunu ve
 * nereye gidebileceğini kaybetmiyor.
 *
 * v2: iskelet gerçek sayfanın şeklinde — koyu bant, içinde arama alanı ve
 * süzgeç hapları aynı yerde. Bant iskelette olmasaydı içerik gelince tablo
 * bandın yüksekliği kadar aşağı zıplar, okunan satır kaybolurdu.
 */
export default function Loading() {
  return (
    <SkRegion label="Stok tablosu yükleniyor">
      <div className="space-y-4">
        <div className="rounded-card bg-band/90 p-5 motion-safe:animate-pulse sm:p-6">
          <span className="block h-3 w-20 rounded bg-white/15" />
          <span className="mt-2.5 block h-7 w-44 rounded bg-white/20" />
          <span className="mt-2 block h-3.5 w-24 rounded bg-white/15" />
          <span className="mt-5 block h-3.5 w-10 rounded bg-white/15" />
          <span className="mt-2 block h-14 w-full rounded-control bg-white/85" />
          <span className="mt-3 flex flex-wrap gap-2">
            {['w-40', 'w-32', 'w-36', 'w-28'].map((w) => (
              <span key={w} className={`block h-12 rounded-full bg-white/10 ${w}`} />
            ))}
          </span>
        </div>
        <SkCard>
          {/* Ürün jetonlu satır: gerçek tabloda da baş harf karesi var. */}
          <SkRows rows={8} thumb />
        </SkCard>
      </div>
    </SkRegion>
  )
}
