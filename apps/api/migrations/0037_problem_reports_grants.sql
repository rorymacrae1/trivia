-- Problem report grants (ADR-0038). Hand-written; drizzle-kit does not model grants.
-- Never edit once applied; add a new migration.

-- t10_app: keeps a report, counts recent ones by time and deletes old ones. It can't read what players wrote, so a
-- fault in the API can't show one player's words to another.
GRANT INSERT, DELETE ON "problem_report" TO t10_app;
--> statement-breakpoint
GRANT SELECT ("created_at") ON "problem_report" TO t10_app;
