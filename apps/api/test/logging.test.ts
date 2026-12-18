import { describe, expect, it } from 'vitest'
import { buildApp } from '../src/app'
import { loadConfig } from '../src/platform/config'

function capture() {
  const lines: Record<string, unknown>[] = []
  return {
    lines,
    stream: { write: (msg: string) => void lines.push(JSON.parse(msg) as Record<string, unknown>) },
  }
}

describe('logging', () => {
  it('redacts cookies, authorization, set-cookie and answer text', async () => {
    const { lines, stream } = capture()
    const app = await buildApp({ config: loadConfig({ NODE_ENV: 'test' }), logStream: stream })
    app.log.info(
      {
        headers: {
          cookie: 'sid=abc',
          authorization: 'Bearer xyz',
          'set-cookie': 'sid=abc',
          'user-agent': 'vitest',
        },
        body: { type: 'SUBMIT', text: 'Paris' },
      },
      'probe',
    )
    await app.close()

    const probe = lines.find((l) => l.msg === 'probe')
    const raw = JSON.stringify(probe)
    expect(raw).not.toMatch(/sid=abc|Bearer xyz|Paris/)
    expect(probe).toMatchObject({
      headers: {
        cookie: '[redacted]',
        authorization: '[redacted]',
        'set-cookie': '[redacted]',
        'user-agent': 'vitest',
      },
      body: { type: 'SUBMIT', text: '[redacted]' },
    })
  })

  it('logs requests as JSON with a request id', async () => {
    const { lines, stream } = capture()
    const app = await buildApp({ config: loadConfig({ NODE_ENV: 'test' }), logStream: stream })
    const res = await app.inject({ method: 'GET', url: '/missing' })
    await app.close()

    const completed = lines.find((l) => l.msg === 'request completed')
    expect(completed).toMatchObject({
      reqId: res.headers['x-request-id'],
      res: { statusCode: 404 },
    })
  })
})
