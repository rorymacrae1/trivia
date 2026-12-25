/**
 * What the player typed that got a suggestion instead of a score (ADR-0033). Typing the same again means "that is
 * what I meant", so it is scored.
 */
export class UnscoredAnswers {
  private readonly seen = new Set<string>()

  private key(position: number, text: string) {
    return `${position}:${text.trim().toLowerCase()}`
  }

  add(position: number, text: string) {
    this.seen.add(this.key(position, text))
  }

  has(position: number, text: string) {
    return this.seen.has(this.key(position, text))
  }
}
