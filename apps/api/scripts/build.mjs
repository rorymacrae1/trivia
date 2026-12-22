// Production bundle for the container image (ADR-0016). The workspace packages export TypeScript source and the
// API runs through tsx in development, so the image runs plain JS built here instead.
//
// - @t10/* workspace code (and the committed content, for the import step) is bundled in.
// - npm dependencies stay external: the image installs them with `npm ci --omit=dev`.
// - Output goes to dist/bin/ so `new URL('../../migrations', import.meta.url)` in src/platform/db.ts still
//   resolves to apps/api/migrations. The CI `image` job proves it by migrating a real database from the image.
import { build } from 'esbuild'
import { readFileSync } from 'node:fs'

const pkg = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'))
const external = Object.keys(pkg.dependencies).filter((name) => !name.startsWith('@t10/'))

await build({
  absWorkingDir: new URL('..', import.meta.url).pathname,
  entryPoints: {
    server: 'src/server.ts',
    migrate: 'scripts/migrate.ts',
    'content-import': 'scripts/content-import.ts',
    retention: 'scripts/retention.ts',
    'league-review': 'scripts/league-review.ts',
  },
  outdir: 'dist/bin',
  outExtension: { '.js': '.mjs' },
  bundle: true,
  platform: 'node',
  format: 'esm',
  target: 'node22',
  sourcemap: true,
  // Subpaths too (drizzle-orm/node-postgres, ...).
  external: external.flatMap((name) => [name, `${name}/*`]),
  logLevel: 'info',
})
