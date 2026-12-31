CREATE TABLE "meeting_seats" (
	"meeting_id" text NOT NULL,
	"user_id" text NOT NULL,
	"sessions" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"held_until" timestamp with time zone,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "meeting_seats_meeting_id_user_id_pk" PRIMARY KEY("meeting_id","user_id")
);
--> statement-breakpoint
CREATE TABLE "recording_files" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"recording_id" uuid NOT NULL,
	"meeting_id" text NOT NULL,
	"session_id" text NOT NULL,
	"filename" text NOT NULL,
	"started_at" timestamp with time zone,
	"ended_at" timestamp with time zone,
	"duration_s" integer,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"deleted_at" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE "recording_usage" (
	"id" uuid PRIMARY KEY NOT NULL,
	"owner_type" text NOT NULL,
	"owner_id" text NOT NULL,
	"meeting_id" text NOT NULL,
	"status" text DEFAULT 'reserved' NOT NULL,
	"reserved_seconds" integer DEFAULT 0 NOT NULL,
	"used_seconds" integer DEFAULT 0 NOT NULL,
	"requested_at" timestamp with time zone DEFAULT now() NOT NULL,
	"started_at" timestamp with time zone,
	"authorised_until" timestamp with time zone,
	"stopped_at" timestamp with time zone,
	"stop_reason" text,
	"checked_at" timestamp with time zone
);
--> statement-breakpoint
ALTER TABLE "recordings" ALTER COLUMN "stream_recording_id" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "meetings" ADD COLUMN "session_id" text;--> statement-breakpoint
ALTER TABLE "meetings" ADD COLUMN "session_started_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "meetings" ADD COLUMN "session_ended_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "recordings" ADD COLUMN "egress_id" text;--> statement-breakpoint
ALTER TABLE "recordings" ADD COLUMN "started_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "recordings" ADD COLUMN "ended_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "recordings" ADD COLUMN "delete_attempted_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "meeting_seats" ADD CONSTRAINT "meeting_seats_meeting_id_meetings_id_fk" FOREIGN KEY ("meeting_id") REFERENCES "public"."meetings"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "recording_files" ADD CONSTRAINT "recording_files_recording_id_recordings_id_fk" FOREIGN KEY ("recording_id") REFERENCES "public"."recordings"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "recording_files_recording_id_idx" ON "recording_files" USING btree ("recording_id");--> statement-breakpoint
CREATE UNIQUE INDEX "recording_files_stream_file_idx" ON "recording_files" USING btree ("meeting_id","session_id","filename");--> statement-breakpoint
CREATE INDEX "recording_usage_owner_idx" ON "recording_usage" USING btree ("owner_type","owner_id","requested_at");--> statement-breakpoint
CREATE INDEX "recording_usage_unsettled_idx" ON "recording_usage" USING btree ("status") WHERE "recording_usage"."status" IN ('reserved', 'active', 'stopped');--> statement-breakpoint
CREATE UNIQUE INDEX "recording_usage_one_open_idx" ON "recording_usage" USING btree ("meeting_id") WHERE "recording_usage"."status" IN ('reserved', 'active');--> statement-breakpoint
CREATE UNIQUE INDEX "recordings_egress_id_idx" ON "recordings" USING btree ("egress_id");