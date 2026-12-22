import { createOidcSignIn, type OidcDeps, type OidcSignIn } from './oidc'

/** Google sign-in (ADR-0019 §2). */
export function createGoogleSignIn({
  clientSecret,
  ...deps
}: OidcDeps & { clientSecret: string }): OidcSignIn {
  return createOidcSignIn({
    ...deps,
    name: 'google',
    authoriseUrl: 'https://accounts.google.com/o/oauth2/v2/auth',
    tokenUrl: 'https://oauth2.googleapis.com/token',
    issuers: ['https://accounts.google.com', 'accounts.google.com'],
    clientSecret: () => clientSecret,
    pkce: true,
    // Google asks for `email` or `profile` beside `openid`. The address is neither read nor stored.
    authoriseParams: { scope: 'openid email', prompt: 'select_account' },
  })
}
