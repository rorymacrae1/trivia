ALTER TABLE "round" DROP CONSTRAINT "round_ends_at_check";--> statement-breakpoint
ALTER TABLE "round_action" DROP CONSTRAINT "round_action_type_check";--> statement-breakpoint
ALTER TABLE "round" ADD COLUMN "paused_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "round" ADD COLUMN "paused_ms" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "round" ADD CONSTRAINT "round_paused_ms_check" CHECK ("round"."paused_ms" between 0 and 90000);--> statement-breakpoint
ALTER TABLE "round" ADD CONSTRAINT "round_rest_check" CHECK (("round"."paused_at" is null or ("round"."status" = 'playing' and "round"."timing" = 'timed')) and ("round"."timing" = 'timed' or "round"."paused_ms" = 0));--> statement-breakpoint
ALTER TABLE "round" ADD CONSTRAINT "round_ends_at_check" CHECK ("round"."ends_at" is null or "round"."ends_at" = "round"."started_at" + ("round"."duration_ms" + "round"."paused_ms") * interval '1 millisecond');--> statement-breakpoint
-- Hand-edited before first apply: a CHECK on the partitioned round_action must not qualify the column (as in 0007).
ALTER TABLE "round_action" ADD CONSTRAINT "round_action_type_check" CHECK ("type" in ('SUBMIT','SKIP','GOTO','FINISH','EXPIRE','CONTINUE'));