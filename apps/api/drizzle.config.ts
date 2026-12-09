import { defineConfig } from 'drizzle-kit'

export default defineConfig({
  dialect: 'postgresql',
  // Each module's tables.ts. A barrel in platform/ would import modules, which the lint rules forbid.
  schema: './src/modules/*/tables.ts',
  out: './migrations',
  migrations: { schema: 'drizzle', table: '__drizzle_migrations' },
  strict: true,
  verbose: true,
})
