# ADR-0014: Content editorial workflow (AI draft → automated verification → human approval → immutable publish)

Status: Proposed · Date: 2026-12-08 · Implements: [PRD](../../PRD.md) v1.2 §8.3, §8.4, §13.5, §18 "Content operations" · Extends: [ADR-0001](0001-question-data-schema.md) (schema v2 and editorial quality standard) · Related: [ADR-0003](0003-daily-question-selection.md) (1,080 verified for a 60-day window), [ADR-0011](0011-data-model.md) (import, insert-only content)

## Context

User decision: **AI drafts questions; a human (the owner) reviews and approves.** PRD §8.3 forbids AI from publishing unverified rankings. Today the bank has 18 questions, all `draft` (ADR-0011 launch blocker). A 60-day no-repeat Daily needs **≥ 1,080 verified questions, 360 per difficulty** (ADR-0003). With 6 categories and the "6 distinct categories per round" rule, that's ~60 per category × difficulty cell. Content volume, not code, is the launch critical path.

The quality standard exists (ADR-0001 addendum): items 2, 4, 5, 7, 9 are automatic (lint), item 6 is a warning, items 1, 3, 8, 10 are human (`checklist`). Publishing to production is already defined: `content:import` writes insert-only `question_version` rows keyed by `(id, contentVersion)` (ADR-0011).

## Decision drivers

| Driver | Measure |
|---|---|
| Correctness | 0 published questions with a wrong rank; every verified question passes items 1–10 |
| Throughput (one reviewer) | 1,080 verified by public launch; median human review ≤ 8 min per question (**estimate**) |
| No AI self-approval | Only a human action can set `approvalStatus: verified` |
| Auditability | Who approved what, when, with which evidence, per `(id, contentVersion)` |
| One rule set | The pipeline uses the same Zod schema, normaliser, matcher and quality scorer as the game |
| Small attack surface | No production admin endpoint for MVP |

## Options considered

### Pipeline language

| | **Node + TypeScript (chosen)** | Python |
|---|---|---|
| Reuse of `packages/domain` (Zod schema, `normalize`, `matchAnswer`, `quality.ts`) | Direct import | Re-implemented → drift |
| Scraping and table extraction libraries | Adequate | Stronger |
| Toolchain | Existing | Second runtime in CI |

Python is allowed later for one isolated extraction helper that outputs JSON validated by the Node pipeline.

### Review interface (MVP)

| | Edit JSON in Git + CLI report | **Local review app on the owner's machine (chosen)** | Hosted admin in the API | SaaS headless CMS |
|---|---|---|---|---|
| Speed per question | Slow (raw JSON) | Fast (side-by-side, shortcuts) | Fast | Fast |
| Auth, RBAC, hosting | None | None (loopback only) | Needed | Vendor |
| Production attack surface | None | None | **New** | Vendor + sync |
| Fits Git as source of truth (ADR-0011) | Yes | Yes | Needs an export path | Needs sync |
| When to revisit | — | > 1 reviewer or a non-technical reviewer | — | — |

## Decision

### 1. Workflow

```mermaid
flowchart LR
  brief["Quota gap<br/>(category × difficulty)"] --> draft["AI draft<br/>content:draft"]
  draft --> verify["Automated verification<br/>content:verify"]
  verify -- fails --> fix["draft + reasons<br/>(regenerate or edit)"]
  fix --> verify
  verify -- passes --> review["needs-review<br/>human review (local app)"]
  review -- request changes --> fix
  review -- reject --> retired["retired id<br/>(never reused)"]
  review -- approve --> verified["verified<br/>appended to bank"]
  verified --> ci["PR: content-lint +<br/>import dry run"]
  ci --> publish["Deploy: content:import<br/>immutable (id, contentVersion)"]
  publish --> schedule["generate-daily-schedule<br/>(verified only, append-only)"]
  publish --> monitor["Answer-pattern report<br/>(post-publish)"]
  monitor -- alias or fix --> bump["new contentVersion"] --> verify
```

| Stage | Status | Who | Output |
|---|---|---|---|
| Draft | `draft` | AI via `npm run content:draft -- --category <id> --difficulty <d> --count <n>` | One file per question in `packages/content/drafts/<batchId>/<id>.json`, schema v2, `provenance` set |
| Verify | `draft` → `needs-review` if checks V1–V6 pass | Pipeline `npm run content:verify [paths]` | `<id>.report.json` next to the draft |
| Review | `needs-review` → `verified` / `draft` / `retired` | Owner, in the review app | Checklist items 1, 3, 8, 10, `reviewerNote`, `verifiedBy`, `lastVerifiedOn` |
| Approve | `verified` | Review app | Question appended to `questions.seed.json`; draft file removed; log entry |
| Publish | immutable | CI + deploy | `question_version` rows, `content_release` with git SHA |

### 2. Automated verification (`content:verify`)

| # | Check | Blocks `needs-review` |
|---|---|---|
| V1 | Zod schema v2 and content-lint (ADR-0001 items 2, 4, 5, 7, 9) | Yes |
| V2 | Id is new, kebab-case, not in `packages/content/retired-ids.json` | Yes |
| V3 | Matcher self-test: every canonical and alias matches its own rank via `matchAnswer` and no other; no collisions after normalisation | Yes |
| V4 | Source policy (§5): ≥ 1 Tier 1 or Tier 2 source; Wikipedia never the only source | Yes |
| V5 | Every source URL fetches with HTTP 200 at verify time; response hash and an archive URL recorded | Yes (retry once) |
| V6 | Data-dependent questions: `rankingEffectiveDate` ≤ 24 months old (**estimate**) | Yes |
| V7 | Answer coverage: share of canonicals (normalised) found in the fetched source text | No: shown to the reviewer (JS-rendered tables give false negatives) |
| V8 | Duplicate scan: same metric and scope, or prompt similarity above a threshold, against bank and drafts | No: shown |
| V9 | Independent AI cross-check: a second prompt that never sees the draft's answers produces its own top 10 for the stated methodology; disagreements listed | No: **advisory only**, never approves |
| V10 | Alias gap warning (ADR-0001 item 6) | No: shown |

The pipeline forces `approvalStatus: draft` on anything a model produces. Network checks run only in `content:verify`, never in CI's content-lint (CI stays deterministic).

### 3. Human review checklist (in the review app)

From ADR-0001, presented as required toggles plus evidence:

1. **Clear and unambiguous** (item 1): one reasonable reading; metric, scope and date in the prompt or rank hint.
2. **All ten answers verified** (item 3): reviewer opened the primary source and confirmed every rank and value. The app shows V7 coverage and V9 disagreements beside each rank; a disagreement must be resolved before approve.
3. **Difficulty appropriate** (item 8): against the category × difficulty examples in the content brief.
4. **Interesting reveal** (item 10): explanation present and worth reading.
5. Confirm aliases cover common spellings (item 6 warning list).

Approve is disabled until 1–4 are ticked. Request changes needs a note. Reject needs a reason and retires the id.

### 4. Review app minimum (MVP, milestone M6b)

- `npm run content:review` starts a local server bound to **127.0.0.1 only**, port **5320**, refusing to start when `NODE_ENV=production`. Never deployed. Reads and writes only under `packages/content/`; every write is validated by the Zod schema first.
- Screens: **Queue** (`needs-review`, ordered by largest quota gap), **Review** (question, ranked answers with values, aliases, sources as links, automation report, checklist, note, Approve / Request changes / Reject / Edit, keyboard shortcuts), **Quota** (verified count per category × difficulty vs target, schedule horizon in days).
- Edits to a question that is already published create `contentVersion + 1` and send it back through V1–V6 and review (ADR-0001 versioned fields). Editorial-only fields (sources, explanation, checklist) don't bump the version.
- Records review duration per question for the throughput metric.

### 5. Sources policy

| Tier | Examples (by kind) | Use |
|---|---|---|
| 1 | National statistics offices, intergovernmental bodies, official governing bodies, primary registries | Preferred primary source |
| 2 | Reference compilations with published methodology and dates | Primary when Tier 1 is unavailable |
| 3 | Wikipedia, general websites, AI output | Discovery only; never the only source |

Each source records URL, publisher, title, `sourceRetrievedOn` and an archive URL. The repo stores extracted facts and links, never copied pages. Database-right and terms-of-use limits on extracting rankings need the legal review (PRD §18; *unconfirmed*).

### 6. Schema additions (additive, `schemaVersion` stays 2)

- `provenance` (optional, editorial, not in `content_hash`): `{ origin: 'ai' | 'human', model?, promptVersion?, batchId?, generatedOn }`.
- `verification.verifiedBy` already exists; the app fills it.
- `packages/content/retired-ids.json`: every retired or rejected id with date and reason (machine-readable twin of `docs/data-notes.md`). Content-lint fails if a bank or draft id appears in it.
- DB: `question.provenance jsonb` (ADR-0011 amendment).

### 7. Audit log

- **`packages/content/editorial-log.jsonl`**, append-only: `{ at, actor, action (draft|verify|approve|request-changes|reject|edit|publish), id, contentVersion, fromStatus, toStatus, checklist, note, reportHash, reviewSeconds }`. A CI check fails if a PR modifies or deletes existing lines.
- Git history is the second record (diffs). The deploy writes `content_release` with git SHA and counts (ADR-0011).
- Prompts and model ids are versioned in `packages/content/pipeline/prompts/`; API keys come from the owner's local env and are never committed. No personal data is sent to the model.

### 8. Throughput targets (estimates)

Assumptions: 20 % of drafts fail automation and are discarded or regenerated; 15 % of reviewed drafts are rejected; median review 8 min with the app.

| Quantity | Value |
|---|---|
| Verified needed | 1,080 (360 per difficulty, ~60 per category × difficulty cell) |
| Drafts needed | ≈ 1,600 |
| Human reviews | ≈ 1,270 → ≈ 170 reviewer hours |
| At 2 h/day | ≈ 85 days · at 4 h/day ≈ 43 days |
| Weekly target | 150 verified, tracked on the Quota screen |
| Leading indicators | First-pass approval ≥ 70 %; median review ≤ 8 min; schedule horizon ≥ 30 days |

**Launch gates (recommended):** closed beta at ≥ 540 verified (30-day no-repeat window, ADR-0003 relaxation warning accepted); public launch at ≥ 1,080 verified with the schedule pinned ≥ 30 days ahead. Steady state after launch: ≥ 60 new verified per month to widen the pool; alert when the schedule horizon drops below 14 days.

### 9. After publish

- Weekly report from `round_answer` (needs M5e): top unmatched normalised inputs per question (alias candidates), skip rate, average points, distribution of matched ranks (PRD §13.5).
- Fixes and new aliases go out as a new `contentVersion`; past rounds and published Dailies keep their pinned version (ADR-0011).
- A factual error found in an already-played Daily: no retroactive rescoring; a correction note on the results screen (editorial field) and a new version for future use (**recommended**, open product decision in PRD §18).

## Consequences

- Content production starts now in parallel with the backend; it needs only `packages/content` and the domain.
- Drafts live outside the bank and never reach the client bundle or production.
- **One-way doors:** ids never reused (retired registry); published versions immutable; AI can never set `verified`.
- **Two-way doors:** model and provider, prompts, thresholds (V6, V8), local app vs hosted admin, review time targets.
- **Risks:** reviewer capacity is the bottleneck (mitigation: quota-driven queue, V7/V9 evidence beside each rank, beta at 540); AI hallucinated sources (mitigation: V4/V5 block, human opens the source); data licensing (mitigation: legal review, facts and links only).
