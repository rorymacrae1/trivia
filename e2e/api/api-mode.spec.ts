import AxeBuilder from '@axe-core/playwright'
import pg from 'pg'
import type { APIRequestContext, Page } from '@playwright/test'
import {
  answerStep,
  bank,
  currentQuestion,
  expect,
  input,
  nearAnswer,
  playRound,
  scoreOf,
  skipCountdown,
  startDaily,
  startUnlimited,
  test,
  type Step,
} from '../fixtures'

/**
 * The SPA on the real API and Postgres (plan M5f, `npm run e2e:api`). The server's test clock and the page's
 * fake clock start at the same instant and move together, so deadlines agree.
 */
test.use({ timezoneId: 'Europe/London', locale: 'en-GB' })

const API = 'http://127.0.0.1:4318'
/** A day in the committed schedule, mid-morning in London. */
const NOW = Date.parse('2026-12-20T10:00:00Z')
const LADDER: Step[] = [1, 2, 3, 4, 5, 6]

async function serverClock(request: APIRequestContext, body: object) {
  const res = await request.post(`${API}/__test/clock`, { data: body })
  expect(res.ok()).toBe(true)
}

const inFlight = new WeakMap<Page, Set<unknown>>()

/** Both clocks at `time`, then `path` opened. Only `advance` moves them after that. */
async function openAt(page: Page, request: APIRequestContext, path = '/', time = NOW) {
  const pending = new Set<unknown>()
  inFlight.set(page, pending)
  const isAction = (r: { url: () => string }) => r.url().includes('/actions')
  page.on('request', (r) => isAction(r) && pending.add(r))
  page.on('requestfinished', (r) => pending.delete(r))
  page.on('requestfailed', (r) => pending.delete(r))
  await serverClock(request, { action: 'set', now: new Date(time).toISOString() })
  await page.clock.install({ time })
  await page.clock.pauseAt(time)
  await page.goto(path)
}

/**
 * Moves both clocks. Waits first for the round's actions to reach the server: one arriving after the jump would
 * be applied at the later time (a CONTINUE would then credit a longer rest than the player took).
 */
async function advance(page: Page, request: APIRequestContext, ms: number) {
  await expect.poll(() => inFlight.get(page)?.size ?? 0).toBe(0)
  await serverClock(request, { action: 'advance', ms })
  await page.clock.fastForward(ms)
}

test.afterAll(async ({ request }) => {
  await serverClock(request, { action: 'reset' })
})

test.describe('API mode', () => {
  test('a suggestion comes from the server, keeps the box in place, and is scored once confirmed (ADR-0033)', async ({
    page,
    request,
  }) => {
    await openAt(page, request, '/')
    await startDaily(page, 'Easy')
    let near = nearAnswer(await currentQuestion(page))
    for (let n = 1; !near && n < 6; n++) {
      await answerStep(page, 'skip')
      await expect(page.getByText(`Question ${n + 1} of 6`, { exact: true })).toBeVisible()
      near = nearAnswer(await currentQuestion(page))
    }
    if (!near)
      throw new Error('no question in this Daily has an answer to type the wrong way round')
    // The same element throughout: a phone closes its keyboard when the box goes away.
    const box = await input(page).elementHandle()
    await input(page).fill(near.typed)
    await input(page).press('Enter')
    await expect(page.getByText('Did you mean?')).toBeVisible()
    await expect(input(page)).toHaveValue(near.full)
    expect(await box?.evaluate((el) => el === document.activeElement)).toBe(true)
    // Past the guard against a double tap.
    await advance(page, request, 1000)
    await input(page).press('Enter')
    await page.getByRole('button', { name: 'Continue' }).click()
    expect(await scoreOf(page)).toBe(near.rank)
  })

  test('a Daily round is played and scored on the server, then shows on Home, Daily and the summary', async ({
    page,
    request,
  }) => {
    await openAt(page, request, '/')
    await startDaily(page, 'Easy')
    await expect(page).toHaveURL(/\/play\/[0-9a-f-]{36}$/)
    expect(await playRound(page, LADDER)).toBe(21)
    await expect(page).toHaveURL(/\/play\/[0-9a-f-]{36}\/results$/)
    await expect(page.getByRole('heading', { level: 1, name: '21 points' })).toBeVisible()
    await expect(page.getByText('Daily · Easy')).toBeVisible()
    // The reveal comes from the server once the round is over, folded away between levels.
    await page.getByText("This round's answers").click()
    await expect(page.getByRole('list', { name: 'Top 10 rankings' }).first()).toBeVisible()

    await page.getByRole('link', { name: 'Next round: Medium' }).click()
    await expect(page.getByRole('button', { name: 'Start round' })).toBeVisible()

    await page.goto('/')
    await expect(page.getByText('1 of 3 rounds done')).toBeVisible()
    await expect(page.getByText('1-day streak')).toBeVisible()

    await page.goto('/daily')
    await expect(page.getByText('21 points')).toBeVisible()
    await expect(page.getByRole('link', { name: /^Easy/ })).toHaveCount(0)

    await page.goto('/daily/2026-12-20/summary')
    await expect(page.getByText('21', { exact: true })).toBeVisible()
    await expect(page.getByRole('img', { name: '6 of 6 questions scored' })).toBeVisible()

    // One attempt per Daily: the intro says so instead of starting another.
    await page.goto('/play/daily-easy/intro')
    await expect(page.getByRole('heading', { name: 'Done for today' })).toBeVisible()
  })

  test('a challenge link (ADR-0036) is counted, played on the server and compared', async ({
    page,
    request,
  }) => {
    const counted: unknown[] = []
    page.on('request', (r) => {
      if (r.url().endsWith('/api/v1/usage')) counted.push(r.postDataJSON())
    })
    await openAt(page, request, '/beat/2026-12-20/e6m30')
    await expect
      .poll(() => counted)
      .toEqual([
        { event: 'visit', detail: 'new_challenge' },
        // The page offers sign-in to anyone who arrives signed out.
        { event: 'sign_in', detail: 'offered' },
      ])
    await expect(page.getByRole('heading', { level: 1, name: 'Can you beat 36?' })).toBeVisible()
    await page.getByRole('link', { name: 'Play Easy' }).click()
    await expect(page.getByText("Your friend's score to beat: 6")).toBeVisible()
    await page.getByRole('button', { name: 'Start round' }).click()
    await skipCountdown(page)
    await playRound(page, LADDER)
    await expect(page.getByText('You beat your friend on Easy, 21 to 6.')).toBeVisible()
    await page.getByRole('link', { name: 'See the challenge' }).click()
    await expect(page.getByRole('row', { name: 'Easy 6 21' })).toBeVisible()
    await expect(page.getByRole('link', { name: 'Play Medium' })).toBeVisible()
  })

  test('usage counts (ADR-0034): a shared link that leads to a game, a reported question, then opting out', async ({
    page,
    request,
  }) => {
    const counted: unknown[] = []
    page.on('request', (r) => {
      if (!r.url().endsWith('/api/v1/usage')) return
      expect(r.headers().cookie).toBeUndefined()
      counted.push(r.postDataJSON())
    })
    await openAt(page, request, '/?from=score')
    await expect(page).toHaveURL(/:4317\/$/)
    await expect.poll(() => counted).toEqual([{ event: 'visit', detail: 'new_share' }])
    // By links, not startDaily: opening an address is a new visit.
    await page
      .getByRole('navigation', { name: 'Main' })
      .getByRole('link', { name: 'Daily' })
      .click()
    await page.getByRole('link', { name: /^Easy, ready/ }).click()
    await page.getByRole('button', { name: 'Start round' }).click()
    await skipCountdown(page)
    await expect(input(page)).toBeVisible()
    await expect.poll(() => counted.at(-1)).toEqual({ event: 'visit_played', detail: 'new_share' })
    await playRound(page, LADDER)
    await page.getByText("This round's answers").click()
    const flag = page.getByRole('button', { name: 'Report a mistake' })
    await flag.first().scrollIntoViewIfNeeded()
    await flag.first().click()
    await expect(page.getByText("Thanks. We'll check this question.")).toBeVisible()
    await expect.poll(() => counted.at(-1)).toMatchObject({ event: 'question_flagged' })

    await page.goto('/privacy')
    await expect.poll(() => counted.at(-1)).toEqual({ event: 'visit', detail: 'returning_other' })
    const box = page.getByRole('checkbox', { name: 'Count my visits and what I use' })
    await box.uncheck()
    const before = counted.length
    const account = page.waitForResponse((r) => r.url().endsWith('/api/v1/me'))
    await page.reload()
    await account
    await expect(box).not.toBeChecked()
    expect(counted).toHaveLength(before)
  })

  test('usage counts (ADR-0034): a link straight to a round counts as one new visit that led to a game', async ({
    page,
    request,
  }) => {
    const counted: unknown[] = []
    page.on('request', (r) => {
      if (r.url().endsWith('/api/v1/usage')) counted.push(r.postDataJSON())
    })
    await openAt(page, request, '/play/daily-easy/intro')
    await page.getByRole('button', { name: 'Start round' }).click()
    await skipCountdown(page)
    await playRound(page, LADDER)
    await expect(page.getByText("This round's answers")).toBeVisible()
    expect(counted.filter((c) => (c as { event: string }).event.startsWith('visit'))).toEqual([
      { event: 'visit', detail: 'new_other' },
      { event: 'visit_played', detail: 'new_other' },
    ])
  })

  test('score curve (ADR-0017): a note below 50 finishers, the curve and a percentile from 50', async ({
    page,
    request,
  }) => {
    // The owner connection: the bucket table has no player to go through the API with. Cleared before and after
    // so the other tests' finishers (and the second project's run) do not change the cohort size.
    const withDb = async (sql: string) => {
      const db = new pg.Client({ connectionString: 'postgres://t10:t10@127.0.0.1:5319/t10_e2e' })
      await db.connect()
      try {
        await db.query(sql)
      } finally {
        await db.end()
      }
    }
    await withDb(`delete from daily_score_bucket where daily_date = '2026-12-20'`)
    try {
      await openAt(page, request, '/')
      await startDaily(page, 'Easy')
      expect(await playRound(page, LADDER)).toBe(21)
      await expect(page.getByRole('heading', { level: 1, name: '21 points' })).toBeVisible()
      // Too few players to compare with: the verdict stands alone.
      await expect(page.getByText('Good score.', { exact: true })).toBeVisible()
      const curve = page.getByRole('region', { name: 'How you compare' })
      await expect(curve).toBeVisible()
      await expect(curve.getByText(/appears once 50 players have finished/i)).toBeVisible()
      await expect(curve.getByRole('img')).toHaveCount(0)

      await withDb(`insert into daily_score_bucket values ('2026-12-20', 'easy', 0, 79)
        on conflict (daily_date, difficulty, score) do update set players = daily_score_bucket.players + 79`)
      await page.reload()
      await expect(
        page.getByText('Good score, better than 95% of players today.', { exact: true }),
      ).toBeVisible()
      await expect(curve.getByText(/better than about \d+% of players/i).first()).toBeVisible()
      await expect(curve.getByRole('img', { name: /curve of everyone's scores/i })).toBeVisible()
      await expect(curve.getByTestId('score-curve-you')).toBeVisible()
      await curve.getByText('Show the numbers').click()
      await expect(curve.getByRole('row', { name: /\(you\)/ })).toBeVisible()
    } finally {
      await withDb(`delete from daily_score_bucket where daily_date = '2026-12-20'`)
    }
  })

  test('a past Daily is caught up on the server and leaves the streak alone (ADR-0029)', async ({
    page,
    request,
  }) => {
    await openAt(page, request, '/play-more')
    await page.getByRole('link', { name: 'Play Easy, 19 Dec 2026' }).click()
    await page.getByRole('button', { name: 'Start round' }).click()
    await skipCountdown(page)
    expect(await playRound(page, LADDER)).toBe(21)
    await expect(page.getByText('Catch-up · Easy · 19 Dec 2026')).toBeVisible()
    await page.getByRole('link', { name: 'Back to Play more' }).click()
    await expect(page.getByText('21 points')).toBeVisible()
    await page.goto('/')
    await expect(page.getByText('Finish a Daily to start a streak.')).toBeVisible()
  })

  test('percentile history (ADR-0017 §9): a finished day shows on Stats once it is final, with a share line', async ({
    page,
    request,
  }) => {
    test.setTimeout(90_000)
    const withDb = async (sql: string) => {
      const db = new pg.Client({ connectionString: 'postgres://t10:t10@127.0.0.1:5319/t10_e2e' })
      await db.connect()
      try {
        await db.query(sql)
      } finally {
        await db.end()
      }
    }
    const clear = `delete from daily_score_bucket where daily_date = '2026-12-20'`
    await withDb(clear)
    try {
      await openAt(page, request, '/')
      for (const level of ['Easy', 'Medium', 'Hard'] as const) {
        await startDaily(page, level)
        await playRound(page, LADDER)
        await expect(page).toHaveURL(/\/results$/)
      }
      // Not final yet on the day itself: no section.
      await page.goto('/stats')
      await expect(page.getByRole('heading', { name: 'Stats' }).first()).toBeVisible()
      await expect(page.getByRole('heading', { name: 'How you rank' })).toHaveCount(0)

      // 79 other finishers at 0, then two days later (final): banded at the top.
      await withDb(`insert into daily_score_bucket values ('2026-12-20', 'combined', 0, 79)
        on conflict (daily_date, difficulty, score) do update set players = daily_score_bucket.players + 79`)
      const later = await page.context().newPage()
      await openAt(later, request, '/stats', Date.parse('2026-12-22T10:00:00Z'))
      const section = later.getByRole('region', { name: 'How you rank' })
      await expect(section).toBeVisible()
      await expect(
        section.getByRole('img', { name: /Percentile over your last 1 Dailies/ }),
      ).toBeVisible()
      await section.getByText('Show the numbers').click()
      await expect(section.getByRole('cell', { name: 'Top 5%' })).toBeVisible()
      // axe hangs on a paused clock.
      await later.clock.resume()
      const axe = await new AxeBuilder({ page: later })
        .withTags(['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa'])
        .analyze()
      expect(axe.violations).toEqual([])
    } finally {
      await withDb(clear)
    }
  })

  test('a reload mid-round resumes on the server: same question, score and time left', async ({
    page,
    request,
  }) => {
    await openAt(page, request, '/')
    await startDaily(page, 'Medium')
    await answerStep(page, 3)
    await expect(page.getByText('Question 2 of 6', { exact: true })).toBeVisible()
    const prompt = (await currentQuestion(page)).prompt
    await input(page).fill('half typed')
    await advance(page, request, 20_000)
    const url = page.url()

    await page.reload()
    await expect(page).toHaveURL(url)
    expect((await currentQuestion(page)).prompt).toBe(prompt)
    await expect(input(page)).toHaveValue('half typed')
    expect(await scoreOf(page)).toBe(3)
    // 180 s clock, 20 s used after the answer.
    await expect(page.getByRole('timer')).toContainText('2:40')

    await page.goto('/daily')
    await expect(page.getByRole('link', { name: /^Medium, in progress/ })).toBeVisible()
  })

  test('a slow start costs no time, and the questions are fetched once (ADR-0052)', async ({
    page,
    request,
  }) => {
    let reads = 0
    let arrive = () => {}
    const slow = new Promise<void>((resolve) => (arrive = resolve))
    let created = () => {}
    const onServer = new Promise<void>((resolve) => (created = resolve))
    await openAt(page, request, '/')
    await page.route(/\/api\/v1\/rounds(\/[0-9a-f-]{36})?$/, async (route) => {
      if (route.request().method() === 'GET') {
        reads++
        return route.continue()
      }
      // Sent from outside the page, so it says for itself that it comes from the app.
      const headers = { ...(await route.request().allHeaders()), 'sec-fetch-site': 'same-origin' }
      const response = await route.fetch({ headers })
      created()
      await slow
      return route.fulfill({ response })
    })
    await page.goto('/play/daily-easy/intro')
    await page.getByRole('button', { name: 'Start round' }).click()
    await page.getByRole('button', { name: 'Start now' }).click()
    // The server has made the round, but its reply takes 5 s to arrive.
    await onServer
    await advance(page, request, 5_000)
    arrive()
    await expect(input(page)).toBeVisible()
    await expect(page.getByRole('timer')).toContainText('3:00')
    // The server agrees: a reload reads the clock from there.
    await advance(page, request, 10_000)
    await expect(page.getByRole('timer')).toContainText('2:50')
    expect(reads).toBe(0)
    await page.reload()
    await expect(page.getByRole('timer')).toContainText('2:50')
  })

  test('the clock stops while an answer is revealed, for at most the rest cap', async ({
    page,
    request,
  }) => {
    await openAt(page, request, '/')
    await startDaily(page, 'Hard')
    const q = await currentQuestion(page)
    await input(page).fill(q.answers.find((a) => a.rank === 5)?.canonical ?? '')
    await page.getByRole('button', { name: 'Lock in' }).click()
    await expect(page.getByRole('button', { name: 'Continue', exact: true })).toBeVisible()
    // 10 s on the reveal is a rest: the 180 s clock still shows its full three minutes afterwards.
    await advance(page, request, 10_000)
    await page.getByRole('button', { name: 'Continue', exact: true }).click()
    await expect(page.getByRole('timer')).toContainText('3:00')
    expect(await scoreOf(page)).toBe(5)
  })

  test('time runs out on the server’s deadline, and the results are the server’s', async ({
    page,
    request,
  }) => {
    await openAt(page, request, '/')
    await startDaily(page, 'Hard')
    await answerStep(page, 2)
    await input(page).fill('a draft that never gets locked in')
    await advance(page, request, 181_000)
    await expect(page.getByRole('heading', { name: "Time's up." })).toBeVisible()
    await page.getByRole('link', { name: 'See results' }).click()
    await expect(page.getByRole('heading', { level: 1, name: '2 points' })).toBeVisible()
  })

  test('Unlimited: categories come from the server, a round is played and lands in Stats', async ({
    page,
    request,
  }) => {
    await openAt(page, request, '/')
    await startUnlimited(page)
    await expect(page).toHaveURL(/\/play\/[0-9a-f-]{36}$/)
    // A trailing skip ends the round (see playRound).
    const steps: Step[] = [1, { wrong: 'definitely not an answer' }, 3, 4, 5, 'skip']
    await playRound(page, steps)
    await expect(page.getByRole('heading', { level: 1, name: '13 points' })).toBeVisible()

    await page.goto('/stats')
    await expect(
      page.getByText('Stats are kept with your guest account in this browser.'),
    ).toBeVisible()
    const history = page.getByRole('list', { name: 'Round history' })
    await expect(history.getByRole('listitem')).toHaveCount(1)
    await expect(history).toContainText('Unlimited · Mixed')
    await expect(history).toContainText('13 points')
    await history.getByRole('link').click()
    await expect(page).toHaveURL(/\/play\/[0-9a-f-]{36}\/results$/)
    await expect(page.getByRole('heading', { level: 1, name: '13 points' })).toBeVisible()
    await expect(page.getByRole('link', { name: 'Play again' })).toHaveAttribute(
      'href',
      '/play/unl-mixed/intro',
    )
  })

  test('history from the prototype is offered once, imported and re-scored on the server', async ({
    page,
    request,
  }) => {
    const q = bank.find((x) => x.difficulty === 'easy')
    if (!q) throw new Error('no easy question')
    const others = bank.filter((x) => x.difficulty === 'easy' && x.id !== q.id).slice(0, 5)
    const startedAt = NOW - 3 * 24 * 3_600_000
    const ids = [q, ...others].map((x) => x.id)
    const top = q.answers.find((a) => a.rank === 9)?.canonical ?? ''
    const result = {
      roundId: 'unl-easy',
      mode: 'unlimited',
      difficulty: 'easy',
      timing: 'timed',
      durationMs: 120_000,
      startedAt,
      finishedAt: startedAt + 30_000,
      endReason: 'ended',
      // Claims are ignored: the server re-scores "top" as 9.
      score: 60,
      maxScore: 60,
      questionIds: ids,
      records: ids.map((id, i) => ({
        questionId: id,
        input: i === 0 ? top : '',
        result: i === 0 ? { kind: 'none' } : { kind: 'unanswered' },
        points: i === 0 ? 10 : 0,
        atMs: i === 0 ? 5000 : 30_000,
        skips: 0,
      })),
    }
    await page.addInitScript((stored) => {
      if (!window.localStorage.getItem('t10:v1:history')) {
        window.localStorage.setItem('t10:v1:history', JSON.stringify({ v: 2, data: [stored] }))
      }
    }, result)

    await openAt(page, request, '/')
    const offer = page.getByRole('region', { name: 'Bring your past rounds?' })
    await expect(offer).toContainText("You've played 1 round on this device.")
    await offer.getByRole('button', { name: 'Bring them over' }).click()
    await expect(page.getByRole('heading', { name: 'Your rounds are here' })).toBeVisible()
    await expect(page.getByText('Added 1 round to your history and stats.')).toBeVisible()

    await page.goto('/stats')
    const history = page.getByRole('list', { name: 'Round history' })
    await expect(history).toContainText('Unlimited · Easy')
    await expect(history).toContainText('9 points')
    // Imported rounds never make a streak.
    await expect(page.getByText('Current streak').locator('..')).toContainText('0')

    await page.goto('/')
    await expect(page.getByRole('heading', { name: 'Bring your past rounds?' })).toHaveCount(0)
  })

  test('declining the offer is remembered, and an empty device is never asked', async ({
    page,
    request,
  }) => {
    await openAt(page, request, '/')
    await expect(page.getByRole('link', { name: "Play today's Daily" })).toBeVisible()
    await expect(page.getByRole('heading', { name: 'Bring your past rounds?' })).toHaveCount(0)

    await page.evaluate(() => {
      const r = {
        roundId: 'unl-easy',
        mode: 'unlimited',
        difficulty: 'easy',
        timing: 'timed',
        durationMs: 120000,
        questionIds: [],
        startedAt: 1,
        finishedAt: 2,
        endReason: 'ended',
        score: 0,
        maxScore: 0,
        records: [],
      }
      window.localStorage.setItem('t10:v1:history', JSON.stringify({ v: 2, data: [r] }))
    })
    await page.reload()
    await page.getByRole('button', { name: 'No thanks' }).click()
    await expect(page.getByRole('heading', { name: 'Bring your past rounds?' })).toHaveCount(0)
    await page.reload()
    await expect(page.getByRole('link', { name: "Play today's Daily" })).toBeVisible()
    await expect(page.getByRole('heading', { name: 'Bring your past rounds?' })).toHaveCount(0)
  })
})
