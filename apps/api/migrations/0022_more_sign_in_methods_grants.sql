-- Email sign-in code grants (ADR-0022). Hand-written; drizzle-kit does not model grants.
-- Never edit once applied; add a new migration.

-- t10_app: a code's address, hashes and times never change. DELETE is retention, and a player's own deletion.
GRANT SELECT, INSERT, DELETE ON "email_code" TO t10_app;
--> statement-breakpoint
GRANT UPDATE ("attempts", "used_at") ON "email_code" TO t10_app;
