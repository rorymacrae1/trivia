-- ADR-0055, hand-written: drizzle-kit does not model grants. Never edit once applied; add a new migration.
GRANT UPDATE ("reveal_position", "reveal_rank") ON "round" TO t10_app;
--> statement-breakpoint
-- As in 0020, and the answer a round has had revealed can't be swapped for another.
CREATE OR REPLACE FUNCTION t10_round_help_guard() RETURNS trigger LANGUAGE plpgsql
  SET search_path = pg_catalog, public, pg_temp AS $$
BEGIN
  IF OLD.help_kind IS NOT NULL
    AND (NEW.help_kind, NEW.help_position) IS DISTINCT FROM (OLD.help_kind, OLD.help_position) THEN
    RAISE EXCEPTION 'round % has already used its help', OLD.id USING ERRCODE = 'integrity_constraint_violation';
  END IF;
  IF OLD.reveal_position IS NOT NULL
    AND (NEW.reveal_position, NEW.reveal_rank) IS DISTINCT FROM (OLD.reveal_position, OLD.reveal_rank) THEN
    RAISE EXCEPTION 'round % has already had an answer revealed', OLD.id
      USING ERRCODE = 'integrity_constraint_violation';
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
