CREATE TABLE "name_report" (
	"player_id" uuid NOT NULL,
	"name" text NOT NULL,
	"created_at" timestamp with time zone NOT NULL,
	CONSTRAINT "name_report_player_id_name_pk" PRIMARY KEY("player_id","name"),
	CONSTRAINT "name_report_name_length_check" CHECK (length("name_report"."name") between 3 and 20)
);
--> statement-breakpoint
CREATE TABLE "private_league" (
	"id" uuid PRIMARY KEY NOT NULL,
	"name" text NOT NULL,
	"invite_code" text NOT NULL,
	"created_at" timestamp with time zone NOT NULL,
	CONSTRAINT "private_league_invite_code_unique" UNIQUE("invite_code")
);
--> statement-breakpoint
CREATE TABLE "private_league_member" (
	"id" uuid PRIMARY KEY NOT NULL,
	"league_id" uuid NOT NULL,
	"player_id" uuid NOT NULL,
	"joined_order" bigint GENERATED ALWAYS AS IDENTITY (sequence name "private_league_member_joined_order_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 9223372036854775807 START WITH 1 CACHE 1),
	"joined_date" date NOT NULL,
	CONSTRAINT "private_league_member_once" UNIQUE("league_id","player_id")
);
--> statement-breakpoint
ALTER TABLE "name_report" ADD CONSTRAINT "name_report_player_id_player_id_fk" FOREIGN KEY ("player_id") REFERENCES "public"."player"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "private_league_member" ADD CONSTRAINT "private_league_member_league_id_private_league_id_fk" FOREIGN KEY ("league_id") REFERENCES "public"."private_league"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "private_league_member" ADD CONSTRAINT "private_league_member_player_id_player_id_fk" FOREIGN KEY ("player_id") REFERENCES "public"."player"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "private_league_member_player_id_idx" ON "private_league_member" USING btree ("player_id");