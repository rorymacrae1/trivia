CREATE TABLE "name_report" (
	"player_id" uuid NOT NULL,
	"name" text NOT NULL,
	"created_at" timestamp with time zone NOT NULL,
	CONSTRAINT "name_report_player_id_name_pk" PRIMARY KEY("player_id","name"),
	CONSTRAINT "name_report_name_length_check" CHECK (length("name_report"."name") between 3 and 20)
);
--> statement-breakpoint
ALTER TABLE "name_report" ADD CONSTRAINT "name_report_player_id_player_id_fk" FOREIGN KEY ("player_id") REFERENCES "public"."player"("id") ON DELETE cascade ON UPDATE no action;