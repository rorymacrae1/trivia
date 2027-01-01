import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

type Options = Record<string, unknown> & {
  sitekey: string
  callback: (token: string) => void
  'error-callback': (code?: string) => boolean
  'before-interactive-callback': () => void
}

const script = () =>
  document.head.querySelector<HTMLScriptElement>('script[src*="challenges.cloudflare.com"]')

/** Fresh each time: the module remembers that it loaded Cloudflare's script. */
async function runBotCheck(siteKey: string) {
  return (await import('./botCheck')).runBotCheck(siteKey)
}

describe('runBotCheck (ADR-0024 §2)', () => {
  let options: Options | undefined
  let host: HTMLElement | undefined
  const remove = vi.fn()

  beforeEach(() => {
    vi.resetModules()
    vi.useFakeTimers()
    remove.mockClear()
    options = host = undefined
  })
  afterEach(() => {
    vi.useRealTimers()
    script()?.remove()
    delete window.turnstile
    document.body.replaceChildren()
  })

  /** Starts a check and lets Cloudflare's script arrive. */
  async function start() {
    const result = runBotCheck('site-key')
    result.catch(() => {})
    await vi.waitFor(() => expect(script()).not.toBeNull())
    window.turnstile = {
      render: (el, o) => {
        host = el
        options = o as unknown as Options
        return 'widget-1'
      },
      remove,
    }
    script()?.dispatchEvent(new Event('load'))
    await vi.waitFor(() => expect(options).toBeDefined())
    return result
  }
  const started = async () => {
    const result = start()
    result.catch(() => {})
    await vi.waitFor(() => expect(options).toBeDefined())
    return { result }
  }

  it('answers with the token and leaves nothing on the page', async () => {
    const { result } = await started()
    expect(options).toMatchObject({ sitekey: 'site-key', appearance: 'interaction-only' })
    expect(host?.parentElement).toBe(document.body)
    options?.callback('token')
    await expect(result).resolves.toBe('token')
    expect(remove).toHaveBeenCalledWith('widget-1')
    expect(document.body.childElementCount).toBe(0)
  })

  it('goes inside an open dialog, where it can be clicked', async () => {
    const dialog = document.createElement('dialog')
    dialog.setAttribute('open', '')
    document.body.append(dialog)
    const { result } = await started()
    expect(host?.parentElement).toBe(dialog)
    options?.callback('token')
    await result
  })

  it('fails when Cloudflare says so', async () => {
    const { result } = await started()
    expect(options?.['error-callback']('300010')).toBe(true)
    await expect(result).rejects.toThrow('300010')
  })

  it('gives up after 20 seconds, unless the player has a box to tick', async () => {
    const first = await started()
    const gaveUp = expect(first.result).rejects.toThrow('timed out')
    await vi.advanceTimersByTimeAsync(20_000)
    await gaveUp

    options = undefined
    const { runBotCheck: again } = await import('./botCheck')
    const second = again('site-key')
    await vi.waitFor(() => expect(options).toBeDefined())
    // Set by the assignment in render, which the compiler can't see.
    const shown = options as Options | undefined
    shown?.['before-interactive-callback']()
    await vi.advanceTimersByTimeAsync(60_000)
    shown?.callback('late')
    await expect(second).resolves.toBe('late')
  })

  it('a blocked script fails, and the next try loads it again', async () => {
    const blocked = runBotCheck('site-key')
    const failed = expect(blocked).rejects.toThrow('did not load')
    await vi.waitFor(() => expect(script()).not.toBeNull())
    script()?.dispatchEvent(new Event('error'))
    await failed
    expect(script()).toBeNull()
    const { result } = await started()
    options?.callback('token')
    await expect(result).resolves.toBe('token')
  })

  it('takes its box off the page when it is no longer wanted', async () => {
    const controller = new AbortController()
    window.turnstile = {
      render: (el, o) => {
        host = el
        options = o as unknown as Options
        return 'widget-1'
      },
      remove,
    }
    const result = (await import('./botCheck')).runBotCheck('site-key', controller.signal)
    result.catch(() => {})
    await vi.waitFor(() => expect(script()).not.toBeNull())
    script()?.dispatchEvent(new Event('load'))
    await vi.waitFor(() => expect(options).toBeDefined())
    controller.abort()
    await expect(result).rejects.toThrow()
    expect(host?.isConnected).toBe(false)
    expect(remove).toHaveBeenCalledWith('widget-1')
  })
})
