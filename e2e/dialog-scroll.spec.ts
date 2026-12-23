import type { Page } from '@playwright/test'
import { expect, input, startUnlimited, test } from './fixtures'

test.use({ viewport: { width: 390, height: 600 } })

const scrollY = (page: Page) =>
  page.evaluate(
    () =>
      new Promise<number>((done) =>
        requestAnimationFrame(() => requestAnimationFrame(() => done(window.scrollY))),
      ),
  )

/** Where the page sits on screen: moves if anything scrolls behind the dialog. */
const offsetOf = async (page: Page) => (await page.locator('main').boundingBox())?.y

test('the page cannot scroll behind the Continue dialog', async ({ page, isMobile }) => {
  test.skip(isMobile, 'mouse.wheel is not available on the mobile project')
  await startUnlimited(page)
  await input(page).fill('not an answer at all')
  await page.getByRole('button', { name: 'Lock in' }).click()
  const next = page.getByRole('button', { name: 'Continue' })
  await expect(next).toBeVisible()

  await scrollY(page)
  const before = await offsetOf(page)
  await page.mouse.move(10, 10)
  await page.mouse.wheel(0, 800)
  await scrollY(page)
  expect(await offsetOf(page)).toBe(before)
  await page.mouse.wheel(0, -800)
  await scrollY(page)
  expect(await offsetOf(page)).toBe(before)

  // Closing it hands scrolling back.
  await next.click()
  await expect(input(page)).toBeVisible()
  await expect(page.locator('body')).not.toHaveCSS('position', 'fixed')
})
