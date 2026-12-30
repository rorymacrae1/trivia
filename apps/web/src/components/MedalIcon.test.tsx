import { cleanup, render } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import { MEDALS, type MedalTier } from '@t10/domain'
import { MedalIcon } from './MedalIcon'

afterEach(cleanup)

const draw = (tier: MedalTier | null) => render(<MedalIcon id="film" tier={tier} />).container
const drawing = (svg: Element) => svg.querySelector('path[transform]')?.getAttribute('d')

describe('MedalIcon (ADR-0047)', () => {
  it.each([
    [null, 0],
    ['bronze', 2],
    ['silver', 4],
    ['gold', 6],
    ['platinum', 8],
  ] as const)('%s lights %i of ten strands, from the bottom', (tier, lit) => {
    const fills = [...draw(tier).querySelectorAll('g path')].map((p) => p.getAttribute('fill'))
    expect(fills).toHaveLength(10)
    expect(fills.map((f) => f !== 'var(--medal-unlit)')).toEqual(
      Array.from({ length: 10 }, (_, i) => i >= 10 - lit),
    )
  })

  it("Diamond is all ten in Tengle's own colours", () => {
    expect(draw('diamond').querySelectorAll('path[fill^="var(--rung-"]')).toHaveLength(10)
  })

  it('has a drawing of its own for every medal', () => {
    const { container } = render(
      <>
        {MEDALS.map((m) => (
          <MedalIcon key={m.id} id={m.id} tier={null} />
        ))}
      </>,
    )
    const all = [...container.querySelectorAll('svg')].map(drawing)
    expect(new Set(all).size).toBe(MEDALS.length)
    expect(new Set([...container.querySelectorAll('clipPath')].map((c) => c.id)).size).toBe(
      MEDALS.length,
    )
  })

  it('is decoration, so a screen reader skips it', () => {
    expect(draw('gold').querySelector('svg')).toHaveAttribute('aria-hidden', 'true')
  })
})
