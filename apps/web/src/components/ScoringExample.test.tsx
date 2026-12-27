import { act, cleanup, render, screen, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { seedQuestions } from '../data/seedQuestions'
import { playCue } from '../lib/cues'
import { AccountContext } from '../hooks/useAccount'
import { LEAGUE_PARTS } from './LeagueExample'
import { EXAMPLES, exampleMs, HOLD_MS, PART_MS, ScoringExample, SUMMARY_MS } from './ScoringExample'

vi.mock('../lib/cues', () => ({ playCue: vi.fn() }))
vi.mock('../lib/confetti', () => ({ throwConfetti: () => () => undefined }))

const less = (matches: boolean) => vi.stubGlobal('matchMedia', vi.fn().mockReturnValue({ matches }))
const wait = (ms: number) => act(() => vi.advanceTimersByTime(ms))
const click = (name: string) => act(() => screen.getByRole('button', { name }).click())
const row = (text: RegExp) =>
  within(screen.getByRole('list', { name: 'Example ranking' }))
    .getAllByRole('listitem')
    .find((li) => text.test(li.textContent ?? ''))

/** The answers written on the board. */
const onBoard = () =>
  EXAMPLES.map((e) => e.answer).filter((answer) => row(new RegExp(answer)) !== undefined)

it('has the places the game has: the Top 10, #11 to #15 and not listed', () => {
  render(<ScoringExample onClose={vi.fn()} />)
  expect(screen.getAllByRole('listitem').map((li) => li.textContent)).toEqual([
    ...Array.from({ length: 10 }, (_, i) => `#${i + 1}+${i + 1}`),
    ...[11, 12, 13, 14, 15].map((n) => `#${n}0`),
    'Not listed0',
  ])
})

beforeEach(() => {
  vi.useFakeTimers()
  less(false)
  // jsdom has no modal dialog support.
  HTMLDialogElement.prototype.showModal = function showModal() {
    this.setAttribute('open', '')
  }
  HTMLDialogElement.prototype.close = function close() {
    this.removeAttribute('open')
  }
})
afterEach(() => {
  cleanup()
  vi.useRealTimers()
  vi.unstubAllGlobals()
  vi.clearAllMocks()
})

describe('ScoringExample', () => {
  it('plays #1, #10, a near miss and a miss by itself, then sums up', () => {
    render(<ScoringExample onClose={vi.fn()} />)
    const expected = [
      ['1 point', /^#1Neil Armstrong\+1$/],
      ['10 points', /^#10Charlie Duke\+10$/],
      ['0 points', /^#11Gene Cernan0$/],
      ['0 points', /^Not listedYuri Gagarin0$/],
    ] as const
    expected.forEach(([points, landedOn], i) => {
      expect(screen.getByRole('status')).toHaveTextContent(`nswer${EXAMPLES[i]?.answer}`)
      // A clean board for each: one question takes one answer.
      expect(onBoard()).toEqual([])
      wait(exampleMs(i) - HOLD_MS)
      expect(screen.getByRole('status')).toHaveTextContent(points)
      expect(row(landedOn)).toBeDefined()
      expect(onBoard()).toEqual([EXAMPLES[i]?.answer])
      wait(HOLD_MS)
    })
    expect(screen.getByRole('status')).toHaveTextContent('Aim for #10')
    expect(onBoard()).toEqual([])
    expect(playCue).toHaveBeenCalledWith({ type: 'hit', best: true })
  })

  it('Next moves on at once, and the example left behind does not come back', () => {
    render(<ScoringExample onClose={vi.fn()} />)
    wait(500)
    click('Next')
    expect(screen.getByRole('status')).toHaveTextContent('Charlie Duke')
    wait(exampleMs(0) - 500)
    expect(screen.getByRole('status')).toHaveTextContent('10 points')
  })

  it('can be skipped, finished and watched again', () => {
    const onClose = vi.fn()
    render(<ScoringExample onClose={onClose} />)
    click('Skip example')
    expect(onClose).toHaveBeenCalledTimes(1)
    EXAMPLES.forEach(() => click('Next'))
    click('Watch again')
    expect(screen.getByRole('status')).toHaveTextContent('Neil Armstrong')
    EXAMPLES.forEach(() => click('Next'))
    click('Got it')
    expect(onClose).toHaveBeenCalledTimes(2)
  })

  it('shows each answer in its place, only moving on with Next, to players who asked for less motion', () => {
    less(true)
    render(<ScoringExample onClose={vi.fn()} />)
    for (const e of EXAMPLES) {
      expect(onBoard()).toEqual([e.answer])
      expect(screen.getByRole('status')).toHaveTextContent(e.points)
      wait(60_000)
      expect(onBoard()).toEqual([e.answer])
      click('Next')
    }
    expect(screen.getByRole('status')).toHaveTextContent('Aim for #10')
  })

  describe('where the server has leagues', () => {
    const show = () =>
      render(
        <AccountContext
          value={{ account: null, features: { leagues: true, signIn: [] }, setName: vi.fn() }}
        >
          <ScoringExample onClose={vi.fn()} />
        </AccountContext>,
      )
    const you = () => screen.getByText('You').parentElement

    it("ends with a day's three scores added up and put on the league total", () => {
      show()
      EXAMPLES.forEach(() => click('Next'))
      expect(screen.getByRole('status')).toHaveTextContent('Aim for #10')
      expect(screen.queryByRole('button', { name: 'Got it' })).toBeNull()
      wait(SUMMARY_MS)
      expect(you()).toHaveTextContent('5You286')
      wait(PART_MS * (LEAGUE_PARTS - 1))
      expect(screen.getByText("Today's Daily").parentElement).toHaveTextContent('79')
      expect(you()).toHaveTextContent('5You286')
      wait(PART_MS)
      expect(you()).toHaveTextContent('3You+79365')
      expect(screen.getByRole('status')).toHaveTextContent('+79 points')
      expect(screen.getByRole('button', { name: 'Got it' })).toBeInTheDocument()
    })

    it('shows the finished sum at once to players who asked for less motion', () => {
      less(true)
      show()
      EXAMPLES.forEach(() => click('Next'))
      wait(60_000)
      expect(screen.getByRole('status')).toHaveTextContent('Aim for #10')
      click('Next')
      expect(you()).toHaveTextContent('3You+79365')
    })
  })

  it('gives away no answer from the question bank', () => {
    const bank = new Set(
      seedQuestions.flatMap((q) => [...q.answers, ...q.extraAnswers].map((a) => a.canonical)),
    )
    expect(EXAMPLES.filter((e) => bank.has(e.answer))).toEqual([])
  })
})
