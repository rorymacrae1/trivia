import type { Page } from '@playwright/test'
import { expect, input, startDaily, test } from '../fixtures'

/** A network that leads nowhere: the browser still says it is online, and only failed requests give it away. */

const panel = (page: Page) => page.locator('[data-offline]')
const NOTHING_ELSE = /Failed to load resource|blocked by CORS policy/

test.afterEach(({ errors }) => {
  expect(errors.filter((e) => !NOTHING_ELSE.test(e))).toEqual([])
  errors.splice(0)
})

/** Cuts everything off, or answers it all with a sign-in page elsewhere, as hotel Wi-Fi does. */
async function deadNetwork(page: Page, how: 'silent' | 'sign-in page' = 'silent') {
  let dead = true
  await page.route(/\/(api\/|manifest\.webmanifest)/, (route) => {
    if (!dead) return route.continue()
    return how === 'silent'
      ? route.abort('connectionfailed')
      : route.fulfill({ status: 302, headers: { location: 'http://127.0.0.1:4318/healthz' } })
  })
  return () => (dead = false)
}

for (const how of ['silent', 'sign-in page'] as const) {
  test(`a network with no internet (${how}) turns play off, and it comes back by itself`, async ({
    page,
  }) => {
    const revive = await deadNetwork(page, how)
    await page.goto('/')
    await expect(panel(page)).toContainText("the internet isn't getting through")
    expect(await page.evaluate(() => navigator.onLine)).toBe(true)
    const play = page.getByRole('main').getByRole('link', { name: "Play today's Daily" })
    await expect(play).toBeDisabled()
    revive()
    await expect(panel(page)).toContainText("You're back online", { timeout: 15_000 })
    await expect(play).toBeEnabled()
  })
}

test('when only the game server is down, it does not blame the player’s connection', async ({
  page,
}) => {
  await page.route(/\/api\//, (route) => route.abort('connectionfailed'))
  await page.goto('/stats')
  await expect(page.getByRole('heading', { name: "Couldn't load this page" })).toBeVisible({
    timeout: 15_000,
  })
  await expect(panel(page)).toHaveCount(0)
})

test('a round link opened with no connection opens once there is one', async ({ page }) => {
  const revive = await deadNetwork(page)
  await page.goto('/play/daily-easy/intro')
  await expect(page.getByRole('heading', { name: 'This page needs a connection' })).toBeVisible({
    timeout: 15_000,
  })
  await expect(panel(page)).toBeVisible()
  revive()
  await expect(page.getByRole('button', { name: 'Start round' })).toBeEnabled({ timeout: 20_000 })
})

test('an answer locked in while offline counts once the connection is back', async ({
  page,
  context,
}) => {
  await startDaily(page, 'Easy')
  await input(page).fill('zzzz not an answer')
  await context.setOffline(true)
  await page.getByRole('button', { name: 'Lock in' }).click()
  await expect(page.getByText('Reconnecting…')).toBeVisible({ timeout: 20_000 })
  await expect(panel(page)).toHaveCount(0)
  await context.setOffline(false)
  await expect(
    page.getByRole('button', { name: /^(Continue|Move on|Guess again)$/ }).first(),
  ).toBeVisible({
    timeout: 20_000,
  })
  await expect(page.getByText('Reconnecting…')).toHaveCount(0)
})
