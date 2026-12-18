import type { TestProject } from 'vitest/node'
import { randomUUID } from 'node:crypto'
import pg from 'pg'
import { getContainerRuntimeClient } from 'testcontainers'
import { PostgreSqlContainer, type StartedPostgreSqlContainer } from '@testcontainers/postgresql'
import { runMigrations } from '../../src/platform/migrate'

export const POSTGRES_IMAGE = 'postgres:17-alpine'

declare module 'vitest' {
  export interface ProvidedContext {
    /** Owner-role URL of a migrated Testcontainers Postgres; null when no container runtime is available. */
    databaseUrl: string | null
  }
}

/** One container per run, migrated once (ADR-0008 §6). Set REQUIRE_DOCKER=1 (CI) to fail instead of skip. */
export default async function setup(
  project: TestProject,
): Promise<(() => Promise<void>) | undefined> {
  // Escape hatch for machines without Docker: a throwaway Postgres server (superuser URL). Never used in CI.
  const external = process.env.INTEGRATION_DATABASE_URL
  if (external) {
    const name = `t10_it_${randomUUID().replaceAll('-', '')}`
    const admin = new pg.Client({ connectionString: external })
    await admin.connect()
    await admin.query(`create database ${name}`)
    const url = new URL(external)
    url.pathname = `/${name}`
    await runMigrations(url.toString())
    project.provide('databaseUrl', url.toString())
    return async () => {
      await admin.query(`drop database ${name} with (force)`)
      await admin.end()
    }
  }

  try {
    await getContainerRuntimeClient()
  } catch (err) {
    if (process.env.REQUIRE_DOCKER === '1') throw err
    console.warn(
      '\n[integration] SKIPPED: no Docker-compatible container runtime found ' +
        `(${(err as Error).message}). Start Docker (or colima/podman and set DOCKER_HOST) and re-run; ` +
        'CI sets REQUIRE_DOCKER=1 so this never skips there.\n',
    )
    project.provide('databaseUrl', null)
    return undefined
  }

  const container: StartedPostgreSqlContainer = await new PostgreSqlContainer(
    POSTGRES_IMAGE,
  ).start()
  const url = container.getConnectionUri()
  await runMigrations(url)
  project.provide('databaseUrl', url)
  return async () => {
    await container.stop()
  }
}
