import type { NameLeague, ProblemReportRequest, ReminderRequest } from '@t10/contracts'
import {
  Achievements,
  CategoriesResponse,
  CatchUp,
  DailyToday,
  DayReveal,
  EmailCodeResponse,
  EmailVerifyResponse,
  Features,
  HistoryPage,
  ImportResponse,
  LeagueView,
  MeResponse,
  PercentileHistory,
  PlayerStats,
  PrivateLeague,
  PrivateLeagueInvite,
  PrivateLeagueList,
  RoundResults,
  RoundView,
  ScoreDistribution,
  SignInStartResponse,
  type EmailVerifyRequest,
  type ImportRequest,
  type RoundActionRequest,
  type SignInMethod,
  type SignInStartRequest,
  type StartRoundRequest,
} from '@t10/contracts'
import type { Difficulty, DistributionKey } from '@t10/domain'
import { ApiClient, ApiError, NetworkError } from './client'
import { ActionQueue } from './actionQueue'

/** Per-attempt limit for a round action (two attempts). The server answers these in well under a second. */
export const ACTION_TIMEOUT_MS = 6_000

/** Per-attempt limit for a history import body. */
export const IMPORT_TIMEOUT_MS = 30_000

/** Per-attempt limit for sending a sign-in code. */
export const EMAIL_TIMEOUT_MS = 15_000

/** Typed /api/v1 calls (packages/contracts). Writes take the Idempotency-Key the caller generated. */
export function createApi(client: ApiClient = new ApiClient()) {
  const id = encodeURIComponent
  // The newest answer of /daily/today, so a screen can show it while it asks again. Forgotten whenever the player's
  // attempts may have changed; an answer to a question asked before that is not remembered either.
  let lastToday: DailyToday | null = null
  let changes = 0
  /** The question on its way, for a screen that asks twice at once. One asked before a change is not shared. */
  let asking: Promise<DailyToday> | null = null
  const forgetToday = () => {
    lastToday = null
    asking = null
    changes++
  }
  const askToday = async () => {
    const asked = changes
    const today = await client.get('/daily/today', DailyToday)
    if (asked === changes) lastToday = today
    return today
  }
  return {
    client,
    clock: client.clock,
    /** Null without a session; never creates a player. */
    me: () => client.get('/me', MeResponse, { allowNoContent: true }),
    dailyToday: () => {
      if (asking) return asking
      const mine = askToday().finally(() => {
        if (asking === mine) asking = null
      })
      asking = mine
      return mine
    },
    /** What `dailyToday` last answered, or null when that may be out of date. Can be from an earlier day. */
    lastDailyToday: () => lastToday,
    /** ADR-0029: the last few Dailies and the player's attempts at them. */
    catchUp: () => client.get('/daily/catch-up', CatchUp),
    /** ADR-0017: counts and the viewer's placement; null fields until the viewer has finished that difficulty. */
    distribution: (date: string, difficulty: DistributionKey) =>
      client.get(
        `/daily/distribution?difficulty=${difficulty}&date=${encodeURIComponent(date)}`,
        ScoreDistribution,
      ),
    /** ADR-0026: a closed day's most and fewest found answers, for a player who finished that difficulty. */
    dayReveal: (date: string, difficulty: Difficulty) =>
      client.get(
        `/daily/reveal?difficulty=${difficulty}&date=${encodeURIComponent(date)}`,
        DayReveal,
      ),
    /** ADR-0017 §9: the player's placement on their final Daily days. */
    percentiles: () => client.get('/me/percentiles', PercentileHistory),
    /** Unlimited may wait for it at Start, so a lost answer is given up on as soon as the round's own (ADR-0053). */
    categories: () =>
      client.get('/categories', CategoriesResponse, { timeoutMs: ACTION_TIMEOUT_MS }),
    history: (cursor?: string, limit?: number) => {
      const q = new URLSearchParams()
      if (cursor) q.set('cursor', cursor)
      if (limit) q.set('limit', String(limit))
      const qs = q.toString()
      return client.get(`/me/history${qs ? `?${qs}` : ''}`, HistoryPage)
    },
    stats: () => client.get('/me/stats', PlayerStats),
    /** 201 new, 200 resumed or replayed: the body is the same RoundView either way. */
    startRound: (body: StartRoundRequest, idempotencyKey: string, botToken?: string) =>
      client
        .send('POST', '/rounds', body, RoundView, {
          idempotencyKey,
          timeoutMs: ACTION_TIMEOUT_MS,
          botToken,
        })
        .finally(forgetToday),
    round: (roundId: string) =>
      client.get(`/rounds/${id(roundId)}`, RoundView, { timeoutMs: ACTION_TIMEOUT_MS }),
    results: (roundId: string) => client.get(`/rounds/${id(roundId)}/results`, RoundResults),
    /**
     * Short limits: the round queue re-sends a stalled action every few seconds with the same key, so a lost
     * answer shows "Reconnecting…" after about 12 s at most instead of a long silent "Checking…".
     */
    act: (roundId: string, body: RoundActionRequest, idempotencyKey: string) =>
      client
        .send('POST', `/rounds/${id(roundId)}/actions`, body, RoundView, {
          idempotencyKey,
          attempts: 2,
          timeoutMs: ACTION_TIMEOUT_MS,
        })
        .finally(forgetToday),
    /** A large body from a slow phone: a longer limit than the 10 s default. */
    importHistory: (body: ImportRequest, idempotencyKey: string) =>
      client.send('POST', '/me/import', body, ImportResponse, {
        idempotencyKey,
        timeoutMs: IMPORT_TIMEOUT_MS,
      }),
    deleteMe: () => client.sendEmpty('DELETE', '/me').finally(forgetToday),
    /** ADR-0031: the server picks another made-up name. */
    shuffleName: (league: NameLeague) => client.send('POST', '/me/name', { league }, MeResponse),
    /** ADR-0041: a name the player typed. */
    chooseName: (username: string, league: NameLeague) =>
      client.send('PUT', '/me/name', { username, league }, MeResponse),
    /** ADR-0041: a typed name in the player's own league. */
    reportName: (username: string) => client.sendBody('POST', '/league/name-reports', { username }),
    reportPrivateName: (username: string) =>
      client.sendBody('POST', '/private-leagues/name-reports', { username }),
    /** ADR-0019: what the server has switched on. */
    features: () => client.get('/features', Features),
    achievements: () => client.get('/me/achievements', Achievements),
    achievementsSeen: (ids: readonly string[]) =>
      client.sendBody('POST', '/me/achievements/seen', { ids }),
    showMedals: (ids: readonly string[]) => client.sendBody('PUT', '/me/medals/shown', { ids }),
    startSignIn: (provider: Exclude<SignInMethod, 'email'>, body: SignInStartRequest) =>
      client.send('POST', `/auth/${provider}/start`, body, SignInStartResponse),
    /** Longer than the server's own wait for the email vendor. */
    sendEmailCode: (email: string) =>
      client.send('POST', '/auth/email/start', { email }, EmailCodeResponse, {
        timeoutMs: EMAIL_TIMEOUT_MS,
      }),
    verifyEmailCode: (body: EmailVerifyRequest) =>
      client.send('POST', '/auth/email/verify', body, EmailVerifyResponse),
    signOut: () => client.sendEmpty('DELETE', '/session').finally(forgetToday),
    league: () => client.get('/league', LeagueView),
    joinLeague: () => client.send('POST', '/league/join', {}, LeagueView),
    leaveLeague: () => client.sendEmpty('DELETE', '/league'),
    /** ADR-0040. An invite code goes in the body, never in an address. */
    privateLeagues: () => client.get('/private-leagues', PrivateLeagueList),
    privateLeague: (leagueId: string) =>
      client.get(`/private-leagues/${id(leagueId)}`, PrivateLeague),
    createPrivateLeague: (name?: string) =>
      client.send('POST', '/private-leagues', { name }, PrivateLeague),
    privateLeagueInvite: (code: string) =>
      client.send('POST', '/private-leagues/invite', { code }, PrivateLeagueInvite),
    joinPrivateLeague: (code: string) =>
      client.send('POST', '/private-leagues/join', { code }, PrivateLeague),
    leavePrivateLeague: (leagueId: string) =>
      client.sendEmpty('DELETE', `/private-leagues/${id(leagueId)}/membership`),
    removePrivateLeagueMember: (leagueId: string, memberId: string) =>
      client.send(
        'DELETE',
        `/private-leagues/${id(leagueId)}/members/${id(memberId)}`,
        {},
        PrivateLeague,
      ),
    newPrivateLeagueInvite: (leagueId: string) =>
      client.send('POST', `/private-leagues/${id(leagueId)}/invite`, {}, PrivateLeague),
    renamePrivateLeague: (leagueId: string, name: string) =>
      client.send('POST', `/private-leagues/${id(leagueId)}/name`, { name }, PrivateLeague),
    reportPrivateLeagueName: (leagueId: string) =>
      client.sendEmpty('POST', `/private-leagues/${id(leagueId)}/report-name`),
    /** ADR-0038 */
    reportProblem: (body: ProblemReportRequest) =>
      client.sendBody('POST', '/problem-reports', body),
    /** ADR-0028: remind this browser at a London hour, or stop. */
    saveReminder: (body: ReminderRequest) => client.sendBody('PUT', '/me/reminder', body),
    removeReminder: (endpoint: string) => client.sendBody('DELETE', '/me/reminder', { endpoint }),
  }
}

export type Api = ReturnType<typeof createApi>

/** Undelivered: worth sending again with the same key. A problem answer was delivered and is final. */
export const isTransient = (error: unknown): boolean =>
  error instanceof NetworkError ||
  (error instanceof ApiError && [429, 502, 503, 504].includes(error.status))

/** The ordered action queue of one round (ADR-0010 §7). */
export function createRoundQueue(api: Api, roundId: string) {
  return new ActionQueue<RoundActionRequest, RoundView>(
    (action, key) => api.act(roundId, action, key),
    { isTransient },
  )
}

/** The round a 409 asks the client to adopt (stale_position, round_expired, round_finished). */
export function roundToAdopt(error: unknown): RoundView | null {
  if (!(error instanceof ApiError) || error.status !== 409) return null
  const parsed = RoundView.safeParse(error.problem.round)
  return parsed.success ? parsed.data : null
}
