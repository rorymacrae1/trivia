import { afterEach, describe, expect, it } from 'vitest'
import { isCurrent } from './appUpdate'

afterEach(() => (document.head.innerHTML = ''))

const html = (js: string) =>
  `<script type="module" src="/assets/${js}"></script><link rel="stylesheet" href="/assets/index-a.css">`

describe('isCurrent', () => {
  it.each([
    ['the same files', html('index-a.js'), true],
    ['a new script', html('index-b.js'), false],
    ['a page with no app files, such as an error page', '<h1>502</h1>', false],
  ])('%s', (_, fresh, expected) => {
    // An inert type: jsdom would otherwise try to fetch it.
    document.head.innerHTML =
      '<script type="text/plain" src="/assets/index-a.js"></script><link href="/assets/index-a.css"><link rel="modulepreload" href="/assets/Stats-a.js">'
    expect(isCurrent(fresh)).toBe(expected)
  })
})
