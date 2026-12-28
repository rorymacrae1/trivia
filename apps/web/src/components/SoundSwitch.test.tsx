import { cleanup, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { LocalProgressRepository } from '../data/repositories/local'
import { playCue, setCues } from '../lib/cues'
import { SoundSwitch } from './SoundSwitch'

const progress = new LocalProgressRepository()
const vibrate = vi.fn()
const theSwitch = () => screen.getByRole('switch', { name: 'Sound and vibration' })

beforeEach(() => {
  window.localStorage.clear()
  Object.defineProperty(navigator, 'vibrate', { value: vibrate, configurable: true })
})
afterEach(() => {
  cleanup()
  setCues(false)
  vibrate.mockClear()
  Reflect.deleteProperty(navigator, 'vibrate')
  Reflect.deleteProperty(window, 'matchMedia')
})

describe('SoundSwitch', () => {
  it('is off, and nothing buzzes, until the player turns it on', async () => {
    render(<SoundSwitch />)
    expect(theSwitch()).not.toBeChecked()
    playCue({ type: 'hit', best: false })
    expect(vibrate).not.toHaveBeenCalled()

    await userEvent.click(theSwitch())
    expect(theSwitch()).toBeChecked()
    playCue({ type: 'hit', best: false })
    expect(vibrate).toHaveBeenCalled()
  })

  it('does not promise vibration where the browser has none, as on iPhone', () => {
    Reflect.deleteProperty(navigator, 'vibrate')
    render(<SoundSwitch />)
    expect(screen.getByRole('switch', { name: 'Sound' })).toBeInTheDocument()
  })

  it('remembers the choice and leaves the other settings alone', async () => {
    await progress.saveSettings({ ...(await progress.loadSettings()), reminderHour: 19 })
    render(<SoundSwitch />)
    await userEvent.click(theSwitch())
    await waitFor(async () =>
      expect(await progress.loadSettings()).toMatchObject({ cues: true, reminderHour: 19 }),
    )
    cleanup()
    // As after a reload: the module forgets, the device doesn't.
    setCues(false)
    render(<SoundSwitch />)
    await waitFor(() => expect(theSwitch()).toBeChecked())
  })

  it('stays quiet while the page is out of sight', () => {
    setCues(true)
    const hidden = vi.spyOn(document, 'hidden', 'get').mockReturnValue(true)
    playCue({ type: 'hit', best: true })
    expect(vibrate).not.toHaveBeenCalled()
    hidden.mockRestore()
    playCue({ type: 'hit', best: true })
    expect(vibrate).toHaveBeenCalledTimes(1)
  })

  it('does not vibrate for a miss, or under reduced motion', () => {
    setCues(true)
    playCue({ type: 'miss' })
    Object.defineProperty(window, 'matchMedia', {
      value: () => ({ matches: true }),
      configurable: true,
    })
    playCue({ type: 'hit', best: true })
    expect(vibrate).not.toHaveBeenCalled()
  })
})
