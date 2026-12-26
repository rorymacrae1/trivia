import { useEffect, useRef, useState, type CSSProperties } from 'react'
import { categoryColour, CategoryIcon } from './CategoryIcon'
import { cx } from './cx'
import { drawTangle } from './tangle'
import styles from './Opening.module.css'

/** The opening animations, in the order a player meets them. */
export const OPENINGS = ['tangle', 'climb', 'cards', 'stacks', 'clock'] as const
export type OpeningName = (typeof OPENINGS)[number]

const LETTERS = [...'Tengle']
const RANKS = Array.from({ length: 10 }, (_, i) => i + 1)

/** How long each plays before it may leave, with a beat to read the name. */
const PLAY_MS: Record<OpeningName, number> = {
  tangle: 1900,
  climb: 1800,
  cards: 2050,
  stacks: 1900,
  clock: 1900,
}
/** As long as `leave` in the stylesheet. */
export const LEAVE_MS = 320

const vars = (v: Record<`--${string}`, string | number>) => v as CSSProperties
const rung = (rank: number) => `var(--rung-${rank})`

/** Ten loose strands pull straight into ten ranks, and part to show the name. */
function Tangle() {
  const ref = useRef<HTMLCanvasElement>(null)
  useEffect(() => {
    const canvas = ref.current
    const ctx = canvas?.getContext('2d')
    if (!canvas || !ctx) return
    const css = getComputedStyle(canvas)
    const colours = RANKS.map((r) => css.getPropertyValue(`--rung-${r}`).trim()).reverse()
    const type = Number.parseFloat(css.fontSize)
    let start: number | null = null
    let frame = requestAnimationFrame(function draw(now) {
      start ??= now
      // Sharper than twice the CSS size can't be seen in motion, and costs frames on phones.
      const scale = Math.min(window.devicePixelRatio || 1, 2)
      const { clientWidth: width, clientHeight: height } = canvas
      if (
        canvas.width !== Math.round(width * scale) ||
        canvas.height !== Math.round(height * scale)
      ) {
        canvas.width = Math.round(width * scale)
        canvas.height = Math.round(height * scale)
      }
      ctx.setTransform(scale, 0, 0, scale, 0, 0)
      drawTangle(ctx, { width, height, type }, now - start, colours)
      if (now - start < PLAY_MS.tangle) frame = requestAnimationFrame(draw)
    })
    return () => cancelAnimationFrame(frame)
  }, [])
  return (
    <>
      <canvas ref={ref} className={styles.strands} />
      <span className={cx(styles.word, styles.parted)}>Tengle</span>
    </>
  )
}

/** The answer reveal at the size of the screen: down the ranks to 10, which floods it with gold. */
function Climb() {
  return (
    <>
      <ol className={styles.ranks}>
        {RANKS.map((r) => (
          <li
            key={r}
            style={vars({
              '--c': rung(r),
              // Slower towards the edge, where the points are.
              '--at': `${Math.round(100 + 640 * ((r - 1) / 9) ** 1.35)}ms`,
            })}
          >
            <span>{r}</span>
          </li>
        ))}
      </ol>
      <span className={styles.flood} />
      <span className={cx(styles.word, styles.onGold)}>Tengle</span>
    </>
  )
}

const CARDS = ['geography', 'music', 'science', 'film', 'literature', 'sport']

/** A hand of category cards is dealt, fans out and turns over. */
function Cards() {
  return (
    <span className={styles.hand}>
      {CARDS.map((id, i) => (
        <span
          key={id}
          className={styles.card}
          style={{ ...categoryColour(id), ...vars({ '--i': i }) }}
        >
          <span className={styles.turn}>
            <span className={styles.front}>
              <CategoryIcon id={id} size={32} />
            </span>
            <span className={styles.back}>{LETTERS[i]}</span>
          </span>
        </span>
      ))}
    </span>
  )
}

/** Six letters for six questions: each rides up on its own Top 10, which then lights to gold. */
function Stacks() {
  const order = [2, 0, 4, 1, 5, 3]
  return (
    <span className={styles.stacks}>
      {LETTERS.map((letter, i) => (
        <span key={i} className={styles.stack} style={vars({ '--turn': order[i] ?? 0 })}>
          <span className={styles.rider}>{letter}</span>
          {RANKS.map((_, below) => (
            <span
              key={below}
              className={styles.rung}
              style={vars({ '--c': rung(10 - below), '--up': 9 - below })}
            />
          ))}
          <span className={styles.foot} />
        </span>
      ))}
    </span>
  )
}

/** The round clock runs once while the count goes 1 to 10, then the 10 becomes the badge beside the name. */
function Clock() {
  return (
    <>
      <svg className={styles.ring} viewBox="0 0 100 100">
        <circle className={styles.track} cx="50" cy="50" r="46" />
        <circle className={styles.sweep} cx="50" cy="50" r="46" pathLength="1" />
      </svg>
      <span className={styles.lockup}>
        <span className={styles.badge}>
          <span className={styles.window}>
            <span className={styles.reel}>
              {RANKS.map((r) => (
                <span key={r}>{r}</span>
              ))}
            </span>
          </span>
        </span>
        <span className={styles.slide}>
          <span>Tengle</span>
        </span>
      </span>
    </>
  )
}

const SCENES: Record<OpeningName, () => React.JSX.Element> = {
  tangle: Tangle,
  climb: Climb,
  cards: Cards,
  stacks: Stacks,
  clock: Clock,
}

interface Props {
  scene: OpeningName
  /** False while the screen underneath is still loading; the name then stays up. */
  ready: boolean
  /** Called once, when it has left the screen. */
  onDone: () => void
}

/**
 * Covers the first screen while the app opens. Decoration only: the screen is already there underneath, for screen
 * readers too, and a tap or a key goes straight to it.
 */
export function Opening({ scene, ready, onDone }: Props) {
  const [played, setPlayed] = useState(false)
  const [skipped, setSkipped] = useState(false)
  const leaving = skipped || (played && ready)

  useEffect(() => {
    const t = setTimeout(() => setPlayed(true), PLAY_MS[scene])
    const skip = () => setSkipped(true)
    window.addEventListener('pointerdown', skip)
    window.addEventListener('keydown', skip)
    return () => {
      clearTimeout(t)
      window.removeEventListener('pointerdown', skip)
      window.removeEventListener('keydown', skip)
    }
  }, [scene])

  useEffect(() => {
    if (!leaving) return
    const t = setTimeout(onDone, LEAVE_MS)
    return () => clearTimeout(t)
  }, [leaving, onDone])

  const Scene = SCENES[scene]
  return (
    <div
      className={cx(styles.screen, leaving && styles.leaving)}
      data-opening={scene}
      aria-hidden="true"
    >
      <div className={cx(styles.stage, played && !leaving && styles.waiting)}>
        <Scene />
      </div>
    </div>
  )
}
