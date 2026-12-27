import { useState } from 'react'
import { drawShareCard, type ShareCardModel } from '../lib/shareCard'
import { count } from '../lib/usage'
import { Button } from './Button'
import styles from './ShareAction.module.css'

type Status = '' | 'Shared.' | 'Image saved.' | "Couldn't make the image."

/** Shares the day as a picture where the phone can, else saves it. The picture holds no answers. */
export function ShareImage({ model, fileName }: { model: ShareCardModel; fileName: string }) {
  const [status, setStatus] = useState<Status>('')
  const [busy, setBusy] = useState(false)

  const go = async () => {
    setBusy(true)
    setStatus('')
    try {
      const blob = await drawShareCard(model)
      if (!blob) return setStatus("Couldn't make the image.")
      const file = new File([blob], fileName, { type: 'image/png' })
      if (navigator.canShare?.({ files: [file] })) {
        try {
          await navigator.share({ files: [file], title: model.title })
          count({ event: 'score_shared', detail: 'image' })
          return setStatus('Shared.')
        } catch (error) {
          // Closing the share sheet is not a failure. Anything else falls through to saving the image.
          if (error instanceof DOMException && error.name === 'AbortError') return
        }
      }
      const url = URL.createObjectURL(blob)
      const a = document.createElement('a')
      a.href = url
      a.download = fileName
      a.click()
      URL.revokeObjectURL(url)
      count({ event: 'score_shared', detail: 'image' })
      setStatus('Image saved.')
    } catch {
      setStatus("Couldn't make the image.")
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className={styles.share}>
      <Button size="lg" variant="secondary" onClick={() => void go()} disabled={busy}>
        Share as image
      </Button>
      <p className={styles.status} role="status">
        {status}
      </p>
    </div>
  )
}
