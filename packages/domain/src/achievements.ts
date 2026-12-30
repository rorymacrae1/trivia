import type { Difficulty } from './question'
import { computeStreakRecord } from './stats/streak'
import { QUESTIONS_PER_ROUND, type RoundMode, type RoundTiming } from './round/types'

/**
 * Achievements (ADR-0045). Ids are stored for each player, so an id never changes or gets a new meaning, and the
 * thresholds below are fixed: they don't follow the verdicts or the category list. Reward what a player knew or tried,
 * never time spent in a round, and nothing for sharing, signing in or paying.
 */
export const ACHIEVEMENTS = [
  {
    id: 'off-the-mark',
    group: 'start',
    name: 'Off the mark',
    how: 'Finish your first round',
    message: 'Your first round is done.',
  },
  {
    id: 'daily-triple',
    group: 'start',
    name: 'Daily Triple',
    how: 'Finish Easy, Medium and Hard on the same Daily',
    message: 'Easy, Medium and Hard, all in one day.',
  },
  {
    id: 'branching-out',
    group: 'start',
    name: 'Branching out',
    how: 'Score in 5 different categories',
    message: "You've scored in five categories.",
  },
  {
    id: 'all-rounder',
    group: 'start',
    name: 'All-rounder',
    how: 'Score in all 13 categories',
    message: "Thirteen categories, and you've scored in every one.",
  },
  {
    id: 'top-of-the-list',
    group: 'answers',
    name: 'Top of the list',
    how: 'Find a #1 answer',
    message: 'You found the number one.',
  },
  {
    id: 'ten-pointer',
    group: 'answers',
    name: 'Ten-pointer',
    how: 'Find a #10 answer',
    message: 'Number ten is the hardest to find, and worth the most.',
  },
  {
    id: 'all-ten-strands',
    group: 'answers',
    name: 'All ten strands',
    how: 'Find an answer at every place from #1 to #10, over any rounds',
    message: 'One of each, from #1 to #10.',
  },
  {
    id: 'hundred-up',
    group: 'answers',
    name: 'Hundred up',
    how: 'Find 100 Top 10 answers',
    message: "That's 100 Top 10 answers found.",
  },
  {
    id: 'thousand-club',
    group: 'answers',
    name: 'Thousand club',
    how: 'Find 1,000 Top 10 answers',
    message: 'A thousand Top 10 answers. Welcome to the club.',
  },
  {
    id: 'second-time-lucky',
    group: 'answers',
    name: 'Second time lucky',
    how: 'Score on a question you missed before',
    message: 'You missed this one before. Not this time.',
  },
  {
    id: 'six-for-six',
    group: 'rounds',
    name: 'Six for six',
    how: 'Score on all six questions in a round',
    message: 'Six questions, six scoring answers.',
  },
  {
    id: 'unstoppable',
    group: 'rounds',
    name: 'Unstoppable',
    how: 'Score on all six questions in 3 rounds in a row',
    message: 'Three rounds in a row, and every question scored.',
  },
  {
    id: 'consistent-genius',
    group: 'rounds',
    name: 'Consistent genius',
    how: 'Score on all six questions in 5 rounds in a row',
    message: 'Five rounds in a row, and every question scored.',
  },
  {
    id: 'easy-does-it',
    group: 'rounds',
    name: 'Easy does it',
    how: 'Score 33 or more on Easy',
    message: 'A brilliant Easy round.',
  },
  {
    id: 'happy-medium',
    group: 'rounds',
    name: 'Happy medium',
    how: 'Score 25 or more on Medium',
    message: 'A brilliant Medium round.',
  },
  {
    id: 'hard-to-beat',
    group: 'rounds',
    name: 'Hard to beat',
    how: 'Score 18 or more on Hard',
    message: 'A brilliant Hard round.',
  },
  {
    id: 'perfect-ten',
    group: 'rounds',
    name: 'Perfect ten',
    how: 'Find the #10 answer on all six questions',
    message: 'Six questions, and number ten on every one.',
  },
  {
    id: 'bounce-back',
    group: 'rounds',
    name: 'Bounce back',
    how: 'On Hard, win points after a miss takes your score to 0',
    message: 'Back to 0, and you still finished with points.',
  },
  {
    id: 'redemption',
    group: 'rounds',
    name: 'Redemption',
    how: 'Score on all six questions in the round after one that scored 0',
    message: 'From 0 to six for six.',
  },
  {
    id: 'high-five',
    group: 'days',
    name: 'High five',
    how: 'Play the Daily on 5 days',
    message: 'Five Dailies played.',
  },
  {
    id: 'regular',
    group: 'days',
    name: 'Regular',
    how: 'Play the Daily on 25 days',
    message: 'Twenty-five Dailies played.',
  },
  {
    id: 'old-hand',
    group: 'days',
    name: 'Old hand',
    how: 'Play the Daily on 100 days',
    message: 'One hundred Dailies played.',
  },
  {
    id: 'warming-up',
    group: 'days',
    name: 'Warming up',
    how: 'Reach a 3-day streak',
    message: 'A three-day streak.',
  },
  {
    id: 'on-a-roll',
    group: 'days',
    name: 'On a roll',
    how: 'Reach a 7-day streak',
    message: 'A seven-day streak.',
  },
  {
    id: 'blazing',
    group: 'days',
    name: 'Blazing',
    how: 'Reach a 14-day streak',
    message: 'A fourteen-day streak.',
  },
  {
    id: 'in-full-flow',
    group: 'days',
    name: 'In full flow',
    how: 'Reach a 30-day streak',
    message: 'A thirty-day streak.',
  },
  {
    id: 'inferno',
    group: 'days',
    name: 'Inferno',
    how: 'Reach a 60-day streak',
    message: 'A sixty-day streak.',
  },
  {
    id: 'eternal-flame',
    group: 'days',
    name: 'Eternal flame',
    how: 'Reach a 100-day streak',
    message: 'A hundred-day streak.',
  },
  {
    id: 'full-circle',
    group: 'days',
    name: 'Full circle',
    how: 'Reach a 365-day streak',
    message: 'A 365-day streak: once round the sun.',
  },
  {
    id: 'the-centurion',
    group: 'distance',
    name: 'The centurion',
    how: 'Score in 100 rounds',
    message: "You've scored in a hundred rounds.",
  },
  {
    id: 'tengle-veteran',
    group: 'distance',
    name: 'Tengle veteran',
    how: 'Score in 500 rounds',
    message: "You've scored in five hundred rounds.",
  },
  {
    id: 'tengle-immortal',
    group: 'distance',
    name: 'Tengle immortal',
    how: 'Score in 1,000 rounds',
    message: "You've scored in a thousand rounds.",
  },
  {
    id: 'the-challenger',
    group: 'league',
    name: 'The challenger',
    how: 'Finish a week in the league',
    message: 'Your first league week is done.',
  },
  {
    id: 'league-legend',
    group: 'league',
    name: 'League legend',
    how: 'Finish first in a league of 3 or more',
    message: 'First place for the week.',
  },
  {
    id: 'rising-star',
    group: 'league',
    name: 'Rising star',
    how: 'Go up a league 3 times in a row',
    message: 'Up, up and up again.',
  },
  {
    id: 'comeback',
    group: 'league',
    name: 'Comeback',
    how: 'Go up a league after going down',
    message: 'Down, and back up again.',
  },
  {
    id: 'tengle-champion',
    group: 'league',
    name: 'Tengle champion',
    how: 'Reach the Diamond league',
    message: 'The top league. There is nowhere higher to go.',
  },
] as const

export type Achievement = (typeof ACHIEVEMENTS)[number]
export type AchievementId = Achievement['id']

/** From the fewest holders to the most, as counted when each was scoped or else expected, to pick which of several to name. */
const RAREST_FIRST: readonly AchievementId[] = [
  'full-circle',
  'tengle-immortal',
  'tengle-champion',
  'perfect-ten',
  'thousand-club',
  'tengle-veteran',
  'eternal-flame',
  'inferno',
  'consistent-genius',
  'rising-star',
  'comeback',
  'old-hand',
  'the-centurion',
  'unstoppable',
  'in-full-flow',
  'league-legend',
  'blazing',
  'regular',
  'second-time-lucky',
  'hundred-up',
  'on-a-roll',
  'all-rounder',
  'all-ten-strands',
  'high-five',
  'the-challenger',
  'redemption',
  'bounce-back',
  'warming-up',
  'happy-medium',
  'hard-to-beat',
  'easy-does-it',
  'ten-pointer',
  'six-for-six',
  'daily-triple',
  'top-of-the-list',
  'branching-out',
  'off-the-mark',
]

export function rarestAchievement(ids: readonly AchievementId[]): AchievementId | undefined {
  return RAREST_FIRST.find((id) => ids.includes(id))
}

const BY_ID = new Map<string, Achievement>(ACHIEVEMENTS.map((a) => [a.id, a]))

/** Undefined for an id this build doesn't know: the server may be newer. */
export const achievementOf = (id: string): Achievement | undefined => BY_ID.get(id)

/** The categories at launch. A later one never makes All-rounder harder. */
const LAUNCH_CATEGORIES = [
  'geography',
  'science',
  'history',
  'film',
  'sport',
  'music',
  'literature',
  'television',
  'food-drink',
  'nature',
  'art',
  'technology',
  'business-economics',
]

/** From these scores a round is brilliant. */
const BRILLIANT: readonly { id: AchievementId; difficulty: Difficulty; score: number }[] = [
  { id: 'easy-does-it', difficulty: 'easy', score: 33 },
  { id: 'happy-medium', difficulty: 'medium', score: 25 },
  { id: 'hard-to-beat', difficulty: 'hard', score: 18 },
]

/** Totals over any rounds. Players see how far along these are. */
const TOTALS: readonly { id: AchievementId; target: number; of: (t: Tally) => number }[] = [
  { id: 'branching-out', target: 5, of: (t) => t.categories.size },
  {
    id: 'all-rounder',
    target: LAUNCH_CATEGORIES.length,
    of: (t) => LAUNCH_CATEGORIES.filter((c) => t.categories.has(c)).length,
  },
  { id: 'all-ten-strands', target: 10, of: (t) => t.ranks.size },
  { id: 'hundred-up', target: 100, of: (t) => t.hits },
  { id: 'thousand-club', target: 1000, of: (t) => t.hits },
  { id: 'high-five', target: 5, of: (t) => t.days.size },
  { id: 'regular', target: 25, of: (t) => t.days.size },
  { id: 'old-hand', target: 100, of: (t) => t.days.size },
  { id: 'the-centurion', target: 100, of: (t) => t.scoringRounds },
  { id: 'tengle-veteran', target: 500, of: (t) => t.scoringRounds },
  { id: 'tengle-immortal', target: 1000, of: (t) => t.scoringRounds },
]

/** Players never see how far along these are: "6 of 7" is a push to come back tomorrow. */
const STREAKS: readonly { id: AchievementId; days: number }[] = [
  { id: 'warming-up', days: 3 },
  { id: 'on-a-roll', days: 7 },
  { id: 'blazing', days: 14 },
  { id: 'in-full-flow', days: 30 },
  { id: 'inferno', days: 60 },
  { id: 'eternal-flame', days: 100 },
  { id: 'full-circle', days: 365 },
]

/** Rounds in a row with all six questions scored. No progress for these either: they start again after a miss. */
const RUNS: readonly { id: AchievementId; rounds: number }[] = [
  { id: 'unstoppable', rounds: 3 },
  { id: 'consistent-genius', rounds: 5 },
]

export interface AchievementAnswer {
  questionId: string
  categoryId: string
  /** The Top 10 place it scored; null for anything else, including no answer. */
  rank: number | null
  /** Points a miss on Hard took (ADR-0035). */
  lost: number
}

/** A finished round played here. Leave out imported rounds, whose answers and times came from the browser. */
export interface FinishedPlay {
  mode: RoundMode
  timing: RoundTiming
  difficulty: Difficulty | 'mixed'
  /** London date of a Daily or catch-up. */
  dateKey: string | null
  finishedAt: number
  score: number
  answers: readonly AchievementAnswer[]
}

interface Tally {
  categories: Set<string>
  ranks: Set<number>
  hits: number
  /** Rounds with a scoring answer: one opened and left adds nothing. */
  scoringRounds: number
  /** Latest rounds in a row with all six questions scored. */
  sixesInARow: number
  /** The round before scored 0. */
  afterZero: boolean
  missed: Set<string>
  /** Daily date → levels finished on the day. */
  days: Map<string, Set<string>>
}

const newTally = (): Tally => ({
  categories: new Set(),
  ranks: new Set(),
  hits: 0,
  scoringRounds: 0,
  sixesInARow: 0,
  afterZero: false,
  missed: new Set(),
  days: new Map(),
})

const counted = (plays: readonly FinishedPlay[]) =>
  plays.filter((p) => p.timing === 'timed').toSorted((a, b) => a.finishedAt - b.finishedAt)

/** Adds one round to the tally and returns what the round itself earned. */
function add(tally: Tally, play: FinishedPlay): AchievementId[] {
  const earned: AchievementId[] = ['off-the-mark']
  const scoring = play.answers.filter((a) => a.rank !== null)
  for (const a of scoring) {
    const rank = a.rank as number
    tally.hits++
    tally.ranks.add(rank)
    tally.categories.add(a.categoryId)
    if (rank === 1) earned.push('top-of-the-list')
    if (rank === 10) earned.push('ten-pointer')
    if (tally.missed.has(a.questionId)) earned.push('second-time-lucky')
  }
  for (const a of play.answers) if (a.rank === null) tally.missed.add(a.questionId)

  if (scoring.length > 0) tally.scoringRounds++
  const six = scoring.length === QUESTIONS_PER_ROUND
  tally.sixesInARow = six ? tally.sixesInARow + 1 : 0
  if (six) {
    earned.push('six-for-six')
    if (scoring.every((a) => a.rank === 10)) earned.push('perfect-ten')
    if (tally.afterZero) earned.push('redemption')
    for (const r of RUNS) if (tally.sixesInARow >= r.rounds) earned.push(r.id)
  }
  tally.afterZero = play.score === 0
  for (const b of BRILLIANT)
    if (play.difficulty === b.difficulty && play.score >= b.score) earned.push(b.id)
  // A miss takes the whole score, so points at the end were won after it.
  if (play.difficulty === 'hard' && play.score > 0 && play.answers.some((a) => a.lost > 0))
    earned.push('bounce-back')

  // Only a Daily played on its day counts for days and streaks, not a catch-up (ADR-0029).
  if (play.mode === 'daily' && play.dateKey !== null) {
    const levels = tally.days.get(play.dateKey) ?? new Set()
    tally.days.set(play.dateKey, levels.add(play.difficulty))
    if (levels.size === 3) earned.push('daily-triple')
  }
  for (const t of TOTALS) if (t.of(tally) >= t.target) earned.push(t.id)
  return earned
}

/**
 * When each streak was reached. Adding a streak up reads every day, so this looks for the day that did it instead of
 * adding up again after each one: that took a quarter of a second for a year of Dailies.
 * Days hardly ever finish out of order, so a longer list of days never has a shorter longest streak in practice.
 */
function streaksReached(plays: readonly FinishedPlay[]): [AchievementId, number][] {
  const days = new Map<string, number>()
  for (const p of plays)
    if (p.mode === 'daily' && p.dateKey !== null && !days.has(p.dateKey))
      days.set(p.dateKey, p.finishedAt)
  const order = [...days]
  const longestAfter = (count: number) =>
    computeStreakRecord(order.slice(0, count).map(([dateKey]) => dateKey)).longestLength
  const longest = longestAfter(order.length)
  return STREAKS.filter((s) => longest >= s.days).map((s) => {
    let low = s.days
    let high = order.length
    while (low < high) {
      const middle = Math.floor((low + high) / 2)
      if (longestAfter(middle) >= s.days) high = middle
      else low = middle + 1
    }
    return [s.id, order[low - 1]![1]]
  })
}

/** Everything a player's rounds have earned, with the finish time of the round that earned it. */
export function earnedAchievements(plays: readonly FinishedPlay[]): Map<AchievementId, number> {
  const earned = new Map<AchievementId, number>()
  const tally = newTally()
  const rounds = counted(plays)
  for (const play of rounds)
    for (const id of add(tally, play)) if (!earned.has(id)) earned.set(id, play.finishedAt)
  for (const [id, at] of streaksReached(rounds)) earned.set(id, at)
  return earned
}

export interface AchievementProgress {
  id: AchievementId
  current: number
  target: number
}

/** How far along each total is. Streaks are left out on purpose. */
export function achievementProgress(plays: readonly FinishedPlay[]): AchievementProgress[] {
  const tally = newTally()
  for (const play of counted(plays)) add(tally, play)
  return TOTALS.map(({ id, target, of }) => ({ id, current: Math.min(of(tally), target), target }))
}
