import { cleanup, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Scorecard } from '@t10/domain'
import { paintScorecard, scorecardPng } from '../lib/shareCard'
import { ShareResult } from './ShareResult'

vi.mock('../lib/shareCard', () => ({ paintScorecard: vi.fn(), scorecardPng: vi.fn() }))

const card: Scorecard = { date: '8 Dec 2026', total: 65, notes: [], levels: [] }
const LINK = 'https://t.app/beat/2026-12-08/e23/4108t0'

describe('ShareResult', () => {
  const share = vi.fn()
  const save = vi.fn()

  beforeEach(() => {
    vi.mocked(scorecardPng).mockResolvedValue(new Blob(['x'], { type: 'image/png' }))
    // jsdom has no modal dialogs.
    HTMLDialogElement.prototype.showModal = function () {
      this.open = true
    }
    HTMLDialogElement.prototype.close = function () {
      this.open = false
    }
    vi.stubGlobal('navigator', Object.assign(navigator, { share, canShare: () => true }))
    URL.createObjectURL = () => 'blob:x'
    URL.revokeObjectURL = () => undefined
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(save)
    share.mockResolvedValue(undefined)
  })

  afterEach(() => {
    cleanup()
    Reflect.deleteProperty(navigator, 'share')
    Reflect.deleteProperty(navigator, 'canShare')
    vi.unstubAllGlobals()
    vi.restoreAllMocks()
    share.mockReset()
    save.mockReset()
  })

  const openSheet = async (challengeUrl: string | null) => {
    render(
      <ShareResult
        title="Tengle Daily"
        text="the squares"
        card={card}
        challengeUrl={challengeUrl}
        fileName="day.png"
      />,
    )
    await userEvent.click(screen.getByRole('button', { name: 'Share' }))
  }
  const tap = (name: string) => userEvent.click(screen.getByRole('button', { name }))

  it('sends the challenge link as the image, and shows the wide card a chat will show', async () => {
    await openSheet(LINK)
    expect(paintScorecard).toHaveBeenLastCalledWith(expect.anything(), card, 'wide')
    await tap('Share image')
    expect(share).toHaveBeenCalledWith({ title: 'Tengle Daily', text: LINK })
    expect(await screen.findByText('Shared.')).toBeInTheDocument()
  })

  it('sends the picture itself when there is no challenge to link to', async () => {
    await openSheet(null)
    expect(paintScorecard).toHaveBeenLastCalledWith(expect.anything(), card, 'tall')
    expect(screen.queryByRole('button', { name: 'Save image' })).toBeNull()
    await tap('Share image')
    expect(share).toHaveBeenCalledWith({ title: 'Tengle Daily', files: [expect.any(File)] })
  })

  it('sends the text', async () => {
    await openSheet(LINK)
    await tap('Text')
    expect(screen.getByLabelText('Share text preview')).toHaveTextContent('the squares')
    await tap('Share text')
    expect(share).toHaveBeenCalledWith({ title: 'Tengle Daily', text: 'the squares' })
  })

  it('says nothing when the player closes the share sheet', async () => {
    share.mockRejectedValue(new DOMException('closed', 'AbortError'))
    await openSheet(null)
    await tap('Share image')
    expect(screen.getByRole('status')).toBeEmptyDOMElement()
    expect(save).not.toHaveBeenCalled()
  })

  it('saves the image when the phone refuses to share it', async () => {
    share.mockRejectedValue(new DOMException('refused', 'NotAllowedError'))
    await openSheet(LINK)
    await tap('Save image')
    expect(await screen.findByText('Image saved.')).toBeInTheDocument()
    expect(save).toHaveBeenCalledOnce()
  })
})
