import AxeBuilder from '@axe-core/playwright'
import type { Page } from '@playwright/test'
import middleware from '../apps/web/middleware'
import { answerStep, expect, expectNoHorizontalOverflow, input, startDaily, test } from './fixtures'

/**
 * Adverts (ADR-0039), with the page passed through the real middleware, so under the policy adverts run with. Google's
 * script is a stand-in that behaves like it: it adds code and styles, and fills the slot.
 */
const SLOT = '1234567890'
const question = (page: Page) => page.getByRole('region', { name: 'Can we show you adverts?' })
const slot = (page: Page) => page.getByRole('complementary', { name: 'Advertisement' })

const google = `(() => {
  const style = document.createElement('style')
  style.textContent = '.adsbygoogle iframe { border: 0 }'
  document.head.append(style)
  const more = document.createElement('script')
  more.src = 'https://ads.example/more.js'
  document.head.append(more)
})()`
/** Loaded by the script above, as Google's does, from an address no list could know in advance. */
const MORE = `(() => {
  const fill = () => {
    const unit = document.querySelector('ins.adsbygoogle:not([data-adsbygoogle-status])')
    unit.dataset.adsbygoogleStatus = 'done'
    const frame = document.createElement('iframe')
    frame.src = 'https://ads.example/ad.html'
    frame.width = '300'
    frame.height = '250'
    unit.append(frame)
  }
  const waiting = window.adsbygoogle || []
  window.adsbygoogle = { push: fill }
  waiting.forEach(fill)
})()`

async function serve(page: Page, on: boolean) {
  const asked: string[] = []
  await page.route('**/*', async (route) => {
    const request = route.request()
    const url = new URL(request.url())
    if (url.hostname === 'pagead2.googlesyndication.com') {
      asked.push(url.href)
      return route.fulfill({
        contentType: 'text/javascript',
        headers: { 'access-control-allow-origin': '*' },
        body: google,
      })
    }
    if (url.hostname === 'ads.example')
      return url.pathname === '/more.js'
        ? route.fulfill({ contentType: 'text/javascript', body: MORE })
        : route.fulfill({ contentType: 'text/html', body: '<p>An advert</p>' })
    if (request.resourceType() !== 'document') return route.continue()
    process.env.ADSENSE_SLOT = on ? SLOT : ''
    const made = await middleware(new Request(request.url()))
    if (!made) return route.continue()
    return route.fulfill({
      status: made.status,
      headers: Object.fromEntries(made.headers),
      body: await made.text(),
    })
  })
  return asked
}

async function skipRound(page: Page) {
  await expect(input(page)).toBeVisible()
  await expect(question(page).or(slot(page))).toHaveCount(0)
  await answerStep(page, 1)
  await page.getByRole('button', { name: 'End round' }).click()
  await page.getByRole('dialog').getByRole('button', { name: 'End round' }).click()
  await expect(page).toHaveURL(/\/results$/)
}

async function playTheDaily(page: Page) {
  for (const level of ['Easy', 'Medium', 'Hard'] as const) {
    await startDaily(page, level)
    await skipRound(page)
    if (level !== 'Hard') {
      await expect(page.getByRole('link', { name: /^Next round/ })).toBeVisible()
      await expect(question(page).or(slot(page))).toHaveCount(0)
    }
  }
}

test('switched on: asks after the last level, then one advert there and on the summary', async ({
  page,
}) => {
  const asked = await serve(page, true)
  await page.goto('/')
  await playTheDaily(page)
  await expect(question(page)).toBeVisible()
  await expectNoHorizontalOverflow(page)
  const { violations } = await new AxeBuilder({ page })
    .include('[aria-labelledby="ads-title"]')
    .analyze()
  expect(violations).toEqual([])
  expect(asked).toEqual([])
  await page.getByRole('button', { name: 'Yes', exact: true }).click()
  await expect(slot(page).frameLocator('iframe').getByText('An advert')).toBeVisible()
  const answers = await page.getByRole('list', { name: 'Top 10 rankings' }).first().boundingBox()
  const ad = await slot(page).boundingBox()
  expect(ad!.y).toBeGreaterThan(answers!.y + answers!.height)

  await page.getByRole('link', { name: 'See Daily summary' }).click()
  await expect(slot(page).frameLocator('iframe').getByText('An advert')).toBeVisible()
  expect(asked).toHaveLength(1)
})

test('switched on: a no means no advert and nothing from Google, and can be changed', async ({
  page,
}) => {
  const asked = await serve(page, true)
  await page.goto('/')
  await playTheDaily(page)
  await page.getByRole('button', { name: 'No', exact: true }).click()
  await expect(question(page)).toHaveCount(0)
  await page.getByRole('link', { name: 'See Daily summary' }).click()
  await expect(page.getByRole('heading', { level: 1 })).toContainText('Daily')
  await expect(question(page).or(slot(page))).toHaveCount(0)
  expect(asked).toEqual([])

  await page.goto('/privacy')
  await expect(page.getByRole('article')).toContainText('treat everyone as a child')
  await page.goto('/settings')
  await page.getByRole('checkbox', { name: /Show adverts/ }).check()
  expect(asked).toEqual([])
  await page.goto('/play/daily-hard/results')
  await expect(slot(page)).toHaveCount(1)
  await expect.poll(() => asked.length).toBe(1)
})

test('switched off: no advert, no request to Google, and the notice says so', async ({ page }) => {
  const asked = await serve(page, false)
  await page.goto('/')
  await playTheDaily(page)
  await expect(page.getByRole('link', { name: 'See Daily summary' })).toBeVisible()
  await expect(question(page).or(slot(page))).toHaveCount(0)
  await page.goto('/privacy')
  await expect(page.getByRole('article')).toContainText("We don't show adverts")
  expect(asked).toEqual([])
})
