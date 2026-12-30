CREATE TABLE "player_shown_medals" (
	"player_id" uuid PRIMARY KEY NOT NULL,
	"medal_ids" text[] NOT NULL,
	CONSTRAINT "player_shown_medals_count_check" CHECK (cardinality("player_shown_medals"."medal_ids") <= 3)
);
--> statement-breakpoint
ALTER TABLE "player_shown_medals" ADD CONSTRAINT "player_shown_medals_player_id_player_id_fk" FOREIGN KEY ("player_id") REFERENCES "public"."player"("id") ON DELETE cascade ON UPDATE no action;