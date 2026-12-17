/**
 * Sayfa girişi — v2 H6/H7.
 *
 * `template.tsx`, `layout.tsx`ten farklı olarak HER gezinmede yeniden
 * takılıyor; içerik buzlu ve saydamdan net hale geçiyor, ray ve üst şerit
 * (düzende) yerinde kalıyor. Animasyon CSS'te: sunucu bileşeni, hidrasyon
 * beklemiyor.
 *
 * Videodaki ÇIKIŞ animasyonu (eski sayfanın sönmesi) burada yapılamıyor:
 * App Router eski sayfayı ağaçtan anında söküyor. Çıkış, gezinmeden ÖNCE
 * kabuktaki sarmalayıcıda oynuyor (`components/sayfa-gecisi.tsx`), yalnız
 * ray ve alt çubuk tıklamalarında.
 */
export default function PanelTemplate({ children }: { children: React.ReactNode }) {
  return <div className="sayfa-giris">{children}</div>
}
