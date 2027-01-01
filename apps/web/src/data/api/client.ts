import type { z } from 'zod'
import { BOT_CHECK_HEADER, Problem } from '@t10/contracts'
import { ServerClock } from './serverClock'

/** A response with an RFC 9457 problem body (4xx/5xx). `problem.round` carries the round to adopt on a 409. */
export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly problem: Problem,
  ) {
    super(`${status} ${problem.type}: ${problem.detail ?? problem.title}`)
    this.name = 'ApiError'
  }

  get type(): string {
    return this.problem.type
  }
}

/** No response at all (offline, DNS, connection reset), after every retry. */
export class NetworkError extends Error {
  constructor(readonly cause: unknown) {
    super('Network request failed')
    this.name = 'NetworkError'
  }
}

/** No complete answer within the time limit: the connection is treated as lost (a NetworkError after retries). */
export class RequestTimeout extends Error {
  constructor(readonly ms: number) {
    super(`No response within ${ms} ms`)
    this.name = 'RequestTimeout'
  }
}

/** A 2xx body that doesn't match the contract: client and server disagree, so nothing is trusted. */
export class ContractError extends Error {
  constructor(
    readonly path: string,
    readonly issues: unknown,
  ) {
    super(`Response from ${path} does not match the contract`)
    this.name = 'ContractError'
  }
}

type Method = 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE'

export interface RequestOptions {
  /** Sent as `Idempotency-Key`. A retry reuses it, so the server applies the request at most once. */
  idempotencyKey?: string
  /** 204 answers null instead of failing (for example GET /me without a session). */
  allowNoContent?: boolean
  /** At most this many attempts for this request (never more than the client's own). */
  attempts?: number
  /** Overrides the client's per-attempt time limit for this request, in ms. */
  timeoutMs?: number
  /** From a bot check already run (ADR-0053). If the server refuses it, the check runs again as usual. */
  botToken?: string | undefined
}

export interface ApiClientOptions {
  baseUrl?: string
  fetch?: typeof fetch
  clock?: ServerClock
  /** Attempts per request, including the first. */
  attempts?: number
  /** Base of the exponential backoff, in ms. */
  backoffMs?: number
  /**
   * Time limit per attempt, in ms, covering the response and its body. A mobile connection can drop without an
   * error (a handover, a locked phone), leaving fetch waiting forever; past the limit the attempt counts as a
   * network failure, so it is retried (when safe) and the round shows "Reconnecting…" instead of hanging.
   */
  timeoutMs?: number
  sleep?: (ms: number) => Promise<void>
  random?: () => number
  /**
   * Runs the bot check (ADR-0024 §2) and answers with its token. Used when the server refuses a request with
   * `bot_check_required`; the request is then sent again with the token. Rejects when the check can't be passed.
   */
  botCheck?: (siteKey: string, signal?: AbortSignal) => Promise<string>
  /** Told of every attempt that got no answer, before any retry, so the app can check its connection. */
  onNoAnswer?: () => void
}

/** Statuses worth retrying: the server or a proxy was briefly unavailable. */
const TRANSIENT = new Set([502, 503, 504])
/** Longest Retry-After the client waits for on its own; longer waits surface as an error. */
const MAX_RETRY_AFTER_MS = 10_000

/** A token can be refused once for being stale; a second refusal is final. */
const MAX_BOT_CHECKS = 2

const delay = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms))

function serverNowOf(body: unknown): number | null {
  if (typeof body !== 'object' || body === null) return null
  const direct = 'serverNow' in body ? body.serverNow : undefined
  const nested =
    'round' in body &&
    typeof body.round === 'object' &&
    body.round !== null &&
    'serverNow' in body.round
      ? body.round.serverNow
      : undefined
  const value = direct ?? nested
  return typeof value === 'string' ? Date.parse(value) : null
}

/**
 * Same-origin JSON client for /api/v1 (ADR-0008). The session cookie rides along (`credentials: 'same-origin'`).
 * Retries network failures and 502/503/504 with exponential backoff and full jitter, but only when a retry is
 * safe: GETs, and writes that carry an Idempotency-Key. Every `serverNow` it sees feeds the ServerClock.
 */
export class ApiClient {
  readonly clock: ServerClock
  private readonly baseUrl: string
  private readonly fetchImpl: typeof fetch
  private readonly attempts: number
  private readonly backoffMs: number
  private readonly timeoutMs: number
  private readonly sleep: (ms: number) => Promise<void>
  private readonly random: () => number
  private readonly botCheck: ApiClientOptions['botCheck']
  private readonly onNoAnswer: ApiClientOptions['onNoAnswer']

  constructor(options: ApiClientOptions = {}) {
    this.baseUrl = options.baseUrl ?? '/api/v1'
    this.fetchImpl = options.fetch ?? ((input, init) => fetch(input, init))
    this.clock = options.clock ?? new ServerClock()
    this.attempts = options.attempts ?? 4
    this.backoffMs = options.backoffMs ?? 300
    this.timeoutMs = options.timeoutMs ?? 10_000
    this.sleep = options.sleep ?? delay
    this.random = options.random ?? Math.random
    this.botCheck = options.botCheck
    this.onNoAnswer = options.onNoAnswer
  }

  get<S extends z.ZodType>(
    path: string,
    schema: S,
    options?: RequestOptions & { allowNoContent?: false },
  ): Promise<z.infer<S>>
  get<S extends z.ZodType>(
    path: string,
    schema: S,
    options: RequestOptions & { allowNoContent: true },
  ): Promise<z.infer<S> | null>
  get<S extends z.ZodType>(
    path: string,
    schema: S,
    options: RequestOptions = {},
  ): Promise<z.infer<S> | null> {
    return this.request('GET', path, undefined, schema, options)
  }

  send<S extends z.ZodType>(
    method: Exclude<Method, 'GET'>,
    path: string,
    body: unknown,
    schema: S,
    options: RequestOptions = {},
  ): Promise<z.infer<S>> {
    return this.request(method, path, body, schema, options) as Promise<z.infer<S>>
  }

  /** For 204-only writes (DELETE /me, DELETE /session). */
  async sendEmpty(
    method: Exclude<Method, 'GET'>,
    path: string,
    options: RequestOptions = {},
  ): Promise<void> {
    await this.request(method, path, undefined, null, { ...options, allowNoContent: true })
  }

  /** Like `sendEmpty`, with a JSON body, for a 204 answer. */
  async sendBody(method: Exclude<Method, 'GET'>, path: string, body: unknown): Promise<void> {
    await this.request(method, path, body, null, { allowNoContent: true })
  }

  /** Runs the bot check before a request needs it (ADR-0053). Null when it can't be passed, or was stopped. */
  async passBotCheck(siteKey: string, signal: AbortSignal): Promise<string | null> {
    return (await this.botCheck?.(siteKey, signal).catch(() => null)) ?? null
  }

  private backoff(attempt: number): number {
    return Math.floor(this.random() * this.backoffMs * 2 ** (attempt - 1))
  }

  /** One attempt: the response and its JSON body, or a RequestTimeout once `timeoutMs` has passed. */
  private async exchange(
    url: string,
    init: RequestInit,
    timeoutMs: number,
  ): Promise<{ res: Response; json: unknown; receivedAt: number }> {
    const controller = new AbortController()
    let timer: ReturnType<typeof setTimeout> | undefined
    const timeout = new Promise<never>((_, reject) => {
      timer = setTimeout(() => {
        reject(new RequestTimeout(timeoutMs))
        controller.abort()
      }, timeoutMs)
    })
    const work = (async () => {
      const res = await this.fetchImpl(url, { ...init, signal: controller.signal })
      const receivedAt = this.clock.localNow()
      const json: unknown = res.status === 204 ? null : await res.json().catch(() => null)
      return { res, json, receivedAt }
    })()
    // Settles after the race is lost to the timeout (aborted): nothing is waiting on it then.
    work.catch(() => {})
    try {
      return await Promise.race([work, timeout])
    } finally {
      clearTimeout(timer)
    }
  }

  private async request<S extends z.ZodType>(
    method: Method,
    path: string,
    body: unknown,
    schema: S | null,
    options: RequestOptions,
  ): Promise<z.infer<S> | null> {
    const retryable = method === 'GET' || options.idempotencyKey !== undefined
    const headers: Record<string, string> = { accept: 'application/json' }
    if (body !== undefined) headers['content-type'] = 'application/json'
    if (options.idempotencyKey) headers['idempotency-key'] = options.idempotencyKey
    if (options.botToken) headers[BOT_CHECK_HEADER] = options.botToken
    const init: RequestInit = {
      method,
      headers,
      credentials: 'same-origin',
      ...(body !== undefined && { body: JSON.stringify(body) }),
    }

    const attempts = Math.min(options.attempts ?? this.attempts, this.attempts)
    const timeoutMs = options.timeoutMs ?? this.timeoutMs
    let botChecks = 0
    for (let attempt = 1; ; attempt++) {
      const last = !retryable || attempt >= attempts
      const sentAt = this.clock.localNow()
      let res: Response
      let json: unknown
      let receivedAt: number
      try {
        ;({ res, json, receivedAt } = await this.exchange(
          `${this.baseUrl}${path}`,
          init,
          timeoutMs,
        ))
      } catch (err) {
        this.onNoAnswer?.()
        if (last) throw new NetworkError(err)
        await this.sleep(this.backoff(attempt))
        continue
      }

      if (TRANSIENT.has(res.status) && !last) {
        await this.sleep(this.backoff(attempt))
        continue
      }
      if (res.status === 429 && !last) {
        const after = Number(res.headers.get('retry-after')) * 1000
        if (Number.isFinite(after) && after > 0 && after <= MAX_RETRY_AFTER_MS) {
          await this.sleep(after)
          continue
        }
      }
      if (res.status === 204) {
        if (options.allowNoContent) return null
        throw new ContractError(path, 'unexpected 204')
      }

      const serverNow = serverNowOf(json)
      if (serverNow !== null) this.clock.observe(sentAt, receivedAt, serverNow)

      if (!res.ok) {
        const parsed = Problem.safeParse(json)
        const problem: Problem = parsed.success
          ? parsed.data
          : { type: 'http_error', title: res.statusText || 'Request failed', status: res.status }
        if (
          problem.type === 'bot_check_required' &&
          problem.siteKey !== undefined &&
          this.botCheck &&
          botChecks < MAX_BOT_CHECKS
        ) {
          botChecks++
          const token = await this.botCheck(problem.siteKey).catch(() => null)
          if (token !== null) {
            headers[BOT_CHECK_HEADER] = token
            // The refused try did nothing on the server, so it doesn't count as an attempt.
            attempt--
            continue
          }
        }
        throw new ApiError(res.status, problem)
      }
      if (schema === null) return null
      const parsed = schema.safeParse(json)
      if (!parsed.success) throw new ContractError(path, parsed.error.issues)
      return parsed.data
    }
  }
}
