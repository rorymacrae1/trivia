ALTER TABLE "round" DROP CONSTRAINT "round_mode_check";--> statement-breakpoint
ALTER TABLE "round" DROP CONSTRAINT "round_daily_date_check";--> statement-breakpoint
ALTER TABLE "round" DROP CONSTRAINT "round_daily_rules_check";--> statement-breakpoint
ALTER TABLE "round" ADD CONSTRAINT "round_mode_check" CHECK ("round"."mode" in ('daily','catchup','unlimited'));--> statement-breakpoint
ALTER TABLE "round" ADD CONSTRAINT "round_daily_date_check" CHECK (("round"."mode" <> 'unlimited') = ("round"."daily_date" is not null));--> statement-breakpoint
ALTER TABLE "round" ADD CONSTRAINT "round_daily_rules_check" CHECK ("round"."mode" = 'unlimited' or ("round"."timing" = 'timed' and "round"."difficulty" <> 'mixed'));