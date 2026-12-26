import { useState } from 'react'
import { DATA_SOURCE } from '../data/source'
import { flagQuestion } from '../lib/usage'
import { Button } from './Button'

/** One tap to say a question looks wrong (ADR-0034). Only the question is counted, so there is nothing to type. */
export function QuestionFlag({ questionId }: { questionId: string }) {
  const [told, setTold] = useState(false)
  // A build with no server has nobody to tell.
  if (DATA_SOURCE !== 'api') return null
  const flag = () => {
    flagQuestion(questionId)
    setTold(true)
  }
  return (
    <div role="status">
      {told ? (
        <p>Thanks. We'll check this question.</p>
      ) : (
        <Button variant="ghost" onClick={flag}>
          Report a mistake
        </Button>
      )}
    </div>
  )
}
