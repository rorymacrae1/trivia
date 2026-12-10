/**
 * The import runs as t10_content (CONTENT_DATABASE_URL). Only an explicit NODE_ENV=development may fall back
 * to DATABASE_URL (the owner role on a local database); anywhere else the owner URL is never used.
 */
export function contentDatabaseUrl(env: Record<string, string | undefined>): string {
  if (env.CONTENT_DATABASE_URL) return env.CONTENT_DATABASE_URL
  if (env.NODE_ENV === 'development' && env.DATABASE_URL) return env.DATABASE_URL
  throw new Error(
    env.NODE_ENV === 'development'
      ? 'CONTENT_DATABASE_URL (or DATABASE_URL in development) is required. See apps/api/.env.example.'
      : 'CONTENT_DATABASE_URL is required outside NODE_ENV=development (no fallback to the owner DATABASE_URL).',
  )
}
