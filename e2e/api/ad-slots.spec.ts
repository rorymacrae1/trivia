import type { Page } from '@playwright/test'
import { expect, input, playRound, startDaily, startUnlimited, test, type Step } from '../fixtures'

/** Ad slots (ADR-0033). The e2e server has them off, as production does; these tests switch them on in the answer. */
test.use({ timezoneId: 'Europe/London', locale: 'en-GB' })

const API = 'http://127.0.0.1:4318'
const NOW = Date.parse('2026-12-20T10:00:00Z')
const LADDER: Step[] = [1, 2, 3, 4, 5, 6]

const slot = (page: Page) => page.getByRole('complementary', { name: 'Advertisement' })

async function switchOn(page: Page) {
  await page.route('**/api/v1/features', async (route) => {
    const response = await route.fetch()
    const body = (await response.json()) as object
    await route.fulfill({ response, json: { ...body, testAds: true } })
  })
}

test.beforeEach(async ({ page, request }) => {
  const res = await request.post(`${API}/__test/clock`, {
    data: { action: 'set', now: new Date(NOW).toISOString() },
  })
  expect(res.ok()).toBe(true)
  await page.clock.install({ time: NOW })
  await page.clock.pauseAt(NOW)
})

test.afterAll(async ({ request }) => {
  await request.post(`${API}/__test/clock`, { data: { action: 'reset' } })
})

test('switched on: none on Home or during a round, one below the answers', async ({ page }) => {
  await switchOn(page)
  const features = page.waitForResponse('**/api/v1/features')
  await page.goto('/')
  await features
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
  await expect(slot(page)).toHaveCount(0)

  await startUnlimited(page)
  await expect(input(page)).toBeVisible()
  await expect(slot(page)).toHaveCount(0)
  await playRound(page, LADDER)

  await expect(slot(page)).toHaveCount(1)
  const answers = await page.getByRole('list', { name: 'Top 10 rankings' }).first().boundingBox()
  const ad = await slot(page).boundingBox()
  expect(ad!.y).toBeGreaterThan(answers!.y + answers!.height) // both are on the page by now
})

test('switched on: none between Daily levels, one on the Daily summary', async ({ page }) => {
  await switchOn(page)
  await page.goto('/')
  await startDaily(page, 'Easy')
  await playRound(page, LADDER)
  await expect(page.getByRole('link', { name: 'Next round: Medium' })).toBeVisible()
  await expect(slot(page)).toHaveCount(0)

  await page.goto('/daily/2026-12-20/summary')
  await expect(slot(page)).toHaveCount(1)
})

test('switched off: no slot on the results or the summary', async ({ page }) => {
  await page.goto('/')
  await startDaily(page, 'Easy')
  await playRound(page, LADDER)
  const features = page.waitForResponse('**/api/v1/features')
  await page.goto('/daily/2026-12-20/summary')
  expect(await (await features).json()).toMatchObject({ testAds: false })
  await expect(page.getByText('21 / 180', { exact: true })).toBeVisible()
  await expect(slot(page)).toHaveCount(0)
})
