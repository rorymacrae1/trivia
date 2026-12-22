-- League review grants (ADR-0024). Hand-written; drizzle-kit does not model grants.
-- Never edit once applied; add a new migration.

-- t10_app: settling holds a week, and a person's decision clears or upholds it.
GRANT UPDATE ("review_status", "review_reasons", "reviewed_at") ON "league_member" TO t10_app;
