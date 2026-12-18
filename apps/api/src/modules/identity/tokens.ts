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

// Curated, short (≤ 7 chars) and inoffensive; adjective + noun + 2–4 digits stays within 3–20 chars.
const ADJECTIVES = [
  'Brave',
  'Bright',
  'Calm',
  'Clever',
  'Cosmic',
  'Daring',
  'Eager',
  'Gentle',
  'Golden',
  'Happy',
  'Jolly',
  'Keen',
  'Lively',
  'Lucky',
  'Mighty',
  'Nimble',
  'Plucky',
  'Quick',
  'Quiet',
  'Rapid',
  'Sharp',
  'Shiny',
  'Smart',
  'Snappy',
  'Sunny',
  'Swift',
  'Witty',
  'Zesty',
]
const NOUNS = [
  'Otter',
  'Falcon',
  'Badger',
  'Comet',
  'Dolphin',
  'Fox',
  'Gecko',
  'Heron',
  'Koala',
  'Lynx',
  'Magpie',
  'Meteor',
  'Orca',
  'Panda',
  'Pebble',
  'Penguin',
  'Puffin',
  'Quokka',
  'Raven',
  'Robin',
  'Rocket',
  'Walrus',
  'Wombat',
  'Yak',
  'Zebra',
]

export function generateUsername(): string {
  const pick = (words: string[]) => words[randomInt(words.length)] ?? ''
  return `${pick(ADJECTIVES)}${pick(NOUNS)}${randomInt(10, 10_000)}`
}

const CROCKFORD = '0123456789ABCDEFGHJKMNPQRSTVWXYZ'

export function generatePlayerCode(): string {
  return Array.from({ length: 8 }, () => CROCKFORD[randomInt(32)]).join('')
}
