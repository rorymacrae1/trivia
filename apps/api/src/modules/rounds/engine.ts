import { createHash } from 'node:crypto'
import type { RoundActionRequest } from '@t10/contracts'
import {
  CHECK_WAIT_MAX_MS,
  PAUSED_MAX_MS,
  deadlineAt,
  droppedAtDeadline,
  endRest,
  missResets,
  matchAnswer,
  namesRevealed,
  restMaxMs,
  roundReducer,
  suggestionFor,
  waitingToStart,
  type AnswerResult,
  type HelpKind,
  type RoundHelp,
  type RoundReveal,
  type MatchVia,
  type Question,
  type QuestionSlot,
  type RoundState,
  type Suggestion,
} from '@t10/domain'
import type { round, roundAnswer } from './tables'

// Pure round engine for POST /rounds/:id/actions (ADR-0010 §3): the reducer decides, this module adds the
// server rules around it (stale position, deadline and grace) and maps RoundState to and from rows.

export type RoundRow = typeof round.$inferSelect
export type AnswerRow = typeof roundAnswer.$inferSelect

/** round_action.outcome. */
export type Outcome = 'applied' | 'grace' | 'rejected_late' | 'noop' | 'stale' | 'suggested'
export type ActionProblem = 'stale_position' | 'round_expired' | 'round_finished'

export interface Decision {
  state: RoundState
  outcome: Outcome
  /** Null → 200 with the new view; otherwise 409 with the view in `round`. */
  problem: ActionProblem | null
  /** The answer was not scored: this is said instead (ADR-0033). */
  suggestion?: Suggestion
}

const HELP_KINDS: readonly HelpKind[] = ['retry', 'time', 'clue']
const VIA: readonly MatchVia[] = ['exact', 'alias', 'fuzzy', 'shared']
const toVia = (v: string | null): MatchVia => VIA.find((x) => x === v) ?? 'exact'

function resultOf(row: AnswerRow, q: Question): AnswerResult {
  const input = row.input ?? ''
  switch (row.resultKind) {
    case 'ranked': {
      const entry = q.answers.find((a) => a.rank === row.matchedRank)
      if (!entry) throw new Error(`${q.id}: no ranked answer ${row.matchedRank}`)
      return { kind: 'ranked', rank: entry.rank, entry, via: toVia(row.via) }
    }
    case 'extra': {
      const entry = q.extraAnswers.find((a) => a.rank === row.matchedRank)
      if (!entry) throw new Error(`${q.id}: no extra answer ${row.matchedRank}`)
      return { kind: 'extra', rank: entry.rank, entry, via: toVia(row.via) }
    }
    case 'ambiguous': {
      // Candidates are not stored; matching is deterministic against the pinned version.
      const again = matchAnswer(input, q)
      return { kind: 'ambiguous', candidates: again.kind === 'ambiguous' ? again.candidates : [] }
    }
    default:
      return { kind: 'none' }
  }
}

/** The help a round used. The clue's letter is not stored: views read it from the pinned question. */
export function helpOf(r: Pick<RoundRow, 'helpKind' | 'helpPosition'>): RoundHelp | null {
  const kind = HELP_KINDS.find((k) => k === r.helpKind)
  return kind === undefined || r.helpPosition === null ? null : { kind, position: r.helpPosition }
}

/** The answer a round has had revealed, read from the pinned question. */
export function revealedIn(
  r: Pick<RoundRow, 'revealPosition' | 'revealRank'>,
  questions: readonly Question[],
): RoundReveal | null {
  if (r.revealPosition === null) return null
  const entry = questions[r.revealPosition]?.answers.find((a) => a.rank === r.revealRank)
  return {
    position: r.revealPosition,
    ...(entry && { answer: { rank: entry.rank, canonical: entry.canonical } }),
  }
}

/** Rebuilds the reducer state from the persisted round. The server never holds a draft. */
export function toState(
  r: RoundRow,
  questions: readonly Question[],
  answers: readonly AnswerRow[],
): RoundState {
  const slots = questions.map((q, i): QuestionSlot => {
    const a = answers.find((x) => x.position === i)
    if (!a) throw new Error(`round ${r.id}: no answer row ${i}`)
    const status = a.status === 'answered' || a.status === 'skipped' ? a.status : 'unanswered'
    return {
      status,
      skips: a.skips,
      lastSkipAtMs: a.lastSkipAtMs,
      ...(a.retried && { retried: true }),
      record:
        status === 'answered'
          ? {
              questionId: q.id,
              input: a.input ?? '',
              result: resultOf(a, q),
              points: a.points,
              ...(a.lost > 0 && { lost: a.lost }),
              atMs: a.atMs ?? 0,
              skips: a.skips,
            }
          : null,
    }
  })
  const endReason =
    r.endReason === 'completed' ||
    r.endReason === 'expired' ||
    r.endReason === 'ended' ||
    r.endReason === 'busted'
      ? r.endReason
      : null
  return {
    phase: r.status === 'playing' ? 'playing' : 'finished',
    config: {
      roundId: r.id,
      mode: r.mode === 'daily' || r.mode === 'catchup' ? r.mode : 'unlimited',
      ...(r.dailyDate !== null && { dateKey: r.dailyDate }),
      difficulty:
        r.difficulty === 'easy' || r.difficulty === 'medium' || r.difficulty === 'hard'
          ? r.difficulty
          : 'mixed',
      timing: r.timing === 'relaxed' ? 'relaxed' : 'timed',
      durationMs: r.durationMs,
      questions,
    },
    startedAt: r.startedAt.getTime(),
    endsAt: r.endsAt?.getTime() ?? null,
    pausedAt: r.pausedAt?.getTime() ?? null,
    pausedMs: r.pausedMs,
    finishedAt: r.finishedAt?.getTime() ?? null,
    endReason,
    slots,
    current: r.currentPosition,
    draft: '',
    help: helpOf(r),
    reveal: revealedIn(r, questions),
  }
}

/** The round_answer columns that play may change, for one slot. */
export function slotColumns(slot: QuestionSlot, answeredAt: Date) {
  const result = slot.record?.result
  return {
    status: slot.status,
    skips: slot.skips,
    lastSkipAtMs: slot.lastSkipAtMs,
    input: slot.record?.input ?? null,
    resultKind: result?.kind ?? null,
    matchedRank: result?.kind === 'ranked' || result?.kind === 'extra' ? result.rank : null,
    via: result?.kind === 'ranked' || result?.kind === 'extra' ? result.via : null,
    points: slot.record?.points ?? 0,
    lost: slot.record?.lost ?? 0,
    retried: slot.retried ?? false,
    atMs: slot.record?.atMs ?? null,
    answeredAt: slot.record ? answeredAt : null,
  }
}

/**
 * Reducer EXPIRE at the deadline: scores `draft` (if any) on the current question and finishes as expired.
 * A round can only pass its deadline during a rest once the rest has run its full `restMaxMs` (ADR-0010 §3a).
 */
export function expireAtDeadline(state: RoundState, draft?: string): RoundState {
  const rested = state.pausedAt === null ? state : endRest(state, state.pausedAt + restMaxMs(state))
  if (rested.endsAt === null) return state
  return roundReducer(rested, {
    type: 'EXPIRE',
    now: rested.endsAt,
    ...(draft !== undefined && { draft }),
  })
}

/** A Hard answer locked in during the grace period: scored at the deadline, where a miss still resets the score. */
function submitAtDeadline(state: RoundState, text: string): RoundState {
  const rested = state.pausedAt === null ? state : endRest(state, state.pausedAt + restMaxMs(state))
  if (rested.endsAt === null) return state
  return roundReducer(rested, { type: 'SUBMIT', text, now: rested.endsAt })
}

/** True when a timed, playing round is past its deadline (rest included) plus grace: nothing can score any more. */
export function isOverdue(
  state: Pick<RoundState, 'phase' | 'startedAt' | 'endsAt' | 'pausedAt'>,
  t: number,
  graceMs: number,
): boolean {
  const deadline = deadlineAt(state, t)
  return state.phase === 'playing' && deadline !== null && t > deadline + graceMs
}

const textOf = (req: RoundActionRequest): string =>
  req.type === 'SUBMIT' ? req.text.trim() : req.type === 'EXPIRE' ? (req.draft ?? '').trim() : ''

/**
 * ADR-0054: gives back the time an action spent getting here, which is the network's and not the player's. `at` is
 * the client's word, so it is held to `CHECK_WAIT_MAX_MS`, and never reaches back past `since` (the last action)
 * or into a rest that has already stopped the clock.
 */
function creditWait(
  state: RoundState,
  req: RoundActionRequest,
  t: number,
  since: number,
): RoundState {
  if (!('at' in req) || req.at === undefined || state.endsAt === null) return state
  const at = Date.parse(req.at)
  const rest = state.pausedAt === null ? 0 : Math.min(restMaxMs(state), t - state.pausedAt)
  const room = Math.max(0, PAUSED_MAX_MS - state.pausedMs - rest)
  const give = (ms: number) => Math.max(0, Math.min(ms, CHECK_WAIT_MAX_MS, room))
  if (req.type === 'CONTINUE' || req.type === 'RETRY') {
    // The result was on its way: the rest starts when it was shown.
    if (state.pausedAt === null || waitingToStart(state)) return state
    const late = give(Math.min(at, t) - state.pausedAt)
    return {
      ...state,
      pausedAt: state.pausedAt + late,
      pausedMs: state.pausedMs + late,
      endsAt: state.endsAt + late,
    }
  }
  const covered = state.pausedAt === null ? 0 : state.pausedAt + rest
  const back = give(t - Math.max(at, since, covered))
  return { ...state, pausedMs: state.pausedMs + back, endsAt: state.endsAt + back }
}

/**
 * ADR-0010 §3 steps 4–5. `t` is the server receive time; the client's clock never matters.
 * - finished round: EXPIRE on an expired round is 200 (idempotent end), anything else 409;
 * - past deadline + grace: EXPIRE(deadline) with no draft; 200 for EXPIRE, 409 `round_expired` otherwise;
 * - position ≠ current: 409 `stale_position`, nothing changes;
 * - (deadline, deadline + grace]: SUBMIT/EXPIRE with text → EXPIRE(deadline, text), scored once;
 *   anything else → EXPIRE(deadline) and as past grace;
 * - SUBMIT of the answer this question has revealed → nothing is scored (ADR-0055);
 * - SUBMIT with `suggest` that nearly fits → nothing is scored; only a running rest ends (ADR-0033);
 * - otherwise the reducer applies the action at `t` (a guarded no-op returns the same state). The reducer ends a
 *   running rest first (ADR-0010 §3a), so CONTINUE on a round that isn't resting is a no-op.
 */
export function decide(
  state: RoundState,
  req: RoundActionRequest,
  t: number,
  graceMs: number,
  /** Suggestions already made on the current question. */
  suggested = 0,
  /** When the last action arrived. */
  since = 0,
): Decision {
  if (state.phase !== 'playing') {
    const expired = state.endReason === 'expired'
    if (req.type === 'EXPIRE' && expired) return { state, outcome: 'noop', problem: null }
    return {
      state,
      outcome: expired ? 'rejected_late' : 'noop',
      problem: expired ? 'round_expired' : 'round_finished',
    }
  }
  const late = (next: RoundState): Decision =>
    req.type === 'EXPIRE'
      ? { state: next, outcome: 'applied', problem: null }
      : { state: next, outcome: 'rejected_late', problem: 'round_expired' }
  const credited = creditWait(state, req, t, since)
  if (isOverdue(credited, t, graceMs)) return late(expireAtDeadline(credited))
  if (req.type !== 'FINISH' && req.position !== state.current)
    return { state, outcome: 'stale', problem: 'stale_position' }
  return play(credited, req, t, suggested, late)
}

/** The action on a round that is still in time or within grace. */
function play(
  state: RoundState,
  req: RoundActionRequest,
  t: number,
  suggested: number,
  late: (next: RoundState) => Decision,
): Decision {
  const deadline = deadlineAt(state, t)
  if (deadline !== null && t > deadline) {
    const text = textOf(req)
    if ((req.type === 'SUBMIT' || req.type === 'EXPIRE') && text) {
      // Hard scores an answer the player locked in, never a half-typed one (ADR-0020).
      if (missResets(state.config)) {
        if (req.type === 'EXPIRE') return late(expireAtDeadline(state))
        if (req.suggest && droppedAtDeadline(state, text)) return late(expireAtDeadline(state))
        return { state: submitAtDeadline(state, text), outcome: 'grace', problem: null }
      }
      return { state: expireAtDeadline(state, text), outcome: 'grace', problem: null }
    }
    return late(expireAtDeadline(state))
  }
  if (req.type === 'SUBMIT' && (req.suggest || namesRevealed(state, req.text))) {
    const suggestion = suggestionFor(state, req.text, t, suggested)
    if (suggestion) {
      const rested = roundReducer(state, { type: 'CONTINUE', now: t })
      // The answer already shown doesn't count towards a question's suggestions.
      const unasked = rested === state ? 'noop' : 'applied'
      const outcome = suggestion.kind === 'revealed' ? unasked : 'suggested'
      return { state: rested, outcome, problem: null, suggestion }
    }
  }
  const next = roundReducer(state, toAction(req, t))
  return { state: next, outcome: next === state ? 'noop' : 'applied', problem: null }
}

function toAction(req: RoundActionRequest, now: number) {
  switch (req.type) {
    case 'SUBMIT':
      return { type: 'SUBMIT', text: req.text, now } as const
    case 'SKIP':
      return { type: 'SKIP', now } as const
    case 'GOTO':
      return { type: 'GOTO', index: req.target, now } as const
    case 'FINISH':
      return { type: 'FINISH', now } as const
    case 'CONTINUE':
      return { type: 'CONTINUE', now } as const
    case 'HELP':
      return { type: 'HELP', kind: req.kind, now } as const
    case 'RETRY':
      return { type: 'RETRY', now } as const
    case 'EXPIRE':
      return { type: 'EXPIRE', now, ...(req.draft !== undefined && { draft: req.draft }) } as const
  }
}

/** SHA-256 of the request with sorted keys, so a retry with reordered JSON is the same request. */
export function requestHash(req: RoundActionRequest): Buffer {
  const canonical = JSON.stringify(req, Object.keys(req).sort())
  return createHash('sha256').update(canonical).digest()
}

export interface StoredResponse {
  status: number
  body: unknown
}

/** Same key and body → the stored response; same key with another body → null (the caller answers 422). */
export function replayOf(
  stored: { requestHash: Buffer; response: unknown },
  hash: Buffer,
): StoredResponse | null {
  if (!stored.requestHash.equals(hash)) return null
  return stored.response as StoredResponse
}
