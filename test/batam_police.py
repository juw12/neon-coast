"""The police on the Batam map, checked in real Chrome: python test/batam_police.py

Gates P1 to P21. The built game (NeonCoast.html#batam) is opened and played by its own code. To get through a
chase in seconds the checks step the game themselves (NEON.batam.police.run: the same update, 60 steps to the
second, no pictures in between), seat the player with NEON.batam.carAt, and let the driver of test/batam.py
(NEON.batam.drive) take the wheel. Stars are given the way the game gives them (NEON.crime) or set
(NEON.setWanted) where a gate needs a certain number.

The police stations are compared with test/batam-ref.json.gz: the raw OpenStreetMap positions that
tools/batam_import.py wrote before it packed anything, projected here by the test's own formula.

P1  at the start: no stars, the star row is there and unlit, the title says the police are on this map
P2  a crime gives a star and the row shows it
P3  a patrol car joins on a road, 85 to 215 m away, with a way to the player
P4  it comes to a player who stands still, over the roads: on tarmac, never in the water or through a building,
    and the player is not "lost" while it is still on its way
P5  standing still next to it: BUSTED, set free at the nearest police station of OpenStreetMap, 10% of the cash
    and half the ammunition gone, no stars
P6  every police station of the OpenStreetMap extract is in the list of places, where it is, and "police" and
    "polisi" find them
P7  a chase by car at two stars, the traffic off, driven three times, each in one go in the page: the patrol cars
    keep to the roads, catch up (10 s in sight, or an arrest), and do not ram (nor shove each other into the player)
P8  out of sight long enough: "You lost them", no stars, the pay for the getaway by the rule. It starts from a
    chase that ended free at two stars: the last of P7, or up to three more, and it says which
P9  where no patrol car can come, the stars still end: after the first-sight wait and the time out of sight
P10 a bump with a car in traffic counts against the player only when the player drove into it: hit from behind
    while standing gives no points, driving into a car that stands gives the 0.3 of the city
P11 a walker looks before it crosses: it waits on the kerb for a car that comes, crosses behind it, and when the
    cars do not end it turns back after 14 s. (The same walker without the rule is shown next to it: run down.)
P12 shot down: patched up at the nearest hospital of the map; four stars bring the helicopter; nothing logged
P13 a quiet town: with the traffic on a patrol car answers a call (one car, siren on, on a road 85 to 215 m away, no
    star for the player); with the traffic off (the checks of the driving take it off for a clear road) none sets out
P14 the traffic gives way: a van from a side road and a rider on the through road, set to meet at a junction 20
    times (both ways along the road, the van turning either way, five distances). Nobody is hit, the rider is
    never held up (its time alone through the junction, plus half a second), and the van gets through too
P15 to P17 the traffic along a road: a queue round a bend behind a van that stops for good, a fork, a car that
    stands in the lane with a driver coming the other way (their own lines say what is counted)
P18 the checks' driver goes round what stands in its lane with nobody driving it: a motorbike, a car and a van
    lying across the lane at three places, nine runs. All past, no health lost, the thing not pushed
P20 nose to nose with one that has a driver and does not move: the checks' driver stands at least 10 s, then goes
    round it. Nine runs, all past, nothing touched
P21 a knot: two that stand together in the lane (two riders who wait for each other, a motorbike down and the
    car it ran into, a van nose to nose and a rider beside it), each at three places. The checks' driver goes
    round the whole knot in one go. Nine runs, all past, nothing touched
P19 no wall in a lane: road points all over the island, a spot where a driver keeps in each lane, and a wall
    within 1.2 m of at most 0.5% of them. The test looks at the outlines itself

Settings (environment): NEON_WINDOW, NEON_CHROME_ARGS as in test/batam.py.
"""
import gzip
import json
import math
import os
import sys
from pathlib import Path

from playwright.sync_api import sync_playwright

WINDOW = os.environ.get("NEON_WINDOW") == "1"
EXTRA_ARGS = os.environ.get("NEON_CHROME_ARGS", "").split()
BASE_ARGS = ["--autoplay-policy=no-user-gesture-required", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist"]
ROOT = Path(__file__).resolve().parent.parent
GAME = ROOT / "NeonCoast.html"
URL = GAME.as_uri() + "?look=0#batam"
SHOTS = ROOT / "test" / "shots" / "batam"
REF = ROOT / "test" / "batam-ref.json.gz"
GATES = 21

# the rules as the README states them; the game's own numbers are read too and must agree
COP_FROM, COP_TO = 85.0, 215.0     # m from the player a patrol car joins at
COPS_PER_STAR = [0, 1, 2, 3, 4, 6]
STAR_PTS = [0, 1, 3, 6, 10, 15]
SIGHT_WAIT = 25.0                  # s the clock that loses them waits for a first sight, at most
GETAWAY_PAY = [0, 0, 150, 400, 800, 1400]
GETAWAY_SEEN = 10.0                # s in sight for the full sum
ARREST_REACH = 7.5                 # m
QUIET_TRIES = 5                    # calls that come due with the traffic off
FEE = 0.1
STATION_REACH = 60.0               # m from the station's place in OpenStreetMap to the kerb the player is set free at
PLACE_REACH = 25.0                 # m between a station in the list of places and in OpenStreetMap
COME_LIMIT = 45.0                  # s a patrol car may take to a player who stands still
ROAD_SHARE = 0.97                  # of the samples of a patrol car that follows the road, on tarmac
BUMP_PTS = 0.3                     # points for a bump with the traffic the player drove into
COP_OFF_ROAD = 8.0                 # m past the edge of the nearest road a patrol car may be in a chase, at most
COP_GAP = 7                        # m a patrol car stays behind the one in front of it (centre to centre)
CHASES = 3                         # times the chase of P7 is driven
MORE_CHASES = 3                    # more chases for P8 when the last one of P7 did not end free at two stars
KERB_PATIENCE = 14.0               # s a walker waits for a gap before it turns back
KERB_STAY = 1.2                    # m from the corner of the kerb a walker that waits may be
CLOCK_STEP = 0.05                  # s: the clock that loses them is set back every step of the wait, so it never shows more than one step
MAIN_FROM = 55                     # m from the junction the rider of P14 starts at, at 14 m/s
SIDE_FROMS = [14, 20, 26, 32, 38]  # m from the junction the van starts at, at 8 m/s
HELD_UP = 0.5                      # s the rider may take longer through the junction than alone
CROSS_LIMIT = 25                   # s for both to be through
GAVE_WAY = 4                       # crossings of the 20 in which the van has to have slowed for the rider, at least

QUEUE_SECS, QUEUE_PAST = 16, 40        # s the queue of P15 drives behind the van; s the three behind it have to get past it once it stands
QUEUE_GAP = 4.0                    # m between two of the queue (centre to centre), at the least
MERGE_MAIN = 60                    # m from the fork the driver that goes first starts at, at 12 m/s
MERGE_SIDES = [20, 26, 32, 38, 44, 50, 56, 62]  # m from the fork the van that joins starts at, at 8 m/s
MERGE_LIMIT = 30                   # s for both to be through
MERGE_HELD = 1.0                   # s the one that goes first may take longer than alone
MERGE_WAITED = 3                   # meetings of the 8 in which the van has to have held back, at least
ROUND_FROMS = [0, 55, 70, 85, 100, 115, 130]    # m beyond the standing car the oncoming driver of P17 starts at (0: nobody comes)
ROUND_LIMIT = 30                   # s for the van to be past the standing car and the oncoming driver past both
PASS_KINDS, PASS_SIDES = ["bike", "sedan", "van"], [-1.4, 0, 1.0]   # what lies in the lane of P18, and m to the left of where the driver keeps
PASS_LIMIT = 60                    # s for the checks' driver to be 40 m past it
PASS_MOVED = 0.1                   # m it may have been pushed, at most
PASS_VERGE = 1.5                   # m the middle of the car may leave the tarmac going round it, at most
JAM_SIDES = [-1.0, 0, 0.8]         # P20: m to the left of where the driver keeps, of the one that stands nose to nose
JAM_WAIT = 10                      # s the driver has to have stood before it goes round one that has a driver, at least
# P21: the knots. Each thing: kind, m further along the road, m to the left, its turn against the road (radians), has a driver
KNOTS = [
    ["two riders who wait for each other", [["bike", 0, -1.2, 1.6, True], ["bike", 0.9, -0.3, 3.14, True]]],
    ["a motorbike down and the car it ran into", [["bike", 0, 0.2, 1.2, False], ["sedan", 4.5, -1.2, 0.3, False]]],
    ["a van nose to nose and a rider beside it", [["van", 0, 0, 3.14, True], ["bike", 1.0, 1.7, 3.14, True]]],
]
KNOT_SIDES = [-0.6, 0, 0.6]        # m to the left of where the driver keeps, of the whole knot
WALL_POINTS, WALL_SEED, WALL_R = 3000, 20, 1.2   # P19: road points, the seed, m round a spot in a lane
WALL_SHARE = 0.005                 # of the lane spots, with a wall that near, at most (the build before run 20: 0.0262)

# P18: something stands in the lane of the checks' driver with nobody driving it. Arguments: the start, the kinds, m to
# the left of where the driver keeps (a list), s at most.
AUTO_ROUND = r"""([hx, hz, kinds, sides, limit]) => {
  const B = NEON.batam, m = B.map;
  const edgeAt = (e, s) => {
    let j = m.eo[e], left = Math.max(0, s);
    const end = m.eo[e + 1] - 1;
    for (;;) {
      const seg = Math.hypot(m.px[j + 1] - m.px[j], m.pz[j + 1] - m.pz[j]) || 1;
      if (left <= seg || j + 1 === end) {
        const ux = (m.px[j + 1] - m.px[j]) / seg, uz = (m.pz[j + 1] - m.pz[j]) / seg;
        left = Math.min(left, seg);
        return { x: m.px[j] + ux * left, z: m.pz[j] + uz * left, ux, uz };
      }
      left -= seg;
      j++;
    }
  };
  // the two-way road nearest the start: class 2 to 5, 300 m or longer, at least 3 m to a side, no corner of over 12 degrees in its first 260 m
  let best = null;
  for (let e = 0; e < m.eLen.length; e++) {
    const cls = m.ef[e] & 7;
    if ((m.ef[e] & (8 | 16)) || cls < 2 || cls > 5 || m.eLen[e] < 300 || m.eHalf[e] < 3) continue;
    const p0 = edgeAt(e, 0);
    const d = Math.hypot(p0.x - hx, p0.z - hz);
    if (best && d >= best.d) continue;
    let worst = 0, prev = edgeAt(e, 0);
    for (let s = 10; s <= 260; s += 10) {
      const q = edgeAt(e, s);
      worst = Math.max(worst, Math.acos(Math.max(-1, Math.min(1, prev.ux * q.ux + prev.uz * q.uz))));
      prev = q;
    }
    if (worst > 0.21) continue;
    best = { e, d, worst };
  }
  if (!best) return null;
  const e = best.e, half = m.eHalf[e], lane = half * 0.5;
  const start = edgeAt(e, 10), goal = edgeAt(e, 250);
  const rows = [];
  let meAt = null;
  B.traffic.people = false;
  for (const kind of kinds) for (const side of sides) {
    NEON.setWanted(0);
    if (!meAt) { const me = B.carAt(start.x, start.z, 'sedan'); meAt = [me.x, me.z, me.h]; }
    B.phys.put(meAt[0], meAt[1], meAt[2], 0);
    const car = NEON.player.car;
    if (B.auto) Object.assign(B.auto, { jam: 0, wait: 0, shift: 0, round: null, rounds: [], jammed: [], squeezed: false, back: 0, still: 0 });   // every run starts as the first
    // it stands in the driver's lane 100 m on, `side` m left of where the driver keeps, across the road, with nobody on it
    const p = edgeAt(e, 110);
    const off = lane + side;
    const thing = NEON.addVehicle(kind, p.x + p.uz * off, p.z - p.ux * off, Math.atan2(p.ux, p.uz) + 1.2, null);
    const hp = [car.hp, thing.hp];
    const at0 = [thing.x, thing.z];
    B.setRoute(goal.x + goal.uz * lane, goal.z - goal.ux * lane);
    let steps = 0, nearest = 1e9, stood = 0, out = 0, arrived = false;
    const along = () => (car.x - p.x) * p.ux + (car.z - p.z) * p.uz;
    while (steps < limit * 60 && along() < 40) {
      const got = B.drive(6, 0);
      steps += 6;
      nearest = Math.min(nearest, Math.hypot(car.x - thing.x, car.z - thing.z));
      if (Math.abs(car.vf) < 0.5) stood += 0.1;
      // how far the middle of the car gets from the tarmac
      const lat = (car.x - p.x) * p.uz - (car.z - p.z) * p.ux;
      out = Math.max(out, Math.abs(lat) - half);
      if (got.arrived) { arrived = true; break; }
    }
    rows.push({ kind, side, secs: +(steps / 60).toFixed(1), past: along() >= 40 || arrived, lost: [+(hp[0] - car.hp).toFixed(2), +(hp[1] - thing.hp).toFixed(2)],
      nearest: +nearest.toFixed(2), stood: +stood.toFixed(1), out: +out.toFixed(2), moved: +Math.hypot(thing.x - at0[0], thing.z - at0[1]).toFixed(2) });
    NEON.removeVehicle(thing);
  }
  B.traffic.people = true;
  return { e, d: Math.round(best.d), cls: m.ef[e] & 7, half, rows };
}"""

# P20: the same road, but what stands in the lane has a driver, faces the car and does not move. Arguments as P18.
AUTO_JAM = r"""([hx, hz, kinds, sides, limit]) => {
  const B = NEON.batam, m = B.map;
  const edgeAt = (e, s) => {
    let j = m.eo[e], left = Math.max(0, s);
    const end = m.eo[e + 1] - 1;
    for (;;) {
      const seg = Math.hypot(m.px[j + 1] - m.px[j], m.pz[j + 1] - m.pz[j]) || 1;
      if (left <= seg || j + 1 === end) {
        const ux = (m.px[j + 1] - m.px[j]) / seg, uz = (m.pz[j + 1] - m.pz[j]) / seg;
        left = Math.min(left, seg);
        return { x: m.px[j] + ux * left, z: m.pz[j] + uz * left, ux, uz };
      }
      left -= seg;
      j++;
    }
  };
  // the two-way road nearest the start: class 2 to 5, 300 m or longer, at least 3 m to a side, no corner of over 12 degrees in its first 260 m
  let best = null;
  for (let e = 0; e < m.eLen.length; e++) {
    const cls = m.ef[e] & 7;
    if ((m.ef[e] & (8 | 16)) || cls < 2 || cls > 5 || m.eLen[e] < 300 || m.eHalf[e] < 3) continue;
    const p0 = edgeAt(e, 0);
    const d = Math.hypot(p0.x - hx, p0.z - hz);
    if (best && d >= best.d) continue;
    let worst = 0, prev = edgeAt(e, 0);
    for (let s = 10; s <= 260; s += 10) {
      const q = edgeAt(e, s);
      worst = Math.max(worst, Math.acos(Math.max(-1, Math.min(1, prev.ux * q.ux + prev.uz * q.uz))));
      prev = q;
    }
    if (worst > 0.21) continue;
    best = { e, d, worst };
  }
  if (!best) return null;
  const e = best.e, half = m.eHalf[e], lane = half * 0.5;
  const start = edgeAt(e, 10), goal = edgeAt(e, 250);
  const rows = [];
  let meAt = null;
  B.traffic.people = false;
  for (const kind of kinds) for (const side of sides) {
    NEON.setWanted(0);
    if (!meAt) { const me = B.carAt(start.x, start.z, 'sedan'); meAt = [me.x, me.z, me.h]; }
    B.phys.put(meAt[0], meAt[1], meAt[2], 0);
    const car = NEON.player.car;
    if (B.auto) Object.assign(B.auto, { jam: 0, wait: 0, shift: 0, round: null, rounds: [], jammed: [], squeezed: false, back: 0, still: 0 });   // every run starts as the first
    // it stands in the driver's lane 100 m on, `side` m left of where the driver keeps
    const p = edgeAt(e, 110);
    const off = lane + side;
    // nose to nose: it has a driver, faces the car and does not move (pace 0)
    const thing = NEON.addVehicle(kind, p.x + p.uz * off, p.z - p.ux * off, Math.atan2(-p.ux, -p.uz), 'ai');
    Object.assign(thing.ai, { e, fwd: false, ne: -1, side: 0.2, pace: 0, lost: true });
    const hp = [car.hp, thing.hp];
    const at0 = [thing.x, thing.z];
    B.setRoute(goal.x + goal.uz * lane, goal.z - goal.ux * lane);
    let steps = 0, nearest = 1e9, stood = 0, out = 0, arrived = false;
    const along = () => (car.x - p.x) * p.ux + (car.z - p.z) * p.uz;
    while (steps < limit * 60 && along() < 40) {
      const got = B.drive(6, 0);
      steps += 6;
      nearest = Math.min(nearest, Math.hypot(car.x - thing.x, car.z - thing.z));
      if (Math.abs(car.vf) < 0.5) stood += 0.1;
      // how far the middle of the car gets from the tarmac
      const lat = (car.x - p.x) * p.uz - (car.z - p.z) * p.ux;
      out = Math.max(out, Math.abs(lat) - half);
      if (got.arrived) { arrived = true; break; }
    }
    rows.push({ kind, side, secs: +(steps / 60).toFixed(1), past: along() >= 40 || arrived, lost: [+(hp[0] - car.hp).toFixed(2), +(hp[1] - thing.hp).toFixed(2)],
      nearest: +nearest.toFixed(2), stood: +stood.toFixed(1), out: +out.toFixed(2), moved: +Math.hypot(thing.x - at0[0], thing.z - at0[1]).toFixed(2) });
    NEON.removeVehicle(thing);
  }
  B.traffic.people = true;
  return { e, d: Math.round(best.d), cls: m.ef[e] & 7, half, rows };
}"""

# P21: the same road, and a knot of two stands in the lane 100 m on (each thing: kind, m along, m to the left,
# its turn against the road, whether it has a driver). Arguments: the start, the knots, the places, the limit.
AUTO_KNOT = r"""([hx, hz, knots, sides, limit]) => {
  const B = NEON.batam, m = B.map;
  const edgeAt = (e, s) => {
    let j = m.eo[e], left = Math.max(0, s);
    const end = m.eo[e + 1] - 1;
    for (;;) {
      const seg = Math.hypot(m.px[j + 1] - m.px[j], m.pz[j + 1] - m.pz[j]) || 1;
      if (left <= seg || j + 1 === end) {
        const ux = (m.px[j + 1] - m.px[j]) / seg, uz = (m.pz[j + 1] - m.pz[j]) / seg;
        left = Math.min(left, seg);
        return { x: m.px[j] + ux * left, z: m.pz[j] + uz * left, ux, uz };
      }
      left -= seg;
      j++;
    }
  };
  // the two-way road nearest the start: class 2 to 5, 300 m or longer, at least 3 m to a side, no corner of over 12 degrees in its first 260 m
  let best = null;
  for (let e = 0; e < m.eLen.length; e++) {
    const cls = m.ef[e] & 7;
    if ((m.ef[e] & (8 | 16)) || cls < 2 || cls > 5 || m.eLen[e] < 300 || m.eHalf[e] < 3) continue;
    const p0 = edgeAt(e, 0);
    const d = Math.hypot(p0.x - hx, p0.z - hz);
    if (best && d >= best.d) continue;
    let worst = 0, prev = edgeAt(e, 0);
    for (let s = 10; s <= 260; s += 10) {
      const q = edgeAt(e, s);
      worst = Math.max(worst, Math.acos(Math.max(-1, Math.min(1, prev.ux * q.ux + prev.uz * q.uz))));
      prev = q;
    }
    if (worst > 0.21) continue;
    best = { e, d, worst };
  }
  if (!best) return null;
  const e = best.e, half = m.eHalf[e], lane = half * 0.5;
  const start = edgeAt(e, 10), goal = edgeAt(e, 250);
  const rows = [];
  let meAt = null;
  B.traffic.people = false;
  for (const [name, things] of knots) for (const side of sides) {
    NEON.setWanted(0);
    if (!meAt) { const me = B.carAt(start.x, start.z, 'sedan'); meAt = [me.x, me.z, me.h]; }
    B.phys.put(meAt[0], meAt[1], meAt[2], 0);
    const car = NEON.player.car;
    if (B.auto) Object.assign(B.auto, { jam: 0, wait: 0, shift: 0, round: null, rounds: [], jammed: [], squeezed: false, back: 0, still: 0 });   // every run starts as the first
    // the knot stands in the driver's lane 100 m on, the whole of it `side` m further left
    const p = edgeAt(e, 110);
    const made = [];
    for (const [kind, on, left, turn, driven] of things) {
      const off = lane + side + left;
      const thing = NEON.addVehicle(kind, p.x + p.ux * on + p.uz * off, p.z + p.uz * on - p.ux * off, Math.atan2(p.ux, p.uz) + turn, driven ? 'ai' : null);
      if (driven) Object.assign(thing.ai, { e, fwd: false, ne: -1, side: 0.2, pace: 0, lost: true });      // it has a driver and does not move
      made.push({ thing, hp: thing.hp, x: thing.x, z: thing.z });
    }
    const hp = car.hp;
    B.setRoute(goal.x + goal.uz * lane, goal.z - goal.ux * lane);
    let steps = 0, nearest = 1e9, stood = 0, out = 0, arrived = false;
    const along = () => (car.x - p.x) * p.ux + (car.z - p.z) * p.uz;
    while (steps < limit * 60 && along() < 40) {
      const got = B.drive(6, 0);
      steps += 6;
      for (const k of made) nearest = Math.min(nearest, Math.hypot(car.x - k.thing.x, car.z - k.thing.z));
      // pushed: from where each stood when the car was still 25 m away (a rider put down on the road settles a hand's width first)
      if (along() < -25) for (const k of made) { k.x = k.thing.x; k.z = k.thing.z; }
      if (Math.abs(car.vf) < 0.5) stood += 0.1;
      // how far the middle of the car gets from the tarmac
      const lat = (car.x - p.x) * p.uz - (car.z - p.z) * p.ux;
      out = Math.max(out, Math.abs(lat) - half);
      if (got.arrived) { arrived = true; break; }
    }
    rows.push({ name, side, secs: +(steps / 60).toFixed(1), past: along() >= 40 || arrived,
      lost: [+(hp - car.hp).toFixed(2)].concat(made.map(k => +(k.hp - k.thing.hp).toFixed(2))),
      nearest: +nearest.toFixed(2), stood: +stood.toFixed(1), out: +out.toFixed(2),
      moved: +Math.max(...made.map(k => Math.hypot(k.thing.x - k.x, k.thing.z - k.z))).toFixed(2) });
    for (const k of made) NEON.removeVehicle(k.thing);
  }
  B.traffic.people = true;
  return { e, d: Math.round(best.d), cls: m.ef[e] & 7, half, rows };
}"""

# P19: road points all over the island, a spot in each lane, and whether a wall is within r of it. Arguments: the
# start, how many points, the seed, r, and whether every building of the island is looked at too.
LANE_WALLS = r"""([hx, hz, n, seed, r, all]) => {
  const B = NEON.batam, m = B.map;
  // the test's own index of the buildings, by the box of each outline as it is now (the game only ever draws an
  // outline inwards after this, so the box stays right), on a grid of 50 m
  const CELL = 50, index = new Map();
  for (let i = 0; i < m.bo.length - 1; i++) {
    if (m.bKind[i] === 7) continue;
    let x0 = 1e9, x1 = -1e9, z0 = 1e9, z1 = -1e9;
    for (let k = m.bo[i]; k < m.bo[i + 1]; k++) {
      x0 = Math.min(x0, m.bx[k]); x1 = Math.max(x1, m.bx[k]);
      z0 = Math.min(z0, m.bz[k]); z1 = Math.max(z1, m.bz[k]);
    }
    for (let cz = Math.floor(z0 / CELL); cz <= Math.floor(z1 / CELL); cz++) for (let cx = Math.floor(x0 / CELL); cx <= Math.floor(x1 / CELL); cx++) {
      const key = cx * 100003 + cz;
      if (!index.has(key)) index.set(key, []);
      index.get(key).push(i);
    }
  }
  const own = (x, z, r) => {
    for (let cz = Math.floor((z - r) / CELL); cz <= Math.floor((z + r) / CELL); cz++) for (let cx = Math.floor((x - r) / CELL); cx <= Math.floor((x + r) / CELL); cx++) {
      for (const i of index.get(cx * 100003 + cz) || []) {
        if (m.bKind[i] === 7) continue;
        let inside = false, best = r * r;
        for (let a = m.bo[i], b = m.bo[i + 1] - 1; a < m.bo[i + 1]; b = a++) {
          const dx = m.bx[b] - m.bx[a], dz = m.bz[b] - m.bz[a];
          if ((m.bz[a] > z) !== (m.bz[b] > z) && x < (dx * (z - m.bz[a])) / dz + m.bx[a]) inside = !inside;
          const len2 = dx * dx + dz * dz;
          const t = len2 > 0 ? Math.max(0, Math.min(1, ((x - m.bx[a]) * dx + (z - m.bz[a]) * dz) / len2)) : 0;
          best = Math.min(best, (x - m.bx[a] - dx * t) ** 2 + (z - m.bz[a] - dz * t) ** 2);
        }
        if (inside || best < r * r) return { i, kind: m.bKind[i], state: 0 };
      }
    }
    return null;
  };
  // the game is asked first, which makes it draw back the buildings at that spot as it does in play (builds before
  // run 20 have nothing to ask); the answer that counts is the test's own, from the outlines as they then are
  const wall = (x, z, r) => {
    const said = B.wallAt ? B.wallAt(x, z, r) : null;
    const seen = own(x, z, r);
    if (B.wallAt && !said !== !seen) out.differ++;
    return seen ? Object.assign(seen, { state: said ? said.state : 0 }) : null;
  };
  const t0 = performance.now();
  const hit = {};
  const out = { points: 0, lanes: 0, walled: 0, byCls: {}, lanesByCls: {}, byState: {}, places: [], differ: 0 };
  for (const [x, z, e] of B.sample(n, seed)) {
    if (m.ef[e] & 16) continue;                       // on a bridge
    if (!B.nearRoad(x, z, 3, 7, hit) || hit.e !== e) continue;
    const i = hit.i;
    const len = Math.hypot(m.px[i + 1] - m.px[i], m.pz[i + 1] - m.pz[i]) || 1;
    const ux = (m.px[i + 1] - m.px[i]) / len, uz = (m.pz[i + 1] - m.pz[i]) / len;
    const half = m.eHalf[e], cls = m.ef[e] & 7;
    // where a car keeps: the game's rule for a driver (side 0.2 in the traffic is nearer the middle than this)
    const offs = m.ef[e] & 8 ? [half >= 3.4 ? half * 0.45 : 0] : [half * 0.5, -half * 0.5];
    out.points++;
    for (const off of offs) {
      out.lanes++;
      out.lanesByCls[cls] = (out.lanesByCls[cls] || 0) + 1;
      const w = wall(x + uz * off, z - ux * off, r);
      if (!w) continue;
      out.walled++;
      out.byCls[cls] = (out.byCls[cls] || 0) + 1;
      out.byState[w.state] = (out.byState[w.state] || 0) + 1;
      if (out.places.length < 8) out.places.push([Math.round(x), Math.round(z), cls, w.i, w.kind, w.state]);
    }
  }
  out.ms = Math.round(performance.now() - t0);
  if (all && B.wallAt) {
    const t1 = performance.now();
    for (let i = 0; i < m.bo.length - 1; i++) B.wallAt(m.bx[m.bo[i]], m.bz[m.bo[i]], 0.01);
    out.island = Object.assign({ ms: Math.round(performance.now() - t1) }, B.setBacks);
  }
  return out;
}"""

# P14: the staged junction. Arguments: the start, m of the rider, m of the van (a list), s at most.
CROSSING = r"""([hx, hz, mainFrom, sideFroms, limit]) => {
  const B = NEON.batam, m = B.map, P = B.police;
  // an edge as it leaves a node: its unit direction, and the point `d` metres along it from the node
  const leave = (inc) => {
    const c = inc >> 1, atB = inc & 1;
    const j0 = atB ? m.eo[c + 1] - 1 : m.eo[c], step = atB ? -1 : 1;
    const len = Math.hypot(m.px[j0 + step] - m.px[j0], m.pz[j0 + step] - m.pz[j0]) || 1;
    return { inc, c, atB, j0, step, x: m.px[j0], z: m.pz[j0], dx: (m.px[j0 + step] - m.px[j0]) / len, dz: (m.pz[j0 + step] - m.pz[j0]) / len };
  };
  const along = (l, d) => {
    let j = l.j0, left = d;
    const end = l.atB ? m.eo[l.c] : m.eo[l.c + 1] - 1;
    for (;;) {
      const seg = Math.hypot(m.px[j + l.step] - m.px[j], m.pz[j + l.step] - m.pz[j]) || 1;
      if (left <= seg || j + l.step === end) {
        const ux = (m.px[j + l.step] - m.px[j]) / seg, uz = (m.pz[j + l.step] - m.pz[j]) / seg;
        return { x: m.px[j] + ux * left, z: m.pz[j] + uz * left, ux, uz };
      }
      left -= seg;
      j += l.step;
    }
  };
  // a side road that ends on a through road, near the start: three ways, the through road straight and two-way,
  // the side road smaller, two-way, at 70 to 110 degrees, nothing on a bridge
  let best = null;
  for (let node = 0; node + 1 < m.incStart.length; node++) {
    if (m.incStart[node + 1] - m.incStart[node] !== 3) continue;
    const ways = [0, 1, 2].map((k) => leave(m.inc[m.incStart[node] + k]));
    const d = Math.hypot(ways[0].x - hx, ways[0].z - hz);
    if (d > 6000 || (best && d >= best.d)) continue;
    if (ways.some((w) => m.ef[w.c] & (8 | 16))) continue;
    for (let s = 0; s < 3; s++) {
      const a = ways[(s + 1) % 3], b = ways[(s + 2) % 3], side = ways[s];
      const cls = m.ef[a.c] & 7;
      if (cls !== (m.ef[b.c] & 7) || (m.ef[side.c] & 7) <= cls || cls > 4) continue;
      if (a.dx * b.dx + a.dz * b.dz > -0.97 || Math.abs(side.dx * a.dx + side.dz * a.dz) > 0.35) continue;
      if (m.eLen[a.c] < mainFrom + 15 || m.eLen[b.c] < mainFrom + 15 || m.eLen[side.c] < 75) continue;
      // straight for the length used: the far points lie on the line of the first metres
      const fa = along(a, mainFrom), fb = along(b, mainFrom), fs = along(side, 55);
      if (fa.ux * a.dx + fa.uz * a.dz < 0.97 || fb.ux * b.dx + fb.uz * b.dz < 0.97 || fs.ux * side.dx + fs.uz * side.dz < 0.95) continue;
      best = { node, d, a, b, side, cls, sideCls: m.ef[side.c] & 7 };
    }
  }
  if (!best) return null;
  const { a, b, side } = best;
  const nx = a.x, nz = a.z;
  // a driver on edge `l`, `d` metres from the junction and coming to it, that takes `next` there
  const driver = (type, l, d, next, speed) => {
    const p = along(l, d);
    const tx = -p.ux, tz = -p.uz;                         // towards the junction
    const off = m.eHalf[l.c] * 0.5;
    const v = NEON.addVehicle(type, p.x + tz * off, p.z - tx * off, Math.atan2(tx, tz), 'ai');
    NEON.snapLane(v);
    Object.assign(v.ai, { e: l.c, fwd: !!l.atB, ne: next.inc, side: 0, pace: 1, lost: false });
    Object.assign(v, { vx: tx * speed, vz: tz * speed, vf: speed });
    return v;
  };
  const parkAt = along(side, 65);
  const me = B.carAt(parkAt.x, parkAt.z, 'sedan');
  B.traffic.people = false;
  const rows = [];
  const out = (v) => Math.hypot(v.x - nx, v.z - nz) > 22;
  for (const [from, to, turn] of [[a, b, b], [a, b, a], [b, a, a], [b, a, b]]) {
    // the rider alone first: the time it takes through the junction with nobody in its way
    B.phys.put(parkAt.x, parkAt.z, me.h, 0);
    const alone = driver('bike', from, mainFrom, to, 14);
    let free = 0, met = false;
    while (free < limit && !(met && out(alone))) {
      P.run(3);
      free += 3 / 60;
      if (Math.hypot(alone.x - nx, alone.z - nz) < 12) met = true;
    }
    NEON.removeVehicle(alone);
    for (const sideFrom of sideFroms) {
      NEON.setWanted(0);
      B.phys.put(parkAt.x, parkAt.z, me.h, 0);
      const gave = B.traffic.gaveWay || 0;
      const main = driver('bike', from, mainFrom, to, 14);
      const van = driver('van', side, sideFrom, turn, 8);
      const hp = [main.hp, van.hp];
      let near = 1e9, steps = 0, stood = 0;
      const through = [0, 0], seen = [false, false];
      while (steps < limit * 60 && !(through[0] && through[1])) {
        P.run(3);
        steps += 3;
        near = Math.min(near, Math.hypot(main.x - van.x, main.z - van.z));
        [main, van].forEach((v, k) => {
          if (Math.hypot(v.x - nx, v.z - nz) < 12) seen[k] = true;
          if (seen[k] && !through[k] && out(v)) through[k] = steps / 60;
        });
        if (Math.hypot(van.vx, van.vz) < 0.5) stood += 3 / 60;
      }
      rows.push({
        main: from === a ? 'a to b' : 'b to a', van: turn === to ? 'joins it' : 'the other way', sideFrom, free,
        lost: [hp[0] - main.hp, hp[1] - van.hp], near, through, stood, gave: (B.traffic.gaveWay || 0) - gave,
      });
      NEON.removeVehicle(main);
      NEON.removeVehicle(van);
    }
  }
  B.traffic.people = true;
  const road = B.roadAt(nx, nz, 20);
  return { node: best.node, x: nx, z: nz, d: best.d, cls: best.cls, sideCls: best.sideCls, name: road ? road.name : '', rows };
}"""

# P15 to P17 (run 20): the traffic among itself along a road. The staged scenes share these helpers.
STAGE_EDGE = r"""
  const B = NEON.batam, m = B.map, P = B.police;
  const clamp1 = (x) => Math.max(-1, Math.min(1, x));
  // the point `s` metres along edge e from its A end, and the direction towards B there
  const edgeAt = (e, s) => {
    let j = m.eo[e], left = Math.max(0, s);
    const end = m.eo[e + 1] - 1;
    for (;;) {
      const seg = Math.hypot(m.px[j + 1] - m.px[j], m.pz[j + 1] - m.pz[j]) || 1;
      if (left <= seg || j + 1 === end) {
        const ux = (m.px[j + 1] - m.px[j]) / seg, uz = (m.pz[j + 1] - m.pz[j]) / seg;
        left = Math.min(left, seg);
        return { x: m.px[j] + ux * left, z: m.pz[j] + uz * left, ux, uz };
      }
      left -= seg;
      j++;
    }
  };
  // where a driver keeps on its road (the game's rule, with side 0.2): metres left of the middle
  const laneOf = (type, e) => {
    const half = m.eHalf[e];
    if (m.ef[e] & 8) return type === 'bike' ? half * 0.35 : half >= 3.4 ? half * 0.45 : 0;
    return type === 'bike' ? half * 0.68 : half >= 5.5 ? half * 0.72 : half * 0.5;
  };
  // a driver on edge e, `s` metres from its A end, going towards B (fwd) or A, in its lane; `more` goes into its ai
  const driver = (type, e, s, fwd, speed, more, who) => {
    const p = edgeAt(e, s);
    const tx = fwd ? p.ux : -p.ux, tz = fwd ? p.uz : -p.uz;
    const off = more && more.off !== undefined ? more.off : laneOf(type, e);
    const v = NEON.addVehicle(type, p.x + tz * off, p.z - tx * off, Math.atan2(tx, tz), who === undefined ? 'ai' : who);
    if (who === undefined) {
      NEON.snapLane(v);
      Object.assign(v.ai, { e, fwd, ne: -1, side: 0.2, pace: 1, lost: false }, more || {});
    }
    Object.assign(v, { vx: tx * speed, vz: tz * speed, vf: speed });
    return v;
  };
  const apart = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);
  // a two-way road near the start with a bend in it: 70 degrees or more between 40 and 210 m, no corner of over 29 degrees in 10 m
  const bendRoad = (hx, hz) => {
    let best = null;
    for (let e = 0; e < m.eLen.length; e++) {
      const cls = m.ef[e] & 7;
      if ((m.ef[e] & (8 | 16)) || cls < 2 || cls > 5 || m.eLen[e] < 250 || m.eHalf[e] < 3) continue;
      const p0 = edgeAt(e, 0);
      const d = Math.hypot(p0.x - hx, p0.z - hz);
      if (d > 9000 || (best && d >= best.d)) continue;
      let turn = 0, worst = 0, prev = edgeAt(e, 30);
      for (let s = 40; s <= 210; s += 10) {
        const q = edgeAt(e, s);
        const ang = Math.acos(clamp1(prev.ux * q.ux + prev.uz * q.uz));
        turn += ang;
        worst = Math.max(worst, ang);
        prev = q;
      }
      if (turn < 1.22 || worst > 0.5) continue;
      best = { e, d, turn, worst };
    }
    return best;
  };
"""

# P15: a queue round a bend behind a slow van, which then stops for good. Arguments: the start, s of the queue, s at most for the three to get past.
QUEUE = "([hx, hz, secs, stopSecs]) => {" + STAGE_EDGE + r"""
  const best = bendRoad(hx, hz);
  if (!best) return null;
  const e = best.e;
  const park = edgeAt(e, 4);                          // the player's car stands at the start of the stretch, behind them all
  const me = B.carAt(park.x, park.z, 'sedan');
  B.traffic.people = false;
  NEON.setWanted(0);
  const kept = B.traffic.kept || 0, dodged = B.traffic.dodged || 0;
  // a slow van and three behind it that would go faster
  const van = driver('van', e, 105, true, 5, { pace: 0.45 });
  const rest = [driver('bike', e, 78, true, 14, { pace: 1.2 }), driver('sedan', e, 52, true, 14, { pace: 1.1 }), driver('bike', e, 26, true, 14, { pace: 1.2 })];
  const all = [van].concat(rest);
  const hp = all.map((v) => v.hp);
  const lostNow = () => all.reduce((sum, v, k) => sum + (hp[k] - v.hp), 0);
  const res = { e, d: best.d, turn: best.turn, cls: m.ef[e] & 7, half: m.eHalf[e], len: m.eLen[e] };
  let near = 1e9, steps = 0;
  while (steps < secs * 60) {
    P.run(3);
    steps += 3;
    for (let k = 1; k < all.length; k++) near = Math.min(near, apart(all[k], all[k - 1]));
  }
  res.queue = { lost: lostNow(), near, van: +van.vf.toFixed(1), paces: rest.map((v) => +v.vf.toFixed(1)), kept: (B.traffic.kept || 0) - kept };
  // the van stops for good: nobody drives into it, and the three get past it
  van.ai.lost = true;
  const at = { x: van.x, z: van.z, ux: Math.sin(van.h), uz: Math.cos(van.h) };
  const lost0 = lostNow();
  let near2 = 1e9;
  steps = 0;
  const past = () => rest.filter((v) => (v.x - van.x) * at.ux + (v.z - van.z) * at.uz > 8).length;
  while (steps < stopSecs * 60 && past() < 3) {
    P.run(3);
    steps += 3;
    for (const v of rest) near2 = Math.min(near2, apart(v, van));
  }
  res.stop = { lost: lostNow() - lost0, near: near2, past: past(), secs: steps / 60, dodged: (B.traffic.dodged || 0) - dodged, vanV: +Math.hypot(van.vx, van.vz).toFixed(1) };
  for (const v of all) NEON.removeVehicle(v);
  B.traffic.people = true;
  const road = B.roadAt(edgeAt(e, 120).x, edgeAt(e, 120).z, 20);
  res.name = road ? road.name : '';
  return res;
}"""

# P17: a car that stands in the lane, a van behind it and a driver who comes the other way. Arguments: the start,
# m beyond the car the other starts at (0: nobody comes), s at most.
ROUND = "([hx, hz, froms, limit]) => {" + STAGE_EDGE + r"""
  const best = bendRoad(hx, hz);
  if (!best) return null;
  const e = best.e;
  const park = edgeAt(e, 4);
  const me = B.carAt(park.x, park.z, 'sedan');
  const meAt = [me.x, me.z, me.h];
  B.traffic.people = false;
  const rows = [];
  for (const from of froms) {
    NEON.setWanted(0);
    B.phys.put(meAt[0], meAt[1], meAt[2], 0);
    const dodged = B.traffic.dodged || 0;
    // a car that stands in the lane with nobody driving it on, a van that comes up behind it, and one that comes the other way
    const dead = driver('sedan', e, 150, true, 0, { lost: true });
    const van = driver('van', e, 80, true, 9);
    const other = from ? driver('sedan', e, 150 + from, false, 9) : null;
    const all = other ? [dead, van, other] : [dead, van];
    const hp = all.map((v) => v.hp);
    const at = { ux: Math.sin(dead.h), uz: Math.cos(dead.h) };
    const past = (v, sign, by) => ((v.x - dead.x) * at.ux + (v.z - dead.z) * at.uz) * sign > by;
    let steps = 0, nearDead = 1e9, nearOther = 1e9, stood = 0;
    while (steps < limit * 60 && !(past(van, 1, 12) && (!other || past(other, -1, 12)))) {
      P.run(3);
      steps += 3;
      nearDead = Math.min(nearDead, apart(van, dead));
      if (other) nearOther = Math.min(nearOther, apart(van, other));
      if (Math.hypot(van.vx, van.vz) < 0.5) stood += 3 / 60;
    }
    rows.push({ from, lost: all.map((v, k) => hp[k] - v.hp), secs: steps / 60, vanPast: past(van, 1, 12), otherPast: !other || past(other, -1, 12),
      nearDead, nearOther, stood, dodged: (B.traffic.dodged || 0) - dodged });
    for (const v of all) NEON.removeVehicle(v);
  }
  B.traffic.people = true;
  return { e, d: best.d, cls: m.ef[e] & 7, half: m.eHalf[e], rows };
}"""

# P16: two roads that run into one. Arguments: the start, m of the one that goes first, m of the one that joins (a list), s at most.
MERGE = r"""([hx, hz, mainFrom, sideFroms, limit]) => {
  const B = NEON.batam, m = B.map, P = B.police;
  // an edge as it leaves a node: its unit direction, and the point `d` metres along it from the node
  const leave = (inc) => {
    const c = inc >> 1, atB = inc & 1;
    const j0 = atB ? m.eo[c + 1] - 1 : m.eo[c], step = atB ? -1 : 1;
    const len = Math.hypot(m.px[j0 + step] - m.px[j0], m.pz[j0 + step] - m.pz[j0]) || 1;
    return { inc, c, atB, j0, step, x: m.px[j0], z: m.pz[j0], dx: (m.px[j0 + step] - m.px[j0]) / len, dz: (m.pz[j0 + step] - m.pz[j0]) / len };
  };
  const along = (l, d) => {
    let j = l.j0, left = d;
    const end = l.atB ? m.eo[l.c] : m.eo[l.c + 1] - 1;
    for (;;) {
      const seg = Math.hypot(m.px[j + l.step] - m.px[j], m.pz[j + l.step] - m.pz[j]) || 1;
      if (left <= seg || j + l.step === end) {
        const ux = (m.px[j + l.step] - m.px[j]) / seg, uz = (m.pz[j + l.step] - m.pz[j]) / seg;
        return { x: m.px[j] + ux * left, z: m.pz[j] + uz * left, ux, uz };
      }
      left -= seg;
      j += l.step;
    }
  };
  // a driver on edge `l`, `d` metres from the node and coming to it, that takes `next` there
  const driver = (type, l, d, next, speed) => {
    const p = along(l, d);
    const tx = -p.ux, tz = -p.uz;                         // towards the node
    const oneway = m.ef[l.c] & 8;
    const off = oneway ? 0 : m.eHalf[l.c] * 0.5;
    const v = NEON.addVehicle(type, p.x + tz * off, p.z - tx * off, Math.atan2(tx, tz), 'ai');
    NEON.snapLane(v);
    Object.assign(v.ai, { e: l.c, fwd: !!l.atB, ne: next.inc, side: 0, pace: 1, lost: false });
    Object.assign(v, { vx: tx * speed, vz: tz * speed, vf: speed });
    return v;
  };

  // two roads that run into one, near the start: three ways, both come in within 60 degrees of the way out and of
  // each other, legal for a one-way road, nothing on a bridge
  let best = null;
  const comesIn = (w) => !(m.ef[w.c] & 8) || w.atB;      // a one-way road runs from its A end to its B end
  const goesOut = (w) => !(m.ef[w.c] & 8) || !w.atB;
  for (let node = 0; node + 1 < m.incStart.length; node++) {
    if (m.incStart[node + 1] - m.incStart[node] !== 3) continue;
    const ways = [0, 1, 2].map((k) => leave(m.inc[m.incStart[node] + k]));
    const d = Math.hypot(ways[0].x - hx, ways[0].z - hz);
    if (d > 9000 || (best && d >= best.d)) continue;
    if (ways.some((w) => m.ef[w.c] & 16)) continue;
    for (let s = 0; s < 3; s++) {
      const out = ways[s], p = ways[(s + 1) % 3], q = ways[(s + 2) % 3];
      if (!goesOut(out) || !comesIn(p) || !comesIn(q)) continue;
      const sp = -(p.dx * out.dx + p.dz * out.dz), sq = -(q.dx * out.dx + q.dz * out.dz);
      if (sp < 0.5 || sq < 0.5 || p.dx * q.dx + p.dz * q.dz < 0.5) continue;
      const cp = m.ef[p.c] & 7, cq = m.ef[q.c] & 7;
      // the one that goes first by the rule: the bigger road, else the one that drives straighter on
      if (cp === cq && Math.abs(sp - sq) < 0.08) continue;
      const pFirst = cp !== cq ? cp < cq : sp > sq;
      const main = pFirst ? p : q, side = pFirst ? q : p;
      if (m.eLen[main.c] < mainFrom + 15 || m.eLen[side.c] < 75 || m.eLen[out.c] < 60) continue;
      best = { node, d, main, side, out, cls: m.ef[main.c] & 7, sideCls: m.ef[side.c] & 7, sMain: Math.max(sp, sq), sSide: Math.min(sp, sq) };
    }
  }
  if (!best) return null;
  const { main, side, out } = best;
  const nx = main.x, nz = main.z;
  const parkAt = along(out, 55);
  const me = B.carAt(parkAt.x + 30 * out.dz, parkAt.z - 30 * out.dx, 'sedan');
  const meAt = [me.x, me.z, me.h];
  B.traffic.people = false;
  const gone = (v) => Math.hypot(v.x - nx, v.z - nz) > 22;
  const rows = [];
  const drive = (sideFrom) => {
    NEON.setWanted(0);
    B.phys.put(meAt[0], meAt[1], meAt[2], 0);
    const merged = B.traffic.merged || 0;
    const first = driver('sedan', main, mainFrom, out, 12);
    const second = sideFrom ? driver('van', side, sideFrom, out, 8) : null;
    const both = second ? [first, second] : [first];
    const hp = both.map((v) => v.hp);
    let near = 1e9, steps = 0, stood = 0;
    const through = [0, 0], seen = [false, false];
    while (steps < limit * 60 && !(through[0] && (through[1] || !second))) {
      P.run(3);
      steps += 3;
      if (second) near = Math.min(near, Math.hypot(first.x - second.x, first.z - second.z));
      both.forEach((v, k) => {
        if (Math.hypot(v.x - nx, v.z - nz) < 12) seen[k] = true;
        if (seen[k] && !through[k] && gone(v)) through[k] = steps / 60;
      });
      if (second && Math.hypot(second.vx, second.vz) < 0.5) stood += 3 / 60;
    }
    const row = { sideFrom, lost: both.map((v, k) => hp[k] - v.hp), near, through, stood, merged: (B.traffic.merged || 0) - merged };
    for (const v of both) NEON.removeVehicle(v);
    return row;
  };
  const free = drive(0).through[0];
  for (const sideFrom of sideFroms) rows.push(drive(sideFrom));
  B.traffic.people = true;
  const road = B.roadAt(nx, nz, 20);
  return { node: best.node, x: nx, z: nz, d: best.d, cls: best.cls, sideCls: best.sideCls, sMain: best.sMain, sSide: best.sSide,
    oneway: [main, side, out].map((w) => (m.ef[w.c] & 8) ? 1 : 0), name: road ? road.name : '', free, rows };
}"""

# ---------- the test's own projection: metres east and south of the game's origin, 1:1 (as test/batam.py) ----------
ORIGIN_LAT, ORIGIN_LON = 1.085, 104.0225


def metres_per_degree(lat):
    phi = math.radians(lat)
    north = 111132.92 - 559.82 * math.cos(2 * phi) + 1.175 * math.cos(4 * phi) - 0.0023 * math.cos(6 * phi)
    east = 111412.84 * math.cos(phi) - 93.5 * math.cos(3 * phi) + 0.118 * math.cos(5 * phi)
    return north, east


M_NORTH, M_EAST = metres_per_degree(ORIGIN_LAT)


def to_xz(lat, lon):
    return (lon - ORIGIN_LON) * M_EAST, -(lat - ORIGIN_LAT) * M_NORTH


problems = []
rows = {}
P = "NEON.batam.police"


def gate(number, name, ok, detail):
    rows[number] = {"name": name, "state": "PASS" if ok else "FAIL", "detail": detail}
    print(f"{'PASS' if ok else 'FAIL'} P{number} {name}: {detail}", flush=True)


def police(page):
    return page.evaluate(f"{P}.state()")


def cops(page):
    return page.evaluate(f"{P}.cops()")


def half_up(x):
    return math.floor(x + 0.5)


def clear(page, traffic):
    """Nobody else on the map, no stars, the player on foot and whole."""
    page.evaluate("""(traffic) => {
      const B = NEON.batam;
      NEON.setWanted(0);
      if (NEON.state === 'dead') B.police.run(60 * 8, 0, true);     // down in the gate before: back on its feet first
      NEON.setWanted(0);
      B.phys.clear();
      B.traffic.on = traffic;
      B.traffic.people = true;      // people walk the kerbs in every gate here, as in the game (phys.clear keeps them off for the driving checks)
    }""", traffic)


def nearest_station(stations, x, z):
    return min(stations, key=lambda s: math.hypot(s["x"] - x, s["z"] - z))


def drive_chase(page, home, mosque):
    """One chase by car at two stars, the traffic off, from the start to the Great Mosque, in one go in the page.

    Between two calls from here the page's own clock runs on with nobody at the wheel, and at two stars a car that
    slows down is shot at: on a computer that was busy (5 calls took 25 s of the game) the driver was shot dead that
    way, which says nothing about the chase. The car is made whole again every second: the driver of the checks takes
    a sharp bend at 5 m/s, under the 8 m/s at which officers hold their fire at two stars, and is shot at there. What
    they hit is counted. It ends after 20 s in sight, at the mosque, after 70 s, or when the player is no longer free.
    """
    clear(page, False)
    page.evaluate("([x, z]) => NEON.batam.carAt(x, z, 'sedan')", home)
    # the car of the chase before stands where that one ended: away with it (and the walkers stay, as in the game)
    page.evaluate("() => { NEON.batam.phys.clear(); NEON.batam.traffic.people = true; }")
    route = page.evaluate("([x, z]) => NEON.batam.setRoute(x, z)", mosque)
    page.evaluate("NEON.setWanted(2)")
    took0 = police(page)["took"]
    run = page.evaluate("""() => {
      const B = NEON.batam, P = B.police;
      const looks = [];
      let seconds = 0, out = null, s = null;
      while (seconds < 70) {
        const car = NEON.player.car;
        if (car) car.hp = car.t.hp;
        out = B.drive(60, 0);
        seconds++;
        looks.push(P.cops());
        s = P.state();
        if (s.seenT >= 20 || out.arrived || out.state !== 'play') break;
      }
      return { seconds, looks, state: s };
    }""")
    s = run["state"]
    run["route"] = route
    run["ram"] = s["took"]["ram"] - took0["ram"]
    run["shot"] = s["took"]["shot"] - took0["shot"]
    if s["state"] == "play":
        run["end"] = "free" if s["stars"] == 2 else f"free with {s['stars']} stars"
    else:
        run["end"] = "arrested" if s["bust"] > 1 else "shot down"
    return run


def main():
    print(f"Batam, the police, {GAME.stat().st_size / 1024:.0f} KB", flush=True)
    SHOTS.mkdir(parents=True, exist_ok=True)
    facts = {}
    ref = json.loads(gzip.open(REF).read())
    stations = []
    for row in ref["police"]:
        x, z = to_xz(row["lat"], row["lon"])
        stations.append({"name": row["name"], "osm": row["osm"], "x": x, "z": z})
    with sync_playwright() as pw:
        browser = pw.chromium.launch(channel="chrome", headless=not WINDOW, args=BASE_ARGS + EXTRA_ARGS)
        context = browser.new_context(viewport={"width": 1280, "height": 720})
        page = context.new_page()
        page.on("console", lambda m: problems.append(f"console.{m.type}: {m.text}"[:300]) if m.type in ("error", "warning") else None)
        page.on("pageerror", lambda e: problems.append(f"pageerror: {e}"[:300]))
        page.goto(URL)
        page.wait_for_function("window.NEON && NEON.batam && NEON.batam.police && NEON.state === 'title'", timeout=60000)
        title_tag = page.evaluate("document.querySelector('#title .tag').textContent")
        cfg = page.evaluate(f"{P}.cfg")
        page.click("#btn-new")
        page.wait_for_function("NEON.state === 'play'", timeout=30000)
        page.wait_for_timeout(1500)
        home = page.evaluate("[NEON.batam.home.x, NEON.batam.home.z]")
        marks = page.evaluate("NEON.batam.map.landmarks")

        # ---- P1: the start
        s = police(page)
        rules = (cfg["perStar"] == COPS_PER_STAR and cfg["starPts"] == STAR_PTS and cfg["from"] == COP_FROM and cfg["to"] == COP_TO
                 and cfg["sightWait"] == SIGHT_WAIT and cfg["gap"] == COP_GAP)
        ok = (s["stars"] == 0 and s["starsSeen"] and s["starsIdle"] and s["starsShown"] == 0 and "police" in title_tag.lower()
              and "no police" not in title_tag.lower() and rules)
        gate(1, "at the start no stars, the row is there, the title says so", ok,
             f"stars {s['stars']}, row on screen {s['starsSeen']}, lit {s['starsShown']}, rules as stated {rules}, title: \"{title_tag[-70:]}\"")

        # ---- P2: a crime gives a star
        clear(page, False)
        page.evaluate("([x, z]) => NEON.batam.teleport(x, z, 0)", home)
        page.evaluate("NEON.crime(1.6)")
        try:
            page.wait_for_function("document.querySelectorAll('#stars i.on').length === 1 && !document.getElementById('stars').classList.contains('idle')", timeout=20000)
        except Exception:
            pass
        s = police(page)
        gate(2, "a crime gives a star and the row shows it", s["stars"] == 1 and s["starsShown"] == 1 and not s["starsIdle"],
             f"after a crime worth 1.6 points: stars {s['stars']}, lit on screen {s['starsShown']}")
        try:
            page.screenshot(path=str(SHOTS / "police-star.png"))
        except Exception as err:
            print("picture not taken:", err, flush=True)

        # ---- P3: a patrol car joins
        # in one go, so that no frame of the page's own clock moves the car between the step it joins in and the look at it
        first = page.evaluate("""() => {
          const P = NEON.batam.police;
          for (let k = 0; k < 600; k++) {
            P.run(1);
            const here = P.cops();
            if (here.length) return Object.assign(here[0], { joined: P.info.joined, steps: k + 1 });
          }
          return null;
        }""")
        joined = (first or {}).get("joined") or {}
        ok = (bool(first) and COP_FROM <= joined.get("d", -1) <= COP_TO and first["road"] and not first["wet"] and not first["inside"] and first["way"] >= 0
              and joined.get("way", -1) >= 0)
        gate(3, "a patrol car joins on a road near the player", ok,
             "none came in 10 s" if not first else
             f"it joined {joined.get('d', -1):.0f} m away as the crow flies ({COP_FROM:.0f} to {COP_TO:.0f}), the nearest by road of {joined.get('picks')} places "
             f"({cfg.get('picks')} by the rule), with {joined.get('way', -1):.0f} m of road to the player; at the first look {first['d']:.0f} m away, on tarmac {first['road']}")
        facts["join"] = first

        # ---- P4: it comes over the roads to a player who stands still
        samples = {"all": 0, "follow": 0, "follow_road": 0, "wet": 0, "inside": 0}
        came = None
        lost_early = False
        clock_ran = 0.0
        waited = 0.0
        for chunk in range(int(COME_LIMIT * 2)):
            out = page.evaluate(f"{P}.run(30, 6)")
            for row in out:
                for c in row[4]:
                    samples["all"] += 1
                    samples["wet"] += c[2]
                    samples["inside"] += c[3]
                    if not c[5]:
                        samples["follow"] += 1
                        samples["follow_road"] += c[1]
            s = police(page)
            if s["seenT"] == 0:
                clock_ran = max(clock_ran, s["evade"])
                waited = s["wait"]
                if s["stars"] == 0:
                    lost_early = True
            here = cops(page)
            if here and min(c["d"] for c in here) <= ARREST_REACH and came is None:
                came = (chunk + 1) * 0.5
            if came is not None or s["state"] != "play" or s["stars"] == 0:
                break
        share = samples["follow_road"] / samples["follow"] if samples["follow"] else 1.0
        ok = (came is not None and came <= COME_LIMIT and samples["wet"] == 0 and samples["inside"] == 0 and share >= ROAD_SHARE
              and not lost_early and clock_ran <= CLOCK_STEP)
        gate(4, "it comes over the roads to a player who stands still", ok,
             f"there after {came} s (limit {COME_LIMIT:.0f}), {samples['all']} samples: on tarmac while following the road {samples['follow_road']}/{samples['follow']} "
             f"(at least {ROAD_SHARE:.0%}), in the water {samples['wet']}, inside a building {samples['inside']}; before it had the player in sight "
             f"the clock that loses them stood at {clock_ran:.3f} s at most (one step of the game: {CLOCK_STEP} s allowed), lost early: {lost_early}")
        facts["come"] = {"seconds": came, "samples": samples}

        # ---- P5: busted, and set free at the nearest station
        before = police(page)
        want = nearest_station(stations, before["x"], before["z"])
        freed_hint = ""
        for _ in range(60):
            page.evaluate(f"{P}.run(30, 0, true)")
            s = police(page)
            if s["state"] == "play" and s["last"]:
                freed_hint = s["hint"]
                break
        page.evaluate(f"{P}.run(60 * 5)")
        hint_stays = police(page)["hint"] == freed_hint
        try:
            page.wait_for_timeout(1200)
            page.screenshot(path=str(SHOTS / "police-released.png"))
        except Exception as err:
            print("picture not taken:", err, flush=True)
        s = police(page)
        last = s["last"] or {}
        where = page.evaluate("NEON.batam.phys.read()")
        off = math.hypot(s["x"] - want["x"], s["z"] - want["z"])
        fee = half_up(before["money"] * FEE)
        bike = page.evaluate("""() => {
          const me = NEON.batam.phys.read();
          return NEON.vehicles ? NEON.vehicles.filter((v) => v.type === 'bike' && Math.hypot(v.x - me.x, v.z - me.z) < 8).length : -1;
        }""")
        ok = (last.get("busted") is True and s["state"] == "play" and s["stars"] == 0 and off <= STATION_REACH and s["money"] == before["money"] - fee
              and s["ammo"] == before["ammo"] // 2 and where["mask"] == 1 and not page.evaluate("([x, z]) => NEON.batam.phys.inside(x, z)", [s["x"], s["z"]])
              and bike >= 1 and freed_hint.startswith("Released from " + str(last.get("place")) + ".") and hint_stays)
        gate(5, "busted, and set free at the nearest police station of OpenStreetMap", ok,
             f"arrested: {last.get('busted')}, set free {off:.1f} m from {want['osm']} ({want['name'] or 'no name in OSM'}; limit {STATION_REACH:.0f} m), "
             f"{math.hypot(s['x'] - before['x'], s['z'] - before['z']) / 1000:.1f} km from the arrest, the game calls it \"{last.get('place')}\", "
             f"cash ${before['money']} -> ${s['money']} (fee ${fee}), ammunition {before['ammo']} -> {s['ammo']}, stars {s['stars']}, "
             f"motorbikes within 8 m: {bike}, hint: \"{freed_hint[:48]}\", still there 5 s on: {hint_stays}")
        facts["released"] = {"off": off, "station": want, "place": last.get("place")}

        # ---- P6: the stations in the list of places
        listed = page.evaluate("NEON.batam.police.stations()")
        found = {}
        for word in ("police", "polisi"):
            found[word] = page.evaluate("(w) => NEON.batam.placeSearch(w).filter((p) => p.kind === 'police').map((p) => [p.name, p.x, p.z])", word)
        worst = 0.0
        names_ok = True
        named = []
        for st in stations:
            near = min(listed, key=lambda row: math.hypot(row[2] - st["x"], row[3] - st["z"]))
            d = math.hypot(near[2] - st["x"], near[3] - st["z"])
            worst = max(worst, d)
            named.append(near[1])
            if st["name"]:
                names_ok = names_ok and near[1] == st["name"]
            else:
                names_ok = names_ok and near[1].startswith("Police station")
        ok = (len(listed) == len(stations) and len(stations) > 0 and worst <= PLACE_REACH and names_ok
              and all(len(found[w]) == len(stations) for w in found))
        gate(6, "every police station of OpenStreetMap is in the list of places", ok,
             f"{len(listed)} in the game, {len(stations)} in OpenStreetMap, furthest off {worst:.1f} m (limit {PLACE_REACH:.0f}), names as in OSM or "
             f"\"Police station, <ward>\" where it has none: {names_ok}; \"police\" finds {len(found['police'])}, \"polisi\" {len(found['polisi'])}: "
             + "; ".join(named))
        facts["stations"] = named

        # ---- P7: a chase by car at two stars
        # The traffic is off here. The driver of the checks stops for whatever is in its lane, and at two stars a car
        # slower than 8 m/s is shot at and, once it stands, arrested: with the traffic on, the chase was over after
        # 16 to 17 s four times out of four (arrested, or the car shot to pieces). That is the rule, not a chase.
        # The chase is driven CHASES times: one in seven of the single chases of run 19 ended with a patrol car run
        # into from behind by the next one and shoved into the player (8 damage), and one look does not find that.
        chase = {"all": 0, "road": 0, "follow": 0, "follow_road": 0, "wet": 0, "inside": 0, "nearest": 1e9, "most": 0, "far": 0.0,
                 "between": 1e9, "ram": 0.0, "shot": 0.0, "seen": [], "seconds": [], "ends": []}
        route = {"length": 0.0}
        for _ in range(CHASES):
            run = drive_chase(page, home, [marks["mosque"]["x"], marks["mosque"]["z"]])
            route = run["route"]
            s = run["state"]
            for here in run["looks"]:
                chase["most"] = max(chase["most"], len(here))
                for c in here:
                    chase["all"] += 1
                    chase["road"] += c["road"]
                    chase["wet"] += c["wet"]
                    chase["inside"] += c["inside"]
                    chase["nearest"] = min(chase["nearest"], c["d"])
                    chase["far"] = max(chase["far"], c["off"])
                    if not c["direct"]:
                        chase["follow"] += 1
                        chase["follow_road"] += c["road"]
                    for o in here:
                        if o is not c:
                            chase["between"] = min(chase["between"], math.hypot(o["x"] - c["x"], o["z"] - c["z"]))
            chase["ram"] += run["ram"]
            chase["shot"] += run["shot"]
            chase["seen"].append(s["seenT"])
            chase["seconds"].append(run["seconds"])
            chase["ends"].append(run["end"])
        try:
            page.wait_for_timeout(1200)
            page.screenshot(path=str(SHOTS / "police-chase.png"))
        except Exception as err:
            print("picture not taken:", err, flush=True)
        # As in P4 the share on tarmac is asked of the cars that follow the road. One that has the player's stretch of
        # road makes straight for the player and may put two wheels past the edge beside him: with the cars joining
        # nearer (the best of six places) that was up to 3 of 43 samples of all, so every sample is held to
        # COP_OFF_ROAD metres from the tarmac instead, and none may be in the water or in a building.
        share = chase["road"] / chase["all"] if chase["all"] else 0.0
        follow_share = chase["follow_road"] / chase["follow"] if chase["follow"] else 1.0
        # Caught up: the player in sight for the GETAWAY_SEEN seconds the full getaway pay asks, or arrested before that.
        # (The driver of the checks slows to a crawl where something is in its lane, and a car that hardly moves next
        # to a patrol car is arrested: 1 chase of the 16 of run 19 whose ending was looked at, after 8 s in sight.)
        caught = all(seen >= GETAWAY_SEEN or end == "arrested" for seen, end in zip(chase["seen"], chase["ends"]))
        ok = (chase["most"] >= COPS_PER_STAR[2] and chase["all"] > 0 and chase["wet"] == 0 and chase["inside"] == 0 and follow_share >= ROAD_SHARE
              and chase["far"] <= COP_OFF_ROAD and chase["nearest"] <= 15
              and caught and chase["ram"] == 0)
        gate(7, "a chase by car at two stars: the patrol cars keep to the roads and catch up", ok,
             f"{CHASES} chases of {', '.join(str(n) for n in chase['seconds'])} s on a way of {route['length']:.0f} m, the traffic off: up to {chase['most']} patrol cars "
             f"(the rule: {COPS_PER_STAR[2]}), {chase['all']} samples, on tarmac {chase['road']} ({share:.0%}), of those following the road "
             f"{chase['follow_road']}/{chase['follow']} (at least {ROAD_SHARE:.0%}), furthest from the tarmac {chase['far']:.1f} m (limit {COP_OFF_ROAD:.0f}), "
             f"in the water {chase['wet']}, inside a building {chase['inside']}, nearest to the player {chase['nearest']:.1f} m, two patrol cars nearest to each "
             f"other {chase['between']:.1f} m (centre to centre, a look every second; not part of the gate), in sight "
             f"{', '.join(f'{t:.0f}' for t in chase['seen'])} s, damage from ramming {chase['ram']:.0f} (two stars pursue, they do not ram), from shots "
             f"{chase['shot']:.0f} (the car is made whole every second: the driver takes bends at 5 m/s and officers shoot at a car under 8 m/s); "
             f"they ended: {', '.join(chase['ends'])} (not part of the gate)")
        facts["chase"] = chase

        # ---- P8: out of sight long enough
        # a place on dry land with no road a patrol car may join on within its reach: nothing can come and see
        quiet = page.evaluate("""() => {
          const B = NEON.batam;
          const marks = Object.values(B.map.landmarks);
          const xs = marks.map((m) => m.x);
          const zs = marks.map((m) => m.z);
          for (let x = Math.min(...xs); x <= Math.max(...xs); x += 150) {
            for (let z = Math.min(...zs); z <= Math.max(...zs); z += 150) {
              if (B.maskAt(x, z) !== 1 || B.phys.inside(x, z) || B.nearRoad(x, z, 300, 5, {})) continue;
              let dry = true;
              for (let a = 0; a < 8 && dry; a++) dry = B.maskAt(x + Math.sin(a * 0.785) * 60, z + Math.cos(a * 0.785) * 60) === 1;
              if (dry) return [x, z];
            }
          }
          return null;
        }""")
        facts["quiet"] = quiet
        # The getaway needs a player who is free at two stars after a chase. A chase of P7 can end otherwise by the
        # rules (arrested at a crawl next to a patrol car; a third star for people run down as they flee), so it
        # is driven again until one ends free at two stars, MORE_CHASES times at most, and what came before is told.
        more = []
        while quiet and not (s["state"] == "play" and s["stars"] == 2) and len(more) < MORE_CHASES:
            run = drive_chase(page, home, [marks["mosque"]["x"], marks["mosque"]["z"]])
            s = run["state"]
            more.append(f"{run['end']} after {s['seenT']:.0f} s in sight, damage from ramming {run['ram']:.0f}")
        told = f"; the last chase of P7 ended {chase['ends'][-1]}, so {len(more)} more driven: {'; '.join(more)}" if more else ""
        if quiet and s["state"] == "play" and s["stars"] == 2:
            before = s
            page.evaluate("([x, z]) => NEON.batam.phys.put(x, z, 0, 0, 0)", quiet)
            need = before["need"]
            page.evaluate(f"{P}.run({int((need - 1) * 60)})")
            mid = police(page)
            page.evaluate(f"{P}.run(150)")
            s = police(page)
            pay = half_up(GETAWAY_PAY[2] * min(1.0, before["seenT"] / GETAWAY_SEEN) / 10) * 10
            ok = (mid["stars"] == 2 and s["stars"] == 0 and s["money"] == before["money"] + pay and "lost them" in s["hint"].lower()
                  and (f"+${pay}" in s["hint"]) == (pay > 0))
            gate(8, "out of sight long enough: lost, and paid for the getaway by the rule", ok,
                 f"{need:.0f} s out of sight are asked at two stars; after {need - 1:.0f} s: {mid['stars']} stars, after {need + 1.5:.1f} s: {s['stars']}; "
                 f"in sight for {before['seenT']:.0f} s before, so ${pay}: cash ${before['money']} -> ${s['money']}; hint: \"{s['hint'][:50]}\"" + told)
        else:
            gate(8, "out of sight long enough: lost, and paid for the getaway by the rule", False,
                 f"not reached: quiet place {quiet}, state {s['state']}, stars {s['stars']} after the chase" + told)

        # ---- P9: where no patrol car can come the stars still end
        if quiet:
            clear(page, False)
            page.evaluate("([x, z]) => NEON.batam.teleport(x, z, 0)", quiet)
            page.evaluate(f"{P}.run(30)")
            page.evaluate("NEON.setWanted(1)")
            need = police(page)["need"]
            page.evaluate(f"{P}.run({int((SIGHT_WAIT + need - 2) * 60)})")
            mid = police(page)
            page.evaluate(f"{P}.run(300)")
            s = police(page)
            ok = mid["stars"] == 1 and mid["seenT"] == 0 and s["stars"] == 0 and s["state"] == "play"
            gate(9, "where no patrol car can come, the stars still end", ok,
                 f"one star, no road for a patrol car within 300 m: after {SIGHT_WAIT + need - 2:.0f} s still {mid['stars']} star (seen for {mid['seenT']:.0f} s, "
                 f"patrol cars on the map {len(cops(page))}), after {SIGHT_WAIT + need + 3:.0f} s: {s['stars']} (the wait for a first sight is {SIGHT_WAIT:.0f} s, "
                 f"then {need:.0f} s out of sight)")
        else:
            gate(9, "where no patrol car can come, the stars still end", False, "no quiet place found on the map")

        # ---- P10: a bump with the traffic counts when the player drove into it
        clear(page, False)
        bump = page.evaluate("""([x, z]) => {
          const B = NEON.batam, P = B.police;
          const start = B.carAt(x, z, 'sedan');
          const me = NEON.player.car;
          const fx = Math.sin(me.h), fz = Math.cos(me.h);
          const other = (gap, speed) => {
            const o = NEON.addVehicle('sedan', me.x + fx * gap, me.z + fz * gap, me.h, 'ai');
            NEON.snapLane(o);
            Object.assign(o, { x: me.x + fx * gap, z: me.z + fz * gap, h: me.h, vx: fx * speed, vz: fz * speed, vf: speed, p: null });
            return o;
          };
          // a driven car runs into the back of the player's car, which stands
          const behind = [];
          for (const speed of [9, 12, 14]) {
            NEON.setWanted(0);
            B.phys.put(start.x, start.z, start.h, 0);
            const o = other(-5.6, speed);
            const hp = me.hp;
            let pts = 0, pushed = 0;
            for (let k = 0; k < 90; k++) {
              P.run(1);
              pts = Math.max(pts, P.state().pts);
              pushed = Math.max(pushed, Math.hypot(me.vx, me.vz));
            }
            behind.push({ speed, pts, pushed, hurt: hp - me.hp, stars: P.state().stars });
            NEON.removeVehicle(o);
          }
          // the player runs into the back of a driven car that stands
          NEON.setWanted(0);
          B.phys.put(start.x, start.z, start.h, 0);
          const o = other(14, 0);
          B.phys.put(start.x, start.z, start.h, 12);
          let pts = 0;
          for (let k = 0; k < 120; k++) {
            B.phys.run(1, { hold: 12 }, 0);
            pts = Math.max(pts, P.state().pts);
          }
          NEON.removeVehicle(o);
          NEON.setWanted(0);
          return { behind, into: { speed: 12, pts } };
        }""", home)
        ok = (all(b["pts"] == 0 and b["stars"] == 0 and b["pushed"] >= 3 and b["hurt"] > 0 for b in bump["behind"])
              and BUMP_PTS - 0.02 <= bump["into"]["pts"] <= BUMP_PTS)
        gate(10, "a bump with the traffic counts against the player only when the player drove into it", ok,
             "hit from behind while standing, by a driven car at " + ", ".join(
                 f"{b['speed']} m/s: {b['pts']:.2f} points, shoved to {b['pushed']:.1f} m/s, damage {b['hurt']:.1f}" for b in bump["behind"])
             + f"; the player into a driven car that stands, at {bump['into']['speed']} m/s: {bump['into']['pts']:.2f} points (the rule: {BUMP_PTS}, a star at {STAR_PTS[1]})")
        facts["bump"] = bump

        # ---- P11: a walker looks before it crosses
        clear(page, False)
        kerb = page.evaluate("""([x, z, patience]) => {
          const B = NEON.batam, P = B.police;
          const loop = B.kerbLoop(x, z);
          if (!loop) return null;
          const pts = loop.pts;
          let dx = pts[1][0] - pts[0][0], dz = pts[1][1] - pts[0][1];
          const len = Math.hypot(dx, dz);
          dx /= len;
          dz /= len;
          const mx = (pts[1][0] + pts[2][0]) / 2, mz = (pts[1][1] + pts[2][1]) / 2;
          const wide = Math.hypot(pts[2][0] - pts[1][0], pts[2][1] - pts[1][1]);
          const h = Math.atan2(dx, dz);
          // a walker at the corner of its round where it is about to cross; rule false: the round of the city, which crosses at once
          const walker = (rule) => {
            for (const p of NEON.peds) NEON.scene.remove(p.mesh);
            NEON.peds.length = 0;
            const ped = NEON.addPed(pts[1][0], pts[1][1]);
            Object.assign(ped, { b: rule ? loop : { pts }, dir: 1, k: 2, speed: 1.5, gone: false, kerbT: 0, lookT: 0 });
            return ped;
          };
          const off = (ped) => Math.hypot(ped.x - pts[1][0], ped.z - pts[1][1]);
          const along = () => (mx - NEON.player.car.x) * dx + (mz - NEON.player.car.z) * dz;
          const car = (m, speed) => B.phys.put(mx - dx * m, mz - dz * m, h, speed);
          B.carAt(mx - dx * 40, mz - dz * 40, 'sedan');
          const res = { wide, walk: 1.5, counts: Object.assign({}, B.kerb) };
          // the car comes at 12 m/s from 40 m: with the rule, and without it
          for (const rule of [true, false]) {
            NEON.setWanted(0);
            car(40, 12);
            const ped = walker(rule);
            let far = 0, steps = 0, top = 0;
            while (along() > -6 && steps < 60 * 20) {
              B.phys.run(6, { hold: 12 }, 0);
              steps += 6;
              far = Math.max(far, off(ped));
              top = Math.max(top, P.state().pts);
            }
            const row = { secs: steps / 60, far, state: ped.state, pts: top, stars: P.state().stars };
            if (!rule) {
              res.without = row;
              continue;
            }
            res.waits = row;
            // the car has gone by and stands: the walker crosses
            car(-30, 0);
            steps = 0;
            const left = () => Math.hypot(ped.x - pts[2][0], ped.z - pts[2][1]);
            while (left() > 1.5 && steps < 60 * 30) {
              P.run(6);
              steps += 6;
            }
            res.crosses = { secs: steps / 60, left: left(), state: ped.state };
          }
          // car after car: the walker gives up and goes back the way it came
          NEON.setWanted(0);
          car(60, 12);
          const ped = walker(true);
          let far = 0, steps = 0;
          while (steps < 60 * (patience + 6) && ped.dir === 1) {
            if (along() < 20) car(60, 12);
            B.phys.run(6, { hold: 12 }, 0);
            steps += 6;
            far = Math.max(far, off(ped));
          }
          res.turns = { secs: steps / 60, far, dir: ped.dir, k: ped.k, state: ped.state, pts: P.state().pts };
          res.after = Object.assign({}, B.kerb);
          NEON.setWanted(0);
          return res;
        }""", home + [KERB_PATIENCE])
        if kerb:
            w, c, t, n = kerb["waits"], kerb["crosses"], kerb["turns"], kerb["without"]
            ok = (w["far"] <= KERB_STAY and w["state"] == "walk" and w["pts"] == 0
                  and c["left"] <= 1.5 and c["state"] == "walk" and c["secs"] <= kerb["wide"] / kerb["walk"] + 3
                  and t["dir"] == -1 and KERB_PATIENCE <= t["secs"] <= KERB_PATIENCE + 1.5 and t["far"] <= KERB_STAY and t["pts"] == 0
                  and kerb["after"]["waits"] >= kerb["counts"]["waits"] + 2 and kerb["after"]["turns"] >= kerb["counts"]["turns"] + 1
                  and kerb["after"]["crossings"] >= kerb["counts"]["crossings"] + 1)
            gate(11, "a walker looks before it crosses: it waits for a car, crosses behind it, and turns back when the cars do not end", ok,
                 f"a crossing of {kerb['wide']:.1f} m, a car at 12 m/s from 40 m: the walker stays within {w['far']:.2f} m of the kerb (limit {KERB_STAY} m) for the "
                 f"{w['secs']:.1f} s the car takes, {w['pts']:.1f} points; then across in {c['secs']:.1f} s; car after car: back the way it came after "
                 f"{t['secs']:.1f} s (the rule: {KERB_PATIENCE:.0f} s); the same walker without the rule: {n['far']:.1f} m into the road, "
                 f"state \"{n['state']}\", {n['pts']:.1f} points for the driver (not part of the gate)")
        else:
            gate(11, "a walker looks before it crosses: it waits for a car, crosses behind it, and turns back when the cars do not end", False,
                 "no stretch of street for a walker at the start")
        facts["kerb"] = kerb

        # ---- P13: a quiet town: a patrol car answers a call when the traffic is on, none sets out when it is off
        clear(page, False)
        page.evaluate("([x, z]) => NEON.batam.carAt(x, z, 'sedan')", home)
        quiet = page.evaluate("""(tries) => {
          const B = NEON.batam, P = B.police;
          const res = { off: [], on: null };
          // the traffic off (what the checks of the driving do for a clear road): the call comes due and no car sets out
          for (let k = 0; k < tries; k++) {
            P.due();
            P.run(60);
            res.off.push(P.cops().length);
          }
          // the traffic on: the next call brings one, siren on, and it has broken no star loose
          B.traffic.on = true;
          P.due();
          P.run(2);
          const first = P.cops();
          const joined = Object.assign({}, P.info.joined);
          let siren = 0, most = 0, wet = 0, inside = 0, samples = 0;
          for (let k = 0; k < 12; k++) {
            P.run(30);
            const here = P.cops();
            most = Math.max(most, here.length);
            for (const c of here) {
              samples++;
              siren += c.siren ? 1 : 0;
              wet += c.wet ? 1 : 0;
              inside += c.inside ? 1 : 0;
            }
          }
          const s = P.state();
          res.on = { first, joined, most, siren, samples, wet, inside, stars: s.stars, pts: s.pts, state: s.state };
          B.traffic.on = false;
          return res;
        }""", QUIET_TRIES)
        on = quiet["on"]
        first = on["first"][0] if on["first"] else None
        ok = (all(n == 0 for n in quiet["off"]) and len(on["first"]) == 1 and first["road"] and first["call"] > 0 and COP_FROM <= first["d"] <= COP_TO
              and on["most"] == 1 and on["siren"] == on["samples"] > 0 and on["wet"] == 0 and on["inside"] == 0 and on["stars"] == 0 and on["pts"] == 0
              and on["state"] == "play")
        gate(13, "a quiet town: a patrol car answers a call when the traffic is on, none sets out when it is off", ok,
             f"the traffic off, a call due {QUIET_TRIES} times: patrol cars on the map {quiet['off']}; the traffic on, a call due: {len(on['first'])} patrol car"
             + (f" {first['d']:.0f} m away (the rule: {COP_FROM:.0f} to {COP_TO:.0f}), on tarmac {first['road']}, on a call for {first['call']:.0f} s more" if first else "")
             + f"; in the 6 s after: at most {on['most']}, siren on in {on['siren']} of {on['samples']} samples, in the water {on['wet']}, inside a building "
             f"{on['inside']}, stars {on['stars']}, points {on['pts']:.2f}")
        facts["quiet"] = quiet

        # ---- P14: the traffic gives way among itself
        clear(page, False)
        cross = page.evaluate(CROSSING, home + [MAIN_FROM, SIDE_FROMS, CROSS_LIMIT])
        if cross is None:
            gate(14, "the traffic gives way: a van from a side road does not hold up a rider on the through road", False,
                 "no junction found near the start: a side road on a straight two-way road")
        else:
            met = cross["rows"]
            hit = [r for r in met if r["lost"][0] > 0 or r["lost"][1] > 0]
            stuck = [r for r in met if not (r["through"][0] and r["through"][1])]
            held = [r for r in met if r["through"][0] and r["through"][0] > r["free"] + HELD_UP]
            gave = [r for r in met if r["gave"] > 0]
            worst = max((r["through"][0] - r["free"] for r in met if r["through"][0]), default=0)
            ok = not hit and not stuck and not held and len(gave) >= GAVE_WAY
            gate(14, "the traffic gives way: a van from a side road does not hold up a rider on the through road", ok,
                 f"{cross['name'] or 'a road'} (class {cross['cls']}) and a side road (class {cross['sideCls']}), {cross['d']:.0f} m from the start, {len(met)} crossings: "
                 f"{len(hit)} with a hit, {len(stuck)} not through in {CROSS_LIMIT} s, the rider held up in {len(held)} (at most {worst:.2f} s over its "
                 f"{min(r['free'] for r in met):.2f} to {max(r['free'] for r in met):.2f} s alone; the rule: {HELD_UP}), the van slowed for it in {len(gave)} "
                 f"(at least {GAVE_WAY}) and stood {max(r['stood'] for r in met):.1f} s at the longest, the nearest the two came {min(r['near'] for r in met):.1f} m")
        facts["cross"] = cross

        # ---- P15: a queue round a bend behind a slow van, which then stops for good
        clear(page, False)
        line = page.evaluate(QUEUE, home + [QUEUE_SECS, QUEUE_PAST])
        name15 = "along the road: a queue keeps its distance round a bend, and goes round a van that stops for good"
        if line is None:
            gate(15, name15, False, "no road found near the start: two-way, with a bend of 70 degrees in 170 m")
        else:
            q, st = line["queue"], line["stop"]
            ok = q["lost"] == 0 and st["lost"] == 0 and q["near"] >= QUEUE_GAP and st["past"] == 3
            gate(15, name15, ok,
                 f"{line['name'] or 'a road'} (class {line['cls']}, {2 * line['half']:.1f} m wide), {line['d']:.0f} m from the start, a bend of "
                 f"{math.degrees(line['turn']):.0f} degrees: a van at {q['van']} m/s and two bikes and a car behind it that would go 14, {QUEUE_SECS} s: health lost "
                 f"{q['lost']:.2f}, the nearest two came {q['near']:.1f} m (at least {QUEUE_GAP}), they drive {q['paces']} m/s; the van stops for good: "
                 f"{st['past']} of 3 past it in {st['secs']:.1f} s (limit {QUEUE_PAST}), health lost {st['lost']:.2f}, the nearest one passed it at {st['near']:.2f} m")
        facts["queue"] = line

        # ---- P16: two roads run into one
        clear(page, False)
        fork = page.evaluate(MERGE, home + [MERGE_MAIN, MERGE_SIDES, MERGE_LIMIT])
        name16 = "two roads run into one: the van that joins lets the driver on the straighter road go first"
        if fork is None:
            gate(16, name16, False, "no fork found near the start: two roads that run into one within 60 degrees")
        else:
            met = fork["rows"]
            hit = [r for r in met if any(x > 0 for x in r["lost"])]
            stuck = [r for r in met if not (r["through"][0] and r["through"][1])]
            held = [r for r in met if r["through"][0] and r["through"][0] > fork["free"] + MERGE_HELD]
            waited = [r for r in met if r["merged"] > 0]
            worst = max((r["through"][0] - fork["free"] for r in met if r["through"][0]), default=0)
            ok = not hit and not stuck and not held and len(waited) >= MERGE_WAITED
            gate(16, name16, ok,
                 f"a fork {fork['d']:.0f} m from the start (class {fork['cls']} and class {fork['sideCls']}, the one {math.degrees(math.acos(min(1, fork['sMain']))):.0f} "
                 f"and the other {math.degrees(math.acos(min(1, fork['sSide']))):.0f} degrees off the way out), {len(met)} meetings: {len(hit)} with a hit, "
                 f"{len(stuck)} not through in {MERGE_LIMIT} s, the first held up over {MERGE_HELD} s in {len(held)} (at most {worst:.2f} s over its {fork['free']:.2f} s "
                 f"alone), the van held back in {len(waited)} (at least {MERGE_WAITED}) and stood {max(r['stood'] for r in met):.1f} s at the longest, "
                 f"the nearest the two came {min(r['near'] for r in met):.1f} m")
        facts["fork"] = fork

        # ---- P17: a car stands in the lane and somebody comes the other way
        clear(page, False)
        gone = page.evaluate(ROUND, home + [ROUND_FROMS, ROUND_LIMIT])
        name17 = "a car stands in the lane: the van behind it waits for who comes the other way, then goes round it"
        if gone is None:
            gate(17, name17, False, "no road found near the start: two-way, with a bend of 70 degrees in 170 m")
        else:
            met = gone["rows"]
            hit = [r for r in met if any(x > 0 for x in r["lost"])]
            late = [r for r in met if not (r["vanPast"] and r["otherPast"])]
            close = min((r["nearOther"] for r in met if r["from"]), default=0)
            ok = not hit and not late and all(r["dodged"] >= 1 for r in met)
            gate(17, name17, ok,
                 f"the same road ({2 * gone['half']:.1f} m wide), a car standing in the lane, a van from 70 m behind it at 9 m/s, alone and with a driver coming "
                 f"the other way from {ROUND_FROMS[1]} to {ROUND_FROMS[-1]} m beyond it, {len(met)} runs: {len(hit)} with a hit, {len(late)} not past in {ROUND_LIMIT} s "
                 f"(the slowest {max(r['secs'] for r in met):.1f} s, alone {met[0]['secs']:.1f} s), the van stood up to {max(r['stood'] for r in met):.1f} s, passed "
                 f"the car at {min(r['nearDead'] for r in met):.2f} m and the oncoming driver at {close:.2f} m at the nearest (centre to centre)")
        facts["round"] = gone

        # ---- P18: something stands in the lane of the checks' driver with nobody driving it
        clear(page, False)
        went = page.evaluate(AUTO_ROUND, home + [PASS_KINDS, PASS_SIDES, PASS_LIMIT])
        name18 = "the checks' driver goes round what stands in its lane with nobody driving it, without a touch"
        if went is None:
            gate(18, name18, False, "no road found near the start: two-way, 300 m, straight for 260 m")
        else:
            runs = went["rows"]
            late = [r for r in runs if not r["past"]]
            hurt = [r for r in runs if any(x > 0 for x in r["lost"])]
            shoved = [r for r in runs if r["moved"] > PASS_MOVED]
            off = max(r["out"] for r in runs)
            ok = not late and not hurt and not shoved and off <= PASS_VERGE
            gate(18, name18, ok,
                 f"a two-way road {2 * went['half']:.1f} m wide, a motorbike, a car and a van lying across the driver's lane 100 m on, at "
                 f"{', '.join(f'{s:+.1f}' for s in PASS_SIDES)} m from where the driver keeps, {len(runs)} runs: {len(late)} not past in {PASS_LIMIT} s "
                 f"({min(r['secs'] for r in runs):.1f} to {max(r['secs'] for r in runs):.1f} s; the driver stood up to {max(r['stood'] for r in runs):.1f} s), "
                 f"{len(hurt)} with health lost, {len(shoved)} with the thing pushed (the most {max(r['moved'] for r in runs):.2f} m, limit {PASS_MOVED} m), "
                 f"the middle of the car up to {off:.2f} m off the tarmac (limit {PASS_VERGE} m)")
        facts["pass"] = went

        # ---- P20: nose to nose with one that has a driver and does not move
        clear(page, False)
        jam = page.evaluate(AUTO_JAM, home + [PASS_KINDS, JAM_SIDES, PASS_LIMIT])
        name20 = "nose to nose with a driver who does not move: the checks' driver waits, then goes round, without a touch"
        if jam is None:
            gate(20, name20, False, "no road found near the start: two-way, 300 m, straight for 260 m")
        else:
            runs = jam["rows"]
            late = [r for r in runs if not r["past"]]
            hurt = [r for r in runs if any(x > 0 for x in r["lost"])]
            shoved = [r for r in runs if r["moved"] > PASS_MOVED]
            hasty = [r for r in runs if r["stood"] < JAM_WAIT]
            off = max(r["out"] for r in runs)
            ok = not late and not hurt and not shoved and not hasty and off <= PASS_VERGE
            gate(20, name20, ok,
                 f"the road of P18, a motorbike, a car and a van with a driver, facing the car in its lane 100 m on and standing for good, at "
                 f"{', '.join(f'{s:+.1f}' for s in JAM_SIDES)} m from where the driver keeps, {len(runs)} runs: {len(late)} not past in {PASS_LIMIT} s "
                 f"({min(r['secs'] for r in runs):.1f} to {max(r['secs'] for r in runs):.1f} s), the driver stood {min(r['stood'] for r in runs):.1f} to "
                 f"{max(r['stood'] for r in runs):.1f} s first (at least {JAM_WAIT} s: it waits longer than anybody gives way), {len(hurt)} with health lost, "
                 f"{len(shoved)} with the other pushed (the most {max(r['moved'] for r in runs):.2f} m), the middle of the car up to {off:.2f} m off the tarmac (limit {PASS_VERGE} m)")
        facts["jam"] = jam

        # ---- P21: a knot of two that stand together
        clear(page, False)
        knot = page.evaluate(AUTO_KNOT, home + [KNOTS, KNOT_SIDES, PASS_LIMIT])
        name21 = "a knot of two that stand together in the lane: the checks' driver goes round both in one go, without a touch"
        if knot is None:
            gate(21, name21, False, "no road found near the start: two-way, 300 m, straight for 260 m")
        else:
            runs = knot["rows"]
            late = [r for r in runs if not r["past"]]
            hurt = [r for r in runs if any(x > 0 for x in r["lost"])]
            shoved = [r for r in runs if r["moved"] > PASS_MOVED]
            off = max(r["out"] for r in runs)
            ok = not late and not hurt and not shoved and off <= PASS_VERGE
            gate(21, name21, ok,
                 f"the road of P18, {'; '.join(k[0] for k in KNOTS)}, each in the driver's lane 100 m on at "
                 f"{', '.join(f'{s:+.1f}' for s in KNOT_SIDES)} m from where the driver keeps, {len(runs)} runs: {len(late)} not past in {PASS_LIMIT} s "
                 f"({min(r['secs'] for r in runs):.1f} to {max(r['secs'] for r in runs):.1f} s), the driver stood up to {max(r['stood'] for r in runs):.1f} s, "
                 f"{len(hurt)} with health lost, {len(shoved)} with one of them pushed (the most {max(r['moved'] for r in runs):.2f} m, limit {PASS_MOVED} m, "
                 f"from where it stood when the car was 25 m away), the middle of the car up to {off:.2f} m off the tarmac (limit {PASS_VERGE} m)")
        facts["knot"] = knot

        # ---- P19: no wall in a lane
        clear(page, False)
        walls = page.evaluate(LANE_WALLS, home + [WALL_POINTS, WALL_SEED, WALL_R, True])
        share = walls["walled"] / max(1, walls["lanes"])
        isle = walls.get("island")
        ok = walls["lanes"] >= 2000 and share <= WALL_SHARE and walls["differ"] == 0
        gate(19, "no wall in a lane: the buildings stand back from the road", ok,
             f"{walls['points']} road points all over the island (seed {WALL_SEED}, none on a bridge), {walls['lanes']} spots where a driver keeps: a wall within "
             f"{WALL_R} m of {walls['walled']} ({100 * share:.2f}%, limit {100 * WALL_SHARE:.1f}%), by the test's own outline test; the game answered differently at "
             f"{walls['differ']}" + (f"; all {isle['seen']} buildings looked at in {isle['ms']} ms: {isle['drawn']} drawn back, {isle['left']} left in a road" if isle else ""))
        facts["walls"] = walls

        # ---- P12: shot down; four stars; nothing logged
        clear(page, False)
        page.evaluate("([x, z]) => NEON.batam.teleport(x, z, 0)", [marks["welcome"]["x"], marks["welcome"]["z"]])
        page.evaluate(f"{P}.run(30)")
        before = police(page)
        hospital = page.evaluate("([x, z]) => NEON.batam.police.nearest('hospital', x, z)", [before["x"], before["z"]])
        page.evaluate("NEON.hurt(1000, 'wasted')")
        down = police(page)["state"]
        page.evaluate(f"{P}.run(60 * 8, 0, true)")
        s = police(page)
        last = s["last"] or {}
        off = math.hypot(s["x"] - hospital["x"], s["z"] - hospital["z"]) if hospital else 1e9
        fee = half_up(before["money"] * FEE)
        wasted_ok = (down == "dead" and last.get("busted") is False and s["state"] == "play" and off <= STATION_REACH and s["money"] == before["money"] - fee
                     and s["ammo"] == before["ammo"] and s["hp"] == 100)
        # four stars, seated in a car that stands: the number of patrol cars grows by the rule and the helicopter comes
        clear(page, False)
        page.evaluate("([x, z]) => NEON.batam.carAt(x, z, 'sedan')", home)
        page.evaluate("NEON.setWanted(4)")
        most = 0
        heli = False
        four = {"all": 0, "wet": 0, "inside": 0}
        for _ in range(24):
            page.evaluate(f"{P}.run(30, 0, true)")
            here = cops(page)
            most = max(most, len(here))
            for c in here:
                four["all"] += 1
                four["wet"] += c["wet"]
                four["inside"] += c["inside"]
            state = police(page)
            heli = heli or state["heli"]
            if state["state"] != "play":
                break
        try:
            page.wait_for_timeout(1200)
            page.screenshot(path=str(SHOTS / "police-four-stars.png"))
        except Exception as err:
            print("picture not taken:", err, flush=True)
        page.evaluate("NEON.setWanted(0)")
        page.wait_for_timeout(1500)
        unique = sorted(set(problems))
        ok = wasted_ok and most >= 3 and heli and four["wet"] == 0 and four["inside"] == 0 and not unique
        gate(12, "shot down: the nearest hospital; four stars: the helicopter; nothing logged", ok,
             f"down: {down}, patched up {off:.1f} m from \"{hospital['name'] if hospital else None}\" (the nearest hospital of the map, limit {STATION_REACH:.0f} m), "
             f"cash ${before['money']} -> ${s['money']}, ammunition kept {s['ammo'] == before['ammo']}, health {s['hp']:.0f}; four stars for 12 s: up to {most} "
             f"patrol cars (one more every 2.5 s, 4 by the rule), helicopter {heli}, {four['all']} samples, in the water {four['wet']}, inside a building {four['inside']}; "
             f"errors or warnings: {len(unique)}")
        if unique:
            print("console errors or warnings:", unique[:6], flush=True)

    passed = sum(1 for r in rows.values() if r["state"] == "PASS")
    (ROOT / "test" / "batam-police-result.json").write_text(json.dumps({"gates": rows, "facts": facts, "console": sorted(set(problems))[:8]}, indent=2), encoding="utf-8")
    print(f"POLICE {passed}/{GATES}", flush=True)
    sys.stdout.flush()
    os._exit(0 if passed == GATES else 1)


if __name__ == "__main__":
    try:
        main()
    except Exception as err:
        print(f"FAIL the checks stopped: {type(err).__name__}: {err}"[:900], flush=True)
        print(f"POLICE {sum(1 for r in rows.values() if r['state'] == 'PASS')}/{GATES}", flush=True)
        os._exit(1)
