import { expect, it } from 'vitest'
import { formatInviteCode, parseInviteCode } from '@t10/domain'

it.each([
  ['BCDF2346', 'BCDF2346'],
  [' bcdf-2346 ', 'BCDF2346'],
  ['bcdf 2346', 'BCDF2346'],
  ['BCDF234', null],
  ['BCDF23467', null],
  ['ABCD2346', null],
  ['', null],
])('reads %j as %j', (text, code) => expect(parseInviteCode(text)).toBe(code))

it('shows a code that reads back the same', () => {
  expect(formatInviteCode('BCDF2346')).toBe('BCDF-2346')
  expect(parseInviteCode(formatInviteCode('BCDF2346'))).toBe('BCDF2346')
})
