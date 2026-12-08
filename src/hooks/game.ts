import {
  createRound,
  dateKeyFromInstant,
  resumeRound,
  roundReducer,
  toRoundResult,
  toSnapshot,
  QUESTIONS_PER_ROUND,
  type Difficulty,
  type ResumeOutcome,
  type RoundResult,
  type RoundSnapshot,
  type RoundState,
} from '../domain'
import type { UnlimitedFilter } from '../data/repositories/types'
import { parseRoundId } from '../lib/roundId'
import type { AppServices } from './useApp'

export type RoundInspection =
  | { kind: 'invalid' }
  | { kind: 'played'; result: RoundResult }
  | { kind: 'locked'; previous: Difficulty }
  /** Another Daily round is still running and must be finished first. */
  | { kind: 'blocked'; resumeId: string }
  | { kind: 'resume'; remainingMs: number | null }
  | { kind: 'ready' }

const DAILY_ORDER: readonly Difficulty[] = ['easy', 'medium', 'hard']

async function restore(s: AppServices, snapshot: RoundSnapshot): Promise<ResumeOutcome> {
  const questions = await s.questions.getQuestions(snapshot.questionIds)
  const now = s.clock.now()
  const { endsAt } = snapshot
  // A Daily round that ran out while away still scores the unsent draft (critique #6).
  if (
    snapshot.mode === 'daily' &&
    endsAt !== null &&
    now >= endsAt &&
    snapshot.records.length < questions.length
  ) {
    const early = resumeRound(snapshot, questions, endsAt - 1)
    if (early.kind === 'resumed') {
      return {
        kind: 'finalised',
        state: roundReducer(early.state, { type: 'EXPIRE', now: endsAt }),
      }
    }
  }
  return resumeRound(snapshot, questions, now)
}

export async function saveFinished(s: AppServices, state: RoundState): Promise<void> {
  const result = toRoundResult(state)
  if (result) await s.progress.recordResult(result)
}

/** Closes rounds whose deadline passed while the app was closed. */
export async function settleActive(s: AppServices): Promise<RoundSnapshot | null> {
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

export async function inspectRound(s: AppServices, roundId: string): Promise<RoundInspection> {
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
    if (active?.mode === 'daily') return { kind: 'blocked', resumeId: active.roundId }
    return { kind: 'ready' }
  }

  const difficulty = meta.difficulty as Difficulty
  const done = await s.progress.getDaily(dateKeyFromInstant(now))
  const result = done[difficulty]
  if (result) return { kind: 'played', result }
  if (active?.roundId === roundId) return resume(active)
  if (active?.mode === 'daily') return { kind: 'blocked', resumeId: active.roundId }
  const previous = DAILY_ORDER[DAILY_ORDER.indexOf(difficulty) - 1]
  if (previous && !done[previous]) return { kind: 'locked', previous }
  if (active) await s.progress.clearActive()
  return { kind: 'ready' }
}

export interface StartOptions {
  categories: readonly string[]
  relaxed: boolean
}

/** Creates and persists a running round. Returns false when it can't be started. */
export async function startRound(
  s: AppServices,
  roundId: string,
  options: StartOptions,
): Promise<boolean> {
  const status = await inspectRound(s, roundId)
  if (status.kind === 'resume') return true
  if (status.kind !== 'ready') return false
  const meta = parseRoundId(roundId)
  if (!meta.difficulty) return false
  const now = s.clock.now()

  let config
  if (meta.mode === 'daily') {
    const dateKey = dateKeyFromInstant(now)
    const set = await s.questions.getDaily(dateKey)
    const questions = set.rounds[meta.difficulty as Difficulty]
    config = {
      roundId,
      mode: 'daily' as const,
      dateKey,
      difficulty: meta.difficulty,
      timing: 'timed' as const,
      questions,
    }
  } else {
    const filter: UnlimitedFilter = { categories: options.categories, difficulty: meta.difficulty }
    const seen = new Set(await s.progress.loadSeen())
    const questions = await s.questions.pickUnlimited(filter, seen, QUESTIONS_PER_ROUND)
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
export async function loadRound(s: AppServices, roundId: string): Promise<LoadedRound> {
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

/** Setup always starts a fresh Unlimited round; a Daily round in progress is left alone. */
export async function discardUnlimited(s: AppServices): Promise<void> {
  const active = await s.progress.loadActive()
  if (active?.mode === 'unlimited') await s.progress.clearActive()
}
