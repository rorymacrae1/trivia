-- Daily reminder grants (ADR-0028). Hand-written; drizzle-kit does not model grants.
-- Never edit once applied; add a new migration.

-- t10_app: a browser saves, moves (sign-in on this device) and stops its reminder; the hourly job marks a reminder
-- sent and deletes one whose browser unsubscribed. Rows also go via ON DELETE CASCADE from player.
GRANT SELECT, INSERT, DELETE ON "push_subscription" TO t10_app;
--> statement-breakpoint
GRANT UPDATE ("player_id", "p256dh", "auth", "hour", "last_sent_date") ON "push_subscription" TO t10_app;
