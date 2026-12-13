#!/usr/bin/env node
/**
 * ============================================================================
 * DOCKER YEREL YIĞINI — TEK SEFERLİK KURULUM (`docker-compose.yml`, `kurulum`)
 *
 * `docker compose --profile uygulama up` her açılışta bunu web'den ÖNCE
 * koşturur; web bu servis başarıyla bitmeden başlamaz. Adımlar `pnpm demo` ile
 * aynı sırada ve aynı güvenlikle (scripts/demo.mjs):
 *
 *   1. AUTH_SECRET  volume'de yoksa rastgele üretilir, sonra hep o kullanılır.
 *   2. init         eklenti ve roller (idempotent).
 *   3. migrate      şema.
 *   4. seed         YALNIZ veritabanında hiç ürün yoksa. Seed defter dahil her
 *                   şeyi siler; dolu veritabanı sessizce sıfırlanmaz. Sayı
 *                   okunamazsa da veri VAR sayılır (demo.mjs ile aynı yön).
 *
 * NEDEN SIR VOLUME'DE, `.env`'DEN DEĞİL. Üretim imajı (`next start`) depodaki
 * örnek AUTH_SECRET ile açılmıyor (config.ts) ve geliştirme `.env`'i çoğu
 * kurulumda o örnek değeri taşıyor; ondan okunsaydı web her açılışta
 * düşerdi. Her `up`'ta yeni sır üretilseydi de her yeniden başlatmada bütün
 * oturumlar ve telefon token'ları geçersiz olurdu.
 *
 * NEDEN ROOT OLARAK BAŞLIYOR. Adlandırılmış volume imajda olmayan bir yola
 * bağlanınca root sahipliğinde açılıyor; `node` kullanıcısı sırrı oraya
 * yazamaz. Bu betik yalnız sır dosyasını yazıp sahipliğini `node`'a (1000)
 * veriyor; veritabanı adımlarının hepsi `node` kullanıcısıyla koşuyor.
 *
 * NEDEN `127.0.0.1` (compose: `network_mode: service:db`). Seed ve init
 * yalnız YEREL hedefe izin veriyor (packages/db/src/target.ts, T125/T187);
 * `db` adı uzak sayılır. Bu konteyner veritabanı konteynerinin ağ alanını
 * paylaştığı için `127.0.0.1:5432` gerçekten o veritabanı; koruma
 * gevşetilmedi, hedef gerçekten yerel.
 * ============================================================================
 */
import { spawnSync } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import { chownSync, existsSync, readFileSync, writeFileSync } from 'node:fs'

const SIR = '/sir/auth_secret'
const NODE_UID = 1000
const NODE_GID = 1000

function adim(metin) {
  console.log(`\n▶ ${metin}`)
}

function dur(metin) {
  console.error(`\n✗ ${metin}`)
  process.exit(1)
}

/** `node` kullanıcısıyla pnpm betiği. HOME root'ta kalırsa pnpm /root'a yazmaya kalkar. */
function pnpmDb(script, { yakala = false } = {}) {
  return spawnSync('pnpm', ['--filter', '@stok/db', 'run', script], {
    stdio: yakala ? ['ignore', 'pipe', 'inherit'] : 'inherit',
    encoding: 'utf8',
    uid: NODE_UID,
    gid: NODE_GID,
    env: { ...process.env, HOME: '/home/node' },
  })
}

adim('Oturum anahtarı (AUTH_SECRET)')
const mevcut = existsSync(SIR) ? readFileSync(SIR, 'utf8').trim() : ''
if (mevcut.length >= 32) {
  console.log('  volume\'deki anahtar kullanılıyor')
} else {
  writeFileSync(SIR, randomBytes(32).toString('base64url'), { mode: 0o400 })
  console.log('  yeni anahtar üretildi')
}
chownSync(SIR, NODE_UID, NODE_GID)

adim('Eklenti ve roller')
if (pnpmDb('init').status !== 0) dur('Veritabanı kurulumu başarısız (init).')

adim("Migration'lar")
if (pnpmDb('migrate').status !== 0) dur('Migration başarısız.')

adim('Örnek veri')
const sayim = pnpmDb('product-count', { yakala: true })
const urun = Number(String(sayim.stdout ?? '').trim().split(/\r?\n/).pop())
if (sayim.status !== 0 || !Number.isFinite(urun)) {
  console.log('  ürün sayısı okunamadı; örnek veri YÜKLENMEDİ (veri var sayıldı)')
} else if (urun > 0) {
  console.log(`  veritabanında ${urun} ürün var; örnek veri yüklenmedi, veriye dokunulmadı`)
} else if (pnpmDb('seed').status !== 0) {
  dur('Örnek veri yüklenemedi (seed).')
}

console.log('\n✓ Kurulum tamam; web başlıyor.')
