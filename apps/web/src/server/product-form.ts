import { nullableNumber, nullableText, numberOr, text } from './form'

/**
 * Ürün düzenleme formunu `updateProduct` girdisine çeviriyor.
 *
 * RAF ANAHTARI YALNIZ ALAN FORMDAYKEN GİDİYOR. Raf/Konum ilk yayında gizli
 * (PRD-33) ve alan formda çizilmiyor. Anahtar yine `nullableText` ile
 * gönderilseydi boş alan "TEMİZLE" demek olurdu: yayındaki her ürün kaydı
 * mevcut rafı sessizce siler ve Değişiklikler sekmesine "Konum → boş"
 * yazardı. Core'un sözleşmesi "anahtar yok = dokunma" (`products.ts`,
 * `'locationId' in input`); gizliyken anahtar hiç konmuyor.
 *
 * Ayrı dosyada çünkü bu koruma birim testiyle sabitleniyor
 * (`product-form.test.ts`); sayfanın içindeki satır içi eylem test edilemezdi.
 */
export function productDetailsInput(form: FormData, { locationField }: { locationField: boolean }) {
  return {
    sku: text(form, 'sku'),
    name: text(form, 'ad'),
    unit: text(form, 'birim'),
    // Boş alan burada "temizle" demek, "dokunma" değil.
    category: nullableText(form, 'kategori'),
    brand: nullableText(form, 'marka'),
    imageUrl: nullableText(form, 'gorsel'),
    purchasePrice: nullableNumber(form, 'alis'),
    salePrice: nullableNumber(form, 'satis'),
    minStock: numberOr(form, 'minStok', 0),
    ...(locationField ? { locationId: nullableText(form, 'konum') } : {}),
  }
}
