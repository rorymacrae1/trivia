CREATE TABLE "account" (
	"provider" text NOT NULL,
	"provider_subject" text NOT NULL,
	"player_id" uuid NOT NULL,
	"created_at" timestamp with time zone NOT NULL,
	"last_sign_in_at" timestamp with time zone NOT NULL,
	CONSTRAINT "account_provider_provider_subject_pk" PRIMARY KEY("provider","provider_subject"),
	CONSTRAINT "account_provider_check" CHECK ("account"."provider" in ('google')),
	CONSTRAINT "account_subject_length_check" CHECK (length("account"."provider_subject") between 1 and 255)
);
--> statement-breakpoint
CREATE TABLE "league_group" (
	"id" uuid PRIMARY KEY NOT NULL,
	"week_start" date NOT NULL,
	"tier" text NOT NULL,
	"created_at" timestamp with time zone NOT NULL,
	"settled_at" timestamp with time zone,
	CONSTRAINT "league_group_tier_check" CHECK ("league_group"."tier" in ('bronze','silver','gold','platinum','diamond'))
);
--> statement-breakpoint
CREATE TABLE "league_member" (
	"player_id" uuid NOT NULL,
	"week_start" date NOT NULL,
	"group_id" uuid NOT NULL,
	"placed_at" timestamp with time zone NOT NULL,
	"final_points" smallint,
	"final_rank" smallint,
	"outcome" text,
	CONSTRAINT "league_member_player_id_week_start_pk" PRIMARY KEY("player_id","week_start"),
	CONSTRAINT "league_member_outcome_check" CHECK ("league_member"."outcome" is null or "league_member"."outcome" in ('promoted','stayed','relegated')),
	CONSTRAINT "league_member_result_check" CHECK (("league_member"."outcome" is null) = ("league_member"."final_rank" is null) and ("league_member"."outcome" is null) = ("league_member"."final_points" is null)),
	CONSTRAINT "league_member_points_check" CHECK ("league_member"."final_points" between 0 and 1260),
	CONSTRAINT "league_member_rank_check" CHECK ("league_member"."final_rank" >= 1)
);
--> statement-breakpoint
CREATE TABLE "league_player" (
	"player_id" uuid PRIMARY KEY NOT NULL,
	"tier" text DEFAULT 'bronze' NOT NULL,
	"joined_date" date NOT NULL,
	"created_at" timestamp with time zone NOT NULL,
	"updated_at" timestamp with time zone NOT NULL,
	CONSTRAINT "league_player_tier_check" CHECK ("league_player"."tier" in ('bronze','silver','gold','platinum','diamond'))
);
--> statement-breakpoint
CREATE TABLE "league_week" (
	"week_start" date PRIMARY KEY NOT NULL,
	"settled_at" timestamp with time zone,
	CONSTRAINT "league_week_monday_check" CHECK (extract(isodow from "league_week"."week_start") = 1)
);
--> statement-breakpoint
ALTER TABLE "account" ADD CONSTRAINT "account_player_id_player_id_fk" FOREIGN KEY ("player_id") REFERENCES "public"."player"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "league_group" ADD CONSTRAINT "league_group_week_start_league_week_week_start_fk" FOREIGN KEY ("week_start") REFERENCES "public"."league_week"("week_start") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "league_member" ADD CONSTRAINT "league_member_player_id_league_player_player_id_fk" FOREIGN KEY ("player_id") REFERENCES "public"."league_player"("player_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "league_member" ADD CONSTRAINT "league_member_group_id_league_group_id_fk" FOREIGN KEY ("group_id") REFERENCES "public"."league_group"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "league_player" ADD CONSTRAINT "league_player_player_id_player_id_fk" FOREIGN KEY ("player_id") REFERENCES "public"."player"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "account_player_id_provider_key" ON "account" USING btree ("player_id","provider");--> statement-breakpoint
CREATE INDEX "league_group_week_tier_idx" ON "league_group" USING btree ("week_start","tier");--> statement-breakpoint
CREATE INDEX "league_member_group_id_idx" ON "league_member" USING btree ("group_id");