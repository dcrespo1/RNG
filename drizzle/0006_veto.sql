CREATE TYPE "public"."veto_method" AS ENUM('admin', 'captain', 'vote', 'random');--> statement-breakpoint
CREATE TABLE "veto_votes" (
	"lobby_id" uuid NOT NULL,
	"step_idx" integer NOT NULL,
	"steam_id" text NOT NULL,
	"map_id" integer,
	"side" "side",
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "veto_votes_lobby_id_step_idx_steam_id_pk" PRIMARY KEY("lobby_id","step_idx","steam_id"),
	CONSTRAINT "veto_votes_one_choice" CHECK (("veto_votes"."map_id" is null) <> ("veto_votes"."side" is null))
);
--> statement-breakpoint
ALTER TABLE "lobbies" ADD COLUMN "veto_team_a" integer;--> statement-breakpoint
ALTER TABLE "lobbies" ADD COLUMN "veto_pool" integer[];--> statement-breakpoint
ALTER TABLE "lobbies" ADD COLUMN "veto_deadline" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "veto_steps" ADD COLUMN "method" "veto_method";--> statement-breakpoint
ALTER TABLE "veto_votes" ADD CONSTRAINT "veto_votes_lobby_id_lobbies_id_fk" FOREIGN KEY ("lobby_id") REFERENCES "public"."lobbies"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "veto_votes" ADD CONSTRAINT "veto_votes_steam_id_users_steam_id_fk" FOREIGN KEY ("steam_id") REFERENCES "public"."users"("steam_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "veto_votes" ADD CONSTRAINT "veto_votes_map_id_maps_id_fk" FOREIGN KEY ("map_id") REFERENCES "public"."maps"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "lobbies_veto_deadline_idx" ON "lobbies" USING btree ("veto_deadline") WHERE "lobbies"."veto_deadline" is not null;--> statement-breakpoint
ALTER TABLE "lobbies" ADD CONSTRAINT "lobbies_veto_team_a_check" CHECK ("lobbies"."veto_team_a" in (1, 2));