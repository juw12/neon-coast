"""Pictures for the look test: the same views with the look layer off and on.

    python test/look_shots.py            # writes test/shots/look-<view>-off.png and -on.png
    LOOK_ONLY=on python test/look_shots.py

The views are the first job's drive: the start kerb at dusk, the beach road towards the Sol Wheel
in the blue hour, the red car from the side at night, and a hotel front across the street.
"""
import os
import sys
from pathlib import Path

from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parent.parent
OUT = Path(os.environ.get("LOOK_OUT", ROOT / "test" / "shots"))
ONLY = os.environ.get("LOOK_ONLY", "")
VIEWS_ONLY = [name for name in os.environ.get("LOOK_VIEWS", "").split(",") if name]
EXTRA_ARGS = os.environ.get("NEON_CHROME_ARGS", "").split()

# each view: time of day, the car (x, z, heading) or None for on foot, camera yaw / pitch / distance
SETUP = """(view) => {
  const n = NEON, p = n.player;
  n.setTime(view.tod);
  let car = p.car;
  if (view.car && !car) {
    car = n.vehicles.find((v) => v.type === 'muscle' && !v.dead);
    p.x = car.x + 2.2; p.z = car.z;
    n.tryEnterExit();
    car = p.car || car;
  }
  if (view.car) {
    car.x = view.car[0]; car.z = view.car[1]; car.h = view.car[2];
    car.vx = car.vz = car.vf = 0;
    p.x = car.x; p.z = car.z;
  } else if (view.foot) {
    p.x = view.foot[0]; p.z = view.foot[1]; p.h = view.foot[2];
  }
  n.cam.yaw = view.yaw; n.cam.pitch = view.pitch; n.cam.dist = view.dist;
  n.cam.lastMouse = performance.now() + 1e7;      // hold the camera where it was put
  for (const v of n.vehicles.slice()) {
    if (v !== car && Math.hypot(v.x - p.x, v.z - p.z) < (view.clear || 0)) n.removeVehicle(v);
  }
}"""


def views(page):
    road9, road10, z5, z7 = page.evaluate("""() => {
      const P = NEON.PLACES; return [P.home[0] - 12.6, P.pier[0], P.home[1] - 12.6, P.pier[1]]; }""")
    return [
        dict(name="start", tod=17.5, foot=None, car=None, yaw=3.34, pitch=-0.18, dist=5),
        dict(name="beach-road", tod=19.1, car=[road10 - 3.2, z5 + 46, 0.0], yaw=0.0, pitch=-0.12, dist=7.5, clear=14),
        dict(name="car-night", tod=21.5, car=[road10 - 3.2, z5 + 96, 0.0], yaw=-1.15, pitch=-0.1, dist=6.2, clear=18),
        dict(name="hotel-front", tod=20.2, car=[road10 + 3.2, z5 + 128, 0.0], yaw=-1.75, pitch=0.2, dist=9, clear=22),
        dict(name="hotel-dusk", tod=18.6, car=[road10 + 3.2, z5 + 52, 0.0], yaw=-1.3, pitch=0.12, dist=8, clear=22),
        dict(name="day", tod=11.0, car=[road10 - 3.2, z5 + 60, 0.0], yaw=0.35, pitch=-0.12, dist=7.0, clear=14),
        dict(name="car-front", tod=18.7, car=[road10 - 3.2, z5 + 70, 0.0], yaw=2.45, pitch=-0.2, dist=4.6, clear=16),
        dict(name="car-rear", tod=19.4, car=[road10 - 3.2, z5 + 110, 0.0], yaw=0.62, pitch=-0.16, dist=4.4, clear=16),
        dict(name="car-side-day", tod=15.5, car=[road10 - 3.2, z5 + 60, 0.0], yaw=1.5708, pitch=-0.1, dist=5.2, clear=16),
    ]


def run():
    OUT.mkdir(parents=True, exist_ok=True)
    with sync_playwright() as pw:
        browser = pw.chromium.launch(channel="chrome", headless=True, args=[
            "--autoplay-policy=no-user-gesture-required", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist"] + EXTRA_ARGS)
        for mode in ("off", "on"):
            if ONLY and ONLY != mode:
                continue
            page = browser.new_page(viewport={"width": 1280, "height": 720})
            problems = []
            page.on("console", lambda m: problems.append(m.text) if m.type in ("error", "warning") else None)
            page.on("pageerror", lambda e: problems.append("PAGE ERROR " + str(e)))
            page.goto((ROOT / "NeonCoast.html").as_uri() + ("?look=1" if mode == "on" else ""), wait_until="commit")
            page.wait_for_function("() => window.NEON", timeout=120000)     # a busy computer builds the city slowly
            page.wait_for_timeout(1500)
            page.click("#btn-new")
            page.wait_for_timeout(1200)
            for view in views(page):
                if VIEWS_ONLY and view["name"] not in VIEWS_ONLY:
                    continue
                page.evaluate(SETUP, view)
                page.wait_for_timeout(1500)
                page.evaluate(SETUP, view)
                page.wait_for_timeout(700)
                page.screenshot(path=str(OUT / f"look-{view['name']}-{mode}.png"))
            fps = page.evaluate("""() => new Promise((done) => { let n = 0; const t0 = performance.now();
              const tick = () => { n++; if (performance.now() - t0 > 3000) done(n / 3); else requestAnimationFrame(tick); };
              requestAnimationFrame(tick); })""")
            print(f"look {mode}: {fps:.0f} frames a second in the last view; console problems: {len(problems)}")
            for text in problems[:12]:
                print("   ", text[:300])
            page.close()
        browser.close()


if __name__ == "__main__":
    sys.exit(run())
