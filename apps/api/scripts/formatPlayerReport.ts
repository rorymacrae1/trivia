import { achievementOf, medalAwardOf } from '@t10/domain'

/** What `player-report.sql` returns. Counts only. */
/** An achievement, or a medal with its tier (ADR-0048). */
function awardName(id: string): string {
  const award = medalAwardOf(id)
  return award ? `${award.medal.name} (${award.tier} medal)` : (achievementOf(id)?.name ?? id)
}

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
  /** ADR-0034 totals, as `event.detail`; null in a week with none. */
  usage: {
    week: string
    complete: boolean
    counts: Record<string, number> | null
    logins_added: number
  }[]
  /** How many players hold each achievement, most first (ADR-0045). */
  achievements: { id: string; holders: number; players: number }[]
  /** Answers revealed, by week and level (ADR-0055). Empty until the first one. */
  reveals: {
    week: string
    difficulty: string
    rounds: number
    used: number
    scored: number
    /** Average for the ones that scored; null when none did. */
    points: number | null
    others: number
    others_scored: number
  }[]
  questions: { question_id: string; prompt: string; flagged: number; more_info: number }[]
}

const SOURCES = ['share', 'challenge', 'reminder', 'app', 'other'] as const

/** Always shows the counts: a percentage of four players says little. Nobody to count yet is a dash. */
const share = (n: number, of: number) =>
  of === 0 ? '–' : `${n} of ${of} (${Math.round((100 * n) / of)}%)`

const table = (head: string[], rows: (string | number)[][]) =>
  [head, head.map(() => '---'), ...rows].map((r) => `| ${r.join(' | ')} |`).join('\n')

function usageRow({ week, complete, counts, logins_added }: PlayerReport['usage'][number]) {
  const n = (name: string) => counts?.[name] ?? 0
  const visits = (who: 'new' | 'returning') => {
    const total = (event: string) => SOURCES.reduce((sum, s) => sum + n(`${event}.${who}_${s}`), 0)
    return share(total('visit_played'), total('visit'))
  }
  const from = (s: (typeof SOURCES)[number]) => n(`visit.new_${s}`) + n(`visit.returning_${s}`)
  return [
    complete ? week : `${week} (so far)`,
    visits('new'),
    visits('returning'),
    from('share'),
    from('challenge'),
    from('reminder'),
    from('app'),
    n('score_shared.text') + n('score_shared.image'),
    n('score_shared.challenge'),
    `${n('achievements.shown')} told of one, ${n('achievements.opened')} opened the page`,
    share(n('reminder.set'), n('reminder.offered')),
    // The header button installs too, so this can be more than were offered the card.
    n('install.installed'),
    `${n('sign_in.offered')} offered, ${n('sign_in.google') + n('sign_in.apple') + n('sign_in.email')} started, ${logins_added} done`,
  ]
}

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
    '## Visits and what gets used',
    'One person can visit many times. Players who turned counting off are missing.',
    table(
      [
        'Week',
        'New visitors who played',
        'Returning visitors who played',
        'From a shared score',
        'From a challenge link',
        'From a reminder',
        'From the installed app',
        'Scores shared',
        'Challenges sent',
        'Achievements',
        'Reminders turned on',
        'Installed',
        'Sign-in',
      ],
      r.usage.map(usageRow),
    ),
    '## Achievements',
    r.achievements.length === 0
      ? 'None earned yet.'
      : table(
          ['Achievement', 'Players who have it'],
          r.achievements.map((a) => [awardName(a.id), share(a.holders, a.players)]),
        ),
    '## Answers revealed',
    r.reveals.length === 0
      ? 'None yet.'
      : table(
          [
            'Week',
            'Level',
            'Rounds that used it',
            'Led to a scoring answer',
            'Average points then',
            'Other questions answered that scored',
          ],
          r.reveals.map((v) => [
            v.week,
            v.difficulty,
            share(v.used, v.rounds),
            share(v.scored, v.used),
            v.points ?? '–',
            share(v.others_scored, v.others),
          ]),
        ),
    '## Questions players told us about, last 4 weeks',
    r.questions.length === 0
      ? 'None yet.'
      : table(
          ['Question', 'Reported', '"More info" opened'],
          r.questions.map((q) => [q.prompt.replaceAll('|', '/'), q.flagged, q.more_info]),
        ),
  ].join('\n\n')
}
