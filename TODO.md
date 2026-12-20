# RNG — TODO

What's left, collected from the project spec (CLAUDE.md) and the decisions made while building
M0–M6. Tick items off as they land; move anything new in here instead of leaving it in chat.

Status (2026-12-15): M0–M6 done. M7 in progress: G5API cookie auth, the Connect flow, the full
stack (`stack/`) and server registration are built; no real CS2 server has been tried yet.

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

### Open questions (settle before M7)

- [x] **Game server plugin:** decided 2026-12-15: MatchZy (Get5 is CS:GO-only). Checked
      against MatchZy's source: it implements the Get5 commands G5API uses and accepts every
      `map_sides` value RNG sends; details in CLAUDE.md under "MatchZy".
- [ ] **Hosting:** homelab behind the existing reverse proxy, or a small VPS? Who holds the Steam
      Web API key?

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
  `GET /servers/available` is untested until a server exists.
- [x] Server registration in RNG: `/admin/servers/new` (`POST /servers`, `public_server: 1`, as
      the site admin's forwarded session), edit/delete at `/admin/servers/<id>`, an RCON check
      button, and a "Game servers" status panel on the lobby page (built 2026-12-15).
- [ ] Register a real CS2 server through `/admin/servers/new` and enable it.

### Check against a real server

MatchZy facts to confirm on the first launch: G5API sends `matchid` as a string (MatchZy
validates it as an integer), and `get5_check_auths` is ignored (MatchZy kicks non-roster
players on its own).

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

- [~] Write a production compose file: app + Postgres behind the reverse proxy with TLS, no
  published Postgres port, `ORIGIN` set to the public https URL, restart policies.
  `stack/docker-compose.yml` has all of it with nginx on http://localhost:8080; switching to SWAG
  (commented out) needs a domain and a test run.
- [x] Lock down `/api` in the proxy to the paths browsers and MatchZy need (2026-12-15, nginx and
      SWAG configs; every other `/api` path is a 404, traversal/encoding probes included).
- [ ] Secrets only from env: `STEAM_API_KEY` and a strong Postgres password
      (dev uses `pug`/`pug`).
- [ ] Confirm the session cookie is `Secure` behind the proxy. SvelteKit sets it by default
      except on plain-http localhost, and the app relies on that.
- [ ] Postgres backups. The database holds the allow-list, the map pool and screenshots, and
      lobby history.
- [ ] Decide whether the app should reach GitHub at boot for map images (`MAP_IMAGE_IMPORT`) in
      production, or whether images should be imported once and the import turned off.
- [x] Setup guide: `stack/README.md` (2026-12-15) covers configuration, `PUBLIC_URL`
      reachability, MatchZy servers, connecting to G5API, registering servers, SWAG/TLS,
      backups and troubleshooting. Re-check it after the first real launch and the SWAG test.

## Decisions to confirm (built with a default)

- [x] **Wingman map pool:** Dylan's list (2026-12-20): Cobblestone, Inferno, Nuke, Overpass,
      Vertigo, Debris, Eldorado, Poseidon. Seeded, and migration 0008 updates existing databases.
- [ ] **Team votes are visible to everyone,** including the other team. Hide them from the
      other team?
- [ ] **5v5 veto needs exactly 7 maps** in the pool (Start veto is disabled otherwise). Keep
      that, or adapt the sequence to other pool sizes?
- [ ] **Veto step length is fixed at 10 s** (`VETO_STEP_SECONDS`). Make it a lobby or site
      setting?
- [ ] **Orphaned G5API teams:** teams created by a launch that was then reset (or by a failed
      launch whose lobby changed) stay in G5API. Leave them, or delete them on reset?
- [ ] **Public servers are open to any Steam account.** Mostly closed (2026-12-15): the proxy
      only exposes sign-in, sign-out and MatchZy's endpoints, so a stranger can still create a
      G5API account by signing in but can't call the API with it.
  - Idea, dropped for now (2026-12-15): a MariaDB allow-list (BEFORE INSERT/UPDATE triggers on
    `get5.user`) would stop the G5API account being created at all.
- [ ] **Postgres login** is still `pug` (short for pick-up game, not the old app name). Rename
      it?

## Small fixes and cleanup

- [ ] A live update while the lobby admin edits the match format resets their unsaved selects.
      Keep unsaved form state across snapshot updates.
- [ ] Bring CLAUDE.md's spec text in line with what was decided. It still says:
  - no Wingman or custom team sizes (now 2v2–5v5, plus Wingman);
  - veto timers default off (now 10 s for every step);
  - in random mode, a named member acts for each team (now a team vote);
  - nine tables (now ten, with `game_servers`; `lobbies.capacity` became `team_size` +
    `spectator_slots`);
  - the Taskfile has a `db:seed` task (seeding happens at boot instead: admins from
    `ADMIN_STEAM_IDS`, maps when the pool is empty). Add the task or drop it from the spec.
- [ ] Remove the `openapi-typescript` → TypeScript 6 override in `package.json` once
      openapi-typescript officially supports TS 6.
- [ ] Remove the old Docker volume `pugmonkey_pgdata` once the renamed `rng_pgdata` has proven
      fine (`docker volume rm pugmonkey_pgdata`).
- [x] Rename the repo folder `~/repos/PUGmonkey` to `~/repos/RNG`.

## Later (not v1, from the spec)

- [ ] BO5 (add a sequence: the veto engine is data-driven).
- [ ] Veto step timers as a setting (see "Veto step length is fixed at 10 s" under Decisions to
      confirm).
- [ ] Lobby chat.
- [ ] Ready-check before launch.
- [ ] Match history pulled back from G5API.
- [ ] Reuse saved teams (instead of fresh teams per match).

## Ideas (not in the spec)

- [ ] Send the web veto to G5API (`/vetoes`, `/vetosides`) so G5API records the pick/ban history.
- [ ] Show the `g5api_calls` audit log to site admins for failed launches.
