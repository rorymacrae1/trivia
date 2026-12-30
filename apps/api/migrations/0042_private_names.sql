ALTER TABLE "player_profile" ADD COLUMN "private_name" text;--> statement-breakpoint
CREATE UNIQUE INDEX "player_profile_private_name_lower_key" ON "player_profile" USING btree (lower("private_name"));--> statement-breakpoint
ALTER TABLE "player_profile" ADD CONSTRAINT "player_profile_private_name_length_check" CHECK (length("player_profile"."private_name") between 3 and 20);