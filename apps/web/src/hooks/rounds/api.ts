import { countPlayed } from '../../lib/usage'
import type { RoundActionRequest, RoundView, StartRoundRequest } from '@t10/contracts'
import { lostOf } from '../../data/api/lost'
import {
  CHECK_WAIT_MAX_MS,
  START_WAIT_MAX_MS,
  remainingMs,
  roundReducer,
  type AnswerRecord,
  type AnswerResult,
  type Difficulty,
  type Question,
  type QuestionSlot,
  type RoundAction,
  type RoundState,
} from '@t10/domain'
import { ApiError } from '../../data/api/client'
import { createRoundQueue, roundToAdopt, type Api } from '../../data/api/endpoints'
import type { ActionOutcome } from '../../data/api/actionQueue'
import { z } from 'zod'
import { readKey, removeKey, writeKey } from '../../storage'
import { routeIdOf } from '../../data/views/api'
import { parseRoundId } from '../../lib/roundId'
import type {
  OpenedRound,
  RoundGateway,
  RoundInspection,
  RoundSession,
  SessionStatus,
  StartOptions,
  StartOutcome,
  SubmitOutcome,
} from './types'
import { UnscoredAnswers } from './unscored'

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const ms = (iso: string) => Date.parse(iso)
/** The half-typed answer kept across a reload (`api-draft`): for one round and one question only. */
const apiDraftSchema = z
  .object({ roundId: z.string(), position: z.number().int().min(0), text: z.string() })
  .nullable()

/** Wait before re-sending a stalled action (the transport has already retried with backoff). */
const STALL_RETRY_MS = 2000
/** A bot check's token is good for five minutes; an older one than this is replaced (ADR-0053). */
const TOKEN_KEEP_MS = 4 * 60_000
/** An EXPIRE the server found early (client clock ahead) is sent again after this. */
const EXPIRE_RETRY_MS = 750
const EXPIRE_RETRIES = 8

/**
 * A question as the server shows it during play: prompt and rank hint, no answers (ADR-0010 §8). The reducer
 * only reads `id` for the actions the client applies itself; SUBMIT never runs here, so nothing is matched
 * against the empty answer lists.
 */
function promptOnly(
  q: RoundView['questions'][number],
  difficulty: RoundView['difficulty'],
): Question {
  return {
    schemaVersion: 2,
    contentVersion: 1,
    id: q.questionId,
    prompt: q.prompt,
    rankHint: q.rankHint,
    ...(q.explainer !== undefined && { explainer: q.explainer }),
    categoryId: q.categoryId,
    difficulty: difficulty === 'mixed' ? 'medium' : difficulty,
    contentType: 'objective',
    ranking: { metric: '', order: 'desc', rankingEffectiveDate: '', methodology: '' },
    answers: [],
    extraAnswers: [],
    sources: [],
    verification: { approvalStatus: 'verified', lastVerifiedOn: null },
    checklist: {
      clearAndUnambiguous: false,
      answersVerified: false,
      difficultyAppropriate: false,
      interestingReveal: false,
      reviewerNote: '',
    },
  }
}

/** What the browser remembers that the server's view leaves out: what was typed, and when. */
interface Memo {
  inputs: Map<number, string>
  /** Milliseconds since the start of the player's last action on each question: orders the feedback chip. */
  at: Map<number, number>
}

function resultOf(slot: RoundView['slots'][number], input: string): AnswerResult {
  const f = slot.feedback
  switch (f?.kind) {
    case 'ranked':
      return {
        kind: 'ranked',
        rank: f.rank,
        entry: { rank: f.rank, canonical: f.matched, aliases: [] },
        via: f.shared ? 'shared' : 'exact',
      }
    case 'extra':
      // The server keeps the reserve answer's name back until the end; the player's own words stand in.
      return {
        kind: 'extra',
        rank: f.rank,
        entry: { rank: f.rank, canonical: input, aliases: [] },
        via: 'exact',
      }
    case 'ambiguous':
      return { kind: 'ambiguous', candidates: [] }
    default:
      return { kind: 'none' }
  }
}

/** The server's round as a domain RoundState, so Gameplay renders it like a local one. */
export function stateOf(view: RoundView, memo: Memo): RoundState {
  const slots: QuestionSlot[] = view.slots.map((slot, i) => {
    const at = memo.at.get(i) ?? 0
    if (slot.status !== 'answered') {
      return {
        status: slot.status,
        skips: slot.skips,
        lastSkipAtMs: slot.status === 'skipped' ? at : null,
        ...(slot.retried && { retried: true }),
        record: null,
      }
    }
    const input =
      memo.inputs.get(i) ?? (slot.feedback?.kind === 'ranked' ? slot.feedback.matched : '')
    const record: AnswerRecord = {
      questionId: view.questions[i]?.questionId ?? '',
      input,
      result: resultOf(slot, input),
      points: slot.feedback?.points ?? 0,
      ...lostOf(slot.feedback),
      atMs: at,
      skips: slot.skips,
    }
    return {
      status: 'answered',
      skips: slot.skips,
      lastSkipAtMs: null,
      ...(slot.retried && { retried: true }),
      record,
    }
  })
  const finished = view.status !== 'playing'
  return {
    phase: finished ? 'finished' : 'playing',
    config: {
      roundId: routeIdOf(view),
      mode: view.mode,
      ...(view.dateKey !== null && { dateKey: view.dateKey }),
      difficulty: view.difficulty,
      timing: view.timing,
      durationMs: view.durationMs,
      questions: view.questions.map((q) => promptOnly(q, view.difficulty)),
    },
    startedAt: ms(view.startedAt),
    endsAt: view.endsAt === null ? null : ms(view.endsAt),
    pausedAt: view.pausedAt === null ? null : ms(view.pausedAt),
    // Already inside `endsAt`; only `atMs` of the client's own guesses would use it.
    pausedMs: 0,
    finishedAt: finished ? ms(view.serverNow) : null,
    endReason: view.endReason,
    slots,
    current: view.current,
    draft: '',
    help: view.help ?? null,
    // Left undefined by a server that can't reveal an answer, so the button isn't offered (ADR-0055).
    reveal: view.reveal,
  }
}

type Local = Exclude<RoundAction, { type: 'SUBMIT' }>

function requestOf(
  action: Local,
  position: number,
  draft: string,
  /** ADR-0054, when the server takes it: `shown` for CONTINUE and RETRY, the draft's time for EXPIRE. */
  at: { shown?: string; now?: string },
): RoundActionRequest | null {
  switch (action.type) {
    case 'SKIP':
      return { type: 'SKIP', position }
    case 'GOTO':
      return { type: 'GOTO', position, target: action.index }
    case 'FINISH':
      return { type: 'FINISH' }
    case 'CONTINUE':
      return { type: 'CONTINUE', position, ...(at.shown && { at: at.shown }) }
    case 'HELP':
      return { type: 'HELP', position, kind: action.kind }
    case 'RETRY':
      return { type: 'RETRY', position, ...(at.shown && { at: at.shown }) }
    case 'EXPIRE':
      return draft.trim()
        ? { type: 'EXPIRE', position, draft: action.draft ?? draft, ...(at.now && { at: at.now }) }
        : { type: 'EXPIRE', position }
    default:
      return null
  }
}

/**
 * A round the server runs (ADR-0010 §7). Shown state = the last state the server confirmed, with the actions
 * still on their way applied on top by the same reducer (skip, go to, continue, finish: none of them scores).
 * Answers wait for the server's feedback ("Checking…"). Actions go one at a time, in order, each with its own
 * Idempotency-Key kept through retries. A 409 carries the round as it really is, and the client adopts it.
 */
export class ApiRoundSession implements RoundSession {
  readonly routeId: string
  readonly resultsPath: string
  private readonly roundId: string
  private confirmed: RoundState
  private pending: Local[] = []
  private draft = ''
  private checking = 0
  private offline = false
  private expireRetries = 0
  private readonly unscored = new UnscoredAnswers()
  /** The server knows suggestions. One that predates them refuses `suggest` (ADR-0033). */
  private suggests = false
  /** The server gives back slow sends and replies (ADR-0054). */
  private credits = false
  /** When the last answer's result reached the player, until the action that ends its rest. */
  private shownAt: number | null = null
  private readonly memo: Memo = { inputs: new Map(), at: new Map() }
  private readonly queue
  private readonly listeners = new Set<() => void>()
  private readonly timers = new Set<number>()
  private snapshot: SessionStatus
  /** Off screen: timers stop and new actions are ignored until `connect`. */
  private disposed = true
  private readonly onOnline = () => this.queue.resume()

  constructor(
    private readonly api: Api,
    view: RoundView,
  ) {
    this.routeId = routeIdOf(view)
    this.roundId = view.roundId
    this.resultsPath = `/play/${view.roundId}/results`
    this.confirmed = stateOf(view, this.memo)
    this.suggests = view.suggestion !== undefined
    this.credits = view.creditsWaits === true
    this.queue = createRoundQueue(api, view.roundId)
    this.queue.subscribe(({ stalled }) => {
      const offline = stalled !== null && stalled !== undefined
      if (offline && !this.offline) this.later(() => this.queue.resume(), STALL_RETRY_MS)
      if (offline !== this.offline) {
        this.offline = offline
        this.emit()
      }
    })
    this.restoreDraft()
    this.snapshot = this.compute()
  }

  /** The half-typed answer survives a reload: it is kept for this round and question only. */
  private restoreDraft() {
    if (this.confirmed.phase !== 'playing') return
    const saved = readKey('api-draft', apiDraftSchema, null)
    if (saved && saved.roundId === this.roundId && saved.position === this.confirmed.current) {
      this.draft = saved.text
    }
  }

  private setDraft(text: string) {
    this.draft = text
    if (text) writeKey('api-draft', { roundId: this.roundId, position: this.shown().current, text })
    else if (readKey('api-draft', apiDraftSchema, null)?.roundId === this.roundId)
      removeKey('api-draft')
  }

  private get startedAt() {
    return this.confirmed.startedAt ?? 0
  }

  private later(run: () => void, delay: number) {
    const id = window.setTimeout(() => {
      this.timers.delete(id)
      if (!this.disposed) run()
    }, delay)
    this.timers.add(id)
  }

  /** Confirmed state with the in-flight actions applied. */
  private shown(): RoundState {
    return this.pending.reduce((s, a) => roundReducer(s, a), this.confirmed)
  }

  private compute(): SessionStatus {
    const state = this.shown()
    return {
      state: state.phase === 'playing' ? { ...state, draft: this.draft } : state,
      checking: this.checking > 0,
      offline: this.offline,
      settled: this.confirmed.phase === 'finished',
    }
  }

  private emit() {
    this.snapshot = this.compute()
    for (const l of this.listeners) l()
  }

  status() {
    return this.snapshot
  }

  subscribe(listener: () => void) {
    this.listeners.add(listener)
    return () => {
      this.listeners.delete(listener)
    }
  }

  private adopt(view: RoundView) {
    this.suggests = view.suggestion !== undefined
    this.credits = view.creditsWaits === true
    this.confirmed = stateOf(view, this.memo)
  }

  /** The rest runs from when the player sees the result, as the server will count it (ADR-0054). */
  private restFromNow() {
    const { pausedAt, endsAt } = this.confirmed
    if (!this.credits || pausedAt === null || endsAt === null) return
    this.shownAt = this.api.clock.now()
    const late = Math.max(0, Math.min(this.shownAt - pausedAt, CHECK_WAIT_MAX_MS))
    this.confirmed = { ...this.confirmed, pausedAt: pausedAt + late, endsAt: endsAt + late }
  }

  /** Reads the round again after an answer the client can't use: the server's word is final. */
  private async refresh() {
    try {
      this.adopt(await this.api.round(this.roundId))
    } catch {
      // Offline or gone: the next action or reload tries again.
    }
    this.emit()
  }

  private async send(
    request: RoundActionRequest,
    optimistic: Local | null,
  ): Promise<ActionOutcome<RoundView>> {
    if (optimistic) this.pending.push(optimistic)
    const outcome = await this.queue.enqueue(request)
    if (optimistic) this.pending = this.pending.filter((a) => a !== optimistic)
    if (outcome.kind === 'ok') this.adopt(outcome.result)
    else if (outcome.kind === 'failed') {
      this.pending = []
      const view = roundToAdopt(outcome.error)
      if (view) this.adopt(view)
      else await this.refresh()
    }
    return outcome
  }

  act(action: Local) {
    if (this.disposed) return
    if (action.type === 'SET_DRAFT') {
      if (this.shown().phase === 'playing') {
        this.setDraft(action.text)
        this.emit()
      }
      return
    }
    // An answer is with the server: it decides what happens next, including at the deadline.
    if (this.checking > 0) return
    const before = this.shown()
    const step: Local = action.type === 'EXPIRE' ? { type: 'EXPIRE', now: action.now } : action
    if (roundReducer(before, step) === before) return
    const draft = this.draft
    const request = requestOf(action, before.current, draft, {
      ...(this.shownAt !== null && { shown: new Date(this.shownAt).toISOString() }),
      ...(this.credits && { now: new Date(action.now).toISOString() }),
    })
    if (!request) return
    this.shownAt = null
    const position = before.current
    if (action.type === 'SKIP' || action.type === 'GOTO') {
      this.memo.at.set(position, action.now - this.startedAt)
    }
    const scoresDraft = request.type === 'EXPIRE' && request.draft !== undefined
    if (scoresDraft) {
      this.memo.inputs.set(position, draft.trim())
      this.memo.at.set(position, this.confirmed.config.durationMs ?? 0)
      this.checking++
    }
    if (action.type !== 'CONTINUE' && action.type !== 'HELP') this.setDraft('')
    const sent = this.send(request, step)
    this.emit()
    void sent.then((outcome) => {
      if (scoresDraft) this.checking--
      // EXPIRE before the server's deadline is a no-op (our clock ran ahead): ask again shortly.
      if (
        action.type === 'EXPIRE' &&
        outcome.kind === 'ok' &&
        outcome.result.status === 'playing' &&
        this.expireRetries < EXPIRE_RETRIES
      ) {
        this.expireRetries++
        this.setDraft(draft)
        this.pending.push(step)
        this.later(() => {
          this.pending = this.pending.filter((a) => a !== step)
          this.act({ type: 'EXPIRE', now: action.now, ...(draft && { draft }) })
        }, EXPIRE_RETRY_MS)
      }
      this.emit()
    })
  }

  async submit(text: string, now: number): Promise<SubmitOutcome | null> {
    const before = this.shown()
    const trimmed = text.trim()
    if (this.disposed || this.checking > 0 || before.phase !== 'playing' || !trimmed) return null
    const position = before.current
    const lastAt = this.memo.at.get(position)
    this.memo.inputs.set(position, trimmed)
    this.memo.at.set(position, now - this.startedAt)
    this.setDraft('')
    this.checking++
    this.emit()
    const suggest = this.suggests && !this.unscored.has(position, text)
    const at = this.credits ? { at: new Date(now).toISOString() } : {}
    const outcome = await this.send(
      { type: 'SUBMIT', position, text, ...(suggest && { suggest }), ...at },
      null,
    )
    this.checking--
    if (outcome.kind === 'ok') this.restFromNow()
    const suggestion = outcome.kind === 'ok' ? outcome.result.suggestion : null
    if (suggestion) {
      this.memo.inputs.delete(position)
      if (lastAt === undefined) this.memo.at.delete(position)
      else this.memo.at.set(position, lastAt)
      this.unscored.add(position, text)
      this.setDraft(suggestion.kind === 'near' ? suggestion.text : text)
      this.emit()
      return { kind: 'suggested', suggestion }
    }
    this.emit()
    if (outcome.kind === 'dropped') return null
    const record = this.confirmed.slots[position]?.record
    return record ? { kind: 'scored', record } : null
  }

  connect() {
    this.disposed = false
    window.addEventListener('online', this.onOnline)
    this.queue.resume()
    return () => {
      this.disposed = true
      for (const id of this.timers) window.clearTimeout(id)
      this.timers.clear()
      window.removeEventListener('online', this.onOnline)
    }
  }
}

/** The server's remaining time for a round view, as Gameplay would show it. */
function remainingOf(api: Api, view: RoundView): number | null {
  const state = stateOf(view, { inputs: new Map(), at: new Map() })
  if (state.endsAt === null) return null
  return Math.max(0, remainingMs(state, api.clock.now()) ?? 0)
}

const problemType = (error: unknown) => (error instanceof ApiError ? error.type : null)

/** Rounds on the server (plan M5f). Play URLs carry the server's round id, so a reload resumes the round. */
export class ApiRounds implements RoundGateway {
  /** The round `start` just created, questions included, so opening it needs no second request (ADR-0052). */
  private started: RoundView | null = null

  /** The bot check run ahead of the round (ADR-0053). `at`: when it passed; null while it runs. */
  private check: { token: Promise<string | null>; at: number | null; stop: () => void } | null =
    null
  /** Stops the check `start` is waiting for; null when it isn't waiting. */
  private stopWaiting: (() => void) | null = null
  /** A round is being created, or has been: no new player is left to check. */
  private checked = false

  constructor(private readonly api: Api) {}

  prepare(siteKey: string) {
    if (this.checked || (this.check && this.usable(this.check))) return
    const controller = new AbortController()
    const check: NonNullable<ApiRounds['check']> = {
      token: this.api.client.passBotCheck(siteKey, controller.signal),
      at: null,
      stop: () => controller.abort(),
    }
    this.check = check
    void check.token.then((token) => {
      if (token !== null) check.at = this.api.clock.now()
      else if (this.check === check) this.check = null
    })
  }

  dropPrepared() {
    this.stopWaiting?.()
    if (this.check?.at !== null) return
    this.check.stop()
    this.check = null
  }

  private usable({ at }: { at: number | null }): boolean {
    return at === null || this.api.clock.now() - at < TOKEN_KEEP_MS
  }

  /**
   * The token of the check run ahead, waiting for one still running. It works once. Throws when the player left
   * meanwhile: they must not find a round started behind them.
   */
  private async takeToken(): Promise<string | undefined> {
    const check = this.check
    this.check = null
    if (!check || !this.usable(check)) return undefined
    let left = false
    this.stopWaiting = () => {
      left = true
      check.stop()
    }
    const token = await check.token
    this.stopWaiting = null
    if (left) throw new Error('The player left before the round was created')
    return token ?? undefined
  }

  /** Used once, and only while it is new: after that the server knows better. */
  private takeStarted(roundId: string): RoundView | null {
    const view = this.started
    this.started = null
    if (view?.roundId !== roundId) return null
    return this.api.clock.now() - ms(view.serverNow) <= START_WAIT_MAX_MS ? view : null
  }

  async inspect(routeId: string): Promise<RoundInspection> {
    const meta = parseRoundId(routeId)
    if (!meta.valid || !meta.difficulty) return { kind: 'invalid' }
    if (meta.mode === 'unlimited') return { kind: 'ready' }
    const day = meta.catchUpDate
      ? (await this.api.catchUp()).days.find((d) => d.dateKey === meta.catchUpDate)
      : await this.api.dailyToday()
    const s = day?.difficulties[meta.difficulty as Difficulty]
    if (!day || !s) return { kind: 'unavailable' }
    if (s.status === 'finished') {
      return { kind: 'played', score: s.score ?? 0, maxScore: 60, dateKey: day.dateKey }
    }
    if (s.status === 'playing' && s.roundId) {
      return { kind: 'resume', remainingMs: remainingOf(this.api, await this.api.round(s.roundId)) }
    }
    return s.published ? { kind: 'ready' } : { kind: 'unavailable' }
  }

  async start(routeId: string, options: StartOptions): Promise<StartOutcome> {
    const meta = parseRoundId(routeId)
    if (!meta.valid || !meta.difficulty) return { kind: 'failed', reason: 'error' }
    const body: StartRoundRequest =
      meta.mode === 'daily'
        ? { mode: 'daily', difficulty: meta.difficulty as Difficulty }
        : meta.catchUpDate
          ? {
              mode: 'catchup',
              date: meta.catchUpDate,
              difficulty: meta.difficulty as Difficulty,
            }
          : {
              mode: 'unlimited',
              difficulty: meta.difficulty,
              categories: [...options.categories],
              relaxed: options.relaxed,
            }
    const before = this.checked
    this.checked = true
    try {
      const view = await this.api.startRound(body, crypto.randomUUID(), await this.takeToken())
      countPlayed()
      this.started = view
      return view.status === 'playing'
        ? { kind: 'started', playPath: `/play/${view.roundId}` }
        : { kind: 'failed', reason: 'played' }
    } catch (error) {
      this.checked = before
      switch (problemType(error)) {
        case 'not_enough_questions':
        case 'validation_failed':
          return { kind: 'failed', reason: 'pool' }
        case 'daily_already_played':
          return { kind: 'failed', reason: 'played' }
        case 'daily_not_published':
        case 'catch_up_closed':
          return { kind: 'failed', reason: 'unavailable' }
        case 'bot_check_required':
          return { kind: 'failed', reason: 'bot' }
        default:
          return { kind: 'failed', reason: 'error' }
      }
    }
  }

  async open(playId: string): Promise<OpenedRound> {
    if (!UUID.test(playId)) {
      return parseRoundId(playId).valid
        ? { kind: 'none', introPath: `/play/${playId}/intro` }
        : { kind: 'invalid' }
    }
    let view: RoundView
    try {
      view = this.takeStarted(playId) ?? (await this.api.round(playId))
    } catch (error) {
      if (error instanceof ApiError && error.status === 404) return { kind: 'invalid' }
      throw error
    }
    if (view.status === 'finished')
      return { kind: 'finished', resultsPath: `/play/${playId}/results` }
    if (view.status === 'abandoned')
      return { kind: 'none', introPath: `/play/${routeIdOf(view)}/intro` }
    return { kind: 'playing', session: new ApiRoundSession(this.api, view) }
  }

  /** The server finalises overdue rounds itself; a running Daily shows in `/daily/today`. */
  async settle() {
    return null
  }

  /** Unlimited rounds left running end on the server (abandoned at their deadline). */
  async discardUnlimited() {}
}
