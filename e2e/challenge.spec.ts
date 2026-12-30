import AxeBuilder from '@axe-core/playwright'
import {
  DAY,
  DAY1,
  expect,
  expectNoHorizontalOverflow,
  openAt,
  openShareText,
  playRound,
  startDaily,
  test,
} from './fixtures'

test.use({ timezoneId: 'Europe/London', locale: 'en-GB' })

/** Taps "Challenge a friend" and returns the message it sends. */
async function sendChallenge(page: import('@playwright/test').Page): Promise<string> {
  await page.getByRole('button', { name: 'Challenge a friend' }).click()
  await expect(page.getByText('Shared.')).toBeVisible()
  return page.evaluate(() => (window as unknown as { __shared: { text: string } }).__shared.text)
}

test('a score is sent as a link, and a friend plays the same Daily to beat it (ADR-0036)', async ({
  page,
}) => {
  await page.addInitScript(() => {
    Object.defineProperty(navigator, 'share', {
      configurable: true,
      value: (data: unknown) => {
        ;(window as unknown as { __shared: unknown }).__shared = data
        return Promise.resolve()
      },
    })
  })
  await openAt(page, DAY1, '/')
  await startDaily(page, 'Easy')
  await playRound(page, [1, 2, 3, 'skip', 'skip', 'skip'])
  const text = await openShareText(page)
  expect(text).toContain('Tengle Daily Easy, 8 Dec 2026: 6')
  const link = text.split('\n').at(-1) ?? ''
  expect(link).toMatch(/:4317\/beat\/2026-12-08\/e6\/123000$/)

  // The friend: another browser, so nothing played.
  await page.evaluate(() => window.localStorage.clear())
  await page.goto(link)
  await expect(page.getByRole('heading', { level: 1, name: 'Can you beat 6?' })).toBeVisible()
  await expectNoHorizontalOverflow(page)
  await page.clock.resume() // axe hangs on a paused clock
  const axe = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa'])
    .analyze()
  expect(axe.violations).toEqual([])

  await page.getByRole('link', { name: 'Play Easy' }).click()
  await expect(page.getByText("Your friend's score to beat: 6")).toBeVisible()
  await page.getByRole('button', { name: 'Start round' }).click()
  await playRound(page, [1, 2, 3, 4, 'skip', 'skip'])
  await expect(page.getByText('You beat your friend on Easy, 10 to 6.')).toBeVisible()
  await page.getByRole('link', { name: 'See the challenge' }).click()
  await expect(page.getByRole('heading', { level: 1, name: 'You beat your friend' })).toBeVisible()
  expect(await sendChallenge(page)).toContain('/beat/2026-12-08/e10')
})

test('a challenge stays open as catch-up, then closes', async ({ page }) => {
  await openAt(page, DAY1 + 2 * DAY, '/beat/2026-12-08/m6')
  await page.getByRole('link', { name: 'Play Medium' }).click()
  await expect(page.getByText("Your friend's score to beat: 6")).toBeVisible()
  await page.getByRole('button', { name: 'Start round' }).click()
  await playRound(page, [1, 2, 'skip', 'skip', 'skip', 'skip'])
  await expect(page.getByText('Your friend is ahead on Medium, 6 to 3.')).toBeVisible()

  await page.goto('/beat/2026-12-06/e6')
  await expect(page.getByRole('heading', { name: 'This challenge has closed' })).toBeVisible()
})

test('nothing to challenge with after a 0', async ({ page }) => {
  await openAt(page, DAY1, '/')
  await startDaily(page, 'Easy')
  await playRound(page, ['skip', 'skip', 'skip', 'skip', 'skip', 'skip'])
  await expect(page.getByRole('button', { name: 'Share', exact: true })).toBeVisible()
  expect(await openShareText(page)).toMatch(/:4317\/\?from=score$/)
})
