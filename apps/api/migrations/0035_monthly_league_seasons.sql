ALTER TABLE "league_member" DROP CONSTRAINT "league_member_points_check";--> statement-breakpoint
ALTER TABLE "league_week" DROP CONSTRAINT "league_week_monday_check";--> statement-breakpoint
ALTER TABLE "league_member" ADD CONSTRAINT "league_member_points_check" CHECK ("league_member"."final_points" between 0 and 5580);--> statement-breakpoint
ALTER TABLE "league_week" ADD CONSTRAINT "league_week_start_check" CHECK (extract(day from "league_week"."week_start") = 1 or extract(isodow from "league_week"."week_start") = 1);