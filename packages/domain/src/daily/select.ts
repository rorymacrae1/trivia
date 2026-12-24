import { fnv1a, mulberry32, shuffled } from '../clock'
import { isDateKey } from '../dateKey'
import { DIFFICULTIES, type Difficulty, type Question, type VerificationStatus } from '../question'

export const DAILY_SALT = 't10-daily-v1'
export const DAILY_ROUND_SIZE = 6

export type DailyRounds<T> = Record<Difficulty, T[]>
/** Committed, append-only map of date key to question refs (ADR-0007 §4). */
export type DailySchedule = Readonly<Record<string, DailyRounds<{ id: string }>>>

export interface DailySet {
  dateKey: string
  source: 'schedule' | 'fallback'
  rounds: DailyRounds<Question>
}

export interface DailySelectOptions {
  size?: number
  /** Ids to avoid (e.g. the last 60 days). Relaxed automatically when the pool is too small. */
  exclude?: ReadonlySet<string>
  /** Eligible statuses. ADR-0001 says `verified` only. */
  statuses?: readonly VerificationStatus[]
}

/** Easy has its own questions; Medium and Hard share the rest (ADR-0032). */
export type DailyPool = 'easy' | 'other'
export const dailyPoolOf = (difficulty: Difficulty): DailyPool =>
  difficulty === 'easy' ? 'easy' : 'other'

function rngFor(dateKey: string, difficulty: Difficulty, stage: string) {
  return mulberry32(fnv1a(`${DAILY_SALT}:${dateKey}:${difficulty}:${stage}`))
}

/** Adds up to `size` questions, preferring categories not yet in the round, in candidate order. */
function fillRound(round: Question[], candidates: readonly Question[], size: number): void {
  const taken = new Set(round.map((q) => q.id))
  const categories = new Set(round.map((q) => q.categoryId))
  for (const q of candidates) {
    if (round.length >= size) return
    if (taken.has(q.id) || categories.has(q.categoryId)) continue
    round.push(q)
    taken.add(q.id)
    categories.add(q.categoryId)
  }
  for (const q of candidates) {
    if (round.length >= size) return
    if (taken.has(q.id)) continue
    round.push(q)
    taken.add(q.id)
  }
}

/**
 * Deterministic selection for one date. Pure: same inputs give same ids regardless of bank order.
 *
 * ADR-0032: Easy draws from questions labelled easy; Medium and Hard share all the others, so they don't use
 * up Easy's. No question appears twice on a day. Each round takes unused questions first (distinct categories
 * where possible), then `exclude`d ones. Only a pool too small to fill its round borrows from the other pool,
 * and only a bank smaller than three rounds reuses a question from another round that day. A round never
 * contains the same question twice, so it can be shorter than `size` if the whole bank is.
 */
export function selectDailyIds(
  dateKey: string,
  questions: readonly Question[],
  options: DailySelectOptions = {},
): DailyRounds<string> {
  const size = options.size ?? DAILY_ROUND_SIZE
  const statuses = options.statuses ?? ['verified']
  const exclude = options.exclude ?? new Set<string>()
  const pool = questions
    .filter((q) => statuses.includes(q.verification.approvalStatus))
    .sort((a, b) => a.id.localeCompare(b.id))

  const rounds = { easy: [], medium: [], hard: [] } as DailyRounds<Question>
  const used = new Set<string>()
  const fill = (d: Difficulty, candidates: readonly Question[], stage: string) => {
    const order = shuffled(candidates, rngFor(dateKey, d, stage)).filter((q) => !used.has(q.id))
    // Fresh questions fill the round first (category spread among them); excluded ones only if still short.
    // One pass over both would let a category spread pull in an excluded question ahead of a fresh one.
    fillRound(
      rounds[d],
      order.filter((q) => !exclude.has(q.id)),
      size,
    )
    fillRound(
      rounds[d],
      order.filter((q) => exclude.has(q.id)),
      size,
    )
    rounds[d].forEach((q) => used.add(q.id))
  }

  // Every round takes from its own pool before any round borrows.
  for (const d of DIFFICULTIES) {
    fill(
      d,
      pool.filter((q) => dailyPoolOf(q.difficulty) === dailyPoolOf(d)),
      'own',
    )
  }
  for (const d of DIFFICULTIES) if (rounds[d].length < size) fill(d, pool, 'borrow')

  for (const d of DIFFICULTIES) {
    if (rounds[d].length >= size) continue
    fillRound(rounds[d], shuffled(pool, rngFor(dateKey, d, 'reuse')), size)
  }

  return {
    easy: rounds.easy.map((q) => q.id),
    medium: rounds.medium.map((q) => q.id),
    hard: rounds.hard.map((q) => q.id),
  }
}

/**
 * Looks the date up in the committed schedule; if it is missing or references unknown ids, runs the
 * same algorithm over the current pool and marks the result `fallback`. `questions` is the full bank
 * (retired questions included) so past schedule entries keep resolving.
 */
export function getDaily(
  dateKey: string,
  questions: readonly Question[],
  schedule: DailySchedule,
  options: DailySelectOptions = {},
): DailySet {
  if (!isDateKey(dateKey)) throw new Error(`Invalid date key: ${dateKey}`)
  const byId = new Map(questions.map((q) => [q.id, q]))
  const entry = schedule[dateKey]
  if (entry) {
    const resolve = (refs: readonly { id: string }[]) => refs.map((r) => byId.get(r.id))
    const rounds = {
      easy: resolve(entry.easy),
      medium: resolve(entry.medium),
      hard: resolve(entry.hard),
    }
    if (DIFFICULTIES.every((d) => rounds[d].every((q) => q !== undefined))) {
      return { dateKey, source: 'schedule', rounds: rounds as DailyRounds<Question> }
    }
  }
  const ids = selectDailyIds(dateKey, questions, options)
  const pick = (list: readonly string[]) => list.map((id) => byId.get(id) as Question)
  return {
    dateKey,
    source: 'fallback',
    rounds: { easy: pick(ids.easy), medium: pick(ids.medium), hard: pick(ids.hard) },
  }
}
