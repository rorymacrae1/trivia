import { cleanup, render } from '@testing-library/react'
import { readFileSync } from 'node:fs'
import { afterEach, describe, expect, it } from 'vitest'
import { categories } from '../data/categories'
import { CategoryIcon } from './CategoryIcon'

afterEach(cleanup)

const tokens = readFileSync('src/styles/tokens.css', 'utf8')
const drawing = (id: string) =>
  render(<CategoryIcon id={id} />)
    .container.querySelector('path')
    ?.getAttribute('d')

/** WCAG relative luminance of `#rrggbb`. */
function luminance(hex: string): number {
  const [r = 0, g = 0, b = 0] = [1, 3, 5].map((i) => {
    const c = Number.parseInt(hex.slice(i, i + 2), 16) / 255
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4
  })
  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}
const NAVY = luminance('#050919')

describe('category looks', () => {
  it.each(categories.map((c) => c.id))(
    '%s has its own drawing and a colour navy reads on',
    (id) => {
      expect(drawing(id)).not.toBe(drawing('no-such-category'))
      const colour = new RegExp(`--cat-${id}: (#[0-9a-f]{6});`).exec(tokens)?.[1]
      expect(colour).toBeDefined()
      expect((luminance(colour ?? '#000000') + 0.05) / (NAVY + 0.05)).toBeGreaterThan(4.5)
    },
  )

  it('an unknown category still gets a drawing', () => {
    expect(drawing('no-such-category')).toBeTruthy()
  })
})
