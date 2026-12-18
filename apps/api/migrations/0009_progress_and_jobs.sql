CREATE TABLE "job" (
	"id" bigserial PRIMARY KEY NOT NULL,
	"kind" text NOT NULL,
	"payload" jsonb NOT NULL,
	"dedupe_key" text,
	"run_at" timestamp with time zone NOT NULL,
	"attempts" integer DEFAULT 0 NOT NULL,
	"max_attempts" integer DEFAULT 8 NOT NULL,
	"locked_until" timestamp with time zone,
	"last_error" text,
	"failed_at" timestamp with time zone,
	"created_at" timestamp with time zone NOT NULL,
	CONSTRAINT "job_dedupe_key" UNIQUE("dedupe_key"),
	CONSTRAINT "job_kind_check" CHECK ("job"."kind" ~ '^[a-z][a-z0-9_.]*$'),
	CONSTRAINT "job_attempts_check" CHECK ("job"."attempts" >= 0 and "job"."max_attempts" >= 1),
	CONSTRAINT "job_last_error_length_check" CHECK (length("job"."last_error") <= 1000)
);
--> statement-breakpoint
CREATE TABLE "job_schedule" (
	"name" text PRIMARY KEY NOT NULL,
	"last_period" text NOT NULL,
	"updated_at" timestamp with time zone NOT NULL
);
--> statement-breakpoint
CREATE TABLE "daily_progress" (
	"player_id" uuid NOT NULL,
	"daily_date" date NOT NULL,
	"easy_round_id" uuid,
	"easy_score" smallint,
	"medium_round_id" uuid,
	"medium_score" smallint,
	"hard_round_id" uuid,
	"hard_score" smallint,
	"played_count" integer GENERATED ALWAYS AS ((("easy_score" is not null)::int + ("medium_score" is not null)::int + ("hard_score" is not null)::int)) STORED NOT NULL,
	"total_score" integer GENERATED ALWAYS AS ((coalesce("easy_score", 0) + coalesce("medium_score", 0) + coalesce("hard_score", 0))) STORED NOT NULL,
	"first_finished_at" timestamp with time zone NOT NULL,
	"updated_at" timestamp with time zone NOT NULL,
	CONSTRAINT "daily_progress_player_id_daily_date_pk" PRIMARY KEY("player_id","daily_date"),
	CONSTRAINT "daily_progress_scores_check" CHECK (coalesce("daily_progress"."easy_score", 0) between 0 and 60 and coalesce("daily_progress"."medium_score", 0) between 0 and 60 and coalesce("daily_progress"."hard_score", 0) between 0 and 60),
	CONSTRAINT "daily_progress_pairs_check" CHECK (("daily_progress"."easy_score" is null) = ("daily_progress"."easy_round_id" is null) and ("daily_progress"."medium_score" is null) = ("daily_progress"."medium_round_id" is null) and ("daily_progress"."hard_score" is null) = ("daily_progress"."hard_round_id" is null))
);
--> statement-breakpoint
CREATE TABLE "player_streak" (
	"player_id" uuid PRIMARY KEY NOT NULL,
	"current_length" integer NOT NULL,
	"current_end_date" date,
	"longest_length" integer NOT NULL,
	"longest_end_date" date,
	"updated_at" timestamp with time zone NOT NULL,
	CONSTRAINT "player_streak_lengths_check" CHECK ("player_streak"."current_length" >= 0 and "player_streak"."longest_length" >= "player_streak"."current_length"),
	CONSTRAINT "player_streak_dates_check" CHECK (("player_streak"."current_length" = 0) = ("player_streak"."current_end_date" is null) and ("player_streak"."longest_length" = 0) = ("player_streak"."longest_end_date" is null))
);
--> statement-breakpoint
ALTER TABLE "daily_progress" ADD CONSTRAINT "daily_progress_player_id_player_id_fk" FOREIGN KEY ("player_id") REFERENCES "public"."player"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "daily_progress" ADD CONSTRAINT "daily_progress_easy_round_id_round_id_fk" FOREIGN KEY ("easy_round_id") REFERENCES "public"."round"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "daily_progress" ADD CONSTRAINT "daily_progress_medium_round_id_round_id_fk" FOREIGN KEY ("medium_round_id") REFERENCES "public"."round"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "daily_progress" ADD CONSTRAINT "daily_progress_hard_round_id_round_id_fk" FOREIGN KEY ("hard_round_id") REFERENCES "public"."round"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "player_streak" ADD CONSTRAINT "player_streak_player_id_player_id_fk" FOREIGN KEY ("player_id") REFERENCES "public"."player"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "job_due_idx" ON "job" USING btree ("run_at") WHERE "job"."failed_at" is null;--> statement-breakpoint
CREATE INDEX "job_failed_at_idx" ON "job" USING btree ("failed_at") WHERE "job"."failed_at" is not null;--> statement-breakpoint
CREATE INDEX "daily_progress_easy_round_idx" ON "daily_progress" USING btree ("easy_round_id");--> statement-breakpoint
CREATE INDEX "daily_progress_medium_round_idx" ON "daily_progress" USING btree ("medium_round_id");--> statement-breakpoint
CREATE INDEX "daily_progress_hard_round_idx" ON "daily_progress" USING btree ("hard_round_id");--> statement-breakpoint
CREATE INDEX "round_finished_at_idx" ON "round" USING btree ("finished_at") WHERE "round"."status" <> 'playing';