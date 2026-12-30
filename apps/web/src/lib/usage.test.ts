import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('../data/source', () => ({ DATA_SOURCE: 'api' }))

const fetchMock = vi.fn<(url: string, init: RequestInit) => Promise<Response>>(
  async () => new Response(null),
)
const sent = () => fetchMock.mock.calls.map(([, init]) => JSON.parse(String(init.body)) as unknown)

/** A fresh page load: the module remembers one visit. */
async function load(path: string) {
  window.history.replaceState(null, '', path)
  vi.resetModules()
  const usage = await import('./usage')
  usage.readArrival()
  return usage
}

beforeEach(() => {
  fetchMock.mockClear()
  vi.stubGlobal('fetch', fetchMock)
  window.localStorage.clear()
})
afterEach(() => {
  vi.unstubAllGlobals()
  Reflect.deleteProperty(navigator, 'globalPrivacyControl')
  window.history.replaceState(null, '', '/')
})

describe('usage (ADR-0034)', () => {
  it('counts one visit and its first round, by how it started', async () => {
    const usage = await load('/?from=score&x=1#top')
    expect(window.location.href).toMatch(/\/\?x=1#top$/)
    usage.countVisit(false)
    usage.countVisit(true)
    usage.countPlayed()
    usage.countPlayed()
    expect(sent()).toEqual([
      { event: 'visit', detail: 'new_share' },
      { event: 'visit_played', detail: 'new_share' },
    ])
  })

  it('never sends the session cookie', async () => {
    const usage = await load('/daily?from=reminder')
    usage.countVisit(true)
    expect(sent()).toEqual([{ event: 'visit', detail: 'returning_reminder' }])
    expect(fetchMock.mock.calls[0]?.[1].credentials).toBe('omit')
  })

  it('knows a visit from a challenge link by its address (ADR-0036)', async () => {
    const usage = await load('/beat/2026-12-27/e34')
    usage.countVisit(false)
    expect(sent()).toEqual([{ event: 'visit', detail: 'new_challenge' }])
    expect(window.location.pathname).toBe('/beat/2026-12-27/e34')
  })

  it('takes an unknown source as any other visit', async () => {
    const usage = await load('/?from=someone@example.com')
    usage.countVisit(false)
    expect(sent()).toEqual([{ event: 'visit', detail: 'new_other' }])
  })

  it('counts the game when the round started before the visit was counted', async () => {
    const usage = await load('/play/daily-easy/intro')
    expect(usage.visitUncounted()).toBe(true)
    usage.countPlayed()
    expect(sent()).toEqual([])
    usage.countVisit(false)
    expect(usage.visitUncounted()).toBe(false)
    expect(sent()).toEqual([
      { event: 'visit', detail: 'new_other' },
      { event: 'visit_played', detail: 'new_other' },
    ])
  })

  it('does not count the return from sign-in as a visit', async () => {
    const usage = await load('/daily?signin=ok')
    usage.countVisit(true)
    usage.countPlayed()
    expect(sent()).toEqual([])
    expect(window.location.search).toBe('?signin=ok')
  })

  it('takes off the mark Facebook leaves on the address', async () => {
    await load('/daily?signin=linked#_=_')
    expect(window.location.href).toMatch(/\/daily\?signin=linked$/)
  })

  it('sends nothing once turned off, except a report the player chose to send', async () => {
    const usage = await load('/')
    usage.setUsageOn(false)
    usage.countVisit(false)
    usage.count({ event: 'score_shared', detail: 'text' })
    expect(sent()).toEqual([])
    usage.flagQuestion('q1')
    expect(sent()).toEqual([{ event: 'question_flagged', detail: 'q1' }])
  })

  it('is off for a browser that asks not to be tracked', async () => {
    Object.defineProperty(navigator, 'globalPrivacyControl', { value: true, configurable: true })
    const usage = await load('/')
    usage.countVisit(false)
    usage.setUsageOn(true)
    expect(usage.usageOn()).toBe(false)
    expect(sent()).toEqual([])
  })

  it('survives a failed request', async () => {
    fetchMock.mockRejectedValueOnce(new Error('offline'))
    const usage = await load('/')
    expect(() => usage.countVisit(false)).not.toThrow()
  })
})
