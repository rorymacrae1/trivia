/**
 * The ten strands as one flat cable with a loop in it (OfflinePanel). They stay side by side all the way round, so it
 * reads as one shape and not a scribble. Sparks set off from the left, reach the loop and bounce. Now and then the
 * cable pulls, the loop tightens, and it springs back. Once the connection returns the loop pulls out for good and
 * the sparks run all the way across.
 */

/** The strands try to pull straight this often, by themselves. */
export const TUG_EVERY_MS = 5200
const SPARK_EVERY_MS = 900
const SPARK_MS = 620
const BOUNCE_MS = 380
const LOOP_POINTS = 120

export interface KnotScene {
  width: number
  height: number
  /** Since the scene began. */
  ms: number
  /** Since the last tug. Infinity: none. */
  tug: number
  /** Since the connection came back. Null while there is none. */
  back: number | null
  colours: readonly string[]
  /** The colour of the sparks. */
  spark: string
  /** What is behind the cable. */
  surface: string
}

const clamp = (n: number) => Math.min(1, Math.max(0, n))
const smooth = (n: number) => clamp(n) ** 2 * (3 - 2 * clamp(n))

/** How far a tug has pulled the loop in, 0 to 1: a strain, a pause at the limit, then it eases back. */
export function pulled(ms: number): number {
  if (ms < 0 || ms === Infinity) return 0
  if (ms < 900) return 0.36 * smooth(ms / 700)
  const s = (ms - 900) / 1000
  return 0.36 * Math.exp(-4 * s) * Math.cos(9 * s)
}

/** How big the loop is: 1 at rest, 0 pulled out straight. */
export function looped({ tug, back }: Pick<KnotScene, 'tug' | 'back'>): number {
  const now = 1 - pulled(tug)
  return back === null ? now : now * (1 - smooth(back / 520))
}

interface Point {
  x: number
  y: number
  /** Across the cable, where the strands lie side by side: a unit vector and how close together they are. */
  nx: number
  ny: number
  close: number
}

/** The middle of the cable, from the left edge to the right one. */
function cable(width: number, height: number, loop: number, sway: number): Point[] {
  const reach = height * 1.05
  const radius = height * 0.36 * loop
  const lean = radius * 0.14 * Math.sin(sway)
  const at = (d: number) => {
    const turn = Math.PI * 2 * smooth((d + reach) / (2 * reach))
    const lift = (1 - Math.cos(turn)) / 2
    return {
      x: width / 2 + d + radius * 1.7 * Math.sin(turn) + lean * lift,
      // Dips first, so the loop sits in the middle of the panel.
      y:
        height / 2 +
        radius * (0.98 * Math.sin(Math.PI * clamp((d + reach) / (2 * reach))) ** 2 - 2 * lift),
      lift,
    }
  }
  const points: Point[] = []
  for (let p = 0; p <= LOOP_POINTS; p++) {
    const d = -reach + (2 * reach * p) / LOOP_POINTS
    const [a, b, c] = [at(d - 0.5), at(d), at(d + 0.5)]
    const [dx, dy] = [c.x - a.x, c.y - a.y]
    const length = Math.hypot(dx, dy) || 1
    const near = Math.sin(Math.PI * (p / LOOP_POINTS)) ** 2
    points.push({
      x: b.x,
      y: b.y,
      nx: -dy / length,
      ny: dx / length,
      close: 1 - 0.72 * near * Math.min(1, loop * 2.5),
    })
  }
  return points
}

export function drawKnot(ctx: CanvasRenderingContext2D, scene: KnotScene): void {
  const { width, height, ms, back, colours, spark, surface } = scene
  const count = colours.length
  const middle = (count - 1) / 2
  const gap = height * 0.066
  const thick = height * 0.036
  const restOf = (i: number) => height / 2 + (i - middle) * gap

  // Where each spark is: strand by strand in a mixed order, so they don't march.
  const edge = Math.max(width * 0.1, width / 2 - height * 0.95)
  const sparks: { strand: number; x: number; alpha: number }[] = []
  let nudge = 0
  if (back === null) {
    const n = Math.floor(ms / SPARK_EVERY_MS)
    for (const i of [n, n - 1]) {
      if (i < 0) continue
      const strand = (i * 7 + 3) % count
      const age = ms - i * SPARK_EVERY_MS
      const hit = age - SPARK_MS
      if (hit < 0) sparks.push({ strand, x: edge * (age / SPARK_MS) ** 1.4, alpha: 1 })
      else {
        nudge += 0.03 * Math.exp(-hit / 160) * Math.sin(hit / 45)
        if (hit < BOUNCE_MS) {
          const t = hit / BOUNCE_MS
          sparks.push({ strand, x: edge - edge * 0.45 * (1 - (1 - t) ** 2), alpha: 1 - t })
        }
      }
    }
  } else {
    colours.forEach((_, strand) => {
      const t = (back - 420 - strand * 45) / 620
      if (t > 0 && t < 1) sparks.push({ strand, x: width * t, alpha: 1 })
    })
  }

  ctx.clearRect(0, 0, width, height)
  ctx.lineCap = 'round'
  ctx.lineJoin = 'round'

  const loop = looped(scene)
  const points = cable(width, height, loop + loop * nudge, ms / 1300)
  const strands = (part: readonly Point[], from: number | null, to: number | null) =>
    colours.forEach((colour, i) => {
      const off = (i - middle) * gap
      ctx.beginPath()
      if (from !== null) ctx.moveTo(from, restOf(i))
      for (const p of part) ctx.lineTo(p.x + p.nx * off * p.close, p.y + p.ny * off * p.close)
      if (to !== null) ctx.lineTo(to, restOf(i))
      ctx.strokeStyle = colour
      ctx.lineWidth = thick * (loop > 0 ? 1 - 0.36 * Math.min(1, loop * 2.5) : 1)
      ctx.stroke()
    })

  // The far side first. The near side crosses over it, with a margin so the crossing is easy to read.
  const top = LOOP_POINTS / 2
  strands(points.slice(0, top + 1), -thick, null)
  if (loop > 0.02) {
    const near = points.slice(top)
    const side = (sign: 1 | -1) => (p: Point) => {
      const off = sign * (middle * gap * p.close + thick * 1.5)
      return [p.x + p.nx * off, p.y + p.ny * off] as const
    }
    ctx.beginPath()
    for (const [x, y] of [...near.map(side(1)), ...near.map(side(-1)).reverse()]) ctx.lineTo(x, y)
    ctx.fillStyle = surface
    ctx.fill()
  }
  strands(points.slice(top), null, width + thick)

  for (const { strand, x, alpha } of sparks) {
    ctx.beginPath()
    ctx.moveTo(x - thick * 2.2, restOf(strand))
    ctx.lineTo(x, restOf(strand))
    ctx.globalAlpha = alpha
    ctx.strokeStyle = spark
    ctx.lineWidth = thick * 1.25
    ctx.stroke()
  }
  ctx.globalAlpha = 1
}
