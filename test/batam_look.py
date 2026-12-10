"""The higher level of detail on the Batam map (on there; ?look=0#batam is without it), checked in real Chrome: python test/batam_look.py

Gates K1 to K10. The built game runs at its own pace; the checks only seat the player in a car at the start
(NEON.batam.carAt), turn the camera and set the clock. Pictures go to test/shots/batam/look-*.png.

K1  with ?look=0 the island is as it was: no sky light on the materials, the car at the start is boxes; and a
    phone (a finger for a pointer) gets it that way without asking
K2  without anything in the address the island has the sky as a light source and nothing of the city's beach
    strip (no wet road, no hotel fronts, no extra lamps)
K3  each of the seven kinds of car has a shaped body there: thousands of triangles, the size of its kind,
    four wheels, a shell that leans, paint that can be changed, a light bar on the patrol car
K4  the shaped car rolls under the island's vehicle model, and a full day of the clock passes over it: the
    glass of the buildings mirrors the sky by day and not at midnight
K5  nothing logged as an error or warning with the look on, and nothing asked for outside the page
K6  frame rate with the look on against off: same place, same view, traffic as it comes, in a browser with
    the frame cap off (BATAM_LOOK_FPS_SHARE of off, default 0.5)
K7  the street is dressed with the look on and not without it: lamps along the roads around the start, trees
    with a round crown, coconut palms; the lamps throw light after dark (nine in the evening) and none at noon
K8  the houses near the car have depth with the look on and not without it: windows that are openings with
    the pane set back, eaves with roof courses, at least one square of houses swapped for its detailed mesh
K9  kerbs, limbs and paint with the look on and not without it: kerb stones along the streets, trees whose
    trunk divides into limbs, houses near the car with a painted band
K10 a sky, a cabin and curtains with the look on and not without it: heaped clouds round the horizon, seats
    and a steering wheel behind the glass of every kind of car that was built, curtains in the windows of the
    houses near the car

Settings (environment): NEON_WINDOW, NEON_CHROME_ARGS, NEON_PATIENCE as in the other Batam suites.
"""
import json
import os
import sys
from pathlib import Path

from playwright.sync_api import sync_playwright

WINDOW = os.environ.get("NEON_WINDOW") == "1"
EXTRA_ARGS = os.environ.get("NEON_CHROME_ARGS", "").split()
PATIENCE = float(os.environ.get("NEON_PATIENCE", "1"))
SHARE = float(os.environ.get("BATAM_LOOK_FPS_SHARE", "0.5"))
BASE_ARGS = ["--autoplay-policy=no-user-gesture-required", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist"]
UNCAPPED = ["--disable-gpu-vsync", "--disable-frame-rate-limit"]
ROOT = Path(__file__).resolve().parent.parent
GAME = ROOT / "NeonCoast.html"
SHOTS = ROOT / "test" / "shots" / "batam"
WAIT = int(150_000 * PATIENCE)
KINDS = ["sedan", "taxi", "police", "sports", "muscle", "pickup", "van"]

rows = {}
facts = {}


def gate(number, name, ok, detail):
    rows[number] = {"name": name, "state": "PASS" if ok else "FAIL", "detail": detail}
    print(f"{'PASS' if ok else 'FAIL'} K{number} {name}: {detail}", flush=True)


def open_batam(browser, look, phone=False):
    if phone:
        page = browser.new_page(viewport={"width": 844, "height": 390}, has_touch=True, is_mobile=True, device_scale_factor=2)
    else:
        page = browser.new_page(viewport={"width": 1280, "height": 720})
    page.problems = []
    page.asked = []
    page.on("console", lambda m: page.problems.append(f"console.{m.type}: {m.text}"[:300]) if m.type in ("error", "warning") else None)
    page.on("pageerror", lambda e: page.problems.append(f"pageerror: {e}"[:300]))
    page.on("request", lambda r: page.asked.append(r.url[:200]) if not r.url.startswith(("file:", "data:", "blob:")) else None)
    page.goto(GAME.as_uri() + ("" if look or phone else "?look=0") + "#batam")
    page.wait_for_function("window.NEON && NEON.batam && NEON.batam.phys && NEON.state === 'title'", timeout=WAIT)
    if phone:
        return page
    page.click("#btn-new")
    page.wait_for_function("NEON.state === 'play'", timeout=WAIT)
    page.wait_for_timeout(4000)                # the squares of the island around the start come in
    return page


SEAT = """(kind) => {
  const old = NEON.player.car;
  const at = NEON.batam.carAt(NEON.player.x, NEON.player.z, kind);
  if (old) NEON.removeVehicle(old);
  NEON.batam.phys.clear();
  return at;
}"""

# what the picture of the player's car is made of
CAR = """() => {
  const v = NEON.player.car;
  if (!v) return null;
  const u = v.mesh.userData;
  let triangles = 0, meshes = 0, finite = true;
  const lo = [1e9, 1e9, 1e9], hi = [-1e9, -1e9, -1e9];
  u.shell.updateWorldMatrix(true, true);
  const inv = v.mesh.matrixWorld.clone().invert();
  u.shell.traverse((o) => {
    if (!o.isMesh) return;
    meshes++;
    const g = o.geometry;
    triangles += (g.index ? g.index.count : g.attributes.position.count) / 3;
    const p = g.attributes.position;
    const m = inv.clone().multiply(o.matrixWorld).elements;
    for (let k = 0; k < p.count; k++) {
      const x = p.getX(k), y = p.getY(k), z = p.getZ(k);
      const q = [m[0] * x + m[4] * y + m[8] * z + m[12], m[1] * x + m[5] * y + m[9] * z + m[13], m[2] * x + m[6] * y + m[10] * z + m[14]];
      for (let a = 0; a < 3; a++) {
        if (!Number.isFinite(q[a])) finite = false;
        lo[a] = Math.min(lo[a], q[a]);
        hi[a] = Math.max(hi[a], q[a]);
      }
    }
  });
  const r = NEON.batam.phys.read();
  return { kind: v.type, look: !!u.look, triangles: Math.round(triangles), meshes, finite,
    size: [hi[0] - lo[0], hi[1], hi[2] - lo[2]].map((n) => +n.toFixed(2)), len: v.t.len, wid: v.t.wid,
    wheels: u.wheels.length, painted: u.painted.length, bar: u.bar ? u.bar.length : 0,
    paint: u.painted[0].material.type, lean: r.lean, y: r.y, ground: r.ground };
}"""

# the camera a quarter of the way round the car, held there
AIM = """(turn) => {
  const v = NEON.player.car;
  NEON.cam.yaw = v.h + turn;
  NEON.cam.pitch = -0.16;
  NEON.cam.lastMouse = performance.now() + 60000;
}"""

FPS = """(seconds) => new Promise((done) => {
  let frames = 0;
  const from = performance.now();
  const tick = () => {
    frames++;
    if (performance.now() - from < seconds * 1000) requestAnimationFrame(tick);
    else done({ fps: frames / ((performance.now() - from) / 1000), vehicles: NEON.vehicles.length });
  };
  requestAnimationFrame(tick);
})"""


# pictures for the judge, no gate reads them: the player on foot beside the car with a motorbike next to it
JUDGE_FOOT = """() => {
  const v = NEON.player.car;
  window.judgeHeading = v.h;
  NEON.tryEnterExit();
  // a parked motorbike on the far side of the player from the car, a step ahead
  const p = NEON.player;
  const side = (p.x - v.x) * Math.cos(v.h) - (p.z - v.z) * Math.sin(v.h) >= 0 ? 1 : -1;
  NEON.addVehicle('bike', p.x + side * Math.cos(v.h) * 1.5 + Math.sin(v.h) * 0.9, p.z - side * Math.sin(v.h) * 1.5 + Math.cos(v.h) * 0.9, v.h, null, '#c8102e');
}"""
# the player on a motorbike, on the road nearest
JUDGE_RIDE = """() => {
  const at = NEON.batam.carAt(NEON.player.x, NEON.player.z, 'bike');
  NEON.batam.phys.clear();
  return at;
}"""
# a road through trees: of 80 points on the roads, the one with the most woodland 14 and 28 m to its sides
JUDGE_WOOD = """() => {
  let best = null;
  for (const p of NEON.batam.sample(80, 11)) {
    let wood = 0;
    for (const r of [14, 28]) {
      for (let k = 0; k < 12; k++) {
        const a = (k / 12) * Math.PI * 2;
        if (NEON.batam.green(p[0] + Math.cos(a) * r, p[1] + Math.sin(a) * r) > 200) wood++;
      }
    }
    if (!best || wood > best.wood) best = { x: Math.round(p[0]), z: Math.round(p[1]), wood };
  }
  NEON.batam.carAt(best.x, best.z, 'sedan');
  NEON.batam.phys.clear();
  return best;
}"""
AIM_FOOT = """(turn) => {
  NEON.cam.yaw = window.judgeHeading + turn;
  NEON.cam.pitch = -0.1;
  NEON.cam.lastMouse = performance.now() + 60000;
}"""
# the greenest of 80 points on the roads, by the land-use map: a road under trees
JUDGE_GREEN = """() => {
  let best = null;
  for (const p of NEON.batam.sample(80, 11)) {
    const green = NEON.batam.green(p[0], p[1]);
    if (!best || green > best.green) best = { x: Math.round(p[0]), z: Math.round(p[1]), green };
  }
  NEON.batam.carAt(best.x, best.z, 'sedan');
  NEON.batam.phys.clear();
  return best;
}"""


def picture(page, name, turn):
    page.evaluate(AIM, turn)
    page.wait_for_timeout(700)
    page.screenshot(path=str(SHOTS / name))


def main():
    print(f"Batam, the look, {GAME.stat().st_size / 1024:.0f} KB", flush=True)
    SHOTS.mkdir(parents=True, exist_ok=True)
    with sync_playwright() as pw:
        browser = pw.chromium.launch(channel="chrome", headless=not WINDOW, args=BASE_ARGS + EXTRA_ARGS)

        # ---- K1: the look off
        page = open_batam(browser, look=False)
        page.evaluate(SEAT, "sedan")
        page.wait_for_timeout(1500)
        off = page.evaluate("NEON.LOOK.read()")
        car_off = page.evaluate(CAR)
        picture(page, "look-off.png", 2.45)
        dress_off = page.evaluate("NEON.batam.view.dress")
        logged = len(set(page.problems))
        page.close()
        page = open_batam(browser, look=True, phone=True)
        phone = page.evaluate("NEON.LOOK.read()")
        gate(1, "off with ?look=0, and on a phone", not off["on"] and not off["sky"] and not off["glass"] and not off["grain"] and not car_off["look"] and car_off["triangles"] < 1000 and not logged
             and not off["shapes"] and not off["trees"] and not off["parapets"] and not off["awnings"]
             and not off["shops"] and not off["doors"] and not off["sills"]
             and not off["towers"] and off["ground_dots"] == 1 and not off["road_grain"]
             and not phone["on"] and not phone["sky"] and not phone["glass"] and not phone["grain"],
             f"?look=0: on {off['on']}, sky light {off['sky']}, glass that mirrors {off['glass']}, rounded shapes {off['shapes']}, trees with a crown {off['trees']}, "
             f"parapets {off['parapets']}, awnings {off['awnings']}, shop fronts of the look {off['shops']}, house doors {off['doors']}, house windows {off['sills']}, tall walls of the look {off['towers']}, ground painted at {off['ground_dots']} dot a metre, the Tidal at the start: {car_off['triangles']} triangles in {car_off['meshes']} parts, "
             f"{logged} lines logged; a phone, nothing in the address: on {phone['on']}, sky light {phone['sky']}")
        facts["off"] = {"read": off, "car": car_off, "phone": phone}
        page.close()

        # ---- K2: the look on
        page = open_batam(browser, look=True)
        on = page.evaluate("NEON.LOOK.read()")
        dress_on = page.evaluate("NEON.batam.view.dress")
        gate(2, "on, nothing in the address", on["on"] and on["island"] and on["sky"] and on["glass"] and on["grain"] and not on["mirror"] and on["fronts"] == 0 and on["lights"] == 0
             and on["shapes"] >= 4 and on["trees"] + on["parapets"] + on["awnings"] > 0 and on["shops"] == 8
             and on["towers"] > 0 and on["ground_dots"] == 2 and on["road_grain"],
             f"on {on['on']}, island {on['island']}, sky light {on['sky']}, glass that mirrors {on['glass']}, grain in the ground {on['grain']}, wet road {on['mirror']}, hotel fronts {on['fronts']}, extra lamps {on['lights']}, "
             f"rounded shapes a person is made of {on['shapes']}, round the start: trees with a crown {on['trees']}, roofs with a parapet {on['parapets']}, awnings {on['awnings']}, tall walls with corners, courses or piers {on['towers']}, "
             f"ground painted at {on['ground_dots']} dots a metre, grain in the road {on['road_grain']}")
        facts["on"] = on

        # ---- K3: the seven kinds
        cars = {}
        bad = []
        for kind in KINDS:
            page.evaluate(SEAT, kind)
            page.wait_for_timeout(1200)
            c = page.evaluate(CAR)
            cars[kind] = c
            fits = (c["look"] and c["finite"] and c["triangles"] > 5000 and c["wheels"] == 4 and c["painted"] >= 1
                    and c["len"] - 0.1 <= c["size"][2] <= c["len"] + 0.25 and c["wid"] - 0.25 <= c["size"][0] <= c["wid"] + 0.5
                    and 1.0 <= c["size"][1] <= 2.3 and c["paint"] == "MeshPhysicalMaterial" and abs(c["lean"]) < 0.2
                    and (c["bar"] == 2) == (kind == "police"))
            if not fits:
                bad.append(kind)
            picture(page, f"look-{kind}.png", 2.45)
            if kind in ("sedan", "pickup"):
                picture(page, f"look-{kind}-rear.png", -0.6)
        facts["cars"] = cars
        gate(3, "seven shaped kinds", not bad and listed(page) >= set(KINDS),
             "; ".join(f"{k} {c['triangles']} tri, {c['size'][2]} x {c['size'][0]} x {c['size'][1]} m" for k, c in cars.items())
             + (f"; wrong: {', '.join(bad)}" if bad else ""))

        # ---- K4: it rolls, and a day passes
        page.evaluate(SEAT, "sedan")
        page.wait_for_timeout(800)
        before = page.evaluate("NEON.batam.phys.read()")
        page.evaluate("() => { const r = NEON.batam.phys.read(); NEON.batam.phys.put(r.x, r.z, r.h, 12, 0); }")
        page.wait_for_timeout(2500)
        after = page.evaluate("NEON.batam.phys.read()")
        moved = ((after["x"] - before["x"]) ** 2 + (after["z"] - before["z"]) ** 2) ** 0.5
        hours = []
        mirror = {}
        lamp_light = {}
        for hour in (6, 9, 12, 15, 18, 19.5, 21, 0, 3):
            page.evaluate("(h) => NEON.setTime(h)", hour)
            page.wait_for_timeout(450)
            read = page.evaluate("NEON.LOOK.read()")
            hours.append(read["sky"])
            mirror[hour] = read["mirror_share"]
            lamp_light[hour] = page.evaluate("NEON.batam.view.glow")
            if hour == 12:
                picture(page, "look-noon.png", 2.45)
            if hour == 21:
                picture(page, "look-night.png", 2.45)
            if hour == 18:
                picture(page, "look-dusk.png", 2.45)
        page.evaluate("NEON.setTime(10)")
        page.wait_for_timeout(600)
        still = page.evaluate(CAR)
        facts["mirror"] = mirror
        gate(4, "rolls, and a day passes", moved > 5 and all(hours) and still["finite"] and all(isinstance(after[k], (int, float)) for k in ("x", "z", "h", "lean"))
             and mirror[12] > 0.5 and mirror[0] < 0.05,
             f"set off at 12 m/s: {moved:.1f} m in 2.5 s, lean {after['lean']:.3f}; sky light at {len(hours)} hours of the day: {sum(hours)} of {len(hours)}; "
             f"how much of a pane is mirror: {mirror[12]} at noon, {mirror[18]} at six in the evening, {mirror[0]} at midnight")

        # ---- pictures for the judge (hone/rubric-batam-look.md); K5 below still counts what they log
        page.evaluate(JUDGE_FOOT)
        page.wait_for_timeout(1800)
        for name, turn in (("look-judge-foot.png", 2.6), ("look-judge-foot-front.png", 0.4)):
            page.evaluate(AIM_FOOT, turn)
            page.wait_for_timeout(900)
            page.screenshot(path=str(SHOTS / name))
        page.evaluate(JUDGE_RIDE)
        page.wait_for_timeout(1500)
        picture(page, "look-judge-bike.png", 2.45)
        picture(page, "look-judge-bike-rear.png", -0.6)
        facts["judge_green"] = page.evaluate(JUDGE_GREEN)
        page.wait_for_timeout(5000)                # the squares around the new spot come in
        picture(page, "look-judge-trees.png", 2.45)
        picture(page, "look-judge-trees-ahead.png", 0)
        page.evaluate("NEON.setTime(18)")
        page.wait_for_timeout(600)
        picture(page, "look-judge-trees-dusk.png", 0.7)
        page.evaluate("NEON.setTime(10)")
        facts["judge_wood"] = page.evaluate(JUDGE_WOOD)
        page.wait_for_timeout(5000)
        picture(page, "look-judge-wood.png", 2.45)
        picture(page, "look-judge-wood-ahead.png", 0)
        facts["built"] = page.evaluate("NEON.LOOK.read()")
        print(f"pictures for the judge: on foot and on a motorbike at the start, at {facts['judge_green']} and at {facts['judge_wood']}; "
              f"built so far: {facts['built'].get('trees', 0)} trees with a crown, {facts['built'].get('parapets', 0)} roofs with a parapet, "
              f"{facts['built'].get('awnings', 0)} awnings, {facts['built'].get('doors', 0)} house doors, {facts['built'].get('sills', 0)} house windows, "
              f"{facts['built'].get('shops', 0)} shop fronts on the sheet, {facts['built'].get('shapes', 0)} rounded shapes", flush=True)
        # ---- K7: lamps, round trees and palms; light after dark
        facts["dress"] = {"off": dress_off, "on": dress_on, "lamp_light": lamp_light}
        gate(7, "the street is dressed", dress_on["lamps"] > 0 and dress_on["crowns"] > 0 and dress_on["palms"] > 0
             and not any(dress_off.values()) and lamp_light[21] > 0.3 and lamp_light[12] == 0,
             f"around the start with the look on: {dress_on['lamps']} street lamps, {dress_on['crowns']} trees with a round crown, {dress_on['palms']} palms; "
             f"with ?look=0: {dress_off['lamps']}, {dress_off['crowns']}, {dress_off['palms']}; lamp light {lamp_light[12]} at noon, {lamp_light[18]} at six in the evening, {lamp_light[21]} at nine")

        # ---- K8: the houses near the car are modelled, not pictures
        built = facts["built"]
        gate(8, "houses near the car have depth", built.get("reveals", 0) > 0 and built.get("eaves", 0) > 0 and not off.get("reveals", 0) and not off.get("eaves", 0),
             f"with the look on: {built.get('reveals', 0)} windows that are openings, {built.get('eaves', 0)} roof slopes with eaves and courses, "
             f"{built.get('coolers', 0)} air conditioner boxes, {built.get('canopies', 0)} concrete canopies over shop fronts; "
             f"with ?look=0: {off.get('reveals', 0)} openings, {off.get('eaves', 0)} eaves")

        # ---- K9: kerb stones, trees with limbs, houses with a painted band
        new_parts = ("kerbs", "limbs", "bands")
        gate(9, "kerb stones, limbs, painted bands", all(built.get(part, 0) > 0 for part in new_parts) and not any(off.get(part, 0) for part in new_parts),
             f"with the look on: {built.get('kerbs', 0)} lengths of kerb stone, {built.get('limbs', 0)} limbs under the leaves, "
             f"{built.get('bands', 0)} house walls with a painted band; "
             f"with ?look=0: {off.get('kerbs', 0)}, {off.get('limbs', 0)}, {off.get('bands', 0)}")

        # ---- K10: clouds, a cabin behind the glass of a car, curtains in the windows of the houses
        round_12 = ("clouds", "cabins", "curtains")
        gate(10, "clouds, cabins, curtains", all(built.get(part, 0) > 0 for part in round_12) and not any(off.get(part, 0) for part in round_12),
             f"with the look on: {built.get('clouds', 0)} heaped clouds round the horizon, {built.get('cabins', 0)} kinds of car with seats and a wheel behind the glass, "
             f"{built.get('curtains', 0)} windows with curtains or a blind; "
             f"with ?look=0: {off.get('clouds', 0)}, {off.get('cabins', 0)}, {off.get('curtains', 0)}")

        # ---- K5: a clean console, nothing from outside
        unique = sorted(set(page.problems))
        gate(5, "clean console, nothing from outside", not unique and not page.asked,
             f"{len(unique)} lines logged, {len(page.asked)} requests outside the page" + ("".join(f" | {p}" for p in unique[:4])) + ("".join(f" | {u}" for u in page.asked[:3])))
        facts["console"] = unique[:8]
        page.close()
        browser.close()

        # ---- K6: what it costs, with the frame cap off
        fast = pw.chromium.launch(channel="chrome", headless=not WINDOW, args=BASE_ARGS + UNCAPPED)
        rates = {}
        for look in (False, True, False, True):
            page = open_batam(fast, look)
            page.evaluate("(kind) => NEON.batam.carAt(NEON.player.x, NEON.player.z, kind)", "sedan")
            page.evaluate(AIM, 0)
            page.wait_for_timeout(6000)        # traffic arrives
            r = page.evaluate(FPS, 6)
            rates.setdefault(look, []).append(r)
            page.close()
        fast.close()
        fps_off = max(r["fps"] for r in rates[False])
        fps_on = max(r["fps"] for r in rates[True])
        facts["fps"] = {"off": rates[False], "on": rates[True], "share": SHARE}
        gate(6, "frame rate on against off", fps_on >= SHARE * fps_off,
             f"off {', '.join(format(r['fps'], '.0f') for r in rates[False])} fps, on {', '.join(format(r['fps'], '.0f') for r in rates[True])} fps "
             f"(best against best {fps_on / fps_off:.2f}, the line is {SHARE}); vehicles in the scene {rates[True][-1]['vehicles']}")

    passed = sum(1 for r in rows.values() if r["state"] == "PASS")
    (ROOT / "test" / "batam-look-result.json").write_text(json.dumps({"gates": rows, "facts": facts}, indent=2), encoding="utf-8")
    print(f"BATAM LOOK {passed}/{len(rows)}", flush=True)
    return 0 if passed == 10 else 1


def listed(page):
    return set(page.evaluate("NEON.LOOK.kinds"))


if __name__ == "__main__":
    sys.exit(main())
