# ADR-0015: Background jobs (hand-rolled Postgres queue on the `job` table)

Status: Proposed · Date: 2026-12-18 · Implements: [ADR-0012](0012-scale-and-capacity.md) §6 ("library vs hand-rolled is decided in M5e"), [ADR-0011](0011-data-model.md) `job` amendment, [ADR-0010](0010-server-authoritative-rounds.md) §5.5 · Related: [ADR-0008](0008-backend-architecture.md) §9 (analytics events), [ADR-0009](0009-guest-identity-and-sessions.md) §7 (retention)

## Context

M5e needs background work for the first time:

- **Outbox events.** Round finalisation must enqueue a `round_finished` event in the same transaction (ADR-0010 §5.5), so an event exists if and only if the round finished.
- **Periodic maintenance.** Session and inactive-guest retention (ADR-0009 §7, today a manual `npm run retention`), `round_action` partition creation (ADR-0011, today only on `db:migrate`), and purging of failed jobs.
- **Later:** push fan-out (M7b), analytics forwarding (M8), leaderboard aggregation, vendor deletion propagation.

ADR-0012 §6 already fixes the shape: a Postgres `job` table claimed with `FOR UPDATE SKIP LOCKED`, no broker. It also fixes the rules any solution must follow so a transaction-mode pooler can be added later: no `LISTEN/NOTIFY`, no session advisory locks, no session state outside a transaction. Stage 1 runs jobs in the API process; Stage 2 moves them to a `worker` entrypoint of the same image.

The open choice is a library or our own runner.

## Decision drivers

| Driver                     | Implication                                                                                                                                                        |
| -------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Transactional enqueue      | Enqueue must run on the caller's Drizzle transaction                                                                                                               |
| Pooler-ready (ADR-0012 §6) | Polling only; no `LISTEN/NOTIFY`, no session advisory locks                                                                                                        |
| One migration system       | Tables are Drizzle-generated, committed, reviewed; roles are least-privilege (`t10_app` has no DDL)                                                                |
| Privacy (ADR-0009 §7)      | Every table is checked against the player-data registry; payloads carry no personal data                                                                           |
| Volume                     | Stage 1: about one `round_finished` per finished round plus a handful of periodic jobs per day. Far below the ~500 jobs/s that ADR-0012 sets as the broker trigger |
| Testability                | Time comes from the injected `Clock`, so integration tests drive jobs with the test clock                                                                          |

## Options considered

| Option                                                      | Fit                                                                                                                                                                                                                                                                                                             | Cost                                                                                                                                                                                                                                                                 |
| ----------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Hand-rolled runner on the ADR-0011 `job` table (chosen)** | All drivers met by construction; ~250 lines plus tests                                                                                                                                                                                                                                                          | We own retries, leases and scheduling. Features beyond those (rate-limited queues, dashboards, RRULE) are not available                                                                                                                                              |
| [pg-boss](https://pgboss.io/)                               | Strong: relies on `SKIP LOCKED`; polling workers with **optional** `LISTEN/NOTIFY` ("can't run through PgBouncer in transaction or statement pooling mode"); "send or complete jobs inside your existing transaction with adapters for Drizzle"; cron and RRULE schedules. Requires Node ≥ 22.12, Postgres ≥ 13 | Owns its own schema (`pgboss` by default) and migrates it from `start()` unless `migrate: false`. That is a second migration system beside drizzle-kit, run with DDL rights the app role doesn't have, and tables outside our privacy review. New runtime dependency |
| [Graphile Worker](https://worker.graphile.org/docs)         | Mature; crontab with backfill                                                                                                                                                                                                                                                                                   | "Uses `LISTEN`/`NOTIFY` to be informed of jobs", which ADR-0012 §6 rules out behind a transaction pooler. Own schema                                                                                                                                                 |
| Managed broker (SQS, Cloud Tasks, …)                        | Scales furthest                                                                                                                                                                                                                                                                                                 | Loses transactional enqueue (needs an outbox anyway), adds a vendor, and is premature at Stage 1 (ADR-0012 §6)                                                                                                                                                       |

Sources fetched 2026-12-18. The pg-boss behaviour above is quoted from its constructor and overview pages. Its required runtime privileges were not documented on those pages (_unverified_).

## Decision

### 1. Hand-rolled runner behind a small port

The `jobs` module (`apps/api/src/modules/jobs`) owns the tables and exposes:

- `enqueue(tx, { kind, payload, runAt?, dedupeKey? })`: inserts on the caller's transaction. `ON CONFLICT (dedupe_key) DO NOTHING`.
- `runDue()`: one worker pass. Claims and runs due jobs and returns the counts.
- `schedulePeriodic()`: enqueues each periodic task once per period (§4).

Handlers are registered by kind in `buildApp`. Callers depend only on `enqueue` and the handler type, so swapping in pg-boss later is a change inside the module (a two-way door).

### 2. Tables

`job`, as specified in ADR-0011 with one addition:

| Column                                 | Notes                                                                                |
| -------------------------------------- | ------------------------------------------------------------------------------------ |
| `id bigserial` PK                      |                                                                                      |
| `kind text`                            | `CHECK kind ~ '^[a-z][a-z0-9_.]*$'`                                                  |
| `payload jsonb`                        | Ids and enums only: no personal data, no free text, no raw player ids (ADR-0008 §9)  |
| `dedupe_key text NULL`                 | `UNIQUE`. Outbox keys are `<kind>:<entity id>`                                       |
| `run_at timestamptz`                   | When it becomes due                                                                  |
| `attempts int`                         | Incremented at claim                                                                 |
| `max_attempts int`                     | Default 8 (**estimate**)                                                             |
| `locked_until timestamptz NULL`        | Lease end while running                                                              |
| `last_error text NULL`                 | Truncated to 1,000 characters, without payload                                       |
| **`failed_at timestamptz NULL`** (new) | Set when attempts are exhausted; the row is kept for 14 days (ADR-0011), then purged |
| `created_at timestamptz`               |                                                                                      |

Index `(run_at) WHERE failed_at IS NULL`.

New: **`job_schedule`** (`name text PK`, `last_period text`, `updated_at`), one row per periodic task.

Neither table references `player`, so neither is player-owned (ADR-0009 §7). A handler whose subject row was deleted with its player does nothing.

`t10_app` gets `SELECT, INSERT, UPDATE, DELETE` on both tables (ADR-0011 already grants it on `job`).

### 3. Semantics

- **At-least-once.** Every handler must be idempotent. Effects that must happen exactly once belong in the enqueuing transaction, not the handler.
- **Claim:** one short transaction selects due rows (`failed_at IS NULL AND run_at <= now AND (locked_until IS NULL OR locked_until < now)`, oldest first, `LIMIT batch`, `FOR UPDATE SKIP LOCKED`), sets `locked_until = now + lease` and `attempts = attempts + 1`, and commits. The handler then runs **outside** that transaction, so slow I/O never holds a row lock or a pooled connection mid-transaction.
- **Fencing.** Completion and failure updates match `id` **and** the claimed `attempts`. A worker whose lease expired, and whose job was reclaimed, cannot delete or reschedule the newer attempt.
- **Success** deletes the row.
- **Failure** sets `last_error` and either reschedules with backoff `min(30 s × 2^(attempts − 1), 1 h)` (**estimate**) or, at `max_attempts`, sets `failed_at`. An unknown `kind` fails permanently on its first claim.
- **Lease** 5 minutes (**estimate**). A handler must finish well inside it; long work is split into batches that re-enqueue.
- **Time** comes from the injected `Clock`, never `now()` in SQL, so behaviour is testable. Instances are NTP-synced; leases tolerate skew of seconds.

### 4. Periodic tasks

Each pass, the scheduler computes every task's current period key in UTC (daily `2026-12-18`; weekly, the date of that week's Monday, `2026-12-14`; monthly `2026-12`). Keys of one task share a format, so they order correctly as text. It claims a period with `UPDATE job_schedule SET last_period = $p WHERE name = $n AND last_period < $p` (the row is inserted on first use) and enqueues the job in the same transaction. The row update is atomic, so exactly one instance enqueues each period with no advisory lock. Missed periods (downtime) collapse into one run, which is right for maintenance.

Dedupe keys alone can't do this, because completed jobs are deleted and their keys become free again.

| Task                      | Period  | Work                                                                                                                                                       |
| ------------------------- | ------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `retention.sessions`      | daily   | `deleteExpiredSessions` (ADR-0009 §7)                                                                                                                      |
| `retention.guests`        | monthly | `deleteInactiveGuests` (ADR-0009 §7)                                                                                                                       |
| `round_action.partitions` | weekly  | `t10_create_round_action_partitions(now, 9)`; `t10_app` gets `EXECUTE` on this function only. Dropping partitions stays with `t10_maint` (it deletes data) |
| `jobs.purge_failed`       | daily   | Delete `failed_at < now − 14 days`                                                                                                                         |

`npm run retention` stays as a manual tool calling the same functions.

### 5. Where it runs

- **Stage 1:** in the API process, from `buildApp`. One pass at a time per instance, every `JOB_POLL_INTERVAL_MS` (default 5,000; 0 disables, as integration tests do), with batch `JOB_BATCH_SIZE` (default 10). The round sweeper keeps its own 60 s ticker (ADR-0010 §4); it is not a job, because a per-minute scan gains nothing from a queue.
- **Stage 2:** a `worker` entrypoint of the same image runs the job loop and the sweeper. API instances then set both intervals to 0.

### 6. First job kind: `round_finished`

Enqueued by the progress finaliser in the round's finishing transaction with `dedupe_key = round_finished:<roundId>` and payload `{ roundId }`. Until an analytics vendor exists (M8), the handler writes the ADR-0008 §9 event as a structured log line (`mode`, `difficulty`, `timing`, `end_reason`, `score`, `answered`, `skipped`, `time_used_ms`), with no player id. In M8 it forwards the same event with `distinct_id = HMAC(ANALYTICS_ID_PEPPER, player_id)`.

## Consequences

- No new runtime dependency and no second migration system. Every queue table goes through drizzle-kit and the least-privilege grants.
- We own a little concurrency code (claim, lease, fence). It is covered by integration tests: concurrent workers, expired-lease reclaim, fencing, backoff, permanent failure and once-per-period scheduling.
- Throughput is bounded by polling (default 5 s latency). That is fine for maintenance and analytics. Anything user-visible that needs sub-second latency is out of scope for this queue.
- **Revisit** (switch to pg-boss behind the same port) when we need cron/RRULE with backfill, per-kind rate limiting or concurrency, a queue dashboard, or more than ~20 job kinds. Move to a broker per ADR-0012 §6 thresholds.
- **One-way doors:** none. Table shape and port are internal.
- **Two-way doors:** library choice, intervals, lease, backoff, retention of failed jobs.

## Tests required

1. Enqueue inside a transaction that rolls back → no job. With a commit → one job. A duplicate `dedupe_key` → still one job.
2. Two workers running `runDue()` concurrently → each job runs exactly once.
3. A lease that expires → the job is reclaimed. The stale worker's completion is fenced off, and only the new attempt deletes the row.
4. A failing handler → backoff schedule, then `failed_at` at `max_attempts`. An unknown kind → failed on first claim. `jobs.purge_failed` removes rows only after 14 days.
5. `schedulePeriodic()` from two instances in the same period → one job. The next period → one more. A gap of several periods → one job.
6. `round_finished` is enqueued exactly when a round leaves `playing` (finished or abandoned), never twice, and not for a round whose transaction rolls back.
