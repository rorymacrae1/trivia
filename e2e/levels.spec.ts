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
    await expect(page.getByRole('button', { name: 'Show a clue' })).toHaveCount(0)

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

  test('Easy: the clue is the first letter of the #5 answer', async ({ page }) => {
    await openAt(page, DAY1, '/')
    await startDaily(page, 'Easy')
    const fifth = (await currentQuestion(page)).answers.find((a) => a.rank === 5)?.canonical ?? ''
    await page.getByRole('button', { name: 'Show a clue' }).click()
    const letter = fifth.replace(/^the /i, '')[0]?.toUpperCase()
    await expect(page.getByText(`Clue: the #5 answer starts with ${letter}.`)).toBeVisible()
    await expect(page.locator('body')).not.toContainText(fifth)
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
    await expect(page.getByText('You lose your 9 points and start again from 0.')).toBeVisible()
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
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('7 / 60')
    await expect(page.getByText('Misses cost you 9 points.')).toBeVisible()
    const daily = (await storedKey(page, 'daily')) as Record<
      string,
      Record<string, { endReason: string; score: number }>
    >
    expect(daily['2026-12-08']?.hard).toMatchObject({ endReason: 'ended', score: 7 })
  })
})
