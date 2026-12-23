/**
 * Who runs the game and how to reach them, as shown in the privacy notice and the terms. UK GDPR Article 13 needs
 * both. Until they are filled in, those pages say the details are still to come.
 */
export interface Operator {
  name: string
  email: string
}

export const OPERATOR: Operator | null = null as Operator | null

/** Shown on both pages. Change it whenever their meaning changes. */
export const LEGAL_UPDATED = '23 December 2026'
