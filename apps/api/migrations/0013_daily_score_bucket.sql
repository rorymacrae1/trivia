CREATE TABLE "daily_score_bucket" (
	"daily_date" date NOT NULL,
	"difficulty" text NOT NULL,
	"score" smallint NOT NULL,
	"players" integer NOT NULL,
	CONSTRAINT "daily_score_bucket_daily_date_difficulty_score_pk" PRIMARY KEY("daily_date","difficulty","score"),
	CONSTRAINT "daily_score_bucket_difficulty_check" CHECK ("daily_score_bucket"."difficulty" in ('easy','medium','hard','combined')),
	CONSTRAINT "daily_score_bucket_score_check" CHECK ("daily_score_bucket"."score" between 0 and case when "daily_score_bucket"."difficulty" = 'combined' then 180 else 60 end),
	CONSTRAINT "daily_score_bucket_players_check" CHECK ("daily_score_bucket"."players" >= 0)
);
