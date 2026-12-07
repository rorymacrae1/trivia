import { LinkButton } from '../../components/Button'
import { EmptyState } from '../../components/EmptyState'
import { useDocumentTitle } from '../../hooks/useDocumentTitle'

export function NotFound() {
  useDocumentTitle('Page not found · Top 10 Trivia')
  return (
    <EmptyState
      title="Page not found"
      body="That address doesn't lead anywhere."
      action={<LinkButton to="/">Go home</LinkButton>}
    />
  )
}
