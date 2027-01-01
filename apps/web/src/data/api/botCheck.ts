import { botBox } from '../../lib/botBox'
import styles from './botCheck.module.css'

/** The parts of Cloudflare Turnstile's script this file uses (ADR-0024 §2). */
interface Turnstile {
  render: (
    container: HTMLElement,
    options: {
      sitekey: string
      appearance: 'interaction-only'
      callback: (token: string) => void
      'error-callback': (code?: string) => boolean
      'before-interactive-callback': () => void
    },
  ) => string | undefined
  remove: (widgetId: string) => void
}

declare global {
  interface Window {
    turnstile?: Turnstile
  }
}

const SCRIPT = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit'
/** Without an answer or a question for the player by then, something is blocking it. */
const TIMEOUT_MS = 20_000

let loading: Promise<Turnstile> | null = null

/** Loaded on first need, so a player who already has an account never downloads it. */
function load(): Promise<Turnstile> {
  loading ??= new Promise<Turnstile>((resolve, reject) => {
    const script = document.createElement('script')
    const fail = () => {
      script.remove()
      loading = null
      reject(new Error('The bot check did not load'))
    }
    script.src = SCRIPT
    script.async = true
    script.onload = () => (window.turnstile ? resolve(window.turnstile) : fail())
    script.onerror = fail
    document.head.append(script)
  })
  return loading
}

/**
 * Runs Cloudflare's check and answers with a token that works once, for five minutes. Nothing shows unless Cloudflare
 * wants the player to tick a box. Rejects when the check fails, is blocked, or is stopped by `signal`.
 */
export async function runBotCheck(siteKey: string, signal?: AbortSignal): Promise<string> {
  let timer: ReturnType<typeof setTimeout> | undefined
  const host = document.createElement('div')
  host.className = styles.host ?? ''
  let remove = () => {}
  try {
    return await new Promise<string>((resolve, reject) => {
      timer = setTimeout(() => reject(new Error('The bot check timed out')), TIMEOUT_MS)
      signal?.addEventListener('abort', () => reject(new Error('The bot check was stopped')))
      load().then((turnstile) => {
        if (signal?.aborted) return
        // An open dialog makes the rest of the page unclickable, so the box has to be inside it.
        ;(document.querySelector('dialog[open]') ?? document.body).append(host)
        const id = turnstile.render(host, {
          sitekey: siteKey,
          appearance: 'interaction-only',
          callback: resolve,
          'error-callback': (code) => {
            reject(new Error(`The bot check failed (${code ?? 'no code'})`))
            return true
          },
          // The player has a box to tick: they get as long as they need.
          'before-interactive-callback': () => {
            clearTimeout(timer)
            botBox.show(true)
          },
        })
        if (id === undefined) reject(new Error('The bot check did not start'))
        else remove = () => turnstile.remove(id)
      }, reject)
    })
  } finally {
    clearTimeout(timer)
    botBox.show(false)
    remove()
    host.remove()
  }
}
