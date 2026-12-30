-- Private name grants (ADR-0042). Hand-written; drizzle-kit does not model grants.
-- Never edit once applied; add a new migration.

GRANT UPDATE ("private_name") ON "player_profile" TO t10_app;
