import { createOidcSignIn, type OidcDeps, type OidcSignIn } from './oidc'

/** Meta retires each version about two years after its release, then answers with the oldest one it still has. */
const VERSION = 'v26.0'

/** Facebook Login (ADR-0042). `openid` is the least it can be asked for; the name and picture it adds are dropped. */
export function createFacebookSignIn({
  clientSecret,
  ...deps
}: OidcDeps & { clientSecret: string }): OidcSignIn {
  return createOidcSignIn({
    ...deps,
    name: 'facebook',
    authoriseUrl: `https://www.facebook.com/${VERSION}/dialog/oauth`,
    tokenUrl: `https://graph.facebook.com/${VERSION}/oauth/access_token`,
    issuers: ['https://www.facebook.com'],
    clientSecret: () => clientSecret,
    pkce: true,
    authoriseParams: { scope: 'openid' },
  })
}
