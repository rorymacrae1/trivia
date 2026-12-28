import AxeBuilder from '@axe-core/playwright'
import { expect, expectNoHorizontalOverflow, test } from '../fixtures'

/** Reporting a problem (ADR-0038), from the link at the bottom of the page to the server's answer. */
test('a player reports a problem from the bottom of a page', async ({ page }) => {
  await page.goto('/stats')
  await page.getByRole('contentinfo').getByRole('link', { name: 'Report a problem' }).click()
  await expect(page).toHaveURL('/report')
  await expect(page.getByText(/the page you came from \(Stats\)/)).toBeVisible()
  await page.getByRole('textbox', { name: 'What went wrong?' }).fill('My streak is missing')
  await page.getByRole('textbox', { name: 'What happened?' }).fill('It says 0 but I played.')
  const sent = page.waitForRequest('**/api/v1/problem-reports')
  await page.getByRole('button', { name: 'Send report' }).click()
  expect((await sent).postDataJSON()).toMatchObject({ page: 'stats' })
  await expect(page.getByRole('heading', { name: "Thanks, we've got it" })).toBeFocused()
})

test('Settings leads to the same form', async ({ page }) => {
  await page.goto('/settings')
  await page.getByRole('main').getByRole('link', { name: 'Report a problem' }).click()
  await expect(page.getByRole('heading', { name: 'Report a problem' })).toBeVisible()
})

test('the form and its error messages are accessible, and fit a small phone', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 640 })
  await page.goto('/report')
  await page.getByRole('button', { name: 'Send report' }).click()
  await expect(page.getByRole('textbox', { name: 'What went wrong?' })).toBeFocused()
  await expectNoHorizontalOverflow(page)
  const { violations } = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'])
    .analyze()
  expect(violations.map((v) => v.id)).toEqual([])
})
