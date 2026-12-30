-- Streak rest day grant (ADR-0044). Hand-written; drizzle-kit does not model grants.
-- Never edit once applied; add a new migration.

-- t10_app: written with the rest of the streak, by the round finaliser and the reconcile job.
GRANT UPDATE ("current_rest_date") ON "player_streak" TO t10_app;
