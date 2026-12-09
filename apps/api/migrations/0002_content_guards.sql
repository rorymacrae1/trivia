-- Content guards (ADR-0011). Hand-written; drizzle-kit does not model triggers, grants or deferrable FKs.
-- Never edit once applied; add a new migration.

-- Group roles; deployments grant them to login users. Migrations run as the owner role.
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 't10_content') THEN CREATE ROLE t10_content NOLOGIN; END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 't10_app') THEN CREATE ROLE t10_app NOLOGIN; END IF;
END
$$;
--> statement-breakpoint

-- question.(id, current_version) -> question_version is circular with question_version.question_id -> question.
ALTER TABLE "question" ADD CONSTRAINT "question_current_version_fk"
  FOREIGN KEY ("id", "current_version") REFERENCES "question_version" ("question_id", "content_version")
  DEFERRABLE INITIALLY DEFERRED;
--> statement-breakpoint

CREATE FUNCTION t10_reject_mutation() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION '% on % is not allowed: published content is insert-only (bump contentVersion or append new rows)',
    TG_OP, TG_TABLE_NAME USING ERRCODE = 'integrity_constraint_violation';
END
$$;
--> statement-breakpoint

CREATE TRIGGER question_version_insert_only BEFORE UPDATE OR DELETE ON "question_version"
  FOR EACH ROW EXECUTE FUNCTION t10_reject_mutation();
--> statement-breakpoint
CREATE TRIGGER question_version_no_truncate BEFORE TRUNCATE ON "question_version"
  FOR EACH STATEMENT EXECUTE FUNCTION t10_reject_mutation();
--> statement-breakpoint
CREATE TRIGGER question_answer_insert_only BEFORE UPDATE OR DELETE ON "question_answer"
  FOR EACH ROW EXECUTE FUNCTION t10_reject_mutation();
--> statement-breakpoint
CREATE TRIGGER question_answer_no_truncate BEFORE TRUNCATE ON "question_answer"
  FOR EACH STATEMENT EXECUTE FUNCTION t10_reject_mutation();
--> statement-breakpoint
CREATE TRIGGER question_answer_alias_insert_only BEFORE UPDATE OR DELETE ON "question_answer_alias"
  FOR EACH ROW EXECUTE FUNCTION t10_reject_mutation();
--> statement-breakpoint
CREATE TRIGGER question_answer_alias_no_truncate BEFORE TRUNCATE ON "question_answer_alias"
  FOR EACH STATEMENT EXECUTE FUNCTION t10_reject_mutation();
--> statement-breakpoint
CREATE TRIGGER daily_challenge_insert_only BEFORE UPDATE OR DELETE ON "daily_challenge"
  FOR EACH ROW EXECUTE FUNCTION t10_reject_mutation();
--> statement-breakpoint
CREATE TRIGGER daily_challenge_no_truncate BEFORE TRUNCATE ON "daily_challenge"
  FOR EACH STATEMENT EXECUTE FUNCTION t10_reject_mutation();
--> statement-breakpoint
CREATE TRIGGER daily_challenge_question_insert_only BEFORE UPDATE OR DELETE ON "daily_challenge_question"
  FOR EACH ROW EXECUTE FUNCTION t10_reject_mutation();
--> statement-breakpoint
CREATE TRIGGER daily_challenge_question_no_truncate BEFORE TRUNCATE ON "daily_challenge_question"
  FOR EACH STATEMENT EXECUTE FUNCTION t10_reject_mutation();
--> statement-breakpoint

-- question: ids are never reused or deleted; the version only moves forward.
CREATE FUNCTION t10_question_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'DELETE on question is not allowed: retire the question instead'
      USING ERRCODE = 'integrity_constraint_violation';
  END IF;
  IF NEW.id <> OLD.id THEN
    RAISE EXCEPTION 'question.id is immutable' USING ERRCODE = 'integrity_constraint_violation';
  END IF;
  IF NEW.current_version < OLD.current_version THEN
    RAISE EXCEPTION 'question.current_version cannot move backwards (% -> %)', OLD.current_version, NEW.current_version
      USING ERRCODE = 'integrity_constraint_violation';
  END IF;
  RETURN NEW;
END
$$;
--> statement-breakpoint
CREATE TRIGGER question_guard BEFORE UPDATE OR DELETE ON "question"
  FOR EACH ROW EXECUTE FUNCTION t10_question_guard();
--> statement-breakpoint
CREATE TRIGGER question_no_truncate BEFORE TRUNCATE ON "question"
  FOR EACH STATEMENT EXECUTE FUNCTION t10_reject_mutation();
--> statement-breakpoint

-- Answers and aliases may only be added in the transaction that creates their version (now() is the
-- transaction start), so a published version can never gain or lose a row.
CREATE FUNCTION t10_seal_version_children() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM question_version v
    WHERE v.question_id = NEW.question_id AND v.content_version = NEW.content_version AND v.created_at = now()
  ) THEN
    RAISE EXCEPTION 'cannot add rows to published question_version %@% (bump contentVersion)',
      NEW.question_id, NEW.content_version USING ERRCODE = 'integrity_constraint_violation';
  END IF;
  RETURN NEW;
END
$$;
--> statement-breakpoint
CREATE TRIGGER question_answer_seal BEFORE INSERT ON "question_answer"
  FOR EACH ROW EXECUTE FUNCTION t10_seal_version_children();
--> statement-breakpoint
CREATE TRIGGER question_answer_alias_seal BEFORE INSERT ON "question_answer_alias"
  FOR EACH ROW EXECUTE FUNCTION t10_seal_version_children();
--> statement-breakpoint

-- Exactly ten ranked answers (ranks 1..10; the PK makes them unique) and a canonical alias for each,
-- checked at commit so the version and its children can be inserted in any order.
CREATE FUNCTION t10_check_version_complete() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  ranked integer;
BEGIN
  SELECT count(*) INTO ranked FROM question_answer a
    WHERE a.question_id = NEW.question_id AND a.content_version = NEW.content_version AND a.rank BETWEEN 1 AND 10;
  IF ranked <> 10 THEN
    RAISE EXCEPTION 'question_version %@% must have exactly ten ranked answers (found %)',
      NEW.question_id, NEW.content_version, ranked USING ERRCODE = 'check_violation';
  END IF;
  IF EXISTS (
    SELECT 1 FROM question_answer a
    WHERE a.question_id = NEW.question_id AND a.content_version = NEW.content_version
      AND NOT EXISTS (
        SELECT 1 FROM question_answer_alias al
        WHERE al.question_id = a.question_id AND al.content_version = a.content_version
          AND al.rank = a.rank AND al.is_canonical
      )
  ) THEN
    RAISE EXCEPTION 'question_version %@%: every answer needs a canonical alias row', NEW.question_id, NEW.content_version
      USING ERRCODE = 'check_violation';
  END IF;
  RETURN NULL;
END
$$;
--> statement-breakpoint
CREATE CONSTRAINT TRIGGER question_version_complete AFTER INSERT ON "question_version"
  DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION t10_check_version_complete();
--> statement-breakpoint

-- Daily schedule: questions are added only with their challenge; a challenge has six verified questions.
CREATE FUNCTION t10_seal_daily_children() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM daily_challenge c
    WHERE c.daily_date = NEW.daily_date AND c.difficulty = NEW.difficulty AND c.published_at = now()
  ) THEN
    RAISE EXCEPTION 'cannot add questions to published daily_challenge % %', NEW.daily_date, NEW.difficulty
      USING ERRCODE = 'integrity_constraint_violation';
  END IF;
  RETURN NEW;
END
$$;
--> statement-breakpoint
CREATE TRIGGER daily_challenge_question_seal BEFORE INSERT ON "daily_challenge_question"
  FOR EACH ROW EXECUTE FUNCTION t10_seal_daily_children();
--> statement-breakpoint
CREATE FUNCTION t10_check_daily_complete() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  pinned integer;
BEGIN
  SELECT count(*) INTO pinned FROM daily_challenge_question d
    WHERE d.daily_date = NEW.daily_date AND d.difficulty = NEW.difficulty;
  IF pinned <> 6 THEN
    RAISE EXCEPTION 'daily_challenge % % must pin exactly six questions (found %)', NEW.daily_date, NEW.difficulty, pinned
      USING ERRCODE = 'check_violation';
  END IF;
  IF EXISTS (
    SELECT 1 FROM daily_challenge_question d JOIN question q ON q.id = d.question_id
    WHERE d.daily_date = NEW.daily_date AND d.difficulty = NEW.difficulty AND q.approval_status <> 'verified'
  ) THEN
    RAISE EXCEPTION 'daily_challenge % % pins a question that is not verified', NEW.daily_date, NEW.difficulty
      USING ERRCODE = 'check_violation';
  END IF;
  RETURN NULL;
END
$$;
--> statement-breakpoint
CREATE CONSTRAINT TRIGGER daily_challenge_complete AFTER INSERT ON "daily_challenge"
  DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION t10_check_daily_complete();
--> statement-breakpoint

-- Grants (ADR-0011 roles). Triggers reject mutation for every role regardless of grants.
GRANT USAGE ON SCHEMA public TO t10_app, t10_content;
--> statement-breakpoint
GRANT SELECT ON "category", "question", "question_version", "question_answer", "question_answer_alias",
  "content_release", "daily_challenge", "daily_challenge_question" TO t10_app, t10_content;
--> statement-breakpoint
GRANT INSERT ON "category", "question", "question_version", "question_answer", "question_answer_alias",
  "content_release", "daily_challenge", "daily_challenge_question" TO t10_content;
--> statement-breakpoint
GRANT UPDATE ("label", "sort_order", "active") ON "category" TO t10_content;
--> statement-breakpoint
GRANT UPDATE ("category_id", "difficulty", "content_type", "current_version", "approval_status", "last_verified_on",
  "verified_by", "verification_notes", "sources", "explanation", "checklist", "tags", "provenance", "retired_at",
  "updated_at") ON "question" TO t10_content;
