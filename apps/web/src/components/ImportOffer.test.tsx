import { cleanup, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { ImportOffer } from './ImportOffer'

afterEach(cleanup)

describe('ImportOffer', () => {
  it('offers the rounds, brings them over and says how many arrived', async () => {
    const onAccept = vi.fn(async () => ({ imported: 11, rejected: 1 }))
    render(<ImportOffer count={12} onAccept={onAccept} onDecline={vi.fn(async () => {})} />)
    expect(screen.getByRole('status')).toHaveTextContent("You've played 12 rounds on this device.")
    await userEvent.click(screen.getByRole('button', { name: 'Bring them over' }))
    expect(onAccept).toHaveBeenCalledOnce()
    expect(await screen.findByRole('heading', { name: 'Your rounds are here' })).toBeVisible()
    expect(screen.getByRole('status')).toHaveTextContent(
      "Added 11 rounds to your history and stats. 1 round couldn't be read and was left out.",
    )
    await userEvent.click(screen.getByRole('button', { name: 'Done' }))
    expect(screen.queryByRole('region')).toBeNull()
  })

  it('keeps the offer when sending fails', async () => {
    render(
      <ImportOffer
        count={1}
        onAccept={() => Promise.reject(new Error('offline'))}
        onDecline={vi.fn(async () => {})}
      />,
    )
    await userEvent.click(screen.getByRole('button', { name: 'Bring them over' }))
    expect(await screen.findByText(/Couldn't bring them over/)).toBeVisible()
    expect(screen.getByRole('button', { name: 'Bring them over' })).toBeEnabled()
  })

  it('goes away for good when declined', async () => {
    const onDecline = vi.fn(async () => {})
    render(<ImportOffer count={3} onAccept={vi.fn()} onDecline={onDecline} />)
    await userEvent.click(screen.getByRole('button', { name: 'No thanks' }))
    expect(onDecline).toHaveBeenCalledOnce()
    expect(screen.queryByRole('heading')).toBeNull()
  })
})
