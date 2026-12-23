/** True when the player asked their system for less motion; the countdown is then left out. */
export function prefersReducedMotion(): boolean {
  return typeof window.matchMedia === 'function'
    ? window.matchMedia('(prefers-reduced-motion: reduce)').matches
    : false
}

/** No staged reveals: the player asked for less motion, or a test browser is driving the page. */
export function prefersInstantReveal(): boolean {
  return navigator.webdriver || prefersReducedMotion()
}
