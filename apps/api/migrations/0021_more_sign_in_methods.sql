CREATE TABLE "email_code" (
	"id" uuid PRIMARY KEY NOT NULL,
	"token_hash" "bytea" NOT NULL,
	"code_hash" "bytea" NOT NULL,
	"email" text NOT NULL,
	"attempts" smallint DEFAULT 0 NOT NULL,
	"created_at" timestamp with time zone NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"used_at" timestamp with time zone,
	CONSTRAINT "email_code_hashes_check" CHECK (octet_length("email_code"."token_hash") = 32 and octet_length("email_code"."code_hash") = 32),
	CONSTRAINT "email_code_attempts_check" CHECK ("email_code"."attempts" between 0 and 5),
	CONSTRAINT "email_code_email_length_check" CHECK (length("email_code"."email") between 3 and 254)
);
--> statement-breakpoint
ALTER TABLE "account" DROP CONSTRAINT "account_provider_check";--> statement-breakpoint
CREATE UNIQUE INDEX "email_code_token_hash_key" ON "email_code" USING btree ("token_hash");--> statement-breakpoint
CREATE INDEX "email_code_email_created_at_idx" ON "email_code" USING btree ("email","created_at");--> statement-breakpoint
CREATE INDEX "email_code_created_at_idx" ON "email_code" USING btree ("created_at");--> statement-breakpoint
ALTER TABLE "account" ADD CONSTRAINT "account_provider_check" CHECK ("account"."provider" in ('google','apple','email'));