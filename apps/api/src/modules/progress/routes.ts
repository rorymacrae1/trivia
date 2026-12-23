import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod'
import {
  CatchUp,
  DailyToday,
  DayReveal,
  DayRevealQuery,
  DistributionQuery,
  PercentileHistory,
  PlayerStats,
  ScoreDistribution,
} from '@t10/contracts'
import { problemResponses } from '../../platform/problem'
import type { Progress } from './service'

export function progressRoutes(progress: Progress): FastifyPluginAsyncZod {
  return async (app) => {
    app.get(
      '/api/v1/daily/today',
      {
        schema: {
          tags: ['progress'],
          summary:
            "Today's Europe/London Daily for the player: what is published, played and scored, the streak, and " +
            'the next reset (ADR-0010 §1). Never creates a player and returns no questions.',
          response: { 200: DailyToday, ...problemResponses([429]) },
        },
      },
      async (request, reply) => {
        reply.header('cache-control', 'no-store')
        return progress.today(request, reply)
      },
    )

    app.get(
      '/api/v1/daily/catch-up',
      {
        schema: {
          tags: ['progress'],
          summary:
            "The last 3 Dailies and the player's attempt at each level, on the day or since (ADR-0029). Catch-up " +
            'rounds are practice: never in streaks, leagues or the score distribution. Never creates a player and ' +
            'returns no questions.',
          response: { 200: CatchUp, ...problemResponses([429]) },
        },
      },
      async (request, reply) => {
        reply.header('cache-control', 'no-store')
        return progress.catchUp(request, reply)
      },
    )

    app.get(
      '/api/v1/me/stats',
      {
        schema: {
          tags: ['progress'],
          summary:
            "The player's stats: `computeStats` (packages/domain) over finished rounds, live and imported; streaks " +
            'from live Daily rounds only (ADR-0010 §1, ADR-0009 §6). Never creates a player.',
          response: { 200: PlayerStats, ...problemResponses([429]) },
        },
      },
      async (request, reply) => {
        reply.header('cache-control', 'no-store')
        return progress.stats(request, reply)
      },
    )

    app.get(
      '/api/v1/daily/distribution',
      {
        schema: {
          tags: ['progress'],
          summary:
            'Anonymous score distribution of a London Daily and where the player landed (ADR-0017). Counts only. ' +
            'Everything but the date, difficulty and maximum is null until the player has finished that difficulty ' +
            '(`combined`: all three), and the counts stay null below 50 finishers. Never creates a player. ' +
            '400 future_date.',
          querystring: DistributionQuery,
          response: { 200: ScoreDistribution, ...problemResponses([400, 429]) },
        },
      },
      async (request, reply) => {
        reply.header('cache-control', 'no-store')
        return progress.distribution(request, reply, request.query)
      },
    )

    app.get(
      '/api/v1/daily/reveal',
      {
        schema: {
          tags: ['progress'],
          summary:
            'The most and fewest found Top 10 answer of each question of a closed London Daily (ADR-0026). ' +
            'Canonical answers and rounded shares only. Null until the player has finished that difficulty on ' +
            'that day, for a day not yet over, and below the minimum cohort. Never creates a player.',
          querystring: DayRevealQuery,
          response: { 200: DayReveal, ...problemResponses([400, 429]) },
        },
      },
      async (request, reply) => {
        reply.header('cache-control', 'no-store')
        return progress.reveal(request, reply, request.query)
      },
    )

    app.get(
      '/api/v1/me/percentiles',
      {
        schema: {
          tags: ['progress'],
          summary:
            "The player's combined placement on their final Daily days: at least two days old, all three " +
            'difficulties finished, newest first, at most 30 (ADR-0017). Percentiles are null for a day with ' +
            'fewer than 50 finishers. Never creates a player.',
          response: { 200: PercentileHistory, ...problemResponses([429]) },
        },
      },
      async (request, reply) => {
        reply.header('cache-control', 'no-store')
        return progress.percentiles(request, reply)
      },
    )
  }
}
