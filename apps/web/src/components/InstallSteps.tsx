import { HomeScreenNote } from './HomeScreenNote'
import styles from './InstallSteps.module.css'

/** Adding the app by hand on iPhone and iPad, where a page can't open an install prompt. */
export function InstallSteps() {
  return (
    <>
      <ol className={styles.steps}>
        <li>
          Tap <strong>Share</strong>. If you can't see it, tap the three dots by the address bar
          first.
        </li>
        <li>
          Scroll down and tap <strong>Add to Home Screen</strong>.
        </li>
        <li>
          Tap <strong>Add</strong>.
        </li>
      </ol>
      <p className={styles.note}>
        <HomeScreenNote />
      </p>
    </>
  )
}
