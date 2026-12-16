import { AppError } from '@stok/shared'
import { describe, expect, it } from 'vitest'
import { columnLetter } from './column-mapping'
import {
  type InventoryField,
  inspectInventoryMatrix,
  parseInventoryFile,
  parseInventoryMatrix,
  reviewInventoryMapping,
} from './inventory-file'
import {
  type ColumnAssignment,
  type FileInspection,
  type ImportField,
  inspectProductMatrix,
  parseProductFile,
  parseProductMatrix,
  readImportMatrix,
  reviewProductMapping,
} from './product-file'

/**
 * Elle sütun eşleştirme (T229). Veritabanı gerekmiyor: hepsi saf okuyucu.
 * Asıl kanıt iki yönlü: otomatik tanıma eskisiyle AYNI sonucu veriyor ve
 * tehlikeli eşleştirme (miktar, toplam tutar) onaysız satır üretmiyor.
 */

const csv = (lines: string[]) => Buffer.from(lines.join('\n'), 'utf8')
const matrixOf = (lines: string[]) => readImportMatrix(csv(lines), 'dosya.csv')

function codeOf(run: () => unknown): string {
  try {
    run()
  } catch (err) {
    if (err instanceof AppError) return `${err.code}:${String(err.details.reason ?? '')}`
    throw err
  }
  return 'OK'
}

/** Ekranın ilk hâli: otomatik öneriler, kullanıcı hiçbir şeyi değiştirmedi. */
function suggested<F extends string>(seen: FileInspection<F>): ColumnAssignment<F>[] {
  return seen.columns.flatMap((c) => (c.suggested ? [{ index: c.index, field: c.suggested }] : []))
}

/** Kullanıcının seçimi: başlık adı → alan (`null`: aktarım dışında bırak). */
function choose<F extends string>(seen: FileInspection<F>, picks: Record<string, F | null>): ColumnAssignment<F>[] {
  return seen.columns.flatMap((c) => {
    const field = c.header in picks ? picks[c.header] : c.suggested
    return field ? [{ index: c.index, field }] : []
  })
}

describe('otomatik tanıma korunuyor', () => {
  const files: Record<string, string[]> = {
    'düz dosya': ['Stok Kodu;Ürün Adı;Birim;Alış Fiyatı;Gelen Miktar', 'A-1;Kalem;adet;12,50;4'],
    'başlık 4. satırda': ['STOK RAPORU;;', 'Tarih;01.12.2026;', ';;', 'Stok Kodu;Ürün Adı;Barkod', 'A-1;Kalem;869'],
    'okunmayan, tekrar eden ve miktar sanılan sütunlar': [
      'Stok Kodu;Ürün Adı;Barkod;Barkod;Birim Fiyat;Miktar;Açılış Stoğu',
      'A-1;Kalem;869;870;5;3;2',
    ],
  }

  for (const [name, lines] of Object.entries(files)) {
    it(`${name}: eşleştirme değiştirilmeden "Devam", dosya okuyucusuyla aynı sonucu veriyor`, async () => {
      const matrix = await matrixOf(lines)
      const seen = inspectProductMatrix(matrix)
      expect(seen.detected).toBe(true)
      const viaScreen = parseProductMatrix(matrix, {
        headerRowNumber: seen.headerRowNumber,
        assignments: suggested(seen),
      })
      expect(viaScreen).toEqual(await parseProductFile(csv(lines), 'dosya.csv'))
      // Otomatik tanınan sütun hiçbir onay istemiyor.
      expect(reviewProductMapping(seen.columns, suggested(seen))).toEqual({
        issues: [],
        consents: [],
        manualPriceColumns: [],
      })
    })
  }

  it('sabit beklenti: sütun sırası, okunmayan ve tekrar eden başlık listeleri değişmedi', async () => {
    const file = await parseProductFile(csv(files['okunmayan, tekrar eden ve miktar sanılan sütunlar']!), 'd.csv')
    expect(file.columns).toEqual(['sku', 'name', 'barcode'])
    expect(file.rows).toEqual([{ rowNumber: 2, cells: { sku: 'A-1', name: 'Kalem', barcode: '869' } }])
    expect(file.duplicateColumns).toEqual(['Barkod'])
    expect(file.unreadColumns).toEqual(['Birim Fiyat'])
    expect(file.ignoredQtyColumns).toEqual(['Miktar', 'Açılış Stoğu'])
    expect(file.receiptQtyHeader).toBeUndefined()
  })

  it('envanter dosyası: eşleştirme değiştirilmeden aynı sonuç', async () => {
    const lines = [
      'ENVANTER;;;;',
      'Malzeme Kodu;Malzeme Açıklaması;Ambar;Envanter Miktarı;Ortalama Değer;Envanter Tutarı',
      'M-1;Vida;Merkez;40;2,5;100',
    ]
    const matrix = await matrixOf(lines)
    const seen = inspectInventoryMatrix(matrix)
    const viaScreen = parseInventoryMatrix(matrix, {
      headerRowNumber: seen.headerRowNumber,
      assignments: suggested(seen),
    })
    expect(viaScreen).toEqual(await parseInventoryFile(csv(lines), 'dosya.csv'))
    // T279: "Malzeme Açıklaması" otomatik olarak Ürün Adı'na gitmiyor; okunmayanlarda görünüyor.
    expect(viaScreen.columns).toEqual(['sku', 'depot', 'qty'])
    expect(viaScreen.unreadColumns).toEqual(['Malzeme Açıklaması', 'Ortalama Değer', 'Envanter Tutarı'])
    expect(seen.columns.find((c) => c.header === 'Malzeme Açıklaması')?.suggested).toBeNull()

    // Eski dosyada ad o sütundaysa kullanıcı elle eşliyor; onay istenmiyor.
    const manual = choose<InventoryField>(seen, {
      'Malzeme Kodu': 'sku',
      'Malzeme Açıklaması': 'name',
      Ambar: 'depot',
      'Envanter Miktarı': 'qty',
    })
    expect(reviewInventoryMapping(seen.columns, manual)).toMatchObject({ issues: [], consents: [] })
    const byHand = parseInventoryMatrix(matrix, { headerRowNumber: seen.headerRowNumber, assignments: manual })
    expect(byHand.columns).toEqual(['sku', 'name', 'depot', 'qty'])
    expect(byHand.rows[0]!.cells.name).toBe('Vida')
  })

  it('T279: Ürün Adı, Ürün İsmi ve Malzeme İsmi ad olarak tanınıyor; Malzeme Açıklaması tanınmıyor', async () => {
    for (const header of ['Ürün Adı', 'Ürün İsmi', 'Malzeme İsmi', 'Malzeme Adı']) {
      const product = await parseProductFile(csv([`Stok Kodu;${header}`, 'A-1;Kalem']), 'd.csv')
      expect(product.columns, header).toEqual(['sku', 'name'])
      expect(product.rows[0]!.cells.name).toBe('Kalem')
      const inventory = await parseInventoryFile(csv([`Malzeme Kodu;${header}`, 'A-1;Kalem']), 'd.csv')
      expect(inventory.columns, header).toEqual(['sku', 'name'])
    }
    const product = await parseProductFile(csv(['Stok Kodu;Malzeme Açıklaması', 'A-1;Uzun açıklama']), 'd.csv')
    expect(product.columns).toEqual(['sku'])
    expect(product.unreadColumns).toEqual(['Malzeme Açıklaması'])
    // İkisi birlikteyse isim ada gidiyor, açıklama okunmuyor.
    const both = await parseProductFile(csv(['Stok Kodu;Malzeme Açıklaması;Malzeme İsmi', 'A-1;Uzun;Kalem']), 'd.csv')
    expect(both.rows[0]!.cells.name).toBe('Kalem')
    expect(both.unreadColumns).toEqual(['Malzeme Açıklaması'])
  })
})

describe('tanınmayan başlıklar elle eşleştiriliyor', () => {
  const lines = ['Kod No;Tanım;Liste Fiyatı;Not', 'A-1;Kalem;12,50;iç not', 'A-2;Silgi;3;']

  it('otomatik okuyucu reddediyor; eşleştirme ekranı açılıyor ve öneri boş geliyor', async () => {
    await expect(parseProductFile(csv(lines), 'd.csv')).rejects.toMatchObject({ code: 'IMPORT_MISSING_COLUMN' })
    const seen = inspectProductMatrix(await matrixOf(lines))
    expect(seen.detected).toBe(false)
    expect(seen.headerRowNumber).toBe(1)
    expect(seen.columns.map((c) => [c.header, c.suggested, c.samples])).toEqual([
      ['Kod No', null, ['A-1', 'A-2']],
      ['Tanım', null, ['Kalem', 'Silgi']],
      ['Liste Fiyatı', null, ['12,50', '3']],
      ['Not', null, ['iç not']],
    ])
  })

  it('elle eşleştirilen sütunlar okunuyor; aktarım dışında bırakılan sütun satıra girmiyor', async () => {
    const matrix = await matrixOf(lines)
    const seen = inspectProductMatrix(matrix)
    const assignments = choose<ImportField>(seen, { 'Kod No': 'sku', Tanım: 'name', 'Liste Fiyatı': 'salePrice' })
    const review = reviewProductMapping(seen.columns, assignments)
    // "Liste Fiyatı" toplam ya da belirsiz değil: yalnız birim fiyat uyarısı, onay yok.
    expect(review).toEqual({ issues: [], consents: [], manualPriceColumns: [2] })

    const file = parseProductMatrix(matrix, { headerRowNumber: 1, assignments })
    expect(file.columns).toEqual(['sku', 'name', 'salePrice'])
    expect(file.rows[0]).toEqual({ rowNumber: 2, cells: { sku: 'A-1', name: 'Kalem', salePrice: '12,50' } })
    expect(JSON.stringify(file.rows)).not.toContain('iç not')
    expect(file.unreadColumns).toEqual(['Not'])
  })

  it('tanınan sütun aktarım dışında bırakılınca "tekrar" değil "okunmayan" sayılıyor', async () => {
    const matrix = await matrixOf(['Stok Kodu;Ürün Adı;Barkod', 'A-1;Kalem;869'])
    const seen = inspectProductMatrix(matrix)
    const file = parseProductMatrix(matrix, {
      headerRowNumber: 1,
      assignments: choose<ImportField>(seen, { Barkod: null }),
    })
    expect(file.columns).toEqual(['sku', 'name'])
    expect(file.rows[0]!.cells).toEqual({ sku: 'A-1', name: 'Kalem' })
    expect(file.unreadColumns).toEqual(['Barkod'])
    expect(file.duplicateColumns).toEqual([])
  })

  it('envanter: tanınmayan dosya elle eşleştiriliyor', async () => {
    const inv = ['Kod;Açıklama;Sayım', 'M-1;Vida;40']
    await expect(parseInventoryFile(csv(inv), 'd.csv')).rejects.toMatchObject({ code: 'INVENTORY_MISSING_COLUMN' })
    const matrix = await matrixOf(inv)
    const seen = inspectInventoryMatrix(matrix)
    expect(seen.detected).toBe(false)
    const assignments = choose<InventoryField>(seen, { Kod: 'sku', Açıklama: 'name', Sayım: 'qty' })
    const consents = reviewInventoryMapping(seen.columns, assignments).consents.map((c) => c.key)
    expect(consents).toEqual(['QTY:qty:2'])
    const file = parseInventoryMatrix(matrix, { headerRowNumber: 1, assignments, consents })
    expect(file.rows).toEqual([{ rowNumber: 2, cells: { sku: 'M-1', name: 'Vida', qty: '40' } }])
  })
})

describe('eşleştirme engelleri', () => {
  it('aynı alana iki sütun ve eksik zorunlu alan engelleniyor', async () => {
    const matrix = await matrixOf(['Kod A;Kod B;Tanım', 'A-1;B-1;Kalem'])
    const seen = inspectProductMatrix(matrix)
    const twice = choose<ImportField>(seen, { 'Kod A': 'sku', 'Kod B': 'sku', Tanım: 'name' })
    expect(reviewProductMapping(seen.columns, twice).issues).toEqual([{ code: 'DUPLICATE_FIELD', field: 'sku' }])
    expect(codeOf(() => parseProductMatrix(matrix, { headerRowNumber: 1, assignments: twice }))).toBe(
      'IMPORT_MAPPING_INVALID:DUPLICATE_FIELD',
    )

    // T278: Mal Kabul'de yalnız Stok Kodu zorunlu; adsız eşleştirme geçiyor.
    const noName = choose<ImportField>(seen, { 'Kod A': 'sku' })
    expect(reviewProductMapping(seen.columns, noName).issues).toEqual([])
    const noSku = choose<ImportField>(seen, { Tanım: 'name' })
    expect(reviewProductMapping(seen.columns, noSku).issues).toEqual([{ code: 'MISSING_REQUIRED', field: 'sku' }])
    expect(codeOf(() => parseProductMatrix(matrix, { headerRowNumber: 1, assignments: noSku }))).toBe(
      'IMPORT_MAPPING_INVALID:MISSING_REQUIRED',
    )
    // Envanterde yalnız kod zorunlu.
    expect(reviewInventoryMapping(seen.columns, []).issues).toEqual([{ code: 'MISSING_REQUIRED', field: 'sku' }])
  })

  it('aynı sütun iki alana ve tanımsız alana eşlenemiyor', async () => {
    const matrix = await matrixOf(['Stok Kodu;Ürün Adı', 'A-1;Kalem'])
    const base: ColumnAssignment<ImportField>[] = [
      { index: 0, field: 'sku' },
      { index: 1, field: 'name' },
    ]
    for (const extra of [
      { index: 1, field: 'brand' },
      { index: -1, field: 'brand' },
      { index: 5, field: 'qty' },
    ] as ColumnAssignment<ImportField>[]) {
      expect(codeOf(() => parseProductMatrix(matrix, { headerRowNumber: 1, assignments: [...base, extra] }))).toBe(
        'IMPORT_MAPPING_INVALID:INVALID_COLUMN',
      )
    }
  })
})

describe('miktar eşleştirmesi (PRD-26)', () => {
  it('Mal Kabul: elle eşlenen miktar sütunu onaysız okunmuyor; onayla okunuyor ve kayda not düşüyor', async () => {
    const matrix = await matrixOf(['Stok Kodu;Ürün Adı;Sevk Adedi', 'A-1;Kalem;6'])
    const seen = inspectProductMatrix(matrix)
    const assignments = choose<ImportField>(seen, { 'Sevk Adedi': 'receiptQty' })
    const review = reviewProductMapping(seen.columns, assignments)
    expect(review.issues).toEqual([])
    expect(review.consents).toEqual([{ key: 'QTY:receiptQty:2', kind: 'QTY', field: 'receiptQty', index: 2 }])

    const mapping = { headerRowNumber: 1, assignments }
    expect(codeOf(() => parseProductMatrix(matrix, mapping))).toBe('IMPORT_MAPPING_INVALID:CONSENT')
    // Başka bir sütunun onayı bu sütunu açmıyor.
    expect(codeOf(() => parseProductMatrix(matrix, { ...mapping, consents: ['QTY:receiptQty:1'] }))).toBe(
      'IMPORT_MAPPING_INVALID:CONSENT',
    )
    const file = parseProductMatrix(matrix, { ...mapping, consents: ['QTY:receiptQty:2'] })
    expect(file.rows[0]!.cells.receiptQty).toBe('6')
    expect(file.receiptQtyHeader).toBe('Sevk Adedi')
  })

  it('tanınan "Gelen Miktar" onay istemiyor ve not düşmüyor', async () => {
    const matrix = await matrixOf(['Stok Kodu;Ürün Adı;Gelen Miktar', 'A-1;Kalem;6'])
    const seen = inspectProductMatrix(matrix)
    expect(reviewProductMapping(seen.columns, suggested(seen)).consents).toEqual([])
    const file = parseProductMatrix(matrix, { headerRowNumber: 1, assignments: suggested(seen) })
    expect(file.receiptQtyHeader).toBeUndefined()
  })

  it('açılış ve devir başlıkları Gelen Miktar\'a onayla da eşlenemiyor', async () => {
    for (const header of ['Açılış Stoğu', 'Açılış Miktarı', 'Devir', 'Devir Stoğu']) {
      const matrix = await matrixOf([`Stok Kodu;Ürün Adı;${header}`, 'A-1;Kalem;6'])
      const seen = inspectProductMatrix(matrix)
      const assignments = choose<ImportField>(seen, { [header]: 'receiptQty' })
      expect(reviewProductMapping(seen.columns, assignments).issues).toEqual([
        { code: 'OPENING_AS_QTY', field: 'receiptQty', index: 2 },
      ])
      expect(
        codeOf(() =>
          parseProductMatrix(matrix, { headerRowNumber: 1, assignments, consents: ['QTY:receiptQty:2'] }),
        ),
      ).toBe('IMPORT_MAPPING_INVALID:OPENING_AS_QTY')
    }
  })

  it('Envanteri Güncelle: elle eşlenen miktar onaysız okunmuyor; "Envanter Miktarı" onay istemiyor', async () => {
    const matrix = await matrixOf(['Malzeme Kodu;Miktar;Envanter Miktarı', 'M-1;5;40'])
    const seen = inspectInventoryMatrix(matrix)
    expect(reviewInventoryMapping(seen.columns, suggested(seen)).consents).toEqual([])

    const manual = choose<InventoryField>(seen, { Miktar: 'qty', 'Envanter Miktarı': null })
    expect(codeOf(() => parseInventoryMatrix(matrix, { headerRowNumber: 1, assignments: manual }))).toBe(
      'IMPORT_MAPPING_INVALID:CONSENT',
    )
    const file = parseInventoryMatrix(matrix, { headerRowNumber: 1, assignments: manual, consents: ['QTY:qty:1'] })
    expect(file.rows[0]!.cells).toEqual({ sku: 'M-1', qty: '5' })
    expect(file.unreadColumns).toEqual(['Envanter Miktarı'])
  })
})

describe('fiyat eşleştirmesi (PRC-16)', () => {
  it('toplam belirten sütun birim fiyata eşlenemiyor; iki türde de', async () => {
    for (const header of ['Envanter Tutarı', 'Toplam Maliyet', 'Toplam Stok Değeri', 'Tutar', 'Envanter Tutarı (RD)']) {
      const matrix = await matrixOf([`Stok Kodu;Ürün Adı;${header}`, 'A-1;Kalem;400'])
      const seen = inspectProductMatrix(matrix)
      for (const field of ['purchasePrice', 'salePrice'] as const) {
        const assignments = choose<ImportField>(seen, { [header]: field })
        expect(reviewProductMapping(seen.columns, assignments).issues).toEqual([
          { code: 'TOTAL_AS_PRICE', field, index: 2 },
        ])
        expect(
          codeOf(() =>
            parseProductMatrix(matrix, { headerRowNumber: 1, assignments, consents: [`PRICE:${field}:2`] }),
          ),
        ).toBe('IMPORT_MAPPING_INVALID:TOTAL_AS_PRICE')
      }
      const inv = inspectInventoryMatrix(matrix)
      expect(
        reviewInventoryMapping(inv.columns, choose<InventoryField>(inv, { [header]: 'purchasePrice' })).issues,
      ).toEqual([{ code: 'TOTAL_AS_PRICE', field: 'purchasePrice', index: 2 }])
    }
  })

  it('anlamı belirsiz fiyat başlığı fiyata hiç eşlenemiyor; onay yolu yok (KK1, T280); iki türde de', async () => {
    for (const header of ['Ortalama Değer', 'Birim Maliyet', 'Ort. Maliyeti', 'Cost']) {
      const matrix = await matrixOf([`Stok Kodu;Ürün Adı;Envanter Miktarı;${header}`, 'A-1;Kalem;3;2,5'])
      const seen = inspectProductMatrix(matrix)
      for (const field of ['purchasePrice', 'salePrice'] as const) {
        const assignments = choose<ImportField>(seen, { [header]: field })
        const review = reviewProductMapping(seen.columns, assignments)
        expect(review).toEqual({ issues: [{ code: 'AMBIGUOUS_AS_PRICE', field, index: 3 }], consents: [], manualPriceColumns: [] })
        // Eski onay anahtarı da işe yaramıyor: ayrıştırıcı satır üretmiyor.
        expect(
          codeOf(() => parseProductMatrix(matrix, { headerRowNumber: 1, assignments, consents: [`PRICE:${field}:3`] })),
        ).toBe('IMPORT_MAPPING_INVALID:AMBIGUOUS_AS_PRICE')
      }
      const inv = inspectInventoryMatrix(matrix)
      for (const field of ['purchasePrice', 'salePrice'] as const) {
        const assignments = choose<InventoryField>(inv, { [header]: field })
        expect(reviewInventoryMapping(inv.columns, assignments).issues).toEqual([
          { code: 'AMBIGUOUS_AS_PRICE', field, index: 3 },
        ])
        expect(
          codeOf(() => parseInventoryMatrix(matrix, { headerRowNumber: 1, assignments, consents: [`PRICE:${field}:3`] })),
        ).toBe('IMPORT_MAPPING_INVALID:AMBIGUOUS_AS_PRICE')
      }
    }
  })

  it('belirsiz başlık fiyat dışında bırakılınca dosya ayrıştırılıyor; elle eşlenen açık fiyat başlığı uyarıyla geçiyor', async () => {
    const matrix = await matrixOf(['Stok Kodu;Ürün Adı;Ortalama Değer;Fiyat', 'A-1;Kalem;2,5;4'])
    const seen = inspectProductMatrix(matrix)
    const assignments = choose<ImportField>(seen, { Fiyat: 'purchasePrice' })
    const review = reviewProductMapping(seen.columns, assignments)
    expect(review).toEqual({ issues: [], consents: [], manualPriceColumns: [3] })
    expect(parseProductMatrix(matrix, { headerRowNumber: 1, assignments }).rows[0]!.cells.purchasePrice).toBe('4')
  })

  it('tanınan fiyat sütunu uyarı ve onay istemiyor', async () => {
    const matrix = await matrixOf(['Stok Kodu;Ürün Adı;Alış Fiyatı;Satış Fiyatı', 'A-1;Kalem;2;3'])
    const seen = inspectProductMatrix(matrix)
    expect(reviewProductMapping(seen.columns, suggested(seen))).toEqual({
      issues: [],
      consents: [],
      manualPriceColumns: [],
    })
  })
})

describe('başlık satırı', () => {
  const lines = ['Kod;Ad;Fiyat', 'Stok Kodu;Ürün Adı;Satış Fiyatı', 'A-1;Kalem;3', ';;', 'A-2;Silgi;4']

  it('satır değişince başlıklar, örnekler ve öneriler yeniden üretiliyor', async () => {
    const matrix = await matrixOf(lines)
    const auto = inspectProductMatrix(matrix)
    // 1. satırda kısa adlar başlık sayılıyor (bugünkü davranış).
    expect(auto.headerRowNumber).toBe(1)
    expect(auto.columns.map((c) => [c.header, c.suggested])).toEqual([
      ['Kod', 'sku'],
      ['Ad', 'name'],
      ['Fiyat', null],
    ])
    expect(auto.columns[0]!.samples).toEqual(['Stok Kodu', 'A-1', 'A-2'])

    const second = inspectProductMatrix(matrix, 2)
    expect(second.columns.map((c) => [c.header, c.suggested, c.samples])).toEqual([
      ['Stok Kodu', 'sku', ['A-1', 'A-2']],
      ['Ürün Adı', 'name', ['Kalem', 'Silgi']],
      ['Satış Fiyatı', 'salePrice', ['3', '4']],
    ])
    const file = parseProductMatrix(matrix, { headerRowNumber: 2, assignments: suggested(second) })
    expect(file.headerRowNumber).toBe(2)
    // Satır numarası dosyadaki numara; boş satır atlanıyor.
    expect(file.rows.map((r) => r.rowNumber)).toEqual([3, 5])
  })

  it('aralık dışı başlık satırı reddediliyor', async () => {
    const matrix = await matrixOf(lines)
    for (const row of [0, 6, 1.5]) {
      expect(codeOf(() => inspectProductMatrix(matrix, row))).toBe('IMPORT_MAPPING_INVALID:HEADER_ROW')
      expect(codeOf(() => parseProductMatrix(matrix, { headerRowNumber: row, assignments: [] }))).toBe(
        'IMPORT_MAPPING_INVALID:HEADER_ROW',
      )
    }
  })

  it('başlıksız sütun harfiyle adlandırılıyor; başlığı ve verisi boş sütun listelenmiyor', async () => {
    const matrix = await matrixOf(['Stok Kodu;Ürün Adı;;;', 'A-1;Kalem;7;;'])
    const seen = inspectProductMatrix(matrix)
    expect(seen.columns.map((c) => c.header)).toEqual(['Stok Kodu', 'Ürün Adı', 'Sütun C'])
    expect(columnLetter(0)).toBe('A')
    expect(columnLetter(25)).toBe('Z')
    expect(columnLetter(26)).toBe('AA')
    expect(columnLetter(27)).toBe('AB')

    // Başlıksız sütun Gelen Miktar seçilirse kayıt notu sütun harfini taşıyor.
    const assignments = choose<ImportField>(seen, { 'Sütun C': 'receiptQty' })
    const consents = reviewProductMapping(seen.columns, assignments).consents.map((c) => c.key)
    expect(parseProductMatrix(matrix, { headerRowNumber: 1, assignments, consents }).receiptQtyHeader).toBe('Sütun C')
  })

  it('taranan satırların hepsi boşsa eşleştirilecek bir şey yok', async () => {
    expect(codeOf(() => inspectProductMatrix([['', ''], ['']]))).toBe('IMPORT_NO_HEADER:')
    expect(codeOf(() => inspectInventoryMatrix([]))).toBe('IMPORT_NO_HEADER:')
  })
})
