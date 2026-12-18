/**
 * Where the SPA's data comes from (ADR-0008 §7, plan M5f). `local`: the prototype's bundled questions and
 * localStorage. `api`: the /api/v1 backend, same origin. Fixed at build time by `VITE_DATA_SOURCE`, so the
 * unused side can be tree-shaken; the default flips to `api` at the end of M5f.
 */
export type DataSource = 'local' | 'api'

export function dataSourceOf(value: string | undefined): DataSource {
  return value === 'api' ? 'api' : 'local'
}

// Written out (not `dataSourceOf(...)`) so the build folds it to a constant and drops the other side's code.
export const DATA_SOURCE: DataSource = import.meta.env.VITE_DATA_SOURCE === 'api' ? 'api' : 'local'
