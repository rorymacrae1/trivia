// Answers that share a title are written "Title (what tells them apart)": "The Lion King (1994)" (ADR-0025).

const QUALIFIER = /\s*\(([^()]*)\)\s*$/

/** The name without its closing brackets: "The Lion King (1994)" gives "The Lion King". */
export const titleOf = (canonical: string): string => canonical.replace(QUALIFIER, '')

/** True when a year is what tells this answer from others with its title. */
export const isToldApartByYear = (canonical: string): boolean =>
  /^\d{4}$/.test((QUALIFIER.exec(canonical)?.[1] ?? '').trim())
