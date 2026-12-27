/** Draws the opening animation: ten loose strands that pull straight into ten ranks and part to show the name. */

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
    const drawn = easeOut((ms - i * 22) / 640)
    if (drawn <= 0) return
    const loose = slack(ms, i)
    const straight = (i - middle) * reach * 0.052 + Math.sign(i - middle) * parted
    const sway = ms / 900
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
        height / 2 +
        straight +
        loose *
          reach *
          (0.34 * Math.sin(a * (0.9 + (i % 3) * 0.35) + i * 2.4 - sway) +
            0.13 * Math.sin(a * 2.3 + i * 0.8))
      if (p === 0) ctx.moveTo(x, y)
      else ctx.lineTo(x, y)
    }
    ctx.strokeStyle = colour
    ctx.lineWidth = reach * (0.032 - 0.01 * Math.abs(loose))
    ctx.stroke()
  })
}
