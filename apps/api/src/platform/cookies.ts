/** Value of the first cookie named `name` in a Cookie header, or undefined. No decoding: callers validate the format. */
export function readCookie(header: string | undefined, name: string): string | undefined {
  if (!header) return undefined
  for (const part of header.split(';')) {
    const eq = part.indexOf('=')
    if (eq !== -1 && part.slice(0, eq).trim() === name) return part.slice(eq + 1).trim()
  }
  return undefined
}

export interface CookieOptions {
  maxAgeSeconds: number
}

/** `__Host-` cookie: Secure, Path=/ and no Domain are mandatory; HttpOnly and SameSite=Lax per ADR-0009 §2. */
export function hostCookie(name: string, value: string, { maxAgeSeconds }: CookieOptions): string {
  return `${name}=${value}; Max-Age=${Math.max(0, Math.floor(maxAgeSeconds))}; Path=/; HttpOnly; Secure; SameSite=Lax`
}
