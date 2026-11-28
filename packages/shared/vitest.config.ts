import { defineConfig } from 'vitest/config'

export default defineConfig({
  test: {
    // Yalnız kapsam ayarı için var: Vitest 4 varsayılanı raporda yalnız
    // testte yüklenen dosyaları gösteriyor, test edilmeyen dosya görünmezdi.
    // Testler saf (DB yok); paralellik ve izolasyon varsayılanda kalıyor.
    coverage: { include: ['src/**'] },
  },
})
