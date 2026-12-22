/**
 * Which league weeks a person should look at before they count (ADR-0024 §3). Each rule is something a player could
 * just manage honestly, so a match holds the result for review and never punishes by itself. The numbers are
 * estimates, to be tuned once there are real weeks to compare.
 */

export type LeagueReviewReason = 'fast_answers' | 'near_perfect' | 'sudden_jump'

export interface ReviewAnswer {
  /** Milliseconds on the round's clock, which stops while an answer is revealed. */
  atMs: number
  input: string
  points: number
  /** Times the question was put off first: the player had longer to think than the clock shows. */
  skips: number
}

/** Daily rounds added up over some days. */
export interface ReviewTotals {
  rounds: number
  points: number
}

export interface ReviewWeek {
  /** The answers given in each Daily round of the week. */
  rounds: readonly (readonly ReviewAnswer[])[]
  /** Daily totals (0–180) of the week. */
  dayTotals: readonly number[]
  /** The same player's Dailies before the week. */
  before: ReviewTotals
}

/** Nobody reads a question, thinks of an answer and sends it faster than this… */
const FASTEST_READ_MS = 1_000
/** …plus this for each letter typed. */
const FASTEST_LETTER_MS = 40
/** Of a round's six answers. One or two can be luck, or a slow connection delivering late. */
export const FAST_ANSWERS_TO_HOLD = 4
/** Of 180: at most ten points dropped over three rounds. */
export const NEAR_PERFECT_DAY = 170
/** A jump needs enough rounds on both sides to mean something: three full days, against five. */
const JUMP_ROUNDS = 9
const JUMP_ROUNDS_BEFORE = 15
/** Average points per round (of 60) the week must reach, and how many times the player's own average. */
const JUMP_AVERAGE = 40
const JUMP_TIMES = 2

/** Scoring answers sent sooner after the one before than a person could. */
export function fastAnswers(round: readonly ReviewAnswer[]): number {
  let last = 0
  let fast = 0
  for (const a of [...round].sort((x, y) => x.atMs - y.atMs)) {
    const took = a.atMs - last
    last = a.atMs
    if (
      a.points > 0 &&
      a.skips === 0 &&
      took < FASTEST_READ_MS + FASTEST_LETTER_MS * a.input.length
    )
      fast++
  }
  return fast
}

export function reviewReasons({ rounds, dayTotals, before }: ReviewWeek): LeagueReviewReason[] {
  const reasons: LeagueReviewReason[] = []
  if (rounds.some((r) => fastAnswers(r) >= FAST_ANSWERS_TO_HOLD)) reasons.push('fast_answers')
  if (dayTotals.some((t) => t >= NEAR_PERFECT_DAY)) reasons.push('near_perfect')
  if (rounds.length >= JUMP_ROUNDS && before.rounds >= JUMP_ROUNDS_BEFORE) {
    const average = dayTotals.reduce((sum, t) => sum + t, 0) / rounds.length
    if (average >= JUMP_AVERAGE && average >= (JUMP_TIMES * before.points) / before.rounds)
      reasons.push('sudden_jump')
  }
  return reasons
}
