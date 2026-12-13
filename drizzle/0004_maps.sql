CREATE TYPE "public"."map_mode" AS ENUM('fixed', 'veto');--> statement-breakpoint
CREATE TYPE "public"."series" AS ENUM('bo1', 'bo3');--> statement-breakpoint
CREATE TYPE "public"."side" AS ENUM('ct', 't', 'knife');--> statement-breakpoint
CREATE TYPE "public"."veto_action" AS ENUM('ban', 'pick', 'side', 'decider');--> statement-breakpoint
CREATE TABLE "maps" (
	"id" serial PRIMARY KEY NOT NULL,
	"name" text NOT NULL,
	"display_name" text NOT NULL,
	"active" boolean DEFAULT false NOT NULL,
	"wingman" boolean DEFAULT false NOT NULL,
	"sort_order" integer DEFAULT 0 NOT NULL,
	"image" "bytea",
	"image_type" text,
	"image_version" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "maps_name_unique" UNIQUE("name")
);
--> statement-breakpoint
CREATE TABLE "veto_steps" (
	"lobby_id" uuid NOT NULL,
	"idx" integer NOT NULL,
	"team" integer,
	"action" "veto_action" NOT NULL,
	"map_id" integer NOT NULL,
	"side" "side",
	"actor_steam_id" text,
	"at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "veto_steps_lobby_id_idx_pk" PRIMARY KEY("lobby_id","idx"),
	CONSTRAINT "veto_steps_team_check" CHECK ("veto_steps"."team" in (1, 2))
);
--> statement-breakpoint
ALTER TABLE "lobbies" ADD COLUMN "series" "series" DEFAULT 'bo1' NOT NULL;--> statement-breakpoint
ALTER TABLE "lobbies" ADD COLUMN "map_mode" "map_mode" DEFAULT 'fixed' NOT NULL;--> statement-breakpoint
ALTER TABLE "lobbies" ADD COLUMN "wingman" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "veto_steps" ADD CONSTRAINT "veto_steps_lobby_id_lobbies_id_fk" FOREIGN KEY ("lobby_id") REFERENCES "public"."lobbies"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "veto_steps" ADD CONSTRAINT "veto_steps_map_id_maps_id_fk" FOREIGN KEY ("map_id") REFERENCES "public"."maps"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "veto_steps" ADD CONSTRAINT "veto_steps_actor_steam_id_users_steam_id_fk" FOREIGN KEY ("actor_steam_id") REFERENCES "public"."users"("steam_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "maps_sort_idx" ON "maps" USING btree ("sort_order");