import { randomUUID } from 'node:crypto'
import { expect, playRound, startDaily, test } from '../fixtures'

/** The service worker against the real API (ADR-0013 §1). The other specs block it (playwright.api.config.ts). */
test.use({ timezoneId: 'Europe/London', locale: 'en-GB', serviceWorkers: 'allow' })

const API = 'http://127.0.0.1:4318'
const NOW = Date.parse('2026-12-23T10:00:00Z')

test.afterAll(async ({ request }) => {
  await request.post(`${API}/__test/clock`, { data: { action: 'reset' } })
})

test('the worker stores nothing from the API, stays out of sign-in, and the app recovers from being offline', async ({
  page,
  context,
  request,
  errors,
}) => {
  const data = { action: 'set', now: new Date(NOW).toISOString() }
  expect((await request.post(`${API}/__test/clock`, { data })).ok()).toBe(true)
  await page.clock.setFixedTime(NOW)
  await page.goto('/')
  await page.evaluate(() => navigator.serviceWorker.ready.then(() => undefined))
  await page.reload()
  await expect
    .poll(() => page.evaluate(() => navigator.serviceWorker.controller !== null))
    .toBe(true)

  await startDaily(page, 'Easy')
  await playRound(page, [10, 9, 8, 7, 10, 9])
  const stored = await page.evaluate(async () => {
    const urls: string[] = []
    for (const name of await caches.keys())
      for (const r of await (await caches.open(name)).keys()) urls.push(new URL(r.url).pathname)
    return urls
  })
  expect(stored).toContain('/index.html')
  expect(stored.filter((p) => p.startsWith('/api'))).toEqual([])

  // Apple comes back through a page address under /api, which the worker must leave to the server.
  await page.route('https://appleid.apple.com/**', async (route) => {
    const asked = new URL(route.request().url()).searchParams
    const back = new URL(asked.get('redirect_uri') ?? '')
    back.searchParams.set('state', asked.get('state') ?? '')
    const code = JSON.stringify({ sub: `apple-${randomUUID()}`, nonce: asked.get('nonce') })
    back.searchParams.set('code', Buffer.from(code).toString('base64url'))
    await route.fulfill({ status: 302, headers: { location: back.toString() } })
  })
  await page.goto('/stats')
  await page.getByRole('banner').getByRole('button', { name: 'Sign in' }).click()
  await page.getByRole('dialog').getByRole('button', { name: 'Continue with Apple' }).click()
  await expect(page.getByText(/^You're signed in\./)).toBeVisible()

  await context.setOffline(true)
  await page.goto('/stats')
  await expect(
    page.getByRole('heading', { level: 1, name: 'This page needs a connection' }),
  ).toBeVisible({
    timeout: 15_000,
  })
  await context.setOffline(false)
  // Nobody pressed "Try again".
  await expect(page.getByRole('heading', { level: 1, name: 'Stats' })).toBeVisible()
  await expect(page.getByRole('banner').getByRole('link', { name: /^Settings for / })).toBeVisible()

  expect(errors.filter((e) => !/Failed to load resource/.test(e))).toEqual([])
  errors.splice(0)
})
