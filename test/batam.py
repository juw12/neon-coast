"""The pass line of the Batam map, measured in real Chrome: python test/batam.py

1. 200 random points of the drawn roads lie within 15 m of the OpenStreetMap road (after 1:1 scaling).
2. Every landmark stands within 25 m of its OpenStreetMap position.
3. A scripted driver gets from the Batam Centre ferry terminal to the Barelang bridge on roads only,
   keeping left, without leaving the map.
4. The frame rate on an emulated phone is no lower than that of the build before this map.
5. Ten screenshots at landmark spots, without labels, go to a separate judge: 8 of 10 named right.
6. The build opens and plays with the network off.

The positions the checks compare with are in test/batam-ref.json.gz: raw OpenStreetMap coordinates that
tools/batam_import.py wrote before it packed anything. The test projects them itself (WGS84 metres per degree
at the game's origin), so the packing, the simplifying and the scale of the game's map are what is measured.
What it cannot measure is OpenStreetMap against the ground.

Settings (environment):
  BATAM_SEED      the seed of the 200 road points and of the order of the screenshots (default: the clock)
  BATAM_TRAFFIC   0 drives check 3 on empty roads (default 1: the motorbikes and cars are there)
  BATAM_OLD       path of the build to compare the frame rate with (default: NeonCoast.html of origin/main)
  BATAM_JUDGE     skip, or a command with {prompt} and {files} in it; default: the first of claude, codex,
                  gemini, opencode that is installed. Without a judge check 5 says NOT RUN, which is not a pass.
                  "python <repo>/tools/batam_judge.py {files}" asks a vision model of GitHub Models, one picture
                  a call (needs a GitHub token that may read models, and a network that lets it through).
  NEON_WINDOW, NEON_CHROME_ARGS, NEON_FPS_UNCAPPED as in the other suites.
"""
import gzip
import json
import math
import os
import random
import re
import shutil
import statistics
import subprocess
import sys
import tempfile
import time
from pathlib import Path

from playwright.sync_api import sync_playwright

WINDOW = os.environ.get("NEON_WINDOW") == "1"
EXTRA_ARGS = os.environ.get("NEON_CHROME_ARGS", "").split()
FPS_UNCAPPED = os.environ.get("NEON_FPS_UNCAPPED") == "1"
UNCAP = ["--disable-gpu-vsync", "--disable-frame-rate-limit"]
BASE_ARGS = ["--autoplay-policy=no-user-gesture-required", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist"]

ROOT = Path(__file__).resolve().parent.parent
GAME = ROOT / "NeonCoast.html"
URL = GAME.as_uri() + "#batam"
SHOTS = ROOT / "test" / "shots" / "batam"
SHOTS.mkdir(parents=True, exist_ok=True)
SEED = int(os.environ.get("BATAM_SEED") or time.time()) % 1_000_000
TRAFFIC = os.environ.get("BATAM_TRAFFIC", "1") != "0"

ROAD_POINTS = 200
ROAD_LIMIT = 15.0            # metres
LANDMARK_LIMIT = 25.0        # metres
ARRIVE_WITHIN = 30.0         # metres from the OpenStreetMap position of the bridge
FOLLOW_WITHIN = 12.0         # metres: a stretch of the planned way counts as driven when the car passed this close
JUDGE_NEEDS = 8              # of ten

# the eight places, as the judge is told them
PLACES = {
    "barelang": "Barelang bridge (the cable-stayed first bridge of the Barelang chain)",
    "welcome": "the WELCOME TO BATAM hillside sign",
    "mosque": "the Great Mosque of Batam (Masjid Agung, Batam Centre)",
    "square": "Engku Putri square (Dataran Engku Putri, Batam Centre)",
    "ferry": "Batam Centre international ferry terminal",
    "airport": "Hang Nadim airport",
    "port": "Batu Ampar cargo port",
    "shipyard": "the Tanjung Uncang shipyards",
}

results = {}
numbers = {}
problems = []


def check(number, name, state, detail=""):
    """state: True, False or None (not run)."""
    word = "NOT RUN" if state is None else "PASS" if state else "FAIL"
    results[number] = {"name": name, "state": word, "detail": detail}
    print(f"{word:<8}{number}. {name}   {detail}", flush=True)


# ---------- the test's own projection: metres east and south of the game's origin, 1:1 ----------
ORIGIN_LAT, ORIGIN_LON = 1.085, 104.0225


def metres_per_degree(lat):
    phi = math.radians(lat)
    north = 111132.92 - 559.82 * math.cos(2 * phi) + 1.175 * math.cos(4 * phi) - 0.0023 * math.cos(6 * phi)
    east = 111412.84 * math.cos(phi) - 93.5 * math.cos(3 * phi) + 0.118 * math.cos(5 * phi)
    return north, east


M_NORTH, M_EAST = metres_per_degree(ORIGIN_LAT)


def to_xz(lat, lon):
    return (lon - ORIGIN_LON) * M_EAST, -(lat - ORIGIN_LAT) * M_NORTH


def segment_distance(px, pz, ax, az, bx, bz):
    dx = bx - ax
    dz = bz - az
    length2 = dx * dx + dz * dz
    t = 0.0 if length2 <= 0 else max(0.0, min(1.0, ((px - ax) * dx + (pz - az) * dz) / length2))
    return math.hypot(ax + dx * t - px, az + dz * t - pz)


class Reference:
    """The raw OpenStreetMap roads, in the test's metres, with a grid to find the ones near a point."""

    CELL = 100.0

    def __init__(self, path):
        data = json.loads(gzip.open(path).read())
        self.landmarks = {mark["key"]: mark for mark in data["landmarks"]}
        self.ways = []
        self.grid = {}
        for index, (way_id, cls, deltas) in enumerate(data["ways"]):
            lat = lon = 0
            points = []
            for k in range(0, len(deltas), 2):
                lat += deltas[k]
                lon += deltas[k + 1]
                points.append(to_xz(lat / 1e7, lon / 1e7))
            self.ways.append((way_id, cls, points))
            for k in range(len(points) - 1):
                (ax, az), (bx, bz) = points[k], points[k + 1]
                for cx in range(int(min(ax, bx) // self.CELL), int(max(ax, bx) // self.CELL) + 1):
                    for cz in range(int(min(az, bz) // self.CELL), int(max(az, bz) // self.CELL) + 1):
                        self.grid.setdefault((cx, cz), []).append((index, k))

    def nearest(self, x, z, cls=None, reach=300.0):
        """Distance to the nearest road (of one class, when given) within `reach`, and its way id."""
        best = (reach, None)
        span = int(reach // self.CELL) + 1
        cx0, cz0 = int(x // self.CELL), int(z // self.CELL)
        for cx in range(cx0 - span, cx0 + span + 1):
            for cz in range(cz0 - span, cz0 + span + 1):
                for index, k in self.grid.get((cx, cz), ()):
                    way_id, way_cls, points = self.ways[index]
                    if cls is not None and way_cls != cls:
                        continue
                    d = segment_distance(x, z, *points[k], *points[k + 1])
                    if d < best[0]:
                        best = (d, way_id)
        return best


def open_batam(browser, width=1280, height=720, start=True, **context_options):
    context = browser.new_context(viewport={"width": width, "height": height}, **context_options)
    page = context.new_page()
    page.on("console", lambda m: problems.append(f"console.{m.type}: {m.text}"[:300]) if m.type in ("error", "warning") else None)
    page.on("pageerror", lambda e: problems.append(f"pageerror: {e}"[:300]))
    page.goto(URL)
    page.wait_for_function("window.NEON && NEON.batam && NEON.state === 'title'", timeout=60000)
    if start:
        page.click("#btn-new")
        page.wait_for_function("NEON.state === 'play'", timeout=30000)
        page.wait_for_timeout(600)
    return page


# ---------- 1. the roads ----------
def check_roads(page, reference):
    points = page.evaluate(
        "([n, seed]) => NEON.batam.sample(n, seed).map(p => [p[0], p[1], NEON.batam.edge(p[2]).cls])", [ROAD_POINTS, SEED])
    origin = page.evaluate("() => NEON.batam.map.head.origin")
    same = []
    any_road = []
    worst = None
    for x, z, cls in points:
        d, way_id = reference.nearest(x, z, cls)
        same.append(d)
        any_road.append(reference.nearest(x, z)[0])
        if worst is None or d > worst[0]:
            worst = (d, x, z, cls, way_id)
    inside = sum(1 for d in same if d <= ROAD_LIMIT)
    numbers["roads"] = {
        "points": len(points), "seed": SEED, "within": inside, "max": round(max(same), 2),
        "median": round(statistics.median(same), 2), "mean": round(statistics.fmean(same), 2),
        "max_any_class": round(max(any_road), 2),
        "worst": {"metres": round(worst[0], 2), "x": worst[1], "z": worst[2], "class": worst[3], "way": worst[4]},
    }
    origin_ok = abs(origin[0] - ORIGIN_LAT) < 1e-9 and abs(origin[1] - ORIGIN_LON) < 1e-9
    check(1, f"{ROAD_POINTS} random road points within {ROAD_LIMIT:.0f} m of the OpenStreetMap road",
          len(points) == ROAD_POINTS and inside == len(points) and origin_ok,
          f"{inside}/{len(points)} within {ROAD_LIMIT:.0f} m of a road of the same class; worst {max(same):.2f} m, median "
          f"{statistics.median(same):.2f} m, mean {statistics.fmean(same):.2f} m (seed {SEED}; to any road: worst {max(any_road):.2f} m)"
          + ("" if origin_ok else f"; the game's origin {origin} is not the test's"))


# ---------- 2. the landmarks ----------
def check_landmarks(page, reference):
    drawn = page.evaluate(
        "() => { const out = {}; const all = NEON.batam.landmarks(); for (const k in all) out[k] = { x: all[k].x, z: all[k].z, cx: all[k].cx, cz: all[k].cz }; return out; }")
    rows = []
    for key, mark in reference.landmarks.items():
        want_x, want_z = to_xz(mark["lat"], mark["lon"])
        got = drawn.get(key)
        if not got or got.get("cx") is None:
            rows.append((key, None, mark["derived"]))
            continue
        rows.append((key, math.hypot(got["cx"] - want_x, got["cz"] - want_z), mark["derived"]))
    numbers["landmarks"] = {key: (None if d is None else round(d, 2)) for key, d, _ in rows}
    numbers["landmarks_derived_position"] = [key for key, _, derived in rows if derived]
    ok = len(rows) == len(PLACES) and all(d is not None and d <= LANDMARK_LIMIT for _, d, _ in rows)
    text = ", ".join(f"{key} {'missing' if d is None else f'{d:.1f} m'}{'*' if derived else ''}" for key, d, derived in rows)
    check(2, f"every landmark within {LANDMARK_LIMIT:.0f} m of its OpenStreetMap position", ok,
          text + "   (* OpenStreetMap has no object of that name: the position is worked out from it, see the note in the reference)")


# ---------- 3. the drive ----------
DRIVE_START = """([traffic]) => {
    const B = NEON.batam, m = B.map;
    B.view.noMesh = true;                       // nothing is looked at during the drive: the squares need no meshes
    B.traffic.on = traffic;
    const from = m.landmarks.ferry, to = m.landmarks.barelang;
    const car = B.carAt(from.x, from.z);
    const way = B.setRoute(to.x, to.z);
    const plan = NEON.route.points.map(p => [p[0], p[1], p[2]]);
    const edges = {};
    for (const p of plan) {
        const e = p[2];
        if (e === undefined || edges[e]) continue;
        const pts = [];
        for (let i = m.eo[e]; i < m.eo[e + 1]; i++) pts.push([m.px[i], m.pz[i]]);
        edges[e] = Object.assign(B.edge(e), { pts });
    }
    return { car, way, plan, edges, box: [m.X0, m.Z0, m.X1, m.Z1], from: [from.x, from.z], to: [to.x, to.z] };
}"""

# one batch of game steps; a sample three times a second: where the car is and whether it stands on tarmac
DRIVE_BATCH = """([steps]) => {
    const B = NEON.batam;
    const r = B.drive(steps, 20);
    const car = NEON.player.car;
    const half = car ? [car.t.len / 2, car.t.wid / 2] : [0, 0];
    const samples = r.trace.map(t => {
        const fx = Math.sin(t[2]), fz = Math.cos(t[2]);
        let corners = 0;
        for (const [a, b] of [[1, 1], [1, -1], [-1, 1], [-1, -1]]) {
            if (B.onRoad(t[0] + fx * half[0] * a - fz * half[1] * b, t[1] + fz * half[0] * a + fx * half[1] * b, 0)) corners++;
        }
        return [t[0], t[1], t[2], t[3], B.onRoad(t[0], t[1], 0) ? 1 : 0, corners, B.maskAt(t[0], t[1])];
    });
    const road = B.roadAt(r.x, r.z, 30);
    const police = B.police ? B.police.state() : null;
    return { samples, arrived: r.arrived, left: r.left, x: r.x, z: r.z, hp: r.hp, state: r.state, searches: r.searches, inCar: !!car,
             stars: police ? police.stars : 0,
             road: road ? { name: road.name, bridge: road.bridge, d: road.d, half: road.half } : null };
}"""


def side_of_plan(plan, start, x, z):
    """The nearest piece of the planned way from index `start` on: (index, metres left of its centre line, its direction)."""
    best = (1e18, start, 0.0, (0.0, 1.0))
    for k in range(max(1, start - 2), min(len(plan), start + 14)):
        ax, az = plan[k - 1][0], plan[k - 1][1]
        bx, bz = plan[k][0], plan[k][1]
        dx, dz = bx - ax, bz - az
        length = math.hypot(dx, dz)
        if length < 1e-6:
            continue
        t = max(0.0, min(1.0, ((x - ax) * dx + (z - az) * dz) / (length * length)))
        d = math.hypot(ax + dx * t - x, az + dz * t - z)
        if d < best[0]:
            # the left of a road that runs (dx, dz) is (dz, -dx): north is -z
            left = (dz * (x - ax) - dx * (z - az)) / length
            best = (d, k, left, (dx / length, dz / length))
    return best[1], best[2], best[3]


def plan_followed(plan, samples, spacing=5.0):
    """How much of the planned way the car really drove: marks along the plan every `spacing` metres,
    and for each whether a sample of the car passed within FOLLOW_WITHIN metres."""
    cell = FOLLOW_WITHIN
    seen = {}
    for sample in samples:
        seen.setdefault((int(sample[0] // cell), int(sample[1] // cell)), []).append((sample[0], sample[1]))
    marks = []
    length = 0.0
    for k in range(1, len(plan)):
        ax, az = plan[k - 1][0], plan[k - 1][1]
        bx, bz = plan[k][0], plan[k][1]
        piece = math.hypot(bx - ax, bz - az)
        if piece < 1e-6:
            continue
        steps = max(1, int(piece // spacing))
        for i in range(steps):
            t = (i + 0.5) / steps
            marks.append((ax + (bx - ax) * t, az + (bz - az) * t, piece / steps))
        length += piece
    passed = 0.0
    gap = longest_gap = inner_gap = head_gap = 0.0
    at_head = True
    for x, z, share in marks:
        cx, cz = int(x // cell), int(z // cell)
        near = any(math.hypot(px - x, pz - z) <= FOLLOW_WITHIN
                   for i in (cx - 1, cx, cx + 1) for j in (cz - 1, cz, cz + 1) for px, pz in seen.get((i, j), ()))
        if near:
            passed += share
            if not at_head:
                inner_gap = max(inner_gap, gap)      # a stretch missed with driven road before and after it
            gap = 0.0
            at_head = False
        else:
            gap += share
            longest_gap = max(longest_gap, gap)
            if at_head:
                head_gap = gap
    return {"length": length, "share": passed / length if length else 0.0, "longest_gap": longest_gap,
            "head_gap": head_gap, "tail_gap": gap, "inner_gap": inner_gap}


def edge_direction(edge, x, z):
    """Which way the road itself runs (first point to last) nearest to a spot."""
    best = (1e18, (0.0, 1.0))
    pts = edge["pts"]
    for k in range(len(pts) - 1):
        d = segment_distance(x, z, *pts[k], *pts[k + 1])
        if d < best[0]:
            dx, dz = pts[k + 1][0] - pts[k][0], pts[k + 1][1] - pts[k][1]
            length = math.hypot(dx, dz) or 1.0
            best = (d, (dx / length, dz / length))
    return best[1]


def check_drive(browser):
    page = open_batam(browser)
    start = page.evaluate(DRIVE_START, [TRAFFIC])
    plan = start["plan"]
    edges = {int(key): value for key, value in start["edges"].items()}
    x0, z0, x1, z1 = start["box"]
    target = start["to"]
    samples = []
    last = None
    started = time.time()
    most_stars = 0
    first_star_minute = None
    for _ in range(400):
        last = page.evaluate(DRIVE_BATCH, [1200])
        samples += last["samples"]
        # the police are on this map: a walker or a rider knocked down on the way shows here (a look after every batch)
        most_stars = max(most_stars, last["stars"])
        if last["stars"] and first_star_minute is None:
            first_star_minute = len(samples) / 180
        if last["arrived"] or last["state"] != "play" or not last["inCar"] or time.time() - started > 900:
            break

    outside = off_centre = off_any_wheel = wrong_side = against = in_water = 0
    worst_right = 0.0
    driven = 0.0
    at = 1
    first_bad = None
    for k, (x, z, h, speed, on_road, corners, mask) in enumerate(samples):
        if k:
            driven += math.hypot(x - samples[k - 1][0], z - samples[k - 1][1])
        at, left, direction = side_of_plan(plan, at, x, z)
        edge = edges.get(plan[at][2])
        bad = []
        if not (x0 <= x <= x1 and z0 <= z <= z1):
            outside += 1
            bad.append("outside the map")
        if not on_road:
            off_centre += 1
            bad.append("off the tarmac")
        if corners < 4:
            off_any_wheel += 1
        if mask != 1 and not on_road:
            in_water += 1
        if edge and not edge["oneway"] and left <= 0:
            wrong_side += 1
            worst_right = max(worst_right, -left)
            bad.append(f"{-left:.1f} m right of the centre line")
        if edge and edge["oneway"] and speed > 1:
            flow = edge_direction(edge, x, z)
            if math.sin(h) * flow[0] + math.cos(h) * flow[1] < 0:
                against += 1
                bad.append("against a one-way road")
        if bad and first_bad is None:
            first_bad = f"sample {k} at ({x:.0f}, {z:.0f}) on {edge['name'] if edge else '?'}: " + ", ".join(bad)

    end_distance = math.hypot(last["x"] - target[0], last["z"] - target[1])
    seconds = len(samples) / 3
    followed = plan_followed(plan, samples)
    longest_step = max((math.hypot(samples[k][0] - samples[k - 1][0], samples[k][1] - samples[k - 1][1])
                        for k in range(1, len(samples))), default=0.0)
    # the planned way and where the car went, to look at afterwards (not in git)
    (ROOT / "test" / "batam-drive-result.json").write_text(json.dumps({
        "plan": [[round(p[0], 1), round(p[1], 1), p[2]] for p in plan],
        "trace": [[s[0], s[1], s[2], s[3], s[4], s[5]] for s in samples],
        "trace_columns": ["x", "z", "heading", "speed m/s", "middle on tarmac", "corners on tarmac"],
    }), encoding="utf-8")
    numbers["drive"] = {
        "traffic": TRAFFIC, "planned_km": round(start["way"]["length"] / 1000, 2), "driven_km": round(driven / 1000, 2),
        "planned_km_from_its_points": round(followed["length"] / 1000, 2),
        "plan_followed_percent": round(followed["share"] * 100, 1), "plan_longest_stretch_missed_m": round(followed["longest_gap"]),
        "plan_first_metres_missed": round(followed["head_gap"]), "plan_last_metres_missed": round(followed["tail_gap"]),
        "plan_longest_stretch_missed_before_the_end_m": round(followed["inner_gap"]),
        "longest_step_between_samples_m": round(longest_step, 1),
        "game_minutes": round(seconds / 60, 1), "mean_kmh": round(driven / seconds * 3.6, 1) if seconds else 0,
        "samples": len(samples), "outside_map": outside, "centre_off_tarmac": off_centre, "any_corner_off_tarmac": off_any_wheel,
        "right_of_centre_on_two_way": wrong_side, "worst_right_m": round(worst_right, 2), "against_one_way": against,
        "arrived": last["arrived"], "end_metres_from_bridge_position": round(end_distance, 1), "end_road": last["road"],
        "car_health": round(last["hp"]), "route_searches": last["searches"], "first_bad": first_bad,
        "most_wanted_stars": most_stars,
        "first_star_game_minute": round(first_star_minute, 1) if first_star_minute is not None else None,
    }
    # the car where it stopped, to look at
    page.evaluate("() => { NEON.batam.view.noMesh = false; NEON.batam.settle(NEON.player.x, NEON.player.z); }")
    page.wait_for_timeout(900)
    page.screenshot(path=str(SHOTS / "drive-arrived.png"))
    page.context.close()

    n = len(samples)
    ok = (bool(last["arrived"]) and end_distance <= ARRIVE_WITHIN and n > 0 and outside == 0 and off_centre == 0
          and wrong_side == 0 and against == 0 and bool(last["road"] and last["road"]["bridge"]))
    check(3, "ferry terminal to Barelang bridge on roads only, keeping left, inside the map", ok,
          f"{'arrived' if last['arrived'] else 'did NOT arrive'} {end_distance:.0f} m from the bridge's position, on "
          f"{(last['road'] or {}).get('name') or 'no road'}{' (a bridge)' if last['road'] and last['road']['bridge'] else ''}; "
          f"{driven / 1000:.1f} km in {seconds / 60:.1f} game minutes ({driven / max(seconds, 1) * 3.6:.0f} km/h), traffic {'on' if TRAFFIC else 'off'}; "
          f"{followed['share'] * 100:.1f}% of the planned {followed['length'] / 1000:.2f} km passed within {FOLLOW_WITHIN:.0f} m: "
          f"not passed are the first {followed['head_gap']:.0f} m, the last {followed['tail_gap']:.0f} m (the game ends the trip "
          f"22 m from the target, the plan runs on to the target's own carriageway) and at most {followed['inner_gap']:.0f} m "
          f"in one stretch between; longest step between two samples {longest_step:.1f} m; "
          f"of {n} samples: {outside} outside the map, {off_centre} with the car's middle off the tarmac "
          f"({off_any_wheel} with a corner of the car over the edge), {wrong_side} right of the centre line on a two-way road, "
          f"{against} against a one-way road; car health {last['hp']:.0f}/100; wanted stars on the way: "
          + (f"up to {most_stars}, the first by game minute {first_star_minute:.0f} (not part of the gate)" if most_stars else "none")
          + (f"; first: {first_bad}" if first_bad else ""))


# ---------- 4. the frame rate on a phone ----------
MEASURE = """() => new Promise(done => {
    let frames = 0; const t0 = performance.now();
    const tick = () => { frames++; performance.now() - t0 < 3000 ? requestAnimationFrame(tick) : done(frames / 3); };
    requestAnimationFrame(tick);
})"""
PHONE = {"viewport": {"width": 844, "height": 390}, "device_scale_factor": 3, "is_mobile": True, "has_touch": True}


def old_build():
    """The build to compare with: BATAM_OLD, or NeonCoast.html of origin/main."""
    given = os.environ.get("BATAM_OLD")
    if given:
        return Path(given).resolve(), given
    target = SHOTS / "old" / "NeonCoast.html"
    target.parent.mkdir(parents=True, exist_ok=True)
    for ref in ("origin/main", "FETCH_HEAD"):
        if ref == "FETCH_HEAD":
            subprocess.run(["git", "fetch", "--depth", "1", "origin", "main"], cwd=ROOT, capture_output=True)
        shown = subprocess.run(["git", "show", f"{ref}:NeonCoast.html"], cwd=ROOT, capture_output=True)
        if shown.returncode == 0 and shown.stdout:
            target.write_bytes(shown.stdout)
            commit = subprocess.run(["git", "rev-parse", "--short", ref], cwd=ROOT, capture_output=True, text=True).stdout.strip()
            return target, f"main at {commit}"
    return None, "not found"


def check_frame_rate(pw):
    old, old_name = old_build()
    if old is None:
        check(4, "frame rate on an emulated phone no lower than the build before", None,
              "the build of origin/main could not be read (git show origin/main:NeonCoast.html); set BATAM_OLD")
        return
    browser = pw.chromium.launch(channel="chrome", headless=not WINDOW, args=BASE_ARGS + EXTRA_ARGS + (UNCAP if FPS_UNCAPPED else []))
    rates = {"batam": [], "old": []}
    for _ in range(3):
        for label, url in (("batam", URL), ("old", old.as_uri())):
            context = browser.new_context(**PHONE)
            page = context.new_page()
            page.goto(url)
            page.wait_for_function("window.NEON && NEON.state === 'title'", timeout=60000)
            page.wait_for_timeout(1200)
            page.tap("#btn-new")
            page.wait_for_timeout(1500)
            rates[label].append(page.evaluate(MEASURE))
            context.close()
    browser.close()
    new_median = statistics.median(rates["batam"])
    old_median = statistics.median(rates["old"])
    numbers["frame_rate"] = {
        "phone": "844 x 390 points, 3 pixels a point, touch", "old_build": old_name, "uncapped": FPS_UNCAPPED,
        "batam": [round(v, 1) for v in rates["batam"]], "old": [round(v, 1) for v in rates["old"]],
        "batam_median": round(new_median, 1), "old_median": round(old_median, 1),
    }
    check(4, "frame rate on an emulated phone no lower than the build before", new_median >= old_median,
          f"Batam {new_median:.0f} fps (runs {', '.join(f'{v:.0f}' for v in rates['batam'])}), the build before ({old_name}) "
          f"{old_median:.0f} fps (runs {', '.join(f'{v:.0f}' for v in rates['old'])}); medians of three, taken in turn; "
          f"frame cap {'off' if FPS_UNCAPPED else 'as the browser has it'}")


# ---------- 5. ten screenshots for a judge who has no labels ----------
SHOOT = """([key, index]) => {
    const B = NEON.batam;
    const mark = B.landmarks()[key];
    const s = mark.shots[index];
    const hit = {};
    let px = s.tx, pz = s.tz;
    if (B.nearRoad(s.tx, s.tz, 400, 7, hit)) { px = hit.x; pz = hit.z; }
    B.teleport(px, pz, 0);
    B.settle(px, pz);                           // every square in range is built before the picture
    Object.assign(B.cam, s, { on: true });
    B.hud(false);
}"""

JUDGE_PROMPT = """You are judging screenshots from a low-polygon 3D driving game whose map is Batam island, Indonesia.
There are ten pictures, {files}. Each shows ONE of the eight places below. A place can be in more than one
picture, and a place may be in none. Look at each picture and say which place it shows.

{places}

Answer with nothing but one JSON object that maps every file name to one of these keys:
{keys}
Example of the form: {{"01.png": "mosque", "02.png": "port"}}"""


def take_shots(browser):
    page = open_batam(browser)
    available = page.evaluate("() => { const out = []; const all = NEON.batam.landmarks(); for (const k in all) all[k].shots.forEach((s, i) => out.push([k, i])); return out; }")
    # one of each place first, then second views until there are ten
    chosen = [shot for shot in available if shot[1] == 0] + [shot for shot in available if shot[1] > 0]
    chosen = chosen[:10]
    random.Random(SEED).shuffle(chosen)
    folder = SHOTS / "judge"
    if folder.exists():
        shutil.rmtree(folder)
    folder.mkdir(parents=True)
    key = {}
    for number, (place, index) in enumerate(chosen, 1):
        page.evaluate(SHOOT, [place, index])
        page.wait_for_timeout(900)
        name = f"{number:02d}.png"
        page.screenshot(path=str(folder / name))
        key[name] = place
    page.context.close()
    (SHOTS / "judge-key.json").write_text(json.dumps(key, indent=2), encoding="utf-8")
    return folder, key


def judge_command():
    given = os.environ.get("BATAM_JUDGE", "")
    if given == "skip":
        return None, "BATAM_JUDGE=skip"
    if given:
        return given, "BATAM_JUDGE"
    for name, template in (
        ("claude", 'claude -p "{prompt}" --allowedTools Read'),
        ("codex", 'codex exec --skip-git-repo-check "{prompt}"'),
        ("gemini", 'gemini -p "{prompt}"'),
        ("opencode", 'opencode run --archived {attach} "{prompt}"'),
    ):
        if shutil.which(name):
            return template, name
    return None, "none of claude, codex, gemini, opencode is installed"


def check_judge(browser):
    folder, key = take_shots(browser)
    numbers["judge"] = {"shots": len(key), "folder": str(folder), "places": sorted(set(key.values()))}
    template, judge_name = judge_command()
    if len(key) < 10:
        check(5, "ten unlabelled landmark screenshots, a separate judge names 8 of 10", False, f"only {len(key)} screenshots could be taken")
        return
    if template is None:
        check(5, "ten unlabelled landmark screenshots, a separate judge names 8 of 10", None,
              f"no judge: {judge_name}. The ten pictures are in {folder} (the answers in {SHOTS / 'judge-key.json'}): show them to someone who knows Batam")
        return
    # the judge works in a folder of its own that holds the ten pictures and nothing else: no names, no answers
    room = Path(tempfile.mkdtemp(prefix="batam-judge-"))
    files = sorted(key)
    for name in files:
        shutil.copy(folder / name, room / name)
    prompt = JUDGE_PROMPT.format(
        files=", ".join(files),
        places="\n".join(f"- {k}: {text}" for k, text in PLACES.items()),
        keys=", ".join(PLACES),
    ).replace('"', "'").replace("\n", " ")
    command = template.format(prompt=prompt, files=" ".join(files), attach=" ".join(f"-f {name}" for name in files))
    # Not subprocess.run(timeout=...): on Windows that ends the shell and then waits for ever on the judge the shell
    # started, which still holds the pipes (seen with opencode on 2026-12-09: this suite stood still for an hour).
    # a judge that is a program of this repo (tools/batam_judge.py) gets the list of places this way; it holds no answers
    judge = subprocess.Popen(command, cwd=room, shell=True, stdout=subprocess.PIPE, stderr=subprocess.PIPE, text=True, encoding="utf-8", errors="replace",
                             env=dict(os.environ, BATAM_JUDGE_PLACES=json.dumps(PLACES)))
    try:
        said, complained = judge.communicate(timeout=900)
        reply = said + "\n" + complained
    except subprocess.TimeoutExpired:
        if os.name == "nt":
            subprocess.run(["taskkill", "/PID", str(judge.pid), "/T", "/F"], capture_output=True)
        else:
            judge.kill()
        try:
            judge.communicate(timeout=20)
        except subprocess.TimeoutExpired:
            pass
        reply = "the judge did not answer in 15 minutes"
    (SHOTS / "judge-reply.txt").write_text(reply, encoding="utf-8")
    answers = {}
    for found in re.finditer(r"['\"](\d\d\.png)['\"]\s*:\s*['\"]([a-z]+)['\"]", reply):
        answers[found.group(1)] = found.group(2)
    shutil.rmtree(room, ignore_errors=True)
    if len(answers) < len(files):
        # why, in this line: the reply file stays on the computer that ran the check (on GitHub's it was not kept,
        # so the first runs of the judge there said NOT RUN and nobody could read the reason)
        why = " | ".join(line.strip() for line in reply.splitlines() if line.strip() and line.strip() != "{}")[:400]
        check(5, "ten unlabelled landmark screenshots, a separate judge names 8 of 10", None,
              f"the judge ({judge_name}) gave no usable answer ({len(answers)} of {len(files)} pictures named): see {SHOTS / 'judge-reply.txt'}; it said: {why or 'nothing'}")
        return
    right = [name for name in files if answers.get(name) == key[name]]
    wrong = {name: f"{key[name]} was called {answers.get(name)}" for name in files if name not in right}
    numbers["judge"].update({"judge": judge_name, "right": len(right), "wrong": wrong})
    check(5, "ten unlabelled landmark screenshots, a separate judge names 8 of 10", len(right) >= JUDGE_NEEDS,
          f"{len(right)}/10 named right by {judge_name}" + ("; wrong: " + "; ".join(f"{n}: {t}" for n, t in wrong.items()) if wrong else "")
          + "   (eight possible answers were given; the picture of the sign shows its own words)")


# ---------- 6. the network off ----------
def check_offline(browser):
    context = browser.new_context(viewport={"width": 1280, "height": 720})
    outside = []

    def route(request_route):
        url = request_route.request.url
        if url.startswith(("file:", "data:", "blob:")):
            request_route.continue_()
        else:
            outside.append(url)
            request_route.abort()

    context.route("**/*", route)
    context.set_offline(True)
    page = context.new_page()
    errors = []
    page.on("console", lambda m: errors.append(f"console.{m.type}: {m.text}"[:200]) if m.type == "error" else None)
    page.on("pageerror", lambda e: errors.append(f"pageerror: {e}"[:200]))
    page.goto(URL)
    page.wait_for_function("window.NEON && NEON.batam && NEON.state === 'title'", timeout=60000)
    credit = page.evaluate("() => document.body.innerText.includes('OpenStreetMap contributors')")
    page.click("#btn-new")
    page.wait_for_function("NEON.state === 'play'", timeout=30000)
    page.wait_for_timeout(2500)
    seen = page.evaluate(
        "() => ({ squares: NEON.batam.chunks.size === undefined ? Object.keys(NEON.batam.chunks).length : NEON.batam.chunks.size,"
        " vehicles: NEON.vehicles.length, bikes: NEON.vehicles.filter(v => v.type === 'bike').length, district: document.getElementById('hud').innerText.length > 0 })")
    page.screenshot(path=str(SHOTS / "offline.png"))
    context.close()
    numbers["offline"] = {"outside_requests": sorted(set(outside))[:5], "errors": errors[:5], "credit_on_title": credit, **seen}
    ok = not outside and not errors and credit and seen["squares"] > 0 and seen["vehicles"] > 0
    check(6, "opens and plays with the network off", ok,
          f"{len(outside)} requests outside the file, {len(errors)} errors, {seen['squares']} map squares drawn, {seen['vehicles']} vehicles "
          f"({seen['bikes']} motorbikes), '© OpenStreetMap contributors' {'on' if credit else 'NOT on'} the start screen"
          + (f"; {(outside + errors)[:3]}" if outside or errors else ""))


def main():
    print(f"Batam pass line, seed {SEED}, {GAME.stat().st_size / 1024:.0f} KB", flush=True)
    reference = Reference(ROOT / "test" / "batam-ref.json.gz")
    with sync_playwright() as pw:
        browser = pw.chromium.launch(channel="chrome", headless=not WINDOW, args=BASE_ARGS + EXTRA_ARGS)
        page = open_batam(browser)
        check_roads(page, reference)
        check_landmarks(page, reference)
        page.context.close()
        check_drive(browser)
        check_judge(browser)
        check_offline(browser)
        browser.close()
        check_frame_rate(pw)

    unique = sorted(set(problems))
    numbers["console"] = unique[:8]
    if unique:
        print("console errors or warnings during checks 1, 2, 3 and 5:", unique[:6], flush=True)
    passed = sum(1 for r in results.values() if r["state"] == "PASS")
    not_run = sum(1 for r in results.values() if r["state"] == "NOT RUN")
    failed = sum(1 for r in results.values() if r["state"] == "FAIL")
    (ROOT / "test" / "batam-result.json").write_text(json.dumps({"results": results, "numbers": numbers}, indent=2), encoding="utf-8")
    print(f"BATAM {passed}/6 checks" + (f", {not_run} not run" if not_run else "") + (f", {failed} failed" if failed else ""), flush=True)
    sys.exit(1 if failed or unique else 0)


if __name__ == "__main__":
    main()
