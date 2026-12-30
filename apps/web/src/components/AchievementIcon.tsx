import { useId } from 'react'
import type { AchievementId } from '@t10/domain'
import { ACHIEVEMENT_ICONS } from './achievementIcons'

const STRANDS = [10, 9, 8, 7, 6, 5, 4, 3, 2, 1] as const

/** Decoration: always beside the achievement's name. Ten coloured strands once earned, a grey outline before. */
export function AchievementIcon({
  id,
  earned,
  size = 48,
}: {
  id: AchievementId
  earned: boolean
  size?: number
}) {
  const clip = useId()
  const shape = ACHIEVEMENT_ICONS[id] as string | undefined
  // The API can be released first, with one this version has no drawing for.
  if (!shape) return null
  return (
    <svg width={size} height={size} viewBox="0 0 96 96" aria-hidden="true" focusable="false">
      {earned ? (
        <>
          <clipPath id={clip}>
            <path clipRule="evenodd" d={shape} />
          </clipPath>
          <g clipPath={`url(#${clip})`}>
            {STRANDS.map((rung, i) => (
              <path
                key={rung}
                fill={`var(--rung-${rung})`}
                d={`M0 ${(4 + i * 8.9).toFixed(1)}h96v7.4H0z`}
              />
            ))}
          </g>
        </>
      ) : (
        <path
          d={shape}
          fill="none"
          stroke="var(--ink-500)"
          strokeWidth="3"
          strokeLinejoin="round"
        />
      )}
    </svg>
  )
}
