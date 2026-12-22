ALTER TABLE "league_member" ADD COLUMN "review_status" text;--> statement-breakpoint
ALTER TABLE "league_member" ADD COLUMN "review_reasons" text[];--> statement-breakpoint
ALTER TABLE "league_member" ADD COLUMN "reviewed_at" timestamp with time zone;--> statement-breakpoint
CREATE INDEX "league_member_held_idx" ON "league_member" USING btree ("week_start") WHERE "league_member"."review_status" = 'held';--> statement-breakpoint
ALTER TABLE "league_member" ADD CONSTRAINT "league_member_review_check" CHECK (("league_member"."review_status" is null) = ("league_member"."review_reasons" is null) and ("league_member"."review_status" is null or "league_member"."review_status" in ('held','cleared','upheld')));--> statement-breakpoint
ALTER TABLE "league_member" ADD CONSTRAINT "league_member_reviewed_check" CHECK (("league_member"."reviewed_at" is not null) = coalesce("league_member"."review_status" in ('cleared','upheld'), false));