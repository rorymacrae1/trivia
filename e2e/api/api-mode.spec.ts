import type { APIRequestContext, Page } from '@playwright/test'
import {
  answerStep,
  bank,
  currentQuestion,
  expect,
  input,
  playRound,
  scoreOf,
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
  test('a Daily round is played and scored on the server, then shows on Home, Daily and the summary', async ({
    page,
    request,
  }) => {
    await openAt(page, request, '/')
    await startDaily(page, 'Easy')
    await expect(page).toHaveURL(/\/play\/[0-9a-f-]{36}$/)
    expect(await playRound(page, LADDER)).toBe(21)
    await expect(page).toHaveURL(/\/play\/[0-9a-f-]{36}\/results$/)
    await expect(page.getByRole('heading', { level: 1, name: '21 / 60' })).toBeVisible()
    await expect(page.getByText('Daily · Easy')).toBeVisible()
    // The reveal comes from the server once the round is over.
    await expect(page.getByRole('list', { name: 'Top 10 rankings' }).first()).toBeVisible()

    await page.getByRole('link', { name: 'Next round: Medium' }).click()
    await expect(page.getByRole('button', { name: 'Start round' })).toBeVisible()

    await page.goto('/')
    await expect(page.getByText('1 of 3 rounds done')).toBeVisible()
    await expect(page.getByText('1-day streak')).toBeVisible()

    await page.goto('/daily')
    await expect(page.getByText('21 / 60')).toBeVisible()
    await expect(page.getByRole('link', { name: /^Easy/ })).toHaveCount(0)

    await page.goto('/daily/2026-12-20/summary')
    await expect(page.getByText('21 / 180', { exact: true })).toBeVisible()
    await expect(page.getByRole('img', { name: '6 of 6 questions scored' })).toBeVisible()

    // One attempt per Daily: the intro says so instead of starting another.
    await page.goto('/play/daily-easy/intro')
    await expect(page.getByRole('heading', { name: 'Done for today' })).toBeVisible()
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
    // 90 s clock, 20 s used after the answer.
    await expect(page.getByRole('timer')).toContainText('1:10')

    await page.goto('/daily')
    await expect(page.getByRole('link', { name: /^Medium, in progress/ })).toBeVisible()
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
    // 10 s on the reveal is a rest: the 60 s clock still shows a full minute afterwards.
    await advance(page, request, 10_000)
    await page.getByRole('button', { name: 'Continue', exact: true }).click()
    await expect(page.getByRole('timer')).toContainText('1:00')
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
    await advance(page, request, 61_000)
    await expect(page.getByRole('heading', { name: "Time's up." })).toBeVisible()
    await page.getByRole('link', { name: 'See results' }).click()
    await expect(page.getByRole('heading', { level: 1, name: '2 / 60' })).toBeVisible()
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
    await expect(page.getByRole('heading', { level: 1, name: '13 / 60' })).toBeVisible()

    await page.goto('/stats')
    await expect(
      page.getByText('Stats are kept with your guest account in this browser.'),
    ).toBeVisible()
    const history = page.getByRole('list', { name: 'Round history' })
    await expect(history.getByRole('listitem')).toHaveCount(1)
    await expect(history).toContainText('Unlimited · Mixed')
    await expect(history).toContainText('13 / 60')
    await history.getByRole('link').click()
    await expect(page).toHaveURL(/\/play\/[0-9a-f-]{36}\/results$/)
    await expect(page.getByRole('heading', { level: 1, name: '13 / 60' })).toBeVisible()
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
    await expect(history).toContainText('9 / 60')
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
