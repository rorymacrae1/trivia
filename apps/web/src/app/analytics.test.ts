import { describe, expect, it } from 'vitest'
import { setUsageOn } from '../lib/usage'
import { analyticsUrl, beforeSend } from './analytics'

describe('analyticsUrl (ADR-0021)', () => {
  it.each([
    ['https://t.app/', 'https://t.app/'],
    ['https://t.app/daily', 'https://t.app/daily'],
    ['https://t.app/daily/2026-12-22/summary', 'https://t.app/daily/2026-12-22/summary'],
    ['https://t.app/stats?signin=linked', 'https://t.app/stats'],
    ['https://t.app/?account=signed-out#top', 'https://t.app/'],
    [
      'https://t.app/play/01a29d17-ce7e-725b-8e1c-1c410569c007/results',
      'https://t.app/play/:id/results',
    ],
    [
      'https://t.app/play/daily-easy/results/1766400000000',
      'https://t.app/play/:id/results/:startedAt',
    ],
    [
      'https://t.app/play/01a29d17-ce7e-725b-8e1c-1c410569c007/intro',
      'https://t.app/play/:id/intro',
    ],
    ['https://t.app/play/01a29d17-ce7e-725b-8e1c-1c410569c007', 'https://t.app/play/:id'],
    ['/play/unl-mixed?x=1', '/play/:id'],
    ['https://t.app/beat/2026-12-22/e34m21', 'https://t.app/beat/:challenge'],
  ])('%s → %s', (url, reported) => {
    expect(analyticsUrl(url)).toBe(reported)
  })

  it('keeps the rest of the event as it was', () => {
    expect(
      beforeSend({ type: 'pageview', url: 'https://t.app/play/abc/results', extra: 1 }),
    ).toEqual({ type: 'pageview', url: 'https://t.app/play/:id/results', extra: 1 })
  })
})

describe('beforeSend with counting off (ADR-0034)', () => {
  it('sends nothing', () => {
    setUsageOn(false)
    expect(beforeSend({ type: 'pageview', url: '/daily' })).toBeNull()
    setUsageOn(true)
    expect(beforeSend({ type: 'pageview', url: '/daily' })).toMatchObject({ url: '/daily' })
  })
})
