ALTER TABLE "round" DROP CONSTRAINT "round_end_reason_check";--> statement-breakpoint
ALTER TABLE "round" DROP CONSTRAINT "round_paused_ms_check";--> statement-breakpoint
ALTER TABLE "round_action" DROP CONSTRAINT "round_action_type_check";--> statement-breakpoint
ALTER TABLE "round" ADD COLUMN "help_kind" text;--> statement-breakpoint
ALTER TABLE "round" ADD COLUMN "help_position" smallint;--> statement-breakpoint
ALTER TABLE "round" ADD CONSTRAINT "round_help_check" CHECK (("round"."help_kind" is null) = ("round"."help_position" is null) and ("round"."help_kind" is null or ("round"."help_kind" in ('retry','time','clue') and "round"."help_position" between 0 and 5 and ("round"."difficulty" = 'easy' or ("round"."difficulty" = 'medium' and "round"."help_kind" = 'retry')))));--> statement-breakpoint
ALTER TABLE "round" ADD CONSTRAINT "round_busted_check" CHECK ("round"."end_reason" is distinct from 'busted' or ("round"."difficulty" = 'hard' and "round"."score" = 0));--> statement-breakpoint
ALTER TABLE "round" ADD CONSTRAINT "round_end_reason_check" CHECK ("round"."end_reason" is null or "round"."end_reason" in ('completed','expired','ended','busted'));--> statement-breakpoint
ALTER TABLE "round" ADD CONSTRAINT "round_paused_ms_check" CHECK ("round"."paused_ms" between 0 and 105000);--> statement-breakpoint
-- Hand-edited before first apply: a CHECK on the partitioned round_action must not qualify the column (as in 0011).
ALTER TABLE "round_action" ADD CONSTRAINT "round_action_type_check" CHECK ("type" in ('SUBMIT','SKIP','GOTO','FINISH','EXPIRE','CONTINUE','HELP','RETRY'));