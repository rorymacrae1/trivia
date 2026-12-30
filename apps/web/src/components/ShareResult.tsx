import { useEffect, useRef, useState } from 'react'
import type { Scorecard } from '@t10/domain'
import { useShare } from '../hooks/useShare'
import { paintScorecard, scorecardPng } from '../lib/shareCard'
import { count } from '../lib/usage'
import { Button } from './Button'
import { Dialog } from './Dialog'
import styles from './ShareResult.module.css'

type ImageStatus = '' | 'Shared.' | 'Image saved.' | "Couldn't make the image."

function Picture({ card, shape }: { card: Scorecard; shape: 'tall' | 'wide' }) {
  const canvas = useRef<HTMLCanvasElement>(null)
  useEffect(() => {
    if (canvas.current) paintScorecard(canvas.current, card, shape)
  }, [card, shape])
  return (
    <canvas
      ref={canvas}
      className={styles.picture}
      role="img"
      aria-label={`Scorecard for ${card.date}, showing a total of ${card.total}`}
    />
  )
}

interface Props {
  title: string
  text: string
  card: Scorecard
  /** Opens these questions with this score to beat. A chat shows the Scorecard for it. Null once nobody can play. */
  challengeUrl: string | null
  fileName: string
  variant?: 'gold' | 'secondary'
}

/**
 * The one way to share a score (ADR-0043). A picture file can't hold a link, so "Share image" sends the challenge
 * link, which chats show as the Scorecard. Without a link to send, it sends the picture itself.
 */
export function ShareResult({
  title,
  text,
  card,
  challengeUrl,
  fileName,
  variant = 'gold',
}: Props) {
  const [open, setOpen] = useState(false)
  const [as, setAs] = useState<'image' | 'text'>('image')
  const words = useShare(text, title, 'text')
  const link = useShare(challengeUrl ?? '', title, 'image')
  const [saved, setSaved] = useState<ImageStatus>('')
  const [busy, setBusy] = useState(false)

  const sendFile = async () => {
    setBusy(true)
    setSaved('')
    try {
      const blob = await scorecardPng(card)
      if (!blob) return setSaved("Couldn't make the image.")
      const file = new File([blob], fileName, { type: 'image/png' })
      if (navigator.canShare?.({ files: [file] })) {
        try {
          await navigator.share({ files: [file], title })
          count({ event: 'score_shared', detail: 'image' })
          return setSaved('Shared.')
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
      setSaved('Image saved.')
    } catch {
      setSaved("Couldn't make the image.")
    } finally {
      setBusy(false)
    }
  }

  const sendLink = () => {
    setSaved('')
    void link.share()
  }

  const image = as === 'image'
  const failed = image ? link.failed : words.failed
  return (
    <>
      <Button size="lg" variant={variant} onClick={() => setOpen(true)}>
        Share
      </Button>
      <Dialog
        open={open}
        onClose={() => setOpen(false)}
        titleId="share-title"
        className={styles.dialog}
      >
        {open ? (
          <div className={styles.sheet}>
            <div className={styles.head}>
              <h2 id="share-title" className={styles.title}>
                Share your score
              </h2>
              <Button variant="ghost" onClick={() => setOpen(false)}>
                Close
              </Button>
            </div>
            <div className={styles.choice} role="group" aria-label="Share as">
              {(['image', 'text'] as const).map((x) => (
                <button key={x} type="button" aria-pressed={as === x} onClick={() => setAs(x)}>
                  {x === 'image' ? 'Image' : 'Text'}
                </button>
              ))}
            </div>
            {image ? (
              <>
                <Picture card={card} shape={challengeUrl ? 'wide' : 'tall'} />
                {challengeUrl ? (
                  <p className={styles.hint}>
                    Sent as a link that shows this picture. Tapping it opens the same questions,
                    with your score to beat.
                  </p>
                ) : null}
              </>
            ) : (
              <pre className={styles.text} aria-label="Share text preview">
                {text}
              </pre>
            )}
            {image && failed ? (
              <pre className={styles.text} aria-label="Challenge link">
                {challengeUrl}
              </pre>
            ) : null}
            <div className={styles.actions}>
              {image ? (
                <>
                  <Button
                    size="lg"
                    variant="gold"
                    disabled={busy}
                    onClick={challengeUrl ? sendLink : () => void sendFile()}
                  >
                    Share image
                  </Button>
                  {challengeUrl ? (
                    <Button variant="secondary" disabled={busy} onClick={() => void sendFile()}>
                      Save image
                    </Button>
                  ) : null}
                </>
              ) : (
                <Button size="lg" variant="gold" onClick={() => void words.share()}>
                  Share text
                </Button>
              )}
            </div>
            <p className={styles.status} role="status">
              {image ? saved || link.status : words.status}
            </p>
          </div>
        ) : null}
      </Dialog>
    </>
  )
}
