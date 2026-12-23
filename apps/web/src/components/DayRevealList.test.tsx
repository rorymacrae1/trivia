import { cleanup, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import type { DayReveal } from '@t10/contracts'
import { DayRevealList } from './DayRevealList'

const reveal = (over: Partial<DayReveal> = {}): DayReveal => ({
  date: '2026-12-08',
  difficulty: 'easy',
  minCohort: 50,
  players: 120,
  questions: [
    {
      position: 0,
      prompt: 'Name one of the 10 largest countries.',
      most: { rank: 1, canonical: 'Russia', percent: 71 },
      least: { rank: 9, canonical: 'Kazakhstan', percent: 0 },
    },
    {
      position: 1,
      prompt: 'Name one of the 10 tallest buildings.',
      most: null,
      least: { rank: 4, canonical: 'Ping An', percent: 3 },
    },
  ],
  ...over,
})

describe('DayRevealList', () => {
  afterEach(cleanup)

  it('says what most and fewest players found, and names an answer nobody found', () => {
    render(<DayRevealList reveals={[reveal()]} />)
    expect(screen.getByRole('heading', { name: 'How everyone did' })).toBeInTheDocument()
    expect(screen.getByText(/120 players/)).toBeInTheDocument()
    const [first, second] = screen.getAllByRole('listitem')
    expect(first).toHaveTextContent('Most found: Russia (71%) · Nobody found: Kazakhstan')
    expect(second).toHaveTextContent('Fewest found: Ping An (3%)')
    expect(second).not.toHaveTextContent('Most found')
  })

  it('shows nothing while the server keeps it hidden', () => {
    const { container } = render(
      <DayRevealList reveals={[reveal({ players: null, questions: null })]} />,
    )
    expect(container).toBeEmptyDOMElement()
  })
})
