import { act, cleanup, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, Route, Routes } from 'react-router'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { LocalProgressRepository } from '../../data/repositories/local'
import { LocalQuestionRepository } from '../../data/repositories/localQuestions'
import { LocalViews } from '../../data/views/local'
import { LocalRoundSession, LocalRounds } from '../../hooks/rounds/local'
import { noHistoryImport } from '../../hooks/historyImport'
import { seedQuestions } from '../../data/seedQuestions'
import {
  createRound,
  REST_MAX_MS,
  roundReducer,
  toSnapshot,
  revealRankOf,
  type Question,
  type RoundConfig,
  type RoundState,
} from '@t10/domain'
import { AppContext, type AppServices } from '../../hooks/useApp'
import { Gameplay } from './Gameplay'

const NOW = 1_800_000_000_000
const byId = (id: string) => seedQuestions.find((x) => x.id === id) as Question
const six = [
  'geo-us-states-by-total-area',
  'sci-largest-solar-system-bodies-by-diameter',
  'hist-longest-lived-us-presidents',
  'film-highest-grossing-films-worldwide',
  'geo-highest-mountains-by-elevation',
  'sport-nba-career-points-leaders',
].map(byId)
const ONE = ['Alaska', 'Sun', 'Jimmy Carter', 'Avatar', 'Everest', 'LeBron James']

const progress = new LocalProgressRepository()
const questions = new LocalQuestionRepository()
const services: AppServices = {
  progress,
  views: new LocalViews(questions, progress),
  rounds: new LocalRounds({ questions, progress, clock: { now: () => NOW } }),
  historyImport: noHistoryImport,
  clock: { now: () => NOW },
}

const config = (over: Partial<RoundConfig> = {}): RoundConfig => ({
  roundId: 'unl-easy',
  mode: 'unlimited',
  difficulty: 'easy',
  timing: 'timed',
  questions: six,
  ...over,
})
const started = (c: RoundConfig, elapsedMs = 1000) =>
  roundReducer(createRound(c), { type: 'START', now: NOW - elapsedMs })
const submit = (s: RoundState, text: string) =>
  roundReducer(s, { type: 'SUBMIT', text, now: NOW - 500 })
const skip = (s: RoundState) => roundReducer(s, { type: 'SKIP', now: NOW - 500 })

async function open(state: RoundState) {
  await progress.saveActive(toSnapshot(state) as NonNullable<ReturnType<typeof toSnapshot>>)
  const id = state.config.roundId
  render(
    <AppContext.Provider value={services}>
      <MemoryRouter initialEntries={[`/play/${id}`]}>
        <Routes>
          <Route path="/play/:roundId" element={<Gameplay />} />
          <Route path="/play/:roundId/results" element={<p>results page</p>} />
          <Route path="/play/:roundId/intro" element={<p>intro page</p>} />
        </Routes>
      </MemoryRouter>
    </AppContext.Provider>,
  )
  await screen.findByRole('textbox', { name: 'Your answer' })
}

beforeEach(() => {
  window.localStorage.clear()
  vi.stubGlobal(
    'matchMedia',
    vi
      .fn()
      .mockReturnValue({ matches: true, addEventListener: vi.fn(), removeEventListener: vi.fn() }),
  )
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

const skipButton = () => screen.getByRole('button', { name: /^Skip$/ })
const endButtons = () => screen.getAllByRole('button', { name: 'End round', hidden: true })

describe('Gameplay: More info', () => {
  it('shows the explainer behind a closed More info toggle', async () => {
    const user = userEvent.setup()
    await open(started(config()))
    const explainer = six[0]!.explainer!
    expect(explainer).toBeTruthy()
    const toggle = screen.getByText('More info')
    expect(screen.getByText(explainer)).not.toBeVisible()
    await user.click(toggle)
    expect(screen.getByText(explainer)).toBeVisible()
  })

  it('leaves the toggle out when a question has no explainer', async () => {
    // The screen reloads questions from the bank by id, and every bank question has an explainer, so the bank
    // answers here without them.
    const original = questions.getQuestions.bind(questions)
    const spy = vi.spyOn(questions, 'getQuestions').mockImplementation(async (ids) =>
      (await original(ids)).map((q): Question => {
        const bare = { ...q }
        delete bare.explainer
        return bare
      }),
    )
    try {
      await open(started(config()))
      expect(screen.queryByText('More info')).toBeNull()
    } finally {
      spy.mockRestore()
    }
  })
})

describe('Gameplay: skip availability', () => {
  it('Skip is enabled while another question is pending', async () => {
    await open(started(config()))
    expect(skipButton()).toBeEnabled()
    expect(document.getElementById('answer-help')).toHaveTextContent('Skipped questions come back.')
  })

  it('Skip is disabled on the last pending question, with an explanation', async () => {
    let s = started(config())
    for (const text of ONE.slice(0, 5)) s = submit(s, text)
    await open(s)
    expect(screen.getByText('Question 6 of 6')).toBeInTheDocument()
    expect(skipButton()).toBeDisabled()
    expect(document.getElementById('answer-help')).toHaveTextContent(
      'Last one: answer it or end the round.',
    )
  })

  it('is also disabled on a revisit when it is the only one left', async () => {
    let s = skip(started(config()))
    for (const text of ONE.slice(1)) s = submit(s, text)
    await open(s)
    expect(screen.getByText('Question 1 of 6')).toBeInTheDocument()
    expect(skipButton()).toBeDisabled()
  })
})

describe('Gameplay: suggestions (ADR-0033)', () => {
  const box = () => screen.getByRole<HTMLInputElement>('textbox', { name: 'Your answer' })
  let time = 0
  beforeEach(() => {
    time = 1000
    vi.spyOn(performance, 'now').mockImplementation(() => time)
  })
  afterEach(() => {
    vi.mocked(performance.now).mockRestore()
  })
  /** Long enough after a suggestion that the next Enter is no double tap. */
  const readIt = () => {
    time += 400
  }

  const sure = async (user: ReturnType<typeof userEvent.setup>) =>
    user.click(await screen.findByRole('button', { name: "I'm sure" }))
  /** A Hard round, where a wrong lock-in would cost its points, on question `n`: 4 is films, 5 is mountains. */
  const onQuestion = async (n: 4 | 5) => {
    let s = started(config({ difficulty: 'hard', roundId: 'unl-hard' }))
    for (const text of ONE.slice(0, n - 1)) s = submit(s, text)
    await open(s)
    return userEvent.setup()
  }

  it('the first Enter fills in the full answer, the second locks it in', async () => {
    const user = await onQuestion(4)
    await user.type(box(), 'infinity avengers{Enter}')
    await sure(user)
    expect(await screen.findByText('Did you mean?')).toBeInTheDocument()
    expect(box()).toHaveValue('Avengers: Infinity War')
    expect(box()).toHaveFocus()
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(screen.getByText('Question 4 of 6')).toBeInTheDocument()
    readIt()
    await user.keyboard('{Enter}')
    expect(await screen.findByRole('dialog')).toHaveTextContent('Infinity War')
  })

  it('a suggestion is selected, so typing replaces it', async () => {
    const user = await onQuestion(4)
    await user.type(box(), 'infinity avengers{Enter}')
    await sure(user)
    await screen.findByText('Did you mean?')
    expect([box().selectionStart, box().selectionEnd]).toEqual([0, box().value.length])
    await user.keyboard('Titanic')
    expect(box()).toHaveValue('Titanic')
    expect(screen.queryByText('Did you mean?')).toBeNull()
  })

  it('a vague answer asks for another word instead of wiping a Hard round', async () => {
    const user = await onQuestion(5)
    await user.type(box(), 'gasherbrum{Enter}')
    await sure(user)
    expect(await screen.findByText('Be more specific')).toBeInTheDocument()
    expect(box()).toHaveValue('gasherbrum')
    await user.keyboard(' II')
    expect(box()).toHaveValue('gasherbrum II')
  })

  it('a double tap neither accepts a suggestion nor scores a vague answer', async () => {
    const user = await onQuestion(5)
    await user.type(box(), 'gasherbrum{Enter}')
    await sure(user)
    await screen.findByText('Be more specific')
    await user.keyboard('{Enter}')
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(screen.getByText('Question 5 of 6')).toBeInTheDocument()
    // Pressed again on purpose, it means "score it".
    readIt()
    await user.keyboard('{Enter}')
    expect(await screen.findByRole('dialog')).toBeInTheDocument()
  })

  it('while an answer is checked the box stays and nothing else can be pressed', async () => {
    let answer: (outcome: null) => void = () => {}
    const submit = vi
      .spyOn(LocalRoundSession.prototype, 'submit')
      .mockImplementation(() => new Promise((resolve) => (answer = resolve)))
    try {
      const user = userEvent.setup()
      await open(started(config()))
      const before = box()
      await user.type(before, 'Alaska{Enter}')
      expect(screen.getByText('Checking…')).toBeInTheDocument()
      expect(box()).toBe(before)
      expect(before).toHaveFocus()
      await user.keyboard('x')
      expect(before).toHaveValue('Alaska')
      for (const name of [/^Skip$/, /30 seconds/, /reveal/i, /^End round$/])
        expect(screen.getByRole('button', { name })).toBeDisabled()
      await act(async () => answer(null))
      expect(skipButton()).toBeEnabled()
    } finally {
      submit.mockRestore()
    }
  })

  it('a wrong answer is still a miss at once', async () => {
    const user = await onQuestion(5)
    await user.type(box(), 'Ben Nevis{Enter}')
    await sure(user)
    expect(await screen.findByRole('dialog')).toBeInTheDocument()
    expect(screen.queryByText('Did you mean?')).toBeNull()
  })
})

describe('Gameplay: level rules (ADR-0020)', () => {
  const box = () => screen.getByRole('textbox', { name: 'Your answer' })
  const lockIn = async (user: ReturnType<typeof userEvent.setup>, text: string) => {
    await user.type(box(), text)
    await user.click(screen.getByRole('button', { name: 'Lock in' }))
    return screen.findByRole('dialog')
  }
  const level = (difficulty: RoundConfig['difficulty'], over: Partial<RoundConfig> = {}) =>
    started(config({ roundId: `unl-${difficulty}`, difficulty, ...over }))
  const button = (name: RegExp) => screen.queryByRole('button', { name })

  it('Medium: a miss offers a second guess on the same question, once', async () => {
    const user = userEvent.setup()
    await open(level('medium'))
    expect(button(/30 seconds/)).toBeNull()
    let dialog = await lockIn(user, 'nonsense')
    await user.click(within(dialog).getByRole('button', { name: 'Guess again' }))
    expect(screen.getByText('Question 1 of 6')).toBeInTheDocument()
    expect(box()).toHaveValue('')
    dialog = await lockIn(user, 'nonsense again')
    expect(within(dialog).queryByRole('button', { name: 'Guess again' })).toBeNull()
    await user.click(within(dialog).getByRole('button', { name: 'Continue' }))
    expect(screen.getByText('Question 2 of 6')).toBeInTheDocument()
  })

  it('moving on from a miss keeps the second guess', async () => {
    const user = userEvent.setup()
    await open(level('medium'))
    const dialog = await lockIn(user, 'nonsense')
    await user.click(within(dialog).getByRole('button', { name: 'Move on' }))
    expect(screen.getByText('Question 2 of 6')).toBeInTheDocument()
    const next = await lockIn(user, 'nonsense')
    expect(within(next).getByRole('button', { name: 'Guess again' })).toBeInTheDocument()
  })

  it('when the rest runs out, a second guess stays on offer; a final miss moves on', async () => {
    // Real time still passes too, so Testing Library's polling works.
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'], shouldAdvanceTime: true })
    try {
      const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime })
      await open(level('medium'))
      await lockIn(user, 'nonsense')
      await act(async () => {
        await vi.advanceTimersByTimeAsync(REST_MAX_MS)
      })
      // The reveal has closed on its own, but the choice is still the player's (ADR-0020 §1).
      expect(screen.queryByRole('dialog')).toBeNull()
      expect(screen.getByText('Question 1 of 6')).toBeInTheDocument()
      expect(
        screen.getByText('Your last answer missed. Use your second guess?'),
      ).toBeInTheDocument()
      await user.click(screen.getByRole('button', { name: 'Guess again' }))
      await lockIn(user, 'nonsense again')
      await act(async () => {
        await vi.advanceTimersByTimeAsync(REST_MAX_MS)
      })
      expect(screen.getByText('Question 2 of 6')).toBeInTheDocument()
    } finally {
      vi.useRealTimers()
    }
  })

  it('a second guess still on offer is there after a reload', async () => {
    const user = userEvent.setup()
    await progress.saveActive(
      toSnapshot(submit(level('easy'), 'nonsense')) as NonNullable<ReturnType<typeof toSnapshot>>,
    )
    render(
      <AppContext.Provider value={services}>
        <MemoryRouter initialEntries={['/play/unl-easy']}>
          <Routes>
            <Route path="/play/:roundId" element={<Gameplay />} />
          </Routes>
        </MemoryRouter>
      </AppContext.Provider>,
    )
    await user.click(await screen.findByRole('button', { name: 'Guess again' }))
    expect(box()).toHaveValue('')
    expect(screen.getByText('Question 1 of 6')).toBeInTheDocument()
  })

  it('Easy: extra time adds 30 seconds and uses up the help, not the second guess', async () => {
    const user = userEvent.setup()
    await open(level('easy'))
    expect(screen.getByRole('timer')).toHaveTextContent('02:59')
    await user.click(button(/30 seconds/)!)
    expect(screen.getByRole('timer')).toHaveTextContent('03:29')
    expect(button(/reveal/i)).toBeNull()
    const dialog = await lockIn(user, 'nonsense')
    expect(dialog).toHaveTextContent('You get one more try at this question.')
    await user.click(within(dialog).getByRole('button', { name: 'Guess again' }))
    const second = await lockIn(user, 'still nonsense')
    expect(within(second).queryByRole('button', { name: 'Guess again' })).toBeNull()
    await user.click(within(second).getByRole('button', { name: 'Continue' }))
    // The next question has its own.
    const next = await lockIn(user, 'nonsense')
    expect(within(next).getByRole('button', { name: 'Guess again' })).toBeInTheDocument()
  })

  const rank = revealRankOf(six[0]!.id)
  const shown = six[0]!.answers.find((a) => a.rank === rank)!.canonical
  const line = `Revealed: ${shown} is #${rank}. Now name another.`

  it('Easy: a revealed answer keeps what was typed, and there is no extra time after it', async () => {
    const user = userEvent.setup()
    await open(level('easy'))
    await user.type(box(), 'Tex')
    await user.click(button(/reveal/i)!)
    expect(screen.getByText(/^Revealed:/)).toHaveTextContent(line)
    expect(box()).toHaveValue('Tex')
    expect(box()).toHaveFocus()
    expect(button(/reveal/i)).toBeNull()
    expect(button(/30 seconds/)).toBeNull()
  })

  it('Medium: the revealed answer can’t score, and the reveal stays for the second guess', async () => {
    const user = userEvent.setup()
    await open(level('medium'))
    await user.click(button(/reveal/i)!)
    // No lock-in here is a double tap.
    let time = 0
    const clock = vi.spyOn(performance, 'now').mockImplementation(() => (time += 1000))
    // Typed twice: after a suggestion the second time would mean "score it".
    for (let i = 0; i < 2; i++) {
      await user.clear(box())
      await user.type(box(), shown)
      await user.click(screen.getByRole('button', { name: 'Lock in' }))
      expect(await screen.findByText('Already shown')).toBeInTheDocument()
      expect(screen.getByText(/can't score here/)).toHaveTextContent(shown)
      expect(screen.queryByRole('dialog')).toBeNull()
      expect(screen.getByText('Question 1 of 6')).toBeInTheDocument()
    }
    await user.clear(box())
    const dialog = await lockIn(user, 'nonsense')
    await user.click(within(dialog).getByRole('button', { name: 'Guess again' }))
    expect(screen.getByText(/^Revealed:/)).toHaveTextContent(line)
    clock.mockRestore()
  })

  it('Medium: still there for a later question, and only shown on its own', async () => {
    const user = userEvent.setup()
    await open(level('medium'))
    await user.click(button(/reveal/i)!)
    await user.click(skipButton())
    expect(screen.queryByText(/^Revealed:/)).toBeNull()
    expect(button(/reveal/i)).toBeNull()
  })

  it('Hard has no reveal', async () => {
    await open(level('hard'))
    expect(button(/reveal/i)).toBeNull()
  })

  it('Hard: a miss says what it cost, and the round goes on', async () => {
    const user = userEvent.setup()
    await open(submit(submit(level('hard'), 'Alaska'), 'Sun'))
    await lockIn(user, 'nonsense')
    await user.click(screen.getByRole('button', { name: "I'm sure" }))
    const dialog = await screen.findByRole('dialog')
    expect(dialog).toHaveTextContent(
      "There go 2 points, so you're back on 0. You're still in it: the next answer scores as normal.",
    )
    expect(within(dialog).getByText('Bust!')).toBeInTheDocument()
    await user.click(within(dialog).getByRole('button', { name: 'Continue' }))
    expect(screen.getByText('Question 4 of 6')).toBeInTheDocument()
    // On 0 there is nothing to lose, so it scores without asking.
    const next = await lockIn(user, 'nonsense')
    expect(next).not.toHaveAccessibleName('Are you sure?')
    expect(next).toHaveTextContent('You had no points to lose.')
  })

  it('Hard: says that questions can be left out', async () => {
    await open(level('hard'))
    expect(document.body).toHaveTextContent(
      "A miss sets your score back to 0. Not sure? Skip. You don't have to answer them all.",
    )
  })

  it('Hard: asks before scoring, and Skip keeps the points', async () => {
    const user = userEvent.setup()
    await open(submit(submit(level('hard'), 'Alaska'), 'Sun'))
    const dialog = await lockIn(user, 'nonsense')
    expect(dialog).toHaveAccessibleName('Are you sure?')
    expect(dialog).toHaveTextContent('If nonsense is wrong, your score goes back to 0.')
    expect(dialog).toHaveTextContent('Skip it and keep your 2 points.')
    expect(dialog).toHaveTextContent("You don't have to answer every question.")
    await user.click(within(dialog).getByRole('button', { name: 'Skip it' }))
    expect(screen.getByText('Question 4 of 6')).toBeInTheDocument()
    const active = await progress.loadActive()
    expect(active?.slots[2]).toMatchObject({ status: 'skipped', record: null })
  })

  it('Hard: closing the question goes back to the answer, unscored', async () => {
    const user = userEvent.setup()
    await open(submit(level('hard'), 'Alaska'))
    const dialog = (await lockIn(user, 'nonsense')) as HTMLDialogElement
    act(() => dialog.close())
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(box()).toHaveValue('nonsense')
    expect(screen.getByText('Question 2 of 6')).toBeInTheDocument()
  })

  it('Hard: the last question offers to end the round instead of a skip', async () => {
    const user = userEvent.setup()
    let s = level('hard')
    for (const text of ONE.slice(0, 5)) s = submit(s, text)
    await open(s)
    const dialog = await lockIn(user, 'nonsense')
    expect(dialog).toHaveTextContent('End the round and keep your 5 points.')
    await user.click(within(dialog).getByRole('button', { name: 'End round' }))
    expect(await screen.findByText('results page')).toBeInTheDocument()
    expect((await progress.getHistory())[0]).toMatchObject({ endReason: 'ended', score: 5 })
  })

  it('Hard: a second Enter straight after the first is not a yes', async () => {
    const now = vi.spyOn(performance, 'now').mockReturnValue(1000)
    try {
      const user = userEvent.setup()
      await open(submit(level('hard'), 'Alaska'))
      await user.type(box(), 'Sun{Enter}')
      expect(screen.getByRole('button', { name: "I'm sure" })).toHaveFocus()
      await user.keyboard('{Enter}')
      expect(screen.getByRole('dialog')).toHaveAccessibleName('Are you sure?')
      now.mockReturnValue(1400)
      await user.keyboard('{Enter}')
      expect(await screen.findByRole('button', { name: 'Continue' })).toBeInTheDocument()
    } finally {
      now.mockRestore()
    }
  })

  it.each(['easy', 'medium', 'mixed'] as const)('%s scores without asking', async (d) => {
    const user = userEvent.setup()
    await open(level(d))
    expect(await lockIn(user, 'Alaska')).not.toHaveAccessibleName('Are you sure?')
  })
})

describe('Gameplay: End round dialog', () => {
  it('asks first, names the unfinished count and says the clock keeps running', async () => {
    const user = userEvent.setup()
    await open(skip(submit(started(config()), 'Alaska')))
    await user.click(endButtons()[0] as HTMLElement)
    const dialog = screen.getByRole('dialog', { name: 'End the round?' })
    expect(dialog).toHaveTextContent('5 questions are unanswered or skipped and will score 0.')
    expect(dialog).toHaveTextContent('The clock keeps running.')
  })

  it('Hard: says that the points so far are kept', async () => {
    const user = userEvent.setup()
    await open(submit(started(config({ roundId: 'unl-hard', difficulty: 'hard' })), 'Alaska'))
    await user.click(endButtons()[0] as HTMLElement)
    expect(screen.getByRole('dialog')).toHaveTextContent('You keep your 1 point. 5 questions')
  })

  it('Keep playing closes the dialog and leaves the round untouched', async () => {
    const user = userEvent.setup()
    await open(started(config()))
    await user.click(endButtons()[0] as HTMLElement)
    await user.click(screen.getByRole('button', { name: 'Keep playing' }))
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(screen.queryByText('results page')).toBeNull()
    expect(await progress.loadActive()).not.toBeNull()
    expect(await progress.getHistory()).toHaveLength(0)
  })

  it('confirming ends the round, records it as ended and opens the results', async () => {
    const user = userEvent.setup()
    await open(skip(submit(started(config()), 'Alaska')))
    await user.click(endButtons()[0] as HTMLElement)
    await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'End round' }))
    expect(await screen.findByText('results page')).toBeInTheDocument()
    const [result] = await progress.getHistory()
    expect(result).toMatchObject({ endReason: 'ended', score: 1, durationMs: 180_000 })
    expect(result?.records.map((r) => r.result.kind).slice(1, 3)).toEqual(['skipped', 'unanswered'])
    expect(await progress.loadActive()).toBeNull()
  })

  it('relaxed rounds confirm too, without mentioning the clock', async () => {
    const user = userEvent.setup()
    await open(started(config({ timing: 'relaxed' })))
    expect(screen.getByText('No clock')).toBeInTheDocument()
    expect(screen.queryByRole('timer')).toBeNull()
    await user.click(endButtons()[0] as HTMLElement)
    const dialog = screen.getByRole('dialog', { name: 'End the round?' })
    expect(dialog).not.toHaveTextContent('clock')
    await user.click(within(dialog).getByRole('button', { name: 'End round' }))
    expect(await screen.findByText('results page')).toBeInTheDocument()
    expect((await progress.getHistory())[0]).toMatchObject({ endReason: 'ended', durationMs: null })
  })
})

describe('Gameplay: timer length', () => {
  const C = 2 * Math.PI * 46
  it.each([
    ['easy', 180_000, '01:30'],
    ['medium', 180_000, '01:30'],
    ['hard', 180_000, '01:30'],
    ['mixed', 180_000, '01:30'],
  ] as const)('%s: half-way through shows half of a %s ms ring', async (difficulty, ms, text) => {
    await open(started(config({ roundId: `unl-${difficulty}`, difficulty }), ms / 2))
    expect(screen.getByRole('timer')).toHaveTextContent(text)
    const arc = document.querySelectorAll('svg circle')[1]
    expect(Number(arc?.getAttribute('stroke-dashoffset'))).toBeCloseTo(C / 2, 3)
  })
})

describe('Gameplay: revisits', () => {
  const live = () =>
    screen
      .getAllByRole('status')
      .map((n) => n.textContent ?? '')
      .join(' | ')

  it('announces a return to a skipped question', async () => {
    let s = skip(started(config()))
    for (const text of ONE.slice(1, 5)) s = submit(s, text)
    s = submit(s, 'LeBron James') // last unanswered; wraps back to Q1
    await open(s)
    expect(live()).toContain('Back to question 1 of 6, skipped earlier')
  })

  it('a first visit is announced without the revisit wording', async () => {
    await open(started(config()))
    expect(live()).toContain('Question 1 of 6:')
    expect(live()).not.toContain('skipped earlier')
  })

  it('clicking a skipped dot jumps back, drops the draft and skips the question left', async () => {
    const user = userEvent.setup()
    await open(skip(started(config())))
    expect(screen.getByText('Question 2 of 6')).toBeInTheDocument()
    const box = screen.getByRole('textbox', { name: 'Your answer' })
    await user.type(box, 'half typed')

    await user.click(screen.getByRole('button', { name: 'Question 1, skipped, go back' }))
    expect(screen.getByText('Question 1 of 6')).toBeInTheDocument()
    expect(box).toHaveValue('')
    expect(box).toHaveFocus()
    expect(screen.getByRole('button', { name: 'Question 2, skipped, go back' })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Question 1, skipped, go back' })).toBeNull()
  })

  it('answered and unanswered dots are not buttons', async () => {
    await open(skip(submit(started(config()), 'Alaska')))
    expect(screen.getAllByRole('button', { name: /^Question \d, skipped, go back$/ })).toHaveLength(
      1,
    )
    expect(screen.getByRole('img', { name: /^Question 1, answered/ })).toBeInTheDocument()
    expect(screen.getByRole('img', { name: 'Question 4, not answered yet' })).toBeInTheDocument()
  })
})

describe('Gameplay: the clock waits for the first question (ADR-0052)', () => {
  async function openSession(state: RoundState) {
    const act = vi.fn()
    const status = { state, checking: false, offline: false, settled: false }
    const session = {
      routeId: state.config.roundId,
      resultsPath: '/',
      status: () => status,
      subscribe: () => () => {},
      connect: () => () => {},
      act,
      submit: () => Promise.resolve(null),
    }
    const rounds = Object.assign(new LocalRounds({ questions, progress, clock: services.clock }), {
      open: () => Promise.resolve({ kind: 'playing' as const, session }),
    })
    render(
      <AppContext.Provider value={{ ...services, rounds }}>
        <MemoryRouter initialEntries={['/play/unl-easy']}>
          <Routes>
            <Route path="/play/:roundId" element={<Gameplay />} />
          </Routes>
        </MemoryRouter>
      </AppContext.Provider>,
    )
    await screen.findByRole('textbox', { name: 'Your answer' })
    return act
  }

  it('starts the clock once the question is on screen', async () => {
    const s = started(config())
    const act = await openSession({ ...s, pausedAt: s.startedAt })
    expect(act).toHaveBeenCalledExactlyOnceWith({ type: 'CONTINUE', now: NOW })
  })

  it('sends nothing for a round whose clock is running, or resting after an answer', async () => {
    expect(await openSession(started(config()))).not.toHaveBeenCalled()
    cleanup()
    const resting = submit(started(config()), 'Alaska')
    expect(resting.pausedAt).not.toBeNull()
    expect(await openSession(resting)).not.toHaveBeenCalled()
  })
})
