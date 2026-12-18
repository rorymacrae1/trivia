import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod'
import { TestClockRequest, TestClockResponse } from '@t10/contracts'
import type { ControllableClock } from './clock'

export const TEST_CLOCK_PATH = '/__test/clock'

/** Registered only when ENABLE_TEST_CLOCK=true, which config refuses in production. Hidden from OpenAPI. */
export function testClockRoutes(clock: ControllableClock): FastifyPluginAsyncZod {
  return async (app) => {
    const view = () => ({ now: new Date(clock.now()).toISOString(), frozen: clock.frozen })

    app.get(
      TEST_CLOCK_PATH,
      { schema: { hide: true, response: { 200: TestClockResponse } } },
      async () => view(),
    )

    app.post(
      TEST_CLOCK_PATH,
      // Driven by test runners (no browser fetch metadata); never registered in production.
      {
        config: { csrf: false },
        schema: { hide: true, body: TestClockRequest, response: { 200: TestClockResponse } },
      },
      async (request) => {
        const body = request.body
        if (body.action === 'set') clock.set(Date.parse(body.now))
        else if (body.action === 'advance') clock.advance(body.ms)
        else clock.reset()
        request.log.warn({ clock: view() }, 'test clock changed')
        return view()
      },
    )
  }
}
