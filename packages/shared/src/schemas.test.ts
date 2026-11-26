import { describe, expect, it } from 'vitest'
import {
  barcodeSchema,
  createMovementSchema,
  createProductSchema,
  qtySchema,
  supplierFeedItemSchema,
} from './schemas'

/** Geçerli bir temel istek. Testler bunun üstüne tek alan değiştirir. */
const validMovement = {
  idempotencyKey: '3f2504e0-4f89-11d3-9a0c-0305e82c3301',
  barcode: '8690000000001',
  qty: 20,
  reason: 'PURCHASE' as const,
  clientCreatedAt: '2026-08-22T11:30:00+03:00',
}

describe('miktar doğrulaması: düşman QA (T39)', () => {
  it('1e999 reddedilir (Infinity)', () => {
    // Çalışma zamanında Infinity oluyor ve şemanın onu reddettiğini
    // doğruluyoruz; hassasiyet kaybı burada hata değil, senaryonun kendisi.
    // biome-ignore lint/correctness/noPrecisionLoss: 1e999 TESTİN KONUSU.
    expect(qtySchema.safeParse(1e999).success).toBe(false)
  })

  it('negatif reddedilir', () => {
    expect(qtySchema.safeParse(-5).success).toBe(false)
  })

  it('sıfır reddedilir', () => {
    expect(qtySchema.safeParse(0).success).toBe(false)
    expect(qtySchema.safeParse(-0).success).toBe(false)
  })

  it('NaN reddedilir', () => {
    expect(qtySchema.safeParse(NaN).success).toBe(false)
  })

  it('3 ondalıktan fazlası reddedilir (NUMERIC(14,3))', () => {
    expect(qtySchema.safeParse(0.0001).success).toBe(false)
    expect(qtySchema.safeParse(1.2345).success).toBe(false)
  })

  it('3 ondalık kabul edilir (kg, metre, litre için)', () => {
    expect(qtySchema.safeParse(1.5).success).toBe(true)
    expect(qtySchema.safeParse(0.125).success).toBe(true)
  })

  it('string sayıya çevrilmez, reddedilir', () => {
    // coerce bilerek kullanılmıyor: "12abc" gibi girdiler sessizce
    // 12 olmasın diye. Açık olan, zekice olana tercih edilir.
    expect(qtySchema.safeParse('12').success).toBe(false)
  })

  it('makul üst sınır var', () => {
    expect(qtySchema.safeParse(999_999_999_999).success).toBe(false)
  })
})

describe('barkod normalizasyonu', () => {
  it('okuyucunun eklediği boşluk ve satır sonu temizlenir', () => {
    const r = barcodeSchema.safeParse('  8690000000001\n')
    expect(r.success).toBe(true)
    if (r.success) expect(r.data).toBe('8690000000001')
  })

  it('sadece boşluktan oluşan barkod reddedilir', () => {
    expect(barcodeSchema.safeParse('   ').success).toBe(false)
  })
})

describe('hareket oluşturma isteği', () => {
  it('geçerli istek kabul edilir', () => {
    expect(createMovementSchema.safeParse(validMovement).success).toBe(true)
  })

  it('idempotencyKey uuid olmalı (D-1.3)', () => {
    const r = createMovementSchema.safeParse({ ...validMovement, idempotencyKey: 'abc' })
    expect(r.success).toBe(false)
  })

  it('sayım düzeltmesi API üzerinden gönderilemez', () => {
    const r = createMovementSchema.safeParse({ ...validMovement, reason: 'COUNT_ADJUST_UP' })
    expect(r.success).toBe(false)
  })

  it('bilinmeyen sebep reddedilir', () => {
    const r = createMovementSchema.safeParse({ ...validMovement, reason: 'satin_alma' })
    expect(r.success).toBe(false)
  })

  it('allowNegative varsayılanı false', () => {
    const r = createMovementSchema.safeParse(validMovement)
    expect(r.success).toBe(true)
    if (r.success) expect(r.data.allowNegative).toBe(false)
  })

  it('clientCreatedAt saat dilimi içermeli', () => {
    // Cihaz saati UTC ofseti olmadan gelirse hangi saat dilimi olduğu
    // belirsiz kalır ve "Ahmet 14:30'da giriş yaptı" logu yalan söyler.
    const r = createMovementSchema.safeParse({
      ...validMovement,
      clientCreatedAt: '2026-08-22T11:30:00',
    })
    expect(r.success).toBe(false)
  })
})

describe('ürün oluşturma: koli çarpanı (D7)', () => {
  const base = { sku: 'DFT-001', name: 'Kırmızı Defter' }

  it('koli barkodu çarpansız kabul edilmez', () => {
    const r = createProductSchema.safeParse({
      ...base,
      barcodes: [{ barcode: '8690000000002', kind: 'CASE', qtyMultiplier: 1 }],
    })
    expect(r.success).toBe(false)
  })

  it('koli barkodu çarpanla kabul edilir', () => {
    const r = createProductSchema.safeParse({
      ...base,
      barcodes: [{ barcode: '8690000000002', kind: 'CASE', qtyMultiplier: 12 }],
    })
    expect(r.success).toBe(true)
  })

  it('birim barkodun çarpanı varsayılan 1', () => {
    const r = createProductSchema.safeParse({
      ...base,
      barcodes: [{ barcode: '8690000000001', kind: 'UNIT' }],
    })
    expect(r.success).toBe(true)
    if (r.success) expect(r.data.barcodes[0]?.qtyMultiplier).toBe(1)
  })

  it('barkod listesi boş olabilir (S3: barkodsuz ürün)', () => {
    expect(createProductSchema.safeParse({ ...base, barcodes: [] }).success).toBe(true)
    expect(createProductSchema.safeParse(base).success).toBe(true)
  })

  it('verilen barkod boş metin olamaz', () => {
    // Barkod isteğe bağlı; ama gönderilmiş boş bir hücre "barkod yok" değil,
    // eksik doldurulmuş bir form. Sessizce boş barkod kaydedilmesin.
    expect(createProductSchema.safeParse({ ...base, barcodes: [{ barcode: '  ' }] }).success).toBe(
      false,
    )
  })
})

/**
 * T130 — ÜSTEL GÖSTERİM. `toString()` küçük sayıları `1e-7` diye yazıyor; eski
 * basamak sayımı nokta aradığı için onları 0 basamak sayıyordu. Değer şemadan
 * geçip 0.000'a ölçekleniyor ve veritabanında 500 üretiyordu.
 */
describe('ondalık basamak: üstel gösterim (T130)', () => {
  it.each([1e-7, 1.5e-7, 2.5e-4])('miktar %s reddediliyor', (qty) => {
    const r = qtySchema.safeParse(qty)
    expect(r.success).toBe(false)
    if (!r.success) expect(r.error.issues[0]?.message).toBe('En fazla 3 ondalık basamak')
  })

  it('üstel ama tam sayı olan değer basamaksız sayılıyor', () => {
    // 1e21 "1e+21" yazılıyor; basamak 0, red sebebi yalnız üst sınır.
    const r = qtySchema.safeParse(1e21)
    expect(r.success).toBe(false)
    if (!r.success) expect(r.error.issues[0]?.message).toBe('Miktar en fazla 1.000.000 olabilir')
  })

  it('fiyatta 1e-7 sessizce 0,00 olmuyor, reddediliyor', () => {
    expect(createMovementSchema.safeParse({ ...validMovement, unitPrice: 1e-7 }).success).toBe(
      false,
    )
  })

  it('koli çarpanında 1e-7 reddediliyor', () => {
    const r = createProductSchema.safeParse({
      sku: 'X-1',
      name: 'X',
      unit: 'KG',
      barcodes: [{ barcode: '8690000000003', kind: 'CASE', qtyMultiplier: 1 + 1e-7 }],
    })
    expect(r.success).toBe(false)
  })

  it('miktar mesajları Türkçe', () => {
    const zero = qtySchema.safeParse(0)
    expect(zero.success).toBe(false)
    if (!zero.success) expect(zero.error.issues[0]?.message).toBe('Miktar sıfırdan büyük olmalı')
  })
})

describe('adetli ürünün koli çarpanı tam sayı (T130)', () => {
  const koli = (qtyMultiplier: number) => ({ barcode: '8690000000002', kind: 'CASE', qtyMultiplier })

  it('adetli üründe 2,5 reddediliyor, mesaj çarpan alanında', () => {
    const r = createProductSchema.safeParse({ sku: 'A-1', name: 'A', barcodes: [koli(2.5)] })
    expect(r.success).toBe(false)
    if (!r.success) {
      expect(r.error.issues[0]?.message).toBe('Adetle sayılan üründe koli içi adet tam sayı olmalı')
      expect(r.error.issues[0]?.path).toEqual(['barcodes', 0, 'qtyMultiplier'])
    }
  })

  it('kiloyla satılan üründe 2,5 kabul ediliyor', () => {
    expect(
      createProductSchema.safeParse({ sku: 'K-1', name: 'K', unit: 'KG', barcodes: [koli(2.5)] })
        .success,
    ).toBe(true)
  })
})

/**
 * T249 — zod 4 geçişi. zod 3'teki `invalid_type_error` ve `errorMap`
 * parametreleri zod 4'te yok; karşılıkları (`error`) yanlış yazılsaydı
 * tip denetimi yine geçer ama ekrana zod'un İngilizce metni düşerdi.
 * Bu testler Türkçe mesajların ve tarih biçiminin geçişte korunduğunu sınıyor.
 */
describe('zod 4 geçişi: Türkçe mesajlar ve biçimler korunuyor (T249)', () => {
  const firstMessage = (r: { success: boolean; error?: { issues: { message: string }[] } }) =>
    r.success ? undefined : r.error?.issues[0]?.message

  it('yanlış tipte miktar ve tutar Türkçe mesajla reddediliyor', () => {
    expect(firstMessage(qtySchema.safeParse('12'))).toBe('Miktar sayı olmalı')
    expect(
      firstMessage(createMovementSchema.safeParse({ ...validMovement, unitPrice: '20.00' })),
    ).toBe('Tutar sayı olmalı')
  })

  it('boş zorunlu miktar Türkçe mesajla reddediliyor (zod 3 İngilizce "Required" yazıyordu)', () => {
    expect(firstMessage(qtySchema.safeParse(undefined))).toBe('Miktar sayı olmalı')
  })

  it('Infinity ve NaN miktar hâlâ reddediliyor', () => {
    // biome-ignore lint/correctness/noPrecisionLoss: 1e999 TESTİN KONUSU.
    for (const v of [1e999, -1e999, Number.NaN]) expect(qtySchema.safeParse(v).success).toBe(false)
  })

  describe('tedarikçi seçim alanları', () => {
    const item = {
      supplierCode: 'T-1',
      name: 'Kalem',
      price: 12.5,
      currency: 'TRY',
      taxMode: 'EXCLUDED',
      priceType: 'NET',
    }

    it('geçerli kalem kabul ediliyor', () => {
      expect(supplierFeedItemSchema.safeParse(item).success).toBe(true)
    })

    it.each([
      ['currency', 'Para birimini seçin'],
      ['taxMode', 'KDV durumunu seçin'],
      ['priceType', 'Fiyat türünü seçin'],
    ])('%s boş ya da bilinmiyorsa Türkçe mesaj', (field, message) => {
      for (const value of ['', 'XYZ', undefined]) {
        expect(firstMessage(supplierFeedItemSchema.safeParse({ ...item, [field]: value }))).toBe(
          message,
        )
      }
    })
  })

  describe('saat dilimli ISO 8601 tarih', () => {
    it.each([
      '2026-08-22T08:30:00.000Z',
      '2026-08-22T11:30:00+03:00',
    ])('%s kabul ediliyor', (clientCreatedAt) => {
      expect(createMovementSchema.safeParse({ ...validMovement, clientCreatedAt }).success).toBe(
        true,
      )
    })

    it('saat dilimi olmayan tarih reddediliyor', () => {
      expect(
        createMovementSchema.safeParse({ ...validMovement, clientCreatedAt: '2026-08-22T11:30:00' })
          .success,
      ).toBe(false)
    })

    it('iki noktasız ofset (+0300) uygulama tarihlerinde gevşetilmedi', () => {
      expect(
        createMovementSchema.safeParse({
          ...validMovement,
          clientCreatedAt: '2026-08-22T11:30:00+0300',
        }).success,
      ).toBe(false)
    })
  })

  describe('tedarikçi güncelleme zamanı: eski +0300 biçimi korunuyor', () => {
    const item = {
      supplierCode: 'T-1',
      name: 'Kalem',
      price: 12.5,
      currency: 'TRY',
      taxMode: 'EXCLUDED',
      priceType: 'NET',
    }
    const parseAt = (sourceUpdatedAt: string) =>
      supplierFeedItemSchema.safeParse({ ...item, sourceUpdatedAt })

    it.each([
      ['2026-10-18T06:00:00Z', '2026-10-18T06:00:00Z'],
      ['2026-10-18T09:00:00+03:00', '2026-10-18T09:00:00+03:00'],
      ['2026-10-18T09:00:00+0300', '2026-10-18T09:00:00+03:00'],
      ['2026-10-18T09:00:00.250+0300', '2026-10-18T09:00:00.250+03:00'],
      ['2026-10-18T01:30:00-0430', '2026-10-18T01:30:00-04:30'],
    ])('%s kabul ediliyor ve %s olarak saklanıyor', (input, stored) => {
      const r = parseAt(input)
      expect(r.success).toBe(true)
      if (r.success) expect(r.data.sourceUpdatedAt).toBe(stored)
    })

    it('Z, +03:00 ve +0300 aynı anı gösteriyor', () => {
      const instants = [
        '2026-10-18T06:00:00Z',
        '2026-10-18T09:00:00+03:00',
        '2026-10-18T09:00:00+0300',
      ].map((v) => {
        const r = parseAt(v)
        if (!r.success || r.data.sourceUpdatedAt === undefined) throw new Error(v)
        return new Date(r.data.sourceUpdatedAt).getTime()
      })
      expect(new Set(instants).size).toBe(1)
      expect(instants[0]).toBe(Date.UTC(2026, 9, 18, 6, 0, 0))
    })

    it.each([
      '2026-10-18T09:00:00', // saat dilimi yok: uydurulmaz
      '2026-10-18T09:00:00+03', // yalnız saatli ofset: eski kabul kapsamında değil
      '2026-10-18T09:00:00+030', // eksik hane
      '2026-10-18T09:00:00+2500', // geçersiz ofset saati
      '2026-13-18T09:00:00+0300', // geçersiz ay
      '2026-10-18 09:00:00+0300', // T yok
      'dün öğlen',
      '',
    ])('%s reddediliyor', (input) => {
      const r = parseAt(input)
      expect(r.success).toBe(false)
      if (!r.success) {
        expect(r.error.issues[0]?.message).toBe('Güncelleme zamanı saat dilimli ISO 8601 olmalı')
      }
    })
  })
})
