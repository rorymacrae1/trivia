import AxeBuilder from '@axe-core/playwright'
import { DAY, DAY1, expect, openAt, playRound, startDaily, test } from './fixtures'

test.use({ timezoneId: 'Europe/London', locale: 'en-GB' })

test('a missed level is caught up once, as practice, from Play more (ADR-0029)', async ({
  page,
}) => {
  await openAt(page, DAY1, '/')
  await startDaily(page, 'Easy')
  await playRound(page, [1, 'skip', 'skip', 'skip', 'skip', 'skip'])
  // Three days on, the streak is gone.
  await page.clock.fastForward(3 * DAY)
  await page.goto('/')
  await page.getByRole('link', { name: 'Play more' }).last().click()
  await expect(page).toHaveURL(/\/play-more$/)
  await expect(page.getByText('1 point')).toBeVisible()

  await page.getByRole('link', { name: 'Play Medium, 8 Dec 2026' }).click()
  await expect(page.getByText("It won't change your streak", { exact: false })).toBeVisible()
  await page.getByRole('button', { name: 'Start round' }).click()
  await playRound(page, [1, 2, 3, 4, 5, 6])
  await expect(page.getByText('Catch-up · Medium · 8 Dec 2026')).toBeVisible()
  await page.getByRole('link', { name: 'Back to Play more' }).click()
  await expect(page.getByText('21 points')).toBeVisible()
  await expect(page.getByRole('link', { name: /Medium, 8 Dec 2026/ })).toHaveCount(0)

  await page.goto('/play/catchup-2026-12-08-medium/intro')
  await expect(page.getByRole('heading', { name: 'Already played' })).toBeVisible()
  await page.goto('/')
  await expect(page.getByText('Finish a Daily to start a streak.')).toBeVisible()

  await page.goto('/play-more')
  await expect(page.getByText('21 points')).toBeVisible()
  await page.clock.resume() // axe hangs on a paused clock
  const axe = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa'])
    .analyze()
  expect(axe.violations).toEqual([])
})
