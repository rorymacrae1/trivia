import { Card } from '../../components/Card'
import { useDocumentTitle } from '../../hooks/useDocumentTitle'
import type { FeedbackVM } from '../../mocks'
import { AnswerFeedback } from './AnswerFeedback'

const samples: FeedbackVM[] = [
  { kind: 'hit', rank: 7, canonical: 'Nevada' },
  { kind: 'hit', rank: 10, canonical: 'Wyoming' },
  { kind: 'outside', rank: 11, canonical: 'Michigan' },
  { kind: 'miss' },
  { kind: 'ambiguous', input: 'New' },
  { kind: 'empty' },
  { kind: 'suggested', text: 'Democratic Republic of the Congo' },
  { kind: 'vague', input: 'United' },
  { kind: 'revealed', text: 'Algeria' },
  { kind: 'skipped' },
]

/** Dev-only preview of every feedback state. */
export function FeedbackPreview() {
  useDocumentTitle('Feedback states · Tengle')
  return (
    <div style={{ display: 'grid', gap: 'var(--s-3)' }}>
      <h1>Feedback states</h1>
      {samples.map((s, i) => (
        <Card key={i}>
          <AnswerFeedback feedback={s} />
        </Card>
      ))}
    </div>
  )
}
