-- Question explainer (shown before answering). Editorial, like "explanation": not part of the content hash.
ALTER TABLE "question" ADD COLUMN "explainer" text;
--> statement-breakpoint
-- Hand-written: drizzle-kit does not model grants. The importer updates editorial columns (ADR-0011).
GRANT UPDATE ("explainer") ON "question" TO t10_content;
