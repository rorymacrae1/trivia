import {
  formatDailyTotal,
  formatShareDate,
  questionPoints,
  SHARE_BRAND,
  type DailySummaryData,
} from '@t10/domain'
import { difficultyLabel } from './roundId'

/** What the share image shows. Scores and points by question only: never an answer, so it spoils nothing. */
export interface ShareCardModel {
  title: string
  date: string
  total: string
  /** e.g. "Top 12%" or "4-day streak"; may be empty. */
  note: string
  rows: {
    level: string
    score: string | null
    /** One per question, in order: the points it won, and what is written under its column. */
    questions: { points: number; label: string }[]
  }[]
}

export function shareCardModel(
  daily: DailySummaryData,
  dateKey: string,
  streak: number,
  topPercent: number | null,
): ShareCardModel {
  const notes = [
    topPercent !== null ? `Top ${topPercent}%` : null,
    streak >= 1 ? `${streak}-day streak` : null,
  ].filter(Boolean)
  return {
    title: `${SHARE_BRAND} · Daily`,
    date: formatShareDate(dateKey),
    total: formatDailyTotal(daily.total, daily.played),
    note: notes.join(' · '),
    rows: daily.rounds.map(({ difficulty, result }) => ({
      level: difficultyLabel(difficulty),
      score: result ? `${result.score} / ${result.maxScore}` : null,
      questions: result
        ? result.records.map((r) => ({ points: r.points, label: questionPoints(r) }))
        : [],
    })),
  }
}

const WIDTH = 1080
const HEIGHT = 1350
const RUNGS = 10

/** The design tokens the card is drawn with, read from the page so the image matches the app. */
function tokens() {
  const css = getComputedStyle(document.documentElement)
  const v = (name: string) => css.getPropertyValue(name).trim()
  return {
    bg: v('--bg'),
    surface: v('--surface'),
    border: v('--border-strong'),
    text: v('--text'),
    muted: v('--text-muted'),
    accent: v('--purple-300'),
    gold: v('--gold-500'),
    rungs: Array.from({ length: RUNGS }, (_, n) => v(`--rung-${n + 1}`)),
    unlit: v('--navy-800'),
    foot: v('--charcoal-500'),
    display: v('--font-display'),
  }
}

/** Draws the card as a 1080 × 1350 px PNG. Null when the browser can't draw one. */
export async function drawShareCard(model: ShareCardModel): Promise<Blob | null> {
  const canvas = document.createElement('canvas')
  canvas.width = WIDTH
  canvas.height = HEIGHT
  const g = canvas.getContext('2d')
  if (!g) return null
  const t = tokens()
  const font = (weight: number, px: number) => `${weight} ${px}px ${t.display}`

  g.fillStyle = t.bg
  g.fillRect(0, 0, WIDTH, HEIGHT)
  const glow = g.createRadialGradient(
    WIDTH * 0.85,
    -WIDTH * 0.1,
    0,
    WIDTH * 0.85,
    -WIDTH * 0.1,
    WIDTH,
  )
  glow.addColorStop(0, 'rgb(124 84 255 / 0.35)')
  glow.addColorStop(1, 'transparent')
  g.fillStyle = glow
  g.fillRect(0, 0, WIDTH, HEIGHT)

  const left = 96
  g.textBaseline = 'alphabetic'
  g.fillStyle = t.accent
  g.font = font(800, 34)
  g.fillText(model.title.toUpperCase(), left, 120)
  g.fillStyle = t.muted
  g.font = font(700, 40)
  g.fillText(model.date, left, 180)

  g.fillStyle = t.gold
  g.font = font(900, 170)
  g.fillText(model.total.split(' ')[0] ?? model.total, left, 360)
  g.fillStyle = t.muted
  g.font = font(700, 40)
  g.fillText(model.total.split(' ').slice(1).join(' '), left, 420)
  if (model.note) g.fillText(model.note, left, 475)

  // One panel per level: its score, then the results screen's columns (`ScoreStacks`), one per question.
  const panel = { left: 72, top: 510, height: 236, gap: 20 }
  const right = WIDTH - panel.left
  const column = { left: 372, width: 88, gap: 14, step: 11, stepGap: 5 }
  model.rows.forEach((row, i) => {
    const top = panel.top + i * (panel.height + panel.gap)
    g.fillStyle = t.surface
    g.strokeStyle = t.border
    g.lineWidth = 2
    g.beginPath()
    g.roundRect(panel.left, top, right - panel.left, panel.height, 28)
    g.fill()
    g.stroke()
    g.textAlign = 'left'
    g.fillStyle = t.text
    g.font = font(800, 44)
    g.fillText(row.level, left, top + 108)
    g.fillStyle = row.score ? t.gold : t.muted
    g.font = font(row.score ? 900 : 700, 44)
    g.fillText(row.score ?? 'Not played', left, top + 164)
    g.textAlign = 'center'
    row.questions.forEach(({ points, label }, q) => {
      const x = column.left + q * (column.width + column.gap)
      const foot = top + 174
      t.rungs.forEach((tone, n) => {
        // A question that won nothing keeps a mark at the foot of its column.
        g.fillStyle = n < points ? tone : n === 0 ? t.foot : t.unlit
        g.beginPath()
        g.roundRect(
          x,
          foot - n * (column.step + column.stepGap) - column.step,
          column.width,
          column.step,
          4,
        )
        g.fill()
      })
      g.fillStyle = points > 0 ? t.text : t.muted
      g.font = font(800, 34)
      g.fillText(label, x + column.width / 2, top + 215)
    })
  })

  g.textAlign = 'left'
  g.fillStyle = t.muted
  g.font = font(700, 32)
  g.fillText(window.location.host, left, HEIGHT - 44)

  return new Promise((resolve) => canvas.toBlob((b) => resolve(b), 'image/png'))
}
