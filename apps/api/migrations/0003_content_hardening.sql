-- Content hardening (ADR-0011). Hand-written: grants, functions and triggers.
-- Never edit once applied; add a new migration.

-- /readyz runs as t10_app and reads the migration journal.
GRANT USAGE ON SCHEMA "drizzle" TO t10_app;
--> statement-breakpoint
GRANT SELECT ON "drizzle"."__drizzle_migrations" TO t10_app;
--> statement-breakpoint

-- Pinned questions must match their challenge's difficulty.
CREATE FUNCTION t10_check_daily_question_difficulty() RETURNS trigger LANGUAGE plpgsql
  SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE
  actual text;
BEGIN
  SELECT q.difficulty INTO actual FROM public.question q WHERE q.id = NEW.question_id;
  IF actual IS DISTINCT FROM NEW.difficulty THEN
    RAISE EXCEPTION 'daily_challenge_question % % pins % which is % (difficulty must match the challenge)',
      NEW.daily_date, NEW.difficulty, NEW.question_id, actual
      USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END
$$;
--> statement-breakpoint
CREATE TRIGGER daily_challenge_question_difficulty BEFORE INSERT ON "daily_challenge_question"
  FOR EACH ROW EXECUTE FUNCTION t10_check_daily_question_difficulty();
--> statement-breakpoint

-- Trigger functions name tables unqualified; pin the search_path (pg_temp last, so a temp
-- table can never shadow a real one) for every t10_* function.
DO $$
DECLARE
  fn regprocedure;
BEGIN
  FOR fn IN
    SELECT p.oid::regprocedure FROM pg_proc p
    WHERE p.pronamespace = 'public'::regnamespace AND p.proname LIKE 't10\_%'
  LOOP
    EXECUTE format('ALTER FUNCTION %s SET search_path = pg_catalog, public, pg_temp', fn);
  END LOOP;
END
$$;
--> statement-breakpoint

DO $$
BEGIN
  EXECUTE format('REVOKE TEMPORARY ON DATABASE %I FROM PUBLIC, t10_app, t10_content', current_database());
END
$$;
--> statement-breakpoint

-- Identity columns of a published question are not editorial (ADR-0011).
REVOKE UPDATE ("category_id", "difficulty", "content_type") ON "question" FROM t10_content;
