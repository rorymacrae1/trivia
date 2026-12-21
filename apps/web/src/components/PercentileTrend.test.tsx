import { render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { PercentileTrend, trendSummary } from './PercentileTrend'

const day = (date: string, score: number, beat: number | null) => ({
  date,
  score,
  beatPercent: beat,
  topPercent: beat === null ? null : Math.max(1, 100 - beat),
  detail: beat === null ? ('none' as const) : ('exact' as const),
})

describe('PercentileTrend', () => {
  it('renders nothing when no day has a percentile', () => {
    const { container } = render(<PercentileTrend days={[day('2026-12-01', 90, null)]} />)
    expect(container).toBeEmptyDOMElement()
  })

  it('summarises the latest and best placement, newest first', () => {
    const days = [day('2026-12-03', 120, 80), day('2026-12-02', 100, 90), day('2026-12-01', 60, 30)]
    expect(trendSummary(days)).toContain('top 20%')
    expect(trendSummary(days)).toContain('Best of your last 3 Dailies: top 10%')
  })

  it('has a labelled chart and a table of every day', () => {
    render(<PercentileTrend days={[day('2026-12-03', 120, 80), day('2026-12-02', 100, null)]} />)
    expect(
      screen.getByRole('img', { name: /Percentile over your last 1 Dailies/ }),
    ).toBeInTheDocument()
    expect(screen.getByText('Top 20%')).toBeInTheDocument()
    expect(screen.getByText('Not enough players')).toBeInTheDocument()
  })
})
