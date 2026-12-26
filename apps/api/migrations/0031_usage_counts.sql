CREATE TABLE "usage_count" (
	"day" date NOT NULL,
	"event" text NOT NULL,
	"detail" text NOT NULL,
	"count" integer NOT NULL,
	CONSTRAINT "usage_count_day_event_detail_pk" PRIMARY KEY("day","event","detail"),
	CONSTRAINT "usage_count_count_check" CHECK ("usage_count"."count" > 0)
);
