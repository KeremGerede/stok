'use client'

import type { FileInspection, MappingReview } from '@stok/core/product-file'
import { Badge } from '@/components/badge'
import { formatCount } from '@/lib/format'
import type { Assignment, MappingField, ParseKind } from './parse.worker'

/**
 * ============================================================================
 * SÜTUN EŞLEŞTİRME ADIMI (T229)
 *
 * Her aktarımda gösteriliyor: otomatik tanınan sütunlar dolu geliyor, kullanıcı
 * isterse değiştiriyor. Otomatik tanıma sessiz çalışsaydı yanlış tanınan bir
 * sütun ancak önizlemedeki sayılardan, bazen hiç fark edilmezdi.
 *
 * BU BİLEŞEN KURAL KOYMUYOR. Engeller ve gereken onaylar core'dan geliyor
 * (`review`; `column-mapping.ts`), burada yalnız gösteriliyor ve "Devam"
 * kapatılıyor. Ayrıştırıcı aynı kuralı yeniden uyguluyor: bu ekran atlansa da
 * onaysız miktar, toplam tutar ya da belirsiz fiyat başlığı (KK1) eşleştirmesi
 * satır üretmiyor. Ayrıştırıcı da TARAYICIDA çalışıyor: sunucuya doğrudan gönderilen
 * satırda başlık kuralı yok; fiyatın sunucu koruması önizlemedeki seçenek ve onay.
 *
 * FİYAT SÜTUNU EŞLEMEK FİYATI GÜNCELLEMEZ. Güncelleme önizlemedeki seçeneklerle
 * ve ikinci onayla açılıyor (PRC-16); eşleştirme yalnız sütunu "dosyada var" yapıyor.
 * ============================================================================
 */

/** Kullanıcının seçimi: sütun sırası → alan; `null` aktarım dışında. */
export type Picks = Record<number, string | null>

export interface MappingState {
  fileName: string
  fileBytes: number
  inspection: FileInspection<string>
  fields: MappingField[]
  picks: Picks
  consents: string[]
  /** Denetim işçiden geliyor; `picks` aynı nesne değilse sonuç eski seçime ait. */
  review: { picks: Picks; value: MappingReview<string> } | null
}

export function suggestedPicks(inspection: FileInspection<string>): Picks {
  return Object.fromEntries(inspection.columns.map((c) => [c.index, c.suggested]))
}

export function assignmentsOf(state: MappingState): Assignment[] {
  return state.inspection.columns.flatMap((c) => {
    const field = state.picks[c.index]
    return field ? [{ index: c.index, field }] : []
  })
}

/** Geçerli denetim; seçim değiştiyse ve yanıt henüz gelmediyse `null`. */
function currentReview(state: MappingState): MappingReview<string> | null {
  return state.review && state.review.picks === state.picks ? state.review.value : null
}

/** "Devam" açık mı: denetim güncel, engel yok, gereken onayların hepsi işaretli. */
export function mappingReady(state: MappingState): boolean {
  const review = currentReview(state)
  return (
    review !== null && review.issues.length === 0 && review.consents.every((c) => state.consents.includes(c.key))
  )
}

const QTY_CONSENT: Record<ParseKind, string> = {
  PRODUCT: 'Bu sütun teslim alınan miktarı gösterir. Belirtilen miktar mevcut stoğa eklenecektir.',
  INVENTORY:
    'Bu sütun sayım sonrası toplam stok miktarını gösterir. Mevcut stok, belirtilen miktara eşitlenecektir.',
}
// İki türün miktarı ters yönde çalışıyor (ekle / eşitle). Not her zaman görünüyor:
// yalnız miktar seçilince çıksaydı, sütunu yanlış alana veren kullanıcı farkı görmezdi.
const QTY_HELP: Record<ParseKind, { title: string; text: string }> = {
  PRODUCT: {
    title: 'Gelen Miktar (Stoğa eklenir)',
    text: 'Mevcut stoğa eklenir. Örneğin 10 adet stok varsa ve gelen miktar 5 ise yeni stok 15 olur.',
  },
  INVENTORY: {
    title: 'Envanter Miktarı (Yeni stok miktarı)',
    text: 'Seçilen deponun stok miktarını belirler. Örneğin mevcut stok 10, envanter miktarı 5 ise yeni stok 5 olur.',
  },
}
const PRICE_WARNING =
  'Bu sütun BİRİM fiyat olmalıdır, toplam tutar değil. Fiyatlar yalnız önizlemede güncelleme seçilirse değişir.'
const OPENING_BLOCKED =
  'Açılış ve devir stoğu sütunu Gelen Miktar alanına eşleştirilemez. Stoğu dosyadaki sayıya eşitlemek için Envanteri Güncelle işlemini kullanın.'
const TOTAL_BLOCKED = 'Toplam tutar, maliyet ya da stok değeri sütunu birim fiyata eşleştirilemez.'
// KK1: onay kutusu yok. Kutu her aktarımda alışkanlıkla işaretlenip maliyeti alış
// fiyatına yazdırıyordu; çıkış yolu başlığın kendisini düzeltmek.
const AMBIGUOUS_BLOCKED =
  'Ortalama değer ya da maliyet sütunu alış veya satış fiyatına eşleştirilemez. Bu sütun gerçekten alış fiyatıysa Excel’de başlığını "Alış Fiyatı" yapın.'

const SELECT =
  'h-12 w-full rounded-control border border-line-control bg-surface px-3 text-base text-ink disabled:opacity-60'
const CHECK = 'mt-0.5 size-5 shrink-0 accent-[var(--accent)]'

export function ColumnMapping({
  kind,
  state,
  busy,
  progress,
  onPick,
  onConsent,
  onHeaderRow,
  onContinue,
  onReset,
}: {
  kind: ParseKind
  state: MappingState
  /** Başlık satırı okunuyor, dosya ayrıştırılıyor ya da satırlar gönderiliyor. */
  busy: boolean
  /** Gönderim sürüyorsa düğmede gösterilecek metin. */
  progress: string | null
  onPick: (index: number, field: string | null) => void
  onConsent: (key: string, checked: boolean) => void
  onHeaderRow: (headerRowNumber: number) => void
  onContinue: () => void
  onReset: () => void
}) {
  const { inspection, fields, picks, consents } = state
  const review = currentReview(state)
  const label = (field: string) => fields.find((f) => f.field === field)?.label ?? field
  const missing = review?.issues.flatMap((i) => (i.code === 'MISSING_REQUIRED' ? [label(i.field)] : [])) ?? []
  const duplicated = new Set(review?.issues.flatMap((i) => (i.code === 'DUPLICATE_FIELD' ? [i.field] : [])) ?? [])
  const ready = mappingReady(state)
  const mapped = inspection.columns.filter((c) => picks[c.index]).length

  return (
    <section
      aria-labelledby="eslestirme-baslik"
      className="space-y-5 rounded-card border border-line bg-surface p-5 shadow-card"
    >
      <div className="space-y-1">
        <h2 id="eslestirme-baslik" className="text-lg font-semibold">
          Sütunları eşleştir
        </h2>
        <p className="text-sm text-ink-2">
          {state.fileName}: her sütunun hangi alana aktarılacağını kontrol edin. Aktarılmasını istemediğiniz sütunu
          "Aktarım dışında bırak" olarak seçin.
        </p>
      </div>

      <p className="rounded-control border border-line bg-surface-2 p-3 text-sm">
        <span className="font-medium">{QTY_HELP[kind].title}:</span>{' '}
        <span className="text-ink-2">{QTY_HELP[kind].text}</span>
      </p>

      {!inspection.detected ? (
        <p role="status" className="rounded-control border border-warn bg-warn-soft p-3 text-sm text-warn-soft-ink">
          Sütun başlıkları otomatik tanınamadı. Başlık satırını kontrol edin ve sütunları elle eşleştirin.
        </p>
      ) : null}

      <label className="block max-w-xs">
        <span className="text-sm font-medium">Başlık satırı</span>
        <select
          value={inspection.headerRowNumber}
          disabled={busy}
          onChange={(event) => onHeaderRow(Number(event.target.value))}
          className={`mt-1.5 ${SELECT}`}
        >
          {Array.from({ length: inspection.maxHeaderRow }, (_, i) => i + 1).map((n) => (
            <option key={n} value={n}>
              {formatCount(n)}. satır
            </option>
          ))}
        </select>
        <span className="mt-1 block text-sm text-ink-2">
          (Veri dosyasında sütun başlıklarının bulunduğu satır.)
        </span>
      </label>

      {inspection.columns.length === 0 ? (
        <p role="status" className="rounded-control border border-line bg-surface-2 p-3 text-sm text-ink-2">
          Bu satırda sütun başlığı ya da altında veri yok. Başka bir başlık satırı seçin.
        </p>
      ) : (
        <ul className="divide-y divide-line rounded-control border border-line">
          <li
            aria-hidden
            className="hidden gap-3 bg-surface-2 px-4 py-2 text-sm font-medium text-ink-2 md:grid md:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_15rem_9.5rem]"
          >
            <span>Dosyadaki sütun</span>
            <span>Örnek değerler</span>
            <span>Sistem alanı</span>
            <span>Durum</span>
          </li>
          {inspection.columns.map((column) => {
            const pick = picks[column.index] ?? null
            const issue = review?.issues.find(
              (i) =>
                (i.code === 'OPENING_AS_QTY' || i.code === 'TOTAL_AS_PRICE' || i.code === 'AMBIGUOUS_AS_PRICE') &&
                i.index === column.index,
            )
            const consent = review?.consents.find((c) => c.index === column.index)
            const priceWarning = review?.manualPriceColumns.includes(column.index) ?? false
            return (
              <li
                key={column.index}
                data-column={column.header}
                className="grid gap-x-3 gap-y-2 px-4 py-3 md:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_15rem_9.5rem] md:items-start"
              >
                <span className="break-words font-medium">{column.header}</span>
                <span className="break-words text-sm text-ink-2">
                  <span className="md:hidden">Örnek: </span>
                  {column.samples.length > 0 ? column.samples.join(' · ') : '—'}
                </span>
                <select
                  aria-label={`${column.header} sütununun sistem alanı`}
                  value={pick ?? ''}
                  disabled={busy}
                  onChange={(event) => onPick(column.index, event.target.value === '' ? null : event.target.value)}
                  className={SELECT}
                >
                  <option value="">Aktarım dışında bırak</option>
                  {fields.map((f) => (
                    <option key={f.field} value={f.field}>
                      {f.label}
                      {f.required ? ' (zorunlu)' : ''}
                    </option>
                  ))}
                </select>
                <span className="md:pt-2.5">
                  {pick === null ? (
                    <Badge tone="neutral">Aktarılmayacak</Badge>
                  ) : pick === column.suggested ? (
                    <Badge tone="ok">Otomatik</Badge>
                  ) : (
                    <Badge tone="warn">Manuel</Badge>
                  )}
                </span>

                {pick !== null && duplicated.has(pick) ? (
                  <p role="alert" className="text-sm text-kritik md:col-span-4">
                    ⚠ "{label(pick)}" alanına birden fazla sütun eşleştirildi. Yalnız bir sütun seçin.
                  </p>
                ) : null}
                {issue ? (
                  <p role="alert" className="text-sm text-kritik md:col-span-4">
                    ⚠{' '}
                    {issue.code === 'OPENING_AS_QTY'
                      ? OPENING_BLOCKED
                      : issue.code === 'AMBIGUOUS_AS_PRICE'
                        ? AMBIGUOUS_BLOCKED
                        : TOTAL_BLOCKED}
                  </p>
                ) : null}
                {priceWarning ? (
                  <p className="text-sm text-warn-soft-ink md:col-span-4">⚠ {PRICE_WARNING}</p>
                ) : null}
                {consent ? (
                  <label className="flex items-start gap-2 rounded-control border border-warn bg-warn-soft p-3 text-sm font-medium text-warn-soft-ink md:col-span-4">
                    <input
                      type="checkbox"
                      checked={consents.includes(consent.key)}
                      disabled={busy}
                      onChange={(event) => onConsent(consent.key, event.target.checked)}
                      className={CHECK}
                    />
                    <span>{QTY_CONSENT[kind]}</span>
                  </label>
                ) : null}
              </li>
            )
          })}
        </ul>
      )}

      {missing.length > 0 ? (
        <p role="alert" className="rounded-control border border-kritik bg-kritik-bg p-3 text-sm text-kritik">
          ⚠ Zorunlu alan eşleştirilmedi: {missing.join(', ')}.
        </p>
      ) : null}

      <div className="flex flex-wrap items-center gap-3">
        <button
          type="button"
          disabled={busy || !ready}
          onClick={onContinue}
          className="h-14 rounded-control bg-accent px-6 text-base font-medium text-accent-ink hover:brightness-110 disabled:opacity-60"
        >
          {progress ?? 'Devam: önizle'}
        </button>
        <button
          type="button"
          disabled={busy}
          onClick={onReset}
          className="h-14 rounded-control border border-line-control bg-surface px-5 text-base font-medium hover:bg-surface-2 disabled:opacity-60"
        >
          Başka dosya seç
        </button>
        <span className="text-sm text-ink-2">
          {formatCount(mapped)} sütun aktarılacak, {formatCount(inspection.columns.length - mapped)} sütun aktarım
          dışında.
        </span>
      </div>
    </section>
  )
}
