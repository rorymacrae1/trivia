import type { FastifyBaseLogger, FastifyRequest } from 'fastify'
import { z } from 'zod'
import { BOT_CHECK_HEADER } from '@t10/contracts'
import { ProblemError } from './problem'
import type { RateLimitCheck } from './rateLimit'
import type { Reporter } from './reporter'

const VERIFY_URL = 'https://challenges.cloudflare.com/turnstile/v0/siteverify'
const VERIFY_TIMEOUT_MS = 5_000
/** Cloudflare's documented maximum. */
const MAX_TOKEN_LENGTH = 2048

/** Errors about the player's token. Any other is about our keys or Cloudflare itself. */
const TOKEN_ERRORS = new Set(['invalid-input-response', 'timeout-or-duplicate'])

const Verdict = z.object({
  success: z.boolean(),
  'error-codes': z.array(z.string()).default([]),
})

/**
 * Guards an action a script would want to repeat. A request without a token is refused before it uses up any of
 * `limit`, because every browser's first try comes without one.
 */
export type BotCheck = (request: FastifyRequest, limit?: RateLimitCheck) => Promise<void>

/** Without keys: the rate limit alone. */
export const noBotCheck: BotCheck = async (request, limit) => limit?.(request)

/**
 * Cloudflare Turnstile (ADR-0024 §2). A refusal is 403 `bot_check_required` with the site key, and the browser
 * answers it by running the check and sending the request again. When Cloudflare can't answer, or refuses our own
 * keys, the player is let through and we are told: an outage there must not close the game.
 */
export function createTurnstileCheck({
  siteKey,
  secretKey,
  reporter,
  fetch: fetchImpl = fetch,
}: {
  siteKey: string
  secretKey: string
  reporter: Reporter
  fetch?: typeof fetch
}): BotCheck {
  const refused = () =>
    new ProblemError(
      403,
      'bot_check_required',
      'Bot check required',
      `Send a fresh Turnstile token in ${BOT_CHECK_HEADER}.`,
      {},
      { siteKey },
    )

  async function verify(token: string, log: FastifyBaseLogger): Promise<boolean> {
    let codes: string[]
    try {
      const res = await fetchImpl(VERIFY_URL, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ secret: secretKey, response: token }),
        signal: AbortSignal.timeout(VERIFY_TIMEOUT_MS),
      })
      const verdict = Verdict.parse(await res.json())
      if (verdict.success) return true
      codes = verdict['error-codes']
      if (codes.some((c) => TOKEN_ERRORS.has(c))) return false
    } catch (err) {
      codes = [err instanceof Error ? err.name : 'unknown']
    }
    log.error({ codes }, 'bot check unavailable, letting the request through')
    reporter.alert('bot-check', 'The bot check is not working, so bots are let through')
    return true
  }

  return async (request, limit) => {
    const token = request.headers[BOT_CHECK_HEADER]
    if (typeof token !== 'string' || token === '' || token.length > MAX_TOKEN_LENGTH)
      throw refused()
    await limit?.(request)
    if (!(await verify(token, request.log))) {
      request.log.warn('bot check failed')
      throw refused()
    }
  }
}
