import { cleanup, render, screen, within } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import type { ScoreDistribution } from '@t10/contracts'
import { ScoreCurve, curveSummary } from './ScoreCurve'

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
    const chart = screen.getByRole('img', { name: /curve of everyone's scores/i })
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

  it('draws one smooth curve through every score, with the player on it', () => {
    const { container } = render(<ScoreCurve distribution={dist()} />)
    const d = screen.getByTestId('score-curve-line').getAttribute('d') ?? ''
    expect(d.match(/C/g)).toHaveLength(50)
    const height = / 30 ([\d.]+) C/.exec(d)?.[1]
    const [stem, dot] = screen.getByTestId('score-curve-you').querySelectorAll('path')
    expect(stem).toHaveAttribute('d', `M30 100 V${height}`)
    expect(dot).toHaveAttribute('d', `M30 ${height} h0.001`)
    expect(container.querySelector('rect')).toBeNull()
  })

  it('a handful of players still gets one rounded hump, not a bump for each', () => {
    render(
      <ScoreCurve
        distribution={dist({
          minCohort: 3,
          cohort: 8,
          buckets: counts(60, { 16: 3, 22: 1, 25: 1, 28: 2, 32: 1 }),
          you: { score: 32, beatPercent: 90, topPercent: 10, detail: 'banded' },
        })}
      />,
    )
    const d = screen.getByTestId('score-curve-line').getAttribute('d') ?? ''
    const ys = [...d.matchAll(/([\d.]+)(?= C|$)/g)].map((m) => Number(m[1]))
    const peaks = ys.filter((y, i) => y < (ys[i - 1] ?? 100) && y < (ys[i + 1] ?? 100))
    expect(peaks).toHaveLength(1)
  })

  it('ends a little above the best score, so a good score is not stuck on the left', () => {
    render(
      <ScoreCurve
        distribution={dist({
          buckets: counts(60, { 8: 4, 20: 9, 28: 7, 32: 1 }),
          you: { score: 28, beatPercent: 75, topPercent: 25, detail: 'banded' },
        })}
      />,
    )
    expect(screen.getByRole('img').getAttribute('viewBox')).toBe('0 0 40 100')
    expect(screen.getByText('You')).toHaveStyle({ left: '70%' })
    expect(screen.queryByText('60')).toBeNull()
    expect(screen.getByRole('table')).not.toHaveTextContent('60')
  })

  it('names scores under the curve, and "You" in place of any that would touch it', () => {
    render(<ScoreCurve distribution={dist()} />)
    expect(screen.getByText('You')).toHaveStyle({ left: '60%' })
    const axis = screen.getByText('You').parentElement
    expect([...(axis?.children ?? [])].map((e) => e.textContent)).toEqual([
      '0',
      '10',
      '20',
      '40',
      '50',
      'You',
    ])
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

  it('the data table has at most 30 rows and marks the one holding the player’s score', () => {
    render(
      <ScoreCurve
        distribution={dist({
          difficulty: 'combined',
          max: 180,
          buckets: counts(180, { 90: 70, 150: 50 }),
          you: { score: 150, beatPercent: 50, topPercent: 50, detail: 'banded' },
        })}
      />,
    )
    const table = screen.getByRole('table', { name: 'Players by score' })
    // The heading row too.
    expect(within(table).getAllByRole('row').length).toBeLessThanOrEqual(31)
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
