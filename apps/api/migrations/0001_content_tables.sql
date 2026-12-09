CREATE TABLE "category" (
	"id" text PRIMARY KEY NOT NULL,
	"label" text NOT NULL,
	"sort_order" integer NOT NULL,
	"active" boolean DEFAULT true NOT NULL
);
--> statement-breakpoint
CREATE TABLE "content_release" (
	"id" integer PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "content_release_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 2147483647 START WITH 1 CACHE 1),
	"git_sha" text,
	"started_at" timestamp with time zone NOT NULL,
	"finished_at" timestamp with time zone NOT NULL,
	"summary" jsonb NOT NULL
);
--> statement-breakpoint
CREATE TABLE "daily_challenge" (
	"daily_date" date NOT NULL,
	"difficulty" text NOT NULL,
	"published_at" timestamp with time zone DEFAULT now() NOT NULL,
	"source_release_id" integer,
	CONSTRAINT "daily_challenge_daily_date_difficulty_pk" PRIMARY KEY("daily_date","difficulty"),
	CONSTRAINT "daily_challenge_difficulty_check" CHECK ("daily_challenge"."difficulty" in ('easy','medium','hard'))
);
--> statement-breakpoint
CREATE TABLE "daily_challenge_question" (
	"daily_date" date NOT NULL,
	"difficulty" text NOT NULL,
	"position" smallint NOT NULL,
	"question_id" text NOT NULL,
	"content_version" integer NOT NULL,
	CONSTRAINT "daily_challenge_question_daily_date_difficulty_position_pk" PRIMARY KEY("daily_date","difficulty","position"),
	CONSTRAINT "daily_challenge_question_unique_question" UNIQUE("daily_date","difficulty","question_id"),
	CONSTRAINT "daily_challenge_question_position_check" CHECK ("daily_challenge_question"."position" between 0 and 5)
);
--> statement-breakpoint
CREATE TABLE "question" (
	"id" text PRIMARY KEY NOT NULL,
	"category_id" text NOT NULL,
	"difficulty" text NOT NULL,
	"content_type" text NOT NULL,
	"current_version" integer NOT NULL,
	"approval_status" text NOT NULL,
	"last_verified_on" date,
	"verified_by" text,
	"verification_notes" text,
	"sources" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"explanation" text,
	"checklist" jsonb NOT NULL,
	"tags" text[],
	"provenance" jsonb,
	"retired_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "question_difficulty_check" CHECK ("question"."difficulty" in ('easy','medium','hard')),
	CONSTRAINT "question_content_type_check" CHECK ("question"."content_type" in ('objective','data-dependent')),
	CONSTRAINT "question_approval_status_check" CHECK ("question"."approval_status" in ('draft','verified','needs-review','retired')),
	CONSTRAINT "question_current_version_check" CHECK ("question"."current_version" >= 1),
	CONSTRAINT "question_verified_requires_date_check" CHECK ("question"."approval_status" <> 'verified' or "question"."last_verified_on" is not null),
	CONSTRAINT "question_retired_at_check" CHECK (("question"."approval_status" = 'retired') = ("question"."retired_at" is not null))
);
--> statement-breakpoint
CREATE TABLE "question_answer" (
	"question_id" text NOT NULL,
	"content_version" integer NOT NULL,
	"rank" smallint NOT NULL,
	"canonical" text NOT NULL,
	"value" text,
	"fuzzy" text,
	"is_extra" boolean GENERATED ALWAYS AS (rank > 10) STORED,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "question_answer_question_id_content_version_rank_pk" PRIMARY KEY("question_id","content_version","rank"),
	CONSTRAINT "question_answer_rank_check" CHECK ("question_answer"."rank" >= 1),
	CONSTRAINT "question_answer_fuzzy_check" CHECK ("question_answer"."fuzzy" is null or "question_answer"."fuzzy" in ('default','off'))
);
--> statement-breakpoint
CREATE TABLE "question_answer_alias" (
	"question_id" text NOT NULL,
	"content_version" integer NOT NULL,
	"normalized" text NOT NULL,
	"rank" smallint NOT NULL,
	"term" text NOT NULL,
	"is_canonical" boolean NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "question_answer_alias_question_id_content_version_normalized_pk" PRIMARY KEY("question_id","content_version","normalized"),
	CONSTRAINT "question_answer_alias_normalized_check" CHECK (length("question_answer_alias"."normalized") > 0)
);
--> statement-breakpoint
CREATE TABLE "question_version" (
	"question_id" text NOT NULL,
	"content_version" integer NOT NULL,
	"prompt" text NOT NULL,
	"rank_hint" text NOT NULL,
	"ranking" jsonb NOT NULL,
	"content_hash" "bytea" NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "question_version_question_id_content_version_pk" PRIMARY KEY("question_id","content_version"),
	CONSTRAINT "question_version_content_version_check" CHECK ("question_version"."content_version" >= 1),
	CONSTRAINT "question_version_content_hash_check" CHECK (octet_length("question_version"."content_hash") = 32)
);
--> statement-breakpoint
ALTER TABLE "daily_challenge" ADD CONSTRAINT "daily_challenge_source_release_id_content_release_id_fk" FOREIGN KEY ("source_release_id") REFERENCES "public"."content_release"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "daily_challenge_question" ADD CONSTRAINT "daily_challenge_question_daily_date_difficulty_daily_challenge_daily_date_difficulty_fk" FOREIGN KEY ("daily_date","difficulty") REFERENCES "public"."daily_challenge"("daily_date","difficulty") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "daily_challenge_question" ADD CONSTRAINT "daily_challenge_question_question_id_content_version_question_version_question_id_content_version_fk" FOREIGN KEY ("question_id","content_version") REFERENCES "public"."question_version"("question_id","content_version") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "question" ADD CONSTRAINT "question_category_id_category_id_fk" FOREIGN KEY ("category_id") REFERENCES "public"."category"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "question_answer" ADD CONSTRAINT "question_answer_question_id_content_version_question_version_question_id_content_version_fk" FOREIGN KEY ("question_id","content_version") REFERENCES "public"."question_version"("question_id","content_version") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "question_answer_alias" ADD CONSTRAINT "question_answer_alias_question_id_content_version_rank_question_answer_question_id_content_version_rank_fk" FOREIGN KEY ("question_id","content_version","rank") REFERENCES "public"."question_answer"("question_id","content_version","rank") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "question_version" ADD CONSTRAINT "question_version_question_id_question_id_fk" FOREIGN KEY ("question_id") REFERENCES "public"."question"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "daily_challenge_question_version_idx" ON "daily_challenge_question" USING btree ("question_id","content_version");--> statement-breakpoint
CREATE INDEX "question_category_id_idx" ON "question" USING btree ("category_id");--> statement-breakpoint
CREATE INDEX "question_verified_pool_idx" ON "question" USING btree ("difficulty","category_id") WHERE "question"."approval_status" = 'verified';--> statement-breakpoint
CREATE INDEX "question_answer_alias_answer_idx" ON "question_answer_alias" USING btree ("question_id","content_version","rank");