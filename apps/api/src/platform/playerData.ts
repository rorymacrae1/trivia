import { eq, getTableColumns, getTableName, inArray, type Column } from 'drizzle-orm'
import type { PgColumn, PgTable } from 'drizzle-orm/pg-core'
import type { Db } from './db'

export type ExportRow = Record<string, unknown>
export type DbReader = Pick<Db, 'select'>

/**
 * A table holding rows that belong to one player (ADR-0009 §7, ADR-0011). Every module registers its
 * player-owned tables in `src/playerData.ts`; the export reads them and the fitness tests fail on any table
 * that references `player` (directly or through another owned table) without being registered.
 * Deletion is `DELETE FROM player`: every owned table must cascade from it.
 */
export interface PlayerOwnedTable {
  /** SQL table name. */
  name: string
  /** The player's rows, keyed by SQL column name, JSON-ready. */
  rows(db: DbReader, playerId: string): Promise<ExportRow[]>
}

function toJson(value: unknown): unknown {
  if (value instanceof Date) return value.toISOString()
  if (Buffer.isBuffer(value)) return value.toString('base64')
  return value
}

/** A table owned through a column equal to the player id. `omit` lists SQL columns never exported (credentials). */
export function ownedBy<T extends PgTable>(
  table: T,
  column: Column,
  options: { omit?: string[] } = {},
): PlayerOwnedTable {
  return owned(table, options, (db, playerId) =>
    db
      .select()
      .from(table as PgTable)
      .where(eq(column, playerId)),
  )
}

/** A table owned through a parent row: `column` references `parent.key`, and `parent.owner` is the player id. */
export function ownedVia<T extends PgTable>(
  table: T,
  column: Column,
  parent: { table: PgTable; key: PgColumn; owner: PgColumn },
  options: { omit?: string[] } = {},
): PlayerOwnedTable {
  return owned(table, options, (db, playerId) =>
    db
      .select()
      .from(table as PgTable)
      .where(
        inArray(
          column,
          db.select({ key: parent.key }).from(parent.table).where(eq(parent.owner, playerId)),
        ),
      ),
  )
}

function owned(
  table: PgTable,
  options: { omit?: string[] },
  select: (db: DbReader, playerId: string) => Promise<unknown[]>,
): PlayerOwnedTable {
  const omit = new Set(options.omit ?? [])
  const all = Object.entries(getTableColumns(table) as Record<string, Column>)
  for (const name of omit) {
    if (!all.some(([, c]) => c.name === name))
      throw new Error(`${getTableName(table)} has no column ${name} to omit`)
  }
  const columns = all.filter(([, c]) => !omit.has(c.name))
  return {
    name: getTableName(table),
    async rows(db, playerId) {
      const result = await select(db, playerId)
      return result.map((row) => {
        const source = row as Record<string, unknown>
        return Object.fromEntries(columns.map(([key, c]) => [c.name, toJson(source[key])]))
      })
    },
  }
}
