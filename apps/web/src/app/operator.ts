/**
 * Who runs the game and how to reach them, as shown in the privacy notice and the terms. UK GDPR Article 13 needs
 * both. Until the name is filled in, those pages say it is still to come.
 */
export interface Operator {
  /** Null until it is decided; needed before launch. */
  name: string | null
  /** A geographic address, as the E-Commerce Regulations 2002 ask of a business. */
  address: string | null
  email: string
}

export const OPERATOR: Operator = {
  name: 'Rory MacRae',
  address: '33 Gillespie Road, Edinburgh EH13 0NW',
  email: 'tengletrivia@gmail.com',
}

/** Shown on both pages. Change it whenever their meaning changes. */
export const LEGAL_UPDATED = '30 December 2026'
