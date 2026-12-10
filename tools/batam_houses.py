"""The buildings of Batam that OpenStreetMap does not have yet, for the bigger offline build.

    python tools/batam_houses.py            download what is missing, then build
    python tools/batam_houses.py --fetch    download only
    python tools/batam_houses.py --offline  build from the cache, never touch the network

Source (nothing is drawn by hand):
  Overture Maps Foundation, buildings theme, release RELEASE below (ODbL). Inside Batam's box it holds the
  buildings of OpenStreetMap and, where OpenStreetMap has none, footprints that Google (Open Buildings) and
  Microsoft (ML Buildings) traced from pictures taken from above. Only those traced ones are taken here: the
  game already carries OpenStreetMap's own buildings (tools/batam_import.py).

What is left out, and counted when the tool runs:
  a footprint Google itself is less than CONFIDENCE sure of, one smaller than MIN_AREA, one that touches a
  building the game already has, one that stands in the sea or outside the map, and one that a road's middle
  line runs through or close by (ROAD_GAP). A footprint that only reaches into the edge of a road stays: the
  game draws such a wall back to the kerb, as it does for OpenStreetMap's.

No height comes with these footprints. The kind and the floors are guessed from the size and the land use
around, by the rules batam_import.py uses for a building without tags.

Outputs:
  src/hd/01-batam-houses.js       the footprints, packed in the form 03d-batam-data.js reads for buildings
  test/batam-houses-ref.json.gz   positions of a sample straight from the download, for test/batam_hd.py

Needs Python 3.9+, numpy, shapely 2 and pyarrow. The download (about 29 MB) stays in tools/.batam-cache/houses/.
"""
import base64
import gzip
import json
import math
import os
import random
import sys
import time
import zlib
from collections import Counter
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import batam_import as bi  # noqa: E402

ROOT = bi.ROOT
CACHE = bi.CACHE / "houses"
RAW = CACHE / "overture-buildings.parquet"
OUT_JS = ROOT / "src" / "hd" / "01-batam-houses.js"
OUT_REF = ROOT / "test" / "batam-houses-ref.json.gz"

RELEASE = "2026-11-18.0"
# the one file of that release whose box holds Batam, as the release's own index (overturemaps 0.x, STAC) names it
KEY = (f"overturemaps-us-west-2/release/{RELEASE}/theme=buildings/type=building/"
       "part-00339-4da28329-7c6f-56a0-a385-f18961f782c8-c000.zstd.parquet")
CONFIDENCE = 0.70       # Google's score for its own footprint; its documentation offers 0.65, 0.7 and 0.75
MIN_AREA = 12.0         # square metres
ROAD_GAP = 1.0          # metres between a road's middle line and a footprint that is kept
MOST_INTO = float(os.environ.get("BATAM_HOUSES_INTO", "3.6"))      # metres a kept footprint may reach into a road's edge
SAMPLE = 600            # footprints in the test reference
HALF_ONEWAY = [3.75, 3.75, 3.5, 3, 2.5, 2.5, 2.2, 2]      # as B_HALF_ONEWAY and B_HALF_TWOWAY in 03d-batam-data.js
HALF_TWOWAY = [7, 6.5, 5, 4, 3.25, 3, 2.5, 2.2]


def say(text):
    print(time.strftime("%H:%M:%S"), text, flush=True)


def fetch():
    if RAW.exists() and RAW.stat().st_size > 1_000_000:
        return
    import pyarrow.compute as pc
    import pyarrow.dataset as ds
    import pyarrow.fs as fs
    import pyarrow.parquet as pq

    CACHE.mkdir(parents=True, exist_ok=True)
    proxy = os.environ.get("HTTPS_PROXY") or os.environ.get("https_proxy")
    options = {"anonymous": True, "region": "us-west-2", "connect_timeout": 30, "request_timeout": 180}
    if proxy:
        options["proxy_options"] = proxy
    dataset = ds.dataset(KEY, filesystem=fs.S3FileSystem(**options), format="parquet")
    inside = ((pc.field("bbox", "xmin") < bi.EAST) & (pc.field("bbox", "xmax") > bi.WEST)
              & (pc.field("bbox", "ymin") < bi.NORTH) & (pc.field("bbox", "ymax") > bi.SOUTH))
    table = dataset.to_table(filter=inside, columns=["id", "geometry", "bbox", "sources", "height", "num_floors"])
    pq.write_table(table, RAW, compression="zstd")
    say(f"downloaded {table.num_rows} buildings of Overture {RELEASE}: {RAW.stat().st_size / 1e6:.1f} MB")


def half_width(way):
    _, cls, oneway, _, lanes, _, _ = way
    if lanes:
        return max(2.0, min(9.0, lanes * 1.7 + 0.3))
    return (HALF_ONEWAY if oneway else HALF_TWOWAY)[cls]


def build():
    import numpy as np
    import pyarrow.parquet as pq
    import shapely
    from shapely.geometry import LineString, Polygon
    from shapely.strtree import STRtree

    started = time.time()
    table = pq.read_table(RAW)
    sources = table.column("sources").to_pylist()
    ids = table.column("id").to_pylist()
    raw_size = RAW.stat().st_size
    by_source = Counter(entry[0]["dataset"] for entry in sources)
    say(f"Overture {RELEASE} in the box: {table.num_rows} buildings {dict(by_source)}")

    traced = [i for i, entry in enumerate(sources) if entry[0]["dataset"] != "OpenStreetMap"]
    left = Counter()
    confident = []
    for i in traced:
        first = sources[i][0]
        if first["dataset"] == "Google Open Buildings" and (first.get("confidence") or 0) < CONFIDENCE:
            left["Google is less than %.2f sure" % CONFIDENCE] += 1
            continue
        confident.append(i)
    wkb = table.column("geometry").take(confident).to_pylist()
    lonlat = shapely.from_wkb(wkb)
    parts = shapely.get_num_geometries(lonlat)
    whole = []
    for geometry, count in zip(lonlat, parts):
        if count > 1:
            geometry = max(geometry.geoms, key=lambda g: g.area)
        whole.append(geometry)
    lonlat = np.array(whole, dtype=object)
    middle_lonlat = shapely.centroid(lonlat)
    shapes = shapely.transform(lonlat, lambda c: np.column_stack(((c[:, 0] - bi.LON0) * bi.M_LON, (c[:, 1] - bi.LAT0) * bi.M_LAT)))
    shapes = shapely.make_valid(shapes)
    keep = shapely.get_type_id(shapes) == 3
    left["not one plain outline"] += int((~keep).sum())
    area = shapely.area(shapes)
    small = keep & (area < MIN_AREA)
    left[f"smaller than {MIN_AREA:.0f} square metres"] += int(small.sum())
    keep &= ~small

    centre = shapely.centroid(shapes)
    cx, cy = shapely.get_x(centre), shapely.get_y(centre)
    bounds = shapely.bounds(shapes)
    inside = ((cx > bi.XMIN + 1) & (cx < bi.XMAX - 1) & (cy > bi.YMIN + 1) & (cy < bi.YMAX - 1)
              & (bounds[:, 0] > bi.XMIN) & (bounds[:, 2] < bi.XMAX) & (bounds[:, 1] > bi.YMIN) & (bounds[:, 3] < bi.YMAX))
    left["outside the map"] += int((keep & ~inside).sum())
    keep &= inside

    say("the game's own buildings")
    own = []
    for element in bi.load("buildings"):
        if element["type"] != "way" or len(element.get("geometry", [])) < 4:
            continue
        polygon = Polygon(bi.way_xy(element))
        if not polygon.is_valid:
            polygon = polygon.buffer(0)
        if not polygon.is_empty:
            own.append(polygon)
    touching = np.zeros(len(shapes), dtype=bool)
    touching[STRtree(own).query(shapes, predicate="intersects")[0]] = True
    left["touches a building the game has"] += int((keep & touching).sum())
    keep &= ~touching

    say("roads, coast, land use")
    _, _, road_ways, _, _ = bi.build_roads()
    _, _, land_faces, _ = bi.build_coast()
    _, _, land_shapes = bi.build_land()
    on_land = np.zeros(len(shapes), dtype=bool)
    on_land[STRtree(list(land_faces)).query(centre, predicate="within")[0]] = True
    water = [polygon for code, polygon, _ in land_shapes if code == 7]
    in_water = np.zeros(len(shapes), dtype=bool)
    in_water[STRtree(water).query(centre, predicate="within")[0]] = True
    wet = ~on_land | in_water
    left["in the sea or on water"] += int((keep & wet).sum())
    keep &= ~wet

    lines = [LineString([bi.xy(lat, lon) for lat, lon in way[6]]) for way in road_ways]
    halves = np.array([half_width(way) for way in road_ways])
    line_tree = STRtree(lines)
    crossed = np.zeros(len(shapes), dtype=bool)
    crossed[line_tree.query(shapes, predicate="dwithin", distance=ROAD_GAP)[0]] = True
    left[f"a road's middle line within {ROAD_GAP:.0f} m"] += int((keep & crossed).sum())
    keep &= ~crossed
    pairs = line_tree.query(shapes, predicate="dwithin", distance=9.0)
    gap = shapely.distance(shapes[pairs[0]], np.array(lines, dtype=object)[pairs[1]]) - halves[pairs[1]]
    into = np.zeros(len(shapes))
    np.maximum.at(into, pairs[0], -gap)
    reaching = keep & (into > 0)
    deep = keep & (into > MOST_INTO)
    left[f"more than {MOST_INTO:.1f} m into a road's edge"] += int(deep.sum())
    keep &= ~deep
    for reach in (0.5, 1, 1.5, 2, 2.5, 3, 3.6):
        if reach <= MOST_INTO:
            say(f"  kept although they reach more than {reach} m into a road's edge: {int((keep & (into > reach)).sum())}")

    index = np.flatnonzero(keep)
    shapes, centre, cx, cy, area = shapes[index], centre[index], cx[index], cy[index], area[index]
    middle_lonlat = middle_lonlat[index]
    kept_rows = [confident[i] for i in index]
    kept_source = Counter(sources[i][0]["dataset"] for i in kept_rows)
    say(f"kept {len(index)} of {len(traced)} traced footprints {dict(kept_source)}")
    for reason, count in left.most_common():
        say(f"  left out, {reason}: {count}")

    # ----- kind and floors: the importer's rules for a building without tags -----
    envelope = shapely.oriented_envelope(shapes)
    ratio = area / np.maximum(shapely.area(envelope), 1e-6)
    s_x0, s_y0 = bi.xy(bi.STAGE1[0], bi.STAGE1[1])
    s_x1, s_y1 = bi.xy(bi.STAGE1[2], bi.STAGE1[3])
    stage1 = (cx >= s_x0) & (cx <= s_x1) & (cy >= s_y0) & (cy <= s_y1)
    is_rect = ratio >= np.where(stage1, 0.93, 0.85)
    zone = np.zeros(len(shapes), dtype=int)
    zone_shapes = [(code, polygon) for code, polygon, _ in land_shapes if code in (4, 5, 6)]
    hits = STRtree([polygon for _, polygon in zone_shapes]).query(centre, predicate="within")
    for building, shape in zip(hits[0], hits[1]):
        zone[building] = max(zone[building], zone_shapes[shape][0])
    major = [line for line, way in zip(lines, road_ways) if way[1] <= 3]
    near = np.zeros(len(shapes), dtype=bool)
    near[STRtree(major).query(centre, predicate="dwithin", distance=45)[0]] = True

    records = []
    kinds = Counter()
    for i in range(len(shapes)):
        size = float(area[i])
        luck = bi.mix(zlib.crc32(ids[kept_rows[i]].encode("ascii")))
        if (zone[i] == 6 and size >= 300) or (size >= 2500 and zone[i] != 5):
            kind, floors = 2, 2 + (size > 4000)
        elif (zone[i] == 5 and size >= 350) or (size >= 600 and zone[i] != 4):
            kind, floors = 3, 3 + int(luck * 3) + (size > 2500)
        elif near[i] and zone[i] != 4 and 30 <= size <= 350:
            kind, floors = 1, 2 + (luck < 0.45)
        else:
            kind, floors = 0, 2 if (size > 110 and luck < 0.35) else 1
        kinds[bi.KINDS[kind]] += 1
        if is_rect[i]:
            corners = list(envelope[i].exterior.coords)[:4]
            ex, ey = corners[1][0] - corners[0][0], corners[1][1] - corners[0][1]
            side_a = math.hypot(ex, ey)
            side_b = math.hypot(corners[2][0] - corners[1][0], corners[2][1] - corners[1][1])
            angle = math.degrees(math.atan2(ey, ex)) % 180
            if angle >= 90:
                angle -= 90
                side_a, side_b = side_b, side_a
            step = int(round(angle / 90 * 256))
            if step == 256:
                step = 0
                side_a, side_b = side_b, side_a
            mid = envelope[i].centroid
            first = (int(round((mid.x - bi.X0) * 4)), int(round((-mid.y - bi.Z0) * 4)))
            shrink = math.sqrt(size / max(side_a * side_b, 1e-6))
            body = ("rect", max(2, int(round(side_a * shrink * 2))), max(2, int(round(side_b * shrink * 2))), step)
        else:
            outline = shapes[i].simplify(0.6)
            if outline.geom_type != "Polygon" or len(outline.exterior.coords) > 61:
                outline = shapes[i].simplify(1.5)
            if outline.geom_type != "Polygon":
                outline = envelope[i]
            ring = list(shapely.geometry.polygon.orient(outline, 1.0).exterior.coords)[:-1]
            q = []
            for x, y in ring:
                point = (int(round((x - bi.X0) * 4)), int(round((-y - bi.Z0) * 4)))
                if not q or q[-1] != point:
                    q.append(point)
            if len(q) > 1 and q[0] == q[-1]:
                q.pop()
            if len(q) < 3:
                continue
            q = q[:250]
            first = q[0]
            body = ("poly", q)
        key_x, key_z = first[0] / 4, first[1] / 4
        band = int((key_z % bi.CHUNK) // 16)
        order = (int(key_z // bi.CHUNK), int(key_x // bi.CHUNK), band, key_x if band % 2 == 0 else -key_x)
        records.append((order, first, kind | ((floors - 1) << 3), body, i))
    records.sort(key=lambda record: record[0])

    s_head, s_x, s_z, s_side, s_angle, s_kind, s_poly = bi.W(), bi.W(), bi.W(), bi.W(), bi.W(), bi.W(), bi.W()
    lx = lz = last_angle = 0
    rects = poly_points = 0
    for _, first, kind_byte, body, _ in records:
        s_x.s(first[0] - lx)
        s_z.s(first[1] - lz)
        lx, lz = first
        s_kind.byte(kind_byte)
        if body[0] == "rect":
            s_head.u(0)
            s_side.u(body[1])
            s_side.u(body[2])
            s_angle.byte(body[3] - last_angle)
            last_angle = body[3]
            rects += 1
        else:
            points = body[1]
            s_head.u(len(points))
            px, pz = points[0]
            for x, z in points[1:]:
                s_poly.s(x - px)
                s_poly.s(z - pz)
                px, pz = x, z
            poly_points += len(points)
    streams = [bytes(s.b) for s in (s_head, s_x, s_z, s_side, s_angle, s_kind, s_poly)]     # bHead bX bZ bSide bAngle bKind bPoly
    blob = b"".join(streams)
    packed = zlib.compress(blob, 9)
    text = base64.b64encode(packed).decode("ascii")
    credit = (f"More buildings: Overture Maps Foundation, release {RELEASE} (ODbL): footprints of Google Open Buildings "
              "and Microsoft ML Buildings where OpenStreetMap has none.")
    OUT_JS.parent.mkdir(exist_ok=True)
    OUT_JS.write_text(
        f"// Buildings of Batam that OpenStreetMap does not have, packed by tools/batam_houses.py. {credit}\n"
        "// Do not edit: run the tool again.\n"
        f"const BATAM_HOUSES = {{ size: {len(blob)}, count: {len(records)}, rects: {rects}, polyPoints: {poly_points}, "
        f"sections: {json.dumps([len(s) for s in streams])}, release: '{RELEASE}', data: '{text}' }};\n",
        encoding="ascii", newline="\n")

    rng = random.Random(20261210)
    sample = rng.sample(range(len(records)), min(SAMPLE, len(records)))
    reference = {
        "source": f"Overture Maps {RELEASE}, buildings; centroid of the footprint as downloaded (degrees), its area in the map's metres",
        "release": RELEASE,
        "inBox": dict(by_source), "traced": len(traced), "kept": len(records), "keptBySource": dict(kept_source),
        "leftOut": dict(left), "kinds": dict(kinds), "ownBuildings": len(own),
        "sample": [],
    }
    for k in sample:
        i = records[k][4]
        point = middle_lonlat[i]
        reference["sample"].append({"lat": round(point.y, 7), "lon": round(point.x, 7), "area": round(float(area[i]), 1),
                                    "from": sources[kept_rows[i]][0]["dataset"]})
    OUT_REF.write_bytes(gzip.compress(json.dumps(reference, separators=(",", ":")).encode("utf-8"), 9, mtime=0))

    say(f"kinds {dict(kinds)}; {rects} rectangles, {len(records) - rects} outlines with {poly_points} points")
    say(f"size: downloaded {raw_size / 1e6:.1f} MB -> packed {len(blob) / 1e6:.2f} MB -> deflated {len(packed) / 1e6:.2f} MB"
        f" -> in the HTML (base64) {len(text) / 1e6:.2f} MB")
    say(f"done in {time.time() - started:.0f} s: {OUT_JS.relative_to(ROOT)}, {OUT_REF.relative_to(ROOT)}")


if __name__ == "__main__":
    if "--offline" not in sys.argv:
        fetch()
    if "--fetch" not in sys.argv:
        build()
