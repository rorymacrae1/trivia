import type {
  NameLeague,
  DayReveal,
  Features,
  LeagueView,
  PercentileHistory,
  PrivateLeague,
  PrivateLeagueList,
  ProblemReportRequest,
  ScoreDistribution,
  SignInMethod,
  SignInReturnTo,
} from '@t10/contracts'
import type {
  AchievementId,
  DailySummaryData,
  DistributionKey,
  Difficulty,
  MedalId,
  MedalTier,
  Question,
  RoundMode,
  RoundResult,
  RoundTiming,
  Stats,
} from '@t10/domain'
import type { UnlimitedFilter } from '../repositories/types'

/** Why a player couldn't get into a private league (ADR-0040). `gone`: a wrong code, or one that was replaced. */
export type PrivateLeagueRefusal = 'gone' | 'full' | 'too-many' | 'sign-in' | 'name-not-allowed'

export type InviteView =
  | { status: 'open' | 'full'; name: string; players: number }
  | { status: 'joined'; id: string }
  | { status: 'gone' }
  | { status: 'sign-in' }

export type EnterPrivateLeague =
  { ok: true; id: string } | { ok: false; reason: PrivateLeagueRefusal }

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
  /** `rested`: yesterday was missed and the streak carries over it (ADR-0044). */
  streak: { current: number; longest: number; rested?: boolean }
}

/** One level of a past Daily (ADR-0029). `score` is set once played, on the day or since. */
export interface CatchUpLevel {
  difficulty: Difficulty
  state: 'ready' | 'playing' | 'played' | 'unavailable'
  score: number | null
}

export interface CatchUpDay {
  dateKey: string
  levels: CatchUpLevel[]
}

/** Today's Daily, level by level: all the Daily page needs, without each question's points. */
export type DailyLevels = CatchUpDay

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
  categoryId: string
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

/** Who is playing, as far as signing in goes (ADR-0019). `name` is null before a first round. */
export interface AccountView {
  kind: 'none' | 'guest' | 'registered'
  /** Shown in the main league, and in the header. */
  name: string | null
  /** Shown in private leagues (ADR-0042). Absent from a server older than that. */
  privateName?: string | undefined
  /** The current Daily streak in days; 0 without one. */
  streak: number
  /** The ways this player can sign in; empty for a guest. */
  logins: readonly SignInMethod[]
}

/** Why a code wasn't sent or didn't sign the player in. */
export type EmailCodeProblem = 'wrong' | 'expired' | 'busy' | 'bot'

/** A new made-up name, or `busy`: too many in the last hour. Other failures (network, 5xx) throw. */
export type NameShuffle = { ok: true; name: string } | { ok: false; reason: 'busy' }

/**
 * A typed name saved, or why not (ADR-0041). `made-up-only`: too many of this player's names were reported. Other
 * failures (network, 5xx) throw.
 */
export type NameChoice =
  { ok: true; name: string } | { ok: false; reason: 'busy' | 'taken' | 'refused' | 'made-up-only' }

/** `busy`: too many reports for now. `bot`: the bot check failed. Other failures (network, 5xx) throw. */
export type ReportOutcome = { ok: true } | { ok: false; reason: 'busy' | 'bot' }

/** What a player has earned (ADR-0045). Achievements this build doesn't know are left out. */
export interface AchievementsView {
  /** Oldest first. `seen`: already shown to the player, on any device. */
  earned: { id: AchievementId; earnedAt: number; seen: boolean }[]
  /** Totals only, never streaks. */
  progress: Partial<Record<AchievementId, { current: number; target: number }>>
  /** Empty from an older server, which has none. */
  medals: MedalView[]
  /** The ones private leagues see beside the player's name (ADR-0048 §8). Absent from an older server. */
  shownMedals?: MedalId[]
}

/** How far a player has got with one medal (ADR-0048). */
export interface MedalView {
  id: MedalId
  count: number
  /** The highest tier earned. It stays, even if the count is later worked out lower. */
  tier: MedalTier | null
  /** When that tier was earned. Absent without one. */
  earnedAt?: number
  /** What to send to `achievementsSeen` for the tiers not shown to the player yet. */
  fresh: string[]
}

export interface PlayerViews {
  categories(): Promise<CategoryInfo[]>
  countUnlimited(filter: UnlimitedFilter): Promise<number>
  daily(dateKey: string): Promise<DailyView>
  /** Local mode reads its active round itself, so no level is `playing`. */
  dailyLevels(today: string): Promise<DailyLevels>
  /** What is already known of `dailyLevels`, to show while it loads. Null when nothing is, or it may be wrong. */
  knownDailyLevels(today: string): DailyLevels | null
  /** The past Dailies still open for catch-up, newest first (ADR-0029). */
  catchUp(today: string): Promise<CatchUpDay[]>
  stats(today: string): Promise<StatsView>
  /**
   * Where the player placed among everyone who played that Daily (ADR-0017). Null when there is nothing to show:
   * local mode (scores never leave the device), or the server could not be reached.
   */
  distribution(date: string, difficulty: DistributionKey): Promise<ScoreDistribution | null>
  /**
   * A closed day's most and fewest found answers (ADR-0026). Null in local mode and on failure; the server leaves its
   * fields null until the player finished that difficulty and enough people played.
   */
  dayReveal(date: string, difficulty: Difficulty): Promise<DayReveal | null>
  /** The player's placement on their final Daily days, newest first (ADR-0017 §9). Empty in local mode. */
  percentiles(): Promise<PercentileHistory['days']>
  moreHistory(cursor: string): Promise<{ rows: HistoryRow[]; cursor: string | null }>
  /**
   * A finished round with its answers. `routeId` is a route round id (`daily-easy`, `unl-mixed`) for the latest
   * such round, or, with `startedAt`, one particular round. In API mode it may also be the server round id.
   */
  reveal(routeId: string, startedAt: number | null): Promise<RoundReveal | null>
  /** What the server has switched on (ADR-0019). Everything is off in local mode or when it can't be reached. */
  features(): Promise<Features>
  /** Null when achievements are off, and in local mode. Throws when they can't be loaded. */
  achievements(): Promise<AchievementsView | null>
  /** They have been shown, so no screen announces them again. A failure is ignored: they are shown once more. */
  achievementsSeen(ids: readonly string[]): Promise<void>
  /** Replaces the medals private leagues see. Throws when it isn't saved. */
  showMedals(ids: readonly MedalId[]): Promise<void>
  account(): Promise<AccountView>
  /** The address at the provider to send the browser to. */
  startSignIn(
    provider: Exclude<SignInMethod, 'email'>,
    returnTo: SignInReturnTo,
    link: boolean,
  ): Promise<string>
  /** ADR-0022 §3. Throws when the code couldn't be sent. */
  sendEmailCode(email: string): Promise<{ ok: true } | { ok: false; reason: EmailCodeProblem }>
  /** `location`: the page to load next, which says how it went. */
  verifyEmailCode(
    code: string,
    returnTo: SignInReturnTo,
    link: boolean,
  ): Promise<{ ok: true; location: string } | { ok: false; reason: EmailCodeProblem }>
  signOut(): Promise<void>
  /** Swaps the name shown in the main league, or in private leagues, for another made-up one (ADR-0031, ADR-0042). */
  shuffleName(league: NameLeague): Promise<NameShuffle>
  /** Saves a name the player typed (ADR-0041). */
  chooseName(name: string, league: NameLeague): Promise<NameChoice>
  /** Reports a typed name in the player's league, whose player gets a made-up one. False: too many reports today. */
  reportName(name: string): Promise<boolean>
  /** ADR-0041: a name on one of the player's private leagues. */
  reportPrivateName(name: string): Promise<boolean>
  /** ADR-0028: saves this browser's push subscription and hour on the server. Throws on failure. Local: never called. */
  saveReminder(subscription: PushSubscriptionJSON, hour: number): Promise<void>
  removeReminder(endpoint: string): Promise<void>
  /** ADR-0038. Local mode has no server to tell: never called. */
  reportProblem(report: ProblemReportRequest): Promise<ReportOutcome>
  league(): Promise<LeagueView>
  joinLeague(): Promise<LeagueView>
  leaveLeague(): Promise<void>
  /** Private leagues (ADR-0040). Local: off. */
  privateLeagues(): Promise<PrivateLeagueList>
  /** Null when the player isn't in it, or it doesn't exist. */
  privateLeague(id: string): Promise<PrivateLeague | null>
  /** A blank name gives a made-up one. */
  createPrivateLeague(name?: string): Promise<EnterPrivateLeague>
  privateLeagueInvite(code: string): Promise<InviteView>
  joinPrivateLeague(code: string): Promise<EnterPrivateLeague>
  leavePrivateLeague(id: string): Promise<void>
  /** Organiser only, like the two below. Replaces the invite code as well. */
  removePrivateLeagueMember(id: string, memberId: string): Promise<PrivateLeague>
  newPrivateLeagueInvite(id: string): Promise<PrivateLeague>
  renamePrivateLeague(id: string, name: string): Promise<PrivateLeague>
  /** Any member. The name becomes a made-up one at once. */
  reportPrivateLeagueName(id: string): Promise<void>
  /** Local: clears history, daily progress and seen ids. API: deletes the guest player and its data. */
  resetProgress(): Promise<void>
}
