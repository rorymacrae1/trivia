import { formatDailyTotal, formatShareDate, SHARE_BRAND, type DailySummaryData } from '@t10/domain'
import { difficultyLabel } from './roundId'

/** What the share image shows. Scores and hit patterns only: never an answer, so it spoils nothing. */
export interface ShareCardModel {
  title: string
  date: string
  total: string
  /** e.g. "Top 12%" or "4-day streak"; may be empty. */
  note: string
  rows: { level: string; score: string | null; hits: boolean[] }[]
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
      hits: result ? result.records.map((r) => r.points > 0) : [],
    })),
  }
}

const SIZE = 1080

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
    off: v('--charcoal-600'),
    display: v('--font-display'),
  }
}

/** Draws the card as a 1080 px square PNG. Null when the browser can't draw one. */
export async function drawShareCard(model: ShareCardModel): Promise<Blob | null> {
  const canvas = document.createElement('canvas')
  canvas.width = SIZE
  canvas.height = SIZE
  const g = canvas.getContext('2d')
  if (!g) return null
  const t = tokens()
  const font = (weight: number, px: number) => `${weight} ${px}px ${t.display}`

  g.fillStyle = t.bg
  g.fillRect(0, 0, SIZE, SIZE)
  const glow = g.createRadialGradient(SIZE * 0.85, -SIZE * 0.1, 0, SIZE * 0.85, -SIZE * 0.1, SIZE)
  glow.addColorStop(0, 'rgb(124 84 255 / 0.35)')
  glow.addColorStop(1, 'transparent')
  g.fillStyle = glow
  g.fillRect(0, 0, SIZE, SIZE)

  const left = 96
  g.textBaseline = 'alphabetic'
  g.fillStyle = t.accent
  g.font = font(800, 34)
  g.fillText(model.title.toUpperCase(), left, 150)
  g.fillStyle = t.muted
  g.font = font(700, 40)
  g.fillText(model.date, left, 210)

  g.fillStyle = t.gold
  g.font = font(900, 170)
  g.fillText(model.total.split(' ')[0] ?? model.total, left, 400)
  g.fillStyle = t.muted
  g.font = font(700, 40)
  g.fillText(model.total.split(' ').slice(1).join(' '), left, 460)
  if (model.note) g.fillText(model.note, left, 515)

  model.rows.forEach((row, i) => {
    const y = 620 + i * 140
    g.fillStyle = t.surface
    g.strokeStyle = t.border
    g.lineWidth = 2
    g.beginPath()
    g.roundRect(left - 24, y - 70, SIZE - 2 * (left - 24), 112, 28)
    g.fill()
    g.stroke()
    g.fillStyle = t.text
    g.font = font(800, 44)
    g.fillText(row.level, left, y)
    g.fillStyle = row.score ? t.gold : t.muted
    g.font = font(row.score ? 900 : 700, 44)
    g.fillText(row.score ?? 'Not played', left + 230, y)
    row.hits.forEach((hit, j) => {
      g.fillStyle = hit ? t.gold : t.off
      g.beginPath()
      g.arc(SIZE - left - 30 - (row.hits.length - 1 - j) * 56, y - 14, 18, 0, Math.PI * 2)
      g.fill()
    })
  })

  g.fillStyle = t.muted
  g.font = font(700, 32)
  g.fillText(window.location.host, left, SIZE - 70)

  return new Promise((resolve) => canvas.toBlob((b) => resolve(b), 'image/png'))
}
