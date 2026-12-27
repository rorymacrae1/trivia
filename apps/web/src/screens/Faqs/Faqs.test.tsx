import { cleanup, render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router'
import { afterEach, describe, expect, it } from 'vitest'
import { Faqs } from './Faqs'

afterEach(cleanup)

describe('Faqs', () => {
  it('answers the server questions only where there is a server', () => {
    render(<Faqs source="api" />, { wrapper: MemoryRouter })
    expect(screen.getByText(/reminders on my iPhone/)).toBeInTheDocument()
    expect(screen.getByText(/An answer looks wrong/)).toBeInTheDocument()
    cleanup()
    render(<Faqs source="local" />, { wrapper: MemoryRouter })
    expect(screen.getByText('How does scoring work?')).toBeInTheDocument()
    expect(screen.queryByText(/reminders|another device|looks wrong/)).not.toBeInTheDocument()
  })
})
