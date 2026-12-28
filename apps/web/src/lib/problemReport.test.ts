import { afterEach, describe, expect, it, vi } from 'vitest'
import { reportDevice, reportPage } from './problemReport'

afterEach(() => vi.restoreAllMocks())

describe('what goes with a problem report (ADR-0038)', () => {
  it.each([
    ['/', 'home'],
    ['/daily', 'daily'],
    ['/daily/2026-12-28/summary', 'daily'],
    ['/unlimited', 'play_more'],
    ['/play/3f0c/intro', 'round'],
    ['/play/3f0c', 'round'],
    ['/play/3f0c/results/17', 'results'],
    ['/constructor', 'other'],
    ['/beat/2026-12-28/1-2-3', 'other'],
  ])('%s is %s', (path, page) => expect(reportPage(path)).toBe(page))

  it.each([
    ['Mozilla/5.0 (iPhone; CPU iPhone OS 18_0)', 'iphone_ipad'],
    ['Mozilla/5.0 (Linux; Android 15)', 'android'],
    ['Mozilla/5.0 (Windows NT 10.0)', 'windows'],
    ['Mozilla/5.0 (Macintosh)', 'mac'],
    ['Mozilla/5.0 (X11; Linux)', 'other'],
  ])('%s is %s', (agent, device) => {
    vi.spyOn(navigator, 'userAgent', 'get').mockReturnValue(agent)
    expect(reportDevice()).toBe(device)
  })
})
