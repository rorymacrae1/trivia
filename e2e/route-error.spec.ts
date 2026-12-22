import AxeBuilder from '@axe-core/playwright'
import { expect, expectNoHorizontalOverflow, test } from './fixtures'

// A deploy removes the old hashed chunks. A tab opened before it asks for a file that is gone: the app reloads
// once (main.tsx), and if the chunk is still missing the player sees this page, not the router's developer page.
test.describe('A screen whose script cannot be loaded', () => {
  test('shows the app error page with the shell around it, and recovers once the file is back', async ({
    page,
    errors,
  }) => {
    let blocked = true
    await page.route('**/assets/Stats-*.js', (route) =>
      blocked ? route.abort() : route.continue(),
    )
    await page.goto('/stats')

    await expect(page.getByRole('heading', { name: 'A new version is ready' })).toBeVisible()
    await expect(page.getByText(/Hey developer|Unexpected Application Error/i)).toHaveCount(0)
    // The shell stays, so the player can still move around.
    await expect(page.getByRole('link', { name: 'Go home' })).toBeVisible()
    await expect(page.getByRole('navigation').first()).toBeVisible()
    await expectNoHorizontalOverflow(page)
    const results = await new AxeBuilder({ page }).analyze()
    expect(results.violations).toEqual([])

    // The blocked file is the only thing allowed to log: nothing else threw.
    expect(errors.length).toBeGreaterThan(0)
    expect(
      errors.filter((e) => !/Failed to load resource|dynamically imported module/.test(e)),
    ).toEqual([])
    errors.splice(0)

    blocked = false
    await page.getByRole('button', { name: 'Reload' }).click()
    await expect(page.getByRole('heading', { name: 'Stats' })).toBeVisible()
  })
})
