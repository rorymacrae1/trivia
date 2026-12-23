import { prefersReducedMotion } from './motion'

const COLOURS = ['--gold-500', '--purple-500', '--blue-500', '--rung-7', '--ink-100']
const LIFE_S = 2.6

interface Piece {
  x: number
  y: number
  vx: number
  vy: number
  turn: number
  spin: number
  size: number
  colour: string
}

/**
 * One burst of confetti from the middle of the canvas, sized to it. Returns a stop function that also clears it.
 * Does nothing under reduced motion.
 */
export function throwConfetti(canvas: HTMLCanvasElement, count: number): () => void {
  const ctx = prefersReducedMotion() ? null : canvas.getContext('2d')
  if (!ctx) return () => undefined
  const w = canvas.clientWidth
  const h = canvas.clientHeight
  // Sharp on phone screens, without paying for a third pixel nobody sees in falling paper.
  const density = Math.min(2, window.devicePixelRatio || 1)
  canvas.width = w * density
  canvas.height = h * density
  ctx.scale(density, density)
  const style = getComputedStyle(canvas)
  const colours = COLOURS.map((name) => style.getPropertyValue(name).trim())
  const spread = Math.min(w, 700)
  const pieces: Piece[] = Array.from({ length: count }, (_, i) => ({
    x: w / 2,
    y: h * 0.55,
    vx: (Math.random() - 0.5) * spread * 2.1,
    vy: -Math.random() * h * 1.2 - 90,
    turn: Math.random() * 6,
    spin: (Math.random() - 0.5) * 14,
    size: 5 + Math.random() * 7,
    colour: colours[i % colours.length] ?? '',
  }))

  let frame = 0
  let last: number | null = null
  let age = 0
  const draw = (now: number) => {
    // Capped, so a tab left in the background doesn't jump on return.
    const dt = last === null ? 0 : Math.min(0.033, (now - last) / 1000)
    last = now
    age += dt
    ctx.clearRect(0, 0, w, h)
    if (age >= LIFE_S) return
    for (const p of pieces) {
      p.vy += h * 1.7 * dt
      p.vx *= 1 - 0.9 * dt
      p.x += p.vx * dt
      p.y += p.vy * dt
      p.turn += p.spin * dt
      ctx.save()
      ctx.translate(p.x, p.y)
      ctx.rotate(p.turn)
      ctx.fillStyle = p.colour
      ctx.fillRect(-p.size / 2, -p.size / 4, p.size, p.size / 2)
      ctx.restore()
    }
    frame = requestAnimationFrame(draw)
  }
  frame = requestAnimationFrame(draw)
  return () => {
    cancelAnimationFrame(frame)
    ctx.clearRect(0, 0, w, h)
  }
}
