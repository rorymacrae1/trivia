export type Difficulty = 'easy' | 'medium' | 'hard'

export const DIFFICULTIES: readonly Difficulty[] = ['easy', 'medium', 'hard']

export interface Category {
  id: string
  label: string
  /** Questions per difficulty. Mock: M2a seed target is 2 per difficulty per category. */
  perDifficulty: number
}

export const categories: readonly Category[] = [
  { id: 'geography', label: 'Geography', perDifficulty: 2 },
  { id: 'science', label: 'Science', perDifficulty: 2 },
  { id: 'history', label: 'History', perDifficulty: 2 },
  { id: 'film', label: 'Film', perDifficulty: 2 },
  { id: 'sport', label: 'Sport', perDifficulty: 2 },
  { id: 'music', label: 'Music', perDifficulty: 2 },
  { id: 'literature', label: 'Literature', perDifficulty: 2 },
  { id: 'television', label: 'Television', perDifficulty: 2 },
  { id: 'food-drink', label: 'Food and drink', perDifficulty: 2 },
  { id: 'nature', label: 'Nature', perDifficulty: 2 },
  { id: 'art', label: 'Art', perDifficulty: 2 },
  { id: 'technology', label: 'Technology', perDifficulty: 2 },
  { id: 'business-economics', label: 'Business and economics', perDifficulty: 2 },
]
