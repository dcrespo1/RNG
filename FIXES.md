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

- You can add game servers, enable/disable them, but you cannot remove game servers. Add ability for site admins to remove servers (add a confirmation pop-up if removing).

- You can add the same game server (idential ipv4 + port) multiple times. This shouldn't be allowed.

- Server marked on the website as 'In use', even though it doesn't appear to be in use. Manually connected to server and made sure match was ended (.endmatch command to MatchZy plugin). Tried toggling disable/enable on the 'Servers' page; the server still shows as in use. Restarted cs2 server, and it's still shown as 'in use'. Added it again as a separate server, and it seems to work fine now (still showing the original server entry as 'in use'.
  - Not sure what caused this. With the server added, again, I simulated a BO3 match, and after it was completed, the server now shows as 'free', again. The only idea I have for now is that *maybe* the server before had a match started but was left for several hours without actually starting the match.
  - Update: It seems that if an admin, in-server, issues the Matchzy command ".endmatch" during a match, the website keeps the game status showing 'in use'.

- Allow-list page: Site admins can add other users to the allow list (with or without site-admin perms), but once they're added the properties of a user cannot be updated without removing and re-adding the user to the allow-list. Change this so that user properties can be updated (e.g. steamid64 change, note change, toggle site-admin permission).

- Any user must authenticate a second time, if they want to be able to see the status of available Game servers. After authenticating the first time to the site, if they join a lobby, the Game servers section of the page shows a message, "Connect to G5API to see which servers are free (the lobby admin needs it to launch)" with a button to "Connect to G5API". Not sure the best way to resolve this, but I think that the end-users probably don't need to see this and should only have to authenticate
  once. Need to come up with ideas on how to resolve this.

- Want to pass the team names which are defined in the lobby to the actual team names in the server.

- Current Wingman maps: de_cbble, de_inferno, de_nuke, de_overpass, de_vertigo, de_debris, de_eldorado, de_poseidon

- Current 5v5 maps: de_cbble, de_inferno, de_mirage, de_dust2, de_anubis, de_nuke, de_cache, de_vertigo, de_ancient, de_train, de_overpass, cs_office, cs_italy
