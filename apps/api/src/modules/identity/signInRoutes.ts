import { z } from 'zod'
import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod'
import {
  Features,
  SignInStartRequest,
  SignInStartResponse,
  type SignInResult,
  type SignInReturnTo,
} from '@t10/contracts'
import { readCookie } from '../../platform/cookies'
import { ProblemError, UNSAFE_PROBLEMS, problemResponses } from '../../platform/problem'
import type { RateLimitCheck } from '../../platform/rateLimit'
import {
  GOOGLE_CALLBACK_PATH,
  decodeAttempt,
  encodeAttempt,
  sameState,
  type GoogleSignIn,
} from './google'
import { putCookie, type Identity } from './service'

export const SIGN_IN_COOKIE = '__Host-t10_signin'
/** Long enough to pick an account and pass a second factor. */
const SIGN_IN_SECONDS = 600

const RETURN_PATH: Record<SignInReturnTo, string> = {
  home: '/',
  daily: '/daily',
  league: '/league',
  stats: '/stats',
}

/** Where the callback sends the browser back to; home when the attempt cookie is missing. */
export const returnPath = (returnTo: SignInReturnTo | undefined) =>
  returnTo ? RETURN_PATH[returnTo] : '/'

export interface SignInRoutesDeps {
  identity: Identity
  /** Null when no Google credentials are configured. */
  google: GoogleSignIn | null
  leagues: boolean
  /** ADR-0009 §4: callbacks per IP. Each one costs a call to Google. */
  limit: RateLimitCheck
}

export function signInRoutes({
  identity,
  google,
  leagues,
  limit,
}: SignInRoutesDeps): FastifyPluginAsyncZod {
  return async (app) => {
    app.get(
      '/api/v1/features',
      {
        schema: {
          tags: ['identity'],
          summary: 'What this server has switched on (ADR-0019). The same for everyone.',
          response: { 200: Features, ...problemResponses([429]) },
        },
      },
      async (_request, reply) => {
        reply.header('cache-control', 'no-store')
        return { leagues, signIn: google ? ['google' as const] : [] }
      },
    )

    app.post(
      '/api/v1/auth/google/start',
      {
        schema: {
          tags: ['identity'],
          summary:
            'Begin Google sign-in: sets a 10-minute cookie and returns the address to navigate to (ADR-0019 §2). ' +
            '404 sign_in_off when it is not configured.',
          body: SignInStartRequest,
          response: {
            200: SignInStartResponse,
            ...problemResponses([400, 404, ...UNSAFE_PROBLEMS]),
          },
        },
      },
      async (request, reply) => {
        reply.header('cache-control', 'no-store')
        if (!google) throw new ProblemError(404, 'sign_in_off', 'Sign-in is not available')
        const { url, attempt } = google.start(request.body.returnTo)
        putCookie(reply, SIGN_IN_COOKIE, encodeAttempt(attempt), SIGN_IN_SECONDS)
        return { url }
      },
    )

    app.get(
      GOOGLE_CALLBACK_PATH,
      {
        // The request line carries the authorisation code: keep it out of the logs (ADR-0008 §5).
        logLevel: 'warn',
        schema: {
          tags: ['identity'],
          summary:
            'Where Google returns the browser. Always redirects to the page sign-in started from, with ' +
            '`?signin=linked|existing|cancelled|busy|failed`.',
          querystring: z.object({
            code: z.string().max(2048).optional(),
            state: z.string().max(256).optional(),
            error: z.string().max(256).optional(),
          }),
          response: {
            303: z.null().describe('Back to the app'),
            ...problemResponses([400, 429]),
          },
        },
      },
      async (request, reply) => {
        const { code, state, error } = request.query
        const attempt = decodeAttempt(readCookie(request.headers.cookie, SIGN_IN_COOKIE))
        putCookie(reply, SIGN_IN_COOKIE, '', 0)
        const back = (result: SignInResult) =>
          reply
            .header('cache-control', 'no-store')
            .redirect(`${returnPath(attempt?.returnTo)}?signin=${result}`, 303)
        // The state must match this browser's own attempt, or someone could sign it in to their account.
        if (!google || !attempt || !state || !sameState(state, attempt.state)) return back('failed')
        if (error !== undefined || !code)
          return back(error === 'access_denied' ? 'cancelled' : 'failed')
        try {
          await limit(request)
        } catch (err) {
          // A rate limit is not a failed sign-in: say so, instead of a bare JSON 429 in the player's browser.
          if (err instanceof ProblemError && err.status === 429) {
            request.log.warn('sign-in rate limited')
            return back('busy')
          }
          throw err
        }
        try {
          const subject = await google.finish(code, attempt)
          return back(await identity.signIn(request, reply, { provider: 'google', subject }))
        } catch (err) {
          // A parse error quotes its input, which here is a token.
          const reason =
            err instanceof Error && !(err instanceof SyntaxError) ? err.message : 'malformed token'
          request.log.warn({ reason }, 'sign-in failed')
          return back('failed')
        }
      },
    )
  }
}
