import {
  CategoriesResponse,
  DailyToday,
  HistoryPage,
  ImportResponse,
  MeResponse,
  PlayerStats,
  RoundResults,
  RoundView,
  type ImportRequest,
  type RoundActionRequest,
  type StartRoundRequest,
} from '@t10/contracts'
import { ApiClient, ApiError, NetworkError } from './client'
import { ActionQueue } from './actionQueue'

/** Typed /api/v1 calls (packages/contracts). Writes take the Idempotency-Key the caller generated. */
export function createApi(client: ApiClient = new ApiClient()) {
  const id = encodeURIComponent
  return {
    client,
    clock: client.clock,
    /** Null without a session; never creates a player. */
    me: () => client.get('/me', MeResponse, { allowNoContent: true }),
    dailyToday: () => client.get('/daily/today', DailyToday),
    categories: () => client.get('/categories', CategoriesResponse),
    history: (cursor?: string, limit?: number) => {
      const q = new URLSearchParams()
      if (cursor) q.set('cursor', cursor)
      if (limit) q.set('limit', String(limit))
      const qs = q.toString()
      return client.get(`/me/history${qs ? `?${qs}` : ''}`, HistoryPage)
    },
    stats: () => client.get('/me/stats', PlayerStats),
    /** 201 new, 200 resumed or replayed: the body is the same RoundView either way. */
    startRound: (body: StartRoundRequest, idempotencyKey: string) =>
      client.send('POST', '/rounds', body, RoundView, { idempotencyKey }),
    round: (roundId: string) => client.get(`/rounds/${id(roundId)}`, RoundView),
    results: (roundId: string) => client.get(`/rounds/${id(roundId)}/results`, RoundResults),
    act: (roundId: string, body: RoundActionRequest, idempotencyKey: string) =>
      client.send('POST', `/rounds/${id(roundId)}/actions`, body, RoundView, { idempotencyKey }),
    importHistory: (body: ImportRequest, idempotencyKey: string) =>
      client.send('POST', '/me/import', body, ImportResponse, { idempotencyKey }),
    deleteMe: () => client.sendEmpty('DELETE', '/me'),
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
