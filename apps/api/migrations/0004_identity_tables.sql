CREATE TABLE "player" (
	"id" uuid PRIMARY KEY NOT NULL,
	"kind" text DEFAULT 'guest' NOT NULL,
	"merged_into" uuid,
	"created_at" timestamp with time zone NOT NULL,
	"last_seen_at" timestamp with time zone NOT NULL,
	CONSTRAINT "player_kind_check" CHECK ("player"."kind" in ('guest','registered'))
);
--> statement-breakpoint
CREATE TABLE "player_profile" (
	"player_id" uuid PRIMARY KEY NOT NULL,
	"username" text NOT NULL,
	"player_code" text NOT NULL,
	"avatar_id" text DEFAULT 'default' NOT NULL,
	"updated_at" timestamp with time zone NOT NULL,
	CONSTRAINT "player_profile_username_length_check" CHECK (length("player_profile"."username") between 3 and 20),
	CONSTRAINT "player_profile_player_code_check" CHECK ("player_profile"."player_code" ~ '^[0-9A-HJKMNP-TV-Z]{8}$')
);
--> statement-breakpoint
CREATE TABLE "player_session" (
	"id" uuid PRIMARY KEY NOT NULL,
	"player_id" uuid NOT NULL,
	"token_hash" "bytea" NOT NULL,
	"transport" text DEFAULT 'cookie' NOT NULL,
	"client" text DEFAULT 'web' NOT NULL,
	"app_version" text,
	"created_at" timestamp with time zone NOT NULL,
	"last_used_at" timestamp with time zone NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"revoked_at" timestamp with time zone,
	CONSTRAINT "player_session_token_hash_check" CHECK (octet_length("player_session"."token_hash") = 32),
	CONSTRAINT "player_session_transport_check" CHECK ("player_session"."transport" in ('cookie','bearer')),
	CONSTRAINT "player_session_client_check" CHECK ("player_session"."client" in ('web','ios','android')),
	CONSTRAINT "player_session_app_version_check" CHECK (length("player_session"."app_version") <= 32),
	CONSTRAINT "player_session_expiry_check" CHECK ("player_session"."expires_at" > "player_session"."created_at")
);
--> statement-breakpoint
ALTER TABLE "player_profile" ADD CONSTRAINT "player_profile_player_id_player_id_fk" FOREIGN KEY ("player_id") REFERENCES "public"."player"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "player_session" ADD CONSTRAINT "player_session_player_id_player_id_fk" FOREIGN KEY ("player_id") REFERENCES "public"."player"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "player_last_seen_at_idx" ON "player" USING btree ("last_seen_at");--> statement-breakpoint
CREATE UNIQUE INDEX "player_profile_username_lower_key" ON "player_profile" USING btree (lower("username"));--> statement-breakpoint
CREATE UNIQUE INDEX "player_profile_player_code_key" ON "player_profile" USING btree ("player_code");--> statement-breakpoint
CREATE UNIQUE INDEX "player_session_token_hash_key" ON "player_session" USING btree ("token_hash");--> statement-breakpoint
CREATE INDEX "player_session_player_id_idx" ON "player_session" USING btree ("player_id");--> statement-breakpoint
CREATE INDEX "player_session_expires_at_idx" ON "player_session" USING btree ("expires_at");