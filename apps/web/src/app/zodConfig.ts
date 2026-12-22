import { z } from 'zod'

/**
 * Zod compiles object parsers with `new Function` when it can, and finds out by trying it. Under the site's
 * Content-Security-Policy (`script-src 'self'`, apps/web/vercel.json) that try is refused and reported as a
 * violation on every page load, even though Zod catches it. Turning the compiled path off up front skips the try.
 * Parsing is the same; the compiled path only saves microseconds on payloads this small.
 *
 * Import this before anything that builds a schema: Zod reads the setting when a schema is first created.
 */
z.config({ jitless: true })
