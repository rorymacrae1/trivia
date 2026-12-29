import { createHmac, randomBytes, randomInt } from 'node:crypto'

/** 32 random bytes, base64url (ADR-0009 §2). */
export function newSessionToken(): string {
  return randomBytes(32).toString('base64url')
}

const TOKEN_FORMAT = /^[A-Za-z0-9_-]{43}$/

export function isWellFormedToken(token: string): boolean {
  return TOKEN_FORMAT.test(token)
}

/** The only form of a token that is ever stored. One-way door: changing it logs every player out. */
export function hashSessionToken(pepper: string, token: string): Buffer {
  return createHmac('sha256', pepper).update(token).digest()
}

const CROCKFORD = '0123456789ABCDEFGHJKMNPQRSTVWXYZ'

export function generatePlayerCode(): string {
  return Array.from({ length: 8 }, () => CROCKFORD[randomInt(32)]).join('')
}
