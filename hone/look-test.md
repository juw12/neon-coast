# Look test: one district at a higher level of detail (branch `agent/look-test`)

Asked on 8 Dec 2026: why can Neon Coast not look like Meng To's Tideworks (a three.js driving game where the
cars and the city are code too; his method is public at https://github.com/MengTo/Skills). The answer was that
nothing technical stops it: until now the game used flat materials only (no reflections, no tone curve), boxes
for cars and one flat textured wall per building front. This branch tries the other way on one part of the
city, the beach blocks of the first job's drive, to see what it buys and what it costs before anything else
is touched.

It is off unless the address ends in `?look=1`. Without it the game is the game of `main`.

![Before and after](../docs/look-test-before-after.jpg)

## What is in it (`src/01b-look.js`, hooks in parts 1, 2, 3 and 4)

- **Hotel fronts with depth**, for the 8 blocks `i >= 8, j = 4..7`: piers and bands with window reveals 0.32 m
  deep, eyebrows over the windows, balconies, a deco pylon with the hotel's name down it, a stepped crown or a
  roof sign, parapet and coping; at street level a plinth, pilasters, recessed shopfronts with a room behind
  the glass, a door bay, a framed sign per shop, awnings, and at each hotel door a canopy with a neon edge,
  bulbs, two columns and two potted palms. Three kinds of building, 12 hotel names, 12 shops. The old walls
  and dressing of those buildings are taken out after they are made, so every random stream runs as before:
  `test/look.py` L1 checks that all 296 buildings stand where they stood.
- **Materials lit by the sky**: plaster, painted trim, metal, glass and car paint are physically based. A small
  copy of the sky, with a ring of coloured lights after dark, is turned into the picture they mirror, and is
  made again as the clock moves. Plaster gets rain streaks, a darker foot and uneven sheen from where it is in
  the world, with no picture stretched over a box.
- **A wet road**: the view is drawn a second time mirrored in the road (a third of the size each way, every
  other frame, the city and the cars within 80 m), and the road looks that picture up, smeared towards the
  eye, broken by grain between the puddles. Damp by day, wet as the lights come on.
- **Light**: two real lights are handed to the nearest shop fronts, hotel doors and signs; pools of light lie
  on the pavement; windows, shops, neon and signs follow the clock.
- **A film grade** in the last pass: lights roll off instead of clipping, deeper blacks, a little grain.
- **A car with a shaped body**, the Ravager (the red car at the start): one surface from measured heights and
  widths at every station down the car, wheel arches cut out of its lower edge, glass in a dark surround,
  door and hood seams, twin stripes, a grille between four round lamps, three tail lamps a side, bright
  bumpers, tyres with a shoulder on dished five-spoke rims, a soft shadow on the road. 13,290 triangles
  (the box car has 490). The other seven kinds of car are still boxes.

## Checked (MacBook Pro 15,4, Intel Iris Plus 645, Chrome without a window, 1280 x 720, 8 Dec 2026)

`python test/look.py`: 5 of 5.

| Check | Result |
|---|---|
| L1 the look buildings stand where the old ones stood | 296 buildings either way; instanced parts 7,504 off, 14,074 on |
| L2 the red car has a shaped body | 13,290 triangles on, 490 off |
| L3 a play-through with the look on leaves a clean console | 0 problems: start, get in, drive to 25.7 m/s, a full day of the clock, a respray, a wrecked car |
| L4 the page asks for nothing outside itself | 0 requests |
| L5 frame rate, look on against off | 38 on, 62 off (62%); runs off 62 and 53, on 38 and 33 |

The frame rate was measured while another program used three processor cores on the same computer, so the two
numbers are low and the share is the part to read. Before the mirror was cut down (half size, every frame,
everything in it) the share was 42%.

`python test/look_shots.py` writes the pictures above (`test/shots/look-<view>-off.png` and `-on.png`).

## Not done, and what it would take

- **Not judged.** No council scored it and Juwen has not played it. The pictures are a first round by one maker.
- **Not at Tideworks' level.** Its fronts have modelled roof tiles, cabinets and props a stop at a time, wear
  drawn per surface and characters from outside models. Here the wall detail is boxes and three drawn sheets,
  the people and seven kinds of car are still boxes, the pavement is flat and the palms are low-poly.
- **Frame rate** is the price: about 60% of `main` on an Intel laptop chip. Gate G7 (60 a second on the Arc
  140V) was not run with the look on. The mirror and the two lights cost the most.
- **Phones**: not tried. The mirror follows the glow, so it is off on the rungs without glow; the fronts, the
  materials and the car stay on.
- People and traffic further than 80 m do not show in the wet road. The job beam does not either.
- The suites of `test/` run with the look off, as on `main`; none was run with it on except `test/look.py`.

## Run 16 (2026-12-09): onto the Batam map, and six more cars

Branch `agent/batam-look` (the look test merged onto `agent/batam-map` at `89f8355`; `build.py` was the only
file both had changed). What changed in the look itself:

- `LOOK_CARS` has a profile for every kind of car. `lookCarParts` reads from the profile what it had as the
  Ravager's own numbers: where the hood meets the windshield, whether there is a rear window, a quarter
  glass, stripes, round lamps or square ones, bars in the grille, three tail lamps or two, a tall back
  (`tall`), a wing, a lit sign (`sign`), black doors (`panel`), a light bar (`bar`, two lamps of their own
  in `lookCar` because the game switches them), a load bed (`bed`), bigger wheels (`wheel`).
- One rule for a new profile: the belt line has to clear the top of each wheel arch (`axleY + arch`) by
  0.09 m, or the flank folds. `python tools/look_cars_sheet.py` prints the smallest step down the flank for
  every kind and draws them all from three sides, without a browser.
- On the Batam map `startLook` builds the sky light and stops; `updateLook` renews it; the mirror in the
  road is not drawn (`renderFrame`). `LOOK.on` is true there unless `?look=0` or a coarse pointer.
- `LOOK.read()` and `LOOK.kinds` are what `test/batam_look.py` reads.
- The island's glass (`buildLookIsland`, `4178951`). The 123,585 buildings share two Lambert materials,
  `buildingMat` and `shopMat`, so the whole island is two edits. `lookGlassMasks` draws where the glass is
  (white panes on black, 512 for the windows, 1024 by 128 for the shop fronts, the mullion and the roller
  shutter left black) and that goes in as `specularMap`. The mirror picture is the sky dome drawn into a 64
  cube (`WebGLCubeRenderTarget`, `CubeCamera`) each time the clock has moved 0.2 h: three.js r149 gives a
  Lambert material a mirror only from a real cube picture. `combine` is `MixOperation`, and `reflectivity`
  is 0.72 times (1 - `nightAmount`), set in `updateLookIsland`, so after dark the lit rooms show as before.
  `LOOK.read().glass` and `.mirror_share` are what K1, K2 and K4 read.
- The island's ground (`lookGroundGrain`, `1e26e97`, softened in `172c20e`). A 256 sheet: red is grain,
  green is patches, both average one half so the small copies seen far away are plain grey and the ground
  there does not change. `bCutout` in `src/03e-batam-world.js` multiplies it into the near ground
  (`vUv * 64` is 4 m, `vUv * 8` is 32 m; a chunk is 256 m) and leaves the far sheet alone. Its strength is
  0.84 to 1.16 for the grain and 0.88 to 1.12 for the patches. `LOOK.read().grain` is what K1 and K2 read.

Open from the first note, still open: the frame rate on the ASUS, people, a judge. Closed: the other kinds of
car. The first note said run 48103651475 was not read: it belongs to pull request 25 and was not read here either.

## Run 18 (2026-12-09): a judge for the picture, and round 6

- Rubric `hone/rubric-batam-look.md` (BL1), frozen at `2fd6b1d` before any score. Views and sheets:
  `hone/judge/bl-views.md`. Judge: Pega-Vision, Pega-Thinking, GLM-5.3-Flash, score and side-by-side pair.
- Round 6 (`4d51d3c`), kept: trees with crowns, wall foot shade, parapets, awnings, rounded people, rounded
  motorbike and rider. 5.5 to 6.28. Pair against the baseline: for 7, against 0, ties 8.
- Rounds 7 (`4afbeea`) and 8 (`b15c6bb`), not kept: gates green, pairs against round 6 won (4 and 3 votes for,
  none against), score 5.63 and 6.01, no gain of 0.3. They are on `try/batam-look-r8`.
- Stopped on a plateau at 6.28 of 10. Pass mark 8.5. The full table, the judge log and what would move the
  score are in `hone/refine_log.md`, run 18.
- The same pictures scored twice differ by up to 0.6: the score of a version is the mean of its scorings.
- The view "wood" is the same spot as "trees" (the map has no wood there): fix before the next loop.
- Merged with `agent/batam-map` in `fe86460` (lamps, palms, shop paints, K7). The look is 7 of 7 in run
  48257043454; the merged picture scored 6.23 and tied round 6 in 15 of 15 comparisons.
