import { formatInviteCode } from '@t10/domain'

/** After the #, which browsers don't send, so a code never reaches a server log or the visit counts (ADR-0040). */
export const inviteUrl = (code: string) => ({
  pathname: '/league/invite',
  hash: `#${formatInviteCode(code)}`,
})

export function inviteText(code: string, origin: string): string {
  const { pathname, hash } = inviteUrl(code)
  return `Join my private league on Tengle: ${origin}${pathname}${hash}`
}

export const playersText = (n: number) => `${n} ${n === 1 ? 'player' : 'players'}`

export const REFUSED = {
  gone: "That invite doesn't work. Check the code, or ask for a new one.",
  full: 'This league is full.',
  'too-many': "You're in 10 private leagues, which is the most you can be in. Leave one first.",
  'sign-in': 'Sign in first, then try again.',
  'name-not-allowed': "That name can't be used. Try another.",
} as const
