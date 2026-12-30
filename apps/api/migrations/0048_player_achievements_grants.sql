-- Achievement grants (ADR-0045). Hand-written; drizzle-kit does not model grants.
-- Never edit once applied; add a new migration.

-- t10_app: an achievement is earned once and never changed or taken away; only "seen" is written later.
GRANT SELECT, INSERT ON "player_achievement" TO t10_app;
--> statement-breakpoint
GRANT UPDATE ("seen_at") ON "player_achievement" TO t10_app;
