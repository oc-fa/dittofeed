ALTER TABLE "EmailProvider" ADD COLUMN IF NOT EXISTS "name" text;--> statement-breakpoint
DROP INDEX IF EXISTS "EmailProvider_workspaceId_type_key";--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "EmailProvider_workspaceId_type_idx" ON "EmailProvider" USING btree ("workspaceId" uuid_ops, "type" text_ops);--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "EmailProvider_workspaceId_name_key" ON "EmailProvider" USING btree ("workspaceId" uuid_ops, "name" text_ops);--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "EmailWarmupConfig" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"workspaceId" uuid NOT NULL,
	"emailProviderId" uuid NOT NULL,
	"enabled" boolean DEFAULT false NOT NULL,
	"defaultStartDate" text NOT NULL,
	"spreadEvenlyAcross24Hours" boolean DEFAULT true NOT NULL,
	"defaultDailyLimit" integer DEFAULT 0 NOT NULL,
	"defaultHourlyLimit" integer DEFAULT 0 NOT NULL,
	"requeueJitterSeconds" integer DEFAULT 30 NOT NULL,
	"domainRules" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"createdAt" timestamp (3) DEFAULT now() NOT NULL,
	"updatedAt" timestamp (3) DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "EmailWarmupConfig" ADD CONSTRAINT "EmailWarmupConfig_workspaceId_fkey" FOREIGN KEY ("workspaceId") REFERENCES "public"."Workspace"("id") ON DELETE cascade ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "EmailWarmupConfig" ADD CONSTRAINT "EmailWarmupConfig_emailProviderId_fkey" FOREIGN KEY ("emailProviderId") REFERENCES "public"."EmailProvider"("id") ON DELETE cascade ON UPDATE cascade;--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "EmailWarmupConfig_emailProviderId_key" ON "EmailWarmupConfig" USING btree ("emailProviderId" uuid_ops);--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "EmailWarmupConfig_workspaceId_idx" ON "EmailWarmupConfig" USING btree ("workspaceId" uuid_ops);--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "EmailWarmupCounter" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"workspaceId" uuid NOT NULL,
	"emailProviderId" uuid NOT NULL,
	"bucketKey" text NOT NULL,
	"utcDate" text NOT NULL,
	"utcHour" integer NOT NULL,
	"sentCount" integer DEFAULT 0 NOT NULL,
	"deferredCount" integer DEFAULT 0 NOT NULL,
	"updatedAt" timestamp (3) DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "EmailWarmupCounter" ADD CONSTRAINT "EmailWarmupCounter_workspaceId_fkey" FOREIGN KEY ("workspaceId") REFERENCES "public"."Workspace"("id") ON DELETE cascade ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "EmailWarmupCounter" ADD CONSTRAINT "EmailWarmupCounter_emailProviderId_fkey" FOREIGN KEY ("emailProviderId") REFERENCES "public"."EmailProvider"("id") ON DELETE cascade ON UPDATE cascade;--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "EmailWarmupCounter_emailProviderId_bucketKey_utcDate_utcHour_key" ON "EmailWarmupCounter" USING btree ("emailProviderId" uuid_ops, "bucketKey" text_ops, "utcDate" text_ops, "utcHour");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "EmailWarmupCounter_workspaceId_emailProviderId_utcDate_idx" ON "EmailWarmupCounter" USING btree ("workspaceId" uuid_ops, "emailProviderId" uuid_ops, "utcDate" text_ops);
