import { cleanup, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { ProgressDots, type DotStatus } from './ProgressDots'

afterEach(cleanup)

const statuses: DotStatus[] = ['hit', 'skipped', 'current', 'todo', 'miss', 'skipped']

describe('ProgressDots as a question nav', () => {
  it('only skipped dots are buttons, named by question, and they report their index', async () => {
    const onSelect = vi.fn()
    render(<ProgressDots statuses={statuses} label="Question 3 of 6" onSelect={onSelect} />)
    const nav = screen.getByRole('navigation', { name: 'Questions' })
    expect(nav).toBeInTheDocument()

    const buttons = screen.getAllByRole('button')
    expect(buttons.map((b) => b.getAttribute('aria-label'))).toEqual([
      'Question 2, skipped, go back',
      'Question 6, skipped, go back',
    ])

    const user = userEvent.setup()
    await user.click(screen.getByRole('button', { name: 'Question 6, skipped, go back' }))
    expect(onSelect).toHaveBeenCalledExactlyOnceWith(5)
  })

  it('answered, current and unanswered dots are labelled but not focusable', async () => {
    render(<ProgressDots statuses={statuses} label="Question 3 of 6" onSelect={vi.fn()} />)
    expect(screen.getByRole('img', { name: 'Question 1, answered, scored' })).toBeInTheDocument()
    expect(screen.getByRole('img', { name: 'Question 3, current' })).toHaveAttribute(
      'aria-current',
      'step',
    )
    expect(screen.getByRole('img', { name: 'Question 4, not answered yet' })).toBeInTheDocument()
    expect(screen.getByRole('img', { name: 'Question 5, answered, no points' })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /Question [1345]/ })).toBeNull()

    const user = userEvent.setup()
    await user.tab()
    expect(screen.getByRole('button', { name: /Question 2/ })).toHaveFocus()
    await user.tab()
    expect(screen.getByRole('button', { name: /Question 6/ })).toHaveFocus()
  })

  it('answered dots do nothing when clicked', async () => {
    const onSelect = vi.fn()
    render(<ProgressDots statuses={statuses} label="Question 3 of 6" onSelect={onSelect} />)
    const user = userEvent.setup()
    await user.click(screen.getByRole('img', { name: 'Question 1, answered, scored' }))
    await user.click(screen.getByRole('img', { name: 'Question 4, not answered yet' }))
    expect(onSelect).not.toHaveBeenCalled()
  })

  it('without onSelect it is a plain progress bar with no buttons', () => {
    render(<ProgressDots statuses={statuses} label="Question 3 of 6" />)
    expect(screen.getByRole('progressbar', { name: 'Question 3 of 6' })).toHaveAttribute(
      'aria-valuenow',
      '3',
    )
    expect(screen.queryAllByRole('button')).toHaveLength(0)
  })
})
