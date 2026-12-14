# RNG — TODO

What's left, collected from the project spec (CLAUDE.md) and the decisions made while building
M0–M6. Tick items off as they land; move anything new in here instead of leaving it in chat.

Status (2026-12-13): M0–M6 built against the mock G5API. M0–M5 are committed. M6 and the
PUGmonkey → RNG rename are not committed yet. M7 hasn't started.

## Now

- [ ] Commit the PUGmonkey → RNG rename and M6.
- [ ] Push to a git remote and confirm CI passes: lint, G5API type check, typecheck, unit and E2E.
      This is M0's last open box: `task db:migrate` and the tests pass locally, but CI has never
      run (the repo has no remote yet). CI's E2E needs Docker for the Prism mock; GitHub's
      ubuntu runners have it.

## M7 — Real G5API and deployment

Spec acceptance checks:

- [ ] A full run from sign-in to launch creates a match that a CS2 server with MatchZy/Get5
      actually loads.
- [ ] A production compose file sits behind a reverse proxy with TLS; secrets come only from env;
      the README covers setup.

### Open questions (settle before M7)

- [ ] **Game server plugin:** MatchZy or Get5? It affects which match-config fields G5API accepts
      for sides and knife (`map_sides`, `side_type`).
- [ ] **Hosting:** homelab behind the existing reverse proxy, or a small VPS? Who holds the Steam
      Web API key?

### Connect to the real G5API

- [ ] In G5V, create a dedicated service account and make it a G5API admin, so it sees every
      server (otherwise only public ones and its own).
- [ ] Generate the account's API key (`PUT /users` with `new_api: true`) and set `G5API_URL`
      (`https://localhost/api` locally), `G5API_USER_ID`, `G5API_API_KEY` and `G5V_URL` in `.env`.
- [ ] Let the app container reach the Caddy-hosted instance: `host.docker.internal` (or host
      networking) plus `NODE_EXTRA_CA_CERTS` pointing at Caddy's local root CA.
- [ ] Make a read-only check with the real key (`GET /servers/available`) to confirm the
      `user-api` header works. It has only been tested against the mock.
- [ ] Register at least one CS2 server in G5V (there were none when the instance was checked),
      then enable it at `/admin/servers`.

### Check against a real server

- [ ] The match loads with the in-game veto off and the maps in the order the web veto produced
      (`skip_veto` + `veto_mappool`).
- [ ] The sides are right: `team1_ct` / `team1_t` from a veto side choice, and a knife round for
      the decider and for fixed maps. Check this for whichever plugin is chosen above.
- [ ] Rosters: players are locked to their teams (`enforce_teams`), names come through, and the
      captain is marked.
- [ ] `players_per_team` / `min_players_to_ready` work for 2v2–5v5, and Wingman matches load in
      Wingman mode.
- [ ] Spectators from `spectator_auths` can join as spectators.
- [ ] The G5V match link (`G5V_URL` + `/match/<id>`) opens the right page in your G5V.
- [ ] The connect info is enough to join. The launch screen shows `connect ip:port` only;
      G5API's server list doesn't include a server password, so a passworded server needs
      another way to share it.

### Production hardening

- [ ] Write a production compose file: app + Postgres behind the reverse proxy with TLS, no
      published Postgres port, `ORIGIN` set to the public https URL, restart policies.
- [ ] Secrets only from env: `STEAM_API_KEY`, `G5API_API_KEY` and a strong Postgres password
      (dev uses `pug`/`pug`).
- [ ] Confirm the session cookie is `Secure` behind the proxy. SvelteKit sets it by default
      except on plain-http localhost, and the app relies on that.
- [ ] Postgres backups. The database holds the allow-list, the map pool and screenshots, and
      lobby history.
- [ ] Decide whether the app should reach GitHub at boot for map images (`MAP_IMAGE_IMPORT`) in
      production, or whether images should be imported once and the import turned off.
- [ ] Update the README: production setup, the G5API service account, enabling servers, and
      the TLS/CA notes.

## Decisions to confirm (built with a default)

- [ ] **Wingman map pool:** seeded as a best guess: Inferno, Nuke, Vertigo, Overpass. Check it
      against the current CS2 Wingman rotation and adjust at `/admin/maps`.
- [ ] **Team votes are visible to everyone,** including the other team. Hide them from the
      other team?
- [ ] **5v5 veto needs exactly 7 maps** in the pool (Start veto is disabled otherwise). Keep
      that, or adapt the sequence to other pool sizes?
- [ ] **Veto step length is fixed at 10 s** (`VETO_STEP_SECONDS`). Make it a lobby or site
      setting?
- [ ] **Orphaned G5API teams:** teams created by a launch that was then reset (or by a failed
      launch whose lobby changed) stay in G5API. Leave them, or delete them on reset?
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
- [ ] Optional: rename the repo folder `~/repos/PUGmonkey` to match. Claude Code's project
      memory is tied to the folder path.

## Later (not v1, from the spec)

- [ ] BO5 (add a sequence: the veto engine is data-driven).
- [ ] Veto step timers as a setting (see "Veto step length is fixed at 10 s" under Decisions to
      confirm).
- [ ] Lobby chat.
- [ ] Ready-check before launch.
- [ ] Match history pulled back from G5API.
- [ ] Reuse saved teams (instead of fresh teams per match).

## Ideas (not in the spec)

- [ ] Send the web veto to G5API (`/vetoes`, `/vetosides`) so G5V shows the pick/ban history.
- [ ] Show the `g5api_calls` audit log to site admins for failed launches.
