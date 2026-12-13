CREATE TYPE "public"."lobby_role" AS ENUM('player', 'spectator');--> statement-breakpoint
CREATE TYPE "public"."lobby_state" AS ENUM('open', 'teams', 'maps', 'ready', 'launched', 'cancelled');--> statement-breakpoint
CREATE TABLE "lobbies" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"code" text NOT NULL,
	"admin_steam_id" text NOT NULL,
	"state" "lobby_state" DEFAULT 'open' NOT NULL,
	"team_size" integer DEFAULT 5 NOT NULL,
	"spectator_slots" integer DEFAULT 2 NOT NULL,
	"version" integer DEFAULT 1 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "lobbies_team_size_check" CHECK ("lobbies"."team_size" between 2 and 5),
	CONSTRAINT "lobbies_spectator_slots_check" CHECK ("lobbies"."spectator_slots" between 0 and 10)
);
--> statement-breakpoint
CREATE TABLE "lobby_members" (
	"lobby_id" uuid NOT NULL,
	"steam_id" text NOT NULL,
	"role" "lobby_role" DEFAULT 'player' NOT NULL,
	"joined_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "lobby_members_lobby_id_steam_id_pk" PRIMARY KEY("lobby_id","steam_id")
);
--> statement-breakpoint
ALTER TABLE "lobbies" ADD CONSTRAINT "lobbies_admin_steam_id_users_steam_id_fk" FOREIGN KEY ("admin_steam_id") REFERENCES "public"."users"("steam_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "lobby_members" ADD CONSTRAINT "lobby_members_lobby_id_lobbies_id_fk" FOREIGN KEY ("lobby_id") REFERENCES "public"."lobbies"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "lobby_members" ADD CONSTRAINT "lobby_members_steam_id_users_steam_id_fk" FOREIGN KEY ("steam_id") REFERENCES "public"."users"("steam_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "lobbies_code_active_idx" ON "lobbies" USING btree ("code") WHERE "lobbies"."state" not in ('launched', 'cancelled');--> statement-breakpoint
CREATE INDEX "lobbies_code_idx" ON "lobbies" USING btree ("code");--> statement-breakpoint
CREATE INDEX "lobby_members_steam_id_idx" ON "lobby_members" USING btree ("steam_id");