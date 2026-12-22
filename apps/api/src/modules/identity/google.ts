import { createHash, randomBytes, timingSafeEqual } from 'node:crypto'
import { z } from 'zod'
import { SignInReturnTo } from '@t10/contracts'
import type { Clock } from '../../platform/clock'

// Google sign-in, OpenID Connect authorisation code flow with PKCE (ADR-0019 §2). Plain HTTPS: no SDK, and no
// Google script on the page. Only the subject id leaves this file.

const AUTHORISE_URL = 'https://accounts.google.com/o/oauth2/v2/auth'
const TOKEN_URL = 'https://oauth2.googleapis.com/token'
const ISSUERS = ['https://accounts.google.com', 'accounts.google.com']
const TOKEN_TIMEOUT_MS = 10_000
/** Google allows for a little clock difference; so do we. */
const CLOCK_SKEW_MS = 60_000

export const GOOGLE_CALLBACK_PATH = '/api/v1/auth/google/callback'

const Attempt = z.object({
  state: z.string().min(1),
  nonce: z.string().min(1),
  verifier: z.string().min(1),
  returnTo: SignInReturnTo,
})
/** What one sign-in must remember between leaving for Google and coming back. Kept in a short-lived cookie. */
export type SignInAttempt = z.infer<typeof Attempt>

const TokenResponse = z.object({ id_token: z.string() })
const Claims = z.object({
  iss: z.string(),
  aud: z.string(),
  sub: z.string().min(1).max(255),
  exp: z.number(),
  nonce: z.string(),
})

export interface GoogleSignIn {
  start(returnTo: SignInReturnTo): { url: string; attempt: SignInAttempt }
  /** The Google account's stable subject id. Throws on anything unexpected. */
  finish(code: string, attempt: SignInAttempt): Promise<string>
}

export interface GoogleSignInDeps {
  clientId: string
  clientSecret: string
  publicOrigin: string
  clock: Clock
  fetch?: typeof fetch
}

const random = () => randomBytes(32).toString('base64url')

export const encodeAttempt = (attempt: SignInAttempt): string =>
  Buffer.from(JSON.stringify(attempt)).toString('base64url')

export function decodeAttempt(value: string | undefined): SignInAttempt | null {
  if (!value) return null
  try {
    return Attempt.parse(JSON.parse(Buffer.from(value, 'base64url').toString('utf8')))
  } catch {
    return null
  }
}

export function sameState(a: string, b: string): boolean {
  const [x, y] = [Buffer.from(a), Buffer.from(b)]
  return x.length === y.length && timingSafeEqual(x, y)
}

export function createGoogleSignIn({
  clientId,
  clientSecret,
  publicOrigin,
  clock,
  fetch: fetchImpl = fetch,
}: GoogleSignInDeps): GoogleSignIn {
  const redirectUri = new URL(GOOGLE_CALLBACK_PATH, publicOrigin).toString()

  function start(returnTo: SignInReturnTo) {
    const attempt = { state: random(), nonce: random(), verifier: random(), returnTo }
    const url = new URL(AUTHORISE_URL)
    url.search = new URLSearchParams({
      client_id: clientId,
      redirect_uri: redirectUri,
      response_type: 'code',
      // Google asks for `email` or `profile` beside `openid`. The address is neither read nor stored.
      scope: 'openid email',
      state: attempt.state,
      nonce: attempt.nonce,
      code_challenge: createHash('sha256').update(attempt.verifier).digest('base64url'),
      code_challenge_method: 'S256',
      prompt: 'select_account',
    }).toString()
    return { url: url.toString(), attempt }
  }

  async function finish(code: string, attempt: SignInAttempt): Promise<string> {
    const res = await fetchImpl(TOKEN_URL, {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded', accept: 'application/json' },
      body: new URLSearchParams({
        grant_type: 'authorization_code',
        code,
        client_id: clientId,
        client_secret: clientSecret,
        redirect_uri: redirectUri,
        code_verifier: attempt.verifier,
      }),
      signal: AbortSignal.timeout(TOKEN_TIMEOUT_MS),
    })
    if (!res.ok) throw new Error(`Google token endpoint answered ${res.status}`)
    const { id_token: idToken } = TokenResponse.parse(await res.json())
    // The token came straight from Google over TLS in answer to our secret, so its signature needs no check
    // (Google's OpenID Connect guide, "Validating an ID token"). Never accept one from the browser here.
    const claims = Claims.parse(
      JSON.parse(Buffer.from(idToken.split('.')[1] ?? '', 'base64url').toString('utf8')),
    )
    if (!ISSUERS.includes(claims.iss)) throw new Error('ID token from another issuer')
    if (claims.aud !== clientId) throw new Error('ID token for another client')
    if (claims.exp * 1000 + CLOCK_SKEW_MS <= clock.now()) throw new Error('ID token expired')
    if (!sameState(claims.nonce, attempt.nonce)) throw new Error('ID token nonce mismatch')
    return claims.sub
  }

  return { start, finish }
}
