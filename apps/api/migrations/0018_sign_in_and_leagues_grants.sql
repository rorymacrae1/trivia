-- Sign-in and league grants (ADR-0019). Hand-written; drizzle-kit does not model grants.
-- Never edit once applied; add a new migration.

-- t10_app, sign-in: a login never moves to another player and its key never changes. Rows go via ON DELETE CASCADE
-- from player.
GRANT SELECT, INSERT ON "account" TO t10_app;
--> statement-breakpoint
GRANT UPDATE ("last_sign_in_at") ON "account" TO t10_app;
--> statement-breakpoint

-- t10_app, leagues: DELETE on league_player is "leave leagues"; memberships go with it by cascade.
GRANT SELECT, INSERT, DELETE ON "league_player" TO t10_app;
--> statement-breakpoint
GRANT UPDATE ("tier", "updated_at") ON "league_player" TO t10_app;
--> statement-breakpoint
GRANT SELECT, INSERT ON "league_week", "league_group", "league_member" TO t10_app;
--> statement-breakpoint
GRANT UPDATE ("settled_at") ON "league_week" TO t10_app;
--> statement-breakpoint
GRANT UPDATE ("settled_at") ON "league_group" TO t10_app;
--> statement-breakpoint
GRANT UPDATE ("final_points", "final_rank", "outcome") ON "league_member" TO t10_app;
