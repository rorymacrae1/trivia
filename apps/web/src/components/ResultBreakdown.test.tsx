import { cleanup, render, screen, within } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import { makeResult, T0 } from '../test/fixtures'
import { ResultBreakdown } from './ResultBreakdown'

afterEach(cleanup)

const countOf = (label: string) => {
  const dt = screen.getByText(label)
  return within(dt.closest('div') as HTMLElement).getByRole('definition').textContent
}

describe('ResultBreakdown', () => {
  it('shows the correct count', () => {
    render(
      <ResultBreakdown result={makeResult(['hit', 'hit', 'hit', 'none', 'none', 'skipped'])} />,
    )
    expect(countOf('Correct')).toBe('3')
  })

  it('shows the incorrect count (outside the Top 10, none, ambiguous)', () => {
    render(
      <ResultBreakdown
        result={makeResult(['hit', 'extra', 'none', 'ambiguous', 'skipped', 'skipped'])}
      />,
    )
    expect(countOf('Incorrect')).toBe('3')
  })

  it('shows the skipped count (skipped and unanswered)', () => {
    render(
      <ResultBreakdown
        result={makeResult(['hit', 'none', 'skipped', 'skipped', 'unanswered', 'unanswered'])}
      />,
    )
    expect(countOf('Skipped')).toBe('4')
  })

  it('timed: time taken against the clock', () => {
    render(<ResultBreakdown result={makeResult()} />)
    expect(screen.getByText('Time taken').closest('div')).toHaveTextContent('1:12of 1:30')
  })

  it('relaxed: elapsed time labelled untimed', () => {
    render(
      <ResultBreakdown
        result={makeResult(undefined, {
          timing: 'relaxed',
          durationMs: null,
          finishedAt: T0 + 150_000,
        })}
      />,
    )
    const time = screen.getByText('Time taken').closest('div')
    expect(time).toHaveTextContent('2:30')
    expect(time).toHaveTextContent('Relaxed, untimed')
  })
})
