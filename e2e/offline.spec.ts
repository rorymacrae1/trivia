import AxeBuilder from '@axe-core/playwright'
import type { Page } from '@playwright/test'
import { expect, expectNoHorizontalOverflow, input, startUnlimited, test } from './fixtures'

const panel = (page: Page) => page.locator('[data-offline]')
const main = (page: Page) => page.getByRole('main')

/** Requests that fail without a connection are logged by the browser; nothing else may be. */
function expectOnlyNetworkErrors(errors: string[]) {
  expect(
    errors.filter(
      (e) =>
        !/Failed to load resource|ERR_INTERNET_DISCONNECTED|dynamically imported|Unable to preload CSS/.test(
          e,
        ),
    ),
  ).toEqual([])
  errors.splice(0)
}

/** Whether the canvas looks different a moment later. */
async function moves(page: Page): Promise<boolean> {
  const canvas = panel(page).locator('canvas')
  const shot = () => canvas.evaluate((c) => (c as HTMLCanvasElement).toDataURL())
  const before = await shot()
  try {
    await expect.poll(shot, { timeout: 1500 }).not.toBe(before)
    return true
  } catch {
    return false
  }
}

test('Home: play is off without a connection and comes back by itself', async ({
  page,
  context,
  errors,
}) => {
  await page.goto('/')
  const play = main(page).getByRole('link', { name: "Play today's Daily" })
  const more = main(page).getByRole('link', { name: 'Play more' })
  await expect(play).toBeEnabled()
  await expect(panel(page)).toHaveCount(0)

  await context.setOffline(true)
  await expect(panel(page)).toContainText("You're offline")
  for (const link of [play, more]) {
    await expect(link).toHaveAttribute('aria-disabled', 'true')
    await link.click({ force: true })
    await link.press('Enter')
  }
  await expect(page).toHaveURL(/\/$/)
  await expectNoHorizontalOverflow(page)
  expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([])

  await panel(page).getByRole('button', { name: 'Try again' }).click()
  await expect(panel(page)).toContainText('Still no connection')

  await context.setOffline(false)
  await expect(panel(page)).toContainText("You're back online")
  await expect(play).toBeEnabled()
  await expect(panel(page)).toHaveCount(0)
  await play.click()
  await expect(page).toHaveURL(/\/daily$/)
  expectOnlyNetworkErrors(errors)
})

test('every way into a round is off', async ({ page, context, errors }) => {
  await page.goto('/daily')
  await expect(page.getByRole('link', { name: /^Easy, ready/ })).toBeVisible()
  await context.setOffline(true)
  for (const level of ['Easy', 'Medium', 'Hard'])
    await expect(page.getByRole('link', { name: new RegExp(`^${level}, offline`) })).toBeDisabled()
  await context.setOffline(false)
  await expect(page.getByRole('link', { name: /^Easy, ready/ })).toBeEnabled()

  await page.goto('/play-more')
  const levels = main(page).getByRole('link', { name: /^Play / })
  await expect(levels.first()).toBeEnabled()
  await context.setOffline(true)
  const count = await levels.count()
  for (let i = 0; i < count; i++) await expect(levels.nth(i)).toBeDisabled()
  await context.setOffline(false)
  await expect(levels.first()).toBeEnabled()

  for (const path of ['/unlimited', '/play/daily-easy/intro']) {
    await page.goto(path)
    const start = page.getByRole('button', { name: 'Start round' })
    await expect(start).toBeEnabled()
    await context.setOffline(true)
    await expect(start).toBeDisabled()
    await expect(panel(page)).toBeVisible()
    await expectNoHorizontalOverflow(page)
    await context.setOffline(false)
    await expect(start).toBeEnabled()
  }
  expectOnlyNetworkErrors(errors)
})

test('a page whose code is not here yet opens by itself once the connection is back', async ({
  page,
  context,
  errors,
}) => {
  await page.goto('/')
  await context.setOffline(true)
  await expect(panel(page)).toBeVisible()
  await page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: 'Stats' }).click()
  await expect(page.getByRole('heading', { name: 'This page needs a connection' })).toBeVisible()
  await context.setOffline(false)
  await expect(page.getByRole('heading', { level: 1, name: 'Stats' })).toBeVisible()
  expectOnlyNetworkErrors(errors)
})

test('losing the connection during a round leaves the round alone', async ({
  page,
  context,
  errors,
}) => {
  await startUnlimited(page)
  await input(page).fill('half an answ')
  await context.setOffline(true)
  await expect.poll(() => page.evaluate(() => navigator.onLine)).toBe(false)
  await expect(panel(page)).toHaveCount(0)
  await expect(input(page)).toHaveValue('half an answ')
  await expect(input(page)).toBeFocused()
  expectOnlyNetworkErrors(errors)
})

test('the knot keeps still for players who want less motion', async ({ page, context, errors }) => {
  await page.goto('/')
  await context.setOffline(true)
  await expect(panel(page)).toBeVisible()
  expect(await moves(page)).toBe(false)
  expectOnlyNetworkErrors(errors)
})

test.describe('With motion', () => {
  test.use({ reducedMotion: 'no-preference' })

  test('the knot moves', async ({ page, context, errors }) => {
    await page.goto('/')
    await context.setOffline(true)
    await expect(panel(page)).toBeVisible()
    expect(await moves(page)).toBe(true)
    expectOnlyNetworkErrors(errors)
  })

  test('a connection lost during the 3-2-1 goes back to Start', async ({
    page,
    context,
    errors,
  }) => {
    await page.goto('/play/daily-easy/intro')
    const start = page.getByRole('button', { name: 'Start round' })
    await start.click()
    await expect(page.getByRole('button', { name: 'Start now' })).toBeVisible()
    await context.setOffline(true)
    await expect(start).toBeDisabled()
    await context.setOffline(false)
    await expect(start).toBeEnabled()
    await expect(page).toHaveURL(/\/intro$/)
    expectOnlyNetworkErrors(errors)
  })
})
