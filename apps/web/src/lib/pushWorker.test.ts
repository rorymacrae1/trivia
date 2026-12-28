import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it, vi } from 'vitest'

/** `public/push-sw.js` runs in the service worker, so it is loaded here with a stand-in for `self`. */
const source = readFileSync(resolve(__dirname, '../../public/push-sw.js'), 'utf8')

interface Shown {
  title: string
  tag: string
  close(): void
}
type PushListener = (event: { data: unknown; waitUntil(p: Promise<unknown>): void }) => void

/** Like iOS: a second notification with the same tag is added, not swapped in. */
function worker(getNotifications?: () => Promise<Shown[]>) {
  let shown: Shown[] = []
  const listeners: Record<string, PushListener> = {}
  const registration = {
    getNotifications: vi.fn(
      getNotifications ??
        (({ tag }: { tag: string }) => Promise.resolve(shown.filter((n) => n.tag === tag))),
    ),
    showNotification: vi.fn((title: string, { tag }: { tag: string }) => {
      const n: Shown = {
        title,
        tag,
        close: () => {
          shown = shown.filter((x) => x !== n)
        },
      }
      shown.push(n)
      return Promise.resolve()
    }),
  }
  const self = {
    registration,
    addEventListener: (type: string, fn: PushListener) => (listeners[type] = fn),
  }
  new Function('self', source)(self)
  const push = (title: string) => {
    let done: Promise<unknown> = Promise.resolve()
    listeners.push?.({ data: { json: () => ({ title }) }, waitUntil: (p) => (done = p) })
    return done
  }
  return { push, registration, titles: () => shown.map((n) => n.title) }
}

describe('the push worker', () => {
  it('leaves one reminder when two arrive together', async () => {
    const w = worker()
    await Promise.all([w.push('late'), w.push('now')])
    expect(w.titles()).toEqual(['now'])
  })

  it('still shows the reminder when the older ones cannot be read', async () => {
    // Safari takes the permission away from a site whose push shows nothing.
    const w = worker(() => Promise.reject(new Error('no')))
    await w.push('now')
    await w.push('next')
    expect(w.registration.showNotification).toHaveBeenCalledTimes(2)
  })
})
