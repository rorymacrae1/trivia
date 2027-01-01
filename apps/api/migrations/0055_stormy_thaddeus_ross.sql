ALTER TABLE "round" DROP CONSTRAINT "round_paused_ms_check";--> statement-breakpoint
ALTER TABLE "round" ADD CONSTRAINT "round_paused_ms_check" CHECK ("round"."paused_ms" between 0 and 600000);