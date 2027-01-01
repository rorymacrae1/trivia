import {
  deadlineAt,
  droppedAtDeadline,
  roundReducer,
  suggestionFor,
  toSnapshot,
  type RoundAction,
  type RoundState,
} from '@t10/domain'
import {
  discardUnlimited,
  inspectRound,
  loadRound,
  saveFinished,
  settleActive,
  startRound,
  type LocalDeps,
} from '../game'
import type {
  OpenedRound,
  RoundGateway,
  RoundSession,
  SessionStatus,
  StartOptions,
  SubmitOutcome,
} from './types'
import { UnscoredAnswers } from './unscored'

/** The prototype's round: the domain reducer in the browser, saved to localStorage after every change. */
export class LocalRoundSession implements RoundSession {
  private current: SessionStatus
  private readonly listeners = new Set<() => void>()
  readonly resultsPath: string
  /** Kept while the round is open: a reload starts the count again (the server's count doesn't). */
  private readonly suggestions = new Map<number, number>()
  private readonly unscored = new UnscoredAnswers()

  constructor(
    private readonly deps: LocalDeps,
    readonly routeId: string,
    initial: RoundState,
  ) {
    this.resultsPath = `/play/${routeId}/results`
    this.current = { state: initial, checking: false, offline: false, settled: false }
  }

  status() {
    return this.current
  }

  subscribe(listener: () => void) {
    this.listeners.add(listener)
    return () => {
      this.listeners.delete(listener)
    }
  }

  private set(patch: Partial<SessionStatus>) {
    this.current = { ...this.current, ...patch }
    for (const l of this.listeners) l()
  }

  private apply(action: RoundAction): RoundState | null {
    const prev = this.current.state
    const next = roundReducer(prev, action)
    if (next === prev) return null
    this.set({ state: next })
    if (next.phase === 'playing') {
      const snapshot = toSnapshot(next)
      if (snapshot) void this.deps.progress.saveActive(snapshot)
    } else if (next.phase === 'finished') {
      void saveFinished(this.deps, next).then(() => this.set({ settled: true }))
    }
    return next
  }

  act(action: Exclude<RoundAction, { type: 'SUBMIT' }>) {
    this.apply(action)
  }

  async submit(text: string, now: number): Promise<SubmitOutcome | null> {
    const { state } = this.current
    const position = state.current
    const used = this.suggestions.get(position) ?? 0
    const found = suggestionFor(state, text, now, used)
    // Typed again after a suggestion means "score it", but the answer already shown never scores (ADR-0055).
    const suggestion =
      found?.kind !== 'revealed' && this.unscored.has(position, text) ? null : found
    if (suggestion) {
      if (suggestion.kind !== 'revealed') this.suggestions.set(position, used + 1)
      this.unscored.add(position, text)
      this.apply({ type: 'CONTINUE', now })
      this.apply({ type: 'SET_DRAFT', text: suggestion.kind === 'near' ? suggestion.text : text })
      return { kind: 'suggested', suggestion }
    }
    const deadline = deadlineAt(state, now)
    if (deadline !== null && now >= deadline && droppedAtDeadline(state, text)) {
      this.apply({ type: 'EXPIRE', now })
      return null
    }
    const next = this.apply({ type: 'SUBMIT', text, now })
    const record = next?.slots[position]?.record
    return record ? { kind: 'scored', record } : null
  }

  connect() {
    return () => {}
  }
}

export class LocalRounds implements RoundGateway {
  constructor(private readonly deps: LocalDeps) {}

  inspect(routeId: string) {
    return inspectRound(this.deps, routeId)
  }

  /** No server, so no bot check. */
  prepare() {}
  dropPrepared() {}

  async start(routeId: string, options: StartOptions) {
    const ok = await startRound(this.deps, routeId, options)
    return ok
      ? { kind: 'started' as const, playPath: `/play/${routeId}` }
      : { kind: 'failed' as const, reason: 'pool' as const }
  }

  async open(routeId: string): Promise<OpenedRound> {
    const loaded = await loadRound(this.deps, routeId)
    if (loaded.kind === 'playing') {
      return { kind: 'playing', session: new LocalRoundSession(this.deps, routeId, loaded.state) }
    }
    if (loaded.kind === 'finished')
      return { kind: 'finished', resultsPath: `/play/${routeId}/results` }
    return { kind: 'none', introPath: `/play/${routeId}/intro` }
  }

  async settle() {
    const active = await settleActive(this.deps)
    return active?.mode === 'daily' ? active.roundId : null
  }

  discardUnlimited() {
    return discardUnlimited(this.deps)
  }
}
