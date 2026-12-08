import { SkCard, SkCardHead, SkRegion, SkRows } from '@/components/skeleton'

/** Yükleme durumu (T69, karar TD3): kabuk yerinde kalıyor, yalnız içerik iskelete dönüyor. */
export default function Loading() {
  return (
    <SkRegion label="Depolar yükleniyor">
      <SkCard>
        <SkCardHead w="130px" />
        <SkRows rows={3} />
      </SkCard>
    </SkRegion>
  )
}
