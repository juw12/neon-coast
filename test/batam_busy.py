"""How busy Batam's roads are, by the clock in Batam, checked in real Chrome: python test/batam_busy.py

The Batam map has a setting, Traffic: "Steady" (where it starts, and how the game always was), "Batam time
now" or "Live" (B8 and B9, at the end). With the second the hour of the game is the hour in Batam at this moment (UTC+7) and the number of
vehicles and people kept near the player follows the hour and the kind of day, by a table in the game
(part 3k of src/03g-batam-play.js). That table is an assumption about the shape of a day. It is NOT measured
traffic, and this suite does not check it against any: it checks that the game does what the table says.
Gates B1 to B11:

B1  steady is where the game starts and is as it was: 26 vehicles and 22 people kept near the player on a
    computer (15 and 12 on the lightest graphics), the day starts at 09:30 whatever the hour outside, no line
    about traffic in the pause menu; the setting is on the Batam map and not in the city
B2  the hour, the day and the level at five fixed instants, against this file's own arithmetic (Python's
    datetime at UTC+7 and the game's table read from the page): a working evening, the small hours, a Sunday
    that has just begun (the day turns over at midnight in Batam, not at midnight UTC), a Sunday noon and
    the stroke of a working morning
B3  it shows on the road: vehicles with a driver within 270 m of a player who stands still, counted every
    second of 30 s of game after 10 s to settle, from a start of its own each: a working day at 17:30, at 03:00, and steady. 17:30 has at
    least BATAM_BUSY_MORE (default 1.15) times the steady number, 03:00 at most BATAM_BUSY_FEW (default 0.3)
    times, and none goes over the number the table allows by more than 2 (the streets filled at the start)
B4  with nothing set, the hour of the game is the hour in Batam now, within a minute of this computer's clock
B5  frame rate on the emulated phone at the busiest hour of the table against steady, frame cap off, the pages
    of a round drawing at the same time (since run 27; in turn before, which GitHub's computer could not hold still for):
    median of BATAM_BUSY_ROUNDS (default 7, it was 3 until run 27) rounds, no lower than BATAM_BUSY_FPS_SHARE
    (default 0.9) of steady. A round in which the page drew under one frame a second (the browser was not
    drawing: seen once on a loaded computer) is measured once more on the same page and counted; more than
    two such rounds fail the gate. The share of each pair of rounds is reported beside it, not judged; nor is
    the third state measured in each round, the light of that hour over steady's numbers, which says how
    much of a drop is the hour's light and how much its traffic
B6  the setting is a button in the pause menu, is kept over a reload, says in the pause menu what day and hour
    it took and that the day is assumed, and "Steady" puts the numbers back

B7  public holidays: Christmas Day 2026 (a Friday) and 17 August 2027 (a Tuesday) take the table of a rest day
    and the pause menu says so, the Thursday before Christmas takes the working table; the game's list has 17
    days for 2026 and 18 for 2027 (the numbers of the two joint decrees), every one a date that exists
B8  "Live" with no numbers to be had keeps to the clock and says why: a server without a key ("no key"), and an
    address where nothing answers ("no connection"); the numbers kept near the player are the clock's
B9  "Live" with numbers: the server of server/local.mjs with its STAND-IN source (made-up speeds in TomTom's
    shape; this shows what the game does with an answer, NOT that the answer is Batam's traffic, and nothing
    about TomTom, for which no key exists yet). The game holds the share now/free of all twelve points as the
    server gave them; each point lies within 15 m of the road of the game's map it is named after; beside a
    slow point the level is the clock's times (1 + 1 - share) (no more than the ceiling), every driver within
    reach wants no more than its road's speed times the share, and the pause menu names the road, both speeds
    and "a stand-in, not measured"; with no measured point within reach the level is the clock's and the
    drivers want what they always did; an answer older than 90 minutes is dropped for the clock.
    Without node 24 or newer B8 and B9 say NOT RUN and the suite fails.
B10 the measured day (run 26). tools/batam_traffic_day.py turns an answer of GET /v1/traffic/day into the
    game's block; here it is given a MADE-UP answer (one road at half its free speed at 17:30 of working days,
    read 5 times; another half hour read twice): the half hour read twice is left out. With that table in the
    game and "Batam time now" on a working day at 17:30 every driver within reach of the road wants no more
    than its road's speed times the share, the level and the numbers kept near the player are the clock's
    alone, and the pause menu names the road, the share and the number of readings next to "assumed"; on a
    Sunday noon (no row) and on Steady the drivers want what they always did and the menu says nothing of
    it. The table that ships is reported, not judged: it is empty until the server's log is some days old.
B11 the day without anybody running the tool (run 27). A new player's server (every answer MADE UP by this file,
    in TomTom's shape; nobody listens at the address) is asked for speeds on Live: the game then asks for the
    day once, keeps only the half hour read at least three times, and stores it on the device; a second
    answer of speeds does not ask for the day again, nor does the game loaded again with Live stored (which
    until run 27 did not load at all: the gate found that). A new page of the same device on "Batam time now" has
    the stored day (every driver within reach of the road wants no more than its speed times the share, the
    menu names the road and the readings) and asks the server nothing. A day that is not TomTom's is neither
    taken nor stored. What the browser's store held before the game ran is read on that new page: a page the
    browser handed no day is closed, counted and replaced, at most twice (pages without a profile on disk).

Since run 23 a touch screen keeps the level at 1.15 at most (30 vehicles): B5 measures that, not 1.35.

The limits of B3 were set after the first measurement here (34 at 17:30, 26 steady, 2 to 4 at 03:00).
Settings (environment): NEON_WINDOW, NEON_CHROME_ARGS, NEON_PATIENCE as in the other Batam suites.
The figures go to test/batam-busy-result.json.
"""
import datetime
import json
import os
import re
import shutil
import socket
import statistics
import subprocess
import sys
import time
import urllib.error
import urllib.request
from pathlib import Path

from playwright.sync_api import sync_playwright

WINDOW = os.environ.get("NEON_WINDOW") == "1"
EXTRA_ARGS = os.environ.get("NEON_CHROME_ARGS", "").split()
PATIENCE = float(os.environ.get("NEON_PATIENCE", "1"))
MORE = float(os.environ.get("BATAM_BUSY_MORE", "1.15"))
FEW = float(os.environ.get("BATAM_BUSY_FEW", "0.3"))
ROUNDS = int(os.environ.get("BATAM_BUSY_ROUNDS", "7"))
SHARE = float(os.environ.get("BATAM_BUSY_FPS_SHARE", "0.9"))
BASE_ARGS = ["--autoplay-policy=no-user-gesture-required", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist"]
UNCAPPED = ["--disable-gpu-vsync", "--disable-frame-rate-limit"]
ROOT = Path(__file__).resolve().parent.parent
GAME = ROOT / "NeonCoast.html"
WAIT = int(150_000 * PATIENCE)
BATAM = datetime.timezone(datetime.timedelta(hours=7))
DAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"]        # Python's weekday()
PHONE = {"viewport": {"width": 844, "height": 390}, "has_touch": True, "is_mobile": True, "device_scale_factor": 2}
DESK = {"viewport": {"width": 1280, "height": 720}}
# instants in UTC; what they are in Batam is worked out below, not written here
INSTANTS = ["2026-12-10T10:30:00Z", "2026-12-10T20:00:00Z", "2026-12-12T17:00:20Z", "2026-12-13T05:00:00Z", "2026-12-14T00:00:00Z"]
EVENING, NIGHT = INSTANTS[0], INSTANTS[1]
# B7: [instant in UTC, a rest day's table?]. 25 December 2026 is a Friday, 17 August 2027 a Tuesday, 24 December 2026 a Thursday.
HOLIDAYS = [["2026-12-25T05:00:00Z", True], ["2027-08-17T02:30:00Z", True], ["2026-12-24T05:00:00Z", False]]
PORT = int(os.environ.get("BATAM_BUSY_PORT", "8795"))
API = f"http://127.0.0.1:{PORT}"
CRUISE = [16, 15, 13, 12, 10, 8, 6, 5]                          # m/s by road class, as in src/03g-batam-play.js

rows = {}
facts = {}


def gate(number, name, ok, detail):
    rows[number] = {"name": name, "state": "PASS" if ok else "FAIL", "detail": detail}
    print(f"{'PASS' if ok else 'FAIL'} B{number} {name}: {detail}", flush=True)


def open_game(context, batam=True):
    page = context.new_page()
    page.problems = []
    page.on("console", lambda m: page.problems.append(f"console.{m.type}: {m.text}"[:300]) if m.type == "error" else None)
    page.on("pageerror", lambda e: page.problems.append(f"pageerror: {e}"[:300]))
    page.goto(GAME.as_uri() + ("#batam" if batam else ""))
    page.wait_for_function("window.NEON && NEON.state === 'title'" + (" && NEON.batam && NEON.batam.phys" if batam else ""), timeout=WAIT)
    return page


def start(page, tap=False):
    (page.tap if tap else page.click)("#btn-new")
    page.wait_for_function("NEON.state === 'play'", timeout=WAIT)
    page.wait_for_timeout(4000)                # the squares of the island around the start come in


def expected(stamp, table):
    """hour, day and level in Batam at an instant, by Python's own clock arithmetic and the game's table"""
    there = datetime.datetime.fromisoformat(stamp.replace("Z", "+00:00")).astimezone(BATAM)
    hour = there.hour + there.minute / 60 + there.second / 3600
    day = "rest" if there.weekday() >= 5 else "work"
    first = int(hour)
    level = table[day][first] + (table[day][(first + 1) % 24] - table[day][first]) * (hour - first)
    return {"hour": hour, "day": DAYS[there.weekday()], "kind": day, "level": level, "text": there.strftime("%a %H:%M")}


STATE = """() => {
  const B = NEON.batam;
  const names = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
  return { mode: B.busy.mode, level: B.busy.level, hour: B.busy.hour, day: names[B.busy.day], tod: B.resume.tod,
    traffic: NEON.CROWD.traffic.slice(), walkers: NEON.CROWD.walkers.slice(), parked: NEON.CROWD.parked.slice(),
    crowd: NEON.gfx.crowd, setting: NEON.save.busy, line: document.getElementById('progress').textContent,
    rows: [...document.querySelectorAll('#pause .settings .row')].map(r => [...r.children].map(c => c.textContent + (c.classList.contains('on') ? '*' : ''))),
    stored: (() => { try { return JSON.parse(localStorage.getItem('neon-coast-batam-v1')).busy; } catch (err) { return null; } })() };
}"""

# set the clock of the checks (null: the real one) and the setting, then let one step of the game take it up
SET = """([stamp, setting]) => {
  NEON.batam.busy.at = stamp ? Date.parse(stamp) : null;
  NEON.save.busy = setting;
  NEON.batam.run(1);
}"""

# the pause menu. In a browser without a window nobody holds the pointer, so the game has paused by itself a
# moment after the start (as it does when a player's pointer gets away): then the menu is only drawn afresh,
# which is what pausing does. Setting the game going again from here would ask for the pointer, and a pointer
# taken under a pause menu swallows the click this file makes next.
PAUSE = """() => {
  if (NEON.state === 'play') NEON.pause();
  else NEON.renderSettings();
  if (document.pointerLockElement) document.exitPointerLock();
  return NEON.state;
}"""

# `settle` + `steps` steps of the game with the player standing where he started; the count once a second
COUNT = """([settle, steps]) => {
  const B = NEON.batam;
  const at = () => {
    const p = NEON.player;
    return NEON.vehicles.filter(v => v.driver === 'ai' && Math.hypot(v.x - p.x, v.z - p.z) < 270).length;
  };
  const first = at();
  B.run(settle);
  const seen = [];
  const people = [];
  for (let k = 0; k < steps; k += 60) {
    B.run(60);
    seen.push(at());
    people.push(NEON.peds.length);
  }
  return { first, seen, people, cap: NEON.CROWD.traffic[NEON.gfx.crowd ? 0 : 1], capPeople: NEON.CROWD.walkers[NEON.gfx.crowd ? 0 : 1], mode: B.busy.mode, stars: NEON.wanted.stars };
}"""

# frames a second over three seconds; a browser that draws nothing at all answers 0 after twelve seconds
# (until run 27 it never answered, and the suite waited for ever)
MEASURE = """() => new Promise(done => {
    let frames = 0; const t0 = performance.now();
    const tick = () => { frames++; performance.now() - t0 < 3000 ? requestAnimationFrame(tick) : done(frames / 3); };
    requestAnimationFrame(tick);
    setTimeout(() => done(frames / 3), 12000);
})"""


def start_server():
    node = shutil.which("node")
    if not node:
        return None, "node is not installed"
    server = subprocess.Popen([node, str(ROOT / "server" / "local.mjs"), str(PORT)], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    for _ in range(150):
        try:
            with urllib.request.urlopen(API + "/v1/health", timeout=1) as answer:
                if answer.status == 200:
                    return server, ""
        except Exception:
            time.sleep(0.1)
        if server.poll() is not None:
            return None, f"server/local.mjs stopped with code {server.returncode} (it needs node 24 or newer)"
    server.kill()
    return None, "server/local.mjs did not answer within 15 s"


def control(wish):
    """the switches of server/local.mjs: its stand-in key on or off, the kept answer forgotten"""
    request = urllib.request.Request(API + "/local/traffic", data=json.dumps(wish).encode(), method="POST")
    return ask(request)


def ask(request, tries=3, wait=60):
    """an answer of the local server as JSON; a slow computer gets three tries of a minute, a wrong answer none"""
    last = None
    for _ in range(tries):
        try:
            with urllib.request.urlopen(request, timeout=wait) as answer:
                return json.loads(answer.read())
        except (TimeoutError, urllib.error.URLError) as error:
            if isinstance(error, urllib.error.HTTPError):
                raise
            last = error
            time.sleep(1)
    raise last


# the setting on Live at a fixed instant, the question asked and answered, one more step of the game
LIVE = """async ([stamp]) => {
  const B = NEON.batam;
  B.busy.at = Date.parse(stamp);
  NEON.save.busy = 2;
  B.live.asked = -1e9;
  B.run(1);
  const t0 = performance.now();
  while ((B.live.asking || !B.live.got) && performance.now() - t0 < 20000) await new Promise(r => setTimeout(r, 50));
  B.run(1);
  NEON.renderSettings();
  return { mode: B.busy.mode, level: B.busy.level, why: B.live.why, n: B.live.n, source: B.live.source, share: B.live.share,
    speeds: B.live.speeds, traffic: NEON.CROWD.traffic.slice(), requests: B.live.requests, asking: B.live.asking,
    line: document.getElementById('progress').textContent };
}"""

# the player set down at a place with the streets around it settled; what the drivers near want
BESIDE = """([x, z, steps]) => {
  const B = NEON.batam;
  B.teleport(x, z, 0);
  B.settle(x, z);
  B.run(steps);
  NEON.renderSettings();
  const p = NEON.player;
  const drivers = NEON.vehicles.filter(v => v.driver === 'ai' && !v.ai.lost && v.ai.e >= 0).map(v => ({
    want: v.ai.want, pace: v.ai.pace, cls: B.edge(v.ai.e).cls, d: Math.hypot(v.x - p.x, v.z - p.z) }));
  return { mode: B.busy.mode, level: B.busy.level, near: B.live.nearPlayer, share: B.live.nearShare, drivers,
    traffic: NEON.CROWD.traffic.slice(), line: document.getElementById('progress').textContent };
}"""


def live_gates(pw, table):
    """B8 and B9, with the sync server of this computer"""
    server, why = start_server()
    if not server:
        for number, name in ((8, "Live with no numbers keeps to the clock"), (9, "Live with numbers")):
            rows[number] = {"name": name, "state": "NOT RUN", "detail": why}
            print(f"NOT RUN B{number} {name}: {why}", flush=True)
        return
    browser = pw.chromium.launch(channel="chrome", headless=not WINDOW, args=BASE_ARGS + EXTRA_ARGS)
    try:
        want = expected(EVENING, table)
        clock_cars = [max(2, int(n * want["level"] + 0.5)) for n in (26, 15)]

        # B8: no key at the server, then nobody at the address
        control({"key": False, "forget": True, "used": 0, "fail": False})
        context = browser.new_context(**DESK)
        context.add_init_script(f"try {{ localStorage.setItem('neon-coast-sync-url', '{API}'); }} catch (err) {{}}")
        page = open_game(context)
        start(page)
        page.evaluate(PAUSE)
        no_key = page.evaluate(LIVE, [EVENING])
        errors = [p for p in page.problems if p.startswith("pageerror")]
        page.close()
        context.close()
        closed = socket.socket()
        closed.bind(("127.0.0.1", 0))
        dead = closed.getsockname()[1]
        closed.close()                              # nothing listens there any more
        context = browser.new_context(**DESK)
        context.add_init_script(f"try {{ localStorage.setItem('neon-coast-sync-url', 'http://127.0.0.1:{dead}'); }} catch (err) {{}}")
        page = open_game(context)
        start(page)
        page.evaluate(PAUSE)
        nobody = page.evaluate(LIVE, [EVENING])
        errors += [p for p in page.problems if p.startswith("pageerror")]
        page.close()
        context.close()
        facts["live_none"] = {"no_key": no_key, "nobody": nobody}
        gate(8, "Live with no numbers keeps to the clock and says why",
             no_key["mode"] == "clock" and "no key" in no_key["why"] and "live speeds: the server has no key" in no_key["line"]
             and "assumed" in no_key["line"] and no_key["traffic"] == clock_cars and abs(no_key["level"] - want["level"]) < 0.001
             and nobody["mode"] == "clock" and nobody["why"] == "no connection" and "live speeds: no connection" in nobody["line"]
             and nobody["traffic"] == clock_cars and not errors,
             f"a server without a key: mode {no_key['mode']}, {no_key['traffic']} vehicles (the clock's {clock_cars}), the menu says "
             f"\"{no_key['line'].split('     ')[-1]}\"; nobody at the address: mode {nobody['mode']}, \"{nobody['line'].split('; ')[-1]}\"; {len(errors)} errors of the page")

        # B9: the stand-in's numbers
        control({"key": True, "forget": True})
        served = ask(API + "/v1/traffic")
        own_share = {p["id"]: min(1, max(0.15, p["now"] / p["free"])) for p in served["points"]}
        context = browser.new_context(**DESK)
        context.add_init_script(f"try {{ localStorage.setItem('neon-coast-sync-url', '{API}'); }} catch (err) {{}}")
        page = open_game(context)
        start(page)
        page.evaluate(PAUSE)
        got = page.evaluate(LIVE, [EVENING])
        points = page.evaluate("() => NEON.batam.live.points.map(p => ({ id: p[0], road: p[1], x: p[2], z: p[3], at: NEON.batam.roadAt(p[2], p[3], 60) }))")
        rules = page.evaluate("() => Object.assign({ most: NEON.batam.busy.most.desk }, NEON.batam.live.rules)")
        shares_right = set(got["share"]) == set(own_share) and all(abs(got["share"][k] - own_share[k]) < 1e-9 for k in own_share)
        on_road = [p for p in points if p["at"] and p["at"]["d"] <= 15 and p["at"]["name"] == p["road"]]
        slow = min(points, key=lambda p: own_share[p["id"]])
        beside = page.evaluate(BESIDE, [slow["x"], slow["z"], 240])
        share = own_share[slow["id"]]
        level_want = min(rules["most"], want["level"] * (1 + rules["crowd"] * (1 - share)))
        near = [d for d in beside["drivers"] if d["d"] < 600]
        too_fast = [d for d in near if d["want"] > max(3.5, CRUISE[d["cls"]] * d["pace"] * share) + 0.01]
        speeds = served["points"][[p["id"] for p in served["points"]].index(slow["id"])]
        said = f"{slow['road']} {speeds['now']} of {speeds['free']} km/h"
        # far from every measured point: the middle of the two that lie furthest apart is not it; look for a road point of the map
        far = page.evaluate("""(reach) => {
          const B = NEON.batam;
          const pts = B.live.points;
          for (const s of B.sample(400, 23)) {
            if (pts.every(p => Math.hypot(p[2] - s[0], p[3] - s[1]) > reach + 700)) return { x: s[0], z: s[1] };
          }
          return null;
        }""", rules["reach"])
        away = page.evaluate(BESIDE, [far["x"], far["z"], 240]) if far else None
        away_near = [d for d in away["drivers"] if d["d"] < 600] if away else []
        full = [d for d in away_near if d["want"] > max(3.5, CRUISE[d["cls"]] * d["pace"] * 0.99)]
        old = page.evaluate("""() => {
          const B = NEON.batam;
          B.live.at = Date.now() - 2 * 3600000;
          B.live.asked = performance.now() / 1000;          // and no new question for the moment
          B.run(1);
          NEON.renderSettings();
          return { mode: B.busy.mode, line: document.getElementById('progress').textContent };
        }""")
        errors = [p for p in page.problems if p.startswith("pageerror")]
        facts["live"] = {"served": served, "game": got, "points": points, "slow": slow, "beside": beside, "far": far, "away": away, "old": old, "rules": rules}
        page.close()
        context.close()
        gate(9, "Live with numbers (the stand-in, not TomTom)",
             got["mode"] == "live" and got["n"] == 12 and shares_right and got["source"] == "a stand-in, not measured" and len(on_road) == 12
             and beside["mode"] == "live" and beside["near"] == slow["id"] and abs(beside["level"] - level_want) < 0.001
             and beside["traffic"] == [max(2, int(n * level_want + 0.5)) for n in (26, 15)] and len(near) >= 3 and not too_fast
             and said in beside["line"] and "a stand-in, not measured" in beside["line"]
             and away is not None and away["mode"] == "live" and away["near"] == "" and abs(away["level"] - want["level"]) < 0.001
             and "no measured road within" in away["line"] and len(full) >= 1
             and old["mode"] == "clock" and "live speeds: too old" in old["line"] and not errors,
             f"the game holds {got['n']} shares, all as served: {shares_right}; {len(on_road)} of 12 points within 15 m of the road they are named after "
             f"(furthest {max((p['at']['d'] if p['at'] else 999) for p in points):.1f} m); beside {slow['road']} (share {share:.2f}): level {beside['level']:.3f} "
             f"(own {level_want:.3f}; the clock alone {want['level']:.3f}), {beside['traffic'][0]} vehicles, {len(near)} drivers within 600 m of whom "
             f"{len(too_fast)} want more than their road's speed times the share; the menu says \"{beside['line'].split('     ')[-1]}\"; "
             + (f"far from every point: level {away['level']:.3f}, {len(full)} of {len(away_near)} drivers want their full speed, \"{away['line'].split('     ')[-1]}\"; " if away else "no road point far from every measured point was found; ")
             + f"an answer two hours old: mode {old['mode']}; {len(errors)} errors of the page")
    finally:
        browser.close()
        server.kill()


def made_up_day(points, slow, share, source="tomtom"):
    """an answer shaped like GET /v1/traffic/day, made up: 17:30 read five times with one slow road, 18:00 read twice"""
    return {"source": source, "zone": "UTC+7", "rounds": 7, "from": 1796975723357, "to": 1797580523357,
            "work": [{"time": "17:30", "rounds": 5, "all": 0.9, "share": {p["id"]: (share if p is slow else 1) for p in points}},
                     {"time": "18:00", "rounds": 2, "all": 0.5, "share": {slow["id"]: 0.2}}],
            "rest": []}


def day_gate(pw, table):
    """B10: the measured day, from the tool to the drivers"""
    sys.path.insert(0, str(ROOT / "tools"))
    import batam_traffic_day as tool
    browser = pw.chromium.launch(channel="chrome", headless=not WINDOW, args=BASE_ARGS + EXTRA_ARGS)
    try:
        context = browser.new_context(**DESK)
        page = open_game(context)
        start(page)
        page.evaluate(PAUSE)
        shipped = page.evaluate("() => { const t = NEON.batam.day.table; return { read: t.read, rounds: t.rounds, least: t.least, work: Object.keys(t.work).length, rest: Object.keys(t.rest).length }; }")
        points = page.evaluate("() => NEON.batam.live.points.map(p => ({ id: p[0], road: p[1], x: p[2], z: p[3] }))")
        rules = page.evaluate("() => NEON.batam.live.rules")
        slow = points[0]
        share = 0.5
        answer = made_up_day(points, slow, share)
        made, (seen, kept) = tool.table(answer, 3)
        block = tool.js(made)
        page.evaluate("(block) => { NEON.batam.day.table = new Function(block + 'return B_DAY;')(); }", block)
        want = expected(EVENING, table)
        page.evaluate(SET, [EVENING, 1])
        beside = page.evaluate(BESIDE, [slow["x"], slow["z"], 240])
        day = page.evaluate("() => { const d = NEON.batam.day; return { near: d.near, share: d.share, time: d.time, kind: d.kind, n: d.row && d.row.n }; }")
        near = [d for d in beside["drivers"] if d["d"] < 600]
        too_fast = [d for d in near if d["want"] > max(3.5, CRUISE[d["cls"]] * d["pace"] * share) + 0.01]
        said = f"speed on {slow['road']} 0.50 of free (TomTom, the mean of 5 readings at 17:30 on working days)"
        # a Sunday noon: no row of rest days, so nothing of it
        sunday = INSTANTS[3]
        page.evaluate(SET, [sunday, 1])
        rest = page.evaluate(BESIDE, [slow["x"], slow["z"], 240])
        rest_day = page.evaluate("() => ({ near: NEON.batam.day.near, row: NEON.batam.day.row })")
        rest_near = [d for d in rest["drivers"] if d["d"] < 600]
        rest_full = [d for d in rest_near if d["want"] > max(3.5, CRUISE[d["cls"]] * d["pace"] * 0.99)]
        # steady, with the table still in the game
        page.evaluate(SET, [EVENING, 0])
        steady = page.evaluate(BESIDE, [slow["x"], slow["z"], 240])
        steady_near = [d for d in steady["drivers"] if d["d"] < 600]
        steady_full = [d for d in steady_near if d["want"] > max(3.5, CRUISE[d["cls"]] * d["pace"] * 0.99)]
        errors = [p for p in page.problems if p.startswith("pageerror")]
        facts["day"] = {"shipped": shipped, "tool": {"seen": seen, "kept": kept, "block": block}, "beside": beside, "day": day,
                        "rest": rest, "steady": steady, "rules": rules}
        page.close()
        context.close()
        gate(10, "the measured day slows the drivers by the clock, and only them",
             seen == 2 and kept == 1 and "18:00" not in block and made["work"]["17:30"]["n"] == 5
             and beside["mode"] == "clock" and day["near"] == slow["id"] and abs(day["share"] - share) < 1e-9 and day["time"] == "17:30" and day["kind"] == "work"
             and abs(beside["level"] - want["level"]) < 0.001 and beside["traffic"] == [max(2, int(n * want["level"] + 0.5)) for n in (26, 15)]
             and len(near) >= 3 and not too_fast and said in beside["line"] and "assumed" in beside["line"]
             and rest["mode"] == "clock" and rest_day["row"] is None and rest_day["near"] == "" and "of free" not in rest["line"] and len(rest_full) >= 1
             and steady["mode"] == "steady" and "Traffic" not in steady["line"] and len(steady_full) >= 1 and not errors,
             f"the tool, given a made-up answer: {seen} half hours seen, {kept} kept (the one read twice left out); beside {slow['road']} on a working day at 17:30 "
             f"(share {share:.2f}): level {beside['level']:.3f} (the clock alone {want['level']:.3f}), {beside['traffic'][0]} vehicles, {len(near)} drivers within 600 m of whom "
             f"{len(too_fast)} want more than their road's speed times the share; the menu says \"{beside['line'].split('     ')[-1]}\"; a Sunday noon: "
             f"{len(rest_full)} of {len(rest_near)} drivers want their full speed, \"{rest['line'].split('     ')[-1]}\"; steady: {len(steady_full)} of {len(steady_near)} at full speed; "
             f"the table that ships: {shipped['work']} half hours of working days and {shipped['rest']} of rest days from {shipped['rounds']} rounds read by {shipped['read'] or 'nobody yet'}; "
             f"{len(errors)} errors of the page")
    finally:
        browser.close()


DAY_HELD = """() => {
  const d = NEON.batam.day;
  let stored = null;
  try { stored = JSON.parse(localStorage.getItem('neon-coast-batam-day-v1')); } catch (err) {}
  return { from: d.from, rounds: d.table.rounds, work: d.table.work, rest: d.table.rest,
    stored: stored && stored.table ? { work: stored.table.work, rest: stored.table.rest, rounds: stored.table.rounds } : null };
}"""


def day_live_gate(pw, table):
    """B11: with Live on the day comes from the server by itself, stays on the device, and by the clock asks nobody"""
    browser = pw.chromium.launch(channel="chrome", headless=not WINDOW, args=BASE_ARGS + EXTRA_ARGS)
    try:
        closed = socket.socket()
        closed.bind(("127.0.0.1", 0))
        address = f"http://127.0.0.1:{closed.getsockname()[1]}"
        closed.close()                              # nobody listens there: every answer below is this file's
        share = 0.5
        errors = []

        def player(source):
            """a new player whose server answers TomTom-shaped speeds and a day said to be of `source`"""
            context = browser.new_context(**DESK)
            context.add_init_script(f"try {{ localStorage.setItem('neon-coast-sync-url', '{address}'); }} catch (err) {{}}")
            # what the browser hands a page before one line of the game has run: is a day in the store or not
            context.add_init_script("try { window.__dayAtLoad = localStorage.getItem('neon-coast-batam-day-v1') !== null; } catch (err) { window.__dayAtLoad = null; }")
            asked = []
            known = {}

            def answer(route):
                asked.append(route.request.url)
                if route.request.url.endswith("/day"):
                    body = made_up_day(known["points"], known["slow"], share, source)
                else:
                    body = {"source": "tomtom", "at": int(time.time() * 1000),
                            "points": [{"id": p["id"], "now": 40, "free": 40} for p in known["points"]]}
                route.fulfill(status=200, headers={"content-type": "application/json", "access-control-allow-origin": "*"}, body=json.dumps(body))

            context.route(re.compile(r".*/v1/traffic(/day)?$"), answer)
            page = open_game(context)
            start(page)
            page.evaluate(PAUSE)
            known["points"] = page.evaluate("() => NEON.batam.live.points.map(p => ({ id: p[0], road: p[1], x: p[2], z: p[3] }))")
            known["slow"] = known["points"][0]
            return context, page, asked, known["slow"]

        # a day of TomTom's: taken, kept on the device, asked for once
        context, page, asked, slow = player("tomtom")
        first = page.evaluate(DAY_HELD)
        page.locator("#pause .settings button", has_text=re.compile(r"^Live$")).click()      # as a player chooses it: stored
        live = page.evaluate(LIVE, [EVENING])
        try:
            page.wait_for_function("NEON.batam.day.from === 'server' && !NEON.batam.day.asking", timeout=20000)
        except Exception:
            pass                                    # the gate below says what was held instead
        held = page.evaluate(DAY_HELD)
        setting = page.evaluate("() => JSON.parse(localStorage.getItem('neon-coast-batam-v1')).busy")

        # the device loads the game again with Live stored (until run 27 the page stopped here), and asks for speeds
        # again: the day, asked for less than a day ago, is not asked for
        page.reload()
        try:
            page.wait_for_function("window.NEON && NEON.state === 'title' && NEON.batam && NEON.batam.phys", timeout=WAIT)
        except Exception:
            errors += [p for p in page.problems if p.startswith("pageerror")]
            gate(11, "with Live on the measured day comes by itself and stays on the device", False,
                 f"with Live stored (setting {setting}) the game did not load again: " + "; ".join(errors[:3]))
            return
        start(page)
        page.evaluate(PAUSE)
        again = page.evaluate(LIVE, [EVENING])
        page.wait_for_timeout(1000)
        reloaded = page.evaluate(DAY_HELD)
        day_asks = sum(1 for url in asked if url.endswith("/day"))
        speed_asks = len(asked) - day_asks
        page.locator("#pause .settings button", has_text="Batam time now").click()
        errors += [p for p in page.problems if p.startswith("pageerror")]
        page.close()

        # the same device later, on "Batam time now": the stored day drives, and nothing is asked
        # On GitHub's computer this step once found the day "from the build" (run 27, 1 attempt of 2) with nothing
        # else wrong. The game has no line that takes the stored day away, so the question is whether the browser
        # handed the new page the store of the page just closed (these are pages without a profile on disk: the
        # store lives in the browser's memory). __dayAtLoad answers it before the game runs. A page that was handed
        # no day says nothing about the game: it is closed, counted, and one more is opened, at most twice. A page
        # that was handed the day and does not drive by it fails as before.
        before = len(asked)
        empty_stores = 0
        while True:
            page = open_game(context)
            handed = page.evaluate("window.__dayAtLoad")
            if handed or empty_stores >= 2:
                break
            empty_stores += 1
            print(f"     B11: the browser handed the new page no stored day ({empty_stores}); one more page", flush=True)
            page.close()
            time.sleep(1.5)
        page.evaluate("(stamp) => { NEON.batam.busy.at = Date.parse(stamp); }", EVENING)
        start(page)
        page.evaluate(PAUSE)
        page.evaluate(SET, [EVENING, 1])
        beside = page.evaluate(BESIDE, [slow["x"], slow["z"], 240])
        later = page.evaluate("() => { const d = NEON.batam.day; return { from: d.from, near: d.near, share: d.share, time: d.time, n: d.row && d.row.n, "
                              "setting: JSON.parse(localStorage.getItem('neon-coast-batam-v1')).busy }; }")
        near = [d for d in beside["drivers"] if d["d"] < 600]
        too_fast = [d for d in near if d["want"] > max(3.5, CRUISE[d["cls"]] * d["pace"] * share) + 0.01]
        said = f"speed on {slow['road']} 0.50 of free (TomTom, the mean of 5 readings at 17:30 on working days)"
        asked_later = len(asked) - before
        errors += [p for p in page.problems if p.startswith("pageerror")]
        page.close()
        context.close()

        # a day that is not TomTom's: not taken, not stored
        context, page, asked_other, _ = player("a stand-in")
        page.evaluate(LIVE, [EVENING])
        page.wait_for_function("!NEON.batam.day.asking", timeout=20000)
        page.wait_for_timeout(500)
        other = page.evaluate(DAY_HELD)
        other_day_asks = sum(1 for url in asked_other if url.endswith("/day"))
        errors += [p for p in page.problems if p.startswith("pageerror")]
        page.close()
        context.close()

        facts["day_live"] = {"first": first, "live": live, "held": held, "setting": setting, "again": again, "reloaded": reloaded,
                             "asked": asked, "beside": beside, "later": later, "other": other, "handed": handed, "empty_stores": empty_stores}
        row = (held["work"] or {}).get("17:30") or {}
        kept = ((held["stored"] or {}).get("work") or {}).get("17:30") or {}
        gate(11, "with Live on the measured day comes by itself and stays on the device",
             first["from"] == "build" and first["stored"] is None
             and live["mode"] == "live" and live["n"] == 12 and live["source"] == "TomTom"
             and held["from"] == "server" and list(held["work"]) == ["17:30"] and held["rest"] == {} and row.get("n") == 5
             and abs(row.get("share", {}).get(slow["id"], -1) - share) < 1e-9 and kept == row
             and setting == 2 and again["mode"] == "live" and again["n"] == 12 and reloaded["from"] == "stored" and reloaded["work"] == held["work"]
             and day_asks == 1 and speed_asks >= 2
             and handed is True and later["setting"] == 1 and later["from"] == "stored" and beside["mode"] == "clock" and later["near"] == slow["id"]
             and abs(later["share"] - share) < 1e-9 and later["time"] == "17:30" and later["n"] == 5 and len(near) >= 3 and not too_fast
             and said in beside["line"] and asked_later == 0
             and other["from"] == "build" and other["stored"] is None and other_day_asks == 1 and not errors,
             f"a new player: the day from the {first['from']}, nothing stored; Live chosen and answered (made-up numbers in TomTom's shape): mode {live['mode']}, "
             f"{live['n']} speeds; the day then held from the {held['from']}: half hours {list(held['work'])} of working days and {list(held['rest'])} of rest days "
             f"(the one read twice left out), {row.get('n')} readings, {slow['road']} at {row.get('share', {}).get(slow['id'])}; stored on the device: {kept == row and bool(row)}; "
             f"loaded again with Live stored (setting {setting}): mode {again['mode']}, the day from the {reloaded['from']} one; in all the speeds asked for "
             f"{speed_asks} times, the day {day_asks}; the same device later on \"Batam time now\" (setting {later['setting']}; before the game ran the "
             f"browser's store held a day: {handed}, after {empty_stores} pages that were handed none): the day from the {later['from']} one, "
             f"{len(near)} drivers within 600 m of whom {len(too_fast)} want more than their road's speed times {share:.2f}, the menu says "
             f"\"{beside['line'].split('     ')[-1]}\", {asked_later} questions asked; a day that is not TomTom's: held from the {other['from']}, "
             f"stored {other['stored'] is not None}; {len(errors)} errors of the page" + "".join(f" [{e}]" for e in errors[:3]))
    finally:
        browser.close()


def main():
    with sync_playwright() as pw:
        browser = pw.chromium.launch(channel="chrome", headless=not WINDOW, args=BASE_ARGS + EXTRA_ARGS)

        # B1: a fresh player
        context = browser.new_context(**DESK)
        city = open_game(context, batam=False)
        city_rows = city.evaluate("() => [...document.querySelectorAll('.settings .row')].map(r => r.firstChild.textContent)")
        city_crowd = city.evaluate("() => NEON.CROWD")
        city.close()
        page = open_game(context)
        start(page)
        page.evaluate(PAUSE)
        fresh = page.evaluate(STATE)
        table = page.evaluate("() => NEON.batam.busy.hours")
        facts["fresh"] = fresh
        facts["table"] = table
        labels = [r[0] for r in fresh["rows"]]
        traffic_row = next((r for r in fresh["rows"] if r[0] == "Traffic"), None)
        gate(1, "steady is where it starts, as it was",
             fresh["mode"] == "steady" and fresh["level"] == 1 and fresh["traffic"] == [26, 15] and fresh["walkers"] == [22, 12]
             and fresh["parked"] == [9, 6] and 9.5 <= fresh["tod"] < 9.75 and "Traffic" not in fresh["line"]
             and traffic_row == ["Traffic", "Steady*", "Batam time now", "Live"] and "Traffic" not in city_rows
             and city_crowd["traffic"] == [20, 11] and not page.problems,
             f"mode {fresh['mode']}, kept near the player {fresh['traffic']} vehicles and {fresh['walkers']} people, the game's hour "
             f"{fresh['tod']:.2f} a few seconds after the start; the Batam pause menu has {labels} with {traffic_row}, the city has {sorted(set(city_rows))} "
             f"and keeps {city_crowd['traffic']}; {len(page.problems)} errors" + "".join(f" [{p}]" for p in page.problems[:3]))

        # B2: fixed instants
        told = []
        worst = {"hour": 0.0, "level": 0.0}
        days_right = True
        for stamp in INSTANTS:
            want = expected(stamp, table)
            page.evaluate(SET, [stamp, 1])
            got = page.evaluate(STATE)
            worst["hour"] = max(worst["hour"], abs(got["hour"] - want["hour"]), abs(got["tod"] - want["hour"]))
            worst["level"] = max(worst["level"], abs(got["level"] - want["level"]))
            caps_right = got["traffic"] == [max(2, int(n * want["level"] + 0.5)) for n in (26, 15)]
            days_right = days_right and got["day"] == want["day"] and got["mode"] == "clock" and caps_right
            told.append(f"{stamp} is {want['text']} ({want['kind']} day): level {got['level']:.3f} (own {want['level']:.3f}), {got['traffic'][0]} vehicles")
            facts.setdefault("instants", []).append({"utc": stamp, "want": want, "got": {k: got[k] for k in ("hour", "day", "level", "tod", "traffic", "walkers")}})
        gate(2, "the hour, the day and the level at fixed instants", days_right and worst["hour"] < 0.001 and worst["level"] < 0.001,
             "; ".join(told) + f"; furthest from this file's arithmetic: {worst['hour'] * 3600:.1f} s of the hour, {worst['level']:.4f} of the level")

        # B3: on the road, each from a start of its own (the streets are filled by the level at the start)
        seen = {}
        for label, stamp, setting in (("steady", EVENING, 0), ("evening", EVENING, 1), ("night", NIGHT, 1)):
            fresh_page = open_game(context)
            fresh_page.evaluate("([stamp, setting]) => { NEON.batam.busy.at = Date.parse(stamp); NEON.save.busy = setting; }", [stamp, setting])
            start(fresh_page)
            seen[label] = fresh_page.evaluate(COUNT, [600, 1800])
            fresh_page.close()
        facts["road"] = seen
        mean = {k: statistics.mean(v["seen"]) for k, v in seen.items()}
        over = {k: max(v["seen"]) - v["cap"] for k, v in seen.items()}
        gate(3, "it shows on the road",
             mean["evening"] >= MORE * mean["steady"] and mean["night"] <= FEW * mean["steady"] and max(over.values()) <= 2
             and all(v["stars"] == 0 for v in seen.values()) and [v["mode"] for v in seen.values()] == ["steady", "clock", "clock"],
             "; ".join(f"{k}: {mean[k]:.1f} vehicles with a driver within 270 m (from {min(seen[k]['seen'])} to {max(seen[k]['seen'])}, the table allows "
                       f"{seen[k]['cap']}), {statistics.mean(seen[k]['people']):.0f} people of {seen[k]['capPeople']}" for k in ("steady", "evening", "night"))
             + f"; the limits: {MORE:.2f} times steady and more in the evening, {FEW:.2f} times and fewer at night")

        # B4: the real clock
        page.evaluate(SET, [None, 1])
        got = page.evaluate(STATE)
        now = datetime.datetime.now(datetime.timezone.utc).astimezone(BATAM)
        own = now.hour + now.minute / 60 + now.second / 3600
        apart = min(abs(got["tod"] - own), 24 - abs(got["tod"] - own))
        facts["now"] = {"game": got["tod"], "python": own, "day": got["day"], "level": got["level"]}
        gate(4, "the hour of the game is the hour in Batam now", apart * 60 <= 1 and got["day"] == DAYS[now.weekday()] and got["mode"] == "clock",
             f"the game says {got['day']} {int(got['tod']):02d}:{int(got['tod'] % 1 * 60):02d}, this computer's clock at UTC+7 says {now.strftime('%a %H:%M')}: "
             f"{apart * 3600:.1f} s apart; level {got['level']:.2f}, {got['traffic'][0]} vehicles kept near the player")

        # B7: public holidays
        days = []
        holidays_right = True
        for stamp, rest in HOLIDAYS:
            there = datetime.datetime.fromisoformat(stamp.replace("Z", "+00:00")).astimezone(BATAM)
            hour = there.hour + there.minute / 60
            kind = "rest" if rest else "work"
            first = int(hour)
            own = table[kind][first] + (table[kind][(first + 1) % 24] - table[kind][first]) * (hour - first)
            page.evaluate(SET, [stamp, 1])
            page.evaluate(PAUSE)
            got = page.evaluate(STATE)
            says = "(a public holiday)" in got["line"]
            holidays_right = holidays_right and abs(got["level"] - own) < 0.001 and says == rest and there.weekday() < 5
            days.append(f"{there.strftime('%a %d %b %Y %H:%M')}: level {got['level']:.3f} (the {kind} table gives {own:.3f}), the menu "
                        f"{'says' if says else 'does not say'} it is a holiday")
            facts.setdefault("holidays", []).append({"utc": stamp, "rest": rest, "level": got["level"], "own": own, "line": got["line"]})
        listed = page.evaluate("() => NEON.batam.busy.holidays")
        real = True
        for year, text in listed.items():
            for day in text.split(" "):
                try:
                    datetime.date(int(year), int(day[:2]), int(day[2:]))
                except ValueError:
                    real = False
        counts = {year: len(set(text.split(" "))) for year, text in listed.items()}
        gate(7, "public holidays take the table of a rest day", holidays_right and real and counts == {"2026": 17, "2027": 18},
             "; ".join(days) + f"; the list has {counts}, every one a date that exists: {real}")

        # B6 (before the frame rate, in the browser that is open): the button, a reload, and back
        page.evaluate(SET, [EVENING, 0])
        page.evaluate(PAUSE)
        page.locator("#pause .settings button", has_text="Batam time now").click()
        chosen = page.evaluate(STATE)
        page.reload()
        page.wait_for_function("window.NEON && NEON.state === 'title' && NEON.batam && NEON.batam.phys", timeout=WAIT)
        page.evaluate("(stamp) => { NEON.batam.busy.at = Date.parse(stamp); }", EVENING)
        start(page)
        page.evaluate(PAUSE)
        again = page.evaluate(STATE)
        page.locator("#pause .settings button", has_text="Steady").click()
        back = page.evaluate(STATE)
        facts["setting"] = {"chosen": chosen, "after_reload": again, "back": back}
        want = expected(EVENING, table)
        said = f"{want['text']}, {want['level']:.2f}"
        gate(6, "the setting",
             chosen["setting"] == 1 and chosen["stored"] == 1 and chosen["mode"] == "clock" and said in chosen["line"] and "assumed" in chosen["line"]
             and again["setting"] == 1 and again["mode"] == "clock" and said in again["line"]
             and back["setting"] == 0 and back["stored"] == 0 and back["mode"] == "steady" and back["traffic"] == [26, 15]
             and back["walkers"] == [22, 12] and "Traffic" not in back["line"] and not page.problems,
             f"pressed in the pause menu: stored {chosen['stored']}, the menu says \"{chosen['line'].split('     ')[-1]}\"; after a reload still "
             f"{again['mode']} with {again['traffic']}; \"Steady\" pressed: {back['mode']}, {back['traffic']} and {back['walkers']}, no line; "
             f"{len(page.problems)} errors" + "".join(f" [{p}]" for p in page.problems[:3]))
        page.close()
        context.close()
        browser.close()

        # B5: frame rate on the emulated phone, busiest hour of the table against steady
        peak_hour = max(range(24), key=lambda h: table["work"][h])
        peak = f"2026-12-10T{peak_hour - 7:02d}:00:00Z"            # a Thursday; the table's busiest hour, in UTC
        browser = pw.chromium.launch(channel="chrome", headless=not WINDOW, args=BASE_ARGS + UNCAPPED + EXTRA_ARGS)
        # Since run 27 the three states of a round are measured AT THE SAME TIME, each on its own page of the same
        # browser, instead of one after the other. Measured in turn on GitHub's computer, rounds of one and the same
        # state ran from 71 to 187 frames a second, and "light" below, which keeps exactly steady's numbers and
        # lights no lamp, came out at 0.97, 0.82 and 0.93 of steady in three runs: the computer's own ups and downs
        # were larger than the limit this gate judges by. Pages that draw during the same three seconds share those
        # ups and downs, so they leave the share. The frame rates printed are therefore those of three pages
        # drawing at once (each lower than a page alone); the judged share and its limit are as they were.
        # "light" is the third state, printed and not judged: the clock of the busiest hour with the level held at
        # 1, so the light of that hour over steady's numbers. It should come out at 1.00 of steady, and how far
        # it is from that says how far the share of busy can be trusted.
        LABELS = ("busy", "steady", "light")
        BEGIN = """() => { window.__rate = null; (%s)().then(rate => { window.__rate = rate; }); }""" % MEASURE
        rates = {label: [] for label in LABELS}
        kept = {}
        retaken = 0
        not_playing = []
        for number in range(1, ROUNDS + 1):
            pages = {}
            turn = (number - 1) % 3                # the page opened first has run longest when all are measured:
            for label in LABELS[turn:] + LABELS[:turn]:      # each state takes each place in turn
                context = browser.new_context(**PHONE)
                page = open_game(context)
                page.evaluate("([stamp, setting, flat]) => { const b = NEON.batam.busy; b.at = Date.parse(stamp); if (flat) b.most.touch = 1; NEON.save.busy = setting; }",
                              [peak, 0 if label == "steady" else 1, label == "light"])
                start(page, tap=True)
                pages[label] = (context, page)
            time.sleep(10)                         # the streets fill up to the number of this hour, on all three

            def measure():
                for _, page in pages.values():
                    page.evaluate(BEGIN)
                got = {}
                for label, (_, page) in pages.items():
                    page.wait_for_function("window.__rate !== null", timeout=30000)
                    got[label] = page.evaluate("window.__rate")
                return got

            got = measure()
            if min(got.values()) < 1:              # a page drew nothing: all three once more, and counted
                retaken += 1
                time.sleep(2)
                got = measure()
            for label, (context, page) in pages.items():
                rates[label].append(got[label])
                kept[label] = page.evaluate("() => ({ mode: NEON.batam.busy.mode, level: NEON.batam.busy.level, cap: NEON.CROWD.traffic[NEON.gfx.crowd ? 0 : 1], "
                                            "moving: NEON.vehicles.filter(v => v.driver === 'ai').length, people: NEON.peds.length, "
                                            "lamps: NEON.batam.view.glow, hour: NEON.batam.resume.tod, state: NEON.state, hidden: document.hidden })")
                if kept[label]["state"] != "play" or kept[label]["hidden"]:
                    not_playing.append(f"round {number} {label}: {kept[label]['state']}" + (", hidden" if kept[label]["hidden"] else ""))
                page.close()
                context.close()
            print(f"     B5 round {number} of {ROUNDS}, at the same time: " + ", ".join(f"{label} {got[label]:.0f} fps" for label in LABELS), flush=True)
        browser.close()
        pairs = sorted(b / s for b, s in zip(rates["busy"], rates["steady"]) if s > 0)
        control = sorted(l / s for l, s in zip(rates["light"], rates["steady"]) if s > 0)
        facts["fps"] = {"rates": rates, "kept": kept, "peak": expected(peak, table), "retaken": retaken, "pairs": pairs, "control": control,
                        "not_playing": not_playing}
        mid = {k: statistics.median(v) for k, v in rates.items()}
        gate(5, "frame rate on the emulated phone at the busiest hour",
             mid["busy"] >= SHARE * mid["steady"] and kept["busy"]["mode"] == "clock" and kept["steady"]["mode"] == "steady"
             and kept["busy"]["cap"] > kept["steady"]["cap"] and retaken <= 2 and not not_playing,
             f"{expected(peak, table)['text']}, level {kept['busy']['level']:.2f}: {mid['busy']:.0f} fps (" + ", ".join(f"{v:.0f}" for v in rates["busy"])
             + f") with {kept['busy']['moving']} vehicles driving and {kept['busy']['people']} people; steady {mid['steady']:.0f} fps ("
             + ", ".join(f"{v:.0f}" for v in rates["steady"]) + f") with {kept['steady']['moving']} and {kept['steady']['people']}; "
             f"the limit is {SHARE:.2f} of steady; by pairs of rounds the share runs from {pairs[0]:.2f} to {pairs[-1]:.2f}, the middle one "
             f"{statistics.median(pairs):.2f}; {retaken} rounds measured again because a page drew nothing; "
             + (f"pages that were not playing while measured: {'; '.join(not_playing[:4])}. " if not_playing else "every page was playing while measured. ")
             + f"The three states of a round are measured at the same time, so the rates are those of three pages drawing at once. Not judged, the check "
             f"of the measurement itself: the light of that hour ({kept['light']['hour']:.1f} h, street lamps at {kept['light']['lamps']:.2f}, at steady's "
             f"hour {kept['steady']['lamps']:.2f}) over steady's numbers (level {kept['light']['level']:.2f}, {kept['light']['moving']} driving and "
             f"{kept['light']['people']} people) gives {mid['light']:.0f} fps (" + ", ".join(f"{v:.0f}" for v in rates["light"])
             + f"), {mid['light'] / max(mid['steady'], 1e-9):.2f} of steady where 1.00 is expected (by pairs from {control[0]:.2f} to {control[-1]:.2f}, "
             f"the middle one {statistics.median(control):.2f})")

        day_gate(pw, table)
        day_live_gate(pw, table)
        live_gates(pw, table)

    passed = sum(1 for r in rows.values() if r["state"] == "PASS")
    (ROOT / "test" / "batam-busy-result.json").write_text(json.dumps({"rows": {k: rows[k] for k in sorted(rows)}, "facts": facts}, indent=1), encoding="utf-8")
    print(f"BATAM BUSY {passed}/{len(rows)}", flush=True)
    return 0 if passed == len(rows) == 11 else 1


if __name__ == "__main__":
    sys.exit(main())
