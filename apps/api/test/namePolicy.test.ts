import { describe, expect, it } from 'vitest'
import { PlayerName } from '@t10/contracts'
import {
  generateUsername,
  isMadeUpName,
  isNameDisallowed,
} from '../src/modules/identity/namePolicy'

describe('PlayerName (ADR-0041)', () => {
  it.each(['Rory', 'QuizFox7', 'abc', 'A23', 'Sixteen4Letters1', ' Trimmed '])('takes %s', (n) =>
    expect(PlayerName.safeParse(n).success).toBe(true),
  )
  it.each([
    ['too short', 'ab'],
    ['too long', 'Seventeen4Letters'],
    ['a space, as in a full name', 'Rory Smith'],
    ['an email address', 'a@b.com'],
    ['a link', 'evil.com'],
    ['starting with a digit', '7Foxes'],
    ['a birth year', 'Emma2014'],
    ['a phone number in pieces', 'a077b009c'],
    ['letters that only look Latin', 'Аdmin'],
    ['an invisible character', 'Fox\u200bes'],
  ])('refuses %s', (_, n) => expect(PlayerName.safeParse(n).success).toBe(false))
})

describe('isNameDisallowed (ADR-0041)', () => {
  it.each([
    'Fuck',
    'xXfuckXx',
    'FUUUCK',
    'Sh1tHead',
    'f1u2c3k',
    'BigAss',
    'A55',
    'Ass99',
    'BIGTit',
    'N4zi',
    'Sexy',
    'PeacockCock',
    'KYS',
    'kys123',
    'Paed0',
    'Hitler88',
    'MySnapFox',
    'InstaEmma',
    'DiscordMe',
    'TengleTeam',
    'Admin1',
    'Adm1n',
    'TheModerator',
    'Staff',
    'Support24',
    'Adolf',
    'Seggs99',
    'UnaliveFox',
    'Un4liveNow',
    'SuckMyFoot',
    'suckmyfoot',
    'YouSuck',
  ])('refuses %s', (n) => expect(isNameDisallowed(n)).toBe(true))

  it.each([
    'Rory',
    'Bob',
    'Hannah',
    'Cassie',
    'Class7',
    'Arsenal4Ever',
    'Scunthorpe',
    'Peacock7',
    'Essex',
    'SussexFox',
    'GrapeJuice',
    'Dickens',
    'Badminton',
    'Titan',
    'Nigel',
    'Nigeria',
    'Pakistan1',
    'Raccoon',
    'Snappy',
    'Modest',
    'Helpful',
    'Guesty',
    'Analyst',
    'Cucumber',
    'Mongoose',
    'Methodical',
    'Grasshopper',
    'Speedometer',
    'Assassin',
    'Shoes',
    'Chelsea',
    'QuizWizard',
    'Kiki',
    'Isla',
    'Adolfo',
    'FoxEggs',
    'FoxesEggs',
    'Suckling',
  ])('allows %s', (n) => expect(isNameDisallowed(n)).toBe(false))

  it('allows every kind of name the server makes up, and knows them', () => {
    for (let i = 0; i < 5_000; i++) {
      const name = generateUsername()
      expect(isMadeUpName(name), name).toBe(true)
      expect(isNameDisallowed(name), name).toBe(false)
    }
    expect(isMadeUpName('BraveFoxy12')).toBe(false)
    expect(isMadeUpName('braveotter42')).toBe(false)
  })
})
