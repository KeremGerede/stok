'use client'

import type {
  ImportRunPreview,
  ImportRunProgress,
  ImportRunReportRow,
  NewDepotsPlan,
  PreviewOptions,
  PriceUpdateOptions,
} from '@stok/core'
import { errorText } from '@stok/shared'
import { type KeyboardEvent, type ReactNode, useEffect, useRef, useState } from 'react'
import { CountTile } from '@/components/count-tile'
import { HeaderRowNote } from '@/components/header-row-note'
import { formatCount, formatDateTime } from '@/lib/format'
import type { ActionResult } from '@/server/import-action'
import { importChangesAction } from './actions'
import { ColumnMapping, type MappingState, assignmentsOf, mappingReady, suggestedPicks } from './column-mapping'
import type { ParseKind, ParseRequest, ParseResult } from './parse.worker'
import { SavedChanges } from './saved-changes'

/**
 * ============================================================================
 * TOPLU AKTARMA SİHİRBAZI (T23, T171): yükle → önizle → aktar → sonuç
 *
 * Dosya TARAYICIDA bir Web Worker'da çözümleniyor; sayfa donmuyor. Hücreler
 * küçük parçalarla sunucuya gidiyor, önizleme sunucuda hesaplanıyor. Aktarım
 * kısa parçalarla ilerliyor: ilerleme çubuğu gerçek sayılardan, iptal yeni
 * satır başlatmıyor, yapılanlar geri alınmıyor.
 *
 * ONAY DÜĞMESİ HATALI SATIR SAYISINI GÖSTERİYOR. "Aktar" yazan bir düğme,
 * kullanıcıya 60 satırın atlanacağını söylemeden onay aldırırdı; eksik
 * ürünler haftalar sonra fark edilirdi.
 *
 * İKİ DOSYA TÜRÜ, TEK MOTOR (T219). Okuma, parça parça gönderim, onay, parça
 * işleme, takılınca tekrar deneme, iptal ve sonuç ürün aktarımıyla envanter
 * dosyasında aynı (aynı aktarım kaydı, ARC-15). Türe özel olan yalnız dosya
 * okuyucusu, önizleme ve sonuç paneli: `RunWizard` onları dışarıdan alıyor.
 * Envanter için ikinci bir sihirbaz, kesinti ve iptal davranışının bir gün
 * ayrışacak kopyası olurdu.
 * ============================================================================
 */

/**
 * Onayın türe özel argümanı: envanterde "yeni sayım" onayı (`boolean`), ürün
 * aktarımında fiyat seçenekleri ve ikinci onayın önizleme kimliği (T224).
 */
export interface ImportActions<P, A = boolean> {
  start: (meta: unknown) => Promise<ActionResult<{ runId: string }>>
  append: (runId: string, rows: unknown) => Promise<ActionResult<{ received: number; total: number }>>
  /** `options`: fiyat seçim kutuları (T224) ve yeni depo onayı (B4). */
  preview: (runId: string, options?: PreviewOptions) => Promise<ActionResult<P>>
  begin: (runId: string, arg?: A) => Promise<ActionResult<ImportRunProgress>>
  chunk: (runId: string) => Promise<ActionResult<ImportRunProgress>>
  cancel: (runId: string) => Promise<ActionResult<ImportRunProgress>>
  /** Yalnız önizlemedeki kaydı bırakır (T229); çalışan aktarımı reddeder, kesmez. */
  discard: (runId: string) => Promise<ActionResult<ImportRunProgress>>
  report: (runId: string) => Promise<ActionResult<ImportRunReportRow[]>>
}

type Phase<P> =
  | { step: 'select' }
  | { step: 'reading'; fileName: string }
  // Eşleştirme (T229). `work`: başlık satırı okunuyor, dosya ayrıştırılıyor ya da
  // satırlar gönderiliyor; o sürede seçimler kilitli.
  | { step: 'mapping'; work: null | { sent: number; total: number } | 'parsing' }
  | { step: 'preview'; fileName: string; runId: string; preview: P; headerRowNumber: number }
  | { step: 'running'; fileName: string; runId: string; progress: ImportRunProgress; cancelling: boolean; stalled: boolean }
  | { step: 'result'; fileName: string; runId: string; progress: ImportRunProgress; report: ImportRunReportRow[] }

type ParsedOk = Extract<ParseResult, { type: 'parsed' }>

/**
 * Bir ekleme isteğinin en fazla kodlanmış boyutu. Sunucu eyleminin gövde
 * sınırının (4 MiB, T118) yarısının altında: zarf ve Türkçe karakterlerin
 * iki baytlık kodlaması payı kalsın.
 */
const APPEND_BYTES = 1_500_000
const UNREACHABLE = 'Sunucuya ulaşılamadı. Bağlantınızı kontrol edin.'
const UNREADABLE = 'Dosya bu tarayıcıda okunamadı. Sayfayı yenileyip tekrar deneyin.'

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))

/**
 * Yalnız TEKRARI ZARARSIZ istekler için: parça işleme, iptal, rapor. Kesinti
 * ya da "işleniyor" yanıtında birkaç kez, artan beklemeyle deneniyor; ağ
 * kopması bir yanıtı kaybettiyse sonraki çağrı gerçek durumu getiriyor.
 */
async function retrying<T>(call: () => Promise<ActionResult<T>>): Promise<ActionResult<T>> {
  for (let attempt = 0; ; attempt += 1) {
    let result: ActionResult<T>
    try {
      result = await call()
    } catch {
      result = { ok: false, error: UNREACHABLE, retryable: true }
    }
    if (result.ok || !result.retryable || attempt >= 4) return result
    await sleep(1_000 * 2 ** attempt)
  }
}

/** Tek seferlik istekler (başlat, ekle, önizle, onayla): kopma hata olarak gösteriliyor. */
async function once<T>(call: () => Promise<ActionResult<T>>): Promise<ActionResult<T>> {
  try {
    return await call()
  } catch {
    return { ok: false, error: UNREACHABLE, retryable: false }
  }
}

interface Parser {
  /** Yanıt; işçi yüklenemedi ya da çöktüyse `null`. */
  ask: (request: ParseRequest) => Promise<ParseResult | null>
  close: () => void
}

/**
 * Dosya işçisiyle oturum (T229). İşçi dosyayı aklında tutuyor; eşleştirme
 * değiştikçe aynı işçiye soruluyor. İşçi istekleri sırayla yanıtladığı için
 * yanıtlar bekleyenlerle sırasına göre eşleniyor.
 */
function openParser(): Parser {
  const worker = new Worker(new URL('./parse.worker.ts', import.meta.url), { type: 'module' })
  let waiting: ((result: ParseResult | null) => void)[] = []
  worker.onmessage = (event: MessageEvent<ParseResult>) => waiting.shift()?.(event.data)
  // İşçi yüklenemedi ya da çöktü (ör. bellek): dosyanın suçu olmayabilir.
  // Bekleyenlerin hepsi boş dönüyor; yanıtsız kalsalardı ekran kilitli kalırdı.
  const fail = () => {
    const pending = waiting
    waiting = []
    for (const resolve of pending) resolve(null)
  }
  worker.onerror = fail
  return {
    ask: (request) =>
      new Promise((resolve) => {
        waiting.push(resolve)
        worker.postMessage(request)
      }),
    close: () => {
      worker.terminate()
      fail()
    },
  }
}

/**
 * Aktarım kaydını açan özet: dosyanın kendisi değil, tarayıcının okuduğu
 * sütunlar. Okunmayan sütunların yalnız BAŞLIKLARI gidiyor (envanter; ürün
 * aktarımında T247).
 */
function startMeta(parsed: ParsedOk, fileName: string, fileBytes: number) {
  if (parsed.kind === 'INVENTORY') {
    const { rows, columns, unreadColumns } = parsed.file
    return { fileName, fileBytes, totalRows: rows.length, columns, unreadColumns }
  }
  const { rows, columns, ignoredQtyColumns, unreadColumns, duplicateColumns, receiptQtyHeader } = parsed.file
  return {
    fileName,
    fileBytes,
    totalRows: rows.length,
    columns,
    ignoredQtyColumns,
    unreadColumns,
    duplicateColumns,
    // T229: kullanıcının elle Gelen Miktar seçtiği başlık; önizleme ve rapor notu için.
    ...(receiptQtyHeader ? { receiptQtyHeader } : {}),
  }
}

const NO_ROWS: Record<ParseKind, string> = {
  PRODUCT: 'Dosyada başlık satırından sonra ürün satırı bulunamadı.',
  INVENTORY: 'Dosyada başlık satırından sonra envanter satırı bulunamadı.',
}

/** Satırları bayt ve satır sınırına göre ekleme parçalarına böler. */
function appendBatches<R>(rows: R[], maxRows: number): R[][] {
  const encoder = new TextEncoder()
  const batches: R[][] = []
  let batch: R[] = []
  let bytes = 0
  for (const row of rows) {
    const size = encoder.encode(JSON.stringify(row)).byteLength
    if (batch.length > 0 && (bytes + size > APPEND_BYTES || batch.length >= maxRows)) {
      batches.push(batch)
      batch = []
      bytes = 0
    }
    batch.push(row)
    bytes += size
  }
  if (batch.length > 0) batches.push(batch)
  return batches
}

/**
 * Mal Kabul'ün onayı: önizlemenin seçenekleri, bir seçenek açıksa ikinci onayın
 * kimliği ve aynı içerik daha önce uygulandıysa açık tekrar onayı (PRD-26).
 */
export interface ProductBegin extends PriceUpdateOptions {
  priceConfirmation?: string
  confirmRepeat?: boolean
  /** Yeni depo onayı ve onaylı önizlemenin kimliği (B4); `usePriceApproval` ekliyor. */
  createNewDepots?: boolean
  depotConfirmation?: string
}

/** Mal Kabul (ürün aktarımı temelinde; T171, T224, PRD-26). */
export function ImportWizard({
  actions,
  fileBytesLimit,
  appendMaxRows,
  onLock,
}: {
  actions: ImportActions<ImportRunPreview, ProductBegin>
  fileBytesLimit: number
  appendMaxRows: number
  onLock?: () => void
}) {
  return (
    <RunWizard
      kind="PRODUCT"
      actions={actions}
      fileBytesLimit={fileBytesLimit}
      appendMaxRows={appendMaxRows}
      onLock={onLock}
      renderPreview={(slot) => <PreviewPanel {...slot} />}
      renderResult={(result) => <ResultPanel {...result} />}
    />
  )
}

export interface PreviewSlot<P, A = boolean> {
  preview: P
  runId: string
  /** Onay; başlamadıysa `false` (hata üstte gösteriliyor). Argüman türe özel. */
  onBegin: (arg?: A) => Promise<boolean>
  /**
   * Önizlemeyi verilen fiyat seçenekleri ve yeni depo onayıyla yeniden
   * hesaplatır (T224, B4): yeni kimlik, eski onay geçersiz.
   */
  onRepreview: (options: PreviewOptions) => Promise<boolean>
}

export interface ResultSlot {
  progress: ImportRunProgress
  report: ImportRunReportRow[]
  runId: string
}

/** Türden bağımsız aktarım akışı; önizleme ve sonuç paneli türe özel. */
export function RunWizard<P, A = boolean>({
  kind,
  actions,
  fileBytesLimit,
  appendMaxRows,
  renderPreview,
  renderResult,
  onLock,
}: {
  kind: ParseKind
  actions: ImportActions<P, A>
  fileBytesLimit: number
  appendMaxRows: number
  renderPreview: (slot: PreviewSlot<P, A>) => ReactNode
  renderResult: (slot: ResultSlot) => ReactNode
  /**
   * Aktarım kaydı açıldı (PRD-26): ekran işlem türünü kilitliyor. Kayıt türüyle
   * açıldı; tür sonradan değişseydi önizleme ve onay başka bir kaydın eylemleriyle
   * yapılırdı.
   */
  onLock?: () => void
}) {
  const [phase, setPhase] = useState<Phase<P>>({ step: 'select' })
  const [error, setError] = useState<string | null>(null)
  const cancelRequested = useRef(false)
  // Eşleştirme (T229). Aşamadan ayrı tutuluyor: önizlemeden "Eşleştirmeyi
  // değiştir" ile dönüldüğünde seçimler yerinde olmalı.
  const [map, setMap] = useState<MappingState | null>(null)
  const parser = useRef<Parser | null>(null)
  /**
   * Önizlemedeki üç işlem (onay, fiyat seçeneğiyle yeni önizleme, eşleştirmeyi
   * değiştirme) AYNI ANDA yürümüyor. Yürüseydi başlamış bir aktarımın ekranı
   * eşleştirme adımına dönebilir, kullanıcı çalışan aktarımı görmeden yeni bir
   * kayıt açardı. Ref: iki tıklama aynı çizimde gelirse durum henüz güncel değil.
   */
  const lock = useRef(false)
  const [locked, setLocked] = useState(false)

  function closeParser() {
    parser.current?.close()
    parser.current = null
  }
  // Sayfadan çıkılınca işçi ve tuttuğu dosya bellekte kalmasın.
  useEffect(() => () => parser.current?.close(), [])

  async function exclusive(run: () => Promise<boolean>): Promise<boolean> {
    if (lock.current) return false
    lock.current = true
    setLocked(true)
    try {
      return await run()
    } finally {
      lock.current = false
      setLocked(false)
    }
  }

  // Okuma, yükleme ya da aktarım sürerken sekme kapatılırsa tarayıcı soruyor.
  // Aktarım yarıda kalırsa yapılan satırlar korunuyor; uyarı kullanıcının
  // bilmeden durdurmasını önlemek için.
  const busy =
    phase.step === 'reading' || phase.step === 'running' || (phase.step === 'mapping' && phase.work !== null)
  useEffect(() => {
    if (!busy) return
    const warn = (event: BeforeUnloadEvent) => {
      event.preventDefault()
    }
    window.addEventListener('beforeunload', warn)
    return () => window.removeEventListener('beforeunload', warn)
  }, [busy])

  function reset() {
    closeParser()
    setMap(null)
    setError(null)
    setPhase({ step: 'select' })
  }

  /** Dosyayı okur ve eşleştirme adımını açar. Sunucuda henüz kayıt yok. */
  async function readFile(form: FormData) {
    setError(null)
    const upload = form.get('dosya')
    if (!(upload instanceof File) || upload.size === 0) {
      setError('Önce bir dosya seçin.')
      return
    }
    // Okumadan ÖNCE: sınırın çok üstündeki dosya tarayıcı belleğine hiç alınmasın.
    if (upload.size > fileBytesLimit) {
      setError(errorText('IMPORT_FILE_TOO_LARGE', { limitMb: fileBytesLimit / (1024 * 1024) }))
      return
    }

    closeParser()
    const session = openParser()
    parser.current = session
    setPhase({ step: 'reading', fileName: upload.name })
    const seen = await session.ask({ type: 'inspect', kind, file: upload })
    if (!seen?.ok || seen.type !== 'inspection') {
      closeParser()
      setPhase({ step: 'select' })
      setError(seen && !seen.ok ? errorText(seen.code, seen.details) : UNREADABLE)
      return
    }
    const next: MappingState = {
      fileName: upload.name,
      fileBytes: upload.size,
      inspection: seen.inspection,
      fields: seen.fields,
      picks: suggestedPicks(seen.inspection),
      consents: [],
      review: null,
    }
    setMap(next)
    setPhase({ step: 'mapping', work: null })
    await review(next)
  }

  /**
   * Eşleştirmenin engellerini ve gereken onaylarını işçiden alır. Yanıt geldiğinde
   * seçim değişmişse sonuç atılıyor: eski seçimin denetimi yeni seçimi açmasın.
   * Artık istenmeyen onaylar düşüyor: sütun başka alana alınıp geri getirilirse
   * onay yeniden işaretlenmeli.
   */
  async function review(state: MappingState) {
    const session = parser.current
    const result = await session?.ask({ type: 'review', assignments: assignmentsOf(state) })
    // Yanıt beklenirken başka dosya seçildi ya da aktarım başladı: işçi bilerek
    // kapatıldı, bu bir okuma hatası değil.
    if (parser.current !== session) return
    if (!result?.ok || result.type !== 'review') {
      setError(UNREADABLE)
      return
    }
    const value = result.review
    setMap((m) =>
      m && m.picks === state.picks
        ? {
            ...m,
            review: { picks: state.picks, value },
            consents: m.consents.filter((key) => value.consents.some((c) => c.key === key)),
          }
        : m,
    )
  }

  function pick(index: number, field: string | null) {
    if (!map) return
    const next = { ...map, picks: { ...map.picks, [index]: field } }
    setMap(next)
    void review(next)
  }

  function consent(key: string, checked: boolean) {
    setMap((m) =>
      m ? { ...m, consents: checked ? [...m.consents.filter((k) => k !== key), key] : m.consents.filter((k) => k !== key) } : m,
    )
  }

  /**
   * Başlık satırı değişti: başlıklar, örnekler ve otomatik öneriler yeni satırdan
   * üretiliyor. Önceki satırın elle seçimleri ve onayları SİLİNİYOR; sütun
   * sıraları aynı kalsa da başlıkları ve anlamları değişti.
   */
  async function changeHeaderRow(headerRowNumber: number) {
    if (!map) return
    setError(null)
    setPhase({ step: 'mapping', work: 'parsing' })
    const seen = await parser.current?.ask({ type: 'header', headerRowNumber })
    setPhase({ step: 'mapping', work: null })
    if (!seen?.ok || seen.type !== 'inspection') {
      setError(seen && !seen.ok ? errorText(seen.code, seen.details) : UNREADABLE)
      return
    }
    const next: MappingState = {
      ...map,
      inspection: seen.inspection,
      fields: seen.fields,
      picks: suggestedPicks(seen.inspection),
      consents: [],
      review: null,
    }
    setMap(next)
    await review(next)
  }

  /** Eşleştirme onaylandı: dosya bu eşleştirmeyle ayrıştırılıyor, yükleniyor, önizleniyor. */
  async function uploadMapped() {
    if (!map || !mappingReady(map)) return
    setError(null)
    setPhase({ step: 'mapping', work: 'parsing' })
    const parsed = await parser.current?.ask({
      type: 'parse',
      mapping: {
        headerRowNumber: map.inspection.headerRowNumber,
        assignments: assignmentsOf(map),
        consents: map.consents,
      },
    })
    if (!parsed?.ok || parsed.type !== 'parsed') {
      return failUpload(parsed && !parsed.ok ? errorText(parsed.code, parsed.details) : UNREADABLE)
    }
    const rows: unknown[] = parsed.file.rows
    if (rows.length === 0) return failUpload(NO_ROWS[kind])

    const started = await once(() => actions.start(startMeta(parsed, map.fileName, map.fileBytes)))
    if (!started.ok) return failUpload(`${started.error} Tekrar deneyin.`)
    const { runId } = started.value
    onLock?.()

    let sent = 0
    setPhase({ step: 'mapping', work: { sent, total: rows.length } })
    for (const batch of appendBatches(rows, appendMaxRows)) {
      const appended = await once(() => actions.append(runId, batch))
      if (!appended.ok) return failUpload(`${appended.error} Tekrar deneyin.`)
      sent = appended.value.received
      setPhase({ step: 'mapping', work: { sent, total: rows.length } })
    }

    const previewed = await once(() => actions.preview(runId))
    if (!previewed.ok) return failUpload(`${previewed.error} Tekrar deneyin.`)
    setPhase({
      step: 'preview',
      fileName: map.fileName,
      runId,
      preview: previewed.value,
      headerRowNumber: parsed.file.headerRowNumber ?? 1,
    })
  }

  function failUpload(message: string) {
    // Yarım yüklenmiş kayıt 24 saat sonra temizleniyor. Kullanıcı eşleştirme
    // adımında kalıyor: dosyayı yeniden seçmeden tekrar deneyebilir.
    setPhase({ step: 'mapping', work: null })
    setError(message)
  }

  /**
   * Önizlemeden eşleştirmeye dönüş (T229). Yeni eşleştirme YENİ bir kayıtla
   * yükleniyor; eski kayıt önce iptal ediliyor ve iptal DOĞRULANMADAN ekran
   * eşleştirmeye dönmüyor. Sunucu iptal edilmiş kaydı başlatmıyor
   * (`IMPORT_RUN_STATE`): eski önizlemenin kimliği ve onayları onunla birlikte
   * geçersiz. Ekrandaki onay kutuları da siliniyor; yeni eşleştirme yeniden onaylanıyor.
   *
   * Başlamış ya da bitmiş kayıt bu yolla düzenlenemiyor ve ETKİLENMİYOR: genel
   * iptal eylemi değil, yalnız önizlemedeki kaydı kapatan `discard` çağrılıyor.
   * Kayıt başka sekmede başlatıldıysa sunucu reddediyor, o aktarım sürüyor ve
   * ekran olduğu gibi kalıyor.
   */
  function remap(runId: string): Promise<boolean> {
    return exclusive(async () => {
      setError(null)
      const cancelled = await once(() => actions.discard(runId))
      if (!cancelled.ok) {
        setError(`Eşleştirme değiştirilemedi: ${cancelled.error} Önizleme iptal edilmeden yeni aktarım açılmaz.`)
        return false
      }
      if (cancelled.value.status !== 'CANCELLED' || !map || !parser.current) {
        setError('Bu aktarım başlamış ya da tamamlanmış; eşleştirmesi değiştirilemez.')
        return false
      }
      setMap({ ...map, consents: [] })
      setPhase({ step: 'mapping', work: null })
      return true
    })
  }

  function begin(fileName: string, runId: string, arg?: A): Promise<boolean> {
    return exclusive(async () => {
      setError(null)
      // Argüman yalnız önizleme verdiğinde gidiyor (envanterde yeni sayım onayı,
      // ürün aktarımında fiyat seçenekleri ve onay kimliği).
      const begun = await once(() => (arg === undefined ? actions.begin(runId) : actions.begin(runId, arg)))
      if (!begun.ok) {
        setError(begun.error)
        return false
      }
      // Aktarım başladı: eşleştirme artık değişmez, işçi ve tuttuğu dosya bırakılıyor.
      closeParser()
      cancelRequested.current = false
      await drive(fileName, runId, begun.value)
      return true
    })
  }

  /**
   * Fiyat seçeneği değişti (T224): önizleme sunucuda yeniden hesaplanıyor.
   * Hata olursa ekrandaki önizleme olduğu gibi kalıyor; onayı da hâlâ ona ait.
   */
  function repreview(runId: string, options: PreviewOptions): Promise<boolean> {
    return exclusive(async () => {
      setError(null)
      const result = await once(() => actions.preview(runId, options))
      if (!result.ok) {
        setError(result.error)
        return false
      }
      setPhase((p) => (p.step === 'preview' && p.runId === runId ? { ...p, preview: result.value } : p))
      return true
    })
  }

  /** Aktarım kapanana kadar parça iste. */
  async function drive(fileName: string, runId: string, initial: ImportRunProgress) {
    let progress = initial
    setPhase({ step: 'running', fileName, runId, progress, cancelling: false, stalled: false })

    while (progress.status === 'RUNNING' && !cancelRequested.current) {
      const result = await retrying(() => actions.chunk(runId))
      if (!result.ok) {
        // Durum sunucuda; yapılan satırlar kayıtlı. Kullanıcı tekrar deneyebilir ya da iptal edebilir.
        setError(result.error)
        setPhase({ step: 'running', fileName, runId, progress, cancelling: false, stalled: true })
        return
      }
      const before = progress.processed
      progress = result.value
      setPhase((p) => (p.step === 'running' ? { ...p, progress } : p))
      // Hiç satır işlenmediyse başka bir işleyicinin yarım satırı bekleniyor.
      if (progress.status === 'RUNNING' && progress.processed === before) await sleep(2_000)
    }

    if (cancelRequested.current && progress.status === 'RUNNING') {
      progress = await closeByCancel(runId, progress)
    }
    await finish(fileName, runId, progress)
  }

  /**
   * İptal: işleyici satır arasında duruyor. Kirası başka bir istekte (ör. ikinci
   * sekme) olabilir; o zaman sunucu yalnız iptal bayrağını yazıyor ve o işleyici
   * bir sonraki satırdan önce kapatıyor. Kapanana kadar kısa aralıklarla soruluyor.
   */
  async function closeByCancel(runId: string, last: ImportRunProgress): Promise<ImportRunProgress> {
    let progress = last
    for (let attempt = 0; attempt < 15; attempt += 1) {
      const result = await retrying(() => actions.cancel(runId))
      if (!result.ok) {
        setError(result.error)
        return progress
      }
      progress = result.value
      if (progress.status !== 'RUNNING') return progress
      await sleep(2_000)
    }
    return progress
  }

  async function finish(fileName: string, runId: string, progress: ImportRunProgress) {
    const report = await retrying(() => actions.report(runId))
    if (!report.ok) setError(report.error)
    setPhase({ step: 'result', fileName, runId, progress, report: report.ok ? report.value : [] })
  }

  async function requestCancel() {
    if (phase.step !== 'running') return
    cancelRequested.current = true
    setPhase({ ...phase, cancelling: true })
    // Döngü çalışmıyorsa (takıldıysa) iptali burada tamamla; çalışıyorsa
    // döngü mevcut parça dönünce iptali gönderiyor.
    if (phase.stalled) {
      setError(null)
      const progress = await closeByCancel(phase.runId, phase.progress)
      await finish(phase.fileName, phase.runId, progress)
    }
  }

  async function retry() {
    if (phase.step !== 'running') return
    setError(null)
    cancelRequested.current = false
    await drive(phase.fileName, phase.runId, phase.progress)
  }

  return (
    <div className="space-y-6">
      {error ? (
        <p
          role="alert"
          className="flex gap-2 rounded-control border border-kritik bg-kritik-bg p-3 text-sm text-kritik"
        >
          <span aria-hidden>⚠</span>
          <span>{error}</span>
        </p>
      ) : null}

      {phase.step === 'select' || phase.step === 'reading' ? (
        <form action={readFile} className="space-y-4 rounded-card border border-line bg-surface shadow-card p-5">
          <label className="block">
            <span className="text-sm font-medium">Dosya (.xlsx veya .csv)</span>
            <input
              type="file"
              name="dosya"
              accept=".xlsx,.csv,text/csv"
              required
              disabled={phase.step !== 'select'}
              className="mt-1 block w-full rounded-control border border-line-control bg-surface p-3 text-base file:mr-3 file:rounded file:border-0 file:bg-accent file:px-4 file:py-2 file:text-accent-ink"
            />
          </label>
          <button
            type="submit"
            disabled={phase.step !== 'select'}
            className="h-14 rounded-control bg-accent px-6 text-base font-medium text-accent-ink hover:brightness-110 disabled:opacity-60"
          >
            {phase.step === 'reading' ? 'Dosya okunuyor…' : 'Dosyayı oku'}
          </button>
        </form>
      ) : null}

      {phase.step === 'mapping' && map ? (
        <ColumnMapping
          kind={kind}
          state={map}
          busy={phase.work !== null}
          progress={
            phase.work === null
              ? null
              : phase.work === 'parsing'
                ? 'Dosya okunuyor…'
                : `Gönderiliyor… ${formatCount(phase.work.sent)} / ${formatCount(phase.work.total)} satır`
          }
          onPick={pick}
          onConsent={consent}
          onHeaderRow={changeHeaderRow}
          onContinue={uploadMapped}
          onReset={reset}
        />
      ) : null}

      {phase.step === 'preview' ? (
        <>
          <HeaderRowNote headerRowNumber={phase.headerRowNumber} />
          {map ? (
            <div className="flex flex-wrap items-center gap-3 rounded-control border border-line bg-surface-2 p-3">
              <button
                type="button"
                disabled={locked}
                onClick={() => remap(phase.runId)}
                className="h-12 rounded-control border border-line-control bg-surface px-5 text-base font-medium hover:bg-surface-2 disabled:opacity-60"
              >
                Eşleştirmeyi değiştir
              </button>
              <span className="text-sm text-ink-2">
                Bu önizleme iptal edilir; sütunları yeniden eşleştirip yeni bir önizleme oluşturursunuz.
              </span>
            </div>
          ) : null}
          {renderPreview({
            preview: phase.preview,
            runId: phase.runId,
            onBegin: (arg) => begin(phase.fileName, phase.runId, arg),
            onRepreview: (options) => repreview(phase.runId, options),
          })}
        </>
      ) : null}

      {phase.step === 'running' ? (
        <ProgressPanel
          fileName={phase.fileName}
          progress={phase.progress}
          cancelling={phase.cancelling}
          stalled={phase.stalled}
          onCancel={requestCancel}
          onRetry={retry}
        />
      ) : null}

      {phase.step === 'result'
        ? renderResult({ progress: phase.progress, report: phase.report, runId: phase.runId })
        : null}
    </div>
  )
}

const reportHref = (runId: string) => `/api/rapor/aktarim?kayit=${encodeURIComponent(runId)}`

/** Ortak aktarım ekranı, Mal Kabul seçili (PRD-26): "Başka dosya" aynı türle başlıyor. */
export const RECEIPT_PAGE = '/urunler/aktar?tur=mal-kabul'

/**
 * Fiyat seçimi ve onayının ekran durumu (T224, PRC-16; PRD-26'da iki tür ortak).
 *
 * Seçenek değişince önizleme sunucuda yeniden hesaplanıyor; o sırada kutular ve
 * onay kapalı: ekrandaki sayılar eski seçeneklere ait, o arada verilen onay başka
 * bir değişikliği uygulatırdı. Onay HER ZAMAN son onay penceresinden geçiyor
 * (KK3; fiyat seçeneğinde K2), değişecek ürün 0 olsa bile; sunucu da açık fiyat
 * seçeneğinde bu önizlemenin kimliğini istiyor.
 *
 * YENİ DEPO ONAYI (B4, KK2) da bir önizleme seçeneği: kutu değişince önizleme
 * yeniden hesaplanıyor, çünkü onaysız yeni depo satırları atlanıyor ve sayılar,
 * hatta boş Ambar satırlarının deposu değişiyor. Onay ekranda gösterilen
 * önizlemeden okunuyor (`newDepots.confirmed`) ve her başlatmaya o önizlemenin
 * kimliğiyle gidiyor; yeniden önizleme isteği de onu taşıyor, yoksa fiyat kutusu
 * değişince depo onayı sessizce düşerdi.
 */
export function usePriceApproval<A>(
  preview: PricePreview,
  onBegin: (arg?: A) => Promise<boolean>,
  onRepreview: (options: PreviewOptions) => Promise<boolean>,
) {
  const [starting, setStarting] = useState(false)
  const [recomputing, setRecomputing] = useState(false)
  const current: PreviewOptions = { ...preview.priceOptions, createNewDepots: preview.newDepots?.confirmed === true }
  const [requested, setRequested] = useState<PreviewOptions>(current)
  const [confirmOpen, setConfirmOpen] = useState(false)
  const [beginFailed, setBeginFailed] = useState(false)
  const pricesOn = preview.priceOptions.updatePurchasePrices || preview.priceOptions.updateSalePrices

  async function recompute(next: PreviewOptions) {
    setRequested(next)
    setRecomputing(true)
    setBeginFailed(false)
    await onRepreview(next)
    setRecomputing(false)
  }

  function changeOption(key: keyof PriceUpdateOptions, value: boolean) {
    return recompute({ ...current, [key]: value })
  }

  function changeDepots(value: boolean) {
    return recompute({ ...current, createNewDepots: value })
  }

  async function refresh() {
    setRecomputing(true)
    setBeginFailed(false)
    await onRepreview(current)
    setRecomputing(false)
  }

  async function start(arg: A) {
    setStarting(true)
    const depots = current.createNewDepots ? { createNewDepots: true, depotConfirmation: preview.previewToken } : {}
    const begun = await onBegin({ ...arg, ...depots })
    setStarting(false)
    setConfirmOpen(false)
    // Onay reddedildiyse (seçenek değişti, önizleme eski): yeniden önizleme yolu.
    if (!begun) setBeginFailed(true)
  }

  /**
   * Onay düğmesi: her aktarımda son onay penceresi (KK3). Yeniden hesaplama
   * sürerken açılmıyor: pencere ekrandaki önizlemenin sayılarını gösteriyor.
   */
  function approve() {
    if (!starting && !recomputing) setConfirmOpen(true)
  }

  /** Pencereden onay: önizlemenin seçenekleri ve kimliği birlikte gidiyor. */
  function confirmed(arg: A) {
    return start({ ...arg, ...preview.priceOptions, priceConfirmation: preview.previewToken })
  }

  return {
    options: recomputing ? requested : current,
    busy: starting || recomputing,
    pricesOn,
    starting,
    recomputing,
    beginFailed,
    confirmOpen,
    closeConfirm: () => setConfirmOpen(false),
    changeOption,
    changeDepots,
    refresh,
    approve,
    confirmed,
  }
}

/**
 * Mal Kabul'ün son onay maddeleri. Mükerrer stok kodu hata olduğu için bir satır
 * bir ürün: "yeni" ve "mevcut" sayıları burada ürün sayısı. Mevcut ürün sayısı
 * dosyada geçen her mevcut ürünü sayıyor, değişip değişmediğini değil: madde
 * "güncellenecektir" demiyor; neyin değiştiğini stok ve fiyat maddeleri söylüyor.
 */
function receiptSummary(preview: ImportRunPreview): SummaryItem[] {
  const { create, update, error } = preview.counts
  const receiptRows = preview.receipt?.rows ?? 0
  const noDepotRows = preview.receipt?.noDepotRows ?? 0
  const items: SummaryItem[] = []
  if (create > 0) items.push({ text: `${formatCount(create)} yeni ürün oluşturulacaktır.` })
  if (update > 0) items.push({ text: `${formatCount(update)} mevcut ürünün satırı işlenecektir.` })
  if (receiptRows > 0) items.push({ text: `${formatCount(receiptRows)} üründe Gelen Miktar mevcut stoğa eklenecektir.` })
  items.push(...depotSummaryItems(preview), ...priceSummaryItems(preview, create))
  if (noDepotRows > 0) {
    items.push({ text: `${formatCount(noDepotRows)} satırda depo belirlenemediği için stok değişmeyecektir.`, tone: 'kritik' })
  }
  if (error > 0) items.push({ text: `${formatCount(error)} hatalı satır işlenmeyecektir.`, tone: 'kritik' })
  return items
}

function PreviewPanel({ preview, runId, onBegin, onRepreview }: PreviewSlot<ImportRunPreview, ProductBegin>) {
  const price = usePriceApproval<ProductBegin>(preview, onBegin, onRepreview)
  // Aynı Gelen Miktar içeriği daha önce uygulandıysa açık onay (PRD-26); kural
  // sunucuda (`beginImportRun`, `confirmRepeat`), kutu yalnız bayrağı taşıyor.
  const [repeatConfirmed, setRepeatConfirmed] = useState(false)
  const { create, update, error } = preview.counts
  const receiptRows = preview.receipt?.rows ?? 0
  const noDepotRows = preview.receipt?.noDepotRows ?? 0
  const blockedByRepeat = preview.repeatOf !== null && !repeatConfirmed
  const beginArg: ProductBegin = {
    updatePurchasePrices: false,
    updateSalePrices: false,
    ...(preview.repeatOf ? { confirmRepeat: repeatConfirmed } : {}),
  }

  return (
    <section aria-label="Önizleme" className="space-y-4">
      {/* Dört ana kutu her zaman; ikincil kutu yalnız değeri sıfırdan büyükse
          (PRD-26 Dilim 3): sıfır kutular asıl sayıları ekranın dışına itiyordu. */}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <CountTile label="Yeni eklenecek" value={create} tone="giris" />
        <CountTile label="Güncellenecek" value={update} />
        <CountTile label="Stoğa eklenecek" value={receiptRows} tone={receiptRows > 0 ? 'giris' : undefined} />
        <CountTile label="Atlanacak (hatalı)" value={error} tone={error > 0 ? 'kritik' : undefined} />
        {noDepotRows > 0 ? (
          <CountTile label="Depo belirlenemedi (stok değişmez)" value={noDepotRows} tone="kritik" />
        ) : null}
      </div>

      {preview.notices.length > 0 ? (
        <div role="status" className="space-y-1 rounded-control border border-warn bg-warn-soft p-3 text-sm text-warn-soft-ink">
          {preview.notices.map((notice) => (
            <p key={notice}>⚠ {notice}</p>
          ))}
        </div>
      ) : null}

      <NewDepotsPanel
        plan={preview.newDepots}
        checked={price.options.createNewDepots}
        disabled={price.busy}
        recomputing={price.recomputing}
        onChange={price.changeDepots}
      />

      <PriceOptionsPanel
        preview={preview}
        options={price.options}
        disabled={price.busy}
        recomputing={price.recomputing}
        onChange={price.changeOption}
      />

      {/* Mal kabulü (PRD-26): yalnız stoğun yazılacağı depolar. Sayılar kutularda,
          kural ("EKLER") bilgi kutusunda, depo belirlenemeyen satırların nedeni
          aşağıdaki tabloda; paragraf üçünü de tekrarlıyordu (S6). */}
      {receiptRows > 0 && preview.receipt && preview.receipt.depots.length > 0 ? (
        <p className="text-sm">
          Stok eklenecek depo:{' '}
          {preview.receipt.depots.map((d) => (d.isNew ? `${d.name} (yeni depo açılacak)` : d.name)).join(', ')}.
        </p>
      ) : null}
      {preview.warnings.length > 0 ? (
        <NoteTable title="Stoğu değişmeyecek satırlar" rows={preview.warnings} more={noDepotRows - preview.warnings.length} />
      ) : null}

      {/* PRC-15: kaç fiyat HÜCRESİNİN değişeceği (ürün sayısı değil) ve her
          satırda dosyadaki ile kaydedilecek değer. Fark ERP toplamına yansıyabilir. */}
      {preview.roundedPriceCells > 0 ? (
        <>
          <p className="text-sm">
            <span className="font-semibold">{formatCount(preview.roundedPriceCells)}</span> fiyat hücresi kuruşa
            (2 ondalık) yuvarlanacak. Yuvarlama nedeniyle stok değeri ERP’deki tutardan farklı olabilir.
          </p>
          <NoteTable title="Yuvarlanacak fiyatlar" rows={preview.roundings} more={preview.roundedPriceRows - preview.roundings.length} />
        </>
      ) : null}

      {preview.errors.length > 0 ? (
        <div className="rounded-card border border-kritik bg-surface">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-line px-4 py-3">
            <h2 className="font-semibold text-kritik">Hatalı satırlar</h2>
            {/* Düz bağlantı: tarayıcının kendi indirme akışı. 60 satırlık hatayı
                ekrandan okuyup düzeltmek mümkün değil, iki dosya yan yana açılıyor. */}
            <a
              href={reportHref(runId)}
              className="rounded-control border border-line-control px-4 py-2 text-sm hover:bg-surface-2"
            >
              Hata raporunu indir
            </a>
          </div>
          <IssueTable rows={preview.errors} />
          {error > preview.errors.length ? (
            <p className="border-t border-line px-4 py-2 text-sm text-ink-2">
              …ve {formatCount(error - preview.errors.length)} satır daha. Tamamı için raporu indirin.
            </p>
          ) : null}
        </div>
      ) : null}

      {preview.repeatOf ? (
        <ConfirmRequired>
          {/* Eski metin "yarıda kaldıysa yeniden uygulamak güvenlidir" diyordu. Bu
              yalnız AYNI aktarım kaydı sürdürülürse doğru: hareket anahtarı kayda
              bağlı (`receiptKey(runId, rowNumber)`). Aynı dosya yeni aktarım olarak
              yüklenince önceki kayıtta işlenen satırlar tanınmıyor; onaysız yeni
              depo yüzünden kısmen işlenen bir dosyayı yeniden yükleyen kullanıcı o
              cümleye güvenip stoğu ikinci kez eklerdi. */}
          <p className="font-medium">
            ⚠ Bu dosya daha önce işlendi. Yeniden aktarırsanız daha önce eklenen stoklar tekrar eklenebilir.
            Yalnızca işlenmemiş satırları içeren yeni bir dosya yüklemeniz önerilir.
          </p>
          <p>
            Önceki aktarım: {preview.repeatOf.fileName} ({formatDateTime(new Date(preview.repeatOf.startedAt))}).
          </p>
          <label className="flex items-center gap-2 font-medium">
            <input
              type="checkbox"
              checked={repeatConfirmed}
              disabled={price.busy}
              onChange={(event) => setRepeatConfirmed(event.target.checked)}
              className="size-4 shrink-0 accent-[var(--accent)]"
            />
            Bu yeni bir mal kabulüdür; miktarları yeniden eklemek istiyorum
          </label>
        </ConfirmRequired>
      ) : null}

      <div className="flex flex-wrap items-center gap-3">
        <button
          type="button"
          disabled={price.busy || create + update === 0 || blockedByRepeat}
          onClick={price.approve}
          className="h-14 rounded-control bg-accent px-6 text-base font-medium text-accent-ink hover:brightness-110 disabled:opacity-60"
        >
          {price.starting
            ? 'Başlatılıyor…'
            : price.recomputing
              ? 'Önizleme yenileniyor…'
              : `${formatCount(create + update)} satırı aktar`}
        </button>
        {price.beginFailed ? (
          <button
            type="button"
            onClick={price.refresh}
            disabled={price.busy}
            className="h-14 rounded-control border border-line-control bg-surface px-5 text-base font-medium hover:bg-surface-2 disabled:opacity-60"
          >
            Önizlemeyi yenile
          </button>
        ) : null}
        {error > 0 ? (
          <span className="text-sm text-ink-2">
            {formatCount(error)} hatalı satır atlanacak. Önce düzeltmek isterseniz raporu indirin.
          </span>
        ) : null}
        <a href={RECEIPT_PAGE} className="text-sm text-ink-2 underline">
          Başka dosya seç
        </a>
      </div>

      {price.confirmOpen ? (
        <ImportConfirmDialog
          rows={create + update}
          items={receiptSummary(preview)}
          pricesOn={price.pricesOn}
          confirming={price.starting}
          onCancel={price.closeConfirm}
          onConfirm={() => price.confirmed(beginArg)}
        />
      ) : null}
    </section>
  )
}

/**
 * Fiyat bileşenlerinin önizlemeden okuduğu alanlar. İki tür (Mal Kabul ve
 * Envanteri Güncelle, PRD-26) aynı alanları aynı anlamla veriyor; kutular, örnek
 * tablo ve onay penceresi bu yüzden tek kopya. İkinci kopya, iki ekranın aynı
 * onayı farklı sayılarla istemesinin yolu olurdu.
 */
export type PricePreview = Pick<
  ImportRunPreview,
  'priceColumns' | 'priceChanges' | 'priceSamples' | 'priceOptions' | 'previewToken' | 'newDepots'
>

const PRICE_KINDS = [
  { key: 'updatePurchasePrices', column: 'purchase', label: 'Alış fiyatlarını güncelle', noun: 'alış' },
  { key: 'updateSalePrices', column: 'sale', label: 'Satış fiyatlarını güncelle', noun: 'satış' },
] as const

/**
 * FİYAT SEÇİM KUTULARI (T224, PRC-16): iki bağımsız kutu, ikisi de varsayılan
 * kapalı (K1). Sütunu eşlenmemiş fiyatın kutusu hiç gösterilmiyor (T280):
 * güncellenemeyecek bir seçenek kararı olmayan bir soru sorardı.
 * Açık seçenekte değişecek ürün sayısı ve örnek tablo; 0,00'a inenler ayrıca.
 */
export function PriceOptionsPanel({
  preview,
  options,
  disabled,
  recomputing,
  onChange,
}: {
  preview: PricePreview
  options: PriceUpdateOptions
  disabled: boolean
  recomputing: boolean
  onChange: (key: keyof PriceUpdateOptions, value: boolean) => void
}) {
  const { priceColumns, priceChanges, priceSamples } = preview
  if (!priceColumns.purchase && !priceColumns.sale) return null
  const anyOn = preview.priceOptions.updatePurchasePrices || preview.priceOptions.updateSalePrices

  return (
    // `min-w-0` (T294): `fieldset`'in varsayılan `min-inline-size: min-content`'i
    // örnek tablonun genişliğini bölüme taşıyor, tablonun `overflow-x-auto`'su
    // etkisiz kalıyor ve 375 px'te sayfa 394 px'e genişliyordu.
    <fieldset
      aria-busy={recomputing}
      className="min-w-0 space-y-3 rounded-card border border-line bg-surface p-4"
    >
      <legend className="px-1 font-semibold">Mevcut ürünlerin fiyatları</legend>
      <p className="text-sm text-ink-2">
        Seçmezseniz mevcut ürünlerin fiyatı değişmez. Yeni ürünler dosyadaki fiyatla açılır. Boş fiyat hücresi
        mevcut fiyatı değiştirmez; 0 fiyatı sıfıra indirir.
      </p>
      <div className="flex flex-col gap-2 sm:flex-row sm:gap-6">
        {PRICE_KINDS.filter((k) => priceColumns[k.column]).map((k) => (
          <label key={k.key} className="flex min-h-12 items-center gap-3 text-base">
            <input
              type="checkbox"
              checked={options[k.key]}
              disabled={disabled}
              onChange={(e) => onChange(k.key, e.target.checked)}
              className="h-5 w-5 accent-accent"
            />
            <span>{k.label}</span>
          </label>
        ))}
      </div>
      {recomputing ? (
        <p role="status" className="text-sm text-ink-2">
          Önizleme seçilen fiyatlarla yeniden hesaplanıyor…
        </p>
      ) : anyOn ? (
        <div className="space-y-3">
          <ul className="space-y-1 text-sm">
            {PRICE_KINDS.filter((k) => preview.priceOptions[k.key]).map((k) => {
              const s = priceChanges[k.column]
              return (
                <li key={k.key}>
                  <span className="font-semibold">{formatCount(s.changed)}</span> mevcut ürünün {k.noun} fiyatı
                  değişecek
                  {s.zeroed > 0 ? (
                    <span className="font-semibold text-kritik">
                      {' '}
                      ({formatCount(s.zeroed)} tanesi 0,00 olacak)
                    </span>
                  ) : null}
                  .
                </li>
              )
            })}
          </ul>
          {priceSamples.length > 0 ? <PriceSampleTable preview={preview} /> : null}
        </div>
      ) : null}
    </fieldset>
  )
}

/**
 * YENİ DEPO ONAYI (B4, KK2): yalnız dosyada sistemde olmayan depo varsa.
 * Kutu varsayılan kapalı; açılması önizlemeyi yeniden hesaplatıyor. Kural
 * sunucuda: onaysız önizlemede o depoların satırları atlanıyor, onay da yalnız
 * bu önizlemenin kimliğiyle depo açtırıyor. İki tür aynı bileşeni kullanıyor;
 * iki kopya iki ekranın aynı onayı farklı sözlerle istemesinin yolu olurdu.
 */
export function NewDepotsPanel({
  plan,
  checked,
  disabled,
  recomputing,
  onChange,
}: {
  plan: NewDepotsPlan | null
  checked: boolean
  disabled: boolean
  recomputing: boolean
  onChange: (value: boolean) => void
}) {
  if (!plan) return null
  // Onaylı planda açılmayacak depo: o depoya stok yazan satır yok. Söylenmeseydi
  // kullanıcı onayladığı deponun açılacağını sanırdı.
  const notOpened = plan.confirmed ? plan.names.filter((name) => !plan.opens.includes(name)) : []
  return (
    <fieldset aria-busy={recomputing} className="space-y-3 rounded-card border border-warn bg-surface p-4">
      <legend className="px-1 font-semibold">Yeni depolar bulundu</legend>
      <p className="text-sm text-ink-2">
        Yüklediğiniz dosyada sistemde kayıtlı olmayan aşağıdaki depolar bulunmuştur. Yeni depolar oluşturulsun mu?
      </p>
      <ul className="list-disc space-y-1 pl-6 text-sm">
        {plan.names.map((name) => (
          <li key={name}>{name}</li>
        ))}
      </ul>
      <label className="flex min-h-12 items-center gap-3 text-base">
        <input
          type="checkbox"
          checked={checked}
          disabled={disabled}
          onChange={(e) => onChange(e.target.checked)}
          className="h-5 w-5 accent-accent"
        />
        <span>Yeni depoların oluşturulmasını onaylıyorum.</span>
      </label>
      <p className="text-sm text-ink-2">
        Onay verilmezse bu depolara ait satırlar tamamen atlanır. Dosyadaki diğer satırlar işlenir.
      </p>
      {recomputing ? (
        <p role="status" className="text-sm text-ink-2">
          Önizleme yeniden hesaplanıyor…
        </p>
      ) : !plan.confirmed && plan.skippedRows > 0 ? (
        <p className="text-sm font-medium text-kritik">
          {formatCount(plan.skippedRows)} satır işlenmeyecek (hatalı satırlarda listelendi).
        </p>
      ) : notOpened.length > 0 ? (
        <p className="text-sm text-ink-2">
          Stok yazılmayacağı için oluşturulmayacak: {notOpened.join(', ')}.
        </p>
      ) : null}
    </fieldset>
  )
}

/** Değişecek fiyatların ilk ürünleri: eski → yeni. Toplam sayılar ayrı (`priceChanges`). */
function PriceSampleTable({ preview }: { preview: PricePreview }) {
  const more = preview.priceChanges.products - preview.priceSamples.length
  const cell = (row: PricePreview['priceSamples'][number], field: 'PURCHASE' | 'SALE') => {
    const change = row.changes.find((c) => c.field === field)
    if (!change) return <span className="text-ink-3">değişmiyor</span>
    return (
      <span className={change.to === '0,00' ? 'font-semibold text-kritik' : undefined}>
        {change.from ?? '—'} → {change.to}
      </span>
    )
  }
  return (
    <div className="rounded-card border border-line">
      <h3 className="border-b border-line px-4 py-2 font-semibold">Değişecek fiyatlar</h3>
      <div className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead className="text-left text-ink-3">
            <tr>
              <th className="px-4 py-2 font-medium">Satır</th>
              <th className="px-4 py-2 font-medium">Stok Kodu</th>
              <th className="px-4 py-2 font-medium">Ürün</th>
              {preview.priceOptions.updatePurchasePrices ? <th className="px-4 py-2 font-medium">Alış</th> : null}
              {preview.priceOptions.updateSalePrices ? <th className="px-4 py-2 font-medium">Satış</th> : null}
            </tr>
          </thead>
          <tbody>
            {preview.priceSamples.map((row) => (
              <tr key={row.rowNumber} className="border-t border-line align-top">
                <td className="tabular px-4 py-2">{row.rowNumber}</td>
                <td className="tabular px-4 py-2">{row.sku || '—'}</td>
                <td className="px-4 py-2">{row.name || '—'}</td>
                {preview.priceOptions.updatePurchasePrices ? (
                  <td className="tabular px-4 py-2">{cell(row, 'PURCHASE')}</td>
                ) : null}
                {preview.priceOptions.updateSalePrices ? <td className="tabular px-4 py-2">{cell(row, 'SALE')}</td> : null}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {more > 0 ? (
        <p className="border-t border-line px-4 py-2 text-sm text-ink-2">…ve {formatCount(more)} ürün daha.</p>
      ) : null}
    </div>
  )
}

/**
 * ENGELLEYİCİ UYARI (S6): yalnız onay verilmeden aktarımın BAŞLAMADIĞI durum
 * (bugün tekrar dosya; onay düğmesi `blockedByRepeat` ile kapalı). Bilgi notları
 * (`notices`, yuvarlama, depo notları) ve yeni depo onayı engellemiyor, bu
 * görünümü almıyor: her uyarı engelleyici görünseydi asıl engel ayırt edilemezdi.
 * `role="alert"` ve renkler eskisi; yeni olan başlık ve kalın kenar.
 */
export function ConfirmRequired({ children }: { children: ReactNode }) {
  return (
    <div role="alert" className="space-y-2 rounded-control border-2 border-warn bg-warn-soft p-3 text-sm text-warn-soft-ink">
      <p className="text-xs font-semibold tracking-wide uppercase">Onay gerekiyor: onaylamadan aktarım başlamaz</p>
      {children}
    </div>
  )
}

/** Son onay penceresinin bir maddesi. Yalnız gerçekleşecek işlem; sıfır madde yazılmıyor. */
export interface SummaryItem {
  text: string
  tone?: 'kritik'
}

/**
 * Fiyat maddeleri; iki tür aynı anlamla kullanıyor (T280). Mevcut ürünün fiyatı
 * yalnız seçilen sütunda değişiyor, yeni ürün her zaman dosyadaki fiyatla
 * açılıyor: pencere ikisini ayrı söylüyor, yoksa "fiyat güncellenmeyecek"
 * okuyan kullanıcı yeni ürünlerin de fiyatsız açılacağını sanırdı.
 */
export function priceSummaryItems(preview: PricePreview, newProducts: number): SummaryItem[] {
  const { priceColumns, priceChanges, priceOptions } = preview
  const items: SummaryItem[] = []
  const anyColumn = priceColumns.purchase || priceColumns.sale
  const selected = PRICE_KINDS.filter((k) => priceColumns[k.column] && priceOptions[k.key])
  for (const k of selected) {
    const s = priceChanges[k.column]
    if (s.changed > 0) items.push({ text: `${formatCount(s.changed)} mevcut ürünün ${k.noun} fiyatı güncellenecektir.` })
    if (s.zeroed > 0) items.push({ text: `${formatCount(s.zeroed)} ürünün ${k.noun} fiyatı 0,00 olacaktır.`, tone: 'kritik' })
  }
  if (selected.length > 0 && priceChanges.products === 0) {
    items.push({ text: 'Seçilen fiyat sütunlarındaki değerler kayıtlı fiyatlarla aynı; mevcut fiyat değişmeyecektir.' })
  }
  if (anyColumn && selected.length === 0) items.push({ text: 'Mevcut ürünlerin fiyatları değişmeyecektir.' })
  if (anyColumn && newProducts > 0) items.push({ text: 'Yeni ürünler dosyadaki fiyatla oluşturulacaktır.' })
  return items
}

/** Onaylanan yeni depolar (B4); onaysız depo özete girmiyor, satırları hatalılarda. */
export function depotSummaryItems(preview: PricePreview): SummaryItem[] {
  const plan = preview.newDepots
  // Onayın konusu değil, açılacak olanlar: stok yazılmayan depo açılmıyor.
  if (!plan?.confirmed || plan.opens.length === 0) return []
  return [{ text: `${formatCount(plan.opens.length)} yeni depo oluşturulacaktır: ${plan.opens.join(', ')}.` }]
}

/**
 * SON ONAY PENCERESİ (T280, KK3; fiyat için T224, PRC-16, K1: modal). İşlenecek
 * satırı olan HER aktarım bu pencereden geçiyor: önizlemenin altındaki sayılar
 * uzun dosyada ekranın dışında kalıyor, kullanıcı neyi başlattığını tek bakışta
 * görmeden başlatıyordu. Maddeler ekrandaki (güncel) önizlemeden; önizleme
 * yeniden hesaplanırken pencere açılamıyor. Bir fiyat seçeneği açıksa sunucu da
 * bu önizlemenin kimliğini istiyor (K2): pencere atlanırsa aktarım başlamıyor.
 *
 * `<dialog>` değil, elle kurulmuş katman (`command-palette` ile aynı gerekçe:
 * Safari'de `Escape` ve `::backdrop` sürüm sürüm değişiyor). Klavye: açılınca
 * odak "Vazgeç"te (yanlışlıkla Enter fiyatları değiştirmesin), Tab pencere
 * içinde dönüyor, Escape kapatıyor; kapanınca odak tetikleyen düğmeye dönüyor.
 * Mobilde alttan açılan tam genişlik panel, düğmeler alt alta ve en az 48 px.
 */
export function ImportConfirmDialog({
  rows,
  items,
  pricesOn,
  confirming,
  onCancel,
  onConfirm,
}: {
  /** İşlenecek satır (ürün değil): Envanterde bir ürünün her depo satırı ayrı. */
  rows: number
  items: SummaryItem[]
  pricesOn: boolean
  confirming: boolean
  onCancel: () => void
  onConfirm: () => void
}) {
  const panelRef = useRef<HTMLDivElement>(null)
  const cancelRef = useRef<HTMLButtonElement>(null)

  useEffect(() => {
    const opener = document.activeElement as HTMLElement | null
    const overflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    cancelRef.current?.focus()
    return () => {
      document.body.style.overflow = overflow
      opener?.focus()
    }
  }, [])

  function onKeyDown(e: KeyboardEvent<HTMLDivElement>) {
    if (e.key === 'Escape') {
      e.preventDefault()
      if (!confirming) onCancel()
      return
    }
    if (e.key !== 'Tab') return
    const focusable = panelRef.current?.querySelectorAll<HTMLElement>('button:not([disabled])')
    if (!focusable || focusable.length === 0) return
    const first = focusable[0]!
    const last = focusable[focusable.length - 1]!
    if (e.shiftKey && document.activeElement === first) {
      e.preventDefault()
      last.focus()
    } else if (!e.shiftKey && document.activeElement === last) {
      e.preventDefault()
      first.focus()
    }
  }

  return (
    // Arka plana tıklama kapatıyor; klavye kullanıcısı `Escape` ile kapatıyor.
    // biome-ignore lint/a11y/noStaticElementInteractions: arka plan katmanı
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-ink/40 sm:items-center sm:p-4"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget && !confirming) onCancel()
      }}
    >
      <div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="aktarim-onay-baslik"
        aria-describedby="aktarim-onay-govde"
        onKeyDown={onKeyDown}
        className="max-h-[90vh] w-full overflow-y-auto rounded-t-card border border-line bg-surface p-5 shadow-card sm:max-w-lg sm:rounded-card"
      >
        <h2 id="aktarim-onay-baslik" className="mb-3 text-lg font-semibold">
          Aktarımı onayla
        </h2>
        <div id="aktarim-onay-govde" className="space-y-2 text-sm">
          <p className="font-medium">{formatCount(rows)} satır işlenecektir.</p>
          {items.length > 0 ? (
            <ul className="list-inside list-disc space-y-1">
              {items.map((item) => (
                <li key={item.text} className={item.tone === 'kritik' ? 'font-semibold text-kritik' : undefined}>
                  {item.text}
                </li>
              ))}
            </ul>
          ) : null}
          {pricesOn ? <p className="text-ink-2">Eski fiyatlar fiyat geçmişinde kalır. Toplu geri alma yok.</p> : null}
        </div>
        <div className="mt-5 flex flex-col-reverse gap-3 sm:flex-row sm:justify-end">
          <button
            ref={cancelRef}
            type="button"
            onClick={onCancel}
            disabled={confirming}
            className="h-12 w-full rounded-control border border-line-control bg-surface px-5 text-base font-medium hover:bg-surface-2 disabled:opacity-60 sm:w-auto"
          >
            Vazgeç
          </button>
          <button
            type="button"
            onClick={onConfirm}
            disabled={confirming}
            className="h-12 w-full rounded-control bg-accent px-5 text-base font-medium text-accent-ink hover:brightness-110 disabled:opacity-60 sm:w-auto"
          >
            {confirming ? 'Başlatılıyor…' : 'Onayla ve aktar'}
          </button>
        </div>
      </div>
    </div>
  )
}

function ProgressPanel({
  fileName,
  progress,
  cancelling,
  stalled,
  onCancel,
  onRetry,
}: {
  fileName: string
  progress: ImportRunProgress
  cancelling: boolean
  stalled: boolean
  onCancel: () => void
  onRetry: () => void
}) {
  const { processed, toProcess, rows } = progress
  const percent = toProcess === 0 ? 100 : Math.floor((processed / toProcess) * 100)

  return (
    <section aria-label="Aktarım" className="space-y-4 rounded-card border border-line bg-surface shadow-card p-5">
      <p className="text-sm">
        <span className="font-medium">{fileName}</span>: {formatCount(processed)} / {formatCount(toProcess)} satır
        işlendi
      </p>
      <div
        role="progressbar"
        aria-label="Aktarım ilerlemesi"
        aria-valuemin={0}
        aria-valuemax={toProcess}
        aria-valuenow={processed}
        aria-valuetext={`%${percent}`}
        className="h-3 w-full overflow-hidden rounded-full bg-surface-2"
      >
        <div className="h-full bg-accent transition-[width]" style={{ width: `${percent}%` }} />
      </div>
      <div className="grid gap-3 sm:grid-cols-3">
        <CountTile label="Eklendi" value={rows.created} tone="giris" />
        <CountTile label="Güncellendi" value={rows.updated} />
        <CountTile
          label="Aktarılamadı"
          value={rows.failed + rows.conflict + rows.uncertain}
          tone={rows.failed + rows.conflict + rows.uncertain > 0 ? 'kritik' : undefined}
        />
      </div>
      <p className="text-sm text-ink-2">
        {cancelling
          ? 'İptal ediliyor… Aktarım birkaç saniye içinde durur; o ana kadar işlenen satırlar kayıtlı kalır.'
          : 'Bu sekmeyi açık tutun. Kapatırsanız aktarım durur; işlenen satırlar kayıtlı kalır.'}
      </p>
      <div className="flex flex-wrap gap-3">
        {stalled && !cancelling ? (
          <button
            type="button"
            onClick={onRetry}
            className="h-12 rounded-control bg-accent px-5 text-base font-medium text-accent-ink hover:brightness-110"
          >
            Tekrar dene
          </button>
        ) : null}
        <button
          type="button"
          onClick={onCancel}
          disabled={cancelling}
          className="h-12 rounded-control border border-line-control bg-surface px-5 text-base font-medium hover:bg-surface-2 disabled:opacity-60"
        >
          {cancelling ? 'İptal ediliyor…' : 'İptal et'}
        </button>
      </div>
    </section>
  )
}

function ResultPanel({ progress, report, runId }: ResultSlot) {
  const { rows, openings } = progress
  const cancelled = progress.status === 'CANCELLED'
  const notProcessed = rows.pending > 0 ? `; ${formatCount(rows.pending)} satır işlenmedi` : ''

  return (
    <section aria-label="Sonuç" className="space-y-4">
      <p role="status" className="text-base font-medium">
        {progress.stopReason === 'OUTDATED_VERSION'
          ? // Kullanıcı iptal etmedi: sebep söylenmezse kalan satırları kaybolmuş sanardı (T224 D3).
            `Aktarım uygulama güncellendiği için durduruldu. İşlenen satırlar kaydedildi${notProcessed}. Dosyayı yeniden yükleyin; aynı dosya güvenle yeniden aktarılabilir.`
          : cancelled
            ? `Aktarım iptal edildi. İşlenen satırlar kaydedildi${notProcessed}.`
            : 'Aktarım tamamlandı.'}
      </p>
      <div className="grid gap-3 sm:grid-cols-3">
        <CountTile label="Eklendi" value={rows.created} tone="giris" />
        <CountTile label="Güncellendi" value={rows.updated} />
        <CountTile
          label="Aktarılamadı"
          value={rows.failed + rows.conflict}
          tone={rows.failed + rows.conflict > 0 ? 'kritik' : undefined}
        />
        <CountTile label="Atlandı (hatalı)" value={rows.invalid} tone={rows.invalid > 0 ? 'kritik' : undefined} />
        {rows.uncertain > 0 ? <CountTile label="Belirsiz (kontrol edin)" value={rows.uncertain} tone="kritik" /> : null}
        {rows.pending > 0 ? <CountTile label="İşlenmedi" value={rows.pending} /> : null}
      </div>

      <PriceResult progress={progress} />

      {/* Stok adımı: mal kabulü (PRD-26) ya da eski kayıtta açılış stoğu. */}
      {progress.receipt && openings.written + openings.skipped + openings.failed > 0 ? (
        <div className="grid gap-3 sm:grid-cols-3">
          <CountTile label="Stok eklendi" value={openings.written} tone="giris" />
          {/* Depo belirlenemeyen satır (PRD-26 ortak depo kuralı): ürün yazıldı, stok değişmedi. */}
          <CountTile label="Stok eklenmedi (depo yok)" value={openings.skipped} />
          <CountTile
            label="Stok eklenemedi"
            value={openings.failed}
            tone={openings.failed > 0 ? 'kritik' : undefined}
          />
        </div>
      ) : !progress.receipt && openings.written + openings.skipped + openings.failed > 0 ? (
        <div className="grid gap-3 sm:grid-cols-3">
          <CountTile label="Devir yazıldı" value={openings.written} tone="giris" />
          <CountTile label="Devir atlandı" value={openings.skipped} />
          <CountTile
            label="Devir yazılamadı"
            value={openings.failed}
            tone={openings.failed > 0 ? 'kritik' : undefined}
          />
        </div>
      ) : null}

      {report.length > 0 ? (
        <div className="rounded-card border border-kritik bg-surface">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-line px-4 py-3">
            <h2 className="font-semibold">Kontrol edilecek satırlar</h2>
            <a
              href={reportHref(runId)}
              className="rounded-control border border-line-control px-4 py-2 text-sm hover:bg-surface-2"
            >
              Raporu indir
            </a>
          </div>
          <ReportTable rows={report} />
          {report.length >= 50 ? (
            <p className="border-t border-line px-4 py-2 text-sm text-ink-2">
              İlk 50 satır gösteriliyor. Tamamı için raporu indirin.
            </p>
          ) : null}
        </div>
      ) : progress.status === 'DONE' && rows.failed + rows.conflict + rows.uncertain + rows.invalid === 0 ? (
        <NothingToCheck />
      ) : null}

      <SavedChanges runId={runId} load={importChangesAction} />

      <a
        href={RECEIPT_PAGE}
        className="inline-flex h-14 items-center rounded-control border border-line-control bg-surface px-5 text-base font-medium hover:bg-surface-2"
      >
        Yeni dosya yükle
      </a>
    </section>
  )
}

/**
 * Rapor boş ve aktarım bitti: "Kontrol edilecek satırlar" kutusunun yokluğu
 * tek başına bir şey söylemiyordu (S6). `role` YOK: sonuçtaki tek `status`
 * başlık cümlesi, ikincisi ekran okuyucuya iki kez duyuru yaptırırdı.
 */
export function NothingToCheck() {
  return <p className="text-sm text-ink-2">Kontrol gerektiren satır yok.</p>
}

/**
 * GERÇEKLEŞEN fiyat güncellemeleri (K3): fiyat geçmişinden sayılıyor, önizlemedeki
 * tahmin değil. İki tür ortak (PRD-26).
 */
export function PriceResult({ progress }: { progress: ImportRunProgress }) {
  const { priceOptions, priceUpdated } = progress
  if (!priceOptions.updatePurchasePrices && !priceOptions.updateSalePrices) {
    return <p className="text-sm text-ink-2">Fiyat güncellemesi kapalıydı: mevcut ürünlerin fiyatları değişmedi.</p>
  }
  return (
    <div className="grid gap-3 sm:grid-cols-3">
      {priceOptions.updatePurchasePrices ? (
        <CountTile label="Alış fiyatı güncellenen ürün" value={priceUpdated?.purchase ?? 0} />
      ) : null}
      {priceOptions.updateSalePrices ? (
        <CountTile label="Satış fiyatı güncellenen ürün" value={priceUpdated?.sale ?? 0} />
      ) : null}
    </div>
  )
}

interface NoteRow {
  rowNumber: number
  sku: string
  name: string
  message: string
}

/** Hata olmayan satır notları: ürün işlenecek ama devir yazılmayacak (envanterde: depoya atama bekliyor). */
export function NoteTable({ title, rows, more }: { title: string; rows: NoteRow[]; more: number }) {
  return (
    <div className="rounded-card border border-warn bg-surface">
      <h2 className="border-b border-line px-4 py-3 font-semibold">{title}</h2>
      <div className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead className="text-left text-ink-3">
            <tr>
              <th className="px-4 py-2 font-medium">Satır</th>
              <th className="px-4 py-2 font-medium">Stok Kodu</th>
              <th className="px-4 py-2 font-medium">Ürün</th>
              <th className="px-4 py-2 font-medium">Not</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <tr key={`${row.rowNumber}-${row.message}`} className="border-t border-line align-top">
                <td className="tabular px-4 py-2">{row.rowNumber}</td>
                <td className="tabular px-4 py-2">{row.sku || '—'}</td>
                <td className="px-4 py-2">{row.name || '—'}</td>
                <td className="px-4 py-2 text-ink-2">{row.message}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {more > 0 ? (
        <p className="border-t border-line px-4 py-2 text-sm text-ink-2">…ve {formatCount(more)} satır daha.</p>
      ) : null}
    </div>
  )
}

export function IssueTable({ rows }: { rows: ImportRunPreview['errors'] }) {
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-sm">
        <thead className="text-left text-ink-3">
          <tr>
            <th className="px-4 py-2 font-medium">Satır</th>
            <th className="px-4 py-2 font-medium">Stok Kodu</th>
            <th className="px-4 py-2 font-medium">Ürün</th>
            <th className="px-4 py-2 font-medium">Sorun</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr key={row.rowNumber} className="border-t border-line align-top">
              <td className="tabular px-4 py-2">{row.rowNumber}</td>
              <td className="tabular px-4 py-2">{row.sku || '—'}</td>
              <td className="px-4 py-2">{row.name || '—'}</td>
              <td className="px-4 py-2 text-ink-2">
                {row.issues.map((issue, i) => (
                  // satırın sorun listesi; önizleme boyunca sabit ve
                  // sıralanmıyor. Sorunların kararlı bir kimliği yok.
                  // biome-ignore lint/suspicious/noArrayIndexKey: tek bir
                  <div key={i}>
                    {issue.column ? <span className="font-medium">{issue.column}: </span> : null}
                    {issue.message}
                  </div>
                ))}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

/** Sonuç ekranı: raporun ilk satırları; durum sütunu satırın neden burada olduğunu söylüyor. */
export function ReportTable({ rows }: { rows: ImportRunReportRow[] }) {
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-sm">
        <thead className="text-left text-ink-3">
          <tr>
            <th className="px-4 py-2 font-medium">Satır</th>
            <th className="px-4 py-2 font-medium">Stok Kodu</th>
            <th className="px-4 py-2 font-medium">Ürün</th>
            <th className="px-4 py-2 font-medium">Durum</th>
            <th className="px-4 py-2 font-medium">Açıklama</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((row, i) => (
            // Aynı satırın birden çok sorunu olabiliyor; sıra raporda sabit.
            // biome-ignore lint/suspicious/noArrayIndexKey: satır numarası tek başına benzersiz değil
            <tr key={`${row.rowNumber}-${i}`} className="border-t border-line align-top">
              <td className="tabular px-4 py-2">{row.rowNumber}</td>
              <td className="tabular px-4 py-2">{row.sku || '—'}</td>
              <td className="px-4 py-2">{row.name || '—'}</td>
              <td className="px-4 py-2">{row.status}</td>
              <td className="px-4 py-2 text-ink-2">
                {row.column ? <span className="font-medium">{row.column}: </span> : null}
                {row.message}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}
