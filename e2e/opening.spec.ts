import { readFileSync } from 'node:fs'
import type { Page } from '@playwright/test'
import { expect, expectNoHorizontalOverflow, test } from './fixtures'

// The opening animation, which test browsers and reduced motion otherwise switch off (src/app/opening.ts).
test.use({ reducedMotion: 'no-preference' })

const vercel = JSON.parse(readFileSync('apps/web/vercel.json', 'utf8')) as {
  headers: { headers: { key: string; value: string }[] }[]
}
const CSP = vercel.headers
  .flatMap((h) => h.headers)
  .find((h) => h.key === 'Content-Security-Policy')?.value

const opening = (page: Page) => page.locator('[data-opening]')
const home = (page: Page) => page.getByRole('heading', { level: 1, name: 'Six questions.' })

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() =>
    Object.defineProperty(navigator, 'webdriver', { get: () => false }),
  )
})

test('each opening plays a different animation over Home, then leaves; a reload plays none', async ({
  page,
}) => {
  // Under the production policy, which would silently drop a style it doesn't allow; the fixture fails on errors.
  await page.route('**/*', async (route) => {
    if (route.request().resourceType() !== 'document') return route.continue()
    const response = await route.fetch()
    await route.fulfill({
      response,
      headers: { ...response.headers(), 'content-security-policy': CSP ?? '' },
    })
  })
  for (const scene of ['tangle', 'climb', 'cards', 'stacks', 'clock']) {
    await page.goto('/')
    await expect(opening(page)).toHaveAttribute('data-opening', scene)
    // The screen is there underneath from the start, for screen readers.
    await expect(home(page)).toBeAttached()
    await expectNoHorizontalOverflow(page)
    await expect(opening(page)).toHaveCount(0)
    await expect(home(page)).toBeInViewport()
    // The next time round is a new opening of the app.
    await page.evaluate(() => sessionStorage.clear())
  }
  await page.goto('/')
  await expect(opening(page)).toHaveCount(1)
  await page.reload()
  await expect(home(page)).toBeVisible()
  await expect(opening(page)).toHaveCount(0)
})

test('waits for a screen that is slow to load, and a tap goes straight to it', async ({ page }) => {
  await page.clock.install()
  let release = () => {}
  const held = new Promise<void>((resolve) => (release = resolve))
  await page.route('**/assets/Stats-*.js', async (route) => {
    await held
    await route.continue()
  })
  await page.goto('/stats', { waitUntil: 'commit' })
  await expect(opening(page)).toHaveCount(1)
  await page.clock.runFor(6000)
  await expect(opening(page)).toHaveCount(1)
  release()
  await expect(page.getByRole('heading', { name: 'Stats' })).toBeAttached()
  await page.clock.runFor(1000)
  await expect(opening(page)).toHaveCount(0)

  await page.evaluate(() => sessionStorage.clear())
  await page.goto('/')
  await expect(opening(page)).toHaveCount(1)
  await page.mouse.click(100, 300)
  await page.clock.runFor(400)
  await expect(opening(page)).toHaveCount(0)
  await expect(page).toHaveURL(/\/$/)
})
