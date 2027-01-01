import type { Locator, Page } from '@playwright/test'
import {
  DAY1,
  answerStep,
  expect,
  expectNoHorizontalOverflow,
  input,
  openAt,
  startDaily,
  startUnlimited,
  test,
} from './fixtures'

/** A small phone with its keyboard open, so the page still scrolls. */
const SMALL_PHONE = { width: 320, height: 330 }

const timer = (page: Page) => page.getByRole('timer')
/** The timer's box; `data-docked` says if scrolling has carried it away from its place. */
const ring = (page: Page) => page.locator('[data-docked]')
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

test.describe('timer on a phone', () => {
  test.use({ viewport: SMALL_PHONE })

  test('stays in view on the way down and is back in its place at the top', async ({ page }) => {
    await startUnlimited(page)
    await scrollTo(page, 0)
    await expect(ring(page)).toHaveAttribute('data-docked', 'false')
    const home = await ring(page).boundingBox()

    await scrollTo(page, 200)
    await expect(ring(page)).toHaveAttribute('data-docked', 'true')
    await expect(timer(page)).toBeInViewport({ ratio: 1 })
    await expect(timer(page)).toHaveCount(1)
    await expect(input(page)).toBeFocused()
    await expectNoHorizontalOverflow(page)

    await scrollTo(page, 0)
    await expect(ring(page)).toHaveAttribute('data-docked', 'false')
    expect(await ring(page).boundingBox()).toEqual(home)
  })

  test('a thumb resting on the line does not make it flicker', async ({ page }) => {
    await startUnlimited(page)
    await scrollTo(page, 0)
    // The round opens scrolled down. Until the timer is back in its place, the line below would keep it carried.
    await expect(ring(page)).toHaveAttribute('data-docked', 'false')
    const top = (await ring(page).boundingBox())?.y ?? 0
    // Carried 20px past its place: between the two thresholds, so it counts as wherever it was.
    const line = top - 8 + 20
    await scrollTo(page, line)
    await expect(ring(page)).toHaveAttribute('data-docked', 'false')
    await scrollTo(page, line + 40)
    await expect(ring(page)).toHaveAttribute('data-docked', 'true')
    await scrollTo(page, line)
    await expect.poll(() => scrollY(page)).toBe(line)
    await expect(ring(page)).toHaveAttribute('data-docked', 'true')
  })

  test('stays in view above the keyboard, and ignores pinch-zoom', async ({ page }) => {
    await startUnlimited(page)
    await scrollTo(page, 0)
    await slideVisiblePart(page, 180)
    await expect(ring(page)).toHaveAttribute('data-docked', 'true')
    // 8px below the top of the part the player can see.
    await expect.poll(async () => (await ring(page).boundingBox())?.y).toBe(188)
    await slideVisiblePart(page, 0)
    await expect(ring(page)).toHaveAttribute('data-docked', 'false')
    await slideVisiblePart(page, 180, 2)
    await expect(ring(page)).toHaveAttribute('data-docked', 'false')
  })

  test('a tap on it never presses Lock in underneath', async ({ page }) => {
    // Short enough that Lock in can scroll up under the timer.
    await page.setViewportSize({ width: 320, height: 180 })
    await startUnlimited(page)
    await input(page).fill('zzzz nothing')
    const lockIn = page.getByRole('button', { name: 'Lock in' })
    const y = await lockIn.evaluate((el) => el.getBoundingClientRect().top + window.scrollY)
    await scrollTo(page, y - 8)
    await expect(ring(page)).toHaveAttribute('data-docked', 'true')
    // Wait for any movement to end, so the tap lands on the timer.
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
    await expect(ring(page)).toHaveAttribute('data-docked', 'true')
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
    await expect(ring(page)).toHaveAttribute('data-docked', 'true')
    const before = await ring(page).boundingBox()
    await page.getByRole('button', { name: 'End round' }).click()
    await expect(page.getByRole('dialog')).toBeVisible()
    await expect.poll(() => ring(page).boundingBox()).toEqual(before)
    await page.getByRole('button', { name: 'Keep playing' }).click()
    await expect(page.getByRole('dialog')).toBeHidden()
    await expect.poll(() => ring(page).boundingBox()).toEqual(before)
    await expect(ring(page)).toHaveAttribute('data-docked', 'true')
  })
})

test('a phone shows the round in one screen, with the question clear of the timer', async ({
  page,
}) => {
  await page.setViewportSize({ width: 375, height: 690 })
  await openAt(page, DAY1, '/')
  await startDaily(page, 'Easy')
  const box = async (l: Locator) => {
    const b = await l.boundingBox()
    if (!b) throw new Error('not on screen')
    return b
  }
  const time = await box(page.getByRole('button', { name: 'Add 30 seconds' }))
  const reveal = await box(page.getByRole('button', { name: 'Reveal an answer' }))
  expect(reveal.y).toBe(time.y)
  expect(reveal.x).toBeGreaterThan(time.x + time.width)
  await expect(page.getByRole('button', { name: 'End round' })).toBeInViewport({ ratio: 1 })

  // Straight after the question, unless there is something to say.
  const card = await box(page.getByRole('heading', { level: 1 }).locator('..'))
  expect((await box(input(page))).y - (card.y + card.height)).toBeLessThan(24)

  // A message sits between the question and the box, and moves nothing: neither the box under someone typing, nor
  // Lock in, where a second tap would land on a help.
  const lockIn = page.getByRole('button', { name: 'Lock in' })
  const before = [await box(input(page)), await box(lockIn)]
  const boxTop = (await box(input(page))).y
  await lockIn.click()
  const message = page.getByRole('status').filter({ hasText: 'Nothing entered' })
  const shown = await box(message)
  expect(shown.y + shown.height).toBeLessThanOrEqual(boxTop)
  const prompt = await box(page.getByRole('heading', { level: 1 }))
  expect(shown.y).toBeGreaterThanOrEqual(prompt.y + prompt.height)
  expect([await box(input(page)), await box(lockIn)]).toEqual(before)
  await input(page).fill('a')
  await expect(message).toHaveCount(0)
  expect([await box(input(page)), await box(lockIn)]).toEqual(before)
})

for (const width of [320, 360, 375]) {
  test(`the top row fits at ${width}px with a two-digit score`, async ({ page }) => {
    await page.setViewportSize({ width, height: 640 })
    await openAt(page, DAY1, '/')
    await startDaily(page, 'Easy')
    await answerStep(page, 10)
    const score = await page.getByText(/^10 points$/).boundingBox()
    const clock = await ring(page).boundingBox()
    if (!score || !clock) throw new Error('not on screen')
    expect(score.x + score.width).toBeLessThanOrEqual(clock.x)
    await expectNoHorizontalOverflow(page)
  })
}

test('desktop keeps the timer in its side panel', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 600 })
  await startUnlimited(page)
  await scrollTo(page, 150)
  await expect.poll(() => scrollY(page)).toBe(150)
  await expect(ring(page)).toHaveAttribute('data-docked', 'false')
  await expect(timer(page)).toBeInViewport({ ratio: 1 })
})
