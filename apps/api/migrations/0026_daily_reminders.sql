CREATE TABLE "push_subscription" (
	"endpoint" text PRIMARY KEY NOT NULL,
	"player_id" uuid NOT NULL,
	"p256dh" text NOT NULL,
	"auth" text NOT NULL,
	"hour" smallint NOT NULL,
	"last_sent_date" date,
	"created_at" timestamp with time zone NOT NULL,
	CONSTRAINT "push_subscription_hour_check" CHECK ("push_subscription"."hour" between 0 and 23),
	CONSTRAINT "push_subscription_endpoint_length_check" CHECK (length("push_subscription"."endpoint") <= 1000)
);
--> statement-breakpoint
ALTER TABLE "push_subscription" ADD CONSTRAINT "push_subscription_player_id_player_id_fk" FOREIGN KEY ("player_id") REFERENCES "public"."player"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "push_subscription_hour_idx" ON "push_subscription" USING btree ("hour");--> statement-breakpoint
CREATE INDEX "push_subscription_player_idx" ON "push_subscription" USING btree ("player_id");