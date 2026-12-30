import AxeBuilder from '@axe-core/playwright'
import type { Page } from '@playwright/test'
import {
  DAY1,
  expect,
  expectNoHorizontalOverflow,
  input,
  openAt,
  playRound,
  startDaily,
  startUnlimited,
  test,
} from './fixtures'

test.use({ timezoneId: 'Europe/London', locale: 'en-GB' })

const ROUTES = [
  '/',
  '/daily',
  '/play-more',
  '/play/catchup-2026-12-07-easy/intro',
  '/unlimited',
  '/stats',
  '/how-to-play',
  '/settings',
  '/faqs',
  '/report',
  '/privacy',
  '/terms',
  '/play/unl-mixed/intro',
  '/play/daily-easy/intro',
  '/play/daily-medium/intro',
  '/play/daily-easy',
  '/play/unl-mixed',
  '/play/unl-mixed/results',
  '/play/nonsense/intro',
  '/play/nonsense',
  '/daily/2026-12-08/summary',
  '/definitely-not-a-page',
]

test.describe('route smoke', () => {
  for (const width of [320, 1280]) {
    test(`every route renders without errors at ${width}px`, async ({ page }) => {
      await page.setViewportSize({ width, height: 800 })
      await openAt(page, DAY1, '/')
      for (const path of ROUTES) {
        await page.goto(path)
        await expect(page.locator('h1, h2').first(), path).toBeVisible()
        await expect(page.locator('body'), path).not.toContainText('Something went wrong')
        await expectNoHorizontalOverflow(page)
      }
    })
  }

  test('main navigation reaches every top-level screen', async ({ page }) => {
    await page.goto('/')
    const nav = page.getByRole('navigation', { name: 'Main' })
    const visible = await nav.isVisible()
    test.skip(!visible, 'navigation is not shown in this layout')
    for (const [name, url] of [
      ['Daily', /\/daily$/],
      ['Play more', /\/play-more$/],
      ['Stats', /\/stats$/],
      ['Home', /\/$/],
    ] as const) {
      await nav.getByRole('link', { name }).click()
      await expect(page).toHaveURL(url)
    }
  })

  test('unknown routes show a way home', async ({ page }) => {
    await page.goto('/nope/nope')
    await expect(page.getByRole('heading', { name: 'Page not found' })).toBeVisible()
    await page.getByRole('link', { name: 'Go home' }).click()
    await expect(page).toHaveURL(/\/$/)
  })

  test('has no horizontal overflow on data-filled screens at 320px', async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 640 })
    await openAt(page, DAY1, '/')
    await startDaily(page, 'Easy')
    await playRound(page, [1, 2, 3, 4, 5, 6])
    await expectNoHorizontalOverflow(page)
    for (const path of ['/daily', '/stats', '/']) {
      await page.goto(path)
      await expectNoHorizontalOverflow(page)
    }
  })
})

async function scan(page: Page, label: string) {
  // axe relies on timers, so let the fake clock run while it works.
  await page.clock.resume()
  const results = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'])
    .analyze()
  const now = await page.evaluate(() => Date.now())
  await page.clock.pauseAt(now + 500)
  const blocking = results.violations
    .filter((v) => v.impact === 'serious' || v.impact === 'critical')
    .map((v) => `${v.id} (${v.impact}): ${v.nodes.map((n) => n.target.join(' ')).join(' | ')}`)
  expect(blocking, label).toEqual([])
}

test.describe('axe', () => {
  test('static screens', async ({ page }) => {
    await openAt(page, DAY1, '/')
    for (const path of [
      '/',
      '/daily',
      '/unlimited',
      '/stats',
      '/how-to-play',
      '/settings',
      '/faqs',
      '/report',
      '/privacy',
      '/terms',
      '/play/unl-mixed/intro',
    ]) {
      await page.goto(path)
      await expect(page.locator('h1').first()).toBeVisible()
      await scan(page, path)
    }
  })

  test('gameplay with a skipped, focusable dot and the End round dialog', async ({ page }) => {
    await openAt(page, DAY1, '/')
    await startUnlimited(page)
    await page.getByRole('button', { name: 'Skip', exact: true }).click()
    await expect(page.getByText('Question 2 of 6', { exact: true })).toBeVisible()
    const dot = page.getByRole('button', { name: 'Question 1, skipped, go back' })
    await expect(dot).toBeVisible()
    const box = await dot.boundingBox()
    expect(box?.width ?? 0).toBeGreaterThanOrEqual(24)
    expect(box?.height ?? 0).toBeGreaterThanOrEqual(24)
    await scan(page, 'gameplay with a skipped dot')

    await dot.click()
    await expect(page.getByText('Question 1 of 6', { exact: true })).toBeVisible()
    await scan(page, 'gameplay on a revisit')

    await page.getByRole('button', { name: 'End round' }).click()
    await expect(page.getByRole('dialog', { name: 'End the round?' })).toBeVisible()
    await scan(page, 'end round dialog')
  })

  test('gameplay, feedback, expiry and results', async ({ page }) => {
    await openAt(page, DAY1, '/')
    await startUnlimited(page)
    await scan(page, 'gameplay')
    await input(page).fill('zzzz nothing')
    await page.getByRole('button', { name: 'Lock in' }).click()
    const continueButton = page.getByRole('button', { name: 'Continue', exact: true })
    await continueButton.waitFor({ state: 'visible' })
    await continueButton.click()
    await scan(page, 'gameplay with feedback')
    await page.clock.runFor(180_000)
    await expect(page.getByRole('heading', { name: "Time's up." })).toBeVisible()
    await scan(page, 'time is up')
    await page.getByRole('link', { name: 'See results' }).click()
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
    await scan(page, 'round results')
  })

  test('daily summary and stats with data', async ({ page }) => {
    await openAt(page, DAY1, '/')
    await startDaily(page, 'Easy')
    await playRound(page, [1, 2, 3, 4, 5, 6])
    for (const d of ['Medium', 'Hard']) {
      await page.getByRole('link', { name: new RegExp(`Next round: ${d}`) }).click()
      await page.getByRole('button', { name: 'Start round' }).click()
      await playRound(page, ['skip', 'skip', 'skip', 'skip', 'skip', 'skip'])
    }
    await page.getByRole('link', { name: 'See Daily summary' }).click()
    await expect(page.getByRole('button', { name: 'Share', exact: true })).toBeVisible()
    await scan(page, 'daily summary')
    await page.getByRole('button', { name: 'Share', exact: true }).click()
    await scan(page, 'share as image')
    await page.getByRole('button', { name: 'Text', exact: true }).click()
    await scan(page, 'share as text')
    await page.goto('/stats')
    await expect(page.getByText('Rounds played')).toBeVisible()
    await scan(page, 'stats with data')
    await page.getByRole('button', { name: 'Reset stats' }).click()
    await expect(page.getByRole('dialog')).toBeVisible()
    await scan(page, 'reset dialog')
  })

  test('keyboard only: setup to results, with focus kept in the answer box', async ({ page }) => {
    await openAt(page, DAY1, '/unlimited')
    await page.getByRole('button', { name: 'Start round' }).focus()
    await page.keyboard.press('Enter')
    await expect(page.getByRole('heading', { name: 'Ready?' })).toBeVisible()
    await page.getByRole('button', { name: 'Start round' }).focus()
    await page.keyboard.press('Enter')
    await expect(input(page)).toBeFocused()
    for (let i = 0; i < 6; i++) {
      await page.keyboard.type('zzzz')
      await page.keyboard.press('Enter')

      const continueButton = page.getByRole('button', { name: 'Continue', exact: true })
      await continueButton.waitFor({ state: 'visible' })
      await continueButton.focus()
      await page.keyboard.press('Enter')

      if (i < 5) {
        await expect(page.getByText(`Question ${i + 2} of 6`, { exact: true })).toBeVisible()
        await expect(input(page)).toBeFocused()
      }
    }
    await expect(page).toHaveURL(/\/results$/)
  })

  test('timer milestones and expiry are announced politely', async ({ page }) => {
    await openAt(page, DAY1, '/')
    await startUnlimited(page)
    const live = page.locator('p.sr-only[role="status"]').first()
    await expect(live).toHaveAttribute('aria-live', 'polite')
    await page.clock.runFor(91_000)
    await expect(live).toHaveText('90 seconds left.')
    await page.clock.runFor(80_000)
    await expect(live).toHaveText('10 seconds left.')
    await page.clock.runFor(10_000)
    await expect(live).toHaveText('')
    await expect(page.getByRole('heading', { name: "Time's up." })).toBeVisible()
  })

  test('respects reduced motion', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' })
    await openAt(page, DAY1, '/')
    await startUnlimited(page)
    await page.getByRole('button', { name: 'Skip', exact: true }).click()
    await expect(page.getByText('Question 2 of 6', { exact: true })).toBeVisible()
    const animated = await page.evaluate(
      () =>
        document.getAnimations().filter((a) => {
          const t = a.effect?.getComputedTiming()
          return t && (t.iterations === Infinity || (t.duration as number) > 400)
        }).length,
    )
    expect(animated).toBe(0)
  })
})
