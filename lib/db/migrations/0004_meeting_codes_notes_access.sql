ALTER TYPE "public"."notification_type" ADD VALUE 'new_message';--> statement-breakpoint
ALTER TABLE "meetings" ADD COLUMN "code" text;--> statement-breakpoint
ALTER TABLE "meetings" ADD COLUMN "notes_visibility" text DEFAULT 'everyone' NOT NULL;--> statement-breakpoint
ALTER TABLE "meetings" ADD COLUMN "notes_access" jsonb DEFAULT '[]'::jsonb NOT NULL;--> statement-breakpoint
CREATE UNIQUE INDEX "meetings_code_idx" ON "meetings" USING btree ("code");