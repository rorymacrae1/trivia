/// <reference lib="dom" />
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { expect, test as base, type Page } from '@playwright/test'
import { suggestAnswer, type Question } from '@t10/domain'

interface SeedAnswer {
  rank: number
  canonical: string
  aliases: string[]
  fuzzy?: 'default' | 'off'
}
export interface SeedQuestion {
  verification: { approvalStatus: string }
  id: string
  prompt: string
  categoryId: string
  difficulty: string
  answers: SeedAnswer[]
  extraAnswers: SeedAnswer[]
}

export const bank: SeedQuestion[] = JSON.parse(
  readFileSync(
    fileURLToPath(new URL('../packages/content/src/questions.seed.json', import.meta.url)),
    'utf8',
  ),
)

/**
 * Words the share card's own template contains. A bank answer or alias that is one of them ("Total", "Time",
 * "Relax") shows up in a spoiler check without being a spoiler, so the check skips them. With ~1,000 questions
 * such coincidences happen; every other answer is still checked.
 */
const UI_WORDS = new Set([
  'total',
  'time',
  'relax',
  'relaxed',
  'daily',
  'easy',
  'medium',
  'hard',
  'mixed',
  'played',
  'streak',
  'score',
  'round',
  'unlimited',
  'trivia',
])
/** Opens the one Share button, picks Text and returns what would be sent. */
export async function openShareText(page: Page): Promise<string> {
  await page.getByRole('button', { name: 'Share', exact: true }).click()
  await page.getByRole('button', { name: 'Text', exact: true }).click()
  return (await page.getByLabel('Share text preview').textContent()) ?? ''
}

export const isUiWord = (s: string) => UI_WORDS.has(s.trim().toLowerCase())

export const DAY1 = Date.parse('2026-12-08T09:00:00Z')
export const HOUR = 3_600_000
export const DAY = 24 * HOUR

/** Fails any test that logs a console error or throws in the page. */
export const test = base.extend<{ errors: string[] }>({
  errors: [
    async ({ page }, use) => {
      const errors: string[] = []
      page.on('console', (m) => {
        if (m.type() === 'error') errors.push(`console: ${m.text()}`)
      })
      page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`))
      await use(errors)
      expect(errors).toEqual([])
    },
    { auto: true },
  ],
})

export { expect }

/** Installs a fake clock at `time`, opens `path`, then freezes time so only `runFor`/`fastForward` move it. */
export async function openAt(page: Page, time: number, path = '/') {
  await page.clock.install({ time })
  await page.goto(path)
  await page.clock.pauseAt(time + 10_000)
}

/**
 * Something to type on this question that names an answer without matching it (ADR-0033): a scoring answer with its
 * words the other way round. Null when none of its answers can be turned like that.
 */
export function nearAnswer(q: SeedQuestion): { typed: string; full: string; rank: number } | null {
  for (const { canonical, rank } of q.answers) {
    const typed = canonical.split(' ').reverse().join(' ')
    const s = suggestAnswer(typed, q as unknown as Question)
    if (s?.kind === 'near' && s.text === canonical) return { typed, full: canonical, rank }
  }
  return null
}

export const input = (page: Page) => page.getByRole('textbox', { name: 'Your answer' })

export async function promptOf(page: Page): Promise<string> {
  const h1 = page
    .getByRole('region', { name: 'Current question' })
    .getByRole('heading', { level: 1 })
  return (await h1.textContent()) ?? ''
}

export async function currentQuestion(page: Page): Promise<SeedQuestion> {
  const prompt = (await promptOf(page)).trim()
  const q = bank.find((x) => x.prompt === prompt)
  if (!q) throw new Error(`Unknown prompt: ${prompt}`)
  return q
}

export async function scoreOf(page: Page): Promise<number> {
  const text = await page.getByText(/^\d+ points$/).textContent()
  return Number.parseInt(text ?? '', 10)
}

export type Step = number | 'skip' | { wrong: string } | { rank: number; as: (s: string) => string }

/** Answers the question on screen. Returns the points it should earn. */
export async function answerStep(page: Page, step: Step, viaEnter = false): Promise<number> {
  if (step === 'skip') {
    await page.getByRole('button', { name: 'Skip', exact: true }).click()
    return 0
  }

  let rank = 0
  if (typeof step === 'object' && 'wrong' in step) {
    await input(page).fill(step.wrong)
  } else {
    const q = await currentQuestion(page)
    rank = typeof step === 'number' ? step : step.rank
    const canonical = q.answers.find((a) => a.rank === rank)?.canonical
    if (!canonical) throw new Error(`no rank ${rank} in ${q.id}`)
    await input(page).fill(typeof step === 'number' ? canonical : step.as(canonical))
  }

  if (viaEnter) await input(page).press('Enter')
  else await page.getByRole('button', { name: 'Lock in' }).click()

  // Hard asks "Are you sure?" before it scores (ADR-0020 §4).
  const sure = page.getByRole('button', { name: "I'm sure" })
  // A miss with a second guess on offer says "Move on" (ADR-0020), and one that wipes a Hard round "See results".
  const continueButton = page.getByRole('button', { name: /^(Continue|Move on|See results)$/ })
  await expect(sure.or(continueButton)).toBeVisible()
  if (await sure.isVisible()) await sure.click()
  await continueButton.waitFor({ state: 'visible' })
  await continueButton.click()

  return rank
}

/** Plays every step. The last answer navigates to results. Returns the expected score. */
export async function playRound(page: Page, steps: Step[], viaEnter = false): Promise<number> {
  let total = 0
  for (const [i, step] of steps.entries()) {
    if (step === 'skip' && i === steps.length - 1) {
      // A skip would cycle back to the earlier skips, so a trailing skip ends the round instead.
      await page.getByRole('button', { name: 'End round' }).click()
      await page.getByRole('dialog').getByRole('button', { name: 'End round' }).click()
      break
    }
    total += await answerStep(page, step, viaEnter)
    if (i < steps.length - 1) {
      await expect(page.getByText(`Question ${i + 2} of 6`, { exact: true })).toBeVisible()
    }
  }
  await expect(page).toHaveURL(/\/results$/)
  return total
}

/** With motion on, Start plays a 3-2-1 first (the round does not exist until it ends); start now instead. */
export async function skipCountdown(page: Page) {
  const counting = page.getByText(/^First question in \d$/)
  await expect(counting.or(input(page))).toBeAttached()
  if ((await counting.count()) > 0) await page.getByRole('button', { name: 'Start now' }).click()
}

export async function startUnlimited(page: Page) {
  await page.goto('/unlimited')
  await page.getByRole('button', { name: 'Start round' }).click()
  await page.getByRole('button', { name: 'Start round' }).click()
  await skipCountdown(page)
  await expect(input(page)).toBeVisible()
}

export async function startDaily(page: Page, difficulty: 'Easy' | 'Medium' | 'Hard') {
  await page.goto('/daily')
  await page.getByRole('link', { name: new RegExp(`^${difficulty}, (ready|in progress)`) }).click()
  await page.getByRole('button', { name: /^(Start|Resume) round$/ }).click()
  await skipCountdown(page)
  await expect(input(page)).toBeVisible()
}

export async function expectNoHorizontalOverflow(page: Page) {
  const { scroll, client } = await page.evaluate(() => ({
    scroll: document.documentElement.scrollWidth,
    client: document.documentElement.clientWidth,
  }))
  expect(scroll, 'horizontal overflow').toBeLessThanOrEqual(client)
}

export async function storedKey(page: Page, name: string): Promise<unknown> {
  return page.evaluate((k) => {
    const raw = window.localStorage.getItem(`t10:v1:${k}`)
    return raw ? (JSON.parse(raw) as { data: unknown }).data : null
  }, name)
}
