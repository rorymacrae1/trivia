-- ADR-0018: a Daily difficulty is a clock length, not a question tier. Any verified question may be pinned to any
-- difficulty, so the check that a pinned question's difficulty matches its challenge goes. Hand-written.
-- Never edit once applied; add a new migration.

DROP TRIGGER IF EXISTS daily_challenge_question_difficulty ON "daily_challenge_question";
--> statement-breakpoint
DROP FUNCTION IF EXISTS t10_check_daily_question_difficulty();
