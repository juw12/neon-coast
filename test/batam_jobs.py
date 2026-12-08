"""The paid runs of the Batam map, checked in real Chrome: python test/batam_jobs.py

Gates J1 to J7. The built game (NeonCoast.html#batam) runs at its own pace; the checks only seat the player in
a car and set that car down at a place (NEON.batam.carAt, NEON.batam.phys.put), the way test/batam_physics.py
does. Nothing here drives a run on the road: that a car can drive between the eight places is what
test/batam.py measures. What is checked here is the game around the drive: the offer, the clock, the pay, the
bonus, the failure, the ring of eight, what is kept after a reload, and that nothing is logged as an error.

J1  on foot at the start: a run is on offer, the cash shows, and no run starts without a vehicle
J2  seated at the start: the run starts, its clock and pay follow from the length of the planned way
J3  at the destination with time to spare: paid with the quick bonus, the cash is saved
J4  out of time: not paid, the same run is offered again; arriving late in the clock pays without the bonus
J5  all eight runs one after another: each starts where the last ended, each has a real way, the ring closes
J6  nothing logged as an error or warning, and a reload keeps the count and the cash
J7  a destination the player sets is left alone: during a run, after the run fails, and no run starts over it

Settings (environment): NEON_WINDOW, NEON_CHROME_ARGS as in test/batam.py.
"""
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
URL = GAME.as_uri() + "#batam"
SHOTS = ROOT / "test" / "shots" / "batam"
SAVE_KEY = "neon-coast-batam-v1"
WAIT = 150_000                 # ms; the game runs slowly without a graphics card

# the terms as the README states them; the game's own constants are read too and must agree
SPEED = 11.0                   # m/s the clock allows for
SLACK = 30.0                   # s on top
BASE = 50.0                    # $
PER_KM = 60.0                  # $ per km
QUICK = 0.3
BONUS = 0.25
RING = ["ferry", "square", "mosque", "welcome", "port", "airport", "barelang", "shipyard", "ferry"]

problems = []
rows = {}


def gate(number, name, ok, detail):
    rows[number] = {"name": name, "state": "PASS" if ok else "FAIL", "detail": detail}
    print(f"{'PASS' if ok else 'FAIL'} J{number} {name}: {detail}", flush=True)


def half_up(x):
    return math.floor(x + 0.5)


def terms(length):
    return length / SPEED + SLACK, half_up((BASE + PER_KM * length / 1000) / 10) * 10


def job_state(page):
    return page.evaluate("NEON.batam.jobs.state()")


def hud(page):
    return page.evaluate("""() => {
      const show = (id) => {
        const el = document.getElementById(id);
        const box = el.getBoundingClientRect();
        const style = getComputedStyle(el);
        return { text: el.textContent, seen: style.display !== 'none' && style.visibility !== 'hidden' && +style.opacity > 0.5 && box.width > 0,
                 cls: el.className, box: [Math.round(box.left), Math.round(box.top), Math.round(box.right), Math.round(box.bottom)] };
      };
      return { money: show('money'), timer: show('timer'), banner: show('banner'), seated: NEON.batam.phys.read().car };
    }""")


def wait_run(page, index):
    page.wait_for_function("(i) => { const s = NEON.batam.jobs.state(); return s.phase === 'run' && s.i === i; }", arg=index, timeout=WAIT)
    return job_state(page)


def arrive(page, want_done):
    """Set the car down at the destination of the run under way and wait for the pay."""
    page.evaluate("() => { const s = NEON.batam.jobs.state(); NEON.batam.phys.put(s.to[0], s.to[1], 0, 0, 0); }")
    page.wait_for_function("(n) => NEON.batam.jobs.state().done === n", arg=want_done, timeout=WAIT)
    return job_state(page)


def open_batam(context):
    page = context.new_page()
    page.on("console", lambda m: problems.append(f"console.{m.type}: {m.text}"[:300]) if m.type in ("error", "warning") else None)
    page.on("pageerror", lambda e: problems.append(f"pageerror: {e}"[:300]))
    page.goto(URL)
    page.wait_for_function("window.NEON && NEON.batam && NEON.batam.jobs && NEON.state === 'title'", timeout=60000)
    return page


def main():
    print(f"Batam, the paid runs, {GAME.stat().st_size / 1024:.0f} KB", flush=True)
    SHOTS.mkdir(parents=True, exist_ok=True)
    facts = {"runs": []}
    with sync_playwright() as pw:
        browser = pw.chromium.launch(channel="chrome", headless=not WINDOW, args=BASE_ARGS + EXTRA_ARGS)
        context = browser.new_context(viewport={"width": 1280, "height": 720})
        page = open_batam(context)
        title_tag = page.evaluate("document.querySelector('#title .tag').textContent")
        cfg = page.evaluate("NEON.batam.jobs.cfg")
        ring = page.evaluate("NEON.batam.jobs.list.map((j) => [j[0], j[1]])")
        page.click("#btn-new")
        page.wait_for_function("NEON.state === 'play'", timeout=30000)

        # ---- J1: on foot at the start
        page.wait_for_function("NEON.batam.jobs.state().from !== null", timeout=WAIT)
        first = job_state(page)
        page.wait_for_timeout(5000)
        s = job_state(page)
        h = hud(page)
        start_gap = page.evaluate("() => { const s = NEON.batam.jobs.state(), r = NEON.batam.phys.read(); return Math.hypot(s.from[0] - r.x, s.from[1] - r.z); }")
        ok = (first["phase"] == "idle" and first["i"] == 0 and s["phase"] == "idle" and s["done"] == 0 and s["money"] == 200
              and not h["seated"] and start_gap < cfg["reach"] and h["money"]["seen"] and h["money"]["text"] == "$200"
              and "paid runs" in title_tag)
        gate(1, "on foot at the start", ok,
             f"run {s['i'] + 1} on offer {start_gap:.1f} m away (it is taken within {cfg['reach']} m), phase {s['phase']} after 5 s on foot, "
             f"cash shown: {h['money']['seen']} \"{h['money']['text']}\", title names the runs: {'paid runs' in title_tag}")

        # ---- J2: seated at the start
        page.evaluate("() => { const s = NEON.batam.jobs.state(); NEON.batam.phys.clear(); NEON.batam.carAt(s.from[0], s.from[1], 'sedan'); }")
        s = wait_run(page, 0)
        page.wait_for_timeout(1500)
        h = hud(page)
        crow = math.hypot(s["to"][0] - s["from"][0], s["to"][1] - s["from"][1])
        limit, pay = terms(s["len"])
        same_cfg = cfg == {"speed": SPEED, "slack": SLACK, "base": BASE, "perKm": PER_KM, "quick": QUICK, "bonus": BONUS, "reach": cfg["reach"]}
        clock_text = h["timer"]["text"]
        clock_ok = False
        if ":" in clock_text:
            minutes, seconds = clock_text.split(":")
            shown = int(minutes) * 60 + int(seconds)
            clock_ok = 0 <= limit - shown < 60
        ok = (same_cfg and abs(s["limit"] - limit) < 1e-6 and s["pay"] == pay and s["blip"] == s["to"] and s["len"] >= crow * 0.999
              and abs(s["len"] / crow - 1.4) > 1e-6 and h["timer"]["seen"] and "show" in h["timer"]["cls"] and clock_ok)
        gate(2, "seated at the start, the run starts", ok,
             f"way {s['len']:.0f} m (straight line {crow:.0f} m), clock {s['limit']:.1f} s (expected {limit:.1f}), pay ${s['pay']} (expected ${pay}), "
             f"destination on the map: {s['blip'] == s['to']}, clock shown: {h['timer']['seen']} \"{clock_text}\", constants as stated: {same_cfg}")
        page.screenshot(path=str(SHOTS / "jobs-run.png"))
        facts["hud"] = {"money": h["money"]["box"], "timer": h["timer"]["box"], "banner": h["banner"]["box"]}

        # ---- J3: there in time
        run = s
        before = s["money"]
        s = arrive(page, 1)
        want = half_up(run["pay"] * (1 + BONUS))
        stored = json.loads(page.evaluate(f"localStorage.getItem('{SAVE_KEY}')") or "{}")
        last = s["last"] or {}
        ok = (last.get("ok") is True and last.get("quick") is True and last.get("paid") == want and s["money"] == before + want
              and stored.get("bJobs") == 1 and stored.get("money") == s["money"] and s["phase"] == "idle")
        gate(3, "there in time: paid with the quick bonus", ok,
             f"paid ${last.get('paid')} (${run['pay']} + 25% = ${want}), cash ${before} -> ${s['money']}, saved: runs {stored.get('bJobs')}, cash ${stored.get('money')}")
        facts["runs"].append({"i": 0, "len": run["len"], "limit": run["limit"], "pay": run["pay"], "paid": last.get("paid")})
        page.screenshot(path=str(SHOTS / "jobs-paid.png"))

        # ---- J4: out of time, then late but there
        run = wait_run(page, 1)                    # the second run starts where the first ended
        before = run["money"]
        page.evaluate("() => { NEON.batam.jobs.job.left = 0.3; }")
        page.wait_for_function("() => { const s = NEON.batam.jobs.state(); return s.phase === 'idle' && s.last && s.last.ok === false; }", timeout=WAIT)
        failed = job_state(page)
        again = wait_run(page, 1)                  # offered again, and taken again since the car still stands at its start
        page.evaluate("() => { const j = NEON.batam.jobs.job; j.left = j.limit * 0.2; }")
        s = arrive(page, 2)
        last = s["last"] or {}
        ok = (failed["money"] == before and failed["done"] == 1 and failed["last"]["paid"] == 0 and again["pay"] == run["pay"]
              and last.get("ok") is True and last.get("quick") is False and last.get("paid") == run["pay"] and s["money"] == before + run["pay"])
        gate(4, "out of time: not paid and offered again; late in the clock: no bonus", ok,
             f"out of time: cash ${before} -> ${failed['money']}, runs done {failed['done']}, \"{failed['last'].get('why')}\"; the same run again: {again['i'] == 1}; "
             f"with 20% of the clock left: paid ${last.get('paid')} of ${run['pay']}, bonus: {last.get('quick')}")
        facts["runs"].append({"i": 1, "len": run["len"], "limit": run["limit"], "pay": run["pay"], "paid": last.get("paid")})
        end_of_last = run["to"]

        # ---- J7: the player's own destination (the map's search and its click set NEON.mission.blip the same way)
        run = wait_run(page, 2)
        own = page.evaluate("() => { const B = NEON.batam, a = B.map.landmarks.airport; B.setRoute(a.x, a.z); return NEON.mission.blip.slice(); }")
        page.wait_for_timeout(8000)
        during = page.evaluate("() => ({ blip: NEON.mission.blip, phase: NEON.batam.jobs.state().phase })")
        page.evaluate("() => { NEON.batam.jobs.job.left = 0.3; }")
        page.wait_for_function("() => { const s = NEON.batam.jobs.state(); return s.phase === 'idle' && s.last && s.last.i === 2 && s.last.ok === false; }", timeout=WAIT)
        page.wait_for_timeout(12000)                # the 6 s before the next offer, and then some
        after_fail = page.evaluate("() => ({ blip: NEON.mission.blip, phase: NEON.batam.jobs.state().phase, from: NEON.batam.jobs.state().from })")
        page.evaluate("() => { NEON.mission.blip = null; }")
        freed = wait_run(page, 2)
        ok = (during['blip'] == own and during['phase'] == 'run' and after_fail['blip'] == own and after_fail['phase'] == 'idle'
              and freed['blip'] == freed['to'] and freed['pay'] == run['pay'])
        gate(7, "the player's own destination is left alone", ok,
             f"set during a run: still there 8 s later: {during['blip'] == own} (run goes on: {during['phase'] == 'run'}); after the run failed: "
             f"still there: {after_fail['blip'] == own}, no new run over it: {after_fail['phase'] == 'idle'}; once it is cleared the run starts: {freed['blip'] == freed['to']}")

        # ---- J5: the rest of the ring
        chained = True
        real_ways = True
        for index in range(2, 8):
            run = wait_run(page, index)
            crow = math.hypot(run["to"][0] - run["from"][0], run["to"][1] - run["from"][1])
            chained = chained and run["from"] == end_of_last
            real_ways = real_ways and run["len"] >= crow * 0.999 and abs(run["len"] / crow - 1.4) > 1e-6 and abs(run["limit"] - terms(run["len"])[0]) < 1e-6 and run["pay"] == terms(run["len"])[1]
            s = arrive(page, index + 1)
            facts["runs"].append({"i": index, "len": run["len"], "limit": run["limit"], "pay": run["pay"], "paid": s["last"]["paid"]})
            end_of_last = run["to"]
        closing = wait_run(page, 0)
        total_paid = sum(r["paid"] for r in facts["runs"])
        total_km = sum(r["len"] for r in facts["runs"]) / 1000
        ok = (s["done"] == 8 and chained and real_ways and closing["from"] == end_of_last and s["earned"] == total_paid and s["money"] == 200 + total_paid
              and ring == [[RING[k], RING[k + 1]] for k in range(8)])
        gate(5, "the ring of eight", ok,
             f"runs done {s['done']}, each starts where the last ended: {chained}, every way planned on the roads: {real_ways}, "
             f"run 1 on offer again: {closing['i'] == 0}, {total_km:.1f} km in all, ${total_paid} earned, cash ${s['money']}")
        facts["ring_km"] = total_km
        facts["ring_paid"] = total_paid
        try:
            page.keyboard.press("m")
            page.wait_for_timeout(2500)
            page.screenshot(path=str(SHOTS / "jobs-map.png"))
            facts["banner_over_map"] = page.evaluate("document.getElementById('banner').className")
            page.keyboard.press("m")
        except Exception as err:                    # the picture is for a person to look at, not a gate
            print("map picture not taken:", err, flush=True)

        # ---- J6: nothing logged, and a reload keeps it
        money = s["money"]
        page.reload()
        page.wait_for_function("window.NEON && NEON.batam && NEON.batam.jobs && NEON.state === 'title'", timeout=60000)
        progress = page.evaluate("document.getElementById('progress').textContent")
        page.click("#btn-new")
        page.wait_for_function("NEON.state === 'play'", timeout=30000)
        page.wait_for_function("NEON.batam.jobs.state().from !== null", timeout=WAIT)
        after = job_state(page)
        page.wait_for_timeout(1500)
        h = hud(page)
        unique = sorted(set(problems))
        money_text = "$" + format(money, ",")
        ok = (not unique and "jobs done 8" in progress and money_text in progress and after["done"] == 8 and after["money"] == money
              and after["phase"] == "idle" and after["i"] == 0 and h["money"]["text"] == money_text)
        gate(6, "nothing logged, and a reload keeps the count and the cash", ok,
             f"errors or warnings: {len(unique)}, after a reload the menu says \"{' '.join(progress.split())}\", in play: runs done {after['done']}, "
             f"cash shown \"{h['money']['text']}\", run {after['i'] + 1} on offer")
        if unique:
            print("console errors or warnings:", unique[:6], flush=True)

    passed = sum(1 for r in rows.values() if r["state"] == "PASS")
    (ROOT / "test" / "batam-jobs-result.json").write_text(json.dumps({"gates": rows, "facts": facts, "console": sorted(set(problems))[:8]}, indent=2), encoding="utf-8")
    print(f"JOBS {passed}/7", flush=True)
    sys.stdout.flush()
    os._exit(0 if passed == 7 else 1)


if __name__ == "__main__":
    try:
        main()
    except Exception as err:
        print(f"FAIL the checks stopped: {type(err).__name__}: {err}"[:900], flush=True)
        print(f"JOBS {sum(1 for r in rows.values() if r['state'] == 'PASS')}/7", flush=True)
        os._exit(1)
