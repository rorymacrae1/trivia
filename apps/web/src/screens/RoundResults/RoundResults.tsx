import { AchievementNews } from '../../components/AchievementNews'
import { AdSlot } from '../../components/AdSlot'
import { LinkButton } from '../../components/Button'
import { CategoryBadge } from '../../components/CategoryIcon'
import { Card } from '../../components/Card'
import { EmptyState } from '../../components/EmptyState'
import { LoadFailed } from '../../components/LoadFailed'
import { Loading } from '../../components/Loading'
import { QuestionFlag } from '../../components/QuestionFlag'
import { RankBadge } from '../../components/RankBadge'
import { ResultBreakdown } from '../../components/ResultBreakdown'
import { ScoreCurve } from '../../components/ScoreCurve'
import { ChallengeLine } from '../../components/ChallengeLine'
import { InstallCard } from '../../components/InstallCard'
import { ReminderCard } from '../../components/ReminderCard'
import { ShareResult } from '../../components/ShareResult'
import { ScoreStacks } from '../../components/ScoreStacks'
import { DailyScores } from '../../components/DailyScores'
import { ProgressDots } from '../../components/ProgressDots'
import type { RevealQuestion } from '../../data/views/types'
import type { AnswerRecord, RoundResult } from '@t10/domain'
import {
  buildShareText,
  DIFFICULTIES,
  formatPoints,
  isTopVerdict,
  questionValues,
  roundVerdict,
  scorecardLink,
} from '@t10/domain'
import { useApp } from '../../hooks/useApp'
import { useAsync } from '../../hooks/useAsync'
import { useDocumentTitle } from '../../hooks/useDocumentTitle'
import { useScoreBuildUp } from '../../hooks/useScoreBuildUp'
import { useToday } from '../../hooks/useToday'
import { cx } from '../../components/cx'
import { playCue } from '../../lib/cues'
import { throwConfetti } from '../../lib/confetti'
import { roundScorecard } from '../../lib/shareCard'
import { shareUrl } from '../../lib/usage'
import { isJustFinished } from '../../lib/justFinished'
import { prefersInstantReveal } from '../../lib/motion'
import { difficultyLabel, parseRoundId } from '../../lib/roundId'
import { useEffect, useRef, useState, type RefObject } from 'react'
import { useLocation, useNavigate, useParams } from 'react-router'
import styles from './RoundResults.module.css'

function outcome(rec: AnswerRecord): { short: string; long: string } {
  const r = rec.result
  const missed = rec.lost ? 'Missed, back to 0' : 'Missed'
  const cost = rec.lost ? `. Back to 0 from ${rec.lost}` : ''
  switch (r.kind) {
    case 'ranked':
      return {
        short: `+${rec.points}`,
        long:
          r.via === 'shared'
            ? `#${r.rank}, +${rec.points}. Counted as ${r.entry.canonical}.`
            : `#${r.rank}, +${rec.points}`,
      }
    case 'extra':
      return {
        short: missed,
        long: `#${r.rank}, just outside the Top 10 (${r.entry.canonical})${cost}`,
      }
    case 'ambiguous':
      return { short: 'Missed', long: 'Too vague to score' }
    case 'none':
      return { short: missed, long: `Not in the Top 10${cost}` }
    case 'skipped':
      return { short: 'Skipped', long: 'Skipped' }
    case 'unanswered':
      return { short: 'Missed', long: 'Ran out of time' }
  }
}

/** One thing worth knowing: from a question the player missed if there is one, else any. */
function factOf(
  records: readonly AnswerRecord[],
  byId: ReadonlyMap<string, RevealQuestion>,
): string | null {
  const withFact = records
    .map((rec) => ({ rec, q: byId.get(rec.questionId) }))
    .filter((x) => x.q?.explanation)
  const pick = withFact.find((x) => x.rec.points === 0) ?? withFact[0]
  return pick?.q?.explanation ?? null
}

function answerLabel(rec: AnswerRecord): string {
  if (rec.input) return rec.input
  return rec.result.kind === 'skipped' ? 'Skipped' : 'No answer'
}

const CONFETTI = 220

/**
 * The score, what it was made of and the verdict. Straight after a round (`play`) the points stack up question by
 * question first; any other visit shows it finished. The real score is in the heading for screen readers throughout.
 */
function Score({
  result,
  verdict,
  play,
  heading,
}: {
  result: RoundResult
  verdict: string
  play: boolean
  heading: RefObject<HTMLHeadingElement | null>
}) {
  /** Only rounds played before ADR-0035 end this way. */
  const wiped = result.endReason === 'busted'
  const lost = result.records.reduce((sum, r) => sum + (r.lost ?? 0), 0)
  const { done, total, shown } = useScoreBuildUp(questionValues(result), play)
  useEffect(() => {
    if (!play || total === 0) return
    if (!done) playCue({ type: 'point', total })
    // A wiped round ends on 0: no fanfare for that.
    else playCue(wiped ? { type: 'miss' } : { type: 'finish' })
  }, [play, done, total, wiped])
  const confetti = useRef<HTMLCanvasElement>(null)
  const celebrate = play && done && isTopVerdict(result.difficulty, result.score)
  useEffect(
    () => (celebrate && confetti.current ? throwConfetti(confetti.current, CONFETTI) : undefined),
    [celebrate],
  )
  return (
    <>
      <canvas className={styles.confetti} ref={confetti} aria-hidden="true" />
      <h1 className={styles.score} ref={heading} tabIndex={-1}>
        {done ? (
          <>
            {result.score}
            <span className="sr-only"> {result.score === 1 ? 'point' : 'points'}</span>
          </>
        ) : (
          <>
            <span className="sr-only">{formatPoints(result.score)}</span>
            <span aria-hidden="true">{total}</span>
          </>
        )}
      </h1>
      <p className={cx(styles.sub, play && (done ? styles.verdict : styles.waiting))}>
        {wiped
          ? "One miss wiped the round. You don't have to answer every question: skip when you're not sure."
          : verdict}
        {lost > 0 ? ` Going back to 0 cost you ${formatPoints(lost)}.` : ''}
      </p>
      <AchievementNews ready={done} />
      <ScoreStacks
        records={result.records}
        shown={shown}
        wiped={wiped && done}
        className={styles.stacks}
      />
    </>
  )
}

export function RoundResults() {
  const { roundId = '', startedAt } = useParams()
  const app = useApp()
  const today = useToday()
  useDocumentTitle('Round results · Tengle')
  const heading = useRef<HTMLHeadingElement>(null)
  const location = useLocation()
  const justFinished = isJustFinished(location.state)
  const [play] = useState(() => justFinished && !prefersInstantReveal())
  // Once only: a reload or coming back to this page finds the score already standing.
  const navigate = useNavigate()
  useEffect(() => {
    if (justFinished) navigate(location.pathname, { replace: true, state: null })
  }, [justFinished, navigate, location.pathname])
  const loaded = useAsync(
    async () => {
      if (startedAt === undefined) return app.views.reveal(roundId, null)
      const started = Number(startedAt)
      return Number.isFinite(started) ? app.views.reveal(roundId, started) : null
    },
    `${roundId}/${startedAt ?? ''}`,
  )
  // ADR-0017: where a Daily round placed among everyone. Null for Unlimited, local mode and any failure.
  const placed = useAsync(
    async () => {
      const r = loaded.data?.result
      if (!r || r.mode !== 'daily' || !r.dateKey || r.difficulty === 'mixed') return null
      return app.views.distribution(r.dateKey, r.difficulty)
    },
    `curve:${loaded.data?.result.roundId ?? ''}`,
  ).data
  // Today's Daily so far, to show the run across Easy, Medium and Hard. Null for anything else.
  const day = useAsync(
    async () => {
      const r = loaded.data?.result
      if (!r || r.mode !== 'daily' || r.dateKey !== today) return null
      return (await app.views.daily(today)).summary
    },
    `day:${loaded.data?.result.roundId ?? ''}:${today}`,
  ).data
  // From the result, not the URL: in API mode the URL may carry the server's round id.
  const meta = parseRoundId(loaded.data?.result.roundId ?? roundId)

  const ready = Boolean(loaded.data)
  useEffect(() => {
    if (ready) heading.current?.focus({ preventScroll: true })
  }, [ready])

  if (loaded.data === null || (loaded.data && !meta.valid)) {
    return (
      <EmptyState
        title="No results here"
        body="This round hasn't been played, or its results are gone."
        action={<LinkButton to="/">Go home</LinkButton>}
      />
    )
  }
  if (loaded.error) return <LoadFailed onRetry={loaded.reload} />
  if (!loaded.data) return <Loading />
  const { result, questions, nextDaily } = loaded.data
  const byId = new Map<string, RevealQuestion>(questions.map((q) => [q.id, q]))
  const relaxedParam = result.timing === 'relaxed' ? '?relaxed=1' : ''
  // Mid-way through today's Daily: a short stop between levels. The answers wait behind a disclosure.
  const midRun = meta.mode === 'daily' && result.dateKey === today && nextDaily !== null
  const fact = midRun ? factOf(result.records, byId) : null
  // A Daily has the same questions for everyone, so a friend can be compared with or challenged. Unlimited doesn't.
  const dated =
    result.dateKey && result.difficulty !== 'mixed'
      ? { dateKey: result.dateKey, scores: { [result.difficulty]: result.score } }
      : null
  const path = scorecardLink(result.dateKey, [{ difficulty: result.difficulty, result }], today)
  const challengeUrl = path && `${window.location.origin}${path}`
  const placing = {
    topPercent: placed?.you?.topPercent ?? null,
    isToday: result.dateKey === today,
  }
  const shareText = buildShareText({
    kind: `${meta.mode}-round`,
    result,
    url: challengeUrl ?? shareUrl(),
    ...placing,
  })

  return (
    <div className={styles.page}>
      <header className={styles.summary}>
        <p className={styles.eyebrow}>{meta.eyebrow}</p>
        <Score
          key={result.roundId}
          result={result}
          verdict={roundVerdict({
            difficulty: result.difficulty,
            score: result.score,
            beatPercent: placed?.you?.beatPercent ?? null,
            isToday: result.dateKey === today,
          })}
          play={play}
          heading={heading}
        />
        {dated ? <ChallengeLine {...dated} className={styles.challenge} /> : null}
        {day ? (
          <div className={styles.run}>
            <ProgressDots
              statuses={DIFFICULTIES.map((d) => {
                const done = day.rounds.find((x) => x.difficulty === d)?.result
                return done ? 'hit' : d === nextDaily ? 'current' : 'todo'
              })}
              label={`${day.played} of 3 rounds done today`}
            />
            <DailyScores daily={day} />
          </div>
        ) : null}
        <ResultBreakdown result={result} />
        {fact ? (
          <Card className={styles.fact}>
            <h2 className={styles.factHead}>Worth knowing</h2>
            <p>{fact}</p>
          </Card>
        ) : null}
        {placed ? <ScoreCurve distribution={placed} className={styles.curve} /> : null}
        <div className={styles.actions}>
          {meta.mode === 'daily' && result.dateKey !== today ? (
            <LinkButton to="/daily" size="lg">
              Back to Daily
            </LinkButton>
          ) : meta.mode === 'daily' ? (
            nextDaily ? (
              <LinkButton
                to={`/play/daily-${nextDaily}/intro`}
                size="lg"
                variant="primary"
                needsConnection
              >
                Next round: {difficultyLabel(nextDaily)}
              </LinkButton>
            ) : (
              <LinkButton to={`/daily/${result.dateKey}/summary`} size="lg">
                See Daily summary
              </LinkButton>
            )
          ) : meta.mode === 'catchup' ? (
            <LinkButton to="/play-more" size="lg">
              Back to Play more
            </LinkButton>
          ) : (
            <>
              <LinkButton
                to={`/play/${result.roundId}/intro${relaxedParam}`}
                size="lg"
                needsConnection
              >
                Play again
              </LinkButton>
              <LinkButton to="/unlimited" size="lg" variant="secondary">
                Change categories
              </LinkButton>
            </>
          )}
          <ShareResult
            title={meta.mode === 'daily' ? 'Tengle Daily' : 'Tengle'}
            text={shareText}
            card={roundScorecard(result, placing)}
            challengeUrl={challengeUrl}
            fileName={`tengle-${result.dateKey ?? 'unlimited'}-${result.difficulty}.png`}
            variant="secondary"
          />
        </div>
        {/* ADR-0028 §11: asked for after any level, not only once all three are done. */}
        {meta.mode === 'daily' && result.dateKey === today ? (
          <div className={styles.offers}>
            <ReminderCard offer />
            <InstallCard />
          </div>
        ) : null}
      </header>

      {midRun ? (
        <details className={styles.answers}>
          <summary className={styles.answersHead}>This round's answers</summary>
          <ol className={styles.rows}>
            {result.records.map((rec, i) => {
              const q = byId.get(rec.questionId)
              if (!q) return null
              const out = outcome(rec)
              const mineRank =
                rec.result.kind === 'ranked' || rec.result.kind === 'extra' ? rec.result.rank : null
              const unit = q.ranking.unit
              return (
                <li key={rec.questionId}>
                  <Card as="details" className={styles.row} open={i === 0 || undefined}>
                    <summary className={styles.rowHead}>
                      <CategoryBadge id={q.categoryId} />
                      <span className={styles.rowTitle}>
                        Q{i + 1} · {q.prompt}
                      </span>
                      <span className={rec.points > 0 ? styles.hit : styles.miss}>{out.short}</span>
                    </summary>
                    <div className={styles.rowBody}>
                      <p className={styles.meta}>{q.rankHint}</p>
                      <p>
                        <span className={styles.label}>Your answer:</span> {answerLabel(rec)}
                      </p>
                      <p>
                        <span className={styles.label}>Result:</span> {out.long}
                      </p>
                      <h2 className={styles.reveal}>The Top 10</h2>
                      <ol className={styles.top10} aria-label="Top 10 rankings">
                        {q.answers
                          .toSorted((a, b) => a.rank - b.rank)
                          .map((a) => {
                            const mine = mineRank === a.rank
                            return (
                              <li key={a.rank} className={mine ? styles.mine : undefined}>
                                <RankBadge rank={a.rank} highlight={mine} />
                                <span className={styles.name}>{a.canonical}</span>
                                <span className={styles.value}>
                                  {a.value ?? ''}
                                  {a.value && unit && !a.value.includes(unit) ? ` ${unit}` : ''}
                                </span>
                              </li>
                            )
                          })}
                      </ol>
                      {q.extraAnswers.length > 0 ? (
                        <>
                          <h3 className={styles.reveal}>Just missed the Top 10</h3>
                          <ol className={styles.reserve} aria-label="Reserve answers">
                            {q.extraAnswers
                              .toSorted((a, b) => a.rank - b.rank)
                              .map((a) => {
                                const mine = rec.result.kind === 'extra' && mineRank === a.rank
                                return (
                                  <li key={a.rank} className={mine ? styles.mine : undefined}>
                                    <RankBadge rank={a.rank} highlight={mine} />
                                    <span className={styles.name}>{a.canonical}</span>
                                    <span className={styles.value}>
                                      {a.value ?? ''}
                                      {a.value && unit && !a.value.includes(unit) ? ` ${unit}` : ''}
                                    </span>
                                  </li>
                                )
                              })}
                          </ol>
                        </>
                      ) : null}
                      {q.explanation ? (
                        <>
                          <h3 className={styles.reveal}>Worth knowing</h3>
                          <p className={styles.explain}>{q.explanation}</p>
                        </>
                      ) : null}
                      <p className={styles.meta}>
                        {q.ranking.metric}, as of {q.ranking.rankingEffectiveDate}.{' '}
                        {q.ranking.methodology}
                      </p>
                      {q.sources.length > 0 ? (
                        <p className={styles.meta}>
                          Sources:{' '}
                          {q.sources.map((s, n) => (
                            <span key={s.url}>
                              {n > 0 ? ', ' : ''}
                              <a href={s.url} target="_blank" rel="noreferrer">
                                {s.title}
                              </a>
                            </span>
                          ))}
                        </p>
                      ) : null}
                      <QuestionFlag questionId={q.id} />
                    </div>
                  </Card>
                </li>
              )
            })}
          </ol>
        </details>
      ) : (
        <div>
          <ol className={styles.rows}>
            {result.records.map((rec, i) => {
              const q = byId.get(rec.questionId)
              if (!q) return null
              const out = outcome(rec)
              const mineRank =
                rec.result.kind === 'ranked' || rec.result.kind === 'extra' ? rec.result.rank : null
              const unit = q.ranking.unit
              return (
                <li key={rec.questionId}>
                  <Card as="details" className={styles.row} open={i === 0 || undefined}>
                    <summary className={styles.rowHead}>
                      <CategoryBadge id={q.categoryId} />
                      <span className={styles.rowTitle}>
                        Q{i + 1} · {q.prompt}
                      </span>
                      <span className={rec.points > 0 ? styles.hit : styles.miss}>{out.short}</span>
                    </summary>
                    <div className={styles.rowBody}>
                      <p className={styles.meta}>{q.rankHint}</p>
                      <p>
                        <span className={styles.label}>Your answer:</span> {answerLabel(rec)}
                      </p>
                      <p>
                        <span className={styles.label}>Result:</span> {out.long}
                      </p>
                      <h2 className={styles.reveal}>The Top 10</h2>
                      <ol className={styles.top10} aria-label="Top 10 rankings">
                        {q.answers
                          .toSorted((a, b) => a.rank - b.rank)
                          .map((a) => {
                            const mine = mineRank === a.rank
                            return (
                              <li key={a.rank} className={mine ? styles.mine : undefined}>
                                <RankBadge rank={a.rank} highlight={mine} />
                                <span className={styles.name}>{a.canonical}</span>
                                <span className={styles.value}>
                                  {a.value ?? ''}
                                  {a.value && unit && !a.value.includes(unit) ? ` ${unit}` : ''}
                                </span>
                              </li>
                            )
                          })}
                      </ol>
                      {q.extraAnswers.length > 0 ? (
                        <>
                          <h3 className={styles.reveal}>Just missed the Top 10</h3>
                          <ol className={styles.reserve} aria-label="Reserve answers">
                            {q.extraAnswers
                              .toSorted((a, b) => a.rank - b.rank)
                              .map((a) => {
                                const mine = rec.result.kind === 'extra' && mineRank === a.rank
                                return (
                                  <li key={a.rank} className={mine ? styles.mine : undefined}>
                                    <RankBadge rank={a.rank} highlight={mine} />
                                    <span className={styles.name}>{a.canonical}</span>
                                    <span className={styles.value}>
                                      {a.value ?? ''}
                                      {a.value && unit && !a.value.includes(unit) ? ` ${unit}` : ''}
                                    </span>
                                  </li>
                                )
                              })}
                          </ol>
                        </>
                      ) : null}
                      {q.explanation ? (
                        <>
                          <h3 className={styles.reveal}>Worth knowing</h3>
                          <p className={styles.explain}>{q.explanation}</p>
                        </>
                      ) : null}
                      <p className={styles.meta}>
                        {q.ranking.metric}, as of {q.ranking.rankingEffectiveDate}.{' '}
                        {q.ranking.methodology}
                      </p>
                      {q.sources.length > 0 ? (
                        <p className={styles.meta}>
                          Sources:{' '}
                          {q.sources.map((s, n) => (
                            <span key={s.url}>
                              {n > 0 ? ', ' : ''}
                              <a href={s.url} target="_blank" rel="noreferrer">
                                {s.title}
                              </a>
                            </span>
                          ))}
                        </p>
                      ) : null}
                      <QuestionFlag questionId={q.id} />
                    </div>
                  </Card>
                </li>
              )
            })}
          </ol>
          {/* Not between levels of today's Daily, where it would sit next to "Next round" (ADR-0039). */}
          <AdSlot key={result.roundId} />
        </div>
      )}
    </div>
  )
}
