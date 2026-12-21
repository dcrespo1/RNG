## List of things to change/fix

- Pressing the 'Copy invite link' button in a Lobby (or any other copy button), nothing gets copied to the clipboard. This was tested from endeavouros linux with chromium and firefox browsers.
  - Firefox console message, "Uncaught (in promise) TypeError: can't access property "writeText", navigator.clipboard is undefined
    Immutable 2
    12.B8ABJMRI.js:8:10454"
  - Chromium console message, "12.B8ABJMRI.js:8 Uncaught (in promise) TypeError: Cannot read properties of undefined (reading 'writeText')
    at HTMLButtonElement.un (12.B8ABJMRI.js:8:10480)
    at HTMLDivElement.Pi (O86FEFzg.js:1:32993)
    12.B8ABJMRI.js:8 Uncaught (in promise) TypeError: Cannot read properties of undefined (reading 'writeText')
    at HTMLButtonElement.un (12.B8ABJMRI.js:8:10480)
    at HTMLDivElement.Pi (O86FEFzg.js:1:32993)
    12.B8ABJMRI.js:8 Uncaught (in promise) TypeError: Cannot read properties of undefined (reading 'writeText')
    at HTMLButtonElement.un (12.B8ABJMRI.js:8:10480)
    at HTMLDivElement.Pi (O86FEFzg.js:1:32993)
    12.B8ABJMRI.js:8 Uncaught (in promise) TypeError: Cannot read properties of undefined (reading 'writeText')
    at HTMLButtonElement.un (12.B8ABJMRI.js:8:10480)
    at HTMLDivElement.Pi (O86FEFzg.js:1:32993)
    un @ 12.B8ABJMRI.js:8
    Pi @ O86FEFzg.js:1"
  - **Fixed (2026-12-20):** browsers only provide `navigator.clipboard` on https or localhost, so on a plain-http address it is undefined. The copy buttons now fall back to the older copy method, and if that fails too they show the text in a box to copy by hand.

- You can add game servers, enable/disable them, but you cannot remove game servers. Add ability for site admins to remove servers (add a confirmation pop-up if removing).
  - **Fixed (2026-12-20):** each server on /admin/servers has a Delete button (servers your G5API account manages: deleted in G5API and RNG) or a Remove button (someone else's server, or one G5API no longer has: RNG stops offering it). Both ask for confirmation.
  - **Fixed again (2026-12-20):** your own servers showed "Remove … it belongs to p00pjr". G5API's server list leaves out the owner id for anyone who isn't a G5API admin, even on their own servers, so RNG never recognised you as the owner. RNG now takes ownership from G5API's "my servers" list. Servers that aren't yours no longer have a button at all (the "hidden servers" section is gone); only a server G5API has already deleted can be removed from RNG.

- You can add the same game server (idential ipv4 + port) multiple times. This shouldn't be allowed.
  - **Fixed (2026-12-20):** registering, or editing a server to, an address (host + port) that is already registered is refused, naming the existing server.
  - **Fixed again (2026-12-20):** the first check missed servers owned by another G5API account, because G5API hides their address from non-admins. RNG now remembers every server's address itself and also treats a host name and its IP as the same server. A different port on the same IP is still allowed (one machine can run several CS2 servers).

- Server marked on the website as 'In use', even though it doesn't appear to be in use. Manually connected to server and made sure match was ended (.endmatch command to MatchZy plugin). Tried toggling disable/enable on the 'Servers' page; the server still shows as in use. Restarted cs2 server, and it's still shown as 'in use'. Added it again as a separate server, and it seems to work fine now (still showing the original server entry as 'in use'.
  - Not sure what caused this. With the server added, again, I simulated a BO3 match, and after it was completed, the server now shows as 'free', again. The only idea I have for now is that _maybe_ the server before had a match started but was left for several hours without actually starting the match.
  - Update: It seems that if an admin, in-server, issues the Matchzy command ".endmatch" during a match, the website keeps the game status showing 'in use'.
  - **Fixed (2026-12-20):** G5API only frees a server when the plugin reports the end of the series, or when the match is cancelled in G5API. `.endmatch` (on some MatchZy versions) and a match that never starts never report it, so the match stays open in G5API and the server stays "in use" forever. Servers marked in use now have a **Free** button on /admin/servers: it cancels the open G5API match on that server (needs the match's owner or a G5API admin).

- Allow-list page: Site admins can add other users to the allow list (with or without site-admin perms), but once they're added the properties of a user cannot be updated without removing and re-adding the user to the allow-list. Change this so that user properties can be updated (e.g. steamid64 change, note change, toggle site-admin permission).
  - **Fixed (2026-12-20):** each row has an Edit button: SteamID64, note and site admin can be changed in place. Changing the SteamID64 signs the old account out. You can't change your own SteamID64 or admin flag, or demote the last site admin.

- Any user must authenticate a second time, if they want to be able to see the status of available Game servers. After authenticating the first time to the site, if they join a lobby, the Game servers section of the page shows a message, "Connect to G5API to see which servers are free (the lobby admin needs it to launch)" with a button to "Connect to G5API". Not sure the best way to resolve this, but I think that the end-users probably don't need to see this and should only have to authenticate
  once. Need to come up with ideas on how to resolve this.
  - **Fixed (2026-12-20, option 1):** the lobby's Game servers panel no longer needs a G5API sign-in. RNG reads G5API's public match list and shows a server as in use while a match on it is still open. Only the lobby admin connects to G5API, on the launch screen, because the match is created as their G5API account.

- Want to pass the team names which are defined in the lobby to the actual team names in the server.
  - **Fixed (2026-12-20, second pass):** the name box only saved on Enter or the small Rename button, so a typed name could stay in the browser only; it now saves as soon as you leave the box and shows "Saved". Chosen names are also kept on the lobby, so a reset, re-roll or player leaving no longer throws them away.
  - **Checked (2026-12-20):** RNG already sends the lobby's team names (G5API team name → match config → MatchZy `mp_teamname_1/2`). MatchZy drops every character except letters, digits, spaces, `_` and `-`, so RNG now applies the same filter and falls back to Team A / Team B if nothing is left. If you saw different names in-game, note what the lobby showed and what the server showed.

- Current Wingman maps: de_cbble, de_inferno, de_nuke, de_overpass, de_vertigo, de_debris, de_eldorado, de_poseidon
  - **Done (2026-12-20):** seeded for new installs; migration 0008 updates existing databases (adds missing maps, sets the Wingman pool to this list).

- Current 5v5 maps: de_cbble, de_inferno, de_mirage, de_dust2, de_anubis, de_nuke, de_cache, de_vertigo, de_ancient, de_train, de_overpass, cs_office, cs_italy
  - **Done (2026-12-20):** all 13 are in the map pool. The 5v5 veto needs exactly 7 active maps, so the 7 that were active stay active and the new ones are added inactive: pick the active 7 at /admin/maps.

- Maps page: a Save all button after enabling/disabling several maps.
  - **Done (2026-12-20):** changed rows are marked "Unsaved", and a bar at the bottom shows how many changes are pending and the pool sizes (warning when the 5v5 pool isn't 7), with **Save all** and **Discard**. Save all saves every change at once, or none if one is invalid.
