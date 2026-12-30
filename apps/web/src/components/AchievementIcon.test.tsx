import { cleanup, render } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import { ACHIEVEMENTS, type AchievementId } from '@t10/domain'
import { AchievementIcon } from './AchievementIcon'
import { ACHIEVEMENT_ICONS } from './achievementIcons'

afterEach(cleanup)

const draw = (id: AchievementId, earned: boolean) =>
  render(<AchievementIcon id={id} earned={earned} />).container

describe('AchievementIcon', () => {
  it('has a drawing of its own for every achievement', () => {
    expect(Object.keys(ACHIEVEMENT_ICONS).sort()).toEqual(ACHIEVEMENTS.map((a) => a.id).sort())
    expect(new Set(Object.values(ACHIEVEMENT_ICONS)).size).toBe(ACHIEVEMENTS.length)
  })

  it('is ten coloured strands once earned, and one outline before', () => {
    expect(draw('ten-pointer', true).querySelectorAll('path[fill^="var(--rung-"]')).toHaveLength(10)
    cleanup()
    const outline = draw('ten-pointer', false)
    expect(outline.querySelectorAll('path')).toHaveLength(1)
    expect(outline.querySelector('path')).toHaveAttribute('fill', 'none')
  })

  it('is decoration, so a screen reader skips it', () => {
    expect(draw('on-a-roll', true).querySelector('svg')).toHaveAttribute('aria-hidden', 'true')
  })

  it('the same icon twice on a page never shares a clip', () => {
    const { container } = render(
      <>
        <AchievementIcon id="regular" earned />
        <AchievementIcon id="regular" earned />
      </>,
    )
    const ids = [...container.querySelectorAll('clipPath')].map((c) => c.id)
    expect(new Set(ids).size).toBe(2)
    for (const id of ids)
      expect(container.querySelector(`[clip-path="url(#${id})"]`)).not.toBeNull()
  })

  it('draws nothing for one this version does not know', () => {
    expect(draw('from-the-future' as AchievementId, true)).toBeEmptyDOMElement()
  })
})
