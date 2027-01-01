-- Weekly player report: one row, one JSON column. Read-only, and totals only: no player ids, names or typed answers.
-- One statement with no parameters, so it also runs as is in any SQL client. `npm run report:players` prints it.
-- Weeks run Monday to Sunday, London time. To report as of another day: set report.today = 'YYYY-MM-DD'.
-- `usage` and `questions` come from daily totals (ADR-0034), which are empty before 26 December 2026.
-- Players deleted since (on request, or inactive guests after about 400 days) are not counted.
with params as (
  select coalesce(
    nullif(current_setting('report.today', true), '')::date,
    (now() at time zone 'Europe/London')::date
  ) as today
),
-- Nobody types six answers in ten seconds: a player whose every completed round is that fast is a script.
automated as (
  select player_id
  from round
  where source = 'live' and status = 'finished' and end_reason = 'completed'
  group by player_id
  having max(finished_at - started_at) < interval '10 seconds'
),
plays as (
  select r.*, (r.started_at at time zone 'Europe/London')::date as day
  from round r, params p
  where r.source = 'live'
    and (r.started_at at time zone 'Europe/London')::date <= p.today
    and not exists (select 1 from automated a where a.player_id = r.player_id)
),
weeks as (
  select w::date as week, least(w::date + 6, p.today) as last_day, w::date + 6 < p.today as complete
  from params p,
    generate_series(date_trunc('week', p.today::timestamp) - interval '7 weeks', p.today, interval '1 week') w
  where w::date + 6 >= (select min(day) from plays)
),
active_days as (select distinct player_id, day from plays),
firsts as (
  select distinct on (player_id) *
  from plays
  order by player_id, started_at, id
),
-- A return counts only once its whole window has passed, so a new player is never counted as lost too early.
returns as (
  select f.player_id, f.day, f.day + 1 < p.today as day1_due, f.day + 13 < p.today as day7_due,
    f.day + 36 < p.today as day30_due,
    exists (select 1 from active_days a where a.player_id = f.player_id and a.day = f.day + 1) as day1,
    exists (select 1 from active_days a where a.player_id = f.player_id and a.day between f.day + 7 and f.day + 13) as day7,
    exists (select 1 from active_days a where a.player_id = f.player_id and a.day between f.day + 30 and f.day + 36) as day30
  from firsts f, params p
),
dailies as (
  select d.player_id, d.daily_date, d.played_count
  from daily_progress d
  where exists (select 1 from firsts f where f.player_id = d.player_id)
),
weekly as (
  select w.week, w.complete,
    (select count(distinct a.player_id) from active_days a where a.day between w.week and w.last_day) as players,
    (select round(count(*)::numeric / (w.last_day - w.week + 1), 1)
      from active_days a where a.day between w.week and w.last_day) as players_a_day,
    n.*,
    d.*,
    (select count(distinct x.player_id) from dailies x
      where x.daily_date between w.week and w.last_day
        and exists (select 1 from dailies y where y.player_id = x.player_id and y.daily_date = x.daily_date - 1)
        and exists (select 1 from dailies y where y.player_id = x.player_id and y.daily_date = x.daily_date - 2)
    ) as three_day_streaks
  from weeks w,
    lateral (
      select count(*) as new_players,
        count(*) filter (where day1_due) as day1_due, count(*) filter (where day1_due and day1) as day1,
        count(*) filter (where day7_due) as day7_due, count(*) filter (where day7_due and day7) as day7,
        count(*) filter (where day30_due) as day30_due, count(*) filter (where day30_due and day30) as day30
      from returns r where r.day between w.week and w.last_day
    ) n,
    lateral (
      select count(*) as daily_days, count(*) filter (where played_count = 3) as daily_all_three
      from dailies x where x.daily_date between w.week and w.last_day
    ) d
),
-- By the clock each round really had, so a change to the round time shows up as its own row.
first_rounds as (
  select f.difficulty, f.duration_ms / 1000 as clock_seconds, f.help_kind is not distinct from 'time' as extra_time,
    min(f.day) as first_seen, max(f.day) as last_seen, count(*) as players,
    count(*) filter (where f.end_reason = 'expired') as timed_out,
    count(*) filter (where not exists (
      select 1 from plays p where p.player_id = f.player_id and p.id <> f.id)) as never_played_again
  from firsts f, params p
  where f.status = 'finished' and f.day < p.today and f.day >= (select min(week) from weeks)
  group by 1, 2, 3
),
-- Answers in the newest complete week. Wiped-out Hard rounds stop early, so their blanks say nothing.
categories as (
  select c.label as category, count(*) as answers, count(*) filter (where a.result_kind = 'ranked') as scored
  from plays r
  join round_question q on q.round_id = r.id
  join round_answer a on a.round_id = q.round_id and a.position = q.position
  join question on question.id = q.question_id
  join category c on c.id = question.category_id
  where r.status = 'finished' and r.end_reason <> 'busted'
    and date_trunc('week', r.day::timestamp)::date = (select max(week) from weeks where complete)
  group by c.label
),
usage_weeks as (
  select w.week, w.complete,
    (select json_object_agg(t.name, t.count) from (
      select u.event || '.' || u.detail as name, sum(u.count) as count
      from usage_count u
      where u.day between w.week and w.last_day and u.event not in ('more_info', 'question_flagged')
      group by 1
    ) t) as counts,
    (select count(*) from account a
      where (a.created_at at time zone 'Europe/London')::date between w.week and w.last_day) as logins_added
  from weeks w
),
-- ADR-0045. Out of everyone who has finished a round that counts. Empty while achievements are off.
achievements as (
  select a.achievement_id as id, count(*) as holders,
    (select count(distinct player_id) from plays where status = 'finished' and timing = 'timed') as players
  from player_achievement a
  where exists (select 1 from plays p where p.player_id = a.player_id)
  group by 1
),
-- ADR-0055. Every finished round that could reveal an answer, from the day of the first reveal. `scored`: the
-- question it was used on went on to score. `others`: the level's answered questions without one, to compare with.
reveals as (
  select r.difficulty, date_trunc('week', r.day::timestamp)::date as week, count(distinct r.id) as rounds,
    count(distinct r.id) filter (where r.reveal_position is not null) as used,
    count(*) filter (where a.position = r.reveal_position and a.points > 0) as scored,
    round(avg(a.points) filter (where a.position = r.reveal_position and a.points > 0), 1) as points,
    count(*) filter (where a.position is distinct from r.reveal_position and a.status = 'answered') as others,
    count(*) filter (where a.position is distinct from r.reveal_position and a.points > 0) as others_scored
  from plays r
  join round_answer a on a.round_id = r.id
  where r.status = 'finished' and r.difficulty in ('easy', 'medium')
    and r.day >= (select min(day) from plays where reveal_position is not null)
    and r.day >= (select min(week) from weeks)
  group by 1, 2
),
-- What players told us about, over four weeks: reports first, then the explainers opened most.
question_signals as (
  select u.detail as question_id, v.prompt,
    coalesce(sum(u.count) filter (where u.event = 'question_flagged'), 0) as flagged,
    coalesce(sum(u.count) filter (where u.event = 'more_info'), 0) as more_info
  from usage_count u
  cross join params p
  join question on question.id = u.detail
  join question_version v on v.question_id = question.id and v.content_version = question.current_version
  where u.event in ('question_flagged', 'more_info') and u.day between p.today - 27 and p.today
  group by u.detail, v.prompt
  order by flagged desc, more_info desc, u.detail
  limit 10
)
select json_build_object(
  'today', (select today from params),
  'automatedPlayersLeftOut', (select count(*) from automated),
  'weeks', coalesce((select json_agg(w order by w.week desc) from weekly w), '[]'),
  'firstRounds', coalesce(
    (select json_agg(f order by f.difficulty, f.clock_seconds, f.extra_time) from first_rounds f), '[]'),
  'categories', coalesce(
    (select json_agg(c order by c.scored::numeric / c.answers, c.category) from categories c), '[]'),
  'usage', coalesce((select json_agg(u order by u.week desc) from usage_weeks u), '[]'),
  'achievements', coalesce(
    (select json_agg(a order by a.holders desc, a.id) from achievements a), '[]'),
  'reveals', coalesce((select json_agg(v order by v.week desc, v.difficulty) from reveals v), '[]'),
  'questions', coalesce(
    (select json_agg(q order by q.flagged desc, q.more_info desc, q.question_id) from question_signals q), '[]')
) as report
