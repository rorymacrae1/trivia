import {
  DAY1,
  answerStep,
  bank,
  currentQuestion,
  expect,
  input,
  openAt,
  playRound,
  promptOf,
  scoreOf,
  startDaily,
  storedKey,
  test,
  type SeedQuestion,
  type Step,
} from './fixtures'
import type { Page } from '@playwright/test'

test.use({ timezoneId: 'Europe/London', locale: 'en-GB' })

const LADDER: Step[] = [1, 2, 3, 4, 5, 6]
const DIFFS = [{ name: 'Mixed', secs: 180, clock: '03:00', copy: '3:00' }] as const

const question = (page: Page, n: number) => page.getByText(`Question ${n} of 6`, { exact: true })
const dot = (page: Page, n: number) =>
  page.getByRole('button', { name: `Question ${n}, skipped, go back` })

async function startUnlimitedWith(page: Page, opts: { difficulty: string; relaxed?: boolean }) {
  await page.goto('/unlimited')
  await page.getByRole('button', { name: 'Select all' }).click()
  await page.getByRole('radio', { name: opts.difficulty }).check()
  if (opts.relaxed) await page.getByRole('checkbox', { name: /Relaxed mode/ }).check()
  await page.getByRole('button', { name: 'Start round' }).click()
  await page.getByRole('button', { name: 'Start round' }).click()
  await expect(input(page)).toBeVisible()
}

async function dailyRound(page: Page, target: 'Easy' | 'Medium' | 'Hard') {
  await openAt(page, DAY1, '/')
  await startDaily(page, 'Easy')
  for (const next of ['Medium', 'Hard'] as const) {
    if (target === 'Easy' || (target === 'Medium' && next === 'Hard')) break
    await playRound(page, LADDER)
    await page.getByRole('link', { name: `Next round: ${next}` }).click()
    await page.getByRole('button', { name: 'Start round' }).click()
    await expect(input(page)).toBeVisible()
  }
}

test.describe('Skip and return', () => {
  test('Daily Easy: skipped Q2 and Q4 come back in turn, then the round completes on a 3:00 clock', async ({
    page,
  }) => {
    await openAt(page, DAY1, '/daily')
    await page.getByRole('link', { name: /^Easy, ready/ }).click()
    await expect(page.getByText('One 3:00 clock for the whole round.')).toBeVisible()
    await page.getByRole('button', { name: 'Start round' }).click()
    await expect(page.getByRole('timer')).toHaveText('03:00')

    let expected = await answerStep(page, 2)
    await page.clock.runFor(30_000)
    await expect(page.getByRole('timer')).toHaveText('02:30')

    await expect(question(page, 2)).toBeVisible()
    const q2 = await promptOf(page)
    await answerStep(page, 'skip')
    await expect(question(page, 3)).toBeVisible()
    expected += await answerStep(page, 3)
    await expect(question(page, 4)).toBeVisible()
    const q4 = await promptOf(page)
    await answerStep(page, 'skip')
    await expect(question(page, 5)).toBeVisible()
    expected += await answerStep(page, 4)
    expected += await answerStep(page, 5)

    // Nothing unanswered is left, so the game cycles to the first skipped question.
    await expect(question(page, 2)).toBeVisible()
    expect(await promptOf(page)).toBe(q2)
    await expect(dot(page, 4)).toBeVisible()
    expect(await scoreOf(page)).toBe(expected)
    await expect(page.getByRole('timer')).toHaveText('02:30')
    expected += await answerStep(page, 6)

    await expect(question(page, 4)).toBeVisible()
    expect(await promptOf(page)).toBe(q4)
    expected += await answerStep(page, 7)

    await expect(page).toHaveURL(/\/results$/)
    expect(expected).toBe(2 + 3 + 4 + 5 + 6 + 7)
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(`${expected} / 60`)

    const [result] = (await storedKey(page, 'history')) as {
      endReason: string
      score: number
      durationMs: number
      records: { skips: number }[]
    }[]
    expect(result).toMatchObject({ endReason: 'completed', score: expected, durationMs: 180_000 })
    expect(result?.records.map((r) => r.skips)).toEqual([0, 1, 0, 1, 0, 0])
  })

  test('a skipped dot jumps back; answering returns to the frontier; answered dots stay locked', async ({
    page,
  }) => {
    await openAt(page, DAY1, '/')
    await startUnlimitedWith(page, { difficulty: 'Mixed' })
    const q1 = await promptOf(page)
    await answerStep(page, 'skip')
    let expected = await answerStep(page, 2)
    await expect(question(page, 3)).toBeVisible()

    await expect(page.getByRole('img', { name: 'Question 2, answered, scored' })).toBeVisible()
    await expect(page.getByRole('button', { name: /^Question 2,/ })).toHaveCount(0)
    await expect(page.getByRole('button', { name: /^Question [456],/ })).toHaveCount(0)
    await expect(page.getByRole('button', { name: /^Question \d, skipped/ })).toHaveCount(1)

    await input(page).fill('half typed')
    await dot(page, 1).click()
    await expect(question(page, 1)).toBeVisible()
    expect(await promptOf(page)).toBe(q1)
    await expect(input(page)).toHaveValue('')
    await expect(input(page)).toBeFocused()
    await expect(dot(page, 3)).toBeVisible() // the question left behind counts as skipped
    await expect(dot(page, 1)).toHaveCount(0)
    expect(await scoreOf(page)).toBe(expected)

    expected += await answerStep(page, 5)
    await expect(question(page, 4)).toBeVisible() // frontier first, not the skipped Q3
    expected += await answerStep(page, 3)
    expected += await answerStep(page, 4)
    expected += await answerStep(page, 6)
    await expect(question(page, 3)).toBeVisible()
    await expect(page.getByRole('button', { name: /skipped, go back/ })).toHaveCount(0)
    expected += await answerStep(page, 7)

    await expect(page).toHaveURL(/\/results$/)
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(`${expected} / 60`)
  })

  test('a skipped dot works from the keyboard', async ({ page }) => {
    await openAt(page, DAY1, '/')
    await startUnlimitedWith(page, { difficulty: 'Mixed' })
    await answerStep(page, 'skip')
    await expect(question(page, 2)).toBeVisible()
    await dot(page, 1).focus()
    await page.keyboard.press('Enter')
    await expect(question(page, 1)).toBeVisible()
    await expect(input(page)).toBeFocused()
  })

  test('Skip is disabled on the last pending question', async ({ page }) => {
    await openAt(page, DAY1, '/')
    await startUnlimitedWith(page, { difficulty: 'Mixed' })
    const skip = page.getByRole('button', { name: 'Skip', exact: true })
    for (const rank of [1, 2, 3, 4, 5]) {
      await expect(skip).toBeEnabled()
      await answerStep(page, rank)
    }
    await expect(question(page, 6)).toBeVisible()
    await expect(skip).toBeDisabled()
    await expect(page.getByText('Last one: answer it or end the round.').last()).toBeVisible()
  })

  test('reload mid-revisit keeps the question, the draft and the real time left', async ({
    page,
  }) => {
    await openAt(page, DAY1, '/')
    await startUnlimitedWith(page, { difficulty: 'Mixed' })
    const q1 = await promptOf(page)
    await answerStep(page, 'skip')
    for (const rank of [1, 2, 3, 4, 5]) await answerStep(page, rank)
    await expect(question(page, 1)).toBeVisible()
    const draft = (await currentQuestion(page)).answers.find((a) => a.rank === 7)?.canonical ?? ''
    await input(page).fill(draft)
    await page.clock.runFor(20_000)
    await expect(page.getByRole('timer')).toHaveText('02:40')

    await page.reload()
    await expect(question(page, 1)).toBeVisible()
    expect(await promptOf(page)).toBe(q1)
    await expect(input(page)).toHaveValue(draft)
    expect(['02:40', '02:39']).toContain(await page.getByRole('timer').textContent())
    expect(await scoreOf(page)).toBe(15)

    await answerStep(page, 7)
    await expect(page).toHaveURL(/\/results$/)
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('22 / 60')
  })
})

test.describe('End round', () => {
  test('timed: asks first, Keep playing resumes on the same clock, confirming ends it', async ({
    page,
  }) => {
    await openAt(page, DAY1, '/')
    await startUnlimitedWith(page, { difficulty: 'Mixed' })
    const expected = await answerStep(page, 3)
    await expect(question(page, 2)).toBeVisible()

    await page.getByRole('button', { name: 'End round' }).click()
    const dialog = page.getByRole('dialog', { name: 'End the round?' })
    await expect(dialog).toContainText('5 questions are unanswered or skipped and will score 0.')
    await expect(dialog).toContainText('The clock keeps running.')
    await page.clock.runFor(5_000)
    await dialog.getByRole('button', { name: 'Keep playing' }).click()
    await expect(dialog).toBeHidden()
    await expect(question(page, 2)).toBeVisible()
    await expect(page.getByRole('timer')).toHaveText('02:55')
    await expect(page).toHaveURL(/\/play\/unl-mixed$/)

    await page.getByRole('button', { name: 'End round' }).click()
    await dialog.getByRole('button', { name: 'End round' }).click()
    await expect(page).toHaveURL(/\/results$/)
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(`${expected} / 60`)
    const [result] = (await storedKey(page, 'history')) as { endReason: string; score: number }[]
    expect(result).toMatchObject({ endReason: 'ended', score: expected })
    expect(await storedKey(page, 'active-round')).toBeNull()
  })

  test('relaxed: also asks first, with no clock wording', async ({ page }) => {
    await openAt(page, DAY1, '/')
    await startUnlimitedWith(page, { difficulty: 'Mixed', relaxed: true })
    await answerStep(page, 'skip')
    await page.getByRole('button', { name: 'End round' }).click()
    const dialog = page.getByRole('dialog', { name: 'End the round?' })
    await expect(dialog).toContainText('6 questions are unanswered or skipped')
    await expect(dialog).not.toContainText('clock')
    await dialog.getByRole('button', { name: 'End round' }).click()
    await expect(page).toHaveURL(/\/results$/)
    const [result] = (await storedKey(page, 'history')) as {
      endReason: string
      durationMs: number | null
    }[]
    expect(result).toMatchObject({ endReason: 'ended', durationMs: null })
  })

  test('the clock expiring while the dialog is open still ends the round', async ({ page }) => {
    await openAt(page, DAY1, '/')
    await startUnlimitedWith(page, { difficulty: 'Mixed' })
    await page.getByRole('button', { name: 'End round' }).click()
    await expect(page.getByRole('dialog', { name: 'End the round?' })).toBeVisible()
    await page.clock.runFor(180_000)
    await expect(page.getByRole('heading', { name: "Time's up." })).toBeVisible()
    const [result] = (await storedKey(page, 'history')) as { endReason: string }[]
    expect(result?.endReason).toBe('expired')
  })
})

test.describe('Clocks by difficulty', () => {
  for (const d of DIFFS) {
    test(`Unlimited ${d.name}: ${d.clock} on the intro, the timer and expiry`, async ({ page }) => {
      await openAt(page, DAY1, '/')
      await page.goto('/unlimited')
      await page.getByRole('button', { name: 'Select all' }).click()
      await page.getByRole('radio', { name: d.name }).check()
      await page.getByRole('button', { name: 'Start round' }).click()
      await expect(page.getByText(`One ${d.copy} clock for the whole round.`)).toBeVisible()
      await page.getByRole('button', { name: 'Start round' }).click()
      await expect(page.getByRole('timer')).toHaveText(d.clock)

      await page.clock.runFor((d.secs - 1) * 1000)
      await expect(page.getByRole('timer')).toHaveText('00:01')
      await expect(input(page)).toBeVisible()
      await page.clock.runFor(1000)
      await expect(page.getByRole('heading', { name: "Time's up." })).toBeVisible()
      const [result] = (await storedKey(page, 'history')) as {
        durationMs: number
        endReason: string
      }[]
      expect(result).toMatchObject({ durationMs: d.secs * 1000, endReason: 'expired' })
    })
  }

  test('Daily Easy lasts 3:00', async ({ page }) => {
    await dailyRound(page, 'Easy')
    await expect(page.getByRole('timer')).toHaveText('03:00')
    await page.clock.runFor(179_000)
    await expect(page.getByRole('timer')).toHaveText('00:01')
    await expect(input(page)).toBeVisible()
    await page.clock.runFor(1_000)
    await expect(page.getByRole('heading', { name: "Time's up." })).toBeVisible()
    const daily = (await storedKey(page, 'daily')) as Record<string, Record<string, unknown>>
    expect(daily['2026-12-08']?.easy).toMatchObject({ durationMs: 180_000, endReason: 'expired' })
  })

  test('Daily Medium lasts 3:00', async ({ page }) => {
    await dailyRound(page, 'Medium')
    await expect(page.getByRole('timer')).toHaveText('03:00')
    await page.clock.runFor(179_000)
    await expect(page.getByRole('timer')).toHaveText('00:01')
    await expect(input(page)).toBeVisible()
    await page.clock.runFor(1_000)
    await expect(page.getByRole('heading', { name: "Time's up." })).toBeVisible()
    const daily = (await storedKey(page, 'daily')) as Record<string, Record<string, unknown>>
    expect(daily['2026-12-08']?.medium).toMatchObject({ durationMs: 180_000, endReason: 'expired' })
  })

  test('Daily Hard expires at exactly 3:00 and drops the draft, so the clock cannot cost points (ADR-0020)', async ({
    page,
  }) => {
    await dailyRound(page, 'Hard')
    await expect(page.getByRole('timer')).toHaveText('03:00')
    await answerStep(page, 'skip')
    let expected = 0
    for (const rank of [1, 2, 3, 4, 5]) expected += await answerStep(page, rank)
    await expect(question(page, 1)).toBeVisible()
    await input(page).fill('half an ans')

    await page.clock.runFor(179_000)
    await expect(page.getByRole('timer')).toHaveText('00:01')
    await expect(input(page)).toHaveValue('half an ans')
    await page.clock.runFor(1_000)
    await expect(page.getByRole('heading', { name: "Time's up." })).toBeVisible()
    await expect(page.getByText('Your last answer was submitted.')).toHaveCount(0)
    expect(await scoreOf(page)).toBe(expected)

    const daily = (await storedKey(page, 'daily')) as Record<
      string,
      Record<string, { endReason: string; durationMs: number; score: number }>
    >
    expect(daily['2026-12-08']?.hard).toMatchObject({
      endReason: 'expired',
      durationMs: 180_000,
      score: expected,
    })
  })
})

test.describe('Copy and share', () => {
  test('Home, How to play and intros state per-difficulty durations', async ({ page }) => {
    await openAt(page, DAY1, '/')
    await expect(page.getByRole('heading', { level: 1 })).toContainText('One clock.')
    await expect(page.locator('body')).not.toContainText(/sixty|60 seconds|60-second/i)

    await page.goto('/how-to-play')
    await expect(page.getByText('3:00 for all six questions, at every level')).toBeVisible()
    await expect(page.getByText(/^Skipped questions return while time remains/)).toBeVisible()
    await expect(page.getByText('A Daily has three rounds and 9:00 on the clock.')).toBeVisible()
    await expect(page.getByText('Max score: 60 per round.')).toBeVisible()

    for (const [roundId, copy] of [
      ['unl-easy', '3:00'],
      ['unl-medium', '3:00'],
      ['unl-hard', '3:00'],
      ['unl-mixed', '3:00'],
      ['daily-easy', '3:00'],
    ] as const) {
      await page.goto(`/play/${roundId}/intro`)
      await expect(page.getByText(`One ${copy} clock for the whole round.`), roundId).toBeVisible()
    }
    await page.goto('/play/unl-easy/intro?relaxed=1')
    await expect(page.getByText('No clock. Skip and come back as you like.')).toBeVisible()
  })

  test('the Daily summary and share text keep their format after skips and revisits', async ({
    page,
  }) => {
    await dailyRound(page, 'Easy')
    // Q1 skipped then answered wrong on the revisit; the grid stays in question order.
    await answerStep(page, 'skip')
    for (const rank of [2, 3, 4, 5, 6]) await answerStep(page, rank)
    await expect(question(page, 1)).toBeVisible()
    await answerStep(page, { wrong: 'not an answer' })
    await expect(page).toHaveURL(/\/results$/)
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('20 / 60')

    for (const next of ['Medium', 'Hard']) {
      await page.getByRole('link', { name: `Next round: ${next}` }).click()
      await page.getByRole('button', { name: 'Start round' }).click()
      await playRound(page, LADDER)
    }
    await page.getByRole('link', { name: 'See Daily summary' }).click()

    await expect(page.getByText('62 / 180', { exact: true })).toBeVisible()
    await expect(page.getByText('9:00 on the clock')).toBeVisible()
    const text = (await page.getByLabel('Share text preview').textContent()) ?? ''
    expect(text).toContain('Tengle · Daily · 8 Dec 2026')
    expect(text).toContain('Total 62 / 180 · 3 of 3 played · 1-day streak')
    expect(text).toMatch(/Easy 20 \/ 60\n0( · \+\d+){5}\n/)
    expect(text).toMatch(/Medium 21 \/ 60\n\+\d+( · \+\d+){5}\n/)
    expect(text).toMatch(/Hard 21 \/ 60\n\+\d+( · \+\d+){5}\n/)
    expect(text.toLowerCase()).not.toContain('skip')
  })
})

test.describe('Stored v1 data', () => {
  const ranked = (q: SeedQuestion, rank: number, atMs: number) => {
    const entry = q.answers.find((a) => a.rank === rank)
    if (!entry) throw new Error(`no rank ${rank} in ${q.id}`)
    return {
      questionId: q.id,
      input: entry.canonical,
      result: { kind: 'ranked', rank, entry, via: 'exact' },
      points: rank,
      atMs,
    }
  }

  test('v1 daily, history and an in-flight round load, resume on the old 60 s clock and write v2', async ({
    page,
  }) => {
    const finished = bank.slice(6, 12)
    const active = bank.slice(0, 6)
    const T = DAY1 + 10_000
    const v1Result = {
      roundId: 'daily-easy',
      mode: 'daily',
      dateKey: '2026-12-08',
      difficulty: 'easy',
      timing: 'timed',
      questionIds: finished.map((q) => q.id),
      startedAt: T - 600_000,
      finishedAt: T - 560_000,
      endReason: 'completed',
      score: 21,
      maxScore: 60,
      records: finished.map((q, i) => ranked(q, i + 1, 5000 * (i + 1))),
    }
    const v1Active = {
      roundId: 'daily-medium',
      mode: 'daily',
      dateKey: '2026-12-08',
      difficulty: 'medium',
      timing: 'timed',
      questionIds: active.map((q) => q.id),
      startedAt: T - 20_000,
      endsAt: T + 40_000,
      records: [
        ranked(active[0] as SeedQuestion, 1, 4000),
        {
          questionId: active[1]?.id,
          input: '',
          result: { kind: 'skipped' },
          points: 0,
          atMs: 9000,
        },
      ],
      draft: 'abc',
    }

    await openAt(page, DAY1, '/')
    await page.evaluate(
      ([result, round]) => {
        const put = (k: string, data: unknown) =>
          window.localStorage.setItem(`t10:v1:${k}`, JSON.stringify({ v: 1, data }))
        put('history', [result])
        put('daily', { '2026-12-08': { easy: result } })
        put('active-round', round)
      },
      [v1Result, v1Active],
    )
    const backups = () =>
      page.evaluate(() =>
        Object.keys(window.localStorage).filter((k) => k.startsWith('t10:corrupt:')),
      )

    await page.goto('/daily')
    await expect(page.getByText('21 / 60')).toBeVisible()
    await expect(page.getByRole('link', { name: /^Medium, in progress/ })).toBeVisible()

    await page.goto('/play/daily-medium')
    await expect(question(page, 3)).toBeVisible()
    await expect(input(page)).toHaveValue('abc')
    expect(await scoreOf(page)).toBe(1)
    await expect(dot(page, 2)).toBeVisible()
    await expect(page.getByRole('img', { name: 'Question 1, answered, scored' })).toBeVisible()
    expect(['00:40', '00:39']).toContain(await page.getByRole('timer').textContent())
    expect(await backups()).toEqual([])

    let expected = 1
    for (const rank of [3, 4, 5, 6]) expected += await answerStep(page, rank)
    const saved = await page.evaluate(
      () =>
        JSON.parse(window.localStorage.getItem('t10:v1:active-round') ?? 'null') as {
          v: number
          data: { durationMs: number; slots: unknown[] }
        } | null,
    )
    expect(saved?.v).toBe(2)
    expect(saved?.data.durationMs).toBe(60_000)
    expect(saved?.data.slots).toHaveLength(6)

    await expect(question(page, 2)).toBeVisible()
    expected += await answerStep(page, 2)
    await expect(page).toHaveURL(/\/play\/daily-medium\/results$/)
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(`${expected} / 60`)
    expect(expected).toBe(21)

    const history = (await storedKey(page, 'history')) as {
      roundId: string
      durationMs: number
      records: { skips: number }[]
    }[]
    expect(history.map((h) => h.roundId)).toEqual(['daily-easy', 'daily-medium'])
    expect(history[0]).toMatchObject({ durationMs: 60_000 })
    expect(history[0]?.records.every((r) => r.skips === 0)).toBe(true)
    expect(history[1]).toMatchObject({ durationMs: 60_000 })
    expect(history[1]?.records.map((r) => r.skips)).toEqual([0, 1, 0, 0, 0, 0])
    expect(await backups()).toEqual([])
  })
})
