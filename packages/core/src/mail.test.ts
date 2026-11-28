import net from 'node:net'
import { inspect } from 'node:util'
import { AppError } from '@stok/shared'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createSmtpTransport } from './mail'

/**
 * T204: `MAIL_DELIVERY_FAILED` hatası alıcı adresi taşımamalı.
 *
 * Hata `logServerFault` ile log'a (mesaj + ayrıntı) ve `failJob` ile iş
 * satırına gidiyor; e-posta kişisel veri. Gerçek nodemailer, gerçek bir SMTP
 * diyaloğundan geçiyor: süreç içi küçük bir sunucu `red-` ile başlayan
 * alıcıya 550 dönüyor ve yanıtında adresi tekrar ediyor (gerçek sunucular da
 * ediyor). Ağa çıkılmıyor; adresler sahte (`.test`).
 */
function startServer(): Promise<net.Server> {
  const server = net.createServer((sock) => {
    let buf = ''
    let inData = false
    const send = (line: string) => sock.write(`${line}\r\n`)
    send('220 test ESMTP')
    sock.on('data', (chunk) => {
      buf += chunk.toString('latin1')
      while (true) {
        if (inData) {
          const end = buf.indexOf('\r\n.\r\n')
          if (end < 0) return
          buf = buf.slice(end + 5)
          inData = false
          send('250 queued')
          continue
        }
        const nl = buf.indexOf('\r\n')
        if (nl < 0) return
        const line = buf.slice(0, nl)
        buf = buf.slice(nl + 2)
        const cmd = line.toUpperCase()
        if (cmd.startsWith('EHLO')) send('250-test\r\n250 8BITMIME')
        else if (cmd.startsWith('HELO') || cmd.startsWith('MAIL FROM') || cmd === 'RSET') send('250 ok')
        else if (cmd.startsWith('RCPT TO')) send(line.includes('<red-') ? `550 no such user ${line.slice(8)}` : '250 ok')
        else if (cmd === 'DATA') {
          inData = true
          send('354 go')
        } else if (cmd === 'QUIT') {
          send('221 bye')
          sock.end()
        } else send('502 unknown')
      }
    })
  })
  return new Promise((resolve) => server.listen(0, '127.0.0.1', () => resolve(server)))
}

let server: net.Server
let url: string

beforeAll(async () => {
  server = await startServer()
  url = `smtp://127.0.0.1:${(server.address() as net.AddressInfo).port}?ignoreTLS=true`
})

afterAll(() => new Promise<void>((resolve) => server.close(() => resolve())))

async function failure(to: string): Promise<AppError> {
  const transport = createSmtpTransport(url, 'rapor@ornek.test')
  const err = await transport.send({ to, subject: 'Gün sonu', text: 'x' }).then(
    () => undefined,
    (e: unknown) => e,
  )
  expect(err).toBeInstanceOf(AppError)
  expect((err as AppError).code).toBe('MAIL_DELIVERY_FAILED')
  return err as AppError
}

describe('MAIL_DELIVERY_FAILED alıcı adresi taşımıyor (T204)', () => {
  it('alıcılardan biri reddedilince: yalnız sayı', async () => {
    const err = await failure('ok-yonetici@ornek.test, red-muhasebe@ornek.test')
    const written = `${err.message} ${inspect(err.details, { depth: 8 })}`
    expect(written).not.toContain('@ornek.test')
    expect(err.details.rejectedCount).toBe(1)
  })

  it('bütün alıcılar reddedilince: yalnız SMTP hata kodu', async () => {
    const err = await failure('red-yonetici@ornek.test')
    const written = `${err.message} ${inspect(err.details, { depth: 8 })}`
    expect(written).not.toContain('@ornek.test')
    expect(err.details.smtpCode).toBe('EENVELOPE')
  })
})
