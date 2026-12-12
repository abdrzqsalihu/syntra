ALTER TABLE "meetings" ADD COLUMN "created_at" timestamp with time zone DEFAULT now() NOT NULL;--> statement-breakpoint
-- Backfill existing rows with the best available estimate of when they were
-- actually created, rather than leaving every historical meeting stamped
-- with this migration's run time: a scheduled meeting's scheduled_at (it
-- was created at or before that), else ended_at (it was created at or
-- before it ended), else the default (now()) already applied above, for an
-- instant meeting with neither.
UPDATE "meetings" SET "created_at" = COALESCE("scheduled_at", "ended_at", "created_at");
