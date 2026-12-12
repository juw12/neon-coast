"""Draw every shaped car of src/01b-look.js without a browser: python tools/look_cars_sheet.py [out.png]

The body builder of part 1b (LOOK_CARS, lookCarSurface, lookCarParts) is run in node against vendor/three.min.js,
its triangles are written out and drawn here from the side, the front quarter and the rear quarter, flat shaded
and sorted by distance (so glass, which lies a few millimetres over the paint, comes out hatched: that is this
drawing, not the game). It also prints, for each kind: triangles, numbers that are not finite, and the smallest
step down the flank (deck over belt over widest line over lower edge; below zero the flank is folded).
Needs node, numpy and matplotlib. Run 16 shaped the six newer kinds with it before any browser saw them.
"""
import json
import subprocess
import sys
import tempfile
from pathlib import Path

import matplotlib
matplotlib.use("Agg")
import matplotlib.pyplot as plt
import numpy as np
from matplotlib.collections import PolyCollection

ROOT = Path(__file__).resolve().parent.parent
OUT = Path(sys.argv[1]) if len(sys.argv) > 1 else ROOT / "test" / "shots" / "look-cars-sheet.png"
COLORS = {"paint": None, "glass": (0.05, 0.08, 0.12), "seam": (0.04, 0.04, 0.05), "stripe": (0.94, 0.92, 0.88), "dark": (0.09, 0.09, 0.11),
          "chrome": (0.82, 0.84, 0.88), "front": (1.0, 0.96, 0.8), "tail": (1.0, 0.15, 0.15), "sign": (1.0, 0.89, 0.42)}
PAINT = (0.62, 0.16, 0.14)

HARNESS = """
const T = require(%s);
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const lerp = (a, b, f) => a + (b - a) * f;
const smooth = (a, b, v) => { const t = clamp((v - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
const radialTexture = () => null;
%s
%s
const out = {};
for (const type of Object.keys(LOOK_CARS)) {
  const parts = lookCarParts(type);
  const t = VEHICLE_TYPES[type];
  const d = LOOK_CARS[type];
  const surf = lookCarSurface(t, d);
  let worst = 9;
  for (let z = -t.len / 2; z <= t.len / 2; z += 0.02) {
    const belt = surf(z, 8)[1], mid = surf(z, 11)[1], low = surf(z, 14)[1], deck = surf(z, 0)[1];
    worst = Math.min(worst, belt - mid, mid - low, deck - belt);
  }
  const bins = {};
  let tris = 0, bad = 0;
  for (const name in parts.geos) {
    const g = parts.geos[name];
    const pos = Array.from(g.attributes.position.array);
    for (const v of pos) if (!Number.isFinite(v)) bad++;
    tris += g.index.count / 3;
    bins[name] = { pos: pos.map((v) => +v.toFixed(4)), idx: Array.from(g.index.array) };
  }
  tris += 4 * (parts.tyre.index.count + parts.rimGeo.index.count) / 3;
  out[type] = { len: t.len, wid: t.wid, tris, bad, worst: +worst.toFixed(3), roof: parts.roofY, axleY: d.axleY, track: d.track, wheel: d.wheel || 1, bins };
}
process.stdout.write(JSON.stringify(out));
"""


def build():
    look = (ROOT / "src" / "01b-look.js").read_text(encoding="utf-8")
    entities = (ROOT / "src" / "02-entities.js").read_text(encoding="utf-8")
    cars = look[look.index("const LOOK_CARS = {"):look.index("function lookCar(type, colorHex)")]
    kinds = entities[entities.index("const VEHICLE_TYPES = {"):entities.index("const TRAFFIC_MIX")]
    with tempfile.TemporaryDirectory() as folder:
        script = Path(folder) / "cars.js"
        script.write_text(HARNESS % (json.dumps(str(ROOT / "vendor" / "three.min.js")), kinds, cars), encoding="utf-8")
        done = subprocess.run(["node", str(script)], capture_output=True, text=True, encoding="utf-8")
    if done.returncode:
        raise SystemExit(done.stderr[-2000:])
    return json.loads(done.stdout)


def draw(ax, car, name, yaw, pitch):
    yaw, pitch = np.radians(yaw), np.radians(pitch)
    forward = np.array([-np.sin(yaw) * np.cos(pitch), -np.sin(pitch), -np.cos(yaw) * np.cos(pitch)])
    right = np.cross(forward, [0, 1, 0])
    right /= np.linalg.norm(right)
    up = np.cross(right, forward)
    light = np.array([0.35, 0.8, 0.45]) / np.linalg.norm([0.35, 0.8, 0.45])
    polys, colors, depths = [], [], []
    for bin_name, data in car["bins"].items():
        if not data["idx"]:
            continue
        p = np.array(data["pos"]).reshape(-1, 3)[np.array(data["idx"]).reshape(-1, 3)]
        normal = np.cross(p[:, 1] - p[:, 0], p[:, 2] - p[:, 0])
        size = np.linalg.norm(normal, axis=1)
        p, normal = p[size > 1e-12], normal[size > 1e-12] / size[size > 1e-12, None]
        if bin_name != "dark":
            seen = normal @ forward < 0
            p, normal = p[seen], normal[seen]
        shade = 0.35 + 0.65 * np.clip(np.abs(normal @ light) if bin_name == "dark" else normal @ light, 0, 1)
        polys.append(np.stack([p @ right, p @ up], axis=-1))
        colors.append(np.clip(np.array(COLORS[bin_name] or PAINT)[None, :] * shade[:, None], 0, 1))
        depths.append(p.mean(axis=1) @ forward)
    polys, colors, depths = np.concatenate(polys), np.concatenate(colors), np.concatenate(depths)
    order = np.argsort(-depths)
    ax.add_collection(PolyCollection(polys[order], facecolors=colors[order], edgecolors="none", antialiased=False))
    radius = 0.36 * car["wheel"]
    angle = np.linspace(0, 2 * np.pi, 40)
    for wz in (1, -1):
        for wx in (-1, 1):
            if np.array([wx, 0, 0]) @ forward >= 0.05:
                continue
            for share, colour, layer in ((1, (0.06, 0.06, 0.07), 3), (0.58, (0.75, 0.77, 0.8), 4)):
                ring = np.stack([np.full_like(angle, wx * car["track"]), car["axleY"] + share * radius * np.sin(angle),
                                 wz * car["len"] * 0.31 + share * radius * np.cos(angle)], axis=-1)
                ax.fill(ring @ right, ring @ up, color=colour, zorder=layer)
    ax.set_aspect("equal")
    ax.set_xlim(-3.0, 3.0)
    ax.set_ylim(-0.15, 2.2)
    ax.axhline(0, color="#555", lw=0.6)
    ax.set_xticks([])
    ax.set_yticks([])
    ax.set_facecolor("#8f98a3")
    ax.set_title(f"{name}  {car['len']} x {car['wid']} m, roof {car['roof']:.2f} m, {int(car['tris'])} triangles", fontsize=8)


def main():
    cars = build()
    for name, car in cars.items():
        print(f"{name}: {int(car['tris'])} triangles, {car['bad']} numbers not finite, smallest step down the flank {car['worst']} m, roof {car['roof']:.2f} m")
    fig, axes = plt.subplots(len(cars), 3, figsize=(15, 2.6 * len(cars)), facecolor="#8f98a3")
    for row, (name, car) in enumerate(cars.items()):
        for col, (yaw, pitch) in enumerate([(90, 0), (38, 14), (218, 14)]):
            draw(axes[row][col], car, name, yaw, pitch)
    fig.tight_layout()
    OUT.parent.mkdir(parents=True, exist_ok=True)
    fig.savefig(OUT, dpi=70)
    print(OUT)
    return 1 if any(car["bad"] or car["worst"] < 0 for car in cars.values()) else 0


if __name__ == "__main__":
    sys.exit(main())
