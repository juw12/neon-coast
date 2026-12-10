"""How busy Batam's roads are, by the clock in Batam, checked in real Chrome: python test/batam_busy.py

The Batam map has a setting, Traffic: "Steady" (where it starts, and how the game always was) or "Batam time
now". With the second the hour of the game is the hour in Batam at this moment (UTC+7) and the number of
vehicles and people kept near the player follows the hour and the kind of day, by a table in the game
(part 3k of src/03g-batam-play.js). That table is an assumption about the shape of a day. It is NOT measured
traffic, and this suite does not check it against any: it checks that the game does what the table says.
Gates B1 to B6:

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
B5  frame rate on the emulated phone at the busiest hour of the table against steady, in turn, frame cap off:
    median of BATAM_BUSY_ROUNDS (default 3) rounds, no lower than BATAM_BUSY_FPS_SHARE (default 0.9) of steady
B6  the setting is a button in the pause menu, is kept over a reload, says in the pause menu what day and hour
    it took and that the day is assumed, and "Steady" puts the numbers back

The limits of B3 were set after the first measurement here (34 at 17:30, 26 steady, 2 to 4 at 03:00).
Settings (environment): NEON_WINDOW, NEON_CHROME_ARGS, NEON_PATIENCE as in the other Batam suites.
The figures go to test/batam-busy-result.json.
"""
import datetime
import json
import os
import statistics
import sys
from pathlib import Path

from playwright.sync_api import sync_playwright

WINDOW = os.environ.get("NEON_WINDOW") == "1"
EXTRA_ARGS = os.environ.get("NEON_CHROME_ARGS", "").split()
PATIENCE = float(os.environ.get("NEON_PATIENCE", "1"))
MORE = float(os.environ.get("BATAM_BUSY_MORE", "1.15"))
FEW = float(os.environ.get("BATAM_BUSY_FEW", "0.3"))
ROUNDS = int(os.environ.get("BATAM_BUSY_ROUNDS", "3"))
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

MEASURE = """() => new Promise(done => {
    let frames = 0; const t0 = performance.now();
    const tick = () => { frames++; performance.now() - t0 < 3000 ? requestAnimationFrame(tick) : done(frames / 3); };
    requestAnimationFrame(tick);
})"""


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
             and traffic_row == ["Traffic", "Steady*", "Batam time now"] and "Traffic" not in city_rows
             and city_crowd["traffic"] == [20, 11] and not page.problems,
             f"mode {fresh['mode']}, kept near the player {fresh['traffic']} vehicles and {fresh['walkers']} people, the game's hour "
             f"{fresh['tod']:.2f} a few seconds after the start; the Batam pause menu has {labels} with {traffic_row}, the city has {sorted(set(city_rows))} "
             f"and keeps {city_crowd['traffic']}; {len(page.problems)} errors")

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
             f"{len(page.problems)} errors")
        page.close()
        context.close()
        browser.close()

        # B5: frame rate on the emulated phone, busiest hour of the table against steady
        peak_hour = max(range(24), key=lambda h: table["work"][h])
        peak = f"2026-12-10T{peak_hour - 7:02d}:00:00Z"            # a Thursday; the table's busiest hour, in UTC
        browser = pw.chromium.launch(channel="chrome", headless=not WINDOW, args=BASE_ARGS + UNCAPPED + EXTRA_ARGS)
        rates = {"busy": [], "steady": []}
        kept = {}
        for _ in range(ROUNDS):
            for label in ("busy", "steady"):
                context = browser.new_context(**PHONE)
                page = open_game(context)
                page.evaluate("([stamp, setting]) => { NEON.batam.busy.at = Date.parse(stamp); NEON.save.busy = setting; }", [peak, 1 if label == "busy" else 0])
                start(page, tap=True)
                page.wait_for_timeout(6000)        # the streets fill up to the number of this hour
                rates[label].append(page.evaluate(MEASURE))
                kept[label] = page.evaluate("() => ({ mode: NEON.batam.busy.mode, level: NEON.batam.busy.level, cap: NEON.CROWD.traffic[NEON.gfx.crowd ? 0 : 1], "
                                            "moving: NEON.vehicles.filter(v => v.driver === 'ai').length, people: NEON.peds.length })")
                page.close()
                context.close()
        browser.close()
        facts["fps"] = {"rates": rates, "kept": kept, "peak": expected(peak, table)}
        mid = {k: statistics.median(v) for k, v in rates.items()}
        gate(5, "frame rate on the emulated phone at the busiest hour",
             mid["busy"] >= SHARE * mid["steady"] and kept["busy"]["mode"] == "clock" and kept["steady"]["mode"] == "steady"
             and kept["busy"]["cap"] > kept["steady"]["cap"],
             f"{expected(peak, table)['text']}, level {kept['busy']['level']:.2f}: {mid['busy']:.0f} fps (" + ", ".join(f"{v:.0f}" for v in rates["busy"])
             + f") with {kept['busy']['moving']} vehicles driving and {kept['busy']['people']} people; steady {mid['steady']:.0f} fps ("
             + ", ".join(f"{v:.0f}" for v in rates["steady"]) + f") with {kept['steady']['moving']} and {kept['steady']['people']}; "
             f"the limit is {SHARE:.2f} of steady")

    passed = sum(1 for r in rows.values() if r["state"] == "PASS")
    (ROOT / "test" / "batam-busy-result.json").write_text(json.dumps({"rows": {k: rows[k] for k in sorted(rows)}, "facts": facts}, indent=1), encoding="utf-8")
    print(f"BATAM BUSY {passed}/{len(rows)}", flush=True)
    return 0 if passed == len(rows) == 6 else 1


if __name__ == "__main__":
    sys.exit(main())
