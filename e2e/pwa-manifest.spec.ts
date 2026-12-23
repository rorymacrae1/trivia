import { expect, test } from './fixtures'

interface Manifest {
  id: string
  start_url: string
  scope: string
  display: string
  theme_color: string
  icons: { src: string; sizes: string; type: string; purpose: string }[]
}

test.describe('The web app manifest', () => {
  test('is linked, describes a standalone app, and every icon is the size it claims', async ({
    page,
  }) => {
    await page.goto('/')
    const href = await page.locator('link[rel="manifest"]').getAttribute('href')
    const response = await page.request.get(href ?? '')
    expect(response.headers()['content-type']).toContain('application/manifest+json')

    const manifest = (await response.json()) as Manifest
    expect(manifest).toMatchObject({
      id: '/',
      start_url: '/',
      scope: '/',
      display: 'standalone',
    })
    // The browser's own bar and the installed app's title bar must match.
    await expect(page.locator('meta[name="theme-color"]')).toHaveAttribute(
      'content',
      manifest.theme_color,
    )
    expect(manifest.icons.map((i) => `${i.purpose} ${i.sizes}`).sort()).toEqual([
      'any 192x192',
      'any 512x512',
      'maskable 192x192',
      'maskable 512x512',
    ])
    for (const icon of manifest.icons) {
      const size = await page.evaluate(async (src) => {
        const img = new Image()
        img.src = src
        await img.decode()
        return `${img.naturalWidth}x${img.naturalHeight}`
      }, icon.src)
      expect(size, icon.src).toBe(icon.sizes)
    }
  })

  test('has nothing Chromium objects to when it checks whether the app can be installed', async ({
    page,
  }) => {
    await page.goto('/')
    const cdp = await page.context().newCDPSession(page)
    const parsed = await cdp.send('Page.getAppManifest')
    expect(parsed.url).toMatch(/\/manifest\.webmanifest$/)
    expect(parsed.errors).toEqual([])
    const { installabilityErrors } = await cdp.send('Page.getInstallabilityErrors')
    // Playwright's contexts are incognito, which is the one reason Chromium may give here.
    expect(
      installabilityErrors.map((e) => e.errorId).filter((id) => id !== 'in-incognito'),
    ).toEqual([])
  })
})
