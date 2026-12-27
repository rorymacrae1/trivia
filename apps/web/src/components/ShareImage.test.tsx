import { cleanup, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { drawShareCard, type ShareCardModel } from '../lib/shareCard'
import { ShareImage } from './ShareImage'

vi.mock('../lib/shareCard', () => ({ drawShareCard: vi.fn() }))

const model: ShareCardModel = { title: 'Tengle · Daily', date: '', total: '', note: '', rows: [] }

describe('ShareImage', () => {
  const share = vi.fn()
  const save = vi.fn()

  beforeEach(() => {
    vi.mocked(drawShareCard).mockResolvedValue(new Blob(['x'], { type: 'image/png' }))
    vi.stubGlobal('navigator', Object.assign(navigator, { share, canShare: () => true }))
    URL.createObjectURL = () => 'blob:x'
    URL.revokeObjectURL = () => undefined
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(save)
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

  const tap = async () => {
    render(<ShareImage model={model} fileName="day.png" />)
    await userEvent.click(screen.getByRole('button', { name: 'Share as image' }))
  }

  it('says so on screen once the image is shared', async () => {
    share.mockResolvedValue(undefined)
    await tap()
    expect(await screen.findByText('Shared.')).not.toHaveClass('sr-only')
    expect(save).not.toHaveBeenCalled()
  })

  it('says nothing when the player closes the share sheet', async () => {
    share.mockRejectedValue(new DOMException('closed', 'AbortError'))
    await tap()
    expect(screen.getByRole('status')).toBeEmptyDOMElement()
    expect(save).not.toHaveBeenCalled()
  })

  it('saves the image when the phone refuses to share it', async () => {
    share.mockRejectedValue(new DOMException('refused', 'NotAllowedError'))
    await tap()
    expect(await screen.findByText('Image saved.')).toBeInTheDocument()
    expect(save).toHaveBeenCalledOnce()
  })
})
