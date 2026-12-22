import { readFileSync } from 'node:fs'
import { expect, startUnlimited, test } from './fixtures'

// The production site sends a strict Content-Security-Policy (apps/web/vercel.json); `vite preview` does not.
const vercel = JSON.parse(readFileSync('apps/web/vercel.json', 'utf8')) as {
  headers: { headers: { key: string; value: string }[] }[]
}
const CSP =
  vercel.headers.flatMap((h) => h.headers).find((h) => h.key === 'Content-Security-Policy')
    ?.value ?? ''

test.describe('Under the production Content-Security-Policy', () => {
  test('no page reports a violation, so nothing is silently blocked', async ({ page }) => {
    expect(CSP).toContain("script-src 'self'")
    await page.addInitScript(() => {
      const w = window as unknown as { __csp: string[] }
      w.__csp = []
      document.addEventListener('securitypolicyviolation', (e) =>
        w.__csp.push(`${e.violatedDirective} ${e.blockedURI} ${e.sample.slice(0, 80)}`),
      )
    })
    await page.route('**/*', async (route) => {
      if (route.request().resourceType() !== 'document') return route.continue()
      const response = await route.fetch()
      await route.fulfill({
        response,
        headers: { ...response.headers(), 'content-security-policy': CSP },
      })
    })
    const seen = async () => page.evaluate(() => (window as unknown as { __csp: string[] }).__csp)

    for (const path of ['/', '/how-to-play', '/privacy', '/stats', '/daily']) {
      await page.goto(path)
      await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
      expect(await seen(), `violations on ${path}`).toEqual([])
    }
    await startUnlimited(page)
    expect(await seen(), 'violations while playing').toEqual([])
  })
})

test.describe('A direct visit to a screen that has to load first', () => {
  test('shows a loading message, not a blank page, and the router has nothing to warn about', async ({
    page,
  }) => {
    const warnings: string[] = []
    page.on('console', (m) => m.type() === 'warning' && warnings.push(m.text()))
    await page.route('**/assets/Stats-*.js', async (route) => {
      await new Promise((resolve) => setTimeout(resolve, 1500))
      await route.continue()
    })
    await page.goto('/stats', { waitUntil: 'commit' })
    await expect(page.getByRole('status')).toHaveText('Loading…')
    await expect(page.getByRole('heading', { name: 'Stats' })).toBeVisible()
    await expect(
      page.getByRole('status', { name: '' }).filter({ hasText: 'Loading…' }),
    ).toHaveCount(0)
    expect(warnings.filter((w) => /HydrateFallback/.test(w))).toEqual([])
  })
})
