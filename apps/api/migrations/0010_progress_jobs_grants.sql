-- Progress and job grants (ADR-0011 roles, ADR-0015). Hand-written; drizzle-kit does not model grants.
-- Never edit once applied; add a new migration.

-- t10_app, progress: written only by the round finaliser. No DELETE: rows go via ON DELETE CASCADE from player.
-- Column-level UPDATE only on what a finish changes; the key columns never change.
GRANT SELECT, INSERT ON "daily_progress" TO t10_app;
--> statement-breakpoint
GRANT UPDATE ("easy_round_id", "easy_score", "medium_round_id", "medium_score", "hard_round_id", "hard_score",
  "first_finished_at", "updated_at") ON "daily_progress" TO t10_app;
--> statement-breakpoint
GRANT SELECT, INSERT ON "player_streak" TO t10_app;
--> statement-breakpoint
GRANT UPDATE ("current_length", "current_end_date", "longest_length", "longest_end_date", "updated_at")
  ON "player_streak" TO t10_app;
--> statement-breakpoint

-- t10_app, jobs (ADR-0015 §2): the queue is the app's own work list. DELETE completes and purges jobs.
GRANT SELECT, INSERT, UPDATE, DELETE ON "job" TO t10_app;
--> statement-breakpoint
GRANT USAGE ON SEQUENCE "job_id_seq" TO t10_app;
--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE ON "job_schedule" TO t10_app;
--> statement-breakpoint

-- ADR-0015 §4: the weekly round_action.partitions job runs as t10_app. Creating future partitions is harmless
-- (bounded to 60 weeks by the function); dropping them deletes data and stays with t10_maint only.
GRANT EXECUTE ON FUNCTION t10_create_round_action_partitions(timestamptz, integer) TO t10_app;
