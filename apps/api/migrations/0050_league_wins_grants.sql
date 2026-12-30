-- League win grants (ADR-0047 §7). Hand-written; drizzle-kit does not model grants.
-- Never edit once applied; add a new migration.

-- t10_app: a win is written once, with the week's result, and never changed. It goes with the player.
GRANT SELECT, INSERT ON "league_win" TO t10_app;
--> statement-breakpoint
-- Weeks settled before this table: first place with points, in a league of 3 or more, not held or voided.
INSERT INTO "league_win" ("player_id", "week_start", "won_at")
SELECT m."player_id", m."week_start", coalesce(m."reviewed_at", g."settled_at")
FROM "league_member" m
JOIN "league_group" g ON g."id" = m."group_id"
WHERE m."final_rank" = 1
  AND m."final_points" > 0
  AND g."settled_at" IS NOT NULL
  AND coalesce(m."review_status", 'cleared') = 'cleared'
  AND (SELECT count(*) FROM "league_member" o WHERE o."group_id" = m."group_id") >= 3
ON CONFLICT DO NOTHING;
