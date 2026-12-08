import type { z } from 'zod'

const NS = 't10:v1:'
const CURRENT_VERSION = 1

/** One migration per stored version: `migrations[v]` turns v-data into (v+1)-data. */
export type Migrations = Record<number, (data: unknown) => unknown>

let persistent = true
const listeners = new Set<() => void>()

function notify() {
  listeners.forEach((l) => l())
}

export function isPersistent(): boolean {
  return persistent
}

export function subscribePersistence(listener: () => void): () => void {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

function markUnavailable() {
  if (persistent) {
    persistent = false
    notify()
  }
}

// null marks a key removed while localStorage was unwritable.
const memory = new Map<string, string | null>()

function rawGet(key: string): string | null {
  if (memory.has(key)) return memory.get(key) ?? null
  try {
    return window.localStorage.getItem(key)
  } catch {
    markUnavailable()
    return null
  }
}

function rawSet(key: string, value: string): void {
  try {
    window.localStorage.setItem(key, value)
    memory.delete(key)
  } catch {
    markUnavailable()
    memory.set(key, value)
  }
}

function rawRemove(key: string): void {
  try {
    window.localStorage.removeItem(key)
    memory.delete(key)
  } catch {
    markUnavailable()
    memory.set(key, null)
  }
}

function backup(key: string, raw: string) {
  try {
    rawSet(`t10:corrupt:${key}`, raw)
  } catch {
    // Backup is best effort.
  }
}

/** Parse, migrate and validate. A bad value is backed up and reset for this key only. */
export function readKey<S extends z.ZodType>(
  name: string,
  schema: S,
  fallback: z.output<S>,
  migrations: Migrations = {},
): z.output<S> {
  const key = NS + name
  const raw = rawGet(key)
  if (raw === null) return fallback
  try {
    const parsed: unknown = JSON.parse(raw)
    if (
      typeof parsed !== 'object' ||
      parsed === null ||
      !('v' in parsed) ||
      typeof parsed.v !== 'number' ||
      !('data' in parsed)
    ) {
      throw new Error('bad envelope')
    }
    let version = parsed.v
    let data: unknown = parsed.data
    if (version > CURRENT_VERSION) {
      console.warn(`Ignoring ${key}: saved by a newer version`)
      return fallback
    }
    while (version < CURRENT_VERSION) {
      const migrate = migrations[version]
      if (!migrate) throw new Error(`no migration from v${version}`)
      data = migrate(data)
      version++
    }
    return schema.parse(data)
  } catch (error) {
    console.warn(`Resetting corrupt storage key ${key}`, error)
    backup(key, raw)
    rawRemove(key)
    return fallback
  }
}

export function writeKey(name: string, data: unknown): void {
  rawSet(NS + name, JSON.stringify({ v: CURRENT_VERSION, data }))
}

export function removeKey(name: string): void {
  rawRemove(NS + name)
}

export const STORAGE_PREFIX = NS
