/** What happened to one queued action. */
export type ActionOutcome<R> =
  | { kind: 'ok'; result: R }
  /** The server answered with an error (for example 409 stale_position): later actions were dropped. */
  | { kind: 'failed'; error: unknown }
  /** Removed before it was sent: an earlier action failed, or the queue was cleared. */
  | { kind: 'dropped' }

export interface QueueStatus {
  /** Actions waiting or in flight. */
  pending: number
  /** Set when the head action could not reach the server after its retries; `resume()` tries it again. */
  stalled: unknown
}

export interface ActionQueueOptions {
  /** True when an error means "not delivered, try again later" (no answer from the server). */
  isTransient: (error: unknown) => boolean
  newKey?: () => string
}

interface Entry<A, R> {
  action: A
  key: string
  resolve: (outcome: ActionOutcome<R>) => void
}

/**
 * ADR-0010 §7: one round's actions, sent in order with one in flight. Each action gets its Idempotency-Key when
 * queued and keeps it through every retry, so the server applies it at most once.
 *
 * - The server answers (2xx): resolve `ok`, send the next.
 * - The server refuses (4xx/5xx problem): resolve `failed` and drop the rest, which were built on a position the
 *   server didn't accept; the caller adopts the server's round and queues from there.
 * - No answer after the transport's retries: stall with the action still at the head. `resume()` re-sends it
 *   with the same key; nothing behind it is sent first.
 */
export class ActionQueue<A, R> {
  private entries: Entry<A, R>[] = []
  private running = false
  private stalledError: unknown = null
  private listeners = new Set<(status: QueueStatus) => void>()
  private readonly newKey: () => string

  constructor(
    private readonly send: (action: A, idempotencyKey: string) => Promise<R>,
    private readonly options: ActionQueueOptions,
  ) {
    this.newKey = options.newKey ?? (() => crypto.randomUUID())
  }

  get status(): QueueStatus {
    return { pending: this.entries.length, stalled: this.stalledError }
  }

  subscribe(listener: (status: QueueStatus) => void): () => void {
    this.listeners.add(listener)
    return () => this.listeners.delete(listener)
  }

  enqueue(action: A): Promise<ActionOutcome<R>> {
    return new Promise((resolve) => {
      this.entries.push({ action, key: this.newKey(), resolve })
      this.emit()
      void this.pump()
    })
  }

  /** Re-sends a stalled head action with its original key. */
  resume(): void {
    if (this.stalledError === null) return
    this.stalledError = null
    this.emit()
    void this.pump()
  }

  /** Drops everything not yet in flight. */
  clear(): void {
    const keep = this.running ? this.entries.slice(0, 1) : []
    for (const e of this.entries.slice(keep.length)) e.resolve({ kind: 'dropped' })
    this.entries = keep
    if (!this.running) this.stalledError = null
    this.emit()
  }

  private emit(): void {
    const status = this.status
    for (const l of this.listeners) l(status)
  }

  private async pump(): Promise<void> {
    if (this.running || this.stalledError !== null) return
    this.running = true
    try {
      for (let head = this.entries[0]; head; head = this.entries[0]) {
        let outcome: ActionOutcome<R>
        try {
          outcome = { kind: 'ok', result: await this.send(head.action, head.key) }
        } catch (error) {
          if (this.options.isTransient(error)) {
            this.stalledError = error
            this.emit()
            return
          }
          outcome = { kind: 'failed', error }
        }
        this.entries.shift()
        head.resolve(outcome)
        if (outcome.kind === 'failed') {
          for (const e of this.entries) e.resolve({ kind: 'dropped' })
          this.entries = []
        }
        this.emit()
      }
    } finally {
      this.running = false
    }
  }
}
