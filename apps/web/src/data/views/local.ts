import {
  buildRoundHistory,
  catchUpDates,
  computeDailyStats,
  computeStreakRecord,
  restedYesterday,
  computeStats,
  DIFFICULTIES,
  roundBreakdown,
  summarizeDaily,
  type HistoryEntry,
} from '@t10/domain'
import { categories } from '../categories'
import type { ProgressRepository, QuestionRepository, UnlimitedFilter } from '../repositories/types'
import { catchUpRouteId } from '../../lib/roundId'
import type {
  AccountView,
  CatchUpDay,
  DailyLevels,
  HistoryRow,
  PlayerViews,
  RoundReveal,
} from './types'

export function historyRowOf({ result, dateKey, hasResultsPage }: HistoryEntry): HistoryRow {
  return {
    key: `${result.roundId}-${result.startedAt}`,
    mode: result.mode,
    difficulty: result.difficulty,
    timing: result.timing,
    score: result.score,
    maxScore: result.maxScore,
    dateKey,
    elapsedMs: roundBreakdown(result).elapsedMs,
    href: hasResultsPage ? `/play/${result.roundId}/results/${result.startedAt}` : null,
  }
}

/** The prototype's data: bundled questions and localStorage. */
export class LocalViews implements PlayerViews {
  constructor(
    private readonly questions: QuestionRepository,
    private readonly progress: ProgressRepository,
  ) {}

  private async playedDays(): Promise<string[]> {
    const all = await this.progress.getAllDaily()
    return Object.keys(all).filter((k) => DIFFICULTIES.some((d) => all[k]?.[d]))
  }

  /** ADR-0017: local scores are never submitted, so there is no one to compare with. */
  async distribution() {
    return null
  }

  async dayReveal() {
    return null
  }

  async percentiles() {
    return []
  }

  async categories() {
    return categories.map(({ id, label }) => ({ id, label }))
  }

  countUnlimited(filter: UnlimitedFilter) {
    return this.questions.countUnlimited(filter)
  }

  async daily(dateKey: string) {
    const done = await this.progress.getDaily(dateKey)
    const days = await this.playedDays()
    const streak = computeDailyStats(days, dateKey)
    return {
      dateKey,
      summary: summarizeDaily(done),
      playing: [],
      streak: {
        current: streak.currentStreak,
        longest: streak.longestStreak,
        rested: restedYesterday(computeStreakRecord(days.filter((d) => d <= dateKey)), dateKey),
      },
    }
  }

  async dailyLevels(dateKey: string): Promise<DailyLevels> {
    const done = await this.progress.getDaily(dateKey)
    const levels = DIFFICULTIES.map((difficulty) => {
      const result = done[difficulty]
      return {
        difficulty,
        state: result ? 'played' : 'ready',
        score: result?.score ?? null,
      } as const
    })
    return { dateKey, levels }
  }

  /** Storage answers at once. */
  knownDailyLevels() {
    return null
  }

  async catchUp(today: string): Promise<CatchUpDay[]> {
    const active = await this.progress.loadActive()
    return Promise.all(
      catchUpDates(today).map(async (dateKey) => {
        const done = await this.progress.getDaily(dateKey)
        const levels = await Promise.all(
          DIFFICULTIES.map(async (difficulty) => {
            const id = catchUpRouteId(dateKey, difficulty)
            const result = done[difficulty] ?? (await this.progress.getLatestResult(id))
            const state = result ? 'played' : active?.roundId === id ? 'playing' : 'ready'
            return { difficulty, state, score: result?.score ?? null } as const
          }),
        )
        return { dateKey, levels }
      }),
    )
  }

  async stats(today: string) {
    const history = await this.progress.getHistory()
    const ids = [...new Set(history.flatMap((r) => r.questionIds))]
    const questions = await this.questions.getQuestions(ids)
    const category = new Map(questions.map((q) => [q.id, q.categoryId]))
    const daily = await this.progress.getAllDaily()
    const playedDays = Object.keys(daily).filter((k) => DIFFICULTIES.some((d) => daily[k]?.[d]))
    const rows = buildRoundHistory(history, daily).map(historyRowOf)
    return {
      stats: computeStats(history, today, (id) => category.get(id), playedDays),
      dailiesCompleted: Object.values(daily).filter((d) => DIFFICULTIES.every((k) => d[k])).length,
      history: rows,
      historyTotal: rows.length,
      historyCursor: null,
      scope: 'device' as const,
    }
  }

  async moreHistory() {
    return { rows: [], cursor: null }
  }

  async reveal(routeId: string, startedAt: number | null): Promise<RoundReveal | null> {
    const result =
      startedAt === null
        ? await this.progress.getLatestResult(routeId)
        : await this.progress.getResult(routeId, startedAt)
    if (!result) return null
    const byId = new Map(
      (await this.questions.getQuestions(result.questionIds)).map((q) => [q.id, q]),
    )
    const questions = result.questionIds.flatMap((id) => byId.get(id) ?? [])
    const done = result.dateKey ? await this.progress.getDaily(result.dateKey) : {}
    return { result, questions, nextDaily: DIFFICULTIES.find((d) => !done[d]) ?? null }
  }

  /** ADR-0019: accounts and leagues need the server. */
  async features() {
    return { leagues: false, signIn: [] }
  }

  /** ADR-0045: awarded by the server, from rounds it keeps. */
  async achievements() {
    return null
  }

  async achievementsSeen() {}

  async showMedals() {}

  async account(): Promise<AccountView> {
    return { kind: 'none', name: null, streak: 0, logins: [] }
  }

  async startSignIn(): Promise<string> {
    throw new Error('Signing in needs the API')
  }

  async sendEmailCode(): Promise<never> {
    throw new Error('Signing in needs the API')
  }

  async verifyEmailCode(): Promise<never> {
    throw new Error('Signing in needs the API')
  }

  async signOut() {}

  async shuffleName(): Promise<never> {
    throw new Error('Names need the API')
  }

  async chooseName(): Promise<never> {
    throw new Error('Names need the API')
  }

  async reportName(): Promise<never> {
    throw new Error('Names need the API')
  }

  async reportPrivateName(): Promise<never> {
    throw new Error('Names need the API')
  }

  async reportProblem(): Promise<never> {
    throw new Error('Reporting a problem needs the API')
  }

  async league() {
    return { status: 'off' as const }
  }

  async joinLeague() {
    return { status: 'off' as const }
  }

  async leaveLeague() {}

  // ADR-0040: private leagues need the server, and nothing links to them without it.
  async privateLeagues() {
    return { status: 'off' as const }
  }

  async privateLeague() {
    return null
  }

  async createPrivateLeague(): Promise<never> {
    throw new Error('Leagues need the API')
  }

  async privateLeagueInvite() {
    return { status: 'gone' as const }
  }

  async joinPrivateLeague(): Promise<never> {
    throw new Error('Leagues need the API')
  }

  async leavePrivateLeague() {}

  async removePrivateLeagueMember(): Promise<never> {
    throw new Error('Leagues need the API')
  }

  async newPrivateLeagueInvite(): Promise<never> {
    throw new Error('Leagues need the API')
  }

  async renamePrivateLeague(): Promise<never> {
    throw new Error('Leagues need the API')
  }

  async reportPrivateLeagueName(): Promise<void> {
    throw new Error('Leagues need the API')
  }

  // ADR-0028: reminders need the server (features().reminderKey is null here), so these are never reached.
  async saveReminder() {}

  async removeReminder() {}

  resetProgress() {
    return this.progress.resetProgress()
  }
}
