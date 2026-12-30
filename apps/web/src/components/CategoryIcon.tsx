import type { CSSProperties } from 'react'
import styles from './CategoryIcon.module.css'

const CIRCLE = 'M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0z'

/** One 24px line drawing per category id (`packages/content/src/categories.ts`). */
const PATHS: Record<string, string> = {
  geography: `${CIRCLE}M3 12h18M12 3c3 3 4 6 4 9s-1 6-4 9c-3-3-4-6-4-9s1-6 4-9z`,
  science: 'M9 3h6M10 3v6l-5 9a2 2 0 0 0 2 3h10a2 2 0 0 0 2-3l-5-9V3M7.5 15h9',
  history: 'M3 21h18M4 9h16l-8-6zM6 9v9M10 9v9M14 9v9M18 9v9M4 18h16',
  film: 'M3 10h18v10H3zM3 10l-.5-3.5L20 3l.7 3.4zM8 5.4l2 3.2M13.5 4.300l2 3.2',
  sport: `${CIRCLE}M12 8l4 3-1.5 4.5h-5L8 11zM12 3v5M16 11l4.6-1.600M14.5 15.500l3 3.700M9.5 15.500l-3 3.700M8 11 3.4 9.4`,
  music: 'M10 18a3 3 0 1 1-6 0 3 3 0 0 1 6 0zM21 16a3 3 0 1 1-6 0 3 3 0 0 1 6 0zM10 18V6l11-2v12',
  literature:
    'M12 6c-3-2-6-2-9-1.500V19c3-.5 6-.5 9 1.5 3-2 6-2 9-1.500V4.500C18 4 15 4 12 6zM12 6v14.5',
  television: 'M5 8h14a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-8a2 2 0 0 1 2-2zM8 3l4 5 4-5',
  'food-drink': 'M6 3v6a2.5 2.5 0 0 0 5 0V3M8.5 3v18M17 21v-7M17 14c-3 0-3-11 0-11z',
  nature: 'M5 19C4 9 10 4 20 4c0 10-5 16-15 15zM4 21c2-5 5-8 10-11',
  art: 'M12 3a9 9 0 1 0 0 18c2 0 2-2 1-3s0-3 2-3h3c2 0 3-1 3-3 0-5-4-9-9-9zM7.5 12h.01M9.5 7.500h.01M14.5 7.500h.01',
  technology:
    'M8 6h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2zM10 10h4v4h-4zM9 6V3M15 6V3M9 21v-3M15 21v-3M6 9H3M6 15H3M21 9h-3M21 15h-3',
  'business-economics': 'M4 21v-7h4v7M10 21V9h4v12M16 21V4h4v17M3 21h18',
}

/** A new category works without a drawing or a colour: it gets this one and `--cat-other`. */
const OTHER = 'M12 3l2.7 5.8 6.3.8-4.6 4.3 1.2 6.200L12 17l-5.6 3.1 1.2-6.200L3 9.600l6.3-.800z'

/** The drawing alone, on the 24px grid, for something that sets it in a frame of its own. */
export const categoryDrawing = (id: string): string => PATHS[id] ?? OTHER

/** Sets `--cat`, the category's colour, for everything inside. */
export const categoryColour = (id: string): CSSProperties =>
  ({ '--cat': `var(--cat-${id}, var(--cat-other))` }) as CSSProperties

/** Decoration: always beside the category's name. */
export function CategoryIcon({ id, size = 20 }: { id: string; size?: number }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
    >
      <path d={categoryDrawing(id)} />
    </svg>
  )
}

/** The icon on a small square of its colour, for lists on a dark card. */
export function CategoryBadge({ id }: { id: string }) {
  return (
    <span className={styles.badge} style={categoryColour(id)}>
      <CategoryIcon id={id} size={16} />
    </span>
  )
}
