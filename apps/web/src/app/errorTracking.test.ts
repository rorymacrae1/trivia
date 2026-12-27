import type { ErrorEvent } from '@sentry/browser'
import { describe, expect, it, vi } from 'vitest'
import {
  createErrorReporter,
  isStaleChunkError,
  isWorthReporting,
  MAX_REPORTS,
  scrub,
  watchWindow,
} from './errorTracking'

const DSN = 'https://abc@o1.ingest.de.sentry.io/1'

describe('createErrorReporter (ADR-0023)', () => {
  it('fetches Sentry only when there is something to send, and once', async () => {
    const send = vi.fn()
    const open = vi.fn(async () => send)
    const report = createErrorReporter(DSN, open)
    report(new TypeError('Failed to fetch'))
    expect(open).not.toHaveBeenCalled()
    const a = new Error('a')
    const b = new Error('b')
    report(a)
    report(b)
    // React, the router and the window can each hand over the same one.
    report(a)
    await vi.waitFor(() => expect(send).toHaveBeenCalledTimes(2))
    expect(send.mock.calls).toEqual([[a], [b]])
    expect(open).toHaveBeenCalledOnce()
  })

  it('does nothing without a DSN', () => {
    const open = vi.fn(async () => vi.fn())
    createErrorReporter(undefined, open)(new Error('a'))
    expect(open).not.toHaveBeenCalled()
  })

  it('stops after ten in one visit', async () => {
    const send = vi.fn()
    const report = createErrorReporter(DSN, async () => send)
    for (let i = 0; i < MAX_REPORTS + 5; i++) report(new Error(`e${i}`))
    await vi.waitFor(() => expect(send).toHaveBeenCalledTimes(MAX_REPORTS))
  })

  it('tries again with the next error when Sentry could not be fetched', async () => {
    const send = vi.fn()
    const open = vi
      .fn<() => Promise<(e: unknown) => void>>()
      .mockRejectedValueOnce(new Error('blocked'))
      .mockResolvedValue(send)
    const report = createErrorReporter(DSN, open)
    report(new Error('a'))
    await new Promise((r) => setTimeout(r))
    report(new Error('b'))
    await vi.waitFor(() => expect(send).toHaveBeenCalledOnce())
  })

  it('hears errors nothing caught', () => {
    const report = vi.fn()
    watchWindow(report)
    const error = new Error('x')
    window.dispatchEvent(new window.ErrorEvent('error', { error }))
    window.dispatchEvent(Object.assign(new Event('unhandledrejection'), { reason: error }))
    expect(report.mock.calls).toEqual([[error], [error]])
  })
})

describe('what is sent', () => {
  it('keeps the route and browser, and drops ids, queries, referrer and user', () => {
    const event = {
      type: undefined,
      user: { ip_address: '1.2.3.4' },
      request: {
        url: 'https://t.app/play/01a29d17/results?signin=linked',
        headers: { 'User-Agent': 'Firefox', Referer: 'https://t.app/play/01a29d17' },
        query_string: 'signin=linked',
      },
    } as ErrorEvent
    expect(scrub(event)).toEqual({
      type: undefined,
      request: { url: 'https://t.app/play/:id/results', headers: { 'User-Agent': 'Firefox' } },
    })
  })

  it.each([
    [new TypeError("Cannot read properties of undefined (reading 'x')"), true],
    [new TypeError('Failed to fetch'), false],
    [new TypeError('Load failed'), false],
    [new TypeError('Failed to fetch dynamically imported module: /assets/a.js'), false],
    [Object.assign(new Error('x'), { stack: 'at chrome-extension://abc/a.js:1:1' }), false],
    ['a string', false],
    [undefined, false],
  ])('%s → %s', (error, expected) => {
    expect(isWorthReporting(error)).toBe(expected)
  })
})

describe('isStaleChunkError', () => {
  it.each([
    ['Failed to fetch dynamically imported module: /assets/a.js', true],
    ['error loading dynamically imported module', true],
    ['Importing a module script failed.', true],
    ['Unable to preload CSS for /assets/Stats-abc.css', true],
    ['Cannot read properties of undefined', false],
  ])('%s → %s', (message, expected) => {
    expect(isStaleChunkError(new TypeError(message))).toBe(expected)
  })

  it('is false for anything that is not an Error', () => {
    expect(isStaleChunkError('dynamically imported module')).toBe(false)
    expect(isStaleChunkError(null)).toBe(false)
  })
})
