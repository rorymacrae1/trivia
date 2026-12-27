import type { Page } from '@playwright/test'
import { expect, expectNoHorizontalOverflow, input, startUnlimited, test } from './fixtures'

const SMALL_PHONE = { width: 320, height: 568 }

const timer = (page: Page) => page.getByRole('timer')
/** The ring around the time; `data-compact` says which form it is in. */
const ring = (page: Page) => page.locator('[data-compact]')
const scrollTo = (page: Page, y: number) => page.evaluate((top) => window.scrollTo(0, top), y)
const scrollY = (page: Page) => page.evaluate(() => window.scrollY)

/** Stands in for an on-screen keyboard: the browser slides the visible part down without scrolling the page. */
async function slideVisiblePart(page: Page, offsetTop: number, scale = 1) {
  await page.evaluate(
    ([top, zoom]) => {
      const viewport = window.visualViewport
      if (!viewport) throw new Error('no visualViewport')
      Object.defineProperty(viewport, 'offsetTop', { configurable: true, value: top })
      Object.defineProperty(viewport, 'scale', { configurable: true, value: zoom })
      viewport.dispatchEvent(new Event('scroll'))
    },
    [offsetTop, scale] as const,
  )
}

test.describe('small timer while scrolled', () => {
  test.use({ viewport: SMALL_PHONE })

  test('shrinks on the way down and is back in its place at the top', async ({ page }) => {
    await startUnlimited(page)
    await scrollTo(page, 0)
    await expect(ring(page)).toHaveAttribute('data-compact', 'false')
    const home = await ring(page).boundingBox()

    await scrollTo(page, 200)
    await expect(ring(page)).toHaveAttribute('data-compact', 'true')
    await expect(timer(page)).toBeInViewport({ ratio: 1 })
    await expect(timer(page)).toHaveCount(1)
    await expect(input(page)).toBeFocused()
    await expectNoHorizontalOverflow(page)

    await scrollTo(page, 0)
    await expect(ring(page)).toHaveAttribute('data-compact', 'false')
    expect(await ring(page).boundingBox()).toEqual(home)
  })

  test('a thumb resting on the line does not make it flicker', async ({ page }) => {
    await startUnlimited(page)
    await scrollTo(page, 0)
    const top = (await ring(page).boundingBox())?.y ?? 0
    // Carried 20px past its place: between the two thresholds, so it keeps the form it had.
    const line = top - 8 + 20
    await scrollTo(page, line)
    await expect(ring(page)).toHaveAttribute('data-compact', 'false')
    await scrollTo(page, line + 40)
    await expect(ring(page)).toHaveAttribute('data-compact', 'true')
    await scrollTo(page, line)
    await expect.poll(() => scrollY(page)).toBe(line)
    await expect(ring(page)).toHaveAttribute('data-compact', 'true')
  })

  test('stays in view above the keyboard, and ignores pinch-zoom', async ({ page }) => {
    await startUnlimited(page)
    await scrollTo(page, 0)
    await slideVisiblePart(page, 180)
    await expect(ring(page)).toHaveAttribute('data-compact', 'true')
    // 8px below the top of the part the player can see.
    await expect.poll(async () => (await ring(page).boundingBox())?.y).toBe(188)
    await slideVisiblePart(page, 0)
    await expect(ring(page)).toHaveAttribute('data-compact', 'false')
    await slideVisiblePart(page, 180, 2)
    await expect(ring(page)).toHaveAttribute('data-compact', 'false')
  })

  test('a tap on it never presses Lock in underneath', async ({ page }) => {
    // Short enough that Lock in can scroll up under the timer.
    await page.setViewportSize({ width: 320, height: 180 })
    await startUnlimited(page)
    await input(page).fill('zzzz nothing')
    const lockIn = page.getByRole('button', { name: 'Lock in' })
    const y = await lockIn.evaluate((el) => el.getBoundingClientRect().top + window.scrollY)
    await scrollTo(page, y - 8)
    await expect(ring(page)).toHaveAttribute('data-compact', 'true')
    // The time slides up into the pill. Measured before it gets there, the tap lands below the pill, on Lock in.
    await expect
      .poll(() => ring(page).evaluate((el) => el.getAnimations({ subtree: true }).length))
      .toBe(0)
    const time = await timer(page).boundingBox()
    const button = await lockIn.boundingBox()
    if (!time || !button) throw new Error('not on screen')
    const at = { x: time.x + time.width / 2, y: time.y + time.height / 2 }
    expect(at.y, 'the button is under the timer').toBeGreaterThan(button.y)
    expect(at.y, 'the button is under the timer').toBeLessThan(button.y + button.height)
    await page.mouse.click(at.x, at.y)
    await expect(lockIn).toBeVisible()
    await expect(input(page)).toHaveValue('zzzz nothing')
    await expect(input(page)).toBeFocused()
  })

  test('steps aside while the clock is stopped, so Skip reveal can be tapped', async ({ page }) => {
    // The full reveal plays only for a player who hasn't asked for less motion and isn't a test browser.
    // Changed once the round is on, so the scoring example for new players doesn't come first.
    await startUnlimited(page)
    await page.emulateMedia({ reducedMotion: 'no-preference' })
    await page.evaluate(() => Object.defineProperty(navigator, 'webdriver', { get: () => false }))
    await input(page).fill('zzzz nothing')
    await input(page).press('Enter')
    const skip = page.getByRole('button', { name: 'Skip reveal' })
    await expect(skip).toBeVisible()
    await skip.evaluate((el) => el.scrollIntoView({ block: 'start', behavior: 'instant' }))
    await expect(ring(page)).toHaveAttribute('data-compact', 'true')
    await expect(ring(page)).toBeHidden()
    await skip.click()
    await page.getByRole('button', { name: 'Continue' }).click()
    await expect(ring(page)).toBeVisible()
  })

  test('stays in view behind the End round question, where the clock keeps running', async ({
    page,
  }) => {
    await startUnlimited(page)
    await scrollTo(page, 200)
    await expect(ring(page)).toHaveAttribute('data-compact', 'true')
    const before = await ring(page).boundingBox()
    await page.getByRole('button', { name: 'End round' }).click()
    await expect(page.getByRole('dialog')).toBeVisible()
    await expect.poll(() => ring(page).boundingBox()).toEqual(before)
    await page.getByRole('button', { name: 'Keep playing' }).click()
    await expect(page.getByRole('dialog')).toBeHidden()
    await expect.poll(() => ring(page).boundingBox()).toEqual(before)
    await expect(ring(page)).toHaveAttribute('data-compact', 'true')
  })
})

test('desktop keeps the full timer in its side panel', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 600 })
  await startUnlimited(page)
  await scrollTo(page, 150)
  await expect.poll(() => scrollY(page)).toBe(150)
  await expect(ring(page)).toHaveAttribute('data-compact', 'false')
  await expect(timer(page)).toBeInViewport({ ratio: 1 })
})
