-- Shown medals grants (ADR-0048 §8). Hand-written; drizzle-kit does not model grants.
-- Never edit once applied; add a new migration.

-- t10_app: one row a player, changed when they choose again. It goes with the player.
GRANT SELECT, INSERT, UPDATE ON "player_shown_medals" TO t10_app;
