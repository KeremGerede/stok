import { defineConfig } from 'vitest/config'

export default defineConfig({
  test: {
    globalSetup: ['./src/test/global-setup.ts'],
    setupFiles: ['./src/test/setup-env.ts'],
    // Entegrasyon testleri gerçek bağlantı havuzu açıyor. Tek çalışan,
    // "too many connections" hatasını ve dosyalar arası sırayı belirsiz
    // bırakmayı önlüyor. `isolate: false` bilerek yok: dosyalar modül
    // durumunu paylaşır, gizli sıra bağımlılığı doğardı.
    pool: 'forks',
    maxWorkers: 1,
    // Test edilmeyen dosyalar da raporda görünsün (Vitest 4 varsayılanı
    // yalnız yüklenenleri gösterir).
    coverage: { include: ['src/**'] },
    testTimeout: 30_000,
    hookTimeout: 60_000,
  },
})
