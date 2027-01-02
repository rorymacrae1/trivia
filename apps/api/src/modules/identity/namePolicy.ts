import { randomInt } from 'node:crypto'

/**
 * What a typed player name may not say (ADR-0041). Children read these names, so when in doubt it refuses: a player who
 * is refused something harmless picks another. Length, letters and digits are checked by the `PlayerName` contract. The
 * lists stay on the server; the answer never says which word was found.
 */

/** Refused anywhere in a name. */
const BLOCKED = `
  fuck fuk fck phuck shit cunt bitch biatch wank twat bastard bollock arsehole asshole asshat jackass dumbass badass
  fatass smartass dickhead dick cock knob prick penis vagina pussy fanny boob titties tits porn hentai milf dildo jizz semen
  sperm orgasm erection boner horny nude naked blowjob handjob rimjob bdsm onlyfans sex slut whore slag skank hooker
  rape rapist paedo pedo molest groomer incest
  nigger nigga niglet faggot fagot tranny retard spastic paki chink kike wetback
  nazi hitler holocaust gestapo aryan whitepower jihad terrorist alqaeda kkk
  suicide selfharm unalive suckmy killyourself killurself killme killyou murderer
  cocaine heroin cannabis marijuana ketamine
  instagram snapchat snapme tiktok whatsapp discord telegram facebook addme textme callme msgme dotcom http www
  tengle admin moderator official
`
  .trim()
  .split(/\s+/)

/** Refused only as a whole word ("BigAss", not "Class"), because they sit inside innocent ones. */
const BLOCKED_WORDS = new Set(
  `ass arse arses tit cum anal anus fag fags dyke gook coon mong spaz homo rapey perv sexy hoe thot
   kys isis hamas adolf seggs suck sucks ss meth weed crack insta snap kik fb
   mod mods staff support system null undefined guest anonymous help root deleted`
    .trim()
    .split(/\s+/),
)

/** Innocent words that hold a blocked one. Taken out first, so "Peacock7" passes and "PeacockCock" doesn't. */
const INNOCENT = `
  arsenal badminton basement casement horsemen norsemen
  cockatiel cockatoo cockerel cockney cockpit cockroach cocktail hancock hitchcock peacock shuttlecock woodcock
  dickens dickinson dickson essex middlesex sussex wessex sextant sextet fukuoka fukushima
  grape drape scrape trapeze parapet therapist heroine knobbly pakistan pedometer speedo torpedo
  scunthorpe shiitake shitake swank thorny
`
  .trim()
  .split(/\s+/)

/** Digits and letters that stand in for one another, as in "sh1t". */
const LOOKALIKES: Record<string, string> = {
  a: 'a4',
  b: 'b8',
  e: 'e3',
  g: 'g69',
  i: 'i1l',
  l: 'l1i',
  o: 'o0',
  s: 's5z',
  t: 't7',
  u: 'uv',
}

/** A word however it is stretched ("fuuuck") or disguised ("sh1t"). */
const disguised = (word: string) =>
  Array.from(word, (c) => (LOOKALIKES[c] ? `[${LOOKALIKES[c]}]+` : `${c}+`)).join('')

const ANYWHERE = new RegExp(BLOCKED.map(disguised).join('|'))
const WHOLE = new RegExp(`^(?:${[...BLOCKED_WORDS].map(disguised).join('|')})$`)
const HARMLESS = new RegExp(INNOCENT.join('|'), 'g')

/** "BigFox12" → big, fox. A run of capitals is one word: "BIGFox" → big, fox. */
const wordsOf = (name: string) =>
  (name.match(/[A-Z]+(?![a-z])|[A-Z]?[a-z0-9]+/g) ?? []).map((w) => w.toLowerCase())

export function isNameDisallowed(name: string): boolean {
  // Read as letters, digits after a made-up name can spell something: "Walrus5149".
  if (isMadeUpName(name)) return false
  const lower = name.toLowerCase()
  // As typed, and without digits, so "f1u2c3k" is read too.
  const readings = [lower, lower.replace(/\d/g, '')]
  if (readings.some((r) => ANYWHERE.test(r.replace(HARMLESS, ' ')))) return true
  const words = [...readings, ...wordsOf(name), ...wordsOf(name.replace(/\d/g, ''))]
  return words.some((w) => WHOLE.test(w) || WHOLE.test(w.replace(/\d+$/, '')))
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

const MADE_UP = new RegExp(`^(?:${ADJECTIVES.join('|')})(?:${NOUNS.join('|')})\\d{2,4}$`)

/** Whether a name is one the server could have made up. Those are harmless whoever chose them, so none is reported. */
export const isMadeUpName = (name: string): boolean => MADE_UP.test(name)
