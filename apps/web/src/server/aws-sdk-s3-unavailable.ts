/**
 * ============================================================================
 * T268 — `@aws-sdk/client-s3` YER TUTUCUSU (derleme için; `next.config.ts`
 * `turbopack.resolveAlias` buraya yönlendiriyor).
 *
 * NEDEN VAR: exceljs, unzipper'ı içe aktarıyor; unzipper 0.12.5 (güvenlik
 * override'ı, `pnpm-workspace.yaml`) S3'ten arşiv okuyan `Open.s3_v3` işlevinin
 * İÇİNDE `require('@aws-sdk/client-s3')` çağırıyor ve paketi bağımlılık olarak
 * bildirmiyor. Turbopack o çağrıyı derlemede çözmek istiyor, bulamıyor ve
 * derleme duruyor. Bu uygulama S3 kullanmıyor ve o işlevi hiç çağırmıyor.
 *
 * NEDEN BOŞ DEĞİL: boş bir modülde `new HeadObjectCommand()` "is not a
 * constructor" diye, sebebi belli olmayan bir hata verirdi. Biri bir gün
 * `Open.s3_v3`'ü çağırırsa neyin eksik olduğunu bu hata söylüyor.
 *
 * AWS SDK'yı bağımlılık olarak eklemek seçilmedi: kullanılmayan büyük bir paket
 * üretim imajına ve denetim kapsamına girerdi.
 *
 * NE ZAMAN KALDIRILIR: `exceljs>unzipper` override'ı kalktığında ya da
 * unzipper bu paketi bağımlılık olarak bildirdiğinde. Uygulama gerçekten S3
 * kullanacaksa bu dosya ve alias silinir, gerçek paket eklenir.
 * ============================================================================
 */

const MESSAGE =
  '@aws-sdk/client-s3 bu uygulamada kurulu değil: derlemede bir yer tutucuya yönlendiriliyor (T268, next.config.ts). ' +
  'unzipper Open.s3_v3 kullanılacaksa gerçek paketi ekleyin ve alias ile bu dosyayı kaldırın.'

function unavailable(): never {
  throw new Error(MESSAGE)
}

export class GetObjectCommand {
  constructor() {
    unavailable()
  }
}

export class HeadObjectCommand {
  constructor() {
    unavailable()
  }
}
