"""Measured heights for the buildings of the bigger Batam build.

Source: Google Research, Open Buildings 2.5D Temporal V1 (CC BY 4.0 / ODbL), the layer of 30 June 2023:
building height above the ground in metres, estimated by a model from Sentinel-2 pictures, about 4 m a dot.
It is an estimate, not a survey: Google gives a mean error of about 1.5 m for it.

    python tools/batam_heights.py fetch    # the 4 m overview of the height band of the 16 tiles over Batam
    python tools/batam_heights.py build    # one byte a building -> src/hd/02-batam-heights.js

`fetch` reads only what it needs from each file by byte range (the files are 2.5 GB together).
`build` asks the built game for its footprints, so a building's number is the game's own.
"""
import base64
import json
import random
import math
import os
import struct
import subprocess
import sys
import urllib.parse
import urllib.request
import zlib
from pathlib import Path

import numpy as np

sys.path.insert(0, str(Path(__file__).parent))
import batam_import as bi  # noqa: E402

REPO = Path(__file__).resolve().parent.parent
CACHE = REPO / "tools" / ".batam-cache" / "heights"
OUT = REPO / "src" / "hd" / "02-batam-heights.js"
BUCKET = "open-buildings-temporal-data"
DATE = "2023_06_30"
MANIFESTS = [f"31_EPSG_32648_{DATE}.json", f"37_EPSG_32648_{DATE}.json"]
OVERVIEW_WIDTH = 3125          # the overview with 4 m a dot (the file itself repeats each estimate over 0.5 m dots)
DOT = 4.0                      # metres
BAND = 1                       # building_height (0 fractional count, 2 presence)
UNIT = 0.5                     # metres a step in the byte that is stored
LOWEST = 2.5                   # an estimate under this is not taken for a building's height
MISSING = -99.0

TYPE_SIZES = {1: 1, 2: 1, 3: 2, 4: 4, 5: 8, 6: 1, 7: 1, 8: 2, 9: 4, 10: 8, 11: 4, 12: 8, 16: 8, 17: 8, 18: 8}
TYPE_CODES = {1: "B", 3: "H", 4: "I", 6: "b", 7: "B", 8: "h", 9: "i", 11: "f", 12: "d", 16: "Q", 17: "q", 18: "Q"}


def say(words):
    print(words, flush=True)


def opener():
    proxy = os.environ.get("HTTPS_PROXY") or os.environ.get("https_proxy")
    handlers = [urllib.request.ProxyHandler({"https": proxy, "http": proxy})] if proxy else []
    return urllib.request.build_opener(*handlers)


def fetch_range(path, start, length):
    """A byte range of a file in the bucket, through curl (urllib stalls behind the proxy on this network)."""
    proxy = os.environ.get("HTTPS_PROXY") or os.environ.get("https_proxy")
    command = ["curl", "-s", "-f", "--max-time", "90", "-r", f"{start}-{start + length - 1}"]
    if proxy:
        command += ["-x", proxy]
    command.append(f"https://storage.googleapis.com/{BUCKET}/{path}")
    for attempt in range(4):
        answer = subprocess.run(command, capture_output=True)
        if answer.returncode == 0 and len(answer.stdout) == length:
            return answer.stdout
        say(f"    again (curl {answer.returncode}, {len(answer.stdout)} of {length} bytes)")
    raise SystemExit(f"{path}: bytes {start}..{start + length - 1} could not be read")


def utm48n(lat, lon):
    """WGS 84 to UTM zone 48 north, metres (single numbers or arrays)."""
    a = 6378137.0
    f = 1 / 298.257223563
    k0 = 0.9996
    e2 = f * (2 - f)
    ep2 = e2 / (1 - e2)
    phi = np.radians(lat)
    lam = np.radians(lon) - np.radians(105.0)
    n = a / np.sqrt(1 - e2 * np.sin(phi) ** 2)
    t = np.tan(phi) ** 2
    c = ep2 * np.cos(phi) ** 2
    aa = np.cos(phi) * lam
    m = a * (
        (1 - e2 / 4 - 3 * e2 ** 2 / 64 - 5 * e2 ** 3 / 256) * phi
        - (3 * e2 / 8 + 3 * e2 ** 2 / 32 + 45 * e2 ** 3 / 1024) * np.sin(2 * phi)
        + (15 * e2 ** 2 / 256 + 45 * e2 ** 3 / 1024) * np.sin(4 * phi)
        - (35 * e2 ** 3 / 3072) * np.sin(6 * phi)
    )
    east = k0 * n * (aa + (1 - t + c) * aa ** 3 / 6 + (5 - 18 * t + t ** 2 + 72 * c - 58 * ep2) * aa ** 5 / 120) + 500000.0
    north = k0 * (
        m + n * np.tan(phi) * (
            aa ** 2 / 2 + (5 - t + 9 * c + 4 * c ** 2) * aa ** 4 / 24
            + (61 - 58 * t + t ** 2 + 600 * c - 330 * ep2) * aa ** 6 / 720
        )
    )
    return east, north


class Far:
    """Values of a tag that lie outside the first 64 KB of the file."""

    def __init__(self, path, position, size, layout):
        self.path, self.position, self.size, self.layout = path, position, size, layout

    def read(self):
        return struct.unpack(self.layout, fetch_range(self.path, self.position, self.size))


def tag_values(tag):
    return tag.read() if isinstance(tag, Far) else tag


def parse_ifds(path):
    """Every image of a TIFF as {tag: values}; what does not lie in the first 64 KB is fetched by range."""
    head = fetch_range(path, 0, 65536)
    order = "<" if head[:2] == b"II" else ">"
    if struct.unpack(order + "H", head[2:4])[0] != 42:
        raise SystemExit(f"{path}: not a classic TIFF")
    offset = struct.unpack(order + "I", head[4:8])[0]
    images = []

    def data_at(position, length):
        if position + length <= len(head):
            return head[position:position + length]
        return fetch_range(path, position, length)

    while offset:
        count = struct.unpack(order + "H", data_at(offset, 2))[0]
        block = data_at(offset + 2, count * 12 + 4)
        tags = {}
        for index in range(count):
            entry = block[index * 12:(index + 1) * 12]
            tag, kind, number = struct.unpack(order + "HHI", entry[:8])
            if kind not in TYPE_CODES:
                continue
            size = TYPE_SIZES[kind] * number
            if size <= 4:
                tags[tag] = struct.unpack(order + TYPE_CODES[kind] * number, entry[8:8 + size])
                continue
            position = struct.unpack(order + "I", entry[8:12])[0]
            if position + size <= len(head):
                tags[tag] = struct.unpack(order + TYPE_CODES[kind] * number, head[position:position + size])
            else:
                # a long list of another image (the offsets of the full picture): read only when somebody asks for it
                tags[tag] = Far(path, position, size, order + TYPE_CODES[kind] * number)
        images.append(tags)
        offset = struct.unpack(order + "I", block[count * 12:count * 12 + 4])[0]
    return order, images


def tiles_over_batam():
    CACHE.mkdir(parents=True, exist_ok=True)
    corners = [utm48n(lat, lon) for lat in (bi.SOUTH, bi.NORTH) for lon in (bi.WEST, bi.EAST)]
    east0, east1 = min(c[0] for c in corners), max(c[0] for c in corners)
    north0, north1 = min(c[1] for c in corners), max(c[1] for c in corners)
    found = []
    for name in MANIFESTS:
        target = CACHE / name
        if not target.exists():
            with opener().open(f"https://storage.googleapis.com/{BUCKET}/v1/manifests/{name}", timeout=120) as response:
                target.write_bytes(response.read())
        manifest = json.loads(target.read_text(encoding="utf-8"))
        prefix = manifest["uriPrefix"].replace(f"gs://{BUCKET}/", "")
        for tileset in manifest["tilesets"]:
            for source in tileset["sources"]:
                move = source["affineTransform"]
                width = source["dimensions"]["width"] * move["scaleX"]
                height = source["dimensions"]["height"] * -move["scaleY"]
                left, top = move["translateX"], move["translateY"]
                if left < east1 and left + width > east0 and top - height < north1 and top > north0:
                    found.append({"path": prefix + source["uris"][0], "left": left, "top": top, "width": width, "height": height})
    return sorted(found, key=lambda tile: tile["path"])


def cache_name(tile):
    return CACHE / (tile["path"].replace("/", "_").replace(".tif", "") + f"_h{int(DOT)}m.npy")


def fetch(only=()):
    """`only`: the numbers of the tiles to read in this run (all of them when empty)."""
    tiles = tiles_over_batam()
    say(f"{len(tiles)} tiles of Open Buildings 2.5D Temporal ({DATE}) lie over Batam's box")
    fetched = 0
    for number, tile in enumerate(tiles, 1):
        target = cache_name(tile)
        if target.exists():
            say(f"  {number}/{len(tiles)} kept: {target.name}")
            continue
        if only and number not in only:
            continue
        order, images = parse_ifds(tile["path"])
        image = next(tags for tags in images if tags[256][0] == OVERVIEW_WIDTH)
        if image[259][0] != 8 or image[317][0] != 3 or image[284][0] != 2 or image[258][0] != 32:
            raise SystemExit(f"{tile['path']}: not deflate with the floating point predictor in separate planes")
        width, height = image[256][0], image[257][0]
        tile_w, tile_h = image[322][0], image[323][0]
        across, down = -(-width // tile_w), -(-height // tile_h)
        first = BAND * across * down
        offsets = tag_values(image[324])[first:first + across * down]
        counts = tag_values(image[325])[first:first + across * down]
        start = min(offset for offset, count in zip(offsets, counts) if count)
        end = max(offset + count for offset, count in zip(offsets, counts) if count)
        blob = fetch_range(tile["path"], start, end - start)
        fetched += len(blob) + 65536
        grid = np.full((down * tile_h, across * tile_w), MISSING, dtype=np.float32)
        for index, (offset, count) in enumerate(zip(offsets, counts)):
            if not count:
                continue
            raw = zlib.decompress(blob[offset - start:offset - start + count])
            rows = np.frombuffer(raw, dtype=np.uint8).reshape(tile_h, tile_w * 4)
            rows = np.cumsum(rows, axis=1, dtype=np.uint8)                       # the predictor: differences along a row
            values = rows.reshape(tile_h, 4, tile_w).transpose(0, 2, 1).copy().view(">f4").reshape(tile_h, tile_w)
            r, c = divmod(index, across)
            grid[r * tile_h:(r + 1) * tile_h, c * tile_w:(c + 1) * tile_w] = values
        grid = grid[:height, :width]
        packed = np.where(grid < 0, 255, np.clip(np.rint(grid / UNIT), 0, 254)).astype(np.uint8)
        part = target.with_suffix(".part.npy")          # whole or not at all: a run that is stopped leaves no half file
        np.save(part, packed)
        part.replace(target)
        known = grid[grid >= 0]
        say(
            f"  {number}/{len(tiles)} {tile['path']}: {width} x {height} dots, {len(blob) / 1e6:.2f} MB read, "
            f"{int((grid >= LOWEST).sum())} dots of {LOWEST} m or more, highest {float(known.max()) if known.size else 0:.1f} m"
        )
    say(f"read {fetched / 1e6:.1f} MB in this run")


def footprints():
    """The box around every building as the built game has it: (count, OpenStreetMap's count, boxes), the boxes as
    rows of x west, z north, x east, z south in metres from the origin."""
    from playwright.sync_api import sync_playwright

    game = REPO / "NeonCoastHD.html"
    with sync_playwright() as play:
        say("opening the built game in Chrome for its footprints")
        browser = play.chromium.launch(channel="chrome", args=["--enable-unsafe-swiftshader", "--ignore-gpu-blocklist"])
        page = browser.new_page()
        page.on("pageerror", lambda error: say(f"page error: {error}"))
        page.goto(game.as_uri() + "#batam", wait_until="commit", timeout=300000)
        page.wait_for_function("window.NEON && NEON.batam && NEON.batam.map && NEON.batam.map.nb", timeout=600000)
        count, own = page.evaluate("[NEON.batam.map.nb, NEON.batam.map.nbOwn]")
        say(f"the map is read: {count:,} buildings")
        parts = []
        step = 20000                                  # buildings a question: a long answer in one piece stalls
        for first in range(0, count, step):
            parts.append(base64.b64decode(page.evaluate(
                """([first, last]) => {
                  const b = new Uint8Array(NEON.batam.map.bBox.buffer, NEON.batam.map.bBox.byteOffset + first * 16, (last - first) * 16);
                  let s = '';
                  for (let i = 0; i < b.length; i += 32768) s += String.fromCharCode.apply(null, b.subarray(i, i + 32768));
                  return btoa(s);
                }""",
                [first, min(count, first + step)],
            )))
        say("the boxes are read")
        try:
            browser.close()
        except Exception as problem:                  # the answer is in hand already
            say(f"closing Chrome: {problem}")
    boxes = np.frombuffer(b"".join(parts), dtype=np.float32).reshape(-1, 4)
    if len(boxes) != count:
        raise SystemExit(f"{len(boxes):,} boxes for {count:,} buildings")
    return count, own, boxes


def build(reuse=False):
    tiles = tiles_over_batam()
    grids = []
    for tile in tiles:
        target = cache_name(tile)
        if not target.exists():
            raise SystemExit(f"{target.name} is not there: run  python tools/batam_heights.py fetch")
        grids.append((tile, np.load(target)))
    kept_boxes = CACHE / "boxes.npz"
    if reuse and kept_boxes.exists():                 # for work on this tool only: the boxes of the last run
        saved = np.load(kept_boxes)
        nb, own, boxes = int(saved["nb"]), int(saved["own"]), saved["boxes"]
    else:
        nb, own, boxes = footprints()
        np.savez(kept_boxes, nb=nb, own=own, boxes=boxes)
    say(f"the game has {nb:,} buildings ({own:,} of OpenStreetMap, {nb - own:,} further)")
    x0, z0, x1, z1 = (boxes[:, k].astype(np.float64) for k in range(4))

    # A building whose floors somebody counted (building:levels or height in OpenStreetMap) keeps them: a count
    # by a person on the spot is worth more than an estimate from a satellite picture.
    person = np.zeros(nb, dtype=bool)
    for element in json.loads((bi.CACHE / "buildings.json").read_text(encoding="utf-8"))["elements"]:
        tags = element.get("tags", {})
        nodes = element.get("geometry")
        if nodes and ("building:levels" in tags or "height" in tags):
            x, z = bi.to_xz(sum(n["lat"] for n in nodes) / len(nodes), sum(n["lon"] for n in nodes) / len(nodes))
            person[:own] |= (x0[:own] <= x) & (x <= x1[:own]) & (z0[:own] <= z) & (z <= z1[:own])
    kept = [int(i) for i in np.flatnonzero(person)]
    say(f"{len(kept):,} buildings have floors or a height counted by a person in OpenStreetMap")

    # One dot of the source for every DOT metres of the box, at most MOST a side (a shed 400 m long needs no more)
    MOST = 48
    steps_x = np.clip(((x1 - x0) / DOT).astype(np.int64), 1, MOST)
    steps_z = np.clip(((z1 - z0) / DOT).astype(np.int64), 1, MOST)
    dots = steps_x * steps_z
    first = np.concatenate(([0], np.cumsum(dots)))
    total = int(first[-1])
    owner = np.repeat(np.arange(nb), dots)
    k = np.arange(total) - first[owner]
    u = k // steps_z[owner]
    v = k % steps_z[owner]
    x = x0[owner] + (u + 0.5) * (x1[owner] - x0[owner]) / steps_x[owner]
    z = z0[owner] + (v + 0.5) * (z1[owner] - z0[owner]) / steps_z[owner]
    east, north = utm48n(bi.LAT0 - z / bi.M_LAT, bi.LON0 + x / bi.M_LON)
    say(f"{total:,} dots to read")
    values = np.full(total, 255, dtype=np.uint8)
    for tile, grid in grids:
        col = np.floor((east - tile["left"]) / DOT).astype(np.int64)
        row = np.floor((tile["top"] - north) / DOT).astype(np.int64)
        inside = (values == 255) & (row >= 0) & (row < grid.shape[0]) & (col >= 0) & (col < grid.shape[1])
        values[inside] = grid[row[inside], col[inside]]
    seen = values != 255
    order = np.lexsort((values[seen], owner[seen]))   # by building, then by height
    ranked = values[seen][order]
    have_dots = np.bincount(owner[seen], minlength=nb)
    start_at = np.concatenate(([0], np.cumsum(have_dots)))[:-1]
    # the upper quarter of a building's dots: the dots at its edge mix in the ground beside it
    pick = start_at + np.minimum(have_dots - 1, (have_dots * 0.75).astype(np.int64))
    stored = np.zeros(nb, dtype=np.uint8)
    with_dots = have_dots > 0
    stored[with_dots] = ranked[pick[with_dots]]
    stored[person] = 0
    none = int((~with_dots & ~person).sum())
    too_low = (stored > 0) & (stored * UNIT < LOWEST)
    low = int(too_low.sum()) + int((with_dots & ~person & (stored == 0)).sum())
    stored[too_low] = 0

    have = int((stored > 0).sum())
    metres = stored[stored > 0] * UNIT
    data = base64.b64encode(zlib.compress(stored.tobytes(), 9)).decode("ascii")
    facts = {
        "count": nb,
        "with": have,
        "withOwn": int((stored[:own] > 0).sum()),
        "under": low,
        "countedByAPerson": len(kept),
        "outside": none,
        "median": float(np.median(metres)),
        "highest": float(metres.max()),
        "over20": int((metres >= 20).sum()),
    }
    OUT.write_text(
        "// Made by tools/batam_heights.py. Do not edit.\n"
        "// Height of each building in half metres (0: none), in the game's own order of buildings.\n"
        "// Source: Google Research, Open Buildings 2.5D Temporal V1, 30 June 2023 (CC BY 4.0).\n"
        "// An estimate by a model from Sentinel-2 pictures, about 4 m a dot; not a survey.\n"
        f"const BATAM_HEIGHTS = {{ count: {nb}, unit: {UNIT}, facts: {json.dumps(facts)}, data: '{data}' }};\n",
        encoding="utf-8", newline="\n",
    )
    # What test/batam_hd.py holds the built game against: 300 buildings with a height drawn by lot, and up to 60
    # of those a person counted, each with the middle of its box (so a change in the order of buildings shows).
    lot = random.Random(20261210)
    with_height = [int(i) for i in np.flatnonzero(stored)]
    middle = lambda i: [round(float(boxes[i][0] + boxes[i][2]) / 2, 2), round(float(boxes[i][1] + boxes[i][3]) / 2, 2)]
    facts["sample"] = [[i, *middle(i), int(stored[i])] for i in sorted(lot.sample(with_height, min(300, len(with_height))))]
    facts["counted"] = [[i, *middle(i)] for i in sorted(lot.sample(kept, min(60, len(kept))))]
    (REPO / "test" / "batam-heights-facts.json").write_text(json.dumps(facts) + "\n", encoding="utf-8", newline="\n")
    say(json.dumps({k: v for k, v in facts.items() if k not in ("sample", "counted")}))
    say(f"{nb:,} bytes -> {len(data):,} characters in {OUT.relative_to(REPO)}")


if __name__ == "__main__":
    command = sys.argv[1] if len(sys.argv) > 1 else ""
    if command == "fetch":
        fetch(tuple(int(number) for number in sys.argv[2:]))
    elif command == "build":
        build(reuse="again" in sys.argv[2:])
    else:
        raise SystemExit(__doc__)
