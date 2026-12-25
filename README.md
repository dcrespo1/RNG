# RNG

CS2 lobby and match-setup app for an allow-listed group of friends. Sign in with Steam,
share a lobby code, set up teams and maps, and hand the match to
[G5API](https://github.com/phlexplexico/G5API), which configures the server. G5API also handles
sign-in and decides who is allowed.

Full spec and build rules: [`CLAUDE.md`](./CLAUDE.md).

## Stack

SvelteKit 3 (Svelte 5, adapter-node) · Tailwind 4 · PostgreSQL 17 + Drizzle · Vitest · Playwright ·
Docker Compose · [Task](https://taskfile.dev)

## Quick start (everything in Docker)

```sh
docker compose --profile mock up --build   # app on :3000, mock G5API on :4010, Postgres on :5432
curl localhost:3000/healthz                # {"status":"ok","db":"ok"}
```

The container applies pending migrations on start.

### Signing in

RNG has no accounts of its own: signing into RNG is signing into G5API with Steam, and it lasts
24 hours. G5API decides who is allowed
([who can sign in](stack/README.md#who-can-sign-in)). Site admins, who manage **/admin/maps** and
**/admin/servers**, are G5API super admins. While G5API is down, pages answer 503.

The mock G5API stands in for the Steam sign-in: it asks who to be (SteamID64 and name). Tick
**Super admin** to sign in as a site admin.

Map screenshots and emblems are imported automatically from
[cs2-map-icons](https://github.com/MurkyYT/cs2-map-icons) (assets © Valve) and stored in Postgres,
so pages never load them from GitHub. Set `MAP_IMAGE_IMPORT=off` for offline use; site admins can
also upload their own screenshot per map.

## Local development

Requires Node 24+, Docker, and Task.

```sh
task setup        # npm ci + .env from .env.example
task db:up        # Postgres only
task db:migrate
task mock         # mock G5API on :4010, for sign-in (keeps running; use a second terminal)
task dev          # http://localhost:5173
```

| Task               | What it does                                 |
| ------------------ | -------------------------------------------- |
| `task lint`        | Prettier check + ESLint                      |
| `task check`       | svelte-check (TypeScript strict)             |
| `task test`        | Vitest unit + service tests (needs the DB)   |
| `task test:e2e`    | Playwright (builds + previews; needs the DB) |
| `task db:generate` | New migration from schema changes            |
| `task db:migrate`  | Apply migrations                             |
| `task up`          | RNG + mock G5API in Docker                   |

First-time E2E setup: `npx playwright install --with-deps chromium`. On WSL/Linux without
sudo for `--with-deps`, run `sudo npx playwright install-deps chromium` once.

## G5API

The app signs members in through [G5API](https://github.com/phlexplexico/G5API) and creates
teams and matches in it. RNG replaces G5V (G5API's usual front end), which is not used at all. The
full stack runs [our G5API fork](https://github.com/aflyingcougar/G5API), which adds a SteamID
allowlist and auth fixes.

RNG holds no G5API credentials. Calls to G5API run as the member who triggers them: RNG forwards
their G5API session cookie on its server-side calls.

- Serve RNG and G5API on the same hostname, G5API under a path (RNG at `https://host/`, G5API at
  `https://host/api`), so the browser sends G5API's cookie to RNG.
- Set G5API's `CLIENTHOME` to `https://host/g5api/connected`. G5API returns there after sign-in.
- Set `G5API_URL` (required, also at build time; how RNG's server reaches G5API, including the
  path prefix) and, if browsers reach it differently, `G5API_PUBLIC_URL`.
- Register game servers at **/admin/servers** → **Register a server** (address, port, RCON
  password). RNG registers them in G5API as public, owned by your G5API account, so every member
  can launch on them. Enable the ones lobbies may use; owners (and G5API super admins) can check a
  server over RCON, edit or delete it. The lobby page shows the offered servers and which are
  free.

Without a real G5API, `task mock` runs a mock on port 4010: a fake G5API Steam sign-in
(`scripts/g5api-mock.ts`, it asks who to be) in front of Prism, generated from
`g5api/openapi.yaml`. `task g5:gen` regenerates the client types after the spec changes; CI fails when they
drift (`task g5:check`).

## Full stack (RNG + G5API)

**Setup guide: [stack/README.md](stack/README.md)** (configuration, CS2 servers with MatchZy,
who can sign in, registering servers, upgrading, SWAG/TLS, backups, troubleshooting).

`stack/docker-compose.yml` runs everything on one hostname: RNG and Postgres, G5API with
MariaDB and Redis, and a reverse proxy serving RNG at `/` and G5API at `/api`.

```sh
cp stack/.env.example stack/.env    # fill in; secrets: openssl rand -hex 16
docker compose -f stack/docker-compose.yml up -d --build
```

Locally the proxy is nginx on http://localhost:8080 (Steam rejects a bare http://localhost sign-in realm). For a real domain with Let's Encrypt, switch to
the commented-out SWAG service in the same file (`stack/swag/default.conf` has the routing).

Outside the stack, G5API answers only on the paths browsers and game servers need: Steam
sign-in (`/api/auth/steam`, its `/return`), `/api/logout`, the match config MatchZy downloads
(`/api/matches/<id>/config`), and MatchZy's uploads (`/api/v2`, `/api/v2/demo`,
`/api/v2/backup`). Everything else under `/api` is a 404; RNG's server calls G5API directly.

### Game servers (MatchZy)

RNG's matches run on CS2 servers with [MatchZy](https://shobhit-pathak.github.io/MatchZy/)
(on CounterStrikeSharp). Get5 is CS:GO-only. For each server:

- Install MatchZy and set `rcon_password`. G5API loads matches over RCON with MatchZy's Get5
  commands (`get5_status`, `get5_loadmatch_url`), so nothing else needs configuring on the
  server: the match config sets MatchZy's event, demo and backup URLs.
- The server must reach `PUBLIC_URL` (it downloads the match config and posts events, demos
  and backups to `PUBLIC_URL/api`), and G5API must reach the server's RCON port. Locally, set
  `PUBLIC_URL` to this machine's LAN address rather than localhost.
- Register it at **/admin/servers → Register a server**, press **Check**, and enable it.

## Health

`GET /healthz` returns `200 {"status":"ok","db":"ok"}`, or `503` with the error when Postgres
is unreachable or slow (2 s timeout). The Docker healthcheck uses it.

## Layout

```
g5api/openapi.yaml      G5API spec (source of truth for the client)
drizzle/                committed SQL migrations
scripts/migrate.js      runtime migrator used by the container
src/env.ts              env var declarations (validated with zod at startup)
src/lib/server/db/      Drizzle schema + client
src/lib/server/auth/    G5API session check, profile sync, guards
src/lib/server/lobby/   lobby service (locking + versioning), pure rules, join codes
src/lib/server/events/  Postgres LISTEN/NOTIFY → SSE fan-out
src/lib/server/draft/   captain draft engine + random split (pure)
src/lib/server/maps/    map pool, screenshots, fixed-map rules
src/lib/server/veto/    map veto engine (pure, data-driven sequences)
src/lib/server/g5api/   generated G5API types + the only client (task g5:gen)
src/lib/server/health/  health check logic
e2e/                    Playwright specs (sign in through the mock G5API)
tests/support/          test database + E2E seed helpers
src/routes/healthz/     health endpoint
```
