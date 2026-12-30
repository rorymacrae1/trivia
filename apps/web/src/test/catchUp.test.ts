import { beforeEach, describe, expect, it } from 'vitest'
import { buildShareText, catchUpDates, type RoundResult } from '@t10/domain'
import { LocalProgressRepository } from '../data/repositories/local'
import { LocalQuestionRepository } from '../data/repositories/localQuestions'
import { LocalViews } from '../data/views/local'
import { inspectRound, loadRound, startRound } from '../hooks/game'
import { parseRoundId } from '../lib/roundId'
import { makeResult } from './fixtures'

const NOW = Date.UTC(2026, 11, 20, 12)
const progress = new LocalProgressRepository()
const questions = new LocalQuestionRepository()
const s = { progress, questions, clock: { now: () => NOW } }
const views = new LocalViews(questions, progress)
const options = { categories: [], relaxed: false }
const result = (over: Partial<RoundResult>) =>
  makeResult(undefined, { difficulty: 'easy', startedAt: NOW, finishedAt: NOW + 1, ...over })

describe('catch-up on past Dailies (ADR-0029)', () => {
  beforeEach(() => window.localStorage.clear())

  it('is open for the last 3 days, newest first, across a month end', () => {
    expect(catchUpDates('2026-12-20')).toEqual(['2026-12-19', '2026-12-18', '2026-12-17'])
    expect(catchUpDates('2027-01-01')).toEqual(['2026-12-31', '2026-12-30', '2026-12-29'])
  })

  it.each([
    ['catchup-2026-12-19-hard', true],
    ['catchup-2026-02-30-hard', false],
    ['catchup-2026-12-19-mixed', false],
  ])('route id %s is valid: %s', (id, valid) => {
    expect(parseRoundId(id).valid).toBe(valid)
  })

  it("plays that day's own questions", async () => {
    expect(await startRound(s, 'catchup-2026-12-19-hard', options)).toBe(true)
    const loaded = await loadRound(s, 'catchup-2026-12-19-hard')
    if (loaded.kind !== 'playing') throw new Error(loaded.kind)
    expect(loaded.state.config).toMatchObject({ mode: 'catchup', dateKey: '2026-12-19' })
    const set = await questions.getDaily('2026-12-19')
    expect(loaded.state.config.questions.map((q) => q.id)).toEqual(set.rounds.hard.map((q) => q.id))
    // Its clock is running, so nothing else starts over it.
    expect(await inspectRound(s, 'unl-mixed')).toMatchObject({ kind: 'blocked' })
  })

  it.each(['catchup-2026-12-20-easy', 'catchup-2026-12-16-easy'])('%s is closed', async (id) => {
    expect(await inspectRound(s, id)).toEqual({ kind: 'unavailable' })
    expect(await startRound(s, id, options)).toBe(false)
  })

  it('is played once, whether on the day or since', async () => {
    await progress.recordResult(
      result({ roundId: 'daily-easy', mode: 'daily', dateKey: '2026-12-19' }),
    )
    await progress.recordResult(
      result({ roundId: 'catchup-2026-12-18-easy', mode: 'catchup', dateKey: '2026-12-18' }),
    )
    for (const id of ['catchup-2026-12-19-easy', 'catchup-2026-12-18-easy'])
      expect(await inspectRound(s, id)).toMatchObject({ kind: 'played', score: 30 })
    const days = await views.catchUp('2026-12-20')
    expect(days.map((d) => d.levels.map((l) => l.state))).toEqual([
      ['played', 'ready', 'ready'],
      ['played', 'ready', 'ready'],
      ['ready', 'ready', 'ready'],
    ])
  })

  it('never counts as a Daily or towards the streak, but is in the history', async () => {
    await progress.recordResult(
      result({ roundId: 'catchup-2026-12-19-easy', mode: 'catchup', dateKey: '2026-12-19' }),
    )
    const { stats, dailiesCompleted, history } = await views.stats('2026-12-20')
    expect(stats.daily).toMatchObject({ daysPlayed: 0, currentStreak: 0, longestStreak: 0 })
    expect(dailiesCompleted).toBe(0)
    expect(history[0]).toMatchObject({ mode: 'catchup', dateKey: '2026-12-19' })
  })

  it('says catch-up in the share text', () => {
    const text = buildShareText({
      kind: 'catchup-round',
      result: result({ mode: 'catchup', dateKey: '2026-12-19' }),
      url: 'https://example.com',
    })
    expect(text).toContain('Tengle Daily catch-up Easy, 19 Dec 2026')
  })
})
