import AxeBuilder from '@axe-core/playwright'
import type { Page } from '@playwright/test'
import { expect, expectNoHorizontalOverflow, startUnlimited, test } from './fixtures'

// ADR-0013 §1. The other specs block service workers (playwright.config.ts).
test.use({ serviceWorkers: 'allow' })

/** Opens Home and waits until the worker is installed and answering for the page. */
async function openWithWorker(page: Page) {
  await page.goto('/')
  await page.evaluate(() => navigator.serviceWorker.ready.then(() => undefined))
  await page.reload()
  await expect
    .poll(() => page.evaluate(() => navigator.serviceWorker.controller !== null))
    .toBe(true)
}

const offlineNotice = (page: Page) => page.getByRole('status').filter({ hasText: "You're offline" })

/** Requests that fail without a connection are logged by the browser; nothing else may be. */
function expectOnlyNetworkErrors(errors: string[]) {
  expect(
    errors.filter((e) => !/Failed to load resource|ERR_INTERNET_DISCONNECTED/.test(e)),
  ).toEqual([])
  errors.splice(0)
}

test.describe('Without a connection', () => {
  test('the app still opens, says it is offline, and recovers', async ({
    page,
    context,
    errors,
  }) => {
    await openWithWorker(page)
    await context.setOffline(true)

    for (const [path, heading] of [
      ['/', 'Six questions. One clock.'],
      ['/how-to-play', 'How to play'],
      // This build keeps its questions in the bundle, and they are not stored, so Stats can't load.
      ['/stats', 'This page needs a connection'],
    ] as const) {
      await page.goto(path)
      await expect(page.getByRole('heading', { level: 1, name: heading })).toBeVisible()
      await expect(offlineNotice(page)).toBeVisible()
      await expectNoHorizontalOverflow(page)
    }
    expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([])

    await context.setOffline(false)
    await expect(offlineNotice(page)).toHaveCount(0)
    // Nobody pressed "Try again".
    await expect(page.getByRole('heading', { level: 1, name: 'Stats' })).toBeVisible()
    expectOnlyNetworkErrors(errors)
  })
})

test('only the app itself is stored on the device: no questions, no answers, nothing from the API', async ({
  page,
}) => {
  await openWithWorker(page)
  await startUnlimited(page)
  const stored = await page.evaluate(async () => {
    const urls: string[] = []
    for (const name of await caches.keys())
      for (const request of await (await caches.open(name)).keys())
        urls.push(new URL(request.url).pathname)
    return urls
  })
  expect(stored).toContain('/index.html')
  expect(stored.filter((p) => !/^\/(index\.html|favicon\.svg|assets\/[^/]+)$/.test(p))).toEqual([])
  expect(stored.filter((p) => /seedQuestions|dailySchedule/.test(p))).toEqual([])
})

test.describe('A new version', () => {
  /**
   * A second worker for the same pages, which the browser treats as a new version (Playwright can't change the reply
   * to its own check of `sw.js`). With `newPage`, index.html changes too, so the open page is out of date.
   */
  async function publish(page: Page, newPage: boolean) {
    if (newPage)
      await page.route(/\/index\.html\?fresh$/, (route) =>
        route.fulfill({
          contentType: 'text/html',
          body: '<script type="module" src="/assets/index-next.js"></script>',
        }),
      )
    await page.evaluate(async () => {
      await navigator.serviceWorker.register('/sw.js?next')
    })
  }
  const controller = (page: Page) =>
    page.evaluate(() => navigator.serviceWorker.controller?.scriptURL ?? '')
  const notice = (page: Page) => page.getByText('A new version is ready.')

  test('is offered on Home, never during a round, and Update reloads into it', async ({ page }) => {
    await openWithWorker(page)
    await publish(page, true)
    await expect(notice(page)).toBeVisible()
    expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([])

    // Moving inside the app, without a page load, all the way into a round.
    await page.getByRole('main').getByRole('link', { name: 'Play more' }).click()
    await page.getByRole('link', { name: 'Play Unlimited' }).click()
    await page.getByRole('button', { name: 'Start round' }).click()
    await expect(page).toHaveURL(/\/intro/)
    await expect(notice(page)).toHaveCount(0)
    await page.getByRole('button', { name: 'Start round' }).click()
    await expect(page.getByRole('textbox', { name: 'Your answer' })).toBeVisible()
    await expect(notice(page)).toHaveCount(0)
    expect(await controller(page)).toMatch(/\/sw\.js$/)

    await page.getByRole('link', { name: 'Close' }).click()
    await expect(notice(page)).toBeVisible()
    const reloaded = page.waitForEvent('load')
    await page.getByRole('button', { name: 'Update' }).click()
    await reloaded
    expect(await controller(page)).toMatch(/\/sw\.js\?next$/)
  })

  test('is not offered when the page on screen already is that version', async ({ page }) => {
    await openWithWorker(page)
    await publish(page, false)
    await expect.poll(() => controller(page)).toMatch(/\/sw\.js\?next$/)
    await expect(notice(page)).toHaveCount(0)
  })
})

test.describe('On a phone with a notch', () => {
  test('nothing sits under the notch or the home bar', async ({ page, isMobile }) => {
    test.skip(!isMobile, 'phones only')
    const cdp = await page.context().newCDPSession(page)
    await cdp.send('Emulation.setSafeAreaInsetsOverride', {
      insets: { top: 59, bottom: 34, left: 0, right: 0 },
    })
    await page.goto('/')
    const logo = page.getByRole('banner').getByRole('link', { name: 'Tengle' })
    expect((await logo.boundingBox())?.y).toBeGreaterThanOrEqual(59)
    const height = page.viewportSize()?.height ?? 0
    const home = await page
      .getByRole('navigation', { name: 'Main' })
      .getByRole('link', { name: 'Home' })
      .boundingBox()
    expect((home?.y ?? 0) + (home?.height ?? 0)).toBeLessThanOrEqual(height - 34)

    await page.goto('/play/unl-mixed/intro')
    const back = page.getByRole('link', { name: 'Back' })
    expect((await back.boundingBox())?.y).toBeGreaterThanOrEqual(59)

    // On its side, the notch is at the left edge.
    await page.setViewportSize({ width: height, height: 412 })
    await cdp.send('Emulation.setSafeAreaInsetsOverride', {
      insets: { top: 0, bottom: 21, left: 59, right: 59 },
    })
    await page.goto('/')
    expect((await logo.boundingBox())?.x).toBeGreaterThanOrEqual(59)
    await expectNoHorizontalOverflow(page)
  })
})

test.describe('Daily reminders', () => {
  // ADR-0028: the worker is generated, so nothing but this keeps the push handlers in it.
  test('the built worker imports the push handlers', async ({ request }) => {
    expect(await (await request.get('/sw.js')).text()).toContain('importScripts("push-sw.js")')
    const push = await (await request.get('/push-sw.js')).text()
    expect(push).toContain("addEventListener('push'")
    expect(push).toContain("addEventListener('notificationclick'")
  })
})

test.describe('"Get the app" on Home', () => {
  test.use({
    userAgent:
      'Mozilla/5.0 (iPhone; CPU iPhone OS 18_7 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.0 Mobile/15E148 Safari/604.1',
  })
  test('shows an iPhone player the steps on a first visit', async ({ page }) => {
    await page.goto('/')
    await page.getByRole('button', { name: 'Get the app' }).click()
    const dialog = page.getByRole('dialog', { name: 'Add Tengle to your Home Screen' })
    await expect(dialog.getByRole('listitem')).toHaveCount(3)
    await expectNoHorizontalOverflow(page)
    expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([])
    await dialog.getByRole('button', { name: 'Close' }).click()
    await expect(dialog).toHaveCount(0)
  })
})
