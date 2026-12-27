-- ADR-0035, hand-written: drizzle-kit does not model grants. Never edit once applied; add a new migration.
GRANT UPDATE ("lost", "retried") ON "round_answer" TO t10_app;
--> statement-breakpoint
-- An answered slot is still terminal (0008), but for a miss on the question being played: Easy may take one back on
-- every question, marking it, and Medium one a round, before the round has used its help (0020).
CREATE OR REPLACE FUNCTION t10_round_answer_terminal() RETURNS trigger LANGUAGE plpgsql
  SET search_path = pg_catalog, public, pg_temp AS $$
BEGIN
  IF OLD.retried AND NOT NEW.retried THEN
    RAISE EXCEPTION 'round_answer %/% has used its second guess', OLD.round_id, OLD.position
      USING ERRCODE = 'integrity_constraint_violation';
  END IF;
  IF OLD.status = 'answered' AND NEW IS DISTINCT FROM OLD THEN
    IF NEW.status <> 'answered' AND OLD.points = 0 AND EXISTS (
      SELECT 1 FROM public.round r
      WHERE r.id = OLD.round_id AND r.status = 'playing' AND r.current_position = OLD.position
        AND (
          (r.difficulty = 'easy' AND NEW.retried AND NOT OLD.retried)
          OR (r.difficulty = 'medium' AND r.help_kind IS NULL)
        )
    ) THEN
      RETURN NEW;
    END IF;
    RAISE EXCEPTION 'round_answer %/% is answered and cannot change', OLD.round_id, OLD.position
      USING ERRCODE = 'integrity_constraint_violation';
  END IF;
  RETURN NEW;
END
$$;
