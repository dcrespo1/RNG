# RNG full stack

Everything needed to run RNG for real, in one compose project (`rng-stack`):

| Service    | What it is                                                       | Reachable from outside |
| ---------- | ---------------------------------------------------------------- | ---------------------- |
| `rng`      | This app, built from the repo                                    | via the proxy, at `/`  |
| `postgres` | RNG's database                                                   | no                     |
| `g5api`    | [G5API](https://github.com/phlexplexico/G5API) 2.3.1.1 (ghcr)    | via the proxy, `/api`  |
| `mariadb`  | G5API's database                                                 | no                     |
| `redis`    | G5API's sessions                                                 | no                     |
| `proxy`    | nginx on port 8080 (local), or `swag` with TLS for a real domain | yes                    |

G5V (G5API's usual web front end) is not part of the stack and is never used: RNG replaces it.

## How it fits together

- **One hostname.** RNG is served at `/` and G5API at `/api` on the same host. Members connect
  RNG to G5API by signing into G5API with Steam ("Connect to G5API"); G5API's session cookie is
  then sent to RNG too, and RNG forwards it on its own calls to G5API. That only works when both
  share a hostname. RNG holds no G5API API key.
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

- Docker with Compose v2.
- A **Steam Web API key**: https://steamcommunity.com/dev/apikey (any domain name will do in
  the form). RNG uses it for names and avatars, G5API for its Steam sign-in.
- The **SteamID64s** of RNG's site admins (17 digits, `7656119…`; https://steamid.io finds them).
- One or more **CS2 servers with MatchZy** (section 6), or set those up later.

## 2. Choose `PUBLIC_URL`

| Setup                                      | `PUBLIC_URL`                          |
| ------------------------------------------ | ------------------------------------- |
| Trying it out on this machine only         | `http://localhost:8080`               |
| Testing with a real CS2 server on your LAN | `http://<this machine's LAN IP>:8080` |
| Production (SWAG, section 8)               | `https://<your domain>`               |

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
  and members have to connect to G5API again afterwards.

## 3. Configure

```sh
cp stack/.env.example stack/.env
chmod 600 stack/.env
```

Fill in `stack/.env`. It is git-ignored. Generate each secret with `openssl rand -hex 16`.

| Variable                | What to put                                                                                                                                                                                                                |
| ----------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `PUBLIC_URL`            | From section 2. No trailing slash.                                                                                                                                                                                         |
| `STEAM_API_KEY`         | Your Steam Web API key.                                                                                                                                                                                                    |
| `ADMIN_STEAM_IDS`       | RNG site admins, comma-separated. They are **only seeded when RNG's allow-list is empty** (first boot). After that, manage people at `/admin/allowlist`.                                                                   |
| `G5API_SUPERADMINS`     | Defaults to `ADMIN_STEAM_IDS` when empty. A G5API super admin can edit, check and delete every server, not just their own. G5API re-applies this list at every Steam sign-in.                                              |
| `G5API_ADMINS`          | Usually empty. G5API admins can see all servers but not use private ones.                                                                                                                                                  |
| `POSTGRES_PASSWORD`     | Secret. Only applied when the database is first created.                                                                                                                                                                   |
| `MARIADB_PASSWORD`      | Secret. Only applied when the database is first created.                                                                                                                                                                   |
| `MARIADB_ROOT_PASSWORD` | Secret. Only applied when the database is first created.                                                                                                                                                                   |
| `REDIS_PASSWORD`        | Secret.                                                                                                                                                                                                                    |
| `G5API_DBKEY`           | **Exactly 32 characters** (`openssl rand -hex 16` gives that). G5API encrypts RCON passwords and API keys with it. **Never change it after servers are registered**: G5API couldn't decrypt their RCON passwords any more. |
| `G5API_SESSION_SECRET`  | Secret. Signs G5API's session cookies; changing it signs everyone out of G5API.                                                                                                                                            |
| `MAP_IMAGE_IMPORT`      | `on` downloads map screenshots from GitHub at boot; `off` skips it.                                                                                                                                                        |
| `TEST_PLAYERS`          | `on` shows "Fill empty slots with test players" to lobby admins, who then pick and vote for them in the draft and veto, so one person can try a whole lobby. Leave `off` for real games.                                   |
| `SWAG_*`, `TZ`          | Only for SWAG (section 8).                                                                                                                                                                                                 |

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

1. Open `PUBLIC_URL` and **Sign in through Steam** with an `ADMIN_STEAM_IDS` account.
2. Add your friends' SteamID64s at **/admin/allowlist**. Only listed accounts can sign into RNG.
3. Check the map pool at **/admin/maps**. It is seeded with the Active Duty maps, plus a guessed
   Wingman list.

## 6. Prepare each CS2 server

For each CS2 dedicated server:

1. Install [Metamod:Source](https://www.sourcemm.net/),
   [CounterStrikeSharp](https://docs.cssharp.dev/) and
   [MatchZy](https://shobhit-pathak.github.io/MatchZy/), following MatchZy's install guide.
2. Set an RCON password in the server's config, e.g. `rcon_password "<long random string>"`.
3. Make sure the network lets both sides reach each other:
   - **From the Docker host to the server:** its game port over **TCP**, which RCON uses (e.g.
     `27015/tcp`). G5API checks and loads matches over RCON.
   - **From the server to `PUBLIC_URL`** (HTTP/HTTPS). MatchZy downloads the match config and
     posts events, demos and backups there.
   - **Players to the server:** the game port, as usual.

Nothing else needs configuring in MatchZy. Each match config sets its event, demo and backup
URLs, and the Authorization header for them.

## 7. Connect RNG to G5API and register servers

1. In RNG go to **Servers** (site admins only) and press **Connect to G5API**. You sign into
   G5API with the **same Steam account** and come back. The G5API sign-in lasts 24 hours.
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

4. After changing `PUBLIC_URL`, every member has to **Connect to G5API** again. Servers already
   registered keep working.

`stack/swag/default.conf` is the same routing as `stack/nginx/default.conf` (including the
`/api` lockdown), plus TLS and an HTTP → HTTPS redirect. With HTTPS, RNG's session cookie is
`Secure`.

## Day to day

```sh
c="docker compose -f stack/docker-compose.yml"
$c ps                         # status
$c logs -f rng g5api          # logs
git pull && $c up -d --build  # update RNG
$c down                       # stop (data is kept)
```

- **Data** is in Docker volumes:
  - `pgdata`: RNG's allow-list, maps, screenshots and lobby history
  - `mariadb`: G5API's teams, matches, servers and stats
  - `g5api-public`: demos and match backups
  - `redis`: G5API sign-ins

  Back up the first three, plus `stack/.env`. For example:

  ```sh
  $c exec -T postgres pg_dump -U rng rng > rng.sql
  $c exec -T mariadb sh -c 'mariadb-dump -uroot -p"$MYSQL_ROOT_PASSWORD" get5' > g5api.sql
  ```

- **Updating G5API:** the image is pinned to `2.3.1.1`, the version `g5api/openapi.yaml`
  describes. Bump both together, then run `task g5:gen` and the tests.
- **Starting over:** `$c down -v` deletes **all** data, both databases included.

## Troubleshooting

| Symptom                                                                    | Cause / fix                                                                                                                                        |
| -------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------- |
| Steam shows **Access Denied** (edgesuite.net reference) on sign-in         | `PUBLIC_URL` is bare `http://localhost`, `127.0.0.1` or `https://localhost`. Use a port or a LAN IP (section 2).                                   |
| "Wrong Steam account" after Connect to G5API                               | The browser is signed into G5API as another Steam account. Use the sign-out link on that page, then connect again with the account you use in RNG. |
| "G5API sign-in didn't complete" / back on RNG's home page after connecting | The Steam sign-in was cancelled or failed. Try again. If it keeps happening, check `$c logs g5api`.                                                |
| G5API container restarting, `ECONNREFUSED` to mariadb in its logs          | MariaDB wasn't ready. The healthcheck normally prevents this; check `$c logs mariadb`.                                                             |
| Server **Check** says Offline                                              | G5API can't reach the server's RCON (TCP game port) from the Docker host, or the RCON password is wrong.                                           |
| The match is created but the server never loads it                         | The CS2 server can't reach `PUBLIC_URL/api/matches/<id>/config` (localhost `PUBLIC_URL`, firewall, WSL2 networking), or MatchZy isn't installed.   |
| No live scores or match end in G5API                                       | The server can't reach `PUBLIC_URL/api/v2`.                                                                                                        |
| Launch screen says no server is free                                       | No server is enabled at **/admin/servers**, or all enabled ones are in use in G5API.                                                               |
| Everyone is asked to Connect to G5API again                                | G5API sign-ins last 24 hours, and changing `G5API_SESSION_SECRET` or `PUBLIC_URL` also ends them.                                                  |
