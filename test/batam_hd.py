"""The bigger offline build, NeonCoastHD.html (the game with a picture of Batam from above inside), checked in
real Chrome: python test/batam_hd.py

NeonCoast.html stays the one small file; build.py writes the bigger one beside it when src/hd/00-batam-aerial.js
is there (tools/batam_aerial.py makes that from EOxCloudless 2016, CC BY 4.0). Gates H1 to H7:

H1  the two files: the small one carries no picture, the bigger one does; both sizes are printed
H2  the bigger build opens with the network off, asks for nothing outside the page, logs no error, and has
    unpacked its picture and painted the ground with it
H3  the picture lies where the map says: at points all over the map, land by the game's own test (OSM coast)
    against how blue the picture is there; the agreement is highest with the picture where it is, not shifted
    BATAM_HD_SHIFT metres (default 150) in any of eight directions
H4  the far sheet (the big map and the radar are drawn from it) is that photograph in the bigger build and flat
    colours in the small one: on land its brightness follows the picture's (correlation above 0.7), and it has
    more than three times the different colours of the small build's sheet
H5  the credit of the picture is in the bigger build's credits, with the OpenStreetMap one; the small build
    does not claim a picture it does not carry
H6  an emulated phone opens the bigger build too: no error, the picture unpacked, a smaller far sheet
H7  frame rate of the bigger build against the small one on the emulated phone, in turn, frame cap off:
    median of BATAM_HD_ROUNDS (default 3) rounds, no lower than BATAM_HD_FPS_SHARE (default 0.9) of the small

Settings (environment): NEON_WINDOW, NEON_CHROME_ARGS, NEON_PATIENCE as in the other Batam suites.
Pictures go to test/shots/batam/hd-*.png, the figures to test/batam-hd-result.json.
"""
import json
import os
import statistics
import sys
from pathlib import Path

from playwright.sync_api import sync_playwright

WINDOW = os.environ.get("NEON_WINDOW") == "1"
EXTRA_ARGS = os.environ.get("NEON_CHROME_ARGS", "").split()
PATIENCE = float(os.environ.get("NEON_PATIENCE", "1"))
SHIFT = float(os.environ.get("BATAM_HD_SHIFT", "150"))
ROUNDS = int(os.environ.get("BATAM_HD_ROUNDS", "3"))
SHARE = float(os.environ.get("BATAM_HD_FPS_SHARE", "0.9"))
BASE_ARGS = ["--autoplay-policy=no-user-gesture-required", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist"]
UNCAPPED = ["--disable-gpu-vsync", "--disable-frame-rate-limit"]
ROOT = Path(__file__).resolve().parent.parent
SMALL = ROOT / "NeonCoast.html"
BIG = ROOT / "NeonCoastHD.html"
SHOTS = ROOT / "test" / "shots" / "batam"
WAIT = int(150_000 * PATIENCE)
MARK = "const BATAM_AERIAL = {"

rows = {}
facts = {}


def gate(number, name, ok, detail):
    rows[number] = {"name": name, "state": "PASS" if ok else "FAIL", "detail": detail}
    print(f"{'PASS' if ok else 'FAIL'} H{number} {name}: {detail}", flush=True)


def open_batam(context, target, play=True):
    page = context.new_page()
    page.problems = []
    page.asked = []
    page.on("console", lambda m: page.problems.append(f"console.{m.type}: {m.text}"[:300]) if m.type in ("error", "warning") else None)
    page.on("pageerror", lambda e: page.problems.append(f"pageerror: {e}"[:300]))
    page.on("request", lambda r: page.asked.append(r.url[:200]) if not r.url.startswith(("file:", "data:", "blob:")) else None)
    page.goto(target.as_uri() + "#batam")
    page.wait_for_function("window.NEON && NEON.batam && NEON.batam.phys && NEON.state === 'title'", timeout=WAIT)
    if play:
        page.click("#btn-new")
        page.wait_for_function("NEON.state === 'play'", timeout=WAIT)
        page.wait_for_timeout(4000)            # the squares of the island around the start come in
    return page


AERIAL = """() => {
  const a = NEON.batam.aerial;
  const f = NEON.batam.far;
  return { has: !!a.info, on: a.on, painted: a.painted, w: a.info ? a.info.w : 0, h: a.info ? a.info.h : 0,
    step: a.info ? a.info.step : 0, credit: a.info ? a.info.credit : '', far: f.canvas ? [f.canvas.width, f.canvas.height] : null,
    chunks: NEON.batam.chunks.size };
}"""

# land by the game's own test against the colour of the picture, with the picture where it is and shifted
PLACED = """([shift, centres, seed]) => {
  const B = NEON.batam, a = B.aerial.info, m = B.map;
  const c = document.createElement('canvas');
  c.width = a.w; c.height = a.h;
  const g = c.getContext('2d', { willReadFrequently: true });
  g.drawImage(B.aerial.img, 0, 0);
  const px = g.getImageData(0, 0, a.w, a.h).data;
  let s = seed >>> 0;
  const rnd = () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; };
  const pts = [];
  const edge = shift + 200;
  const wide = a.w * a.step, deep = a.h * a.step;
  for (let k = 0; k < centres; k++) {
    const cx = a.x0 + edge + rnd() * (wide - 2 * edge - 240), cz = a.z0 + edge + rnd() * (deep - 2 * edge - 240);
    for (let i = 0; i < 5; i++) for (let j = 0; j < 5; j++) {
      const x = cx + i * 60, z = cz + j * 60;
      const mask = B.maskAt(x, z);
      if (mask === 2) continue;                          // lakes are water in the picture and land by the coast
      pts.push([x, z, mask]);
    }
  }
  const score = (dx, dz) => {
    // correlation of land (0/1) with how little blue stands out in the picture there
    let n = 0, sa = 0, sb = 0, saa = 0, sbb = 0, sab = 0;
    for (const [x, z, mask] of pts) {
      const u = Math.floor((x + dx - a.x0) / a.step), v = Math.floor((z + dz - a.z0) / a.step);
      const o = (v * a.w + u) * 4;
      const b = (px[o] + px[o + 1]) / 2 - px[o + 2];
      n++; sa += mask; sb += b; saa += mask * mask; sbb += b * b; sab += mask * b;
    }
    const cov = sab / n - (sa / n) * (sb / n);
    return cov / Math.sqrt((saa / n - (sa / n) ** 2) * (sbb / n - (sb / n) ** 2));
  };
  const out = { points: pts.length, land: pts.filter((p) => p[2] === 1).length, here: score(0, 0), shifted: {} };
  for (const [name, dx, dz] of [['E', 1, 0], ['W', -1, 0], ['S', 0, 1], ['N', 0, -1], ['NE', 1, -1], ['NW', -1, -1], ['SE', 1, 1], ['SW', -1, 1]]) {
    out.shifted[name] = score(dx * shift, dz * shift);
  }
  return out;
}"""

COLOURS = """() => {
  const c = NEON.batam.far.canvas;
  const g = c.getContext('2d');
  const px = g.getImageData(0, 0, c.width, c.height).data;
  const seen = new Set();
  for (let o = 0; o < px.length; o += 4 * 7) seen.add((px[o] >> 3) << 10 | (px[o + 1] >> 3) << 5 | (px[o + 2] >> 3));
  return { size: [c.width, c.height], colours: seen.size };
}"""

# brightness of the far sheet against brightness of the picture, at points on land
FOLLOWS = """([centres, seed]) => {
  const B = NEON.batam, a = B.aerial.info, m = B.map, f = B.far;
  const c = document.createElement('canvas');
  c.width = a.w; c.height = a.h;
  const g = c.getContext('2d', { willReadFrequently: true });
  g.drawImage(B.aerial.img, 0, 0);
  const px = g.getImageData(0, 0, a.w, a.h).data;
  const fx = f.canvas.getContext('2d').getImageData(0, 0, f.canvas.width, f.canvas.height).data;
  let s = seed >>> 0;
  const rnd = () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; };
  let n = 0, sa = 0, sb = 0, saa = 0, sbb = 0, sab = 0;
  for (let k = 0; k < centres; k++) {
    const cx = a.x0 + 300 + rnd() * (a.w * a.step - 900), cz = a.z0 + 300 + rnd() * (a.h * a.step - 900);
    for (let i = 0; i < 5; i++) for (let j = 0; j < 5; j++) {
      const x = cx + i * 60, z = cz + j * 60;
      if (B.maskAt(x, z) !== 1) continue;
      const u = Math.floor((x - a.x0) / a.step), v = Math.floor((z - a.z0) / a.step);
      const o = (v * a.w + u) * 4;
      const p = Math.floor((z - m.Z0) * f.scale) * f.canvas.width + Math.floor((x - m.X0) * f.scale);
      const A = px[o] + px[o + 1] + px[o + 2], Bq = fx[p * 4] + fx[p * 4 + 1] + fx[p * 4 + 2];
      n++; sa += A; sb += Bq; saa += A * A; sbb += Bq * Bq; sab += A * Bq;
    }
  }
  const cov = sab / n - (sa / n) * (sb / n);
  return { points: n, r: cov / Math.sqrt((saa / n - (sa / n) ** 2) * (sbb / n - (sb / n) ** 2)) };
}"""

MEASURE = """() => new Promise(done => {
    let frames = 0; const t0 = performance.now();
    const tick = () => { frames++; performance.now() - t0 < 3000 ? requestAnimationFrame(tick) : done(frames / 3); };
    requestAnimationFrame(tick);
})"""

FINE = "() => [...document.querySelectorAll('p.fine')].map((p) => p.textContent).join(' ')"

PHONE = {"viewport": {"width": 844, "height": 390}, "has_touch": True, "is_mobile": True, "device_scale_factor": 2}
DESK = {"viewport": {"width": 1280, "height": 720}}


def main():
    SHOTS.mkdir(parents=True, exist_ok=True)
    if not BIG.exists():
        print(f"NOT RUN: {BIG} is not built (python tools/batam_aerial.py, then python build.py)")
        return 2
    small = SMALL.read_text(encoding="utf-8")
    big = BIG.read_text(encoding="utf-8")
    sizes = {"small": SMALL.stat().st_size, "big": BIG.stat().st_size}
    facts["sizes"] = sizes
    gate(1, "two files", MARK not in small and "data:image/jpeg" not in small and MARK in big,
         f"NeonCoast.html {sizes['small']:,} bytes without the picture, NeonCoastHD.html {sizes['big']:,} bytes with it "
         f"({(sizes['big'] - sizes['small']) / 1024:.0f} KB more)")

    with sync_playwright() as pw:
        browser = pw.chromium.launch(channel="chrome", headless=not WINDOW, args=BASE_ARGS + EXTRA_ARGS)

        context = browser.new_context(**DESK)
        context.set_offline(True)
        page = open_batam(context, BIG)
        page.wait_for_function("NEON.batam.aerial.on", timeout=WAIT)
        page.wait_for_timeout(1500)
        state = page.evaluate(AERIAL)
        facts["aerial"] = state
        page.screenshot(path=str(SHOTS / "hd-start.png"))
        gate(2, "opens with the network off", state["on"] and state["painted"] > 0 and not page.problems and not page.asked,
             f"picture {state['w']} x {state['h']} dots of {state['step']} m unpacked, painted {state['painted']} times "
             f"({state['chunks']} squares loaded), {len(page.problems)} errors or warnings, {len(page.asked)} requests outside the page"
             + (": " + "; ".join((page.problems + page.asked)[:3]) if page.problems or page.asked else ""))

        placed = page.evaluate(PLACED, [SHIFT, 400, 20261210])
        facts["placed"] = placed
        best = max(placed["shifted"].values())
        gate(3, "the picture lies where the map says", placed["here"] > best and placed["here"] > 0.5,
             f"{placed['points']} points ({placed['land']} on land): agreement {placed['here']:.3f} where it is, "
             f"{min(placed['shifted'].values()):.3f} to {best:.3f} shifted {SHIFT:.0f} m ("
             + ", ".join(f"{k} {v:.3f}" for k, v in placed["shifted"].items()) + ")")

        page.keyboard.press("m")
        page.wait_for_timeout(1500)
        page.screenshot(path=str(SHOTS / "hd-big-map.png"))
        page.keyboard.press("Escape")
        hd_colours = page.evaluate(COLOURS)
        follows = page.evaluate(FOLLOWS, [400, 20261211])
        credits_big = page.evaluate(FINE)
        page.close()
        context.close()

        context = browser.new_context(**DESK)
        page = open_batam(context, SMALL)
        plain = page.evaluate(AERIAL)
        plain_colours = page.evaluate(COLOURS)
        credits_small = page.evaluate(FINE)
        page.close()
        context.close()
        facts["colours"] = {"big": hd_colours, "small": plain_colours, "follows": follows}
        gate(4, "the far sheet is the photograph",
             follows["r"] > 0.7 and hd_colours["colours"] > 3 * plain_colours["colours"] and not plain["has"],
             f"on land its brightness follows the picture's with correlation {follows['r']:.3f} at {follows['points']} points; "
             f"{hd_colours['colours']} different colours on {hd_colours['size'][0]} x {hd_colours['size'][1]} in the bigger build, "
             f"{plain_colours['colours']} on {plain_colours['size'][0]} x {plain_colours['size'][1]} in the small one")

        want = ["EOxCloudless", "EOX IT Services GmbH", "Copernicus Sentinel data 2016", "CC BY 4.0"]
        missing = [w for w in want if w not in credits_big]
        osm = "OpenStreetMap contributors"
        gate(5, "credits", not missing and osm in credits_big and osm in credits_small and "EOxCloudless" not in credits_small,
             ("the picture's credit and licence and the OpenStreetMap credit are in the bigger build; the small build names only what it carries"
              if not missing else f"missing in the bigger build: {missing}"))

        context = browser.new_context(**PHONE)
        context.set_offline(True)
        page = open_batam(context, BIG, play=False)
        page.wait_for_function("NEON.batam.aerial.on", timeout=WAIT)
        page.wait_for_timeout(1000)
        phone = page.evaluate(AERIAL)
        facts["phone"] = phone
        page.screenshot(path=str(SHOTS / "hd-phone.png"))
        gate(6, "an emulated phone opens it", phone["on"] and not page.problems and phone["far"] and phone["far"][0] <= 2048,
             f"picture unpacked, far sheet {phone['far'][0]} x {phone['far'][1]}, {len(page.problems)} errors or warnings"
             + (": " + "; ".join(page.problems[:3]) if page.problems else ""))
        page.close()
        context.close()
        browser.close()

        browser = pw.chromium.launch(channel="chrome", headless=not WINDOW, args=BASE_ARGS + UNCAPPED + EXTRA_ARGS)
        rates = {"big": [], "small": []}
        for _ in range(ROUNDS):
            for label, target in (("big", BIG), ("small", SMALL)):
                context = browser.new_context(**PHONE)
                page = open_batam(context, target, play=False)
                page.tap("#btn-new")
                page.wait_for_function("NEON.state === 'play'", timeout=WAIT)
                page.wait_for_timeout(5000)
                rates[label].append(page.evaluate(MEASURE))
                page.close()
                context.close()
        browser.close()
        facts["fps"] = rates
        mid = {k: statistics.median(v) for k, v in rates.items()}
        gate(7, "frame rate on the emulated phone", mid["big"] >= SHARE * mid["small"],
             f"bigger build {mid['big']:.0f} fps (" + ", ".join(f"{v:.0f}" for v in rates["big"]) + f"), small build {mid['small']:.0f} fps ("
             + ", ".join(f"{v:.0f}" for v in rates["small"]) + f"); the limit is {SHARE:.2f} of the small build")

    passed = sum(1 for r in rows.values() if r["state"] == "PASS")
    (ROOT / "test" / "batam-hd-result.json").write_text(json.dumps({"rows": rows, "facts": facts}, indent=1), encoding="utf-8")
    print(f"BATAM HD {passed}/{len(rows)}", flush=True)
    return 0 if passed == len(rows) == 7 else 1


if __name__ == "__main__":
    sys.exit(main())
