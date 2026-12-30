import type { SignInMethod } from '@t10/contracts'

export const METHOD_LABEL: Record<SignInMethod, string> = {
  google: 'Google',
  facebook: 'Facebook',
  apple: 'Apple',
  email: 'email',
}
