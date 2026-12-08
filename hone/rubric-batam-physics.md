# Neon Coast - rubric BP1: how the Batam map drives (frozen 2026-12-08, run 12)

Asked for: "is it 10/10 hone? make it top real physics, can take assets related online".
Goal beyond the goal: somebody who drives a car or rides a motorbike in Batam finds that the one in the
game speeds up, stops, corners, climbs and crashes like theirs, and can still drive it with a keyboard or
a thumb. 10-anchors = what a road-car simulation gets right, in a game one file small.

Written after the plain-arithmetic part of the model had been run once outside a browser, and before any
run of the built game. The bands below were not fitted to that run: each is the cited real figure
plus or minus 15%, or a law of physics. Real figures (sources in the README): a 1.5 litre small saloon
0-100 km/h in 12 s, top speed 170 km/h, 100-0 km/h in about 40 m, 0.8 to 1.0 g sideways; a 125 cc
underbone motorbike top speed 100 to 110 km/h (105 taken), street tyres lean 40 to 50 degrees at most;
tyre on dry tarmac 1.0, wet 0.6, grass or gravel 0.3 to 0.5.

## Hard gates (checked by code: `test/batam_physics.py` in the built game, `test/batam_physics_core.js`
## for the arithmetic; a failed gate overrides any judge score)

| Gate | Check |
|---|---|
| P1 | Sedan, dry level tarmac, 100-0 km/h: 34.0 to 46.0 m, and not shorter than the law allows for its tyres (39.3 m x 0.95) |
| P2 | Sedan 0-100 km/h: 10.2 to 13.8 s. Sedan top speed: 144.5 to 195.5 km/h |
| P3 | Motorbike top speed: 89.3 to 120.8 km/h |
| P4 | Sedan cornering at its limit: 0.80 to 1.00 g sideways, never more than its tyres' 1.0 g |
| P5 | Motorbike in a steady turn leans atan(v2 / (R g)) within 3 degrees (v and R measured from where it went), and never more than 50 degrees |
| P6 | Gravity along a slope: rolling from rest in neutral on a 10% slope gains g sin(theta) less the rolling resistance within 10% (arithmetic), and on a real Batam slope of 4% or more the car rolls downhill with the brakes off and stays put with the handbrake on (built game) |
| P7 | Nothing for free: on the flat with no pedal the speed never rises; off the ground the car falls at 9.81 m/s2 within 2% |
| P8 | No going through walls: driven flat out at 10 Batam buildings, the car never ends up inside a footprint and loses health every time |
| P9 | The sea is water, not a wall: a car driven off the coast gets 5 m or more past the shore, sinks, and the player is put back on land |
| P10 | The Batam pass line still holds with the new driving: `test/batam.py` checks 1, 2, 3, 4 and 6 pass (3 is the scripted drive from the ferry terminal to the Barelang bridge, 4 is the phone frame rate against main) |
| P11 | Every existing suite is green for this commit, and the build is still one offline file that grew by no more than 60 KB |
| P12 | Whatever came from outside is named with its source and licence in the README; nothing from Rockstar; the standing security audit (`secure.py audit`) reports no critical or high finding |

## Soft criteria (council, from the fact sheet the gate run writes)

- C1 Like a real vehicle (w=0.35): 4 = arcade: speeds, stops and turns no real car could do, 7 = straight-line and cornering figures match a real car and a real motorbike and the tyres have a limit, 10 = every class behaves as its real counterpart, with weight transfer, under- and oversteer, surface, slope and flight you would recognise from driving
- C2 The world pushes back (w=0.25): 4 = flat ground and invisible walls, 7 = slopes, surfaces, buildings and water each change what the vehicle does, 10 = terrain, kerbs, bridges, water, weather and other vehicles by their mass all act on it and nothing is a magic wall
- C3 Drivable (w=0.20): 4 = real but nobody can keep it on the road with keys or a thumb, 7 = the help a real car has (anti-lock brakes, traction control, speed-sensitive steering) makes it drivable and a scripted driver crosses the island on roads only, 10 = a first-time player keeps it on the road and can slide it on purpose, shown by people playing
- C4 Proof and honesty (w=0.20): 4 = claims only, 7 = measured against cited real figures by code, 10 = all measured in the built game by a run anybody can repeat, with what was not measured said plainly
