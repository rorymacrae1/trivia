import type {
  CatchUp,
  Features,
  HistoryItem,
  MeResponse,
  NameLeague,
  ProblemReportRequest,
  RoundResultQuestion,
  RoundResults,
  SignInMethod,
  SignInReturnTo,
} from '@t10/contracts'
import { lostOf } from '../api/lost'
import {
  achievementOf,
  medalAwardOf,
  MEDAL_TIERS,
  MEDALS,
  type DistributionKey,
  dailyKeyFromInstant,
  DIFFICULTIES,
  summarizeDaily,
  type AnswerRecord,
  type AnswerResult,
  type Difficulty,
  type RoundMode,
  type RoundResult,
  type ScoredRound,
  type Stats,
} from '@t10/domain'
import { ApiError } from '../api/client'
import type { Api } from '../api/endpoints'
import type { UnlimitedFilter } from '../repositories/types'
import { catchUpRouteId, parseRoundId } from '../../lib/roundId'
import type {
  AccountView,
  AchievementsView,
  CatchUpDay,
  DailyLevels,
  DailyView,
  EmailCodeProblem,
  EnterPrivateLeague,
  HistoryRow,
  InviteView,
  NameChoice,
  NameShuffle,
  PlayerViews,
  PrivateLeagueRefusal,
  RoundReveal,
  ReportOutcome,
} from './types'

/** First page of the Stats history list; the rest comes in MORE_PAGE pages. */
export const HISTORY_FIRST_PAGE = 10
export const HISTORY_MORE_PAGE = 100
/** How far a scan of the history goes looking for one round or one Daily date. */
const SCAN_PAGES = 5

const NAME_PROBLEM: Partial<Record<string, Extract<NameChoice, { ok: false }>['reason']>> = {
  rate_limited: 'busy',
  username_taken: 'taken',
  name_not_allowed: 'refused',
  made_up_names_only: 'made-up-only',
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const ms = (iso: string) => Date.parse(iso)

/** The route round id the SPA uses for a round's mode and difficulty (lib/roundId). */
export const routeIdOf = (r: { mode: RoundMode; dateKey: string | null; difficulty: string }) =>
  r.mode === 'catchup' && r.dateKey !== null
    ? catchUpRouteId(r.dateKey, r.difficulty)
    : `${r.mode === 'daily' ? 'daily' : 'unl'}-${r.difficulty}`

const notFound = (error: unknown) => error instanceof ApiError && error.status === 404

const REFUSALS = new Map<string, PrivateLeagueRefusal>([
  ['invite_not_found', 'gone'],
  ['league_full', 'full'],
  ['too_many_leagues', 'too-many'],
  ['registration_required', 'sign-in'],
  ['name_not_allowed', 'name-not-allowed'],
])
const privateLeagueRefusal = (error: unknown) =>
  error instanceof ApiError ? REFUSALS.get(error.type) : undefined

async function enterPrivateLeague(
  enter: () => Promise<{ id: string }>,
): Promise<EnterPrivateLeague> {
  try {
    return { ok: true, id: (await enter()).id }
  } catch (e) {
    const reason = privateLeagueRefusal(e)
    if (reason) return { ok: false, reason }
    throw e
  }
}

export function historyRowOfItem(item: HistoryItem): HistoryRow {
  return {
    key: item.roundId,
    mode: item.mode,
    difficulty: item.difficulty,
    timing: item.timing,
    score: item.score,
    maxScore: item.maxScore,
    dateKey: item.dateKey ?? dailyKeyFromInstant(ms(item.finishedAt)),
    elapsedMs: item.breakdown.elapsedMs,
    href: `/play/${item.roundId}/results`,
  }
}

function answerResultOf(q: RoundResultQuestion): AnswerResult {
  const { status, feedback } = q.player
  if (status === 'skipped') return { kind: 'skipped' }
  if (status === 'unanswered') return { kind: 'unanswered' }
  switch (feedback?.kind) {
    case 'ranked': {
      const a = q.answers.find((x) => x.rank === feedback.rank)
      const entry = {
        rank: feedback.rank,
        canonical: a?.canonical ?? feedback.matched,
        aliases: [],
      }
      const via = feedback.shared ? 'shared' : 'exact'
      return { kind: 'ranked', rank: feedback.rank, entry, via }
    }
    case 'extra': {
      const a = q.extraAnswers.find((x) => x.rank === feedback.rank)
      const entry = { rank: feedback.rank, canonical: a?.canonical ?? '', aliases: [] }
      return { kind: 'extra', rank: feedback.rank, entry, via: 'exact' }
    }
    case 'ambiguous':
      return { kind: 'ambiguous', candidates: [] }
    default:
      return { kind: 'none' }
  }
}

/**
 * The server's reveal as the prototype's RoundResult, so the results page and share text work unchanged. The
 * server keeps no per-answer times or skip counts for the reveal: `atMs` and `skips` are 0.
 */
export function roundResultOf(r: RoundResults): RoundResult {
  const records: AnswerRecord[] = r.questions.map((q) => ({
    questionId: q.questionId,
    input: q.player.input ?? '',
    result: answerResultOf(q),
    points: q.player.points,
    ...lostOf(q.player.feedback),
    atMs: 0,
    skips: 0,
  }))
  return {
    roundId: routeIdOf(r),
    mode: r.mode,
    ...(r.dateKey !== null && { dateKey: r.dateKey }),
    difficulty: r.difficulty,
    timing: r.timing,
    durationMs: r.durationMs,
    startedAt: ms(r.startedAt),
    finishedAt: ms(r.finishedAt),
    ...(r.pausedMs > 0 && { pausedMs: r.pausedMs }),
    endReason: r.endReason,
    score: r.score,
    maxScore: r.questions.length * 10,
    questionIds: r.questions.map((q) => q.questionId),
    records,
  }
}

function levelsOf({ dateKey, difficulties }: CatchUp['days'][number]): CatchUpDay {
  return {
    dateKey,
    levels: DIFFICULTIES.map((difficulty) => {
      const s = difficulties[difficulty]
      const state =
        s.status === 'finished'
          ? 'played'
          : s.status === 'playing'
            ? 'playing'
            : s.published
              ? 'ready'
              : 'unavailable'
      return { difficulty, state, score: s.score }
    }),
  }
}

const scoredOf = (r: RoundResults): ScoredRound => ({
  score: r.score,
  maxScore: r.questions.length * 10,
  records: r.questions.map((q) => ({ points: q.player.points, ...lostOf(q.player.feedback) })),
})

/** The /api/v1 backend (plan M5f). Finished results never change, so they are cached for the session. */
/** The problems the player can do something about; anything else is thrown on. */
function emailCodeProblem(e: unknown): EmailCodeProblem {
  if (e instanceof ApiError) {
    if (e.type === 'code_wrong') return 'wrong'
    if (e.type === 'code_expired') return 'expired'
    if (e.type === 'bot_check_required') return 'bot'
    if (e.status === 429) return 'busy'
  }
  throw e
}

const nameIn = ({ profile }: MeResponse, league: NameLeague) =>
  league === 'private' ? (profile.privateName ?? profile.username) : profile.username

export class ApiViews implements PlayerViews {
  private readonly resultsCache = new Map<string, Promise<RoundResults>>()
  private categoriesCache: ReturnType<Api['categories']> | null = null
  private featuresCache: Promise<Features> | null = null
  /** Achievements shown on this visit, so a lost "seen" doesn't announce one twice. */
  private readonly shown = new Set<string>()

  constructor(private readonly api: Api) {}

  private results(roundId: string): Promise<RoundResults> {
    let hit = this.resultsCache.get(roundId)
    if (!hit) {
      hit = this.api.results(roundId)
      hit.catch(() => this.resultsCache.delete(roundId))
      this.resultsCache.set(roundId, hit)
    }
    return hit
  }

  private cats() {
    if (!this.categoriesCache) {
      const p = this.api.categories()
      p.catch(() => {
        this.categoriesCache = null
      })
      this.categoriesCache = p
    }
    return this.categoriesCache
  }

  /** The newest finished round matching `match`, from the first few history pages. */
  private async findInHistory(match: (item: HistoryItem) => boolean): Promise<HistoryItem | null> {
    let cursor: string | undefined
    for (let page = 0; page < SCAN_PAGES; page++) {
      const { items, nextCursor } = await this.api.history(cursor, HISTORY_MORE_PAGE)
      const hit = items.find(match)
      if (hit) return hit
      if (nextCursor === null) return null
      cursor = nextCursor
    }
    return null
  }

  async categories() {
    return (await this.cats()).categories.map(({ id, label }) => ({ id, label }))
  }

  /** Questions in the chosen categories: easy ones only for Easy, all of them otherwise (ADR-0032). */
  async countUnlimited({ categories, difficulty }: UnlimitedFilter) {
    const chosen = new Set(categories)
    return (await this.cats()).categories
      .filter((c) => chosen.has(c.id))
      .reduce((n, c) => n + (difficulty === 'easy' ? c.questions.easy : c.questions.total), 0)
  }

  async daily(dateKey: string): Promise<DailyView> {
    const today = await this.api.dailyToday()
    const streak = today.streak
    const done: Partial<Record<Difficulty, ScoredRound>> = {}
    if (today.dateKey === dateKey) {
      const playing = DIFFICULTIES.filter((d) => today.difficulties[d].status === 'playing')
      await Promise.all(
        DIFFICULTIES.map(async (d) => {
          const s = today.difficulties[d]
          if (s.status === 'finished' && s.roundId)
            done[d] = scoredOf(await this.results(s.roundId))
        }),
      )
      return { dateKey, summary: summarizeDaily(done), playing, streak }
    }
    // Another day: its Daily rounds from the history. The streak shown is today's.
    const found = new Map<Difficulty, HistoryItem>()
    let cursor: string | undefined
    for (let page = 0; page < SCAN_PAGES; page++) {
      const { items, nextCursor } = await this.api.history(cursor, HISTORY_MORE_PAGE)
      for (const item of items) {
        const d = item.difficulty
        if (item.mode === 'daily' && item.dateKey === dateKey && d !== 'mixed' && !found.has(d)) {
          found.set(d, item)
        }
      }
      const oldest = items.at(-1)
      // Newest first by start time; a Daily for `dateKey` can't start before that London day.
      if (nextCursor === null || !oldest || dailyKeyFromInstant(ms(oldest.startedAt)) < dateKey)
        break
      cursor = nextCursor
    }
    await Promise.all(
      [...found].map(async ([d, item]) => {
        done[d] = scoredOf(await this.results(item.roundId))
      }),
    )
    return { dateKey, summary: summarizeDaily(done), playing: [], streak }
  }

  /** One request: the scores come with it, so the results of finished rounds aren't asked for. */
  async dailyLevels(): Promise<DailyLevels> {
    return levelsOf(await this.api.dailyToday())
  }

  knownDailyLevels(today: string): DailyLevels | null {
    const last = this.api.lastDailyToday()
    return last?.dateKey === today ? levelsOf(last) : null
  }

  async catchUp(): Promise<CatchUpDay[]> {
    const { days } = await this.api.catchUp()
    return days.map(levelsOf)
  }

  async distribution(date: string, difficulty: DistributionKey) {
    try {
      return await this.api.distribution(date, difficulty)
    } catch {
      return null // A nice-to-have: a failure here must never get in the way of the results.
    }
  }

  async dayReveal(date: string, difficulty: Difficulty) {
    try {
      return await this.api.dayReveal(date, difficulty)
    } catch {
      return null // A nice-to-have, like the distribution.
    }
  }

  async percentiles() {
    try {
      return (await this.api.percentiles()).days
    } catch {
      return [] // Like the distribution: a nice-to-have that must never get in the way of the stats.
    }
  }

  async stats() {
    const [s, page] = await Promise.all([
      this.api.stats(),
      this.api.history(undefined, HISTORY_FIRST_PAGE),
    ])
    const { rounds, relaxedRounds, totalScore, averageScore, bestScore, byDifficulty } = s
    const stats: Stats = {
      rounds,
      relaxedRounds,
      totalScore,
      averageScore,
      bestScore,
      byDifficulty,
      byCategory: s.byCategory,
      daily: s.daily,
    }
    return {
      stats,
      dailiesCompleted: s.dailiesCompleted,
      history: page.items.map(historyRowOfItem),
      historyTotal: Math.max(stats.rounds, page.items.length),
      historyCursor: page.nextCursor,
      scope: 'account' as const,
    }
  }

  async moreHistory(cursor: string) {
    const page = await this.api.history(cursor, HISTORY_MORE_PAGE)
    return { rows: page.items.map(historyRowOfItem), cursor: page.nextCursor }
  }

  async reveal(routeId: string, startedAt: number | null): Promise<RoundReveal | null> {
    try {
      const roundId = await this.roundIdFor(routeId, startedAt)
      if (!roundId) return null
      const r = await this.results(roundId)
      let nextDaily: Difficulty | null = null
      if (r.mode === 'daily') {
        const today = await this.api.dailyToday()
        if (today.dateKey === r.dateKey) {
          nextDaily = DIFFICULTIES.find((d) => today.difficulties[d].status !== 'finished') ?? null
        }
      }
      const questions = r.questions.map((q) => ({ ...q, id: q.questionId }))
      return { result: roundResultOf(r), questions, nextDaily }
    } catch (error) {
      if (notFound(error)) return null
      throw error
    }
  }

  private async roundIdFor(routeId: string, startedAt: number | null): Promise<string | null> {
    if (UUID.test(routeId)) return routeId
    const daily = /^daily-(easy|medium|hard)$/.exec(routeId)?.[1] as Difficulty | undefined
    if (daily && startedAt === null) {
      const s = (await this.api.dailyToday()).difficulties[daily]
      if (s.status === 'finished' && s.roundId) return s.roundId
    }
    if (!parseRoundId(routeId).valid) return null
    const item = await this.findInHistory(
      (i) => routeIdOf(i) === routeId && (startedAt === null || ms(i.startedAt) === startedAt),
    )
    return item?.roundId ?? null
  }

  /** Asked once per visit. A failure hides the features and is asked again next time. */
  features(): Promise<Features> {
    this.featuresCache ??= this.api.features().catch(() => {
      this.featuresCache = null
      return { leagues: false, signIn: [] }
    })
    return this.featuresCache
  }

  async achievements(): Promise<AchievementsView | null> {
    // Undefined also when the features couldn't be read, which isn't "off": ask, and let that fail.
    if ((await this.features()).achievements === false) return null
    let answer: Awaited<ReturnType<Api['achievements']>>
    try {
      answer = await this.api.achievements()
    } catch (error) {
      if (notFound(error)) return null
      throw error
    }
    const { earned, progress, medals = [], shownMedals } = answer
    const seen = (e: { id: string; seen: boolean }) => e.seen || this.shown.has(e.id)
    return {
      earned: earned.flatMap((e) => {
        const known = achievementOf(e.id)
        return known ? [{ id: known.id, earnedAt: ms(e.earnedAt), seen: seen(e) }] : []
      }),
      progress: Object.fromEntries(
        progress.map(({ id, current, target }) => [id, { current, target }]),
      ),
      medals: MEDALS.flatMap(({ id }) => {
        const count = medals.find((m) => m.id === id)?.count
        if (count === undefined) return []
        const tiers = earned.flatMap((e) => {
          const award = medalAwardOf(e.id)
          return award?.medal.id === id ? [{ ...e, tier: award.tier }] : []
        })
        const best = MEDAL_TIERS.map((t) => tiers.find((e) => e.tier === t)).findLast(Boolean)
        return [
          {
            id,
            count,
            tier: best?.tier ?? null,
            ...(best && { earnedAt: ms(best.earnedAt) }),
            fresh: tiers.filter((e) => !seen(e)).map((e) => e.id),
          },
        ]
      }),
      ...(shownMedals && {
        shownMedals: MEDALS.map((m) => m.id)
          .filter((id) => shownMedals.includes(id))
          .toSorted((a, b) => shownMedals.indexOf(a) - shownMedals.indexOf(b)),
      }),
    }
  }

  async achievementsSeen(ids: readonly string[]) {
    for (const id of ids) this.shown.add(id)
    await this.api.achievementsSeen(ids).catch(() => {})
  }

  async showMedals(ids: readonly string[]) {
    await this.api.showMedals(ids)
  }

  async account(): Promise<AccountView> {
    const me = await this.api.me()
    return me
      ? {
          kind: me.kind,
          name: me.profile.username,
          privateName: me.profile.privateName,
          streak: me.streak?.current ?? 0,
          logins: me.logins,
        }
      : { kind: 'none', name: null, streak: 0, logins: [] }
  }

  async startSignIn(
    provider: Exclude<SignInMethod, 'email'>,
    returnTo: SignInReturnTo,
    link: boolean,
  ) {
    return (await this.api.startSignIn(provider, { returnTo, link })).url
  }

  async sendEmailCode(email: string) {
    try {
      await this.api.sendEmailCode(email)
      return { ok: true as const }
    } catch (e) {
      return { ok: false as const, reason: emailCodeProblem(e) }
    }
  }

  async verifyEmailCode(code: string, returnTo: SignInReturnTo, link: boolean) {
    try {
      const { location } = await this.api.verifyEmailCode({ code, returnTo, link })
      return { ok: true as const, location }
    } catch (e) {
      return { ok: false as const, reason: emailCodeProblem(e) }
    }
  }

  async signOut() {
    await this.api.signOut()
    this.resultsCache.clear()
  }

  async reportProblem(report: ProblemReportRequest): Promise<ReportOutcome> {
    try {
      await this.api.reportProblem(report)
      return { ok: true }
    } catch (e) {
      if (e instanceof ApiError && e.status === 429) return { ok: false, reason: 'busy' }
      if (e instanceof ApiError && e.type === 'bot_check_required')
        return { ok: false, reason: 'bot' }
      throw e
    }
  }

  async shuffleName(league: NameLeague): Promise<NameShuffle> {
    try {
      return { ok: true, name: nameIn(await this.api.shuffleName(league), league) }
    } catch (e) {
      if (e instanceof ApiError && e.status === 429) return { ok: false, reason: 'busy' }
      throw e
    }
  }

  async chooseName(name: string, league: NameLeague): Promise<NameChoice> {
    try {
      return { ok: true, name: nameIn(await this.api.chooseName(name, league), league) }
    } catch (e) {
      const reason = e instanceof ApiError ? NAME_PROBLEM[e.type] : undefined
      if (reason === undefined) throw e
      return { ok: false, reason }
    }
  }

  async reportName(name: string): Promise<boolean> {
    return this.reported(() => this.api.reportName(name))
  }

  async reportPrivateName(name: string): Promise<boolean> {
    return this.reported(() => this.api.reportPrivateName(name))
  }

  private async reported(send: () => Promise<void>): Promise<boolean> {
    try {
      await send()
      return true
    } catch (e) {
      if (e instanceof ApiError && e.status === 429) return false
      throw e
    }
  }

  league() {
    return this.api.league()
  }

  joinLeague() {
    return this.api.joinLeague()
  }

  saveReminder(subscription: PushSubscriptionJSON, hour: number) {
    const { endpoint, keys } = subscription
    if (!endpoint || !keys?.p256dh || !keys.auth) throw new Error('incomplete push subscription')
    return this.api.saveReminder({ endpoint, keys: { p256dh: keys.p256dh, auth: keys.auth }, hour })
  }

  removeReminder(endpoint: string) {
    return this.api.removeReminder(endpoint)
  }

  leaveLeague() {
    return this.api.leaveLeague()
  }

  privateLeagues() {
    return this.api.privateLeagues()
  }

  async privateLeague(id: string) {
    try {
      return await this.api.privateLeague(id)
    } catch (e) {
      // 400: the address isn't a league's. 403: signed out since.
      if (e instanceof ApiError && [400, 403, 404].includes(e.status)) return null
      throw e
    }
  }

  createPrivateLeague(name?: string) {
    return enterPrivateLeague(() => this.api.createPrivateLeague(name))
  }

  async privateLeagueInvite(code: string): Promise<InviteView> {
    try {
      const { name, players, full, joinedId } = await this.api.privateLeagueInvite(code)
      return joinedId === null
        ? { status: full ? 'full' : 'open', name, players }
        : { status: 'joined', id: joinedId }
    } catch (e) {
      const reason = privateLeagueRefusal(e)
      if (reason === 'gone' || reason === 'sign-in') return { status: reason }
      throw e
    }
  }

  joinPrivateLeague(code: string) {
    return enterPrivateLeague(() => this.api.joinPrivateLeague(code))
  }

  leavePrivateLeague(id: string) {
    return this.api.leavePrivateLeague(id)
  }

  removePrivateLeagueMember(id: string, memberId: string) {
    return this.api.removePrivateLeagueMember(id, memberId)
  }

  newPrivateLeagueInvite(id: string) {
    return this.api.newPrivateLeagueInvite(id)
  }

  renamePrivateLeague(id: string, name: string) {
    return this.api.renamePrivateLeague(id, name)
  }

  reportPrivateLeagueName(id: string) {
    return this.api.reportPrivateLeagueName(id)
  }

  async resetProgress() {
    await this.api.deleteMe()
    this.resultsCache.clear()
    this.shown.clear()
  }
}
