import type { PercentileHistory, ScoreDistribution } from '@t10/contracts'
import type {
  DailySummaryData,
  DistributionKey,
  Difficulty,
  Question,
  RoundMode,
  RoundResult,
  RoundTiming,
  Stats,
} from '@t10/domain'
import type { UnlimitedFilter } from '../repositories/types'

/**
 * What the screens read (plan M5f step 2): one shape per screen, filled from localStorage and the bundled
 * questions (`local`) or from /api/v1 (`api`). Gameplay writes still go through the repositories.
 */

export interface CategoryInfo {
  id: string
  label: string
}

export interface DailyView {
  dateKey: string
  summary: DailySummaryData
  /** Difficulties with a round in progress on the server. Local mode reads its active round itself: []. */
  playing: readonly Difficulty[]
  streak: { current: number; longest: number }
}

/** One row of the round history list. */
export interface HistoryRow {
  key: string
  mode: RoundMode
  difficulty: Difficulty | 'mixed'
  timing: RoundTiming
  score: number
  maxScore: number
  /** The day the row is filed under: the Daily date, else the London date it finished. */
  dateKey: string
  elapsedMs: number
  /** Results page, or null when the round's details are gone. */
  href: string | null
}

export interface StatsView {
  stats: Stats
  dailiesCompleted: number
  /** Newest first. May be only the first page: see `historyCursor`. */
  history: HistoryRow[]
  historyTotal: number
  /** Pass to `moreHistory` for the rest; null when `history` is everything. */
  historyCursor: string | null
  /** Where progress is kept: this browser's storage, or the guest account on the server. */
  scope: 'device' | 'account'
}

interface RevealAnswer {
  rank: number
  canonical: string
  value?: string | undefined
}

/** The parts of a question the results page reveals. A full `Question` fits. */
export interface RevealQuestion {
  id: string
  prompt: string
  rankHint: string
  ranking: Question['ranking']
  answers: readonly RevealAnswer[]
  extraAnswers: readonly RevealAnswer[]
  sources: readonly { title: string; url: string }[]
  explanation?: string | undefined
}

export interface RoundReveal {
  result: RoundResult
  /** In question order. */
  questions: RevealQuestion[]
  /** Daily rounds: the first difficulty not yet played on the round's date, else null. */
  nextDaily: Difficulty | null
}

export interface PlayerViews {
  categories(): Promise<CategoryInfo[]>
  countUnlimited(filter: UnlimitedFilter): Promise<number>
  daily(dateKey: string): Promise<DailyView>
  stats(today: string): Promise<StatsView>
  /**
   * Where the player placed among everyone who played that Daily (ADR-0017). Null when there is nothing to show:
   * local mode (scores never leave the device), or the server could not be reached.
   */
  distribution(date: string, difficulty: DistributionKey): Promise<ScoreDistribution | null>
  /** The player's placement on their final Daily days, newest first (ADR-0017 §9). Empty in local mode. */
  percentiles(): Promise<PercentileHistory['days']>
  moreHistory(cursor: string): Promise<{ rows: HistoryRow[]; cursor: string | null }>
  /**
   * A finished round with its answers. `routeId` is a route round id (`daily-easy`, `unl-mixed`) for the latest
   * such round, or, with `startedAt`, one particular round. In API mode it may also be the server round id.
   */
  reveal(routeId: string, startedAt: number | null): Promise<RoundReveal | null>
  /** Local: clears history, daily progress and seen ids. API: deletes the guest player and its data. */
  resetProgress(): Promise<void>
}
