import { IMPORT_MAX_BYTES, IMPORT_MAX_RESULTS, type ImportRequest } from '@t10/contracts'
import type { Clock, RoundResult } from '@t10/domain'
import type { Api } from '../data/api/endpoints'
import type { ProgressRepository } from '../data/repositories/types'

export interface ImportSummary {
  /** New on the server, or already there from an earlier attempt: both count as brought over. */
  imported: number
  /** Results the server couldn't store (corrupt or tampered data). */
  rejected: number
}

/** ADR-0009 §6: the one-time offer to bring this device's prototype history to the server. */
export interface HistoryImport {
  /** Rounds to offer; 0 when there is nothing to ask (none, already imported, declined, local mode). */
  offer(): Promise<number>
  run(): Promise<ImportSummary>
  decline(): Promise<void>
}

/** Local mode keeps its history where it is. */
export const noHistoryImport: HistoryImport = {
  offer: async () => 0,
  run: async () => ({ imported: 0, rejected: 0 }),
  decline: async () => {},
}

const encoder = new TextEncoder()
const bytes = (value: unknown) => encoder.encode(JSON.stringify(value)).length
/** `{"format":"t10-local-v2","results":[]}`: the body around the results. */
const ENVELOPE = bytes({ format: 't10-local-v2', results: [] })

/** Splits results into bodies within the server's 1 MB limit, keeping their order. */
export function importBodies(
  results: readonly RoundResult[],
  maxBytes = IMPORT_MAX_BYTES,
): ImportRequest[] {
  const bodies: ImportRequest[] = []
  let batch: RoundResult[] = []
  let size = ENVELOPE
  for (const r of results) {
    const add = bytes(r) + (batch.length > 0 ? 1 : 0)
    if (batch.length > 0 && size + add > maxBytes) {
      bodies.push({ format: 't10-local-v2', results: batch })
      batch = []
      size = ENVELOPE
    }
    size += bytes(r) + (batch.length > 0 ? 1 : 0)
    batch.push(r)
  }
  if (batch.length > 0) bodies.push({ format: 't10-local-v2', results: batch })
  return bodies
}

export class ApiHistoryImport implements HistoryImport {
  constructor(
    private readonly api: Api,
    private readonly progress: ProgressRepository,
    private readonly clock: Clock,
  ) {}

  /** Newest first is what matters if there are too many: the prototype keeps at most 500 anyway. */
  private async results() {
    return (await this.progress.getLocalResults()).slice(-IMPORT_MAX_RESULTS)
  }

  async offer() {
    if (await this.progress.getImportMark()) return 0
    return (await this.results()).length
  }

  async run() {
    const summary: ImportSummary = { imported: 0, rejected: 0 }
    for (const body of importBodies(await this.results())) {
      // One key per body: a retry of the same body is answered `alreadyImported`, which counts as done.
      const res = await this.api.importHistory(body, crypto.randomUUID())
      summary.imported += res.imported + res.alreadyImported
      summary.rejected += res.rejected.length
    }
    await this.progress.saveImportMark({
      at: this.clock.now(),
      count: summary.imported,
      declined: false,
    })
    return summary
  }

  async decline() {
    await this.progress.saveImportMark({ at: this.clock.now(), count: 0, declined: true })
  }
}
