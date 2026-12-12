"""The Android app on an emulator, driven through the web view's own debugging door:
    python smoke_android.py debug.apk [release.apk] [folder for the report]

The debug build is installed and started twice. The first start must reach the Batam map from the app's own files
(no network is needed for that), start a game and draw it; the second must find what the first one saved. The
script reads the page as the desktop app's self-test does (address, user agent, whether signing in can work,
pictures a second, and how much of the game's own picture is lit) and writes android-smoke.json and screenshots. If a release build is given it is then
installed in the debug build's place and must come to the front as well (a release build has no debugging
door, so that start is judged by the system's word and a screenshot).
An emulator on a GitHub computer draws without a graphics chip: the rate it reports says the game runs, not how fast
a phone is.
"""
import json
import re
import subprocess
import sys
import time
import urllib.request
from pathlib import Path

import websocket          # pip install websocket-client

PACKAGE = "io.github.juw12.neoncoast.batam"
PORT = 9222

# How much of the game's own picture is lit, read in the page right after the game drew a frame (the screen's
# picture can have the system's windows over it). 48 x 48 samples; "lit" is the share brighter than a night sky.
PICTURE = """new Promise((done) => {
    const canvas = document.querySelector('canvas');
    const small = document.createElement('canvas'); small.width = small.height = 48;
    const g = small.getContext('2d', { willReadFrequently: true });
    const gl = canvas.getContext('webgl2') || canvas.getContext('webgl');
    let tries = 0;
    const read = () => {
      g.drawImage(canvas, 0, 0, 48, 48);
      const data = g.getImageData(0, 0, 48, 48).data;
      let sum = 0, lit = 0, corner = 0, cornerCount = 0;
      for (let i = 0; i < data.length; i += 4) {
        const light = 0.2126 * data[i] + 0.7152 * data[i + 1] + 0.0722 * data[i + 2];
        sum += light; if (light > 28) lit++;
      }
      const share = lit / (data.length / 4);
      if (share < 0.02 && ++tries < 4) return requestAnimationFrame(read);
      done({ mean: Math.round(sum / (data.length / 4)), lit: Math.round(share * 1000) / 1000,
        webgl2: typeof WebGL2RenderingContext !== 'undefined' && gl instanceof WebGL2RenderingContext,
        maxSamples: gl && gl.MAX_SAMPLES ? gl.getParameter(gl.MAX_SAMPLES) : null, glError: gl ? gl.getError() : null,
        glow: NEON.gfx.glow, ratio: NEON.gfx.ratio });
    };
    requestAnimationFrame(read);
    setTimeout(() => done({ fault: 'no frame in 40 s' }), 40000);
})"""


def adb(*args, binary=False, timeout=180):
    done = subprocess.run(["adb", *args], capture_output=True, timeout=timeout)
    return done.stdout if binary else done.stdout.decode("utf-8", "replace").strip()


class Page:
    def __init__(self):
        deadline = time.time() + 120
        pid = ""
        while not pid and time.time() < deadline:
            pid = adb("shell", "pidof", PACKAGE).split()[0:1]
            pid = pid[0] if pid else ""
            time.sleep(1)
        if not pid:
            sys.exit("the app is not running")
        adb("forward", f"tcp:{PORT}", f"localabstract:webview_devtools_remote_{pid}")
        target = None
        while target is None and time.time() < deadline:
            try:
                with urllib.request.urlopen(f"http://127.0.0.1:{PORT}/json", timeout=5) as reply:
                    pages = json.load(reply)
                target = next((page for page in pages if page.get("type") == "page" and "localhost" in page.get("url", "")), None)
            except OSError:
                target = None
            if target is None:
                time.sleep(2)
        if target is None:
            sys.exit("the web view showed no page of the app within two minutes")
        self.socket = websocket.create_connection(target["webSocketDebuggerUrl"], timeout=120, suppress_origin=True)
        self.count = 0

    def js(self, code):
        self.count += 1
        self.socket.send(json.dumps({"id": self.count, "method": "Runtime.evaluate",
                                     "params": {"expression": code, "awaitPromise": True, "returnByValue": True}}))
        while True:
            answer = json.loads(self.socket.recv())
            if answer.get("id") == self.count:
                break
        result = answer.get("result", {})
        if "exceptionDetails" in result:
            raise RuntimeError(json.dumps(result["exceptionDetails"])[:400])
        return result.get("result", {}).get("value")

    def until(self, code, what, limit):
        started = time.time()
        while True:
            try:
                if self.js(code):
                    return
            except (RuntimeError, websocket.WebSocketException):
                pass
            if time.time() - started > limit:
                raise TimeoutError(f"waited {limit} s for {what}")
            time.sleep(1)

    def close(self):
        self.socket.close()
        adb("forward", "--remove", f"tcp:{PORT}")


def start():
    adb("shell", "am", "start", "-W", "-n", f"{PACKAGE}/.MainActivity")


def in_front():
    return PACKAGE in adb("shell", "dumpsys", "activity", "activities")


def one_start(out, number, play):
    start()
    page = Page()
    seen = {"start": number}
    t0 = time.time()
    try:
        page.until("!!(window.NEON && NEON.state === 'title' && NEON.batam && NEON.batam.phys)", "the title screen", 420)
        seen["loadSeconds"] = round(time.time() - t0, 1)
        seen["atStart"] = page.js("""(() => {
            // the game's own drawing context: a second one, on a canvas of its own (300 x 150), is the likely reason the emulator
            // then drew the game into a corner of that size only
            const own = document.querySelector('canvas');
            const gl = own.getContext('webgl2') || own.getContext('webgl');
            const ext = gl && gl.getExtension('WEBGL_debug_renderer_info');
            return { address: location.href, agent: navigator.userAgent, secure: isSecureContext, cryptoForSignIn: !!(window.crypto && crypto.subtle),
              stored: Object.keys(localStorage).sort(), installNoteHidden: document.getElementById('installnote').classList.contains('hidden'),
              buttons: [...document.querySelectorAll('button')].filter((b) => b.offsetParent).map((b) => b.id || b.textContent.trim()).slice(0, 30),
              map: NEON.batam ? 'batam' : 'city', says: (document.querySelector('#title .tag') || {}).textContent || '', drawnBy: gl ? gl.getParameter(ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER) : null,
              window: [innerWidth, innerHeight, devicePixelRatio], finger: matchMedia('(pointer: coarse)').matches };
        })()""")
        time.sleep(8)          # the emulator paints a picture or two a second: let the screen catch up with the page
        (out / f"android-title-{number}.png").write_bytes(adb("exec-out", "screencap", "-p", binary=True))
        if play:
            page.js("document.getElementById('btn-new').click()")
            page.until("NEON.state === 'play'", "the game to start", 240)
            time.sleep(15)
            seen["play"] = page.js("""new Promise((done) => {
                let frames = 0; const t0 = performance.now();
                const say = () => { const canvas = document.querySelector('canvas');
                  done({ rate: frames / ((performance.now() - t0) / 1000), state: NEON.state, vehicles: NEON.vehicles.length, people: NEON.peds.length,
                    drawnAt: canvas ? [canvas.width, canvas.height] : null, gfx: { ratio: NEON.gfx.ratio, shadows: NEON.gfx.shadows, glow: NEON.gfx.glow } }); };
                const tick = () => { frames++; performance.now() - t0 < 5000 ? requestAnimationFrame(tick) : say(); };
                requestAnimationFrame(tick);
                setTimeout(say, 30000);
            })""")
            (out / "android-play.png").write_bytes(adb("exec-out", "screencap", "-p", binary=True))
            seen["picture"] = page.js(PICTURE)
            if seen["picture"].get("lit", 0) < 0.1:
                # a dark picture: is it the glow's drawing (a 4-sample target and three passes) or the game? Ask again without it
                try:
                    page.js("[...document.querySelectorAll('.settings button')].find((b) => b.textContent.trim() === 'Fast').click()")
                    time.sleep(6)
                    seen["pictureWithoutGlow"] = page.js(PICTURE)
                except (RuntimeError, OSError, websocket.WebSocketException) as error:
                    seen["pictureWithoutGlow"] = {"fault": str(error)[:200]}
                    raise
                finally:
                    (out / "android-play-fast.png").write_bytes(adb("exec-out", "screencap", "-p", binary=True))
            seen["storedWhilePlaying"] = page.js("Object.keys(localStorage).sort()")
            # as a player leaving the app: another screen comes in front and the page is told it is hidden
            # (not the home screen: the emulator's launcher stopped answering under the load of the first try)
            adb("shell", "am", "start", "-W", "-a", "android.settings.SETTINGS")
            time.sleep(4)
            seen["atEnd"] = {"stored": page.js("Object.keys(localStorage).sort()"), "hidden": page.js("document.hidden")}
    except (TimeoutError, RuntimeError, OSError, websocket.WebSocketException) as error:
        seen["fault"] = str(error)[:400]
        # what was there instead: the screen, the page's own word, the last the web view said
        (out / f"android-fault-{number}.png").write_bytes(adb("exec-out", "screencap", "-p", binary=True))
        try:
            page.socket.settimeout(20)
            seen["instead"] = page.js("({ address: location.href, ready: document.readyState, game: window.NEON ? NEON.state : 'no game', "
                                      "batam: !!(window.NEON && NEON.batam), phys: !!(window.NEON && NEON.batam && NEON.batam.phys), hidden: document.hidden })")
        except Exception as second:                      # noqa: BLE001 - the page may be gone altogether
            seen["instead"] = "the page did not answer: " + str(second)[:200]
        said = [line for line in adb("logcat", "-d", "-v", "brief").splitlines() if re.search(r"chromium|Capacitor|ActivityManager.*neoncoast|ANR|Fatal", line)]
        seen["log"] = said[-40:]
    finally:
        page.close()
        adb("shell", "am", "force-stop", PACKAGE)
        time.sleep(2)
    return seen


def main():
    debug = sys.argv[1]
    release = sys.argv[2] if len(sys.argv) > 2 else ""
    out = Path(sys.argv[3] if len(sys.argv) > 3 else ".").resolve()
    out.mkdir(parents=True, exist_ok=True)
    report = {"at": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()), "android": adb("shell", "getprop", "ro.build.version.release"),
              "webview": adb("shell", "dumpsys", "webviewupdate")[:600], "faults": []}
    adb("shell", "settings", "put", "secure", "immersive_mode_confirmations", "confirmed")     # no "Viewing full screen" hint over the screenshots
    print(adb("install", "-r", debug))
    first = one_start(out, 1, True)
    second = one_start(out, 2, False)
    report["first"], report["second"] = first, second

    faults = report["faults"]
    for seen in (first, second):
        if seen.get("fault"):
            faults.append(f"start {seen['start']}: {seen['fault']}")
    at = first.get("atStart") or {}
    if at:
        if not at["address"].startswith("https://localhost/batam/index.html"):
            faults.append("the game was not opened from the app's own files: " + at["address"])
        if " NeonCoastApp/" not in at["agent"] or not at["installNoteHidden"]:
            faults.append("the game does not know it runs inside the app")
        if not (at["secure"] and at["cryptoForSignIn"]):
            faults.append("signing in cannot work here")
        if at["map"] != "batam":
            faults.append("the app did not open on the Batam map")
    for seen in (first, second):
        if seen.get("atStart") and "Batam" not in seen["atStart"].get("says", ""):
            faults.append(f"start {seen['start']}: the title screen does not speak of Batam: {seen['atStart'].get('says', '')[:80]!r}")
        if at["stored"]:
            faults.append("the first start was not a new player")
    play = first.get("play") or {}
    if not (play.get("state") == "play" and play.get("rate", 0) >= 1 and play.get("vehicles", 0) > 0):
        faults.append(f"no game was drawn: {play}")
    picture = first.get("picture") or {}
    if picture.get("lit", 0) < 0.1:
        faults.append(f"the game's picture is dark: {picture}, without the glow: {first.get('pictureWithoutGlow')}")
    kept = sorted(set((first.get("atEnd") or {}).get("stored", [])) & set((second.get("atStart") or {}).get("stored", [])))
    report["kept"] = kept
    if not kept:
        faults.append("the second start found nothing the first had saved")
    if "btn-continue" not in (second.get("atStart") or {}).get("buttons", []):
        faults.append("the second start does not offer to carry on")

    if release:
        adb("uninstall", PACKAGE)
        report["releaseInstall"] = adb("install", release)
        start()
        time.sleep(45)
        (out / "android-release.png").write_bytes(adb("exec-out", "screencap", "-p", binary=True))
        report["releaseInFront"] = in_front()
        if "Success" not in report["releaseInstall"] or not report["releaseInFront"]:
            faults.append("the release build did not install and come to the front")

    report["ok"] = not faults
    (out / "android-smoke.json").write_text(json.dumps(report, indent=2) + "\n", encoding="utf-8")
    print(json.dumps(report, indent=2))
    if faults:
        sys.exit("FAILED: " + "; ".join(faults))
    print(f"PASS: map after {first.get('loadSeconds')} s, {play.get('rate', 0):.1f} pictures a second on the emulator, saved and found again: {kept}")


if __name__ == "__main__":
    main()
