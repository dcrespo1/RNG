CS2 Lobby & Match Setup App — Project Spec
Dec 13, 2026 · @Dylan
Overview
A small web app where an allow-listed group of friends signs in with Steam, opens a lobby, shares its code, sets up teams and maps, and hands the finished match to G5API so the CS2 server is configured automatically.
RNG replaces G5V entirely. G5V (G5API's own web front end) is not used, not deployed, and not linked to, at any point: not for sign-in, not to create accounts or API keys, not to register servers, and not to view matches. Anything RNG needs from G5API is done by RNG itself, server-to-server. Never write a setup step, link, env var or feature that depends on G5V.
Goals
• Sign-in only through Steam, run by G5API; access limited to G5API's allowlist of SteamID64s (ALLOWEDSTEAMIDS). RNG has no sign-in, session or allow-list of its own.
• Any allow-listed user can create a lobby with a short shareable code; others join by entering it.
• The lobby admin (creator) controls match setup: team assignment, series length and map selection.
• Team assignment: random shuffle, or captains' draft (admin picks 2 captains, captains alternate picks).
• Series: BO1 or BO3. Maps: fixed by the admin, or a captain-run pick/ban veto modelled on current pro CS2.
• The finished configuration is created as a match in G5API, the source of truth for servers and match state.
Non-goals (v1)
• Public sign-up, matchmaking, ELO/ranking, or stats dashboards (G5API records stats; showing them in RNG is a later feature, never via G5V).
• Running or provisioning game servers. The app only selects a server G5API already knows about.
• BO5, wingman, or custom team sizes beyond 5v5 (keep the model open to them, don't build UI for them).
Roles and core flows
There are four roles, and every one is derived from a SteamID64. Nobody has a password.
Role
Who
Can
Site admin
G5API super admins (its SUPERADMINS env)
Manage the map pool and the G5API servers that lobbies may use
Member
Any allow-listed SteamID64
Sign in, create a lobby, join a lobby by code
Lobby admin
The member who created the lobby
Configure the lobby, kick players, choose captains, start the veto, send the match to G5API
Captain
Two lobby members picked by the lobby admin
Draft players in turn, and act for their team in the map veto
Authentication

1.  The user clicks "Sign in through Steam". RNG remembers where they were and redirects to G5API's /auth/steam, which runs Steam's OpenID 2.0 sign-in and verifies the assertion with Steam.
2.  G5API checks the SteamID64 against its allowlist (ALLOWEDSTEAMIDS, ADMINS, SUPERADMINS), sets its own G5API session cookie, and returns the browser to RNG's /g5api/connected (its CLIENTHOME).
3.  A refused account comes back with ?loginError=not_allowed and no session: RNG answers 403 "You're not on the list". Any other failure (login_failed) shows a "sign-in didn't complete" page.
4.  On every request with a G5API cookie, RNG asks G5API's GET /isloggedin who it is, and keeps the member's users row (persona name, avatar) in step. The session lasts 24 h.
5.  Someone removed from the allowlist is signed out of RNG on their next request, because /isloggedin answers false. Changing the list means editing the env and recreating the G5API container.
    Lobbies
    • Creating a lobby generates a 6-character join code from an unambiguous alphabet (no 0/O/1/I), unique among open lobbies. The URL /lobby/<code> also works as a share link.
    • Joining requires a signed-in member and an open lobby with a free slot. The default capacity is 10 (5v5).
    • Everyone in the lobby sees live updates: joins and leaves, team changes, draft picks, and veto steps.
    • Only the lobby admin can change settings. Settings lock once the draft or veto starts; the lobby admin can reset back to setup.
    • The lobby moves through these states: open → teams (draft running, or random teams done) → maps (veto running, or fixed maps set) → ready (configuration complete, can be reviewed) → launched (match created in G5API). cancelled can be reached from any state before launched.
    Team assignment
    • Random: shuffle the members server-side and split them into two teams of equal size. The lobby admin can re-roll until they lock it in.
    • Captains' draft: the lobby admin picks 2 captains. A random coin flip decides who picks first. Picks alternate 1-2-1-2 by default (snake 1-2-2-1 as an option) until both teams are full. Each captain sees only valid choices, and the server rejects out-of-turn picks.
    • Team names default to team_<captain persona> (or Team A / Team B for random). The lobby admin can rename them.
    Series and maps
    The lobby admin chooses BO1 or BO3, then picks a map selection mode:
    • Fixed: the lobby admin picks 1 or 3 maps, in order, from the map pool.
    • Veto: the two captains (or, in random mode, a member the lobby admin names for each team) alternate through the sequence below. A coin flip decides who is Team A, the role pro events give the higher seed. The map pool is the site admin's active list, 7 maps by default.
    BO3 veto (7-map pool), the standard pro order:
6.  Team A bans
7.  Team B bans
8.  Team A picks map 1; Team B chooses the starting side on it
9.  Team B picks map 2; Team A chooses the starting side on it
10. Team A bans
11. Team B bans
12. The remaining map is the decider; the starting side is set by knife round
    BO1 veto (7-map pool), the current Major order: Team A bans 2, Team B bans 3, Team A bans 1, and the last map is played. The starting side is set by knife round.
    The veto engine is driven by data: a sequence of {team, action: ban|pick|side} steps per format, so BO5 or other orders can be added later without changing code. Each step has an optional timer (default off). When a timer expires, the server makes a random valid choice.
    Launch
    In ready, the lobby admin sees a summary: teams with players, maps with sides, and the server, picked from the servers G5API reports as available. They press Launch. The app creates both teams and the match in G5API, stores the returned match ID, and shows the connect info and the G5API match ID.
    Tech stack and architecture
    The whole thing is one full-stack SvelteKit app with Postgres. That fills in the "?" with a server layer that doesn't need a separate backend service.
    Layer
    Choice
    Why
    UI
    Svelte 5 + SvelteKit, Tailwind CSS (current stable)
    Your choice; SvelteKit adds routing and server code in the same repo
    Server
    SvelteKit server routes and form actions, adapter-node
    One deployable; secrets stay server-side
    Database
    PostgreSQL 16+, Drizzle ORM + drizzle-kit migrations
    Typed schema, SQL-first, committed migrations
    Realtime
    Server-Sent Events, fanned out with Postgres LISTEN/NOTIFY
    One-way updates are all lobbies need; no extra broker
    Steam auth
    G5API's session, checked with GET /isloggedin
    One sign-in and one allowlist, owned by G5API
    G5API client
    openapi-typescript + openapi-fetch from the repo's openapi.yaml
    Types always match the spec
    Validation / tests
    zod, Vitest, Playwright

Packaging
Docker + docker compose, Taskfile
Same as your other homelab projects
Players only ever talk to the app. The app owns lobby state in Postgres and calls G5API from the server; G5API then configures the CS2 server.
G5API integration
The app talks to G5API server-to-server, as the RNG member who triggered the call, by forwarding that member's own G5API session cookie (see "G5API auth" below), through a typed client generated from the provided openapi.yaml. The browser never calls G5API's data endpoints directly; its only contact with G5API is the Steam sign-in redirect.
G5API is the backend that replaced get5-web for creating CS2 teams and matches and tracking their stats. It ships with no front end. Its usual one is G5V; RNG is our own front end and replaces G5V entirely (G5V is not used at all). Its README lists three ways to authenticate: Steam (via passport-steam), local logins, and API keys. Steam auth is on by default, and you must be authenticated before any call that changes data. A Swagger UI is served at /api-docs.
Rules for Claude
• The spec is already committed. Keep it at g5api/openapi.yaml, or update this path to wherever it lives. Generate types with openapi-typescript and call the API with openapi-fetch. Never hand-write request or response shapes. Regenerate the types whenever the spec changes.
• All G5API calls go through one module, src/lib/server/g5api/. Nothing else imports the client.
• RNG holds no G5API credentials: no API key, no service account, nothing in env or Postgres. The only G5API env vars are G5API_URL and G5API_PUBLIC_URL. Auth is the caller's G5API session cookie (securitySchemes.sessionCookie, cookie name G5API), forwarded per request and never stored or logged.
• Every G5API call made during launch is logged to g5api_calls (endpoint, status, duration, error body).
Launch sequence (endpoint and field names must be confirmed against openapi.yaml)

1.  List servers, filter to the available ones the site admin has enabled, and offer them on the launch screen.
2.  Create or update the two teams, mapping each player's SteamID64 to their display name, and mark the captain.
3.  Create the match with the server, both team IDs, the number of maps (1 or 3), and the in-game veto turned off. Pass the map list in the order the web veto produced, along with the side choices (or knife).
4.  Store the returned G5API match ID on the lobby, set the lobby state to launched, and show the connect string and match link.
5.  If any step fails, keep the lobby in ready and show the error. Retries must be safe: reuse teams already created instead of duplicating them.
    Mock first. Milestones 1–6 run against a mock G5API: a small server generated from openapi.yaml (Prism, or MSW handlers), started by docker compose --profile mock. Only milestone 7 points the app at a real G5API.
    Data model
    The data model has seven Postgres tables (plus game_servers and the veto votes). SteamID64s are stored as text, never as a JS number, because they exceed 2^53. Every table has created_at and updated_at.
    Table
    Key columns
    Notes
    users
    steam_id PK, persona_name, avatar_url
    Profile cache, kept in step with G5API on each request.
    maps
    id, name (de_mirage), display_name, active, sort_order
    The map pool, editable by site admins. Seeded with the current Active Duty maps.
    lobbies
    id, code unique-while-open, admin_steam_id, state, team_mode (random/draft), pick_order (alternate/snake), series (bo1/bo3), map_mode (fixed/veto), capacity, server_id, g5_match_id, version
    version increments on every change. It powers optimistic concurrency and client resync.
    lobby_members
    lobby_id, steam_id, team (null/1/2), is_captain, pick_index, joined_at
    PK is (lobby_id, steam_id).
    lobby_teams
    lobby_id, team (1/2), name, g5_team_id

veto_steps
lobby_id, idx, team, action (ban/pick/side/decider), map_id, side (ct/t/knife), actor_steam_id, at
An append-only log. The current state is replayed from it.
g5api_calls
id, lobby_id, method, path, status, ms, error
An audit log of launch calls.
State changes to a lobby (join, pick, veto step, settings) run in a single transaction that checks version, then publishes an event after commit.
Repo layout and conventions
There is one SvelteKit repo with typed server code, tests for every rule that matters, and one docker compose up to run everything locally.
.
├── CLAUDE.md # this spec, trimmed to rules + current milestone
├── Taskfile.yml # dev, test, lint, db:migrate, db:seed, g5:gen
├── docker-compose.yml # app, postgres, g5api-mock (profile: mock)
├── g5api/openapi.yaml # provided spec, source of truth
├── drizzle/ # generated SQL migrations (committed)
└── src/
├── lib/
│ ├── server/
│ │ ├── auth/ # G5API session check, guards, profile sync
│ │ ├── db/ # drizzle schema + client
│ │ ├── lobby/ # lobby service, state machine, codes
│ │ ├── draft/ # captain draft engine (pure)
│ │ ├── veto/ # veto sequences + engine (pure)
│ │ ├── events/ # pg LISTEN/NOTIFY → SSE fan-out
│ │ └── g5api/ # generated types + client wrapper
│ └── components/
└── routes/
├── g5api/ # /connect (start sign-in) + /connected (G5API returns here)
├── lobby/[code]/ # page, +server actions, /events SSE
└── admin/ # maps, servers
Conventions
• TypeScript strict mode. Validate every form action and endpoint input with zod.
• draft/ and veto/ are pure functions with no DB access: (state, action) → newState | error. They are fully unit-tested, including every out-of-turn, duplicate, and banned-map case.
• Authorization is checked on the server, in one place per action: member, lobby admin, captain-whose-turn-it-is. The UI hides controls, but the server enforces them.
• Tests: Vitest for units and services (services run against a real Postgres through testcontainers or the compose DB), and Playwright for end-to-end. E2E signs in through the mock G5API (scripts/g5api-mock.ts) as any SteamID64.
• Lint and format with ESLint and Prettier. CI runs lint, typecheck, unit, and e2e on every PR.
• Each milestone ends with: tests green, docker compose up works from a clean checkout, and the README updated.
Milestones
The build runs as 8 milestones, done in order. Each one ships something you can click through, and it is finished only when every acceptance check passes. Claude should stop after each milestone for review.
M0 — Skeleton
Set up SvelteKit (TypeScript), Tailwind, and Drizzle against Postgres. Add docker compose, a Taskfile, CI, and a health route.
[x] docker compose up from a clean clone serves / and /healthz returns 200 with the DB status
[x] task db:migrate creates an empty schema; task test and task lint pass in CI (confirmed on GitHub 2026-12-14)
M1 — Steam sign-in and allow-list
(Superseded 2026-12-24: G5API runs sign-in, see "Authentication".) Build the Steam OpenID login and callback, verification, the allowed_users check, sessions, and logout. Add an admin page that adds and removes SteamID64s.
[x] An allow-listed account signs in and sees its persona name and avatar; a non-listed account gets 403 and no cookie (stub E2E + real Steam sign-in verified 2026-12-13)
[x] A forged callback (tampered claimed_id) is rejected, with a unit test covering it
[x] Removing a user from the allow-list ends their session on the next request
[x] E2E sign-in works through the test-only Steam stub
M2 — Lobbies: create, join, leave
Build the lobby service, join codes, the lobby page with its member list, and live updates over SSE.
[x] A member creates a lobby and gets a 6-character code and a share link
[x] A second browser joins by code and both see each other within 1 second, without reloading
[x] A full lobby, a cancelled lobby, or a bad code shows a clear error; a lobby admin can kick and cancel
[x] Two simultaneous joins for the last slot: exactly one succeeds (tested)
M3 — Team assignment
Build random teams with re-roll, captain selection, and a draft engine with alternate and snake orders.
[x] Random mode produces equal teams; re-roll changes them; lock moves the lobby to teams
[x] Draft: only the captain whose turn it is can pick, from unpicked players only; the order matches the chosen mode
[x] The draft engine has unit tests for every rejection path
[x] The lobby admin can reset to setup and rename teams
M4 — Series and fixed maps
Build the map pool admin page (seeded), the BO1/BO3 setting, and fixed map selection in order.
[x] A site admin can activate, deactivate, and reorder maps; only active maps are offered
[x] Fixed mode requires exactly 1 or 3 distinct maps, and the lobby moves to ready
M5 — Map veto
Build a veto engine driven by sequence data (BO1 and BO3 from section 2), the coin flip, side choices, and the live veto board UI.
[x] A BO3 veto produces 3 maps in order with sides, matching the documented sequence step by step
[x] A BO1 veto leaves exactly 1 map, and knife is recorded for the side
[x] Out-of-turn, banned-map, and repeated actions are rejected server-side (unit and E2E)
[x] Both captains and spectators see each step live; a page refresh restores the exact state from veto_steps
M6 — Review and launch (against the mock)
Build the generated G5API client, server selection, the launch sequence, and error handling, all against the mock G5API.
[x] task g5:gen regenerates types from openapi.yaml; the build fails if the types and the calls disagree
[x] Launch creates two teams and one match in the mock; the payload snapshot matches the lobby configuration
[x] A mock failure at any step leaves the lobby in ready, shows an error, and a retry creates no duplicates
M7 — Real G5API and deployment
Point the app at a real G5API. Build the server list from it, show the match link, and harden for production.
[ ] A full run from sign-in to launch creates a match that a CS2 server with MatchZy actually loads
[ ] A production compose file sits behind a reverse proxy with TLS; secrets come only from env; the README covers setup
Later (not v1): BO5, veto step timers, lobby chat, ready-check, match history pulled back from G5API, and reusing saved teams.
Open questions
Settle these before the milestone listed next to each. Claude should ask about them rather than guess.
[x] Backend language (before M0). Decided 2026-12-13: full-stack SvelteKit. This spec assumes full-stack SvelteKit. The alternative is a Go API (chi + sqlc + pgx) with a SvelteKit static front end. Go is more code, but gives a single binary and keeps the veto/draft engines in Go.
[x] G5API auth mode (before M6). Decided 2026-12-13, superseded 2026-12-14 by "G5API auth without G5V" below: one dedicated G5API service account. Its key is sent as the user-api header "<user_id>:<api_key>" (securitySchemes.userApiKey; key generated with PUT /users new_api: true). Env: G5API_URL, G5API_USER_ID, G5API_API_KEY.
[x] Teams in G5API (before M6). Decided 2026-12-13: fresh teams for every match (two POST /teams per launch; ids kept on lobby_teams.g5_team_id so a retry reuses them).
[x] Game server plugin (before M7). Decided 2026-12-15: MatchZy (Get5 is CS:GO-only). See "MatchZy" below.
[x] Lobby size (before M2). Decided 2026-12-13: team size 2–5 per side (G5API players_per_team), set by the lobby admin, default 5. Spectator slots 0–10 beyond the player slots, default 2, sent as spectator_auths at launch. For 2v2 the lobby admin chooses Wingman on/off (G5API wingman flag; Wingman needs its own map pool, built in M4). This replaces lobbies.capacity with team_size + spectator_slots, and lobby_members gets role (player/spectator).
[x] Random-mode veto (before M5). Decided 2026-12-13: an interactive team vote. Every player on the acting team may vote during the step's 10 seconds (votes can be changed); when time is up the most-voted choice wins, ties are broken at random among the leaders, and no votes means a random valid choice.
[x] G5API auth without G5V (before M7). Decided 2026-12-14: no API keys. RNG forwards the acting member's own G5API session cookie. Any allow-listed member can create a lobby and launch; the launching member's G5API account owns the teams and match. Game servers are public in G5API, so any member may launch on them. Details under "G5API auth" below.
[x] Hosting (before M7). Decided 2026-12-31: the homelab during development, a VPS later; whoever runs the homelab holds the Steam Web API key. See "Hosting" below.

Implementation notes (SvelteKit 3, learned in M0)
• Env vars are declared in src/env.ts with defineEnvVars + zod and imported from $app/env/private. They are validated at build time too, so the Dockerfile passes a placeholder DATABASE_URL to npm run build (values are read at runtime, not inlined).
• The lib alias is the package.json subpath import #lib/*, which does no extension or index resolution: import '#lib/server/db/index.js', not '#lib/server/db'.
• Container start runs scripts/migrate.js (drizzle-orm migrator) before node build; drizzle-kit is dev-only.
Lobby rules chosen in M2 (spec was silent; change here if Dylan disagrees)
• A user is in at most one active lobby (open/teams/maps/ready). Create/join lock the user row, then the lobby row (always that order).
• Joining with no preference takes a player slot, else a spectator slot. Members can switch role while a slot is free. Joining is only possible in state open.
• If the lobby admin leaves, admin passes to the longest-present member; the last member leaving cancels the lobby.
• Kicked players may rejoin (no ban list). Site admins have no extra powers inside lobbies.
• A share link opened while signed out goes to /?next=/lobby/CODE and returns there after Steam sign-in (next is same-site only).
Team rules chosen in M3
• Shuffling or starting a draft needs every player slot filled (players = 2 × team size). The hint tells the admin to lower the team size to start with fewer.
• Random: shuffle/re-roll happen in setup (state open) and show live; a re-roll always yields a different partition; "Lock teams" moves to teams.
• Draft: captains are marked in setup (max 2, players only). At start, captains in join order become team 1 and team 2 and a coin flip sets first_pick. The last remaining player is assigned automatically. Team names default to team_<persona> (Team A / Team B for random), max 32 chars.
• A player leaving, being kicked or switching to spectator after teams formed clears the teams and returns the lobby to setup (open). Spectators coming and going change nothing.
• Reset to setup clears teams, picks and coin flip but keeps the captain choices. All state changes are checked against lobby/state.ts.

Map rules chosen in M4
• Dylan asked for map names and screenshots in map selection, sourced from github.com/MurkyYT/cs2-map-icons (assets © Valve; credited in the footer and on /admin/maps). The server downloads each map's main loading-screen shot (<map>_png.png, else the first thumb) and its emblem once, resizes them with sharp to WebP (1280×720 / 128 px) and stores them in Postgres (maps.image, maps.icon). Pages never hotlink GitHub. Only URLs under raw.githubusercontent.com/MurkyYT/cs2-map-icons/ are fetched.
• Import runs in the background at boot for maps missing images, when a site admin adds a map, and from the "Import missing" / "Re-import all" buttons. MAP_IMAGE_IMPORT=off disables it (E2E sets that; unit tests inject a fake fetch). A GitHub failure never blocks startup.
• Site admins can still upload their own screenshot (PNG/JPEG/WebP ≤8 MB, magic bytes + decode check, also stored as resized WebP). maps.image_source = 'upload' | 'cs2-map-icons'; imports never overwrite an upload, and removing an upload lets the next import refill it.
• Served at /map-images/<name>?v=<n> and /map-images/<name>/icon?v=<n> (immutable cache). Versions only grow; queries report 0 when there is no image. Maps without a screenshot get a generated gradient card. adapter-node needs BODY_SIZE_LIMIT (set to 10M in the Dockerfile).
• maps.active = 5v5 pool, maps.wingman = Wingman pool. Seeded on first boot when empty with Dylan's map list (2026-12-20, maps/seed.ts): 16 maps, the 7 enabled on his G5API active for 5v5, Wingman = cbble, inferno, nuke, overpass, vertigo, debris, eldorado, poseidon. Migration 0008 applies the same list to already-seeded databases (adds missing maps inactive, sets the Wingman flags, leaves 5v5 'active' alone). Tests pin a 4-map Wingman pool (veto steps are real 10 s).
• Match format (series, map mode, Wingman) is editable in setup and teams, locked from maps on. Wingman only for 2v2; changing the team size away from 2 turns it off.
• Teams → maps via "Continue to maps" (random locked, or draft complete). Fixed mode writes one veto_steps 'pick' per map with side 'knife'; the snapshot's maps come from pick/decider steps. ready → maps ("Change maps") keeps teams; reset clears teams and maps.

Veto rules chosen in M5 (Dylan, 2026-12-13)
• The lobby admin presses "Start veto" in the maps state. Every step lasts VETO_STEP_SECONDS = 10 in both modes. Captains (draft lobbies) act alone, and their choice counts at once; when time runs out the server makes a random valid choice. Random-team lobbies use the team vote above (voting never ends a step early).
• Sequences: 5v5 BO3 and BO1 as in the spec, and they need exactly 7 maps in the 5v5 pool. Wingman: teams alternate bans until one map is left, BO1 only (a Wingman BO3 uses fixed maps); any Wingman pool of 2+ maps.
• The coin flip (lobbies.veto_team_a) makes that team "Team A". The pool is frozen at start (lobbies.veto_pool). A side step records the side that the choosing team starts on (veto_steps.team = the chooser). veto_steps.method = admin/captain/vote/random. The last map is written as a 'decider' row with side knife.
• The deadline lives in lobbies.veto_deadline. A 250 ms interval started in hooks init (sweepVetoTimers) resolves due steps under the lobby row lock, so restarts and multiple instances are safe. Actions carry the step index the player saw, so a late or double click can't land on the next step.
• Snapshots carry msLeft (not a timestamp), so browser clock skew doesn't matter. Votes are visible to everyone in the lobby.
• Reset, a player leaving, or "Change maps" clears the veto (steps, votes, coin flip, pool, timer).

Launch rules chosen in M6
• Client: src/lib/server/g5api/client.ts (openapi-fetch over the generated schema.d.ts) is the only code that calls G5API; g5api/index.ts builds it from env. Services take a G5Api argument (tests pass one backed by a fake fetch). redirect: 'manual'; a 3xx is reported as an auth failure. Every launch call is logged to g5api_calls (never the key).
• Types: task g5:gen writes schema.d.ts (committed, ESLint-ignored); task g5:check (in CI) fails when it drifts from openapi.yaml. openapi-typescript 7 declares a TS 5 peer; package.json overrides it for that package only.
• Site admins enable servers on /admin/servers (table game_servers, not in the spec's table list). The launch screen offers servers G5API lists under /servers/available that are enabled here. Visibility vs. use (checked in G5API source 2026-12-14): a G5API admin sees every server in /servers/available, but POST /matches on a non-public server requires the server's owner or a super admin (403 "User does not own this server").
• Launch (lobby/launch.ts): claim (lobbies.launch_started_at, expires after 2 min, doubles as a fencing token) → GET /servers/available → POST /teams ×2 (or PUT on retry) → POST /matches with skip_veto 1, veto_mappool in play order, map_sides (team1_ct/team1_t/knife), players_per_team, spectator_auths, is_pug, wingman → launched. Team and match ids are stored the moment G5API returns them, so retries reuse them; a stored match id skips straight to "launched". Failures after the claim are stored in lobbies.launch_error and shown to everyone; the lobby stays ready. Reset or "Change maps" drops the claim and any match id, and the running launch then stops.
• Launched lobbies show the match id and `connect ip:port`. (The G5V link and G5V_URL were removed in M7: G5V is not used.)
• E2E runs Prism (docker, port 4011) as a Playwright webServer; Prism validates every request body and the auth (the G5API cookie) against the spec. Failure injection is covered in launch.db.spec.ts.

Test players (2026-12-15, so one person can try a whole lobby)
• TEST_PLAYERS=on (default off) shows lobby admins "Fill empty slots with test players" in setup. Test players are users rows with reserved SteamID64s 76561190000000001–…050 (lobby/test-players.ts): SteamID64-shaped, below the first real individual account, so Steam never signs anyone in as them and G5API accepts them as-is. A test player is in at most one active lobby.
• The lobby admin acts for them, enforced in the service (actingFor): picks for a test-player captain on the clock, chooses in the veto for a test-player captain, and in vote mode, when not on the acting team, casts the vote of every test player on it. Veto timers still resolve on their own. "Remove test players" clears teams if they were in them.
• A launched match lists them on the rosters, so a real CS2 server will wait for players who never come; use it to check the flow and the G5API payload.

• Lobby writes go through service.mutate(): lock lobby row FOR UPDATE, apply pure rules, bump version, pg_notify('lobby_events') in the same transaction (delivered on commit). SSE sends a full snapshot on connect and on every event; clients keep whichever of SSE/page data has the higher version.

• The Prism mock needs --multiprocess=false (Prism 5.15 crashes otherwise).
• error() thrown in a +server.ts endpoint renders the bare fallback page, not +error.svelte. Routes that must show a styled error page (/g5api/connect, /g5api/connected) are page routes with a +page.server.ts load.
• Hook types (Handle, ServerInit) come from '@sveltejs/kit/hooks', not '@sveltejs/kit'.
• cookies.set/delete default to Secure on every host but localhost. RNG passes secure: isSecure(url) (auth/index.ts), true only over https, so a plain-HTTP LAN deployment (PUBLIC_URL=http://<lan name>) keeps working; the spec's Secure flag applies whenever PUBLIC_URL is https.
• redirect() to another origin throws unless allowed: redirect(303, url, { external: [<that origin>] }).
• ESLint enforces resolve() from '$app/paths' for internal hrefs.
• Optional env vars must map '' to undefined: compose passes `VAR=` as an empty string.
• Tests use a separate database (TEST_DATABASE_URL, name must end in _test), created and migrated on demand. DB-touching code takes a Db argument (src/lib/server/db/client.ts) so tests can pass the test DB; only routes/hooks import the app's db.
• E2E: Playwright runs tests/support/prepare-e2e-db.ts (Node type stripping) before the preview server, then NODE_ENV=test only for preview. Never pkill -f a pattern that appears in your own shell command.

Full stack (stack/, 2026-12-14)
• stack/docker-compose.yml (project name rng-stack) runs the whole thing: rng (built from the repo), postgres, g5api (built from the deploy branch of github.com/aflyingcougar/G5API at a pinned commit: V2.3.1.1 plus the allowlist and auth fixes; bump it together with the spec), mariadb (yobasystems/alpine-mariadb, as G5API's own compose), redis, and a proxy. Secrets come from stack/.env (git-ignored; stack/.env.example documents them). Nothing but the proxy publishes a port.
• Locally the proxy is nginx on http://localhost:8080 (stack/nginx/default.conf). Not port 80: Steam's Akamai edge answers 403 "Access Denied" to any OpenID login whose realm is bare http://localhost, 127.0.0.1 or https://localhost (checked 2026-12-15; :8080, rng.localhost and http://localhost/api pass). Routing: / → rng:3000 (unbuffered, for SSE), /api/ → g5api:3301/ (prefix stripped). A SWAG block (Let's Encrypt) is commented out in the compose file, with stack/swag/default.conf holding the same routing plus TLS. Caddy is no longer used. G5V is not part of the stack.
• RNG's server reaches G5API at http://g5api:3301 (G5API_URL); browsers use PUBLIC_URL/api (G5API_PUBLIC_URL). G5API's CLIENTHOME is PUBLIC_URL/g5api/connected, APIURL is PUBLIC_URL/api. LOCALLOGINS=false (local register lets anyone claim any SteamID64).
• G5API runs its DB migrations at start and exits if MariaDB isn't up; the mariadb healthcheck gates it.
• G5API facts (checked against the old Caddy instance, 2026-12-13/14): unauthenticated protected calls return 302 to /auth/steam (without the /api prefix), so the client uses redirect: 'manual'. /isloggedin with no session returns false and sets G5API=s%3A…; Path=/; HttpOnly, no Domain. g5api/openapi.yaml: origin unknown; checked against the fork at 3caf145 on 2026-12-25 for the endpoints RNG calls and DELETE /playerstats, /playerstatsextra and /seasons. It is hand-maintained (G5API doesn't serve it) and g5api/ is in .prettierignore; where it and the fork's source disagree, the source is right.

Hosting (decided 2026-12-31)
• Deployment lives in the homelab repo: a templated compose file, secrets, hostname, TLS, firewall and backups. This repo provides the RNG image (ghcr.io/dcrespo1/rng, published from v* tags by docker-publish.yml), stack/ as the reference deployment, and the routing rules. What the homelab repo has to provide is in stack/README.md, "Deploying from another repo, behind your own proxy".
• TLS ends at an outer nginx on another host and VLAN. The stack's own nginx stays as its only published port, so G5API's full API never leaves the Docker network and the routing is the same everywhere.
• stack/nginx/default.conf marks the G5API cookie Secure when the outer proxy sends X-Forwarded-Proto: https, and resolves rng and g5api per request, because recreating a container can change its address.

MatchZy (decided 2026-12-15; checked against MatchZy's source, dev branch, and G5API 2.3.1.1)
• G5API only speaks Get5: it detects the plugin with `get5_status` and loads matches with `get5_loadmatch_url "<PUBLIC_URL>/api/matches/<id>/config" "Authorization" "<match api key>"`. MatchZy implements both (and get5_web_available, get5_endmatch); its get5_status reports plugin_version 0.15.0, so G5API takes its >= 0.13.1 path: an authenticated config download, and the get5_remote_log_url / get5_demo_upload_url / get5_remote_backup_url cvars (MatchZy has get5_ aliases for all of them, header key/value included) pointing at PUBLIC_URL/api/v2, /v2/demo, /v2/backup.
• map_sides: MatchZy accepts exactly team1_ct, team1_t, team2_ct, team2_t, knife (case-sensitive), needs at least num_maps entries, and refuses the whole match on anything else. It applies them only with skip_veto (RNG always sets it). RNG's payload is compatible as is.
• Also read by MatchZy: players_per_team, min_players_to_ready, min_spectators_to_ready, wingman, side_type (standard/always_knife/never_knife/random), maplist (>= num_maps), spectators, cvars (filtered). get5_check_auths isn't a MatchZy setting, but MatchZy kicks anyone not on a roster or the spectator list once a match is loaded.
• Proxy: outside the stack, /api answers only auth/steam, auth/steam/return, logout, matches/<id>/config, v2, v2/demo, v2/backup (stack/nginx/default.conf, stack/swag/default.conf); everything else is 404. PUBLIC_URL must be reachable from the game servers, not just browsers. Steam accepts LAN-IP realms (with or without a port).
• First real launch 2026-12-31 (MatchZy 0.8.15, BO1, fixed map): the match loaded, G5API recorded the result and freed the server. G5API sends matchid as a string, which MatchZy accepts. Test progress is in TODO.md, "Homelab test".
• MatchZy 0.9.0 is the minimum: from then on .endmatch sends series_end, which frees the server in G5API. 0.9.x needs CounterStrikeSharp v369 or newer.
• RNG launches with is_pug, so G5API deletes both teams when the series ends, which sets team1_id, team2_id and winner to NULL on the match. The scores and player_stats (team name and winner per player) stay.
• A launch G5API reports as successful may not have loaded: MatchZy only logs a failed config download. get5_status on the server is the proof.

G5API auth (decided 2026-12-14, to be built in M7)
Findings from the G5API source (~/repos/G5API):
• G5API authenticates a request in exactly two ways (Utils.ensureAuthenticated): the user-api header "<id>:<key>", or its passport session cookie G5API (Steam login or local login). express-bearer-token is loaded but unused. No scopes: either way the request acts as that user.
• The session cookie is host-only, Path=/, no Domain, maxAge 24 h and not rolling (REDISTTL 86400). The browser therefore sends it to any app on the same hostname, whatever the path or port.
• After Steam login (/auth/steam → /auth/steam/return) G5API always redirects to its CLIENTHOME config, with no return-to parameter (with ?loginError=not_allowed or login_failed on failure). A first Steam login creates the G5API user automatically.
• Every Steam login resets the user's admin/super_admin flags from G5API's ADMINS/SUPERADMINS env.
• POST /matches on a server needs one of: the server is public, the caller owns it, or the caller is a super admin. Plain admin is not enough. /servers/available shows non-admins only public servers and their own.
• The deploy branch adds an allowlist: ALLOWEDSTEAMIDS, with ADMINS and SUPERADMINS always allowed (empty list: admins only). Accounts not on it are refused at sign-in, get false from /isloggedin, and 403 "This account is not allowed on this instance." from protected endpoints. A 403 can also mean "not the owner", so RNG shows G5API's message and never assumes the cause.
• There is no headless Steam login: OpenID needs a person in a browser.

How RNG uses it:
• Deployment: RNG and G5API share one hostname, G5API under a path (https://host/api), so the browser sends the G5API cookie to RNG. G5API's CLIENTHOME points at an RNG page (e.g. https://host/g5api/connected). If G5API ever moves to its own hostname, this breaks (G5API would need a fork to set the cookie Domain).
• Every request with the G5API cookie is resolved through GET /isloggedin in hooks.server.ts (auth/authenticate.ts) into locals.user and locals.g5Session. The cookie is never stored, logged (g5api_calls included) or sent anywhere but G5API_URL. /isloggedin also returns the user's G5API API key: only named fields are copied, and errors from that call quote none of the body.
• false means signed out, and RNG drops the cookie. G5API being unreachable does not: guarded pages answer 503 and the home page says so. /healthz never asks G5API.
• Any allow-listed member can create a lobby and launch. The member who presses Launch is the G5API owner of the teams and the match. Retries (by them or a later lobby admin) reuse stored team/match ids as before; an expired session mid-launch leaves the lobby in ready with "Your sign-in has expired".
• Game servers are registered in G5API as public (public_server 1), so every member can launch on them; site admins still choose which ones RNG offers on /admin/servers.
• Removed in M7: G5API_USER_ID, G5API_API_KEY, the user-api header in the client, and G5V_URL.

Built (M7, 2026-12-14):
• client.ts sends `cookie: G5API=<encodeURIComponent(session)>` and offers whoami() (GET /isloggedin: false → null). A 3xx means the session expired: "Your sign-in has expired. Sign in again, then retry." index.ts builds clients: g5api(session), memberG5api(locals) and the anonymous g5apiPublic().
• Env: G5API_URL (server-side) and G5API_PUBLIC_URL (browser-side, for /auth/steam and /logout; defaults to G5API_URL). They differ when RNG runs in docker, and in production if RNG's server uses G5API's internal address.
• /g5api/connect?next=… stores next in the rng_g5_next cookie (10 min) and redirects to G5API's /auth/steam. /g5api/connected is G5API's CLIENTHOME: signed in → back to next; otherwise a page explaining why (not on the list, incomplete, unreachable). "Sign out" links to G5API's /logout.
• Site admin = G5API super admin (requireAdmin). Roles are stored in the G5API session at sign-in, so a change to SUPERADMINS applies at the next sign-in. The proxies add SameSite=Lax (and Secure under TLS) to the G5API cookie.
• Servers (2026-12-15): servers/service.ts holds all server logic (adminServers, setServerEnabled moved there from launch.ts). /admin/servers/new registers via POST /servers with public_server 1 as the site admin's G5API account; G5API omits the id when RCON doesn't answer, so RNG finds it in /servers/myservers by ip+port. /admin/servers/<id> edits (PUT; an empty RCON field keeps the password) and deletes; owner or G5API super admin only (canManage). The list has a Check button (GET /servers/{id}/status; 408 offline and 412 outdated are answers, not errors). RCON passwords go to G5API only: never stored, logged, or sent back to the browser.
• Server fixes (2026-12-20, FIXES.md): registering or editing a server refuses an address already registered (ServerConflict → 409): same port and the same host, or hosts that resolve to a shared IP (node:dns lookup; tests inject a resolver). G5API hides other owners' addresses from non-admins, so RNG keeps its own copy in game_servers.host/port (migration 0011): written on register and edit, and backfilled whenever /admin/servers lists addresses it can see. Recorded addresses only count while G5API still has that server id. Ownership: G5API's GET /servers gives non-admins no user_id, address or port, not even on their own servers, so servers/service.ts visibleServers() overlays /servers/myservers rows before canManage() compares user_id. The list has Delete (behind confirm()) only on servers this account owns, or any as a G5API super admin; it deletes in G5API and RNG and is refused while in use. Other owners' servers have no delete button and the server refuses it. A server G5API no longer has shows Remove, which only drops RNG's row. (A "hide" for others' servers existed briefly; migration 0012 drops game_servers.hidden.) Site admins are G5API super admins (G5API_SUPERADMINS in the stack), so they can delete and free any server; G5API applies it at each Steam sign-in. "Free" on an in-use server cancels every open G5API match on it (GET /matches, then GET /matches/{id}/cancel; match owner or G5API admin), which is the only way G5API clears in_use: it frees a server only on the plugin's series_end or a cancel, so an in-game .endmatch on some MatchZy versions, or a match that never started, leaves it in use.
• Clipboard: navigator.clipboard is undefined on plain http (non-localhost), so copy buttons use lib/clipboard.ts (execCommand fallback, then a prompt()).
• Team names (2026-12-20): the lobby admin's chosen names live on lobbies.team1_name/team2_name (migration 0010) as well as lobby_teams, so they survive reset, re-roll and players leaving, and replace the defaults whenever teams form. The name box saves on change (blur/Enter) and shows Save/Saving…/Saved.
• Map pool page: edits are tracked per row; a sticky bar shows the unsaved count and pool sizes, with Save all (?/updateAll, one transaction via updateMaps, all or nothing) and Discard.
• Team names sent to G5API are filtered like MatchZy's RemoveSpecialCharacters (letters, digits, space, _ and -), falling back to Team A / Team B when nothing is left.
• The lobby page shows a "Game servers" panel to every member before launch: enabled servers, free or in use. Decided 2026-12-20 (Dylan): RNG asks G5API's public GET /matches with an anonymous client (g5apiPublic(), no cookie) and counts a server in use while it has an open match (no end_time, not cancelled/forfeit), which is what G5API's in_use tracks. That needs G5API_URL to reach G5API directly (as in the stack): the proxy 404s /api/matches. Only the lobby admin's launch screen (state ready) asks as their own account. It hides while the lobby admin's launch screen shows. The page reruns its load when the live snapshot changes lobby state, so the launch screen appears when a veto timer ends.
• Mock quirks: Prism's example server is id 0 owned by user 0 (the mock's /isloggedin user id is 0 to match), and its port is 0. The spec requires server_id >= 1 on /servers/{id}/status, so Check can't be E2E-tested against Prism.
• Mock: scripts/g5api-mock.ts (Node type stripping, no deps) fakes /auth/steam (a form with SteamID64, name, super admin and a "Refuse" button; sets the G5API cookie), /logout and /isloggedin, and proxies everything else to Prism. Compose: g5api-mock (node:24-alpine, port 4010) + g5api-prism (internal). E2E: Prism on 4012, the mock on 4011, CLIENT_HOME = the preview's /g5api/connected. The cookie reaches RNG because cookies ignore ports.
