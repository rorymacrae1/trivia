import { spawnSync } from 'node:child_process'
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, test } from '@playwright/test'
import { bank } from './fixtures'

const run = (file: string, ...args: string[]) =>
  spawnSync(
    process.execPath,
    ['packages/content/scripts/generate-daily-schedule.mjs', '--file', file, ...args],
    {
      encoding: 'utf8',
    },
  )

const scratch = () => join(mkdtempSync(join(tmpdir(), 'sched-')), 'schedule.json')

test.describe('generate-daily-schedule', () => {
  test('refuses to run when an existing entry pins a stale contentVersion, leaving the file untouched', () => {
    const id = bank[0]?.id
    const stale = {
      schemaVersion: 1,
      timeZone: 'Europe/London',
      salt: 't10-daily-v1',
      entries: {
        '2999-01-01': {
          generatedAt: '2026-12-08T10:00:00Z',
          prototype: true,
          easy: [{ id, contentVersion: 99 }],
          medium: [],
          hard: [],
        },
      },
    }
    const path = scratch()
    const text = `${JSON.stringify(stale, null, 2)}\n`
    writeFileSync(path, text)
    const result = run(path, '--allow-draft', '--days', '2')
    expect(result.status).not.toBe(0)
    expect(result.stderr).toMatch(/pins/)
    expect(readFileSync(path, 'utf8')).toBe(text)
  })

  test('without --allow-draft it never schedules a draft', () => {
    const path = scratch()
    const result = run(path, '--days', '1')
    // Too few approved questions: it stops and names the flag. Enough: every pick is approved.
    if (result.status !== 0) {
      expect(result.stderr).toMatch(/allow-draft/)
      return
    }
    const { entries } = JSON.parse(readFileSync(path, 'utf8')) as {
      entries: Record<string, Record<'easy' | 'medium' | 'hard', { id: string }[]>>
    }
    const picked = Object.values(entries).flatMap((day) => [
      ...day.easy,
      ...day.medium,
      ...day.hard,
    ])
    expect(picked).not.toHaveLength(0)
    const status = new Map(bank.map((q) => [q.id, q.verification.approvalStatus]))
    expect(picked.filter((ref) => status.get(ref.id) !== 'verified')).toEqual([])
  })
})
