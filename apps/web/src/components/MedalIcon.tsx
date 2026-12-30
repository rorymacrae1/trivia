import { useId } from 'react'
import { MEDAL_TIERS, type MedalId, type MedalTier } from '@t10/domain'
import { categoryDrawing } from './CategoryIcon'

/** Drawings on the 24px grid of the category icons, for the medals that aren't about a category. */
const DRAWINGS: Partial<Record<MedalId, string>> = {
  'top-10-answers': 'M9 6h12M9 12h12M9 18h12M3.5 6H5M3.5 12H5M3.5 18H5',
  'six-for-six': 'M12 3l7.8 4.5v9L12 21l-7.8-4.5v-9zM8.5 12l2.5 2.5 4.5-5',
  dailies:
    'M5 5h14a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2zM3 10h18M8 3v4M16 3v4M8.5 15.5l2.5 2.5 4.5-5',
  'league-wins':
    'M8 4h8v6a4 4 0 0 1-8 0zM8 6H4.5a3.5 3.5 0 0 0 3.8 4M16 6h3.5a3.5 3.5 0 0 1-3.8 4M12 14v4M8.5 20h7',
}

const RING =
  'M48 4a43.75 43.75 0 1 1 0 87.5 43.75 43.75 0 0 1 0-87.5zM48 16.5a31.25 31.25 0 1 0 0 62.5 31.25 31.25 0 0 0 0-62.5z'
const STRANDS = [10, 9, 8, 7, 6, 5, 4, 3, 2, 1] as const

/**
 * Decoration: always beside the medal's name and tier. Its ring is ten strands, and each tier lights two more from the
 * bottom, so a tier can be told without its colour (docs/design/achievement-icons.md).
 */
export function MedalIcon({
  id,
  tier,
  size = 48,
}: {
  id: MedalId
  tier: MedalTier | null
  size?: number
}) {
  const clip = useId()
  const lit = tier === null ? 0 : (MEDAL_TIERS.indexOf(tier) + 1) * 2
  const metal = tier === null ? 'var(--ink-500)' : `var(--medal-${tier})`
  return (
    <svg width={size} height={size} viewBox="0 0 96 96" aria-hidden="true" focusable="false">
      <clipPath id={clip}>
        <path clipRule="evenodd" d={RING} />
      </clipPath>
      <g clipPath={`url(#${clip})`}>
        {STRANDS.map((rung, i) => (
          <path
            key={rung}
            fill={
              rung > lit ? 'var(--medal-unlit)' : tier === 'diamond' ? `var(--rung-${rung})` : metal
            }
            d={`M0 ${(4 + i * 8.9).toFixed(1)}h96v7.4H0z`}
          />
        ))}
      </g>
      <path
        d={DRAWINGS[id] ?? categoryDrawing(id)}
        transform="translate(24.6 24.35) scale(1.95)"
        fill="none"
        stroke={tier === 'diamond' ? 'var(--ink-100)' : metal}
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  )
}
