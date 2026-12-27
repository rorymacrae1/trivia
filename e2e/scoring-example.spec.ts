import AxeBuilder from '@axe-core/playwright'
import type { Page } from '@playwright/test'
import { expect, expectNoHorizontalOverflow, input, test } from './fixtures'

// The scoring example over a new player's Daily page, which test browsers otherwise don't get
// (src/hooks/useScoringExample.ts).
const DAILY = '/daily'
const example = (page: Page) => page.getByRole('dialog', { name: 'How scoring works' })

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() =>
    Object.defineProperty(navigator, 'webdriver', { get: () => false }),
  )
})

test('comes up once, over the Daily page', async ({ page }) => {
  await page.goto(DAILY)
  await expect(example(page)).toBeVisible()
  const next = page.getByRole('button', { name: 'Next' })
  for (const points of ['1 point', '10 points', '0 points', '0 points']) {
    await expect(example(page).getByRole('status')).toContainText(points)
    await next.click()
  }
  await expect(example(page)).toContainText('Aim for #10')
  await expectNoHorizontalOverflow(page)
  const axe = await new AxeBuilder({ page }).analyze()
  expect(axe.violations).toEqual([])

  await page.getByRole('button', { name: 'Got it' }).click()
  await expect(example(page)).toHaveCount(0)
  await page.reload()
  await expect(page.getByRole('link', { name: /^Easy, ready/ })).toBeVisible()
  await expect(example(page)).toHaveCount(0)
})

test('stays off the screen before a round, and out of the way of one in progress', async ({
  page,
}) => {
  await page.goto('/play/daily-easy/intro')
  await page.getByRole('button', { name: 'Start round' }).click()
  await expect(input(page)).toBeVisible()
  await page.goto(DAILY)
  await expect(page.getByRole('link', { name: /^Easy, in progress/ })).toBeVisible()
  await expect(example(page)).toHaveCount(0)
})

test.describe('with motion', () => {
  test.use({ reducedMotion: 'no-preference' })

  test('waits for the opening, plays all four answers and fits the screen', async ({
    page,
    isMobile,
  }) => {
    // The smallest phone we lay out for.
    if (isMobile) await page.setViewportSize({ width: 360, height: 640 })
    await page.clock.install()
    await page.goto(DAILY)
    await expect(page.locator('[data-opening]')).toHaveCount(1)
    await expect(page.getByRole('heading', { level: 1, name: 'Daily' })).toBeAttached()
    await expect(example(page)).toHaveCount(0)
    await page.clock.runFor(2500)
    await expect(example(page)).toBeVisible()

    const status = example(page).getByRole('status')
    for (const text of ['1 point', '10 points', 'So close!', 'not on the list', 'Aim for #10']) {
      await expect(async () => {
        await page.clock.runFor(200)
        await expect(status).toContainText(text, { timeout: 50 })
      }).toPass({ intervals: [0] })
      const fits = await example(page).evaluate((d) => d.scrollHeight <= d.clientHeight)
      expect(fits, `${text}: no scrolling`).toBe(true)
    }
  })

  test('Escape skips it for good', async ({ page }) => {
    await page.clock.install()
    await page.goto(DAILY)
    await page.clock.runFor(2500)
    await expect(example(page)).toBeVisible()
    await page.keyboard.press('Escape')
    await expect(example(page)).toHaveCount(0)
    await page.reload()
    await expect(page.getByRole('heading', { level: 1, name: 'Daily' })).toBeVisible()
    await expect(example(page)).toHaveCount(0)
  })
})

test('can be watched again from How to play', async ({ page }) => {
  await page.goto('/how-to-play')
  await page.getByRole('button', { name: 'Watch an example' }).click()
  await expect(example(page)).toBeVisible()
  await page.getByRole('button', { name: 'Skip example' }).click()
  await expect(example(page)).toHaveCount(0)
})
