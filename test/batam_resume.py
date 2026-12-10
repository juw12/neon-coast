"""Carrying on where you stopped on the Batam map, and the account, in real Chrome: python test/batam_resume.py

Added on 2026-12-08 (run 15), after the owner of the game asked for "an app" that "can resume" and has a
"sign in". Until then the Batam map kept cash and counts, and every start was on foot at the ferry terminal at
half past nine. This suite holds the game to what was built: the title screen offers to go on from the road
where the player stopped, and an account (a name and a password, if he wants one) takes that to another
device. It changes none of the older suites.

 R1  a browser that never saw the game: no Continue, "Drive Batam", a "Sign in" button, and not one request
     leaves the file
 R2  while playing, the spot is noted at least every 6 s of game time (the game: 5) and on pause: where, in what, its paint, the time
     of day, the destination the player chose. The spot is chosen by a rule, not by a landmark: the named main
     road (trunk, primary or secondary, no bridge) nearest the ferry terminal among those at least 3 km from it.
 R3  reload, "Continue . <road>" with the name of the road at that spot as the map has it: on the same motorbike
     within 3 m, same heading, same time of day, Ocarina still the destination with a route, traffic around.
     The control: a plain start is at the ferry terminal.
 R4  stopped on foot: the button names the road there, back on foot at the spot, a red motorbike at the kerb
 R5  "Start at the ferry terminal" still starts there and takes no cash away; nothing was asked of the network
     in all of R1 to R5
 R6  seven saves that are wrong (a word, figures that are no numbers, a million kilometres away, in the sea, a
     vehicle the game does not have, a car 100 m off the road, an hour of 99): the game always starts, the
     player always stands near a road, Continue is only offered where a road is within reach
 R7  an account is created by typing in the page: the keys go nowhere else, a recovery code is shown, the
     password is in no request and not in the browser's storage, the save reaches the server, and a pause
     sends the next one. Requests go to the sync server and nowhere else.
 R8  a phone (390 x 844, touch) signs in: Continue at the PC's spot, in the PC's vehicle, with the PC's cash
 R9  played on the phone, then the PC that sat on its pause screen all the while is opened again: it goes on
     at the phone's spot with the phone's cash, and what the phone saved is still what the server holds
 R10 when things go wrong: with a server that never answers the start buttons are back within 12 s and the
     game says "No network"; a wrong password is refused in words; signing out keeps the save. And the
     account dialog fits the phone (inputs and buttons 44 points high, text 16 points, nothing wider than the
     screen), the title screen fits 1280 x 720 without scrolling.

 R11 the folder of the preview address (tools/preview_site.py), served from a web address to a phone: the
     start page opens the Batam map, the game in it is the build byte for byte, the manifest names the app
     and its icons load, and after one visit the address the app starts on opens with the network off,
     offers Continue and puts the player back within 3 m. Nothing is asked of any other address.

 R12 two devices at once (run 16): a PC and a phone on one account both drive and earn without knowing of each
     other. The save of the second is refused once, the two are put together on that device, and both devices
     and the server end with the cash of both; the device that is being driven keeps its own spot.
 R13 the server cannot read a save: what it holds is no JSON and shows neither the cash nor a road, no request
     of either device carried the password, the recovery code or a save in the clear. And the recovery code,
     typed on a third device with a new password, still opens that save; a new code is shown.
 R14 a new password is set in the game: the wrong current one is refused in words, the right one changes it,
     the dialog with that row open still fits the phone, the old password is dead and the new one opens the save.

R7 to R10 and R12 to R14 use the sync server of server/local.mjs (the worker that runs on Cloudflare, on an empty store in
memory), started here; the game is pointed at it through localStorage "neon-coast-sync-url". The server at
Cloudflare is never touched. That needs node 24 or newer: without it R7 to R10 say NOT RUN and the suite fails.

Settings (environment): NEON_WINDOW, NEON_CHROME_ARGS as in test/batam.py; NEON_PATIENCE (a number, 1 if not
set) multiplies how long the suite waits for the browser on a slow computer, and no limit of a check;
NEON_PRIVATE=1 makes every device a private window of one browser instead of a browser with a profile of
its own on the disk (see new_page).
"""
import functools
import http.server
import json
import math
import os
import re
import shutil
import socket
import subprocess
import sys
import tempfile
import threading
import time
import urllib.parse
import urllib.request
from pathlib import Path

from playwright.sync_api import sync_playwright

WINDOW = os.environ.get("NEON_WINDOW") == "1"
EXTRA_ARGS = os.environ.get("NEON_CHROME_ARGS", "").split()
# How long the suite waits for the browser (a page to load, a button to hold still, a state to be reached), as a
# multiple of its usual patience: for a computer without a graphics card, where a load of the game takes longer
# than 30 s. It changes no limit of any check: the metres, the seconds of R7 and R10 and the counts stay as they are.
PATIENCE = max(1.0, float(os.environ.get("NEON_PATIENCE") or 1))
BASE_ARGS = ["--autoplay-policy=no-user-gesture-required", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist"]
ROOT = Path(__file__).resolve().parent.parent
GAME = ROOT / "NeonCoast.html"
URL = GAME.as_uri() + "#batam"
SHOTS = ROOT / "test" / "shots"
PORT = 8794
API = f"http://127.0.0.1:{PORT}"

BACK_WITHIN = 3.0             # metres between where the player stopped and where he is put back
HEADING_WITHIN = 0.2          # radians
HOUR_WITHIN = 0.1             # hours of the game's day
NOTE_WITHIN = 6.0             # seconds of game time: no two notes further apart than this (the game: 5)
FAR = 1000.0                  # metres from the ferry terminal that count as "somewhere else"
ROAD_REACH = 320.0            # metres: wherever the game puts the player, a road is this near
KERB = 20.0                   # metres from a walker to the motorbike that waits for him
AWAY_SECONDS = 12.0           # a server that never answers: the start buttons are back by then (the game: 9)
FINGER = 44.0                 # points
TEXT = 16.0                   # points: smaller text makes a phone zoom into the box
WANTED = "Ocarina"
CHECKS = 14

NAME = "wasd.fm-" + format(int(time.time() * 1000), "x")          # the letters are keys of the game
PASSWORD = "mp wasd " + format(int(time.time() * 7919) % 10**8, "08d")
SYNC_INIT = f"try {{ localStorage.setItem('neon-coast-sync-url', '{API}'); }} catch (err) {{}}"

results = {}
numbers = {}
problems = []
noise = []
touch_pages = set()
open_pages = []               # every page still open, for what is said when a section stops
traffic_of = {}               # page: its calls to the sync server, the answers and its reloads, in order
PRIVATE = os.environ.get("NEON_PRIVATE") == "1"     # every device a private window of one browser, as until run 17
PLAYWRIGHT = [None]
profiles = []                 # the folders of the devices' browsers, removed at the end
BEGAN = time.time()
# Said after a stop, and nothing more: when the browser itself refuses to unlock a save (or to take the key),
# the page writes down what the browser said and whether the page was on its way out. The game is not told.
UNLOCK_WATCH = """(() => {
  try {
    const subtle = crypto.subtle;
    const note = (text) => {
      try {
        const list = JSON.parse(localStorage.getItem('test-unlock-failed') || '[]');
        list.push(new Date().toISOString().slice(11, 23) + ' ' + text + ' (page ' + document.visibilityState + (window.__leaving ? ', after pagehide' : '') + ')');
        localStorage.setItem('test-unlock-failed', JSON.stringify(list.slice(-6)));
      } catch (err) {}
    };
    addEventListener('pagehide', () => { window.__leaving = true; });
    for (const name of ['importKey', 'decrypt']) {
      const was = subtle[name].bind(subtle);
      subtle[name] = function (...args) {
        let answer;
        try { answer = was(...args); } catch (err) { note(name + ' threw ' + (err && err.name) + ': ' + (err && err.message)); throw err; }
        return answer.catch((err) => { note(name + ' refused, ' + (err && err.name) + ': ' + (err && err.message)); throw err; });
      };
    }
  } catch (err) {}
})();"""


def check(number, name, state, detail=""):
    """state: True, False or None (not run)."""
    word = "NOT RUN" if state is None else "PASS" if state else "FAIL"
    results[number] = {"name": name, "state": word, "detail": detail}
    print(f"{word:<8}R{number}. {name}   {detail}", flush=True)


def apart(a, b):
    return math.hypot(a[0] - b[0], a[1] - b[1])


def turn(a, b):
    return abs((a - b + math.pi) % (2 * math.pi) - math.pi)


def xz(thing):
    return (thing["x"], thing["z"])


def new_page(browser, width=1280, height=720, init=None, **context_options):
    """A device of its own: a browser with its own profile in a folder on the disk, storage and all, as a
    person's browser has. Returns the page and the list of its requests.

    Until run 17 every device was a private window of one browser (a Playwright "context"), which keeps what
    a page stores in memory only. In six of eleven attempts on GitHub's Macs (runs 48207425930, 48213621204
    and 48218784735) a page that was opened again came back signed out, always at one of the same two reloads
    (the phone's in R10, the PC's in R12). The one time the suite could say what the page held (run
    48218784735) it held a single key, the one this suite writes on every load: the account was gone and so
    was the game's own save of eight seconds before, which no line of the game removes; the page had asked
    the server nothing in between and the browser had refused no key. NEON_PRIVATE=1 runs the suite the old
    way. No check is changed by this."""
    if PRIVATE:
        context = browser.new_context(viewport={"width": width, "height": height}, **context_options)
    else:
        folder = tempfile.mkdtemp(prefix="neon-resume-")
        profiles.append(folder)
        context = PLAYWRIGHT[0].chromium.launch_persistent_context(
            folder, channel="chrome", headless=not WINDOW, args=BASE_ARGS + EXTRA_ARGS,
            viewport={"width": width, "height": height}, **context_options)
    context.set_default_timeout(30000 * PATIENCE)
    context.set_default_navigation_timeout(30000 * PATIENCE)
    if init:
        context.add_init_script(init)
    context.add_init_script(UNLOCK_WATCH)
    page = context.new_page()
    for blank in context.pages:               # a profile opens with an empty page of its own
        if blank != page:
            blank.close()
    log = []

    def said(message):
        if message.type not in ("error", "warning"):
            return
        text = f"console.{message.type}: {message.text}"[:300]
        # a refused sign-in and a server that is away are what R9 and R10 ask for; Chrome prints each one
        (noise if "Failed to load resource" in text else problems).append(text)

    page.on("console", said)
    page.on("pageerror", lambda err: problems.append(f"pageerror: {err}"[:300]))
    page.on("request", lambda request: log.append((request.method, request.url, request.post_data or "")))
    # what went to the sync server and what came back, in order, with the page's reloads between them: said
    # when a section stops (a page that is put away can still send, and its answer comes while the next one opens)
    traffic = traffic_of.setdefault(page, [])

    def wrote(what, url):
        if url.startswith(API) or what == "opened":
            traffic.append(f"{time.time() - BEGAN:.2f} s {what}{' ' + url[len(API):] if url.startswith(API) else ''}")

    page.on("request", lambda request: wrote(f"asked {request.method}", request.url))
    page.on("response", lambda answer: wrote(f"answered {answer.status} to {answer.request.method}", answer.url))
    page.on("requestfailed", lambda request: wrote(f"no answer to {request.method}", request.url))
    page.on("framenavigated", lambda frame: wrote("opened", "") if frame == page.main_frame else None)
    if context_options.get("has_touch"):
        touch_pages.add(page)
    open_pages.append((page, f"{width}x{height}"))
    return page, log


# Said when a section stops, and nothing more: it changes no check. A stop that is only "Timeout 30000 ms"
# does not tell a page that stood still from an account that never answered.
STOPPED_AT = """() => {
  const a = window.NEON && NEON.account ? NEON.account.state : null;
  const shown = (id) => { const el = document.getElementById(id); return !!el && !el.classList.contains('hidden') && el.offsetParent !== null; };
  const status = document.getElementById('acc-status');
  return {
    state: window.NEON ? NEON.state : 'no game', hidden: document.hidden, online: navigator.onLine,
    account: a ? { signedIn: !!a.token, key: !!a.key, busy: a.busy, pulling: a.pulling, pushing: a.pushing, dirty: a.dirty,
      pulls: a.pulls, pushes: a.pushes, merged: a.merged, version: a.version, note: a.note } : null,
    status: status ? status.textContent : '', dialog: shown('account'), signOutButton: shown('acc-logout'),
  };
}"""


def tell_open(section):
    """What every page still open shows, after a stop."""
    told = []
    for page, size in open_pages:
        try:
            if page.is_closed():
                continue
            seen = page.wait_for_function(STOPPED_AT, timeout=4000, polling=200).json_value()
            try:
                page.wait_for_function("() => true", timeout=3000, polling="raf")
                seen["draws"] = True
            except Exception:
                seen["draws"] = False          # no frame in 3 s: the page stood still
        except Exception as err:
            seen = {"unanswered": f"{type(err).__name__}: {str(err).splitlines()[0][:160]}"}
        try:
            seen["stored"] = page.evaluate("() => Object.keys(localStorage).filter(k => k.startsWith('neon-coast-')).sort()")
            seen["unlock"] = page.evaluate("() => JSON.parse(localStorage.getItem('test-unlock-failed') || '[]')")
        except Exception:
            seen["stored"] = seen["unlock"] = None
        seen["traffic"] = traffic_of.get(page, [])[-16:]
        told.append({"page": size, **seen})
        print(f"      still open after the stop, {size}: {json.dumps({k: v for k, v in seen.items() if k not in ('stored', 'traffic', 'unlock')}, default=str)[:700]}", flush=True)
        print(f"        it holds {seen['stored']}; its last calls: {'; '.join(seen['traffic']) or 'none'}"[:1900], flush=True)
        print(f"        the browser refused to unlock: {seen['unlock'] or 'never'}"[:1200], flush=True)
    numbers.setdefault("stops", {})[section] = told


def close_open():
    """A section that stopped leaves its pages running: two games drawing behind the next section's two."""
    left = 0
    while open_pages:
        page, _ = open_pages.pop()
        try:
            if not page.is_closed():
                left += 1
                page.context.close()
        except Exception:
            pass
    return left


def to_title(page, reload=False):
    if reload:
        page.reload()
    else:
        page.goto(URL)
    page.wait_for_function("window.NEON && NEON.batam && NEON.batam.resume && NEON.account && NEON.state === 'title'", timeout=60000 * PATIENCE)
    page.wait_for_function("!NEON.account.state.pulling", timeout=30000 * PATIENCE)
    if page in touch_pages:
        page.wait_for_timeout(1200)


def press(page, selector):
    if page in touch_pages:
        page.tap(selector)
    else:
        page.click(selector)


def start(page, selector):
    press(page, selector)
    page.wait_for_function("NEON.state === 'play'", timeout=30000 * PATIENCE)


def outside(log):
    return [url for _, url, _ in log if not url.startswith(("file:", "data:", "blob:", "about:"))]


def shot(page, name):
    try:
        SHOTS.mkdir(parents=True, exist_ok=True)
        page.screenshot(path=str(SHOTS / name), timeout=15000 * PATIENCE)
    except Exception as err:                    # a picture is for the reader, never for a check
        print(f"        (no picture {name}: {type(err).__name__})", flush=True)


def says_where(label, stopped):
    """The Continue button names the road the player stopped on, read from the map at that spot (not from the
    note the game wrote); where that road has no name it says "near" a district."""
    if not label.startswith("Continue \u00b7 "):
        return False
    place = label[len("Continue \u00b7 "):]
    return place == stopped["here"][:60] if stopped["here"] else place.startswith("near ")


# what the game says about itself, in one go
LOOK = """() => {
    const B = NEON.batam, p = NEON.player, car = p.car, a = NEON.account.state;
    const el = (id) => document.getElementById(id);
    const shown = (id) => !!el(id) && el(id).getClientRects().length > 0 && getComputedStyle(el(id)).visibility !== 'hidden';
    let stored = null;
    try { stored = JSON.parse(localStorage.getItem('neon-coast-batam-v1') || 'null'); } catch (err) { stored = null; }
    const blip = NEON.mission.blip;
    const x = car ? car.x : p.x, z = car ? car.z : p.z;
    const road = B.roadAt(x, z, 320);
    const under = B.roadAt(x, z, 14);          // the rule of the name on the screen: a road within 14 m that has a name
    const panel = document.querySelector('#title .panel');
    return {
        state: NEON.state, x, z, h: car ? car.h : p.h, ride: car ? car.type : '', paint: car ? car.paint || '' : '', hp: p.hp,
        tod: B.resume.tod, money: NEON.save.money, blip: blip ? [blip[0], blip[1]] : null, name: B.nav.name, route: NEON.route.length,
        vehicles: NEON.vehicles.length, walkers: NEON.peds.length, clock: NEON.clock, home: [B.home.x, B.home.z],
        road: road ? { d: road.d, half: road.half, name: road.name } : null, here: under && under.name ? under.name : '',
        bikes: NEON.vehicles.filter(v => v !== car && v.type === 'bike' && v.paint === '#c8102e').map(v => Math.hypot(v.x - x, v.z - z)).sort((m, n) => m - n).slice(0, 1),
        cont: shown('btn-continue'), contText: el('btn-continue').textContent, newText: el('btn-new').textContent,
        accText: el('btn-account').textContent, accShown: shown('btn-account'), newOff: el('btn-new').disabled,
        fits: panel ? panel.scrollHeight <= panel.clientHeight + 1 : null,
        note: stored && stored.bAt !== undefined ? stored.bAt : null, storedMoney: stored ? stored.money : null,
        acc: { user: a.user, token: a.token, busy: a.busy, pulling: a.pulling, pushing: a.pushing, dirty: a.dirty, requests: a.requests,
               pushes: a.pushes, pulls: a.pulls, adopted: a.adopted, merged: a.merged, note: a.note },
        held: Object.keys(NEON.keys).filter(k => NEON.keys[k]), map: NEON.bigMap.open,
        dialog: !el('account').classList.contains('hidden'), status: el('acc-status').textContent,
        focus: document.activeElement ? document.activeElement.id : '',
        signedAs: localStorage.getItem('neon-coast-account-v1'),
    };
}"""

SYNCED = "(n) => { const a = NEON.account.state; return !!a.token && !a.busy && !a.pulling && !a.pushing && !a.dirty && a.pushes > n; }"

# the account dialog as it lies on the screen
LAYOUT = """() => {
    const card = document.querySelector('#account .card'), r = card.getBoundingClientRect();
    const items = [...document.querySelectorAll('#account input, #account button')]
        .filter(el => el.getClientRects().length > 0 && getComputedStyle(el).visibility !== 'hidden')
        .map(el => { const b = el.getBoundingClientRect(); return { id: el.id, tag: el.tagName, h: b.height, left: b.left, right: b.right, font: parseFloat(getComputedStyle(el).fontSize) }; });
    return { vw: innerWidth, vh: innerHeight, card: [r.left, r.top, r.right, r.bottom], scrolls: card.scrollHeight > card.clientHeight + 1,
             wide: document.documentElement.scrollWidth > innerWidth + 1 || card.scrollWidth > card.clientWidth + 1, items };
}"""


def layout_faults(layout):
    faults = []
    left, top, right, bottom = layout["card"]
    if left < -0.5 or top < -0.5 or right > layout["vw"] + 0.5 or bottom > layout["vh"] + 0.5:
        faults.append(f"the card {[round(v) for v in layout['card']]} leaves the screen {layout['vw']} x {layout['vh']}")
    if layout["wide"]:
        faults.append("something is wider than the screen")
    for item in layout["items"]:
        if item["h"] < FINGER - 0.5:
            faults.append(f"{item['id']} is {item['h']:.0f} points high")
        if item["tag"] == "INPUT" and item["font"] < TEXT:
            faults.append(f"{item['id']} has text of {item['font']:.0f} points")
        if item["left"] < left - 0.5 or item["right"] > right + 0.5:
            faults.append(f"{item['id']} leaves the card")
    return faults


# ---------- R1 to R5: one browser, no account ----------
def check_resume(browser):
    page, log = new_page(browser)
    to_title(page)
    first = page.evaluate(LOOK)
    start(page, "#btn-new")
    page.wait_for_timeout(600)
    plain = page.evaluate(LOOK)
    from_home = apart(xz(plain), plain["home"])
    asked = outside(log)
    ok = (not first["cont"] and first["newText"] == "Drive Batam" and first["accShown"] and first["accText"] == "Sign in"
          and first["note"] is None and not asked and plain["acc"]["requests"] == 0 and first["fits"] is True)
    numbers["fresh"] = {"continue_shown": first["cont"], "start_button": first["newText"], "account_button": first["accText"],
                        "requests_outside_the_file": len(asked), "requests_counted_by_the_game": plain["acc"]["requests"],
                        "start_metres_from_the_ferry_road": round(from_home, 1), "title_fits_720p": first["fits"], "vehicles_at_a_plain_start": plain["vehicles"]}
    check(1, "a browser that never saw the game: no Continue, no request", ok,
          f"Continue is {'SHOWN' if first['cont'] else 'not shown'}, the start button says {first['newText']!r}, the account button says "
          f"{first['accText']!r}; {len(asked)} requests left the file ({plain['acc']['requests']} counted by the game); the title "
          f"{'fits' if first['fits'] else 'does NOT fit'} 1280 x 720; a plain start is {from_home:.0f} m from the ferry terminal's road, {plain['vehicles']} vehicles around")

    # R2: on a motorbike, in the evening, on the way to Ocarina. Where: twice this check chose a landmark and twice
    # the landmark was the fault (the Great Mosque is 530 m from the ferry terminal, too near to tell "back where
    # you stopped" from "back at the start"; the port has service roads only, and the game runs no traffic on
    # those, in play either). So the spot comes from a rule: of the points test/batam.py also samples, those on a
    # named trunk, primary or secondary road that is no bridge and at least 3 km from the ferry terminal; the
    # nearest of them. The limits of R3 (1,000 m from the terminal, 5 vehicles around) are as they were.
    marks = page.evaluate("() => { const m = NEON.batam.map.landmarks, out = {}; for (const k in m) out[k] = { x: m[k].x, z: m[k].z }; return out; }")
    main_road = page.evaluate(
        """() => {
            const B = NEON.batam;
            let best = null, least = Infinity;
            for (const [x, z, e] of B.sample(6000, 3)) {
                const road = B.edge(e);
                const d = Math.hypot(x - B.home.x, z - B.home.z);
                if (road.cls > 2 || road.bridge || !road.name || d < 3000) continue;
                if (d < least) { least = d; best = { x, z, name: road.name, cls: road.cls, metres: d }; }
            }
            return best;
        }""")
    if not main_road:
        raise RuntimeError("no named main road at least 3 km from the ferry terminal among 6000 sampled points")
    seen = page.evaluate(
        """async (spot) => {
            const B = NEON.batam;
            const put = B.carAt(spot.x, spot.z, 'bike');
            NEON.setTime(19.5);
            NEON.addMoney(345);
            const went = B.goTo(B.placeSearch('ocarina')[0]);
            const read = () => { try { return JSON.parse(localStorage.getItem('neon-coast-batam-v1')).bAt || null; } catch (err) { return null; } };
            let last = read();
            const notes = [[NEON.clock, last ? last.at : 0]];
            const began = performance.now();
            while (notes.length < 4 && performance.now() - began < 40000) {
                await new Promise(done => setTimeout(done, 30));
                const now = read();
                if (now && (!last || now.at !== last.at)) { notes.push([NEON.clock, now.at]); last = now; }
            }
            return { put, went, notes, every: B.resume.cfg.every, wall: (performance.now() - began) / 1000 };
        }""", main_road)
    before_pause = page.evaluate("() => NEON.vehicles.length")
    page.evaluate("() => NEON.pause()")
    paused = page.evaluate(LOOK)
    note = paused["note"] or {}
    gaps = [b[0] - a[0] for a, b in zip(seen["notes"][1:], seen["notes"][2:])]
    to = note.get("to") or [0, 0, ""]
    ok = (bool(seen["put"]) and seen["went"] is True and len(gaps) == 2 and all(0 < g <= NOTE_WITHIN for g in gaps) and seen["every"] == 5
          and paused["state"] == "paused" and note.get("ride") == "bike" and re.fullmatch(r"#[0-9a-f]{6}", str(note.get("paint", ""))) is not None
          and apart((note.get("x", 1e9), note.get("z", 1e9)), xz(paused)) <= 0.2 and abs(note.get("tod", -9) - paused["tod"]) <= 0.02
          and 19.5 <= paused["tod"] < 20.5 and to[2] == WANTED and paused["blip"] is not None and apart(to, paused["blip"]) <= 1.0
          and apart(xz(paused), paused["home"]) >= FAR and paused["money"] == plain["money"] + 345 and paused["storedMoney"] == paused["money"]
          and note.get("road") == paused["here"])
    numbers["note"] = {"game_seconds_between_notes": [round(g, 2) for g in gaps], "note": note, "vehicle": paused["ride"], "paint": paused["paint"],
                       "road_on_the_map_there": paused["here"], "chosen_by_rule": main_road, "vehicles_before_the_pause": before_pause,
                       "metres_from_the_ferry_road": round(apart(xz(paused), paused["home"])), "hour": round(paused["tod"], 3), "cash": paused["money"]}
    check(2, "the spot is noted while playing and on pause", ok,
          f"notes {', '.join(f'{g:.2f}' for g in gaps) or 'NOT SEEN'} s of game time apart (limit {NOTE_WITHIN:.0f}; the game's setting: {seen['every']}); on pause the note says "
          f"{note.get('ride') or 'on foot'} {note.get('paint')}, {apart((note.get('x', 1e9), note.get('z', 1e9)), xz(paused)):.2f} m from where the motorbike stands, "
          f"hour {note.get('tod')} (the game: {paused['tod']:.2f}), to {to[2]!r}, on {note.get('road') or 'a road with no name'} "
          f"(the map there: {paused['here'] or 'no name'}; the rule chose {main_road['name']}, class {main_road['cls']}); "
          f"{apart(xz(paused), paused['home']):.0f} m from the ferry terminal, {before_pause} vehicles around before the pause; cash ${paused['money']}")

    # R3: the page is opened again
    to_title(page, reload=True)
    title = page.evaluate(LOOK)
    shot(page, "resume-title.png")
    start(page, "#btn-continue")
    back = page.evaluate(LOOK)
    page.wait_for_timeout(1500)
    later = page.evaluate(LOOK)
    label = title["contText"]
    said_where = says_where(label, paused)
    off = apart(xz(back), (note.get("x", 1e9), note.get("z", 1e9)))
    ok = (title["cont"] and label.startswith("Continue \u00b7 ") and said_where and title["newText"] == "Start at the ferry terminal"
          and back["ride"] == "bike" and back["paint"] == note.get("paint") and off <= BACK_WITHIN and turn(back["h"], note.get("h", 9)) <= HEADING_WITHIN
          and abs(back["tod"] - note.get("tod", -9)) <= HOUR_WITHIN and back["name"] == WANTED and back["blip"] is not None
          and apart(back["blip"], to) <= 2.0 and back["route"] > 100 and back["vehicles"] >= 5
          and apart(xz(back), back["home"]) >= FAR and from_home < 100 and back["money"] == paused["money"]
          and later["state"] == "play" and later["hp"] > 0 and later["ride"] == "bike")
    numbers["continue"] = {"button": label, "other_button": title["newText"], "metres_from_the_note": round(off, 2), "heading_off_radians": round(turn(back["h"], note.get("h", 9)), 3),
                           "hour": round(back["tod"], 3), "destination": back["name"], "route_metres": round(back["route"]), "vehicles": back["vehicles"],
                           "walkers": back["walkers"], "metres_from_the_ferry_road": round(apart(xz(back), back["home"])), "cash": back["money"],
                           "after_1_5_s": {"state": later["state"], "health": later["hp"], "vehicle": later["ride"]}}
    check(3, "reload, Continue: the same motorbike at the same spot, hour and destination", ok,
          f"the button says {label!r}, the other one {title['newText']!r}; back on a {back['ride'] or 'NO VEHICLE'} {back['paint']} {off:.2f} m from the note "
          f"(limit {BACK_WITHIN:.0f}), heading {turn(back['h'], note.get('h', 9)):.3f} rad off, hour {back['tod']:.2f} (noted {note.get('tod')}), "
          f"destination {back['name']!r} with {back['route'] / 1000:.2f} km of route, {back['vehicles']} vehicles and {back['walkers']} walkers around, "
          f"{apart(xz(back), back['home']):.0f} m from the ferry terminal (the control, a plain start: {from_home:.0f} m), cash ${back['money']}; "
          f"1.5 s later: {later['state']}, health {later['hp']:.0f}")

    # R4: stopped on foot, on the tarmac nearest the Welcome to Batam sign
    spot = page.evaluate(
        """(mark) => {
            const B = NEON.batam;
            let best = null, least = Infinity;
            for (const [x, z] of B.sample(6000, 3)) {
                const d = (x - mark.x) ** 2 + (z - mark.z) ** 2;
                if (d < least) { least = d; best = { x, z }; }
            }
            B.teleport(best.x, best.z, 1.0);
            NEON.pause();
            return best;
        }""", marks["welcome"])
    walked = page.evaluate(LOOK)
    foot_note = walked["note"] or {}
    to_title(page, reload=True)
    foot_title = page.evaluate(LOOK)
    start(page, "#btn-continue")
    foot = page.evaluate(LOOK)
    off = apart(xz(foot), xz(spot))
    kerb = foot["bikes"][0] if foot["bikes"] else None
    ok = (foot_note.get("ride") == "" and apart((foot_note.get("x", 1e9), foot_note.get("z", 1e9)), xz(spot)) <= 0.2 and foot_title["cont"]
          and says_where(foot_title["contText"], walked)
          and foot["ride"] == "" and off <= BACK_WITHIN and kerb is not None and kerb <= KERB and foot["name"] == WANTED and foot["money"] == paused["money"]
          and apart(xz(spot), xz(note)) > 200)
    numbers["on_foot"] = {"button": foot_title["contText"], "road_on_the_map_there": walked["here"], "metres_from_the_spot": round(off, 2), "metres_to_the_red_motorbike": None if kerb is None else round(kerb, 1),
                          "metres_from_the_spot_of_R3": round(apart(xz(spot), xz(note))), "destination": foot["name"]}
    check(4, "stopped on foot: back on foot at the spot, a red motorbike at the kerb", ok,
          f"the button says {foot_title['contText']!r} (the map there: {walked['here'] or 'no name'}); "
          f"back {'on foot' if foot['ride'] == '' else 'IN A ' + foot['ride']} {off:.2f} m from the spot (limit {BACK_WITHIN:.0f}), "
          f"{apart(xz(spot), xz(note)):.0f} m from where R3 was; the red motorbike is "
          f"{'NOT THERE' if kerb is None else f'{kerb:.1f} m away'} (limit {KERB:.0f}); destination {foot['name']!r}")

    # R5: the other button
    page.evaluate("() => NEON.pause()")
    to_title(page, reload=True)
    start(page, "#btn-new")
    page.wait_for_timeout(600)
    again = page.evaluate(LOOK)
    asked = outside(log)
    ok = (apart(xz(again), xz(plain)) <= 2.0 and again["ride"] == "" and again["money"] == paused["money"] and not asked and again["acc"]["requests"] == 0)
    numbers["plain_start_again"] = {"metres_from_the_first_start": round(apart(xz(again), xz(plain)), 2), "cash": again["money"],
                                    "requests_outside_the_file_R1_to_R5": len(asked), "requests_of_the_page": len(log)}
    check(5, "\"Start at the ferry terminal\" still starts there, with the cash", ok,
          f"{apart(xz(again), xz(plain)):.2f} m from where the first start was, {'on foot' if again['ride'] == '' else 'in a ' + again['ride']}, cash ${again['money']} "
          f"(was ${paused['money']}); in all of R1 to R5 {len(asked)} requests left the file")

    # two spots for R6, found by the game's own map
    odd = page.evaluate(
        """() => {
            const B = NEON.batam, m = B.map.landmarks, out = { sea: null, off: null };
            let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity;
            for (const k in m) { x0 = Math.min(x0, m[k].x); x1 = Math.max(x1, m[k].x); z0 = Math.min(z0, m[k].z); z1 = Math.max(z1, m[k].z); }
            for (let x = x0; x <= x1 && !out.sea; x += 350) {
                for (let z = z0; z <= z1; z += 350) {
                    if (!B.roadAt(x, z, 320) && B.maskAt(x, z) !== 1) { out.sea = { x, z }; break; }
                }
            }
            for (const [x, z] of B.sample(200, 9)) {
                for (let k = 0; k < 8 && !out.off; k++) {
                    const qx = x + 100 * Math.cos(k * Math.PI / 4), qz = z + 100 * Math.sin(k * Math.PI / 4);
                    const road = B.roadAt(qx, qz, 300);
                    if (road && road.d > road.half + 60) out.off = { x: qx, z: qz, d: road.d };
                }
                if (out.off) break;
            }
            return out;
        }""")
    page.context.close()
    return note, odd


# ---------- R6: saves that are wrong ----------
def check_broken(browser, good, odd):
    if not good or not odd.get("sea") or not odd.get("off"):
        check(6, "seven saves that are wrong never stop the game", False, f"no spots to try with: note {bool(good)}, sea {odd.get('sea')}, off the road {odd.get('off')}")
        return
    cases = [
        ("a word for a spot", "rubbish", False, ""),
        ("figures that are no numbers", {"x": "12", "z": None, "h": 0, "tod": 9, "ride": "bike"}, False, ""),
        ("a million kilometres away", {"x": 1e9, "z": -1e9, "h": 0, "tod": 12, "ride": "bike"}, False, ""),
        ("in the sea", dict(good, x=odd["sea"]["x"], z=odd["sea"]["z"]), False, ""),
        ("a vehicle the game does not have", dict(good, ride="tank", paint="red"), True, "foot"),
        ("a car 100 m off the road", dict(good, x=odd["off"]["x"], z=odd["off"]["z"], ride="sedan"), True, "road"),
        ("an hour of 99 and a destination that is no place", dict(good, tod=99, h=1e6, to=["x", None, 5]), True, "hour"),
    ]
    rows = []
    for name, bad, offered, kind in cases:
        save = json.dumps({"money": 321, "bAt": bad})
        init = f"try {{ if (!localStorage.getItem('r6')) {{ localStorage.setItem('r6', '1'); localStorage.setItem('neon-coast-batam-v1', {json.dumps(save)}); }} }} catch (err) {{}}"
        page, log = new_page(browser, init=init)
        row = {"case": name, "ok": False, "why": ""}
        rows.append(row)
        try:
            to_title(page)
            title = page.evaluate(LOOK)
            start(page, "#btn-continue" if title["cont"] else "#btn-new")
            now = page.evaluate(LOOK)
            page.wait_for_timeout(800)
            later = page.evaluate(LOOK)
            row.update(continue_offered=title["cont"], state=now["state"], vehicle=now["ride"], hour=round(now["tod"], 2),
                       metres_to_a_road=None if now["road"] is None else round(now["road"]["d"], 1), cash=now["money"])
            faults = []
            if title["cont"] != offered:
                faults.append(f"Continue {'offered' if title['cont'] else 'not offered'}")
            if later["state"] != "play" or later["hp"] <= 0:
                faults.append(f"0.8 s later: state {later['state']}, health {later['hp']}")
            if not all(isinstance(now[k], (int, float)) and math.isfinite(now[k]) for k in ("x", "z", "h", "tod")) or now["road"] is None:
                faults.append("the player is nowhere near a road")
            if now["money"] != 321:
                faults.append(f"cash {now['money']}")
            if not offered and apart(xz(now), now["home"]) > 100:
                faults.append("a plain start that is not at the ferry terminal")
            if kind == "foot" and (now["ride"] != "" or apart(xz(now), xz(good)) > BACK_WITHIN):
                faults.append(f"{now['ride'] or 'on foot'} {apart(xz(now), xz(good)):.1f} m from the spot")
            if kind == "road" and (now["ride"] != "sedan" or now["road"] is None or now["road"]["d"] > now["road"]["half"] + 0.5 or apart(xz(now), xz(odd["off"])) < 40):
                faults.append(f"{now['ride'] or 'on foot'}, {now['road']['d'] if now['road'] else '?'} m from the middle of the road")
            if kind == "hour" and (now["ride"] != "bike" or not 0 <= now["tod"] <= 24.01 or apart(xz(now), xz(good)) > BACK_WITHIN):
                faults.append(f"{now['ride'] or 'on foot'}, hour {now['tod']}")
            if outside(log):
                faults.append("a request left the file")
            row["ok"] = not faults
            row["why"] = "; ".join(faults)
        except Exception as err:
            row["why"] = f"{type(err).__name__}: {str(err).splitlines()[0][:200]}"
        page.context.close()
    numbers["wrong_saves"] = rows
    good_rows = sum(1 for row in rows if row["ok"])
    check(6, "seven saves that are wrong never stop the game", good_rows == len(rows),
          f"{good_rows}/{len(rows)}: " + "; ".join(
              f"{row['case']}: " + (f"{'Continue' if row.get('continue_offered') else 'plain start'}, {row.get('vehicle') or 'on foot'}, "
                                    f"{row.get('metres_to_a_road')} m from the middle of a road" if row["ok"] else "FAILED (" + row["why"] + ")") for row in rows))


# ---------- the sync server on this computer ----------
def start_server():
    node = shutil.which("node")
    if not node:
        return None, "node is not installed"
    server = subprocess.Popen([node, str(ROOT / "server" / "local.mjs"), str(PORT)], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    for _ in range(80):
        try:
            with urllib.request.urlopen(API + "/v1/health", timeout=1) as answer:
                if answer.status == 200:
                    return server, ""
        except Exception:
            time.sleep(0.1)
        if server.poll() is not None:
            return None, f"server/local.mjs stopped with code {server.returncode} (it needs node 24 or newer)"
    server.kill()
    return None, "server/local.mjs did not answer within 8 s"


def raw_on_server(token):
    """What the server holds for this account, as it holds it."""
    request = urllib.request.Request(API + "/v1/state", headers={"Authorization": "Bearer " + token})
    with urllib.request.urlopen(request, timeout=10) as answer:
        return json.loads(answer.read())


def on_server(token, page):
    """What the server holds for this account: its version and the two saves. Since run 16 the server cannot
    read them, so they are opened by a page that is signed in to the account, with the key that device holds."""
    data = raw_on_server(token)
    if not data.get("blob"):
        return data.get("version"), {}
    opened = page.evaluate("(data) => NEON.account.open(data)", data)
    return data.get("version"), opened if isinstance(opened, dict) else {}


# ---------- R7 to R10 ----------
WHERE = [""]                  # what R7 to R10 were waiting for, said if they stop


def check_account(browser):
    marks_js = "() => { const m = NEON.batam.map.landmarks, out = {}; for (const k in m) out[k] = { x: m[k].x, z: m[k].z }; return out; }"

    # the PC: plays without an account first
    pc, pc_log = new_page(browser, init=SYNC_INIT)
    to_title(pc)
    start(pc, "#btn-new")
    marks = pc.evaluate(marks_js)
    pc.evaluate("(s) => { const B = NEON.batam; B.carAt(s.x, s.z, 'bike'); NEON.setTime(15.25); NEON.addMoney(777); B.goTo(B.placeSearch('ocarina')[0]); NEON.pause(); }", marks["welcome"])
    pc_stop = pc.evaluate(LOOK)
    to_title(pc, reload=True)
    before = pc.evaluate(LOOK)
    asked_before = len(outside(pc_log))

    # R7: the account is typed in
    pc.click("#btn-account")
    pc.wait_for_timeout(200)
    opened = pc.evaluate(LOOK)
    pc.keyboard.type(NAME, delay=20)
    pc.keyboard.press("Tab")
    pc.keyboard.type(PASSWORD, delay=20)
    pc.wait_for_timeout(100)
    typed = pc.evaluate(LOOK)
    fields = pc.evaluate("() => [document.getElementById('acc-name').value, document.getElementById('acc-pass').value]")
    pc.click("#acc-signup")
    WHERE[0] = 'R7, the sign-up to be answered and the save sent'
    pc.wait_for_function(SYNCED, arg=0, timeout=60000 * PATIENCE)
    signed = pc.evaluate(LOOK)
    shown = pc.evaluate("() => ({ code: document.getElementById('acc-codetext').textContent, box: document.getElementById('acc-codebox').getClientRects().length > 0, "
                        "who: document.getElementById('acc-who').textContent, pass: document.getElementById('acc-pass').value, "
                        "storage: JSON.stringify(Object.keys(localStorage).map(k => [k, localStorage.getItem(k)])) })")
    shot(pc, "resume-account-code.png")
    token = signed["acc"]["token"]
    version, held = on_server(token, pc)
    kept = (held.get("batam") or {})
    kept_at = kept.get("bAt") or {}
    asked = outside(pc_log)
    elsewhere = [url for url in asked if not url.startswith(API + "/")]
    leaked = [url for method, url, body in pc_log if PASSWORD in url or PASSWORD in body or PASSWORD.replace(" ", "%20") in url]
    keys_sent = sum(1 for method, url, body in pc_log if url.endswith("/v1/signup") and method == "POST" and re.search(r'"authKey":"[A-Za-z0-9_-]{43}"', body))

    pc.click("#acc-codeok")
    pc.click("#acc-close")
    closed = pc.evaluate(LOOK)
    start(pc, "#btn-continue")
    count = pc.evaluate("() => { NEON.addMoney(111); const n = NEON.account.state.pushes; NEON.pause(); return n; }")
    began = time.time()
    WHERE[0] = 'R7, the save to be sent after a pause'
    pc.wait_for_function(SYNCED, arg=count, timeout=30000 * PATIENCE)
    sent_after = time.time() - began
    pc_now = pc.evaluate(LOOK)
    version2, held2 = on_server(token, pc)
    ok = (asked_before == 0 and before["acc"]["requests"] == 0 and opened["dialog"] and opened["focus"] == "acc-name"
          and fields == [NAME, PASSWORD] and typed["state"] == "title" and not typed["held"] and not typed["map"] and typed["dialog"]
          and signed["acc"]["user"] == NAME and len(token) == 43 and re.fullmatch(r"([A-Z2-9]{4}-){3}[A-Z2-9]{4}", shown["code"]) is not None and shown["box"]
          and shown["who"] == NAME and shown["pass"] == "" and signed["accText"] == NAME + " \u2713"
          and PASSWORD not in shown["storage"] and not leaked and keys_sent == 1 and len(asked) > 0 and not elsewhere
          and version is not None and version >= 1 and kept.get("money") == pc_stop["money"] and kept_at.get("ride") == "bike"
          and apart((kept_at.get("x", 1e9), kept_at.get("z", 1e9)), xz(pc_stop)) <= 1.0 and (kept_at.get("to") or [0, 0, ""])[2] == WANTED
          and not closed["dialog"] and closed["state"] == "title"
          and version2 > version and (held2.get("batam") or {}).get("money") == pc_now["money"] == pc_stop["money"] + 111)
    numbers["sign_up"] = {"name": NAME, "requests_before_signing_up": asked_before, "requests_after": len(asked), "requests_not_to_the_sync_server": len(elsewhere),
                          "requests_with_the_password_in_them": len(leaked), "sign_ups_that_sent_a_43_character_key": keys_sent,
                          "password_in_the_browser_storage": PASSWORD in shown["storage"], "token_in_the_browser_storage": token in shown["storage"],
                          "recovery_code_shape_ok": re.fullmatch(r"([A-Z2-9]{4}-){3}[A-Z2-9]{4}", shown["code"]) is not None,
                          "keys_held_by_the_game_while_typing": typed["held"], "game_state_while_typing": typed["state"], "server_version": [version, version2],
                          "server_cash": [kept.get("money"), (held2.get("batam") or {}).get("money")], "seconds_from_pause_to_saved": round(sent_after, 2),
                          "account_button": signed["accText"], "status": signed["status"]}
    check(7, "an account is created by typing; the password stays on the device; a pause sends the save", ok,
          f"before signing up {asked_before} requests; the cursor was in {opened['focus'] or 'nothing'}; typed {len(NAME) + len(PASSWORD)} keys (w, a, s, d, f, m, p and a space among them): "
          f"the fields hold {'what was typed' if fields == [NAME, PASSWORD] else 'SOMETHING ELSE'}, the game holds {len(typed['held'])} keys and is on its {typed['state']} screen; "
          f"signed in as {signed['acc']['user']!r}, recovery code {'of the right shape' if re.fullmatch(r'([A-Z2-9]{4}-){3}[A-Z2-9]{4}', shown['code']) else 'WRONG: ' + repr(shown['code'])}, "
          f"the button says {signed['accText']!r}; the password is in {len(leaked)} of {len(asked)} requests and {'IN' if PASSWORD in shown['storage'] else 'not in'} the storage "
          f"(the session token is: that is how the device stays signed in); {len(elsewhere)} requests went elsewhere than the sync server; the server holds "
          f"version {version}, ${kept.get('money')}, a {kept_at.get('ride')} {apart((kept_at.get('x', 1e9), kept_at.get('z', 1e9)), xz(pc_stop)):.1f} m from where the PC stopped, to "
          f"{(kept_at.get('to') or [0, 0, ''])[2]!r}; after +$111 and a pause the server had ${(held2.get('batam') or {}).get('money')} {sent_after:.1f} s later (version {version2})")

    # R8: the phone
    phone, phone_log = new_page(browser, 390, 844, init=SYNC_INIT, device_scale_factor=2, is_mobile=True, has_touch=True)
    to_title(phone)
    fresh = phone.evaluate(LOOK)
    phone.tap("#btn-account")
    phone.wait_for_timeout(300)
    layout_out = phone.evaluate(LAYOUT)
    shot(phone, "resume-account-phone.png")
    phone.tap("#acc-name")
    phone.keyboard.type(NAME, delay=15)
    phone.tap("#acc-pass")
    phone.keyboard.type(PASSWORD, delay=15)
    phone.tap("#acc-login")
    WHERE[0] = 'R8, the phone to be signed in'
    phone.wait_for_function("() => { const a = NEON.account.state; return !!a.token && !a.busy && !a.pulling && !a.pushing; }", timeout=60000 * PATIENCE)
    layout_in = phone.evaluate(LAYOUT)
    phone.tap("#acc-delete")
    phone.wait_for_timeout(150)
    layout_delete = phone.evaluate(LAYOUT)
    phone.tap("#acc-delete")
    phone.tap("#acc-close")
    phone_title = phone.evaluate(LOOK)
    shot(phone, "resume-title-phone.png")
    start(phone, "#btn-continue")
    phone_back = phone.evaluate(LOOK)
    pc_note = pc_now["note"] or {}
    off = apart(xz(phone_back), (pc_note.get("x", 1e9), pc_note.get("z", 1e9)))
    phone_elsewhere = [url for url in outside(phone_log) if not url.startswith(API + "/")]
    ok = (not fresh["cont"] and fresh["money"] == 200 and phone_title["cont"] and phone_title["contText"].startswith("Continue \u00b7 ")
          and phone_title["money"] == pc_now["money"] and phone_title["accText"] == NAME + " \u2713" and not phone_title["dialog"]
          and phone_back["ride"] == "bike" and phone_back["paint"] == pc_note.get("paint") and off <= BACK_WITHIN
          and abs(phone_back["tod"] - pc_note.get("tod", -9)) <= HOUR_WITHIN and phone_back["name"] == WANTED and phone_back["money"] == pc_now["money"]
          and not phone_elsewhere and phone_back["acc"]["adopted"] >= 1)
    numbers["phone_signs_in"] = {"before": {"continue_shown": fresh["cont"], "cash": fresh["money"]}, "button": phone_title["contText"], "cash": phone_back["money"],
                                 "vehicle": phone_back["ride"], "paint": phone_back["paint"], "metres_from_the_pc_spot": round(off, 2), "hour": round(phone_back["tod"], 3),
                                 "destination": phone_back["name"], "requests_not_to_the_sync_server": len(phone_elsewhere)}
    check(8, "a phone signs in: Continue at the PC's spot, in its vehicle, with its cash", ok,
          f"before: Continue {'SHOWN' if fresh['cont'] else 'not shown'}, ${fresh['money']}; after signing in the button says {phone_title['contText']!r} and the cash is "
          f"${phone_title['money']} (the PC: ${pc_now['money']}); Continue puts the phone on a {phone_back['ride'] or 'NO VEHICLE'} {phone_back['paint']} (the PC's: {pc_note.get('paint')}) "
          f"{off:.2f} m from where the PC stopped (limit {BACK_WITHIN:.0f}), hour {phone_back['tod']:.2f} (the PC: {pc_note.get('tod')}), destination {phone_back['name']!r}")

    # R9: the phone plays on; the PC has sat on its pause screen all the while
    count = phone.evaluate("(s) => { const B = NEON.batam; B.carAt(s.x, s.z, 'sedan'); NEON.addMoney(50); const n = NEON.account.state.pushes; NEON.pause(); return n; }", marks["port"])
    WHERE[0] = "R9, the phone's save to be sent after a pause"
    phone.wait_for_function(SYNCED, arg=count, timeout=30000 * PATIENCE)
    phone_stop = phone.evaluate(LOOK)
    phone_note = phone_stop["note"] or {}
    pc_waiting = pc.evaluate(LOOK)
    to_title(pc, reload=True)                       # putting the page away writes the PC's old save once more
    WHERE[0] = 'R9, the PC to ask the account on opening'
    pc.wait_for_function("() => { const a = NEON.account.state; return !a.pulling && !a.pushing && a.pulls > 0; }", timeout=30000 * PATIENCE)
    pc_title = pc.evaluate(LOOK)
    start(pc, "#btn-continue")
    pc_back = pc.evaluate(LOOK)
    pc.evaluate("() => NEON.pause()")
    version3, held3 = on_server(token, pc)
    off = apart(xz(pc_back), (phone_note.get("x", 1e9), phone_note.get("z", 1e9)))
    moved = apart(xz(phone_stop), xz(pc_waiting))
    ok = (pc_waiting["state"] == "paused" and moved > 200 and phone_stop["money"] == pc_now["money"] + 50 and pc_title["cont"] and pc_title["money"] == phone_stop["money"]
          and pc_title["fits"] is True and pc_back["ride"] == "sedan" and off <= BACK_WITHIN and pc_back["money"] == phone_stop["money"]
          and (held3.get("batam") or {}).get("money") == phone_stop["money"] and pc_title["acc"]["adopted"] >= 1)
    numbers["phone_then_pc"] = {"phone_moved_metres": round(moved), "phone_cash": phone_stop["money"], "pc_button": pc_title["contText"], "pc_cash": pc_back["money"],
                                "pc_vehicle": pc_back["ride"], "pc_metres_from_the_phone_spot": round(off, 2), "server_cash": (held3.get("batam") or {}).get("money"),
                                "server_version": version3, "title_fits_720p_signed_in": pc_title["fits"]}
    check(9, "played on the phone, then the PC that sat on its pause screen: it goes on where the phone stopped", ok,
          f"the phone went {moved:.0f} m further in a sedan and earned $50 (${phone_stop['money']}); the PC, {pc_waiting['state']} all the while, was opened again: the button says "
          f"{pc_title['contText']!r}, cash ${pc_title['money']}; Continue puts it in a {pc_back['ride'] or 'NO VEHICLE'} {off:.2f} m from the phone's spot (limit {BACK_WITHIN:.0f}); "
          f"the server still holds ${(held3.get('batam') or {}).get('money')} (version {version3})")

    # R10a: a server that takes the call and never answers
    silent = socket.socket()
    silent.bind(("127.0.0.1", 0))
    silent.listen(16)
    away_init = (f"try {{ localStorage.setItem('neon-coast-sync-url', 'http://127.0.0.1:{silent.getsockname()[1]}'); "
                 "if (!localStorage.getItem('neon-coast-account-v1')) localStorage.setItem('neon-coast-account-v1', JSON.stringify({ user: 'away', token: 'x'.repeat(43), version: 3 })); "
                 "if (!localStorage.getItem('neon-coast-batam-v1')) localStorage.setItem('neon-coast-batam-v1', JSON.stringify({ money: 432 })); } catch (err) {}")
    # The page times the start button itself, on its own clock: when it was first seen off, whether the game was still
    # asking the server then, and when it was back. Read from outside, the first look can come after the game has
    # already given up on the server (a slow computer takes longer than that to answer one question from this script).
    away_init += ("; window.__away = { off: null, pulling: null, back: null }; "
                  "const awayWatch = setInterval(() => { "
                  "const button = document.getElementById('btn-new'); if (!button) return; "
                  "const account = window.NEON && NEON.account; "
                  "if (__away.off === null && button.disabled) __away.off = performance.now(); "
                  "if (__away.off !== null && __away.pulling === null && account) __away.pulling = account.state.pulling; "
                  "if (__away.off !== null && account && !button.disabled && !account.state.pulling) { __away.back = performance.now(); clearInterval(awayWatch); } "
                  "}, 25);")
    away, away_log = new_page(browser, init=away_init)
    away.goto(URL)
    WHERE[0] = 'R10, the title screen with a silent server'
    away.wait_for_function("window.NEON && NEON.account && NEON.state === 'title'", timeout=60000 * PATIENCE)
    WHERE[0] = 'R10, the start button to come back with a silent server'
    away.wait_for_function("() => window.__away && __away.back !== null && !document.getElementById('btn-new').disabled && !NEON.account.state.pulling", timeout=40000 * PATIENCE)
    seen = away.evaluate("() => window.__away")
    early = {"off": seen["off"] is not None, "pulling": seen["pulling"]}
    waited = (seen["back"] - seen["off"]) / 1000 if seen["off"] is not None else 999.0
    away_title = away.evaluate(LOOK)
    start(away, "#btn-new")
    away_play = away.evaluate(LOOK)
    away.context.close()
    silent.close()

    # R10b: the phone signs out, then tries a wrong password
    to_title(phone, reload=True)
    phone.tap("#btn-account")
    phone.wait_for_timeout(200)
    phone.tap("#acc-logout")
    WHERE[0] = 'R10, the phone to be signed out'
    phone.wait_for_function("() => !NEON.account.state.token && !NEON.account.state.busy", timeout=30000 * PATIENCE)
    out = phone.evaluate(LOOK)
    phone.tap("#acc-name")
    phone.keyboard.type(NAME, delay=15)
    phone.tap("#acc-pass")
    phone.keyboard.type("not " + PASSWORD, delay=15)
    phone.tap("#acc-login")
    WHERE[0] = 'R10, the answer to a wrong password'
    phone.wait_for_function("() => !NEON.account.state.busy && /Wrong|network|server|Too many/i.test(document.getElementById('acc-status').textContent)", timeout=60000 * PATIENCE)
    wrong = phone.evaluate(LOOK)
    phone.tap("#acc-close")
    phone_end = phone.evaluate(LOOK)
    faults = {"signed out": layout_faults(layout_out), "signed in": layout_faults(layout_in), "signed in, delete open": layout_faults(layout_delete)}
    all_faults = [f"{view}: {fault}" for view, found in faults.items() for fault in found]
    ok = (early["off"] is True and early["pulling"] is True and waited <= AWAY_SECONDS and away_title["acc"]["note"].startswith("No network")
          and away_title["acc"]["token"] != "" and away_title["money"] == 432 and away_play["state"] == "play"
          and out["status"] == "Signed out. The save stays on this device." and out["signedAs"] is None and out["cont"] and out["money"] == phone_stop["money"]
          and out["accText"] == "Sign in" and wrong["status"] == "Wrong name or password." and wrong["acc"]["token"] == "" and wrong["money"] == phone_stop["money"]
          and phone_end["cont"] and not all_faults and pc_title["fits"] is True)
    numbers["when_things_go_wrong"] = {"silent_server": {"start_button_off_at_first": early["off"], "seconds_until_it_is_back": round(waited, 2), "said": away_title["acc"]["note"],
                                                         "still_signed_in": away_title["acc"]["token"] != "", "cash": away_title["money"], "then": away_play["state"]},
                                       "signed_out": {"said": out["status"], "continue_shown": out["cont"], "cash": out["money"], "kept_in_storage": out["signedAs"]},
                                       "wrong_password": {"said": wrong["status"], "signed_in": wrong["acc"]["token"] != ""},
                                       "dialog_on_the_phone": {"faults": all_faults, "signed_out": layout_out, "signed_in": layout_in, "delete_open": layout_delete},
                                       "title_fits_720p_signed_in": pc_title["fits"], "expected_console_lines": sorted(set(noise))[:6]}
    least = min((item["h"] for view in (layout_out, layout_in, layout_delete) for item in view["items"]), default=0)
    check(10, "a silent server, a wrong password, signing out; the dialog fits the phone, the title fits 720p", ok,
          f"a server that never answers: the start button is {'off' if early['off'] else 'NOT off'} at first and back after {waited:.1f} s (limit {AWAY_SECONDS:.0f}), the game says "
          f"{away_title['acc']['note']!r}, keeps ${away_title['money']} and then plays ({away_play['state']}); signing out says {out['status']!r}, Continue is "
          f"{'still there' if out['cont'] else 'GONE'} with ${out['money']}; a wrong password: {wrong['status']!r}; the dialog on 390 x 844: "
          f"{'nothing wrong' if not all_faults else '; '.join(all_faults[:6])} in three views, the lowest button or box {least:.0f} points high, "
          f"{'scrolls' if layout_out['scrolls'] or layout_in['scrolls'] or layout_delete['scrolls'] else 'no scrolling needed'}; the signed-in title "
          f"{'fits' if pc_title['fits'] else 'does NOT fit'} 1280 x 720")
    phone.context.close()
    pc.context.close()


# ---------- R12 to R14: two devices at once, saves the server cannot read, a new password ----------
NAME2 = "pair." + format(int(time.time() * 1000), "x")
PASSWORD2 = "two at once " + format(int(time.time() * 104729) % 10**8, "08d")
PASSWORD3 = "after the code " + format(int(time.time() * 15485863) % 10**8, "08d")
PASSWORD4 = "the newest one " + format(int(time.time() * 32452843) % 10**8, "08d")
SIGNED = "() => { const a = NEON.account.state; return !!a.token && !a.busy && !a.pulling && !a.pushing; }"
CODE_SHAPE = r"([A-Z2-9]{4}-){3}[A-Z2-9]{4}"


def sign_in(page, name, password, button, code=None):
    """Fills the account dialog on the title screen and presses one of its buttons."""
    press(page, "#btn-account")
    page.wait_for_timeout(200)
    if code is not None:
        press(page, "#acc-forgot")
    page.fill("#acc-name", name)
    page.fill("#acc-pass", password)
    if code is not None:
        page.fill("#acc-code", code)
    press(page, button)


def check_together(browser):
    marks_js = "() => { const m = NEON.batam.map.landmarks, out = {}; for (const k in m) out[k] = { x: m[k].x, z: m[k].z }; return out; }"

    # the PC makes the account before it has played; the phone signs in; then both start and neither pauses
    pc, pc_log = new_page(browser, init=SYNC_INIT)
    to_title(pc)
    sign_in(pc, NAME2, PASSWORD2, "#acc-signup")
    WHERE[0] = "R12, the sign-up of the second account"
    pc.wait_for_function(SYNCED, arg=0, timeout=60000 * PATIENCE)
    code = pc.evaluate("() => document.getElementById('acc-codetext').textContent")
    pc_token = pc.evaluate("() => NEON.account.state.token")
    pc.click("#acc-codeok")
    pc.click("#acc-close")
    phone, phone_log = new_page(browser, 390, 844, init=SYNC_INIT, device_scale_factor=2, is_mobile=True, has_touch=True)
    to_title(phone)
    sign_in(phone, NAME2, PASSWORD2, "#acc-login")
    WHERE[0] = "R12, the phone to be signed in"
    phone.wait_for_function(SIGNED, timeout=60000 * PATIENCE)
    phone.tap("#acc-close")
    conflicts = []
    for page in (pc, phone):
        page.on("response", lambda answer: conflicts.append(answer.url) if answer.status == 409 and answer.url.endswith("/v1/state") else None)
    start(pc, "#btn-new")
    start(phone, "#btn-new")
    marks = pc.evaluate(marks_js)
    began = pc.evaluate(LOOK)
    phone_began = phone.evaluate(LOOK)

    # the PC earns $300 by the Welcome to Batam sign and pauses; the phone, which knows nothing of it, earns $70 at the port
    count = pc.evaluate("(s) => { NEON.batam.carAt(s.x, s.z, 'bike'); NEON.addMoney(300); const n = NEON.account.state.pushes; NEON.pause(); return n; }", marks["welcome"])
    WHERE[0] = "R12, the PC's save to be sent"
    pc.wait_for_function(SYNCED, arg=count, timeout=30000 * PATIENCE)
    pc_stop = pc.evaluate(LOOK)
    phone.evaluate("(s) => { NEON.batam.carAt(s.x, s.z, 'sedan'); }", marks["port"])
    phone_at = phone.evaluate(LOOK)
    count = phone.evaluate("() => { NEON.addMoney(70); const n = NEON.account.state.pushes; NEON.pause(); return n; }")
    WHERE[0] = "R12, the phone's save to be put together with the PC's and sent"
    phone.wait_for_function(SYNCED, arg=count, timeout=30000 * PATIENCE)
    phone_stop = phone.evaluate(LOOK)
    version, held = on_server(pc_token, phone)
    phone_saves = sum(1 for method, url, body in phone_log if method == "PUT" and url.endswith("/v1/state"))
    stayed = apart(xz(phone_stop), xz(phone_at))
    # the PC is opened again: it takes what the two made together
    to_title(pc, reload=True)
    WHERE[0] = "R12, the PC to ask the account on opening"
    pc.wait_for_function("() => { const a = NEON.account.state; return !a.pulling && !a.pushing && a.pulls > 0; }", timeout=30000 * PATIENCE)
    pc_title = pc.evaluate(LOOK)
    start(pc, "#btn-continue")
    pc_back = pc.evaluate(LOOK)
    pc.evaluate("() => NEON.pause()")
    both = began["money"] + 300 + 70
    moved = apart(xz(phone_stop), xz(pc_stop))
    off = apart(xz(pc_back), xz(phone_stop))
    kept = held.get("batam") or {}
    ok = (began["money"] == phone_began["money"] and pc_stop["money"] == began["money"] + 300 and moved > 200
          and phone_stop["money"] == both and phone_stop["acc"]["merged"] >= 1 and phone_stop["ride"] == "sedan" and phone_stop["state"] == "paused"
          and stayed <= 30 and phone_saves >= 2 and len(conflicts) >= 1
          and kept.get("money") == both and pc_title["money"] == both and pc_back["money"] == both and pc_back["ride"] == "sedan" and off <= BACK_WITHIN)
    numbers["two_at_once"] = {"cash_at_the_start": began["money"], "pc_earned": 300, "phone_earned": 70, "phone_cash": phone_stop["money"], "server_cash": kept.get("money"),
                              "pc_cash_after_opening": pc_back["money"], "merges_on_the_phone": phone_stop["acc"]["merged"], "merges_on_the_pc": pc_stop["acc"]["merged"], "saves_the_phone_sent": phone_saves,
                              "saves_refused_because_the_other_device_had_saved": len(conflicts),
                              "metres_between_the_two": round(moved), "metres_the_phone_was_moved_by_the_merge": round(stayed, 2),
                              "pc_metres_from_the_phone_spot_after_continue": round(off, 2), "server_version": version}
    check(12, "two devices drive at once on one account: the cash of both is kept on both and on the server", ok,
          f"both began with ${began['money']}; the PC earned $300 by the Welcome to Batam sign (${pc_stop['money']}) and the phone, {moved:.0f} m away at the port, $70 in the "
          f"same minutes: {len(conflicts)} saves were refused because the other device had saved, the phone put the two together {phone_stop['acc']['merged']} time "
          f"and holds ${phone_stop['money']} (wanted ${both}), still in its {phone_stop['ride'] or 'NO VEHICLE'} {stayed:.1f} m from where it stood; the server holds ${kept.get('money')} (version {version}); the PC, opened again, shows "
          f"${pc_title['money']} and Continue puts it {off:.2f} m from the phone's spot in a {pc_back['ride'] or 'NO VEHICLE'} with ${pc_back['money']}")

    # R13: what the server holds and what was said to it
    stored = raw_on_server(pc_token)
    blob = stored.get("blob") or ""
    try:
        json.loads(blob)
        is_json = True
    except ValueError:
        is_json = False
    bodies = [body for log in (pc_log, phone_log) for method, url, body in log if url.startswith(API + "/")]
    saves_sent = [body for log in (pc_log, phone_log) for method, url, body in log if method == "PUT" and url.endswith("/v1/state")]
    plain = code.replace("-", "")
    told = {"the password": sum(PASSWORD2 in body for body in bodies), "the recovery code": sum(code in body or plain in body for body in bodies),
            "the word money": sum('"money"' in body for body in bodies), "a note of the spot": sum('"bAt"' in body for body in bodies),
            "the key of the saves": sum(pc.evaluate("() => NEON.account.state.key") in body for body in bodies)}
    sealed_only = all(re.search(r'"enc":"e2e1"', body) for body in saves_sent)
    # the password is lost: a third device, the code from the first day, a new password
    third, third_log = new_page(browser, 390, 844, init=SYNC_INIT, device_scale_factor=2, is_mobile=True, has_touch=True)
    to_title(third)
    fresh = third.evaluate(LOOK)
    sign_in(third, NAME2, PASSWORD3, "#acc-recover", code=code.lower())
    WHERE[0] = "R13, the recovery to be answered and the save opened"
    third.wait_for_function(SIGNED, timeout=90000 * PATIENCE)
    recovered = third.evaluate(LOOK)
    new_code = third.evaluate("() => document.getElementById('acc-codetext').textContent")
    shot(third, "resume-recovered-phone.png")
    third.tap("#acc-codeok")
    third_bodies = [body for method, url, body in third_log if url.startswith(API + "/")]
    told_third = sum(PASSWORD3 in body or code in body or plain in body or code.lower() in body for body in third_bodies)
    ok = (stored.get("enc") == "e2e1" and len(blob) > 100 and not is_json and '"money"' not in blob and "bAt" not in blob and re.fullmatch(r"[A-Za-z0-9_-]+", blob) is not None
          and len(saves_sent) >= 4 and sealed_only and not any(told.values()) and re.fullmatch(CODE_SHAPE, code) is not None
          and fresh["money"] == 200 and not fresh["cont"] and recovered["acc"]["user"] == NAME2 and recovered["money"] == both and recovered["cont"]
          and re.fullmatch(CODE_SHAPE, new_code) is not None and new_code != code and told_third == 0 and recovered["acc"]["adopted"] >= 1)
    numbers["locked_saves"] = {"kind_on_the_server": stored.get("enc"), "characters_on_the_server": len(blob), "is_json": is_json, "saves_sent": len(saves_sent),
                               "all_sent_locked": sealed_only, "requests_looked_at": len(bodies), "requests_that_showed": told,
                               "recovery": {"cash_before": fresh["money"], "cash_after": recovered["money"], "continue_shown": recovered["cont"],
                                            "new_code_shape_ok": re.fullmatch(CODE_SHAPE, new_code) is not None, "new_code_differs": new_code != code,
                                            "requests_with_the_code_or_the_password": told_third}}
    check(13, "the server cannot read a save, and the recovery code still opens it on a third device", ok,
          f"the server holds {len(blob)} characters of kind {stored.get('enc')!r} that are {'JSON' if is_json else 'no JSON'}; of {len(bodies)} requests by the two devices "
          f"({len(saves_sent)} saves, {'all' if sealed_only else 'NOT all'} locked) " + ", ".join(f"{count} showed {what}" for what, count in told.items())
          + f"; a third device with ${fresh['money']} typed the code in small letters and a new password: signed in as {recovered['acc']['user']!r} with ${recovered['money']} "
          f"(wanted ${both}), Continue {'shown' if recovered['cont'] else 'NOT shown'}, a new code {'shown' if new_code != code and re.fullmatch(CODE_SHAPE, new_code) else 'MISSING'}; "
          f"its {len(third_bodies)} requests carried the code or the password {told_third} times")

    # R14: a new password, set in the game on that third device
    third.tap("#acc-password")
    third.wait_for_timeout(150)
    layout_pass = third.evaluate(LAYOUT)
    shot(third, "resume-password-phone.png")
    third.fill("#acc-oldpass", "not " + PASSWORD3)
    third.fill("#acc-newpass", PASSWORD4)
    third.tap("#acc-passgo")
    WHERE[0] = "R14, the answer to a wrong current password"
    third.wait_for_function("() => !NEON.account.state.busy && /Wrong|network|server|Too many/i.test(document.getElementById('acc-status').textContent)", timeout=90000 * PATIENCE)
    wrong = third.evaluate(LOOK)
    third.fill("#acc-oldpass", PASSWORD3)
    third.tap("#acc-passgo")
    WHERE[0] = "R14, the password to be changed"
    third.wait_for_function("() => !NEON.account.state.busy && /^The password is changed|network|server said|Too many|Signed out/i.test(document.getElementById('acc-status').textContent)", timeout=90000 * PATIENCE)
    changed = third.evaluate(LOOK)
    row_shut = third.evaluate("() => document.getElementById('acc-passrow').getClientRects().length === 0 && document.getElementById('acc-oldpass').value === '' && document.getElementById('acc-newpass').value === ''")
    pass_bodies = [body for method, url, body in third_log if url.endswith("/v1/password")]
    told_pass = sum(PASSWORD3 in body or PASSWORD4 in body for body in pass_bodies)
    third.tap("#acc-close")
    fourth, fourth_log = new_page(browser, init=SYNC_INIT)
    to_title(fourth)
    sign_in(fourth, NAME2, PASSWORD3, "#acc-login")
    WHERE[0] = "R14, the answer to the old password"
    fourth.wait_for_function("() => !NEON.account.state.busy && /Wrong|network|server|Too many/i.test(document.getElementById('acc-status').textContent)", timeout=90000 * PATIENCE)
    old = fourth.evaluate(LOOK)
    fourth.fill("#acc-pass", PASSWORD4)
    fourth.click("#acc-login")
    WHERE[0] = "R14, the sign-in with the new password"
    fourth.wait_for_function(SIGNED, timeout=90000 * PATIENCE)
    newest = fourth.evaluate(LOOK)
    faults = layout_faults(layout_pass)
    shown_rows = [item["id"] for item in layout_pass["items"]]
    ok = (wrong["status"] == "Wrong password. Nothing was changed." and wrong["acc"]["token"] != "" and changed["status"].startswith("The password is changed")
          and changed["acc"]["token"] != "" and row_shut and len(pass_bodies) == 2 and told_pass == 0 and not faults
          and all(name in shown_rows for name in ("acc-password", "acc-oldpass", "acc-newpass", "acc-passgo"))
          and old["status"] == "Wrong name or password." and old["acc"]["token"] == "" and old["money"] == 200
          and newest["acc"]["user"] == NAME2 and newest["money"] == both and newest["cont"])
    numbers["new_password"] = {"wrong_current": wrong["status"], "right_current": changed["status"], "requests": len(pass_bodies), "requests_with_a_password_in_them": told_pass,
                               "dialog_on_the_phone_with_the_row_open": {"faults": faults, "layout": layout_pass}, "old_password": old["status"],
                               "new_password_cash": newest["money"], "new_password_continue": newest["cont"]}
    check(14, "a new password is set in the game: the old one is dead, the new one opens the save", ok,
          f"a wrong current password: {wrong['status']!r}; the right one: {changed['status'][:40]!r}...; {len(pass_bodies)} requests, a password in {told_pass} of them; the dialog with "
          f"the row open on 390 x 844: {'nothing wrong' if not faults else '; '.join(faults[:5])}; on a fourth device the old password: {old['status']!r}, the new one: "
          f"signed in as {newest['acc']['user']!r} with ${newest['money']} (wanted ${both}), Continue {'shown' if newest['cont'] else 'NOT shown'}")
    for page in (pc, phone, third, fourth):
        page.context.close()


# ---------- R11 ----------
class Quiet(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *args):
        pass


def check_app(browser):
    """The folder that is put on the preview address, served here the way a static host serves it."""
    folder = Path(tempfile.mkdtemp(prefix="neon-coast-preview-")) / "site"
    made = subprocess.run([sys.executable, str(ROOT / "tools" / "preview_site.py"), str(folder)], capture_output=True, text=True)
    if made.returncode != 0:
        check(11, "the preview folder as an app", False, f"tools/preview_site.py stopped: {(made.stderr or made.stdout).strip()[:200]}")
        return
    same = (folder / "batam" / "index.html").read_bytes() == GAME.read_bytes()
    server = http.server.ThreadingHTTPServer(("127.0.0.1", 0), functools.partial(Quiet, directory=str(folder)))
    threading.Thread(target=server.serve_forever, daemon=True).start()
    base = f"http://localhost:{server.server_address[1]}/"
    ready = "window.NEON && NEON.batam && NEON.batam.resume && NEON.account && NEON.state === 'title'"
    phone, log = new_page(browser, 390, 844, device_scale_factor=2, is_mobile=True, has_touch=True)
    try:
        WHERE[0] = "R11, the start page to open the Batam map"
        phone.goto(base)
        phone.wait_for_function(ready, timeout=60000 * PATIENCE)
        phone.wait_for_timeout(1200)
        where = phone.evaluate("() => location.pathname + location.hash")
        manifest_url = phone.evaluate("(document.querySelector('link[rel=manifest]') || {}).href || ''")
        manifest = phone.evaluate("(url) => fetch(url).then(r => r.json())", manifest_url) if manifest_url else {}
        sizes = phone.evaluate(
            """(icons) => Promise.all(icons.map(src => new Promise(done => {
                const img = new Image();
                img.onload = () => done(img.naturalWidth + 'x' + img.naturalHeight);
                img.onerror = () => done('missing');
                img.src = src;
            })))""",
            [urllib.parse.urljoin(manifest_url, icon["src"]) for icon in manifest.get("icons", [])] + [urllib.parse.urljoin(base, "batam/icons/apple-touch-icon.png")])
        expected = [icon["sizes"] for icon in manifest.get("icons", [])] + ["180x180"]
        starts_on = urllib.parse.urljoin(manifest_url, manifest.get("start_url", "")) if manifest_url else ""

        WHERE[0] = "R11, the game to start from the web address"
        start(phone, "#btn-new")
        port = phone.evaluate("() => { const m = NEON.batam.map.landmarks.port; return { x: m.x, z: m.z }; }")
        phone.evaluate("(s) => { NEON.batam.carAt(s.x, s.z, 'bike'); NEON.pause(); }", port)
        stop = phone.evaluate(LOOK)

        WHERE[0] = "R11, the service worker to take the page over"
        phone.evaluate("navigator.serviceWorker.ready.then(() => true)")
        phone.wait_for_function("navigator.serviceWorker.controller !== null", timeout=20000 * PATIENCE)
        phone.wait_for_timeout(800)
        phone.context.set_offline(True)
        server.shutdown()

        WHERE[0] = "R11, the address the app starts on to open with the network off"
        phone.goto("about:blank")
        phone.goto(starts_on)
        phone.wait_for_function(ready, timeout=60000 * PATIENCE)
        phone.wait_for_timeout(1200)
        title = phone.evaluate(LOOK)
        start(phone, "#btn-continue")
        back = phone.evaluate(LOOK)
    finally:
        server.shutdown()
    note = stop["note"] or {}
    off = apart(xz(back), (note.get("x", 1e9), note.get("z", 1e9)))
    elsewhere = [url for url in outside(log) if not url.startswith(base)]
    ok = (same and where == "/batam/#batam" and manifest.get("name") == "Neon Coast Batam" and starts_on == base + "batam/#batam"
          and sizes == expected and len(sizes) >= 4 and apart(xz(stop), stop["home"]) >= FAR
          and title["cont"] and says_where(title["contText"], stop) and back["state"] == "play" and back["ride"] == "bike"
          and off <= BACK_WITHIN and not elsewhere)
    numbers["preview_app"] = {"game_is_the_build_byte_for_byte": same, "start_page_opens": where, "app_name": manifest.get("name"), "starts_on": starts_on.replace(base, "/"),
                              "icons": sizes, "button_with_the_network_off": title["contText"], "metres_from_the_spot": round(off, 2), "vehicle": back["ride"],
                              "requests_to_other_addresses": len(elsewhere)}
    check(11, "the preview folder as an app: found, named, and after one visit it opens with the network off and goes on", ok,
          f"the game in the folder is {'the build byte for byte' if same else 'NOT the build'}; the start page opens {where}; the manifest names it {manifest.get('name')!r}, "
          f"starting on {starts_on.replace(base, '/')}, icons {', '.join(sizes)}; with the network off and the server gone that address opens, the button says "
          f"{title['contText']!r} (the map there: {stop['here'] or 'no name'}), Continue puts the phone on a {back['ride'] or 'NO VEHICLE'} {off:.2f} m from where it stopped (limit {BACK_WITHIN:.0f}); "
          f"{len(elsewhere)} requests went to another address")
    phone.context.close()


def main():
    # a line may hold what the game shows (the account button: "name \u2713"); a console or pipe of another
    # code page must print it with a "?" and not stop the check with a UnicodeEncodeError
    for stream in (sys.stdout, sys.stderr):
        if hasattr(stream, "reconfigure"):
            stream.reconfigure(errors="replace")
    print(f"Batam: carrying on where you stopped, and the account, {GAME.stat().st_size / 1024:.0f} KB", flush=True)
    print("every device is " + ("a private window of one browser (NEON_PRIVATE=1)" if PRIVATE else "a browser of its own with a profile on the disk"), flush=True)
    server, why = start_server()
    try:
        with sync_playwright() as pw:
            PLAYWRIGHT[0] = pw
            # the one browser whose private windows the devices were until run 17; now each device starts its own
            browser = pw.chromium.launch(channel="chrome", headless=not WINDOW, args=BASE_ARGS + EXTRA_ARGS) if PRIVATE else None
            good, odd = None, {}
            try:
                good, odd = check_resume(browser)
            except Exception as err:
                check("1 to 5 (stopped)", "going on where you stopped", False, f"{type(err).__name__}: {str(err).splitlines()[0][:300]}")
                tell_open("1 to 5")
            close_open()
            try:
                check_broken(browser, good, odd)
            except Exception as err:
                check("6 (stopped)", "saves that are wrong", False, f"{type(err).__name__}: {str(err).splitlines()[0][:300]}")
                tell_open("6")
            close_open()
            if server is None:
                for number in (7, 8, 9, 10, 12, 13, 14):
                    check(number, "the account", None, why)
            else:
                try:
                    check_account(browser)
                except Exception as err:
                    check("7 to 10 (stopped)", "the account", False, f"while waiting for {WHERE[0] or 'the first page'}: {type(err).__name__}: {str(err).splitlines()[0][:300]}")
                    tell_open("7 to 10")
                close_open()
                try:
                    check_together(browser)
                except Exception as err:
                    check("12 to 14 (stopped)", "two devices at once, locked saves, a new password", False,
                          f"while waiting for {WHERE[0] or 'the first page'}: {type(err).__name__}: {str(err).splitlines()[0][:300]}")
                    tell_open("12 to 14")
                close_open()
            try:
                check_app(browser)
            except Exception as err:
                check("11 (stopped)", "the preview folder as an app", False, f"while waiting for {WHERE[0]}: {type(err).__name__}: {str(err).splitlines()[0][:300]}")
                tell_open("11")
            close_open()
            if browser is not None:
                browser.close()
    finally:
        if server is not None:
            server.kill()
        for folder in profiles:
            shutil.rmtree(folder, ignore_errors=True)

    unique = sorted(set(problems))
    numbers["console"] = unique[:8]
    numbers["devices"] = "private windows of one browser (NEON_PRIVATE=1)" if PRIVATE else f"{len(profiles)} browsers, each with a profile of its own on the disk"
    if unique:
        print("console errors or warnings:", unique[:6], flush=True)
    passed = sum(1 for r in results.values() if r["state"] == "PASS")
    failed = sum(1 for r in results.values() if r["state"] == "FAIL")
    (ROOT / "test" / "batam-resume-result.json").write_text(json.dumps({"results": results, "numbers": numbers}, indent=2, default=str), encoding="utf-8")
    print(f"BATAM RESUME {passed}/{CHECKS} checks" + (f", {failed} failed" if failed else ""), flush=True)
    sys.exit(1 if failed or unique or passed < CHECKS else 0)


if __name__ == "__main__":
    main()
