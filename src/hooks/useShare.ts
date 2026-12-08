import { useState } from 'react'

/** Web Share API first, then the clipboard. `failed` means neither worked and the text should be shown. */
export function useShare(text: string, title: string) {
  const [status, setStatus] = useState('')
  const [failed, setFailed] = useState(false)
  const share = async () => {
    if (typeof navigator.share === 'function') {
      try {
        await navigator.share({ title, text })
        setFailed(false)
        setStatus('Shared.')
        return
      } catch (error) {
        if (error instanceof DOMException && error.name === 'AbortError') return
      }
    }
    try {
      await navigator.clipboard.writeText(text)
      setFailed(false)
      setStatus('Copied to clipboard.')
    } catch {
      setFailed(true)
      setStatus("Couldn't share. Select the text below and copy it.")
    }
  }
  return { share, status, failed }
}
