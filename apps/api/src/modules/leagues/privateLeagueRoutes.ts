import { z } from 'zod'
import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod'
import {
  PrivateLeague,
  PrivateLeagueInvite,
  PrivateLeagueCreateRequest,
  PrivateLeagueInviteRequest,
  PrivateLeagueNameRequest,
  NameReportRequest,
  PrivateLeagueList,
} from '@t10/contracts'
import { UNSAFE_PROBLEMS, problemResponses } from '../../platform/problem'
import type { PrivateLeagues } from './privateLeagues'

const League = z.object({ leagueId: z.uuid() })
const Member = League.extend({ memberId: z.uuid() })
const BASE = '/api/v1/private-leagues'

/** Private leagues (ADR-0040). Every route but the list answers 403 registration_required to a guest. */
export function privateLeagueRoutes(leagues: PrivateLeagues): FastifyPluginAsyncZod {
  return async (app) => {
    app.addHook('onRequest', async (_request, reply) => {
      reply.header('cache-control', 'no-store')
    })

    app.get(
      BASE,
      {
        schema: {
          tags: ['leagues'],
          summary: 'The private leagues you are in (ADR-0040). Never creates a player.',
          response: { 200: PrivateLeagueList, ...problemResponses([429]) },
        },
      },
      (request, reply) => leagues.list(request, reply),
    )

    app.post(
      BASE,
      {
        schema: {
          tags: ['leagues'],
          summary:
            'Start a private league as its organiser, with the name typed or a made-up one if blank. 409 too_many_leagues, 422 name_not_allowed.',
          body: PrivateLeagueCreateRequest,
          response: {
            200: PrivateLeague,
            ...problemResponses([404, 409, 422, ...UNSAFE_PROBLEMS]),
          },
        },
      },
      (request, reply) => leagues.create(request, reply, request.body.name),
    )

    app.post(
      `${BASE}/name-reports`,
      {
        schema: {
          tags: ['leagues'],
          summary:
            "Report a name on one of your private leagues' boards: its player gets a made-up one at once (ADR-0041). " +
            'The same answer when nobody you share a league with has that name. 403 registration_required for guests.',
          body: NameReportRequest,
          response: {
            204: z.null().describe('Done, or nothing to do'),
            ...problemResponses([400, ...UNSAFE_PROBLEMS]),
          },
        },
      },
      async (request, reply) => {
        await leagues.reportName(request, reply, request.body.username)
        return reply.code(204).send(null)
      },
    )

    app.get(
      `${BASE}/:leagueId`,
      {
        schema: {
          tags: ['leagues'],
          summary:
            'One private league, to a player in it; 404 league_not_found to anyone else. Only the organiser gets ' +
            'the invite code.',
          params: League,
          response: { 200: PrivateLeague, ...problemResponses([400, 403, 404, 429]) },
        },
      },
      (request, reply) => leagues.view(request, reply, request.params.leagueId),
    )

    app.post(
      `${BASE}/invite`,
      {
        schema: {
          tags: ['leagues'],
          summary: 'What an invite code is for, before joining. 404 invite_not_found.',
          body: PrivateLeagueInviteRequest,
          response: {
            200: PrivateLeagueInvite,
            ...problemResponses([400, 404, ...UNSAFE_PROBLEMS]),
          },
        },
      },
      (request, reply) => leagues.invite(request, reply, request.body.code),
    )

    app.post(
      `${BASE}/join`,
      {
        schema: {
          tags: ['leagues'],
          summary:
            'Join with an invite code, and the main league too. Idempotent. 404 invite_not_found; 409 league_full or too_many_leagues.',
          body: PrivateLeagueInviteRequest,
          response: {
            200: PrivateLeague,
            ...problemResponses([400, 404, 409, ...UNSAFE_PROBLEMS]),
          },
        },
      },
      (request, reply) => leagues.join(request, reply, request.body.code),
    )

    app.delete(
      `${BASE}/:leagueId/membership`,
      {
        schema: {
          tags: ['leagues'],
          summary:
            'Leave. The next longest member becomes organiser; the last one out deletes the league. Idempotent.',
          params: League,
          response: {
            204: z.null().describe('Left, or not in it'),
            ...problemResponses([400, 404, ...UNSAFE_PROBLEMS]),
          },
        },
      },
      async (request, reply) => {
        await leagues.leave(request, reply, request.params.leagueId)
        return reply.code(204).send(null)
      },
    )

    app.delete(
      `${BASE}/:leagueId/members/:memberId`,
      {
        schema: {
          tags: ['leagues'],
          summary: 'Organiser: take a player out, and replace the invite code. 403 not_organiser.',
          params: Member,
          response: {
            200: PrivateLeague,
            ...problemResponses([400, 404, 409, ...UNSAFE_PROBLEMS]),
          },
        },
      },
      (request, reply) =>
        leagues.remove(request, reply, request.params.leagueId, request.params.memberId),
    )

    app.post(
      `${BASE}/:leagueId/invite`,
      {
        schema: {
          tags: ['leagues'],
          summary: 'Organiser: replace the invite code. The old one stops working.',
          params: League,
          response: { 200: PrivateLeague, ...problemResponses([400, 404, ...UNSAFE_PROBLEMS]) },
        },
      },
      (request, reply) => leagues.newInvite(request, reply, request.params.leagueId),
    )

    app.post(
      `${BASE}/:leagueId/name`,
      {
        schema: {
          tags: ['leagues'],
          summary: 'Organiser: set the league name. 422 name_not_allowed.',
          params: League,
          body: PrivateLeagueNameRequest,
          response: {
            200: PrivateLeague,
            ...problemResponses([400, 404, 422, ...UNSAFE_PROBLEMS]),
          },
        },
      },
      (request, reply) =>
        leagues.rename(request, reply, request.params.leagueId, request.body.name),
    )

    app.post(
      `${BASE}/:leagueId/report-name`,
      {
        schema: {
          tags: ['leagues'],
          summary:
            'Any member: report the league name. It gets a made-up one at once (ADR-0041). Rate limited.',
          params: League,
          response: {
            204: z.null().describe('Reported'),
            ...problemResponses([404, 429, ...UNSAFE_PROBLEMS]),
          },
        },
      },
      async (request, reply) => {
        await leagues.reportLeagueName(request, reply, request.params.leagueId)
        return reply.code(204).send(null)
      },
    )
  }
}
