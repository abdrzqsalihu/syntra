CREATE TABLE "checkout_attempts" (
	"id" uuid PRIMARY KEY NOT NULL,
	"owner_type" text NOT NULL,
	"owner_id" text NOT NULL,
	"requested_by" text NOT NULL,
	"kind" text NOT NULL,
	"plan" text NOT NULL,
	"interval" text NOT NULL,
	"seats" integer NOT NULL,
	"currency" text NOT NULL,
	"amount" integer,
	"status" text DEFAULT 'starting' NOT NULL,
	"checkout_id" text,
	"checkout_url" text,
	"last_error" text,
	"expires_at" timestamp with time zone,
	"completed_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX "checkout_attempts_checkout_id_idx" ON "checkout_attempts" USING btree ("checkout_id");--> statement-breakpoint
CREATE INDEX "checkout_attempts_owner_idx" ON "checkout_attempts" USING btree ("owner_type","owner_id","created_at");