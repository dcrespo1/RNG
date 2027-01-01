# RNG — TODO

What's left, collected from the project spec (CLAUDE.md) and the decisions made while building
M0–M6. Tick items off as they land; move anything new in here instead of leaving it in chat.

Status (2026-12-31): M0–M6 done. M7 in progress: `v0.1.0` runs in the homelab, and a BO1 launched
from RNG loaded on the real CS2 server and played to the end (Test A below). Next: Test B.

## Now

- [x] Commit the PUGmonkey → RNG rename and M6 (2df69ac).
- [x] Push to a git remote and confirm CI passes: lint, G5API type check, typecheck, unit and E2E.
      This is M0's last open box: `task db:migrate` and the tests pass locally, but CI has never
      run (the repo has no remote yet). CI's E2E needs Docker for the Prism mock; GitHub's
      ubuntu runners have it.

## M7 — Real G5API and deployment

Spec acceptance checks:

- [ ] A full run from sign-in to launch creates a match that a CS2 server with MatchZy
      actually loads.
- [ ] A production compose file sits behind a reverse proxy with TLS; secrets come only from env;
      the README covers setup.

### Homelab test (started 2026-12-31)

Setup: RNG `v0.1.0`, MatchZy 0.8.15, four real accounts in the lobby, one of them in-game.

- [x] Preflight: from the CS2 server, `/healthz` answers and `/api/matches/999999/config` reaches
      G5API ("No match found."). `get5_status` answers with no match loaded.
- [x] **Test A** (2v2, random teams, BO1, fixed map): G5API match 2 loaded on the server and was played
      to 13–0 by the one player dying every round. G5API recorded the scores and the end time, and
      freed the server.
- [ ] Preflight, not confirmed yet: `curl -si https://<domain>/api/auth/steam | grep -i '^set-cookie'`
      shows `Secure; SameSite=Lax`.
- [ ] Before Test B: back up `addons/counterstrikesharp` and `cfg/MatchZy`, then upgrade to MatchZy
      0.9.3 with its bundled CounterStrikeSharp. Check with `css_plugins list` that the other plugins
      (SimpleAdmin and its modules, PlayerSettings, MenuManager) still load: CounterStrikeSharp moves
      from .NET 8 to .NET 10.
- [ ] Before Test B: set `tv_enable 1` and restart. It was off in Test A, so no demo was recorded.
- [ ] **Test B** (2v2, captains' draft, BO3 veto): note the three maps and the map 1 side before
      launching. `.forcestart` goes live without a knife round on map 1; after losing it, the server
      moves to map 2 by itself with the side from the veto; losing map 2 ends the series and frees the
      server. Demos reach G5API (`map_stats.demoFile`).
- [ ] **Test C** (2v2, BO1, Wingman): loads in Wingman mode, and `.endmatch` frees the server (needs
      MatchZy 0.9.0 or newer).
- [ ] With real players: a normal `.ready` start, a player who isn't on the roster is kicked,
      spectators can join, 5v5.

Still to explain:

- [ ] `get5_status` printed nothing in the game client's console during Test A. Run it from the
      server's own console or RCON during Test B.
- [ ] G5API match 1 (de_dust2) was cancelled at 0–0 after about 10 minutes. Confirm that was done by
      hand and wasn't a failed launch.

### Open questions (settle before M7)

- [x] **Game server plugin:** decided 2026-12-15: MatchZy (Get5 is CS:GO-only). Checked
      against MatchZy's source: it implements the Get5 commands G5API uses and accepts every
      `map_sides` value RNG sends; details in CLAUDE.md under "MatchZy".
- [x] **Hosting:** decided 2026-12-31: the homelab during development, a VPS later. Deployment
      (compose template, secrets, TLS, backups) lives in the homelab repo; this repo provides the
      image, the reference stack and the routing rules. Details in CLAUDE.md under "Hosting".

- [x] **G5API auth without G5V:** decided 2026-12-14. No API keys: RNG forwards the acting
      member's own G5API session cookie. Any allow-listed member can create a lobby and launch.
      Servers are public in G5API. Findings and rules are in CLAUDE.md under "G5API auth".

### Connect to the real G5API

- [x] Switch the client from the `user-api` header to forwarding the `G5API` cookie. Remove
      `G5API_USER_ID` / `G5API_API_KEY` (env, compose, `.env.example`, README, tests). Make sure
      `g5api_calls` never records the cookie.
- [x] "Connect to G5API" flow: `GET /isloggedin` check, redirect to `/api/auth/steam`, a
      CLIENTHOME landing page in RNG that returns the member to where they were, and a SteamID
      match check.
- [x] Set G5API's `CLIENTHOME` to that RNG page, and serve RNG and G5API on one hostname. Done
      in the full stack (`stack/`, nginx on http://localhost:8080).
- [x] Mock/E2E: Prism and the fake fetch accept the `G5API` cookie (`sessionCookie` scheme);
      cover "not connected", "wrong Steam account" and "session expired mid-launch".
- [x] Let the app container reach G5API: in the full stack it uses `http://g5api:3301` on the
      compose network (Caddy and its CA are gone).
- [~] Make a read-only check with a real forwarded cookie. `GET /isloggedin` and `GET /servers`
  work (Dylan connected through real Steam on /admin/servers, 2026-12-15);
  `GET /servers/available` is untested until a server exists. Repeat the Steam sign-in on the
  fork's `deploy` build: the sandbox it was tested in can't reach Steam, so only sessions written
  straight to Redis were tried (2026-12-24).
- [x] G5API's session is RNG's only sign-in (2026-12-24): RNG's own Steam sign-in, sessions and
      allow-list are gone, G5API's allowlist decides who gets in, and its super admins are RNG's
      site admins. This replaces the "Connect to G5API" flow above.
- [x] The stack builds the G5API fork at a pinned commit (2026-12-24).
- [x] Server registration in RNG: `/admin/servers/new` (`POST /servers`, `public_server: 1`, as
      the site admin's forwarded session), edit/delete at `/admin/servers/<id>`, an RCON check
      button, and a "Game servers" status panel on the lobby page (built 2026-12-15).
- [x] Register the homelab CS2 server (MatchZy and RCON are ready) through `/admin/servers/new`
      and enable it (2026-12-31).

### Check against a real server

Still to confirm: `get5_check_auths` is ignored (MatchZy kicks non-roster players on its own).

- [ ] The match loads with the in-game veto off and the maps in the order the web veto produced
      (`skip_veto` + `veto_mappool`).
- [ ] The sides are right: `team1_ct` / `team1_t` from a veto side choice, and a knife round for
      the decider and for fixed maps.
- [ ] Rosters: players are locked to their teams (`enforce_teams`), names come through, and the
      captain is marked.
- [ ] `players_per_team` / `min_players_to_ready` work for 2v2–5v5, and Wingman matches load in
      Wingman mode.
- [ ] Spectators from `spectator_auths` can join as spectators.
- [x] Remove the G5V match link and `G5V_URL` (env, compose, `.env.example`, README, lobby page,
      admin servers page, E2E). G5V is not used.
- [ ] The connect info is enough to join. The launch screen shows `connect ip:port` only;
      G5API's server list doesn't include a server password, so a passworded server needs
      another way to share it.

### Production hardening

In this repo:

- [~] Write a production compose file: app + Postgres behind the reverse proxy with TLS, no
  published Postgres port, `ORIGIN` set to the public https URL, restart policies.
  `stack/docker-compose.yml` has all of it with nginx on http://localhost:8080. Running it behind
  an outer TLS proxy is documented in `stack/README.md` and needs a real run; so does SWAG
  (commented out), if the VPS uses it.
- [x] Release `v0.1.0` so the homelab can pull an image: `v0.0.1` predates the G5API sign-in
      (2026-12-31).
- [x] Lock down `/api` in the proxy to the paths browsers and MatchZy need (2026-12-15, nginx and
      SWAG configs; every other `/api` path is a 404, traversal/encoding probes included).
- [ ] Decide whether the app should reach GitHub at boot for map images (`MAP_IMAGE_IMPORT`) in
      production, or whether images should be imported once and the import turned off.
- [x] Setup guide: `stack/README.md` (2026-12-15) covers configuration, `PUBLIC_URL`
      reachability, MatchZy servers, connecting to G5API, registering servers, SWAG/TLS,
      backups and troubleshooting. Re-check it after the first real launch and the SWAG test.

In the homelab repo:

- [ ] Compose template and outer nginx site, following "Deploying from another repo, behind your own
      proxy" in `stack/README.md`.
- [ ] Secrets only from env: `STEAM_API_KEY` (G5API's only; RNG doesn't use it) and strong
      database passwords.
- [ ] Confirm G5API's session cookie is `Secure` and `SameSite=Lax` through the real proxies. G5API
      sets neither, so the bundled nginx adds them (checked with test containers 2026-12-31; SWAG
      needs a real run).
- [ ] Postgres and MariaDB backups. Postgres holds the map pool and screenshots, and lobby history;
      MariaDB holds teams, matches and servers. The allowlist is `G5API_ALLOWED_STEAM_IDS` in the
      env, so back that up too, with `G5API_DBKEY`.

## Decisions to confirm (built with a default)

- [x] **Wingman map pool:** Dylan's list (2026-12-20): Cobblestone, Inferno, Nuke, Overpass,
      Vertigo, Debris, Eldorado, Poseidon. Seeded, and migration 0008 updates existing databases.
- [ ] **Team votes are visible to everyone,** including the other team. Hide them from the
      other team?
- [ ] **5v5 veto needs exactly 7 maps** in the pool (Start veto is disabled otherwise). Keep
      that, or adapt the sequence to other pool sizes?
- [ ] **Veto step length is fixed at 10 s** (`VETO_STEP_SECONDS`). Make it a lobby or site
      setting?
- [ ] **"Launched" doesn't prove the match loaded.** RNG goes by G5API's answer, which can be a success
      when the CS2 server never loaded the match. Should RNG check the server before it says so?
- [ ] **Orphaned G5API teams:** teams created by a launch that was then reset (or by a failed
      launch whose lobby changed) stay in G5API. Leave them, or delete them on reset?
- [x] **Public servers are open to any Steam account.** Closed (2026-12-24): G5API's allowlist
      refuses other accounts at sign-in, before it creates a user, and on every protected call.
- [ ] **Postgres login** is still `pug` (short for pick-up game, not the old app name). Rename
      it?

## Small fixes and cleanup

- [ ] A live update while the lobby admin edits the match format resets their unsaved selects.
      Keep unsaved form state across snapshot updates.
- [ ] Bring CLAUDE.md's spec text in line with what was decided. It still says:
  - no Wingman or custom team sizes (now 2v2–5v5, plus Wingman);
  - veto timers default off (now 10 s for every step);
  - in random mode, a named member acts for each team (now a team vote);
  - `lobbies.capacity` (now `team_size` + `spectator_slots`), and the table list has no entries for
    `game_servers` and `veto_votes`;
  - the Taskfile has a `db:seed` task (maps are seeded at boot instead, when the pool is empty).
    Add the task or drop it from the spec.
- [ ] `node build` doesn't exit on SIGTERM, so stopping the container takes Docker's full grace
      period and ends in a kill (exit 137). It did this before the G5API sign-in change too.
- [ ] The live-update stream (`/lobby/<code>/events`) checks the session only when it opens:
      someone removed from the allowlist keeps receiving updates until they reload or navigate.
- [ ] The live-update stream and `/map-images` answer 401 instead of 503 while G5API is
      unreachable.
- [ ] Remove the `openapi-typescript` → TypeScript 6 override in `package.json` once
      openapi-typescript officially supports TS 6.
- [ ] Remove the old Docker volume `pugmonkey_pgdata` once the renamed `rng_pgdata` has proven
      fine (`docker volume rm pugmonkey_pgdata`).
- [x] Rename the repo folder `~/repos/PUGmonkey` to `~/repos/RNG`.

## G5API fork (fix there, not in RNG)

Found while moving to the `deploy` branch (2026-12-24).

- [ ] The allowlist has no API: every change means editing the env and recreating the container.
- [ ] `/isloggedin` answers `false` without a reason, so someone removed while signed in just looks
      signed out until they try to sign in again.
- [ ] `ADMINS` / `SUPERADMINS` entries aren't trimmed when roles are assigned, but the allowlist
      trims them: with `a, b`, `b` gets in without the role.
- [ ] Roles are stored in the session: a dropped super admin who is still allowed keeps the role,
      and RNG's admin pages, for up to 24 h.
- [ ] The session cookie has no `Secure` or `SameSite` (RNG's proxies add them).
- [ ] `DELETE /seasons` with an empty body throws outside its `try`: the request never gets an
      answer (reproduced; the process survives).
- [ ] `DELETE /playerstats` and `/playerstatsextra` join `map_stats` without a condition, so they
      answer 404 whenever that table is empty.
- [ ] A failed Steam profile lookup or an invalid sign-in response ends on a raw JSON error instead
      of returning to RNG. So does `/auth/steam` when Steam's OpenID endpoint can't be discovered.

Found while checking the spec against the source at `3caf145` (2026-12-25, by reading; not
reproduced).

- [ ] `POST /matches` answers 200 with an id when the game server doesn't respond or its plugin isn't
      free, without loading the match: RNG shows the lobby as launched with nothing on the server.
- [ ] `POST /matches` keeps the match when RCON fails partway, but answers 500 without its id, and can
      leave the server marked in use: a retry from RNG creates a duplicate match or finds the
      server unavailable.
- [ ] `PUT /servers` and `PUT /teams` ignore null fields, so a value can't be cleared: emptying a
      server's GOTV port in RNG looks saved but keeps the old one.
- [ ] `PUT /servers` and `PUT /teams` never answer 412 for an empty update (`!Object.keys(…)` is
      always false), and let an owner hand a server or team to any `user_id`.
- [ ] `GET /matches/{id}/cancel` lets any signed-in member cancel a match that has no server.
- [ ] `game_server` holds only 32 characters of name and address (too short for a full IPv6 address
      or a long hostname) and a 48-character RCON password. RNG's server forms use these limits.

## Later (not v1, from the spec)

- [ ] BO5 (add a sequence: the veto engine is data-driven).
- [ ] Veto step timers as a setting (see "Veto step length is fixed at 10 s" under Decisions to
      confirm).
- [ ] Lobby chat.
- [ ] Ready-check before launch.
- [ ] Match history pulled back from G5API. RNG launches with `is_pug`, so G5API deletes both teams when
      the series ends, and `match.winner`, `team1_id` and `team2_id` become NULL. Use the scores, or
      `player_stats` (team name and winner per player).
- [ ] Reuse saved teams (instead of fresh teams per match).

## Ideas (not in the spec)

- [ ] Send the web veto to G5API (`/vetoes`, `/vetosides`) so G5API records the pick/ban history.
- [ ] Show the `g5api_calls` audit log to site admins for failed launches.
