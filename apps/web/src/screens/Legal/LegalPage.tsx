import type { ReactNode } from 'react'
import { LEGAL_UPDATED, OPERATOR } from '../../app/operator'
import styles from './Legal.module.css'

export function LegalPage({ title, children }: { title: string; children: ReactNode }) {
  return (
    <article className={styles.page}>
      <header>
        <h1 className={styles.title}>{title}</h1>
        <p className={styles.updated}>Last updated {LEGAL_UPDATED}</p>
      </header>
      {children}
    </article>
  )
}

export function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className={styles.section}>
      <h2 className={styles.h2}>{title}</h2>
      {children}
    </section>
  )
}

export function List({ children }: { children: ReactNode }) {
  return <ul className={styles.list}>{children}</ul>
}

/** The contact address as a link. */
export function Contact() {
  return OPERATOR ? (
    <a href={`mailto:${OPERATOR.email}`}>{OPERATOR.email}</a>
  ) : (
    <>our contact address (to be added here before launch)</>
  )
}
