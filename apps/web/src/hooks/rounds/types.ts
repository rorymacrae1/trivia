import type { AnswerRecord, RoundAction, RoundState, Suggestion } from '@t10/domain'

/**
 * Where rounds are played (plan M5f step 3): the reducer and localStorage (`local`), or the server (`api`,
 * ADR-0010), which scores answers and owns the clock. Screens see the same `RoundState` either way.
 */

export type RoundInspection =
  | { kind: 'invalid' }
  | { kind: 'played'; score: number; maxScore: number; dateKey: string | null }
  /** Another Daily or catch-up round is still running and must be finished first (local only). */
  | { kind: 'blocked'; resumeId: string }
  | { kind: 'resume'; remainingMs: number | null }
  /** No Daily for this difficulty: today's isn't published (API), or the catch-up day has closed (ADR-0029). */
  | { kind: 'unavailable' }
  | { kind: 'ready' }

export interface StartOptions {
  categories: readonly string[]
  relaxed: boolean
}

export type StartOutcome =
  | { kind: 'started'; playPath: string }
  /** `pool`: not enough questions for that mix. `played`: this Daily is already done. */
  | { kind: 'failed'; reason: 'pool' | 'played' | 'unavailable' | 'bot' | 'error' }

export type OpenedRound =
  | { kind: 'invalid' }
  | { kind: 'playing'; session: RoundSession }
  | { kind: 'finished'; resultsPath: string }
  | { kind: 'none'; introPath: string }

export interface RoundGateway {
  /** What the intro screen offers for a route round id (`daily-easy`, `catchup-2026-12-20-easy`, `unl-mixed`). Never starts a round. */
  inspect(routeId: string): Promise<RoundInspection>
  /**
   * Gets a new player's bot check out of the way while they read the rules (ADR-0053), so `start` doesn't wait for it.
   * Calling it again is free: it only acts when there is no usable check.
   */
  prepare(siteKey: string): void
  /** The player left before starting: stops a check still running. */
  dropPrepared(): void
  start(routeId: string, options: StartOptions): Promise<StartOutcome>
  /** The round at a play URL: the route id (local) or the server's round id (API). */
  open(playId: string): Promise<OpenedRound>
  /** Closes rounds whose deadline passed while the app was closed. The running Daily's route id, if any. */
  settle(): Promise<string | null>
  /** Setup always starts a fresh Unlimited round; a Daily round in progress is left alone. */
  discardUnlimited(): Promise<void>
}

export interface SessionStatus {
  state: RoundState
  /** An answer (or the draft at the deadline) is with the server: "Checking…". Never true locally. */
  checking: boolean
  /** Actions couldn't reach the server; they are kept in order and retried with the same keys. */
  offline: boolean
  /** The finished round is stored (local) or confirmed by the server (API): its results page is ready. */
  settled: boolean
}

/** What came of locking an answer in: its score, or a suggestion with nothing scored yet (ADR-0033). */
export type SubmitOutcome =
  { kind: 'scored'; record: AnswerRecord } | { kind: 'suggested'; suggestion: Suggestion }

/** One running round. */
export interface RoundSession {
  /** Route round id: `daily-easy`, `unl-mixed`. */
  readonly routeId: string
  readonly resultsPath: string
  status(): SessionStatus
  subscribe(listener: () => void): () => void
  /** Every action but SUBMIT. API mode applies it at once and sends it in order. */
  act(action: Exclude<RoundAction, { type: 'SUBMIT' }>): void
  /**
   * Scores the draft, or suggests an answer it nearly fits: a `near` one is then the draft, for the player to
   * confirm. Null if neither happened (the round ended first, or the server moved on).
   */
  submit(text: string, now: number): Promise<SubmitOutcome | null>
  /**
   * While the round is on screen: retries, timers and the browser's `online` event. Returns the disconnect.
   * Actions already sent keep going after it, so leaving the screen loses nothing.
   */
  connect(): () => void
}
