-- The column is unqualified by hand: round_action is partitioned, and Postgres re-checks the text on each partition.
ALTER TABLE "round_action" DROP CONSTRAINT "round_action_outcome_check";--> statement-breakpoint
ALTER TABLE "round_action" ADD CONSTRAINT "round_action_outcome_check" CHECK ("outcome" in ('applied','grace','rejected_late','noop','stale','suggested'));