import AxeBuilder from '@axe-core/playwright'
import type { Page } from '@playwright/test'
import {
  DAY1,
  bank,
  expect,
  expectNoHorizontalOverflow,
  input,
  isUiWord,
  openAt,
  openShareText,
  playRound,
  startDaily,
  test,
  type Step,
} from './fixtures'

test.use({ timezoneId: 'Europe/London', locale: 'en-GB' })

const LADDER: Step[] = [1, 2, 3, 4, 5, 6]
const SKIPS: Step[] = ['skip', 'skip', 'skip', 'skip', 'skip', 'skip']
const WRONG = { wrong: 'zzzz nothing' }

async function startUnlimitedWith(page: Page, opts: { difficulty: string; relaxed?: boolean }) {
  await page.goto('/unlimited')
  await page.getByRole('button', { name: 'Select all' }).click()
  await page.getByRole('radio', { name: opts.difficulty }).check()
  if (opts.relaxed) await page.getByRole('checkbox', { name: /Relaxed mode/ }).check()
  await page.getByRole('button', { name: 'Start round' }).click()
  await page.getByRole('button', { name: 'Start round' }).click()
  await expect(input(page)).toBeVisible()
}

/** No Web Share API; clipboard writes land in window.__copied. */
async function stubClipboard(page: Page) {
  await page.addInitScript(() => {
    Object.defineProperty(navigator, 'share', { configurable: true, value: undefined })
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: {
        writeText: (t: string) => {
          ;(window as unknown as { __copied: string }).__copied = t
          return Promise.resolve()
        },
      },
    })
  })
}

async function shareAndRead(page: Page): Promise<string> {
  await page.getByRole('button', { name: 'Share', exact: true }).click()
  await page.getByRole('button', { name: 'Text', exact: true }).click()
  await page.getByRole('button', { name: 'Share text' }).click()
  await expect(page.getByText('Copied to clipboard.')).toBeVisible()
  return page.evaluate(() => (window as unknown as { __copied: string }).__copied)
}

function expectSpoilerFree(shared: string) {
  // Without the points at the end of the link: six digits in a row can look like a year that is an answer.
  const text = shared.replace(/\/[0-9tx]+$/, '')
  const lower = text.toLowerCase()
  const leaked = new Set<string>()
  for (const q of bank) {
    if (text.includes(q.prompt)) leaked.add(q.prompt)
    for (const a of [...q.answers, ...q.extraAnswers]) {
      for (const s of [a.canonical, ...a.aliases]) {
        if (s.length >= 4 && !isUiWord(s) && lower.includes(s.toLowerCase())) leaked.add(s)
      }
    }
  }
  expect([...leaked]).toEqual([])
}

async function axeClean(page: Page, label: string) {
  await page.clock.resume()
  const results = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'])
    .analyze()
  const now = await page.evaluate(() => Date.now())
  await page.clock.pauseAt(now + 500)
  const blocking = results.violations
    .filter((v) => v.impact === 'serious' || v.impact === 'critical')
    .map((v) => `${v.id} (${v.impact}): ${v.nodes.map((n) => n.target.join(' ')).join(' | ')}`)
  expect(blocking, label).toEqual([])
}

const breakdown = (page: Page) => page.locator('dl').filter({ hasText: 'Time taken' })
const stat = (page: Page, label: string) =>
  breakdown(page).getByText(label, { exact: true }).locator('xpath=following-sibling::dd')

test.describe('M4c results breakdown', () => {
  test('Unlimited: correct, incorrect and skipped counts, and time taken of the clock', async ({
    page,
  }) => {
    await openAt(page, DAY1, '/')
    await startUnlimitedWith(page, { difficulty: 'Mixed' })
    await page.clock.runFor(20_000)
    await playRound(page, [3, WRONG, 'skip', 5, WRONG, 'skip'])

    await expect(stat(page, 'Correct')).toHaveText('2')
    await expect(stat(page, 'Incorrect')).toHaveText('2')
    await expect(stat(page, 'Skipped')).toHaveText('2')
    await expect(stat(page, 'Time taken')).toContainText('0:20')
    await expect(stat(page, 'Time taken')).toContainText('of 3:00')
    await expect(breakdown(page)).not.toContainText('untimed')
  })

  test('questions left unanswered at the end count as skipped', async ({ page }) => {
    await openAt(page, DAY1, '/')
    await startUnlimitedWith(page, { difficulty: 'Mixed' })
    await page.clock.runFor(180_000)
    await expect(page.getByRole('heading', { name: "Time's up." })).toBeVisible()
    await page.getByRole('link', { name: 'See results' }).click()
    await expect(stat(page, 'Correct')).toHaveText('0')
    await expect(stat(page, 'Incorrect')).toHaveText('0')
    await expect(stat(page, 'Skipped')).toHaveText('6')
    await expect(stat(page, 'Time taken')).toContainText('3:00')
  })

  test('Relaxed shows elapsed time labelled untimed', async ({ page }) => {
    await openAt(page, DAY1, '/')
    await startUnlimitedWith(page, { difficulty: 'Mixed', relaxed: true })
    await page.clock.runFor(150_000)
    await playRound(page, [1, WRONG, 'skip', 4, 'skip', 'skip'])

    await expect(stat(page, 'Correct')).toHaveText('2')
    await expect(stat(page, 'Incorrect')).toHaveText('1')
    await expect(stat(page, 'Skipped')).toHaveText('3')
    await expect(stat(page, 'Time taken')).toContainText('2:30')
    await expect(stat(page, 'Time taken')).toContainText('Relaxed, untimed')
    await expect(stat(page, 'Time taken')).not.toContainText(/\bof \d/)
  })
})

test.describe('M4d round history in Stats', () => {
  test('empty state before any round', async ({ page }) => {
    await openAt(page, DAY1, '/stats')
    await expect(page.getByRole('heading', { name: 'No rounds yet.' })).toBeVisible()
    await expect(page.getByRole('list', { name: 'Round history' })).toHaveCount(0)
    await axeClean(page, 'empty stats')
  })

  test('two rounds appear newest first, link to their results, and stay accessible at 320px', async ({
    page,
  }) => {
    await openAt(page, DAY1, '/')
    await startUnlimitedWith(page, { difficulty: 'Mixed' })
    await playRound(page, LADDER) // 21 points
    await page.clock.runFor(60_000)
    await startDaily(page, 'Easy')
    await page.clock.runFor(30_000)
    await playRound(page, SKIPS) // 0 points

    await page.goto('/stats')
    const list = page.getByRole('list', { name: 'Round history' })
    const rows = list.getByRole('listitem')
    await expect(rows).toHaveCount(2)
    await expect(rows.nth(0)).toContainText('Daily · Easy')
    await expect(rows.nth(0)).toContainText('0 points')
    await expect(rows.nth(0)).toContainText('8 Dec 2026')
    await expect(rows.nth(0)).toContainText('0:30')
    await expect(rows.nth(1)).toContainText('Unlimited · Mixed')
    await expect(rows.nth(1)).toContainText('21 points')
    await expect(rows.nth(1)).toContainText('8 Dec 2026')
    await expect(rows.nth(1)).toContainText('0:00')

    await axeClean(page, 'stats with history')

    await rows.nth(0).getByRole('link').click()
    await expect(page).toHaveURL(/\/play\/daily-easy\/results\/\d+$/)
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('0 points')

    await page.goto('/stats')
    await rows.nth(1).getByRole('link').click()
    await expect(page).toHaveURL(/\/play\/unl-mixed\/results\/\d+$/)
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('21 points')

    await page.setViewportSize({ width: 320, height: 640 })
    await page.goto('/stats')
    await expect(rows).toHaveCount(2)
    await expectNoHorizontalOverflow(page)
  })

  test('Relaxed rounds are labelled in the history', async ({ page }) => {
    await openAt(page, DAY1, '/')
    await startUnlimitedWith(page, { difficulty: 'Mixed', relaxed: true })
    await playRound(page, LADDER)
    await page.goto('/stats')
    await expect(page.getByRole('list', { name: 'Round history' })).toContainText(
      'Relaxed, untimed',
    )
  })
})

test.describe('M4e share card', () => {
  test('Unlimited round results: mode, difficulty, Relaxed, score, London date, brand; no answers', async ({
    page,
  }) => {
    await stubClipboard(page)
    await openAt(page, DAY1, '/')
    await startUnlimitedWith(page, { difficulty: 'Medium', relaxed: true })
    await playRound(page, LADDER)
    const text = await shareAndRead(page)

    expect(text).toContain('Tengle')
    expect(text).toContain('Unlimited')
    expect(text).toContain('Medium')
    expect(text).toContain('(untimed)')
    expect(text).toContain('8 Dec 2026')
    expect(text).toMatch(/: 21$/m)
    expect(text).toContain('http://localhost:4317')
    expectSpoilerFree(text)
  })

  test('Daily round results: mode, difficulty, score, date, brand; no answers', async ({
    page,
  }) => {
    await stubClipboard(page)
    await openAt(page, DAY1, '/')
    await startDaily(page, 'Hard')
    await playRound(page, [1, 'skip', 3, 'skip', 'skip', 'skip'])
    const text = await shareAndRead(page)

    expect(text).toContain('Tengle')
    expect(text).toContain('Daily')
    expect(text).toContain('Hard')
    expect(text).toContain('8 Dec 2026')
    expect(text).toMatch(/: 4$/m)
    expect(text).toContain('http://localhost:4317')
    expect(text).not.toContain('untimed')
    expectSpoilerFree(text)
  })

  test('Daily summary: brand, date, total, per-round scores; no answers', async ({ page }) => {
    await stubClipboard(page)
    await openAt(page, DAY1, '/')
    await startDaily(page, 'Easy')
    await playRound(page, LADDER)
    await page.getByRole('link', { name: 'Next round: Medium' }).click()
    await page.getByRole('button', { name: 'Start round' }).click()
    await playRound(page, SKIPS)
    await page.getByRole('link', { name: 'Next round: Hard' }).click()
    await page.getByRole('button', { name: 'Start round' }).click()
    await playRound(page, [2, 'skip', 'skip', 'skip', 'skip', 'skip'])
    await page.getByRole('link', { name: 'See Daily summary' }).click()
    const text = await shareAndRead(page)

    expect(text).toBe(await page.getByLabel('Share text preview').innerText())
    expect(text).toContain('Tengle, 8 Dec 2026: 23')
    expect(text).toMatch(/ Easy 21$/m)
    expect(text).toMatch(/ Hard 2$/m)
    expect(text).toContain('http://localhost:4317')
    expectSpoilerFree(text)
  })

  test.describe('device time zone is not the London date', () => {
    test.use({ timezoneId: 'America/New_York' })

    test('Daily round share uses the London date', async ({ page }) => {
      await stubClipboard(page)
      // 23:30 UTC in BST: 2 Jul in London, 1 Jul in New York.
      await openAt(page, Date.parse('2026-07-01T23:30:00Z'), '/')
      await startDaily(page, 'Easy')
      await playRound(page, LADDER)
      const text = await shareAndRead(page)
      expect(text).toContain('2 Jul 2026')
      expect(text).not.toContain('1 Jul 2026')
    })
  })
})

test.describe('M4f Not played', () => {
  test('Home and Daily summary: unplayed difficulties say Not played, a played zero stays 0', async ({
    page,
  }) => {
    await openAt(page, DAY1, '/')
    await expect(page.getByText('Not played')).toHaveCount(0)

    await startDaily(page, 'Easy')
    await playRound(page, SKIPS)

    await page.goto('/')
    const card = page.getByRole('region', { name: /^Daily · 8 Dec 2026/ })
    await expect(card.getByText('1 of 3 rounds done')).toBeVisible()
    await expect(card.getByText('Not played', { exact: true })).toHaveCount(2)
    await expect(card.getByRole('listitem').filter({ hasText: 'Easy' })).toContainText('0 points')
    await expect(card.getByRole('listitem').filter({ hasText: 'Medium' })).toContainText(
      'Not played',
    )
    await expect(card.getByRole('listitem').filter({ hasText: 'Hard' })).toContainText('Not played')
    await expect(card.getByText('0 points so far')).toBeVisible()
    await expect(card).not.toContainText('0 points · 0 points')

    await page.goto('/daily/2026-12-08/summary')
    await expect(page.getByText('Not played', { exact: true })).toHaveCount(2)
    await expect(page.getByText('0', { exact: true })).toBeVisible()
    await expect(page.getByText('· 1 of 3 played', { exact: true })).toBeVisible()
    await expect(page.getByRole('listitem').filter({ hasText: /^Easy/ })).toContainText('0 points')
    expect(await openShareText(page)).toContain('Medium not played\nHard not played')
  })
})
