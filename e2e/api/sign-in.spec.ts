import { randomUUID } from 'node:crypto'
import AxeBuilder from '@axe-core/playwright'
import type { APIRequestContext, Page } from '@playwright/test'
import { expect, playRound, startDaily, test } from '../fixtures'

/** Facebook, Apple, a code by email, and adding a second way to sign in (ADR-0022). Google is in league.spec.ts. The test plays
 * the provider; the token exchange and the email vendor are faked in `apps/api/scripts/e2e-server.ts`. */
test.use({ timezoneId: 'Europe/London', locale: 'en-GB' })

const API = 'http://127.0.0.1:4318'
const NOW = Date.parse('2026-12-22T10:00:00Z')

async function setClock(page: Page, request: APIRequestContext) {
  const data = { action: 'set', now: new Date(NOW).toISOString() }
  expect((await request.post(`${API}/__test/clock`, { data })).ok()).toBe(true)
  await page.clock.setFixedTime(NOW)
}

/** The provider's account page, agreeing at once as `subject`. */
async function playProvider(page: Page, address: string, subject: string) {
  await page.route(address, async (route) => {
    const asked = new URL(route.request().url()).searchParams
    const back = new URL(asked.get('redirect_uri') ?? '')
    back.searchParams.set('state', asked.get('state') ?? '')
    const code = JSON.stringify({ sub: subject, nonce: asked.get('nonce') })
    back.searchParams.set('code', Buffer.from(code).toString('base64url'))
    // Facebook ends the address with `#_=_`, which the browser carries on to the page after.
    if (asked.get('scope') === 'openid') back.hash = '_=_'
    await route.fulfill({ status: 302, headers: { location: back.toString() } })
  })
}

async function codeFor(request: APIRequestContext, email: string): Promise<string> {
  const res = await request.get(`${API}/__test/email?to=${encodeURIComponent(email)}`)
  return /\b\d{6}\b/.exec((await res.json()).text ?? '')?.[0] ?? ''
}

const axe = async (page: Page) => {
  const { violations } = await new AxeBuilder({ page }).analyze()
  expect(violations.map((v) => v.id)).toEqual([])
}

test.afterAll(async ({ request }) => {
  await request.post(`${API}/__test/clock`, { data: { action: 'reset' } })
})

test('a guest keeps their round with a code by email, adds Apple, and signs in with Apple elsewhere', async ({
  page,
  request,
  browser,
  errors,
}) => {
  await setClock(page, request)
  const email = `${randomUUID()}@example.com`
  const subject = `apple-${randomUUID()}`
  await page.goto('/')
  await startDaily(page, 'Easy')
  await playRound(page, [10, 9, 8, 7, 10, 9])
  await page.goto('/stats')

  await page.getByRole('banner').getByRole('button', { name: 'Sign in' }).click()
  const dialog = page.getByRole('dialog')
  await expect(dialog.getByRole('button', { name: /^Continue with / })).toHaveText([
    'Continue with Google',
    'Continue with Facebook',
    'Continue with Apple',
    'Continue with email',
  ])
  await axe(page)
  await dialog.getByRole('button', { name: 'Continue with email' }).click()
  await dialog.getByRole('textbox', { name: 'Your email' }).fill(email)
  await axe(page)
  await dialog.getByRole('button', { name: 'Send me a code' }).click()
  const field = dialog.getByRole('textbox', { name: 'Code' })
  await expect(field).toBeFocused()
  const code = await codeFor(request, email)
  await field.fill(code === '000000' ? '000001' : '000000')
  await field.press('Enter')
  await expect(dialog.getByRole('alert')).toHaveText(/That code isn't right/)
  // The browser reports the refused code; nothing else may go wrong.
  await expect.poll(() => errors.splice(0)).toEqual([expect.stringContaining('status of 400')])
  await axe(page)
  await field.fill(code)
  await field.press('Enter')
  await expect(page).toHaveURL('/stats?signin=linked')
  await expect(page.getByText(/Your rounds and streak are saved/)).toBeVisible()
  const account = page.getByRole('link', { name: /^Settings for / })
  const name = (await account.getAttribute('aria-label')) ?? ''

  await playProvider(page, 'https://appleid.apple.com/**', subject)
  await account.click()
  await expect(page.getByText(/^You sign in with email\./)).toBeVisible()
  await axe(page)
  await page.getByRole('button', { name: 'Add Apple' }).click()
  await expect(page).toHaveURL('/settings?signin=added')
  await expect(page.getByText(/^Added\. You can use it to sign in/)).toBeVisible()
  await expect(page.getByText(/^You sign in with email and Apple\./)).toBeVisible()

  const other = await browser.newContext()
  try {
    const phone = await other.newPage()
    await phone.clock.setFixedTime(NOW)
    await playProvider(phone, 'https://appleid.apple.com/**', subject)
    await phone.goto('/')
    // A first visit has no player yet, and may still sign in.
    await phone.getByRole('banner').getByRole('button', { name: 'Sign in' }).click()
    await phone.getByRole('button', { name: 'Continue with Apple' }).click()
    await expect(phone).toHaveURL('/?signin=existing')
    await expect(phone.getByRole('link', { name })).toBeVisible()
  } finally {
    await other.close()
  }
})

test('a player signs in with Facebook', async ({ page, request }) => {
  await setClock(page, request)
  await playProvider(page, 'https://www.facebook.com/**', `facebook-${randomUUID()}`)
  await page.goto('/daily')
  await page.getByRole('banner').getByRole('button', { name: 'Sign in' }).click()
  await page.getByRole('button', { name: 'Continue with Facebook' }).click()
  await expect(page).toHaveURL('/daily?signin=linked')
  await page.getByRole('link', { name: /^Settings for / }).click()
  await expect(page.getByText(/^You sign in with Facebook\./)).toBeVisible()
})

test('a player who opens a challenge signed out signs in and comes back to it (ADR-0036)', async ({
  page,
  request,
}) => {
  await setClock(page, request)
  await playProvider(page, 'https://accounts.google.com/**', `google-${randomUUID()}`)
  await page.goto('/beat/2026-12-22/e34')
  await expect(page.getByRole('heading', { level: 1, name: 'Can you beat 34?' })).toBeVisible()
  const offer = page.getByRole('region', { name: 'Already play Tengle?' })
  await expect(offer).toBeVisible()
  await axe(page)
  await offer.getByRole('button', { name: 'Continue with Google' }).click()
  await expect(page).toHaveURL('/beat/2026-12-22/e34?signin=linked')
  await expect(page.getByRole('link', { name: 'Play Easy' })).toBeVisible()
  await expect(offer).toHaveCount(0)
})
