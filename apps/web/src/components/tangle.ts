/**
 * Ten loose strands that pull straight. The opening animation parts them to show the name (`drawTangle`); the bust
 * animation lays them together as its floor (`drawFloor`).
 */

const PULL_AT = 620
const PART_AT = 1080
const POINTS = 90

export interface TangleSize {
  width: number
  height: number
  /** The name's font size: how far the strands part. */
  type: number
}

const clamp = (n: number) => Math.min(1, Math.max(0, n))
const easeOut = (n: number) => 1 - (1 - clamp(n)) ** 3
/** Goes a little past 1 and settles. */
const easeBack = (n: number) => 1 + 2.4 * (clamp(n) - 1) ** 3 + 1.4 * (clamp(n) - 1) ** 2

/** How loose a strand still is: 1 tangled, 0 straight, swinging past straight like a plucked string. */
export function slack(ms: number, strand: number): number {
  const s = (ms - PULL_AT - strand * 18) / 1000
  return s <= 0 ? 1 : Math.exp(-8 * s) * Math.cos(11 * s)
}

/** One strand, `drawn` from 0 to 1 of its length, on its way to the straight line at `rest`. */
function trace(
  ctx: CanvasRenderingContext2D,
  strand: { i: number; drawn: number; loose: number; rest: number; colour: string; thick: number },
  { width, reach, sway }: { width: number; reach: number; sway: number },
) {
  const { i, drawn, loose, rest, colour, thick } = strand
  ctx.beginPath()
  const last = Math.round(drawn * POINTS)
  for (let p = 0; p <= last; p++) {
    const u = p / POINTS
    const a = u * Math.PI * 2
    const x =
      -0.1 * width +
      1.2 * width * u +
      loose * reach * 0.3 * Math.sin(a * (1.15 + (i % 4) * 0.22) + i * 1.9 + sway)
    const y =
      rest +
      loose *
        reach *
        (0.34 * Math.sin(a * (0.9 + (i % 3) * 0.35) + i * 2.4 - sway) +
          0.13 * Math.sin(a * 2.3 + i * 0.8))
    if (p === 0) ctx.moveTo(x, y)
    else ctx.lineTo(x, y)
  }
  ctx.strokeStyle = colour
  ctx.lineWidth = thick
  ctx.stroke()
}

/** How much of a strand is in view, 0 to 1. */
const drawnAt = (ms: number, strand: number) => easeOut((ms - strand * 22) / 640)

/** Draws the moment `ms` after the start. `colours` run from the top strand to the bottom one. */
export function drawTangle(
  ctx: CanvasRenderingContext2D,
  { width, height, type }: TangleSize,
  ms: number,
  colours: readonly string[],
): void {
  const reach = Math.min(width, height, 720)
  const parted = easeBack((ms - PART_AT) / 420) * type * 0.55
  const middle = (colours.length - 1) / 2
  ctx.clearRect(0, 0, width, height)
  ctx.lineCap = 'round'
  ctx.lineJoin = 'round'
  colours.forEach((colour, i) => {
    const drawn = drawnAt(ms, i)
    if (drawn <= 0) return
    const loose = slack(ms, i)
    const straight = (i - middle) * reach * 0.052 + Math.sign(i - middle) * parted
    const thick = reach * (0.032 - 0.01 * Math.abs(loose))
    trace(
      ctx,
      { i, drawn, loose, rest: height / 2 + straight, colour, thick },
      { width, reach, sway: ms / 900 },
    )
  })
}

export interface FloorSize {
  width: number
  height: number
  /** The floor's top edge once the strands are straight, and its thickness. */
  top: number
  thick: number
}

/** The same strands, pulled straight into one floor of ten stripes. */
export function drawFloor(
  ctx: CanvasRenderingContext2D,
  { width, height, top, thick }: FloorSize,
  ms: number,
  colours: readonly string[],
): void {
  const reach = Math.min(width, height)
  const stripe = thick / colours.length
  ctx.clearRect(0, 0, width, height)
  ctx.lineCap = 'round'
  ctx.lineJoin = 'round'
  colours.forEach((colour, i) => {
    const drawn = drawnAt(ms, i)
    if (drawn <= 0) return
    const loose = slack(ms, i)
    const straight = top + (i + 0.5) * stripe
    trace(
      ctx,
      {
        i,
        drawn,
        loose,
        // Tangled around the middle, then down to the floor.
        rest: straight + loose * (height / 2 - straight),
        colour,
        thick: stripe + Math.abs(loose) * reach * 0.014,
      },
      { width, reach, sway: ms / 900 },
    )
  })
}
