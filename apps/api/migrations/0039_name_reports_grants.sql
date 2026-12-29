-- Reported name grants (ADR-0041). Hand-written; drizzle-kit does not model grants.
-- Never edit once applied; add a new migration.

-- t10_app: keeps a reported name and checks a new one against it. Rows go via ON DELETE CASCADE from player.
GRANT SELECT, INSERT ON "name_report" TO t10_app;
