import { existsSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

export const CONTENT_ROOT = fileURLToPath(new URL('..', import.meta.url))
export const DRAFTS_DIR = join(CONTENT_ROOT, 'drafts')
// T10_EDITORIAL_LOG lets a trial run write somewhere other than the committed log.
export const LOG_PATH = process.env.T10_EDITORIAL_LOG ?? join(CONTENT_ROOT, 'editorial-log.jsonl')
export const RETIRED_PATH = join(CONTENT_ROOT, 'retired-ids.json')

export const isReport = (path: string) => path.endsWith('.report.json')

/** Draft files under `paths` (files or folders, searched recursively); report files are skipped. */
export function draftFiles(paths: string[]): string[] {
  const out: string[] = []
  const walk = (p: string) => {
    if (!existsSync(p)) throw new Error(`not found: ${p}`)
    if (statSync(p).isDirectory()) {
      for (const name of readdirSync(p).toSorted()) walk(join(p, name))
    } else if (p.endsWith('.json') && !isReport(p)) out.push(resolve(p))
  }
  for (const p of paths) walk(p)
  return out
}

export const readJson = (path: string): unknown => JSON.parse(readFileSync(path, 'utf8'))
export const writeJson = (path: string, value: unknown) =>
  writeFileSync(path, `${JSON.stringify(value, null, 2)}\n`)
export const reportPathOf = (draftPath: string) => draftPath.replace(/\.json$/, '.report.json')
