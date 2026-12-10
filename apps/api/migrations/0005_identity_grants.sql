-- Identity grants (ADR-0011 roles). Hand-written; drizzle-kit does not model grants.
-- Never edit once applied; add a new migration.

-- t10_app: least privilege. No TRUNCATE, no DDL. Column-level UPDATE only on mutable columns.
-- token_hash is never updated (a new token is a new row). Child rows go via ON DELETE CASCADE.
-- t10_content gets nothing on player-owned tables.
GRANT SELECT, INSERT, DELETE ON "player" TO t10_app;
--> statement-breakpoint
GRANT UPDATE ("kind", "merged_into", "last_seen_at") ON "player" TO t10_app;
--> statement-breakpoint
GRANT SELECT, INSERT, DELETE ON "player_session" TO t10_app;
--> statement-breakpoint
GRANT UPDATE ("last_used_at", "expires_at", "revoked_at") ON "player_session" TO t10_app;
--> statement-breakpoint
GRANT SELECT, INSERT ON "player_profile" TO t10_app;
--> statement-breakpoint
GRANT UPDATE ("username", "avatar_id", "updated_at") ON "player_profile" TO t10_app;
