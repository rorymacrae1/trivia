CREATE TABLE "problem_report" (
	"id" uuid PRIMARY KEY NOT NULL,
	"created_at" timestamp with time zone NOT NULL,
	"title" text NOT NULL,
	"details" text NOT NULL,
	"page" text NOT NULL,
	"device" text NOT NULL,
	"installed" boolean NOT NULL,
	"version" text,
	CONSTRAINT "problem_report_title_check" CHECK (length("problem_report"."title") between 1 and 100),
	CONSTRAINT "problem_report_details_check" CHECK (length("problem_report"."details") between 1 and 1000)
);
--> statement-breakpoint
CREATE INDEX "problem_report_created_idx" ON "problem_report" USING btree ("created_at");