/// <reference types="node" />
import { formatShareDate, levelList, parseScorecard } from '@t10/domain'

/**
 * Vercel runs this before it serves a page. It does two things, and nothing for any other page.
 *
 * A challenge link that carries a Scorecard gets that card as its picture in chats (ADR-0043 §2).
 *
 * With `ADSENSE_SLOT` set, which it isn't by default (ADR-0039 §3), it adds that number to the page, which is what switches adverts on in the app, and replaces the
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

const BEAT = /^\/beat\/([^/]+)\/([^/]+)\/([^/]+)\/?$/

/** What a chat shows for this address: null for any page but a challenge with a Scorecard. */
export function challengePreview(address: string): Record<string, string> | null {
  const { origin, pathname } = new URL(address)
  const [, date = '', scores = '', points = ''] = BEAT.exec(pathname) ?? []
  const card = parseScorecard(date, scores, points)
  if (!card) return null
  const title = `Can you beat ${card.total}?`
  const levels = levelList(
    card.levels.flatMap((l) => (l.difficulty === 'mixed' ? [] : [l.difficulty])),
  )
  const description = `${levels}, ${formatShareDate(date)}. Same questions, one attempt each.`
  const image = `${origin}/api/v1/scorecards/${date}/${scores}/${points}.png`
  return {
    'og:title': title,
    'og:description': description,
    'og:url': `${origin}/beat/${date}/${scores}/${points}`,
    'og:image': image,
    'og:image:alt': `Tengle Scorecard with a total of ${card.total}`,
    'twitter:title': title,
    'twitter:description': description,
    'twitter:image': image,
  }
}

/** Every value is a number, a date or fixed words that `parseScorecard` has checked, so none needs escaping. */
export function withPreview(html: string, preview: Record<string, string>): string {
  return html.replace(/<meta\s[^>]*>/g, (tag) => {
    const name = /(?:property|name)="([^"]+)"/.exec(tag)?.[1]
    const value = name && preview[name]
    return value ? tag.replace(/content="[^"]*"/, `content="${value}"`) : tag
  })
}

export default async function middleware(request: Request): Promise<Response | undefined> {
  const slot = process.env.ADSENSE_SLOT?.trim() ?? ''
  const ads = /^\d{6,20}$/.test(slot)
  const preview = challengePreview(request.url)
  if (!ads && !preview) return
  if (request.method !== 'GET' || request.headers.has(INNER)) return
  try {
    const page = await fetch(new URL('/index.html', request.url), {
      headers: { [INNER]: '1' },
      redirect: 'manual',
      signal: AbortSignal.timeout(3000),
    })
    if (page.status !== 200 || !page.headers.get('content-type')?.startsWith('text/html')) return
    const html = preview ? withPreview(await page.text(), preview) : await page.text()
    if (!ads) {
      // The page as it would have been served, with its own policy. These three describe the bytes, which changed.
      const headers = new Headers(page.headers)
      for (const name of ['content-length', 'content-encoding', 'etag']) headers.delete(name)
      return new Response(html, { headers })
    }
    const nonce = btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(18))))
    return new Response(withAds(html, slot, nonce), {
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
