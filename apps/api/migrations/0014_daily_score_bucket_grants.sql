-- Daily score distribution grants (ADR-0017 §5). Hand-written; drizzle-kit does not model grants.
-- Never edit once applied; add a new migration.

-- t10_app: the Daily finaliser increments counts and the reconcile job corrects them; neither deletes or changes a
-- key. Reads serve GET /daily/distribution. No player data in this table.
GRANT SELECT, INSERT ON "daily_score_bucket" TO t10_app;
--> statement-breakpoint
GRANT UPDATE ("players") ON "daily_score_bucket" TO t10_app;
