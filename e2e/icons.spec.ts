import { expect, test } from '@playwright/test'

test('no menu icon is cut off at the edge of its box', async ({ page }) => {
  await page.goto('/')
  const nav = page.getByRole('navigation', { name: 'Main' })
  await expect(nav.getByRole('link', { name: 'Play more' })).toBeVisible()

  const cutOff = await nav.locator('svg').evaluateAll((icons) =>
    (icons as SVGSVGElement[]).flatMap((svg) => {
      // getBBox leaves the line's thickness out, and half of it falls outside the path.
      const half = parseFloat(getComputedStyle(svg).strokeWidth) / 2
      const drawn = svg.getBBox()
      const box = svg.viewBox.baseVal
      const fits =
        drawn.x - half >= box.x &&
        drawn.y - half >= box.y &&
        drawn.x + drawn.width + half <= box.x + box.width &&
        drawn.y + drawn.height + half <= box.y + box.height
      return fits ? [] : [svg.closest('a')?.textContent ?? 'unnamed icon']
    }),
  )

  expect(cutOff).toEqual([])
})
