-- Private league grants (ADR-0040). Hand-written; drizzle-kit does not model grants.
-- Never edit once applied; add a new migration.

-- t10_app: the organiser can replace the invite code and the name. Members come and go; nothing about one changes.
GRANT SELECT, INSERT, DELETE ON "private_league", "private_league_member" TO t10_app;
--> statement-breakpoint
GRANT UPDATE ("name", "invite_code") ON "private_league" TO t10_app;
