import {
  INVENTORY_COLUMN_LABELS,
  INVENTORY_FIELDS,
  INVENTORY_REQUIRED_FIELDS,
  type InventoryField,
  type ParsedInventoryFile,
  inspectInventoryMatrix,
  parseInventoryMatrix,
  reviewInventoryMapping,
} from '@stok/core/inventory-file'
import {
  COLUMN_LABELS,
  type ColumnAssignment,
  type FileInspection,
  IMPORT_FIELDS,
  type ImportField,
  type MappingReview,
  PRODUCT_REQUIRED_FIELDS,
  type ParsedFile,
  inspectProductMatrix,
  parseProductMatrix,
  readImportMatrix,
  reviewProductMapping,
} from '@stok/core/product-file'
import { AppError, type ErrorDetails } from '@stok/shared'

/**
 * ============================================================================
 * T171 — DOSYAYI TARAYICIDA ÇÖZÜMLEYEN İŞÇİ (Web Worker)
 *
 * Neden ayrı bir işçi: 20.000 satırlık bir Excel dosyasını çözümlemek
 * saniyeler sürüyor. Sayfanın kendi iş parçacığında olsaydı o süre boyunca
 * sayfa donar, tarayıcı "sayfa yanıt vermiyor" derdi (güvence 1).
 *
 * Bellek: dosyanın baytları işçide; görseller ve diğer parçalar hiç
 * açılmıyor, hücre verisi 64 MiB bütçeyle açılıyor (`sheet.ts`). Sayfaya
 * yalnız hücre metinleri dönüyor.
 *
 * İŞÇİ HÜCRE MATRİSİNİ AKLINDA TUTUYOR (T229). Eşleştirme ekranında başlık
 * satırı ve eşleştirme birkaç kez değişebiliyor; her seferinde dosyayı baştan
 * açmak büyük dosyada kullanıcıyı saniyelerce bekletirdi. Sayfa işçiyi aktarım
 * başlayınca ya da başka dosya seçilince kapatıyor; bellek o zaman geri veriliyor.
 *
 * EŞLEŞTİRME DENETİMİ DE BURADA. Kural core'da (`column-mapping.ts`), dosya
 * okuyucusuyla aynı pakette; sayfanın paketine alınsaydı Excel kitaplığı da
 * sayfaya yüklenirdi.
 *
 * Aynı işçi iki dosya türünü okuyor (T219): ürün kataloğu ve envanter
 * dosyası. Tür sayfadan geliyor; ikinci bir işçi dosyası aynı bellek ve
 * hata sözleşmesinin kopyası olurdu.
 *
 * Buradaki kontroller kullanıcıya erken haber vermek için. Güvenlik sınırı
 * değil: sunucu gelen her satırı yeniden sınırlıyor ve doğruluyor.
 * ============================================================================
 */

export type ParseKind = 'PRODUCT' | 'INVENTORY'

/** Ekrandaki eşleştirme: alan adı metin; geçerliliğini core denetliyor. */
export type Assignment = ColumnAssignment<string>

export interface MappingInput {
  headerRowNumber: number
  assignments: Assignment[]
  consents: string[]
}

export type ParseRequest =
  | { type: 'inspect'; kind: ParseKind; file: File }
  | { type: 'header'; headerRowNumber: number }
  | { type: 'review'; assignments: Assignment[] }
  | { type: 'parse'; mapping: MappingInput }

export interface MappingField {
  field: string
  label: string
  required: boolean
}

export type ParseResult =
  | { ok: true; type: 'inspection'; inspection: FileInspection<string>; fields: MappingField[] }
  | { ok: true; type: 'review'; review: MappingReview<string> }
  | { ok: true; type: 'parsed'; kind: 'PRODUCT'; file: ParsedFile }
  | { ok: true; type: 'parsed'; kind: 'INVENTORY'; file: ParsedInventoryFile }
  | { ok: false; code: string; details: ErrorDetails }

let kind: ParseKind = 'PRODUCT'
let matrix: string[][] | null = null
let inspection: FileInspection<string> | null = null

const FIELDS: Record<ParseKind, MappingField[]> = {
  PRODUCT: IMPORT_FIELDS.map((field) => ({
    field,
    label: COLUMN_LABELS[field],
    required: PRODUCT_REQUIRED_FIELDS.includes(field),
  })),
  INVENTORY: INVENTORY_FIELDS.map((field) => ({
    field,
    label: INVENTORY_COLUMN_LABELS[field],
    required: INVENTORY_REQUIRED_FIELDS.includes(field),
  })),
}

function inspect(headerRowNumber?: number): ParseResult {
  if (!matrix) return { ok: false, code: 'IMPORT_UNREADABLE', details: {} }
  inspection =
    kind === 'INVENTORY' ? inspectInventoryMatrix(matrix, headerRowNumber) : inspectProductMatrix(matrix, headerRowNumber)
  return { ok: true, type: 'inspection', inspection, fields: FIELDS[kind] }
}

async function handle(request: ParseRequest): Promise<ParseResult> {
  if (request.type === 'inspect') {
    kind = request.kind
    matrix = null
    inspection = null
    const data = new Uint8Array(await request.file.arrayBuffer())
    matrix = await readImportMatrix(data, request.file.name)
    return inspect()
  }
  if (request.type === 'header') return inspect(request.headerRowNumber)
  if (!matrix || !inspection) return { ok: false, code: 'IMPORT_UNREADABLE', details: {} }

  if (request.type === 'review') {
    const review =
      kind === 'INVENTORY'
        ? reviewInventoryMapping(inspection.columns, request.assignments as ColumnAssignment<InventoryField>[])
        : reviewProductMapping(inspection.columns, request.assignments as ColumnAssignment<ImportField>[])
    return { ok: true, type: 'review', review }
  }
  const { headerRowNumber, assignments, consents } = request.mapping
  return kind === 'INVENTORY'
    ? {
        ok: true,
        type: 'parsed',
        kind,
        file: parseInventoryMatrix(matrix, {
          headerRowNumber,
          assignments: assignments as ColumnAssignment<InventoryField>[],
          consents,
        }),
      }
    : {
        ok: true,
        type: 'parsed',
        kind: 'PRODUCT',
        file: parseProductMatrix(matrix, {
          headerRowNumber,
          assignments: assignments as ColumnAssignment<ImportField>[],
          consents,
        }),
      }
}

// İstekler SIRAYLA işleniyor: dosya okunurken gelen bir denetim isteği yarım
// matris üzerinde çalışmasın. Yanıtlar da istek sırasıyla dönüyor; istemci
// yanıtı sırasına göre eşliyor.
let queue: Promise<void> = Promise.resolve()

self.onmessage = (event: MessageEvent<ParseRequest>) => {
  queue = queue.then(async () => {
    let result: ParseResult
    try {
      result = await handle(event.data)
    } catch (err) {
      // AppError sınıfı iş parçacıkları arasında taşınmıyor; kod ve ayrıntı taşınıyor.
      result =
        err instanceof AppError
          ? { ok: false, code: err.code, details: err.details }
          : { ok: false, code: 'IMPORT_UNREADABLE', details: {} }
    }
    self.postMessage(result)
  })
}
