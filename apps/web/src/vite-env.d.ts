/// <reference types="vite/client" />

/** True in a build made on Vercel (ADR-0021): elsewhere there is no `/_vercel/insights` script to load. */
declare const ANALYTICS: boolean

interface ImportMetaEnv {
  /** `local` (default until the M5f cutover) or `api`. See src/data/source.ts. */
  readonly VITE_DATA_SOURCE?: string
}

interface ImportMeta {
  readonly env: ImportMetaEnv
}
