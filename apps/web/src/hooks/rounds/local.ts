import { roundReducer, toSnapshot, type RoundAction, type RoundState } from '@t10/domain'
import {
  discardUnlimited,
  inspectRound,
  loadRound,
  saveFinished,
  settleActive,
  startRound,
  type LocalDeps,
} from '../game'
import type { OpenedRound, RoundGateway, RoundSession, SessionStatus, StartOptions } from './types'

/** The prototype's round: the domain reducer in the browser, saved to localStorage after every change. */
export class LocalRoundSession implements RoundSession {
  private current: SessionStatus
  private readonly listeners = new Set<() => void>()
  readonly resultsPath: string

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

  async submit(text: string, now: number) {
    const position = this.current.state.current
    const next = this.apply({ type: 'SUBMIT', text, now })
    return next?.slots[position]?.record ?? null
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
