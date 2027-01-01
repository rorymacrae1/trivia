import { act, cleanup, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { AnswerRecord, Question } from '@t10/domain'
import { seedQuestions } from '../data/seedQuestions'
import { playCue } from '../lib/cues'
import { AnswerReveal, arrivalMs } from './AnswerReveal'
import styles from './AnswerReveal.module.css'

vi.mock('../lib/cues', () => ({ playCue: vi.fn() }))

const question = seedQuestions.find((q) => q.id === 'geo-us-states-by-total-area') as Question

const record = (rank: number | null, input = 'Texas'): AnswerRecord => {
  if (rank === null) {
    return {
      questionId: question.id,
      input,
      result: { kind: 'none' },
      points: 0,
      atMs: 1000,
      skips: 0,
    }
  }
  if (rank <= 10) {
    const entry = question.answers.find((a) => a.rank === rank)
    if (!entry) throw new Error('missing rank')
    return {
      questionId: question.id,
      input,
      result: { kind: 'ranked', rank, entry, via: 'exact' },
      points: rank,
      atMs: 1000,
      skips: 0,
    }
  }
  const entry = question.extraAnswers.find((a) => a.rank === rank)
  if (!entry) throw new Error('missing extra rank')
  return {
    questionId: question.id,
    input,
    result: { kind: 'extra', rank, entry, via: 'exact' },
    points: 0,
    atMs: 1000,
    skips: 0,
  }
}

beforeEach(() => {
  vi.stubGlobal('matchMedia', vi.fn().mockReturnValue({ matches: true }))
  // jsdom has no modal dialog support.
  HTMLDialogElement.prototype.showModal = function showModal() {
    this.setAttribute('open', '')
  }
  HTMLDialogElement.prototype.close = function close() {
    this.removeAttribute('open')
    this.dispatchEvent(new Event('close'))
  }
})
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

describe('AnswerReveal', () => {
  it('sounds each place on the way and the result only once it lands', () => {
    vi.useFakeTimers()
    vi.stubGlobal('matchMedia', vi.fn().mockReturnValue({ matches: false }))
    Element.prototype.scrollIntoView = vi.fn()
    HTMLCanvasElement.prototype.getContext = vi.fn().mockReturnValue(null)
    const heard = vi.mocked(playCue)
    heard.mockClear()
    try {
      render(<AnswerReveal record={record(3)} onComplete={vi.fn()} />)
      act(() => void vi.advanceTimersByTime(arrivalMs(3)))
      expect(heard.mock.calls.map(([c]) => c)).toEqual([
        { type: 'rung', rank: 1 },
        { type: 'rung', rank: 2 },
        { type: 'rung', rank: 3 },
      ])
      act(() => void vi.advanceTimersByTime(2_000))
      expect(heard).toHaveBeenCalledTimes(4)
      expect(heard).toHaveBeenLastCalledWith({ type: 'hit', best: false })
    } finally {
      vi.useRealTimers()
    }
  })

  it('shows the popup with rank and points, then completes on Continue', async () => {
    const user = userEvent.setup()
    const onComplete = vi.fn()
    render(<AnswerReveal record={record(2)} onComplete={onComplete} />)

    expect(screen.getByRole('heading', { name: 'Texas was ranked #2 in the list' })).toBeVisible()
    expect(screen.getByText('2 points')).toBeInTheDocument()
    expect(screen.queryByText('Alaska')).not.toBeInTheDocument()
    expect(onComplete).not.toHaveBeenCalled()

    await user.click(screen.getByRole('button', { name: 'Continue' }))
    expect(onComplete).toHaveBeenCalledTimes(1)
    expect(screen.queryByText('Alaska')).not.toBeInTheDocument()
  })

  it('reports a reserve rank with zero points', async () => {
    const user = userEvent.setup()
    const onComplete = vi.fn()
    render(<AnswerReveal record={record(11, 'Michigan')} onComplete={onComplete} />)

    expect(
      screen.getByRole('heading', { name: 'Michigan was ranked #11 in the list' }),
    ).toBeVisible()
    expect(screen.getByText('0 points')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Continue' }))
    expect(onComplete).toHaveBeenCalledTimes(1)
  })

  it('reports an answer outside the Top 15', async () => {
    const user = userEvent.setup()
    const onComplete = vi.fn()
    render(<AnswerReveal record={record(null, 'Atlantis')} onComplete={onComplete} />)

    expect(screen.getByRole('heading', { name: 'Atlantis is not in the Top 15' })).toBeVisible()
    expect(screen.getByText('0 points')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Continue' }))
    expect(onComplete).toHaveBeenCalledTimes(1)
  })

  it('tells an answer that fits several apart from a wrong one', () => {
    const unclear: AnswerRecord = {
      ...record(null, 'Austrlia'),
      result: { kind: 'ambiguous', candidates: ['Austria', 'Australia'] },
    }
    render(<AnswerReveal record={unclear} onComplete={vi.fn()} />)
    expect(
      screen.getByRole('heading', { name: 'Austrlia fits more than one answer' }),
    ).toBeVisible()
    expect(screen.getByText('Be more specific')).toBeInTheDocument()
    expect(screen.queryByText(/not in the top 15/i)).not.toBeInTheDocument()
    // Which ones is for the results page.
    expect(screen.queryByText(/Austria/)).not.toBeInTheDocument()
  })

  it('completes only once when Continue is pressed repeatedly', async () => {
    const user = userEvent.setup()
    const onComplete = vi.fn()
    render(<AnswerReveal record={record(1)} onComplete={onComplete} />)

    const button = screen.getByRole('button', { name: 'Continue' })
    await user.dblClick(button)
    expect(onComplete).toHaveBeenCalledTimes(1)
  })

  const shared = (canonical: string, over: Partial<AnswerRecord> = {}): AnswerRecord => ({
    ...record(1, 'the lion king'),
    result: {
      kind: 'ranked',
      rank: 1,
      entry: { rank: 1, canonical, aliases: [] },
      via: 'shared',
    },
    ...over,
  })

  it('says which answer a shared title counted as, and how to pick the other', () => {
    render(<AnswerReveal record={shared('The Lion King (2019)')} onComplete={vi.fn()} />)
    expect(
      screen.getByText('Counted as The Lion King (2019). Add the year to pick the other.'),
    ).toBeInTheDocument()
  })

  it('does not ask for a year when the versions differ by something else', () => {
    render(<AnswerReveal record={shared('Play School (UK)')} onComplete={vi.fn()} />)
    expect(
      screen.getByText('Counted as Play School (UK). Be more specific to pick the other.'),
    ).toBeInTheDocument()
  })

  it('shows no such note for an ordinary answer', () => {
    render(<AnswerReveal record={record(2)} onComplete={vi.fn()} />)
    expect(screen.queryByText(/Counted as/)).not.toBeInTheDocument()
  })
})

describe('AnswerReveal with motion', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    vi.stubGlobal('matchMedia', vi.fn().mockReturnValue({ matches: false }))
    vi.stubGlobal('navigator', { webdriver: false })
    Element.prototype.scrollIntoView = vi.fn()
    HTMLCanvasElement.prototype.getContext = vi.fn().mockReturnValue(null)
  })
  afterEach(() => vi.useRealTimers())

  const after = (ms: number) => act(() => vi.advanceTimersByTime(ms))

  it.each([
    [10, 'Perfect ten!'],
    [3, 'On the list'],
    [11, 'So close!'],
    [null, 'Off the edge'],
  ])('rank %s ends on "%s" within 7 seconds', (rank, kicker) => {
    render(<AnswerReveal record={record(rank)} onComplete={vi.fn()} />)
    expect(screen.queryByText(kicker)).not.toBeInTheDocument()
    after(7000)
    expect(screen.getByText(kicker)).toBeVisible()
  })

  it('looks the same at #10 whether the answer stops there or goes over the edge', () => {
    const at10 = (rank: number | null) => {
      const { container, unmount } = render(
        <AnswerReveal record={record(rank)} onComplete={vi.fn()} />,
      )
      after(arrivalMs(10))
      const html = container.innerHTML
      unmount()
      return html
    }
    expect(at10(10)).toBe(at10(null))
  })

  it('lights only the row the answer is on, and leaves a trail behind it', () => {
    render(<AnswerReveal record={record(10)} onComplete={vi.fn()} />)
    after(arrivalMs(4))
    const rows = screen.getAllByRole('listitem')
    const withClass = (name: string | undefined) =>
      rows.filter((row) => row.classList.contains(name ?? '')).map((row) => row.ariaLabel)
    expect(withClass(styles.here)).toEqual(['Position 4'])
    expect(withClass(styles.lit)).toEqual(['Position 1', 'Position 2', 'Position 3'])
  })

  it('gives time to follow even an answer that stops near the top', () => {
    render(<AnswerReveal record={record(3)} onComplete={vi.fn()} />)
    after(2300)
    expect(screen.queryByText('On the list')).not.toBeInTheDocument()
    after(700)
    expect(screen.getByText('On the list')).toBeVisible()
  })

  it('Skip reveal goes straight to the result', () => {
    render(<AnswerReveal record={record(10)} onComplete={vi.fn()} />)
    after(200)
    act(() => screen.getByRole('button', { name: 'Skip reveal' }).click())
    expect(screen.getByText('10 points')).toBeVisible()
  })

  describe('Hard: a miss that took points (ADR-0035)', () => {
    beforeEach(() => {
      vi.stubGlobal('matchMedia', vi.fn().mockReturnValue({ matches: true }))
    })

    const miss = (lostPoints: number, lastOne = false) =>
      render(
        <AnswerReveal
          record={record(null)}
          onComplete={vi.fn()}
          lostPoints={lostPoints}
          lastOne={lastOne}
        />,
      )

    it.each([
      [17, false, "There go 17 points, so you're back on 0. You're still in it"],
      [1, false, "There goes 1 point, so you're back on 0. You're still in it"],
      [17, true, "There go 17 points, so you're back on 0. Brave guess, though."],
    ])('%s points, last question %s', (points, lastOne, text) => {
      vi.mocked(playCue).mockClear()
      miss(points, lastOne)
      expect(screen.getByRole('dialog')).toHaveTextContent(text)
      expect(screen.getByText('Bust!')).toBeInTheDocument()
      expect(playCue).toHaveBeenCalledWith({ type: 'bust', still: true })
    })

    it('less motion: only the 0', () => {
      miss(17)
      expect(screen.queryByText('17')).toBeNull()
      expect(screen.getByText('0', { selector: 'dialog span' })).toBeInTheDocument()
    })

    it('the points drop through the floor, once the result is up', () => {
      vi.stubGlobal('matchMedia', vi.fn().mockReturnValue({ matches: false }))
      Element.prototype.scrollIntoView = vi.fn()
      vi.mocked(playCue).mockClear()
      miss(17)
      expect(screen.queryByText('17')).toBeNull()
      act(() => screen.getByRole('button', { name: 'Skip reveal' }).click())
      expect(screen.getByText('17')).toBeInTheDocument()
      expect(playCue).toHaveBeenCalledWith({ type: 'bust', still: false })
    })

    it('on 0 already: a plain miss', () => {
      vi.mocked(playCue).mockClear()
      miss(0)
      expect(screen.queryByText('Bust!')).toBeNull()
      expect(playCue).not.toHaveBeenCalledWith(expect.objectContaining({ type: 'bust' }))
    })
  })

  it('has a revealed answer filled in at its position (ADR-0055)', () => {
    render(
      <AnswerReveal
        record={record(8)}
        onComplete={() => {}}
        shown={{ rank: 3, canonical: 'California' }}
      />,
    )
    expect(
      screen.getByRole('listitem', { name: 'Position 3: California, revealed' }),
    ).toHaveTextContent('California')
    expect(screen.getByRole('listitem', { name: 'Position 8' })).not.toHaveTextContent('California')
  })
})
