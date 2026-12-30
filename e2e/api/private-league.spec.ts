import { randomUUID } from 'node:crypto'
import AxeBuilder from '@axe-core/playwright'
import type { Page } from '@playwright/test'
import { expect, test } from '../fixtures'

/** Private leagues in the browser (ADR-0040): an organiser, and a friend who opens the invite as a guest. */
test.use({ timezoneId: 'Europe/London', locale: 'en-GB' })

/** Google's account page: agrees at once as a new person. */
async function playGoogle(page: Page) {
  await page.route('https://accounts.google.com/**', async (route) => {
    const asked = new URL(route.request().url()).searchParams
    const back = new URL(asked.get('redirect_uri') ?? '')
    back.searchParams.set('state', asked.get('state') ?? '')
    const code = JSON.stringify({ sub: `player-${randomUUID()}`, nonce: asked.get('nonce') })
    back.searchParams.set('code', Buffer.from(code).toString('base64url'))
    await route.fulfill({ status: 302, headers: { location: back.toString() } })
  })
}

const axe = async (page: Page) => {
  const { violations } = await new AxeBuilder({ page }).analyze()
  expect(violations.map((v) => v.id)).toEqual([])
}

/** Nothing sticks out sideways, also on the narrowest phones. */
async function fits(page: Page) {
  const size = page.viewportSize()
  await page.setViewportSize({ width: 320, height: 640 })
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320)
  if (size) await page.setViewportSize(size)
}

test('a friend joins with the invite, and the organiser can take them out', async ({
  page,
  browser,
}) => {
  await playGoogle(page)
  await page.goto('/league')
  await page.getByRole('link', { name: 'Private leagues' }).click()
  await axe(page)
  await page.getByRole('button', { name: 'Continue with Google' }).click()
  await expect(page).toHaveURL('/league?signin=linked')
  await page.getByRole('link', { name: 'Private leagues' }).click()
  await axe(page)
  await expect(page.getByRole('textbox', { name: 'Code' })).toBeVisible()
  await fits(page)
  await page.getByRole('button', { name: 'Start a private league' }).click()
  await expect(page.getByText(/1 player ·/)).toBeVisible()
  await axe(page)
  const code = await page.getByText(/^[2-9B-Z]{4}-[2-9B-Z]{4}$/).innerText()
  const name = await page.getByRole('heading', { level: 1 }).innerText()

  const theirs = await browser.newContext({ baseURL: new URL(page.url()).origin })
  const friend = await theirs.newPage()
  await playGoogle(friend)
  // A code must not be in any address the server gets (ADR-0040).
  const apiCalls: string[] = []
  friend.on('request', (r) => {
    if (r.url().includes('/api/')) apiCalls.push(r.url())
  })
  await friend.goto(`/league/invite#${code}`)
  await expect(friend.getByRole('heading', { name: /invited to a private league/ })).toBeVisible()
  await axe(friend)
  await friend.getByRole('button', { name: 'Continue with Google' }).click()
  // Back from Google on the league page, which goes on to the invite.
  await expect(friend.getByRole('heading', { name: `Join ${name}?` })).toBeVisible()
  await axe(friend)
  await fits(friend)
  // One name for these friends, another for strangers in the main league (ADR-0042).
  const letters = randomUUID()
    .replace(/[^a-f]/g, '')
    .slice(0, 8)
  const mine = friend.getByRole('group', { name: 'Your name in this league' })
  await mine.getByRole('button', { name: 'Choose a name' }).click()
  await mine.getByRole('textbox', { name: 'New name' }).fill(`Pal${letters}`)
  await mine.getByRole('button', { name: 'Save name' }).click()
  await expect(mine.getByRole('status')).toHaveText(`Pal${letters}`)
  const inMain = friend.getByRole('group', { name: 'Your name in the main league' })
  await expect(inMain.getByRole('status')).toHaveText(/^([A-Z][a-z]+){2}\d+$/)
  await axe(friend)
  await friend.getByRole('button', { name: 'Join' }).click()
  await expect(friend.getByRole('table').getByRole('row')).toHaveCount(3)
  await expect(friend.getByRole('table')).toContainText(`Pal${letters} (you)`)
  await expect(friend.getByRole('button', { name: 'Share invite' })).toHaveCount(0)
  await axe(friend)
  expect(apiCalls.length).toBeGreaterThan(0)
  expect(apiCalls.filter((u) => u.replaceAll('-', '').includes(code.replace('-', '')))).toEqual([])

  await page.reload()
  await expect(page.getByRole('heading', { name: 'Manage players' })).toBeVisible()
  await fits(page)
  await page.getByRole('button', { name: /^Remove / }).click()
  await axe(page)
  await page.getByRole('dialog').getByRole('button', { name: 'Remove' }).click()
  await expect(page.getByRole('table').getByRole('row')).toHaveCount(2)
  await expect(page.getByText(code)).toHaveCount(0)
  await friend.reload()
  await expect(friend.getByText("You're not in this league.")).toBeVisible()
  // Accepting the invite joined the main league too, and losing the private one doesn't change that.
  await friend.goto('/league')
  await expect(friend.getByText("Play a Daily to enter this season's league.")).toBeVisible()
  await theirs.close()

  await page.getByRole('button', { name: 'Delete league' }).click()
  await page.getByRole('dialog').getByRole('button', { name: 'Delete' }).click()
  await expect(page).toHaveURL('/league/private')
  await expect(page.getByText(name)).toHaveCount(0)
})
