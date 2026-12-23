import {
  catchUpDates,
  missedToRevisit,
  createRound,
  dailyKeyFromInstant,
  resumeRound,
  roundReducer,
  toRoundResult,
  toSnapshot,
  QUESTIONS_PER_ROUND,
  type Clock,
  type Difficulty,
  type ResumeOutcome,
  type RoundSnapshot,
  type RoundState,
} from '@t10/domain'
import type {
  ProgressRepository,
  QuestionRepository,
  UnlimitedFilter,
} from '../data/repositories/types'
import { parseRoundId } from '../lib/roundId'
import type { RoundInspection, StartOptions } from './rounds/types'

/** What the local round functions use. */
export interface LocalDeps {
  questions: QuestionRepository
  progress: ProgressRepository
  clock: Clock
}
type S = LocalDeps

async function restore(s: S, snapshot: RoundSnapshot): Promise<ResumeOutcome> {
  const questions = await s.questions.getQuestions(snapshot.questionIds)
  return resumeRound(snapshot, questions, s.clock.now())
}

export async function saveFinished(s: S, state: RoundState): Promise<void> {
  const result = toRoundResult(state)
  if (result) await s.progress.recordResult(result)
}

/** Closes rounds whose deadline passed while the app was closed. */
export async function settleActive(s: S): Promise<RoundSnapshot | null> {
  const active = await s.progress.loadActive()
  if (!active) return null
  const outcome = await restore(s, active)
  if (outcome.kind === 'finalised') {
    await saveFinished(s, outcome.state)
    return null
  }
  if (outcome.kind === 'resumed') return active
  await s.progress.clearActive()
  return null
}

export async function inspectRound(s: S, roundId: string): Promise<RoundInspection> {
  const meta = parseRoundId(roundId)
  if (!meta.valid || !meta.difficulty) return { kind: 'invalid' }
  const active = await settleActive(s)
  const now = s.clock.now()
  const resume = (a: RoundSnapshot): RoundInspection => ({
    kind: 'resume',
    remainingMs: a.endsAt === null ? null : Math.max(0, a.endsAt - now),
  })

  if (meta.mode === 'unlimited') {
    if (active?.roundId === roundId) return resume(active)
    if (active && active.mode !== 'unlimited') return { kind: 'blocked', resumeId: active.roundId }
    return { kind: 'ready' }
  }

  const difficulty = meta.difficulty as Difficulty
  const today = dailyKeyFromInstant(now)
  const done = await s.progress.getDaily(meta.catchUpDate ?? today)
  // A catch-up is also played once, whether on the day or since (ADR-0029).
  const result =
    done[difficulty] ?? (meta.catchUpDate ? await s.progress.getLatestResult(roundId) : null)
  if (result) {
    const { score, maxScore } = result
    return { kind: 'played', score, maxScore, dateKey: result.dateKey ?? null }
  }
  if (active?.roundId === roundId) return resume(active)
  if (meta.catchUpDate && !catchUpDates(today).includes(meta.catchUpDate))
    return { kind: 'unavailable' }
  if (active && active.mode !== 'unlimited') return { kind: 'blocked', resumeId: active.roundId }
  return { kind: 'ready' }
}

/** Creates and persists a running round. Returns false when it can't be started. */
export async function startRound(s: S, roundId: string, options: StartOptions): Promise<boolean> {
  const status = await inspectRound(s, roundId)
  if (status.kind === 'resume') return true
  if (status.kind !== 'ready') return false
  await s.progress.clearActive()
  const meta = parseRoundId(roundId)
  if (!meta.difficulty) return false
  const now = s.clock.now()

  let config
  if (meta.mode !== 'unlimited') {
    const dateKey = meta.catchUpDate ?? dailyKeyFromInstant(now)
    const set = await s.questions.getDaily(dateKey)
    const questions = set.rounds[meta.difficulty as Difficulty]
    config = {
      roundId,
      mode: meta.mode,
      dateKey,
      difficulty: meta.difficulty,
      timing: 'timed' as const,
      questions,
    }
  } else {
    const filter: UnlimitedFilter = { categories: options.categories, difficulty: meta.difficulty }
    const seen = new Set(await s.progress.loadSeen())
    const revisit = missedToRevisit(await s.progress.getLocalResults(), now)
    const questions = await s.questions.pickUnlimited(filter, seen, QUESTIONS_PER_ROUND, revisit)
    if (questions.length < QUESTIONS_PER_ROUND) return false
    await s.progress.addSeen(questions.map((q) => q.id))
    config = {
      roundId,
      mode: 'unlimited' as const,
      difficulty: meta.difficulty,
      timing: options.relaxed ? ('relaxed' as const) : ('timed' as const),
      questions,
    }
  }

  const started = roundReducer(createRound(config), { type: 'START', now })
  const snapshot = toSnapshot(started)
  if (!snapshot) return false
  await s.progress.saveActive(snapshot)
  return true
}

export type LoadedRound =
  { kind: 'playing'; state: RoundState } | { kind: 'finished' } | { kind: 'none' }

/** Restores the running round for the Gameplay screen. */
export async function loadRound(s: S, roundId: string): Promise<LoadedRound> {
  const active = await s.progress.loadActive()
  if (active?.roundId !== roundId) return { kind: 'none' }
  const outcome = await restore(s, active)
  if (outcome.kind === 'resumed') return { kind: 'playing', state: outcome.state }
  if (outcome.kind === 'finalised') {
    await saveFinished(s, outcome.state)
    return { kind: 'finished' }
  }
  await s.progress.clearActive()
  return { kind: 'none' }
}

/** Setup always starts a fresh Unlimited round; a Daily or catch-up round in progress is left alone. */
export async function discardUnlimited(s: S): Promise<void> {
  const active = await s.progress.loadActive()
  if (active?.mode === 'unlimited') await s.progress.clearActive()
}
