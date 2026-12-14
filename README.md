# RNG

CS2 lobby and match-setup app for an allow-listed group of friends. Sign in with Steam,
share a lobby code, set up teams and maps, and hand the match to
[G5API](https://github.com/phlexplexico/G5API), which configures the server.

Full spec and build rules: [`CLAUDE.md`](./CLAUDE.md).

## Stack

SvelteKit 3 (Svelte 5, adapter-node) · Tailwind 4 · PostgreSQL 17 + Drizzle · Vitest · Playwright ·
Docker Compose · [Task](https://taskfile.dev)

## Quick start (everything in Docker)

```sh
docker compose up --build        # app on http://localhost:3000, Postgres on :5432
curl localhost:3000/healthz      # {"status":"ok","db":"ok"}
```

The container applies pending migrations on start.

### Signing in

Sign-in is Steam OpenID only and invite-only. Put your SteamID64 in `ADMIN_STEAM_IDS` (in `.env`)
before the first boot: while the allow-list is empty, those IDs are seeded as site admins. Then add
friends at **/admin/allowlist**, and manage the map pool at **/admin/maps**.

Map screenshots and emblems are imported automatically from
[cs2-map-icons](https://github.com/MurkyYT/cs2-map-icons) (assets © Valve) and stored in Postgres,
so pages never load them from GitHub. Set `MAP_IMAGE_IMPORT=off` for offline use; site admins can
also upload their own screenshot per map. Set `STEAM_API_KEY` to show persona names and avatars.

Mock G5API (generated from `g5api/openapi.yaml` by Prism, on http://localhost:4010):

```sh
docker compose --profile mock up
```

## Local development

Requires Node 24+, Docker, and Task.

```sh
task setup        # npm ci + .env from .env.example
task db:up        # Postgres only
task db:migrate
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
| `task up`          | Full stack in Docker                         |

First-time E2E setup: `npx playwright install --with-deps chromium`. On WSL/Linux without
sudo for `--with-deps`, run `sudo npx playwright install-deps chromium` once.

## G5API

The app creates teams and matches in [G5API](https://github.com/phlexplexico/G5API) as one
dedicated service account. Set `G5API_URL` (including its path prefix, e.g. `https://localhost/api`),
`G5API_USER_ID` and `G5API_API_KEY` in `.env`, and optionally `G5V_URL` for match links. Make the
account a G5API admin (or make your servers public) so it can see them, then enable the servers
lobbies may use at **/admin/servers**.

Without a real G5API, `task mock` runs a Prism mock generated from `g5api/openapi.yaml` on
port 4010. `task g5:gen` regenerates the client types after the spec changes; CI fails when they
drift (`task g5:check`).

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
src/lib/server/auth/    Steam OpenID verifier, sessions, allow-list, guards
src/lib/server/lobby/   lobby service (locking + versioning), pure rules, join codes
src/lib/server/events/  Postgres LISTEN/NOTIFY → SSE fan-out
src/lib/server/draft/   captain draft engine + random split (pure)
src/lib/server/maps/    map pool, screenshots, fixed-map rules
src/lib/server/veto/    map veto engine (pure, data-driven sequences)
src/lib/server/g5api/   generated G5API types + the only client (task g5:gen)
src/lib/server/health/  health check logic
e2e/                    Playwright specs (sign in via the test-only Steam stub)
tests/support/          test database + E2E seed helpers
src/routes/healthz/     health endpoint
```
