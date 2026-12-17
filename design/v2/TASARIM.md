# Stok Takip v2 — Cam ve hareket tasarımı

Durum: **pilot uygulandı** (`/panel`). Ayrıntı aşağıda, "Pilot".

## Pilot — ne nereye uygulandı

| Kapsam | Ne | Dosya |
|---|---|---|
| **Bütün uygulama** | Kraft renkleri. Token adları değişmedi, değerleri değişti; 18 ekran koduna dokunmadan yeni renge geçti | `apps/web/src/app/globals.css` |
| **Bütün uygulama** | Lekeli sahne zemini, koyu kenar rayı, cam üst şerit, yüzen telefon gezinmesi | `components/shell.tsx`, `components/panel-nav.tsx` |
| **Bütün uygulama** | Sayfa girişi buzdan çözülme (H7), raydan gezinmede çıkış (H6) ve anında kayan gösterge (H11), ray halesi/basma/ikon sıçraması, açılış perdesi oturumda bir kez (H1–H3) | `app/(panel)/template.tsx`, `components/sayfa-gecisi.tsx`, `panel-nav.tsx`, `acilis.tsx` |
| **`/hareket`** (2. sayfa) | Barkod alanı koyu bandın İÇİNDE (ekranın tek işi okutmak), bantta karamel odak halkası (`.bant`), cam form kartı ve bölümlerin kademeli inişi, seçilince yön rengine boyanan sebep/depo satırları (`has-[:checked]`, JS yok), cam onay kartı + sıçrayan onay dairesi (`.onay-giris`, `.onay-isaret`), sayfa biçiminde iskelet. Alan adları, roller, metinler, odak akışı değişmedi | `app/(panel)/hareket/page.tsx`, `loading.tsx`, `unassigned-option.tsx` |
| **`/stok`** (3. sayfa) | Başlık, arama ve süzgeçler tek koyu bantta; süzgeçler gerçek onay kutulu hap (`has-[:checked]`, Kategori hapı hariç: seçili `<option>` da `:checked`), odak halkası hapın kendisinde. Tablo cam kartta, Excel düğmesi tablonun başlığında (dosya ekrandaki süzgeçle aynı satırlar). Satırlar bulanıksız, 12'de kesilen sırayla iniyor (`.satir-giris`); yazarken aramada yerinde kalan satır yeniden oynamıyor. Kritik satırda solda kiremit çizgi. Etiketler, alan adları, yetki ve fiyat gizliliği değişmedi | `app/(panel)/stok/page.tsx`, `loading.tsx`, `search-field.tsx` (`className`) |
| **Yalnız `/panel`** | Koyu bant + harf harf başlık (H4), cam kartlar, sayı sayma (H5), kademeli giriş (H8), çubuk büyümesi (H10), kart yükselmesi (H13) | `app/(panel)/panel/page.tsx`, `components/kpi-card.tsx`, `sayac.tsx`, `harf-harf.tsx` |

`tokens.css` bu klasörde yalnız taslak olarak kaldı; geçerli değerler
`globals.css`'te.

Dil başka projelerde de kullanılsın diye kullanıcı düzeyinde
`kraft-cam` skill'i olarak paketlendi (`~/.claude/skills/kraft-cam/`, depoda
değil). Burada dil değişirse oradaki kopya da güncellenmeli.

### Videodan bilerek ayrılan yerler

- **Sayfa çıkışı yalnız ray ve alt çubuk tıklamasında.** App Router eski
  sayfayı ağaçtan anında söküyor; çıkış gezinmeden ÖNCE oynuyor (170 ms),
  sonra `router.push` (`components/sayfa-gecisi.tsx`). Gösterge tıklandığı
  karede hedefe kayıyor, `aria-current` gerçek adreste kalıyor. Sayfa içi
  bağlantılar geciktirilmiyor; Ctrl/orta tık ve hareket azaltma yakalanmıyor.
- **Hane yuvarlanması (odometre) yok,** düz sayma var. Sayma zaten
  "rakam geliyor" hissini veriyor; haneleri ayrı ayrı yuvarlamak kuruş
  hassasiyetli para değerinde 15 ayrı katman demekti.
- **Açılış perdesi sayfada değil kabukta.** Sayfa, giriş animasyonu
  süresince `filter` taşıyan bir sarmalayıcının içinde ve `filter`
  `position: fixed` için yeni kapsayıcı blok kuruyor: perde ekranı değil
  yalnız içerik alanını örtüyordu.
- **Koyu temada bant zeminden AÇIK** (kavrulmuş karamel `#4A321D`). Açık
  temadaki gibi en koyu öğe olsaydı koyu kartların arasında kayboluyordu.
- **Uyarılar bandın içinde.** Videoda bantta yalnız başlık ve düğme var;
  burada "bir sorun var mı?" sorusunun cevabı (kritik ürün, başarısız iş)
  bantta hap olarak duruyor, çünkü panelin ilk okunan yeri orası.

### Doğrulama

Başsız Chromium'da 80 ms aralıklarla kare kaydıyla görüldü: perde → yazı
söner → logo raya kayar → dairesel açılma → sayılar perde açıldıktan sonra
sayar → çubuklar büyür. İkinci ziyarette perde yok; `prefers-reduced-motion`
açıkken perde yok, sayılar doğrudan. Gerçek sayı (`.sayac-gercek`) her an
DOM'da doğru; testler onu okuyor.

**Uygulama içi tarayıcı panesi bu ölçümde işe yaramıyor:** orada
`requestAnimationFrame` yalnız ekran görüntüsü alınırken ilerliyor; hem
React'in akışla gelen içeriği açması hem `motion` animasyonları kareye
bağlı olduğu için sayfa "takılmış" görünüyor. Zamanlamayı başsız
Chromium'la ölçün.

Bu belge önceki tasarım kurallarının (`PROJECT_BRAIN.md` §13,
`DECISIONS.md` `UX-*`, `design/*.dc.html`) **yerine geçiyor**. Kullanıcı
2026-12-12'de yeni yön için eski kararların bağlayıcı olmadığını söyledi.

## Kaynak

`referans/` kareleri, 5,7 saniyelik dikey bir tanıtım
videosundan ffmpeg ile çıkarıldı (720×1280, 30 fps, 169 kare). Kaynağı ve
kullanım izni belgelenmediği için kareler depoda tutulmuyor
(`feature/tasarim-v2-temel`, 2026-12-16); tablo yalnız ne gösterdiklerini anlatıyor. Panel
demosu y=445–835 bandında. Kare tabakaları her geçişi 30 fps'te kare kare
gösteriyor:

| Dosya | Ne |
|---|---|
| `00-tam-kare-kod.png` | Videonun altındaki kod: `motion.div whileHover={{ y: -5 }}`, `glass-card` |
| `01-ana-panel.png` | Ana panel: kenar çubuğu, koyu üst bant, cam kartlar |
| `02-profil.png` | Profil: koyu kapak bandı, 4'lü sayı kartı, sütun grafik |
| `03-kaydedilenler.png` | Kart ızgarası + sağda koleksiyon paneli |
| `a1-acilis-dairesel-acilma.png` | 0,5–1,4 s: logo → dairesel açılma |
| `a2-sayfa-gecisi.png` | 2,75–3,35 s: panel → profil geçişi |
| `a3-kademeli-kart-girisi.png` | 4,2–4,8 s: profil → kaydedilenler, kademeli giriş |

**Yerleşim, cam ve hareket videodan alındı. Renkler alınmadı.** Ayrıntı
aşağıda, "Renk".

## Renk — "Kraft"

Video mint–şeftali tonlu bir panel gösteriyor. Depo için karton, kraft
kağıt ve ahşap palet çağrışımı daha doğru: **koyu espresso iskelet, krem
ve beyaz cam kartlar, karamel vurgu.** Videodaki rol → ton eşlemesi
korundu, yalnızca tonlar değişti:

| Rol | Videoda | v2 |
|---|---|---|
| Kenar çubuğu, koyu bant | `#061918` koyu yeşil | `--espresso-900` `#2B1D14` |
| Aktif menü dairesi | `#B3F2E1` mint | `--karamel-200` `#E9C9A0` |
| Vurgu düğmesi ("Add member") | `#DF986D` şeftali | `--karamel-600` `#9C6332`, beyaz metin |
| Koyu bant üstünde italik vurgu | şeftali "better" | `--karamel-300` `#E2B07A` |
| Kart | `#FCFBFE` | `--cam-zemin` krem-beyaz %72 + bulanıklık |
| İç karo | `#ECEEEB` | `--krem-200` `#F3EBDF` |
| Sahne lekeleri | `#C4E0D6` / `#E2DACF` / `#C9D5D6` | karamel sisi / kum pembesi / adaçayı sisi |
| Açılış zemini | `#041615` + `#40655A` parıltı | `--espresso-950` + karamel parıltı |

Stok durum renkleri kahverengiyle karışmasın diye **ton olarak** ayrıldı:
yeşil (yeterli), hardal (düşük), tuğla (kritik), arduvaz (bilgi). "Düşük"
turuncuya değil hardala çekildi, çünkü turuncu karamel vurguyla karışırdı.

Tüm metin rolleri kart zemininde WCAG AA geçiyor. Hesap:
`metin` 15.27, `metin-ikincil` 6.46, `metin-soluk` 5.15, beyaz/karamel
düğme 4.95, durum metinleri 5.55–6.70.

## Cam efekti

Videodaki kartlar iki halde:

1. **İskelet:** yükleme sırasında yarı saydam, buzlu, içeriksiz
   (`--cam-zemin-iskelet`, %45).
2. **Dolu:** neredeyse opak krem-beyaz (ölçülen `#FCFBFE`), arkadaki
   leke rengi yalnızca kenarlarda sızıyor.

Cam ancak **arkasında renk değişimi varsa** görünür. Bu yüzden `.sahne`
sınıfı üç radyal leke taşıyor; düz zeminde `backdrop-filter` hiçbir şey
yapmaz. Kartın üst kenarında 1 px beyaz iç parlama ve geniş, düşük
opaklıklı espresso gölgesi derinliği veriyor.

## Hareket

Kare sayımı 30 fps üzerinden (1 kare ≈ 33 ms).

| # | Animasyon | Ölçülen | Uygulama |
|---|---|---|---|
| H1 | **Açılış:** logo ortada parıltılı zeminde, "Team Workspace" yazısı söner | 0,5–0,8 s | opacity |
| H2 | Logo kenar çubuğundaki yerine kayar | ~9 kare ≈ 0,3 s | `layoutId` paylaşımlı öğe |
| H3 | **Dairesel açılma:** logodan nokta doğar, büyüyerek paneli açar | ~14 kare ≈ 0,47 s, yavaş başlayıp hızlanıyor | `clip-path: circle(0 at x y)` → `circle(150%)`, `--egri-giris` |
| H4 | Başlık harf harf belirir ("Work's al…") | harf başına ~1 kare | `--kademe-harf`, her harf opacity + blur + y |
| H5 | **Sayı sayma:** `00,0h` → `10,4h`, `49 83` hanelerin dikey yuvarlanması | ~0,7 s | sayaç; tamsayılarda hane yuvarlama (odometre) |
| H6 | **Sayfa çıkışı:** içerik solar ve buzlanır, kenar çubuğu yerinde kalır | ~6 kare ≈ 0,2 s | opacity + `filter: blur` |
| H7 | **Sayfa girişi:** önce koyu bant ve iskelet kartlar, sonra içerik | ~0,35 s + içerik | iki aşamalı |
| H8 | **Kademeli kart girişi:** kartlar soldan sağa, satır satır | kart başına ~2 kare ≈ 60 ms | `--kademe-kart`, opacity + scale 0.96 + blur |
| H9 | Yan panel önce boş cam olarak gelir, satırları sonra dolar | — | H7 ile aynı iki aşama |
| H10 | İlerleme çubukları ve sütun grafik dolar | — | `scaleX` / `scaleY`, `transform-origin` başlangıçta |
| H11 | **Aktif menü göstergesi** bir ikondan ötekine kayar, sağda küçük çentik | — | `layoutId` + yay (spring) |
| H12 | Kenar çubuğu ikonunda ipucu balonu ("Saved", "Cloud") | — | `--sure-kisa` |
| H13 | Kart üzerine gelince 5 px yükselir | kodda `whileHover={{ y: -5 }}` | gölge `--cam-golge-uzerinde`'ye geçer |

`prefers-reduced-motion` açıksa süreler sıfırlanır, içerik doğrudan
görünür.

## Kütüphane

Videodaki kod `framer-motion` kullanıyor. Paketin güncel adı `motion`
(`motion/react`). H2 ve H11 için gereken paylaşımlı yerleşim animasyonu
(`layoutId`) ve H6/H7 için gereken çıkış animasyonu (`AnimatePresence`)
CSS ile temiz yapılamıyor; bu yüzden **`motion` eklenecek.** Geri
kalanlar (cam, H3, H10, H12, H13) CSS ile yapılabilir.

Henüz kurulmadı; pilot sayfada eklenecek.

## Yazı tipi

Videodaki yüz geometrik bir grotesk (tahmin, görüntüden kesin
bilinemez), vurgu kelimesi italik serif. Öneri: gövde için Türkçe
karakter desteği tam bir grotesk, vurgu için italik serif. Pilotta
karar verilecek.

## Açık sorular

- Pilot sayfa: `/panel` videodaki ana panelle birebir örtüşüyor, ilk aday.
- Koyu tema: video yalnızca açık temayı gösteriyor. Kraft paletin koyu
  karşılığı pilot oturduktan sonra.
