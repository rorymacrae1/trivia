# ADR-0018: Difficulty is the clock, not the question

- Status: Accepted (2026-12-21), interim until difficulty can be measured. The shared pool still holds; [ADR-0020](0020-three-games-easy-medium-hard.md) adds different rules per level, so difficulty is no longer only the clock
- Amended by [ADR-0051](0051-medium-and-hard-have-their-own-questions.md) (2026-12-30): in the Daily, Medium and Hard have their own questions too
- Amended by [ADR-0032](0032-easy-uses-easy-questions.md) (2026-12-24): Easy draws only from questions labelled easy. §1 to §3 below no longer hold for Easy
- Amends: ADR-0007 §4 and §4a (Daily selection), ADR-0011 (schedule pins), Unlimited selection

## Context

Easy, Medium and Hard were both a clock length (2:00, 1:30, 1:00) and a question tier: each Daily round and each Unlimited difficulty drew only from questions labelled with that difficulty. Labelling turned out to be unreliable (it is hard to say one Top 10 question is harder than another) and lopsided: the 1,000-question bank is 932 easy, 38 medium and 30 hard, so Medium and Hard repeated every five or six days while most of the bank went unused.

## Decision

1. **A difficulty sets the clock only.** All three Daily rounds and every Unlimited difficulty draw from one pool: every eligible question, whatever its `difficulty` label.
2. **Daily:** the three rounds of a day take 18 different questions from the pool, each round spreading categories, unused questions first (`selectDailyIds`). The no-repeat window is pool-wide: `W = min(60, floor(n / 18) − 1)` days (`noRepeatDays`), 54 days for 1,000 questions.
3. **Unlimited:** the categories narrow the pool; the difficulty does not (`unlimitedPool`, the server's start query, the SPA's pool count).
4. **Database:** the trigger that required a pinned question's difficulty to match its challenge is dropped (migration `0016_daily_any_difficulty`), and the importer no longer checks it. Every other schedule guard stays (six verified questions, insert-only, sealed days).
5. **The label stays** in the question schema and database as editorial metadata. Relabelling every question `easy` was not done: published question identity (including difficulty) is immutable (ADR-0011), so it would break the staging import, and with the label ignored it changes nothing a player sees.
6. **Schedule:** future prototype days were regenerated under this rule (ADR-0007 §4b), 2026-12-22 to 2027-03-07. Days up to 2026-12-21 keep their tiered questions. The whole schedule now uses all 1,000 questions, and none returns within 55 days.
7. **Relabelling on staging (added 2026-12-24).** An editorial review relabelled 540 questions and moved one to another category. On staging every seed question is already published, so `content-import --promote-drafts --relabel` (staging pre-deploy, and `npm run staging` locally) lets a published question follow the file's category and difficulty. The flag requires `--promote-drafts`, so it inherits its guards (`DEPLOY_ENV=staging` and a `*_staging` database). The content type stays immutable, and so does everything in production, where `t10_content` has no `UPDATE` grant on these columns. The labels didn't affect which questions a round draws until ADR-0032.

## Consequences

- Medium and Hard are the same game on a shorter clock. Scores across difficulties stay separate (the clock still makes them different), including the ADR-0017 distributions.
- No content work is needed to keep the three rounds supplied; every new question widens all three.
- `selectDailyIds` output changed for unscheduled dates (the fallback). Published days are pinned in `daily-schedule.json`, so none changed.
- The way back is open: measured difficulty (player hit rates) or editorial tiers can restore a per-difficulty pool later. That would be a new ADR, and the label kept here would be its starting point.
