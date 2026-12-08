# ADR-0012: Hosting pattern, scale and capacity (10k → 1M DAU)

Status: Proposed · Date: 2026-12-08 · Implements: [PRD](../../PRD.md) v1.2 §11.1, §11.2, §11.5, §12.1 · Amends: [ADR-0008](0008-backend-architecture.md) (hosting), [ADR-0010](0010-server-authoritative-rounds.md) (idempotency lookup order), [ADR-0011](0011-data-model.md) (partitioning, `daily_attempt`) · Related: [ADR-0013](0013-pwa-and-native-path.md)

## Context

User decisions (2026-12-08): a scalable **container host with managed PostgreSQL in the UK/EU**, provider-agnostic; **10k DAU at launch**, with a design path to **1M DAU**; UK GDPR with EU data residency. The backend is a Fastify modular monolith on one Postgres (ADR-0008). Every Daily and Unlimited action is a short write transaction with a row lock (ADR-0010), so Postgres write throughput is the constraint that matters. Everything else scales horizontally.

All numbers below are **estimates** from stated assumptions. Validate them with beta telemetry and the load tests in §7. Prices are deliberately absent: none were researched.

## Decision drivers

| Driver | Measure |
|---|---|
| Answer acknowledgement (PRD §11.1) | p95 action server latency < 150 ms, end to end < 500 ms (ADR-0008 §5) |
| Fairness under load | No double scoring or double Daily attempt at any scale; deadline decided by server receive time |
| Residency | All player data (DB, backups, logs, analytics) in an EU region; UK users served from it |
| Cost proportional to use | Add each component only when a measured trigger fires (§8) |
| Small team | One deployable image, one database, no broker or cache cluster at launch |
| Reversibility | Make the cheap now choices that keep partitioning and replicas possible later without rewriting keys |

## Options considered: hosting pattern

| | **A. Regional container platform + managed Postgres, CDN in front, one hostname (chosen)** | B. Serverless functions + serverless Postgres | C. Self-managed VMs or Kubernetes |
|---|---|---|---|
| Fit for row-locked short transactions | Long-lived pools, predictable latency | Connection churn; needs an HTTP or proxy driver; cold starts on the action path | Good |
| Same-origin cookie (ADR-0009) | CDN path routing `/api/*` → API | Usually possible | Possible |
| Background jobs (sweeper, push, aggregation) | Same image, worker entrypoint | Needs a separate scheduler product | Native |
| Ops load for 1–2 developers | Low | Lowest | **High** (patching, upgrades, HA) |
| Portability | High (OCI image + `DATABASE_URL`) | Low (platform-specific runtime) | High |
| Scale ceiling for this workload | Postgres primary, not the platform | Same | Same |

**Decision: pattern A.** It matches the ADR-0008 runtime (plain Node process in a container) and keeps the vendor a two-way door: the contract with the host is an OCI image, environment variables, a health check and a Postgres URL. Kubernetes is rejected: no org or scale driver needs it, even at 1M DAU.

Required host capabilities (vendor selection checklist; vendor still open, PRD §18):

| Capability | Requirement |
|---|---|
| Region | One EU region close to the UK (Ireland or Frankfurt class). UK→EEA transfer is covered by UK adequacy regulations (**confirm with legal review**) |
| Containers | ≥ 2 instances across zones, autoscaling on CPU or concurrency, rolling deploys, health checks, secrets store |
| Managed Postgres | Current major version, HA standby in another zone with automatic failover, PITR ≥ 7 days, read replicas, in-region connection pooler (or room to run PgBouncer), encryption at rest |
| CDN/WAF | Path-based routing to two origins on one hostname, per-IP rate rules, ability to **strip client IP headers** on the analytics route (ADR-0008 §9; verify) |
| Logs/metrics | OTLP export, log retention configurable to 30 days, EU storage |

## Decision

### 1. Topology

```mermaid
flowchart LR
  user["Browser · installed PWA · native app (later)"]
  cdn["CDN + WAF<br/>one public hostname"]
  subgraph region["One EU region · 2+ zones"]
    static["Static SPA origin<br/>(object storage or host static)"]
    api["API containers ×N<br/>Fastify, stateless"]
    worker["Worker container<br/>same image, jobs entrypoint (Stage 2)"]
    pool["Pooler<br/>transaction mode (Stage 2)"]
    pg[("Managed Postgres<br/>primary + HA standby")]
    replica[("Read replica (Stage 3)")]
    kv[("Redis-compatible store<br/>rate limits only (Stage 2)")]
  end
  vendor["Cookieless analytics<br/>EU-hosted vendor"]
  user --> cdn
  cdn -- "/, /assets/*, /sw.js, /manifest.webmanifest" --> static
  cdn -- "/api/*" --> api
  cdn -- "/ingest/* (IP stripped)" --> vendor
  api --> pool --> pg
  worker --> pool
  pg -. async .-> replica
  api -.-> kv
```

- One hostname keeps the session cookie first-party (ADR-0009 §2) and CSP `connect-src 'self'`.
- Backups and PITR stay in the same EU region plus one cross-region EU copy for disaster recovery.

### 2. Capacity model (estimates)

Assumptions: 4 rounds per DAU per day (ADR-0011); 9 actions per round (6 submit/skip, about 2 extra skip/goto, 1 finish/expire); per round also 1 start, 1 results and 0.5 resume reads; 8 other reads per DAU (me, today, history, stats, categories). That gives **≈ 55 API requests and ≈ 40 write transactions per DAU per day**. Peak hour = 12 % of daily traffic; peak minute = 2× the peak-hour average. 2 KB per round across `round`, `round_question`, `round_answer` with indexes; `round_action` ≈ 2.3 KB per row with its stored `response`.

| | Stage 1 · 10k DAU | Stage 2 · 100k DAU | Stage 3 · 1M DAU |
|---|---|---|---|
| API requests / day | 550k | 5.5M | 55M |
| Peak burst requests / s | ≈ 37 | ≈ 370 | ≈ 3,700 |
| Peak burst write tx / s | ≈ 27 | ≈ 270 | ≈ 2,700 |
| Rounds / day | 40k | 400k | 4M |
| Play-table growth (excl. `round_action`) | ≈ 80 MB/day · 29 GB/yr | ≈ 0.8 GB/day · 290 GB/yr | ≈ 8 GB/day · 2.9 TB/yr |
| `round_action` growth | ≈ 0.9 GB/day | ≈ 9 GB/day | ≈ 90 GB/day before §5 compaction |
| Client analytics events / day (10 per DAU) | 100k | 1M | 10M |

Reading: Stage 1 is trivial for one small primary. Stage 2 is comfortable for one well-sized primary with a pooler. Stage 3 write rates are plausible for a single large primary but **must be proven by load test**; the capacity risk is storage growth and vacuum, not CPU. Write sharding is not planned.

### 3. Read and write paths

| Request | Path | Caching |
|---|---|---|
| SPA shell, hashed assets | CDN → static | `/assets/*` `public, max-age=31536000, immutable`; `index.html`, `sw.js`, `manifest.webmanifest` `no-cache` |
| `GET /api/v1/categories` | CDN → API | `public, max-age=60, s-maxage=300` |
| Daily content and reveal payloads (§4) | CDN → API (first fetch), then edge | `public, max-age=31536000, immutable` |
| `GET /daily/today`, `/me`, `/rounds/:id`, `/me/history`, `/me/stats` | API → primary (history and stats → replica at Stage 3) | `private, no-store` |
| `POST /rounds`, `POST /rounds/:id/actions` | API → pooler → primary, one transaction | `no-store` |

In-process caches in each API instance: question versions (immutable, LRU, no invalidation), today's and tomorrow's Daily composition (immutable once published), categories (5 min TTL). This removes almost all content reads from the database.

Write path per action (ADR-0010 §3, amended): `BEGIN` → `SELECT round FOR UPDATE` → idempotency lookup → reducer in memory → update ≤ 2 slot rows + round → insert `round_action` → on finish: `daily_progress` upsert, streak recompute, `job` insert → `COMMIT`. About 6–9 statements, one row lock scoped to one player's round, so there is no cross-player contention.

### 4. Daily challenge as an immutable cacheable payload

The Daily for `(dateKey, difficulty)` is identical for everyone and never changes after publish (ADR-0011). Two immutable JSON documents per Daily slot are generated at import time:

| Document | Contents | Never contains |
|---|---|---|
| `content` | `dateKey`, `difficulty`, 6 × `{ position, questionId, contentVersion, prompt, rankHint, categoryId }` | Answers, aliases, ranks, values, sources |
| `reveal` | Ranked answers with values, extras, methodology, effective date, sources, explanations | Player data |

- URL: `/api/v1/c/{kind}/{dateKey}/{difficulty}/{token}.json`, where `token = base64url(HMAC-SHA-256(CONTENT_URL_SECRET, kind|dateKey|difficulty|contentHash))[0..22]`. The URL is a **capability**: it appears only in the `POST /rounds` response (`content`) and in results after finish (`reveal`). Prompts are therefore not readable before the player's timer starts, which preserves ADR-0010's rule that the intro never reveals questions.
- Sharing a capability URL leaks no more than a screenshot would. Probing via throwaway guests remains the known limitation in ADR-0009 §4.
- **Staging:** Stage 1 returns prompts and reveal inline (as ADR-0010 specifies). From Stage 2 the responses add `contentUrl` / `revealUrl` (additive in `/api/v1`), clients prefer the URL, and the CDN serves 3 + 3 objects per day to every player. Unlimited reveals follow the same pattern per `(questionId, contentVersion)`.
- The service worker never caches these (ADR-0013); the CDN does.

### 5. Data growth: partitioning and retention

Decide the shapes now; partition the big tables only when a trigger fires.

| Table | Now (M5) | Trigger | Later |
|---|---|---|---|
| `round_action` | **Range-partitioned by `received_at`, weekly, from the first migration.** Partitions older than 5 weeks are dropped | — | Stage 2: store `response = NULL`; a replay returns the current `RoundView` with `replayed: true` (safe because the client keeps one action in flight per round). Cuts ~90 % of the volume |
| One Daily attempt | New `daily_attempt (player_id, daily_date, difficulty, round_id)` PK, claimed in the start transaction. The ADR-0011 partial unique index on `round` stays as a second guard until `round` is partitioned | `daily_attempt` > ~500M rows | Range-partition by `daily_date` (partition key is in the PK) |
| `round`, `round_question`, `round_answer` | Unpartitioned; UUIDv7 `round_id` | Any table > ~500M rows, or autovacuum regularly behind at peak | Range-partition all three by `round_id` (UUIDv7 time ranges, monthly); the PKs already contain the key. Drop the partial unique index on `round` (uniqueness now lives in `daily_attempt`) |
| `daily_progress` | PK `(player_id, daily_date)` | > ~500M rows | Range-partition by `daily_date` |
| Unlimited answer detail | Kept | Product decision on retention (PRD §18) | Optionally compact finished Unlimited rounds older than 12 months into a summary (score, counts, time) |

Partitioning `round_action` on day one is cheap at 10k DAU and very expensive to retrofit on a hot, large table. Uniqueness of `(round_id, idempotency_key)` can't span partitions, so it's enforced by the round row lock: lock first, then look up (ADR-0010 amendment).

### 6. Connections, queues and replicas

- **Pooling.** Stage 1: each instance holds a `pg` pool (`DATABASE_POOL_MAX` ≈ 10) directly against the primary. Stage 2: a transaction-mode pooler in front. Rules from now on, so the switch is free: no session state outside a transaction (`SET LOCAL` only), no `LISTEN/NOTIFY`, no session advisory locks, no named prepared statements.
- **Queues: Postgres `job` table** (`kind`, `payload`, `run_at`, `attempts`, `locked_until`, `dedupe_key UNIQUE`), claimed with `FOR UPDATE SKIP LOCKED`. Jobs inserted inside the finalisation transaction give transactional-outbox semantics with no broker. Uses: analytics forwarding, leaderboard aggregation, achievements, push fan-out, vendor deletion propagation, magic-link email (post-MVP). Library vs hand-rolled is decided in M5e (new runtime dependency → ADR). A managed broker is added only if sustained job throughput passes ~500 jobs/s or job churn measurably hurts the primary (estimates).
- **Worker process.** Stage 1: sweeper and jobs run in-process (ADR-0010 §4). Stage 2: same image, separate `worker` entrypoint, so API latency is isolated from fan-out work.
- **Read replicas** (Stage 3, or earlier if triggered): only for staleness-tolerant reads: history, stats, leaderboards, reporting. Never for `/daily/today`, `/me` or anything after a write in the same flow (read-your-writes). Reporting and analytics SQL never run on the primary; until a replica exists they run on a nightly export.
- **Rate-limit store.** In-memory per instance while instances ≤ 2 (ADR-0009 §4), plus coarse per-IP WAF rules. Stage 2: a managed Redis-compatible store, used for rate limits only.

### 7. Leaderboards and streaks

| Feature | Strategy | Why it scales |
|---|---|---|
| Streak | Per-player `player_streak` row recomputed in finalisation (ADR-0010 §6) | O(1) per player, no global aggregation |
| Daily **friend** leaderboard | `daily_progress` PK lookups for the friend ids `(player_id, daily_date)` | O(friends); no precomputation |
| Daily **global** rank (if the product adds it) | `daily_score_histogram (daily_date, scope, score, players)` updated by a job every 60 s from rounds finished since a watermark. Scores are integers 0–60 per round and 0–180 total, so rank = 1 + Σ players with a higher score. Top 100 from index `(daily_date, total_score DESC)` | Exact rank in ≤ 181 rows; no hot counters in the play transaction; no Redis sorted sets |
| Unlimited weekly leaderboard | Per-player `unlimited_weekly (player_id, iso_week, points, rounds)` upserted in finalisation | Writes only the player's own row |

Leaderboard eligibility stays `leaderboard_eligible` (ADR-0011) and the replay limitation in ADR-0009 §4 must be closed in the leaderboard ADR first.

### 8. Cost-aware stages

| Stage | Add | Trigger (any) |
|---|---|---|
| 0 · Beta (< 1k DAU) | 2 small API instances, smallest HA-capable Postgres, CDN | — |
| 1 · Launch (10k) | HA standby + PITR verified by a restore drill, alerts on ADR-0008 SLOs | Public launch |
| 2 · Growth (100k) | Pooler, worker process, Redis-compatible rate-limit store, capability URLs on the CDN, `round_action` response compaction | > 2 API instances at peak; pool wait p95 > 20 ms; > 40 % primary CPU at peak; `round_action` > 50 GB |
| 3 · Scale (1M) | Read replica(s), larger primary (vertical first), partitioning of play tables, histogram leaderboards, push fan-out batching | > 60 % primary CPU at peak after query tuning; any play table > 500M rows; vacuum lag alerts; replica needed for reporting |

Scaling the primary vertically comes before any horizontal database work. Multi-region active-active is out of scope: it buys nothing for a game with a London-dated Daily and costs consistency.

### 9. Availability targets (estimates)

| Failure | Target | Behaviour |
|---|---|---|
| One API instance | No player impact | LB health checks; retries reuse the same `Idempotency-Key` |
| Zone or primary failure | RTO ≤ 5 min (HA failover), RPO ≈ 0 for committed data (verify the vendor's replication mode) | In-flight actions fail and retry; rounds whose grace lapses during failover expire (accepted, documented) |
| Region loss | RTO ≤ 24 h, RPO ≤ 15 min (cross-region backup) | Status page; Daily for affected dates stays immutable on restore |
| Bad deploy | Rollback ≤ 10 min | Expand → migrate → contract migrations (ADR-0008) keep the previous image compatible |

### 10. Load-test plan

Tool: k6 (dev tooling in `loadtest/`, not a runtime dependency). Environment: staging sized like production, seeded with 10× the stage's DAU in synthetic players and ≥ 1,080 synthetic questions. A post-run invariant script checks: one Daily attempt per `(player, date, difficulty)`, `round.score = Σ points`, one `round_action` per idempotency key, streaks equal a full recompute.

| Scenario | Shape | Pass |
|---|---|---|
| Steady peak | 1.5× the stage's peak burst for 30 min | ADR-0008 SLOs; errors < 0.1 %; pool wait p95 < 20 ms |
| Reset spike | 0 → peak in 60 s at 00:00 and 07:00 London | Same; no 5xx from pool exhaustion |
| Deadline storm | 20 % of rounds expire in the same minute | Sweeper lag < 2 min; grace-accepted submits counted correctly |
| Retry storm | 10 % of actions retried 3× with the same key | Zero double scoring |
| Soak | 2 h at stage average | No memory growth; autovacuum keeps up |
| Failover drill | Kill an instance; trigger DB failover mid-test | Invariants hold; recovery inside §9 targets |

Gates: Stage 1 scenarios pass at **3× Stage 1 peak** before public launch (plan M8). Each later stage is tested at 2× its peak before its trigger is expected to fire.

## Consequences

- Launch runs on two containers and one HA Postgres; nothing in Stages 2–3 changes the public contract except additive URL fields.
- **One-way doors:** single EU region for data; `daily_attempt` as the attempt guard; `round_action` partitioned by time; UUIDv7 round ids as the future partition key.
- **Two-way doors:** host vendor, pooler product, job library, when each stage starts, histogram vs list leaderboards.
- **Risks:** Stage 3 write rate unproven (mitigation: load test at Stage 2 for 2× peak, vertical headroom, response compaction); CDN IP stripping unverified (fallback: route analytics through the API); failover can expire in-flight rounds (accepted, rare).
