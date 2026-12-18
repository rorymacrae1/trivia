/// <reference types="vite/client" />

interface ImportMetaEnv {
  /** `local` (default until the M5f cutover) or `api`. See src/data/source.ts. */
  readonly VITE_DATA_SOURCE?: string
}

interface ImportMeta {
  readonly env: ImportMetaEnv
}
