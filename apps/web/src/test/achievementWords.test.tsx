import { cleanup, render, screen } from '@testing-library/react'
import type { ReactElement } from 'react'
import { MemoryRouter } from 'react-router'
import { afterEach, describe, expect, it } from 'vitest'
import { DeleteProgressDialog } from '../components/DeleteProgressDialog'
import { AccountContext } from '../hooks/useAccount'
import { Faqs } from '../screens/Faqs/Faqs'
import { HowToPlay } from '../screens/HowToPlay/HowToPlay'
import { Privacy } from '../screens/Legal/Privacy'

// jsdom has no dialogs.
HTMLDialogElement.prototype.showModal ??= function (this: HTMLDialogElement) {
  this.open = true
}

afterEach(cleanup)

const text = (page: ReactElement, achievements: boolean) => {
  cleanup()
  render(
    <AccountContext.Provider
      value={{
        account: null,
        features: { leagues: false, signIn: [], achievements },
        setName: () => {},
      }}
    >
      <MemoryRouter>{page}</MemoryRouter>
    </AccountContext.Provider>,
  )
  return document.body.textContent ?? ''
}
const dialog = (kept: 'device' | 'guest' | 'account') => (
  <DeleteProgressDialog
    open
    title="Delete"
    action="Delete"
    kept={kept}
    onClose={() => {}}
    onDeleted={() => {}}
  />
)

describe('pages mention achievements only while they are on (ADR-0045)', () => {
  it.each([
    ['the FAQs', <Faqs key="f" source="api" />, "you can't lose one"],
    ['How to play', <HowToPlay key="h" />, 'Achievements mark things'],
    ['the privacy notice', <Privacy key="p" source="api" />, 'which achievements and medals you have earned'],
    ['deleting a guest', dialog('guest'), 'streak, achievements and guest account'],
    ['deleting an account', dialog('account'), 'streak, achievements, league place and account'],
  ])('%s', (_, page, said) => {
    expect(text(page, true)).toContain(said)
    expect(text(page, false)).not.toMatch(/achievement/i)
  })

  it('the FAQ links to the page', () => {
    text(<Faqs source="api" />, true)
    expect(screen.getByRole('link', { name: 'See yours' })).toHaveAttribute('href', '/achievements')
  })
})
