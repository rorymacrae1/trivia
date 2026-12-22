import { cleanup, render, screen, within } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import type { ScoreDistribution } from '@t10/contracts'
import { CURVE_MIN_COHORT, ScoreCurve, curveSummary } from './ScoreCurve'

afterEach(cleanup)

const counts = (max: number, at: Record<number, number>) =>
  Array.from({ length: max + 1 }, (_, s) => at[s] ?? 0)

const dist = (over: Partial<ScoreDistribution> = {}): ScoreDistribution => ({
  date: '2026-12-09',
  difficulty: 'easy',
  max: 60,
  cohort: 120,
  minCohort: 50,
  buckets: counts(60, { 10: 40, 30: 60, 45: 20 }),
  you: { score: 30, beatPercent: 30, topPercent: 70, detail: 'banded' },
  ...over,
})

describe('ScoreCurve (ADR-0017)', () => {
  it('renders nothing until the server says the player has finished (you is null)', () => {
    const { container } = render(<ScoreCurve distribution={dist({ you: null })} />)
    expect(container).toBeEmptyDOMElement()
  })

  it('says it in words: the headline, the summary, and an accessible chart', () => {
    render(<ScoreCurve distribution={dist()} />)
    expect(screen.getByRole('heading', { name: 'How you compare' })).toBeInTheDocument()
    expect(screen.getByText('70%')).toBeInTheDocument()
    expect(screen.getAllByText(/better than about 30% of players/i).length).toBeGreaterThan(0)
    const chart = screen.getByRole('img', { name: /histogram of scores/i })
    expect(chart.getAttribute('aria-label')).toContain('You scored 30')
  })

  it('an exact percentile is not hedged with "about"', () => {
    const d = dist({ you: { score: 30, beatPercent: 63, topPercent: 37, detail: 'exact' } })
    expect(curveSummary(d)).toBe('You scored 30: better than 63% of players.')
  })

  it("the note names the server's minimum, which is lower on staging", () => {
    render(
      <ScoreCurve
        distribution={dist({
          minCohort: 3,
          cohort: null,
          buckets: null,
          you: { score: 30, beatPercent: null, topPercent: null, detail: 'none' },
        })}
      />,
    )
    expect(screen.getByText(/appears once 3 players have finished/i)).toBeInTheDocument()
  })

  it('draws a smooth curve over the bars once enough players have finished', () => {
    render(<ScoreCurve distribution={dist()} />)
    const line = screen.getByTestId('score-curve-line')
    expect(line.getAttribute('d')).toMatch(/^M5 [\d.]+( L\d+ [\d.]+)+$/)
    // 61 scores in 3-wide bars is 21 bars: one point through the middle of each.
    expect(line.getAttribute('d')?.match(/L/g)).toHaveLength(20)
    expect(line.getAttribute('d')).toContain('L205 ')
    expect(line).toHaveAttribute('aria-hidden', 'true')
  })

  it('draws only bars while the cohort is too small for a curve to mean anything', () => {
    const few = CURVE_MIN_COHORT - 1
    render(
      <ScoreCurve
        distribution={dist({
          minCohort: 3,
          cohort: few,
          buckets: counts(60, { 18: 1, 24: few - 1 }),
        })}
      />,
    )
    expect(screen.getByRole('img', { name: /Histogram of scores/ })).toBeInTheDocument()
    expect(screen.queryByTestId('score-curve-line')).not.toBeInTheDocument()
  })

  it('below the minimum cohort: the score and a note, no chart and no percentile', () => {
    render(
      <ScoreCurve
        distribution={dist({
          cohort: null,
          buckets: null,
          you: { score: 30, beatPercent: null, topPercent: null, detail: 'none' },
        })}
      />,
    )
    expect(screen.getByText(/appears once 50 players have finished/i)).toBeInTheDocument()
    expect(screen.queryByRole('img')).not.toBeInTheDocument()
    expect(screen.queryByText(/Top/)).not.toBeInTheDocument()
  })

  it('draws at most 30 bars and marks the one holding the player’s score, in the data table too', () => {
    const { container } = render(
      <ScoreCurve
        distribution={dist({
          difficulty: 'combined',
          max: 180,
          buckets: counts(180, { 90: 70, 150: 50 }),
          you: { score: 150, beatPercent: 50, topPercent: 50, detail: 'banded' },
        })}
      />,
    )
    expect(container.querySelectorAll('rect').length).toBeLessThanOrEqual(30)
    const table = screen.getByRole('table', { name: 'Players by score' })
    const current = within(table)
      .getAllByRole('row')
      .filter((r) => r.getAttribute('aria-current') === 'true')
    expect(current).toHaveLength(1)
    expect(current[0]).toHaveTextContent(/\(you\)/)
    expect(current[0]).toHaveTextContent('50')
  })

  it('the numbers are available without the chart', () => {
    render(<ScoreCurve distribution={dist()} />)
    expect(screen.getByText('Show the numbers')).toBeInTheDocument()
  })
})
