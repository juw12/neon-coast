"""The picture of Batam from above, for the bigger build (NeonCoastHD.html).

    python tools/batam_aerial.py            download the tiles that are missing, then build
    python tools/batam_aerial.py --offline  build from the cache, never touch the network

Source (nothing is painted by hand):
  EOxCloudless 2016, https://cloudless.eox.at, by EOX IT Services GmbH
  (Contains modified Copernicus Sentinel data 2016 & 2017), CC BY 4.0.
  Only the 2016 set may be used in something that is sold; the later years are non-commercial.
  Sentinel-2 sees 10 m to a dot, and the island has been built on since 2017.

Output:
  src/hd/00-batam-aerial.js   one JPEG of the map's area in the game's own grid (x east, z south, 10 m a dot),
                              as a data address with the place of its corner; build.py puts it into NeonCoastHD.html

The tiles stay in tools/.batam-cache/aerial/ (not committed). Needs numpy and pillow.
"""
import base64
import io
import math
import sys
import time
import urllib.request
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

import numpy as np
from PIL import Image, ImageEnhance

sys.path.insert(0, str(Path(__file__).resolve().parent))
import batam_import as base  # noqa: E402  the area, the origin and the metres to a degree are the map's own

ROOT = base.ROOT
CACHE = base.CACHE / "aerial"
OUT_JS = ROOT / "src" / "hd" / "00-batam-aerial.js"
TILES = "https://tiles.maps.eox.at/wmts/1.0.0/s2cloudless_3857/default/g/{z}/{y}/{x}.jpg"
ZOOM = 14                      # 9.6 m a dot at the equator: what the satellite sees, no finer
METRES_PER_DOT = 10.0
QUALITY = 82
# the game lights its ground with a high sun; the mosaic is darker than the land-use colours it replaces
BRIGHTER = 1.28
MORE_COLOUR = 1.12
CREDIT = "EOxCloudless https://cloudless.eox.at by EOX IT Services GmbH (Contains modified Copernicus Sentinel data 2016 & 2017)"
AGENT = "neon-coast-batam-import/1.0 (github.com/juw12/neon-coast)"


def mercator(lon, lat):
    """Dots from the north-west corner of the world at ZOOM (tiles of 256)."""
    size = 256 * 2 ** ZOOM
    x = (lon + 180.0) / 360.0 * size
    y = (1.0 - np.arcsinh(np.tan(np.radians(lat))) / math.pi) / 2.0 * size
    return x, y


def fetch_tile(job):
    x, y, offline = job
    path = CACHE / f"{ZOOM}-{x}-{y}.jpg"
    if path.exists() and path.stat().st_size > 500:
        return path, 0
    if offline:
        raise SystemExit(f"missing in the cache and --offline was given: {path.name}")
    url = TILES.format(z=ZOOM, x=x, y=y)
    for attempt in range(5):
        try:
            request = urllib.request.Request(url, headers={"User-Agent": AGENT})
            with urllib.request.urlopen(request, timeout=40) as response:
                data = response.read()
            Image.open(io.BytesIO(data)).verify()
            path.write_bytes(data)
            return path, len(data)
        except Exception as error:      # a proxy that hiccups: say which tile, try again, give up loudly
            last = error
            time.sleep(1.5 * (attempt + 1))
    raise SystemExit(f"could not download {url}: {last}")


def main():
    offline = "--offline" in sys.argv
    CACHE.mkdir(parents=True, exist_ok=True)
    x_west, y_north = mercator(base.WEST, base.NORTH)
    x_east, y_south = mercator(base.EAST, base.SOUTH)
    tx0, tx1 = int(x_west // 256), int(x_east // 256)
    ty0, ty1 = int(y_north // 256), int(y_south // 256)
    jobs = [(x, y, offline) for y in range(ty0, ty1 + 1) for x in range(tx0, tx1 + 1)]
    with ThreadPoolExecutor(max_workers=4) as pool:
        got = list(pool.map(fetch_tile, jobs))
    downloaded = sum(size for _, size in got)
    on_disk = sum(path.stat().st_size for path, _ in got)
    print(f"{len(jobs)} tiles at zoom {ZOOM} ({tx1 - tx0 + 1} x {ty1 - ty0 + 1}), {on_disk / 1e6:.2f} MB in the cache, "
          f"{downloaded / 1e6:.2f} MB downloaded now")

    mosaic = np.zeros(((ty1 - ty0 + 1) * 256, (tx1 - tx0 + 1) * 256, 3), dtype=np.float32)
    for (x, y, _), (path, _) in zip(jobs, got):
        tile = np.asarray(Image.open(path).convert("RGB"), dtype=np.float32)
        mosaic[(y - ty0) * 256:(y - ty0 + 1) * 256, (x - tx0) * 256:(x - tx0 + 1) * 256] = tile

    # the game's grid: x east and z south of the origin in metres, the same sums as tools/batam_import.py
    x0, z0 = base.to_xz(base.NORTH, base.WEST)
    x1, z1 = base.to_xz(base.SOUTH, base.EAST)
    width = int(math.ceil((x1 - x0) / METRES_PER_DOT))
    height = int(math.ceil((z1 - z0) / METRES_PER_DOT))
    gx = x0 + (np.arange(width) + 0.5) * METRES_PER_DOT
    gz = z0 + (np.arange(height) + 0.5) * METRES_PER_DOT
    lon = base.LON0 + gx / base.M_LON
    lat = base.LAT0 - gz / base.M_LAT
    mx, _ = mercator(lon, np.zeros_like(lon))
    _, my = mercator(np.zeros_like(lat), lat)
    # the middle of a dot of the mosaic is at .5: sample between the four around the spot
    u = np.clip(mx - tx0 * 256 - 0.5, 0, mosaic.shape[1] - 1.001)
    v = np.clip(my - ty0 * 256 - 0.5, 0, mosaic.shape[0] - 1.001)
    u0, v0 = u.astype(np.int32), v.astype(np.int32)
    fu, fv = (u - u0)[None, :, None], (v - v0)[:, None, None]
    top = mosaic[v0][:, u0] * (1 - fu) + mosaic[v0][:, u0 + 1] * fu
    bottom = mosaic[v0 + 1][:, u0] * (1 - fu) + mosaic[v0 + 1][:, u0 + 1] * fu
    grid = top * (1 - fv) + bottom * fv

    picture = Image.fromarray(np.clip(grid + 0.5, 0, 255).astype(np.uint8), "RGB")
    picture = ImageEnhance.Brightness(picture).enhance(BRIGHTER)
    picture = ImageEnhance.Color(picture).enhance(MORE_COLOUR)
    packed = io.BytesIO()
    picture.save(packed, "JPEG", quality=QUALITY, optimize=True, progressive=False)
    jpeg = packed.getvalue()
    text = base64.b64encode(jpeg).decode("ascii")

    OUT_JS.parent.mkdir(parents=True, exist_ok=True)
    with open(OUT_JS, "w", encoding="utf-8", newline="\n") as handle:
        handle.write("// Batam from above, written by tools/batam_aerial.py. Only NeonCoastHD.html carries it.\n")
        handle.write(f"// {CREDIT}, CC BY 4.0\n")
        handle.write("const BATAM_AERIAL = {\n")
        handle.write(f"  x0: {x0:.2f}, z0: {z0:.2f}, step: {METRES_PER_DOT:g}, w: {width}, h: {height},\n")
        handle.write(f"  credit: {CREDIT!r},\n")
        handle.write(f"  src: 'data:image/jpeg;base64,{text}',\n")
        handle.write("};\n")
    (CACHE / "batam-aerial-preview.jpg").write_bytes(jpeg)
    print(f"{width} x {height} dots of {METRES_PER_DOT:g} m from ({x0:.0f}, {z0:.0f}); JPEG {len(jpeg) / 1e6:.2f} MB, "
          f"{OUT_JS.relative_to(ROOT)} {OUT_JS.stat().st_size / 1e6:.2f} MB")


if __name__ == "__main__":
    main()
