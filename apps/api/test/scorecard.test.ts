import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import type { FastifyInstance } from 'fastify'
import { buildApp } from '../src/app'
import { loadConfig } from '../src/platform/config'

const GOOD = '/api/v1/scorecards/2026-12-08/e23m27h15/4108t0t069207x07t500.png'
let app: FastifyInstance

beforeAll(async () => {
  app = await buildApp({
    config: loadConfig({ NODE_ENV: 'test', RATE_LIMIT_SCORECARD_PER_MINUTE: '3' }),
    logger: false,
  })
})
afterAll(() => app.close())

describe('The picture for a challenge link (ADR-0043)', () => {
  it('is a wide PNG that chats accept and may keep', async () => {
    const res = await app.inject({ url: GOOD })
    expect(res.statusCode).toBe(200)
    expect(res.headers['content-type']).toBe('image/png')
    expect(res.headers['cache-control']).toContain('immutable')
    const png = res.rawPayload
    expect(png.subarray(1, 4).toString()).toBe('PNG')
    expect([png.readUInt32BE(16), png.readUInt32BE(20)]).toEqual([1200, 630])
    // WhatsApp's limit is 600 KB. A card without its fonts would be well under 15 KB.
    expect(png.length).toBeLessThan(600_000)
    expect(png.length).toBeGreaterThan(15_000)
  })

  it.each([
    GOOD.replace('.png', ''),
    GOOD.replace('t500', 't50'),
    GOOD.replace('e23', 'e99'),
    GOOD.replace('2026-12-08', '2026-99-08'),
  ])('is not there for %s', async (url) => {
    expect((await app.inject({ url })).statusCode).toBe(404)
  })

  it('is limited for each address it is asked from', async () => {
    const codes = []
    for (let i = 0; i < 4; i++) codes.push((await app.inject({ url: GOOD })).statusCode)
    expect(codes).toContain(429)
  })
})
