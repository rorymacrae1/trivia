import { closestAnswer, matchAnswer, normalize, suggestAnswer, type Question } from '@t10/domain'

/** A row of `missed-answers.sql`. */
export interface MissedRow {
  questionId: string
  typed: string
  players: number
}

export interface MissedQuestion {
  questionId: string
  prompt: string
  /** `closest` is null when it looks like nothing on the list: a popular wrong guess, or a wording we never thought of. */
  misses: { typed: string; players: number; closest: string | null }[]
}

export interface MissedAnswers {
  questions: MissedQuestion[]
  /** Wrong answers that the game now accepts or asks about. */
  handled: number
  /** Typed by one player and close to nothing. Never shown: it could be anything, a name included. */
  hidden: number
}

/** A longer answer from one player could be a message, not an answer. */
const MAX_LONE_WORDS = 8

/**
 * The wrong answers worth reading (ADR-0033): close to a right one, or typed by at least two players. Each is matched
 * again with today's rules and wordings, so an answer leaves the list once it is dealt with.
 */
export function missedAnswers(
  rows: readonly MissedRow[],
  questions: readonly Question[],
): MissedAnswers {
  const byId = new Map(questions.map((q) => [q.id, q]))
  const found = new Map<string, MissedQuestion>()
  let handled = 0
  let hidden = 0
  for (const { questionId, typed, players } of rows) {
    const question = byId.get(questionId)
    if (!question) continue
    if (matchAnswer(typed, question).kind !== 'none' || suggestAnswer(typed, question)) {
      handled++
      continue
    }
    const closest = closestAnswer(typed, question)
    const tooLong = normalize(typed).split(' ').length > MAX_LONE_WORDS
    if (players < 2 && (!closest || tooLong)) {
      hidden++
      continue
    }
    const entry = found.get(questionId) ?? { questionId, prompt: question.prompt, misses: [] }
    entry.misses.push({ typed, players, closest })
    found.set(questionId, entry)
  }
  // Nearly right first, then the ones most players typed.
  const order = (a: MissedQuestion['misses'][number], b: MissedQuestion['misses'][number]) =>
    Number(b.closest !== null) - Number(a.closest !== null) || b.players - a.players
  const result = [...found.values()]
  for (const q of result) q.misses.sort(order)
  result.sort((a, b) => {
    const [x, y] = [a.misses[0], b.misses[0]]
    return x && y ? order(x, y) : 0
  })
  return { questions: result, handled, hidden }
}

const people = (n: number) => (n === 1 ? '1 player' : `${n} players`)

export function formatMissedAnswers({ questions, handled, hidden }: MissedAnswers): string {
  const lines = ['Nearly right: wrong answers from the last four weeks', '']
  if (questions.length === 0) lines.push('Nothing to look at.', '')
  for (const q of questions) {
    lines.push(`${q.prompt} [${q.questionId}]`)
    for (const m of q.misses)
      lines.push(
        `  ${m.typed} · ${people(m.players)}${m.closest ? ` · close to ${m.closest}` : ''}`,
      )
    lines.push('')
  }
  lines.push(
    `Now accepted or asked about: ${handled}.`,
    `Not shown (one player, close to nothing): ${hidden}.`,
  )
  return lines.join('\n')
}
