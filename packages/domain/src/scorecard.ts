import {
  challengeLevels,
  challengePath,
  challengeTotal,
  isChallengeOpen,
  parseChallenge,
  type Challenge,
} from './challenge'
import type { Difficulty } from './question'
import type { ScoredRound } from './daily/summary'
import { QUESTIONS_PER_ROUND } from './round/types'

/**
 * The Scorecard (ADR-0043): a white card with a tile for each question. The app draws it on a canvas and the API as a
 * PNG for link previews, so what it looks like is decided here and nowhere else. It never holds an answer.
 */

export interface ScorecardLevel {
  difficulty: Difficulty | 'mixed'
  /** Null when it wasn't played. */
  score: number | null
  /** One per question, in order. Below 0 is what a miss on Hard cost. */
  points: number[]
}

export interface Scorecard {
  date: string
  total: number
  /** Up to two short lines beside the total. Only the tall card has room for them. */
  notes: string[]
  levels: ScorecardLevel[]
}

export const questionValues = (r: Pick<ScoredRound, 'records'>): number[] =>
  r.records.map(({ points, lost }) => (points > 0 || !lost ? points : -lost))

// Links

/** "7", "t" for 10, "x07" for a miss that cost 7. */
const encodePoint = (n: number) =>
  n < 0 ? `x${String(-n).padStart(2, '0')}` : n === 10 ? 't' : `${n}`

const POINT = /[0-9t]|x\d\d/g
const POINTS = /^(?:[0-9t]|x\d\d)+$/

/** A challenge link that also carries the points for each question, which its picture in a chat is drawn from. */
export function scorecardPath(
  dateKey: string,
  levels: readonly { difficulty: Difficulty; score: number; points: readonly number[] }[],
): string {
  const scores = Object.fromEntries(levels.map((l) => [l.difficulty, l.score]))
  const challenge: Challenge = { dateKey, scores }
  const points = challengeLevels(challenge).flatMap((d) => {
    const own = levels.find((l) => l.difficulty === d)?.points ?? []
    return Array.from({ length: QUESTIONS_PER_ROUND }, (_, i) => encodePoint(own[i] ?? 0))
  })
  return `${challengePath(challenge)}/${points.join('')}`
}

/** The link to share these rounds with, or null when there is nothing left to challenge anyone to. */
export function scorecardLink(
  dateKey: string | undefined,
  rounds: readonly { difficulty: Difficulty | 'mixed'; result: ScoredRound | null }[],
  today: string,
): string | null {
  if (!dateKey || !isChallengeOpen(dateKey, today)) return null
  const levels = rounds.flatMap(({ difficulty, result }) =>
    difficulty === 'mixed' || !result
      ? []
      : [{ difficulty, score: result.score, points: questionValues(result) }],
  )
  return levels.some((l) => l.score > 0) ? scorecardPath(dateKey, levels) : null
}

/** Null for anything `scorecardPath` wouldn't have written. */
export function parseScorecard(
  dateKey: string,
  scores: string,
  points: string,
): { challenge: Challenge; levels: ScorecardLevel[]; total: number } | null {
  const challenge = parseChallenge(dateKey, scores)
  if (!challenge || !POINTS.test(points)) return null
  const values = (points.match(POINT) ?? []).map((p) =>
    p === 't' ? 10 : p.startsWith('x') ? -Number(p.slice(1)) : Number(p),
  )
  const difficulties = challengeLevels(challenge)
  if (values.length !== difficulties.length * QUESTIONS_PER_ROUND) return null
  return {
    challenge,
    total: challengeTotal(challenge),
    levels: difficulties.map((difficulty, i) => ({
      difficulty,
      score: challenge.scores[difficulty] ?? 0,
      points: values.slice(i * QUESTIONS_PER_ROUND, (i + 1) * QUESTIONS_PER_ROUND),
    })),
  }
}

// Picture

export type ScorecardShape =
  | {
      kind: 'rect'
      x: number
      y: number
      width: number
      height: number
      radius: number
      fill: string
      stroke?: string
    }
  | {
      kind: 'text'
      x: number
      /** The baseline. */
      y: number
      size: number
      weight: 500 | 700 | 800
      fill: string
      align: 'left' | 'center' | 'right'
      text: string
    }
  /** The app icon. */
  | { kind: 'mark'; x: number; y: number; size: number }

export interface ScorecardDrawing {
  width: number
  height: number
  shapes: ScorecardShape[]
}

/** The colours of the app's tokens (`tokens.css`), which the API can't read. A test keeps the two the same. */
export const SCORECARD_COLOURS = {
  ink: '#0a1030',
  bar: '#b4bcd8',
  rungs: [
    '#4c9bff',
    '#5f8dff',
    '#7681ff',
    '#8f78ff',
    '#ab72f5',
    '#c973d8',
    '#e47cb0',
    '#f58f84',
    '#fda95a',
    '#ffc233',
  ],
} as const
const PAPER = '#ffffff'
const SOFT = '#59617f'
const EMPTY = '#e9ecf6'
const LOST = '#c4243a'

/** The app icon (`public/favicon.svg`), on a 512 grid. */
export const SCORECARD_MARK = {
  size: 512,
  radius: 128,
  ground: '#0d1436',
  bars: [
    { y: 13, fill: '#ffc233' },
    { y: 71, fill: '#f58f84' },
    { y: 399, fill: '#ab72f5' },
    { y: 457, fill: '#4c9bff' },
  ],
  barHeight: 42,
  letter:
    'M170 151h172a10 10 0 0 1 10 10v45a10 10 0 0 1-10 10h-48v135a10 10 0 0 1-10 10h-56a10 10 0 0 1-10-10V216h-48a10 10 0 0 1-10-10v-45a10 10 0 0 1 10-10z',
  letterFill: '#f4f6ff',
} as const

const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1)

interface RowSpec {
  left: number
  tiles: number
  right: number
  gap: number
  /** Height of a tile. */
  height: number
  label: number
  score: number
  tile: number
}

function row(level: ScorecardLevel, y: number, s: RowSpec): ScorecardShape[] {
  const { ink, rungs } = SCORECARD_COLOURS
  const text = { kind: 'text', align: 'left' } as const
  const name = cap(level.difficulty)
  const label: ScorecardShape = {
    ...text,
    x: s.left,
    y: y + s.height * 0.35,
    size: s.label,
    weight: 500,
    fill: SOFT,
    text: name,
  }
  if (level.score === null)
    return [
      label,
      {
        ...text,
        x: s.tiles,
        y: y + s.height * 0.62,
        size: s.label,
        weight: 500,
        fill: SOFT,
        text: 'Not played',
      },
    ]
  const width = (s.right - s.tiles - s.gap * (QUESTIONS_PER_ROUND - 1)) / QUESTIONS_PER_ROUND
  return [
    label,
    {
      ...text,
      x: s.left,
      y: y + s.height * 0.88,
      size: s.score,
      weight: 800,
      fill: ink,
      text: `${level.score}`,
    },
    ...level.points.flatMap((n, i): ScorecardShape[] => {
      const x = s.tiles + i * (width + s.gap)
      return [
        {
          kind: 'rect',
          x: x + 2,
          y: y + 2,
          width: width - 4,
          height: s.height - 4,
          radius: 18,
          fill: n > 0 ? (rungs[n - 1] ?? rungs[9]) : n < 0 ? PAPER : EMPTY,
          ...(n < 0 && { stroke: LOST }),
        },
        {
          kind: 'text',
          x: x + width / 2,
          y: y + s.height / 2 + s.tile * 0.36,
          size: s.tile,
          weight: 700,
          fill: n > 0 ? ink : n < 0 ? LOST : SOFT,
          align: 'center',
          // A miss that took the points on Hard is a red 0: a minus reads as a penalty.
          text: `${Math.max(0, n)}`,
        },
      ]
    }),
  ]
}

/** `tall` is for saving and posting; `wide` is the shape chat apps show for a link. */
export function drawScorecard(card: Scorecard, shape: 'tall' | 'wide'): ScorecardDrawing {
  const { ink, bar } = SCORECARD_COLOURS
  const total = `${card.total}`
  const wide = shape === 'wide'
  const width = wide ? 1200 : 1080
  const pad = wide ? 64 : 84
  const right = width - pad
  const text = (
    x: number,
    y: number,
    size: number,
    weight: 500 | 700 | 800,
    fill: string,
    s: string,
    align: 'left' | 'right' = 'left',
  ): ScorecardShape => ({ kind: 'text', x, y, size, weight, fill, align, text: s })
  const foot = (height: number, band: number): ScorecardShape[] => [
    { kind: 'rect', x: 0, y: height - band, width, height: band, radius: 0, fill: ink },
    text(pad, height - band / 2 + 14, 38, 500, bar, 'Can you beat it?'),
    text(right, height - band / 2 + 14, 38, 700, PAPER, 'www.tengle.app', 'right'),
  ]
  const paper = (height: number): ScorecardShape => ({
    kind: 'rect',
    x: 0,
    y: 0,
    width,
    height,
    radius: 0,
    fill: PAPER,
  })

  if (wide) {
    const height = 630
    const spec = {
      left: 508,
      tiles: 660,
      right,
      gap: 10,
      height: 100,
      label: 34,
      score: 50,
      tile: 38,
    }
    const step = 142
    const rowsHeight = (card.levels.length - 1) * step + spec.height
    const top = (height - 100 - rowsHeight) / 2
    return {
      width,
      height,
      shapes: [
        paper(height),
        { kind: 'mark', x: pad, y: 58, size: 68 },
        text(pad + 86, 107, 44, 800, ink, 'Tengle'),
        text(pad - 8, 374, total.length > 2 ? 216 : 270, 800, ink, total),
        text(pad, 456, 36, 500, SOFT, card.date),
        ...card.levels.flatMap((l, i) => row(l, top + i * step, spec)),
        ...foot(height, 100),
      ],
    }
  }

  const step = 176
  const top = 640
  const height = top + card.levels.length * step + 182
  const spec = {
    left: pad,
    tiles: 336,
    right,
    gap: 14,
    height: 120,
    label: 42,
    score: 62,
    tile: 46,
  }
  const [first, second] = card.notes
  return {
    width,
    height,
    shapes: [
      paper(height),
      { kind: 'mark', x: pad, y: 78, size: 84 },
      text(pad + 108, 137, 52, 800, ink, 'Tengle'),
      text(right, 135, 38, 500, SOFT, card.date, 'right'),
      text(pad - 10, 510, total.length > 2 ? 270 : 330, 800, ink, total),
      ...(first ? [text(right, second ? 446 : 506, 46, 700, ink, first, 'right')] : []),
      ...(second ? [text(right, 506, 40, 500, SOFT, second, 'right')] : []),
      ...card.levels.flatMap((l, i) => row(l, top + i * step, spec)),
      ...foot(height, 142),
    ],
  }
}
