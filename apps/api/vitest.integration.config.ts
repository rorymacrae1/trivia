import { defineConfig } from 'vitest/config'

export default defineConfig({
  test: {
    environment: 'node',
    include: ['test/integration/**/*.test.ts'],
    globalSetup: ['test/integration/globalSetup.ts'],
    // One Postgres container per run (ADR-0008 §6); image pull can be slow on a cold cache.
    hookTimeout: 120_000,
    testTimeout: 30_000,
    // CREATE DATABASE ... TEMPLATE fails while any other session is connected to the template.
    fileParallelism: false,
  },
})
