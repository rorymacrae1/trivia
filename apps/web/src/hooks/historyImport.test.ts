import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { ImportRequest } from '@t10/contracts'
import { LocalProgressRepository } from '../data/repositories/local'
import type { Api } from '../data/api/endpoints'
import { makeResult, T0 } from '../test/fixtures'
import { ApiHistoryImport, importBodies } from './historyImport'

const result = (i: number) =>
  makeResult(['hit', 'none'], {
    roundId: 'unl-mixed',
    startedAt: T0 + i * 1000,
    finishedAt: T0 + i * 1000 + 500,
  })

function fakeApi(
  answer: (body: ImportRequest) => { imported: number; already: number; rejected: number },
) {
  const importHistory = vi.fn(async (body: ImportRequest, ...rest: [key: string]) => {
    void rest
    const a = answer(body)
    return {
      received: body.results.length,
      imported: a.imported,
      alreadyImported: a.already,
      rejected: Array.from({ length: a.rejected }, (_, index) => ({
        index,
        roundId: 'x',
        reason: 'invalid' as const,
        detail: 'bad',
      })),
    }
  })
  return { api: { importHistory } as unknown as Api, importHistory }
}

beforeEach(() => window.localStorage.clear())

describe('importBodies', () => {
  it('keeps everything in one body when it fits, in order', () => {
    const rs = [result(1), result(2), result(3)]
    expect(importBodies(rs)).toEqual([{ format: 't10-local-v2', results: rs }])
  })

  it('splits at the byte limit without losing or reordering a result', () => {
    const rs = Array.from({ length: 7 }, (_, i) => result(i))
    const one = JSON.stringify({ format: 't10-local-v2', results: [rs[0]] }).length
    const bodies = importBodies(rs, one * 2)
    expect(bodies.length).toBeGreaterThan(1)
    expect(bodies.flatMap((b) => b.results)).toEqual(rs)
    for (const b of bodies) expect(JSON.stringify(b).length).toBeLessThanOrEqual(one * 2)
  })
})

describe('ApiHistoryImport', () => {
  const clock = { now: () => T0 + 99_000 }

  it('offers every local round once (history and Daily), and nothing after the import', async () => {
    const progress = new LocalProgressRepository()
    const daily = makeResult(['hit'], {
      roundId: 'daily-easy',
      mode: 'daily',
      difficulty: 'easy',
      dateKey: '2026-12-08',
      startedAt: T0,
      finishedAt: T0 + 500,
    })
    await progress.recordResult(daily)
    await progress.recordResult(result(5))
    const { api, importHistory } = fakeApi((b) => ({
      imported: b.results.length - 1,
      already: 1,
      rejected: 0,
    }))
    const importer = new ApiHistoryImport(api, progress, clock)
    expect(await importer.offer()).toBe(2)
    expect(await importer.run()).toEqual({ imported: 2, rejected: 0 })
    const [body, key] = importHistory.mock.calls[0] ?? []
    expect(body?.results.map((r) => r.roundId)).toEqual(['daily-easy', 'unl-mixed'])
    expect(key).toMatch(/^[0-9a-f-]{36}$/)
    expect(await progress.getImportMark()).toEqual({ at: T0 + 99_000, count: 2, declined: false })
    expect(await importer.offer()).toBe(0)
  })

  it('offers nothing without local rounds, and nothing once declined', async () => {
    const progress = new LocalProgressRepository()
    const importer = new ApiHistoryImport(
      fakeApi(() => ({ imported: 0, already: 0, rejected: 0 })).api,
      progress,
      clock,
    )
    expect(await importer.offer()).toBe(0)
    await progress.recordResult(result(1))
    expect(await importer.offer()).toBe(1)
    await importer.decline()
    expect(await importer.offer()).toBe(0)
    expect(await progress.getImportMark()).toMatchObject({ declined: true, count: 0 })
  })

  it('leaves the offer open when the server can’t be reached', async () => {
    const progress = new LocalProgressRepository()
    await progress.recordResult(result(1))
    const api = {
      importHistory: vi.fn(() => Promise.reject(new Error('offline'))),
    } as unknown as Api
    const importer = new ApiHistoryImport(api, progress, clock)
    await expect(importer.run()).rejects.toThrow('offline')
    expect(await importer.offer()).toBe(1)
  })
})
