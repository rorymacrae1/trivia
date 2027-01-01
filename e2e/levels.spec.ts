import {
  DAY1,
  answerStep,
  currentQuestion,
  expect,
  expectNoHorizontalOverflow,
  input,
  openAt,
  scoreOf,
  startDaily,
  storedKey,
  test,
} from './fixtures'

// ADR-0020: what makes Easy, Medium and Hard different games.
test.use({ timezoneId: 'Europe/London', locale: 'en-GB' })

const WRONG = 'zzzz nothing'

test.describe('Level rules', () => {
  test('Easy: extra time uses the one help, and every question still has a second guess', async ({
    page,
  }) => {
    await openAt(page, DAY1, '/')
    await startDaily(page, 'Easy')
    await expect(page.getByRole('timer')).toHaveText('03:00')
    await expectNoHorizontalOverflow(page)
    await page.getByRole('button', { name: 'Add 30 seconds' }).click()
    await expect(page.getByRole('timer')).toHaveText('03:30')
    await expect(input(page)).toBeFocused()
    await expect(page.getByRole('button', { name: 'Reveal an answer' })).toHaveCount(0)

    for (const question of [1, 2]) {
      await expect(page.getByText(`Question ${question} of 6`, { exact: true })).toBeVisible()
      await input(page).fill(WRONG)
      await page.getByRole('button', { name: 'Lock in' }).click()
      await page.getByRole('button', { name: 'Guess again' }).click()
      await input(page).fill(WRONG)
      await page.getByRole('button', { name: 'Lock in' }).click()
      await expect(page.getByRole('button', { name: 'Continue', exact: true })).toBeVisible()
      await expect(page.getByRole('button', { name: 'Guess again' })).toHaveCount(0)
      await page.getByRole('button', { name: 'Continue', exact: true }).click()
    }
  })

  for (const level of ['Easy', 'Medium'] as const)
    test(`${level}: a revealed answer stays through a reload and never scores`, async ({
      page,
    }) => {
      await openAt(page, DAY1, '/')
      await startDaily(page, level)
      await page.getByRole('button', { name: 'Reveal an answer' }).click()
      const line = page.getByText(/^Revealed: /)
      await expect(line).toHaveText(/ is #[1-5]\. Now name another\.$/)
      await expect(line).toBeInViewport({ ratio: 1 })
      await expectNoHorizontalOverflow(page)
      await expect(input(page)).toBeFocused()
      const rank = Number(/ is #(\d)\./.exec((await line.textContent()) ?? '')?.[1])
      const shown = (await currentQuestion(page)).answers.find((a) => a.rank === rank)?.canonical
      await expect(line).toContainText(`Revealed: ${shown} is #${rank}.`)
      await expect(page.getByRole('button', { name: 'Reveal an answer' })).toHaveCount(0)
      await expect(page.getByRole('button', { name: 'Add 30 seconds' })).toHaveCount(0)

      await page.reload()
      await expect(line).toContainText(`Revealed: ${shown} is #${rank}.`)
      await input(page).fill(shown ?? '')
      await page.getByRole('button', { name: 'Lock in' }).click()
      await expect(page.getByText('Already shown')).toBeVisible()
      await expect(page.getByText('Question 1 of 6', { exact: true })).toBeVisible()
      // Past the guard against a double tap.
      await page.clock.runFor(1000)
      await answerStep(page, 9)
      await expect(page.getByText('Question 2 of 6', { exact: true })).toBeVisible()
      await expect(line).toHaveCount(0)
      expect(await scoreOf(page)).toBe(9)
    })

  test('Medium: one second guess after a miss', async ({ page }) => {
    await openAt(page, DAY1, '/')
    await startDaily(page, 'Medium')
    await input(page).fill(WRONG)
    await page.getByRole('button', { name: 'Lock in' }).click()
    await page.getByRole('button', { name: 'Guess again' }).click()
    await expect(page.getByText('Question 1 of 6', { exact: true })).toBeVisible()
    await expect(input(page)).toBeFocused()
    await answerStep(page, 8)
    await expect(page.getByText('Question 2 of 6', { exact: true })).toBeVisible()
    expect(await scoreOf(page)).toBe(8)
  })

  test('Hard: a miss sets the score back to 0, and the round goes on', async ({ page }) => {
    await openAt(page, DAY1, '/')
    await startDaily(page, 'Hard')
    await answerStep(page, 9)
    await answerStep(page, 'skip')
    expect(await scoreOf(page)).toBe(9)
    await input(page).fill(WRONG)
    await page.getByRole('button', { name: 'Lock in' }).click()
    const dialog = page.getByRole('dialog', { name: 'Are you sure?' })
    await expect(dialog).toContainText('is wrong, your score goes back to 0.')
    await expect(dialog).toContainText(
      "keep your 9 points. You don't have to answer every question.",
    )
    // Skipping from the question keeps the points; the same answer can still be locked in on the next one.
    await dialog.getByRole('button', { name: 'Skip it' }).click()
    await expect(page.getByText('Question 4 of 6', { exact: true })).toBeVisible()
    expect(await scoreOf(page)).toBe(9)
    await input(page).fill(WRONG)
    await page.getByRole('button', { name: 'Lock in' }).click()
    await dialog.getByRole('button', { name: "I'm sure" }).click()
    await expect(page.getByText("There go 9 points, so you're back on 0.")).toBeVisible()
    await page.getByRole('button', { name: 'Continue', exact: true }).click()
    expect(await scoreOf(page)).toBe(0)
    // Nothing to lose now, so it doesn't ask.
    await input(page).fill(WRONG)
    await page.getByRole('button', { name: 'Lock in' }).click()
    await expect(page.getByText('You had no points to lose.')).toBeVisible()
    await page.getByRole('button', { name: 'Continue', exact: true }).click()
    await answerStep(page, 7)
    expect(await scoreOf(page)).toBe(7)
    await page.getByRole('button', { name: 'End round' }).click()
    await page
      .getByRole('dialog', { name: 'End the round?' })
      .getByRole('button', { name: 'End round' })
      .click()
    await expect(page).toHaveURL(/\/play\/daily-hard\/results$/)
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('7 points')
    await expect(page.getByText('Going back to 0 cost you 9 points.')).toBeVisible()
    const daily = (await storedKey(page, 'daily')) as Record<
      string,
      Record<string, { endReason: string; score: number }>
    >
    expect(daily['2026-12-08']?.hard).toMatchObject({ endReason: 'ended', score: 7 })
  })

  test('Hard: the bust animation draws its strands, and Continue stays in reach on a small phone', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 320, height: 568 })
    await openAt(page, DAY1, '/')
    await startDaily(page, 'Hard')
    await answerStep(page, 9)
    await input(page).fill(WRONG)
    await page.getByRole('button', { name: 'Lock in' }).click()
    // Test browsers get no staged reveals (lib/motion.ts), so this one says it isn't one.
    await page.evaluate(() => Object.defineProperty(navigator, 'webdriver', { get: () => false }))
    await page.emulateMedia({ reducedMotion: 'no-preference' })
    await page.getByRole('button', { name: "I'm sure" }).click()
    await page.getByRole('button', { name: 'Skip reveal' }).click()
    const sheet = page.getByRole('dialog')
    await expect(sheet.getByText('Bust!')).toBeVisible()
    await page.clock.runFor(300)
    const strands = sheet.locator('canvas')
    // Sized to the sheet and with something on it: the sheet isn't open yet when React runs its effects.
    expect(
      await strands.evaluate((c: HTMLCanvasElement) => {
        const { width, height } = c
        return width > 0 && c.getContext('2d')!.getImageData(0, 0, width, height).data.some(Boolean)
      }),
    ).toBe(true)
    await page.clock.runFor(2500)
    await expect(page.getByRole('button', { name: 'Continue', exact: true })).toBeInViewport()
    await expectNoHorizontalOverflow(page)
  })
})

test('Phones leave the rules out of the round, except what a player needs there and then', async ({
  page,
  isMobile,
}) => {
  await openAt(page, DAY1, '/')
  await startDaily(page, 'Easy')
  const rules = [page.getByText(/Position N scores N/), page.getByText(/^Miss a question and/)]
  for (const rule of rules) {
    const box = await rule.last().boundingBox()
    if (isMobile) expect(box?.height).toBeLessThanOrEqual(1)
    else expect(box?.height).toBeGreaterThan(10)
  }
  await expect(input(page)).toHaveAccessibleDescription(/Position N scores N points/)

  for (let i = 0; i < 5; i++) await answerStep(page, 1)
  const last = page.locator('#answer-help')
  await expect(last).toContainText('Last one: answer it or end the round.')
  expect((await last.boundingBox())?.height).toBeGreaterThan(10)
})
