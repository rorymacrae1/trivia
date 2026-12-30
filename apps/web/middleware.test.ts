// @vitest-environment node
import { readFileSync } from 'node:fs'
import { formatShareDate, levelList, parseScorecard } from '@t10/domain'
import { afterEach, describe, expect, it, vi } from 'vitest'
import middleware, { challengePreview, config } from './middleware'

const PAGE = readFileSync(new URL('./index.html', import.meta.url), 'utf8')
const SLOT = '1234567890'
const open = (init?: RequestInit) => middleware(new Request('https://tengle.app/daily', init))
const serve = (body: string, init: ResponseInit = { headers: { 'content-type': 'text/html' } }) =>
  vi.stubGlobal(
    'fetch',
    vi.fn(() => Promise.resolve(new Response(body, init))),
  )

it('imports nothing, because Vercel does not bundle it and a failed import takes every page down', () => {
  const source = readFileSync(new URL('./middleware.ts', import.meta.url), 'utf8')
  expect(source).not.toMatch(
    /^\s*(?:import|export)\b.*\bfrom\b|^\s*import\s*['"]|\b(?:import|require)\(/m,
  )
})

afterEach(() => {
  vi.unstubAllEnvs()
  vi.unstubAllGlobals()
})

describe('Pages with adverts switched on (ADR-0039)', () => {
  it.each(['', '  ', 'off', '"><script>'])(
    'leaves the page alone when the slot is %j',
    async (v) => {
      vi.stubEnv('ADSENSE_SLOT', v)
      serve(PAGE)
      expect(await open()).toBeUndefined()
      expect(fetch).not.toHaveBeenCalled()
    },
  )

  it('adds the slot, and one secret shared by the policy and every script, new each time', async () => {
    vi.stubEnv('ADSENSE_SLOT', SLOT)
    const nonces = new Set<string>()
    for (let i = 0; i < 2; i++) {
      serve(PAGE)
      const res = await open()
      const html = await res!.text()
      const nonce = /'nonce-([^']+)'/.exec(res!.headers.get('content-security-policy')!)![1]!
      nonces.add(nonce)
      expect(html).toContain(`<meta name="tengle-ad-slot" content="${SLOT}" />`)
      const scripts = html.match(/<script\b[^>]*>/g)!
      expect(scripts.length).toBeGreaterThan(0)
      for (const s of scripts) expect(s).toContain(`nonce="${nonce}"`)
      expect(res!.headers.get('cache-control')).toBe('private, no-store')
    }
    expect(nonces.size).toBe(2)
  })

  it('falls back to the ordinary page when it cannot read it, and never handles its own request', async () => {
    vi.stubEnv('ADSENSE_SLOT', SLOT)
    serve('sign in', { status: 401, headers: { 'content-type': 'text/html' } })
    expect(await open()).toBeUndefined()
    vi.stubGlobal(
      'fetch',
      vi.fn(() => Promise.reject(new Error('down'))),
    )
    expect(await open()).toBeUndefined()
    serve(PAGE)
    expect(await open({ headers: { 'x-tengle-plain-page': '1' } })).toBeUndefined()
    expect(await open({ method: 'HEAD' })).toBeUndefined()
  })

  it('runs for pages only', () => {
    const runs = new RegExp(`^${config.matcher}$`)
    for (const path of ['/', '/index.html', '/daily', '/play/daily-easy/results', '/privacy'])
      expect(path).toMatch(runs)
    for (const path of ['/api/v1/me', '/assets/index-a.js', '/sw.js', '/ads.txt', '/og.png'])
      expect(path).not.toMatch(runs)
  })
})

describe('What a chat shows for a challenge link (ADR-0043)', () => {
  const PATH = '/beat/2026-12-08/e23m27h15/4108t0t069207x07t500'
  const beat = (path = PATH) => middleware(new Request(`https://tengle.app${path}`))
  const PAGE_HEADERS = {
    'content-type': 'text/html',
    'content-security-policy': "default-src 'self'",
    etag: '"x"',
  }

  it('is the Scorecard, on a page that is otherwise the same', async () => {
    serve(PAGE, { headers: PAGE_HEADERS })
    const res = await beat()
    const html = await res!.text()
    const image = `https://tengle.app/api/v1/scorecards/2026-12-08/e23m27h15/4108t0t069207x07t500.png`
    expect(html).toContain('<meta property="og:title" content="Can you beat 65?" />')
    expect(html).toContain(`<meta property="og:image" content="${image}" />`)
    expect(html).toContain(`<meta name="twitter:image" content="${image}" />`)
    expect(html).not.toContain('/og.png')
    expect(html.replace(/<meta[^>]*>/g, '')).toBe(PAGE.replace(/<meta[^>]*>/g, ''))
    expect(res!.headers.get('content-security-policy')).toBe("default-src 'self'")
    expect(res!.headers.get('etag')).toBeNull()
  })

  it('is there with adverts on too', async () => {
    vi.stubEnv('ADSENSE_SLOT', SLOT)
    serve(PAGE)
    const html = await (await beat())!.text()
    expect(html).toContain('Can you beat 65?')
    expect(html).toContain('tengle-ad-slot')
  })

  it.each(['/beat/2026-12-08/e23', '/beat', '/beat/2026-12-08/e23/%3Cb%3E000', '/daily'])(
    'is the usual one for %s',
    async (path) => {
      serve(PAGE)
      expect(await beat(path)).toBeUndefined()
      expect(fetch).not.toHaveBeenCalled()
    },
  )

  it('reads an address exactly as the app does', () => {
    const months = Array.from({ length: 12 }, (_, i) => `2026-${String(i + 1).padStart(2, '0')}-15`)
    const dates = [
      ...months,
      '2026-12-08',
      '2028-02-29',
      '2026-02-29',
      '2026-13-01',
      '2026-9-1',
      'x',
      '2026-05-31',
    ]
    const codes = ['e23m27h15', 'e23', 'm0', 'h60', 'e61', 'e5h9', 'm1h2', 'h1e2', 'e', 'e023']
    const points = ['410', '4108t0', 'x07t500x', '4108t0t06920', '4108t0t069207x07t500', '4108tz']
    let cards = 0
    for (const d of dates)
      for (const c of codes)
        for (const p of points) {
          const card = parseScorecard(d, c, p)
          const preview = challengePreview(`https://tengle.app/beat/${d}/${c}/${p}`)
          if (!card) {
            expect(preview, `${d}/${c}/${p}`).toBeNull()
            continue
          }
          cards++
          const names = levelList(
            card.levels.flatMap((l) => (l.difficulty === 'mixed' ? [] : [l.difficulty])),
          )
          expect(preview?.['og:title']).toBe(`Can you beat ${card.total}?`)
          expect(preview?.['og:description']).toBe(
            `${names}, ${formatShareDate(d)}. Same questions, one attempt each.`,
          )
        }
    expect(cards).toBeGreaterThan(10)
  })

  it('names every tag the page has, so none is left with the old words', () => {
    for (const name of Object.keys(challengePreview(`https://tengle.app${PATH}`)!))
      expect(PAGE).toContain(`"${name}"`)
  })
})
