"""The bigger offline build, NeonCoastHD.html (the game with a picture of Batam from above inside), checked in
real Chrome: python test/batam_hd.py

NeonCoast.html stays the one small file; build.py writes the bigger one beside it when src/hd/00-batam-aerial.js
is there (tools/batam_aerial.py makes that from EOxCloudless 2016, CC BY 4.0) with src/hd/01-batam-houses.js
(tools/batam_houses.py: the buildings OpenStreetMap does not have, from Overture Maps, ODbL) and
src/hd/02-batam-heights.js (tools/batam_heights.py: a height for each building from Google Research's Open
Buildings 2.5D Temporal, CC BY 4.0, an estimate from satellite pictures and not a survey). Gates H1 to H12:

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
H8  the further buildings are in the bigger build and only there: as many as the tool kept
    (test/batam-houses-ref.json.gz), after the map's own, which keep their numbers
H9  they stand where the download has them: 200 footprints drawn by lot from the reference, the middle of
    each as downloaded; every one within BATAM_HD_NEAR metres (default 4) of a further building of the game,
    and 190 of the 200 inside one
H10 they do not stand in the roads more than the map's own buildings do: the share with a corner on a drawn
    road, after the game has drawn the walls back, is no higher than that share of OpenStreetMap's buildings
H11 the heights are in the bigger build and only there: as many buildings with one as the tool wrote
    (test/batam-heights-facts.json); the small build has none and guesses by kind as before
H12 each building stands as high as the tool read for it: 300 buildings with a height drawn by lot by the
    tool, each found by its number with the middle of its box where the tool had it (within 0.1 m), its height
    in the game equal to the tool's; and the buildings whose floors a person counted in OpenStreetMap (up to 60
    by lot) carry no estimate and keep those floors, the same height as in the small build.
    This holds the game against the tool's reading, not against a tape measure: the source is an estimate.

Settings (environment): NEON_WINDOW, NEON_CHROME_ARGS, NEON_PATIENCE as in the other Batam suites.
Pictures go to test/shots/batam/hd-*.png, the figures to test/batam-hd-result.json.
"""
import gzip
import json
import os
import random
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
NEAR = float(os.environ.get("BATAM_HD_NEAR", "4"))
BASE_ARGS = ["--autoplay-policy=no-user-gesture-required", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist"]
UNCAPPED = ["--disable-gpu-vsync", "--disable-frame-rate-limit"]
ROOT = Path(__file__).resolve().parent.parent
SMALL = ROOT / "NeonCoast.html"
BIG = ROOT / "NeonCoastHD.html"
SHOTS = ROOT / "test" / "shots" / "batam"
WAIT = int(150_000 * PATIENCE)
MARK = "const BATAM_AERIAL = {"
HOUSES_MARK = "const BATAM_HOUSES = {"
HOUSES_REF = ROOT / "test" / "batam-houses-ref.json.gz"
HEIGHTS_MARK = "const BATAM_HEIGHTS = {"
HEIGHTS_REF = ROOT / "test" / "batam-heights-facts.json"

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

# the further buildings: how many, whether a sample stands where the download has it, and corners left in a road
HOUSES = """([sample, reach]) => {
  const B = NEON.batam, m = B.map;
  const [lat0, lon0] = m.head.origin, [mLat, mLon] = m.head.metres;
  const own = m.nbOwn === undefined ? m.nb : m.nbOwn;
  const out = { nb: m.nb, own, inside: 0, near: 0, none: 0 };
  for (let i = 0; i < m.nb; i++) B.wallAt(m.bx[m.bo[i]], m.bz[m.bo[i]], 0.01);       // every wall drawn back off its road
  out.setBacks = Object.assign({}, B.setBacks);
  for (const s of sample) {
    const x = (s.lon - lon0) * mLon, z = -(s.lat - lat0) * mLat;
    let hit = B.wallAt(x, z, 0.01);
    if (hit && hit.i >= own) { out.inside++; continue; }
    hit = B.wallAt(x, z, reach);
    if (hit && hit.i >= own) out.near++;
    else out.none++;
  }
  const inRoad = (from, to) => {
    let count = 0;
    for (let i = from; i < to; i++) {
      if (m.bKind[i] === 7) continue;
      let on = false;
      for (let k = m.bo[i]; k < m.bo[i + 1] && !on; k++) on = B.onRoad(m.bx[k], m.bz[k], 0);
      if (on) count++;
    }
    return count;
  };
  out.ownInRoad = inRoad(0, own);
  out.moreInRoad = inRoad(own, m.nb);
  return out;
}"""

MEASURE = """() => new Promise(done => {
    let frames = 0; const t0 = performance.now();
    const tick = () => { frames++; performance.now() - t0 < 3000 ? requestAnimationFrame(tick) : done(frames / 3); };
    requestAnimationFrame(tick);
})"""

FINE = "() => [...document.querySelectorAll('p.fine')].map((p) => p.textContent).join(' ')"

# [the tool's sample: [number, x, z, half metres], those counted by a person: [number, x, z]] -> what the game has
HEIGHTS = """([sample, counted]) => {
  const m = NEON.batam.map;
  const mid = (i) => [(m.bBox[i * 4] + m.bBox[i * 4 + 2]) / 2, (m.bBox[i * 4 + 1] + m.bBox[i * 4 + 3]) / 2];
  const out = { has: !!m.bH, high: m.nbHigh || 0, count: m.nb, checked: 0, moved: 0, wrong: 0, lowest: 1e9, highest: 0, list: [],
    countedChecked: 0, countedMoved: 0, countedWithEstimate: 0, countedList: [] };
  for (const [i, x, z, half] of sample) {
    out.checked++;
    const [cx, cz] = mid(i);
    if (Math.hypot(cx - x, cz - z) > 0.1) out.moved++;
    const h = NEON.batam.heightOf(i);
    out.list.push(h);
    if (m.bH) {
      if (m.bH[i] !== half || Math.abs(h - half * 0.5) > 1e-6) out.wrong++;
      out.lowest = Math.min(out.lowest, h);
      out.highest = Math.max(out.highest, h);
    }
  }
  for (const [i, x, z] of counted) {
    out.countedChecked++;
    const [cx, cz] = mid(i);
    if (Math.hypot(cx - x, cz - z) > 0.1) out.countedMoved++;
    if (m.bH && m.bH[i]) out.countedWithEstimate++;
    out.countedList.push(NEON.batam.heightOf(i));
  }
  return out;
}"""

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
        reference = json.loads(gzip.decompress(HOUSES_REF.read_bytes()))
        drawn = random.Random(20261210).sample(reference["sample"], 200)
        houses_big = page.evaluate(HOUSES, [drawn, NEAR])
        heights_ref = json.loads(HEIGHTS_REF.read_text(encoding="utf-8"))
        heights_big = page.evaluate(HEIGHTS, [heights_ref["sample"], heights_ref["counted"]])
        page.close()
        context.close()

        context = browser.new_context(**DESK)
        page = open_batam(context, SMALL)
        plain = page.evaluate(AERIAL)
        plain_colours = page.evaluate(COLOURS)
        credits_small = page.evaluate(FINE)
        houses_small = page.evaluate(HOUSES, [drawn, NEAR])
        heights_small = page.evaluate(HEIGHTS, [heights_ref["sample"], heights_ref["counted"]])
        page.close()
        context.close()
        facts["colours"] = {"big": hd_colours, "small": plain_colours, "follows": follows}
        gate(4, "the far sheet is the photograph",
             follows["r"] > 0.7 and hd_colours["colours"] > 3 * plain_colours["colours"] and not plain["has"],
             f"on land its brightness follows the picture's with correlation {follows['r']:.3f} at {follows['points']} points; "
             f"{hd_colours['colours']} different colours on {hd_colours['size'][0]} x {hd_colours['size'][1]} in the bigger build, "
             f"{plain_colours['colours']} on {plain_colours['size'][0]} x {plain_colours['size'][1]} in the small one")

        want = ["EOxCloudless", "EOX IT Services GmbH", "Copernicus Sentinel data 2016", "CC BY 4.0",
                "Overture Maps Foundation", "ODbL", "Google Open Buildings", "Microsoft ML Buildings",
                "Open Buildings 2.5D Temporal"]
        missing = [w for w in want if w not in credits_big]
        osm = "OpenStreetMap contributors"
        gate(5, "credits", not missing and osm in credits_big and osm in credits_small and "EOxCloudless" not in credits_small
             and "Overture" not in credits_small and "2.5D" not in credits_small,
             ("the credits and licences of the picture, of the further buildings and of the heights and the OpenStreetMap credit are in the bigger build; "
              "the small build names only what it carries" if not missing else f"missing in the bigger build: {missing}"))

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

        facts["houses"] = {"big": houses_big, "small": houses_small, "reference": {k: v for k, v in reference.items() if k != "sample"}}
        more = houses_big["nb"] - houses_big["own"]
        gate(8, "the further buildings are in the bigger build only",
             more == reference["kept"] and houses_small["nb"] == houses_big["own"] and HOUSES_MARK in big and HOUSES_MARK not in small,
             f"{houses_big['own']:,} buildings of OpenStreetMap in both builds; {more:,} further ones in the bigger build "
             f"(the tool kept {reference['kept']:,} of {reference['traced']:,} traced footprints of Overture {reference['release']}), "
             f"{houses_small['nb'] - houses_big['own']} in the small one")
        gate(9, "they stand where the download has them", houses_big["none"] == 0 and houses_big["inside"] >= 190,
             f"200 by lot: {houses_big['inside']} inside a further building, {houses_big['near']} within {NEAR:.0f} m of one, "
             f"{houses_big['none']} with none; in the small build {houses_small['inside'] + houses_small['near']} of the same 200")
        left_all, left_own = houses_big["setBacks"]["left"], houses_small["setBacks"]["left"]
        share_more = houses_big["moreInRoad"] / max(more, 1)
        share_own = houses_big["ownInRoad"] / houses_big["own"]
        gate(10, "not in the roads more than the map's own", share_more <= share_own,
             f"a corner on a drawn road after the walls are drawn back: {houses_big['moreInRoad']:,} of {more:,} further buildings "
             f"({share_more:.2%}) against {houses_big['ownInRoad']:,} of {houses_big['own']:,} of OpenStreetMap's ({share_own:.2%}); "
             f"walls the game could not draw back: {left_all - left_own} further, {left_own} own")

        facts["heights"] = {"big": {k: v for k, v in heights_big.items() if k != "list"},
                            "small": {k: v for k, v in heights_small.items() if k != "list"},
                            "tool": {k: v for k, v in heights_ref.items() if k not in ("sample", "counted")}}
        gate(11, "the heights are in the bigger build only",
             heights_big["count"] == heights_ref["count"] and heights_big["high"] == heights_ref["with"] and not heights_small["has"]
             and heights_small["high"] == 0 and HEIGHTS_MARK in big and HEIGHTS_MARK not in small,
             f"{heights_big['high']:,} of {heights_big['count']:,} buildings have a height in the bigger build (the tool wrote "
             f"{heights_ref['with']:,} of {heights_ref['count']:,}: median {heights_ref['median']:.1f} m, highest {heights_ref['highest']:.1f} m, "
             f"{heights_ref['over20']:,} of 20 m or more; {heights_ref['under']:,} under 2.5 m and {heights_ref['outside']:,} with no data keep "
             f"the guess by kind); {heights_small['high']} in the small build")
        same_as_small = sum(1 for a, b in zip(heights_big["list"], heights_small["list"]) if abs(a - b) < 0.05)
        gate(12, "each building stands as high as the tool read",
             heights_big["checked"] == len(heights_ref["sample"]) >= 250 and heights_big["moved"] == 0 and heights_big["wrong"] == 0
             and heights_big["countedChecked"] == len(heights_ref["counted"]) and heights_big["countedMoved"] == 0
             and heights_big["countedWithEstimate"] == 0 and heights_big["countedList"] == heights_small["countedList"],
             f"{heights_big['checked']} by lot: {heights_big['moved']} not where the tool had them, {heights_big['wrong']} with another height "
             f"({heights_big['lowest']:.1f} to {heights_big['highest']:.1f} m in the sample; {same_as_small} of them as high as the guess in the "
             f"small build); {heights_big['countedChecked']} with floors counted by a person: {heights_big['countedWithEstimate']} carry an "
             f"estimate, {heights_big['countedMoved']} moved, heights {'the same as' if heights_big['countedList'] == heights_small['countedList'] else 'NOT the same as'} "
             f"in the small build")

    passed = sum(1 for r in rows.values() if r["state"] == "PASS")
    (ROOT / "test" / "batam-hd-result.json").write_text(json.dumps({"rows": rows, "facts": facts}, indent=1), encoding="utf-8")
    print(f"BATAM HD {passed}/{len(rows)}", flush=True)
    return 0 if passed == len(rows) == 12 else 1


if __name__ == "__main__":
    sys.exit(main())
