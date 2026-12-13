CREATE TYPE "public"."pick_order" AS ENUM('alternate', 'snake');--> statement-breakpoint
CREATE TYPE "public"."team_mode" AS ENUM('random', 'draft');--> statement-breakpoint
CREATE TABLE "lobby_teams" (
	"lobby_id" uuid NOT NULL,
	"team" integer NOT NULL,
	"name" text NOT NULL,
	"g5_team_id" integer,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "lobby_teams_lobby_id_team_pk" PRIMARY KEY("lobby_id","team"),
	CONSTRAINT "lobby_teams_team_check" CHECK ("lobby_teams"."team" in (1, 2))
);
--> statement-breakpoint
ALTER TABLE "lobbies" ADD COLUMN "team_mode" "team_mode" DEFAULT 'random' NOT NULL;--> statement-breakpoint
ALTER TABLE "lobbies" ADD COLUMN "pick_order" "pick_order" DEFAULT 'alternate' NOT NULL;--> statement-breakpoint
ALTER TABLE "lobbies" ADD COLUMN "first_pick" integer;--> statement-breakpoint
ALTER TABLE "lobby_members" ADD COLUMN "team" integer;--> statement-breakpoint
ALTER TABLE "lobby_members" ADD COLUMN "is_captain" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "lobby_members" ADD COLUMN "pick_index" integer;--> statement-breakpoint
ALTER TABLE "lobby_teams" ADD CONSTRAINT "lobby_teams_lobby_id_lobbies_id_fk" FOREIGN KEY ("lobby_id") REFERENCES "public"."lobbies"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "lobbies" ADD CONSTRAINT "lobbies_first_pick_check" CHECK ("lobbies"."first_pick" in (1, 2));--> statement-breakpoint
ALTER TABLE "lobby_members" ADD CONSTRAINT "lobby_members_team_check" CHECK ("lobby_members"."team" in (1, 2));