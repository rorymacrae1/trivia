import { cleanup, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import { makeResult } from '../test/fixtures'
import { ScoreStacks } from './ScoreStacks'

afterEach(cleanup)

const { records } = makeResult(['hit', 'none', 'skipped', 'hit', 'none', 'hit'])

describe('ScoreStacks', () => {
  it('says every question in words, whatever is showing', () => {
    render(<ScoreStacks records={records} shown={[null, null, null, null, null, null]} />)
    const name = screen.getByRole('img').getAttribute('aria-label')
    expect(name).toContain(`question 1 +${records[0]?.points}`)
    expect(name).toContain('question 2 Miss')
    expect(name).toContain('question 3 Skip')
    expect(screen.queryByText('Miss')).not.toBeInTheDocument()
  })

  it('counts a question never reached as skipped, like the breakdown', () => {
    const cut = records.map((r, i) =>
      i === 5 ? { ...r, points: 0, result: { kind: 'unanswered' as const } } : r,
    )
    render(<ScoreStacks records={cut} />)
    expect(screen.getByRole('img').getAttribute('aria-label')).toContain('question 6 Skip')
  })

  it('says when a miss on Hard took the points', () => {
    const cut = records.map((r, i) => (i === 1 ? { ...r, lost: 4 } : r))
    render(<ScoreStacks records={cut} />)
    expect(screen.getByRole('img').getAttribute('aria-label')).toContain('question 2 Back to 0')
    expect(screen.getByText('Back to 0')).toBeInTheDocument()
  })

  it('labels each question once it is reached', () => {
    render(<ScoreStacks records={records} />)
    expect(screen.getAllByText('Miss')).toHaveLength(2)
    expect(screen.getByText('Skip')).toBeInTheDocument()
  })
})
