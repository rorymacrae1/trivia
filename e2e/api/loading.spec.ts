import type { Page } from '@playwright/test'
import { expect, test } from '../fixtures'

/** Holds every game call until `release`, as a very slow connection does. */
async function slowCalls(page: Page) {
  let release = () => {}
  const held = new Promise<void>((resolve) => (release = resolve))
  await page.route(/\/api\//, async (route) => {
    await held
    await route.continue()
  })
  return () => release()
}

const loop = (page: Page) => page.getByRole('main').locator('[role=status] svg')

for (const [path, heading] of [
  ['/stats', 'Stats'],
  ['/league', 'League'],
  ['/play/daily-easy/intro', 'Ready?'],
  ['/daily/2026-12-01/summary', 'No summary yet'],
] as const) {
  test(`${path} shows the loop while its data is slow, and not after`, async ({ page }) => {
    const release = await slowCalls(page)
    await page.goto(path)
    await expect(loop(page)).toBeVisible()
    await expect(page.getByRole('main').getByText('Loading…')).toHaveCount(1)
    release()
    await expect(page.getByRole('heading', { name: heading }).first()).toBeVisible()
    await expect(loop(page)).toHaveCount(0)
  })
}

test('with reduced motion the loop stands still and the word shows', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' })
  const release = await slowCalls(page)
  await page.goto('/stats')
  await expect(loop(page)).toHaveCSS('animation-name', 'none')
  const word = await page.getByRole('main').getByText('Loading…').boundingBox()
  expect(word?.width).toBeGreaterThan(40)
  release()
  await expect(loop(page)).toHaveCount(0)
})

test('Daily opened from Home shows its levels without waiting for the server', async ({ page }) => {
  await page.goto('/')
  await expect(page.getByText('Finish a Daily to start a streak.')).toBeVisible()
  await page.waitForLoadState('networkidle')
  const release = await slowCalls(page)
  await page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: 'Daily' }).click()
  await expect(page.getByRole('link', { name: /, ready\. Start round/ })).toHaveCount(3)
  release()
})
