CREATE TABLE "league_win" (
	"player_id" uuid NOT NULL,
	"week_start" date NOT NULL,
	"won_at" timestamp with time zone NOT NULL,
	CONSTRAINT "league_win_player_id_week_start_pk" PRIMARY KEY("player_id","week_start")
);
--> statement-breakpoint
ALTER TABLE "league_win" ADD CONSTRAINT "league_win_player_id_player_id_fk" FOREIGN KEY ("player_id") REFERENCES "public"."player"("id") ON DELETE cascade ON UPDATE no action;