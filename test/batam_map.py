"""Finding a place on the Batam map and getting there, in real Chrome: python test/batam_map.py

Added on 2026-12-08, after the owner of the game wrote that he wanted to drive to Ocarina and could not find
a way to say so. Until then the only way to choose a destination was a click on a 600 pixel picture of the
whole island (about 60 m to a pixel, no names), and pressing M with the mouse captured shut that picture
again and showed the pause menu. This suite holds the game to what was built instead: every named place of
the island is found by typing, and the map stays open until it is closed.

It does not replace the pass line of the map (test/batam.py, six checks) and changes none of them.

 M1  the 17 sights of OpenStreetMap (Ocarina is one) stand within 25 m of their OpenStreetMap position and
     each is found under its own name (test/batam-ref.json.gz, "places": raw coordinates, not the game's)
 M2  M opens the map and it stays open when the mouse is let go: the game is not paused, the box is ready
     to type in. First the control: with the map shut, letting the mouse go does pause the game.
 M3  M, "ocarina", Enter: nine keys from the street to a blue route that ends at Ocarina
 M4  what is typed goes into the box and nowhere else: w, a, s, d, f and m move nothing and close nothing
 M5  the world waits while the map is open: a moving car and the clock stand still, and go on afterwards
 M6  Esc closes the map and does not pause
 M7  on a phone, held either way: the map and the list fit the screen, a row is at least 44 points high,
     Ocarina is in the list without typing, a tap on a row or on the map sets the destination
 M8  the driver of the checks follows that route from the ferry terminal and arrives at Ocarina
 M9  what was chosen before is the first row the next time the map is opened, and it is kept in the save
     (the control: before the choice the first row was another place)
 M10 a slip of the finger still finds the place: okarina, ocarnia, ocrina, occarina, barellang, nagoyya and
     "hang nadin" each give the place that was meant first, the list says that no place is called that, and
     Enter goes there. The control: zzzzzz gives nothing.
 M11 a word for a kind of place lists that kind, nearest first: mosque, masjid, hospital, rumah sakit, mall,
     park, taman, sight, ferry
 M12 off the route: a car set down on another road gets a new route from where it stands within 5 s, to
     the same place (the control: the old route began somewhere else)

M9 to M12 were added in round 2 of the same day, after three outside judges read the figures of M1 to M8 and
asked for them (hone/refine_log.md, run 13).

Headless Chrome may or may not hand the mouse to a page. M2 says which it was: when it did not, the check
fires the event a browser fires when the mouse is let go (pointerlockchange with nothing captured), which is
all the game ever saw of it.

Settings (environment): NEON_WINDOW, NEON_CHROME_ARGS, BATAM_TRAFFIC as in test/batam.py.
"""
import gzip
import json
import math
import os
import sys
import time
from pathlib import Path

from playwright.sync_api import sync_playwright

WINDOW = os.environ.get("NEON_WINDOW") == "1"
EXTRA_ARGS = os.environ.get("NEON_CHROME_ARGS", "").split()
BASE_ARGS = ["--autoplay-policy=no-user-gesture-required", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist"]
ROOT = Path(__file__).resolve().parent.parent
GAME = ROOT / "NeonCoast.html"
URL = GAME.as_uri() + "#batam"
TRAFFIC = os.environ.get("BATAM_TRAFFIC", "1") != "0"

PLACE_LIMIT = 25.0            # metres between a place in the game and its OpenStreetMap position
ROAD_REACH = 80.0             # metres from a place to the road the route ends on
ARRIVE_WITHIN = 30.0          # metres from the end of the route (the game ends the trip at 22 m)
ROW_HEIGHT = 44.0             # points: the least a finger needs
WANTED = "Ocarina"
DRIVE_SECONDS = 600           # of the computer's time
CHECKS = 12

results = {}
numbers = {}
problems = []


def check(number, name, state, detail=""):
    """state: True, False or None (not run)."""
    word = "NOT RUN" if state is None else "PASS" if state else "FAIL"
    results[number] = {"name": name, "state": word, "detail": detail}
    print(f"{word:<8}{number}. {name}   {detail}", flush=True)


# ---------- the test's own projection, as in test/batam.py: metres east and south of the game's origin ----------
ORIGIN_LAT, ORIGIN_LON = 1.085, 104.0225


def metres_per_degree(lat):
    phi = math.radians(lat)
    north = 111132.92 - 559.82 * math.cos(2 * phi) + 1.175 * math.cos(4 * phi) - 0.0023 * math.cos(6 * phi)
    east = 111412.84 * math.cos(phi) - 93.5 * math.cos(3 * phi) + 0.118 * math.cos(5 * phi)
    return north, east


M_NORTH, M_EAST = metres_per_degree(ORIGIN_LAT)


def to_xz(lat, lon):
    return (lon - ORIGIN_LON) * M_EAST, -(lat - ORIGIN_LAT) * M_NORTH


def apart(a, b):
    return math.hypot(a[0] - b[0], a[1] - b[1])


def open_batam(browser, width=1280, height=720, **context_options):
    context = browser.new_context(viewport={"width": width, "height": height}, **context_options)
    page = context.new_page()
    page.on("console", lambda m: problems.append(f"console.{m.type}: {m.text}"[:300]) if m.type in ("error", "warning") else None)
    page.on("pageerror", lambda e: problems.append(f"pageerror: {e}"[:300]))
    page.goto(URL)
    page.wait_for_function("window.NEON && NEON.batam && NEON.state === 'title'", timeout=60000)
    if context_options.get("has_touch"):
        page.wait_for_timeout(1200)
        page.tap("#btn-new")
    else:
        page.click("#btn-new")
    page.wait_for_function("NEON.state === 'play'", timeout=30000)
    page.wait_for_timeout(600)
    return page


# what the game says about itself, in one go
LOOK = """() => {
    const B = NEON.batam, p = NEON.player, car = p.car;
    const box = document.getElementById('bplace-q');
    const rows = [...document.querySelectorAll('#bplace-list button')];
    const blip = NEON.mission.blip;
    return {
        state: NEON.state, open: NEON.bigMap.open, level: B.big.level,
        focus: document.activeElement ? document.activeElement.id : '', q: box ? box.value : null,
        rows: rows.length, first: rows.length ? rows[0].querySelector('span').textContent : '',
        nothing: !!document.querySelector('#bplace-list p'),
        firstKind: rows.length ? rows[0].querySelector('i').textContent : '',
        near: !!document.querySelector('#bplace-list .near'), loose: B.places.loose,
        went: (() => { try { return JSON.parse(localStorage.getItem('neon-coast-batam-v1') || '{}').bWent || []; } catch (err) { return String(err); } })(),
        blip: blip ? [blip[0], blip[1]] : null, name: B.nav.name, way: B.nav.pts.length, left: NEON.route.length,
        x: car ? car.x : p.x, z: car ? car.z : p.z, inCar: !!car, clock: NEON.clock,
        held: Object.keys(NEON.keys).filter(k => NEON.keys[k]),
        locked: !!document.pointerLockElement, lockhint: document.getElementById('lockhint').classList.contains('show'),
        touch: NEON.touch.on,
    };
}"""

# the mouse is let go: by the browser when the page holds it, else the event alone (see the note at the top)
LET_GO = """() => new Promise(done => {
    const held = !!document.pointerLockElement;
    if (held) document.exitPointerLock();
    setTimeout(() => {
        if (!held) document.dispatchEvent(new Event('pointerlockchange'));
        setTimeout(() => done(held), 150);
    }, held ? 400 : 0);
})"""


# ---------- M1. the places ----------
def check_places(page, places):
    found = page.evaluate(
        """(names) => names.map(name => {
            const rows = NEON.batam.placeSearch(name);
            const at = rows.findIndex(p => p.kind === 'sight' && p.name === name);
            return { at, rows: rows.length, x: at < 0 ? null : rows[at].x, z: at < 0 ? null : rows[at].z };
        })""", [p["name"] for p in places])
    short = page.evaluate("(text) => NEON.batam.placeSearch(text).slice(0, 1).map(p => p.kind + ':' + p.name)[0] || ''", WANTED[:3].lower())
    total = page.evaluate("() => { NEON.batam.placeSearch(''); const kinds = {}; for (const p of NEON.batam.places.list) kinds[p.kind] = (kinds[p.kind] || 0) + 1; return kinds; }")
    rows = []
    for place, got in zip(places, found):
        d = None if got["at"] < 0 else apart((got["x"], got["z"]), to_xz(place["lat"], place["lon"]))
        rows.append((place["name"], place["osm"], d, got["at"]))
    wanted = next((row for row in rows if row[0] == WANTED), None)
    ok = (len(rows) >= 10 and wanted is not None and wanted[3] == 0 and short == f"sight:{WANTED}"
          and all(d is not None and d <= PLACE_LIMIT for _, _, d, _ in rows))
    worst = max((row for row in rows if row[2] is not None), key=lambda row: row[2], default=None)
    numbers["places"] = {
        "in_the_list": total, "sights": [{"name": n, "osm": o, "metres": None if d is None else round(d, 2), "row": at} for n, o, d, at in rows],
    }
    missing = [n for n, _, d, _ in rows if d is None]
    check(1, f"the sights of OpenStreetMap within {PLACE_LIMIT:.0f} m of their position, each found under its name", ok,
          f"{sum(1 for _, _, d, _ in rows if d is not None and d <= PLACE_LIMIT)}/{len(rows)} within {PLACE_LIMIT:.0f} m"
          + (f"; worst {worst[2]:.2f} m ({worst[0]})" if worst else "")
          + (f"; {WANTED} ({wanted[1]}) {wanted[2]:.2f} m off, row {wanted[3] + 1} for its name" if wanted and wanted[2] is not None else f"; {WANTED} is NOT in the game")
          + f"; \"{WANTED[:3].lower()}\" gives {short or 'nothing'} first"
          + (f"; not found: {', '.join(missing)}" if missing else "")
          + f"; places to choose from: {sum(total.values())} ({', '.join(f'{v} {k}' for k, v in sorted(total.items(), key=lambda kv: -kv[1]))})")
    return to_xz(wanted_place(places)["lat"], wanted_place(places)["lon"])


def wanted_place(places):
    return next(p for p in places if p["name"] == WANTED)


# ---------- M2, M3, M4, M6: the keyboard ----------
def check_keyboard(page, target):
    # the control: with the map shut, letting the mouse go pauses the game (this is what shut the map before)
    page.evaluate(LET_GO)
    control = page.evaluate("() => NEON.state")
    page.evaluate("() => NEON.resume()")
    page.wait_for_timeout(200)
    before = page.evaluate(LOOK)
    if not before["locked"]:
        page.mouse.click(640, 200)              # a click on the game asks for the mouse; on foot it does nothing else
        page.wait_for_timeout(300)
    held = page.evaluate("() => !!document.pointerLockElement")

    page.keyboard.press("m")
    page.wait_for_timeout(500)
    opened = page.evaluate(LOOK)
    page.evaluate(LET_GO)
    after = page.evaluate(LOOK)
    ok = (control == "paused" and before["state"] == "play" and opened["open"] and after["open"] and after["state"] == "play"
          and after["focus"] == "bplace-q" and after["q"] == "" and not after["lockhint"] and after["rows"] >= 8)
    numbers["map_stays_open"] = {"control_state_with_map_shut": control, "mouse_was_captured": held, "after_M": opened, "after_the_mouse_is_let_go": after}
    check(2, "M opens the map and it stays open when the mouse is let go", ok,
          f"control, map shut: letting the mouse go leaves the game '{control}' (must be paused); map open: the game is "
          f"'{after['state']}', the map is {'open' if after['open'] else 'SHUT'}, the cursor is in "
          f"{'the search box' if after['focus'] == 'bplace-q' else repr(after['focus']) + ' (NOT the search box)'}, the box holds "
          f"{after['q']!r}, {after['rows']} places listed; the browser {'had handed the mouse to the game' if held else 'hands no mouse to a page without a window: the event was fired by hand'}")

    # M3: nine keys
    page.keyboard.type(WANTED.lower(), delay=40)
    page.wait_for_timeout(200)
    typed = page.evaluate(LOOK)
    page.keyboard.press("Enter")
    page.wait_for_timeout(400)
    gone = page.evaluate(LOOK)
    off = apart(gone["blip"], target) if gone["blip"] else None
    keys = 1 + len(WANTED) + 1
    ok = (typed["q"] == WANTED.lower() and typed["first"] == WANTED and not gone["open"] and gone["state"] == "play"
          and gone["name"] == WANTED and off is not None and off <= ROAD_REACH and gone["way"] >= 2 and gone["left"] > 100)
    numbers["type_and_go"] = {"keys": keys, "typed": typed, "after_enter": gone, "route_end_metres_from_the_place": None if off is None else round(off, 1)}
    check(3, f"M, \"{WANTED.lower()}\", Enter: a route to {WANTED}", ok,
          f"{keys} keys; first row after typing: {typed['first']!r}; after Enter the map is {'shut' if not gone['open'] else 'STILL OPEN'}, "
          f"the game '{gone['state']}', destination {gone['name']!r}, "
          + (f"the route ends on a road {off:.1f} m from {WANTED}'s OpenStreetMap position (limit {ROAD_REACH:.0f} m), " if off is not None else "NO destination set, ")
          + f"{gone['left'] / 1000:.2f} km by road over {gone['way']} points")

    # M4: typing drives nothing
    page.keyboard.press("m")
    page.wait_for_timeout(300)
    start = page.evaluate(LOOK)
    page.keyboard.type("wasdf", delay=60)
    page.wait_for_timeout(500)
    mid = page.evaluate(LOOK)
    page.keyboard.type("m", delay=60)
    page.wait_for_timeout(300)
    end = page.evaluate(LOOK)
    moved = apart((start["x"], start["z"]), (end["x"], end["z"]))
    ok = (start["open"] and start["q"] == "" and mid["q"] == "wasdf" and end["q"] == "wasdfm" and end["open"] and end["state"] == "play"
          and not end["inCar"] and moved < 0.01 and not mid["held"] and not end["held"] and end["nothing"])
    numbers["typing"] = {"start": start, "after_wasdf": mid, "after_m": end, "moved": moved}

    # M9: the map was opened again after Ocarina was chosen, nothing typed yet
    kept = start["went"] if isinstance(start["went"], list) else []
    ok = (opened["first"] != WANTED and not opened["firstKind"].startswith("Earlier") and start["first"] == WANTED
          and start["firstKind"].startswith("Earlier") and bool(kept) and kept[0][1] == WANTED)
    numbers["earlier"] = {"first_row_before": [opened["first"], opened["firstKind"]], "first_row_after": [start["first"], start["firstKind"]], "in_the_save": start["went"]}
    check(9, "what was chosen before is the first row the next time", ok,
          f"before the choice the first row was {opened['first']!r}; after it, with nothing typed, the first row is {start['first']!r} "
          f"({start['firstKind']!r}); the save holds {[w[1] for w in kept] if kept else start['went']}")
    check(4, "what is typed goes into the box and nowhere else", ok,
          f"typed w, a, s, d, f, m: the box holds {end['q']!r}, the map is {'open' if end['open'] else 'SHUT'}, the game '{end['state']}', "
          f"the player moved {moved:.2f} m and is {'IN A CAR' if end['inCar'] else 'on foot'}, keys the game saw held: {mid['held'] + end['held'] or 'none'}; "
          f"the list says {'that no place has that name' if end['nothing'] else 'something else'}")

    # M6: Esc
    page.keyboard.press("Escape")
    page.wait_for_timeout(400)
    shut = page.evaluate(LOOK)
    ok = not shut["open"] and shut["state"] == "play" and shut["focus"] != "bplace-q"
    numbers["escape"] = shut
    check(6, "Esc closes the map and does not pause", ok,
          f"after Esc the map is {'shut' if not shut['open'] else 'STILL OPEN'} and the game is '{shut['state']}'")

    # M10: a slip of the finger
    slips = page.evaluate(SLIPS, [[typed_, meant] for typed_, meant in SLIP_LIST])
    page.keyboard.press("m")
    page.wait_for_timeout(300)
    page.keyboard.type(SLIP_LIST[0][0], delay=40)
    page.wait_for_timeout(200)
    shown = page.evaluate(LOOK)
    page.keyboard.press("Enter")
    page.wait_for_timeout(400)
    gone = page.evaluate(LOOK)
    off = apart(gone["blip"], target) if gone["blip"] else None
    wrong = [f"{row['typed']!r} gave {row['first']!r}" for row in slips["rows"] if row["first"] != row["meant"] or not row["loose"]]
    ok = (not wrong and slips["none"] == 0 and not slips["exactLoose"] and shown["first"] == SLIP_LIST[0][1] and shown["near"]
          and not shown["nothing"] and not gone["open"] and gone["name"] == WANTED and off is not None and off <= ROAD_REACH)
    numbers["slips"] = {"asked": slips, "typed_in_the_box": shown, "after_enter": gone}
    check(10, "a slip of the finger still finds the place", ok,
          f"{len(slips['rows']) - len(wrong)}/{len(slips['rows'])} gave the place that was meant first ("
          + ", ".join(f"{row['typed']} > {row['first']}" for row in slips["rows"]) + ")"
          + (f"; WRONG: {'; '.join(wrong)}" if wrong else "")
          + f"; the control 'zzzzzz' gives {slips['none']} places; typed {SLIP_LIST[0][0]!r} in the box: first row {shown['first']!r}, "
          f"the list {'says that no place is called that' if shown['near'] else 'does NOT say that the name is a guess'}; Enter: destination {gone['name']!r}"
          + (f", {off:.1f} m from {WANTED}" if off is not None else ", NO destination"))

    # M11: a word for a kind of place
    kinds = page.evaluate(KINDS, [[word, kind] for word, kind in KIND_LIST])
    wrong = [f"{row['word']!r}: {row['count']} places, kinds {row['kinds']}, nearest first {row['sorted']}" for row in kinds
             if row["count"] < 3 or row["kinds"] != [row["kind"]] or not row["sorted"]]
    numbers["kinds"] = kinds
    check(11, "a word for a kind of place lists that kind, nearest first", not wrong,
          f"{len(kinds) - len(wrong)}/{len(kinds)} words: "
          + ", ".join(f"{row['word']} > {row['count']} listed, nearest {row['first']} at {row['metres'] / 1000:.1f} km" for row in kinds)
          + (f"; WRONG: {'; '.join(wrong)}" if wrong else ""))


# ---------- M10, M11: asked of the game's own search, from where the player stands ----------
SLIP_LIST = [("okarina", "Ocarina"), ("ocarnia", "Ocarina"), ("ocrina", "Ocarina"), ("occarina", "Ocarina"),
             ("barellang", "Barelang bridge"), ("nagoyya", "Nagoya"), ("hang nadin", "Hang Nadim airport")]
KIND_LIST = [("mosque", "mosque"), ("masjid", "mosque"), ("hospital", "hospital"), ("rumah sakit", "hospital"), ("mall", "mall"),
             ("park", "park"), ("taman", "park"), ("sight", "sight"), ("ferry", "ferry")]

SLIPS = """([list]) => {
    const B = NEON.batam;
    const rows = list.map(([typed, meant]) => {
        const found = B.placeSearch(typed);
        return { typed, meant, first: found.length ? found[0].name : '', loose: B.places.loose, count: found.length };
    });
    const none = B.placeSearch('zzzzzz').length;
    B.placeSearch('ocarina');
    return { rows, none, exactLoose: B.places.loose };
}"""

KINDS = """([list]) => {
    const B = NEON.batam, p = NEON.player, here = p.car ? [p.car.x, p.car.z] : [p.x, p.z];
    return list.map(([word, kind]) => {
        const top = B.placeSearch(word).slice(0, 10);
        const far = top.map(place => Math.hypot(place.x - here[0], place.z - here[1]));
        return { word, kind, count: top.length, kinds: [...new Set(top.map(place => place.kind))], sorted: far.every((d, k) => !k || d >= far[k - 1] - 1e-6),
                 first: top.length ? top[0].name : '', metres: top.length ? far[0] : 0 };
    });
}"""


# ---------- M5: the world waits ----------
def check_waits(page):
    where = page.evaluate("() => { const B = NEON.batam, f = B.map.landmarks.ferry; NEON.mission.blip = null; return B.carAt(f.x, f.z); }")
    page.wait_for_timeout(300)
    page.keyboard.down("w")
    rolled = 0.0
    started = time.time()
    while time.time() - started < 10:
        page.wait_for_timeout(250)
        now = page.evaluate(LOOK)
        rolled = apart((now["x"], now["z"]), (where["x"], where["z"]))
        if rolled >= 4:
            break
    page.keyboard.press("m")                    # the accelerator is still down
    page.wait_for_timeout(200)
    a = page.evaluate(LOOK)
    page.wait_for_timeout(1000)
    b = page.evaluate(LOOK)
    page.keyboard.up("w")
    page.keyboard.press("Escape")
    page.wait_for_timeout(300)
    c = page.evaluate(LOOK)
    page.keyboard.down("w")
    page.wait_for_timeout(2000)
    page.keyboard.up("w")
    d = page.evaluate(LOOK)
    stood = apart((a["x"], a["z"]), (b["x"], b["z"]))
    went = apart((c["x"], c["z"]), (d["x"], d["z"]))
    ok = (rolled >= 4 and a["open"] and b["open"] and a["inCar"] and stood < 0.01 and b["clock"] == a["clock"]
          and not c["open"] and c["state"] == "play" and went > 1 and d["clock"] > c["clock"])
    numbers["waits"] = {"rolled_before": round(rolled, 2), "moved_with_map_open": stood, "clock_with_map_open": [a["clock"], b["clock"]],
                        "moved_after": round(went, 2), "clock_after": [c["clock"], d["clock"]]}
    check(5, "the world waits while the map is open", ok,
          f"the car had rolled {rolled:.1f} m with the accelerator down; map open for 1 s with it still down: moved {stood:.3f} m, "
          f"the game's clock went on by {b['clock'] - a['clock']:.3f} s; map shut again, 2 s on the accelerator: moved {went:.1f} m, "
          f"clock {d['clock'] - c['clock']:.2f} s")


# ---------- M12: off the route ----------
REPLAN_START = """([name]) => {
    const B = NEON.batam, m = B.map, f = m.landmarks.ferry;
    NEON.mission.blip = null;
    const car = B.carAt(f.x, f.z);
    const went = B.goTo(B.placeSearch(name)[0]);
    return { car, went, way: B.nav.pts.length, length: NEON.route.length, blip: NEON.mission.blip ? [...NEON.mission.blip] : null };
}"""

# set the car down on the road at the first of these landmarks that is well off the route
REPLAN_MOVE = """([least]) => {
    const B = NEON.batam, m = B.map, pts = B.nav.pts;
    for (const key of ['mosque', 'welcome', 'airport', 'port']) {
        const mark = m.landmarks[key];
        let off = 1e9;
        for (const p of pts) off = Math.min(off, Math.hypot(p[0] - mark.x, p[1] - mark.z));
        if (off < least) continue;
        const car = B.carAt(mark.x, mark.z);
        if (!car) continue;
        return { key, off, car, start: pts.length ? Math.hypot(pts[0][0] - car.x, pts[0][1] - car.z) : null };
    }
    return null;
}"""

REPLAN_LOOK = """() => {
    const B = NEON.batam, car = NEON.player.car, pts = B.nav.pts, blip = NEON.mission.blip;
    return { start: car && pts.length ? Math.hypot(pts[0][0] - car.x, pts[0][1] - car.z) : null, way: pts.length, length: NEON.route.length,
             name: B.nav.name, blip: blip ? [blip[0], blip[1]] : null, state: NEON.state, inCar: !!car };
}"""


def check_replan(page, target):
    name = "off the route, a new one is planned from where the car stands"
    begun = page.evaluate(REPLAN_START, [WANTED.lower()])
    page.wait_for_timeout(600)
    moved = page.evaluate(REPLAN_MOVE, [400])
    if not begun["went"] or begun["way"] < 2 or not moved:
        check(12, name, False, f"no route to begin with, or no landmark 400 m off it: {begun}, {moved}")
        return
    started = time.time()
    now = None
    took = None
    while time.time() - started < 5:
        page.wait_for_timeout(250)
        now = page.evaluate(REPLAN_LOOK)
        if now["start"] is not None and now["start"] <= 30:
            took = time.time() - started
            break
    same = now["blip"] is not None and apart(now["blip"], begun["blip"]) < 0.5
    ok = (moved["start"] > 35 and took is not None and same and now["name"] == WANTED and now["way"] >= 2 and now["length"] > 100
          and now["state"] == "play" and now["inCar"])
    numbers["replan"] = {"begun": begun, "moved": moved, "after": now, "seconds": None if took is None else round(took, 2)}
    check(12, name, ok,
          f"route to {WANTED} from the ferry terminal: {begun['length'] / 1000:.2f} km; the car was set down at the {moved['key']} landmark, "
          f"{moved['off']:.0f} m from that route, whose first point was then {moved['start']:.0f} m from the car (the control: more than 35 m); "
          + (f"after {took:.1f} s the route begins {now['start']:.1f} m from the car" if took is not None else
             f"after 5 s the route still begins {now['start'] if now['start'] is None else round(now['start'])} m from the car (NOT planned again)")
          + f", is {now['length'] / 1000:.2f} km long and leads to {now['name']!r}{'' if same else ', NOT the same place'}")


# ---------- M7: a phone ----------
LAYOUT = """() => {
    const box = (id) => { const r = document.getElementById(id).getBoundingClientRect(); return [r.left, r.top, r.right, r.bottom]; };
    const rows = [...document.querySelectorAll('#bplace-list button')];
    const list = document.getElementById('bplace-list').getBoundingClientRect();
    const names = rows.map(r => r.querySelector('span').textContent);
    const wanted = names.indexOf('%s');
    const row = wanted < 0 ? null : rows[wanted].getBoundingClientRect();
    return {
        view: [innerWidth, innerHeight], map: box('bigmap'), canvas: box('bigmap-canvas'), panel: box('bplaces'), search: box('bplace-q'),
        rows: rows.length, lowest: rows.length ? Math.min(...rows.map(r => r.getBoundingClientRect().height)) : 0,
        wanted, wantedInView: !!row && row.top >= list.top - 1 && row.bottom <= list.bottom + 1,
        inView: rows.filter(r => { const b = r.getBoundingClientRect(); return b.top >= list.top - 1 && b.bottom <= list.bottom + 1; }).length,
        focus: document.activeElement ? document.activeElement.id : '', note: document.getElementById('bigmap-note').textContent,
    };
}""" % WANTED

MAP_POINT = """(key) => {
    const B = NEON.batam, mark = B.map.landmarks[key], r = document.getElementById('bigmap-canvas').getBoundingClientRect();
    return { x: r.left + (0.5 + (mark.x - B.big.cx) / B.big.span) * r.width, y: r.top + (0.5 + (mark.z - B.big.cz) / B.big.span) * r.height,
             metresAPoint: B.big.span / r.width, at: [mark.x, mark.z] };
}"""


def inside(box, view):
    return box[0] >= -0.5 and box[1] >= -0.5 and box[2] <= view[0] + 0.5 and box[3] <= view[1] + 0.5


def phone(browser, width, height, target):
    """One phone, held one way. Returns (ok, text, numbers)."""
    page = open_batam(browser, width, height, device_scale_factor=2, is_mobile=True, has_touch=True)
    faults = []
    out = {}
    try:
        look = page.evaluate(LOOK)
        if not look["touch"]:
            faults.append("the game did not take it for a phone")
        # 1. the list, with nothing typed
        page.tap("#map", timeout=8000)
        page.wait_for_function("NEON.bigMap.open", timeout=4000)
        page.wait_for_timeout(300)
        lay = page.evaluate(LAYOUT)
        out["layout"] = lay
        for name in ("map", "canvas", "panel", "search"):
            if not inside(lay[name], lay["view"]):
                faults.append(f"the {name} reaches outside the screen: {[round(v) for v in lay[name]]} of {lay['view']}")
        if lay["canvas"][2] > lay["panel"][0] + 0.5 and lay["canvas"][3] > lay["panel"][1] + 0.5:
            faults.append("the list lies over the map")
        if lay["lowest"] < ROW_HEIGHT:
            faults.append(f"a row is {lay['lowest']:.0f} points high")
        if lay["focus"] == "bplace-q":
            faults.append("the keyboard comes up before anything is asked")
        if lay["wanted"] < 0:
            faults.append(f"{WANTED} is not in the list without typing")
        else:
            # 2. two taps: the round map, then the row (a list scrolls under a finger; the check scrolls it the same way)
            page.locator(f'#bplace-list button[data-n="{lay["wanted"]}"]').tap(timeout=8000)
            page.wait_for_function("!NEON.bigMap.open", timeout=4000)
            went = page.evaluate(LOOK)
            off = apart(went["blip"], target) if went["blip"] else None
            out["row"] = {"row": lay["wanted"] + 1, "in_view_without_scrolling": lay["wantedInView"], "after": went, "metres": off}
            if went["name"] != WANTED or off is None or off > ROAD_REACH or went["way"] < 2 or went["state"] != "play":
                faults.append(f"a tap on the row of {WANTED} left destination {went['name']!r}, {off if off is None else round(off)} m off, the game '{went['state']}'")
        # 3. typing on the phone's keyboard, with a destination already set (the longest note under the map)
        page.tap("#map", timeout=8000)
        page.wait_for_function("NEON.bigMap.open", timeout=4000)
        page.fill("#bplace-q", "barelang")
        page.wait_for_timeout(300)
        lay2 = page.evaluate(LAYOUT)
        typed = page.evaluate(LOOK)
        out["layout_with_destination"] = lay2
        if not inside(lay2["map"], lay2["view"]):
            faults.append(f"with a destination set the map reaches outside the screen: {[round(v) for v in lay2['map']]} of {lay2['view']}")
        page.locator('#bplace-list button[data-n="0"]').tap(timeout=8000)
        page.wait_for_function("!NEON.bigMap.open", timeout=4000)
        went = page.evaluate(LOOK)
        bridge = page.evaluate("() => { const b = NEON.batam.map.landmarks.barelang; return [b.x, b.z]; }")
        off = apart(went["blip"], bridge) if went["blip"] else None
        out["typed"] = {"first": typed["first"], "after": went, "metres": off}
        if typed["first"] != "Barelang bridge" or went["name"] != "Barelang bridge" or off is None or off > ROAD_REACH:
            faults.append(f"\"barelang\" gave {typed['first']!r} first and destination {went['name']!r}, {off if off is None else round(off)} m from the bridge")
        # 4. a tap on the map itself: the destination is where the finger was, and the map closes
        page.tap("#map", timeout=8000)
        page.wait_for_function("NEON.bigMap.open", timeout=4000)
        page.wait_for_timeout(200)
        point = page.evaluate(MAP_POINT, "mosque")
        page.touchscreen.tap(point["x"], point["y"])
        page.wait_for_function("!NEON.bigMap.open", timeout=4000)
        went = page.evaluate(LOOK)
        off = apart(went["blip"], point["at"]) if went["blip"] else None
        reach = 5 * point["metresAPoint"] + 160
        out["map_tap"] = {"metres_a_point": round(point["metresAPoint"], 1), "after": went, "metres": off, "limit": round(reach)}
        if off is None or off > reach or went["name"] != "" or went["state"] != "play":
            faults.append(f"a tap on the Great Mosque on the map left a destination {off if off is None else round(off)} m from it (limit {reach:.0f} m), named {went['name']!r}")
    except Exception as err:                    # a tap that nothing takes ends here: that is a fault of the game
        faults.append(f"{type(err).__name__}: {str(err).splitlines()[0][:200]}")
    page.context.close()
    lay = out.get("layout")
    text = f"{width} x {height}: " + ("; ".join(faults) if faults else "fits")
    if lay:
        text += (f" (map {lay['canvas'][2] - lay['canvas'][0]:.0f} points wide, list {lay['panel'][2] - lay['panel'][0]:.0f} x {lay['panel'][3] - lay['panel'][1]:.0f}, "
                 f"{lay['rows']} rows of at least {lay['lowest']:.0f} points, {lay['inView']} of them in view, {WANTED} is row {lay['wanted'] + 1}"
                 f"{'' if lay['wantedInView'] else ', one scroll down'})")
    return not faults, text, out


def check_phone(browser, target):
    held = [(844, 390), (390, 844)]
    rows = [phone(browser, w, h, target) for w, h in held]
    numbers["phone"] = {f"{w}x{h}": row[2] for (w, h), row in zip(held, rows)}
    check(7, "on a phone the map and the list fit, a tap on a row or on the map sets the destination", all(row[0] for row in rows),
          "   ".join(row[1] for row in rows))


# ---------- M8: the drive ----------
DRIVE_START = """([traffic, name]) => {
    const B = NEON.batam, m = B.map;
    B.view.noMesh = true;                       // nothing is looked at during the drive
    B.traffic.on = traffic;
    const from = m.landmarks.ferry;
    const car = B.carAt(from.x, from.z);
    const place = B.placeSearch(name)[0];
    const went = B.goTo(place);
    const blip = NEON.mission.blip;
    return { car, went, place: { kind: place.kind, name: place.name, x: place.x, z: place.z }, blip: blip ? [blip[0], blip[1]] : null,
             way: B.nav.pts.length, length: NEON.route.length, box: [m.X0, m.Z0, m.X1, m.Z1] };
}"""

DRIVE_BATCH = """([steps]) => {
    const B = NEON.batam;
    const r = B.drive(steps, 20);
    const samples = r.trace.map(t => [t[0], t[1], t[3], B.onRoad(t[0], t[1], 0) ? 1 : 0, B.maskAt(t[0], t[1])]);
    const road = B.roadAt(r.x, r.z, 30);
    return { samples, arrived: r.arrived, left: r.left, x: r.x, z: r.z, hp: r.hp, state: r.state, inCar: !!NEON.player.car, road: road ? road.name : '' };
}"""


def check_drive(browser, target):
    page = open_batam(browser)
    start = page.evaluate(DRIVE_START, [TRAFFIC, WANTED.lower()])
    if not start["went"] or not start["blip"] or start["way"] < 2:
        check(8, f"the driver follows the route from the ferry terminal to {WANTED}", False, f"no route by road: {start}")
        page.context.close()
        return
    x0, z0, x1, z1 = start["box"]
    samples = []
    last = None
    began = time.time()
    for _ in range(200):
        last = page.evaluate(DRIVE_BATCH, [1200])
        samples += last["samples"]
        if last["arrived"] or last["state"] != "play" or not last["inCar"] or time.time() - began > DRIVE_SECONDS:
            break
    page.context.close()
    driven = sum(apart(samples[k], samples[k - 1]) for k in range(1, len(samples)))
    seconds = len(samples) / 3
    outside = sum(1 for s in samples if not (x0 <= s[0] <= x1 and z0 <= s[1] <= z1))
    off_tarmac = sum(1 for s in samples if not s[3])
    in_water = sum(1 for s in samples if s[4] != 1 and not s[3])
    end_route = apart((last["x"], last["z"]), start["blip"])
    end_place = apart((last["x"], last["z"]), target)
    ok = (bool(last["arrived"]) and end_route <= ARRIVE_WITHIN and end_place <= ROAD_REACH + ARRIVE_WITHIN and outside == 0
          and in_water == 0 and last["state"] == "play" and last["inCar"])
    numbers["drive"] = {
        "traffic": TRAFFIC, "planned_km": round(start["length"] / 1000, 2), "driven_km": round(driven / 1000, 2),
        "game_minutes": round(seconds / 60, 1), "samples": len(samples), "outside_map": outside, "centre_off_tarmac": off_tarmac,
        "off_tarmac_and_off_land": in_water, "arrived": last["arrived"], "end_metres_from_route_end": round(end_route, 1),
        "end_metres_from_the_place": round(end_place, 1), "end_road": last["road"], "car_health": round(last["hp"]),
        "wall_seconds": round(time.time() - began),
    }
    check(8, f"the driver follows the route from the ferry terminal to {WANTED}", ok,
          f"{'arrived' if last['arrived'] else 'did NOT arrive'} {end_route:.0f} m from the end of the route and {end_place:.0f} m from "
          f"{WANTED}'s OpenStreetMap position, on {last['road'] or 'a road with no name'}; planned {start['length'] / 1000:.2f} km, drove "
          f"{driven / 1000:.2f} km in {seconds / 60:.1f} game minutes ({driven / max(seconds, 1) * 3.6:.0f} km/h), traffic {'on' if TRAFFIC else 'off'}; "
          f"of {len(samples)} samples {outside} outside the map, {in_water} off the land, {off_tarmac} with the car's middle off the tarmac "
          f"(told, not asked: keeping to the road is check 3 of test/batam.py); car health {last['hp']:.0f}/100")


def main():
    print(f"Batam map: finding a place and getting there, {GAME.stat().st_size / 1024:.0f} KB", flush=True)
    places = json.loads(gzip.open(ROOT / "test" / "batam-ref.json.gz").read()).get("places") or []
    if not any(p["name"] == WANTED for p in places):
        print(f"FAIL    0. {WANTED} is not in test/batam-ref.json.gz (\"places\"): run tools/batam_import.py --offline --places", flush=True)
        print(f"BATAM MAP 0/{CHECKS} checks, 1 failed", flush=True)
        sys.exit(1)
    with sync_playwright() as pw:
        browser = pw.chromium.launch(channel="chrome", headless=not WINDOW, args=BASE_ARGS + EXTRA_ARGS)
        page = open_batam(browser)
        target = check_places(page, places)
        steps = [("2, 3, 4, 6, 9, 10, 11", lambda: check_keyboard(page, target)), ("5", lambda: check_waits(page)),
                 ("12", lambda: check_replan(page, target))]
        for label, step in steps:
            try:
                step()
            except Exception as err:
                check(f"{label} (stopped)", "the checks of the keyboard", False, f"{type(err).__name__}: {str(err).splitlines()[0][:300]}")
        page.context.close()
        check_phone(browser, target)
        check_drive(browser, target)
        browser.close()

    unique = sorted(set(problems))
    numbers["console"] = unique[:8]
    if unique:
        print("console errors or warnings:", unique[:6], flush=True)
    passed = sum(1 for r in results.values() if r["state"] == "PASS")
    failed = sum(1 for r in results.values() if r["state"] == "FAIL")
    (ROOT / "test" / "batam-map-result.json").write_text(json.dumps({"results": results, "numbers": numbers}, indent=2, default=str), encoding="utf-8")
    print(f"BATAM MAP {passed}/{CHECKS} checks" + (f", {failed} failed" if failed else ""), flush=True)
    sys.exit(1 if failed or unique or passed < CHECKS else 0)


if __name__ == "__main__":
    main()
