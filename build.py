"""Bundle the game into one offline HTML file: NeonCoast.html.

When src/hd/ holds the picture of Batam from above (tools/batam_aerial.py writes it) and the buildings
OpenStreetMap does not have (tools/batam_houses.py), a second, bigger file is built beside it:
NeonCoastHD.html, the same game with both inside. It is not committed.
"""
import urllib.request
from pathlib import Path

ROOT = Path(__file__).parent
THREE_URL = "https://unpkg.com/three@0.149.0/build/three.min.js"
THREE_FILE = ROOT / "vendor" / "three.min.js"
# 00-batam-data.js is the second map as one packed string (tools/batam_import.py writes it); 3d reads it, 3e draws
# the island, 3f stands the landmarks on it, 3g drives it, 3h is the vehicle model, 3i the paid runs and 3j the police.
# 01b is the higher level of detail (materials, shaped cars, film grade); the city needs ?look=1 for it.
# 05 and 06 come after the game has started: 05 puts you back where you stopped on Batam, 06 is the optional account
PARTS = ["00-batam-data.js", "01-world.js", "01b-look.js", "02-entities.js", "03-systems.js", "03b-touch.js", "03c-havoc.js",
         "03d-batam-data.js", "03e-batam-world.js", "03f-batam-landmarks.js", "03g-batam-play.js", "03h-batam-physics.js", "03i-batam-jobs.js", "03j-batam-police.js", "03d-afterglow.js", "04-main.js",
         "05-batam-resume.js", "06-account.js"]
# what only the bigger build carries, put in front of the game
HD_PARTS = ["00-batam-aerial.js", "01-batam-houses.js"]
# the heights are read off the built game (tools/batam_heights.py), so the bigger build is made without them first
HD_HEIGHTS = "02-batam-heights.js"
HD_HEIGHTS_CREDIT = (" Building heights: Google Research, Open Buildings 2.5D Temporal V1 (2023), CC BY 4.0;"
                     " an estimate from Sentinel-2 pictures, not a survey.")
HD_CREDIT = (" The picture of Batam from above: EOxCloudless https://cloudless.eox.at by EOX IT Services GmbH "
             "(Contains modified Copernicus Sentinel data 2016 &amp; 2017), CC BY 4.0."
             " The buildings OpenStreetMap does not have: Overture Maps Foundation (ODbL), footprints of"
             " Google Open Buildings and Microsoft ML Buildings.")
CREDIT_END = "heights from NASA SRTM.</p>"


def vanta_pack(path):
    """Rebatch the Blender GLB at build time, without a glTF loader or a network request in play."""
    import base64
    import json
    import struct
    import zlib

    blob = path.read_bytes()
    magic, version, size, length, kind = struct.unpack_from('<4sIII4s', blob)
    if (magic, version, size, kind) != (b'glTF', 2, len(blob), b'JSON'):
        raise ValueError('Expected one Vanta GT GLB 2.0 asset')
    g = json.loads(blob[20:20 + length])
    binary = memoryview(blob)[28 + length:]
    nodes = {node['name']: node for node in g['nodes']}

    def values(key):
        desc = g['accessors'][key]
        view = g['bufferViews'][desc['bufferView']]
        fmt = {(5126, 'VEC3'): '<3f', (5123, 'SCALAR'): '<H', (5125, 'SCALAR'): '<I'}
        reader = struct.Struct(fmt[desc['componentType'], desc['type']])
        start = view.get('byteOffset', 0) + desc.get('byteOffset', 0)
        step = view.get('byteStride', reader.size)
        return [reader.unpack_from(binary, start + i * step) for i in range(desc['count'])]

    # All four wheels share one mesh. Placement and steering stay with the game's pivots.
    wheel = nodes['Rim and tyre FR']['mesh']
    for corner, side, station in [('FL',-1,1), ('FR',1,1), ('RL',-1,-1), ('RR',1,-1)]:
        p = nodes['Wheel' + corner]
        xyz = (0.84 * side, 0.36, 1.364 * station)
        if any(abs(x-y) > 1e-5 for x,y in zip(p['translation'], xyz)):
            raise ValueError(f'Vanta wheel mount moved: {corner}')
        if g['nodes'][p['children'][0]]['mesh'] != wheel:
            raise ValueError('Use linked Vanta wheels')
    for child in nodes['Shell']['children']:
        if any(k in g['nodes'][child] for k in ('translation', 'rotation', 'scale', 'matrix')):
            raise ValueError('Apply panel transforms before exporting')

    groups = {}
    for i, mesh in enumerate(g['meshes']):
        for p in mesh['primitives']:
            mat = g['materials'][p['material']]['name']
            name = mat
            if i == wheel:
                # The fixed caliper steers with the spindle, never with the spokes.
                if mat == 'paint':
                    name = 'caliper'
                elif mat in ('tyre', 'dark'):
                    name = 'tyre'
                else:
                    name = 'rim'
            verts, indices = groups.setdefault(name, ({}, []))
            points = values(p['attributes']['POSITION'])
            normals = values(p['attributes']['NORMAL'])
            for (index,) in values(p['indices']):
                # 0.1 mm positions, signed normalized normals. Nine bytes per vertex.
                entry = struct.pack('<3h3b', *(round(x*10000) for x in points[index]),
                                    *(round(n*127) for n in normals[index]))
                indices.append(verts.setdefault(entry, len(verts)))
    if set(groups) != {'paint','glass','dark','seam','front','sign','tail','chrome','rim','tyre','caliper'}:
        raise ValueError('Unexpected Vanta material slots')
    layout = []
    data = bytearray()
    for name, (vertices, indices) in sorted(groups.items()):
        layout.append([name, len(vertices), len(indices)])
        data.extend(b''.join(vertices))
        data.extend(struct.pack(f'<{len(indices)}H', *indices))
    payload = base64.b64encode(zlib.compress(data, 9)).decode('ascii')
    return json.dumps([layout, len(data), payload], separators=(',', ':'))


def main():
    # Blender evidence must be current before packaging any 3D content.
    from pathlib import Path as _ProjectPath
    from runpy import run_path as _load_check
    _project = _ProjectPath(__file__).resolve().parents[0]
    _load_check(str(_project / "tools" / "blender_gate.py"))["verify"](_project)

    if not THREE_FILE.exists():
        THREE_FILE.parent.mkdir(exist_ok=True)
        with urllib.request.urlopen(THREE_URL, timeout=40) as response:
            THREE_FILE.write_bytes(response.read())

    three = THREE_FILE.read_text(encoding="utf-8")
    game = "\n".join((ROOT / "src" / name).read_text(encoding="utf-8") for name in PARTS)
    asset = ROOT / 'assets' / 'vanta' / 'VantaGT.glb'
    if asset.exists():
        game = game.replace('/*__VANTA__*/null', vanta_pack(asset), 1)
    for label, code in (("three.js", three), ("game", game)):
        if "</script" in code.lower():
            raise SystemExit(f"{label} contains a closing script tag and cannot be inlined")

    template = (ROOT / "src" / "template.html").read_text(encoding="utf-8")
    page = template.replace("/*__THREE__*/", three).replace("/*__GAME__*/", game)
    out = ROOT / "NeonCoast.html"
    # the same bytes whichever system builds it: the file has had Windows line ends since 1.0
    with open(out, "w", encoding="utf-8", newline="\r\n") as handle:
        handle.write(page)
    print(f"{out}  {out.stat().st_size / 1024:.0f} KB, game code {len(game.splitlines())} lines")

    hd = [ROOT / "src" / "hd" / name for name in HD_PARTS]
    if all(path.exists() for path in hd):
        if CREDIT_END not in template:
            raise SystemExit("the credits have moved: the bigger build has nowhere to name its picture")
        credit = HD_CREDIT
        heights = ROOT / "src" / "hd" / HD_HEIGHTS
        if heights.exists():
            hd.append(heights)
            credit += HD_HEIGHTS_CREDIT
        extra = "\n".join(path.read_text(encoding="utf-8") for path in hd)
        page = template.replace(CREDIT_END, CREDIT_END[:-4] + credit + "</p>")
        page = page.replace("/*__THREE__*/", three).replace("/*__GAME__*/", extra + "\n" + game)
        out = ROOT / "NeonCoastHD.html"
        with open(out, "w", encoding="utf-8", newline="\r\n") as handle:
            handle.write(page)
        print(f"{out}  {out.stat().st_size / 1024:.0f} KB, with the picture from above and the further buildings")


if __name__ == "__main__":
    main()
