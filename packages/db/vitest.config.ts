import { defineConfig } from 'vitest/config'

export default defineConfig({
  test: {
    // Test veritabanını ana süreçte sıfırdan kuruyor: db/init/*.sql +
    // bütün migration'lar. Kurulumu YAML'a veya her test dosyasına
    // kopyalamak ikinci bir kaynak olurdu.
    globalSetup: ['./src/test/global-setup.ts'],
    // Kök .env'i test ÇALIŞANLARINDA da yükle: globalSetup ana süreçte
    // koşuyor, çalışanlar ayrı süreç.
    setupFiles: ['./src/test/setup-env.ts'],
    // Entegrasyon testleri gerçek bağlantı havuzu açıyor. Tek çalışan,
    // "too many connections" hatasını ve dosyalar arası sırayı belirsiz
    // bırakmayı önlüyor. Eşzamanlılık testleri (T12) kasten yarış
    // üretiyor; dosya bazında paralellik yanlış alarm verirdi.
    // `isolate: false` (Vitest 4'ün `singleFork` karşılığı) bilerek yok:
    // dosyalar modül durumunu (havuz, ortam) paylaşır, gizli sıra bağımlılığı doğardı.
    pool: 'forks',
    maxWorkers: 1,
    // Test edilmeyen dosyalar da raporda görünsün (Vitest 4 varsayılanı
    // yalnız yüklenenleri gösterir; görünmeyen boşluk tartışılmaz).
    coverage: { include: ['src/**'] },
    testTimeout: 30_000,
    hookTimeout: 60_000,
  },
})
