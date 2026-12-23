import { cx } from './cx'
import styles from './StreakFlame.module.css'

/**
 * The streak's flame. Grey while today's Daily is still to play, lit once one is finished; `catching` plays the
 * moment it lights. Decoration: the words beside it give the streak.
 */
export function StreakFlame({ lit, catching = false }: { lit: boolean; catching?: boolean }) {
  return (
    <svg
      className={cx(styles.flame, lit && styles.lit, lit && catching && styles.catching)}
      data-lit={lit}
      data-catching={lit && catching}
      viewBox="0 0 24 24"
      width="24"
      height="24"
      aria-hidden="true"
      focusable="false"
    >
      <path
        className={styles.outer}
        d="M12 2c1 4 6 6 6 12a6 6 0 0 1-12 0c0-2.5 1-4 2-5 .3 1.5 1 2.5 2 3 0-4 .5-7 2-10z"
      />
      <path
        className={styles.inner}
        d="M12 12c.5 2 3 3 3 5.3a3 3 0 0 1-6 0c0-1.3.5-2 1-2.5.2.7.6 1 1 1.2 0-1.5.2-2.8 1-4z"
      />
    </svg>
  )
}
