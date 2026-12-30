import { createHash, randomBytes, timingSafeEqual } from 'node:crypto'
import { z } from 'zod'
import { SignInReturnTo } from '@t10/contracts'
import type { Clock } from '../../platform/clock'

// OpenID Connect authorisation code flow, shared by Google, Facebook and Apple (ADR-0019 §2, ADR-0022, ADR-0042). Plain HTTPS: no SDK,
// and no provider script on the page. Only the subject id leaves this file.

const TOKEN_TIMEOUT_MS = 10_000
/** Providers allow for a little clock difference; so do we. */
const CLOCK_SKEW_MS = 60_000

export const OidcProviderName = z.enum(['google', 'facebook', 'apple'])
export type OidcProviderName = z.infer<typeof OidcProviderName>

export const callbackPath = (provider: OidcProviderName) =>
  `/api/v1/auth/${provider}/callback` as const

const Attempt = z.object({
  provider: OidcProviderName,
  state: z.string().min(1),
  nonce: z.string().min(1),
  verifier: z.string().min(1),
  returnTo: SignInReturnTo,
  /** Set when a signed-in player is adding this login to their account. */
  linkTo: z.uuid().optional(),
})
/** What one sign-in must remember between leaving for the provider and coming back. Kept in a short-lived cookie. */
export type SignInAttempt = z.infer<typeof Attempt>

const TokenResponse = z.object({ id_token: z.string() })
const Claims = z.object({
  iss: z.string(),
  aud: z.string(),
  sub: z.string().min(1).max(255),
  exp: z.number(),
  nonce: z.string(),
})

export interface OidcSignIn {
  start(returnTo: SignInReturnTo, linkTo?: string): { url: string; attempt: SignInAttempt }
  /** The account's stable subject id at the provider. Throws on anything unexpected. */
  finish(code: string, attempt: SignInAttempt): Promise<string>
}

export interface OidcDeps {
  clientId: string
  publicOrigin: string
  clock: Clock
  fetch?: typeof fetch
}

interface OidcProvider extends OidcDeps {
  name: OidcProviderName
  authoriseUrl: string
  tokenUrl: string
  issuers: readonly string[]
  /** Asked for on each exchange, because Apple's is a short-lived signed token. */
  clientSecret: () => string
  /** Whether the provider documents PKCE. `state` and `nonce` are always used. */
  pkce: boolean
  authoriseParams: Record<string, string>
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

export function createOidcSignIn(provider: OidcProvider): OidcSignIn {
  const { name, clientId, clock, fetch: fetchImpl = fetch } = provider
  const redirectUri = new URL(callbackPath(name), provider.publicOrigin).toString()

  function start(returnTo: SignInReturnTo, linkTo?: string) {
    const attempt: SignInAttempt = {
      provider: name,
      state: random(),
      nonce: random(),
      verifier: random(),
      returnTo,
      ...(linkTo !== undefined && { linkTo }),
    }
    const url = new URL(provider.authoriseUrl)
    url.search = new URLSearchParams({
      client_id: clientId,
      redirect_uri: redirectUri,
      response_type: 'code',
      state: attempt.state,
      nonce: attempt.nonce,
      ...(provider.pkce && {
        code_challenge: createHash('sha256').update(attempt.verifier).digest('base64url'),
        code_challenge_method: 'S256',
      }),
      ...provider.authoriseParams,
    }).toString()
    return { url: url.toString(), attempt }
  }

  async function finish(code: string, attempt: SignInAttempt): Promise<string> {
    const res = await fetchImpl(provider.tokenUrl, {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded', accept: 'application/json' },
      body: new URLSearchParams({
        grant_type: 'authorization_code',
        code,
        client_id: clientId,
        client_secret: provider.clientSecret(),
        redirect_uri: redirectUri,
        ...(provider.pkce && { code_verifier: attempt.verifier }),
      }),
      signal: AbortSignal.timeout(TOKEN_TIMEOUT_MS),
    })
    if (!res.ok) throw new Error(`${name} token endpoint answered ${res.status}`)
    const { id_token: idToken } = TokenResponse.parse(await res.json())
    // The token came straight from the provider over TLS in answer to our secret, so its signature needs no check
    // (OpenID Connect Core §3.1.3.7, point 6). Never accept one from the browser here.
    const claims = Claims.parse(
      JSON.parse(Buffer.from(idToken.split('.')[1] ?? '', 'base64url').toString('utf8')),
    )
    if (!provider.issuers.includes(claims.iss)) throw new Error('ID token from another issuer')
    if (claims.aud !== clientId) throw new Error('ID token for another client')
    if (claims.exp * 1000 + CLOCK_SKEW_MS <= clock.now()) throw new Error('ID token expired')
    if (!sameState(claims.nonce, attempt.nonce)) throw new Error('ID token nonce mismatch')
    return claims.sub
  }

  return { start, finish }
}
