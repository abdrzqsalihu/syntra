ALTER TYPE "public"."webhook_source" ADD VALUE 'bachs';--> statement-breakpoint
CREATE TABLE "scheduled_jobs" (
	"job" text PRIMARY KEY NOT NULL,
	"locked_until" timestamp with time zone,
	"last_started_at" timestamp with time zone,
	"last_finished_at" timestamp with time zone,
	"last_ok" integer,
	"last_result" jsonb,
	"last_error" text,
	"runs" integer DEFAULT 0 NOT NULL
);
