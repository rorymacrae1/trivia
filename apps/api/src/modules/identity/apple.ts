import { sign } from 'node:crypto'
import { createOidcSignIn, type OidcDeps, type OidcSignIn } from './oidc'

const ISSUER = 'https://appleid.apple.com'
/** Apple allows six months. One exchange needs seconds. */
const SECRET_SECONDS = 300

export interface AppleKey {
  teamId: string
  keyId: string
  /** The .p8 file: a PKCS #8 P-256 key in PEM. */
  privateKey: string
}

const part = (value: object) => Buffer.from(JSON.stringify(value)).toString('base64url')

/** Apple's client secret: a JWT we sign (developer.apple.com, "Creating a client secret"). */
export function appleClientSecret(key: AppleKey, clientId: string, nowMs: number): string {
  const now = Math.floor(nowMs / 1000)
  const body = `${part({ alg: 'ES256', kid: key.keyId })}.${part({
    iss: key.teamId,
    iat: now,
    exp: now + SECRET_SECONDS,
    aud: ISSUER,
    sub: clientId,
  })}`
  // JWS wants the raw r‖s pair, not the DER that Node signs by default.
  const signature = sign('sha256', Buffer.from(body), {
    key: key.privateKey,
    dsaEncoding: 'ieee-p1363',
  })
  return `${body}.${signature.toString('base64url')}`
}

/**
 * Sign in with Apple for the web (ADR-0022 §2). No scope, so Apple shares no name or address, and the answer can come
 * back as a plain redirect: with a scope it would be a cross-site POST, which the attempt cookie (Lax) isn't sent on.
 */
export function createAppleSignIn({ key, ...deps }: OidcDeps & { key: AppleKey }): OidcSignIn {
  return createOidcSignIn({
    ...deps,
    name: 'apple',
    authoriseUrl: `${ISSUER}/auth/authorize`,
    tokenUrl: `${ISSUER}/auth/token`,
    issuers: [ISSUER],
    clientSecret: () => appleClientSecret(key, deps.clientId, deps.clock.now()),
    // Apple's web documentation has no PKCE parameters.
    pkce: false,
    authoriseParams: { response_mode: 'query' },
  })
}
