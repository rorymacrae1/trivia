import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { QuestionFlag } from './QuestionFlag'

vi.mock('../data/source', () => ({ DATA_SOURCE: 'api' }))
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

describe('QuestionFlag', () => {
  it('sends the question once and says thanks', () => {
    const fetchMock = vi.fn<(url: string, init: RequestInit) => Promise<Response>>(
      async () => new Response(null),
    )
    vi.stubGlobal('fetch', fetchMock)
    render(<QuestionFlag questionId="q1" />)
    fireEvent.click(screen.getByRole('button', { name: 'Report a mistake' }))
    expect(screen.getByRole('status')).toHaveTextContent("Thanks. We'll check this question.")
    expect(screen.queryByRole('button')).toBeNull()
    expect(fetchMock.mock.calls.map(([, init]) => init.body)).toEqual([
      '{"event":"question_flagged","detail":"q1"}',
    ])
  })
})
