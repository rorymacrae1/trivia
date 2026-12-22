-- ADR-0020, hand-written: drizzle-kit does not model grants. Never edit once applied; add a new migration.
-- The help a round used. Extra time also raises duration_ms; round_ends_at_check keeps the deadline in step.
GRANT UPDATE ("help_kind", "help_position", "duration_ms") ON "round" TO t10_app;
--> statement-breakpoint
-- A question can move between Easy, Medium and Hard: its difficulty is editorial again (revoked in 0003). A Daily
-- pins its questions, so a move never changes a published day.
GRANT UPDATE ("difficulty") ON "question" TO t10_content;

--> statement-breakpoint
-- An answered slot is still terminal (0008), with one exception: the second guess takes back one miss, on the
-- question being played, before the round has used its help. The service clears the slot, then records the help.
CREATE OR REPLACE FUNCTION t10_round_answer_terminal() RETURNS trigger LANGUAGE plpgsql
  SET search_path = pg_catalog, public, pg_temp AS $$
BEGIN
  IF OLD.status = 'answered' AND NEW IS DISTINCT FROM OLD THEN
    IF NEW.status <> 'answered' AND OLD.points = 0 AND EXISTS (
      SELECT 1 FROM public.round r
      WHERE r.id = OLD.round_id AND r.status = 'playing' AND r.current_position = OLD.position
        AND r.difficulty IN ('easy', 'medium') AND r.help_kind IS NULL
    ) THEN
      RETURN NEW;
    END IF;
    RAISE EXCEPTION 'round_answer %/% is answered and cannot change', OLD.round_id, OLD.position
      USING ERRCODE = 'integrity_constraint_violation';
  END IF;
  RETURN NEW;
END
$$;
--> statement-breakpoint
-- One help a round, and only extra time changes the clock's length, by EXTRA_TIME_MS (packages/domain).
CREATE FUNCTION t10_round_help_guard() RETURNS trigger LANGUAGE plpgsql
  SET search_path = pg_catalog, public, pg_temp AS $$
BEGIN
  IF OLD.help_kind IS NOT NULL
    AND (NEW.help_kind, NEW.help_position) IS DISTINCT FROM (OLD.help_kind, OLD.help_position) THEN
    RAISE EXCEPTION 'round % has already used its help', OLD.id USING ERRCODE = 'integrity_constraint_violation';
  END IF;
  IF NEW.duration_ms IS DISTINCT FROM OLD.duration_ms AND NOT (
    OLD.help_kind IS NULL AND NEW.help_kind IS NOT DISTINCT FROM 'time'
    AND NEW.duration_ms IS NOT DISTINCT FROM OLD.duration_ms + 30000
  ) THEN
    RAISE EXCEPTION 'round % cannot change its duration', OLD.id USING ERRCODE = 'integrity_constraint_violation';
  END IF;
  RETURN NEW;
END
$$;
--> statement-breakpoint
CREATE TRIGGER round_help_is_final BEFORE UPDATE ON "round"
  FOR EACH ROW EXECUTE FUNCTION t10_round_help_guard();
