import { act, cleanup, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { watchInstall } from '../lib/install'
import { GetAppButton } from './GetAppButton'

const IPHONE =
  'Mozilla/5.0 (iPhone; CPU iPhone OS 18_7 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.0 Mobile/15E148 Safari/604.1'

watchInstall()

afterEach(() => {
  cleanup()
  window.dispatchEvent(new Event('appinstalled'))
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

const onIphone = () => vi.spyOn(navigator, 'userAgent', 'get').mockReturnValue(IPHONE)
const button = () => screen.queryByRole('button', { name: 'Get the app' })

describe('GetAppButton (ADR-0013 §1)', () => {
  it('appears when the browser can install the app, and opens its prompt', async () => {
    render(<GetAppButton />)
    expect(button()).not.toBeInTheDocument()
    const prompt = vi.fn(async () => ({ outcome: 'accepted' as const }))
    act(
      () => void window.dispatchEvent(Object.assign(new Event('beforeinstallprompt'), { prompt })),
    )
    await userEvent.click(screen.getByRole('button', { name: 'Get the app' }))
    expect(prompt).toHaveBeenCalledOnce()
    expect(button()).not.toBeInTheDocument()
  })

  it('shows the steps on an iPhone, and stays for next time', async () => {
    // jsdom has no modal dialogs.
    HTMLDialogElement.prototype.showModal = function () {
      this.open = true
    }
    HTMLDialogElement.prototype.close = function () {
      this.open = false
      this.dispatchEvent(new Event('close'))
    }
    onIphone()
    render(<GetAppButton />)
    await userEvent.click(screen.getByRole('button', { name: 'Get the app' }))
    const dialog = screen.getByRole('dialog', { name: 'Add Top 10 to your Home Screen' })
    expect(within(dialog).getAllByRole('listitem')).toHaveLength(3)
    await userEvent.click(within(dialog).getByRole('button', { name: 'Close' }))
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    expect(button()).toBeInTheDocument()
  })

  it('is not shown inside the installed app', () => {
    onIphone()
    vi.stubGlobal('matchMedia', (q: string) => ({ matches: /standalone/.test(q) }))
    render(<GetAppButton />)
    expect(button()).not.toBeInTheDocument()
  })
})
