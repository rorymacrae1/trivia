import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createConnection, RECHECK_MS } from './connection'

let network = true
let hidden = false
const say = (type: 'online' | 'offline') => {
  network = type === 'online'
  window.dispatchEvent(new Event(type))
}
const show = (visible: boolean) => {
  hidden = !visible
  document.dispatchEvent(new Event('visibilitychange'))
}
const pass = (ms: number) => vi.advanceTimersByTimeAsync(ms)

function open(reaches: boolean) {
  const world = { reaches }
  const reach = vi.fn(async () => world.reaches)
  const connection = createConnection(reach)
  const changed = vi.fn()
  const close = connection.subscribe(changed)
  closers.push(close)
  return { world, reach, connection, changed, close }
}
let closers: (() => void)[] = []

beforeEach(() => {
  vi.useFakeTimers()
  network = true
  hidden = false
  vi.spyOn(navigator, 'onLine', 'get').mockImplementation(() => network)
  vi.spyOn(document, 'hidden', 'get').mockImplementation(() => hidden)
})
afterEach(() => {
  closers.forEach((close) => close())
  closers = []
  vi.useRealTimers()
  vi.restoreAllMocks()
})

describe('connection', () => {
  it('trusts a working browser without a single request', async () => {
    const { reach, connection } = open(true)
    await pass(120_000)
    expect(connection.online()).toBe(true)
    expect(reach).not.toHaveBeenCalled()
  })

  it('is offline at once when the network goes, and when the app opens without one', async () => {
    const a = open(false)
    say('offline')
    expect(a.connection.online()).toBe(false)
    expect(a.changed).toHaveBeenCalledOnce()
    const b = open(false)
    expect(b.connection.online()).toBe(false)
  })

  it('stays offline on a network with no internet, until the game answers', async () => {
    const { world, connection } = open(false)
    say('offline')
    await pass(0)
    say('online')
    await pass(10_000)
    expect(connection.online()).toBe(false)
    world.reaches = true
    await pass(30_000)
    expect(connection.online()).toBe(true)
  })

  it('finds out from a request with no answer that the network leads nowhere', async () => {
    const { reach, connection } = open(false)
    connection.suspect()
    connection.suspect()
    await pass(0)
    expect(reach).toHaveBeenCalledOnce()
    expect(connection.online()).toBe(false)
  })

  it('does not call it offline when only the game server is down', async () => {
    const { connection, changed } = open(true)
    connection.suspect()
    await pass(0)
    expect(connection.online()).toBe(true)
    expect(changed).not.toHaveBeenCalled()
  })

  it('does not lock out a connected computer whose browser says it is offline', async () => {
    const { connection } = open(true)
    say('offline')
    await pass(0)
    expect(connection.online()).toBe(true)
  })

  it('checks once more when the browser says offline but a check got through: it may have been just in time', async () => {
    const { world, reach, connection } = open(true)
    say('offline')
    await pass(0)
    world.reaches = false
    await pass(RECHECK_MS[0])
    expect(reach).toHaveBeenCalledTimes(2)
    expect(connection.online()).toBe(false)
  })

  it('stops checking once a second one got through, though the browser still says offline', async () => {
    const { reach, connection } = open(true)
    say('offline')
    await pass(600_000)
    expect(reach).toHaveBeenCalledTimes(2)
    expect(connection.online()).toBe(true)
  })

  it('checks less and less often, and starts afresh when a network appears', async () => {
    const { reach } = open(false)
    say('offline')
    await pass(0)
    expect(reach).toHaveBeenCalledTimes(1)
    for (const [i, ms] of RECHECK_MS.entries()) {
      await pass(ms - 1)
      expect(reach).toHaveBeenCalledTimes(i + 1)
      await pass(1)
      expect(reach).toHaveBeenCalledTimes(i + 2)
    }
    say('online')
    await pass(RECHECK_MS[0])
    expect(reach).toHaveBeenCalledTimes(RECHECK_MS.length + 3)
  })

  it('rests while the page is hidden, and checks as soon as it is shown', async () => {
    const { world, reach, connection } = open(false)
    say('offline')
    await pass(0)
    show(false)
    await pass(600_000)
    expect(reach).toHaveBeenCalledTimes(1)
    world.reaches = true
    show(true)
    await pass(0)
    expect(connection.online()).toBe(true)
  })

  it('notices on being shown that the network went while the phone was asleep', async () => {
    const { connection, changed } = open(false)
    network = false
    show(true)
    await pass(0)
    expect(connection.online()).toBe(false)
    expect(changed).toHaveBeenCalled()
  })

  it('ignores the answer to a check that a dropped network overtook', async () => {
    const answers: ((ok: boolean) => void)[] = []
    const connection = createConnection(() => new Promise((done) => answers.push(done)))
    closers.push(connection.subscribe(() => {}))
    connection.suspect()
    say('offline')
    answers[0]?.(true)
    await pass(0)
    expect(connection.online()).toBe(false)
    answers[1]?.(false)
    await pass(0)
    expect(connection.online()).toBe(false)
  })

  it('stops checking when nothing is listening', async () => {
    const { reach, close } = open(false)
    say('offline')
    await pass(0)
    close()
    await pass(600_000)
    expect(reach).toHaveBeenCalledTimes(1)
  })
})
