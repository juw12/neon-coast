# Neon Coast

[Play in your browser](https://juw12.github.io/neon-coast/) · [Download the offline build](https://github.com/juw12/neon-coast/raw/refs/heads/main/NeonCoast.html)

![Four stars at night: the police helicopter and its searchlight](docs/night-helicopter.jpg)

| | | |
|---|---|---|
| ![Sol Beach and the Sol Wheel at dusk](docs/sol-wheel.jpg) | ![Meridian at night](docs/night-city.jpg) | ![Road arrows on the way to a job](docs/dusk-drive.jpg) |
| ![Rolling up to a cab fare](docs/cab-fare.jpg) | ![The whole island on M](docs/whole-map.jpg) | ![Sol Beach by day with the Coastliner airship](docs/day-beach.jpg) |
| ![A painted wall on Sol Beach](docs/mural.jpg) | ![The city from the Sol Wheel ride](docs/wheel-ride.jpg) | ![The Rustport dock: the apron, containers and gantry cranes](docs/rustport-quay.jpg) |
| ![Meridian crowns at dusk](docs/meridian-crowns.jpg) | ![Sol Beach hotels with balconies](docs/beach-balconies.jpg) | Screenshots are taken from the running game by `test/smoke.py` and `test/city_shots.py`. |

An original single-player 3D island sandbox in one HTML file: steal cars, run jobs, drive a cab, buy
property, outrun the police. Not a Rockstar product or mod; no Grand Theft Auto installation or assets needed.

On a phone or tablet, open the [play link](https://juw12.github.io/neon-coast/) in Safari or Chrome: the
game switches to touch controls by itself, landscape or upright (see [On a phone](#on-a-phone-or-tablet)).

On a desktop, open NeonCoast.html in Chrome or Edge with WebGL. No server, network, installer or account
needed. Choose New Game or Continue. Walk up to a car and press F. Drive with WASD; Space is the handbrake
and Shift the nitro.
Follow the arrows on the road to the yellow J marker for the first of six jobs. Press M for the whole map
and P to pause. Progress is stored in your browser, so use the same browser and file location to resume.

## Batam (a second map, not released yet)

The island of Batam from OpenStreetMap, at 1:1, as a second map: the **Batam map** button on the start
screen, or `NeonCoast.html#batam`. The city of the game is unchanged. Eight paid runs lead round its real
places (see Paid runs below); there is no story and no police yet. It is on the branch `agent/batam-map`
and is not in the installed web app (`index.html`, `sw.js`)
until it has been played.

- **Data, nothing drawn by hand.** Roads, coast, water, land use, buildings, districts and places are
  OpenStreetMap, through the Overpass API. Heights are SRTM 1 arc second (about 30 m).
  `tools/batam_import.py` packs them: 102.7 MB downloaded, 2.14 MB as a map block, 1.22 MB deflated,
  1.63 MB as text inside the HTML. `NeonCoast.html` grows from 935 KB to 2,703 KB: 1,587 KB of map and about 180 KB of code (30 KB of it is how the car drives, below).
  Credits: © OpenStreetMap contributors (ODbL), on the start screen; heights NASA SRTM.
- **What is in the block:** 4,807 km of road (75,343 pieces, 942 road names), 154 coast rings (425 km² of
  Batam itself), 3,334 land-use shapes, 123,585 buildings, 55 kelurahan and 12 kecamatan with their names,
  heights every 60 m.
- **Scale 1:1.** A metre in the game is a metre on the island, so nothing is moved to fit. Batam Centre
  ferry terminal to the Barelang bridge is 20.7 km and takes 24 game minutes at 50 km/h.
- **In squares of 256 m around the player**: 7 x 7 on a computer, 5 x 5 on a phone. The island is never
  drawn at once.
- **Left-hand traffic**, and more motorbikes than cars.
- **Stage 1** (Batam Centre, Nagoya, Jodoh, Harbour Bay, Batu Ampar): buildings keep their true outline
  where it is not a plain rectangle. **The rest of the island**: real roads, coast, land use, and buildings
  as boxes of the right size and turn. **Stage 2** is done as far as its landmarks (the airport, the
  Barelang bridge, the shipyards); Sekupang, Batu Aji, Muka Kuning and Nongsa are still "the rest".
- **Eight landmarks** at their OpenStreetMap positions: the Barelang bridge, the WELCOME TO BATAM sign,
  Masjid Agung, Dataran Engku Putri, Batam Centre ferry terminal, Hang Nadim airport, Batu Ampar port and
  the Tanjung Uncang shipyards. District, road and public place names are the real ones. Malls are
  listed under invented names; no shop or brand is named.

The pass line is `test/batam.py`, six checks. Measured on GitHub's Macs, five runs on 2026-12-08, every
run the same verdict; the numbers are those of the last one, with the spread of the five in brackets:

| | check | result |
|---|---|---|
| 1 | 200 random road points within 15 m of the OpenStreetMap road | **pass**: 200 of 200, worst 0.87 m, median 0.11 m (worst of the five runs 1.02 m) |
| 2 | every landmark within 25 m of its OpenStreetMap position | **pass**: bridge 1.7 m, sign, mosque, square, ferry terminal 0.0 m, airport 0.1 m, port 0.0 m, shipyards 14.8 m |
| 3 | ferry terminal to the Barelang bridge on roads only, keeping left, inside the map | **pass**: arrived on the bridge, 20.7 km in 24.1 game minutes with traffic on; of 4,334 samples none outside the map, none with the middle of the car off the tarmac, none right of the centre line, none against a one-way road |
| 4 | frame rate on an emulated phone no lower than the build before | **pass**: 190 fps against 170 (the five runs: 125/105, 132/131, 185/159, 144/111, 190/170) |
| 5 | ten unlabelled screenshots, a separate judge names 8 of 10 | **not run**: no judge has seen them |
| 6 | opens and plays with the network off | **pass**: no request outside the file, no error |

What these numbers do not say:

- Checks 1 and 2 measure the game against the raw OpenStreetMap coordinates (the test projects them itself).
  They do not measure OpenStreetMap against the ground.
- OpenStreetMap has no object named for Batu Ampar port or for the Tanjung Uncang shipyards. Their
  positions are worked out from it (the port's industrial area; the shipyard marker lies about 630 m
  inland of the yards, and the model stands 14.8 m from it).
- Check 3: in 10 or 11 samples of each run a corner of the car was over the edge of the tarmac, and the car
  ended with 63 to 100 of 100 health (bumps with traffic). The planned way is 21.44 km: its last 742 m are
  the turn at the far end of the bridge and the way back on the other carriageway, which the game does not
  ask for, because the trip ends 22 m from the bridge's position. Up to there the car passed within 12 m of
  every 5 m of the plan.
- Check 4 runs with Chrome's frame cap off on a Mac with a graphics card. No real phone has run this map.
- Check 5: this computer was over its load limit all day, so no second assistant was started on it, and
  GitHub Models, tried as a judge on GitHub's computers, answered every request with the two letters "OK".
  The ten pictures of each run are kept with the run. The answers are a closed set of eight, and the
  picture of the sign shows its own words.
- Of 123,585 buildings 184 have a number of floors in OpenStreetMap; the heights of the others are
  guessed from their kind and size. The landmark models are simple shapes from published descriptions.
  Flyovers are flat, a bridge deck is raised only over water and the height of its arch is made up.
- Known rough edges: far buildings pop in, building a square can cost a frame and shots pass through
  Batam's buildings. The sea is still a wall you cannot see for anybody on foot and for traffic; a car
  you drive goes in and sinks (below).
- The numbers in the table are from before the car got its new driving (next part). With it, the same
  six checks were measured three more times: checks 1, 2, 3 and 6 passed every time (the drive now takes
  26.6 to 27.5 game minutes at 45 to 47 km/h, because the car brakes for corners as a real one has to;
  none of 4,795 to 4,955 samples outside the map, off the tarmac, right of the centre line or against a
  one-way road), and check 4 passed twice (206 fps against 188, 135 against 114) and **failed once**
  (108 against 121). Whether that one was a busy shared Mac or the new driving is not known.

### An app you can come back to: Continue, an account, installing it

The order was "make this an app also and can resume like have sign in too". Three things were missing on
the Batam map: every start was on foot at the ferry terminal at half past nine, whatever you had been
doing; a save lived in one browser on one device; and the map had no address at all, so it could not be
installed (the address of the released game serves the city only).

**Install it.** Open <https://neon-coast-batam.pages.dev/> on the phone or the PC. It is a preview address
for this branch, a copy of `NeonCoast.html` byte for byte that starts on the Batam map.

- Android, or Chrome and Edge on a PC: the start screen shows **Install the app** where the browser offers
  it; otherwise the browser's menu, *Install app* or *Add to Home screen*.
- iPhone and iPad: Share, then *Add to Home Screen*.
- After that first visit the icon opens the game full screen with no network.

**Continue.** The Batam map notes where you are every 5 seconds of play, when you pause and when the page
is put away: the spot, what you sit in and its paint, the time of day and the destination you chose. The
start screen then says **Continue · <the road you stopped on>** (or "near" a district where the road has
no name) and, beside it, **Start at the ferry terminal**.

- In a vehicle you are back in it, same paint, same heading. Noted more than 12 m off the tarmac, it is
  put on the left of the nearest road.
- On foot you are back on foot, and a red motorbike waits at the kerb.
- Your own destination is set again with its route. Traffic and walkers are new ones.
- A paid run that was in progress is not brought back with its clock: the runs are offered again.
- A save that is broken, or a spot with no road within 300 m, is never offered: the game starts plainly.
- The city map is unchanged (it keeps cash, jobs and property and starts at Sol Beach).

**Sign in (optional).** The **Sign in** button on the start screen: a name (3 to 64 characters) and a
password (8 or more), then **Create account**. A recovery code (`XXXX-XXXX-XXXX-XXXX`) is shown once; write
it down, because no e-mail is asked and it is the only way back in ("Lost the password?"). On the other
device: the same name and password, **Sign in**, and Continue is where the first device stopped, with its
cash.

- The save is sent when you pause or leave (within 1.5 s) and every 60 s of play, and fetched when the
  game opens. **Sync now**, **Sign out** (the save stays on the device) and **Delete account** are in the
  same box.
- **Two devices at once (run 16).** When both played since they last agreed, nothing either did is
  dropped: cash and counts are what the other device has plus what this one earned or spent since;
  records and story progress keep the better figure; packages, sightings, jumps and property found or
  bought on either are kept; the spot, the vehicle and the hour stay with the device being played. One
  thing is paid twice: the same property or tune-up bought on both in between. When only one device
  played, its save is taken whole as before. When you sign in to an account that already has a save, the
  account's wins and what the device had is kept aside (`neon-coast-before-sync-<map>` in the browser's
  storage). Picture quality, sound and the steering kind stay with the device.
- **A save whose answer was lost (run 16).** A save can reach the server while its answer never reaches
  the device: the phone goes into a pocket, the tab is closed. Before the fix that save was added a second
  time on opening the game again ($700 where $550 was earned). Every save that leaves is now noted on the
  device with a name; a copy of the account that names it was built on it. Cases A33 to A36 of
  `test/account_logic.mjs` fail on the code before and pass now.
- **The server cannot read a save (run 16).** The device turns the password into two keys (PBKDF2-SHA256,
  600,000 rounds, salted with the name, 512 bits): one signs in, the other never leaves the device and
  wraps the key of the saves. Saves are locked with AES-256-GCM before they are sent. The recovery code is
  made on the device too and wraps the same key, so "Lost the password?" still opens the saves. The
  server stores a salted hash of the sign-in key, the two wrapped keys and saves it cannot open. An
  account from before is locked the first time it signs in, and gets a new recovery code.
- **Change password** is in the same box: the password of now and a new one. The other devices are signed
  out and ask for the new one; the recovery code stays.
- The server is a Cloudflare Worker on the free plan (`server/`,
  <https://neon-coast-sync.juwenmondial.workers.dev>). Limits: 1,500 saves a day for an account, 200,000
  characters a save, 5 new accounts an hour from one address, 10 tries at a password in 15 minutes.
- Without an account the game is what it was: one file, offline, and it asks the network for nothing
  (at the released address alone the page also loads the Pro pass of juw12.github.io, see the limits).
- With no network a signed-in game says so, plays from the save on the device and sends it later. A
  server that does not answer is given up after 9 s.

`test/batam_resume.py` holds the built game to this in real Chrome, on a GitHub Mac, with the same worker
running on that computer on an empty store. Run 48111877067 (`6a9059c`): **11 of 11 on the first attempt**;
before the browser, `server/test_server.mjs` 23 of 23 and `test/account_logic.mjs` 20 of 20.

Run 16 (`e004b94`, run 48211045437): **14 of 14 on the first attempt** (R12 to R14 new), after
`server/test_server.mjs` 31 of 31 and `test/account_logic.mjs` 36 of 36. The run before it (48207425930,
`88790da`) needed three attempts: 13 of 14 (a tap that waited 30 s after a reload), 11 of 14 (the account
not asked within 30 s after a reload), 14 of 14. Since then a stop prints what each open page showed and
closes the pages it left running, and a request's nine seconds no longer end while the page itself stood
still.

Why they stopped (run 17). On GitHub's Macs 6 of 11 attempts stopped, always at one of the same two
reloads (the phone's in R10, the PC's in R12); in the full run 48213621204 all three attempts did (13, 13
and 11 of 14). In run 48218784735 a stopped page said what it held: one key, the one the suite itself
writes on every load. The account was gone, and so was the game's own save, written 8 s before; the page
had asked the server nothing in between, nothing had signed it out, the browser had refused no key, and no
line of the game removes that save. The browser had handed the reloaded page an empty store. Each device
of the suite was a private window of one browser, which keeps what a page stores in memory only. A known
Chromium fault reads like it (issue 329953477, private-window data cleared while tabs are open); that it
is this one is not proven. The suite now gives each device a browser with a profile of its own on the
disk, as a person's browser has (`NEON_PRIVATE=1` runs the old way); no check or limit changed. With it:
**14 of 14 on the first attempt**, alone (run 48220976164) and in the full run of the merged commit
(48222862137), where the old way had stopped three times of three. Two runs do not show the stops are
gone for good. On a computer without a graphics card the suite still fails for its slowness (Ubuntu, run
48217522780: 11 of 14 twice, R2, R9 and R10, then out of its hour).

`test/live_app.py` (L1 to L9) is the same idea where it is live: the preview address and the sync server
on the internet, in real Chrome and in WebKit 27.2 (Safari's engine, Playwright's build on a GitHub Mac),
with an account that is made for the check and deleted by it. Run 48212389350 (`e4790c3`): **9 of 9**,
and again **9 of 9** on the build with `main` merged in (2,850,271 bytes, run 48223194383; the table is
of the first of the two).

| check | measured on the live address and server |
| --- | --- |
| L1 the address | 2,849,843 bytes served, the build byte for byte; opens `/batam/#batam` in 9.1 s; 0 requests to the sync server before signing in |
| L2 an account in Chrome | signed up in 1.2 s; the server holds 564 characters of kind `e2e1`, no JSON, no cash, no spot; the password is in 0 requests; 0 requests to another address |
| L3 Continue in Chrome | stopped 7,450 m from the start; saved 1.8 s after the pause; the page opened again: Continue 0.00 m from the spot, $521, 35 frames in 1.5 s |
| L4 WebKit as an iPhone 13 | touch on; signs in in 1.0 s; Continue 0.02 m from where the PC last stopped, $521, 78 frames in 1.5 s |
| L5 WebKit plays on | a sedan 7,887 m further, +$50; Chrome opened again: Continue 0.05 m from WebKit's spot, $571 |
| L6 Install, Chrome as a Pixel 7 | the manifest, three icons; with an offer to install (made by the check) the button shows, 52 points high, asks once and goes; Chrome's own list of what stops installing: `in-incognito` only |
| L7 Chrome phone, network off | after one visit the app's address opens, Continue 0.00 m from the spot, 42 frames in 1.5 s |
| L8 WebKit, network off | still signed in, Continue 0.00 m from the spot with $571, 80 frames in 1.5 s |
| L9 delete account | from the dialog; the old session and the password get 401; the device keeps $571 |

The first try (run 48211395140) read 7 of 9, and both fails were the check's own spots: L3 asked for
1,000 m from the start at the Welcome to Batam sign, which is nearer, and L4 measured from the PC's first
pause while the account held its second (5.12 m apart). The PC now stops at the port and L4 measures from
the save the account holds; the 3 m limit is the same. Seen on the way and not looked into: a motorbike
with nobody steering moved 1.30 m in about three seconds at the port.

| check | measured |
|---|---|
| R1 a browser that never saw the game | no Continue, "Drive Batam", "Sign in"; 0 requests leave the file; the start screen fits 1280 x 720 |
| R2 the note | 5.03 and 5.02 s of game time between notes (limit 6); on pause 0.04 m from the motorbike, hour 19.74, to Ocarina, on Jalan Laksamana Bintan, which is the road the map has there |
| R3 reload, Continue | "Continue · Jalan Laksamana Bintan"; the same motorbike, same paint, 0.01 m from the note (limit 3), heading 0.000 rad off, hour 19.75 (noted 19.74), Ocarina still set with 5.53 km of route, 56 vehicles and 46 walkers around, 3,151 m from the ferry terminal (a plain start: 6 m) |
| R4 stopped on foot | "Continue · near Batam Centre" (the road there has no name); back on foot 0.05 m from the spot, the red motorbike 3.8 m away |
| R5 the other button | "Start at the ferry terminal" starts 0.00 m from the first start, cash kept; 0 requests in all of R1 to R5 |
| R6 seven saves that are wrong | 7 of 7 start the game: a word, figures that are no numbers, a million kilometres away and a spot in the sea give a plain start; a vehicle the game does not have, a car 100 m off the road and an hour of 99 give Continue on a road |
| R7 an account, typed | 35 keys typed (w, a, s, d among them), the game took 0 of them; the password is in 0 of 3 requests and not in the storage; 0 requests anywhere but the sync server; the server holds version 1; after +$111 and a pause it had $1,088 1.5 s later |
| R8 a phone signs in | before: no Continue, $200; after: Continue, $1,088, a motorbike of the PC's paint 0.00 m from where the PC stopped, hour 15.26 on both, Ocarina |
| R9 the phone plays on | 7,887 m further in a sedan, +$50; the PC, on its pause screen all the while, is opened again: Continue in a sedan 0.01 m from the phone's spot, $1,138 on the PC and on the server |
| R10 when things go wrong | a server that never answers: the start button is back after 7.8 s (limit 12), "No network: playing from the save on this device.", the game plays; a wrong password: "Wrong name or password."; signing out keeps the save; the box fits a 390 x 844 phone, lowest button 44 points |
| R12 two devices drive at once (run 16) | both began with $200; the PC earned $300 at the Welcome to Batam sign, the phone $70 at the port 7,887 m away: 1 save refused, 1 merge, $570 on the phone, on the server and on the PC opened again; the phone stayed 0.0 m from where it stood |
| R13 the server cannot read a save (run 16) | 798 characters of kind `e2e1`; of 9 requests by the two devices 0 show the password, the recovery code, the word money, a spot or the key; a third device with the code typed in small letters and a new password gets $570 and a new code |
| R14 change password (run 16) | a wrong password of now is refused; the right one changes it in 2 requests, a password in 0 of them; the box fits 390 x 844; on a fourth device the old password is refused and the new one opens $570 |
| R11 the preview folder as an app | the game in it is the build byte for byte; the start page opens the Batam map; the manifest says "Neon Coast Batam", four icons load; after one visit, network off and server stopped, the app's address opens, says "Continue · Pelabuhan Batu Ampar" and puts the player 0.00 m from where he stopped; 0 requests elsewhere |

How it got there, because four runs before it were red:

- Run 48092681967 (the first build): 4 of 10, three times. R7 found a real fault: a pause right after a
  save did not send it. Fixed; case A19 of `test/account_logic.mjs` fails on the code before and passes now.
  R2 and R3 failed on the check's own spot (the Great Mosque is 530 m from the ferry terminal, the check
  asks for 1,000).
- Run 48096138870: GitHub had no Mac for 15 minutes and gave the job up.
- Run 48099463049: 10 of 11 twice. R3 asked for five vehicles at the Batu Ampar port, whose service roads
  carry no traffic in the game, in play either: the check's own spot again. The spot is now chosen by a
  rule (the named main road nearest the terminal among those at least 3 km away) and no limit was changed.
  One attempt in three stopped on a click that waited 30 s; the job now keeps the browser's frame cap.
  The run's own output showed a fault no check asked about: Continue named the road of the place before.
  Fixed (the note looks the road up at its own spot), and R2, R3, R4 and R11 now hold the button to the map.
- Run 48100995473, a Windows computer without a graphics card: 2 of 11, three times, each stop a page that
  had not loaded in 30 s. With four times the patience (`NEON_PATIENCE=4`, run 48113737830) the same
  computer read 9 of 11, then 6 of 11, and ran out of its hour in the third attempt; the stops were waits
  of 120 s and 240 s for the account, R3 failed once. This suite needs the Mac.

The live server was called 14 times from the build PC with the app's origin (sign up, save, sign in from
a second session, read the same save back, an old save refused, delete, sign-in refused after deleting;
another origin gets no permission). The preview address was fetched after the last deploy: the game there
is `NeonCoast.html` byte for byte (2,829,052 bytes), the manifest, the service worker and four icons answer.

A council of three judges scored fact sheets against `hone/rubric-batam-app.md`, written before anything
was built: **4.2 before, 7.0 after** (7.0, 7.0 and 6.8; coming back 7, signing in 7, an app 7, proof 7).
7 is the rubric's "built and measured"; everything above it needs the points below.

What these numbers do not say:

- Nobody has played, installed or signed in: not Juwen, not on a real phone. Every figure is a script in
  a headless Chrome on a GitHub Mac.
- The older suites, on the commit with `main` merged in (`2def899`, 2,850,271 bytes), run 48222862137 on
  GitHub's Macs: every required job green, 23 of 29 in all. The pass line 5 of 6 on its second attempt,
  check 5 not run as before: 200 of 200 road points within 15 m (worst 0.89 m), every landmark within
  25 m (worst 14.8 m), the drive arrived 21 m from the bridge after 20.7 km, 0 requests outside the file,
  and check 4 at 142 fps on the emulated phone against 116 for `main`. In its first attempt check 4 read
  114 against 124 and failed: of the eight times that check is written down for this branch it failed
  two, and the single runs behind these two medians went from 73 to 159 fps on the same Mac. Resume 14
  of 14, place search, physics, paid runs, touch, smoke, city, harbor, pace, havoc, radio, thrill, chase
  and gates green. Red and not required: chase, gates, smoke and touch of the old release v2.1.0 (they
  check what 2.2 added) and two suites on the slow computer, below.
- `thrill` on the slow computer read 33 of 34 in runs 48059570669, 48213621204 and 48222862137, three
  attempts each: "seen for only 4 s, the same getaway pays $60" was paid $70. Explained in run 17, and it
  was the check, not the game: its stopwatch drops what a
  frame takes over 0.1 s, while the game owes that time to the next frame. Without a graphics card the
  stopwatch ran at 0.90 to 0.94 of the game's clock (the 13 s of hiding read 11.70 to 12.19 s), so the
  cruiser ordered for 4.2 s stayed about 4.6 s and the game paid what its rule gives for that. The check
  now times the cruiser by the game's clock, as `test/chase.py` does, with the same $60 expected: 34 of
  34 on the first attempt on the slow computer, on the Mac and for v2.1.0 (run 48224330397; the hiding
  reads 13.0 s on all three).
- `havoc` on the slow computer (not a required job) read 46 of 47 again, three attempts: a bin hit at
  15 m/s left the car 0.95 of its speed where the check asks for more than 0.96. On the Mac the same
  suite passed. The check reads the speed one frame after the hit, and a frame there is up to six steps
  of coasting; that this is the whole 0.01 is likely and not measured.
- The browser's own offer to install was never seen: a browser without a window offers nothing, so L6
  makes the offer itself. WebKit here is Playwright's build on a Mac, not Safari on an iPhone.
- Two devices: the same property or tune-up bought on both between two saves is paid twice. Two tabs of
  one browser on the same map are not coordinated.
- No e-mail. With the password and the recovery code both lost, nobody can open the saves, the server
  included. Turning the password into keys takes about twice as long as in run 15 (512 bits).
- Run 16 was not scored by the council: the judges of run 15 were another chat's, and a score given by
  the builder is not one. The 7.0 above is run 15's.
- A private window can hand a page an empty store after a reload (seen in the test rig, above). To a
  person that would be the device's save and sign-in gone; with an account, signing in brings the save
  back. Not seen in a browser with a profile.
- The Pro pass. `main` loads `https://juw12.github.io/pro/pro.js` with a script tag at the end of the
  game. A tag is fetched wherever the file is opened, so the merged file asked the network for something
  (pass line check 6: 1 request outside the file, run 48213040413). `main` is merged in here, and the
  page adds that script itself, only at `https://juw12.github.io`, where the game is released and where
  the pass is kept; as a file or at any other address it asks for nothing. `test/pro_line.mjs`, in the
  build job: 9 of 9 here, 6 of 9 on `main`'s file. No browser has opened the released address with this
  build: that is after a merge. The preview address shows no Pro link.
- The free plan of Cloudflare has daily limits; the worker also answers a page opened as a file (origin
  "null"), because that is how the one-file game is played.
- No APK, no Windows program, no store. The released address still serves the city only.

### Where to? Finding a place on the Batam map

The order was "batam i wanna go ocarina, so hard to use, fix this, also have bug". Two things were wrong.

- **Ocarina was not in the game.** The importer dropped everything OpenStreetMap tags as `tourism`, and
  the 820 places it did keep were shown nowhere: the only way to set a destination was a click on a
  600-pixel picture of the island at 57 m a pixel.
- **The bug** (found by reading the code; Juwen did not say which bug he meant): M opens the map and lets
  the mouse go, and letting the mouse go was what opened the pause menu. So on a desktop with the mouse
  captured, M shut the map into the pause menu. No check had seen it, because a headless browser never
  holds the mouse unless a check makes it.

Now: **M, type a name, Enter.** The route is drawn and the map closes. Esc closes it without choosing,
the arrow keys pick a row, a click on the map still sets a point. While the map is open the world waits
(no clock, no traffic, no driving) and nothing typed reaches the car. On a phone: tap the round map, then
a row of the list (beside the map held sideways, below it held upright; rows are 46 points or taller);
the keyboard comes up only if the box is tapped.

- **2,104 names**: 942 roads, 506 mosques, 245 areas (housing estates and kampungs), 130 other places of
  worship, 113 districts, 59 parks, 36 malls (under invented names), 23 ferry terminals, 22 hospitals,
  17 sights, 8 landmarks, 3 universities. A sight is what OpenStreetMap calls a viewpoint, picnic site,
  attraction, museum, zoo, camp site or beach, with businesses kept out by a word list. Ocarina is
  node 703856231, a viewpoint and picnic site, 0.09 m from its OpenStreetMap position.
- **What was chosen before comes first** (five are kept in Batam's own save).
- **A slip of the finger still finds it**: okarina, ocarnia, barellang, nagoyya, "hang nadin". One slip in
  a word of 4 to 6 letters, two from 7, and only when nothing matches as typed; the list then says
  "No place is called that. The nearest names:".
- **A word for a kind lists that kind, nearest first**: mosque or masjid, hospital or rumah sakit, mall,
  park or taman, sight or wisata, ferry, campus, district or kelurahan, landmark, housing or kampung.
- **With nothing typed**: the earlier choices, then landmarks and sights nearest first, then the nearest
  places. From the ferry terminal Ocarina is row 6 (it was row 10, one scroll down).
- The list alone is rewritten with `python tools/batam_import.py --offline --places` (about 20 s, no
  download). `NeonCoast.html` went from 2,767,474 to 2,784,052 bytes for the names and the panel, and
  from 2,794,259 to 2,798,715 for the second round (the paid runs came in between).

`test/batam_map.py`, twelve checks in the built game on GitHub's Macs. M1 to M8 as measured in run
48070920322 (8 of 8 on the first attempt, no console errors):

| check | measured |
|---|---|
| M1 the places against OpenStreetMap | 17 of 17 sights within 25 m, the worst 1.28 m; Ocarina 0.09 m off and row 1 for "ocarina" and for "oca" |
| M2 the map stays open | with the map shut, letting the mouse go pauses the game (the control); with the map open the game stays in play, the cursor is in the box, 39 rows |
| M3 nine keys to a route | M, "ocarina", Enter: map shut, game in play, a route of 4.01 km that ends 55.7 m from Ocarina's OpenStreetMap position (limit 80) |
| M4 typing drives nothing | w, a, s, d, f, m typed: the box holds "wasdfm", the car moved 0.00 m |
| M5 the world waits | 1 s with the accelerator down and the map open: 0.000 m, 0.000 s on the clock; then 15.6 m in 2 s |
| M6 Esc | closes the map, the game stays in play |
| M7 a phone held both ways | 844 x 390 and 390 x 844 both fit, rows 46 points or taller |
| M8 the drive | from the ferry terminal a scripted driver arrived 62 m from Ocarina's OpenStreetMap position: 4.03 km in 7.0 game minutes (35 km/h) with traffic on, 0 of 1,251 samples off the map, off land or off the tarmac, car health 100 of 100 |

M9 to M12 and the taller list on an upright phone (the second round): 12 of 12 on the first attempt in run 48079609792 (commit `07453a1`), no console errors. The run before it (48074825198) failed M10 and M11 three times, and the fault was the check's: its page function took the list of words apart and asked the game about one letter. The check was corrected, its limits were not changed, and the game was not changed between the two runs.

| check | measured |
|---|---|
| M9 the earlier choice | before a choice the first row is the ferry terminal; after Ocarina was chosen once it is Ocarina, marked "Earlier", and the save holds it |
| M10 a slip of the finger | 7 of 7 gave the place that was meant as the first row: okarina, ocarnia, ocrina, occarina, barellang, nagoyya, "hang nadin"; the control "zzzzzz" gives nothing; "okarina" typed in the box and Enter sets Ocarina |
| M11 a word for a kind | 9 of 9 words list only that kind, nearest first: mosque and masjid (the nearest 0.4 km off), hospital and rumah sakit (3.4 km), mall (0.1 km), park and taman (0.2 km), sight (0.2 km), ferry (0.1 km) |
| M12 off the route | the car set down 838 m from its route to Ocarina: after 1.1 s a new route begins 1.1 m from the car (5.94 km) and still leads to Ocarina |
| M7 again, the phone | upright the list is 344 points high (it was 200) with 5 rows in view, sideways 4; with nothing typed and nothing chosen before, Ocarina is row 6 from the ferry terminal, so still one scroll down on both |

A council of three judges scored fact sheets of before and after against `hone/rubric-batam-whereto.md`:
4.45 before, 7.0 after the first round, 7.35 after the second (finding a place 8, getting there 7,
nothing in the way 7, proof 7; the three judges gave 7.0, 7.35 and 7.7). The rubric was written after the
first round was built and before any judge saw it, which is weaker than a rubric frozen first. What the
judges still ask for is below: a person using it, the hang explained, a route that ends at a way in.

What these numbers do not say:

- Nobody has used it. Every check is a script in a headless browser; whether it is now easy is Juwen's call.
- The browser that showed "Not Responding" on his PC is not explained. The route search takes 8 ms on
  average and 92 ms at worst over 200 pairs of places, so it is not the search; the PC was over its load
  limit that evening and Teams hung on it too. That is a guess, not a finding.
- A place is its OpenStreetMap position and the route ends on the nearest road: 56 m short for Ocarina.
  OpenStreetMap has no entrance for these places and none was invented. Two of 1,162 places have no road
  within reach and 21 have no route from the ferry terminal.
- Some of OpenStreetMap's road names are really shop names. They are listed as they are.
- No fast travel: the name sets a route and you drive it.

### Paid runs on the Batam map

Eight jobs in a ring, each starting where the one before ended, so a player who keeps going is led once
round the island: ferry terminal, Engku Putri square, Great Mosque, the WELCOME TO BATAM sign, Batu Ampar
port, Hang Nadim airport, the Barelang bridge, the Tanjung Uncang shipyards and back to the ferry terminal
(`src/03i-batam-jobs.js`).

- **How a run starts.** Sit in a car or on a motorbike within 26 m of the start. The grey car at the ferry
  terminal stands a few metres from the first one, so the first run starts when you get in. With no destination of your
  own, the blue arrows lead to the next start. A green **$** on both maps marks the start of the run on
  offer, or the end of the run under way.
- **Clock and pay** come from the length of the way the map plans: the clock is that length at 11 m/s
  (40 km/h) plus 30 s, the pay is $50 plus $60 a km, rounded to $10. Arriving with 30% of the clock left
  pays 25% more. Out of time, or dead: no pay, and the same run is offered again at its start.
- **Measured** (run 48070920322, a GitHub Mac, 2026-12-08): the eight ways are 1.08, 1.08, 0.73, 10.5,
  22.2, 29.2, 20.3 and 25.0 km, 110.2 km in all; they pay $110, $110, $90, $680, $1,380, $1,800, $1,270 and
  $1,550, and the longest allows 44 min 44 s. The two long halves of the ring are long because the island is
  at 1:1: airport to the Barelang bridge is 29 km of real road.
- **Your own destination wins.** A place you click on the map or find by name is never taken away: no run
  starts while one is set, a run under way keeps its clock but the arrows stay on your place, and they go
  back to the job once you are there.
- **Kept**: the cash and the number of runs done, in Batam's own save. The pause menu shows both.

The checks are `test/batam_jobs.py`, seven gates in the built game on a GitHub Mac (J1 to J7: the offer on
foot, the start with its clock and pay, the pay with the bonus, out of time and late, the ring of eight, a
reload with nothing logged, your own destination left alone): 7 of 7 on the first attempt. What they do
**not** show: the checks seat the car at each end instead of driving there, so **no run has been driven
against its clock**, by a person or by the scripted driver. Whether 40 km/h plus 30 s is fair in traffic,
and whether $1,800 for one run sits right beside $110 for another, is a guess until somebody plays it.
There is still no police, no story and nothing to spend the cash on on this map, and a run makes no sound
of its own.

### The look on the Batam map (run 16)

The question was why the game cannot look like Meng To's Tideworks. Nothing in the engine stops it. Tideworks
is one authored route: car bodies lofted from sections, shop fronts that are modelled, materials that mirror
their surroundings, one grade over the picture. Neon Coast had flat materials and cars made of a dozen boxes,
spread over a whole island. The look test above brought that method to one street of the city. This run brings
the parts of it that travel to the Batam map, and to every car:

- **All seven kinds of car have a shaped body** (it was the Ravager alone): Tidal, City Cab with its lit sign,
  Patrol Cruiser with black doors and a light bar that flashes, Vanta GT with a wing, Ravager, Brawler with a
  load bed and bigger wheels, Hauler with a tall back and a rear window. Each is one surface from measured
  heights and widths down the car (`LOOK_CARS` in `src/01b-look.js`), 7,654 to 10,198 triangles above the
  wheels, with glass, door seams, lamps, bumpers, mirrors and handles on it.
- **On the island the sky is a light source**: paint, glass and chrome mirror a small copy of the sky that is
  made again as the clock moves. The paint is a clear-coated metal. The film grade lies over the picture.
- **The glass of the island's buildings mirrors the sky by day**: windows and shop fronts are blue at noon
  and orange at dusk. After dark the mirror fades out and the lit rooms show, as they did before.
- **The ground near the car has grain**: the island's ground is painted at one dot a metre, which is a smear
  beside a car. A sheet of grain that repeats every 4 m and patches that repeat every 32 m are multiplied
  into it. Far away nothing changes.
- **It is on when you open the Batam map.** `NeonCoast.html?look=0#batam` is the map without it. A phone (a
  finger for a pointer) does not get it. In the city it is still off unless the address has `?look=1`.
- The city's beach fronts, the wet road and the two extra lamps are not on the island: its roads go over hills
  and the mirror in the road is flat.

![The start of the Batam map without the look and with it](docs/batam-look-before-after.jpg)

![The other six kinds](docs/batam-look-cars.jpg)

![The glass of the buildings before and after, morning to night](docs/batam-look-glass.jpg)

![The ground before and after the grain](docs/batam-look-ground.jpg)

**Checked** (`python test/batam_look.py`, K1 to K6, real Chrome on a GitHub Mac, run 48205839709 at `4e4e417`,
first attempt): off with `?look=0` and on a phone; on with nothing in the address; seven shaped kinds of the
right size; the car rolls under the island's vehicle model and a day of the clock passes; nothing logged and
nothing asked for outside the page; the frame rate with it on against off, same place, 33 vehicles in the
scene: 110 against 114 a second there (0.96), and 122 against 137 (0.89) in run 48203595996. The other Batam
suites ran with the look on and are green at `4e4e417`: pass line (run 48205687392), physics (48205704151),
place search (48205722159), paid runs (48205747148), resume (48205791502). The city's own look check
(`test/look.py`) is 5/5 in both runs, with every car in traffic shaped now: 65 against 88 frames a second (74%).

The glass (`4178951`) and the grain (`1e26e97`, made a quarter softer in `172c20e` after its first pictures read
as static on pale paving) each went through the same six checks, first attempt every time: runs 48209287559
and 48210426462 for the glass, 48212370346 and 48214335040 for the grain. K4 reads how much of a pane is
mirror: 0.72 at noon and at six in the evening, 0 at midnight. The frame rate with the look on against off in
those four runs: 0.69, 0.91, 0.85, 0.86. The spread is the GitHub Mac, not the game: the same build gave 0.69
and 0.91. With the glass in, the other Batam suites are green at `4178951`: pass line (48211901004), physics
(48211908967), place search (48211914628), resume (48211923343), paid runs (48211932612). At the head,
`172c20e`, the build check (48214340388) and physics (48214345504) are green; the other four were not run
again after the grain, which touches one material of the ground and nothing they read.

The city's suites ran once, at `4e4e417` (run 48205858197): every job for this build is green except two on
the slowed-down computer, havoc (a bin hit at 15 m/s keeps 0.95 to 0.96 of the speed, the line is more than
0.96) and thrill (a getaway seen for 4 s paid $70, the check wants $60). The same two checks failed before
this run at `9a9193d` (run 48063039901), with the look off. They are not fixed. The four jobs named v2.1.0
in that run are the old release, not this build.

**Not done, and not claimed.** People, the motorbike and everything that is not a car are as they were. The
island's walls, roofs and trees are still flat colour (the trees got a round crown in run 18), and the ground is still
painted at one dot a metre under its grain, so the edge between grass and paving is soft. No road on the
island mirrors anything. That is most of the picture and most of the distance to Tideworks. The frame rate on the ASUS (Arc 140V) is not measured: its processor was
at 100% and no browser was run on it. Nobody has scored this and nobody has played it. The shapes were drawn
before any browser saw them with `python tools/look_cars_sheet.py` (node, numpy, matplotlib).

### The street on the Batam map, and a score against GTA (run 18)

With the look on (a computer; not a phone, not `?look=0`) the island's roads of two lanes and more have
**street lamps**: a post and an arm every 40 m, on the kerb side of a one-way road and on alternate sides of a
two-way one, with light on the ground and at the head after dark. **Trees have a round crown on a trunk**, and
one tree in three in town is a **coconut palm**. On every device the shophouse rows wear twelve paints, six of
them the strong ones Batam's rows have. The look of run 16 (above) is merged into this branch.

![The Great Mosque before and now, the Barelang bridge, and a street at nine in the evening](docs/batam-street-dress.jpg)

**Checked** (run 48231079333 at `96ac9d4`, first attempt): `python test/batam_look.py` 7 of 7 with the new K7
(180 lamps, 250 round trees and 129 palms around the start; none with `?look=0`; lamp light 0 at noon, 0.34 at
six in the evening, 0.5 at nine; frame rate with the look on against off 0.90). Pass line 5 of 6 (check 4:
157 against 133 frames a second on the emulated phone, check 6: 0 requests, check 5 not run). Every other job
of this build is green except `havoc` on the slowed-down computer, as before.

**How close to GTA 6, judged by the builder at Juwen's order: about 5%.** The layout is the real Batam (every
road within 0.75 m of OpenStreetMap, eight landmarks within 15 m); what stands on it is flat-coloured blocks,
box people and no story on this map (the police came in run 19, below). The table with every part is in
`hone/refine_log.md` under run 18. It is an estimate by the one who built it. Nobody outside has judged, and nobody has played this build.

### The police on the Batam map (run 19)

Break the law on the island and the stars come up as they do in the city (`src/03j-batam-police.js`).

- **The rules are the city's:** five stars, more patrol cars with every star, officers who shoot from two
  stars, the helicopter at four, an arrest when you stand beside a patrol car, pay when you lose them
  ($150 at two stars).
- **They drive the real roads:** a patrol car joins on a road 85 to 215 m from you, the nearest of six
  places by road, and takes the shortest way to you over the road graph, on the left. Measured: 370 m of
  road for 157 m as the crow flies, at a standing player in 9.0 s, on tarmac in 99% of 168 samples of
  three chases, never in the water or inside a building.
- **Losing them:** 13 s out of their sight at two stars. The clock starts at their first sight of you,
  after 25 s at most, so stars also end where no patrol car can come.
- **Arrest and hospital:** you are set free at the nearest police station of OpenStreetMap (six on the
  island; three have no name there and are called "Police station, <ward>") for a fee, or patched up at
  the nearest hospital.
- **Batam only:** a bump with the traffic counts when you drove into it, not when you were hit; a walker
  waits at the kerb for a gap, also for a slow car that may be turning into the street, and keeps 12 m
  from the junctions; cruisers keep 7 m behind each other and do not ram at two stars (30 chases: 0 damage
  from ramming).
- **A quiet town:** now and then a patrol car answers a call, siren on, and is not after you. It gives way
  to your car: it does not turn across your lane or pull out in front of you when it can still stop.
- **The traffic gives way:** a driver about to cross another's line (a turn across the lane, a pull out of a
  side road) slows and stops short of it when the other goes first: your car before everyone, a siren before
  the traffic, the bigger road before the smaller, who drives on before who turns. One already in the line
  clears it, and the other brakes for it. Nobody waits more than 7 s. Before, the traffic had no such rule
  among itself: within 150 m of the car a motorbike ran into a van turning across it three or four times a
  drive, and a wrecked bike burns and blows up beside whoever passes. Measured over 12 and 14 recorded
  drives: knocks to the traffic 7.1 a drive -> 2.7, from crossing 3.5 -> 0.2, wrecks 3 -> 0.
- **The lawful drive stays lawful:** the scripted drive from the ferry terminal to the Barelang bridge
  picked up a star in 2 trips of 14 once the police were there (a walker stepping out round a corner, a
  patrol car turning across the lane). After the changes above: 0 of 73 (59 before the traffic's own
  rule, 14 with it). `test/batam_trips.py` is the recorder that measured it; clean trips do not prove a
  rare fault gone.

- **The traffic along a road (run 20):** a driver follows the one in front of it along its road, round a
  bend and onto the next road, two that run into one road at a fork take turns, and what stands in the lane
  with nobody driving it (a wreck, a bike without its rider, your parked car) is gone round, by the other
  half of the road when nobody comes or by the verge. Staged against the build before: a van that stops for
  good in a queue of three, 1 of 3 past it in 40 s -> 3 of 3 in 16 s; a fork, one hit -> none.
- **Buildings stand back from the road (run 20):** OpenStreetMap outlines of houses reach into the width the
  roads are drawn at. Of 120,962 buildings 33,609 had a corner in a road; each such corner is drawn back to
  the kerb (3.6 m at most), 154 are left as mapped. A wall within 1.2 m of a spot where a driver keeps:
  2.62 % of 5,681 spots before, 0.23 % now.
- **The checks' driver gets past things (run 20):** the scripted driver of the pass line goes round a wreck,
  a driver who stands nose to nose with it (after 12 s) and a knot of two that stand together, and no longer
  cuts the inside of the bend out of the ferry terminal; when it has too little room to pull out it backs up
  first, straight along the road. This is the driver of the tests, not something a player feels. 16 recorded
  trips on the last build: 15 arrived in 27.8 to 30.0 game minutes, one was still 5.3 km short after 30 (the
  car moving; why it was late is not known). No star, none stood for good, longest stand 26.8 s, 18 knocks to
  the traffic near the car (4 of them against the car itself, one at 18 m/s into a turning van). A rule of
  this run made two crossing riders wait for each other for good in 2 of 4 trips; the recorder found it and
  the rule was narrowed.

`test/batam_police.py` checks this in the built game: 21 of 21 gates. What it does not show: nobody has
played a chase or driven the island by hand yet, the gates are staged scenes (one road, one start each),
bikes queue behind cars and nobody overtakes, a roundabout has no rule, the traffic's rules cost about
0.3 ms a game step (0.2 ms before run 20), cruisers do not brake for walkers, and with the traffic on the
city's rule that officers shoot at a car under 8 m/s is harsh on Batam's bends. The full list is in
`hone/refine_log.md` under runs 19 and 20.

**Check 5 of the pass line (ten unlabelled pictures, a separate judge) has still not been judged.** The
model service the job asked (GitHub Models) answers every request with the two letters "OK", so
`tools/batam_judge.py` now stops and says so, and takes another service from the repository's
`BATAM_JUDGE_URL`, `BATAM_JUDGE_KEY` and `BATAM_JUDGE_MODEL` (none is set). Until then a person can judge:
`python tools/batam_judge_page.py test/shots/batam <folder>` makes a page with the ten pictures and the
eight places to choose from, and says how many are right (8 of 10 pass).

### A bigger offline build with a picture of Batam from above (run 21)

Juwen lifted the limit of one small file ("make it more storage offline"). There are now two offline files:

| file | size | what is in it |
|---|---|---|
| `NeonCoast.html` | 3,024,900 bytes (2,954 KB) | the game as before; committed; every existing gate runs on it |
| `NeonCoastHD.html` | 4,558,511 bytes (4,452 KB) | the same game with a picture of the whole island from above inside; built by `python build.py`, not committed; GitHub keeps it as the artifact `NeonCoastHD` of the `batam-hd` job |

![The big map without the picture and with it](docs/batam-hd-map.jpg)

The picture is **EOxCloudless 2016** ([cloudless.eox.at](https://cloudless.eox.at), by EOX IT Services GmbH;
contains modified Copernicus Sentinel data 2016 & 2017; CC BY 4.0, the one year of that layer that may be used
commercially; the credit is in the bigger build's credits). `python tools/batam_aerial.py` fetches 195 tiles
(zoom 14, 1.27 MB), lays them in the map's own grid (3,395 x 2,875 dots of 10 m) and writes
`src/hd/00-batam-aerial.js` (a JPEG of 1.15 MB, 1.53 MB as text). The game paints it under the land-use
shapes of the ground, and on the far sheet that the radar and the big map (M) are drawn from.

What it changes, seen side by side on five landmarks, two views from above and the big map: **the big map and
the radar show the real island** (forest, cleared land, the reservoirs, the built-up north). **At eye level
the gain is small**: the ground loses its flat green and beige, and is blurred, because one dot of the picture
is 10 m of road. Buildings, cars and people are what they were. The picture is from 2016 and 2017: what was
built or cleared since is missing from it, while the roads and buildings over it are today's OpenStreetMap.

**Checked** (`python test/batam_hd.py`, H1 to H7, real Chrome, here on Windows): 7 of 7. The bigger build
opens with the network off, asks for nothing and logs nothing; the picture lies where the map says (land by
the game's own coast against how blue the picture is at 9,760 points: 0.629 where it is, 0.582 to 0.604 when
shifted 150 m in any of eight directions); the far sheet follows the picture (0.973 on land); an emulated
phone opens it; the frame rate on the emulated phone is 155 against 166 frames a second for the small build,
in turn, three rounds each (the limit of the gate is 0.9 of the small build). Not checked: a real phone (the
unpacked picture takes about 39 MB of memory there), and nobody has played this build. On GitHub (run
48504804327, first attempt) the same seven gates pass: 116 against 122 frames a second.

**Check 5 of the pass line was judged for the first time in this run**, here and not on GitHub: OpenCode's
model on this computer named 10 of the 10 unlabelled pictures right, and 10 of 10 again when
`python tools/batam_judge_audit.py` gave it the same pictures under new random names in an empty folder (so
it reads the pictures, not a file). That makes the pass line 6 of 6 here (seed 890912) and 5 of 6 with check 5
not run on GitHub, where there is no judge. The judge is a model given the eight place names to choose from,
not somebody who lives in Batam.

### The houses OpenStreetMap does not have, and traffic by the clock in Batam (run 22)

Juwen: "the houses not updated, why cant u see from google map 3d, also can this have able to simulate the
busy rate of traffic in real time on that game".

**Why the houses were missing.** The map was not out of date: the OpenStreetMap extract was fetched on
2026-12-08. OpenStreetMap itself does not have them. Whole housing estates of Batam are a grid of roads there
with no building drawn (103,093 of its buildings in Batam were last touched in 2022). Overture Maps (release
2026-11-18.0, ODbL) knows 297,145 buildings in Batam's box: 123,030 of OpenStreetMap, and 174,115 more that
Google (Open Buildings, 119,739) and Microsoft (ML Buildings, 54,376) traced from pictures from above and
published for anyone to use. The game had 123,585: about 42 % of what open data knows.

**Why not Google Maps 3D.** Its terms do not allow it (Map Tiles API policies, read on 2026-12-10): the 3D
tiles may not be fetched ahead, stored, used offline, or have their shapes and pictures taken out, and
Google's traffic layer may only be shown on a Google map. A game that is one offline file, and is meant to
be sold, can use none of that. Whether Batam is covered in 3D at all Google does not say. The 174,115
footprints above are the part of Google's and Microsoft's work that is licensed for this.

**What was built.** `python tools/batam_houses.py` reads Overture's buildings for Batam's box (28.6 MB, kept
in `tools/.batam-cache/houses/`) and keeps 141,004 of the 174,115 traced footprints (90,403 of Google, 50,601
of Microsoft) in `src/hd/01-batam-houses.js`: 1.23 MB packed, 0.81 MB deflated, 1.09 MB as text in the HTML.
Left out, and why:

| left out | how many |
|---|---|
| Google is less than 0.70 sure it is a building | 21,922 |
| the middle line of a road runs within 1 m of it | 9,073 |
| smaller than 12 square metres | 1,502 |
| on water by the game's coast | 306 |
| touching a building the game already has | 272 |
| more than 3.6 m into a road (the game could not draw it back) | 30 |
| outside the map | 6 |

They are in the bigger build only: `NeonCoastHD.html` now has 264,589 buildings and is 5,650,448 bytes;
`NeonCoast.html` has the 123,585 it had and is 3,029,687 bytes. A building of the small build keeps its
number in the bigger one. The credits of the bigger build name Overture Maps Foundation (ODbL), Google Open
Buildings and Microsoft ML Buildings.

![The same place from above, without the further buildings and with them](docs/batam-houses.jpg)

At three places looked at from above, the small build had 21, 0 and 0 buildings within 300 m; the bigger
build has 330, 423 and 941 there. **What they are not**: no height comes with a traced footprint (18 of
174,115 have one), so the kind and the floors are guessed by the same rules the map uses for an
OpenStreetMap building without tags (134,812 houses, 3,493 shophouses, 1,811 sheds, 888 blocks); a terrace
of ten houses is often one long footprint; when each picture was taken is not told; and they are drawn as the
same plain boxes as every other building here. They make the island right from above and on the radar, not at
the front door.

**Checked** (`python test/batam_hd.py`, now H1 to H10, here on Windows): 10 of 10. H8: 141,004 further
buildings in the bigger build and none in the small one. H9: 200 footprints drawn by lot from the download:
199 lie inside a further building of the game, 1 within 4 m of one, none has none (the limit of 190 inside
was set after this was measured). H10: 858 of 141,004 (0.61 %) have a corner on a drawn road after the game
has drawn the walls back, against 1,175 of 123,585 (0.95 %) of OpenStreetMap's own; 410 keep a corner in a
road that the game could not draw back (154 of the map's own). H7, frame rate on the emulated phone:
the bigger build 79 against 76 for the small one here (a computer busy with other work), 167 against 176 on
GitHub's (run 48533333697, where the suite is also 10 of 10); the gate allows 0.90 of the small build.

**Traffic by the clock in Batam.** The pause menu of the Batam map has a new setting,
*Traffic*: **Steady** (where the game starts, and exactly how it was: 26 vehicles and 22 people kept near
the player, the day starts at 09:30) or **Batam time now**. With the second the hour of the game is the hour
in Batam at this moment (UTC+7), so the light is the light outside, and the numbers kept near the player
follow this table (1 = steady; between two hours it goes in a straight line):

| hour | 0 | 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9 | 10 | 11 | 12 | 13 | 14 | 15 | 16 | 17 | 18 | 19 | 20 | 21 | 22 | 23 |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| Mon to Fri | 0.15 | 0.12 | 0.1 | 0.1 | 0.15 | 0.35 | 0.8 | 1.3 | 1.2 | 0.95 | 0.85 | 0.9 | 1 | 0.9 | 0.85 | 0.95 | 1.2 | 1.35 | 1.25 | 1 | 0.8 | 0.6 | 0.4 | 0.25 |
| Sat, Sun | 0.2 | 0.15 | 0.12 | 0.1 | 0.12 | 0.25 | 0.45 | 0.6 | 0.75 | 0.9 | 1 | 1.05 | 1.05 | 1 | 1 | 1.05 | 1.1 | 1.15 | 1.2 | 1.15 | 1 | 0.8 | 0.55 | 0.35 |

**This table is an assumption, not measured traffic.** It is the shape of a working town's day written by
hand; no count of Batam's roads is in the game and none is fetched, so the game stays offline. The pause menu
says so next to the day, the hour and the level it took. It is the same everywhere on the island (no road is
busier than another), and public holidays are not known. What "real time" could mean beyond the clock is a
live feed: TomTom's and HERE's traffic services cover Indonesia and allow their figures on a map of one's
own, but they need a key that belongs to an account (Juwen's to make), a small server to keep that key out of
the page, and a connection while playing. That is not built.

**Checked** (`python test/batam_busy.py`, B1 to B6, here on Windows): 6 of 6. Steady is where it starts and
as it was, and the city has no such setting. At five fixed instants the hour, the day and the level are what
Python's own clock arithmetic and the table give (a Thursday 10:30 UTC is Thursday 17:30 in Batam, level
1.30, 34 vehicles; a Saturday 17:00 UTC is already Sunday there). On the road, a player standing still at the
ferry terminal has 32.3 vehicles with a driver within 270 m at 17:30 on a working day, 24.9 steady and 2.9 at
03:00. With nothing set the game said Thursday 17:52 when this computer's clock at UTC+7 said 17:52. On the
emulated phone the busiest hour ran at 49 frames a second against 54 steady here (the gate allows 0.9 of
steady). **That gate is not firm**: on GitHub's computer (run 48533333697) the first attempt failed it, 97
against 117 (0.83), and the second passed, 108 against 101; the job runs a failed suite once more, so the run
is green. Three measurements: 0.83, 0.91 and 1.07 of steady. More vehicles cost something on a phone; how
much is not settled by these figures. The setting is a button, is kept over a reload, and "Steady" puts
the numbers back. The gates check that the game does what its table says; nothing checks the table against
Batam, because there is nothing measured to check it against.

### A height for each building, and live traffic that waits for a key (run 23)

Juwen: "fix all the limits, make key urself u can do it bfr, use google cause momentarily this no sell".

**The key was not made in this run.** (It was made in run 24, see the next section, and the reason given
here was wrong in one point: there is a second mailbox on this computer.) A key for traffic belongs to an account at TomTom, HERE or Google, and an account
is a person's: a name, an e-mail address that can be read to confirm it, a password its owner keeps, and at
Google a payment card. What was done "before" (GitHub, Cloudflare) went through accounts that were already
signed in on this computer; there is no traffic account among them, and the only mailbox here is the one of
Juwen's employer, which is not this project's to use. Everything around the key is built and waits for it:
sign up at developer.tomtom.com (free), then in `server/` run `npx wrangler secret put TOMTOM_KEY` and paste
it. Until then the server answers `503 no_key` and the game says so.

**Google, again.** That the game is not sold at the moment does not lift Google's terms: the Map Tiles API
may not be stored, used offline or have shapes taken out of it whatever the use, and it needs a Google Cloud
account with billing, which is Juwen's to open. What Google does publish for anyone is used instead:
**Open Buildings 2.5D Temporal V1** (Google Research, CC BY 4.0), which holds a height for each building.

**Heights.** `python tools/batam_heights.py build` reads the 2023 layer of that data over Batam at 4 m a dot
(3,676,570 dots read) and writes one height per building, in half metres, into
`src/hd/02-batam-heights.js` (166,562 bytes). In the bigger build a building is as high as that says, and its
floors are counted from it; the small build carries no heights and is as it was.

| of 264,589 buildings in the bigger build | how many |
|---|---|
| get a height from the data (114,440 of OpenStreetMap's, 101,394 of the further ones) | 215,834 |
| the data reads under 2.5 m: they keep the guess by kind | 48,553 |
| floors or a height counted by a person in OpenStreetMap: they keep that | 202 |

The middle height is 4.5 m, the highest 94.0 m, and 676 are 20 m or more. **What it is not**: a survey. It is
an estimate a model makes from Sentinel-2 pictures (Google gives a mean error of about 1.5 m), for 2023, and
it is unreliable on towers: the Balmoral Tower, 35 floors in OpenStreetMap, reads 0 m. That is why a
building somebody counted keeps its count. Whether the data lies where the map does was checked before it was
used: of 3,000 building centres of OpenStreetMap 2,580 read 2.5 m or more, against 1,391 at points 90 m away.
The buildings are still plain boxes: the right height, no real front.

**Live traffic.** The setting *Traffic* has a third choice, **Live**. With it the game asks the sync server
(`GET /v1/traffic`, the same Cloudflare Worker that keeps the saves) how fast twelve of Batam's main roads are
now against how fast they are when empty: Jalan Jenderal Sudirman, Jenderal Ahmad Yani, Raja Haji
Fisabilillah, Yos Sudarso, Duyung, Laksamana Bintan, Gajah Mada, Soeprapto, Brigjen Katamso, Pangeran
Diponegoro, Hang Tuah and Trans Barelang. Each point is the middle node of the longest OpenStreetMap way of
that name, or, where a side road joins within 25 m of it (seven of the twelve), the nearest node or half-way
point of the way where none does. Within 2.5 km of a point the drivers go at the measured share of their
speed, and the number kept near the player is the clock's level times (1 + (1 - share)): a road at half its
free speed is half as full again. **That link between a speed and a crowd is an assumption** (a straight
line), not a measurement. The server keeps one answer for half an hour, so a month costs at most
12 x 48 x 31 = 17,856 questions of the 20,000 TomTom gives free (a figure read on its price page, not
tested), and stops asking at 18,000. Nothing is fetched unless *Live* is chosen; with no key, no connection or
an answer older than an hour and a half the game runs by the clock and the pause menu says which.
**In run 23 it had never run against TomTom**: there was no key (since run 24 there is one, see the next
section). The checks use a stand-in on this computer that answers
in the same shape and is labelled "a stand-in, not measured" wherever it shows.

**Two smaller limits of run 22.** Public holidays now take the table of a Sunday: 17 days of 2026 and 18 of
2027, from the government's joint decree as read in December 2026 (the days of joint leave are not in it, and
a year that is not listed has none). And on a phone the busiest hour is held to 1.15 of steady (30 vehicles,
not 35), because the frame rate there is worth more than five vehicles; on a computer the ceiling is 1.6.

**Two faults of this run, found by its own checks.** The first push of the heights did not open at all in the
bigger build (the table of floor heights was set further down the file than it was first used); `test/batam_hd.py`
stopped at H1 here and showed it, after the push, because the suite had not been run before it. And B9 failed
twice on GitHub: five of the twelve points sat exactly where a side road without a name joins, so at three of
them the game's nearest road was the side road. The points were moved 27 to 67 m along their own road, in the
game and on the server.

**Checked.** GitHub run 48578933091 on `1f008e7`: GitHub gave no macOS computer to three of the Batam jobs, twice ("The job was not acquired by Runner of type hosted even after multiple attempts"), so they ran on a third and a fourth start of the same run. `test/batam_busy.py`: **the first attempt failed, 8 of 9: B5, the emulated phone at the busiest hour, 90 against 112 frames a second (0.80, limit 0.90); the second attempt passed 9 of 9 with 101 against 107.** It is the third run in a row in which B5 fails first and passes second. The six pairs of this run give 0.88, 0.88, 0.80, 1.11, 0.97 and 0.94 (middle 0.91): the busiest hour costs a phone about a tenth, which is the limit itself, so **this gate passes by its second attempt and not firmly**. B9: 12 of 12 points within 15 m of the road they are named after, the furthest 0.9 m. `test/batam.py` 5 of 6, check 5 not run (no judge there): 200 of 200 road points, worst 0.75 m; landmarks worst 14.8 m; the drive arrived 21 m from the bridge; 135 against 109 frames a second. batam jobs 7 of 7. `test/batam_hd.py` 12 of 12 at the first attempt (H11: 215,834
of 264,589 buildings carry a height in the bigger build and none in the small one; H12: of 300 buildings by lot
none stands elsewhere or at another height than the tool read, and 60 that a person counted are unchanged;
H7: 140 against 136 frames a second). `test/batam_resume.py` 14 of 14 at the first attempt; batam map, batam
physics, batam look and batam police passed. On this Windows computer, which was about 85 % busy with other
work: `server/test_server.mjs` 37 of 37; B8 and B9 of `test/batam_busy.py` pass (12 of 12 points on the road
they are named after) and an earlier whole run passed B1 to B4 and B6 to B8 and **failed B5** (38 against 47
frames a second); `test/batam_hd.py` 11 of 12 with **H7 failed** (78 against 91, while other checks ran on the
same computer), and a second run stopped at a picture of the screen that took over 30 s. Frame rates measured
here are not worth much; they are given because they were measured.

**The Traffic row on a phone held sideways** (844 x 390) lies below the edge of the pause menu. It was tried
with an emulated finger (real touch events, not a script moving the page): one stroke moves the menu its
whole 149 dots, the row comes up, a tap on *Live* chooses it. Not tried on a real phone.

**Still limits (as run 23 ended).** No key, so live traffic had never run against TomTom; the link between a speed and a crowd
is an assumption; twelve points are not an island. The heights are an estimate, the buildings plain boxes
without a real front, a terrace often one block, the picture from above from 2016 and 2017. The clock table
is an assumption. B5 passes by its second attempt (see above). Nobody overtakes, there is no rule for a roundabout. Not played by hand,
and not on a real phone. By the builder's own count it is still about 5 to 6 % of what GTA 6 is.


### The key, and the first traffic measured in Batam (run 24)

Juwen: "u do signup use [his second Gmail] u can do it bfr".

**Run 23 was wrong about the mailbox.** It said the only mailbox on this computer was the one of Juwen's
employer. His own second Gmail is signed in in Chrome here, and his notes said so. With it a TomTom developer
account was opened in his name (the free plan, no payment card, TomTom's terms accepted for him, its
newsletter not). The password was generated and is kept in the Windows Credential Manager of that computer;
the key went from TomTom's page into the Worker as the secret `TOMTOM_KEY`. Neither is in this repository, in
a log or in a note.

**It answers.** `GET /v1/traffic` on the live server returns 200 with `source: "tomtom"` and twelve points,
and the second question within half an hour is answered from the kept answer. Two readings, both on Friday
11 December 2026 (Batam time):

| road | 08:57, now of free km/h | 10:52, now of free km/h |
|---|---|---|
| Jalan Jenderal Sudirman | 60 of 60 | 60 of 60 |
| Jalan Jenderal Ahmad Yani | 38 of 48 (sure 0.80) | 47 of 47 |
| Jalan Raja Haji Fisabilillah | 39 of 39 | 39 of 39 |
| Jalan Yos Sudarso | 41 of 41 | 38 of 41 (sure 0.88) |
| Jalan Duyung | 40 of 40 | 40 of 40 |
| Jalan Laksamana Bintan | 34 of 34 | 30 of 36 (sure 0.85) |
| Jalan Gajah Mada | 49 of 49 | 49 of 49 |
| Jalan Soeprapto | 51 of 51 | 51 of 51 |
| Jalan Brigjen Katamso | 41 of 41 (wrong road, see below) | 42 of 42 |
| Jalan Pangeran Diponegoro | 51 of 51 | 51 of 51 |
| Jalan Hang Tuah | 53 of 54 (sure 0.58), called closed | 52 of 54 (sure 0.72), called closed |
| Jalan Trans Barelang | 52 of 52 | 52 of 52 |

**The first run found a fault, and it is fixed** (`20eadf4`). The server asked TomTom at zoom 10, and at that
zoom TomTom answered Jalan Brigjen Katamso with a road 3,987 m away. Asked at zoom 15 all twelve answers lie
within 8 m of the point (24 questions put to TomTom directly to measure this). The server now asks at zoom 15,
says for every point how many metres away TomTom's road is (`away`), and gives a point more than 150 m away as
`error: "far"` instead of a speed. A road TomTom calls closed is given as `error: "closed"`; the game leaves
such a point out and keeps the clock's table there, where before it would have drawn the heaviest jam.
`server/test_server.mjs`: 38 of 38 on this computer.

**The game, against the real server** (the built `NeonCoast.html`, headless Chrome, 10:58): mode Live, 11
points taken, one request, the pause menu reads "Traffic live: Fri 10:58, Jalan Laksamana Bintan 30 of 36 km/h
6 min ago (TomTom), 1.05 x steady". The shares the game holds are the server's for all 11. Beside the slowest
point (share 0.833) 10 drivers were within 600 m and none drove faster than that share allows. At Jalan Hang
Tuah the game says "no measured road within 2.5 km" and runs by the clock. No page errors.

**What this does not show.**

- Two readings on one morning, most of them equal to the free speed. Whether TomTom has many measuring
  vehicles in Batam, or often falls back on the free speed, takes readings at 07:00 and 17:00 on a working
  day to tell. Three points below the free speed with a sureness under 1 suggest measurement, no more.
- One number stands for a long stretch: TomTom's pieces here are 5 to 17 km long, and Jalan Soeprapto and
  Jalan Pangeran Diponegoro are the same piece (13,754 m). So there are 11 measurements, not 12, and a jam at
  one junction is averaged away.
- Why TomTom calls Jalan Hang Tuah closed is not known. Somebody who drives there can say.
- The guard for a far road was seen working against the stand-in only; live, nothing is far now.
- How a speed becomes a crowd is still an assumption, the buildings are still plain boxes, and nobody has
  played it by hand.
- GitHub run 48695343744 on `20eadf4` ended as a success. Every job of this build passed except `havoc` on
  the slowed-down computer (46 of 47, the old check of a bin hit at 15 m/s, failing in 7 of the last 8 runs
  and not touched here). Four jobs that run the old release v2.1.0 failed (touch, gates, chase, smoke); they
  were not looked into in this run.
- The free plan gives 20,000 questions a month and then refuses (it cannot bill, there is no card). The
  server stops at 18,000.

### The server reads Batam's roads every half hour and keeps the day (run 25)

Juwen: "continue till 10/10".

**It is not 10 of 10, and this run does not make it so.** By the builder's own count the game is still about
5 to 6 % of what GTA 6 is. What this run took on is the limit run 24 ended with: two readings on one morning
cannot tell whether TomTom measures Batam or mostly repeats the free speed.

**The server now asks by itself.** The store wakes at every half hour of the clock (a Durable Object alarm;
a Cron Trigger was tried first and refused, the account's five are taken), reads the twelve points and writes
the round into a log (92 days are kept). A player's question in between is answered from the kept round and
costs nothing, so the month stays at 12 x 48 x 31 = 17,856 questions of TomTom's free 20,000, and the stop
at 18,000 stands. `GET /v1/traffic/day` gives what the log holds: for working days and for Saturday and
Sunday, for each half hour of Batam's clock, how many rounds were read and the mean share of the free speed
at each point. A half hour nobody has read is not listed; nothing is filled in.

**Seen working.** The first round the alarm read by itself is Friday 11 December 2026, 15:30:00 in Batam,
with nobody asking: `rounds: 2` in the log, twelve of twelve points with a speed.

**What four readings of one day say** (now of free, km/h):

| road | 08:57 | 10:52 | 14:55 | 15:30 |
|---|---|---|---|---|
| Jalan Jenderal Sudirman | 60 of 60 | 60 of 60 | 60 of 60 | 51 of 60 |
| Jalan Jenderal Ahmad Yani | 38 of 48 | 47 of 47 | 43 of 49 | 42 of 48 |
| Jalan Raja Haji Fisabilillah | 39 of 39 | 39 of 39 | 33 of 40 | 33 of 40 |
| Jalan Yos Sudarso | 41 of 41 | 38 of 41 | 34 of 42 | 35 of 41 |
| Jalan Duyung | 40 of 40 | 40 of 40 | 34 of 41 | 40 of 40 |
| Jalan Laksamana Bintan | 34 of 34 | 30 of 36 | 33 of 35 | 34 of 34 |
| Jalan Gajah Mada | 49 of 49 | 49 of 49 | no answer | 49 of 49 |
| Jalan Soeprapto | 51 of 51 | 51 of 51 | no answer | 51 of 51 |
| Jalan Brigjen Katamso | wrong road | 42 of 42 | 42 of 42 | 42 of 42 |
| Jalan Pangeran Diponegoro | 51 of 51 | 51 of 51 | 51 of 51 | 51 of 51 |
| Jalan Hang Tuah | closed | closed | 57 of 57 | 57 of 57 |
| Jalan Trans Barelang | 52 of 52 | 52 of 52 | 52 of 52 | 52 of 52 |

The numbers move through the day on the town's roads (five points under their free speed at 14:55, four at
15:30), so TomTom does measure there. Five points (Gajah Mada, Soeprapto, Katamso, Diponegoro, Trans Barelang)
have read exactly their free speed every time: on those it is still open whether anything is measured.
Jalan Hang Tuah was called closed in the morning and open in the afternoon; the log now writes that down each
time, the reason is still not known.

**A second fault found by running it.** At 14:55 two of the twelve questions got no answer at all. Such a
question is now asked once more and counted; the round of 15:30 came back whole.

`server/test_server.mjs`: 42 of 42 on this computer (four new checks: the alarm asks nothing under 25 minutes,
asks once older, cannot be set off from outside and sets itself for the next half hour; the day's table; no
key, nothing asked or written; a question without an answer asked again). GitHub run 48740556583 on
`ed79d84`: success, every job of this build green, `havoc` on the slowed-down computer included this time; the
four jobs of the old release v2.1.0 failed as before.

**What this does not do.** The game does not use the day's table yet: *Batam time now* still runs on the
assumed table, and only *Live* shows measured speeds. A table worth using needs at least a week in the log.
The game was not changed in this run, so the rule for a closed road that the server can no longer set off is
still in `src/03g-batam-play.js`. Buildings are still plain boxes, B5 is not firm, check 5 has no outside
judge, and nobody has played it by hand.

### The measured day in *Batam time now* (run 26)

The server's alarm has now rung three times in a row with nobody asking (15:30:00, 16:00:00 and 16:30:00 in
Batam on 11 December, twelve of twelve points each time).

`tools/batam_traffic_day.py` reads the server's day (`GET /v1/traffic/day`) and writes every half hour that
was read at least three times into a block of `src/03g-batam-play.js`. With *Batam time now*, traffic within
2.5 km of a measured point then drives at that half hour's mean share of its speed, and the pause menu names
the road, the share and the number of readings. The number of vehicles still follows the assumed table: a
share of a speed is not a count.

**Today the block is empty** (four rounds in the log, no half hour read three times), so the game behaves
as before. Run the tool again in about a week, then `python build.py`.

`test/batam_busy.py` has a tenth gate, B10: given a made-up table (one road at half speed at 17:30 on working
days) every driver near that road wants no more than half its road's speed, the number of vehicles is the
clock's alone, and on a Sunday noon and on *Steady* nothing changes. On this computer the suite ran three
times: 8 of 10, 7 of 10 and 10 of 10. The two short runs were while the computer was busy and its proxy hung
(B8 and B9 could not reach the suite's own server; one page error was not captured). B10 passed each time.
GitHub run 48757105728 on `3d98fe3`: success, the busy suite 10 of 10 at its first try there, 28 jobs green; the four of
the old release failed as they do, and `havoc` on the slowed-down computer failed (allowed to: a bin hit left
the car 0.95 of its speed where more than 0.96 is asked; at full speed the same suite passed).

The rule for a closed road that the server could no longer set off is out of the game.

**The four failing jobs of the old release, explained.** `touch`, `gates`, `chase` and `smoke (v2.1.0)` run
today's suites against the release v2.1.0 to compare. They fail on checks for things added since (the courier
shift on the title, the police holding fire after a burning car, buttons the old build lacks), and the
workflow says they do not fail the pull request. They are not a fault of this build.

**What this does not do.** No measured half hour is in the game yet. Buildings are still plain boxes, B5 is
not firm (its rounds here ran from 0 to 270 frames a second), check 5 has no outside judge, and nobody has
played it by hand.

### The day comes by itself, a load fault, lamps at sunset, B5 on a real phone (run 27)

**A fault found and fixed.** A device on which *Live* was chosen did not load the game again: the page
stopped at "Cannot access 'ACC_API' before initialization". The new gate B11 found it. Fixed in `4ce612e`.

**The measured day without a tool.** With *Live* on and speeds answered, the game asks its server for the
day (`GET /v1/traffic/day`) once in 24 hours, keeps the half hours read at least three times, and stores
them on the device. *Batam time now* then has them with no connection, and itself asks nothing. Only a day
whose source is TomTom is taken. On 12 December at 11:10 in Batam the log held 40 rounds and no half hour
read three times yet; the first are due on Tuesday 15 December (working-day afternoons) and Saturday 19
December (rest days).

**Lamps at sunset.** The street lamps of the Batam map followed the city's glow, which begins at 16:00. At
17:00, the busiest hour, every lamp drew a pool of light a tenth as strong as at night over a sunlit road.
They now come on between 17:36 and 18:24 and go off between 05:36 and 06:24 (sunset in Batam is between
17:50 and 18:21 over the year, worked out from the sun's position). This is a PC's picture: a phone gets no
lamp light at all, so it changed nothing there.

**B5, the frame rate of the phone at the busiest hour, is not settled.** It now measures seven rounds
instead of three, and a third state with steady's numbers at that hour's light. Seven readings on GitHub,
all of the same phone picture:

| commit | busy against steady | share (limit 0.90) | third state against steady |
|---|---|---|---|
| `4ce612e` | 96 against 119 fps | 0.81 | - |
| `4ce612e` | 156 against 183 | 0.85 | - |
| `6aa49f1` | 121 against 126 | 0.96 | 0.97 |
| `6aa49f1` | 105 against 136 | 0.77 | 0.82 |
| `6aa49f1` | 121 against 129 | 0.94 | 0.93 |
| `7fd77aa` | 107 against 107 | 1.00 | 0.96 |
| `58a2ed6` | 103 against 104 | 0.99 | 1.00 |

All 49 rounds of each state together: 115 against 127 pictures a second by the means (0.90), 109 against
121 by the middle values (0.90); nine tenths of resamples lie between 0.84 and 0.98. GitHub's computer
draws without a graphics chip, and there the busiest hour (30 vehicles and 25 people where steady has 26 and
22) costs about a tenth, so the gate falls on either side of its limit. Measuring the three pages at the same
time was tried and was worse (`7e4ffed`, taken back). On this computer, busy with other work, one reading
gave 67 against 77 (0.87).

**Check 4 of `test/batam.py` moves the same way.** The phone's frame rate "no lower than the build before",
for one and the same game on GitHub: 165 against 122 fps, 128 against 119, 106 against 117, 131 against 116, 196 against 200, 167 against 200, 201 against 220, 139 against 131 and 133 against 122. Four of nine are lower, the middle one is 1.06. In run 48938938924 it failed all three tries of its
job and the run is red for it. Run once more, the job passed at its second try and the run counts as success. The scripted driver of check 3
failed 2 of 9 drives read in this run: the car wrecked once, one sample of 5,230 off the tarmac once.

**The same measurement on your own phone.** https://neon-coast-batam.pages.dev/measure/ plays the map by
itself, three rounds of the busiest hour and three of steady, each as a new player, and gives the share
against the same limit, with the numbers of vehicles and the size the game drew at. About three minutes. Your
saved game and settings are put aside first and put back at the end. The page is
`tools/batam_measure_page.html`; `tools/preview_site.py` lays it in the folder. Run once here in a headless
Chrome as a phone, one round each: 108 against 107. Not yet on a real phone.

**B11** plays the whole path with a made-up server: a new player chooses *Live*, the day is taken and
stored, the game loads again and does not ask twice, and a later page on *Batam time now* drives by the
stored day and asks nothing. On GitHub a page was twice handed no stored day by the browser (2 attempts of
9); the gate now reads the store before the game runs and does such a load once more.

The preview site serves this build: https://neon-coast-batam.pages.dev/ . The ten unlabelled pictures for a
judge from Batam are at https://neon-coast-batam.pages.dev/judge/ .

**What this does not do.** No measured half hour is in the game yet. Buildings are still plain boxes: no
open street photographs of Batam were found (Panoramax has none there, KartaView's old address is gone,
Mapillary needs an account). Nobody from Batam has judged the pictures, nobody has run the measure page on a
phone, and nobody has played it by hand.

### The Batam map as an app (Windows and Android)

The game is still one HTML file. The apps are a window around that same file, so it can be installed, opens
on the Batam map with nothing of a browser around it, and keeps its saved game between starts. Signing in
works as in the browser. Both are built and tried by GitHub for every commit of the pull request
(`.github/workflows/apps.yml`); neither is released.

| | Windows | Android |
| --- | --- | --- |
| Source | `app/desktop/` (Electron 45.7.0) | `app/android/` (Capacitor 7) |
| What you get | a folder with `NeonCoastBatam.exe`: 73 files, 380,818,289 bytes (165 MB as a zip) | `NeonCoastBatam.apk`, 4,824,449 bytes, Android 6 or newer |
| The game inside | the bigger build, 5,832,371 bytes | the bigger build |
| Where | artifact `NeonCoastBatam-windows-x64` of the run | artifact `NeonCoastBatam-android`, and https://neon-coast-batam.pages.dev/app/ |
| Tried by GitHub | started twice: the map after 8.0 and 6.6 s, the second start found the save | on an emulator (Android 14): the map after 27.1 and 27.6 s, a game started, 97.5 % of its picture lit, the second start offered to carry on, the signed file installed and came to the front |

Those are the numbers of run 48951284573. GitHub's computers have no graphics chip: 8 pictures a second in
the Windows app and 1.2 on the emulator say that the game runs, not how fast. On a PC with an Intel Arc 140V
the same app starts in 4.6 to 6.6 s and plays at 92 to 97 pictures a second at 1280 x 720 with shadows and
glow.

- **Windows.** The window answers the game's files itself under `http://127.0.0.1:8765`; no port is opened.
  F11 or Alt+Enter for the whole screen. `NeonCoastBatam.exe --self-test=out.json` starts a game by itself and
  writes what it saw; `--measure=out.json [--phone]` runs gate B5 on the computer's own graphics chip.
  `python tools/desktop_app.py` builds and tries it (needs Node.js).
- **Android.** The game lies down, either way round, fills the screen under the camera hole and keeps the
  screen on. `app/android/smoke_android.py` plays it on an emulator through the web view's debugging door.
  The file is signed with a key of this repository (two secrets): an update installs over the app only if it
  is signed with the same key.
- **B5 on a graphics chip.** The Windows app as the tests' phone (844 x 390 at 2, the frame cap off) on the
  Arc 140V, five rounds each: the busiest hour 86, 84, 82, 78, 68 against steady 95, 87, 91, 107, 78 pictures a
  second; the middle values 82 against 91, a share of 0.90, a hair under the limit of 0.90. So the busiest hour
  costs about a tenth on a graphics chip too, as on GitHub. Both are above the 60 a phone's screen shows. It is
  a laptop's chip, not a phone's.

**What this does not do.** The APK has not been on a real phone: the emulator has no graphics chip and no
finger. There is no iPhone app (it needs a Mac and an Apple developer account); on an iPhone the web page
added to the home screen is the app. The Windows file is not signed, so Windows warns before the first
start. Neither is in a store.

### How the car drives on the Batam map

On this map the vehicle you drive moves by a model in real units (`src/03h-batam-physics.js`, 240 steps a
second, no physics library). The city keeps its own handling.

- **What it has:** mass and where it sits, an engine with a torque curve, gears and a clutch, front- or
  rear-wheel drive, tyres that grip by slip angle up to a limit set by the load on them and by the
  surface, weight moving to the front under the brakes, air drag, rolling resistance and engine braking.
- **The help a real car has:** anti-lock brakes, traction control, and a wheel that turns less the faster
  you go. A motorbike has a rider who keeps it straight under the brakes.
- **The island acts on it:** the slope of the ground (SRTM heights) pulls the car downhill, grass and
  earth beside the road have half the grip, off the ground it falls at 9.81 m/s², a building takes the
  speed out of it and costs health, and the sea is water: the car sinks and you are put back on the
  nearest road.
- **Traffic is not on this model.** It follows its lane as before, held to real first-gear acceleration,
  real top speed and 1.1 g of braking.

The gates are `test/batam_physics.py`, nine checks read from the built game on a GitHub Mac, the old
driving and the new in the same run (commit `557e60d`, seed 733197, first attempt; the same figures as
for `d074c80`, where they were first all met):

| | gate | real figure | before | now |
|---|---|---|---|---|
| P1 | sedan 100-0 km/h | about 40 m, and tyres at 1.0 allow no less than 37.4 m | 14.27 m | **41.23 m** in 3.13 s, turned 0.3° |
| P2 | sedan 0-100 km/h, top speed | 12 s, 170 km/h | 5.97 s, 112.9 km/h | **12.93 s, 175.3 km/h** |
| P3 | motorbike top speed, and its brakes | 100 to 110 km/h; no shorter than 35.4 m from 97 km/h | 103.4 km/h; never stops (rolls into reverse) | **98.5 km/h; 41.31 m** in 3.28 s, turned 0.0° |
| P4 | the most the sedan corners | 0.8 to 1.0 g | 2.63 g | **0.91 g** |
| P5 | the lean of the motorbike in a steady turn | atan(v² / (R g)) within 3° | 10.2° where the law says 49.3° | **28.8°** where the law says 28.8° (40.1 km/h round 23.0 m); 41.6° at most |
| P6 | a real 7.8% slope of the map, 4 s | rolls with nothing held, stays with the handbrake | 0.0 m | **4.93 m**, and 0.0 m with the handbrake |
| P7 | no pedal on the flat; falling | never faster; 9.81 m/s² | 15.0 m/s² | speed rose in **0 of 600** steps; **9.81 m/s²** |
| P8 | flat out at 10 buildings | never inside, always hurt | 0 inside, 0 unhurt (113 km/h) | **0 inside, 0 unhurt** (175 km/h) |
| P9 | off the coast | 5 m or more past the shore, sinks, player back on land | 4.6 m, a wall | **6.8 m**, sank 1.5 m, back on land |

Before: 2 of 9. Now: 9 of 9. The bands are the real figure plus or minus 15%, or a law of physics; they
were written down (`hone/rubric-batam-physics.md`) before the built game was run.

Two more checks came after the rubric was frozen (round 3). They are measured in the same run, on the new
model only, and do not count towards the nine.

**P13, every other vehicle against a real one.** Mass, wheelbase, torque, power and the speed limiter are
the maker's. Gear ratios, drag area, tyre grip, how much the engine has to spin up, and how sharply the
rear tyres answer are not on a data sheet: they are set so that the timed run and the top speed come out
as the maker's. The check allows 15%, and the brakes may not beat what the vehicle's own tyres allow.

| in the game | stands for | 0-100 km/h: real, game | top speed: real, game | 100-0 km/h |
|---|---|---|---|---|
| taxi | the sedan's 1.5 litre saloon with a fare in it | 12.0 s, **13.62 s** | 170, **176.3 km/h** | 41.27 m |
| van | 2.5 litre diesel van, 86 kW, 294 N m | 18.6 s, **17.08 s** | 152, **157.4 km/h** | 46.16 m |
| pickup | 2.4 litre diesel double cab, 110 kW, 400 N m | 13.2 s, **14.00 s** | 170, **172.4 km/h** | 46.39 m |
| muscle | 5 litre V8 coupe, 331 kW, 529 N m, limited | 4.6 s, **5.00 s** | 249, **249.0 km/h** | 37.35 m |
| sports | 3 litre rear-engined coupe, 283 kW, 450 N m | 4.2 s, **4.30 s** | 293, **299.6 km/h** | 36.71 m |
| police | 4.6 litre V8 patrol saloon, 186 kW, 403 N m, limited | 8.4 to 9.0 s to 60 mph, **9.02 s** | 208, **208.0 km/h** | 41.85 m |

**P14, two vehicles in a crash.** One is driven at 15 m/s into one that stands with nobody in it. Mass
times speed along that line is the same before and after within 0.1% (5% allowed) in all three, and
nothing comes out with more energy than went in:

| driven | standing | speeds after | energy left | health lost |
|---|---|---|---|---|
| sedan, 1,180 kg, 14.74 m/s | van, 1,925 kg | 3.77 and 6.72 m/s | 40% | 18.0 and 8.4 |
| sedan, 1,180 kg, 14.69 m/s | motorbike, 100 kg | 13.31 and 16.25 m/s | 92% | 0 and 30.0 |
| pickup, 2,175 kg, 14.75 m/s | sedan, 1,105 kg | 8.78 and 11.73 m/s | 68% | 6.7 and 19.8 |

A vehicle with nobody in it weighs 75 kg less than with its driver (on the city map it still counts as
45% lighter, a rule of that map).

`node test/batam_physics_core.js` runs the same arithmetic without a browser, for all eight vehicles
(sedan: 0-100 in 12.9 s, 185.6 km/h, 100-0 in 41.6 m, 68.5 m on wet tarmac, 0.90 g). It also holds every
vehicle to 10° of turning in a minute flat out, hands off the wheel, on a road that slopes 2% to one side
(the most is the sedan, 4.8°).

Where the figures come from. Figures only: no code, model, texture or sound was taken from anywhere, and
no brand is named in the game. (The one picture taken from outside is the island from above in the bigger
build, credited there: see "A bigger offline build" above.)

- The sedan: a 1.5 litre small saloon, 79 kW, 140 N m, 2,550 mm wheelbase, 0-100 km/h in 12 s, 170 km/h
  ([auto-data.net](https://www.auto-data.net/en/toyota-vios-iii-1.5-vvti-109hp-27760), a public data sheet).
- The motorbike: a 125 cc underbone, 7.4 kW, 9.3 N m, 1,235 mm wheelbase
  ([owner's manual](https://www.wahanahonda.com/assets/upload/buku_manual/honda-supra-x-125-fi.pdf)); its
  top speed of 100 to 110 km/h is what riders report, not a figure of the maker.
- The van: a 2.5 litre diesel van, 86 kW, 294 N m, 2,985 mm, 0-100 km/h in 18.6 s, 152 km/h
  ([Toyota HiAce brochure, UK 2007](https://autocatalogarchive.com/wp-content/uploads/2019/05/Toyota-Hiace-2007-UK.pdf)).
- The pickup: a 2.4 litre diesel double cab, 110 kW, 400 N m, 3,085 mm, 13.2 s, 170 km/h
  ([auto-data.net, Toyota Hilux](https://www.auto-data.net/en/toyota-hilux-double-cab-viii-facelift-2020-2.4-d-4d-150hp-4x4-41944)).
- The muscle car: a 5 litre V8 coupe, 331 kW, 529 N m, 2,720 mm, 4.6 s, limited to 249 km/h
  ([auto-data.net, Ford Mustang GT](https://www.auto-data.net/en/ford-mustang-vi-facelift-2017-gt-cs-5.0-v8-450hp-45543)).
- The sports car: a 3 litre rear-engined coupe, 283 kW, 450 N m, 2,450 mm, 4.2 s, 293 km/h
  ([auto-data.net, Porsche 911 Carrera](https://www.auto-data.net/en/porsche-911-992-carrera-3.0-385hp-pdk-37455)).
- The patrol car: a 4.6 litre V8 saloon, 186 kW, 403 N m, 2,911 mm, 8.36 to 9.01 s to 60 mph, limited to
  128 to 130 mph ([Michigan State Police vehicle evaluation, Ford Police Interceptor](https://www.carsandracingstuff.com/library/reports/6877.pdf)).
- Tyres and braking: 1.0 on dry tarmac, 0.6 wet, about 40 m from 100 km/h, 0.8 to 1.0 g sideways (Bengt
  Jacobson and others, [Vehicle Dynamics Compendium](https://research.chalmers.se/publication/513850/file/513850_AdditionalFile_6d6b2921.pdf),
  Chalmers University of Technology).
- Facts and physical laws are free to use; the sources are named here and nothing of them is copied.
  Which real vehicle stands for which class is my choice, not something the game says.
  Heights are NASA SRTM (public domain), the map is © OpenStreetMap contributors (ODbL), as above.

What these numbers do not say:

- Nobody has driven it. No person and no real phone: "drivable" rests on the scripted driver of check 3
  and on the brakes, traction control and steering above.
- What a data sheet does not give is fitted, not measured: gear ratios, drag area, tyre grip, the
  height of the centre of mass. The taxi is 13.5% slower to 100 km/h than its real figure and the muscle
  car 8.7%, inside the 15% but not close. The sports car brakes in 36.7 m where its tyres would allow
  31.1 m, because its rear brakes are held back. Muscle and sports car corner at 1.04 and 1.10 g in
  arithmetic only. The sports car reaches 304 km/h in sixth gear and settles at 288 km/h in seventh.
- The first run of round 3 failed 9 of 11. The muscle car turned round at its 249 km/h limiter: with
  the same tyres front and rear its tail slowly overtook its nose. It now has rear tyres that answer
  15% more sharply, as a car of that kind has wider ones, and the arithmetic test checks every vehicle
  for it. The crash check asked for damage to a car that lost 1.4 m/s to a 100 kg motorbike; it now asks
  for damage where the speed changed by 4 m/s or more.
- The first version of the model passed 8 of 9 (it cornered at 1.00 to 1.02 g twice, and the motorbike
  stopped in 25 m because a slide ended faster than friction can end it). Both were faults, both were
  fixed, and the gates were made stricter afterwards, not looser.
- It never rains in the game: the wet figure is arithmetic. No kerbs. Flyovers and the deck of the
  Barelang bridge do not have their real height. There is no suspension: the body rolls and dips in the
  picture only.
- Understeer and oversteer were not measured as such. Crashes were measured head to tail only, not at
  an angle, and not with traffic that is moving.

## Version 2.2 · Second Car

A way to live through leaving a burning car. In 2.1 the car says when it burns and lets you out, but a
script playing Heat Wave lost every try in which it got out: dead on foot within seconds. What changed:

- **The police hold their fire.** For 8 s after you jump out of a burning car with two or more stars
  on, no officer shoots and no police car hurts you. The hint line says: "Run! It is about to blow. The
  police hold their fire: take another car."
- **A police car pulls up for a person.** A cruiser chasing you on foot now stops 6.5 m short, at any
  number of stars. It used to drive through you at full speed. The 8 s alone did not help: measured on
  their own, 7 jumps out of a burning car, none saved, six of them run over about 1.5 s after the jump.
- **On a phone** the NITRO button is there only with nitro in the tank, and the RADIO button only with
  no stars on.
- **The title screen** offers the courier shift only after the first job is done. It starts with a
  clock running, and a new player could start it by mistake.

What was measured, all on GitHub's Macs:

- Heat Wave by key presses: **9 of 9, all at the first try**. 2.1 the same day with the same script:
  8 of 8 counted runs finished, **3 at the first try**, 5 tries lost.
- Jumps out of a burning car: 3 in 2.2, **3 saved** (the script ran to a police car that had pulled up
  and drove on). In 2.1: 5 jumps, 1 saved.
- Four and five stars, measured for the first time (a fast car held at 21 m/s for 30 s, eight runs
  each): wrecked 0 of 8 at three stars, 0 of 8 at four, 1 of 8 at five. In 2.0.1: 6, 7 and 7 of 8.
  These are the rules of 2.1; 2.2 does not change them.
- `test/chase.py` has 25 checks (22 before); 25 of 25 on a Mac and on the slow Windows computer.
- Three council judges compared the fact sheets of 2.1 and 2.2 blind: two chose 2.2 in both orders, one
  chose it once and called a tie once. Scored 8.78 against 8.73 for 2.1, a gain the loop does not
  count as a step up.

What this does not show:

- **Whether it is fun.** Nobody has played 2.0, 2.0.1, 2.1 or 2.2. No real phone has run it.
- **The rescue rests on one run.** All three saved jumps happened in a single try. In the other eight
  runs the car never burned, and why is not explained: 2.2 changes nothing while you are in the car.
- The script takes the nearest standing car, and each time that was a police car. A person might not
  think of it. The 8 s and the 6.5 m are first guesses.
- Job 6 by key presses needed a second try in both runs (out of time on the first).
- The radio check that compares the tone of Neon FM and Coast 98 passes or fails by chance (six reads,
  three each way). The sound is unchanged; nobody has listened to it.
- Two faults of the tests were found on the way and fixed: the phone FIRE check failed once because
  the script let walkers back into the street, and the phone pictures showed buttons the game did not
  have on. The judges' first pass was made with those pictures and was thrown away.

## Version 2.1 · Way Out

A chase you can read. A script that plays the fifth job, Heat Wave (the three-star getaway), with key
presses finished it 2 of 12 times on 2.0.1. Every one of its 23 logged tries that was lost ended the same
way: the car wrecked with the player in it. Never an arrest. Three council judges who scored 2.0.1 from
its fact sheet all named this first. What changed:

- **One star does not ram.** A cruiser now slows down behind you at one star as it does at two. It used
  to arrive at full speed.
- **One ram at a time.** From three stars the police still ram. After a police car has hit you, the
  others hold off: 10 s at three stars, 7 s at four, 4 s at five. Up to three stars one such crash takes
  at most 25% of the car on Normal (40% from four stars, as before).
- **An officer in a moving cruiser shoots half as often**, and gets nothing for being close. One who
  has stopped shoots as before. The first two rules alone finished 5 of 9: the cruisers then sat on the
  car's bumper and took two to three times as much from it by gunfire as by ramming.
- **A dying car says so.** At zero health the hint line reads "Your car is on fire! Get out: [F]". With
  you in it the fuse is 5.5 s, not 3.6. You can leave a burning car at any speed: a jump from a fast one
  costs up to 30 health, and the car then gives you at least 2.6 s to run.
- **On a phone** the corner under the map shows one name at a time: the district, then the car, then
  the radio station. The radio line used to sit on the nitro bar.

What was measured, all on GitHub's Macs:

- Heat Wave by key presses: **9 of 9** for 2.1 (5 at the first try, the other 4 at the second or third),
  and 9 of 9 again for the build one commit earlier. The script changed with this release (it presses F
  when the fire line comes up and waits up to 6 s for a car), so 2.0.1 was played again with the same
  script: **8 of 27**.
- `test/chase.py` has 22 checks (13 before): the nine new ones cover each rule above. 22 of 22 on a Mac
  and on the slow Windows computer; 2.0.1 fails the new ones, as it should.
- The other jobs by key presses: job 1 three of three in 27.7 to 29.2 s, jobs 2, 3, 4 and 6 two of two,
  Shadow Run three of three.

What this does not show:

- **Whether it is fun.** Nobody has played 2.0, 2.0.1 or 2.1. A script that finishes a job says the job
  can be finished, not that it is good.
- **Getting out of a burning car has not yet saved a try.** In all five lost tries of the nine runs the
  script got out and was shot on foot within seconds, three police cars inside 10 m. It neither runs
  nor takes another car under fire; a person might.
- Four and five stars were not played by the script. The shorter pauses there are first guesses.
- One fault of my own was caught by `test/touch.py` on the way: the first build left a key name in a
  hint on a phone and could show the wrong hint in the car. Fixed before release.
- No check covers the one-name-at-a-time rule on a phone; it is seen in the screenshots only.
- The ten gates were run three times on the release build: all ten passed twice, nine once (G3, "A
  steers left: heading change 0.04 rad"). It did not come back in the other two runs and was not
  explained.

## Version 2.0.1

2.0 was released with a list of things it had not shown. 2.0.1 goes through that list. Three things in the
game changed because of what the measurements found. The rest is measurement.

What changed in the game:

- **Real time on a slow computer or phone.** 2.0 never moved the game on by more than 0.05 s a frame, so
  under 20 frames a second the whole game ran in slow motion: at 12 frames a second at 0.62 of real time
  on the Windows laptop and 0.49 on a GitHub Mac, at 5 frames a second at 0.25. 2.0.1 cuts a slow frame
  into steps of 1/60 s, up to six a frame. It keeps real time down to 10 frames a second (1.000 at 144,
  31 and 12.5 frames a second, on both computers) and runs at half speed at 5. A car reaches 30% and 60%
  of its top speed at the same moments at 12 frames a second as at 60 (0.638 and 2.187 s).
- **The radio keeps its beat.** At 4 frames a second every note is on the beat, within 1 ms, and none is
  lost. In the same test 2.0 played notes up to 0.47 of a step late and lost four steps.
- **A barrel that went up stays gone for ten minutes of play.** In 2.0 it stood again once you were 150 m
  away, like everything else. `test/barrel_rows.py` found what that was worth. Of the 48 barrels 21 stand
  alone, 6 in pairs, 15 in threes and 6 together on the Rustport dock. One shot from a car: a single barrel
  $90 (the blast and a lamp post it knocks over), a pair $165, three $380, the six on the dock $1,505, a
  chain of seven tricks at x3.5 with one star. That shot paid again on every visit. A story job paid the
  script that drives it $600 for 110 s. Cones, hydrants and lamp posts still stand again at 150 m.

What the list said, and what is known now:

- **"The sums are first guesses."** `test/economy.py` drives into everything it can find for five minutes.
  Three runs on a GitHub Mac: $83, $89 and $183 a minute ($24 to $81 after the fines of 8 or 9 arrests),
  34 to 43 things knocked over a minute, a multiplier of x3 or x4 at most. The script that drives the
  jobs earns $600 in 110 and 112 s (Hot Delivery) and $700 in 108.5 s (Shadow Run), about $330 to $390 a
  minute. So smashing pays a quarter to a half of what a job pays, and the sums stay as they are. The one
  thing that paid more than a job was the row of barrels, changed above. The nitro tank: filled 2.3 to
  3.2 times a minute, burning 12 to 17% of the time and full 30 to 47% of it. It stays as it is too.
- **"The older suites ran on a GitHub computer, not on the PC the game is built on."** Now both. On the
  ASUS, one suite at a time: `gates.py` 10/10 (129 frames a second), `havoc.py` 47/47, `thrill.py` 34/34,
  `chase.py` 13/13, `city.py` 55/55, `radio.py` 14/14, `smoke.py` 22/22, `touch.py` 10/10, `pace.py`
  11/11 and the harbor shift. On GitHub the suites moved to a Mac, which has a graphics card: all ten
  pass at the first attempt for 2.0.1, in two runs of two: the first time every required check is green
  since the suites run on GitHub. The runs after those were not all first attempts, and one was red. What
  that was is under "A red run" below.
- **"Three suites fail there for both builds."** That was the computer. On the Mac the released 2.0 passes
  `chase.py` 13/13 (the cruiser parks 5.7 to 6.9 m behind the car; the 6 m the script asked for was its
  own number and too tight, see "A red run"), `radio.py` 14/14, `gates.py`
  10/10 and `city.py` 55/55 as well. It fails only what 2.0.1 changed on purpose: 5 of 11 in `pace.py`
  and the barrel check of `havoc.py`.
- **"Four Shadow Run checks failed; why was not found."** `city.py` read 55/55 in seven runs of seven, on
  the Mac and on the ASUS, for 2.0 and for 2.0.1. The computer of the failed run drew 8 frames a second, where
  2.0 ran at 0.39 of real time, and those checks wait a fixed time. The fault itself was not replayed.
  Later runs showed a second cause, and it is the script's. It puts its car 100 m behind the pink car every
  30 ms. Nobody gets past the waterline, 477 m from the middle of the map, and the outer road runs 57 m
  inside it. When the pink car turns inland from the outer road, 100 m behind it is out at sea, and the
  game puts the car back on the waterline: 57 m behind, which is under the 60 m that count as close. So the
  game rightly began its eight seconds again and the script's fixed wait ended before the job did. That
  happened three times (once in the red run, twice in the measuring runs, at 58 and 48 m). One hold was
  recorded with its place: the car on the waterline, 36 m from where the script had put it, the gap 64 m at
  its smallest. The two checks now wait for the game to end the job and read the game's own count: 7.95 to
  8.05 s in 103 holds. In half of all holds the car is also carried 5 to 22 m from its spot away from the
  shore; what does that was not looked into.
- **"What the street costs in frames."** On Pretty graphics 1.9 draws 5,931 things in 48 groups, 128,370
  triangles; 2.0 draws 7,504 in 57 groups, about 169,500 triangles, a third more. On a GitHub Mac the
  middle frame took 7.5 to 10.0 ms for 1.9, 7.0 to 8.3 for 2.0 and 5.9 to 9.4 for 2.0.1: under the
  frame cap, no cost that can be measured. With the processor slowed four times: 14.6 to 23.4 ms for 1.9, 22.6 to 26.1 for 2.0,
  24.6 to 30.4 for 2.0.1; slowed six times the three overlap (23.6 to 27.9, 27.5 to 38.6, 25.3 to 32.1).
  With the frame cap off the Mac shows a cost after all: `test/fps_ab.py`, two builds in turn, read 124
  and 138, 140 and 187, 116 and 167, 153 and 153 frames a second for 2.0.1 and 1.9, and 136 and 144, 109
  and 109 for 2.0.1 and 2.0. So 1.9 draws up to 44% more frames when nothing holds it back, and 2.0.1
  draws what 2.0 does. On the ASUS (Intel Arc 140V) the same script read 87 to 135 frames a second for
  2.0.1, 100 and 113 for 1.9 and 122 and 124 for 2.0, on a busy PC: two runs of one build differ more
  than two builds. All of these are above the 60 a screen shows. On a
  computer with no graphics card the game draws 8 frames a second on Pretty and 13 on Fast; there 2.0 ran
  at 0.39 and 0.64 of real time and 2.0.1 runs at 0.78 and 1.00.
- **"What the police make of it."** `test/chase_bench.py` holds a car at 21 m/s on the avenue with the
  stars set and reports what is left of it after 30 s. Its first runs on a GitHub Mac said 2.0 had made a
  three-star chase far harder: 2 of 21 cars still driving for 2.0.1 and 1 of 6 for 2.0, against 14 of 21
  for 1.9. That was the script, not the game. It removed traffic every frame. The game puts a new car on
  the road for each one that goes, 7 in 100 of them a patrol car, and the script left those in. Since 2.0
  the game makes three tries every fifth of a second at speed, not one, and puts 65 in 100 of the new cars
  on the road ahead. So the script drove 2.0.1 into 10 to 17 police cars and 1.9 into 4 to 7, where three
  stars send three. The script now moves traffic out of the way and leaves it in the game, so the game
  adds none. With 3 to 5 police cars for every build the chase is the same: 11 of 16 cars still driving
  for 2.0.1, 12 of 16 for 1.9 and 5 of 8 for 2.0; 32, 31 and 33 health lost to crashes a run; 28%, 28%
  and 35% of the car left on average. At two stars 6 of 6 for 2.0.1 and for 1.9. This is a straight
  chase: the script does not dodge and uses no nitro, ramp or barrel.
- **A slow computer.** Three suites also run on a GitHub Windows computer with no graphics card (8 to 13
  frames a second). They are there to compare and fail no pull request. `chase.py`: 12/13 three times in
  the first run, because the script read the cruiser's speed one frame after the ram; it now reads the
  frame before as well, and the next run read 13/13. `havoc.py`: 46/47 in five runs of six. A bin hit at
  15 m/s leaves the car 0.95 of its speed and the check asks for more than 0.96. In the sixth the car was
  gone half way and 21 checks failed with it. The blast on the dock leaves a star, the suite then rests
  for 5 s, and in that time the police arrested the player and took the car. The script now takes the
  star off before it rests; six more runs read 46/47 and kept the car. `thrill.py`: 33, 33, 32, 33 and 33 of
  34. The getaway seen for 4 s pays $70 where the check expects $60, and once a horn was not heard; a
  sixth run did not start. The checks that fail here were not patched and no limit was changed.
- **A red run.** The third run of the suites needed a second attempt for `touch.py` (the FIRE button on a
  667 x 375 screen; why was not looked into). The fourth ran on a slower Mac and was red for the commit:
  `city.py` and `pace.py` failed three times and `chase.py` passed at its second attempt. The released 2.0
  failed `gates.py` in that run and 2.0.1 passed it. Each failure for the commit in that fourth run was
  traced, on a measuring branch on GitHub, to the script and not to the game:
  - `city.py`, "the hint says Paper Round is on foot". The check before it starts a new game, so the
    first-timer's intro is on again and the player has not left the start spot. Getting into a car there
    makes the intro clear the hint line, and with it the on-foot note the game wrote a moment before. If a
    stunt ramp stands within 45 m of the beam, the ramp tip takes the line next. `test/foot_beam.py` put a
    car on all 61 corners where that beam can stand: the note came at 61 of 61, for 2.0 and for 2.0.1. In
    15 runs of `city.py` the 4 with a ramp within 45 m failed and the other 11 passed, and with the beam
    held on a corner 44.8 m from a ramp 6 of 6 failed (3 for 2.0.1, 3 for 2.0). The script now lets the
    player stand beside the car for 0.3 s first, as somebody who walked to it, and the check also asks that
    the line is on screen: 52 of 52, 12 of them at that corner.
  - `chase.py`, the two-star cruiser that slows down behind the car. The 6 m it had to come within was the
    script's number. The cruiser brakes for a gap of 8 m and parks 5.7 to 6.9 m behind. The check now uses
    the distance at which the game itself makes an arrest, 7.5 m: 13/13 in 6 of 6 runs for 2.0.1 and 6 of
    6 for 2.0 (it came within 6.10 to 6.41 m, at 4.6 to 7.3 m/s; at three stars it arrives at 41.9 m/s).
  - `pace.py`. The bands for 30, 12 and 5 frames a second were bands on the script's own brake on the
    browser, and a slower Mac fell outside them (30.9 to 31.5, 12.67 to 12.72, 4.99 to 5.12 on GitHub).
    They are wider now (26 to 33, 10.5 to 13.5, 4.5 to 5.2). What is asked of the game, the steps a frame
    and the speed of its clock, is as it was: 11/11 in 3 of 3 runs.
  - Shadow Run "loses them": the waterline, above.

  Fixing these turned up four more faults, each in one run of `city.py` among 36: the player out of reach
  of the car after the 0.3 s (fixed: they get in from the car's own spot); a cab shift that had not
  started (the player now boards from the cab's own spot and not a cab standing in the job beam, and the
  script says why if it happens again); "They never showed", the game's own answer when it finds no place
  for the pink car, twice from one spot; and the two property checks failing without a word. The last two
  did not come back in 18 runs and now print what they saw. With the scripts as they are now: `city.py`
  55/55 in 18 of 18 runs on GitHub, and in the suites all ten Mac jobs for the commit passed at the first
  attempt in two runs in a row (45764079399 and 45766576286; the slow computer's `havoc.py` read 46/47
  three times in each, as before).

Still not shown:

- **Whether it is fun.** Nobody has played 2.0 or 2.0.1. That was the verdict on 1.9 and only Juwen can
  change it.
- **The sums were measured by a script, not tuned by play.** They stay because smashing pays less than a
  job, not because anybody found them right.
- **Every barrel on the dock in one chain.** `test/barrel_rows.py` shot all nine groups 1.5 s apart: 27 of
  27 barrels, $10,360 at x4 with four stars. That is an upper bound (the script does not aim and the
  police are taken off the road), and since 2.0.1 it can be had once in ten minutes of play. Loading the
  page again stands every barrel up again; that is as it was, and it is not closed.
- **A chase with nitro, ramps and barrels in it,** and what the patrol cars that the game now puts on the
  road ahead do to a real drive. Both need a script that dodges traffic, and there is none.
- **A real phone.** Still Chrome's phone emulation and WebKit only.
- **The slow computer's failures** listed above.
- **The chase bench and `economy.py` on the ASUS.** It went over its load limit before they ran; their
  numbers are from the GitHub Mac.
- **The hint line at the start spot.** In a new game, getting into a car within 3 m of the start spot
  clears the hint line, whatever is on it. In play that needs a car within reach of that spot, and the red
  car stands 11 m away. Found by the red run and not changed: the game could not be rebuilt and tested on
  the ASUS in this run.
- **Four things in the scripts.** Why `touch.py` once needed a second attempt for FIRE; why the game once
  found no place for the pink car; why the two property checks once failed; what carries a held car 5 to
  22 m from its spot inland. The last three print their own answer the next time they happen.

## Version 2.0 · Havoc

Juwen played 1.9 and said it was still not good enough, with no word on which part. 1.9 had changed how
the car drives and what the police do. In both releases the street itself was scenery: nothing on it
moved, a lamp post let a car straight through, a crash stopped the car dead. 2.0 changes what the street is.

- **The street breaks.** 2,197 things now stand on the kerbs: 474 cones, 410 bins, 232 news boxes, 136
  crates, 225 hydrants, 48 barrels and the 672 lamp posts, which a car drove straight through before. 16
  road works stand in the lanes. A car knocks them flying. What your car knocks over pays into the style
  card of 1.9: a cone $5; a bin, box or crate $10; a lamp post $20 (it needs 7 m/s, and its light goes
  out); a hydrant $25, with a jet of water. Seven cones at 20 m/s: $35, no health and no speed lost. A
  lamp post costs the car 7% of its speed and no health.
  Slower than 2.5 m/s a thing is only tipped over. It all stands again once you are 150 m away (since
  2.0.1 a barrel that went up stays gone for ten minutes of play).
- **Barrels blow up.** Ram or shoot a red barrel: BLAST, $40, a flash, a moment of slow motion. The blast
  reaches 7.5 m, takes up to 26 health off a car (16 at 3 m, and the car is thrown 6 m), throws people,
  and sets off the barrels next to it. One shot at the row of four on the Rustport dock sets off all four
  in 0.8 s. Your own car takes 40% of the blast it set off. The police count a blast as a crime.
- **Twelve stunt ramps.** On the parking strips of eleven streets and on the Rustport dock, each with a
  clear run-up and a clear landing. At 30 m/s (108 km/h) the car flies 37 m, 3.1 m high, for 1.1 s and
  lands unhurt: STUNT JUMP, $40 plus $5 for every 1.25 m, here $190. Under 8 m is a hop and pays nothing.
  Both maps mark the ramps orange, and green once jumped. The longest jump is kept, and all twelve pay
  $2,500. From its tall end a ramp is a wall.
- **Nitro.** Hold Shift in a car. From 12 m/s, 0.6 s of throttle adds 6.4 m/s; with nitro 13.9 m/s. The
  top speed of the test car goes from 152 to 191 km/h. A full tank lasts 3.2 s. It starts half full and
  only play fills it: 3% for each thing knocked over, 20% for a trick, 35% for a stunt jump. An orange
  bar under the car's condition shows the tank.
- **A crash is a move.** A parked car hit square from behind at 20 m/s is shoved 44 m down the road and
  you keep 14 m/s. A hit off the middle turns the other car round: a parked
  car 46 degrees, a driven one 116, your own 9. The driver of a car that was spun has no power for 0.5 to
  1.6 s, so a cruiser can be spun out of a chase.
- **People are thrown.** Somebody hit at 20 m/s goes 1.25 m into the air (0.2 m at 7 m/s).
- **Traffic where you are going.** At 30 m/s, 86% of new traffic is put on the road ahead of you
  (standing still 47%), so a fast drive has cars to pass.
- **On a phone.** A NITRO button next to GAS; it is the gas as well, so one thumb does both. RADIO moved
  to make room.
- **A new test.** `test/havoc.py` holds every rule above, 46 checks on the game's own clock. The 1.9 build
  passes 2 of the first 45. Its first runs found five faults in the new code, all fixed before release: a
  shot barrel never blew at 60 frames a second; 44 things stood inside or against a street tree; a walker
  added without a home block stopped the page; a hit on a corner turned a parked car only 23 degrees; a
  car put back on the road by the game was paid as a 303 m jump. The older suites found two more:
  `touch.py`, that a new hint named a key on a phone; `city.py`, that the tip said once near the first ramp
  took the hint line from a job. A tip now waits until the line is free, and check 46 holds that.

What this did not show when it was released (2.0.1, above, goes through this list):

- **Whether it is good enough now.** A script can check that a barrel takes 16 health at 3 m. It cannot
  say whether that is fun. Nobody has played 2.0 yet.
- **The sums are first guesses.** $5 to $40 for what is knocked over and $190 for a long jump stand next
  to story jobs that pay $250 to $3,500. They were not tuned by play; nor was how fast the tank fills.
- **What the police make of it.** A blast counts as a crime and a cruiser can be spun out. How a whole
  chase goes with barrels, ramps and nitro in it was not measured (`test/chase_bench.py` was not run).
- **No real phone.** The NITRO button ran in Chrome's phone emulation only.
- **The older suites ran on a GitHub computer, not on the PC the game is built on.** That PC was over its
  load limit with other work. The GitHub computer has no graphics card and draws 9 to 13 frames a second, so
  each suite ran there for 2.0 and for 1.9 side by side, up to three attempts each
  (`.github/workflows/suites.yml`). On the last run, for 2.0: `havoc.py` 46/46, `thrill.py` 34/34,
  `smoke.py` 22/22, `touch.py` 10/10 and the harbor shift, all at the first attempt. Three suites fail there
  for both builds. `chase.py`: the cruiser that has to stop less than 6 m behind the car stops further
  back, and the two checks after it are not reached: 6.45 to 6.97 m for 2.0 in seven runs of seven, 5.96 to
  6.45 m for 1.9, which passed one run of seven. `radio.py`: 11 or 12 of 14.
  `gates.py`: on the last run it finished for neither build (a screenshot times out after 30 s); on the
  first run, on a faster computer, it read 9/10 for 2.0 and 8/10 for 1.9. `city.py` read 53, 49 and 53 of 55
  for 2.0 and 50, 50 and 51 for 1.9: the cab fare, the helicopter and the ten-second head start wait a fixed
  time. The run of 49 failed four Shadow Run checks that 1.9 failed in no run; why was not found.
- **What the street costs in frames.** 2,197 more things are drawn. On the GitHub computer the frame rate
  gate read 11 frames a second for 2.0 and 13 for 1.9 on one run, and 9 for both on the next two. With a
  graphics card or on a phone it was not measured (`test/fps_ab.py` was not run).

Saves from 1.9 carry over (half a tank, no ramps jumped).

## Version 1.9 · Sideways

The first person to play 1.8 said it was not fun enough. This release works on six things: the jobs, how
the car drives, the police, the city, what there is to do between jobs, and the phone.

- **Odd jobs open after the first story job.** Before, **J** offered an odd job only when all six story
  jobs were done, so the story was the only thing to do for the first hour. Now **J** goes from the story
  job to an odd job and back, and each time round the odd job is another kind. On a phone the pause screen
  has the button for it.
- **The handbrake slides the car.** Hold Space with the wheel turned and the car swings round the corner
  and keeps its speed; let go and the tyres grip again within a second. With the wheel straight the
  handbrake is the brake it was. From 24 m/s (87 km/h), 0.9 s of handbrake and full lock: 1.8 turned the
  car 68 degrees and left it at 14 m/s, 1.9 turns it 84 to 91 degrees (three runs) and leaves it at 22 m/s.
- **Near misses and slides pay.** Pass a moving car at over 14 m/s with less than 1.8 m between you and it
  is a near miss: $25, or $50 past a police car. A slide pays $30 a second from 0.6 s on. Each trick goes on
  a card under the job line; another trick within 4 seconds adds half to the multiplier, up to four times.
  The sum is paid when the bar on the card runs out. A crash loses it. With wanted stars on, every trick
  pays double.
- **Losing the police pays.** Get out of their sight until they give up: $150 at two stars, $400 at three,
  $800 at four, $1,400 at five, by the most stars the chase reached. The full sum needs the police to have
  had you in sight for 10 seconds; less time pays that share. One star pays nothing. A bar under the stars
  (LOSING THEM) shows how close they are to giving up; before, the only sign was the stars blinking.
- **Two stars: no shooting at a moving car.** The open item of 1.8: with the ramming gone, gunfire was what
  wore the car down in a two-star chase. Now officers at two stars shoot only at a player on foot or in a
  car slower than 8 m/s (29 km/h). From three stars they shoot at a moving car as in 1.8.
- **A busier city with a voice.** 20 cars driving and 11 parked around you (before 15 and 9), 34 people
  walking (before 26). A driver who has to wait behind something sounds the horn after 1.2 s, each kind of
  car with its own note; a driver you pass too closely does too. With no stars on you a patrol car now and
  then answers a call somewhere: siren on, 24 m/s through the traffic, and not after you.
- **Speed can be heard and seen.** The engine has five gears: the note climbs through each and drops at the
  change; its low octave joins only when the engine works, so an idling car does not drown the radio. Tyres squeal in a slide, wind is heard from 50 km/h. The body leans out of a turn, squats under
  power and dips under the brakes. The lens widens up to 20 degrees with speed (before 14) and the edges of
  the screen darken from 80 km/h; near its top speed the car trembles.
- **On a phone.** HAND BRAKE with the stick pushed over slides the car and keeps the power on, since one
  thumb cannot hold GAS and HAND BRAKE together (the same 0.9 s slide leaves the car at 21 m/s; on 1.8 it
  left it at 6). The stick is finer near its middle: half the stick is a third of the wheel. On Android a
  crash is felt as a short vibration.
- **A new test.** `test/thrill.py` holds every rule above, 34 checks on the game's own clock. The 1.8 build
  passes 11 of them (the ones that say what must stay as it was).

What this does not show:

- **Whether it is more fun.** A script can check that a slide keeps its speed and that a near miss pays
  $25. It cannot say whether that is fun. Nobody has played 1.9 yet.
- **The sums are first guesses.** $25 for a near miss and $150 to $1,400 for a getaway stand next to story
  jobs that pay $250 to $3,500. They were not tuned by play.
- **No real phone.** The touch changes ran in Chrome's phone emulation only.
- **The offline reload on the build PC.** `test/touch.py` passes 9 of 10 there: "installs and plays
  offline" times out, for the 1.8 build in the same way (3 of 3 runs each). Why was not found.

Saves from 1.8 carry over.

## Version 1.8 · Fair Cop

The police chase is fairer. Nothing else changed.

- **Two stars is a chase, three is a ramming.** At two stars a cruiser now slows down as it reaches your
  car and stays on your bumper; officers still shoot, and they still arrest you when you stop. Before, a
  cruiser with a clear view drove into you at its top speed from two stars on. From three stars it still does.
- **Being rammed is not your crime.** A crash with a police car adds to your stars only when you drove
  into it: your own speed towards the cruiser must be over 5 m/s and at least the cruiser's speed towards
  you. Before, every crash with a police car added 1.3 wanted points, also when a cruiser hit you from
  behind while you stood still, so a chase raised its own stars.
- **One crash cannot take the whole car.** One crash with a cruiser costs your car at most 40% of its full
  health on Normal, counting every hit in the 0.6 s after the first one, also the wall you are shoved into.
  Before, one head-on ram took about three quarters of a car. Crashes without a police car are as before.
- **A moving car is harder to shoot.** Officers hit a standing car as often as before. The faster the car,
  the fewer shots hit: from 30 m/s (108 km/h), 40% as many.
- **Two new tests.** `test/chase.py` sets up crashes, gunfire and a pursuit and checks the four rules.
  `test/chase_bench.py` measures how long a car lasts in a chase. The numbers are in the Tests section.

Measured, 1.7 against 1.8 (the tables are in the Tests section):

- **In a set chase the car lasts.** A Vanta GT held at 21 m/s (76 km/h) for 30 s of game time with the
  other traffic removed. At two stars on 1.7, every run the police found (4 of 7) ended with the car
  wrecked, after 12.7 to 23 s, and the stars rose to three in 4 of the 7 runs. On 1.8, 5 of 6 runs were
  found and all five cars were still driving at 30 s, with no crash damage at all; the stars stayed at two.
  At three stars 1.7 wrecked the car in 3 of 3 runs and the stars rose to four; 1.8 wrecked it in 3 of 11
  and the stars stayed at three.
- **What it did not do.** The script that plays the jobs with key presses finishes the two police jobs
  about as often as before: Borrowed Time 3 of 6 runs on 1.7 and 2 of 3 on 1.8, Heat Wave 0 of 3 on both.
  Three runs are too few to tell those apart. Gunfire is now what wears the car down: in the two-star
  bench it took 48 to 84 of the car's 90 health in 30 s. That is the next thing to look at.
- **No person has played 1.8.** The rules are checked by script only.

Saves from 1.7 carry over.

## Version 1.7 · Tail Lights

![Shadow Run: following the pink car through Meridian at dusk](docs/shadow-run.jpg)

- **A sixth odd job that is not a race.** Shadow Run: Rico wants a car followed. Stay 12 to 60 m behind
  the pink car for 40 seconds. Closer than that for three seconds and the driver spots you; further for
  eight and you have lost them. For the first twenty seconds a gap does not count: catch up. No clock,
  no marker to reach. It pays $700.
- **The first job starts where you stand.** The yellow beam is now in the red car's own lane, 40 m ahead
  of the start spot: get in, roll forward, the job begins. The whole first job is about 270 m instead of 470.
- **Paper Round says it is on foot.** The beam is labelled ON FOOT, and the round does not start from a
  driver's seat: a line tells you to leave the car first, before the clock runs.
- **A head start in Borrowed Time.** Taking the marked car gives ten seconds before the two stars arrive
  (eight seconds and one star in the Repo Run odd job).
- **A marked way out of the heat.** In Heat Wave and Hot Parcel the road arrows lead to Mo's Respray while
  you are wanted. Losing the police out of their sight still works as before.
- **A working dock.** The shore in front of the Rustport quay is a concrete apron with a truck lane, a
  crane rail and a hazard edge; the quay has mooring bollards, floodlight masts and yard tractors. Both
  maps show it.
- **See-through buttons on a phone.** The touch buttons are fainter, so the road shows behind them.
- **All six story jobs are now played by key presses in the tests**, and so is Shadow Run. The Tests
  section below says how often the script finished each one: the two police jobs are still the hard ones.

Saves from 1.6 carry over.

## Version 1.6 · Sharp

- **A picture as sharp as the screen.** Graphics has a third choice, **Auto**, and a phone starts on it.
  1.5 started phones on Fast: 1.5 drawn pixels per point, no glow, no shadows. Auto starts at 2 pixels per
  point with the neon glow and adds shadows when the frame rate allows.
- **It measures while you play.** Below 40 frames a second it gives up shadows first, then the glow and
  half the crowd, and drawn pixels last, never under 1.5 per point on a touch screen. A step that buys no
  frame rate is given back. Above 55 for a while it climbs again. Fast and Pretty stay fixed choices.
- **Shots find their target.** On a touch screen each shot first turns the view onto the nearest target
  close to the crosshair (police first when you are wanted). Sliding the thumb on FIRE still aims by hand.
- **Arrows to steer.** Settings, Steering: Stick or Arrows. Arrows puts two buttons under the left thumb
  while you drive; on foot the stick stays.
- **CAR lights up** when a car is close enough to take, and buttons tick under the thumb on Android.
- A phone that played 1.5 is moved from Fast to Auto once; what you pick after that is kept.

## Version 1.5 · Pocket

- **Touch controls.** A thumb stick on the left walks and steers; GAS, BRAKE, HAND BRAKE and the rest sit
  under the right thumb. Drag anywhere else to look around. The buttons change with what you are doing:
  on foot, in a car, on the Sol Wheel.
- **Landscape or upright.** The screen rearranges itself for both. Landscape shows more road; upright
  widens the lens so the street still fits.
- **An icon on the home screen.** From the web address the game can be installed: it then opens full
  screen and plays with no network.
- **A sky on Safari.** On Fast graphics Safari drew the sky black. Fixed.
- Keyboard and mouse play exactly as before, and NeonCoast.html is still one file that runs on its own.

## On a phone or tablet

Open <https://juw12.github.io/neon-coast/> in Safari (iPhone, iPad) or Chrome (Android).

| On its side | Upright |
|---|---|
| ![Driving with the phone on its side: stick on the left, pedals on the right](docs/phone-landscape.jpg) | <img src="docs/phone-upright.jpg" alt="The same drive with the phone upright" width="230"> |

| Control | What it does |
|---|---|
| Left thumb, lower left | A stick appears under it. Walk, or steer the car. Push it right out to sprint. Settings can give the car two arrows instead |
| Drag the view | Look and aim |
| CAR / EXIT | In or out of any car |
| GAS, BRAKE, HAND BRAKE | Drive. BRAKE at a standstill reverses |
| NITRO | Next to GAS, since 2.0. It is the gas as well, so one thumb does both |
| FIRE / PUNCH, SWAP | Shoot or punch. Shots find a target near the crosshair; slide the thumb on FIRE to aim yourself. SWAP changes pistol and fists |
| JUMP, HORN, RADIO | As named |
| USE, CAB | Appear when they apply: in a property or Sol Wheel ring, in a City Cab |
| The round map | Tap for the whole island, tap again to close |
| II | Pause. The pause screen also starts the harbor courier shift and picks another odd job |

**Install it.** iPhone or iPad: Share, then *Add to Home Screen*. Android: browser menu, then *Install app*
or *Add to Home screen*. The icon opens the game full screen, and after that first visit it plays offline.
On an iPhone this is the only way to get rid of Safari's bars; on Android the game also goes full screen
by itself when you start.

**Good to know.** A phone starts on Auto graphics (see 1.6); Fast and Pretty are fixed choices in the
settings. On an
iPhone the ring/silent switch also silences the game. Progress is stored per browser, so Safari and the
home-screen icon each keep their own save. A laptop with a touch screen switches to touch controls at the
first finger; adding `?touch=1` to the address shows the phone layout with a mouse, `?touch=0` keeps
it off.

The phone files are `manifest.webmanifest`, `sw.js` and `icons/` (drawn by `tools/make_icons.py`). They
are only asked for on a web address; the single HTML file opened from disk asks for nothing. The installed
app asks the network first and shows its stored copy when the network fails or has not answered in four
seconds (a weak signal no longer keeps it from opening).

## Version 1.4 · Skyline

- **Buildings with outlines.** No more plain boxes: roof lips everywhere, slanted and stepped crowns, corner
  fins and water tanks on the Meridian towers, balcony bands and round penthouses on the Sol Beach hotels,
  saw-tooth roofs and yards in Rustport, chimneys in the suburbs. Beyond the Rustport waterline there is a
  quay with container stacks, three gantry cranes and a freighter.
- **Smoother edges.** A second anti-aliasing pass on Pretty graphics.
- **A learner phase.** Until your first job is done, crimes bring no stars, so the first minute cannot end
  in an arrest. After it the police watch you as before.
- **A fifth odd job, on foot.** Paper Round: four envelopes round one block against the clock for $550.
  After the story, **J** asks the contacts for another kind of odd job.
- **Three radio stations in three styles.** Neon FM (synthwave), Coast 98 (beach pop) and Low Tide (late
  night) now differ in drums, bass and tune, not only in speed. **R** in a car turns the dial.
- **More of the game played by key presses in the tests.** `test/drive.py` now plays three story jobs.

Saves from versions 1.0 to 1.3 load as they are.

## Version 1.3 · Clear Day

- **A first job inside a minute.** Get in the red car, drive to the job beam, follow the beach road to the
  Sol Wheel pier. It used to end at the respray shop on the far side of town. Until that job is done your
  car smokes when battered but cannot be wrecked.
- **Ride the Sol Wheel.** Walk to the foot of the pier and press **E** ($25). The camera goes once round the
  wheel over the beach and the city; the ride patches you up and marks the three nearest hidden packages
  with a **?** on the map. **F** gets off early.
- **A city with a daytime look.** 86 painted walls in eight designs, two per district. Parasols and towels
  on the sand, sailing boats, gulls, and the Coastliner airship lapping the island. Teal sea, warm horizon,
  walls shaded from foot to top, new colours for the Meridian towers and the Rustport sheds.
- **Police heat reaches everything.** With stars on you no cab passenger gets in, the Tune-up shop is shut
  and the wheel sells no ticket. Walking into a property you own loses the police at one or two stars.
- **Perks you can see coming.** Each package, fare or job shows a card with the distance to the next perk
  ("Body armour 4 / 5"), and an unlock is announced with what it gives.
- **A quieter screen.** The HUD is cash and health. Stars show only when you are wanted, the weapon line for
  five seconds after it changes, and the clock moved to the map and pause screens. The pause screen is three
  buttons, settings and perks; the map legend sits on the map (**M**). The title screen shows six keys.


## Version 1.2 · City Lights

- **Cab fares.** Take any yellow City Cab and press **T**. A passenger waves from the kerb: stop in the ring
  to pick up, stop in the next ring to drop off before the clock runs out. Pay is $60 plus $0.38 a metre, a
  tip for spare seconds (at most half the fare) and 10% more for each fare in a row, up to 50%.
- **Property.** Four places carry a **$** on the map. Walk into the ring and press **E** to buy ($2,000 to
  $14,000). Each pays rent by the game hour, holds up to six hours of it, and patches you up when you walk
  back in.
- **Police helicopter.** At four stars a helicopter flies in with a searchlight and keeps you in sight from
  above, so a side street no longer hides you. At five stars its gunner fires. A respray still clears it.
- **Finding the way.** Arrows on the road in your lane and a line on the minimap lead to the current
  target. **M** opens a map of the whole island with every place, your properties and the route.
- **Perks.** 5 hidden packages: 25% less damage. 10 packages: respray at half price. 10 cab fares: double
  tips. All six story jobs: 50% more rent. The pause screen shows your progress on each.
- **Odd jobs in four kinds** after the story: Rush Order, Repo Run, Block Dash and Hot Parcel (five since 1.4).
- A brighter night: lit windows, shop fronts, neon and lamps glow on Pretty graphics.

## Harbor courier shift

Choose **Harbor courier shift** at the title screen for the Hauler van, or press
**G** between story jobs using any vehicle. Stop in the numbered amber rings:
film cans at Reel Lab, a projector lamp at Electric Works, then Pier 03.
The departure clock starts once you have wheels. Earn $450 plus a time bonus;
your quickest successful run is saved separately from the six story jobs.
Pause to cancel the shift.

## Tune-up shop and landmarks

The cyan **T** on the map is the Tune-up shop. Stop your car in the ring to buy the next of three stages
($1,500, $3,000, $6,000). Each stage adds 14% acceleration and 7% top speed to the car you drive and is kept
in the save. Driving through without stopping buys nothing.

Things to steer by: the Sol Wheel (a turning Ferris wheel on a pier off Sol Beach), the Coastliner airship, the Meridian
Spire on the tallest tower, red-light masts on the other towers, smokestacks over Rustport and the gantry
cranes on its quay, and pitched roofs on the low suburb houses.

## Look test (branch `agent/look-test`, off unless the address ends in `?look=1`)

One district, the beach blocks of the first job's drive, built at a higher level of detail to see what it buys
and what it costs: hotel fronts with real depth, materials lit by the sky, a wet road that mirrors the street,
a film grade, and the red Ravager with a shaped body. Still one offline file, still all code. What is in it,
what was checked and what is not done: [hone/look-test.md](hone/look-test.md). `python test/look.py` checks it
(5 checks), `python test/look_shots.py` takes the pictures with the look off and on. Since run 16 every kind
of car has a shaped body with the look on, and the Batam map has the look by default:
[The look on the Batam map](#the-look-on-the-batam-map-run-16).

![Before and after](docs/look-test-before-after.jpg)

## Tests

Needs Python with Playwright and Chrome. Run from this folder after `python build.py`:

- `python test/gates.py` - ten pass/fail gates (offline single file, clean console, the core loop with 22
  checks, all six jobs pay, arrest, mouse look, frame rate, HUD overlap at three sizes, own names, clear first view).
- `python test/harbor.py` - the harbor courier shift from start to payout, cancel and timeout.
- `python test/city.py` - 55 checks (54 before 1.9: the one **J** check during the story became two, for the
  new rule) on cab fares, property, perks, the helicopter, the route, the map,
  saves from older versions, the Sol Wheel ride, what the police stars switch off, the learner phase, the
  **J** key, the Paper Round and its ON FOOT start rule, the building outlines, the near first beam,
  Shadow Run (seen, lost, a slow start, passed), the head start and the respray route. The Shadow Run and
  head-start checks wait on the game's own clock. Other checks still wait a fixed time, so on a busy PC a
  timer check can fail: on 1.7 it read 52, 52 and 54 of 54 in three runs in a row (a cab fare paid late,
  the helicopter not yet gone), and before the two checks used the game clock 52, 51, 51 and 49.
- `python test/chase.py` - 13 checks on the police chase rules of 1.8 (since 1.9 the two checks on shots at a
  moving car run at three stars, because two stars no longer shoots at one), all waiting on the game's own
  clock: a cruiser ramming a standing car adds no wanted points, driving into a cruiser still does, one
  crash with a cruiser takes at most 40% of the car (also when it shoves the car into a wall), a crash with
  no police car is as before, officers hit a standing car as often as before and a fast one less, at two
  stars a cruiser with a clear road slows down and stays behind the car, at three stars it rams. The 1.7
  build fails 4 of the first 8 checks.
- `python test/thrill.py` - 34 checks on what 1.9 added, all waiting on the game's own clock: the handbrake
  is a brake with the wheel straight and a slide with it turned (speed kept, degrees turned, grip back
  within a second, body lean, tyre noise), a near miss pays and a wide or slow pass does not, three in a
  row pay double, a crash loses the chain, stars double a trick, no shot at a moving car at two stars and
  shots again at three, what a getaway pays by stars and by seconds in sight, the LOSING THEM bar, a horn
  from a driver who has to wait, a patrol car on a call, five gears, wind, the wider lens, **J** before and
  after the first story job, the number of cars and people, and the phone controls for the slide. Give it
  another build to see which rules are new: `python test/thrill.py old.html` reads 11 of 34 on 1.8.
- `python test/havoc.py` - 47 checks on what 2.0 added, all waiting on the game's own clock: how many
  things stand on the street and that none stands in a tree, at a job stop, a shop or a door; what a cone,
  a lamp post and a barrel cost the car and pay; that a slow car only tips a thing over; a blast by
  distance, on a parked car, on people and on the next barrel; a ramp at 30 m/s and at 10 m/s, the map
  marks and the reward for all twelve; that a tip said once waits for a free hint line; the nitro tank,
  what fills it and what it adds; a parked car shoved, a car spun and its driver stunned; a person thrown;
  traffic put ahead at speed; the NITRO button on a phone; a save from 1.9; since 2.0.1 that a barrel
  that went up stays gone for ten minutes of play. `python test/havoc.py old.html` reads 2 of the first
  45 on 1.9 (check 46 came later and was not run on 1.9) and 46 of 47 on 2.0.
- `python test/pace.py` (since 2.0.1) - 11 checks on how fast the game runs when the screen is drawn
  slowly. The script holds every frame back to get about 30, 12 and 5 frames a second, and reads the
  game's clock against the real one, the number of steps a frame, how long a car takes to reach a speed
  and to brake, and whether the radio's notes stay on the beat at 4 frames a second. 2.0 passes 5 of 11.
- `python test/economy.py` (since 2.0.1) - not pass/fail. A script drives into everything it can find
  for five minutes and prints what that paid a minute, how many things it knocked over, the highest
  multiplier, how often the nitro tank filled and how long the nitro burned.
- `python test/barrel_rows.py` (since 2.0.1) - not pass/fail. One shot at every group of barrels that
  go up together, from a car 14 m away, and what each chain paid; then one shot at every group 1.5 s
  apart, all in one chain. The last number is an upper bound: the script does not aim, the car is moved
  by script and the police are taken off the road.
- `.github/workflows/suites.yml` (since 2.0) runs ten suites on a GitHub computer for each pull
  request that changes more than Markdown: once for the build of the commit and once for the last release from its own tag, up to three
  attempts each, with the logs kept. For 2.0 that was a Windows computer with no graphics card (9 to 13
  frames a second). Since 2.0.1 it is a GitHub Mac, which has one. A browser without a window draws
  there at 14 to 28 frames a second under its own frame cap and at 75 to 210 with the cap off, so the
  suites run with the cap off (`NEON_CHROME_ARGS`). With the cap off a screenshot now and then waits 30 s
  for a frame, so the three suites that take screenshots (gates, smoke, touch) keep the cap, and the
  frame-rate gate alone is measured in a browser of its own (`NEON_FPS_UNCAPPED=1`). Three suites
  (chase, havoc, thrill) also run on the Windows computer as "a slow computer"; they are there to
  compare and do not fail the pull request, and neither do the runs for the last release.
  `test/thrill.py` had three set-ups made steady for it (a patrol car put in a lane, the crowd counted as
  a median over 4 s, the horn taken from a car that drives towards the player; no limit changed), and
  `test/harbor.py` prints where the van is when a stop does not load.
- `python test/chase_bench.py NeonCoast.html 2 21` - how long a car lasts in a chase. It holds a Vanta GT
  at a set speed (here 21 m/s) at a set number of stars (here two) for 30 s of game time, with the other
  traffic out of the way, and reports whether the car was wrecked, the stars at the end, the damage from
  crashes and from gunfire, the most police cars on the map and where each crash was. Police arrive at
  random, so some runs are never found; those are listed, not counted as survived. Until 2.0.1 the script
  removed traffic every frame, and the game then put new cars on the road, 7 in 100 of them patrol cars
  the script left in (`... 3 21 8 old` still counts that way). The table below was measured like that.
  1.7 and 1.8 put new cars on the road in the same way, so the two were compared under the same fault;
  the numbers for 1.9, 2.0 and 2.0.1 measured the new way are under Version 2.0.1.

  | stars | build | runs | never found | chased and wrecked | stars at the end |
  |---|---|---|---|---|---|
  | 2 | 1.7 | 7 | 3 | 4 of 4 (12.7, 15.5, 20.4, 23 s) | three in 4 of 7 runs |
  | 2 | 1.8 | 6 | 1 | 0 of 5 (health left 47, 19, 7, 47, 13%) | two in all |
  | 3 | 1.7 | 3 | 0 | 3 of 3 (20.7, 27.4, 29.2 s) | four in all |
  | 3 | 1.8 | 11 | 0 | 3 of 11 | three in all |

  Crash damage at two stars on 1.8 was 0 in every run; gunfire took 48 to 84 of the car's 90 health.
  Without the two-star pursuit rule (the other three rules only) 3 of 8 two-star runs were wrecked and
  one was never found. At three stars gunfire took about 55 health on 1.7, in runs that ended after 21
  to 29 s, and about 41 in 30 s on 1.8; one of the eight 1.8 cars that lasted had under 1% health left.
  Eight of the eleven three-star 1.8 runs were made on a build without the two-star rule, which does
  not act at three stars (3 of those 8 wrecked; 0 of the 3 on the final build).
- `python test/radio.py` - 14 checks that record the three radio stations at the game's master output and
  measure them: loud enough, no clipping, the beat repeating at each station's own tempo, different tone.
  It cannot tell whether the music is pleasant.
- `python test/drive.py 5` - plays the first story job five times with key presses only (W A S D, F, J and
  Space; nothing is moved by script) and reports how many runs finished. `python test/drive.py 3 2` plays
  job 2 three times; jobs 3 to 6 and `tail` (Shadow Run) are asked for the same way. For every job but the
  first the save file is first set to "earlier jobs done". On foot the script walks along the pavements to
  the nearest parked car. A try that fails is tried again inside the run's time limit, and the result lists
  the tries, the arrests and the reason the game gave. Traffic is random, so results vary.

  Tail Lights before it was merged with 1.6 Sharp (the driving, police, job and keyboard code is the same
  in 1.7: Sharp changed the graphics settings, the touch aim and steering and one save default), one run
  at a time:

  | job | finished | time | what went wrong |
  |---|---|---|---|
  | 1 First Wheels | 3 of 3 | 29.7 to 47.9 s (1.4: 38.5 to 50.9 s) | |
  | 2 Hot Delivery | 2 of 2 | 146.8 and 222.1 s | |
  | 3 Midnight Sprint | 1 of 2 | 279.7 s, second try | other tries ran out of the race clock (measured with a second test running) |
  | 4 Borrowed Time | 1 of 2 | 204.9 s, first try | the other run: stolen car wrecked by police cars, twice |
  | 5 Heat Wave | 0 of 3 | - | arrested or taken out 8 times in 8 tries, up to five stars |
  | 6 Coastline Run | 1 of 1 | 211.2 s, first try | |
  | Shadow Run | 3 of 3 | 109.5 to 205.8 s | first try once, second try twice (spotted once, lost them once) |

  The same script is much worse when the PC is busy. Earlier the same day, with two or three browsers
  running at once and the frame rate down to 18 to 50 a second, job 2 finished 1 of 4 runs, job 5 0 of 4
  and job 6 0 of 2; job 4 finished 0 of 8 (four of those with other browsers running, four before the
  script learnt to walk along the pavements, when it could get stuck in an alley after an arrest). Two more
  runs of job 3 did not finish and their result file was lost. Releases 1.5 and 1.4 were tried in the same
  hour: 1.5 finished job 4 0 of 2 and job 2 0 of 1, 1.4 finished job 2 1 of 1. So run this test alone.

  On the merged 1.7 build, on the same busy PC in the evening: job 1 finished 3 of 3 (56.4, 80.8 and
  187.0 s; the game runs slower than the clock when the frame rate drops under 20 a second) and Shadow Run
  2 of 3 (199.0 s on the first try, 211.5 s on the second; in the third run the player was taken out on the
  way to the job beam and did not reach it in 421 s). Jobs 2 to 6 were not played again on 1.7.

  What it showed about the game on 1.7: the two police jobs are the hard ones. At two stars a police car
  with a clear view drove straight at the player at top speed, one head-on hit took most of the Vanta GT's
  health, and every such hit also counted as a crime, so the stars climbed. The 10 s head start in 1.7 did
  not change that. Release 1.8 changes those three rules and the gunfire against a moving car.

  The two police jobs again on 1.8, 1.7 and 1.8 playing at the same time on a busy PC, three runs each:

  | job | 1.7 | 1.8 | what went wrong |
  |---|---|---|---|
  | 4 Borrowed Time | 3 of 6 (most stars 5, 2, 4 and 4, 5, 3) | 2 of 3 (stars stayed at 2) | on 1.8 the stolen car was still destroyed 4 times in the three runs |
  | 5 Heat Wave | 0 of 3 (five stars in all) | 0 of 3 (most stars 3, 4, 3) | arrested or taken out on every try |

  So the stars no longer climb on their own, and the script finishes the two jobs about as often as
  before. Three runs cannot tell 2 of 3 from 3 of 6. Two things are left: gunfire, which is now what
  destroys the car at two stars, and the script itself, which stops for traffic while it is chased and
  never tries to get out of sight. The Heat Wave runs on 1.8 were made on a build without the two-star
  pursuit rule (Heat Wave is a three-star job, where that rule does not act); why the player dies on foot
  there was not looked into. Jobs 1 to 3, 6 and Shadow Run were not played again on 1.8.

- `python test/touch.py` - touch play in Chrome emulating a phone at four screen sizes, landscape and
  upright, with real touch events (two fingers where two thumbs are needed): every button, the stick, the
  look drag, the map, pause, the Sol Wheel; nothing overlapping or off screen; every hint naming a button
  and not a key; the desktop page unchanged; the manifest, icons and an offline reload from a local web
  server; and, if Playwright's WebKit is installed (`playwright install webkit`), a run on Safari's engine.
  Release 1.6 has ten checks and read 10 of 10 on the Mac. On the Windows laptop 1.7 read 7, 9 and 7 of 10
  on a busy evening: in the best run every Chrome check passed and only the Safari-engine check failed
  (4 frames in 1.5 s, then a lost WebGL context); in the other two the small-phone checks timed out and
  the aim-assist check failed once. That Safari-engine check alone fails the same way for the released 1.6
  (2 of 2 runs) and for 1.7 (2 of 2) on this laptop, whose software WebKit cannot keep up with the Auto
  graphics of 1.6 while other work is running. Before the merge, Tail Lights read 9 of 9 alone. A clean 1.7
  run on the Mac is still to do.

- `python test/batam.py` - the pass line of the Batam map, six checks (see the Batam part above). It needs
  the reference `test/batam-ref.json.gz` that `tools/batam_import.py` writes.
- `python test/batam_physics.py` - nine gates on how the car and the motorbike drive on the Batam map,
  read from the built game: the old driving and the new one in the same run, then every other vehicle
  against its real counterpart and three crashes (P13, P14), and a fact sheet
  (`test/batam-physics-facts.md`). `node test/batam_physics_core.js` is the arithmetic alone, no browser.
- `python test/batam_jobs.py` - seven gates on the paid runs of the Batam map (J1 to J7, see Paid runs
  above); it writes `test/batam-jobs-result.json` and three pictures in `test/shots/batam/`.
- `python test/batam_map.py` - twelve checks on finding a place on the Batam map and getting there (M1 to
  M12, see Where to? above): Ocarina against OpenStreetMap, the map that stays open, nine keys to a
  route, slips of the finger, kind words, a phone held both ways, the drive from the ferry terminal.
- `python test/batam_resume.py` - fourteen checks on coming back to the Batam map (R1 to R14, see An app
  you can come back to above): the note, Continue in a vehicle and on foot, seven broken saves, an account
  typed in the game, a phone that signs in and plays on, a server that does not answer, the preview
  folder as an app with the network off, two devices at once, locked saves, a new password. It starts the worker of `server/` on the same computer (it needs
  Node and `npx wrangler`). `NEON_PATIENCE=4` makes it wait four times longer for the browser on a
  computer without a graphics card; no limit of a check changes with it.
- `node test/account_logic.mjs` - thirty-six cases on the account code of the game with no browser: which
  save wins, what is sent when, a pause right after a save (A19), two devices put together, locked saves,
  a save whose answer was lost (A33 to A36). `NEON_PORT` moves its server off port 8791.
- `node server/test_server.mjs` - thirty-one cases on the sync server alone: sign up, sign in, the
  recovery code, locked saves and wrapped keys, an older save refused, the limits, deleting an account.
- `python test/live_app.py` - nine checks on the app where it is live (L1 to L9), in Chrome and WebKit. By
  hand only (`gh workflow run suites.yml -f only=live-app`): it makes and deletes one account on the live
  server, which lets one address make five an hour.

- `python test/fps_ab.py NeonCoast.html other-build.html` - frame rate of two builds measured in turn, for
  when the PC is busy and the frame-rate gate reads low.
- Every suite reads two switches: `NEON_WINDOW=1` opens a real window instead of a headless browser, and
  `NEON_CHROME_ARGS` adds Chrome flags.

Apart from the six story jobs and Shadow Run, jobs are passed by script (the car or the player is moved
between markers), so the tests do not measure how hard the other odd jobs, the cab fares or the courier
shift are. A script is also not a person: it reads the game state and never gets lost, so even a job it
finishes may be harder or easier for a player. Tested in Chrome on one Windows laptop and one Mac. The
touch controls were tested in Chrome's phone emulation and Playwright's WebKit on both, not yet on a real
iPhone or Android phone, so frame rate and feel in the hand are unknown. No gamepad controls. No real
players have tried it yet; the scores in `hone/refine_log.md` come from AI judges reading
a fact sheet and screenshots. `hone/rubric.md` holds the scoring rubric.

## Edit and rebuild

Edit the JavaScript modules or the HTML template in src/, then run
`python build.py` from this folder. Three.js r149 is vendored so the rebuild
works offline. See LICENSE for redistribution terms.
