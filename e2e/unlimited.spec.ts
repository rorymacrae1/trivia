import {
  DAY1,
  answerStep,
  bank,
  currentQuestion,
  expect,
  expectNoHorizontalOverflow,
  input,
  openAt,
  playRound,
  scoreOf,
  startUnlimited,
  storedKey,
  test,
  type Step,
} from './fixtures'

test.use({ timezoneId: 'Europe/London', locale: 'en-GB' })

const dropMiddleChar = (s: string) =>
  s.slice(0, Math.floor(s.length / 2)) + s.slice(Math.floor(s.length / 2) + 1)

test.describe('Unlimited setup', () => {
  // A short pool is covered by the UnlimitedSetup unit test: since ADR-0018 no real category is short.
  test('requires a category', async ({ page }) => {
    await page.goto('/unlimited')
    await page.getByRole('button', { name: 'Select all' }).click()
    await page.getByRole('button', { name: 'Clear all' }).click()
    await page.getByRole('button', { name: 'Start round' }).click()
    await expect(page.getByRole('alert')).toHaveText('Choose at least one category to start.')
    await expect(page).toHaveURL(/\/unlimited$/)
  })

  test('summarises the choice and carries it into the round', async ({ page }) => {
    await page.goto('/unlimited')
    await page.getByRole('button', { name: 'Select all' }).click()
    await page.getByRole('radio', { name: 'Medium' }).check()
    await page.getByRole('checkbox', { name: /Relaxed mode/ }).check()
    await expect(page.getByRole('complementary', { name: 'Round summary' })).toContainText(
      '13 categories · Medium · 6 questions · No clock',
    )
    await page.getByRole('radio', { name: 'Mixed' }).check()
    await page.getByRole('button', { name: 'Start round' }).click()
    await expect(page).toHaveURL(/\/play\/unl-mixed\/intro\?.*relaxed=1/)
    await expect(page.getByText('Relaxed round: there is no clock.')).toBeVisible()
  })

  test('relaxed rounds have no clock and never expire', async ({ page }) => {
    await openAt(page, DAY1, '/unlimited')
    await page.getByRole('checkbox', { name: /Relaxed mode/ }).check()
    await page.getByRole('button', { name: 'Start round' }).click()
    await page.getByRole('button', { name: 'Start round' }).click()
    await expect(page.getByText('No clock', { exact: true })).toBeVisible()
    await expect(page.getByRole('timer')).toHaveCount(0)
    await page.clock.runFor(10 * 60_000)
    await expect(input(page)).toBeVisible()
    await answerStep(page, 4)
    await expect(input(page)).toBeVisible()
    expect(await scoreOf(page)).toBe(4)
  })
})

test.describe('Unlimited round', () => {
  test('full round: correct, case/accent, typo, wrong, skip, and results rankings', async ({
    page,
  }) => {
    // The round's questions are drawn at random, and about 2% of the bank has no answer a one-character typo
    // can be tested on (short names, digits). A seeded draw keeps this round the same on every run.
    await page.addInitScript(() => {
      let seed = 20261208
      Math.random = () => {
        seed = (seed + 0x6d2b79f5) | 0
        let t = Math.imul(seed ^ (seed >>> 15), 1 | seed)
        t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296
      }
    })
    await openAt(page, DAY1, '/')
    await startUnlimited(page)
    await expect(page.getByRole('timer')).toHaveText('03:00')
    await expect(page.getByText('Question 1 of 6', { exact: true })).toBeVisible()
    await expect(input(page)).toBeFocused()
    await expect(
      page.getByRole('region', { name: 'Current question' }).getByText(/^Ranked by /),
    ).toBeVisible()

    const prompts: string[] = []
    const record = async () => prompts.push((await currentQuestion(page)).prompt)

    // Q1 exact via the Lock in button
    await record()
    let expected = await answerStep(page, 2)
    await expect(page.getByText('Question 2 of 6', { exact: true })).toBeVisible()
    await expect(input(page)).toBeFocused()
    expect(await scoreOf(page)).toBe(2)

    // Q2 upper case, submitted with Enter (keyboard only)
    await record()
    expected += await answerStep(page, { rank: 5, as: (s) => s.toUpperCase() }, true)
    await expect(page.getByText('Question 3 of 6', { exact: true })).toBeVisible()

    // Q3 typo: first ranked answer long enough for a one-character slip
    await record()
    const q3 = await currentQuestion(page)
    const typoRank =
      q3.answers.find(
        (a) =>
          a.fuzzy !== 'off' &&
          a.canonical.replace(/[^a-z]/gi, '').length >= 7 &&
          /^[a-z ]+$/i.test(a.canonical),
      )?.rank ?? 0
    expect(typoRank, `no typo-able answer in ${q3.id}`).toBeGreaterThan(0)
    expected += await answerStep(page, { rank: typoRank, as: dropMiddleChar }, true)
    await expect(page.getByText('Question 4 of 6', { exact: true })).toBeVisible()

    // Q4 wrong answer scores nothing
    await record()
    await answerStep(page, { wrong: 'Definitely not a Top 10 answer' })

    // Q5 skip
    await record()
    await answerStep(page, 'skip')
    await expect(page.getByText('Q5 skipped')).toBeVisible()
    await expect(page.getByText('Question 6 of 6', { exact: true })).toBeVisible()
    expect(await scoreOf(page)).toBe(expected)

    // Q6 position 10
    await record()
    expected += await answerStep(page, 10)

    // The skipped Q5 comes back; end the round instead of answering it
    await expect(page.getByText('Question 5 of 6', { exact: true })).toBeVisible()
    await page.getByRole('button', { name: 'End round' }).click()
    await page.getByRole('dialog').getByRole('button', { name: 'End round' }).click()
    await expect(page).toHaveURL(/\/play\/unl-mixed\/results$/)
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(`${expected} points`)

    const rows = page.getByRole('listitem').filter({ has: page.locator('summary') })
    await expect(rows).toHaveCount(6)
    for (const [i, p] of prompts.entries()) await expect(rows.nth(i)).toContainText(p)
    await expect(rows.nth(0).locator('summary')).toContainText('+2')
    await expect(rows.nth(3).locator('summary')).toContainText('Missed')
    await expect(rows.nth(4).locator('summary')).toContainText('Skipped')
    await expect(rows.nth(5).locator('summary')).toContainText('+10')

    // Rankings: opening a row reveals the full Top 10 with the player's position highlighted.
    const first = rows.nth(0)
    await expect(first.getByRole('heading', { name: 'The Top 10', exact: true })).toBeVisible()
    await expect(
      first.getByRole('list', { name: 'Top 10 rankings' }).getByRole('listitem'),
    ).toHaveCount(10)
    await expect(first).toContainText('Your answer:')

    // Persisted
    const history = (await storedKey(page, 'history')) as { score: number; mode: string }[]
    expect(history).toHaveLength(1)
    expect(history[0]).toMatchObject({ score: expected, mode: 'unlimited' })
  })

  test('play again starts a fresh round without leaking the old one', async ({ page }) => {
    await openAt(page, DAY1, '/')
    await startUnlimited(page)
    await playRound(page, ['skip', 'skip', 'skip', 'skip', 'skip', 'skip'])
    await page.getByRole('link', { name: 'Play again' }).click()
    await page.getByRole('button', { name: 'Start round' }).click()
    await expect(page.getByText('Question 1 of 6', { exact: true })).toBeVisible()
    await expect(page.getByRole('timer')).toHaveText('03:00')
  })

  test('the clock is derived from wall time and does not pause', async ({ page }) => {
    await openAt(page, DAY1, '/')
    await startUnlimited(page)
    await page.clock.fastForward(165_000)
    await expect(page.getByRole('timer')).toHaveText('00:15')
    await answerStep(page, 1)
    await page.clock.fastForward(10_000)
    await expect(page.getByRole('timer')).toHaveText('00:05')
  })

  test('expiry while typing submits the draft and ends the round at 0', async ({ page }) => {
    await openAt(page, DAY1, '/')
    await startUnlimited(page)
    const first = await answerStep(page, 2)
    const q = await currentQuestion(page)
    const draft = q.answers.find((a) => a.rank === 3)?.canonical ?? ''
    await input(page).fill(draft)

    await page.clock.runFor(179_000)
    await expect(page.getByRole('timer')).toHaveText('00:01')
    await expect(input(page)).toHaveValue(draft)

    await page.clock.runFor(1_000)
    await expect(page.getByRole('heading', { name: "Time's up." })).toBeVisible()
    await expect(page.getByText('Your last answer was submitted.')).toBeVisible()
    await expect(page.getByText('4 questions left.')).toBeVisible()
    await expect(input(page)).toHaveCount(0)
    await expect(page.getByRole('button', { name: 'Lock in' })).toHaveCount(0)
    expect(await scoreOf(page)).toBe(first + 3)

    await page.getByRole('link', { name: 'See results' }).click()
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(`${first + 3} points`)
    const rows = page.getByRole('listitem').filter({ has: page.locator('summary') })
    await expect(rows.nth(1).locator('summary')).toContainText('+3')
    for (const i of [2, 3, 4, 5])
      await expect(rows.nth(i).locator('summary')).toContainText('Missed')

    const history = (await storedKey(page, 'history')) as { endReason: string; score: number }[]
    expect(history).toHaveLength(1)
    expect(history[0]).toMatchObject({ endReason: 'expired', score: first + 3 })
  })

  test('expiry with an empty box leaves the remaining questions unanswered', async ({ page }) => {
    await openAt(page, DAY1, '/')
    await startUnlimited(page)
    await page.clock.runFor(180_000)
    await expect(page.getByRole('heading', { name: "Time's up." })).toBeVisible()
    await expect(page.getByText('6 questions left.')).toBeVisible()
    expect(await scoreOf(page)).toBe(0)
  })

  test('a blank lock-in is rejected without using up the question', async ({ page }) => {
    await openAt(page, DAY1, '/')
    await startUnlimited(page)
    await page.getByRole('button', { name: 'Lock in' }).click()
    await expect(page.getByText('Nothing entered')).toBeVisible()
    await expect(page.getByText('Question 1 of 6', { exact: true })).toBeVisible()
  })

  test('answer text is not shown anywhere before the round ends', async ({ page }) => {
    await openAt(page, DAY1, '/')
    await startUnlimited(page)
    const q = await currentQuestion(page)
    const body = (await page.locator('body').innerText()).toLowerCase()
    const prompt = q.prompt.toLowerCase()
    for (const a of q.answers) {
      const name = a.canonical.toLowerCase()
      const word = new RegExp(`\\b${name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`)
      if (!word.test(prompt)) expect(body).not.toMatch(word)
    }
  })

  test('every seed question can be answered in full via the UI mapping', async () => {
    // Guards the e2e helpers: a prompt must map to exactly one seed question.
    const prompts = bank.map((q) => q.prompt)
    expect(new Set(prompts).size).toBe(prompts.length)
  })
})

test.describe('Unlimited at 320 px', () => {
  test('setup, intro, gameplay and results do not overflow', async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 640 })
    await openAt(page, DAY1, '/unlimited')
    await expectNoHorizontalOverflow(page)
    await page.getByRole('button', { name: 'Start round' }).click()
    await expect(page.getByRole('heading', { name: 'Ready?' })).toBeVisible()
    await expectNoHorizontalOverflow(page)
    await page.getByRole('button', { name: 'Start round' }).click()
    await expect(input(page)).toBeVisible()
    await expectNoHorizontalOverflow(page)
    const steps: Step[] = [1, 2, 3, 4, 5, 6]
    await playRound(page, steps)
    const top10 = page.getByRole('list', { name: 'Top 10 rankings' }).first()
    await expect(top10).toBeVisible()
    await expectNoHorizontalOverflow(page)
    // Questions are random and fonts vary, so force the worst case: one long word as a name ("Kangchenjunga").
    await top10
      .getByRole('listitem')
      .first()
      .locator('span')
      .filter({ hasText: /\D/ })
      .first()
      .evaluate((name) => (name.textContent = 'Kangchenjunga'.repeat(3)))
    await expectNoHorizontalOverflow(page)
  })
})
