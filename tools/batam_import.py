"""Turn public map data for Batam into the compact map block the game carries.

    python tools/batam_import.py            download what is missing, then build
    python tools/batam_import.py --fetch    download only
    python tools/batam_import.py --offline  build from the cache, never touch the network

Sources (nothing in the map is drawn by hand):
  roads, coast, water, land use, buildings, places, districts
      (c) OpenStreetMap contributors, ODbL, through the Overpass API
  heights
      SRTM-format 1 arc second tiles (about 30 m) from the public AWS Terrain Tiles set

Outputs:
  src/00-batam-data.js    the map block: one base64 string (and its unpacked size) that build.py puts into NeonCoast.html
  test/batam-ref.json.gz  the raw OpenStreetMap road and landmark positions, untouched by the packing,
                          for test/batam.py to measure the game against

The raw downloads stay in tools/.batam-cache/ (not committed, about 100 MB).
Needs Python 3.9+, numpy, shapely 2 and pillow.
"""
import base64
import gzip
import json
import math
import re
import sys
import time
import urllib.parse
import urllib.request
import zlib
from collections import Counter, defaultdict
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
CACHE = ROOT / "tools" / ".batam-cache"
OUT_JS = ROOT / "src" / "00-batam-data.js"
OUT_REF = ROOT / "test" / "batam-ref.json.gz"

# ---------------------------------------------------------------- the area
SOUTH, WEST, NORTH, EAST = 0.955, 103.870, 1.215, 104.175      # Batam island and the first Barelang bridge
BBOX = f"{SOUTH},{WEST},{NORTH},{EAST}"
LAT0, LON0 = 1.085, 104.0225                                   # the game's origin (x east, z south, metres, 1:1)
# Stage 1, modelled with true footprints: Batam Centre, Nagoya, Jodoh, Harbour Bay, Batu Ampar
STAGE1 = (1.110, 103.985, 1.178, 104.070)
CHUNK = 256                                                    # metres; the game loads the map in squares of this size


def metres_per_degree(lat):
    """Length of one degree on the WGS84 ellipsoid at this latitude (north-south, east-west)."""
    p = math.radians(lat)
    north = 111132.92 - 559.82 * math.cos(2 * p) + 1.175 * math.cos(4 * p) - 0.0023 * math.cos(6 * p)
    east = 111412.84 * math.cos(p) - 93.5 * math.cos(3 * p) + 0.118 * math.cos(5 * p)
    return north, east


M_LAT, M_LON = metres_per_degree(LAT0)


def to_xz(lat, lon):
    return (lon - LON0) * M_LON, -(lat - LAT0) * M_LAT


X0, Z0 = to_xz(NORTH, WEST)        # north-west corner: lowest x and z
X1, Z1 = to_xz(SOUTH, EAST)

# ---------------------------------------------------------------- download
SERVERS = [
    "https://overpass-api.de/api/interpreter",
    "https://maps.mail.ru/osm/tools/overpass/api/interpreter",
    "https://overpass.private.coffee/api/interpreter",
    "https://overpass.kumi.systems/api/interpreter",
]
LAYERS = {
    "coast": f'way["natural"="coastline"]({BBOX}); out geom qt;',
    "roads": f'way["highway"]({BBOX}); out tags geom qt;',
    "places": (
        f'(node["place"]({BBOX}); node["amenity"~"place_of_worship|ferry_terminal|hospital|university"]({BBOX});'
        f' node["tourism"]({BBOX}); node["aeroway"]({BBOX}); node["historic"]({BBOX});'
        f' way["amenity"~"place_of_worship|ferry_terminal"]({BBOX}); way["tourism"]({BBOX});'
        f' way["bridge"]["name"]({BBOX}); way["landuse"~"industrial|harbour"]["name"]({BBOX});'
        f' way["leisure"]["name"]({BBOX}); way["shop"="mall"]({BBOX}); node["shop"="mall"]({BBOX});'
        f' way["aeroway"]({BBOX}); way["man_made"]["name"]({BBOX}); node["man_made"]["name"]({BBOX}););'
        f' out tags center qt;'
    ),
    "land": (
        f'(way["landuse"]({BBOX}); way["natural"~"water|wood|beach|scrub|wetland|sand"]({BBOX});'
        f' way["leisure"~"park|golf_course|pitch"]({BBOX}); way["aeroway"]({BBOX});'
        f' way["waterway"]({BBOX}); way["man_made"~"pier|bridge"]({BBOX});'
        f' relation["natural"="water"]({BBOX}); relation["landuse"]({BBOX});); out tags geom qt;'
    ),
    "buildings": f'way["building"]({BBOX}); out tags geom qt;',
    "extra": (
        f'(nwr["name"~"Engku Putri",i]["highway"!~"."]({BBOX}); nwr["place"="square"]({BBOX});'
        f' relation["boundary"="administrative"]["admin_level"~"6|7"]({BBOX});'
        f' nwr["landuse"~"harbour|port"]({BBOX}); nwr["industrial"~"port|shipyard"]({BBOX});'
        f' nwr["name"~"shipyard|galangan|pelabuhan",i]["highway"!~"."]({BBOX});); out tags center qt;'
    ),
    "admin": f'relation["boundary"="administrative"]["admin_level"~"6|7"]({BBOX}); out geom qt;',
}
DEM_TILES = ["N00E103", "N00E104", "N01E103", "N01E104"]
DEM_URL = "https://s3.amazonaws.com/elevation-tiles-prod/skadi/{folder}/{tile}.hgt.gz"


def say(text):
    print(time.strftime("%H:%M:%S"), text, flush=True)


def fetch_layer(name, rounds=10):
    target = CACHE / f"{name}.json"
    if target.exists() and target.stat().st_size > 1000:
        return True
    body = urllib.parse.urlencode({"data": f"[out:json][timeout:170];{LAYERS[name]}"}).encode()
    for attempt in range(rounds):
        for server in SERVERS:
            started = time.time()
            try:
                request = urllib.request.Request(server, data=body, headers={"User-Agent": "neon-coast-batam-import/1.0"})
                with urllib.request.urlopen(request, timeout=400) as response:
                    payload = response.read()
                if payload.lstrip()[:1] != b"{" or b'"elements"' not in payload[:2000]:
                    say(f"  {name}: {server} gave no data ({len(payload)} bytes)")
                    continue
                json.loads(payload)                       # a cut-off answer fails here and is not kept
                target.write_bytes(payload)
                say(f"  {name}: {len(payload) / 1e6:.2f} MB in {time.time() - started:.0f} s from {server}")
                return True
            except Exception as error:
                say(f"  {name}: {server} failed after {time.time() - started:.0f} s: {error}")
        time.sleep(20)
    say(f"  {name}: NOT DOWNLOADED after {rounds} rounds on {len(SERVERS)} servers")
    return False


def fetch_dem():
    folder = CACHE / "dem"
    folder.mkdir(parents=True, exist_ok=True)
    complete = True
    for tile in DEM_TILES:
        target = folder / f"{tile}.hgt.gz"
        done = False
        for attempt in range(4):
            if target.exists():
                try:
                    gzip.decompress(target.read_bytes())      # a cut-off download fails here
                    done = True
                    break
                except Exception:
                    target.unlink()
            started = time.time()
            try:
                with urllib.request.urlopen(DEM_URL.format(folder=tile[:3], tile=tile), timeout=300) as response:
                    target.write_bytes(response.read())
                say(f"  heights {tile}: {target.stat().st_size / 1e6:.2f} MB in {time.time() - started:.0f} s")
            except Exception as error:
                say(f"  heights {tile}: failed after {time.time() - started:.0f} s: {error}")
        complete = complete and done
    return complete


def fetch_all():
    CACHE.mkdir(parents=True, exist_ok=True)
    missing = [name for name in LAYERS if not fetch_layer(name)]
    if not fetch_dem():
        missing.append("heights")
    return missing

# ---------------------------------------------------------------- packing
class W:
    """A byte stream of small numbers: u = unsigned varint, s = signed (zigzag) varint."""

    def __init__(self):
        self.b = bytearray()

    def u(self, v):
        v = int(v)
        while v >= 0x80:
            self.b.append((v & 0x7F) | 0x80)
            v >>= 7
        self.b.append(v)

    def s(self, v):
        v = int(v)
        self.u(v * 2 if v >= 0 else -v * 2 - 1)

    def byte(self, v):
        self.b.append(int(v) & 255)


def load(name):
    return json.loads((CACHE / f"{name}.json").read_bytes())["elements"]


def xy(lat, lon):
    """Metres east and north of the origin (north up, for the geometry library)."""
    return (lon - LON0) * M_LON, (lat - LAT0) * M_LAT


XMIN, XMAX, YMIN, YMAX = X0, X1, -Z1, -Z0


def way_xy(element):
    return [xy(p["lat"], p["lon"]) for p in element.get("geometry", []) if p]


def osm_ref(element):
    return f'{element["type"]}/{element["id"]}'


def mix(number):
    """A fixed pseudo-random number 0..1 from an OpenStreetMap id, so every run packs the same map."""
    return ((int(number) * 2654435761) & 0xFFFFFFFF) / 4294967296


# ---------------------------------------------------------------- roads
ROAD_CLASS = {"trunk": 0, "primary": 1, "secondary": 2, "tertiary": 3, "unclassified": 4,
              "residential": 5, "living_street": 6, "service": 7}


def road_class(tags):
    kind = tags.get("highway", "")
    if kind.endswith("_link"):
        kind = kind[:-5]
    if tags.get("area") == "yes":
        return None
    return ROAD_CLASS.get(kind)


def clip_run(points):
    """Cut a line of (x, y, is_real_point) at the edge of the map. Gives the parts that are inside."""
    def inside(p):
        return XMIN <= p[0] <= XMAX and YMIN <= p[1] <= YMAX

    def crossing(a, b):                       # a inside, b outside: the point where a-b leaves the map
        t = 1.0
        dx, dy = b[0] - a[0], b[1] - a[1]
        if dx > 0:
            t = min(t, (XMAX - a[0]) / dx)
        if dx < 0:
            t = min(t, (XMIN - a[0]) / dx)
        if dy > 0:
            t = min(t, (YMAX - a[1]) / dy)
        if dy < 0:
            t = min(t, (YMIN - a[1]) / dy)
        return (a[0] + dx * t, a[1] + dy * t, None)

    parts, current = [], []
    for index, point in enumerate(points):
        if inside(point):
            if not current and index > 0:
                current.append(crossing(point, points[index - 1]))
            current.append(point)
        elif current:
            current.append(crossing(current[-1], point))
            parts.append(current)
            current = []
    if current:
        parts.append(current)
    return [part for part in parts if len(part) >= 2]


def build_roads():
    from shapely.geometry import LineString
    ways = []
    uses = Counter()
    for element in load("roads"):
        tags = element.get("tags", {})
        cls = road_class(tags)
        if cls is None or element["type"] != "way":
            continue
        geometry = [(p["lat"], p["lon"]) for p in element["geometry"]]
        if len(geometry) < 2:
            continue
        oneway = tags.get("oneway") in ("yes", "1", "true", "-1") or tags.get("junction") == "roundabout"
        if tags.get("oneway") == "-1":
            geometry.reverse()
        for key in geometry:
            uses[key] += 1
        try:
            lanes = max(0, min(7, int(float(tags.get("lanes", "0").split(";")[0]))))
        except ValueError:
            lanes = 0
        bridge = tags.get("bridge", "no") not in ("no", "")
        ways.append((element["id"], cls, oneway, bridge, lanes, tags.get("name", "").strip(), geometry))

    name_count = Counter(way[5] for way in ways if way[5])
    names = [name for name, _ in name_count.most_common()]
    name_id = {name: index + 1 for index, name in enumerate(names)}

    def quant(x, y):
        return int(round((x - X0) * 2)), int(round((-y - Z0) * 2))

    edges = []                                 # (qa, qb, flags, name id, [inner q points], way id)
    for way_id, cls, oneway, bridge, lanes, name, geometry in ways:
        points = [xy(lat, lon) + ((lat, lon),) for lat, lon in geometry]
        for part in clip_run(points):
            cuts = [i for i, p in enumerate(part) if i in (0, len(part) - 1) or p[2] is None or uses[p[2]] >= 2]
            for start, end in zip(cuts, cuts[1:]):
                run = [(p[0], p[1]) for p in part[start:end + 1]]
                if len(run) > 2:
                    run = list(LineString(run).simplify(1.0, preserve_topology=False).coords)
                q = []
                for x, y in run:
                    point = quant(x, y)
                    if not q or q[-1] != point:
                        q.append(point)
                if len(q) < 2 or (len(q) == 2 and q[0] == q[1]):
                    continue
                flags = cls | (8 if oneway else 0) | (16 if bridge else 0) | (lanes << 5)
                edges.append((q[0], q[-1], flags, name_id.get(name, 0), q[1:-1], way_id))

    half = CHUNK * 2
    node_set = {edge[0] for edge in edges} | {edge[1] for edge in edges}
    nodes = sorted(node_set, key=lambda p: (p[1] // half, p[0] // half, p[1], p[0]))
    index = {point: i for i, point in enumerate(nodes)}
    edges = sorted(((index[e[0]], index[e[1]]) + e[2:] for e in edges), key=lambda e: (e[0], e[1]))

    s_node, s_a, s_b, s_flag, s_name, s_count, s_inner = W(), W(), W(), W(), W(), W(), W()
    px = pz = 0
    for x, z in nodes:
        s_node.s(x - px)
        s_node.s(z - pz)
        px, pz = x, z
    previous = 0
    inner_points = 0
    metres = 0.0
    for a, b, flags, name, inner, _ in edges:
        s_a.u(a - previous)
        previous = a
        s_b.s(b - a)
        s_flag.byte(flags)
        s_name.u(name)
        s_count.u(len(inner))
        lx, lz = nodes[a]
        for x, z in inner:
            s_inner.s(x - lx)
            s_inner.s(z - lz)
            lx, lz = x, z
        inner_points += len(inner)
        line = [nodes[a]] + inner + [nodes[b]]
        metres += sum(math.hypot(q[0] - p[0], q[1] - p[1]) for p, q in zip(line, line[1:])) / 2
    sections = {"roadNodes": s_node.b, "roadA": s_a.b, "roadB": s_b.b, "roadFlag": s_flag.b,
                "roadName": s_name.b, "roadCount": s_count.b, "roadInner": s_inner.b}
    info = {"nodes": len(nodes), "edges": len(edges), "inner": inner_points, "km": round(metres / 1000, 1), "names": names}
    return sections, info, ways, nodes, edges


# ---------------------------------------------------------------- coast
def build_coast():
    import shapely
    from shapely.geometry import LineString, box
    from shapely.ops import polygonize, unary_union
    from shapely.strtree import STRtree
    world = box(XMIN, YMIN, XMAX, YMAX)
    raw = [LineString(way_xy(e)) for e in load("coast") if e["type"] == "way" and len(e.get("geometry", [])) >= 2]
    tree = STRtree(raw)
    inside = [line.intersection(world) for line in raw]
    faces = list(polygonize(unary_union([part for part in inside if not part.is_empty] + [world.exterior])))
    land = []
    for face in faces:
        ring = list(face.exterior.coords)
        ccw = face.exterior.is_ccw
        verdict = None
        # one piece of this face's outline that is coastline (not the map edge) says which side the land is on:
        # OpenStreetMap draws coastlines with the land on the left
        best = None
        for a, b in zip(ring, ring[1:]):
            mid = ((a[0] + b[0]) / 2, (a[1] + b[1]) / 2)
            edge_gap = min(mid[0] - XMIN, XMAX - mid[0], mid[1] - YMIN, YMAX - mid[1])
            length = math.hypot(b[0] - a[0], b[1] - a[1])
            if edge_gap > 1.0 and length > 0.5 and (best is None or length > best[0]):
                best = (length, a, b, mid)
        if best is None:
            continue
        _, a, b, mid = best
        way = raw[tree.nearest(shapely.Point(mid))]
        coords = list(way.coords)
        nearest = min(zip(coords, coords[1:]), key=lambda seg: LineString(seg).distance(shapely.Point(mid)))
        same = (b[0] - a[0]) * (nearest[1][0] - nearest[0][0]) + (b[1] - a[1]) * (nearest[1][1] - nearest[0][1]) > 0
        verdict = same == ccw            # the face is on the left of the coastline: land
        if verdict:
            land.append(face)
    land.sort(key=lambda face: -face.area)

    stream = W()
    rings = points = 0

    def put(ring, hole):
        nonlocal rings, points
        q = []
        for x, y in ring.coords[:-1]:
            point = (int(round(x - X0)), int(round(-y - Z0)))
            if not q or q[-1] != point:
                q.append(point)
        if len(q) > 1 and q[0] == q[-1]:
            q.pop()
        if len(q) < 3:
            return
        stream.byte(1 if hole else 0)
        stream.u(len(q))
        lx = lz = 0
        for x, z in q:
            stream.s(x - lx)
            stream.s(z - lz)
            lx, lz = x, z
        rings += 1
        points += len(q)

    for face in land:
        simple = face.simplify(3.0)
        for polygon in getattr(simple, "geoms", [simple]):
            if polygon.area < 150:
                continue
            put(polygon.exterior, False)
            for hole in polygon.interiors:
                if shapely.Polygon(hole).area >= 150:
                    put(hole, True)
    info = {"rings": rings, "points": points, "landKm2": round(sum(f.area for f in land) / 1e6, 2),
            "batamKm2": round(land[0].area / 1e6, 2)}
    return {"coast": stream.b}, info, land, raw


# ---------------------------------------------------------------- land use
LAND_NAMES = {1: "forest", 2: "grass", 3: "pitch", 4: "residential", 5: "commercial", 6: "industrial", 7: "water",
              8: "sand", 9: "scrub", 10: "bare", 11: "farm", 12: "apron", 13: "airfield", 14: "pier", 15: "runway"}
LAND_ORDER = [13, 4, 5, 6, 11, 10, 1, 9, 2, 8, 3, 7, 12, 15, 14]
WATERWAY_HALF = {"river": 8.0, "canal": 5.0, "stream": 2.5}


def land_code(tags):
    """(code, half width for a line or None)."""
    aeroway = tags.get("aeroway")
    if aeroway == "runway":
        try:
            return 15, float(tags.get("width", "45")) / 2
        except ValueError:
            return 15, 22.5
    if aeroway == "taxiway":
        return 12, 11.0
    if aeroway == "apron":
        return 12, None
    if aeroway == "aerodrome":
        return 13, None
    if tags.get("man_made") == "pier":
        return 14, 3.0
    if tags.get("waterway") in WATERWAY_HALF:
        return 7, WATERWAY_HALF[tags["waterway"]]
    natural, landuse, leisure = tags.get("natural"), tags.get("landuse"), tags.get("leisure")
    if natural == "water" or landuse in ("reservoir", "basin") or tags.get("waterway") == "riverbank":
        return 7, None
    if leisure == "pitch":
        return 3, None
    if natural == "wood" or landuse == "forest":
        return 1, None
    if leisure in ("park", "golf_course") or landuse in ("grass", "recreation_ground", "village_green", "meadow", "cemetery"):
        return 2, None
    if landuse == "residential":
        return 4, None
    if landuse in ("commercial", "retail"):
        return 5, None
    if landuse in ("industrial", "harbour", "port"):
        return 6, None
    if natural in ("beach", "sand"):
        return 8, None
    if natural in ("wetland", "scrub"):
        return 9, None
    if landuse in ("construction", "brownfield", "quarry", "landfill", "greenfield"):
        return 10, None
    if landuse in ("farmland", "orchard", "plantation", "farmyard"):
        return 11, None
    return None, None


def build_land():
    import shapely
    from shapely.geometry import LineString, Polygon, box
    from shapely.ops import polygonize, unary_union
    world = box(XMIN, YMIN, XMAX, YMAX)
    shapes = []                                     # (code, polygon, element)
    for element in load("land"):
        tags = element.get("tags", {})
        code, half = land_code(tags)
        if code is None:
            continue
        geometry = None
        if element["type"] == "way":
            points = way_xy(element)
            if len(points) >= 4 and points[0] == points[-1] and not (half and tags.get("area") != "yes" and code in (7, 12, 15) and "waterway" in tags):
                geometry = Polygon(points)
                if code in (12, 15) and tags.get("aeroway") in ("runway", "taxiway") and tags.get("area") != "yes":
                    geometry = LineString(points).buffer(half, cap_style=2)
            elif len(points) >= 2 and half:
                geometry = LineString(points).buffer(half, cap_style=2)
        elif element["type"] == "relation":
            outers = [LineString(way_xy(m)) for m in element.get("members", [])
                      if m.get("type") == "way" and m.get("role") != "inner" and len(m.get("geometry", [])) >= 2]
            if outers:
                geometry = unary_union(list(polygonize(unary_union(outers))))
        if geometry is None or geometry.is_empty:
            continue
        if not geometry.is_valid:
            geometry = geometry.buffer(0)
        if not world.contains(geometry):
            geometry = geometry.intersection(world)
        for polygon in getattr(geometry, "geoms", [geometry]):
            if polygon.geom_type == "Polygon" and polygon.area >= 60:
                shapes.append((code, polygon, element))

    order = {code: index for index, code in enumerate(LAND_ORDER)}
    shapes.sort(key=lambda shape: (order[shape[0]], -shape[1].area))
    stream = W()
    count = points = 0
    by_code = Counter()
    for code, polygon, _ in shapes:
        simple = polygon.simplify(1.0 if code in (3, 12, 14, 15) else 3.0)
        if simple.geom_type != "Polygon" or simple.is_empty:
            continue
        q = []
        for x, y in simple.exterior.coords[:-1]:
            point = (int(round(x - X0)), int(round(-y - Z0)))
            if not q or q[-1] != point:
                q.append(point)
        if len(q) > 1 and q[0] == q[-1]:
            q.pop()
        if len(q) < 3:
            continue
        stream.byte(code)
        stream.u(len(q))
        lx = lz = 0
        for x, z in q:
            stream.s(x - lx)
            stream.s(z - lz)
            lx, lz = x, z
        count += 1
        points += len(q)
        by_code[LAND_NAMES[code]] += 1
    return {"land": stream.b}, {"shapes": count, "points": points, "kinds": dict(by_code)}, shapes


# ---------------------------------------------------------------- heights
WORK = 20            # metres: the grid the heights are smoothed on
HEIGHT_STEP = 60     # metres: the grid the game carries


def build_heights(land_faces):
    import numpy as np
    from PIL import Image, ImageDraw

    def tile(name):
        raw = gzip.decompress((CACHE / "dem" / f"{name}.hgt.gz").read_bytes())
        return np.frombuffer(raw, dtype=">i2").reshape(3601, 3601).astype(np.float32)

    north = np.hstack([tile("N01E103")[:, :-1], tile("N01E104")])
    south = np.hstack([tile("N00E103")[:, :-1], tile("N00E104")])
    mosaic = np.vstack([north[:-1], south])            # row 0 = 2 N, column 0 = 103 E, 3600 samples a degree
    mosaic[mosaic < -500] = 0                          # holes in the survey
    nx = int(math.ceil((X1 - X0) / WORK)) + 1
    nz = int(math.ceil((Z1 - Z0) / WORK)) + 1
    gx = X0 + np.arange(nx) * WORK
    gz = Z0 + np.arange(nz) * WORK
    lon = LON0 + gx / M_LON
    lat = LAT0 - gz / M_LAT
    col = (lon - 103.0) * 3600
    row = (2.0 - lat) * 3600
    c0 = np.floor(col).astype(int)
    r0 = np.floor(row).astype(int)
    fc = (col - c0)[None, :]
    fr = (row - r0)[:, None]
    a = mosaic[np.ix_(r0, c0)]
    b = mosaic[np.ix_(r0, c0 + 1)]
    c = mosaic[np.ix_(r0 + 1, c0)]
    d = mosaic[np.ix_(r0 + 1, c0 + 1)]
    grid = (a * (1 - fc) + b * fc) * (1 - fr) + (c * (1 - fc) + d * fc) * fr

    image = Image.new("L", (nx, nz), 0)
    draw = ImageDraw.Draw(image)
    for face in land_faces:
        draw.polygon([((x - X0) / WORK, (-y - Z0) / WORK) for x, y in face.exterior.coords], fill=1)
        for hole in face.interiors:
            draw.polygon([((x - X0) / WORK, (-y - Z0) / WORK) for x, y in hole.coords], fill=0)
    mask = np.asarray(image, dtype=np.float32)

    sigma = 45.0 / WORK
    reach = int(math.ceil(sigma * 3))
    weights = np.exp(-0.5 * (np.arange(-reach, reach + 1) / sigma) ** 2)
    weights /= weights.sum()

    def blur(values):
        for axis in (0, 1):
            padded = np.pad(values, [(reach, reach) if k == axis else (0, 0) for k in (0, 1)], mode="edge")
            total = np.zeros_like(values)
            for offset, weight in enumerate(weights):
                window = [slice(None), slice(None)]
                window[axis] = slice(offset, offset + values.shape[axis])
                total += weight * padded[tuple(window)]
            values = total
        return values

    weight = blur(mask.copy())
    smooth = np.where(weight > 0.02, blur(np.maximum(grid, 0) * mask) / np.maximum(weight, 1e-6), 0)
    smooth = np.where(weight > 0.02, np.maximum(smooth, 1.5), 0)
    step = HEIGHT_STEP // WORK
    coarse = np.round(smooth[::step, ::step] * 2).astype(int)
    rows, cols = coarse.shape
    stream = W()
    for r in range(rows):
        line = coarse[r]
        stream.s(int(line[0]) - (int(coarse[r - 1][0]) if r else 0))
        for value in np.diff(line):
            stream.s(int(value))
    info = {"cols": cols, "rows": rows, "step": HEIGHT_STEP, "unit": 0.5, "max": float(coarse.max()) / 2}
    return {"heights": stream.b}, info


# ---------------------------------------------------------------- buildings
KINDS = ["house", "ruko", "shed", "block", "tower", "mosque", "civic", "canopy"]
TOWER_WORDS = re.compile(r"hotel|apart|tower|residence|menara|condo|mansion", re.I)
MOSQUE_WORDS = re.compile(r"^(masjid|mushol|musol|surau|mesjid)", re.I)
CIVIC_BUILDING = {"government", "civic", "public", "hospital", "school", "university", "college", "kindergarten",
                  "church", "temple", "terminal", "train_station", "transportation", "stadium", "sports_hall", "cathedral"}
CIVIC_AMENITY = {"townhall", "hospital", "school", "university", "college", "police", "fire_station", "courthouse",
                 "community_centre", "place_of_worship", "clinic", "library", "bus_station", "ferry_terminal"}
SHED_BUILDING = {"industrial", "warehouse", "hangar", "shed", "manufacture", "factory"}
BLOCK_BUILDING = {"commercial", "retail", "office", "apartments", "hotel", "supermarket", "mall", "dormitory"}


def build_buildings(land_shapes, road_ways, mall_centres):
    import numpy as np
    import shapely
    from shapely.geometry import LineString, Polygon
    from shapely.strtree import STRtree

    elements, polygons = [], []
    for element in load("buildings"):
        if element["type"] != "way" or len(element.get("geometry", [])) < 4:
            continue
        polygon = Polygon(way_xy(element))
        if not polygon.is_valid:
            polygon = polygon.buffer(0)
            if polygon.geom_type == "MultiPolygon":
                polygon = max(polygon.geoms, key=lambda g: g.area)
        if polygon.is_empty or polygon.geom_type != "Polygon" or polygon.area < 6:
            continue
        elements.append(element)
        polygons.append(polygon)
    shapes = np.array(polygons, dtype=object)
    centre = shapely.centroid(shapes)
    cx, cy = shapely.get_x(centre), shapely.get_y(centre)
    keep = (cx > XMIN + 1) & (cx < XMAX - 1) & (cy > YMIN + 1) & (cy < YMAX - 1)
    bounds = shapely.bounds(shapes)
    keep &= (bounds[:, 0] > XMIN) & (bounds[:, 2] < XMAX) & (bounds[:, 1] > YMIN) & (bounds[:, 3] < YMAX)
    shapes, centre, cx, cy = shapes[keep], centre[keep], cx[keep], cy[keep]
    elements = [element for element, ok in zip(elements, keep) if ok]
    area = shapely.area(shapes)
    envelope = shapely.oriented_envelope(shapes)
    ratio = area / np.maximum(shapely.area(envelope), 1e-6)
    s_x0, s_y0 = xy(STAGE1[0], STAGE1[1])
    s_x1, s_y1 = xy(STAGE1[2], STAGE1[3])
    stage1 = (cx >= s_x0) & (cx <= s_x1) & (cy >= s_y0) & (cy <= s_y1)
    is_rect = ratio >= np.where(stage1, 0.93, 0.85)

    zone = np.zeros(len(shapes), dtype=int)
    zone_shapes = [(code, polygon) for code, polygon, _ in land_shapes if code in (4, 5, 6)]
    zone_tree = STRtree([polygon for _, polygon in zone_shapes])
    hits = zone_tree.query(centre, predicate="within")
    for building, shape in zip(hits[0], hits[1]):
        code = zone_shapes[shape][0]
        if zone[building] == 0 or code > zone[building]:
            zone[building] = code                      # industrial beats commercial beats residential
    major = [LineString([xy(lat, lon) for lat, lon in way[6]]) for way in road_ways if way[1] <= 3]
    near = np.zeros(len(shapes), dtype=bool)
    near[STRtree(major).query(centre, predicate="dwithin", distance=45)[0]] = True
    hotel = np.zeros(len(shapes), dtype=bool)
    hotel_points = [shapely.Point(xy(e["lat"], e["lon"])) for e in load("places")
                    if e["type"] == "node" and e.get("tags", {}).get("tourism") == "hotel"]
    hotel[STRtree(hotel_points).query(shapes, predicate="dwithin", distance=20)[0]] = True
    mall = np.zeros(len(shapes), dtype=bool)
    if mall_centres:
        mall[STRtree([shapely.Point(p) for p in mall_centres]).query(shapes, predicate="dwithin", distance=2)[0]] = True

    records = []
    counts = Counter()
    tagged_floors = 0
    for i, element in enumerate(elements):
        tags = element.get("tags", {})
        kind_tag, amenity, name = tags.get("building", "yes"), tags.get("amenity", ""), tags.get("name", "")
        size = float(area[i])
        luck = mix(element["id"])
        floors = None
        try:
            if "building:levels" in tags:
                floors = int(float(tags["building:levels"]))
            elif "height" in tags:
                floors = int(round(float(tags["height"].split()[0]) / 3.2))
        except ValueError:
            floors = None
        if floors is not None:
            tagged_floors += 1
        if kind_tag in ("roof", "carport") or amenity == "fuel":
            kind = 7
        elif kind_tag == "mosque" or (amenity == "place_of_worship" and tags.get("religion") == "muslim") or MOSQUE_WORDS.match(name):
            kind = 5
        elif kind_tag in CIVIC_BUILDING or amenity in CIVIC_AMENITY or tags.get("office") == "government" or tags.get("aeroway") == "terminal":
            kind = 6
        elif (floors or 0) >= 8 or (hotel[i] and size >= 250) or (TOWER_WORDS.search(name) and size >= 250):
            kind = 4
        elif kind_tag in SHED_BUILDING or (zone[i] == 6 and size >= 300) or (size >= 2500 and zone[i] != 5 and not mall[i]):
            kind = 2
        elif mall[i] or kind_tag in BLOCK_BUILDING or (zone[i] == 5 and size >= 350) or (size >= 600 and zone[i] != 4):
            kind = 3
        elif near[i] and zone[i] != 4 and 30 <= size <= 350:
            kind = 1
        else:
            kind = 0
        if floors is None:                              # a guess by kind and size: OpenStreetMap has no height here
            if kind == 0:
                floors = 2 if (size > 110 and luck < 0.35) else 1
            elif kind == 1:
                floors = 2 + (luck < 0.45)
            elif kind == 2:
                floors = 2 + (size > 4000)
            elif kind == 3:
                floors = 4 if mall[i] else 3 + int(luck * 3) + (size > 2500)
            elif kind == 4:
                floors = 10 + int(luck * 13)
            elif kind == 5:
                floors = 2
            elif kind == 6:
                floors = 2 + int(luck * 2) + (size > 1500)
            else:
                floors = 1
        floors = max(1, min(32, floors))
        counts[KINDS[kind]] += 1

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
            first = (int(round((mid.x - X0) * 4)), int(round((-mid.y - Z0) * 4)))
            # the rectangle keeps the area of the true footprint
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
                point = (int(round((x - X0) * 4)), int(round((-y - Z0) * 4)))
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
        band = int((key_z % CHUNK) // 16)
        order = (int(key_z // CHUNK), int(key_x // CHUNK), band, key_x if band % 2 == 0 else -key_x)
        records.append((order, first, kind | ((floors - 1) << 3), body))
    records.sort(key=lambda record: record[0])

    s_head, s_x, s_z, s_side, s_angle, s_kind, s_poly = W(), W(), W(), W(), W(), W(), W()
    lx = lz = last_angle = 0
    rects = polys = poly_points = 0
    for _, first, kind_byte, body in records:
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
            polys += 1
            poly_points += len(points)
    sections = {"bHead": s_head.b, "bX": s_x.b, "bZ": s_z.b, "bSide": s_side.b, "bAngle": s_angle.b,
                "bKind": s_kind.b, "bPoly": s_poly.b}
    info = {"count": len(records), "rects": rects, "polys": polys, "polyPoints": poly_points,
            "kinds": dict(counts), "floorsTagged": tagged_floors, "raw": len(elements)}
    return sections, info


# ---------------------------------------------------------------- districts, labels, places
def build_districts():
    import shapely
    from shapely.geometry import LineString, box
    from shapely.ops import polygonize, unary_union
    world = box(XMIN, YMIN, XMAX, YMAX)
    level = {"6": [], "7": []}
    for element in load("admin"):
        tags = element.get("tags", {})
        if element["type"] != "relation" or tags.get("admin_level") not in level or not tags.get("name"):
            continue
        lines = [LineString(way_xy(m)) for m in element.get("members", [])
                 if m.get("type") == "way" and m.get("role") != "inner" and len(m.get("geometry") or []) >= 2]
        if not lines:
            continue
        area = unary_union(list(polygonize(unary_union(lines)))).intersection(world)
        if not area.is_empty:
            level[tags["admin_level"]].append((tags["name"], area, element))
    names, stream = [], W()
    rings = points = 0
    polygons = {}
    for name, area, element in sorted(level["7"], key=lambda item: item[0]):
        probe = area.representative_point()
        parent = next((upper for upper, shape, _ in level["6"] if shape.contains(probe)), "")
        names.append([name, parent])
        polygons[name] = area
        simple = area.simplify(25.0)
        for polygon in getattr(simple, "geoms", [simple]):
            if polygon.geom_type != "Polygon" or polygon.area < 20000:
                continue
            q = [(int(round(x - X0)), int(round(-y - Z0))) for x, y in polygon.exterior.coords[:-1]]
            stream.u(len(names) - 1)
            stream.u(len(q))
            lx = lz = 0
            for x, z in q:
                stream.s(x - lx)
                stream.s(z - lz)
                lx, lz = x, z
            rings += 1
            points += len(q)
    info = {"kelurahan": len(names), "kecamatan": len(level["6"]), "rings": rings, "points": points}
    return {"districts": stream.b}, info, names, polygons


MALL_NAMES = [
    "Laguna Raya Mall", "Plaza Camar Laut", "Galeria Selat Biru", "Mall Tanjung Kirana", "Bintang Samudra Square",
    "Plaza Nusa Jingga", "Kirana Citywalk", "Mall Pelangi Selatan", "Sagara Point", "Plaza Mutiara Senja",
    "Lentera Junction", "Mall Cakrawala Tiga", "Arunika Plaza", "Samudra Lima Mall", "Plaza Kenanga Baru",
    "Teluk Jingga Mall", "Mahkota Bayu Plaza", "Pasar Raya Kemilau", "Mall Angin Timur", "Plaza Gelombang",
    "Semesta Avenue", "Mall Karang Mas", "Plaza Dermaga Senja", "Nirwana Tiga Mall", "Bahari Sentral",
    "Plaza Layar Putih", "Mall Rembulan", "Gading Laut Square", "Mall Ombak Biru", "Plaza Citra Bahana",
    "Tirta Emas Mall", "Plaza Fajar Selat", "Mall Camar Emas", "Plaza Teluk Rindu", "Sentra Bayu Mall",
    "Plaza Lintang Timur", "Mall Seroja Indah", "Galeria Nusa Bayu", "Plaza Kirana Laut", "Mall Tirta Jingga",
]
PLACE_RANK = {"city": 0, "town": 0, "suburb": 1, "village": 1, "island": 1, "quarter": 2, "neighbourhood": 2, "hamlet": 2}
SIGHT_TOURISM = {"attraction", "viewpoint", "picnic_site", "museum", "zoo", "theme_park", "artwork", "camp_site", "beach"}
BUSINESS_WORDS = re.compile(r"hotel|resort|restaurant|resto|massage|reflexology|\bspa\b|karaoke|cafe|\bbar\b|studio|homestay|\bpt\b|seafood|ski\b|vizta|golden prawn", re.I)
AREA_WORDS = {"Nagoya": ["nagoya"], "Jodoh": ["jodoh"], "Batam Centre": ["batam centre", "batam center"],
              "Harbour Bay": ["harbour bay", "harbourbay"], "Batu Ampar": ["batu ampar"], "Sekupang": ["sekupang"],
              "Batu Aji": ["batu aji"], "Muka Kuning": ["muka kuning", "mukakuning"], "Nongsa": ["nongsa"]}


POLICE_NAME = re.compile(r"(polsek|polres|polresta|polda|kepolisian)\b", re.I)


def element_centre(element):
    if element["type"] == "node":
        return element["lat"], element["lon"]
    if "center" in element:
        return element["center"]["lat"], element["center"]["lon"]
    points = [p for p in element.get("geometry", []) if p]
    if not points:
        points = [p for m in element.get("members", []) for p in (m.get("geometry") or []) if p]
    if not points:
        return None
    return ((min(p["lat"] for p in points) + max(p["lat"] for p in points)) / 2,
            (min(p["lon"] for p in points) + max(p["lon"] for p in points)) / 2)


def in_box(lat, lon):
    return SOUTH < lat < NORTH and WEST < lon < EAST


def build_places(road_ways, land_shapes, district_polygons, coast_lines):
    import shapely
    from shapely.geometry import LineString
    from shapely.ops import unary_union
    layers = {name: load(name) for name in ("places", "extra", "land", "admin")}
    by_ref = {}
    for elements in layers.values():
        for element in elements:
            by_ref.setdefault(osm_ref(element), element)
    notes = []

    def game(lat, lon):
        x, z = to_xz(lat, lon)
        return round(x, 1), round(z, 1)

    def fixed(key, name, ref, note=""):
        element = by_ref.get(ref)
        if element is None:
            raise SystemExit(f"landmark {key}: {ref} is not in the downloaded data")
        lat, lon = element_centre(element)
        x, z = game(lat, lon)
        return {"key": key, "name": name, "x": x, "z": z, "osm": ref, "lat": lat, "lon": lon, "derived": False, "note": note}

    landmarks = [
        fixed("barelang", "Jembatan Barelang", "way/608905683", "Jembatan Raja Haji Fisabilillah, the first of the six bridges"),
        fixed("welcome", "Welcome to Batam", "node/5526812884"),
        fixed("mosque", "Masjid Agung Batam", "node/1324450032"),
        fixed("square", "Dataran Engku Putri", "relation/8244900"),
        fixed("ferry", "Pelabuhan Batam Centre", "relation/10478271"),
        fixed("airport", "Bandara Hang Nadim", "way/60754281", "the passenger terminal building"),
    ]

    # Batu Ampar port has no outline of its own in OpenStreetMap: the longest road named after it stands in
    port_roads = [way for way in road_ways if way[5].lower() == "pelabuhan batu ampar"]
    if port_roads:
        def metres(way):
            line = [xy(lat, lon) for lat, lon in way[6]]
            return sum(math.hypot(b[0] - a[0], b[1] - a[1]) for a, b in zip(line, line[1:]))
        road = max(port_roads, key=metres)
        line = LineString([xy(lat, lon) for lat, lon in road[6]])
        mid = line.interpolate(0.5, normalized=True)
        lat, lon = LAT0 + mid.y / M_LAT, LON0 + mid.x / M_LON
        x, z = game(lat, lon)
        landmarks.append({"key": "port", "name": "Pelabuhan Batu Ampar", "x": x, "z": z, "osm": f"way/{road[0]}",
                          "lat": lat, "lon": lon, "derived": True,
                          "note": f"no port outline in OpenStreetMap: the middle of the longest road named Pelabuhan Batu Ampar ({metres(road):.0f} m)"})
        notes.append(landmarks[-1]["note"])
    else:
        notes.append("Batu Ampar port: no road named Pelabuhan Batu Ampar found, landmark left out")

    # Tanjung Uncang shipyards: no yard carries a name there, so the largest industrial ground on the water stands in
    area = district_polygons.get("Tanjung Uncang")
    shore = unary_union(coast_lines)
    yards = []
    for code, polygon, element in land_shapes:
        if code != 6 or element.get("tags", {}).get("landuse") != "industrial":
            continue
        centre = polygon.representative_point()
        if area is not None and not area.contains(centre):
            continue
        if area is None and centre.distance(shapely.Point(xy(1.05305, 103.93020))) > 3500:
            continue
        if polygon.distance(shore) < 100:
            yards.append((polygon.area, polygon, element))
    if yards:
        size, polygon, element = max(yards, key=lambda item: item[0])
        centre = polygon.centroid if polygon.contains(polygon.centroid) else polygon.representative_point()
        lat, lon = LAT0 + centre.y / M_LAT, LON0 + centre.x / M_LON
        x, z = game(lat, lon)
        how = "inside kelurahan Tanjung Uncang" if area is not None else "within 3.5 km of the Tanjung Uncang place node"
        landmarks.append({"key": "shipyard", "name": "Galangan Kapal Tanjung Uncang", "x": x, "z": z, "osm": osm_ref(element),
                          "lat": lat, "lon": lon, "derived": True,
                          "note": f"no named yard in OpenStreetMap: the largest industrial ground on the water {how} ({size / 1e4:.0f} ha, {len(yards)} candidates)"})
        notes.append(landmarks[-1]["note"])
    else:
        notes.append("Tanjung Uncang shipyards: no industrial ground on the water found, landmark left out")

    # labels: place nodes, and the well-known areas that have no place node from everything that carries their name
    labels, seen = [], set()
    for element in layers["places"]:
        tags = element.get("tags", {})
        rank = PLACE_RANK.get(tags.get("place"))
        if element["type"] != "node" or rank is None or not tags.get("name") or not in_box(element["lat"], element["lon"]):
            continue
        x, z = game(element["lat"], element["lon"])
        labels.append([tags["name"], int(x), int(z), rank])
        seen.add(tags["name"].lower())
    named_points = defaultdict(list)
    for way in road_ways:
        low = way[5].lower()
        for label, words in AREA_WORDS.items():
            if any(word in low for word in words):
                named_points[label].extend(way[6])
    for elements in (layers["places"], layers["extra"]):
        for element in elements:
            low = element.get("tags", {}).get("name", "").lower()
            centre = element_centre(element)
            for label, words in AREA_WORDS.items():
                if centre and any(word in low for word in words):
                    named_points[label].extend([centre] * 5)
    for label, words in AREA_WORDS.items():
        if any(word in seen for word in words):
            continue
        points = [p for p in named_points[label] if in_box(*p)]
        if not points:
            notes.append(f"area label {label}: nothing in the data carries the name, label left out")
            continue
        lats = sorted(p[0] for p in points)
        lons = sorted(p[1] for p in points)
        x, z = game(lats[len(lats) // 2], lons[len(lons) // 2])
        labels.append([label, int(x), int(z), 1])
        notes.append(f"area label {label}: no place node, set at the median of {len(points)} points of roads and places carrying the name")

    # public places with their real names; malls with invented ones
    pois, mall_centres, place_refs = [], [], []
    mall_index = 0
    taken = defaultdict(list)                     # name -> where it already stands: one place per name within 400 m

    def add(kind, name, x, z, element, lat, lon):
        key = name.strip().lower()
        if any(math.hypot(x - ox, z - oz) < 400 for ox, oz in taken[key]):
            return
        taken[key].append((x, z))
        pois.append([kind, name.strip(), int(x), int(z)])
        if kind == "sight":
            place_refs.append({"name": name.strip(), "osm": osm_ref(element), "lat": lat, "lon": lon})

    for element in sorted(layers["places"], key=lambda e: (e["type"], e["id"])):
        tags = element.get("tags", {})
        centre = element_centre(element)
        if not centre or not in_box(*centre):
            continue
        x, z = game(*centre)
        name = tags.get("name", "")
        if tags.get("shop") == "mall":
            pois.append(["mall", MALL_NAMES[mall_index % len(MALL_NAMES)], int(x), int(z)])
            mall_index += 1
            mall_centres.append(xy(*centre))
        elif not name:
            continue
        elif tags.get("amenity") == "place_of_worship":
            add("mosque" if tags.get("religion", "muslim") == "muslim" else "worship", name, x, z, element, *centre)
        elif tags.get("amenity") == "ferry_terminal":
            add("ferry", name, x, z, element, *centre)
        elif tags.get("amenity") in ("hospital", "university"):
            add(tags["amenity"], name, x, z, element, *centre)
        elif tags.get("leisure") in ("park", "stadium", "golf_course"):
            add("park", name, x, z, element, *centre)
        elif tags.get("tourism") in SIGHT_TOURISM and not BUSINESS_WORDS.search(name):
            # places people go to see: Ocarina, Tangga Seribu, the Barelang viewpoint (a business keeps out by its name)
            add("sight", name, x, z, element, *centre)
        elif tags.get("place") == "locality":
            add("area", name, x, z, element, *centre)   # housing estates and kampungs: where people say they live
    # police stations (part 7 of the game: where an arrest ends). The download of places asks for none, the
    # one of buildings has them: every building tagged amenity=police, and one whose name begins with Polsek,
    # Polres, Polda or Kepolisian (Polsek Sagulung carries the name and no tag). The military police is left
    # out with the unnamed buildings of its compound: it does not arrest drivers. A station without a name in
    # OpenStreetMap gets none here either: the game calls it "Police station" and says which district it is in.
    police_refs, stations, military = [], [], []
    for element in sorted(load("buildings"), key=lambda e: e["id"]):
        tags = element.get("tags", {})
        name = tags.get("name", "").strip()
        if tags.get("amenity") != "police" and not POLICE_NAME.match(name):
            continue
        centre = element_centre(element)
        if not centre or not in_box(*centre):
            continue
        (military if "militer" in name.lower() else stations).append((element, name, centre, game(*centre)))
    for element, name, centre, (x, z) in stations:
        if any(math.hypot(x - mx, z - mz) < 100 for _, _, _, (mx, mz) in military):
            continue
        pois.append(["police", name, int(x), int(z)])
        police_refs.append({"name": name, "osm": osm_ref(element), "lat": centre[0], "lon": centre[1]})
    notes.append(f"police stations: {len(police_refs)} ({sum(1 for r in police_refs if not r['name'])} without a name in OpenStreetMap), "
                 f"{len(military)} military police building(s) and what stands within 100 m of them left out")
    return landmarks, labels, pois, mall_centres, notes, mall_index, place_refs, police_refs


# ---------------------------------------------------------------- the reference for test/batam.py
def write_reference(road_ways, landmarks, place_refs, police_refs):
    ways = []
    for way_id, cls, _, _, _, _, geometry in road_ways:
        flat = []
        plat = plon = 0
        for lat, lon in geometry:
            ilat, ilon = int(round(lat * 1e7)), int(round(lon * 1e7))
            flat += [ilat - plat, ilon - plon]
            plat, plon = ilat, ilon
        ways.append([way_id, cls, flat])
    reference = {
        "about": "Raw OpenStreetMap positions for test/batam.py, untouched by the packing. (c) OpenStreetMap contributors, ODbL. "
                 "ways: [way id, class, [lat, lon, ...] as differences of degrees x 1e7]. "
                 "Roads drawn with oneway=-1 are stored reversed.",
        "bbox": [SOUTH, WEST, NORTH, EAST],
        "ways": ways,
        "landmarks": [{k: mark[k] for k in ("key", "name", "osm", "lat", "lon", "derived", "note")} for mark in landmarks],
        "places": place_refs,
        "police": police_refs,
    }
    payload = json.dumps(reference, separators=(",", ":")).encode()
    # mtime 0: the same bytes on every run
    OUT_REF.write_bytes(gzip.compress(payload, 9, mtime=0))
    return len(payload), OUT_REF.stat().st_size


# ---------------------------------------------------------------- build
def build():
    started = time.time()
    say("roads")
    road_sections, road_info, road_ways, _, _ = build_roads()
    say(f"  {road_info['edges']} edges, {road_info['nodes']} nodes, {road_info['inner']} points between, {road_info['km']} km, {len(road_info['names'])} names")
    say("coast")
    coast_sections, coast_info, land_faces, coast_lines = build_coast()
    say(f"  {coast_info}")
    say("land use")
    land_sections, land_info, land_shapes = build_land()
    say(f"  {land_info['shapes']} shapes, {land_info['points']} points")
    say("heights")
    height_sections, height_info = build_heights(land_faces)
    say(f"  {height_info}")
    say("districts")
    district_sections, district_info, district_names, district_polygons = build_districts()
    say(f"  {district_info}")
    say("places")
    landmarks, labels, pois, mall_centres, notes, mall_count, place_refs, police_refs = build_places(road_ways, land_shapes, district_polygons, coast_lines)
    for mark in landmarks:
        say(f"  {mark['key']:9s} {mark['osm']:20s} {mark['lat']:.6f}, {mark['lon']:.6f}  {'derived' if mark['derived'] else ''}")
    say(f"  {len(labels)} labels, {len(pois)} public places, {mall_count} malls with invented names")
    say("buildings")
    building_sections, building_info = build_buildings(land_shapes, road_ways, mall_centres)
    say(f"  {building_info}")

    sections = {}
    for group in (road_sections, coast_sections, land_sections, height_sections, district_sections, building_sections):
        sections.update(group)
    header = {
        "version": 1,
        "credit": "Map data (c) OpenStreetMap contributors, ODbL. Heights: SRTM, NASA/USGS, public domain.",
        "origin": [LAT0, LON0], "metres": [M_LAT, M_LON], "bbox": [SOUTH, WEST, NORTH, EAST],
        "x0": X0, "z0": Z0, "x1": X1, "z1": Z1, "chunk": CHUNK,
        "stage1": [round(v, 1) for v in to_xz(STAGE1[2], STAGE1[1]) + to_xz(STAGE1[0], STAGE1[3])],
        "roads": {k: road_info[k] for k in ("nodes", "edges", "inner", "km")},
        "roadNames": road_info["names"],
        "coast": coast_info, "land": land_info, "heights": height_info,
        "districts": district_info, "districtNames": district_names,
        "buildings": building_info, "kinds": KINDS,
        "landmarks": [{k: mark[k] for k in ("key", "name", "x", "z", "derived")} for mark in landmarks],
        "labels": labels, "pois": pois,
        "sections": {},
    }
    body = bytearray()
    for name, data in sections.items():
        header["sections"][name] = [len(body), len(data)]
        body += data
    head = json.dumps(header, ensure_ascii=False, separators=(",", ":")).encode("utf-8")
    blob = len(head).to_bytes(4, "little") + head + bytes(body)
    packed = zlib.compress(blob, 9)
    text = base64.b64encode(packed).decode("ascii")
    OUT_JS.write_text(
        "// Batam, packed by tools/batam_import.py. Map data (c) OpenStreetMap contributors, ODbL. Heights: SRTM.\n"
        "// Do not edit: run the importer again.\n"
        f"const BATAM_PACK = {{ size: {len(blob)}, data: '{text}' }};\n", encoding="ascii", newline="\n")
    ref_raw, ref_packed = write_reference(road_ways, landmarks, place_refs, police_refs)

    raw_sizes = {name: (CACHE / f"{name}.json").stat().st_size for name in LAYERS}
    raw_sizes["heights"] = sum((CACHE / "dem" / f"{tile}.hgt.gz").stat().st_size for tile in DEM_TILES)
    groups = {"roads": road_sections, "coast": coast_sections, "land": land_sections, "heights": height_sections,
              "districts": district_sections, "buildings": building_sections}
    say("size, before and after")
    print(f"  {'layer':12s} {'downloaded':>12s} {'packed':>10s} {'deflated':>10s}")
    for name, group in groups.items():
        size = sum(len(data) for data in group.values())
        deflated = len(zlib.compress(b"".join(bytes(data) for data in group.values()), 9))
        source = raw_sizes.get({"districts": "admin"}.get(name, name), 0)
        print(f"  {name:12s} {source / 1e6:10.2f} MB {size / 1e3:8.0f} KB {deflated / 1e3:8.0f} KB")
    print(f"  {'names, places':12s} {(raw_sizes['places'] + raw_sizes['extra']) / 1e6:9.2f} MB {len(head) / 1e3:8.0f} KB {len(zlib.compress(head, 9)) / 1e3:8.0f} KB")
    total_raw = sum(raw_sizes.values())
    print(f"  downloaded {total_raw / 1e6:.1f} MB  ->  map block {len(blob) / 1e6:.2f} MB  ->  deflated {len(packed) / 1e6:.2f} MB"
          f"  ->  in the HTML (base64) {len(text) / 1e6:.2f} MB")
    print(f"  test reference {ref_raw / 1e6:.2f} MB -> {ref_packed / 1e6:.2f} MB gzip")
    for note in notes:
        print(f"  note: {note}")
    print(f"  building heights: {building_info['floorsTagged']} of {building_info['count']} carry floors or a height in OpenStreetMap; the rest are guessed from kind and size")
    say(f"done in {time.time() - started:.0f} s: {OUT_JS.relative_to(ROOT)}, {OUT_REF.relative_to(ROOT)}")


def rebuild_places():
    """--places: only the names and places again. Every other byte of the map block stays as it is."""
    say("names and places only (roads, coast, land use and districts are read to place them)")
    _, _, road_ways, _, _ = build_roads()
    _, _, _, coast_lines = build_coast()
    _, _, land_shapes = build_land()
    _, _, _, district_polygons = build_districts()
    landmarks, labels, pois, _, notes, mall_count, place_refs, police_refs = build_places(road_ways, land_shapes, district_polygons, coast_lines)
    text = OUT_JS.read_text(encoding="ascii")
    old_packed = base64.b64decode(re.search(r"data: '([^']+)'", text).group(1))
    blob = zlib.decompress(old_packed)
    head_size = int.from_bytes(blob[:4], "little")
    header = json.loads(blob[4:4 + head_size].decode("utf-8"))
    body = blob[4 + head_size:]
    same = [{k: mark[k] for k in ("key", "name", "x", "z", "derived")} for mark in landmarks]
    if header["landmarks"] != same or header["labels"] != labels:
        raise SystemExit("the landmarks or labels differ from the ones in the map block: run the whole importer")
    before = len(header["pois"])
    kinds = defaultdict(int)
    for row in pois:
        kinds[row[0]] += 1
    header["pois"] = pois
    head = json.dumps(header, ensure_ascii=False, separators=(",", ":")).encode("utf-8")
    new_blob = len(head).to_bytes(4, "little") + head + body
    packed = zlib.compress(new_blob, 9)
    data = base64.b64encode(packed).decode("ascii")
    OUT_JS.write_text(
        "// Batam, packed by tools/batam_import.py. Map data (c) OpenStreetMap contributors, ODbL. Heights: SRTM.\n"
        "// Do not edit: run the importer again.\n"
        f"const BATAM_PACK = {{ size: {len(new_blob)}, data: '{data}' }};\n", encoding="ascii", newline="\n")
    ref_raw, ref_packed = write_reference(road_ways, landmarks, place_refs, police_refs)
    say(f"  places {before} -> {len(pois)}: {dict(sorted(kinds.items()))}, {mall_count} malls with invented names")
    say(f"  names and places {head_size / 1e3:.0f} -> {len(head) / 1e3:.0f} KB; in the HTML (base64) {len(text) / 1e3:.0f} -> {len(data) / 1e3:.0f} KB")
    say(f"  test reference {ref_raw / 1e6:.2f} MB -> {ref_packed / 1e6:.2f} MB gzip, {len(place_refs)} sights and {len(police_refs)} police stations with their OpenStreetMap positions")


if __name__ == "__main__":
    args = set(sys.argv[1:])
    if "--offline" not in args:
        say("download (skips what is in the cache)")
        lost = fetch_all()
        if lost:
            raise SystemExit(f"missing data, nothing was built: {', '.join(lost)}")
    if "--places" in args:
        rebuild_places()
    elif "--fetch" not in args:
        build()
