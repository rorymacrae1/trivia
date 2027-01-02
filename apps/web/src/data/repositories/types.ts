import type {
  Challenge,
  DailySet,
  Difficulty,
  Question,
  RoundResult,
  RoundSnapshot,
} from '@t10/domain'

export interface UnlimitedFilter {
  categories: readonly string[]
  difficulty: Difficulty | 'mixed'
}

export interface Settings {
  hasSeenHowTo: boolean
  lastUnlimited: { categories: string[]; difficulty: Difficulty | 'mixed'; relaxed: boolean } | null
  /** ADR-0028: the London hour of this browser's Daily reminder, or null when it's off. */
  reminderHour: number | null
  /** Sound and vibration during a round. */
  cues: boolean
}

/** ADR-0009 §6: this device's history was sent to the server (or the offer was declined). */
export interface ImportMark {
  at: number
  count: number
  declined: boolean
}

/** Where the player stood when they last looked at their league, so the board can show a climb. */
export interface LeaguePlace {
  /** First day of the league week. */
  week: string
  tier: string
  username: string
  rank: number
}

export type DailyProgress = Partial<Record<Difficulty, RoundResult>>

export interface QuestionRepository {
  getDaily(dateKey: string): Promise<DailySet>
  getQuestions(ids: readonly string[]): Promise<Question[]>
  countUnlimited(filter: UnlimitedFilter): Promise<number>
  /**
   * Prefers questions outside `exclude`, topping up from it when the pool is small. One may come from `revisit`,
   * questions the player missed before (ADR-0027).
   */
  pickUnlimited(
    filter: UnlimitedFilter,
    exclude: ReadonlySet<string>,
    count: number,
    revisit?: readonly string[],
  ): Promise<Question[]>
}

export interface ProgressRepository {
  loadActive(): Promise<RoundSnapshot | null>
  saveActive(snapshot: RoundSnapshot): Promise<void>
  clearActive(): Promise<void>
  /** Stores the result, updates daily progress and clears the active round. */
  recordResult(result: RoundResult): Promise<void>
  getDaily(dateKey: string): Promise<DailyProgress>
  getAllDaily(): Promise<Record<string, DailyProgress>>
  getHistory(): Promise<RoundResult[]>
  /** Most recent result for a route round id (daily-easy, unl-mixed, ...). */
  getLatestResult(roundId: string): Promise<RoundResult | null>
  /** One specific finished round, addressed by route round id and start time. */
  getResult(roundId: string, startedAt: number): Promise<RoundResult | null>
  loadSeen(): Promise<string[]>
  addSeen(ids: readonly string[]): Promise<void>
  loadSettings(): Promise<Settings>
  saveSettings(settings: Settings): Promise<void>
  /** Clears history, daily progress and seen ids. Settings and the active round stay. */
  resetProgress(): Promise<void>
  /** Every finished round on this device, history and Daily, once each, oldest first. */
  getLocalResults(): Promise<RoundResult[]>
  getImportMark(): Promise<ImportMark | null>
  saveImportMark(mark: ImportMark): Promise<void>
  /** When the player last said "Not now" to installing the app, or null. */
  getInstallDismissedAt(): Promise<number | null>
  saveInstallDismissedAt(at: number): Promise<void>
  /** When the player last said "Not now" to a reminder offer, or null. */
  getReminderDismissedAt(): Promise<number | null>
  saveReminderDismissedAt(at: number): Promise<void>
  /** The last day (London key) the streak flame was lit in front of the player, or null. */
  getFlameLitOn(): Promise<string | null>
  saveFlameLitOn(dateKey: string): Promise<void>
  /** ADR-0036: the friend's score this player is out to beat, or null. */
  getChallenge(): Promise<Challenge | null>
  saveChallenge(challenge: Challenge): Promise<void>
  getLeaguePlace(): Promise<LeaguePlace | null>
  saveLeaguePlace(place: LeaguePlace): Promise<void>
  /** On signing out, so the player's name doesn't stay behind on a shared device. */
  clearLeaguePlace(): Promise<void>
  /** ADR-0040: the private league invite a player opened before signing in, or null. */
  getLeagueInvite(): Promise<string | null>
  saveLeagueInvite(code: string | null): Promise<void>
}
