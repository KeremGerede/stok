import { SkCard, SkCardHead, SkKpis, SkRegion, SkRows } from '@/components/skeleton'

/**
 * Yükleme durumu — T69 (karar TD3), v2 düzeni. Panel: koyu bant (uyarılar),
 * KPI satırı, son hareketler.
 *
 * Bant iskeleti de KOYU: açık bir yer tutucudan koyu banda geçiş, sayfa
 * gelince ekranın üst üçte birinde bir ışık çakması gibi görünüyordu.
 * Şekil ve ton gelecek içerikle aynı olunca geçiş fark edilmiyor.
 */
export default function Loading() {
  return (
    <SkRegion label="Panel yükleniyor">
      <div aria-hidden className="mb-4 h-[168px] animate-pulse rounded-card bg-band/90 motion-reduce:animate-none" />

      <SkKpis />

      <SkCard className="mt-6">
        <SkCardHead w="120px" />
        <SkRows rows={5} />
      </SkCard>
    </SkRegion>
  )
}
