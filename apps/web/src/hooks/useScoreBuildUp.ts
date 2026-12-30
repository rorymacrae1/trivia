import { useEffect, useMemo, useState } from 'react'

const POINT_MS = 40
const QUESTION_MS = 140
const MISS_MS = 320
const START_MS = 350
const END_MS = 180

/** One moment of the build-up: questions before `question` are complete, and it has `lit` points so far. */
export interface BuildUpFrame {
  question: number
  lit: number
  total: number
  /** How long after the frame before. */
  delay: number
}

/**
 * Every question in order, a point at a time; below 0 is what a miss on Hard took (`questionValues`), which goes at
 * once. A question without points gets one longer beat. The last total is always the round's score.
 */
export function buildUpFrames(values: readonly number[]): BuildUpFrame[] {
  const frames: BuildUpFrame[] = []
  // Under 0 while a miss comes before points that were won earlier, on a question skipped and come back to.
  let sum = 0
  const total = () => Math.max(0, sum)
  values.forEach((won, question) => {
    const lead = question === 0 ? START_MS : QUESTION_MS
    if (won < 0) sum += won
    if (won <= 0)
      frames.push({ question: question + 1, lit: 0, total: total(), delay: lead + MISS_MS })
    for (let lit = 1; lit <= won; lit += 1) {
      sum += 1
      frames.push({ question, lit, total: total(), delay: lit === 1 ? lead : POINT_MS })
    }
  })
  frames.push({ question: values.length, lit: 0, total: total(), delay: END_MS })
  return frames
}

/** Plays the build-up once from the moment it mounts, or stands at the end when `play` is false. */
export function useScoreBuildUp(values: readonly number[], play: boolean) {
  const key = values.join()
  const frames = useMemo(() => buildUpFrames(key === '' ? [] : key.split(',').map(Number)), [key])
  const [at, setAt] = useState(play ? -1 : Number.POSITIVE_INFINITY)
  const next = frames[at + 1]
  useEffect(() => {
    if (!next) return
    const id = window.setTimeout(() => setAt((n) => n + 1), next.delay)
    return () => window.clearTimeout(id)
  }, [next])
  const frame = next ? frames[at] : frames.at(-1)
  return {
    done: !next,
    total: frame?.total ?? 0,
    /** Points showing for each question; null for one not reached yet. */
    shown: values.map((v, i) => {
      if (!frame || i > frame.question) return null
      return i < frame.question ? Math.max(0, v) : frame.lit
    }),
  }
}
