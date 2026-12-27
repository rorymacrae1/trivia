/**
 * The ten strands as a cable with a knot in the middle (OfflinePanel). Sparks set off from the left, hit the knot and
 * bounce. Now and then the strands pull, nearly come straight, and spring back. Once the connection returns the knot
 * pulls out for good and the sparks run all the way across.
 */

/** The strands try to pull straight this often, by themselves. */
export const TUG_EVERY_MS = 5200
const SPARK_EVERY_MS = 900
const SPARK_MS = 620
const BOUNCE_MS = 380
const KNOT_POINTS = 110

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
}

const clamp = (n: number) => Math.min(1, Math.max(0, n))
const smooth = (n: number) => clamp(n) ** 2 * (3 - 2 * clamp(n))

/** How far a tug has pulled the knot out, 0 to 1: a strain, a tremble at the limit, then it springs back. */
export function pulled(ms: number): number {
  if (ms < 0 || ms === Infinity) return 0
  if (ms < 700) return 0.68 * smooth(ms / 520) + (ms > 420 ? 0.025 * Math.sin(ms / 14) : 0)
  const s = (ms - 700) / 1000
  return 0.68 * Math.exp(-5 * s) * Math.cos(15 * s)
}

/** How tangled a strand is: 1 knotted, 0 straight. */
export function tangled(scene: Pick<KnotScene, 'tug' | 'back'>, strand: number): number {
  const now = 1 - pulled(scene.tug)
  if (scene.back === null) return now
  const s = (scene.back - strand * 22) / 1000
  return s <= 0 ? now : now * Math.exp(-8 * s) * Math.cos(11 * s)
}

export function drawKnot(ctx: CanvasRenderingContext2D, scene: KnotScene): void {
  const { width, height, ms, back, colours, spark } = scene
  const middle = (colours.length - 1) / 2
  const gap = height * 0.066
  const sway = ms / 1100
  const count = colours.length

  // Where each spark is: strand by strand in a mixed order, so they don't march.
  const edge = Math.max(width * 0.1, width / 2 - height * 0.62)
  const sparks: { strand: number; x: number; alpha: number }[] = []
  const kicks = colours.map(() => 0)
  if (back === null) {
    const n = Math.floor(ms / SPARK_EVERY_MS)
    for (const i of [n, n - 1]) {
      if (i < 0) continue
      const strand = (i * 7 + 3) % count
      const age = ms - i * SPARK_EVERY_MS
      const hit = age - SPARK_MS
      if (hit < 0) sparks.push({ strand, x: edge * (age / SPARK_MS) ** 1.4, alpha: 1 })
      else {
        kicks[strand] = 0.22 * Math.exp(-hit / 170) * Math.sin(hit / 34)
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
  const thick = height * 0.036
  const restOf = (i: number) => height / 2 + (i - middle) * gap

  colours.forEach((colour, i) => {
    const loose = tangled(scene, i) + (kicks[i] ?? 0)
    const rest = restOf(i)
    const half = Math.min(width / 2, height * 1.5)
    ctx.beginPath()
    ctx.moveTo(-thick, rest)
    for (let p = 0; p <= KNOT_POINTS; p++) {
      const d = -half + (2 * half * p) / KNOT_POINTS
      const s = d / height
      // The knot fades out to straight cable on both sides, and is flat at the edges of a narrow panel.
      const env = Math.exp(-((s / 0.5) ** 2)) * loose
      const a = s * (5.2 + (i % 4) * 0.9)
      const x = width / 2 + d + env * height * 0.42 * Math.sin(a * 1.3 + i * 1.9 + sway)
      const y =
        rest +
        env * (height / 2 - rest) * 0.6 +
        env *
          height *
          (0.27 * Math.sin(a * 1.1 + i * 2.4 - sway) + 0.08 * Math.sin(a * 2.3 + i * 0.8))
      ctx.lineTo(x, y)
    }
    ctx.lineTo(width + thick, rest)
    ctx.strokeStyle = colour
    ctx.lineWidth = thick
    ctx.stroke()
  })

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
