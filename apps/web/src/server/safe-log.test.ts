import { readdirSync, readFileSync } from 'node:fs'
import { join, relative, sep } from 'node:path'
import { fileURLToPath } from 'node:url'
import { inspect } from 'node:util'
import { appDb, closeAppDb, pgErrorCode } from '@stok/db'
import { AppError } from '@stok/shared'
import { afterAll, afterEach, describe, expect, it, vi } from 'vitest'
import { errorQuery, safeErrorQuery } from './form'
import { errorResponse } from './http'
import { logUnexpected } from './safe-log'

/**
 * `console.error`'ın YAZDIĞI metin. `JSON.stringify` KULLANILMIYOR: bir
 * `Error`'ın mesajı ve `cause`'u numaralandırılamaz, JSON'a `{}` olarak
 * giriyor. İlk sürüm öyleydi ve `dogrula` ile ham hata geri konduğunda testin
 * YEŞİL kaldığı görüldü: sızıntıyı göremiyordu. `inspect` konsolun kendi biçimi.
 */
function logged(spy: { mock: { calls: unknown[][] } }): string {
  return spy.mock.calls
    .map((args) => args.map((a) => (typeof a === 'string' ? a : inspect(a, { depth: 8 }))).join(' '))
    .join('\n')
}

/**
 * T204: tedarikçi eylemlerinin beklenmeyen hata logu fiyat ve barkod taşımamalı.
 *
 * Hata, Drizzle'ın gerçek biçimini taklit ediyor: mesajda sorgu ve
 * parametreler, SQLSTATE `cause` zincirinde (pg-errors.ts). Veritabanı
 * sahte değil, yalnız hata nesnesi elle kuruluyor; sınanan şey loglayıcının
 * ne yazdığı.
 */
function drizzleLikeError(): Error {
  const pgError = Object.assign(new Error('new row violates check constraint'), {
    code: '23514',
    constraint_name: 'supplier_items_price_ck',
    detail: 'Failing row contains (…, 8691234567890, Kalem, 9.8765, TRY, …).',
  })
  return new Error(
    'Failed query: insert into supplier_items ...\nparams: [{"price":"9.8765","barcode":"8691234567890"}]',
    { cause: pgError },
  )
}

afterEach(() => {
  vi.restoreAllMocks()
})

describe('logUnexpected (T204)', () => {
  it('fiyat ve barkod loga gitmez; SQLSTATE ve constraint gider', () => {
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {})
    logUnexpected('supplier refresh', drizzleLikeError())

    const written = logged(spy)
    expect(written).not.toContain('9.8765')
    expect(written).not.toContain('8691234567890')
    expect(written).not.toContain('params')
    expect(written).toContain('23514')
    expect(written).toContain('supplier_items_price_ck')
    expect(written).toContain('supplier refresh')
  })

  it('Error olmayan değer de güvenle yazılır', () => {
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {})
    logUnexpected('supplier refresh', 'fiyat 9.8765')
    expect(logged(spy)).not.toContain('9.8765')
  })
})

describe('safeErrorQuery (T204, tedarikçi sayfa eylemleri)', () => {
  it('beklenmeyen hata: kullanıcıya genel kod, loga fiyat ve barkod gitmez', () => {
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {})
    const query = safeErrorQuery('supplier bind', drizzleLikeError())

    expect(new URLSearchParams(query).get('hata')).toBe('SERVER_ERROR')
    const written = logged(spy)
    expect(written).not.toContain('9.8765')
    expect(written).not.toContain('8691234567890')
    expect(written).toContain('23514')
  })

  it('iş kuralı hatası olduğu gibi geçer', () => {
    const query = safeErrorQuery('supplier create', new AppError('SUPPLIER_NAME_EXISTS', 'var'))
    expect(new URLSearchParams(query).get('hata')).toBe('SUPPLIER_NAME_EXISTS')
  })

  it('Next yönlendirmesi yutulmaz', () => {
    const redirect = Object.assign(new Error('NEXT_REDIRECT'), { digest: 'NEXT_REDIRECT;push;/x;303;' })
    expect(() => safeErrorQuery('supplier bind', redirect)).toThrow(redirect)
  })
})

/**
 * T204: öteki sayfaların form eylemleri (`errorQuery`) ve API uçları
 * (`errorResponse`) da beklenmeyen hatayı içeriğini dökmeden logluyor.
 *
 * Hata GERÇEK PostgreSQL'den geliyor (`stok_test_web`, Drizzle sarmalı):
 * sahte bir nesne, Drizzle ya da PostgreSQL hata biçimini değiştirdiğinde
 * yeşil kalırdı. Sorgudaki değerler sahte işaretleyiciler, gerçek veri değil.
 */
describe('gerçek PostgreSQL hatası loga değer taşımıyor (T204)', () => {
  const BARKOD = '8691234567890'
  const FIYAT = '9.8765'

  afterAll(async () => {
    await closeAppDb()
  })

  async function realDbError(): Promise<unknown> {
    const err = await appDb()
      .execute(`SELECT '${BARKOD}'::text AS barkod, '${FIYAT}'::int AS fiyat`)
      .then(
        () => undefined,
        (e: unknown) => e,
      )
    // Önkoşul: beklenen SQLSTATE üretildi ve ham hata değerleri taşıyor.
    // Taşımasaydı aşağıdaki "yok" iddiaları bir şey kanıtlamazdı.
    expect(pgErrorCode(err)).toBe('22P02')
    expect(inspect(err, { depth: 8 })).toContain(BARKOD)
    expect(inspect(err, { depth: 8 })).toContain(FIYAT)
    return err
  }

  function expectSafe(written: string, scope: string): void {
    expect(written).not.toContain(BARKOD)
    expect(written).not.toContain(FIYAT)
    expect(written).not.toContain('Failed query')
    expect(written).toContain('22P02')
    expect(written).toContain(`[${scope}]`)
  }

  it('errorQuery: kullanıcıya genel kod, loga yalnız SQLSTATE', async () => {
    const err = await realDbError()
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {})
    const query = errorQuery(err)

    expect(query).toBe('hata=SERVER_ERROR')
    expectSafe(logged(spy), 'form')
  })

  it('errorResponse: 500 gövdesi aynı, loga yalnız SQLSTATE', async () => {
    const err = await realDbError()
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {})
    const response = errorResponse(err)

    expect(response.status).toBe(500)
    expect(await response.json()).toEqual({ code: 'SERVER_ERROR', message: 'unexpected error' })
    expectSafe(logged(spy), 'unhandled')
  })
})

/**
 * T204: `console.error`'a ham hata veren yeni bir yol eklenmesin. Bugünkü
 * izinli çağrılar: güvenli özetin kendisi, `logServerFault` (yalnız
 * `AppError`; mesajı ve ayrıntısı uygulamanın yazdığı metin) ve başlangıç
 * yapılandırma hatası. Yeni bir çağrı gerekiyorsa `logUnexpected` kullanılır;
 * gerçekten gerekliyse bu liste gerekçesiyle güncellenir.
 */
describe('web kaynağında ham console.error yok (T204)', () => {
  const ALLOWED: Record<string, number> = {
    'server/safe-log.ts': 1,
    'server/form.ts': 1,
    'instrumentation.ts': 1,
  }

  it('console.error çağrıları yalnız izinli yerlerde', () => {
    const root = fileURLToPath(new URL('..', import.meta.url))
    const found: Record<string, number> = {}
    const walk = (dir: string): void => {
      for (const entry of readdirSync(dir, { withFileTypes: true })) {
        const path = join(dir, entry.name)
        if (entry.isDirectory()) {
          if (entry.name !== 'test') walk(path)
          continue
        }
        if (!/\.tsx?$/.test(entry.name) || /\.test\.tsx?$/.test(entry.name)) continue
        // Yorum satırları sayılmıyor: güvenli özetin açıklaması örnek olarak
        // `console.error(err)` yazıyor.
        const calls = readFileSync(path, 'utf8')
          .split('\n')
          .filter((line) => !/^\s*(\*|\/\/)/.test(line) && line.includes('console.error(')).length
        if (calls > 0) found[relative(root, path).split(sep).join('/')] = calls
      }
    }
    walk(root)
    expect(found).toEqual(ALLOWED)
  })
})
