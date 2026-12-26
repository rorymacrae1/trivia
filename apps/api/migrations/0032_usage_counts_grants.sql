-- Usage count grants (ADR-0034). Hand-written; drizzle-kit does not model grants.
-- Never edit once applied; add a new migration.

-- t10_app: adds one to a day's total. Totals are never deleted, and name nobody.
GRANT SELECT, INSERT ON "usage_count" TO t10_app;
--> statement-breakpoint
GRANT UPDATE ("count") ON "usage_count" TO t10_app;
