CREATE TABLE "rate_limits" (
	"key" text PRIMARY KEY NOT NULL,
	"count" integer DEFAULT 0 NOT NULL,
	"reset_at" timestamp with time zone NOT NULL
);
--> statement-breakpoint
ALTER TABLE "processed_webhook_events" ADD COLUMN "payload" jsonb;--> statement-breakpoint
ALTER TABLE "processed_webhook_events" ADD COLUMN "attempts" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "processed_webhook_events" ADD COLUMN "last_error" text;--> statement-breakpoint
ALTER TABLE "processed_webhook_events" ADD COLUMN "claimed_at" timestamp with time zone DEFAULT now() NOT NULL;--> statement-breakpoint
CREATE INDEX "rate_limits_reset_at_idx" ON "rate_limits" USING btree ("reset_at");--> statement-breakpoint
-- Hand-written data fixes (not generated). Rows written by the old webhook
-- handler never set processed_at; they were handled (or are unrecoverable,
-- having no payload), so mark them processed rather than queue them for retry.
UPDATE "processed_webhook_events" SET "processed_at" = "received_at" WHERE "processed_at" IS NULL;--> statement-breakpoint
-- Collapse duplicate attendance rows (one per rejoin under the old handler)
-- into the earliest row per person per meeting, before the unique indexes.
-- That row keeps the first join; left_at becomes null if any copy was still
-- open, otherwise the latest leave.
UPDATE "meeting_participants" AS mp
SET "left_at" = CASE WHEN agg.still_in THEN NULL ELSE agg.last_left END
FROM (
  SELECT "meeting_id", COALESCE("user_id", "guest_id"::text) AS who, bool_or("left_at" IS NULL) AS still_in, max("left_at") AS last_left
  FROM "meeting_participants" GROUP BY 1, 2
) AS agg
WHERE agg."meeting_id" = mp."meeting_id" AND agg.who = COALESCE(mp."user_id", mp."guest_id"::text);--> statement-breakpoint
DELETE FROM "meeting_participants" AS mp
USING (
  SELECT "id", row_number() OVER (PARTITION BY "meeting_id", COALESCE("user_id", "guest_id"::text) ORDER BY "joined_at", "id") AS rn
  FROM "meeting_participants"
) AS r
WHERE mp."id" = r."id" AND r.rn > 1;--> statement-breakpoint
-- Chat messages snapshotted the raw Clerk id as the author name when the
-- account had no username; replace those with the mirrored display name.
UPDATE "messages" AS m SET "author_name" = u."name" FROM "users" AS u WHERE m."author_id" = u."id" AND m."author_name" = m."author_id";--> statement-breakpoint
CREATE UNIQUE INDEX "meeting_participants_meeting_user_idx" ON "meeting_participants" USING btree ("meeting_id","user_id") WHERE "meeting_participants"."user_id" IS NOT NULL;--> statement-breakpoint
CREATE UNIQUE INDEX "meeting_participants_meeting_guest_idx" ON "meeting_participants" USING btree ("meeting_id","guest_id") WHERE "meeting_participants"."guest_id" IS NOT NULL;--> statement-breakpoint
CREATE INDEX "processed_webhook_events_pending_idx" ON "processed_webhook_events" USING btree ("processed_at","claimed_at");