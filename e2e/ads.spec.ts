import type { Page } from '@playwright/test'
import middleware from '../apps/web/middleware'
import { answerStep, expect, input, startDaily, test } from './fixtures'

/**
 * Adverts (ADR-0039), with the page passed through the real middleware, so under the policy adverts run with. Google's
 * script is a stand-in that behaves like it: it reports the cookie choice, adds code and styles, and fills the slot.
 */
const SLOT = '1234567890'
const slot = (page: Page) => page.getByRole('complementary', { name: 'Advertisement' })

const google = (agrees: boolean) => `(() => {
  const heard = []
  let agrees = ${agrees}
  const tell = (done) => done({ gdprApplies: true, eventStatus: 'tcloaded', purpose: { consents: { 1: agrees } } }, true)
  window.__tcfapi = (_command, _version, done) => { heard.push(done); tell(done) }
  const run = (entry) => entry.CONSENT_API_READY && entry.CONSENT_API_READY()
  const waiting = window.googlefc.callbackQueue
  window.googlefc = {
    callbackQueue: { push: run },
    showRevocationMessage: () => { agrees = !agrees; heard.forEach(tell) },
  }
  waiting.forEach(run)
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

async function serve(page: Page, { on, agrees = true }: { on: boolean; agrees?: boolean }) {
  const asked: string[] = []
  await page.route('**/*', async (route) => {
    const request = route.request()
    const url = new URL(request.url())
    if (url.hostname === 'pagead2.googlesyndication.com') {
      asked.push(url.href)
      return route.fulfill({
        contentType: 'text/javascript',
        headers: { 'access-control-allow-origin': '*' },
        body: google(agrees),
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
  await expect(slot(page)).toHaveCount(0)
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
      await expect(slot(page)).toHaveCount(0)
    }
  }
}

test('switched on: one advert after the last level and on the summary, and none before', async ({
  page,
}) => {
  const asked = await serve(page, { on: true })
  await page.goto('/')
  await playTheDaily(page)
  await expect(slot(page)).toHaveCount(1)
  await expect(slot(page).frameLocator('iframe').getByText('An advert')).toBeVisible()
  const answers = await page.getByRole('list', { name: 'Top 10 rankings' }).first().boundingBox()
  const ad = await slot(page).boundingBox()
  expect(ad!.y).toBeGreaterThan(answers!.y + answers!.height)

  await page.getByRole('link', { name: 'See Daily summary' }).click()
  await expect(slot(page).frameLocator('iframe').getByText('An advert')).toBeVisible()
  expect(asked).toHaveLength(1)
})

test('switched on: a no means no adverts, and the choice can be changed', async ({ page }) => {
  const asked = await serve(page, { on: true, agrees: false })
  await page.goto('/')
  await playTheDaily(page)
  await expect.poll(() => asked.length).toBe(1)
  await expect(slot(page)).toHaveCount(0)

  await page.getByRole('link', { name: 'Privacy' }).last().click()
  await expect(page.getByRole('article')).toContainText('For adverts, we rely on your consent')
  await page.getByRole('button', { name: 'Change ad cookie choices' }).click()
  await page.goBack()
  await expect(slot(page)).toHaveCount(1)
})

test('switched off: no advert, no request to Google, and the notice says so', async ({ page }) => {
  const asked = await serve(page, { on: false })
  await page.goto('/')
  await playTheDaily(page)
  await expect(page.getByRole('link', { name: 'See Daily summary' })).toBeVisible()
  await expect(slot(page)).toHaveCount(0)
  await page.goto('/privacy')
  await expect(page.getByRole('article')).toContainText("We don't show adverts")
  expect(asked).toEqual([])
})
