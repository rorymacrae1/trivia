import { prefersReducedMotion } from './motion'

/** Moments of a round that can be heard, and for some, felt. */
export type Cue =
  | { type: 'rung'; rank: number }
  | { type: 'hit'; best: boolean }
  | { type: 'miss' }
  | { type: 'bust'; still: boolean }
  | { type: 'point'; total: number }
  | { type: 'finish' }
  | { type: 'tick' }

/** C4. The ladder climbs a major scale from here, so #10 is the highest note. */
const BASE_HZ = 262
const SCALE = [0, 2, 4, 5, 7, 9, 11, 12, 14, 16]
const VOLUME = 0.16
const HIT_BUZZ = [30]
/** Nothing until the points land, then the floor opening, then the 0 landing. */
const BUST_BUZZ = [0, 900, 30, 320, 60, 1190, 40]
const BEST_BUZZ = [30, 50, 30, 50, 90]

const note = (semitones: number) => BASE_HZ * 2 ** (semitones / 12)

let on = false
let context: AudioContext | null = null
let master: GainNode | null = null
const listeners = new Set<() => void>()

export const cuesOn = () => on

export function subscribeCues(listener: () => void): () => void {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

export function setCues(next: boolean) {
  if (next === on) return
  on = next
  if (!on) void context?.suspend().catch(() => undefined)
  listeners.forEach((l) => l())
}

/** Quiet while the player is in another tab or app. The round's clock keeps going; its ticks shouldn't follow them. */
function followPage() {
  if (!context) return
  if (document.hidden) void context.suspend().catch(() => undefined)
  else if (on) void context.resume().catch(() => undefined)
}

/** iPhone: play along with the player's own music instead of stopping it. Other browsers mix already. */
function mixWithOtherAudio() {
  const { audioSession } = navigator as Navigator & { audioSession?: { type: string } }
  if (audioSession) audioSession.type = 'ambient'
}

/** Browsers only allow sound after a tap or key press, so call this from one. Does nothing while off. */
export function unlockCues() {
  if (!on || typeof AudioContext === 'undefined') return
  if (!context) {
    mixWithOtherAudio()
    context = new AudioContext()
    master = context.createGain()
    master.gain.value = VOLUME
    master.connect(context.destination)
    document.addEventListener('visibilitychange', followPage)
  }
  if (context.state !== 'running') void context.resume().catch(() => undefined)
}

interface Tone {
  hz: number
  /** Seconds from now. */
  at?: number
  length: number
  volume?: number
  shape?: OscillatorType
  /** Slides to this pitch over the tone. */
  to?: number
}

function sound({ hz, at = 0, length, volume = 1, shape = 'triangle', to }: Tone) {
  // A context that hasn't been unlocked would save its tones up and play them all at once.
  if (!context || !master || context.state !== 'running') return
  const start = context.currentTime + at
  const osc = context.createOscillator()
  const gain = context.createGain()
  osc.type = shape
  osc.frequency.setValueAtTime(hz, start)
  if (to) osc.frequency.exponentialRampToValueAtTime(to, start + length)
  gain.gain.setValueAtTime(0.0001, start)
  gain.gain.exponentialRampToValueAtTime(volume, start + 0.008)
  gain.gain.exponentialRampToValueAtTime(0.0001, start + length)
  osc.connect(gain).connect(master)
  osc.start(start)
  osc.stop(start + length)
}

const chord = (semitones: readonly number[], gap: number, length: number) =>
  semitones.forEach((s, i) => sound({ hz: note(s), at: i * gap, length, volume: 0.7 }))

/** No browser on iPhone or iPad lets a page vibrate the phone, so nothing there should offer it. */
export const canVibrate = () => typeof navigator.vibrate === 'function'

/** What the setting is called on this device. */
export const cuesLabel = () => (canVibrate() ? 'Sound and vibration' : 'Sound')

function buzz(pattern: number[]) {
  if (prefersReducedMotion() || !canVibrate()) return
  navigator.vibrate(pattern)
}

/** Plays a moment, if the player has turned sound and vibration on. */
export function playCue(cue: Cue) {
  if (!on || document.hidden) return
  switch (cue.type) {
    case 'rung': {
      // Past #10 there are no more points: the same low knock for each place, whatever comes next.
      const step = SCALE[cue.rank - 1]
      if (step === undefined) sound({ hz: note(-5), length: 0.09, volume: 0.5 })
      else sound({ hz: note(step), length: 0.16, volume: 0.6 })
      return
    }
    case 'hit':
      chord(cue.best ? [12, 16, 19, 24, 28] : [12, 16, 19], cue.best ? 0.08 : 0.05, 0.5)
      buzz(cue.best ? BEST_BUZZ : HIT_BUZZ)
      return
    case 'miss':
      sound({ hz: note(4), to: note(-12), length: 0.5, volume: 0.7 })
      return
    case 'bust': {
      // In step with components/Bust.module.css: a thud, the floor clunks open, a falling whistle, and the 0 springs
      // up and lands. Under reduced motion only the 0 lands.
      if (cue.still) {
        sound({ hz: note(7), length: 0.14, volume: 0.6 })
        return
      }
      sound({ hz: note(-10), length: 0.1, at: 0.9, volume: 0.7 })
      sound({ hz: note(-5), to: note(-17), length: 0.12, at: 1.25, volume: 0.8, shape: 'square' })
      sound({ hz: 1100, to: 180, length: 0.4, at: 1.7, volume: 0.5, shape: 'sine' })
      sound({ hz: note(-5), to: note(12), length: 0.25, at: 2, volume: 0.6 })
      sound({ hz: note(7), length: 0.16, at: 2.5, volume: 0.7 })
      buzz(BUST_BUZZ)
      return
    }
    case 'point':
      sound({ hz: note(cue.total / 3), length: 0.05, volume: 0.35 })
      return
    case 'finish':
      chord([12, 16, 19, 24], 0.06, 0.6)
      return
    case 'tick':
      sound({ hz: 880, length: 0.05, volume: 0.5, shape: 'sine' })
  }
}
