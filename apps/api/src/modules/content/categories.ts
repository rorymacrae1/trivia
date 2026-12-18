import { and, asc, eq, sql } from 'drizzle-orm'
import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod'
import { CategoriesResponse } from '@t10/contracts'
import type { Database } from '../../platform/db'
import { ProblemError, problemResponses } from '../../platform/problem'
import { category, question } from './tables'

/** Active categories in display order, with counts of verified questions per difficulty (the Unlimited pool). */
export async function listCategories(database: Database | null): Promise<CategoriesResponse> {
  if (!database) throw new ProblemError(503, 'service_unavailable', 'Service unavailable')
  const rows = await database.db
    .select({
      id: category.id,
      label: category.label,
      easy: sql<number>`count(${question.id}) filter (where ${question.difficulty} = 'easy')::int`,
      medium: sql<number>`count(${question.id}) filter (where ${question.difficulty} = 'medium')::int`,
      hard: sql<number>`count(${question.id}) filter (where ${question.difficulty} = 'hard')::int`,
    })
    .from(category)
    .leftJoin(
      question,
      and(eq(question.categoryId, category.id), eq(question.approvalStatus, 'verified')),
    )
    .where(eq(category.active, true))
    .groupBy(category.id, category.label, category.sortOrder)
    .orderBy(asc(category.sortOrder), asc(category.id))
  return {
    categories: rows.map((r) => ({
      id: r.id,
      label: r.label,
      questions: {
        easy: r.easy,
        medium: r.medium,
        hard: r.hard,
        total: r.easy + r.medium + r.hard,
      },
    })),
  }
}

export function contentRoutes(database: Database | null): FastifyPluginAsyncZod {
  return async (app) => {
    app.get(
      '/api/v1/categories',
      {
        schema: {
          tags: ['content'],
          summary:
            'Active categories in display order with verified question counts per difficulty (ADR-0010 §1). ' +
            'Public; never creates a player.',
          response: { 200: CategoriesResponse, ...problemResponses([429]) },
        },
      },
      async (_request, reply) => {
        // Changes only on a content import; a short shared cache is safe.
        reply.header('cache-control', 'public, max-age=60')
        return listCategories(database)
      },
    )
  }
}
