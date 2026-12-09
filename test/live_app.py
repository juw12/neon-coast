"""The Batam app as it is on the internet: the preview address and the sync server, in two browser engines.

Every other suite opens the game from this folder and talks to a sync server on the same computer. This one
opens the address a player would type, in real Chrome and in WebKit (the engine of Safari and of every
browser on an iPhone; Playwright's build of it on a Mac, not an iPhone), and uses the server that is live.
It makes one account with a name nobody has, and deletes it before it ends.

    python test/live_app.py                 needs: pip install playwright, Chrome, playwright install webkit

L1  the address serves this commit's game and opens the Batam map
L2  Chrome: an account is made; the server holds a save it cannot read; nothing goes anywhere else
L3  Chrome: play, pause, open the page again: Continue puts the player back
L4  WebKit as an iPhone: signs in to the same account, Continue at the PC's spot with its cash, frames are drawn
L5  WebKit plays on and pauses; Chrome, opened again, goes on from there
L6  Chrome as an Android phone: when the browser offers to install, the Install button shows and asks once
L7  Chrome as an Android phone: after one visit the app opens with the network off and goes on
L8  WebKit as an iPhone: the same with the network off
L9  the account is deleted: the old session and the password are refused

It is not part of a pull request's run: the live server lets one address make five accounts an hour.
What it does not show: an iPhone or an Android phone in a hand, the browser's own install prompt, a person.
"""
import hashlib
import json
import math
import os
import re
import sys
import time
import urllib.error
import urllib.parse
import urllib.request
from pathlib import Path

from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parent.parent
GAME = ROOT / "NeonCoast.html"
SHOTS = ROOT / "test" / "shots"
SITE = os.environ.get("NEON_LIVE_SITE", "https://neon-coast-batam.pages.dev/")
API = os.environ.get("NEON_LIVE_API", "https://neon-coast-sync.juwenmondial.workers.dev")
BASE_ARGS = ["--autoplay-policy=no-user-gesture-required", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist"]
AGENT = "neon-coast-live-check (github.com/juw12/neon-coast test/live_app.py)"

BACK_WITHIN = 3.0             # metres between where the player stopped and where he is put back
FAR = 1000.0                  # metres from the ferry terminal that count as "somewhere else"
FINGER = 44.0                 # points
FRAMES = 10                   # frames in 1.5 s, at least: the page draws
CHECKS = 9

NAME = "live-check-" + format(int(time.time() * 1000), "x")
PASSWORD = "live wasd " + format(int(time.time() * 7919) % 10**8, "08d")
CODE_SHAPE = r"([A-Z2-9]{4}-){3}[A-Z2-9]{4}"

READY = "window.NEON && NEON.batam && NEON.batam.resume && NEON.account && NEON.state === 'title'"
SIGNED = "() => { const a = NEON.account.state; return !!a.token && !a.busy && !a.pulling && !a.pushing; }"
SYNCED = "(n) => { const a = NEON.account.state; return !!a.token && !a.busy && !a.pulling && !a.pushing && !a.dirty && a.pushes > n; }"
LOOK = """() => {
    const p = NEON.player, car = p.car, a = NEON.account.state;
    const el = (id) => document.getElementById(id);
    const shown = (id) => !!el(id) && el(id).getClientRects().length > 0 && getComputedStyle(el(id)).visibility !== 'hidden';
    let stored = null;
    try { stored = JSON.parse(localStorage.getItem('neon-coast-batam-v1') || 'null'); } catch (err) { stored = null; }
    return {
        state: NEON.state, x: car ? car.x : p.x, z: car ? car.z : p.z, ride: car ? car.type : '', money: NEON.save.money,
        home: [NEON.batam.home.x, NEON.batam.home.z],
        cont: shown('btn-continue'), contText: el('btn-continue').textContent, accText: el('btn-account').textContent,
        install: shown('btn-install'), installHigh: shown('btn-install') ? el('btn-install').getBoundingClientRect().height : 0,
        note: stored && stored.bAt !== undefined ? stored.bAt : null,
        acc: { user: a.user, token: a.token, pushes: a.pushes, adopted: a.adopted, merged: a.merged, note: a.note },
        status: el('acc-status').textContent, touch: !!(NEON.touch && NEON.touch.on),
        worker: 'serviceWorker' in navigator, where: location.pathname + location.hash,
    };
}"""
MARKS = "() => { const m = NEON.batam.map.landmarks, out = {}; for (const k in m) out[k] = { x: m[k].x, z: m[k].z }; return out; }"
DRAWN = "() => new Promise(done => { let n = 0; const t0 = performance.now(); const tick = () => { n++; performance.now() - t0 < 1500 ? requestAnimationFrame(tick) : done(n); }; requestAnimationFrame(tick); })"

results = {}
numbers = {"site": SITE, "server": API, "account": NAME}
problems = []
touch_pages = set()
WHERE = [""]


def check(number, name, state, detail=""):
    """state: True, False or None (not run)."""
    word = "NOT RUN" if state is None else "PASS" if state else "FAIL"
    results[number] = {"name": name, "state": word, "detail": detail}
    print(f"{word:<8}L{number}. {name}   {detail}", flush=True)


def apart(a, b):
    return math.hypot(a[0] - b[0], a[1] - b[1])


def xz(thing):
    return (thing.get("x", 1e9), thing.get("z", 1e9))


def call(method, path, token=None, body=None):
    """One request to the live server from outside a browser. Returns the status and what it answered."""
    headers = {"User-Agent": AGENT}
    if token:
        headers["Authorization"] = "Bearer " + token
    data = None
    if body is not None:
        headers["Content-Type"] = "application/json"
        data = json.dumps(body).encode("utf-8")
    request = urllib.request.Request(API + path, data=data, headers=headers, method=method)
    try:
        with urllib.request.urlopen(request, timeout=20) as answer:
            return answer.status, json.loads(answer.read() or b"{}")
    except urllib.error.HTTPError as err:
        try:
            return err.code, json.loads(err.read() or b"{}")
        except ValueError:
            return err.code, {}


def new_page(browser, label, **context_options):
    context = browser.new_context(**context_options)
    context.set_default_timeout(30000)
    context.set_default_navigation_timeout(60000)
    page = context.new_page()
    log = []

    def said(message):
        if message.type != "error":
            return
        text = f"{label} console.error: {message.text}"[:300]
        if "Failed to load resource" not in text:           # the network is switched off on purpose in L7 and L8
            problems.append(text)

    page.on("console", said)
    page.on("pageerror", lambda err: problems.append(f"{label} pageerror: {err}"[:300]))
    page.on("request", lambda request: log.append((request.method, request.url, request.post_data or "")))
    if context_options.get("has_touch"):
        touch_pages.add(page)
    return page, log


def to_title(page, url=None):
    if url:
        page.goto(url)
        page.wait_for_url(re.compile(r"/batam/"), timeout=60000)       # the address itself only points at the game
    else:
        page.reload()
    page.wait_for_function(READY, timeout=90000)
    page.wait_for_function("!NEON.account.state.pulling", timeout=30000)
    if page in touch_pages:
        page.wait_for_timeout(1200)


def press(page, selector):
    if page in touch_pages:
        page.tap(selector)
    else:
        page.click(selector)


def start(page, selector):
    press(page, selector)
    page.wait_for_function("NEON.state === 'play'", timeout=30000)


def frames(page):
    best = 0
    for _ in range(5):                         # the first seconds compile shaders
        page.wait_for_timeout(1500)
        best = max(best, page.evaluate(DRAWN))
        if best >= FRAMES:
            break
    return best


def shot(page, name):
    try:
        SHOTS.mkdir(parents=True, exist_ok=True)
        page.screenshot(path=str(SHOTS / name), timeout=15000)
    except Exception as err:                    # a picture is for the reader, never for a check
        print(f"        (no picture {name}: {type(err).__name__})", flush=True)


def elsewhere(log):
    """Requests that went to an address that is neither the preview nor the sync server."""
    return [url for _, url, _ in log if url.startswith("http") and not url.startswith(SITE) and not url.startswith(API + "/")]


def offline_start(page, starts_on, stop):
    """One visit has been made. The network goes; the address the app starts on is opened again."""
    page.evaluate("navigator.serviceWorker.ready.then(() => true)")
    page.wait_for_function("navigator.serviceWorker.controller !== null", timeout=30000)
    page.wait_for_timeout(1500)
    page.context.set_offline(True)
    try:
        page.goto("about:blank")
        page.goto(starts_on)
        page.wait_for_function(READY, timeout=90000)
        page.wait_for_function("!NEON.account.state.pulling", timeout=30000)
        page.wait_for_timeout(1200)
        title = page.evaluate(LOOK)
        start(page, "#btn-continue")
        back = page.evaluate(LOOK)
        drawn = frames(page)
    finally:
        page.context.set_offline(False)
    off = apart(xz(back), xz(stop["note"] or {}))
    return title, back, off, drawn


def main():
    built = GAME.read_bytes()
    print(f"The Batam app where it is live: {SITE} and {API}; this commit's game is {len(built):,} bytes", flush=True)
    account = {"token": "", "key": "", "deleted": False}
    with sync_playwright() as pw:
        chrome = pw.chromium.launch(channel="chrome", headless=True, args=BASE_ARGS)
        try:
            safari = pw.webkit.launch()
        except Exception as err:
            safari = None
            numbers["webkit"] = "not started: " + str(err).splitlines()[0][:160]
        try:
            live(pw, chrome, safari, built, account)
        except Exception as err:
            check("(stopped)", "the live check", False, f"while waiting for {WHERE[0] or 'the first page'}: {type(err).__name__}: {str(err).splitlines()[0][:300]}")
        finally:
            tidy(account)
            chrome.close()
            if safari:
                safari.close()

    unique = sorted(set(problems))
    numbers["console"] = unique[:8]
    if unique:
        print("console errors:", unique[:6], flush=True)
    passed = sum(1 for r in results.values() if r["state"] == "PASS")
    failed = sum(1 for r in results.values() if r["state"] == "FAIL")
    not_run = sum(1 for r in results.values() if r["state"] == "NOT RUN")
    (ROOT / "test" / "live-app-result.json").write_text(json.dumps({"results": results, "numbers": numbers}, indent=2, default=str), encoding="utf-8")
    print(f"LIVE APP {passed}/{CHECKS} checks" + (f", {failed} failed" if failed else "") + (f", {not_run} not run" if not_run else ""), flush=True)
    # a check that could not be run says so in the line above; only a check that ran and failed stops the job
    sys.exit(1 if failed or unique or passed + not_run < CHECKS else 0)


def tidy(account):
    """The account must not stay on the live server, whatever happened above."""
    if account["deleted"] or not account["key"]:
        numbers["account_left_on_the_server"] = False if account["deleted"] else "none was made"
        return
    status, answer = call("POST", "/v1/login", body={"username": NAME, "authKey": account["key"], "device": "live check, tidying"})
    token = answer.get("token") or account["token"]
    gone, _ = call("DELETE", "/v1/account", token=token, body={"authKey": account["key"]})
    numbers["account_left_on_the_server"] = gone != 200
    print(f"        tidying: the account {NAME} was {'deleted' if gone == 200 else 'NOT deleted (the server said ' + str(gone) + ')'}", flush=True)


def live(pw, chrome, safari, built, account):
    # ---------- L1: the address ----------
    WHERE[0] = "L1, the game at the address"
    request = urllib.request.Request(urllib.parse.urljoin(SITE, "batam/"), headers={"User-Agent": AGENT})
    with urllib.request.urlopen(request, timeout=60) as answer:
        served = answer.read()
    same = served == built
    pc, pc_log = new_page(chrome, "chrome", viewport={"width": 1280, "height": 720})
    WHERE[0] = "L1, the address to open the Batam map"
    began = time.time()
    to_title(pc, SITE)
    opened_in = time.time() - began
    first = pc.evaluate(LOOK)
    asked_first = [url for _, url, _ in pc_log if url.startswith(API)]
    numbers["address"] = {"served_bytes": len(served), "built_bytes": len(built), "served_sha256": hashlib.sha256(served).hexdigest()[:16],
                          "built_sha256": hashlib.sha256(built).hexdigest()[:16], "opens": first["where"], "seconds_to_the_title": round(opened_in, 1),
                          "requests_to_the_sync_server_before_signing_in": len(asked_first)}
    check(1, "the address serves this commit's game and opens the Batam map",
          same and first["where"] == "/batam/#batam" and not first["cont"] and not asked_first,
          f"{len(served):,} bytes served, {len(built):,} built here ({'the same byte for byte' if same else 'NOT THE SAME'}); {SITE} opens {first['where']} "
          f"in {opened_in:.1f} s; {len(asked_first)} requests to the sync server before anyone signed in")

    # ---------- L2: an account, in Chrome ----------
    WHERE[0] = "L2, the account dialog"
    pc.click("#btn-account")
    pc.wait_for_timeout(200)
    pc.fill("#acc-name", NAME)
    pc.fill("#acc-pass", PASSWORD)
    account["key"] = pc.evaluate("([name, password]) => NEON.account.derive(name, password)", [NAME, PASSWORD])
    pc.click("#acc-signup")
    WHERE[0] = "L2, the live server to answer the sign-up and take the save"
    began = time.time()
    pc.wait_for_function(SYNCED, arg=0, timeout=90000)
    signed_in = time.time() - began
    signed = pc.evaluate(LOOK)
    account["token"] = signed["acc"]["token"]
    code = pc.evaluate("document.getElementById('acc-codetext').textContent")
    shot(pc, "live-chrome-account.png")
    status, stored = call("GET", "/v1/state", token=account["token"])
    blob = stored.get("blob") or ""
    readable = blob.lstrip().startswith("{") or '"money"' in blob or "bAt" in blob
    leaked = [url for _, url, body in pc_log if PASSWORD in url or PASSWORD in body or PASSWORD.replace(" ", "%20") in url]
    other = elsewhere(pc_log)
    numbers["sign_up"] = {"seconds": round(signed_in, 1), "recovery_code_shape_ok": re.fullmatch(CODE_SHAPE, code) is not None, "server_status": status,
                          "kind_on_the_server": stored.get("enc"), "characters_on_the_server": len(blob), "readable_on_the_server": readable,
                          "requests_with_the_password_in_them": len(leaked), "requests_to_other_addresses": other[:5], "button": signed["accText"]}
    check(2, "Chrome: an account is made on the live server, which holds a save it cannot read",
          signed["acc"]["user"] == NAME and re.fullmatch(CODE_SHAPE, code) is not None and status == 200 and stored.get("enc") == "e2e1"
          and len(blob) > 100 and not readable and not leaked and not other and signed["accText"] == NAME + " \u2713",
          f"signed up as {NAME!r} in {signed_in:.1f} s; recovery code {'of the right shape' if re.fullmatch(CODE_SHAPE, code) else 'WRONG'}; the server answers {status} and holds "
          f"{len(blob)} characters of kind {stored.get('enc')!r} ({'READABLE' if readable else 'no JSON, no cash, no spot in them'}); the password is in {len(leaked)} requests; "
          f"{len(other)} requests went to another address; the button says {signed['accText']!r}")
    pc.click("#acc-codeok")
    pc.click("#acc-close")

    # ---------- L3: play, pause, Continue ----------
    WHERE[0] = "L3, a new game to start"
    start(pc, "#btn-new")
    marks = pc.evaluate(MARKS)
    count = pc.evaluate("(s) => { NEON.batam.carAt(s.x, s.z, 'bike'); NEON.addMoney(321); const n = NEON.account.state.pushes; NEON.pause(); return n; }", marks["port"])
    WHERE[0] = "L3, the save to reach the live server after a pause"
    began = time.time()
    pc.wait_for_function(SYNCED, arg=count, timeout=60000)
    sent_in = time.time() - began
    pc_stop = pc.evaluate(LOOK)
    WHERE[0] = "L3, the page to open again"
    to_title(pc)
    pc_title = pc.evaluate(LOOK)
    start(pc, "#btn-continue")
    pc_back = pc.evaluate(LOOK)
    pc_drawn = frames(pc)
    shot(pc, "live-chrome-continue.png")
    pc.evaluate("NEON.pause()")
    # the seconds of play above moved the note; what the account holds now is what the next device is put on
    pc.wait_for_timeout(400)
    WHERE[0] = "L3, the second pause to reach the live server"
    pc.wait_for_function("() => { const a = NEON.account.state; return !a.busy && !a.pulling && !a.pushing && !a.dirty; }", timeout=60000)
    pc_last = pc.evaluate(LOOK)
    cash = pc_stop["money"]
    off = apart(xz(pc_back), xz(pc_stop["note"] or {}))
    from_start = apart(xz(pc_stop), pc_stop["home"])
    rolled = apart(xz(pc_last["note"] or {}), xz(pc_stop["note"] or {}))
    numbers["chrome_continue"] = {"seconds_from_pause_to_saved": round(sent_in, 1), "button": pc_title["contText"], "metres_from_the_spot": round(off, 2),
                                  "metres_from_the_start": round(from_start), "vehicle": pc_back["ride"], "cash": pc_back["money"], "frames_in_1.5_s": pc_drawn,
                                  "metres_the_note_moved_in_the_seconds_of_play_after": round(rolled, 2)}
    check(3, "Chrome: play, pause, open the page again: Continue puts the player back",
          from_start >= FAR and pc_title["cont"] and pc_title["contText"].startswith("Continue \u00b7 ") and pc_back["ride"] == "bike"
          and off <= BACK_WITHIN and pc_back["money"] == pc_stop["money"] == 521 and pc_drawn >= FRAMES,
          f"stopped {from_start:.0f} m from the start (at least {FAR:.0f}); the save reached the server {sent_in:.1f} s after the pause; opened again the button says "
          f"{pc_title['contText']!r}; Continue puts the player on a {pc_back['ride'] or 'NO VEHICLE'} {off:.2f} m from where he stopped (limit {BACK_WITHIN:.0f}) "
          f"with ${pc_back['money']}; {pc_drawn} frames in 1.5 s")

    # ---------- L4: WebKit, as an iPhone ----------
    if safari is None:
        for number, name in ((4, "WebKit as an iPhone signs in"), (5, "WebKit plays on; Chrome goes on from there"), (8, "WebKit with the network off")):
            check(number, name, None, numbers["webkit"])
        iphone = None
    else:
        WHERE[0] = "L4, WebKit to open the address"
        iphone, iphone_log = new_page(safari, "webkit", **pw.devices["iPhone 13"])
        to_title(iphone, SITE)
        fresh = iphone.evaluate(LOOK)
        iphone.tap("#btn-account")
        iphone.wait_for_timeout(300)
        iphone.fill("#acc-name", NAME)
        iphone.fill("#acc-pass", PASSWORD)
        iphone.tap("#acc-login")
        WHERE[0] = "L4, WebKit to be signed in and to open the save"
        began = time.time()
        iphone.wait_for_function(SIGNED, timeout=90000)
        in_after = time.time() - began
        shot(iphone, "live-webkit-account.png")
        iphone.tap("#acc-close")
        iphone_title = iphone.evaluate(LOOK)
        shot(iphone, "live-webkit-title.png")
        WHERE[0] = "L4, WebKit to go on from the PC's spot"
        start(iphone, "#btn-continue")
        iphone_back = iphone.evaluate(LOOK)
        iphone_drawn = frames(iphone)
        shot(iphone, "live-webkit-continue.png")
        off = apart(xz(iphone_back), xz(pc_last["note"] or {}))
        off_first = apart(xz(iphone_back), xz(pc_stop["note"] or {}))
        other = elsewhere(iphone_log)
        numbers["webkit_signs_in"] = {"engine": safari.version, "touch": fresh["touch"], "seconds_to_sign_in": round(in_after, 1), "button": iphone_title["contText"],
                                      "cash": iphone_back["money"], "metres_from_the_pc_spot": round(off, 2), "metres_from_the_pc_first_pause": round(off_first, 2),
                                      "vehicle": iphone_back["ride"],
                                      "frames_in_1.5_s": iphone_drawn, "requests_to_other_addresses": other[:5], "status": iphone_title["status"]}
        check(4, "WebKit as an iPhone: signs in to the same account, Continue at the PC's spot with its cash, frames are drawn",
              fresh["touch"] and not fresh["cont"] and iphone_title["cont"] and iphone_title["money"] == pc_stop["money"] and iphone_title["accText"] == NAME + " \u2713"
              and iphone_back["ride"] == "bike" and off <= BACK_WITHIN and iphone_drawn >= FRAMES and not other,
              f"WebKit {safari.version}, touch {'on' if fresh['touch'] else 'OFF'}; before: Continue {'SHOWN' if fresh['cont'] else 'not shown'}; signed in {in_after:.1f} s later, the "
              f"button says {iphone_title['contText']!r}, cash ${iphone_title['money']} (the PC: ${pc_stop['money']}); Continue puts it on a {iphone_back['ride'] or 'NO VEHICLE'} "
              f"{off:.2f} m from where the PC last stopped (limit {BACK_WITHIN:.0f}; the PC's note had moved {rolled:.2f} m in its seconds of play after Continue); "
              f"{iphone_drawn} frames in 1.5 s; {len(other)} requests went to another address")

        # ---------- L5: WebKit plays on, Chrome goes on from there ----------
        count = iphone.evaluate("(s) => { NEON.batam.carAt(s.x, s.z, 'sedan'); NEON.addMoney(50); const n = NEON.account.state.pushes; NEON.pause(); return n; }", marks["welcome"])
        WHERE[0] = "L5, WebKit's save to reach the live server"
        iphone.wait_for_function(SYNCED, arg=count, timeout=60000)
        iphone_stop = iphone.evaluate(LOOK)
        WHERE[0] = "L5, Chrome to open again and fetch the newer save"
        to_title(pc)
        pc_title = pc.evaluate(LOOK)
        start(pc, "#btn-continue")
        pc_back = pc.evaluate(LOOK)
        pc.evaluate("NEON.pause()")
        cash = iphone_stop["money"]
        off = apart(xz(pc_back), xz(iphone_stop["note"] or {}))
        numbers["chrome_after_webkit"] = {"button": pc_title["contText"], "cash": pc_back["money"], "vehicle": pc_back["ride"], "metres_from_the_webkit_spot": round(off, 2)}
        check(5, "WebKit plays on and pauses; Chrome, opened again, goes on from there",
              apart(xz(iphone_stop), xz(pc_stop)) >= FAR and pc_title["cont"] and pc_back["money"] == iphone_stop["money"] == 571 and pc_back["ride"] == "sedan" and off <= BACK_WITHIN,
              f"WebKit drove a sedan to the Welcome to Batam sign {apart(xz(iphone_stop), xz(pc_stop)):.0f} m away and earned $50; Chrome opened again says {pc_title['contText']!r}, has "
              f"${pc_back['money']} (WebKit: ${iphone_stop['money']}) and is put on a {pc_back['ride'] or 'NO VEHICLE'} {off:.2f} m from WebKit's spot (limit {BACK_WITHIN:.0f})")

    # ---------- L6 and L7: Chrome as an Android phone, not signed in ----------
    WHERE[0] = "L6, Chrome as a phone to open the address"
    android, android_log = new_page(chrome, "chrome-phone", **pw.devices["Pixel 7"])
    to_title(android, SITE)
    before = android.evaluate(LOOK)
    manifest_url = android.evaluate("(document.querySelector('link[rel=manifest]') || {}).href || ''")
    manifest = android.evaluate("(url) => fetch(url).then(r => r.json())", manifest_url) if manifest_url else {}
    starts_on = urllib.parse.urljoin(manifest_url, manifest.get("start_url", "")) if manifest_url else ""
    sizes = android.evaluate(
        """(icons) => Promise.all(icons.map(src => new Promise(done => {
            const img = new Image();
            img.onload = () => done(img.naturalWidth + 'x' + img.naturalHeight);
            img.onerror = () => done('missing');
            img.src = src;
        })))""",
        [urllib.parse.urljoin(manifest_url, icon["src"]) for icon in manifest.get("icons", [])])
    expected = [icon["sizes"] for icon in manifest.get("icons", [])]
    said = "not asked"
    try:                                        # what Chrome itself says about installing this page; told, not judged
        errors = android.context.new_cdp_session(android).send("Page.getInstallabilityErrors").get("installabilityErrors", [])
        said = [item.get("errorId") for item in errors]
    except Exception as err:
        said = "could not ask: " + type(err).__name__
    prevented = android.evaluate(
        """() => {
            const offer = new Event('beforeinstallprompt', { cancelable: true });
            window.__asked = 0;
            offer.prompt = () => { window.__asked += 1; return Promise.resolve(); };
            window.dispatchEvent(offer);
            return offer.defaultPrevented;
        }""")
    android.wait_for_timeout(200)
    offered = android.evaluate(LOOK)
    shot(android, "live-chrome-phone-install.png")
    if offered["install"]:
        android.tap("#btn-install")
        android.wait_for_timeout(200)
    asked = android.evaluate("window.__asked")
    after = android.evaluate(LOOK)
    numbers["install"] = {"app_name": manifest.get("name"), "display": manifest.get("display"), "starts_on": starts_on, "icons": sizes,
                          "button_before_the_offer": before["install"], "button_after_the_offer": offered["install"], "button_points_high": round(offered["installHigh"], 1),
                          "times_the_browser_was_asked": asked, "button_after_the_tap": after["install"], "chrome_says_about_installing": said,
                          "the_offer_here": "made by the check, not by Chrome: a browser without a window offers nothing"}
    check(6, "Chrome as an Android phone: when the browser offers to install, the Install button shows and asks once",
          manifest.get("name") == "Neon Coast Batam" and starts_on == urllib.parse.urljoin(SITE, "batam/#batam") and sizes == expected and len(sizes) >= 3
          and prevented and offered["install"] and offered["installHigh"] >= FINGER - 0.5 and asked == 1 and not after["install"],
          f"the manifest names it {manifest.get('name')!r}, {manifest.get('display')}, starting on {starts_on}, icons {', '.join(sizes)}; before an offer the button is "
          f"{'SHOWN' if before['install'] else 'hidden'}; with an offer (made by this check) it is {'shown' if offered['install'] else 'HIDDEN'}, {offered['installHigh']:.0f} points high; "
          f"a tap asked the browser {asked} time(s) and the button is {'STILL THERE' if after['install'] else 'gone'}; Chrome's own word on installing: {said}")

    WHERE[0] = "L7, Chrome as a phone to start a game"
    start(android, "#btn-new")
    android.evaluate("(s) => { NEON.batam.carAt(s.x, s.z, 'bike'); NEON.pause(); }", marks["port"])
    android_stop = android.evaluate(LOOK)
    WHERE[0] = "L7, Chrome as a phone to open with the network off"
    title, back, off, drawn = offline_start(android, starts_on, android_stop)
    numbers["chrome_offline"] = {"button": title["contText"], "metres_from_the_spot": round(off, 2), "vehicle": back["ride"], "frames_in_1.5_s": drawn}
    check(7, "Chrome as an Android phone: after one visit the app opens with the network off and goes on",
          title["cont"] and back["state"] == "play" and back["ride"] == "bike" and off <= BACK_WITHIN and drawn >= FRAMES and not elsewhere(android_log),
          f"with the network off {starts_on} opens, the button says {title['contText']!r}, Continue puts the phone on a {back['ride'] or 'NO VEHICLE'} {off:.2f} m from where "
          f"it stopped (limit {BACK_WITHIN:.0f}); {drawn} frames in 1.5 s; {len(elsewhere(android_log))} requests went to another address")
    android.context.close()

    # ---------- L8: WebKit with the network off ----------
    if iphone is not None:
        look = iphone.evaluate(LOOK)
        if not look["worker"]:
            check(8, "WebKit as an iPhone: the app opens with the network off", None, "this build of WebKit has no service workers; Safari on an iPhone has them")
        else:
            WHERE[0] = "L8, WebKit to open with the network off"
            title, back, off, drawn = offline_start(iphone, starts_on, iphone_stop)
            shot(iphone, "live-webkit-offline.png")
            numbers["webkit_offline"] = {"button": title["contText"], "metres_from_the_spot": round(off, 2), "vehicle": back["ride"], "frames_in_1.5_s": drawn,
                                         "cash": back["money"], "still_signed_in": title["accText"]}
            check(8, "WebKit as an iPhone: the app opens with the network off and goes on, still signed in",
                  title["cont"] and back["state"] == "play" and back["ride"] == "sedan" and off <= BACK_WITHIN and back["money"] == 571 and drawn >= FRAMES
                  and title["accText"].startswith(NAME),
                  f"with the network off the button says {title['contText']!r} and the account button {title['accText']!r}; Continue puts it on a {back['ride'] or 'NO VEHICLE'} "
                  f"{off:.2f} m from where it stopped (limit {BACK_WITHIN:.0f}) with ${back['money']}; {drawn} frames in 1.5 s")
        iphone.context.close()

    # ---------- L9: the account goes ----------
    WHERE[0] = "L9, the account to be deleted from the dialog"
    to_title(pc)
    pc.click("#btn-account")
    pc.wait_for_timeout(200)
    pc.click("#acc-delete")
    pc.fill("#acc-delpass", PASSWORD)
    pc.click("#acc-delgo")
    pc.wait_for_function("() => { const a = NEON.account.state; return !a.token && !a.busy; }", timeout=60000)
    gone = pc.evaluate(LOOK)
    old_session, _ = call("GET", "/v1/state", token=account["token"])
    old_password, _ = call("POST", "/v1/login", body={"username": NAME, "authKey": account["key"]})
    account["deleted"] = old_session == 401 and old_password == 401
    numbers["deleted"] = {"status": gone["status"], "old_session": old_session, "old_password": old_password, "cash_still_on_the_device": gone["money"]}
    check(9, "the account is deleted from the dialog: the old session and the password are refused, the device keeps its save",
          account["deleted"] and gone["money"] == cash and "deleted" in gone["status"],
          f"the dialog says {gone['status']!r}; the old session gets {old_session}, the password {old_password} (401 is refused); the device still has ${gone['money']}")
    pc.context.close()


if __name__ == "__main__":
    main()
