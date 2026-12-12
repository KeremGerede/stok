import type { Metadata } from 'next'
import { IBM_Plex_Mono, IBM_Plex_Sans, Instrument_Serif, Outfit } from 'next/font/google'
import { ACILIS_BETIK } from '@/components/acilis-betik'
import { readTheme } from '@/server/theme'
import './globals.css'

/**
 * ============================================================================
 * KÖK DÜZEN — T65
 *
 * YAZI TİPLERİ `next/font` İLE, CDN BAĞLANTISIYLA DEĞİL. Üç sebep:
 *   1. Dosyalar derleme anında indirilip kendi sunucumuzdan servis ediliyor;
 *      depo sunucusu LAN'da çalışırken dışarıya çıkmaya gerek kalmıyor.
 *   2. `display: swap` + ön yükleme, yüz değişirken düzen kaymasını önlüyor.
 *   3. Üçüncü taraf bir alan adına istek gitmiyor.
 *
 * `latin-ext` alt kümesi ZORUNLU: Türkçe'nin ğ ı İ ş ç ö ü harfleri temel
 * `latin` alt kümesinde YOK. Sadece `latin` istenirse tarayıcı o harfler
 * için yedek yüze düşer ve "Isıtıcı Şerit" iki farklı yazı tipiyle basılır.
 * ============================================================================
 */

const outfit = Outfit({
  subsets: ['latin', 'latin-ext'],
  variable: '--font-outfit',
  display: 'swap',
  weight: ['400', '500', '600', '700'],
})

const plexSans = IBM_Plex_Sans({
  subsets: ['latin', 'latin-ext'],
  variable: '--font-plex-sans',
  display: 'swap',
  weight: ['400', '500', '600', '700'],
})

const plexMono = IBM_Plex_Mono({
  subsets: ['latin', 'latin-ext'],
  variable: '--font-plex-mono',
  display: 'swap',
  weight: ['400', '500'],
})

// v2: koyu bandın vurgu kelimesi ("Depo bugün *sakin*"). Yalnız italik ve
// tek ağırlık indiriliyor; gövde metninde kullanılmıyor.
const instrument = Instrument_Serif({
  subsets: ['latin', 'latin-ext'],
  variable: '--font-instrument',
  display: 'swap',
  weight: '400',
  style: 'italic',
})

export const metadata: Metadata = {
  title: 'Stok Takip',
  description: 'Depo stok takip sistemi',
}

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  // Tema çerezden SUNUCUDA okunuyor: `data-theme` ilk baytta doğru geliyor,
  // sayfa hiçbir an yanlış temada görünmüyor (server/theme.ts).
  const theme = await readTheme()

  return (
    <html
      lang="tr"
      // Seçim yoksa nitelik HİÇ basılmıyor ve karar `prefers-color-scheme`e
      // kalıyor. Boş string basmak, "açık seçilmiş" ile karışırdı.
      data-theme={theme ?? undefined}
      // Açılış perdesinin "bu oturumda görüldü" bayrağını (`data-acilis`)
      // satır içi betik, React'ten ÖNCE yazıyor (components/acilis.tsx).
      // Bastırma yalnız bu öğenin NİTELİKLERİ için, alt ağaç denetleniyor.
      suppressHydrationWarning
      className={`${outfit.variable} ${plexSans.variable} ${plexMono.variable} ${instrument.variable}`}
    >
      <body>
        {/* Açılış perdesinin oturum bayrağı; perdeden önce ayrıştırılmalı.
            İçerik derleme anında sabit bir dizge, kullanıcı verisi taşımıyor;
            enjeksiyon yüzeyi yok. React `<script>` çocuğunu metin olarak
            kaçırdığı için başka yolu da yok. Bir gün CSP eklenirse bu betik
            nonce ister; nonce'suz engellenirse perde yalnız ilk karede
            görünmez, `acilis.tsx` bayrağı kendisi kurup devam ediyor. */}
        {/* biome-ignore lint/security/noDangerouslySetInnerHtml: sabit betik, yukarıda */}
        <script dangerouslySetInnerHTML={{ __html: ACILIS_BETIK }} />
        {children}
      </body>
    </html>
  )
}
