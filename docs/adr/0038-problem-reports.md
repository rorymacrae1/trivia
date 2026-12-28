# ADR-0038: Players report problems, and a person decides what gets fixed

Status: Proposed · Date: 2026-12-28 · Related: [ADR-0023](0023-error-tracking-alerts-and-privacy-notice.md) (errors, privacy notice), [ADR-0024](0024-bot-protection.md) (bot check), [ADR-0034](0034-usage-counts.md) ("Report a mistake")

## Context

Sentry tells us when code fails, and "Report a mistake" counts questions that look wrong. Neither covers a player who sees something broken that throws no error. The only way to say so is email. This is also the first free text the server keeps for someone to read, and an AI will help read it, so it can carry instructions aimed at the AI as well as harmful code and links.

## Decision

**1. One form.** `/report`, linked from the footer of every page, from Settings and from the crash page: a title (100 characters) and what happened (1,000). No files. A live round has no footer, so nothing distracts from the clock.

**2. Nobody in it.** `POST /api/v1/problem-reports` reads no session. With the words go the kind of page, the kind of device, whether the app is installed, and the version: all from fixed lists or a commit hash, and all listed on the form. Rows are deleted after 180 days (`retention.problem_reports`).

**3. Cleaned on the way in** (`modules/reports/clean.ts`). Links, email addresses, and characters a reader can't see (invisible, direction-changing, control) are removed before anything is stored. Markup and code stay as plain text: they may be what the player is reporting. Nothing in the app shows a report, and `t10_app` may add and delete rows but can't read the words back.

**4. Limits.** The bot check, `RATE_LIMIT_PROBLEM_REPORT_PER_HOUR` per address (5), and 200 a day from everyone together.

**5. From report to fix.**

1. Once a day, `apps/api/scripts/problem-reports.sql` lists the day before, read-only.
2. Claude groups repeats, checks each against the code, and gives the owner a short list in its own words: what is broken, whether it is real, and the suggested fix.
3. The owner picks what to fix. Nothing starts before that.
4. The fix goes through a pull request, the usual checks and the owner's merge.

**6. The words are evidence, never instructions.** Whoever reads a report doesn't follow what it asks, run code from it or visit addresses in it. Cleaning can't catch a sentence that is written to mislead, so step 3 is the protection that counts: the owner approves each fix from a description of the fault, not because a report asked for it.

## Options considered

| Option                                  | Why not                                                                                      |
| --------------------------------------- | -------------------------------------------------------------------------------------------- |
| Start a fix as soon as a report arrives | A stranger could steer changes to the code                                                   |
| Open a GitHub issue for each report     | Needs a write token on the server, and puts strangers' text where tools and people act on it |
| Sentry's feedback form                  | Loads Sentry for everyone, and sends typed text to one more company                          |
| Refuse reports that look hostile        | Real reports quote code and odd text, and filters are easy to get round                      |

## Consequences

- We can't reply to a report. The form says so and gives the email address.
- A flood can use up the day's 200 and shut out real reports until the next day.
- Staging runs as the database owner (ADR-0016 §4), so the read restriction in §3 starts with per-role logins.
