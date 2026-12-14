CREATE TABLE "g5api_calls" (
	"id" serial PRIMARY KEY NOT NULL,
	"lobby_id" uuid,
	"method" text NOT NULL,
	"path" text NOT NULL,
	"status" integer,
	"ms" integer NOT NULL,
	"error" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "game_servers" (
	"g5_server_id" integer PRIMARY KEY NOT NULL,
	"display_name" text NOT NULL,
	"enabled" boolean DEFAULT false NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "lobbies" ADD COLUMN "server_id" integer;--> statement-breakpoint
ALTER TABLE "lobbies" ADD COLUMN "server_name" text;--> statement-breakpoint
ALTER TABLE "lobbies" ADD COLUMN "server_address" text;--> statement-breakpoint
ALTER TABLE "lobbies" ADD COLUMN "g5_match_id" integer;--> statement-breakpoint
ALTER TABLE "lobbies" ADD COLUMN "launch_started_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "lobbies" ADD COLUMN "launch_error" text;--> statement-breakpoint
ALTER TABLE "g5api_calls" ADD CONSTRAINT "g5api_calls_lobby_id_lobbies_id_fk" FOREIGN KEY ("lobby_id") REFERENCES "public"."lobbies"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "g5api_calls_lobby_idx" ON "g5api_calls" USING btree ("lobby_id");