ALTER TABLE "round_answer" ADD COLUMN "lost" smallint DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "round_answer" ADD COLUMN "retried" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "round_answer" ADD CONSTRAINT "round_answer_lost_check" CHECK ("round_answer"."lost" between 0 and 60 and ("round_answer"."lost" = 0 or "round_answer"."points" = 0));