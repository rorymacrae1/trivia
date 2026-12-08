# ADR-0011: MVP data model (PostgreSQL)

Status: Proposed · Date: 2026-12-08 · Implements: [PRD](../../PRD.md) v1.1 §12.3, §12.5 (MVP entities only) · Builds on: [ADR-0001](0001-question-data-schema.md) (question schema v2), [ADR-0007](0007-daily-reset-europe-london-and-any-order.md) §6 · Related: [ADR-0008](0008-backend-architecture.md), [ADR-0009](0009-guest-identity-and-sessions.md), [ADR-0010](0010-server-authoritative-rounds.md) · Amended by: [ADR-0012](0012-scale-and-capacity.md), [ADR-0013](0013-pwa-and-native-path.md), [ADR-0014](0014-content-editorial-workflow.md)

> **Amendment 2026-12-08 (PRD v1.2).** See "Amendments for scale, PWA and editorial" at the end of Tables: `player_session.transport`/`client`, new `daily_attempt`, `round_action` partitioned weekly from the first migration, `job`, `push_subscription` (M7), `question.provenance`, a maintenance role, and staged indexes and partitions.

## Context

The MVP needs: Player, PlayerSession, PlayerProfile, Question with answers and aliases, DailyChallenge with an immutable schedule, Round, RoundAnswer, DailyProgress and PlayerStreak. Account, Friendship, ChallengeInvite, LeaderboardEntry, Achievement and PlayerAchievement are **out of scope** and are not created now; the model leaves room for them (player id independent of auth, `leaderboard_eligible` on rounds).

The schema is the main one-way door of the backend: question ids, content versions, daily dates and round rows are referenced by history, share text and future leaderboards.

## Decision drivers

| Driver | Implication |
|---|---|
| Published content never changes (PRD §5.1, §8.4) | Versioned question rows and schedule rows are insert-only, enforced in the DB |
| One Daily attempt per difficulty (PRD §19.6) | Unique constraint, not application checks |
| Idempotency (PRD §12.5) | Unique keys for start and actions |
| Deletion on request (PRD §11.3) | Every player-owned row cascades from `player` |
| Reads the UI needs | Home (today's progress + streak), history (newest first), results (one round) are single indexed lookups |

## Options considered

| Topic | Options | Chosen | Why |
|---|---|---|---|
| Question storage | (a) one `jsonb` document per version; (b) relational answers and aliases; (c) both | **(b)** versioned columns + `question_answer` + `question_answer_alias`; `ranking` as `jsonb` | Constraints (unique rank, unique normalised alias) live in the DB; no duplicated source of truth |
| Enumerations | Postgres `ENUM` vs `text` + `CHECK` | **`text` + `CHECK`** | Adding a value is a plain constraint swap inside a migration transaction |
| Primary keys | `bigserial`, UUIDv4, UUIDv7 | **UUIDv7** for player, session, round (generated in the app); natural keys for content | Time-ordered (index locality), non-enumerable in URLs; question ids are already immutable slugs |
| Round state | event log only vs slots | **Slots (`round_answer`) + an action log (`round_action`)** | Slots mirror ADR-0006 and keep reads O(1); the log gives idempotency and an audit trail |
| Daily progress | derived on read vs table | **Table**, written in the finalisation transaction | One-row read for Home; rebuildable from `round` |

## Decision

### Conventions

- `snake_case`, `timestamptz` in UTC for instants, `date` for London daily keys (`daily_date`), always produced by `dailyKeyFromInstant` in TS, never by `current_date`.
- Every player-owned table has `player_id ... REFERENCES player(id) ON DELETE CASCADE`.
- Content tables are never deleted from; questions are retired.
- Ownership is enforced in every query (`WHERE player_id = $session_player`); another player's round returns `404`.

### ERD

```mermaid
erDiagram
  player ||--o{ player_session : has
  player ||--|| player_profile : has
  player ||--o| player_streak : has
  player ||--o{ round : plays
  player ||--o{ daily_progress : has
  category ||--o{ question : groups
  question ||--|{ question_version : "versioned as"
  question_version ||--|{ question_answer : ranks
  question_answer ||--|{ question_answer_alias : "matched by"
  daily_challenge ||--|{ daily_challenge_question : contains
  question_version ||--o{ daily_challenge_question : "pinned by"
  round ||--|{ round_question : serves
  question_version ||--o{ round_question : "pinned by"
  round_question ||--|| round_answer : "answered in"
  round ||--o{ round_action : logs
  daily_progress }o--o{ round : "points to"

  player {
    uuid id PK
    text kind
    timestamptz created_at
    timestamptz last_seen_at
  }
  player_session {
    uuid id PK
    uuid player_id FK
    bytea token_hash UK
    timestamptz expires_at
    timestamptz revoked_at
  }
  player_profile {
    uuid player_id PK
    text username UK
    text player_code UK
    text avatar_id
  }
  category {
    text id PK
    text label
    int sort_order
  }
  question {
    text id PK
    text category_id FK
    text difficulty
    int current_version
    text approval_status
  }
  question_version {
    text question_id PK
    int content_version PK
    text prompt
    text rank_hint
    jsonb ranking
    bytea content_hash
  }
  question_answer {
    text question_id PK
    int content_version PK
    smallint rank PK
    text canonical
    text value
    text fuzzy
  }
  question_answer_alias {
    text question_id PK
    int content_version PK
    text normalized PK
    smallint rank FK
    text term
    bool is_canonical
  }
  daily_challenge {
    date daily_date PK
    text difficulty PK
    timestamptz published_at
  }
  daily_challenge_question {
    date daily_date PK
    text difficulty PK
    smallint position PK
    text question_id FK
    int content_version FK
  }
  round {
    uuid id PK
    uuid player_id FK
    text mode
    date daily_date
    text difficulty
    text timing
    int duration_ms
    timestamptz ends_at
    text status
    smallint score
  }
  round_question {
    uuid round_id PK
    smallint position PK
    text question_id FK
    int content_version FK
  }
  round_answer {
    uuid round_id PK
    smallint position PK
    text status
    smallint points
  }
  round_action {
    bigint id PK
    uuid round_id FK
    uuid idempotency_key
    jsonb response
  }
  daily_progress {
    uuid player_id PK
    date daily_date PK
    smallint easy_score
    smallint medium_score
    smallint hard_score
  }
  player_streak {
    uuid player_id PK
    int current_length
    date current_end_date
    int longest_length
  }
```

### Tables

**Identity**

| Table | Columns (beyond the ERD) | Constraints and indexes |
|---|---|---|
| `player` | `kind text` (`guest`, `registered`), `merged_into uuid NULL` (reserved, ADR-0009 §5) | `CHECK kind IN (...)`; index `(last_seen_at)` for the inactive-guest job |
| `player_session` | `created_at`, `last_used_at` | `UNIQUE (token_hash)`; index `(player_id)`; index `(expires_at)` |
| `player_profile` | `username text`, `player_code text`, `avatar_id text`, `updated_at` | `UNIQUE (lower(username))`; `UNIQUE (player_code)`; `CHECK length(username) BETWEEN 3 AND 20`; `player_code` 8 chars Crockford base32 |

**Content** (app role: `SELECT` only)

| Table | Columns | Constraints and indexes |
|---|---|---|
| `category` | `id`, `label`, `icon`, `sort_order`, `active bool` | PK `id` |
| `question` | `id` (immutable slug), `category_id`, `difficulty`, `content_type`, `current_version`, **mutable editorial fields:** `approval_status`, `last_verified_on`, `verified_by`, `sources jsonb`, `explanation`, `checklist jsonb`, `tags text[]`, `retired_at` | `CHECK difficulty IN ('easy','medium','hard')`; `CHECK approval_status IN ('draft','verified','needs-review','retired')`; FK `(id, current_version)` → `question_version` (deferrable); index `(difficulty, category_id) WHERE approval_status = 'verified'` |
| `question_version` | **versioned fields:** `prompt`, `rank_hint`, `ranking jsonb` (metric, unit, order, rankingEffectiveDate, methodology), `content_hash bytea` (SHA-256 of the canonical JSON of the versioned fields), `created_at` | PK `(question_id, content_version)`; `CHECK content_version >= 1`; **insert-only trigger** |
| `question_answer` | `rank`, `canonical`, `value`, `fuzzy` (`default`, `off`); `is_extra bool GENERATED ALWAYS AS (rank > 10)` | PK `(question_id, content_version, rank)`; `CHECK rank >= 1`; insert-only trigger |
| `question_answer_alias` | `term` (as authored), `normalized` (ADR-0002 normalisation, computed in TS at import), `is_canonical` | PK `(question_id, content_version, normalized)` (no collisions after normalisation, as content-lint already requires); FK to `question_answer`; insert-only trigger |

Versioned vs mutable follows ADR-0001: a change to prompt, rank hint, ranking, answers, extras or aliases requires a new `content_version`. Sources, explanation, approval status and checklist are editorial metadata and may change without one.

**Daily** (app role: `SELECT` only)

| Table | Columns | Constraints |
|---|---|---|
| `daily_challenge` | `daily_date`, `difficulty`, `published_at`, `source_release_id` | PK `(daily_date, difficulty)`; insert-only trigger |
| `daily_challenge_question` | `position` 0–5, `question_id`, `content_version` | PK `(daily_date, difficulty, position)`; `UNIQUE (daily_date, difficulty, question_id)`; FK → `question_version`; insert-only trigger |
| `content_release` | `id`, `git_sha`, `started_at`, `finished_at`, `summary jsonb` | Audit of each import run |

**Play**

| Table | Columns | Constraints and indexes |
|---|---|---|
| `round` | `id`, `player_id`, `mode` (`daily`, `unlimited`), `daily_date NULL`, `difficulty` (+`mixed`), `timing` (`timed`, `relaxed`), `categories text[]`, `duration_ms NULL`, `started_at`, `ends_at NULL`, `finished_at NULL`, `last_action_at`, `status` (`playing`, `finished`, `abandoned`), `end_reason NULL` (`completed`, `expired`, `ended`), `current_position`, `score NULL`, `source` (`live`, `import`), `source_round_ref NULL`, `leaderboard_eligible bool`, `start_idempotency_key uuid NULL` | `CHECK ((mode = 'daily') = (daily_date IS NOT NULL))`; `CHECK (mode <> 'daily' OR (timing = 'timed' AND difficulty <> 'mixed'))`; `CHECK ((timing = 'relaxed') = (duration_ms IS NULL) AND (duration_ms IS NULL) = (ends_at IS NULL))`; `CHECK (ends_at IS NULL OR ends_at = started_at + duration_ms * interval '1 ms')`; `CHECK (status = 'playing' OR (finished_at IS NOT NULL AND end_reason IS NOT NULL AND score IS NOT NULL))`; `CHECK (score BETWEEN 0 AND 60)`; **`UNIQUE (player_id, daily_date, difficulty) WHERE mode = 'daily' AND source = 'live'`** (one attempt); `UNIQUE (player_id, start_idempotency_key)`; `UNIQUE (player_id, source_round_ref) WHERE source = 'import'`; index `(player_id, started_at DESC) WHERE status = 'finished'` (history); index `(ends_at) WHERE status = 'playing'` (sweeper); index `(last_action_at) WHERE status = 'playing' AND timing = 'relaxed'` |
| `round_question` | `round_id`, `position` 0–5, `question_id`, `content_version` | PK `(round_id, position)`; FK → `question_version`; `UNIQUE (round_id, question_id)`; index `(question_id)` for content analytics |
| `round_answer` | `round_id`, `position`, `status` (`unanswered`, `skipped`, `answered`), `skips`, `last_skip_at_ms`, `input text NULL`, `result_kind NULL` (`ranked`, `extra`, `none`, `ambiguous`, `skipped`, `unanswered`), `matched_rank NULL`, `via NULL` (`exact`, `alias`, `fuzzy`), `points`, `at_ms NULL`, `answered_at NULL` | PK `(round_id, position)` FK → `round_question`; `CHECK points BETWEEN 0 AND 10`; `CHECK length(input) <= 200`; `CHECK ((status = 'answered') = (input IS NOT NULL))`; answered is terminal: updates use `WHERE status <> 'answered'` and a trigger rejects changing an answered row |
| `round_action` | `id bigserial`, `round_id`, `idempotency_key`, `type`, `position`, `request_hash bytea`, `received_at`, `outcome` (`applied`, `grace`, `rejected_late`, `noop`, `stale`), `response jsonb NULL` | ~~`UNIQUE (round_id, idempotency_key)`; `response` nulled after 30 days by a job (**estimate**)~~ Superseded: weekly partitions, see Amendments below |

**Progress**

| Table | Columns | Constraints |
|---|---|---|
| `daily_progress` | `player_id`, `daily_date`, `easy_round_id`, `easy_score`, `medium_round_id`, `medium_score`, `hard_round_id`, `hard_score` (all `NULL` = not played), `played_count GENERATED`, `total_score GENERATED` (sum of non-null), `first_finished_at`, `updated_at` | PK `(player_id, daily_date)`; `CHECK` each score `BETWEEN 0 AND 60`; FKs to `round`; only `source = 'live'` rounds are written here |
| `player_streak` | `player_id`, `current_length`, `current_end_date NULL`, `longest_length`, `longest_end_date NULL`, `updated_at` | PK `player_id`; `CHECK longest_length >= current_length` |

**Amendments for scale, PWA and editorial (2026-12-08)**

| Table | Change | Milestone | Why |
|---|---|---|---|
| `player_session` | Add `transport text NOT NULL DEFAULT 'cookie' CHECK IN ('cookie','bearer')`, `client text NOT NULL DEFAULT 'web' CHECK IN ('web','ios','android')`, `app_version text NULL` | M5c | One session model for web and native (ADR-0013 §3); added before the table is large |
| `daily_attempt` (new, progress module) | `player_id`, `daily_date`, `difficulty`, `round_id` FK → `round`, `claimed_at` | M5d | PK `(player_id, daily_date, difficulty)` is the one-attempt guard that survives partitioning of `round` (ADR-0012 §5). `ON DELETE CASCADE` from `player`. Only `source = 'live'` rounds claim |
| `round_action` | **`PARTITION BY RANGE (received_at)`, weekly**, from its first migration. PK `(id, received_at)`. `UNIQUE (round_id, idempotency_key)` becomes a non-unique index `(round_id, idempotency_key)`; uniqueness is enforced under the round row lock (ADR-0010 §3). Retention: drop partitions older than 5 weeks (replaces nulling `response` after 30 days). Stage 2: stop storing `response` | M5d | Volume (ADR-0012 §2) and bloat-free retention |
| `job` (new, platform) | `id bigserial`, `kind`, `payload jsonb`, `dedupe_key text UNIQUE NULL`, `run_at`, `attempts`, `locked_until NULL`, `last_error NULL`, `created_at` | M5e | Transactional outbox and background work (ADR-0012 §6). Index `(run_at) WHERE locked_until IS NULL`. Completed jobs deleted; failures kept 14 days |
| `push_subscription` (new, identity) | `id uuid`, `player_id` FK cascade, `platform` (`webpush`, `apns`, `fcm`), `endpoint text`, `p256dh`, `auth` (webpush), `reminder_hour smallint NULL` (London), `streak_reminder bool`, `created_at`, `last_success_at` | M7 | ADR-0013 §2. `UNIQUE (endpoint)`; index `(reminder_hour) WHERE reminder_hour IS NOT NULL` |
| `transfer_code` (new, identity, conditional) | `code_hash bytea PK`, `player_id` FK cascade, `expires_at`, `used_at NULL` | M7 | ADR-0009 §8, only if the iOS device test shows separate cookie jars |
| `question` | Add `provenance jsonb NULL` (editorial, not in `content_hash`) | M5b | ADR-0014 §6 |
| `round` | Add index `(finished_at) WHERE status <> 'playing'` | M5e | Watermark for nightly analytics export and aggregation jobs |
| `daily_progress` | Index `(daily_date, total_score DESC)` | With leaderboards | Global top-N (ADR-0012 §7) |

Staged partitioning (ADR-0012 §5, not built now): `round`, `round_question`, `round_answer` by UUIDv7 `round_id` range (monthly) and `daily_attempt`, `daily_progress` by `daily_date`, each when the table passes ~500M rows or autovacuum falls behind. When `round` is partitioned, its partial unique Daily index is dropped; `daily_attempt` keeps the guarantee.

### Database roles

| Role | Rights |
|---|---|
| `t10_owner` | Owns the schema; runs migrations only |
| `t10_content` | `INSERT` on content and daily tables; `UPDATE` on `question` editorial columns and `current_version`; used by the import step |
| `t10_app` | `SELECT` on content and daily tables; `SELECT, INSERT, UPDATE, DELETE` on identity, play, progress and `job` tables; no DDL, no `TRUNCATE` |
| `t10_maint` | Create and drop `round_action` partitions only; used by the deploy step (creates 8 weeks ahead) and a weekly maintenance job. Whether the managed host offers `pg_partman` is *unconfirmed*; the plain-SQL job works without it |

Insert-only triggers (`BEFORE UPDATE OR DELETE ... RAISE EXCEPTION`) back up the grants, so even the owner can't silently rewrite published content.

### Content migration: seed JSON → database

`npm run content:import [--dry-run]` (script in `apps/api`, reading `packages/content`), one transaction, role `t10_content`:

1. Validate `questions.seed.json` with the Zod schema (schemaVersion 2) and run content-lint. Any error aborts.
2. Upsert `category` rows from `categories.ts`.
3. For each question, compute `content_hash` over the versioned fields (canonical JSON, sorted keys):

| DB state for `id` | Seed `contentVersion` | Action |
|---|---|---|
| absent | any | Insert `question`, `question_version`, answers, aliases (canonical + aliases, normalised) |
| `v` exists, same hash | `v` | Update editorial fields only |
| `v` exists, **different hash** | `v` | **Abort:** "content changed without bumping contentVersion" |
| latest is `v` | `> v` | Insert the new version; set `current_version` |
| latest is `v` | `< v` | Abort |
| present in DB, missing from seed | — | Abort: questions are never deleted; mark `retired` instead |

4. Schedule: for each `daily-schedule.json` entry **without** `prototype: true` and with `daily_date ≥ today (London)`: insert `daily_challenge` and its 6 `daily_challenge_question` rows. Every referenced version must exist and the question must be `verified`. If the date already exists with identical rows, skip; if it differs, abort. Past dates are never inserted.
5. Write a `content_release` row with counts and the git SHA. `--dry-run` prints the plan and rolls back.

- CI runs the import with `--dry-run` against a freshly migrated database on every PR (ADR-0008 §7). The deploy pipeline runs it for real after migrations.
- Rounds pin `(question_id, content_version)`, so new versions never change past results or a published Daily.
- The JSON files remain the editorial source; the local review tool (ADR-0014) writes those files, never the tables, and publishing still goes through this import.

### Volume (estimate)

At 10,000 daily players × 4 rounds (**assumption**): ~40k `round`, ~240k `round_answer`, ~240k `round_question` and ~400k `round_action` rows per day. A single Postgres instance handles this for the MVP horizon. Growth to 1M DAU, partition triggers and retention are in [ADR-0012](0012-scale-and-capacity.md) §2 and §5.

## Consequences

- Answer text and ranks exist only in content tables the API reads; the client never receives them before results (ADR-0010 §8).
- Deleting a player is one `DELETE FROM player`.
- `daily_progress` and `player_streak` are caches rebuildable from `round`; a repair script recomputes them.
- **One-way doors:** question id and `(question_id, content_version)` keys, `daily_date` semantics (London date), the one-attempt unique index, insert-only content.
- **Two-way doors:** text-vs-enum, `round_action` retention, the no-repeat window query, generated columns.
- **Launch blocker (content, not schema):** all 18 seed questions are `draft`, so production has no Daily-eligible content until questions are verified (ADR-0003: ≥ 1,080 verified for a 60-day no-repeat window).
