import {
  dailyKeyFromInstant,
  drawScorecard,
  formatShareDate,
  questionValues,
  SCORECARD_MARK as MARK,
  shareNotes,
  type DailySummaryData,
  type RoundResult,
  type Scorecard,
  type ScorecardShape,
} from '@t10/domain'

interface Placing {
  topPercent: number | null
  isToday: boolean
}

export function dayScorecard(
  daily: DailySummaryData,
  dateKey: string,
  streak: number,
  placing: Placing,
): Scorecard {
  return {
    date: formatShareDate(dateKey),
    total: daily.total,
    notes: shareNotes({ ...placing, streak }),
    levels: daily.rounds.map(({ difficulty, result }) => ({
      difficulty,
      score: result?.score ?? null,
      points: result ? questionValues(result) : [],
    })),
  }
}

export function roundScorecard(result: RoundResult, placing: Placing): Scorecard {
  return {
    date: formatShareDate(result.dateKey ?? dailyKeyFromInstant(result.finishedAt)),
    total: result.score,
    notes: [
      ...shareNotes(placing),
      ...(result.mode === 'catchup' ? ['Catch-up'] : []),
      ...(result.timing === 'relaxed' ? ['Untimed'] : []),
    ],
    levels: [
      { difficulty: result.difficulty, score: result.score, points: questionValues(result) },
    ],
  }
}

function paint(g: CanvasRenderingContext2D, s: ScorecardShape, font: string): void {
  if (s.kind === 'rect') {
    g.beginPath()
    g.roundRect(s.x, s.y, s.width, s.height, s.radius)
    g.fillStyle = s.fill
    g.fill()
    if (!s.stroke) return
    g.strokeStyle = s.stroke
    g.lineWidth = 4
    g.stroke()
    return
  }
  if (s.kind === 'text') {
    g.font = `${s.weight} ${s.size}px ${font}`
    g.textAlign = s.align
    g.fillStyle = s.fill
    g.fillText(s.text, s.x, s.y)
    return
  }
  g.save()
  g.translate(s.x, s.y)
  g.scale(s.size / MARK.size, s.size / MARK.size)
  g.beginPath()
  g.roundRect(0, 0, MARK.size, MARK.size, MARK.radius)
  g.clip()
  g.fillStyle = MARK.ground
  g.fillRect(0, 0, MARK.size, MARK.size)
  for (const b of MARK.bars) {
    g.fillStyle = b.fill
    g.fillRect(0, b.y, MARK.size, MARK.barHeight)
  }
  g.fillStyle = MARK.letterFill
  g.fill(new Path2D(MARK.letter))
  g.restore()
}

/** False when the browser can't draw it. */
export function paintScorecard(
  canvas: HTMLCanvasElement,
  card: Scorecard,
  shape: 'tall' | 'wide',
): boolean {
  const { width, height, shapes } = drawScorecard(card, shape)
  canvas.width = width
  canvas.height = height
  const g = canvas.getContext('2d')
  if (!g) return false
  const font = getComputedStyle(document.documentElement).getPropertyValue('--font-display').trim()
  for (const s of shapes) paint(g, s, font || 'sans-serif')
  return true
}

/** The tall card as a PNG. Null when the browser can't make one. */
export function scorecardPng(card: Scorecard): Promise<Blob | null> {
  const canvas = document.createElement('canvas')
  if (!paintScorecard(canvas, card, 'tall')) return Promise.resolve(null)
  return new Promise((resolve) => canvas.toBlob(resolve, 'image/png'))
}
