"""The look test (?look=1) checked in a real browser: one line per check, exit code 0 when all pass.

    python test/look.py

L1  the look layer takes over the buildings of its blocks, and what you can bump into is the same with it on
L2  the red car at the start has a shaped body (thousands of triangles, not a dozen boxes)
L3  a play-through with the look on leaves a clean console: start, get in, drive, a full day of the clock,
    a respray, a wrecked car
L4  the page asks for nothing outside itself with the look on
L5  frame rate with the look on against off, same view, same browser (LOOK_FPS_SHARE, default 0.5 of off)
"""
import json
import os
import sys
from pathlib import Path

from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parent.parent
GAME = Path(sys.argv[1]).resolve() if len(sys.argv) > 1 else ROOT / "NeonCoast.html"
EXTRA_ARGS = os.environ.get("NEON_CHROME_ARGS", "").split()
SHARE = float(os.environ.get("LOOK_FPS_SHARE", "0.5"))
results = []


def check(name, ok, detail=""):
    results.append(bool(ok))
    print(("PASS  " if ok else "FAIL  ") + name + ("   " + str(detail) if detail else ""))


def open_game(browser, look):
    page = browser.new_page(viewport={"width": 1280, "height": 720})
    page.problems = []
    page.asked = []
    page.on("console", lambda m: page.problems.append(f"{m.type}: {m.text}") if m.type in ("error", "warning") else None)
    page.on("pageerror", lambda e: page.problems.append(f"pageerror: {e}"))
    page.on("request", lambda r: page.asked.append(r.url) if not r.url.startswith(("file:", "data:", "blob:")) else None)
    page.goto(GAME.as_uri() + ("?look=1" if look else ""), wait_until="commit")
    page.wait_for_function("() => window.NEON", timeout=180000)
    page.wait_for_timeout(1200)
    page.click("#btn-new")
    page.wait_for_timeout(1500)
    return page


FACTS = """() => {
  const n = NEON;
  const boxes = [];
  for (const row of n.blocks) for (const b of row) for (const x of b.boxes) boxes.push([x.x0, x.x1, x.z0, x.z1, x.h].map((v) => v.toFixed(3)).join(','));
  const red = n.vehicles.find((v) => v.type === 'muscle' && !v.dead);
  let triangles = 0;
  red.mesh.traverse((o) => { if (o.isMesh && o.geometry.index) triangles += o.geometry.index.count / 3; });
  let instances = 0;
  n.scene.traverse((o) => { if (o.isInstancedMesh) instances += o.count; });
  return { boxes: boxes.join('|'), buildings: boxes.length, look: !!red.mesh.userData.look, triangles, instances };
}"""

# the car on the beach road in the blue hour, the camera behind it: the hero view of the first job
VIEW = """() => {
  const n = NEON, p = n.player;
  n.setTime(19.1);
  let car = p.car;
  if (!car) {
    car = n.vehicles.find((v) => v.type === 'muscle' && !v.dead);
    p.x = car.x + 2.2; p.z = car.z;
    n.tryEnterExit();
    car = p.car || car;
  }
  car.x = n.PLACES.pier[0] - 3.2; car.z = n.PLACES.home[1] + 33; car.h = 0;
  car.vx = car.vz = car.vf = 0;
  n.cam.yaw = 0; n.cam.pitch = -0.12; n.cam.dist = 7.5;
  n.cam.lastMouse = performance.now() + 1e7;
}"""

FPS = """() => new Promise((done) => {
  let frames = 0;
  const t0 = performance.now();
  const tick = () => {
    frames++;
    if (performance.now() - t0 >= 4000) done(frames / ((performance.now() - t0) / 1000));
    else requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);
})"""


def run():
    with sync_playwright() as pw:
        browser = pw.chromium.launch(channel="chrome", headless=True, args=[
            "--autoplay-policy=no-user-gesture-required", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist"] + EXTRA_ARGS)
        off = open_game(browser, False)
        on = open_game(browser, True)
        a = off.evaluate(FACTS)
        b = on.evaluate(FACTS)
        check("L1 look buildings stand where the old ones stood",
              a["boxes"] == b["boxes"] and b["instances"] > a["instances"] + 2000,
              f"{b['buildings']} buildings in the city either way; instanced parts {a['instances']} off, {b['instances']} on")
        check("L2 the red car has a shaped body", b["look"] and b["triangles"] > 5000 and not a["look"],
              f"{b['triangles']:.0f} triangles on, {a['triangles']:.0f} off")

        # a play-through with the look on
        on.evaluate(VIEW)
        on.wait_for_timeout(800)
        on.keyboard.down("w")
        on.wait_for_timeout(2500)
        on.keyboard.up("w")
        moved = on.evaluate("() => Math.hypot(NEON.player.car.vx, NEON.player.car.vz)")
        for hour in (21, 0.5, 4, 6.5, 9, 12, 15, 17.4, 19.2):
            on.evaluate("(h) => NEON.setTime(h)", hour)
            on.wait_for_timeout(350)
        on.evaluate("""() => { const n = NEON, car = n.player.car; n.addMoney(5000); n.setWanted(2);
          car.vx = car.vz = car.vf = 0; car.x = n.PLACES.garage[0]; car.z = n.PLACES.garage[1]; n.interact && n.interact(); }""")
        on.wait_for_timeout(700)
        on.evaluate("""() => { const n = NEON; const other = n.addVehicle('muscle', n.player.car.x + 9, n.player.car.z, 0, null, '#3d2a6e');
          n.damageVehicle(other, 9999); }""")
        on.wait_for_timeout(1500)
        check("L3 a play-through with the look on leaves a clean console", not on.problems and moved > 3,
              f"{len(on.problems)} problems, the car reached {moved:.1f} m/s" + ("; " + " | ".join(on.problems[:4]) if on.problems else ""))
        check("L4 the page asks for nothing outside itself", not on.asked, f"{len(on.asked)} requests")

        resprayed = on.evaluate("() => NEON.wanted.stars === 0")
        print(f"      (respray taken: {resprayed})")
        off.close()
        on.close()

        # frame rate: the same view, one game open at a time, each measured twice
        rates = {"off": [], "on": []}
        for _ in range(2):
            for name in ("off", "on"):
                page = open_game(browser, name == "on")
                page.evaluate(VIEW)
                page.wait_for_timeout(3000)
                page.evaluate(VIEW)
                rates[name].append(page.evaluate(FPS))
                page.close()
        f_off = max(rates["off"])
        f_on = max(rates["on"])
        check(f"L5 frame rate with the look on is at least {SHARE:.0%} of off", f_on >= f_off * SHARE,
              f"{f_on:.0f} on, {f_off:.0f} off ({f_on / f_off:.0%}); runs {json.dumps({k: [round(v) for v in vs] for k, vs in rates.items()})}")
        browser.close()
    print(f"LOOK {sum(results)}/{len(results)}")
    return 0 if all(results) else 1


if __name__ == "__main__":
    sys.exit(run())
