import { Link } from 'react-router'
import styles from './Logo.module.css'

export function Logo() {
  return (
    <Link to="/" className={styles.logo}>
      <span className={styles.mark} aria-hidden="true">
        10
      </span>
      <span className={styles.word}>
        <span className={styles.keep}>Top 10</span> Trivia
      </span>
    </Link>
  )
}
