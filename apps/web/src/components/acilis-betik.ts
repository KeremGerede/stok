/**
 * Açılış perdesinin oturum bayrağı (v2 H1–H3, `acilis.tsx`).
 *
 * Betik KÖK DÜZENDE, `<body>`nin ilk çocuğu: kök düzen istemci gezinmesinde
 * yeniden çizilmiyor, yani betik yalnızca tam yüklemede bir kez çalışıyor.
 * Perde bileşeninin içine konsaydı React her istemci gezinmesinde
 * çalıştırılmayan bir `<script>` için uyarı basardı.
 *
 * Perde çizilmeden ÖNCE ayrıştırıldığı için, bu oturumda görülmüşse CSS
 * perdeyi hiç çizmiyor; koyu bir kare bile görünmüyor.
 */
export const ACILIS_BAYRAK = 'stok-acilis'

export const ACILIS_BETIK = `try{var d=document.documentElement;if(sessionStorage.getItem('${ACILIS_BAYRAK}')||matchMedia('(prefers-reduced-motion: reduce)').matches){d.dataset.acilis='goruldu'}else{d.dataset.acilis='oynuyor';sessionStorage.setItem('${ACILIS_BAYRAK}','1')}}catch(e){document.documentElement.dataset.acilis='goruldu'}`
