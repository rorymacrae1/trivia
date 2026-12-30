import { readFileSync } from 'node:fs'
import {
  DAY,
  DAY1,
  HOUR,
  answerStep,
  bank,
  currentQuestion,
  expect,
  input,
  isUiWord,
  openAt,
  openShareText,
  playRound,
  scoreOf,
  startDaily,
  storedKey,
  test,
  type Step,
} from './fixtures'

test.use({ timezoneId: 'Europe/London', locale: 'en-GB' })

const SKIPS: Step[] = ['skip', 'skip', 'skip', 'skip', 'skip', 'skip']
const LADDER: Step[] = [1, 2, 3, 4, 5, 6]
const LADDER_SCORE = 21

test.describe('Daily', () => {
  test('three rounds can be played in any order and complete into a summary', async ({ page }) => {
    await openAt(page, DAY1, '/daily')
    for (const d of ['Easy', 'Medium', 'Hard']) {
      await expect(page.getByRole('link', { name: new RegExp(`^${d}, ready`) })).toBeVisible()
    }
    await expect(page.getByText(/Locked|Finish \w+ first/)).toHaveCount(0)

    // Hard can be opened directly.
    await page.goto('/play/daily-hard/intro')
    await expect(page.getByRole('button', { name: 'Start round' })).toBeVisible()

    await startDaily(page, 'Hard')
    expect(await playRound(page, LADDER)).toBe(LADDER_SCORE)
    // A short stop between levels: the day so far, with this round's answers folded away.
    await expect(page.getByRole('progressbar', { name: '1 of 3 rounds done today' })).toBeVisible()
    const answers = page.getByText("This round's answers")
    await expect(answers).toBeVisible()
    await expect(page.getByRole('list', { name: 'Top 10 rankings' }).first()).toBeHidden()
    await answers.click()
    await expect(page.getByRole('list', { name: 'Top 10 rankings' }).first()).toBeVisible()
    await page.getByRole('link', { name: 'Next round: Easy' }).click()
    await page.getByRole('button', { name: 'Start round' }).click()
    await playRound(page, LADDER)
    await page.getByRole('link', { name: 'Next round: Medium' }).click()
    await page.getByRole('button', { name: 'Start round' }).click()
    await playRound(page, LADDER)
    await page.getByRole('link', { name: 'See Daily summary' }).click()

    await expect(page).toHaveURL(/\/daily\/2026-12-08\/summary$/)
    await expect(page.getByText('63', { exact: true })).toBeVisible()
    // Each level's answers are one tap from the summary, and the last round's are not folded.
    await page.getByRole('link', { name: 'Hard answers' }).click()
    await expect(page).toHaveURL(/\/play\/daily-hard\/results$/)
    await expect(page.getByRole('list', { name: 'Top 10 rankings' }).first()).toBeVisible()
    await page.goBack()

    // The day as a picture: saved where the browser can't share files (here, so the test can read it).
    await page.evaluate(() => Reflect.deleteProperty(Navigator.prototype, 'canShare'))
    const download = page.waitForEvent('download')
    await page.getByRole('button', { name: 'Share', exact: true }).click()
    await page.getByRole('button', { name: 'Save image' }).click()
    const file = await download
    expect(file.suggestedFilename()).toBe('tengle-daily-2026-12-08.png')
    const png = readFileSync(await file.path())
    expect(png.subarray(1, 4).toString()).toBe('PNG')
    expect(png.readUInt32BE(16)).toBe(1080)
    expect(png.readUInt32BE(20)).toBe(1350)
    await page.getByRole('button', { name: 'Close' }).click()
    await expect(page.getByText('1-day streak').first()).toBeVisible()

    // With nothing left to play, the Daily and its levels lead to the summary, and Back doesn't get stuck there.
    await page.goto('/')
    await page.getByRole('link', { name: 'Daily', exact: true }).click()
    await expect(page).toHaveURL(/\/daily\/2026-12-08\/summary$/)
    await expect(page.getByText(/Next Daily in \d\d:\d\d:\d\d/)).toBeVisible()
    await expect(page.getByText('21 points')).toHaveCount(3)
    await expect(page.getByRole('link', { name: 'Play the last 3 Dailies' })).toBeVisible()
    await page.goBack()
    await expect(page).toHaveURL(/:\d+\/$/)
    for (const path of ['/daily', '/play/daily-easy/intro', '/play/daily-easy']) {
      await page.goto(path)
      await expect(page).toHaveURL(/\/daily\/2026-12-08\/summary$/)
    }

    // The next day there is something to play again.
    await page.clock.fastForward(DAY)
    await page.goto('/daily')
    await expect(page.getByRole('link', { name: /^Easy, ready/ })).toBeVisible()
    await expect(page).toHaveURL(/\/daily$/)
  })

  test('a finished round cannot be replayed, by link, URL or the browser back button', async ({
    page,
  }) => {
    await openAt(page, DAY1, '/')
    await startDaily(page, 'Easy')
    await playRound(page, LADDER)

    await page.goto('/daily')
    await expect(page.getByText('21 points')).toBeVisible()
    await expect(page.getByRole('link', { name: /^Easy, ready/ })).toHaveCount(0)

    for (const path of ['/play/daily-easy/intro', '/play/daily-easy']) {
      await page.goto(path)
      await expect(page.getByRole('heading', { name: 'Done for today' })).toBeVisible()
      await expect(page.getByText('Your score was 21 points.')).toBeVisible()
      await expect(page.getByRole('button', { name: /(Start|Resume) round/ })).toHaveCount(0)
    }
    expect(await storedKey(page, 'active-round')).toBeNull()
    const daily = (await storedKey(page, 'daily')) as Record<string, { easy: { score: number } }>
    expect(daily['2026-12-08']?.easy.score).toBe(21)
  })

  test('reload mid-round resumes with the real time left and the draft', async ({ page }) => {
    await openAt(page, DAY1, '/')
    await startDaily(page, 'Easy')
    await answerStep(page, 3)
    await page.clock.runFor(140_000)
    await input(page).fill('half typed')
    await expect(page.getByRole('timer')).toHaveText('00:40')

    await page.clock.runFor(5_000)
    await page.reload()
    await expect(page.getByText('Question 2 of 6', { exact: true })).toBeVisible()
    await expect(input(page)).toHaveValue('half typed')
    const t = await page.getByRole('timer').textContent()
    expect(['00:35', '00:34']).toContain(t)
    expect(await scoreOf(page)).toBe(3)

    // Time keeps running while away: leaving the page and coming back later shows less time.
    await page.goto('/daily')
    await expect(page.getByRole('link', { name: /^Easy, in progress/ })).toBeVisible()
    await page.clock.runFor(10_000)
    await page.getByRole('link', { name: /^Easy, in progress/ }).click()
    await expect(page.getByText(/You left mid-round\. 00:2\d remain\./)).toBeVisible()
    await page.getByRole('button', { name: 'Resume round' }).click()
    await expect(page.getByText('Question 2 of 6', { exact: true })).toBeVisible()
    expect(await scoreOf(page)).toBe(3)
  })

  test('a round that runs out while the tab is closed is finalised, not resumable', async ({
    page,
  }) => {
    await openAt(page, DAY1, '/')
    await startDaily(page, 'Easy')
    await answerStep(page, 2)
    const q = await currentQuestion(page)
    await input(page).fill(q.answers.find((a) => a.rank === 3)?.canonical ?? '')

    await page.goto('/daily')
    await page.clock.fastForward(190_000)
    await page.reload()
    await expect(page.getByRole('link', { name: /^Easy, (ready|in progress)/ })).toHaveCount(0)
    await expect(page.getByRole('link', { name: /^Medium, ready/ })).toBeVisible()
    const daily = (await storedKey(page, 'daily')) as Record<
      string,
      { easy: { endReason: string; score: number } }
    >
    expect(daily['2026-12-08']?.easy).toMatchObject({ endReason: 'expired', score: 5 })
    expect(await storedKey(page, 'active-round')).toBeNull()
  })

  test('another Daily round cannot be started while one is running', async ({ page }) => {
    await openAt(page, DAY1, '/')
    await startDaily(page, 'Easy')
    await page.goto('/play/daily-medium/intro')
    await expect(page.getByRole('heading', { name: 'Round in progress' })).toBeVisible()
    await page.getByRole('link', { name: 'Go to it' }).click()
    await expect(page.getByRole('heading', { name: 'Ready?' })).toBeVisible()
    await expect(page.getByRole('button', { name: 'Resume round' })).toBeVisible()
  })

  test('everyone gets the same questions on the same day', async ({ browser }) => {
    const prompts: string[][] = []
    for (let run = 0; run < 2; run++) {
      const context = await browser.newContext({ timezoneId: 'Europe/London' })
      const page = await context.newPage()
      await openAt(page, DAY1, '/')
      await startDaily(page, 'Easy')
      const seen: string[] = []
      for (let i = 0; i < 6; i++) {
        seen.push(
          (await page
            .getByRole('region', { name: 'Current question' })
            .getByRole('heading', { level: 1 })
            .textContent()) ?? '',
        )
        await answerStep(page, 'skip')
        if (i < 5)
          await expect(page.getByText(`Question ${i + 2} of 6`, { exact: true })).toBeVisible()
      }
      prompts.push(seen)
      await context.close()
    }
    expect(prompts[0]).toEqual(prompts[1])
    expect(new Set(prompts[0]).size).toBe(6)
  })
})

test.describe('Daily share', () => {
  const finishAll = async (page: import('@playwright/test').Page) => {
    await startDaily(page, 'Easy')
    await playRound(page, LADDER)
    await page.getByRole('link', { name: 'Next round: Medium' }).click()
    await page.getByRole('button', { name: 'Start round' }).click()
    await playRound(page, ['skip', 'skip', 3, 'skip', 'skip', 'skip'])
    await page.getByRole('link', { name: 'Next round: Hard' }).click()
    await page.getByRole('button', { name: 'Start round' }).click()
    await playRound(page, SKIPS)
    await page.getByRole('link', { name: 'See Daily summary' }).click()
  }

  test('share text has a score grid and no answers', async ({ page }) => {
    await openAt(page, DAY1, '/')
    await finishAll(page)
    const text = await openShareText(page)
    expect(text).toContain('Tengle, 8 Dec 2026: 24\n1-day streak\n')
    expect(text).toMatch(/^(🟦|🟪|🟧|🟨){6} Easy 21$/mu)
    expect(text).toContain('\n⬛⬛🟦⬛⬛⬛ Medium 3\n⬛⬛⬛⬛⬛⬛ Hard 0\n')
    expect(text).toMatch(/:4317\/beat\/2026-12-08\/e21m3h0\/[1-6]{6}003000000000$/)

    // Without the points at the end of the link: digits in a row can look like a year that is an answer.
    const lower = text.replace(/\/[0-9tx]+$/, '').toLowerCase()
    const words = new Set<string>()
    for (const q of bank) {
      for (const a of [...q.answers, ...q.extraAnswers]) {
        for (const s of [a.canonical, ...a.aliases])
          if (s.length >= 4 && !isUiWord(s)) words.add(s.toLowerCase())
      }
    }
    const leaked = [...words].filter((w) => lower.includes(w))
    expect(leaked).toEqual([])
    for (const q of bank) expect(text).not.toContain(q.prompt)
  })

  test('share uses the Web Share API when present', async ({ page }) => {
    await page.addInitScript(() => {
      Object.defineProperty(navigator, 'share', {
        configurable: true,
        value: (data: unknown) => {
          ;(window as unknown as { __shared: unknown }).__shared = data
          return Promise.resolve()
        },
      })
    })
    await openAt(page, DAY1, '/')
    await finishAll(page)
    const text = await openShareText(page)
    await page.getByRole('button', { name: 'Share text' }).click()
    await expect(page.getByText('Shared.')).toBeVisible()
    const shared = await page.evaluate(
      () => (window as unknown as { __shared: { text: string } }).__shared,
    )
    expect(shared.text).toBe(text)

    // The image goes as the challenge link, which a chat shows as the Scorecard.
    await page.getByRole('button', { name: 'Image', exact: true }).click()
    await page.getByRole('button', { name: 'Share image' }).click()
    await expect
      .poll(() =>
        page.evaluate(() => (window as unknown as { __shared: { text: string } }).__shared.text),
      )
      .toBe(text.split('\n').at(-1))
  })

  test('share falls back to the clipboard', async ({ page, context }) => {
    await context.grantPermissions(['clipboard-read', 'clipboard-write'])
    await page.addInitScript(() => {
      Object.defineProperty(navigator, 'share', { configurable: true, value: undefined })
    })
    await openAt(page, DAY1, '/')
    await finishAll(page)
    const text = await openShareText(page)
    await page.getByRole('button', { name: 'Share text' }).click()
    await expect(page.getByText('Copied to clipboard.')).toBeVisible()
    expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(text)
  })

  test('summary is unavailable until all three rounds are done', async ({ page }) => {
    await openAt(page, DAY1, '/daily/2026-12-08/summary')
    await expect(page.getByRole('heading', { name: 'No summary yet' })).toBeVisible()
    await page.goto('/daily/not-a-date/summary')
    await expect(page.getByRole('heading', { name: 'No summary yet' })).toBeVisible()
  })
})

test.describe('Daily streak and midnight rollover', () => {
  test('rolls over at London midnight while the page is open', async ({ page }) => {
    await openAt(page, Date.parse('2026-12-08T23:59:40Z') - 10_000, '/daily')
    await startDaily(page, 'Easy')
    await playRound(page, SKIPS)
    await page.goto('/daily')
    await expect(page.getByRole('link', { name: /^Easy, ready/ })).toHaveCount(0)
    await expect(page.getByRole('link', { name: /^Medium, ready/ })).toBeVisible()

    await page.clock.runFor(30_000)
    await expect(page.getByRole('link', { name: /^Easy, ready/ })).toBeVisible()
    await expect(page.getByRole('link', { name: /^Medium, ready/ })).toBeVisible()
  })

  test('streak counts one Daily round a day and carries over one missed day, not two', async ({
    page,
  }) => {
    await openAt(page, DAY1, '/')
    await expect(page.getByText('Finish a Daily to start a streak.')).toBeVisible()

    await startDaily(page, 'Easy')
    await playRound(page, SKIPS)
    await page.goto('/')
    await expect(page.getByText('1-day streak')).toBeVisible()

    // Next day: one round is enough to extend it.
    await page.clock.fastForward(DAY)
    await page.reload()
    await expect(page.getByText('1-day streak')).toBeVisible()
    await startDaily(page, 'Easy')
    await playRound(page, SKIPS)
    await page.goto('/')
    await expect(page.getByText('2-day streak')).toBeVisible()

    // Skip one whole day: the streak carries on (ADR-0044).
    await page.clock.fastForward(2 * DAY)
    await page.reload()
    await expect(page.getByText('2-day streak')).toBeVisible()
    await expect(page.getByText('You missed yesterday, and your streak is safe.')).toBeVisible()

    // Skip a second: streak is gone but the best is kept.
    await page.clock.fastForward(DAY)
    await page.reload()
    await expect(page.getByText('Finish a Daily to start a streak.')).toBeVisible()
    await page.goto('/stats')
    await expect(
      page.getByText('Current streak').locator('xpath=following-sibling::dd'),
    ).toHaveText('0')
    await expect(
      page.getByText('Longest streak').locator('xpath=following-sibling::dd'),
    ).toHaveText('2')
  })

  test('Unlimited rounds do not extend the streak', async ({ page }) => {
    await openAt(page, DAY1, '/')
    await page.goto('/unlimited')
    await page.getByRole('button', { name: 'Start round' }).click()
    await page.getByRole('button', { name: 'Start round' }).click()
    await playRound(page, SKIPS)
    await page.goto('/')
    await expect(page.getByText('Finish a Daily to start a streak.')).toBeVisible()
  })

  test('the Daily rolls over across a DST change without skipping a day', async ({ browser }) => {
    const context = await browser.newContext({ timezoneId: 'Europe/London' })
    const page = await context.newPage()
    // Clocks go forward in London on 2027-03-28.
    const sat = Date.parse('2027-03-27T12:00:00Z')
    await openAt(page, sat, '/')
    await startDaily(page, 'Easy')
    await playRound(page, SKIPS)
    await page.clock.fastForward(DAY)
    await page.reload()
    await startDaily(page, 'Easy')
    await playRound(page, SKIPS)
    await page.goto('/')
    await expect(page.getByText('2-day streak')).toBeVisible()
    await page.clock.fastForward(HOUR)
    await context.close()
  })
})

test.describe('Daily key ignores the device time zone (ADR-0007)', () => {
  test.use({ timezoneId: 'America/New_York' })

  // 23:30 UTC in BST: 00:30 on 2 Jul in London, 19:30 on 1 Jul in New York.
  const SUMMER_NIGHT = Date.parse('2026-07-01T23:30:00Z')

  test('shows the next London date and counts down to the London reset', async ({ page }) => {
    await openAt(page, SUMMER_NIGHT, '/')
    await expect(page.getByText('Daily · 2 Jul 2026')).toBeVisible()
    await page.goto('/daily')
    await expect(page.getByText(/Next Daily in 23:29:\d\d/)).toBeVisible()
    await expect(page.getByText('New questions at midnight UK time.')).toBeVisible()

    await startDaily(page, 'Hard')
    await playRound(page, SKIPS)
    const daily = (await storedKey(page, 'daily')) as Record<string, unknown>
    expect(Object.keys(daily)).toEqual(['2026-07-02'])
  })

  test('rolls over at the London reset, not at New York midnight', async ({ page }) => {
    // The clock is paused at 22:59:30 UTC: 23:59:30 in London, 18:59:30 in New York.
    await openAt(page, Date.parse('2026-07-02T22:59:30Z') - 10_000, '/daily')
    await startDaily(page, 'Easy')
    await playRound(page, SKIPS)
    await page.goto('/')
    await expect(page.getByText('Daily · 2 Jul 2026')).toBeVisible()

    await page.clock.runFor(30_000)
    await expect(page.getByText('Daily · 3 Jul 2026')).toBeVisible()
  })
})

test.describe('Corrupt storage', () => {
  test('every screen recovers and the game still plays', async ({ page }) => {
    const warnings: string[] = []
    page.on('console', (m) => {
      if (m.type() === 'warning') warnings.push(m.text())
    })
    await page.goto('/')
    await page.evaluate(() => {
      const put = (k: string, v: string) => window.localStorage.setItem(`t10:v1:${k}`, v)
      put('history', '{{{not json')
      put('daily', JSON.stringify({ v: 1, data: 5 }))
      put('active-round', JSON.stringify({ v: 1, data: { roundId: 'daily-easy', junk: true } }))
      put('settings', JSON.stringify({ v: 42, data: {} }))
      put('seen', 'null')
    })
    for (const path of ['/', '/daily', '/stats', '/unlimited', '/how-to-play']) {
      await page.goto(path)
      await expect(page.getByRole('main')).toBeVisible()
      await expect(page.getByRole('heading', { level: 1 }).first()).toBeVisible()
    }
    await startDaily(page, 'Easy')
    await playRound(page, LADDER)
    expect(warnings.length).toBeGreaterThan(0)
    const backups = await page.evaluate(
      () => Object.keys(window.localStorage).filter((k) => k.startsWith('t10:corrupt:')).length,
    )
    expect(backups).toBeGreaterThanOrEqual(3)
    expect(await storedKey(page, 'history')).toHaveLength(1)
  })

  test('storage that refuses writes does not crash a round', async ({ page }) => {
    await page.addInitScript(() => {
      Storage.prototype.setItem = () => {
        throw new DOMException('full', 'QuotaExceededError')
      }
    })
    await page.goto('/unlimited')
    await page.getByRole('button', { name: 'Start round' }).click()
    await page.getByRole('button', { name: 'Start round' }).click()
    await playRound(page, LADDER)
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(`${LADDER_SCORE} points`)
  })
})
