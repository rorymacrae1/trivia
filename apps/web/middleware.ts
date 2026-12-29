/// <reference types="node" />
/**
 * Vercel runs this before it serves a page (ADR-0039 §3). With adverts off, which is the default, it does nothing. With
 * `ADSENSE_SLOT` set, it adds that number to the page, which is what switches adverts on in the app, and replaces the
 * Content-Security-Policy with the only kind Google supports for its ad code: a secret made up for each page load.
 * If anything goes wrong the ordinary page is served, with its strict policy and no adverts.
 */
export const config = {
  // Pages only: not the API, and not files other than index.html (which the service worker stores).
  matcher: '/((?!api/|_vercel/|assets/|icons/|[^/]*\\.(?!html)).*)',
}

/** Marks this file's own request for the page, so that it isn't handled twice. */
const INNER = 'x-tengle-plain-page'

export const adsPolicy = (nonce: string) =>
  [
    "default-src 'self'",
    // A browser that understands 'strict-dynamic' ignores 'unsafe-inline' and https: here; they are for old ones.
    `script-src 'nonce-${nonce}' 'strict-dynamic' 'unsafe-eval' 'unsafe-inline' https:`,
    "worker-src 'self'",
    'frame-src https:',
    "style-src 'self' 'unsafe-inline' https:",
    "img-src 'self' data: https:",
    "font-src 'self' data: https:",
    "connect-src 'self' https:",
    'media-src https:',
    "object-src 'none'",
    "base-uri 'none'",
    "form-action 'none'",
    "frame-ancestors 'none'",
  ].join('; ')

export function withAds(html: string, slot: string, nonce: string): string {
  return html
    .replace(/<script\b/g, `<script nonce="${nonce}"`)
    .replace(/<link rel="modulepreload"/g, `<link nonce="${nonce}" rel="modulepreload"`)
    .replace('</title>', `</title>\n    <meta name="tengle-ad-slot" content="${slot}" />`)
}

export default async function middleware(request: Request): Promise<Response | undefined> {
  const slot = process.env.ADSENSE_SLOT?.trim() ?? ''
  if (!/^\d{6,20}$/.test(slot)) return
  if (request.method !== 'GET' || request.headers.has(INNER)) return
  try {
    const page = await fetch(new URL('/index.html', request.url), {
      headers: { [INNER]: '1' },
      redirect: 'manual',
      signal: AbortSignal.timeout(3000),
    })
    if (page.status !== 200 || !page.headers.get('content-type')?.startsWith('text/html')) return
    const nonce = btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(18))))
    return new Response(withAds(await page.text(), slot, nonce), {
      headers: {
        'Content-Type': 'text/html; charset=utf-8',
        'Cache-Control': 'private, no-store',
        'Content-Security-Policy': adsPolicy(nonce),
        'X-Content-Type-Options': 'nosniff',
        'Referrer-Policy': 'strict-origin-when-cross-origin',
        'Permissions-Policy': 'camera=(), microphone=(), geolocation=()',
      },
    })
  } catch {
    return
  }
}
