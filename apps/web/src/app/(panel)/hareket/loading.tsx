import { Sk, SkCard, SkRegion } from '@/components/skeleton'

/**
 * Yükleme durumu — T69 (karar TD3). Giriş/Çıkış: barkod alanı + ürün kartı. Günde yüzlerce kez açılıyor.
 *
 * Kabuk düzende olduğu için kenar çubuğu ve üst şerit YERİNDE KALIYOR;
 * yalnızca içerik alanı iskelete dönüyor. Kullanıcı nerede olduğunu ve
 * nereye gidebileceğini kaybetmiyor.
 *
 * v2: iskelet gerçek sayfanın şeklinde — koyu bant ve içindeki 64 px
 * barkod alanı aynı yerde. Bant iskelette olmasaydı içerik gelince
 * barkod alanı aşağıdan yukarı zıplar, okutmaya hazırlanan göz kaybolurdu.
 */
export default function Loading() {
  return (
    <SkRegion label="Giriş / Çıkış ekranı yükleniyor">
      <div className="mx-auto max-w-3xl space-y-4">
        <div className="rounded-card bg-band/90 p-5 motion-safe:animate-pulse sm:p-6">
          <div className="flex items-start justify-between gap-3">
            <div>
              <span className="block h-3 w-20 rounded bg-white/15" />
              <span className="mt-2.5 block h-7 w-48 rounded bg-white/20" />
            </div>
            <span className="block h-10 w-40 rounded-full bg-white/10" />
          </div>
          <span className="mt-5 block h-3.5 w-32 rounded bg-white/15" />
          <span className="mt-2 block h-16 w-full rounded-control bg-white/85" />
        </div>

        <SkCard className="p-5">
          <div className="flex items-center gap-4">
            <Sk w="52px" h={52} className="shrink-0 rounded-chip" />
            <div className="flex-1">
              <Sk w="55%" h={19} />
              <Sk w="35%" h={12} className="mt-1.5" />
            </div>
          </div>
          <Sk w="180px" h={36} className="mt-4 rounded-full" />
        </SkCard>
      </div>
    </SkRegion>
  )
}
