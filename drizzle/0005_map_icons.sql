ALTER TABLE "maps" ADD COLUMN "image_source" text;--> statement-breakpoint
ALTER TABLE "maps" ADD COLUMN "icon" "bytea";--> statement-breakpoint
ALTER TABLE "maps" ADD COLUMN "icon_version" integer DEFAULT 0 NOT NULL;