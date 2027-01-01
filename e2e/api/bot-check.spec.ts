import { randomUUID } from 'node:crypto'
import { readFileSync } from 'node:fs'
import type { Page } from '@playwright/test'
import { expect, input, test } from '../fixtures'

/**
 * The browser's half of the bot check (ADR-0024 §2), under the production Content-Security-Policy. Cloudflare's script
 * is faked, and so is the server's refusal: the server's half is in `apps/api/test/botProtection.test.ts`.
 */
test.use({ timezoneId: 'Europe/London', locale: 'en-GB' })

const API = 'http://127.0.0.1:4318'
const NOW = Date.parse('2026-12-22T10:00:00Z')

const vercel = JSON.parse(readFileSync('apps/web/vercel.json', 'utf8')) as {
  headers: { headers: { key: string; value: string }[] }[]
}
const CSP =
  vercel.headers.flatMap((h) => h.headers).find((h) => h.key === 'Content-Security-Policy')
    ?.value ?? ''

/** Answers at once, or first shows a box to tick, as Cloudflare does when it isn't sure. */
const script = (box: boolean) => `window.turnstile = {
  render(el, o) {
    if (o.sitekey !== 'e2e-site-key') return undefined
    if (!${box}) setTimeout(() => o.callback('e2e-token'))
    else {
      o['before-interactive-callback']()
      const b = document.createElement('button')
      b.type = 'button'
      b.textContent = 'Verify you are human'
      b.onclick = () => o.callback('e2e-token')
      el.append(b)
    }
    return 'w1'
  },
  remove() {},
}`

/** Refuses `path` until it carries the token. Returns the tokens it was sent. */
async function guard(page: Page, path: string) {
  const tokens: (string | undefined)[] = []
  await page.route(`**/api/v1${path}`, async (route) => {
    const token = route.request().headers()['x-bot-check']
    tokens.push(token)
    if (token === 'e2e-token') return route.continue()
    await route.fulfill({
      status: 403,
      contentType: 'application/problem+json',
      body: JSON.stringify({
        type: 'bot_check_required',
        title: 'Bot check required',
        status: 403,
        siteKey: 'e2e-site-key',
      }),
    })
  })
  return tokens
}

test.beforeEach(async ({ page, request }) => {
  const data = { action: 'set', now: new Date(NOW).toISOString() }
  expect((await request.post(`${API}/__test/clock`, { data })).ok()).toBe(true)
  await page.clock.setFixedTime(NOW)
  await page.route('**/*', async (route) => {
    if (route.request().resourceType() !== 'document') return route.fallback()
    const response = await route.fetch()
    await route.fulfill({
      response,
      headers: { ...response.headers(), 'content-security-policy': CSP },
    })
  })
})
test.afterAll(async ({ request }) => {
  await request.post(`${API}/__test/clock`, { data: { action: 'reset' } })
})

const fake = (page: Page, box: boolean) =>
  page.route('https://challenges.cloudflare.com/**', (route) =>
    route.fulfill({ contentType: 'text/javascript', body: script(box) }),
  )
/** The browser reports each refused request itself; nothing else may go wrong. */
const onlyRefusals = (errors: string[], n: number) =>
  expect
    .poll(() => errors.splice(0))
    .toEqual(Array.from({ length: n }, () => expect.stringContaining('status of 403')))

test('a first round starts after the check, with nothing to do', async ({ page, errors }) => {
  await fake(page, false)
  const tokens = await guard(page, '/rounds')
  await page.goto('/play/daily-easy/intro')
  await page.getByRole('button', { name: 'Start round' }).click()
  await expect(input(page)).toBeVisible()
  expect(tokens).toEqual([undefined, 'e2e-token'])
  await onlyRefusals(errors, 1)
})

/** The server's features as they are with the check on, which carry its public key. */
const withKey = (page: Page) =>
  page.route('**/api/v1/features', async (route) => {
    const response = await route.fetch()
    await route.fulfill({
      response,
      json: { ...(await response.json()), botCheckKey: 'e2e-site-key' },
    })
  })

test('the check is done while the rules are read, so the round starts at the first try', async ({
  page,
}) => {
  await fake(page, false)
  await withKey(page)
  const tokens = await guard(page, '/rounds')
  const loaded = page.waitForResponse('https://challenges.cloudflare.com/**')
  await page.goto('/play/daily-easy/intro')
  await loaded
  await page.getByRole('button', { name: 'Start round' }).click()
  await expect(input(page)).toBeVisible()
  expect(tokens).toEqual(['e2e-token'])
})

test('a box to tick leaves with the player who does not start', async ({ page }) => {
  await fake(page, true)
  await withKey(page)
  await page.goto('/play/daily-easy/intro')
  const box = page.getByRole('button', { name: 'Verify you are human' })
  await expect(box).toBeVisible()
  await page.getByRole('link', { name: 'How to play' }).click()
  await expect(page.getByRole('heading', { name: 'How to play', level: 1 })).toBeVisible()
  await expect(box).toHaveCount(0)
})

test('Back while the box is up starts nothing, now or later', async ({ page }) => {
  await fake(page, true)
  await withKey(page)
  const tokens = await guard(page, '/rounds')
  await page.goto('/daily')
  await page.locator('a[href="/play/daily-easy/intro"]').first().click()
  await page.getByRole('button', { name: 'Start round' }).click()
  await expect(page.getByText('Tick the box below to start.')).toBeVisible()
  await page.goBack()
  await expect(page).toHaveURL(/\/daily$/)
  await expect(page.getByRole('button', { name: 'Verify you are human' })).toHaveCount(0)
  expect(tokens).toEqual([])
})

test('a slow start says what it is doing, over a box to tick', async ({ page }) => {
  await page.clock.install({ time: NOW })
  await page.emulateMedia({ reducedMotion: 'no-preference' })
  await fake(page, true)
  await withKey(page)
  await guard(page, '/rounds')
  await page.goto('/play/daily-easy/intro')
  await page.getByRole('button', { name: 'Start round' }).click()
  await page.getByRole('button', { name: 'Start now' }).click()
  await page.clock.runFor(500)
  await expect(page.getByText('Getting your questions…')).toBeVisible()
  await page.clock.runFor(4_000)
  await expect(page.getByText('Tick the box below to start.')).toBeVisible()
  await page.getByRole('button', { name: 'Verify you are human' }).click()
  await expect(input(page)).toBeVisible()
})

test('a box to tick can be reached inside the sign-in window', async ({ page, errors }) => {
  await fake(page, true)
  await guard(page, '/auth/email/start')
  await page.goto('/')
  await page.getByRole('banner').getByRole('button', { name: 'Sign in' }).click()
  const dialog = page.getByRole('dialog')
  await dialog.getByRole('button', { name: 'Continue with email' }).click()
  await dialog.getByRole('textbox', { name: 'Your email' }).fill(`${randomUUID()}@example.com`)
  await dialog.getByRole('button', { name: 'Send me a code' }).click()
  await page.getByRole('button', { name: 'Verify you are human' }).click()
  await expect(dialog.getByRole('textbox', { name: 'Code' })).toBeFocused()
  await expect(page.getByRole('button', { name: 'Verify you are human' })).toHaveCount(0)
  await onlyRefusals(errors, 1)
})

test('a blocked check says what to do, and trying again works', async ({ page, errors }) => {
  await page.route('https://challenges.cloudflare.com/**', (route) => route.abort())
  await guard(page, '/rounds')
  await page.goto('/play/daily-easy/intro')
  const start = page.getByRole('button', { name: 'Start round' })
  await start.click()
  await expect(page.getByRole('alert')).toContainText("We couldn't check that you're not a bot.")
  errors.splice(0)
  await fake(page, false)
  await start.click()
  await expect(input(page)).toBeVisible()
  await onlyRefusals(errors, 1)
})
