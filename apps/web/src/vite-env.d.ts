/// <reference types="vite/client" />

/** True in a build made on Vercel (ADR-0021): elsewhere there is no `/_vercel/insights` script to load. */
declare const ANALYTICS: boolean

/** The commit and kind of deploy, to label errors with (ADR-0023). */
declare const RELEASE: { commit: string; environment: string }

interface ImportMetaEnv {
  /** `local` (default until the M5f cutover) or `api`. See src/data/source.ts. */
  readonly VITE_DATA_SOURCE?: string
  /** Where browser errors go (ADR-0023). Unset: nowhere. */
  readonly VITE_SENTRY_DSN?: string
}

interface ImportMeta {
  readonly env: ImportMetaEnv
}
