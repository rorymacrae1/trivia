import { randomUUID } from 'node:crypto'
import AxeBuilder from '@axe-core/playwright'
import pg from 'pg'
import type { APIRequestContext, Page } from '@playwright/test'
import { answerStep, expect, playRound, startDaily, test } from '../fixtures'

/** Sign-in and a league week in the browser (ADR-0019). The test plays Google; the token exchange is faked in
 * `apps/api/scripts/e2e-server.ts`. */
test.use({ timezoneId: 'Europe/London', locale: 'en-GB' })

const API = 'http://127.0.0.1:4318'
const DB = process.env.E2E_DATABASE_URL ?? 'postgres://t10:t10@127.0.0.1:5319/t10_e2e'
const TUESDAY = '2026-12-22'
const NOW = Date.parse(`${TUESDAY}T10:00:00Z`)
const MONDAY = Date.parse('2026-12-28T00:05:00Z')
const NEXT_WEEK = Date.parse('2026-12-28T09:00:00Z')

async function setClock(page: Page, request: APIRequestContext, time: number) {
  const data = { action: 'set', now: new Date(time).toISOString() }
  expect((await request.post(`${API}/__test/clock`, { data })).ok()).toBe(true)
  await page.clock.setFixedTime(time)
}
const runJobs = async (request: APIRequestContext) => {
  expect((await request.post(`${API}/__test/jobs`, { data: {} })).ok()).toBe(true)
}

/** Google's account page: agrees at once as `subject`, or says no. */
async function playGoogle(page: Page, subject: string | null) {
  await page.route('https://accounts.google.com/**', async (route) => {
    const asked = new URL(route.request().url()).searchParams
    const back = new URL(asked.get('redirect_uri') ?? '')
    back.searchParams.set('state', asked.get('state') ?? '')
    if (subject === null) back.searchParams.set('error', 'access_denied')
    else {
      const code = JSON.stringify({ sub: subject, nonce: asked.get('nonce') })
      back.searchParams.set('code', Buffer.from(code).toString('base64url'))
    }
    await route.fulfill({ status: 302, headers: { location: back.toString() } })
  })
}

/** 29 registered players with one Daily each, placed by the job the same way as anyone. */
async function addRivals() {
  const db = new pg.Client({ connectionString: DB })
  await db.connect()
  try {
    await db.query('truncate league_player, league_week, league_group cascade')
    // The other project may have settled this same week already.
    await db.query(`delete from job_schedule where name = 'league.settle'`)
    await db.query(`delete from job where kind = 'league.settle'`)
    for (let i = 1; i <= 29; i++) {
      const [player, round] = [randomUUID(), randomUUID()]
      const at = new Date(NOW - 3_600_000 + i * 1000)
      const code = player.replaceAll('-', '').slice(0, 8).toUpperCase()
      await db.query(`insert into player values ($1, 'registered', null, $2, $2)`, [player, at])
      await db.query(
        `insert into player_profile (player_id, username, player_code, updated_at) values ($1, $2, $3, $4)`,
        [player, `Rival${i}_${code.slice(0, 5)}`, code, at],
      )
      await db.query(
        `insert into league_player (player_id, joined_date, created_at, updated_at) values ($1, $2, $3, $3)`,
        [player, TUESDAY, at],
      )
      await db.query(
        `insert into round (id, player_id, mode, daily_date, difficulty, timing, duration_ms, started_at, ends_at,
                            finished_at, last_action_at, status, end_reason, score, leaderboard_eligible)
         values ($1, $2, 'daily', $3, 'easy', 'timed', 120000, $4, $4::timestamptz + interval '120 seconds',
                 $4, $4, 'finished', 'completed', $5, true)`,
        [round, player, TUESDAY, at, i * 2],
      )
      await db.query(
        `insert into daily_progress (player_id, daily_date, easy_round_id, easy_score, first_finished_at, updated_at)
         values ($1, $2, $3, $4, $5, $5)`,
        [player, TUESDAY, round, i * 2, at],
      )
    }
  } finally {
    await db.end()
  }
}

const axe = async (page: Page) => {
  const { violations } = await new AxeBuilder({ page }).analyze()
  expect(violations.map((v) => v.id)).toEqual([])
}

test.afterAll(async ({ request }) => {
  await request.post(`${API}/__test/clock`, { data: { action: 'reset' } })
})

test("the scoring example ends with a day's points going on the league total", async ({ page }) => {
  // Test browsers otherwise don't get it (src/hooks/useScoringExample.ts).
  await page.addInitScript(() =>
    Object.defineProperty(navigator, 'webdriver', { get: () => false }),
  )
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.goto('/daily')
  const example = page.getByRole('dialog', { name: 'How scoring works' })
  for (const text of ['1 point', '10 points', 'So close!', 'not on the list', 'Aim for #10']) {
    await expect(example.getByRole('status')).toContainText(text)
    await example.getByRole('button', { name: 'Next' }).click()
  }
  await expect(example.getByRole('status')).toContainText('+79 points')
  // Even with less motion the heading takes a frame or two to change colour, and axe can catch it half way.
  await expect.poll(() => page.evaluate(() => document.getAnimations().length)).toBe(0)
  await axe(page)
  await example.getByRole('button', { name: 'Got it' }).click()
  await expect(example).toHaveCount(0)
})

test('a guest signs in, keeps their round, joins a league and moves up next week', async ({
  page,
  request,
  errors,
}) => {
  await addRivals()
  await setClock(page, request, NOW)
  await playGoogle(page, `player-${randomUUID()}`)

  await page.goto('/')
  await startDaily(page, 'Easy')
  // At a person's pace: answers given in no time are held for review (ADR-0024 §3).
  for (const [i, rank] of [10, 9, 8, 7, 10, 9].entries()) {
    await expect(page.getByText(`Question ${i + 1} of 6`, { exact: true })).toBeVisible()
    await setClock(page, request, NOW + (i + 1) * 8_000)
    // The clock may only move once the server knows the pause is over, or it counts the wait as part of the pause.
    const resumed =
      i < 5 && page.waitForResponse((r) => r.request().postData()?.includes('"CONTINUE"') === true)
    await answerStep(page, rank)
    await resumed
  }
  await expect(page).toHaveURL(/\/results$/)
  // A full load: the round is a full-screen page without the main menu.
  await page.goto('/')
  await page.getByRole('link', { name: 'League' }).click()
  await axe(page)
  await page.getByRole('button', { name: 'Continue with Google' }).click()
  await expect(page).toHaveURL('/league?signin=linked')
  await expect(page.getByText(/Your rounds and streak are saved/)).toBeVisible()
  await axe(page)
  // Joining is where the name becomes public, so it can be changed there. It starts made up (ADR-0031).
  const form = page.getByRole('main')
  const shown = form.getByRole('status').filter({ hasText: /^([A-Z][a-z]+){2}\d{2,4}$/ })
  const given = await shown.innerText()
  await form.getByRole('button', { name: 'Shuffle name' }).click()
  await expect(shown).not.toHaveText(given)
  await page.getByRole('button', { name: 'Join' }).click()
  await expect(page.getByRole('button', { name: 'Join' })).toBeHidden()

  // The 53 points from earlier today count. Three rivals have more, so this is 4th, in the top 7.
  await runJobs(request)
  await page.goto('/league')
  await expect(page.getByRole('heading', { name: 'Bronze League' })).toBeVisible()
  const you = page.locator('tr[aria-current="true"]')
  // A new name from Settings shows in the header and on the board without a reload.
  const menu = page.getByRole('link', { name: /^Settings for / })
  const before = await menu.getAttribute('aria-label')
  await menu.click()
  await expect(page.getByRole('heading', { level: 1, name: 'Settings' })).toBeVisible()
  await axe(page)
  const inMain = page.getByRole('group', { name: 'Name in the main league' })
  await inMain.getByRole('button', { name: 'Shuffle name' }).click()
  await expect(menu).not.toHaveAttribute('aria-label', String(before))
  // Or one the player types (ADR-0041), checked by the server. Unique, because both projects share the database.
  const letters = Array.from({ length: 6 }, () => 'bdghjm'[Math.floor(Math.random() * 6)]).join('')
  const name = `Quiz${letters}7`
  await inMain.getByRole('button', { name: 'Choose a name' }).click()
  const box = page.getByRole('textbox', { name: 'New name' })
  await box.fill('Sh1tHead')
  await page.getByRole('button', { name: 'Save name' }).click()
  await expect(page.getByRole('alert')).toHaveText("That name isn't allowed. Try another.")
  // The browser logs the refusal, and nothing else.
  expect(errors.splice(0)).toEqual([expect.stringContaining('422')])
  await axe(page)
  await box.fill(name)
  await page.getByRole('button', { name: 'Save name' }).click()
  await expect(menu).toHaveAttribute('aria-label', `Settings for ${name}`)
  await page.getByRole('link', { name: 'League', exact: true }).click()
  await expect(you).toContainText(`${name} (you)`)
  await expect(you).toContainText('53')
  await expect(you).toContainText('going up')
  await axe(page)

  // A rival's typed name goes as soon as it is reported.
  await page.getByRole('button', { name: 'Report a name' }).click()
  const dialog = page.getByRole('dialog', { name: 'Report a name' })
  const rude = String(await dialog.getByRole('option').nth(1).textContent())
  await dialog.getByLabel('Which name?').selectOption(rude)
  await axe(page)
  await dialog.getByRole('button', { name: 'Report', exact: true }).click()
  await expect(page.getByRole('rowheader', { name: rude })).toHaveCount(0)
  await expect(you).toContainText('going up')

  // Each difficulty is the same players on its own points; only Overall says who moves (ADR-0019 §7).
  await page.getByRole('radio', { name: 'Easy' }).check({ force: true })
  await expect(page.getByRole('table')).toHaveAccessibleName(/highest Easy points first/)
  await expect(you).toContainText('53')
  await expect(page.locator('tr[aria-current="true"]')).not.toContainText('going up')
  await axe(page)
  await page.getByRole('radio', { name: 'Medium' }).check({ force: true })
  await expect(page.getByText("You haven't played Medium this week.")).toBeVisible()
  await expect(you).toContainText('0 days played')
  await page.getByRole('radio', { name: 'Overall' }).check({ force: true })
  await expect(you).toContainText('going up')

  // The same players over other periods; none of these says who moves (ADR-0037).
  for (const [view, value] of [
    ['Today', '53'],
    ['All time', '53'],
    ['Average per day', '53.0'],
  ] as const) {
    await page.getByRole('radio', { name: view }).check({ force: true })
    await expect(you.getByRole('cell').last()).toHaveText(value)
    await expect(you).not.toContainText('going up')
    await axe(page)
  }
  // Each of them has the difficulties too, and the choice stays when the period changes (ADR-0046).
  await page.getByRole('radio', { name: 'Medium' }).check({ force: true })
  await expect(you.getByRole('cell').last()).toHaveText('0.0')
  await page.getByRole('radio', { name: 'Today' }).check({ force: true })
  await expect(you).toContainText('Not played yet')
  await page.getByRole('radio', { name: 'Easy' }).check({ force: true })
  await expect(you.getByRole('cell').last()).toHaveText('53')
  await axe(page)
  await page.getByRole('radio', { name: 'Overall' }).check({ force: true })
  await page.getByRole('radio', { name: 'Weekly' }).check({ force: true })
  await expect(you).toContainText('going up')

  await page.goto('/stats')
  await expect(page.getByText('Stats are kept with your account.')).toBeVisible()
  await expect(page.getByRole('link', { name: `Settings for ${name}` })).toBeVisible()

  // Five past midnight on Monday: last week's results aren't in, and its table is still there (ADR-0047).
  await setClock(page, request, MONDAY)
  await runJobs(request)
  await page.goto('/league')
  await expect(page.getByRole('heading', { name: "Last week's table" })).toBeVisible()
  await expect(page.getByText(/^Last week's places aren't final yet\./)).toBeVisible()
  await expect(you).toContainText('53')
  await axe(page)

  await setClock(page, request, NEXT_WEEK)
  await runJobs(request)
  await page.goto('/league')
  await expect(page.getByRole('heading', { name: 'Silver League' })).toBeVisible()
  await expect(
    page.getByText(/^Last week you came .+ in Bronze with 53 points and moved up\.$/),
  ).toBeVisible()
  // Until this week's first Daily, last week's table stays to look at (ADR-0047).
  await expect(page.getByRole('heading', { name: "Last week's table" })).toBeVisible()
  await expect(you).toContainText('53')
  await axe(page)
  await page.goto('/')
  await expect(page.getByRole('link', { name: /^Silver League/ })).toContainText(
    "Play a Daily to enter this week's league.",
  )

  await page.getByRole('link', { name: `Settings for ${name}` }).click()
  await expect(page.getByRole('button', { name: 'Leave leagues' })).toBeVisible()
  await page.getByRole('button', { name: 'Sign out' }).click()
  await expect(page.getByRole('heading', { name: 'Sign out?' })).toBeVisible()
  await page.getByRole('dialog').getByRole('button', { name: 'Sign out' }).click()
  await expect(page).toHaveURL('/?account=signed-out')
  await expect(page.getByText(/^You're signed out\./)).toBeVisible()
  await expect(page.getByRole('button', { name: 'Sign in' })).toBeVisible()
  await page.getByRole('link', { name: 'League' }).click()
  await expect(page.getByRole('button', { name: 'Continue with Google' })).toBeVisible()
})

test('after a Daily, a guest is asked to save their progress and comes back to the Daily signed in', async ({
  page,
  request,
}) => {
  await setClock(page, request, NOW)
  await playGoogle(page, `player-${randomUUID()}`)
  await page.goto('/')
  await startDaily(page, 'Easy')
  await playRound(page, [10, 9, 8, 7, 10, 9])
  await page.goto(`/daily/${TUESDAY}/summary`)
  const card = page.getByRole('region', { name: 'Save your progress' })
  await expect(card).toBeVisible()
  await axe(page)
  await card.getByRole('button', { name: 'Continue with Google' }).click()
  await expect(page).toHaveURL('/daily?signin=linked')
  await expect(page.getByText(/Your rounds and streak are saved/)).toBeVisible()
  await expect(page.getByRole('link', { name: /^Settings for / })).toBeVisible()
  await page.goto(`/daily/${TUESDAY}/summary`)
  await expect(page.getByRole('heading', { level: 1, name: /^Daily · / })).toBeVisible()
  await expect(page.getByRole('link', { name: /^Settings for / })).toBeVisible()
  await expect(page.getByRole('region', { name: /^Save your/ })).toHaveCount(0)
})

test('cancelling at Google changes nothing', async ({ page, request }) => {
  await setClock(page, request, NOW)
  await playGoogle(page, null)
  await page.goto('/league')
  await page.getByRole('button', { name: 'Continue with Google' }).click()
  await expect(page.getByText('Sign-in was cancelled. Nothing has changed.')).toBeVisible()
  await expect(page.getByRole('button', { name: 'Continue with Google' })).toBeVisible()
})
