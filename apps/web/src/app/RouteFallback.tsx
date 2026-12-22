import styles from './RouteFallback.module.css'

/**
 * What the router shows while the first screen's code and data load, such as a direct visit to /stats. Without it
 * the page is blank until then, and the router warns about the missing element.
 */
export function RouteFallback() {
  return (
    <div className={styles.fallback}>
      <p role="status" className={styles.text}>
        Loading…
      </p>
    </div>
  )
}
