# RNG full stack

Everything needed to run RNG for real, in one compose project (`rng-stack`):

| Service    | What it is                                                       | Reachable from outside |
| ---------- | ---------------------------------------------------------------- | ---------------------- |
| `rng`      | This app, built from the repo                                    | via the proxy, at `/`  |
| `postgres` | RNG's database                                                   | no                     |
| `g5api`    | [Our G5API fork](https://github.com/aflyingcougar/G5API), built  | via the proxy, `/api`  |
| `mariadb`  | G5API's database                                                 | no                     |
| `redis`    | G5API's sessions                                                 | no                     |
| `proxy`    | nginx on port 8080 (local), or `swag` with TLS for a real domain | yes                    |

G5V (G5API's usual web front end) is not part of the stack and is never used: RNG replaces it.

## How it fits together

- **One sign-in.** RNG has no accounts of its own: signing into RNG is signing into G5API with
  Steam. G5API decides who gets in ([Who can sign in](#who-can-sign-in)).
- **One hostname.** RNG is served at `/` and G5API at `/api` on the same host. G5API's session
  cookie is then sent to RNG too, and RNG forwards it on its own calls to G5API. That only works
  when both share a hostname. RNG holds no G5API API key.
- **RNG's server talks to G5API directly** at `http://g5api:3301` inside the compose network.
- **Outside the stack, `/api` is locked down** to what browsers and game servers need. Anything
  else under `/api` is a 404.
  - Browsers: `/api/auth/steam`, `/api/auth/steam/return` and `/api/logout`.
  - Game servers (MatchZy): `/api/matches/<id>/config`, `/api/v2`, `/api/v2/demo` and
    `/api/v2/backup`.
- **Game servers run [MatchZy](https://shobhit-pathak.github.io/MatchZy/).** G5API loads each
  match onto the server over RCON. MatchZy then downloads the match config from `PUBLIC_URL/api`
  and posts events, demos and backups back to it.

So `PUBLIC_URL` has to be reachable by three things: the players' browsers, the CS2 servers
(HTTP), and Steam's sign-in redirect. G5API in turn has to reach each CS2 server's RCON port.

## 1. Prerequisites

- Docker with Compose v2. The first start builds RNG and G5API from source, so it needs access
  to GitHub and the npm registry.
- A **Steam Web API key**: https://steamcommunity.com/dev/apikey (any domain name will do in
  the form). G5API uses it for its Steam sign-in.
- The **SteamID64s** of your members and RNG's site admins (17 digits, `7656119…`;
  https://steamid.io finds them).
- One or more **CS2 servers with MatchZy** (section 6), or set those up later.

## 2. Choose `PUBLIC_URL`

| Setup                                                                               | `PUBLIC_URL`                          |
| ----------------------------------------------------------------------------------- | ------------------------------------- |
| Trying it out on this machine only                                                  | `http://localhost:8080`               |
| Testing with a real CS2 server on your LAN                                          | `http://<this machine's LAN IP>:8080` |
| Production (SWAG, section 8)                                                        | `https://<your domain>`               |
| Behind your own proxy ([guide](#deploying-from-another-repo-behind-your-own-proxy)) | `https://<your domain>`               |

- Plain `http://localhost` (port 80), `http://127.0.0.1` and `https://localhost` don't work.
  Steam's edge answers its sign-in with **403 "Access Denied"** for those addresses. With a port
  (`:8080`) or a LAN IP it's fine.
- `http://localhost:8080` only works for a browser on this machine. A CS2 server can't download
  match configs from it, so launches would fail on the server side.
- **WSL2:** the WSL VM's IP isn't on your LAN. Use the Windows machine's LAN IP, and either turn
  on mirrored networking (`networkingMode=mirrored` in `.wslconfig`) or forward the port:
  `netsh interface portproxy add v4tov4 listenport=8080 connectport=8080 connectaddress=<WSL IP>`.
  Also allow port 8080 through Windows Firewall.
- `PUBLIC_URL` can't be changed casually later. Every sign-in and launch URL is built from it,
  and members have to sign in again afterwards.

## 3. Configure

```sh
cp stack/.env.example stack/.env
chmod 600 stack/.env
```

Fill in `stack/.env`. It is git-ignored. Generate each secret with `openssl rand -hex 16`.

| Variable                  | What to put                                                                                                                                                                                                                |
| ------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `PUBLIC_URL`              | From section 2. No trailing slash.                                                                                                                                                                                         |
| `STEAM_API_KEY`           | Your Steam Web API key.                                                                                                                                                                                                    |
| `G5API_ALLOWED_STEAM_IDS` | Members, comma-separated SteamID64s with no spaces. The line has to be there; left empty, only admins can sign in. See [Who can sign in](#who-can-sign-in).                                                                |
| `G5API_SUPERADMINS`       | RNG's site admins, comma-separated with no spaces. **Required.** They are G5API super admins: they manage **/admin/maps** and **/admin/servers**, and can edit, check and delete every server.                             |
| `G5API_ADMINS`            | Usually empty. G5API admins can sign in and see all servers, but aren't RNG site admins.                                                                                                                                   |
| `POSTGRES_PASSWORD`       | Secret. Only applied when the database is first created.                                                                                                                                                                   |
| `MARIADB_PASSWORD`        | Secret. Only applied when the database is first created.                                                                                                                                                                   |
| `MARIADB_ROOT_PASSWORD`   | Secret. Only applied when the database is first created.                                                                                                                                                                   |
| `REDIS_PASSWORD`          | Secret.                                                                                                                                                                                                                    |
| `G5API_DBKEY`             | **Exactly 32 characters** (`openssl rand -hex 16` gives that). G5API encrypts RCON passwords and API keys with it. **Never change it after servers are registered**: G5API couldn't decrypt their RCON passwords any more. |
| `G5API_SESSION_SECRET`    | Secret. Signs G5API's session cookies; changing it signs everyone out.                                                                                                                                                     |
| `MAP_IMAGE_IMPORT`        | `on` downloads map screenshots from GitHub at boot; `off` skips it.                                                                                                                                                        |
| `TEST_PLAYERS`            | `on` shows "Fill empty slots with test players" to lobby admins, who then pick and vote for them in the draft and veto, so one person can try a whole lobby. Leave `off` for real games.                                   |
| `SWAG_*`, `TZ`            | Only for SWAG (section 8).                                                                                                                                                                                                 |

Back up `stack/.env` somewhere safe. The database passwords and `G5API_DBKEY` can't be
recovered from the running stack.

## 4. Start

```sh
docker compose -f stack/docker-compose.yml up -d --build
docker compose -f stack/docker-compose.yml ps
```

On first start MariaDB initialises, then G5API runs its migrations (it waits for MariaDB's
healthcheck). Postgres and MariaDB should show `healthy`, and RNG becomes `healthy` once it
answers.

Check:

```sh
URL=http://localhost:8080   # your PUBLIC_URL
curl -s "$URL/healthz"                                        # {"status":"ok","db":"ok"}
curl -s -o /dev/null -w '%{http_code}\n' "$URL/api/auth/steam"  # 302 (to Steam)
curl -s -o /dev/null -w '%{http_code}\n' "$URL/api/servers"     # 404 (locked down)
```

## 5. First sign-in

1. Open `PUBLIC_URL` and **Sign in through Steam** with a `G5API_SUPERADMINS` account.
2. Check that your friends are in `G5API_ALLOWED_STEAM_IDS` ([Who can sign in](#who-can-sign-in)).
3. Check the map pool at **/admin/maps**. It is seeded with the Active Duty maps, plus a guessed
   Wingman list.

A sign-in lasts 24 hours.

## Who can sign in

G5API lets in the SteamID64s listed in `G5API_ALLOWED_STEAM_IDS`, `G5API_ADMINS` or
`G5API_SUPERADMINS` in `stack/.env`. Anyone else lands on RNG's "You're not on the list" page.

To add or remove someone, edit the lists (comma-separated, **no spaces**: after `a, b`, `b` gets
in but loses the admin role) and recreate G5API:

```sh
docker compose -f stack/docker-compose.yml up -d g5api
```

RNG answers 503 for the few seconds G5API takes to start.

- Someone removed from all three lists is signed out on their next request.
- Admin roles are assigned at sign-in. Someone who moves between lists but stays allowed keeps
  their old role for up to 24 hours, unless they sign out and in again.

## 6. Prepare each CS2 server

For each CS2 dedicated server:

1. Install [Metamod:Source](https://www.sourcemm.net/),
   [CounterStrikeSharp](https://docs.cssharp.dev/) and
   [MatchZy](https://shobhit-pathak.github.io/MatchZy/) **0.9.0 or newer**, following MatchZy's
   install guide. In older versions `.endmatch` doesn't tell G5API, so the server stays "in use"
   until a site admin presses **Free**.
2. Set an RCON password in the server's config, e.g. `rcon_password "<long random string>"`.
3. Make sure the network lets both sides reach each other:
   - **From the Docker host to the server:** its game port over **TCP**, which RCON uses (e.g.
     `27015/tcp`). G5API checks and loads matches over RCON.
   - **From the server to `PUBLIC_URL`** (HTTP/HTTPS). MatchZy downloads the match config and
     posts events, demos and backups there.
   - **Players to the server:** the game port, as usual.

Check that the server reaches `PUBLIC_URL` by running this on the CS2 server itself (inside its
container, if it has one):

```sh
URL=https://<your domain>   # your PUBLIC_URL
curl -sS "$URL/healthz"                      # {"status":"ok","db":"ok"}
curl -sS "$URL/api/matches/999999/config"    # JSON: "No match found."
```

An HTML 404 from the last one means the request didn't reach G5API.

Nothing else needs configuring in MatchZy. Each match config sets its event, demo and backup
URLs, and the Authorization header for them. To get demos, GOTV has to be on (`tv_enable 1`).

## 7. Register servers

1. In RNG go to **Servers** (site admins only).
2. **Register a server**. Enter:
   - a name
   - the address (IP or hostname, without the port) and the port
   - the RCON password (it goes only to G5API, which stores it encrypted)
   - optionally the GOTV port

   RNG registers the server in G5API as **public**, owned by your G5API account, so every member
   can launch on it.

3. Press **Check**. It should show **Online**. Offline means G5API couldn't reach RCON: check the
   address, port, password and firewall. Needs update means the CS2 server is out of date.
4. Make sure the server is **Enabled**. "Offer it to lobbies" in the registration form does this.
   Only enabled servers are offered when launching.

## 8. Production: SWAG and TLS

Production needs a domain whose DNS points at this host (or Cloudflare/DNS validation).

1. In `stack/docker-compose.yml`:
   - comment out the `proxy` service
   - uncomment the `swag` service
   - uncomment the `swag-config:` volume at the bottom
2. In `stack/.env`:
   - set `PUBLIC_URL=https://<your domain>` and `SWAG_URL=<your domain>`
   - set `SWAG_EMAIL`
   - choose a validation method:
     - `SWAG_VALIDATION=http` needs ports 80 and 443 reachable from the internet
     - `dns` needs `SWAG_DNSPLUGIN` and credentials in SWAG's `dns-conf` (see the
       [SWAG docs](https://docs.linuxserver.io/general/swag/))
3. Start it again:

   ```sh
   docker compose -f stack/docker-compose.yml up -d --build
   ```

   Then follow SWAG getting its certificate with
   `docker compose -f stack/docker-compose.yml logs -f swag`.

4. After changing `PUBLIC_URL`, every member has to sign in again. Servers already registered
   keep working.

`stack/swag/default.conf` is the same routing as `stack/nginx/default.conf` (including the
`/api` lockdown), plus TLS and an HTTP → HTTPS redirect. It also marks G5API's session cookie,
which is RNG's sign-in, `Secure`.

## Deploying from another repo, behind your own proxy

For running the stack from your own infrastructure repo (a templated compose file, say) behind a
reverse proxy that already terminates TLS. This replaces sections 4 and 8; the rest of this guide
still applies.

This repo provides the RNG image, the reference compose file and the routing rules. Your
infrastructure repo holds the hostname, TLS, secrets, firewall rules and backups.

### What to copy

Take both files from the same version tag as the image you deploy:

- **`stack/docker-compose.yml`** is the reference for your template. Change these:
  - `rng`: replace `build: ..` with `image: ghcr.io/dcrespo1/rng:<version>`. Use a version tag
    rather than `latest`. `v0.0.1` is too old: it predates the G5API sign-in.
  - `g5api`: keep `build:` with the pinned commit. Compose builds it from GitHub, so the Docker
    host needs access to GitHub, Docker Hub and the npm registry.
  - Leave out the commented SWAG service.
- **`stack/nginx/default.conf`**, unchanged. Keep the `proxy` service even though you have your own
  proxy: it is the only published port, and it keeps the rest of G5API's API inside the Docker
  network.

The variables are the ones in [section 3](#3-configure), without `SWAG_*`. Set
`PUBLIC_URL=https://<your domain>`. Keep these in your secret store: `STEAM_API_KEY`,
`POSTGRES_PASSWORD`, `MARIADB_PASSWORD`, `MARIADB_ROOT_PASSWORD`, `REDIS_PASSWORD`, `G5API_DBKEY` and
`G5API_SESSION_SECRET`. Generate each one once and reuse it on every deploy: a changed `G5API_DBKEY`
makes the stored RCON passwords unreadable, and the databases keep the passwords they were created
with.

### Your proxy

Forward the whole hostname to the stack. For nginx:

```nginx
server {
    listen 443 ssl;
    server_name <your domain>;
    # ssl_certificate and ssl_certificate_key as for your other sites

    # Demo uploads from the game servers.
    client_max_body_size 1g;

    location / {
        proxy_pass http://<docker host>:8080;
        proxy_http_version 1.1;
        proxy_set_header Connection "";
        proxy_set_header Host $host;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        # Makes the stack mark the sign-in cookie Secure.
        proxy_set_header X-Forwarded-Proto https;
        proxy_read_timeout 300s;
    }
}
```

### Network

| From        | To                             | Why                                  |
| ----------- | ------------------------------ | ------------------------------------ |
| Your proxy  | Docker host, TCP 8080          | All web traffic                      |
| Players     | Your proxy, TCP 443            | RNG and the Steam sign-in            |
| CS2 server  | Your proxy, TCP 443            | Match config, events, demos, backups |
| Docker host | CS2 server, game port over TCP | RCON                                 |
| Players     | CS2 server, game port over UDP | Playing                              |

- The hop from your proxy to port 8080 is plain HTTP and carries sign-in cookies, so allow only your
  proxy to reach it. Ports published by Docker bypass `ufw` and similar host firewalls: filter
  between the VLANs, or publish on one address (`<ip>:8080:80`).
- The CS2 server must resolve your domain to an address it can reach (on a home network, usually
  split DNS or hairpin NAT) and trust its certificate. Check from the CS2 server:
  `curl https://<your domain>/healthz`.

### Check

With `URL=https://<your domain>`, the checks in [section 4](#4-start) apply. The sign-in cookie
should also be `Secure`:

```sh
curl -si "$URL/api/auth/steam" | grep -i '^set-cookie'   # ... Secure; SameSite=Lax
```

## Upgrading from RNG's own allow-list

For a stack whose members are managed at `/admin/allowlist`. That list moves into `stack/.env`.
Starting this version runs a migration that **permanently drops RNG's allow-list and session
tables, notes included**, so export the list first. Do the steps in this order.

1. **Before you `git pull`**, with the old stack running, back up Postgres and print the list:

   ```sh
   c="docker compose -f stack/docker-compose.yml"
   $c exec -T postgres pg_dump -U rng rng > rng-before-upgrade.sql

   # Site admins, for G5API_SUPERADMINS
   $c exec -T postgres psql -U rng rng -At -c "SELECT string_agg(steam_id, ',' ORDER BY steam_id) FROM allowed_users WHERE is_admin"

   # Everyone else, for G5API_ALLOWED_STEAM_IDS (an empty line means there is nobody else)
   $c exec -T postgres psql -U rng rng -At -c "SELECT string_agg(steam_id, ',' ORDER BY steam_id) FROM allowed_users WHERE NOT is_admin"

   # Who is who, to keep for reference: SteamID64|site admin|note
   $c exec -T postgres psql -U rng rng -At -c "SELECT steam_id, is_admin, note FROM allowed_users ORDER BY is_admin DESC, steam_id"
   ```

   If you have already pulled, Compose refuses these until the two variables exist. Prefix each
   `docker compose` command with `G5API_ALLOWED_STEAM_IDS= G5API_SUPERADMINS=x`, and don't run
   `up`.

2. Edit `stack/.env`: set `G5API_SUPERADMINS` and `G5API_ALLOWED_STEAM_IDS` to the first two
   lines (keeping any super admins already there), and remove `ADMIN_STEAM_IDS`.
3. Pull and start. The proxy needs a restart to read its changed config (`swag` if you use it):

   ```sh
   git pull
   $c up -d --build
   $c restart proxy
   ```

4. Everyone signs in again.

## Day to day

```sh
c="docker compose -f stack/docker-compose.yml"
$c ps                         # status
$c logs -f rng g5api          # logs
git pull && $c up -d --build  # update RNG and G5API
$c restart proxy              # apply a changed proxy config (or: restart swag)
$c up -d g5api                # apply a change to who can sign in
$c down                       # stop (data is kept)
```

- **Data** is in Docker volumes:
  - `pgdata`: RNG's maps, screenshots, member profiles and lobby history
  - `mariadb`: G5API's teams, matches, servers and stats
  - `g5api-public`: demos and match backups
  - `redis`: sign-ins

  Back up the first three, plus `stack/.env`. For example:

  ```sh
  $c exec -T postgres pg_dump -U rng rng > rng.sql
  $c exec -T mariadb sh -c 'mariadb-dump -uroot -p"$MYSQL_ROOT_PASSWORD" get5' > g5api.sql
  ```

- **Updating G5API:** the stack builds [our fork](https://github.com/aflyingcougar/G5API) at
  commit `3caf1458615b22b71c5b55cef7358f047d463ccd` (upstream 2.3.1.1 plus the allowlist and
  auth fixes). To update, change the commit in `stack/docker-compose.yml` and run
  `$c up -d --build`. `g5api/openapi.yaml` describes 2.3.1.1: if the API changes, update the
  spec too, then run `task g5:gen` and the tests.
- **Starting over:** `$c down -v` deletes **all** data, both databases included.

## Troubleshooting

| Symptom                                                            | Cause / fix                                                                                                                                            |
| ------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Steam shows **Access Denied** (edgesuite.net reference) on sign-in | `PUBLIC_URL` is bare `http://localhost`, `127.0.0.1` or `https://localhost`. Use a port or a LAN IP (section 2).                                       |
| "G5API sign-in didn't complete" after signing in                   | The Steam sign-in was cancelled or failed. Try again. If it keeps happening, check `$c logs g5api`.                                                    |
| "You're not on the list"                                           | Add the SteamID64 to `G5API_ALLOWED_STEAM_IDS` and run `$c up -d g5api` ([Who can sign in](#who-can-sign-in)).                                         |
| Everyone gets **503**                                              | RNG can't reach G5API, so nobody can use it. Check `$c ps` and `$c logs g5api mariadb redis`.                                                          |
| G5API container restarting, `ECONNREFUSED` to mariadb in its logs  | MariaDB wasn't ready. The healthcheck normally prevents this; check `$c logs mariadb`.                                                                 |
| Server **Check** says Offline                                      | G5API can't reach the server's RCON (TCP game port) from the Docker host, or the RCON password is wrong.                                               |
| The match is created but the server never loads it                 | The CS2 server can't reach `PUBLIC_URL/api/matches/<id>/config` (localhost `PUBLIC_URL`, firewall, WSL2 networking), or MatchZy isn't installed.       |
| RNG says "Launched" but the server stays on its old map            | Same causes: G5API can report success when the match didn't load. Run the two `curl` checks in section 6, and look for `LoadMatch` in the CS2 console. |
| The server stays "in use" after `.endmatch`                        | MatchZy is older than 0.9.0. Press **Free** at **/admin/servers**, and update MatchZy.                                                                 |
| No demos                                                           | GOTV is off. Set `tv_enable 1` in the CS2 server's config and restart it.                                                                              |
| No live scores or match end in G5API                               | The server can't reach `PUBLIC_URL/api/v2`.                                                                                                            |
| Launch screen says no server is free                               | No server is enabled at **/admin/servers**, or all enabled ones are in use in G5API.                                                                   |
| Everyone has to sign in again                                      | Sign-ins last 24 hours, and changing `G5API_SESSION_SECRET` or `PUBLIC_URL` also ends them.                                                            |
