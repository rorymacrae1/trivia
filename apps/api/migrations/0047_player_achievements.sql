CREATE TABLE "player_achievement" (
	"player_id" uuid NOT NULL,
	"achievement_id" text NOT NULL,
	"earned_at" timestamp with time zone NOT NULL,
	"seen_at" timestamp with time zone,
	CONSTRAINT "player_achievement_player_id_achievement_id_pk" PRIMARY KEY("player_id","achievement_id"),
	CONSTRAINT "player_achievement_id_check" CHECK ("player_achievement"."achievement_id" ~ '^[a-z0-9-]{1,40}$')
);
--> statement-breakpoint
ALTER TABLE "player_achievement" ADD CONSTRAINT "player_achievement_player_id_player_id_fk" FOREIGN KEY ("player_id") REFERENCES "public"."player"("id") ON DELETE cascade ON UPDATE no action;