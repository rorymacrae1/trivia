import AxeBuilder from '@axe-core/playwright'
import type { APIRequestContext, Page } from '@playwright/test'
import { expect, playRound, startDaily, test } from '../fixtures'

/** Achievements (ADR-0045) on the real API: announced once, on Stats, and on their page. */
test.use({ timezoneId: 'Europe/London', locale: 'en-GB' })

const API = 'http://127.0.0.1:4318'
const NOW = Date.parse('2026-12-20T10:00:00Z')

async function openAt(page: Page, request: APIRequestContext) {
  await request.post(`${API}/__test/clock`, {
    data: { action: 'set', now: new Date(NOW).toISOString() },
  })
  await page.clock.install({ time: NOW })
  await page.clock.pauseAt(NOW)
  await page.goto('/')
}

test.afterAll(async ({ request }) => {
  await request.post(`${API}/__test/clock`, { data: { action: 'reset' } })
})

test('one round: announced once in results, then on Stats and the achievements page', async ({
  page,
  request,
}) => {
  await openAt(page, request)
  await startDaily(page, 'Easy')
  await playRound(page, [10, 1, 2, 3, 4, 5])
  const news = page.getByRole('status').filter({ hasText: 'Achievement earned' })
  // Of the several this round earned, the one fewest players have.
  await expect(news).toContainText(
    'Achievement earned: Ten-pointer. Number ten is the hardest to find, and worth the most.',
  )
  await news.getByRole('link', { name: /^And \d more$/ }).click()

  await expect(page.getByRole('heading', { level: 1, name: 'Achievements' })).toBeVisible()
  await expect(page.getByText(/^[45] of 37 earned$/)).toBeVisible()
  await expect(page.getByText('Earned 20 Dec 2026').first()).toBeVisible()
  await expect(page.getByText('6 of 10 places')).toBeVisible()
  await expect(page.getByText('1 of 5 days')).toBeVisible()

  // Shown once: not on the results again, nor on the day's summary.
  await page.goBack()
  await expect(page.getByRole('heading', { level: 1, name: '25 points' })).toBeVisible()
  await expect(news).toHaveCount(0)
  await page.goto('/daily/2026-12-20/summary')
  await expect(page.getByText('1-day streak')).toBeVisible()
  await expect(news).toHaveCount(0)

  await page.goto('/stats')
  const stats = page.getByRole('region', { name: /^Achievements: [45] of 37$/ })
  await expect(stats.getByRole('listitem')).toHaveCount(3)
  await stats.getByRole('link', { name: 'See all achievements' }).click()
  await expect(page).toHaveURL(/\/achievements$/)

  // The latest two on Home and in Settings, each leading to its own place in the list.
  for (const path of ['/', '/settings']) {
    await page.goto(path)
    const latest = page.getByRole('region', { name: 'Latest achievements' })
    await expect(latest.getByRole('listitem')).toHaveCount(2)
    const link = latest.getByRole('listitem').getByRole('link').first()
    const name = (await link.locator('strong').textContent()) ?? ''
    await link.click()
    await expect(page).toHaveURL(/\/achievements#.+/)
    const item = page.locator(new URL(page.url()).hash)
    await expect(item.getByRole('heading', { name })).toBeVisible()
    await expect(item).toBeFocused()
    await expect(item).toBeInViewport({ ratio: 1 })
  }
})

test('the page is accessible and fits a small phone, before and after the first one', async ({
  page,
  request,
}) => {
  await openAt(page, request)
  await page.goto('/achievements')
  await expect(page.getByText('0 of 37 earned')).toBeVisible()
  await page.goto('/')
  await expect(page.locator('#main').getByRole('link', { name: 'How to play' })).toBeVisible()
  await expect(page.getByRole('region', { name: 'Latest achievements' })).toHaveCount(0)
  await startDaily(page, 'Easy')
  await playRound(page, [10, 'skip', 'skip', 'skip', 'skip', 'skip'])
  await expect(page.getByText('Achievement earned: Ten-pointer.')).toBeVisible()
  await page.setViewportSize({ width: 320, height: 640 })
  const fits = () => page.evaluate(() => document.documentElement.scrollWidth <= 320)
  expect(await fits()).toBe(true)
  await page.goto('/')
  await expect(page.getByRole('region', { name: 'Latest achievements' })).toBeVisible()
  expect(await fits()).toBe(true)
  await page.goto('/achievements')
  await expect(page.getByText('2 of 37 earned')).toBeVisible()
  expect(await fits()).toBe(true)
  await page.clock.resume() // axe hangs on a paused clock
  const axe = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa'])
    .analyze()
  expect(axe.violations).toEqual([])
})

test('medals: a link leads down to them, with how far along each is', async ({ page, request }) => {
  await openAt(page, request)
  await startDaily(page, 'Easy')
  await playRound(page, [10, 1, 2, 3, 4, 5])
  await page.goto('/achievements')
  await page.getByRole('link', { name: '0 of 17 medals' }).click()
  await expect(page.getByRole('heading', { name: 'Medals', exact: true })).toBeInViewport()
  const medal = (name: string) =>
    page.getByRole('listitem').filter({ has: page.getByRole('heading', { name, exact: true }) })
  await expect(medal('Top 10 answers')).toContainText('6 answers · 50 for Bronze')
  await expect(medal('Dailies')).toContainText('1 day · 10 for Bronze')
})
