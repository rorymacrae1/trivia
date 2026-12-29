-- Wrong answers of the last four weeks, for `npm run report:missed` (ADR-0033). Read-only, and no player ids or names.
-- `players` says how many different people typed it. An answer only one person typed is shown by the report only when
-- it is close to a right one, so read this through the report, not on its own.
-- One statement with no parameters. To report as of another day: set report.today = 'YYYY-MM-DD'.
with params as (
  select coalesce(
    nullif(current_setting('report.today', true), '')::date,
    (now() at time zone 'Europe/London')::date
  ) as today
),
-- As in player-report.sql: a player whose every completed round took under ten seconds is a script.
automated as (
  select player_id
  from round
  where source = 'live' and status = 'finished' and end_reason = 'completed'
  group by player_id
  having max(finished_at - started_at) < interval '10 seconds'
),
misses as (
  select r.player_id, q.question_id,
    trim(regexp_replace(lower(a.input), '[^[:alnum:]]+', ' ', 'g')) as typed
  from round r
  cross join params p
  join round_question q on q.round_id = r.id
  join round_answer a on a.round_id = q.round_id and a.position = q.position
  where r.source = 'live' and r.status = 'finished' and a.result_kind = 'none'
    and (r.started_at at time zone 'Europe/London')::date between p.today - 27 and p.today
    -- What was in the box when time ran out is half an answer.
    and (r.ends_at is null or a.at_ms is null or a.at_ms < r.duration_ms)
    and not exists (select 1 from automated x where x.player_id = r.player_id)
)
select question_id as "questionId", typed, count(distinct player_id)::int as players
from misses
where typed <> ''
group by question_id, typed
order by players desc, question_id, typed
