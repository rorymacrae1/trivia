// @vitest-environment node
import { readFileSync } from 'node:fs'
import { afterEach, describe, expect, it, vi } from 'vitest'
import middleware, { config } from './middleware'

const PAGE = readFileSync(new URL('./index.html', import.meta.url), 'utf8')
const SLOT = '1234567890'
const open = (init?: RequestInit) => middleware(new Request('https://tengle.app/daily', init))
const serve = (body: string, init: ResponseInit = { headers: { 'content-type': 'text/html' } }) =>
  vi.stubGlobal(
    'fetch',
    vi.fn(() => Promise.resolve(new Response(body, init))),
  )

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
