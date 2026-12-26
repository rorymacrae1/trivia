/** What `player-report.sql` returns. Counts only. */
export interface PlayerReport {
  today: string
  automatedPlayersLeftOut: number
  weeks: {
    week: string
    complete: boolean
    players: number
    players_a_day: number
    new_players: number
    day1_due: number
    day1: number
    day7_due: number
    day7: number
    day30_due: number
    day30: number
    daily_days: number
    daily_all_three: number
    three_day_streaks: number
  }[]
  firstRounds: {
    difficulty: string
    /** Null for a round without a clock. */
    clock_seconds: number | null
    extra_time: boolean
    first_seen: string
    last_seen: string
    players: number
    timed_out: number
    never_played_again: number
  }[]
  categories: { category: string; answers: number; scored: number }[]
}

/** Always shows the counts: a percentage of four players says little. Nobody to count yet is a dash. */
const share = (n: number, of: number) =>
  of === 0 ? '–' : `${n} of ${of} (${Math.round((100 * n) / of)}%)`

const table = (head: string[], rows: (string | number)[][]) =>
  [head, head.map(() => '---'), ...rows].map((r) => `| ${r.join(' | ')} |`).join('\n')

export function formatPlayerReport(r: PlayerReport): string {
  if (r.weeks.length === 0) return `# Player report, ${r.today}\n\nNobody has played yet.`
  return [
    `# Player report, ${r.today}`,
    `Weeks start on Monday, London time. Automated players left out: ${r.automatedPlayersLeftOut}.`,
    '## By week',
    table(
      [
        'Week',
        'Players',
        'Players a day',
        'New',
        'Back next day',
        'Back in days 7–13',
        'Back in days 30–36',
        'All three Dailies',
        '3-day streaks',
      ],
      r.weeks.map((w) => [
        w.complete ? w.week : `${w.week} (so far)`,
        w.players,
        w.players_a_day,
        w.new_players,
        share(w.day1, w.day1_due),
        share(w.day7, w.day7_due),
        share(w.day30, w.day30_due),
        share(w.daily_all_three, w.daily_days),
        w.three_day_streaks,
      ]),
    ),
    '## First rounds, by level and clock',
    table(
      ['Level', 'Clock', 'First played', 'Ran out of time', 'Never played again'],
      r.firstRounds.map((f) => [
        f.difficulty,
        f.clock_seconds === null
          ? 'none'
          : `${f.clock_seconds} s${f.extra_time ? ' (with extra time)' : ''}`,
        `${f.first_seen} to ${f.last_seen}`,
        share(f.timed_out, f.players),
        share(f.never_played_again, f.players),
      ]),
    ),
    '## Answers that scored, newest full week',
    r.categories.length === 0
      ? 'No full week yet.'
      : table(
          ['Category', 'Scored'],
          r.categories.map((c) => [c.category, share(c.scored, c.answers)]),
        ),
  ].join('\n\n')
}
