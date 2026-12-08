// Captures every screen at mobile and desktop widths and checks overflow + console errors.
// Usage: start `npm run preview`, then `npm run screens`.
import { mkdir } from 'node:fs/promises'
import { chromium } from '@playwright/test'

const BASE = process.env.BASE_URL ?? 'http://localhost:4317'
const OUT = 'docs/screens'
const only = process.env.ONLY ? new RegExp(process.env.ONLY) : null

const screens = [
  ['01-home', '/'],
  ['01b-home-done', '/?state=done'],
  ['02-daily', '/daily'],
  ['02b-daily-fresh', '/daily?state=fresh'],
  ['02c-daily-done', '/daily?state=done'],
  ['03-unlimited', '/unlimited'],
  ['03b-unlimited-relaxed', '/unlimited?relaxed=1'],
  ['03c-unlimited-error', '/unlimited?state=few'],
  ['04-round-intro', '/play/daily-medium/intro'],
  ['04b-round-intro-resume', '/play/daily-medium/intro?state=resume'],
  ['04c-round-intro-relaxed', '/play/unl-mixed/intro?relaxed=1'],
  ['06-round-results', '/play/daily-medium/results'],
  ['07-daily-summary', '/daily/2026-12-07/summary'],
  ['08-stats', '/stats'],
  ['08b-stats-empty', '/stats?state=empty'],
  ['09-how-to-play', '/how-to-play'],
  ['10-not-found', '/nope'],
].filter(([name]) => !only || only.test(name))

const viewports = {
  mobile: {
    viewport: { width: 390, height: 844 },
    deviceScaleFactor: 2,
    isMobile: true,
    hasTouch: true,
  },
  desktop: { viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 },
}

await mkdir(OUT, { recursive: true })
const browser = await chromium.launch()
const problems = []

// Gameplay is driven through the real UI; the clock is faked so timer bands are reproducible.
const gameplay = [
  ['05-gameplay', '/play/daily-easy/intro', { skips: [1], at: 20_000 }],
  ['05b-gameplay-feedback-amber', '/play/daily-easy/intro', { skips: [1], at: 70_000 }],
  ['05c-gameplay-red', '/play/daily-easy/intro', { skips: [1], at: 112_000 }],
  ['05d-gameplay-expired', '/play/daily-easy/intro', { skips: [1], at: 121_000 }],
  ['05e-gameplay-relaxed', '/play/unl-mixed/intro?relaxed=1', { skips: [1], at: 0 }],
].filter(([name]) => !only || only.test(name))

async function captureGameplay(page, path, { skips, at }) {
  await page.clock.install({ time: Date.parse('2026-12-08T09:00:00Z') })
  await page.goto(BASE + path, { waitUntil: 'networkidle' })
  await page.getByRole('button', { name: /^(Start|Resume) round$/ }).click()
  const answer = page.getByRole('textbox', { name: 'Your answer' })
  for (let i = 0; i < 3; i++) {
    if (skips.includes(i)) await page.getByRole('button', { name: 'Skip', exact: true }).click()
    else {
      await answer.fill('zzzz')
      await page.getByRole('button', { name: 'Lock in' }).click()
    }
  }
  if (at > 0) await page.clock.fastForward(at)
}

for (const [vp, opts] of Object.entries(viewports)) {
  const context = await browser.newContext({ ...opts, reducedMotion: 'reduce' })
  for (const [name, path, fullPage = true] of screens) {
    const page = await context.newPage()
    const errors = []
    page.on('console', (m) => m.type() === 'error' && errors.push(m.text()))
    page.on('pageerror', (e) => errors.push(e.message))
    await page.goto(BASE + path, { waitUntil: 'networkidle' })
    await page.screenshot({ path: `${OUT}/${name}.${vp}.png`, fullPage })
    if (errors.length) problems.push(`${vp} ${path}: console ${errors.join(' | ')}`)

    await page.close()
  }
  for (const [name, path, flow] of gameplay) {
    const fresh = await browser.newContext({ ...opts, reducedMotion: 'reduce' })
    const page = await fresh.newPage()
    const errors = []
    page.on('console', (m) => m.type() === 'error' && errors.push(m.text()))
    page.on('pageerror', (e) => errors.push(e.message))
    await captureGameplay(page, path, flow)
    await page.screenshot({ path: `${OUT}/${name}.${vp}.png` })
    if (errors.length) problems.push(`${vp} ${path}: console ${errors.join(' | ')}`)
    await fresh.close()
  }
  await context.close()
}

const narrow = await browser.newContext({
  viewport: { width: 320, height: 640 },
  reducedMotion: 'reduce',
})
for (const [, path] of screens) {
  const page = await narrow.newPage()
  await page.goto(BASE + path, { waitUntil: 'networkidle' })
  const over = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  )
  if (over > 0) problems.push(`320px overflow ${over}px: ${path}`)
  await page.close()
}

await browser.close()
if (problems.length) {
  console.error(problems.join('\n'))
  process.exitCode = 1
} else {
  console.log(
    `Captured ${(screens.length + gameplay.length) * 2} screenshots in ${OUT}; no overflow or console errors.`,
  )
}
