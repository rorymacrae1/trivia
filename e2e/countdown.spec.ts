import { expect, test } from '@playwright/test'

// Motion on: the 3-2-1 plays before the round exists, so the clock has not started when the first question shows.
test.use({ reducedMotion: 'no-preference' })

test('a countdown comes before the round, can be skipped, and takes nothing from the clock', async ({
  page,
}) => {
  await page.clock.install()
  await page.goto('/unlimited')
  await page.getByRole('button', { name: 'Start round' }).click()
  await page.getByRole('button', { name: 'Start round' }).click()
  await expect(page.getByRole('status').filter({ hasText: 'First question in 3' })).toBeAttached()
  await expect(page).toHaveURL(/intro/)
  await page.clock.runFor(3100)
  await expect(page.getByRole('timer')).toBeVisible()
  // The 3 s of countdown came off nothing: Mixed is 3:00 and the full 3:00 is still there.
  await expect(page.getByRole('timer')).toHaveText('03:00')
})

test('Start now starts the round at once', async ({ page }) => {
  await page.clock.install()
  await page.goto('/unlimited')
  await page.getByRole('button', { name: 'Start round' }).click()
  await page.getByRole('button', { name: 'Start round' }).click()
  await page.getByRole('button', { name: 'Start now' }).click()
  await expect(page).toHaveURL(/\/play\/(?!.*intro)/)
})

test('Not now backs out before anything starts: no round, no clock', async ({ page }) => {
  await page.clock.install()
  await page.goto('/unlimited')
  await page.getByRole('button', { name: 'Start round' }).click()
  await page.getByRole('button', { name: 'Start round' }).click()
  await page.getByRole('button', { name: 'Not now' }).click()
  await page.clock.runFor(5_000)
  await expect(page).toHaveURL(/\/intro/)
  await expect(page.getByRole('button', { name: 'Start round' })).toBeVisible()
  await expect(page.getByRole('timer')).toHaveCount(0)
})
