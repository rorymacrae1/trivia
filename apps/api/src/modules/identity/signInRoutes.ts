import { z } from 'zod'
import type { FastifyReply, FastifyRequest } from 'fastify'
import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod'
import {
  EmailCodeRequest,
  EmailCodeResponse,
  EmailVerifyRequest,
  EmailVerifyResponse,
  Features,
  SignInStartRequest,
  SignInStartResponse,
  type SignInResult,
  type SignInReturnTo,
} from '@t10/contracts'
import type { BotCheck } from '../../platform/botCheck'
import { readCookie } from '../../platform/cookies'
import { ProblemError, UNSAFE_PROBLEMS, problemResponses } from '../../platform/problem'
import type { RateLimitCheck } from '../../platform/rateLimit'
import { EMAIL_CODE_SECONDS, type EmailCodes } from './emailCode'
import {
  OidcProviderName,
  callbackPath,
  decodeAttempt,
  encodeAttempt,
  sameState,
  type OidcSignIn,
} from './oidc'
import { putCookie, type Identity, type Login } from './service'

export const SIGN_IN_COOKIE = '__Host-t10_signin'
export const EMAIL_COOKIE = '__Host-t10_email'
/** Long enough to pick an account and pass a second factor. */
const SIGN_IN_SECONDS = 600

const LABEL: Record<OidcProviderName, string> = { google: 'Google', apple: 'Apple' }

/** How Google and Apple say that the player pressed Cancel. */
const CANCELLED = new Set(['access_denied', 'user_cancelled_authorize'])

const RETURN_PATH: Record<SignInReturnTo, string> = {
  home: '/',
  daily: '/daily',
  league: '/league',
  stats: '/stats',
  settings: '/settings',
  // Without the date and scores: the browser remembers which challenge it was (ADR-0036).
  challenge: '/beat',
}

/** Where the callback sends the browser back to; home when the attempt cookie is missing. */
export const returnPath = (returnTo: SignInReturnTo | undefined) =>
  returnTo ? RETURN_PATH[returnTo] : '/'

export interface SignInRoutesDeps {
  identity: Identity
  /** ADR-0024 §2: asked before a sign-in begins or a code is sent. */
  botCheck: BotCheck
  /** ADR-0053: its public key, or null when it is off. */
  botCheckKey: string | null
  /** Null when a provider has no credentials configured. */
  providers: Record<OidcProviderName, OidcSignIn | null>
  leagues: boolean
  leagueTiers: boolean
  achievements: boolean
  /** ADR-0028: the public VAPID key when Daily reminders are on, else null. */
  reminderKey: string | null
  /** ADR-0009 §4: callbacks per IP. Each one costs a call to the provider. */
  limit: RateLimitCheck
  /** Null when no email sender is configured. */
  email: EmailCodes | null
  /** Codes sent, and codes checked, per IP. The limits per address are in `emailCode.ts`. */
  emailLimit: RateLimitCheck
  verifyLimit: RateLimitCheck
}

export function signInRoutes({
  identity,
  botCheck,
  botCheckKey,
  providers,
  leagues,
  leagueTiers,
  achievements,
  reminderKey,
  limit,
  email,
  emailLimit,
  verifyLimit,
}: SignInRoutesDeps): FastifyPluginAsyncZod {
  const off = () => new ProblemError(404, 'sign_in_off', 'Sign-in is not available')

  /** The player a login is being added to, or undefined for a plain sign-in. */
  async function linkTarget(request: FastifyRequest, reply: FastifyReply, link: boolean) {
    if (!link) return undefined
    const playerId = await identity.registeredPlayer(request, reply)
    if (!playerId) throw new ProblemError(401, 'no_session', 'Sign in first')
    return playerId
  }

  const complete = (
    request: FastifyRequest,
    reply: FastifyReply,
    login: Login,
    linkTo: string | undefined,
  ) =>
    linkTo === undefined
      ? identity.signIn(request, reply, login)
      : identity.addLogin(request, reply, linkTo, login)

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
        return {
          leagues,
          leagueTiers,
          achievements,
          reminderKey,
          botCheckKey,
          signIn: [
            ...OidcProviderName.options.filter((name) => providers[name]),
            ...(email ? ['email' as const] : []),
          ],
        }
      },
    )

    for (const name of OidcProviderName.options) {
      const provider = providers[name]
      app.post(
        `/api/v1/auth/${name}/start`,
        {
          schema: {
            tags: ['identity'],
            summary:
              `Begin ${LABEL[name]} sign-in: sets a 10-minute cookie and returns the address to navigate to ` +
              '(ADR-0019 §2). With `link`, adds the login to the signed-in player (ADR-0022 §4). 404 sign_in_off when ' +
              'it is not configured.',
            body: SignInStartRequest,
            response: {
              200: SignInStartResponse,
              ...problemResponses([400, 401, 404, ...UNSAFE_PROBLEMS]),
            },
          },
        },
        async (request, reply) => {
          reply.header('cache-control', 'no-store')
          if (!provider) throw off()
          await botCheck(request)
          const linkTo = await linkTarget(request, reply, request.body.link)
          const { url, attempt } = provider.start(request.body.returnTo, linkTo)
          putCookie(reply, SIGN_IN_COOKIE, encodeAttempt(attempt), SIGN_IN_SECONDS)
          return { url }
        },
      )

      app.get(
        callbackPath(name),
        {
          // The request line carries the authorisation code: keep it out of the logs (ADR-0008 §5).
          logLevel: 'warn',
          schema: {
            tags: ['identity'],
            summary:
              `Where ${LABEL[name]} returns the browser. Always redirects to the page sign-in started from, with ` +
              '`?signin=linked|existing|added|taken|cancelled|busy|failed`.',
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
          if (!provider || attempt?.provider !== name || !state || !sameState(state, attempt.state))
            return back('failed')
          if (error !== undefined || !code)
            return back(error !== undefined && CANCELLED.has(error) ? 'cancelled' : 'failed')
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
            const login = { provider: name, subject: await provider.finish(code, attempt) }
            return back(await complete(request, reply, login, attempt.linkTo))
          } catch (err) {
            // A parse error quotes its input, which here is a token.
            const reason =
              err instanceof Error && !(err instanceof SyntaxError)
                ? err.message
                : 'malformed token'
            request.log.warn({ reason, provider: name }, 'sign-in failed')
            return back('failed')
          }
        },
      )
    }

    app.post(
      '/api/v1/auth/email/start',
      {
        schema: {
          tags: ['identity'],
          summary:
            'Send a six-digit sign-in code (ADR-0022 §3): sets a 10-minute cookie, and the code only works with it. ' +
            'The answer never says whether the address has an account. 404 sign_in_off when it is not configured.',
          body: EmailCodeRequest,
          response: {
            200: EmailCodeResponse,
            ...problemResponses([400, 404, 503, ...UNSAFE_PROBLEMS]),
          },
        },
      },
      async (request, reply) => {
        reply.header('cache-control', 'no-store')
        if (!email) throw off()
        await botCheck(request, emailLimit)
        let token: string
        try {
          token = await email.start(request.body.email)
        } catch (err) {
          if (err instanceof ProblemError) throw err
          request.log.error({ err }, 'sign-in email not sent')
          throw new ProblemError(503, 'email_not_sent', 'Email not sent', 'Try again in a moment.')
        }
        putCookie(reply, EMAIL_COOKIE, token, EMAIL_CODE_SECONDS)
        return { expiresInSeconds: EMAIL_CODE_SECONDS }
      },
    )

    app.post(
      '/api/v1/auth/email/verify',
      {
        schema: {
          tags: ['identity'],
          summary:
            'Sign in with the code from the email (ADR-0022 §3). 400 code_wrong may be tried again; 400 code_expired ' +
            'needs a new code. With `link`, adds the address to the signed-in player.',
          body: EmailVerifyRequest,
          response: {
            200: EmailVerifyResponse,
            ...problemResponses([400, 401, 404, ...UNSAFE_PROBLEMS]),
          },
        },
      },
      async (request, reply) => {
        reply.header('cache-control', 'no-store')
        if (!email) throw off()
        await verifyLimit(request)
        const { code, link, returnTo } = request.body
        const linkTo = await linkTarget(request, reply, link)
        // One login of each kind: say so now, before the code is spent on something that can't happen.
        if (linkTo !== undefined && (await identity.hasLogin(linkTo, 'email')))
          return { location: `${returnPath(returnTo)}?signin=already` }
        const subject = await email.verify(readCookie(request.headers.cookie, EMAIL_COOKIE), code)
        putCookie(reply, EMAIL_COOKIE, '', 0)
        const result = await complete(request, reply, { provider: 'email', subject }, linkTo)
        return { location: `${returnPath(returnTo)}?signin=${result}` }
      },
    )
  }
}
