import { describe, expect, it } from 'vitest'
import { ActionQueue, type QueueStatus } from './actionQueue'

class Transient extends Error {}

interface Call {
  action: string
  key: string
  settle: (outcome: { ok: string } | { error: unknown }) => void
}

/** A transport whose calls the test settles one by one. */
function transport() {
  const calls: Call[] = []
  let inFlight = 0
  let maxInFlight = 0
  const send = (action: string, key: string) =>
    new Promise<string>((resolve, reject) => {
      inFlight++
      maxInFlight = Math.max(maxInFlight, inFlight)
      calls.push({
        action,
        key,
        settle: (o) => {
          inFlight--
          if ('ok' in o) resolve(o.ok)
          else reject(o.error)
        },
      })
    })
  return { send, calls, maxInFlight: () => maxInFlight }
}

const tick = () => new Promise((r) => setTimeout(r, 0))

function queue() {
  const t = transport()
  let n = 0
  const q = new ActionQueue<string, string>(t.send, {
    isTransient: (e) => e instanceof Transient,
    newKey: () => `key-${++n}`,
  })
  return { q, t }
}

describe('ActionQueue (ADR-0010 §7)', () => {
  it('sends in order, one at a time, each with its own key', async () => {
    const { q, t } = queue()
    const a = q.enqueue('SUBMIT')
    const b = q.enqueue('SKIP')
    await tick()
    expect(t.calls.map((c) => c.action)).toEqual(['SUBMIT'])
    t.calls[0]?.settle({ ok: 'view-1' })
    await expect(a).resolves.toEqual({ kind: 'ok', result: 'view-1' })
    await tick()
    t.calls[1]?.settle({ ok: 'view-2' })
    await expect(b).resolves.toEqual({ kind: 'ok', result: 'view-2' })
    expect(t.calls.map((c) => c.key)).toEqual(['key-1', 'key-2'])
    expect(t.maxInFlight()).toBe(1)
    expect(q.status).toEqual({ pending: 0, stalled: null })
  })

  it('an undelivered action stalls at the head; resume re-sends it with the same key, then the rest', async () => {
    const { q, t } = queue()
    const statuses: QueueStatus[] = []
    q.subscribe((s) => statuses.push(s))
    const a = q.enqueue('SUBMIT')
    const b = q.enqueue('CONTINUE')
    await tick()
    const offline = new Transient('offline')
    t.calls[0]?.settle({ error: offline })
    await tick()
    expect(q.status).toEqual({ pending: 2, stalled: offline })
    expect(t.calls).toHaveLength(1)

    q.resume()
    await tick()
    expect(t.calls.map((c) => [c.action, c.key])).toEqual([
      ['SUBMIT', 'key-1'],
      ['SUBMIT', 'key-1'],
    ])
    t.calls[1]?.settle({ ok: 'v1' })
    await expect(a).resolves.toEqual({ kind: 'ok', result: 'v1' })
    await tick()
    t.calls[2]?.settle({ ok: 'v2' })
    await expect(b).resolves.toEqual({ kind: 'ok', result: 'v2' })
    expect(statuses.at(-1)).toEqual({ pending: 0, stalled: null })
  })

  it('a refused action fails and drops everything queued behind it', async () => {
    const { q, t } = queue()
    const a = q.enqueue('SKIP')
    const b = q.enqueue('SUBMIT')
    const c = q.enqueue('CONTINUE')
    await tick()
    const stale = new Error('409 stale_position')
    t.calls[0]?.settle({ error: stale })
    await expect(a).resolves.toEqual({ kind: 'failed', error: stale })
    await expect(b).resolves.toEqual({ kind: 'dropped' })
    await expect(c).resolves.toEqual({ kind: 'dropped' })
    expect(t.calls).toHaveLength(1)
    // The queue keeps working afterwards.
    const d = q.enqueue('GOTO')
    await tick()
    t.calls[1]?.settle({ ok: 'v' })
    await expect(d).resolves.toEqual({ kind: 'ok', result: 'v' })
  })

  it('clear drops what is waiting but lets the action in flight finish', async () => {
    const { q, t } = queue()
    const a = q.enqueue('SUBMIT')
    const b = q.enqueue('SKIP')
    await tick()
    q.clear()
    await expect(b).resolves.toEqual({ kind: 'dropped' })
    t.calls[0]?.settle({ ok: 'v' })
    await expect(a).resolves.toEqual({ kind: 'ok', result: 'v' })
    await tick()
    expect(t.calls).toHaveLength(1)
    expect(q.status.pending).toBe(0)
  })
})
