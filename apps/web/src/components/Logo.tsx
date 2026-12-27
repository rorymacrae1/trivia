import { Link } from 'react-router'
import styles from './Logo.module.css'

/** The app icon (`public/favicon.svg`): a T between the ranks. */
function Mark() {
  return (
    <svg className={styles.mark} viewBox="0 0 512 512" aria-hidden="true" focusable="false">
      <path className={styles.first} d="M0 13h512v42H0z" />
      <path className={styles.second} d="M0 71h512v42H0z" />
      <path className={styles.third} d="M0 399h512v42H0z" />
      <path className={styles.fourth} d="M0 457h512v42H0z" />
      <path
        className={styles.letter}
        d="M170 151h172a10 10 0 0 1 10 10v45a10 10 0 0 1-10 10h-48v135a10 10 0 0 1-10 10h-56a10 10 0 0 1-10-10V216h-48a10 10 0 0 1-10-10v-45a10 10 0 0 1 10-10z"
      />
    </svg>
  )
}

export function Logo() {
  return (
    <Link to="/" className={styles.logo}>
      <Mark />
      <span className={styles.word}>Tengle</span>
    </Link>
  )
}
