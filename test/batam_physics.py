"""How the Batam map drives, measured in real Chrome: python test/batam_physics.py

Gates P1 to P9 of hone/rubric-batam-physics.md. Every figure is read from the built game (NeonCoast.html#batam)
stepping at its own sixtieth of a second, first with the driving model the map had before (v0) and then with
the model of src/03h-batam-physics.js. Only the new model has to pass.

Where it is measured is found on the map, not typed in: the longest straight, level stretch of main road for
the straight-line figures (used over and over: the car is set back to its start each time it reaches the end),
a real slope, ten buildings picked by the seed, the nearest shore to the ferry terminal. The most a car
corners and the lean of the motorbike are measured on a level tarmac pad (NEON.batam.phys.cfg.pad), because
no car park in Batam is 70 m wide: the same model and the same steps, with the ground level and nothing in
the way. The arithmetic part of P6 is run by node (test/batam_physics_core.js); without node it says NOT RUN.

Stricter than the rubric since the first run of 2026-12-08, in which the motorbike spun round under full brakes
on a road that slopes a little to one side and "stopped" in 25 m: P1 and P3 now also ask that the vehicle
turns no more than 10 degrees while it brakes, P3 that the motorbike stops no shorter than tyres holding 1.0 g
allow, and a braking distance ends when the vehicle stands, not when it no longer moves along itself.

Settings (environment): BATAM_SEED, NEON_WINDOW, NEON_CHROME_ARGS as in test/batam.py.
"""
import json
import math
import os
import shutil
import statistics
import subprocess
import sys
import time
from pathlib import Path

from playwright.sync_api import sync_playwright

WINDOW = os.environ.get("NEON_WINDOW") == "1"
EXTRA_ARGS = os.environ.get("NEON_CHROME_ARGS", "").split()
BASE_ARGS = ["--autoplay-policy=no-user-gesture-required", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist"]
ROOT = Path(__file__).resolve().parent.parent
GAME = ROOT / "NeonCoast.html"
URL = GAME.as_uri() + "#batam"
SEED = int(os.environ.get("BATAM_SEED") or time.time()) % 1_000_000
G = 9.81
KMH = 3.6

# the cited real figures and the band around each (15%), as frozen in hone/rubric-batam-physics.md
BRAKE = (34.0, 46.0)          # m, 100-0 km/h, real: about 40
BRAKE_LAW = 100 / KMH * 100 / KMH / (2 * 1.0 * G) * 0.95      # the tyres hold 1.0 g: 39.3 m, less 5% for the air
T100 = (10.2, 13.8)           # s, real: 12
TOP_CAR = (144.5, 195.5)      # km/h, real: 170
TOP_BIKE = (89.3, 120.8)      # km/h, real: 100 to 110
CORNER = (0.80, 1.00)         # g
TURNED = 10.0                 # degrees a vehicle may turn under full brakes on the straight (added after the first run, see below)
LEAN_WITHIN = 3.0             # degrees
LEAN_MOST = 50.0              # degrees
SLOPE_WITHIN = 0.10
FALL_WITHIN = 0.02
BUILDINGS = 10
PAST_SHORE = 5.0              # m

# Added in round 3, after the rubric was frozen and after the council asked for it: stricter, not looser.
# Every other class against its real counterpart, by the rule of the frozen gates (the maker's figure plus or
# minus 15%). upto: the speed the figure is timed to (the patrol car is timed to 60 mph). Sources in the README.
WITHIN = 0.15
CLASSES = {
    "taxi": {"upto": 100.0, "t": 12.0, "top": 170.0},      # the sedan's 1.5 litre saloon with a fare in it
    "van": {"upto": 100.0, "t": 18.6, "top": 152.0},       # a 2.5 litre diesel van, 86 kW
    "pickup": {"upto": 100.0, "t": 13.2, "top": 170.0},    # a 2.4 litre diesel double cab, 110 kW
    "muscle": {"upto": 100.0, "t": 4.6, "top": 249.0},     # a 5 litre V8 coupe, 331 kW, limited
    "sports": {"upto": 100.0, "t": 4.2, "top": 293.0},     # a 3 litre rear-engined coupe, 283 kW
    "police": {"upto": 96.56, "t": 8.7, "top": 208.0},     # a 4.6 litre V8 patrol saloon: 8.36 to 9.01 s to 60 mph, limited to 128 to 130 mph
}
# Two vehicles: one driven at 15 m/s into one that stands with nobody in it. What both carry along that line
# (mass x speed) is the same before and after within 5%, nothing comes out faster than physics allows
# (no more energy after than before), and each of the two whose speed changed by 4 m/s or more is hurt (a car
# that loses 1.4 m/s to a 100 kg motorbike is not: the first run of this check asked for that and was wrong).
CRASHES = [("sedan", "van"), ("sedan", "bike"), ("pickup", "sedan")]
CRASH_SPEED = 15.0
MOMENTUM_WITHIN = 0.05
HURT_FROM = 4.0

problems = []
rows = {}                     # gate -> {"name", "old": {...}, "new": {...}}


def open_batam(browser):
    context = browser.new_context(viewport={"width": 1280, "height": 720})
    page = context.new_page()
    page.on("console", lambda m: problems.append(f"console.{m.type}: {m.text}"[:300]) if m.type in ("error", "warning") else None)
    page.on("pageerror", lambda e: problems.append(f"pageerror: {e}"[:300]))
    page.goto(URL)
    page.wait_for_function("window.NEON && NEON.batam && NEON.state === 'title'", timeout=60000)
    page.click("#btn-new")
    page.wait_for_function("NEON.state === 'play'", timeout=30000)
    page.wait_for_timeout(600)
    # From here on the game only moves when a check steps it. Its own loop would go on stepping it between two
    # commands with no key held, for as long as the computer happened to take: on the first run of these gates
    # (2026-12-08) that alone moved the most the sedan corners between 0.97 and 1.02 g from one try to the next.
    page.evaluate("() => { window.requestAnimationFrame = () => 0; }")
    page.wait_for_timeout(100)
    return page


# ---------- places, found on the map ----------
FIND_SITES = r"""([seed, count]) => {
  const B = NEON.batam, m = B.map, P = B.phys;
  // the longest straight, level stretch of a main road
  let straight = null;
  for (let e = 0; e < m.ne; e++) {
    if ((m.ef[e] & 7) > 3 || (m.ef[e] & 16) || m.eLen[e] < 200) continue;
    const i0 = m.eo[e], i1 = m.eo[e + 1] - 1;
    for (let a = i0; a < i1; a++) {
      // from point a, as far as the road stays within 0.5 m of a straight line
      let b = a + 1;
      for (let c = a + 2; c <= i1; c++) {
        const dx = m.px[c] - m.px[a], dz = m.pz[c] - m.pz[a], len = Math.hypot(dx, dz) || 1;
        let dev = 0;
        for (let i = a + 1; i < c; i++) dev = Math.max(dev, Math.abs((m.px[i] - m.px[a]) * dz - (m.pz[i] - m.pz[a]) * dx) / len);
        if (dev > 0.5) break;
        b = c;
      }
      const dx = m.px[b] - m.px[a], dz = m.pz[b] - m.pz[a], len = Math.hypot(dx, dz);
      if (len < 200 || (straight && len <= straight.len)) continue;
      let lo = 1e9, hi = -1e9, steep = 0, prev = null, clear = true;
      for (let s = 0; s <= len; s += 10) {
        const x = m.px[a] + dx * s / len, z = m.pz[a] + dz * s / len;
        const y = B.groundAt(x, z);
        if (prev !== null) steep = Math.max(steep, Math.abs(y - prev) / 10);
        prev = y; lo = Math.min(lo, y); hi = Math.max(hi, y);
        if (!B.onRoad(x, z, 0) || P.inside(x, z)) clear = false;
      }
      if (steep > 0.01 || !clear) continue;
      const oneway = !!(m.ef[e] & 8);
      const off = oneway ? 0 : m.eHalf[e] * 0.5;
      straight = { e, len, x: m.px[a] + dz / len * off, z: m.pz[a] - dx / len * off, dx: dx / len, dz: dz / len, steep, rise: hi - lo, half: m.eHalf[e], oneway, cls: m.ef[e] & 7, name: B.edge(e).name };
    }
  }
  // a real slope: 5% to 15% along a road over 30 m
  let slope = null;
  for (let e = 0; e < m.ne && !slope; e += 7) {
    if ((m.ef[e] & 7) > 5 || (m.ef[e] & 16) || m.eLen[e] < 60) continue;
    const i0 = m.eo[e], i1 = m.eo[e + 1] - 1;
    for (let a = i0; a < i1 && !slope; a++) {
      const dx = m.px[a + 1] - m.px[a], dz = m.pz[a + 1] - m.pz[a], len = Math.hypot(dx, dz);
      if (len < 40) continue;
      const y0 = B.groundAt(m.px[a] + dx * 5 / len, m.pz[a] + dz * 5 / len);
      const y1 = B.groundAt(m.px[a] + dx * 20 / len, m.pz[a] + dz * 20 / len);
      const y2 = B.groundAt(m.px[a] + dx * 35 / len, m.pz[a] + dz * 35 / len);
      const g1 = (y1 - y0) / 15, g2 = (y2 - y1) / 15;
      if (Math.abs(g1) < 0.05 || Math.abs(g1) > 0.15 || Math.abs(g2 - g1) > 0.02) continue;
      const x = m.px[a] + dx * 20 / len, z = m.pz[a] + dz * 20 / len;
      if (P.inside(x, z) || !B.onRoad(x, z, 0)) continue;
      const up = g1 > 0 ? 1 : -1;      // face uphill
      slope = { e, x, z, dx: dx / len * up, dz: dz / len * up, grade: Math.abs((g1 + g2) / 2), name: B.edge(e).name };
    }
  }
  // buildings by the seed, each with a clear run-up of 45 m over land
  let state = seed || 1;
  const rnd = () => { state = (state * 1664525 + 1013904223) >>> 0; return state / 4294967296; };
  const hm = B.home;
  const walls = [];
  for (let tries = 0; tries < 40000 && walls.length < count; tries++) {
    const i = Math.floor(rnd() * m.bKind.length);
    if (m.bKind[i] === 7) continue;
    const x0 = m.bBox[i * 4], z0 = m.bBox[i * 4 + 1], x1 = m.bBox[i * 4 + 2], z1 = m.bBox[i * 4 + 3];
    if (x1 - x0 < 8 || z1 - z0 < 8 || Math.hypot((x0 + x1) / 2 - hm.x, (z0 + z1) / 2 - hm.z) > 6000) continue;
    const cx = (x0 + x1) / 2, cz = (z0 + z1) / 2;
    if (!P.inside(cx, cz)) continue;
    for (let k = 0; k < 8; k++) {
      const ang = (k + rnd()) * Math.PI / 4, dx = Math.sin(ang), dz = Math.cos(ang);
      // out of the building along this line, then 45 m of nothing
      let edge = 0;
      while (edge < 200 && P.inside(cx + dx * edge, cz + dz * edge)) edge += 0.5;
      let clear = true;
      for (let d = edge + 0.5; d <= edge + 48 && clear; d += 1) {
        const x = cx + dx * d, z = cz + dz * d;
        for (const s of [-1.6, 0, 1.6]) if (P.inside(x + dz * s, z - dx * s) || B.maskAt(x + dz * s, z - dx * s) !== 1) clear = false;
        if (Math.abs(B.groundAt(x, z) - B.groundAt(cx + dx * (edge + 1), cz + dz * (edge + 1))) > 2.5) clear = false;
      }
      if (!clear) continue;
      walls.push({ i, cx, cz, x: cx + dx * (edge + 42), z: cz + dz * (edge + 42), h: Math.atan2(-dx, -dz), run: 42, deep: Math.min(x1 - x0, z1 - z0) });
      break;
    }
  }
  // the nearest shore to the ferry terminal with open sea behind it
  let shore = null;
  const f = m.landmarks.ferry;
  for (let reach = 40; reach <= 1500 && !shore; reach += 40) {
    for (let k = 0; k < 24 && !shore; k++) {
      const ang = k * Math.PI / 12, dx = Math.sin(ang), dz = Math.cos(ang);
      const lx = f.x + dx * reach, lz = f.z + dz * reach;
      // 30 m of land without a building, then the water starts within 30 m and goes on for 60 m
      let ok = true, wet = -1;
      for (let d = 0; d <= 120 && ok; d += 1) {
        const x = lx + dx * d, z = lz + dz * d;
        const sea = B.maskAt(x, z) !== 1 && !B.onRoad(x, z, 3);
        if (wet < 0) {
          if (P.inside(x, z)) ok = false;
          else if (sea) { if (d < 30) ok = false; wet = d; }
          else if (d > 60) ok = false;
        } else if (!sea || d > wet + 60) {
          if (d < wet + 60) ok = false;
          break;
        }
      }
      if (ok && wet > 0) shore = { x: lx + dx * (wet - 28), z: lz + dz * (wet - 28), h: Math.atan2(dx, dz), dx, dz, sx: lx + dx * wet, sz: lz + dz * wet };
    }
  }
  return { straight, slope, walls, shore };
}"""

SIT = """([type, x, z, h, speed, on, pad, y]) => {
  const B = NEON.batam, P = B.phys;
  P.cfg.on = on; P.cfg.pad = pad;
  if (NEON.state !== 'play') return null;
  // what the step before left on the ground: a star or a patrol car there means its numbers are not the car's alone
  const ground = { stars: B.police ? B.police.state().stars : 0, cops: NEON.vehicles.filter((v) => v.driver === 'cop' && !v.dead).length };
  const at = B.carAt(x, z, type);
  if (!at) return null;
  P.clear();
  P.put(x, z, h, speed, y || 0);
  return Object.assign(P.read(), { ground });
}"""
RUN = "([steps, held, every]) => NEON.batam.phys.run(steps, held, every)"
READ = "() => NEON.batam.phys.read()"


def heading(site):
    return math.atan2(site["dx"], site["dz"])


def sit(page, kind, x, z, h, speed, on, pad=False, y=0):
    got = page.evaluate(SIT, [kind, x, z, h, speed, on, pad, y])
    if not got or not got.get("car"):
        raise RuntimeError(f"no {kind} at {x:.0f}, {z:.0f} (state {page.evaluate('NEON.state')})")
    ground = got.get("ground") or {}
    if ground.get("stars") or ground.get("cops"):
        raise RuntimeError(f"the ground was not clear in the step before this {kind}: {ground.get('stars')} star(s), {ground.get('cops')} patrol car(s) "
                           "(the police of the Batam map were on it; what was measured there is not the car's alone)")
    return got


def straight_line(page, site, kind, on, upto=100.0):
    """0-100 km/h (or 0 to `upto`), the top speed and 100-0 km/h on the straight stretch."""
    out = {}
    h = heading(site)
    loop = [site["x"] + site["dx"] * 15, site["z"] + site["dz"] * 15, site["len"] - 45]
    sit(page, kind, loop[0], loop[1], h, 0, on)
    page.evaluate(RUN, [30, {"space": 1}, 0])
    got = page.evaluate(RUN, [60 * 60, {"w": 1, "above": upto / KMH, "loop": loop}, 0])
    out["t100"] = round(got["t"], 2) if got["vf"] >= upto / KMH else None
    last = got["vf"]
    for _ in range(24):                       # up to four minutes more, until ten seconds add under 0.05 m/s
        got = page.evaluate(RUN, [600, {"w": 1, "loop": loop}, 0])
        gain = got["vf"] - last
        last = got["vf"]
        if gain < 0.05:
            break
    out["top"] = round(last * KMH, 1)
    # the brakes from 100 km/h, or from the top speed when that is lower
    v0 = min(100 / KMH, last - 0.3)
    sit(page, kind, loop[0], loop[1], h, v0 + 1.5, on)
    page.evaluate(RUN, [600, {"below": v0, "loop": loop}, 0])       # roll down to the speed
    start = page.evaluate(READ)
    got = page.evaluate(RUN, [1200, {"s": 1, "stop": 0.05, "loop": loop}, 6])      # until it stands, not until it points another way
    out["brake_from"] = round(start["vf"] * KMH, 1)
    out["brake"] = round(got["dist"], 2)
    out["brake_100"] = round(got["dist"] * (100 / KMH / start["vf"]) ** 2, 2) if start["vf"] > 1 else None
    out["brake_s"] = round(got["t"], 2)
    out["brake_law"] = round(start["vf"] ** 2 / (2 * 1.0 * G) * 0.95, 2)           # tyres that hold 1.0 g, less 5% for the air
    out["brake_turned"] = round(max([abs(math.degrees(math.remainder(row[3] - h, math.tau))) for row in got["trace"]] or [0.0]), 1)
    return out


def sideways(trace, t0=0.0):
    """m/s2 across the way the car goes, from where it went: half-second averages."""
    values = []
    for k in range(1, len(trace) - 1):
        (ta, xa, za), (tb, xb, zb), (tc, xc, zc) = trace[k - 1][:3], trace[k][:3], trace[k + 1][:3]
        dt = tb - ta
        v1 = ((xb - xa) / dt, (zb - za) / dt)
        v2 = ((xc - xb) / dt, (zc - zb) / dt)
        speed = math.hypot(*v1) or 1e-9
        across = ((v2[0] - v1[0]) * v1[1] - (v2[1] - v1[1]) * v1[0]) / speed / dt
        if tb >= t0:
            values.append(abs(across))
    return [statistics.fmean(values[k:k + 30]) for k in range(0, max(1, len(values) - 30), 5)] if len(values) > 30 else [0.0]


def circle(points):
    """Least-squares circle through the points: its radius."""
    n = len(points)
    mx = sum(p[0] for p in points) / n
    mz = sum(p[1] for p in points) / n
    suu = suv = svv = suuu = svvv = suvv = svuu = 0.0
    for x, z in points:
        u, v = x - mx, z - mz
        suu += u * u; suv += u * v; svv += v * v
        suuu += u * u * u; svvv += v * v * v; suvv += u * v * v; svuu += v * u * u
    det = suu * svv - suv * suv
    if abs(det) < 1e-9:
        return float("inf")
    uc = (0.5 * (suuu + suvv) * svv - 0.5 * (svvv + svuu) * suv) / det
    vc = (0.5 * (svvv + svuu) * suu - 0.5 * (suuu + suvv) * suv) / det
    return math.sqrt(uc * uc + vc * vc + (suu + svv) / n)


def cornering(page, site, on):
    """The most the sedan corners: 60 km/h held, the wheel turned in over twenty seconds, on the pad."""
    sit(page, "sedan", site["x"], site["z"], heading(site), 60 / KMH, on, pad=True)
    trace = []
    for k in range(40):
        got = page.evaluate(RUN, [30, {"hold": 60 / KMH, "steer": (k + 1) / 40}, 1])
        shift = trace[-1][0] if trace else 0
        trace += [[row[0] + shift] + row[1:] for row in got["trace"]]
    got = page.evaluate(RUN, [300, {"hold": 60 / KMH, "steer": 1}, 1])
    shift = trace[-1][0]
    trace += [[row[0] + shift] + row[1:] for row in got["trace"]]
    return {"most_g": round(max(sideways(trace)) / G, 3), "speed_end": round(trace[-1][4] * KMH, 1)}


def leaning(page, site, on):
    """The motorbike in a steady turn at 40 km/h on the pad, and the most it leans with the bars hard over at 60."""
    sit(page, "bike", site["x"], site["z"], heading(site), 40 / KMH, on, pad=True)
    page.evaluate(RUN, [480, {"hold": 40 / KMH, "steer": 0.5}, 0])
    got = page.evaluate(RUN, [240, {"hold": 40 / KMH, "steer": 0.5}, 1])
    trace = got["trace"]
    radius = circle([(row[1], row[2]) for row in trace])
    speed = statistics.fmean(row[4] for row in trace)
    shown = statistics.fmean(abs(row[10]) for row in trace)
    law = math.atan(speed * speed / (radius * G))
    sit(page, "bike", site["x"], site["z"], heading(site), 60 / KMH, on, pad=True)
    got = page.evaluate(RUN, [600, {"hold": 60 / KMH, "steer": 1}, 1])
    most = max(abs(row[10]) for row in got["trace"])
    return {"radius": round(radius, 1), "kmh": round(speed * KMH, 1), "lean": round(math.degrees(shown), 1), "law": round(math.degrees(law), 1),
            "off": round(abs(math.degrees(shown - law)), 1), "most": round(math.degrees(most), 1)}


def on_a_slope(page, site, on):
    """Facing uphill on a real slope: four seconds with nothing held, then four with the handbrake."""
    h = heading(site)
    out = {"grade": round(site["grade"] * 100, 1)}
    for name, held in (("free", {}), ("held", {"space": 1})):
        sit(page, "sedan", site["x"], site["z"], h, 0, on)
        page.evaluate(RUN, [240, held, 0])
        now = page.evaluate(READ)
        out[name] = round((now["x"] - site["x"]) * -site["dx"] + (now["z"] - site["z"]) * -site["dz"], 3)      # metres downhill
    return out


def nothing_for_free(page, site, on):
    """No pedal on the pad from 20 m/s with the wheel turned: how often the speed rose. Then dropped from 25 m."""
    sit(page, "sedan", site["x"], site["z"], heading(site), 20, on, pad=True)
    got = page.evaluate(RUN, [600, {"steer": 0.3}, 0])
    out = {"rose": got["rose"], "left": round(got["speed"], 2)}
    sit(page, "sedan", site["x"], site["z"], heading(site), 0, on, pad=True, y=25)
    got = page.evaluate(RUN, [90, {}, 1])
    air = [row for row in got["trace"] if row[8] == 1]
    if len(air) > 20:
        out["fall"] = round(-(air[-1][7] - air[0][7]) / (air[-1][0] - air[0][0]), 3)
    else:
        out["fall"] = None
    return out


def into_walls(page, walls, on, top):
    """Flat out at each building: is the car ever inside it, and does it lose health."""
    inside = unhurt = 0
    worst = []
    for wall in walls:
        start = sit(page, "sedan", wall["x"], wall["z"], wall["h"], top, on)
        got = page.evaluate(RUN, [150, {"w": 1}, 1])
        spots = page.evaluate("(rows) => rows.map((r) => { const P = NEON.batam.phys, s = Math.sin(r[3]) * 1.35, c = Math.cos(r[3]) * 1.35;"
                              " return P.inside(r[1], r[2]) || P.inside(r[1] + s, r[2] + c) || P.inside(r[1] - s, r[2] - c); })", got["trace"])
        end = page.evaluate(READ)
        hp = end.get("hp", 0) if end.get("car") else 0
        if any(spots):
            inside += 1
            worst.append(wall["i"])
        if hp >= start["hp"]:
            unhurt += 1
    return {"buildings": len(walls), "inside": inside, "unhurt": unhurt, "kmh": round(top * KMH), "which": worst[:5]}


def into_the_sea(page, shore, on):
    """Driven at the shore at 15 m/s with the pedal down: how far past the shore, and where the player ends up."""
    sit(page, "sedan", shore["x"], shore["z"], shore["h"], 15, on)
    past = 0.0
    sank = 0.0
    for _ in range(12):
        got = page.evaluate(RUN, [60, {"w": 1}, 2])
        for row in got["trace"]:
            past = max(past, (row[1] - shore["sx"]) * shore["dx"] + (row[2] - shore["sz"]) * shore["dz"])
            sank = min(sank, row[6])
        if not got["car"]:
            break
    end = page.evaluate(READ)
    return {"past": round(past, 1), "sank": round(-sank, 2), "out": not end.get("car"), "on_land": end.get("mask") == 1 or bool(end.get("road")), "state": end.get("state")}


def every_class(page, site, on):
    """The six classes that are not the sedan or the motorbike, on the same straight, in the built game."""
    out = {}
    for kind, real in CLASSES.items():
        row = straight_line(page, site, kind, on, real["upto"])
        mu = page.evaluate("k => NEON.batam.phys.specs[k].mu", kind)
        row["brake_law"] = round((row["brake_from"] / KMH) ** 2 / (2 * mu * G) * 0.95, 2)      # its own tyres, less 5% for the air
        out[kind] = row
    return out


def crashing(page, site, on):
    """One vehicle driven into a standing one on the pad: speeds along the line before and after, from the game."""
    out = []
    for mine, other in CRASHES:
        sit(page, mine, site["x"], site["z"], heading(site), CRASH_SPEED, on, pad=True)
        got = page.evaluate("([kind, gap]) => NEON.batam.phys.crash(kind, gap)", [other, 14])
        if not got:
            out.append({"mine": mine, "other": other, "met": False})
            continue
        before = got["mMine"] * got["before"]
        after = got["mMine"] * got["mine"] + got["mOther"] * got["other"]
        out.append({"mine": mine, "other": other, "met": True, "kg": [got["mMine"], got["mOther"]],
                    "before": round(got["before"], 2), "mine_after": round(got["mine"], 2), "other_after": round(got["other"], 2),
                    "momentum_off": round(abs(after - before) / before, 4),
                    "energy_left": round((got["mMine"] * got["mine"] ** 2 + got["mOther"] * got["other"] ** 2) / (got["mMine"] * got["before"] ** 2), 3),
                    "hurt": [round(got["hurtMine"], 1), round(got["hurtOther"], 1)]})
    return out


def arithmetic():
    node = shutil.which("node")
    if not node:
        return None
    done = subprocess.run([node, str(ROOT / "test" / "batam_physics_core.js")], capture_output=True, text=True, timeout=120)
    return json.loads(done.stdout) if done.returncode == 0 else None


def between(value, band):
    return value is not None and band[0] <= value <= band[1]


def main():
    print(f"Batam, how it drives, seed {SEED}, {GAME.stat().st_size / 1024:.0f} KB", flush=True)
    measured = {}
    with sync_playwright() as pw:
        browser = pw.chromium.launch(channel="chrome", headless=not WINDOW, args=BASE_ARGS + EXTRA_ARGS)
        page = open_batam(browser)
        sites = page.evaluate(FIND_SITES, [SEED, BUILDINGS])
        missing = [name for name in ("straight", "slope", "shore") if not sites[name]] + (["walls"] if len(sites["walls"]) < BUILDINGS else [])
        if missing:
            print("not found on the map:", missing, flush=True)
        s = sites["straight"]
        print(f"straight: {s['len']:.0f} m of {s['name'] or 'a road without a name'} (class {s['cls']}), steepest {s['steep'] * 100:.2f}%, rise {s['rise']:.2f} m" if s else "straight: none", flush=True)
        print(f"slope: {sites['slope']['grade'] * 100:.1f}% on {sites['slope']['name'] or 'a road without a name'}" if sites["slope"] else "slope: none", flush=True)
        for label, on in (("old", False), ("new", True)):
            m = measured[label] = {}
            steps = [
                ("car", lambda: straight_line(page, s, "sedan", on)),
                ("bike", lambda: straight_line(page, s, "bike", on)),
                ("corner", lambda: cornering(page, s, on)),
                ("lean", lambda: leaning(page, s, on)),
                ("slope", lambda: on_a_slope(page, sites["slope"], on)),
                ("free", lambda: nothing_for_free(page, s, on)),
                ("walls", lambda: into_walls(page, sites["walls"], on, (m.get("car") or {}).get("top", 120) / KMH)),
                ("sea", lambda: into_the_sea(page, sites["shore"], on)),
            ]
            if on:                              # the two checks of round 3: the new model only
                steps += [("classes", lambda: every_class(page, s, on)), ("crash", lambda: crashing(page, s, on))]
            for name, step in steps:
                try:
                    m[name] = step()
                except Exception as error:                      # a step that cannot run is a failed gate, not a crash
                    m[name] = {"error": str(error)[:200]}
                    page.context.close()
                    page = open_batam(browser)
                print(f"  {label} {name}: {json.dumps(m[name])}", flush=True)
            page.evaluate("() => { NEON.batam.phys.cfg.on = true; NEON.batam.phys.cfg.pad = false; }")
        browser.close()
    core = arithmetic()

    def gate(number, name, verdict):
        """verdict(m) -> (state, detail) for one model's figures."""
        row = {"name": name}
        for label in ("old", "new"):
            try:
                state, detail = verdict(measured[label])
            except (KeyError, TypeError) as error:
                state, detail = False, f"not measured ({error})"
            row[label] = {"state": "NOT RUN" if state is None else "PASS" if state else "FAIL", "detail": detail}
        rows[number] = row
        print(f"{row['new']['state']:<8}P{number}. {name}   {row['new']['detail']}   [before: {row['old']['state']}, {row['old']['detail']}]", flush=True)

    gate(1, "100-0 km/h", lambda m: (between(m["car"]["brake_100"], BRAKE) and m["car"]["brake_100"] >= BRAKE_LAW and m["car"]["brake_turned"] <= TURNED,
                                     f"{m['car']['brake_100']} m (from {m['car']['brake_from']} km/h: {m['car']['brake']} m in {m['car']['brake_s']} s, turned {m['car']['brake_turned']} deg on the way, {TURNED:.0f} allowed); real about 40, band {BRAKE[0]} to {BRAKE[1]}, the law allows no less than {BRAKE_LAW:.1f}"))
    gate(2, "0-100 km/h and top speed of the sedan", lambda m: (between(m["car"]["t100"], T100) and between(m["car"]["top"], TOP_CAR),
                                                              f"{m['car']['t100']} s (real 12, band {T100[0]} to {T100[1]}), {m['car']['top']} km/h (real 170, band {TOP_CAR[0]} to {TOP_CAR[1]})"))
    gate(3, "top speed of the motorbike", lambda m: (between(m["bike"]["top"], TOP_BIKE) and m["bike"]["brake"] >= m["bike"]["brake_law"] and m["bike"]["brake_turned"] <= TURNED,
                                                   f"{m['bike']['top']} km/h (real 100 to 110, band {TOP_BIKE[0]} to {TOP_BIKE[1]}); its brakes from {m['bike']['brake_from']} km/h: {m['bike']['brake']} m in {m['bike']['brake_s']} s "
                                                   f"(the law allows no less than {m['bike']['brake_law']}), turned {m['bike']['brake_turned']} deg on the way ({TURNED:.0f} allowed)"))
    gate(4, "the most the sedan corners", lambda m: (between(m["corner"]["most_g"], CORNER), f"{m['corner']['most_g']} g (real 0.8 to 1.0; its tyres hold 1.0)"))
    gate(5, "the lean of the motorbike", lambda m: (m["lean"]["off"] <= LEAN_WITHIN and m["lean"]["most"] <= LEAN_MOST and m["lean"]["lean"] > 1,
                                                  f"{m['lean']['lean']} deg shown at {m['lean']['kmh']} km/h round {m['lean']['radius']} m, the law says {m['lean']['law']} ({m['lean']['off']} off, {LEAN_WITHIN} allowed); the most with the bars hard over {m['lean']['most']} (50 allowed)"))

    def slope_verdict(m):
        game = m["slope"]["free"] > 1.0 and abs(m["slope"]["held"]) < 0.05
        text = f"a {m['slope']['grade']}% slope of the map: rolled {m['slope']['free']} m downhill in 4 s with nothing held, {m['slope']['held']} m with the handbrake"
        if core is None:
            return (None if game else False), text + "; the arithmetic was NOT RUN (no node)"
        off = abs(core["sedan"]["slopeA"] - core["sedan"]["slopeLaw"]) / core["sedan"]["slopeLaw"]
        return game and off <= SLOPE_WITHIN and core["sedan"]["slopeHeld"] == 0, text + f"; arithmetic (the new model only), 10% slope: {core['sedan']['slopeA']} m/s2 against {core['sedan']['slopeLaw']} by the law ({off * 100:.1f}% off)"

    gate(6, "gravity along a slope", slope_verdict)
    gate(7, "nothing for free", lambda m: (m["free"]["rose"] == 0 and m["free"]["fall"] is not None and abs(m["free"]["fall"] - G) / G <= FALL_WITHIN,
                                         f"the speed rose in {m['free']['rose']} of 600 steps with no pedal (20 m/s down to {m['free']['left']}); falls at {m['free']['fall']} m/s2 (9.81 within 2%)"))
    gate(8, "no going through walls", lambda m: (m["walls"]["buildings"] >= BUILDINGS and m["walls"]["inside"] == 0 and m["walls"]["unhurt"] == 0,
                                               f"{m['walls']['buildings']} buildings at {m['walls']['kmh']} km/h: inside a footprint {m['walls']['inside']} times, unhurt {m['walls']['unhurt']} times"))
    gate(9, "the sea is water", lambda m: (m["sea"]["past"] >= PAST_SHORE and m["sea"]["out"] and m["sea"]["on_land"] and m["sea"]["state"] == "play",
                                         f"{m['sea']['past']} m past the shore, sank {m['sea']['sank']} m, player out of the car: {m['sea']['out']}, back on land: {m['sea']['on_land']}"))

    def later(number, name, verdict):
        """A check added after the rubric was frozen: the new model only."""
        try:
            state, detail = verdict(measured["new"])
        except (KeyError, TypeError) as error:
            state, detail = False, f"not measured ({error})"
        rows[number] = {"name": name, "old": {"state": "NOT RUN", "detail": "added in round 3, the new model only"},
                        "new": {"state": "PASS" if state else "FAIL", "detail": detail}}
        print(f"{rows[number]['new']['state']:<8}P{number}. {name}   {detail}", flush=True)

    def classes_verdict(m):
        good = True
        parts = []
        for kind, real in CLASSES.items():
            row = m["classes"][kind]
            fine = (row["t100"] is not None and abs(row["t100"] - real["t"]) <= WITHIN * real["t"] and abs(row["top"] - real["top"]) <= WITHIN * real["top"]
                    and row["brake"] >= row["brake_law"] and row["brake_turned"] <= TURNED)
            good = good and fine
            parts.append(f"{kind}{'' if fine else ' (FAIL)'}: 0-{real['upto']:.0f} km/h {row['t100']} s (real {real['t']}), top {row['top']} km/h (real {real['top']:.0f}), "
                         f"brakes from {row['brake_from']} km/h {row['brake']} m (its tyres allow no less than {row['brake_law']}), turned {row['brake_turned']} deg")
        return good, "; ".join(parts)

    def crash_verdict(m):
        good = True
        parts = []
        for row in m["crash"]:
            fine = row["met"] and row["momentum_off"] <= MOMENTUM_WITHIN and row["energy_left"] <= 1.0 and row["other_after"] > 0 and all(hurt > 0 for hurt, change in zip(row["hurt"], (row["before"] - row["mine_after"], row["other_after"])) if abs(change) >= HURT_FROM)
            good = good and fine
            parts.append(f"{row['mine']} into a standing {row['other']}: they did not meet" if not row["met"] else
                         f"{row['mine']} ({row['kg'][0]} kg) at {row['before']} m/s into a standing {row['other']} ({row['kg'][1]} kg){'' if fine else ' (FAIL)'}: "
                         f"{row['mine_after']} and {row['other_after']} m/s after, mass x speed {row['momentum_off'] * 100:.1f}% off ({MOMENTUM_WITHIN * 100:.0f} allowed), "
                         f"{row['energy_left'] * 100:.0f}% of the energy left, health lost {row['hurt'][0]} and {row['hurt'][1]}")
        return good and len(m["crash"]) == len(CRASHES), "; ".join(parts)

    later(13, "every other class against its real counterpart (15%)", classes_verdict)
    later(14, "two vehicles keep what they carry between them", crash_verdict)

    unique = sorted(set(problems))
    passed = sum(1 for r in rows.values() if r["new"]["state"] == "PASS")
    before = sum(1 for r in rows.values() if r["old"]["state"] == "PASS")
    failed = sum(1 for r in rows.values() if r["new"]["state"] == "FAIL")
    if unique:
        print("console errors or warnings:", unique[:6], flush=True)
    (ROOT / "test" / "batam-physics-result.json").write_text(json.dumps({"seed": SEED, "sites": {k: v for k, v in sites.items() if k != "walls"}, "gates": rows, "measured": measured, "arithmetic": core, "console": unique[:8]}, indent=2), encoding="utf-8")
    facts = ["# How the Batam map drives: what was measured", "",
             f"Built game ({GAME.stat().st_size / 1024:.0f} KB), real Chrome, seed {SEED}. Old = the driving the map had before, new = the model of src/03h-batam-physics.js.", "",
             "| gate | what | old model | new model |", "|---|---|---|---|"]
    for number, row in rows.items():
        facts.append(f"| P{number} | {row['name']} | {row['old']['state']}: {row['old']['detail']} | {row['new']['state']}: {row['new']['detail']} |")
    if core:
        facts += ["", "Arithmetic of the same model outside a browser (node test/batam_physics_core.js), every vehicle of the map:", "",
                  "| vehicle | 0-100 km/h s | top km/h | brakes m (from km/h) | on wet tarmac m | most cornering g | full brakes on a 2% side slope: m, degrees turned | sliding sideways from 15 m/s: m (friction at 0.82 g: 13.99) | fastest stop against what tyres, air and engine allow | a minute flat out, hands off, on a 2% side slope: degrees turned |",
                  "|---|---|---|---|---|---|---|---|---|---|"]
        for kind, row in core.items():
            facts.append(f"| {kind} | {row['t100']} | {row['top']} | {row['brake']} ({row['brakeFrom']}) | {row['brakeWet']} | {row['latG']} | {row['brakeCamber']}, {row['brakeCamberTurned']} | {row['slide']} | {row['stopsOverLimit']} | {row.get('flatOutTurned')} |")
        facts += ["", "P13 and P14 were added after the rubric was frozen (round 3) and are measured in the built game on the new model only. "
                  "Every class has a real counterpart: mass, wheelbase, torque, power and limiter are the maker's; gear ratios, drag area, "
                  "tyre grip and what the engine has to spin up are set so that the timed run and the top speed come out as the maker's."]
    (ROOT / "test" / "batam-physics-facts.md").write_text("\n".join(facts) + "\n", encoding="utf-8")
    print(f"PHYSICS {passed}/{len(rows)} gates (the old model: {before}/9 of the nine it was measured on)" + (f", {failed} failed" if failed else ""), flush=True)
    sys.exit(1 if failed or unique or passed < len(rows) else 0)


if __name__ == "__main__":
    main()
