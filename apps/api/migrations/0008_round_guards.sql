-- Round guards (ADR-0010, ADR-0011). Hand-written: trigger, role, partition functions and grants.
-- Never edit once applied; add a new migration.

-- An answered slot is terminal (ADR-0006): no update may change it.
CREATE FUNCTION t10_round_answer_terminal() RETURNS trigger LANGUAGE plpgsql
  SET search_path = pg_catalog, public, pg_temp AS $$
BEGIN
  IF OLD.status = 'answered' AND NEW IS DISTINCT FROM OLD THEN
    RAISE EXCEPTION 'round_answer %/% is answered and cannot change', OLD.round_id, OLD.position
      USING ERRCODE = 'integrity_constraint_violation';
  END IF;
  RETURN NEW;
END
$$;
--> statement-breakpoint
CREATE TRIGGER round_answer_answered_is_terminal BEFORE UPDATE ON "round_answer"
  FOR EACH ROW EXECUTE FUNCTION t10_round_answer_terminal();
--> statement-breakpoint

-- t10_maint creates and drops round_action partitions only, through the two functions below
-- (CREATE TABLE ... PARTITION OF needs ownership of the parent, so they run as the owner).
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 't10_maint') THEN CREATE ROLE t10_maint NOLOGIN; END IF;
END
$$;
--> statement-breakpoint
GRANT USAGE ON SCHEMA public TO t10_maint;
--> statement-breakpoint

-- Weekly partitions [Monday 00:00 UTC, next Monday), named round_action_pYYYYMMDD. Idempotent.
CREATE FUNCTION t10_create_round_action_partitions(from_at timestamptz, weeks integer) RETURNS integer
  LANGUAGE plpgsql SECURITY DEFINER
  SET search_path = pg_catalog, public, pg_temp
  SET "TimeZone" = 'UTC' AS $$
DECLARE
  week_start timestamptz := date_trunc('week', from_at);
  part text;
  created integer := 0;
BEGIN
  IF from_at IS NULL OR weeks IS NULL OR weeks < 1 OR weeks > 60 THEN
    RAISE EXCEPTION 'weeks must be between 1 and 60' USING ERRCODE = 'invalid_parameter_value';
  END IF;
  FOR i IN 1 .. weeks LOOP
    part := 'round_action_p' || to_char(week_start, 'YYYYMMDD');
    IF to_regclass('public.' || part) IS NULL THEN
      EXECUTE format('CREATE TABLE public.%I PARTITION OF public.round_action FOR VALUES FROM (%L) TO (%L)',
        part, week_start, week_start + interval '7 days');
      created := created + 1;
    END IF;
    week_start := week_start + interval '7 days';
  END LOOP;
  RETURN created;
END
$$;
--> statement-breakpoint

-- Retention (ADR-0011): drops whole weeks that ended on or before older_than; never the last 5 weeks.
CREATE FUNCTION t10_drop_round_action_partitions(older_than timestamptz) RETURNS integer
  LANGUAGE plpgsql SECURITY DEFINER
  SET search_path = pg_catalog, public, pg_temp
  SET "TimeZone" = 'UTC' AS $$
DECLARE
  part record;
  dropped integer := 0;
BEGIN
  IF older_than IS NULL OR older_than > now() - interval '35 days' THEN
    RAISE EXCEPTION 'refusing to drop round_action partitions from the last 5 weeks'
      USING ERRCODE = 'invalid_parameter_value';
  END IF;
  FOR part IN
    SELECT c.relname FROM pg_inherits i JOIN pg_class c ON c.oid = i.inhrelid
    WHERE i.inhparent = 'public.round_action'::regclass AND c.relname ~ '^round_action_p[0-9]{8}$'
  LOOP
    IF to_timestamp(substr(part.relname, 15), 'YYYYMMDD') + interval '7 days' <= older_than THEN
      EXECUTE format('DROP TABLE public.%I', part.relname);
      dropped := dropped + 1;
    END IF;
  END LOOP;
  RETURN dropped;
END
$$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION t10_create_round_action_partitions(timestamptz, integer) FROM PUBLIC;
--> statement-breakpoint
REVOKE ALL ON FUNCTION t10_drop_round_action_partitions(timestamptz) FROM PUBLIC;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION t10_create_round_action_partitions(timestamptz, integer) TO t10_maint;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION t10_drop_round_action_partitions(timestamptz) TO t10_maint;
--> statement-breakpoint

-- From last week; the deploy step (scripts/migrate.ts) keeps 8 weeks ahead.
SELECT t10_create_round_action_partitions(now() - interval '7 days', 10);
--> statement-breakpoint

-- t10_app: least privilege. No TRUNCATE, no DDL, no DELETE (rows go via ON DELETE CASCADE from player).
-- Column-level UPDATE only on columns that change during play; identity and pins never change.
GRANT SELECT, INSERT ON "round" TO t10_app;
--> statement-breakpoint
GRANT UPDATE ("finished_at", "last_action_at", "status", "end_reason", "current_position", "score",
  "leaderboard_eligible") ON "round" TO t10_app;
--> statement-breakpoint
GRANT SELECT, INSERT ON "round_question" TO t10_app;
--> statement-breakpoint
GRANT SELECT, INSERT ON "round_answer" TO t10_app;
--> statement-breakpoint
GRANT UPDATE ("status", "skips", "last_skip_at_ms", "input", "result_kind", "matched_rank", "via", "points", "at_ms",
  "answered_at") ON "round_answer" TO t10_app;
--> statement-breakpoint
GRANT SELECT, INSERT ON "round_action" TO t10_app;
--> statement-breakpoint
GRANT USAGE ON SEQUENCE "round_action_id_seq" TO t10_app;
--> statement-breakpoint
GRANT SELECT, INSERT ON "daily_attempt" TO t10_app;
