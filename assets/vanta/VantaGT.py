"""Neon Coast • Vanta GT / NC-01. Original, editable Blender game asset.

Run as a saved Python text in Blender 5.3, or import build() from Python with
Blender Foundation's bpy library. The ordinary run writes a numbered folder
next to the script. No add-on, external texture, app launch, reset or auto-run.
All construction coordinates below are (lateral, forward, height), in metres.
Blender is Z up with -Y forward; the GLB is Y up with +Z forward.
"""
from math import cos, pi, radians, sin, sqrt, tau
from pathlib import Path

import bpy
from mathutils import Vector
from mathutils.geometry import normal

LENGTH = 4.4
WIDTH = 2.0
ROOF = 1.08
HALF_AXLE = LENGTH * 0.31
HALF_TRACK = 0.84
RADIUS = 0.36
ARCH = RADIUS + 0.087
TYRE_HALF = 0.142
FINISH = 'ed2045'
LIGHT = 'f6faff'


def local(point):
    x, forward, height = point
    return Vector((x, -forward, height))


def srgb(code):
    channels = [int(code[i:i+2], 16) / 255 for i in (0, 2, 4)]
    return tuple(c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4 for c in channels)


def material(key, code, metal, rough, glow=0, coat=0):
    mat = bpy.data.materials.new(key)
    mat.use_nodes = True
    color = (*srgb(code), 1.0)
    mat.diffuse_color = color
    mat.metallic = metal
    mat.roughness = rough
    mat.use_backface_culling = True
    node = next(n for n in mat.node_tree.nodes if n.type == 'BSDF_PRINCIPLED')
    node.inputs['Base Color'].default_value = color
    node.inputs['Metallic'].default_value = metal
    node.inputs['Roughness'].default_value = rough
    node.inputs['Coat Weight'].default_value = coat
    node.inputs['Coat Roughness'].default_value = 0.13
    if glow:
        node.inputs['Emission Color'].default_value = color
        node.inputs['Emission Strength'].default_value = glow
    return mat


def palette():
    return {m.name.split('.')[0]: m for m in [
        material('paint', FINISH, 0.48, 0.257, coat=0.53),
        material('glass', '122032', 0.48, 0.135, coat=0.75),
        material('dark', '242531', 0.39, 0.34, coat=0.16),
        material('seam', '080c14', 0.18, 0.63),
        material('chrome', 'acbecb', 0.88, 0.245),
        material('rim', 'd9dfde', 0.86, 0.22),
        material('tyre', '1b1d24', 0.02, 0.72),
        material('front', LIGHT, 0.12, 0.18, 3.6),
        material('tail', 'ff153b', 0.13, 0.22, 3.2),
        material('sign', 'ffad36', 0.15, 0.21, 2.3),
    ]}


def node(collection, name, parent=None, data=None, position=(0, 0, 0)):
    obj = bpy.data.objects.new(name, data)
    collection.objects.link(obj)
    obj.parent = parent
    obj.location = local(position)
    if data is None:
        obj.empty_display_type = 'PLAIN_AXES'
        obj.empty_display_size = 0.085
    return obj


class Surface:
    """Indexed faces. Share the edge loops of each panel, keep sharp parts separate."""
    def __init__(self):
        self.points = []
        self.lookup = {}
        self.faces = []
        self.styles = []

    def index(self, point):
        p = tuple(round(float(value), 7) for value in local(point))
        if p not in self.lookup:
            self.lookup[p] = len(self.points)
            self.points.append(p)
        return self.lookup[p]

    def face(self, path, key, outward=None, smooth=False):
        indices = list(dict.fromkeys(self.index(p) for p in path))
        if len(indices) < 3:
            return
        if outward is not None:
            vertices = [Vector(self.points[i]) for i in indices]
            if normal(vertices).dot(local(outward)) < 0:
                indices.reverse()
        self.faces.append(indices)
        self.styles.append((key, smooth))

    def solid(self, lower, upper, key):
        lo = list(map(Vector, lower))
        hi = list(map(Vector, upper))
        assert len(lo) == len(hi)
        inside = sum(lo + hi, Vector()) / (2 * len(lo))
        for ring in [lo, hi]:
            self.face(ring, key, sum(ring, Vector()) / len(ring) - inside)
        for i in range(len(lo)):
            corners = [lo[i-1], lo[i], hi[i], hi[i-1]]
            self.face(corners, key, sum(corners, Vector()) / 4 - inside)

    def panel(self, shape, depth, key):
        self.solid(shape, [Vector(p) + Vector(depth) for p in shape], key)

    def box(self, centre, size, key):
        x, f, h = centre
        dx, df, dh = [a / 2 for a in size]
        rim = [(x + s*dx, f + t*df, h - dh) for s, t in [(-1,-1), (1,-1), (1,1), (-1,1)]]
        self.panel(rim, (0, 0, 2*dh), key)

    def pipe(self, points, radius, key, sides=6):
        path = list(map(Vector, points))
        previous = None
        u = None
        for i, centre in enumerate(path):
            tangent = (path[min(i+1, len(path)-1)] - path[max(0, i-1)]).normalized()
            if u is None:
                u = tangent.orthogonal().normalized()
            else:
                u = (u - tangent * u.dot(tangent)).normalized()
            w = tangent.cross(u)
            ring = [centre + radius * (u*cos(tau*j/sides) + w*sin(tau*j/sides)) for j in range(sides)]
            if previous is None:
                self.face(ring, key, -tangent)
            else:
                for j in range(sides):
                    side = [previous[j-1], previous[j], ring[j], ring[j-1]]
                    self.face(side, key, (ring[j] + ring[j-1])/2 - centre, smooth=True)
            previous = ring
        self.face(previous, key, tangent)

    def emit(self, collection, parent, palette, name, mirrored=False, bevel=0):
        data = bpy.data.meshes.new(name)
        data.from_pydata(self.points, [], self.faces)
        if data.validate(verbose=False):
            raise ValueError(f'Invalid topology: {name}')
        slots = list(dict.fromkeys(key for key, smooth in self.styles))
        for key in slots:
            data.materials.append(palette[key])
        for polygon, (key, smooth) in zip(data.polygons, self.styles):
            polygon.material_index = slots.index(key)
            polygon.use_smooth = smooth
        data.update()
        obj = node(collection, name, parent, data)
        if mirrored:
            mirror = obj.modifiers.new('Centreline • X', 'MIRROR')
            mirror.use_clip = True
            mirror.merge_threshold = 0.00005
        if bevel:
            edge = obj.modifiers.new('Edge light', 'BEVEL')
            edge.width = bevel
            edge.segments = 1
            edge.limit_method = 'ANGLE'
            edge.angle_limit = radians(32)
            edge.harden_normals = True
        return obj


def sample(rows, f):
    """Smooth cubic section interpolation, constant past each end."""
    if f <= rows[0][0]:
        return rows[0][1:]
    if f >= rows[-1][0]:
        return rows[-1][1:]
    k = next(i for i in range(len(rows)-1) if f <= rows[i+1][0])
    a, b = rows[k], rows[k+1]
    pre, post = rows[max(0, k-1)], rows[min(len(rows)-1, k+2)]
    step = b[0] - a[0]
    t = (f - a[0]) / step
    result = []
    for i in range(1, len(a)):
        first = step * (b[i] - pre[i]) / (b[0] - pre[0])
        last = step * (post[i] - a[i]) / (post[0] - a[0])
        value = a[i] + (b[i] - a[i]) * t*t * (3 - 2*t)
        result.append(value + t * (1-t) * ((1-t)*first - t*last))
    return result


# Station, half-beam, centre deck, fender crown. The arches are cut into the
# section loops themselves, not dark decals over a solid block.
DECK = [
    (-2.14, 0.866, 0.716, 0.720), (-2.04, 0.945, 0.757, 0.766),
    (-1.83, 0.976, 0.768, 0.805), (-HALF_AXLE, WIDTH/2, 0.753, 0.887),
    (-0.96, 0.974, 0.722, 0.804), (-0.59, 0.936, 0.70, 0.724),
    (0.0, 0.913, 0.679, 0.686), (0.65, 0.938, 0.674, 0.716),
    (1.02, 0.971, 0.679, 0.8), (HALF_AXLE, WIDTH/2, 0.655, 0.889),
    (1.72, 0.979, 0.611, 0.785), (1.931, 0.945, 0.529, 0.698),
    (2.064, 0.898, 0.488, 0.639), (2.132, 0.817, 0.459, 0.581),
]


def deck(f):
    half, centre, shoulder = sample(DECK, f)
    return min(WIDTH/2, half), centre, shoulder


def bodywork(collection, parent, mats):
    skin = Surface()
    stations = {x[0] for x in DECK}
    stations.update([-2.10, -1.97, -0.86, -0.76, -0.39, -0.15, 0.31, 0.79, 0.903, 1.875, 2.108])
    for axle in [-HALF_AXLE, HALF_AXLE]:
        stations.update(round(axle + ARCH * cos(pi*i/16), 6) for i in range(17))
        for side in [-1, 1]:
            stations.add(axle + side*(ARCH+0.018))
    stations = sorted(set(round(f, 6) for f in stations))
    rings = []
    for f in stations:
        w, h, crown = deck(f)
        offset = abs(abs(f) - HALF_AXLE)
        low = RADIUS + sqrt(max(0, ARCH**2 - offset**2)) if offset <= ARCH+1e-6 else 0.164
        lip = max(crown - 0.044, low + 0.029)
        waist = (lip-low) * 0.58 + low
        tuck = min(1, max(0, (low-0.15) / 0.30))
        profile = [
            (0,h), (w*0.30,h+0.002), (w*0.495,h+0.016),
            (w*0.608, h*0.55 + crown*0.45), (w*0.745, h*0.103 + crown*0.897),
            (w*0.875,crown), (w*0.962,crown-0.014), (w*0.997,lip),
            (w,waist), (w*(0.955 + 0.045*tuck), low+0.021),
            (w*(0.948 + 0.046*tuck),low), (w*0.837,low),
            (w*0.678, min(low, 0.33*h + 0.67*crown - 0.009)),
            (w*0.57, min(low, h - 0.018)), (0.466,0.149), (0,0.149),
        ]
        rings.append([(x, f, y) for x, y in profile])
    for a, b in zip(rings, rings[1:]):
        for j in range(len(a)-1):
            key = 'paint' if j < 10 else 'seam'
            skin.face([a[j], b[j], b[j+1], a[j+1]], key, smooth=j < 10)
    skin.face(rings[0], 'paint', (0,-1,0))
    skin.face(rings[-1], 'paint', (0,1,0))
    obj = skin.emit(collection, parent, mats, '01 • Clamshell and swept wheel wells', mirrored=True)
    obj['arch_radius_m'] = ARCH
    obj['front_overhang_m'] = LENGTH/2 - HALF_AXLE

    # Upper glass, paired roof rails, narrow side seals and a continuous rear hatch.
    # station, roof height, top half-width, sill half-width, sill height
    cabin = [
        (-1.56,0.765,0.499,0.601,0.741), (-1.42,0.823,0.528,0.618,0.753),
        (-1.13,0.916,0.548,0.679,0.737), (-0.79,1.009,0.566,0.766,0.690),
        (-0.57,1.054,0.578,0.769,0.679), (-0.36,ROOF,0.58,0.766,0.666),
        (0.025,ROOF,0.575,0.761,0.663), (0.226,1.047,0.565,0.756,0.654),
        (0.415,0.988,0.562,0.746,0.649), (0.665,0.892,0.58,0.738,0.648),
        (0.884,0.802,0.627,0.727,0.654), (1.114,0.701,0.64,0.718,0.648),
    ]
    greenhouse = Surface()
    frame = Surface()
    hoops = []
    for f, height, top, base, sill in cabin:
        hoops.append([(0,f,height), (0.35,f,height-0.008), (top-0.035,f,height-0.022),
                      (top,f,height-0.036), (top+0.021,f,height-0.057), (base,f,sill)])
    for i, (a, b) in enumerate(zip(hoops, hoops[1:])):
        for j in range(5):
            key = 'glass'
            if j in (2,3) or (3 <= i <= 6 and j < 2):
                key = 'paint'
            if j == 4 and i < 2:
                key = 'paint'
            greenhouse.face([a[j], b[j], b[j+1], a[j+1]], key, smooth=True)
    for hoop in [hoops[0], hoops[-1]]:
        greenhouse.face([*hoop,(0,hoop[0][1],hoop[-1][2])], 'glass', (0,hoop[0][1],0))
    greenhouse.emit(collection, parent, mats, '02 • Panoramic canopy', mirrored=True)
    frame.pipe([h[4] for h in hoops[1:]], 0.011, 'dark')
    frame.pipe([h[4] for h in hoops[2:8]], 0.0165, 'paint')
    frame.pipe([hoops[4][4], (0.765,-0.686,0.676)], 0.025, 'dark')
    frame.pipe([hoops[7][4], (0.758,0.822,0.674)], 0.018, 'paint')
    frame.pipe([(0.737,-0.96,0.771), (0.76,-0.56,0.729), (0.764,0,0.682), (0.759,0.45,0.689), (0.757,0.785,0.735)], 0.009, 'seam')
    for row in range(4):
        f = -1.38 + row * 0.085
        h = sample(cabin, f)[0]
        frame.panel([(0,f-0.023,h+0.006), (0.46,f-0.023,h-0.007),
                     (0.45,f+0.022,h+0.008), (0,f+0.022,h+0.02)], (0,0,0.012), 'dark')
    frame.emit(collection, parent, mats, '03 • Roof rails and engine louvers', mirrored=True)


def trim(collection, parent, mats):
    # The ends sit slightly inside the 4.4 m envelope, leaving room for a diffuser
    # and a carbon splitter. Keep separate signal lenses for the game's night pass.
    front = Surface()
    front.panel([(0,2.20,0.124), (0.65,2.20,0.124), (0.92,2.087,0.134),
                 (0.958,1.89,0.144), (0.838,1.85,0.143), (0,1.957,0.124)],
                (0,0,0.043), 'dark')
    front.panel([(0,2.151,0.187), (0.42,2.151,0.19), (0.497,2.15,0.361),
                 (0.281,2.151,0.38), (0,2.151,0.359)], (0,-0.025,0), 'seam')
    front.panel([(0.521,2.149,0.195), (0.76,2.149,0.191),
                 (0.805,2.149,0.398), (0.602,2.149,0.373)], (0,-0.02,0), 'dark')
    for z in (0.236,0.285,0.334):
        front.panel([(0.601,2.156,z), (0.766,2.156,z+0.007),
                     (0.768,2.145,z+0.020), (0.604,2.145,z+0.013)], (0,-0.01,-0.004), 'seam')
    for j in range(4):
        x = 0.045 + 0.098*j
        front.box((x,2.154,0.275), (0.012,0.009,0.159), 'dark')
    # Slim recessed heat extractors follow the centre deck's station table.
    for j in range(3):
        f = 1.25 + j*0.091
        low, high = 0.24 + j*0.012, 0.426 - j*0.008
        def vent(x, offset):
            w, height, crown = deck(f+offset)
            return (x, f+offset, height + 0.006 + 0.072*max(0,x-0.28))
        front.panel([vent(low,-0.030), vent(high,-0.049), vent(high,0.005),
                     vent(low,0.011)], (0,0,-0.012), 'dark')
    front.emit(collection, parent, mats, '04 • Splitter and ram air', mirrored=True)

    lamps = Surface()
    lamps.panel([(0.396,2.145,0.429), (0.558,2.145,0.409),
                 (0.809,2.145,0.47), (0.809,2.145,0.538),
                 (0.593,2.145,0.501), (0.439,2.145,0.467)], (0,-0.021,0), 'glass')
    lamps.panel([(0.453,2.154,0.45), (0.575,2.154,0.444),
                 (0.769,2.154,0.493), (0.769,2.154,0.512),
                 (0.595,2.154,0.479), (0.474,2.154,0.467)], (0,-0.008,0), 'front')
    lamps.panel([(0.778,2.155,0.48), (0.801,2.155,0.486),
                 (0.801,2.155,0.526), (0.778,2.155,0.52)], (0,-0.008,0), 'sign')
    lamps.pipe([(0.797,2.119,0.548), (0.845,2.045,0.636), (0.892,1.935,0.69)], 0.016, 'front', 5)
    lamps.panel([(0,2.147,0.382), (0.076,2.147,0.436), (0.047,2.147,0.436),
                 (0,2.147,0.408)], (0,-0.018,0), 'chrome')
    lamps.emit(collection, parent, mats, '05 • Twin prism markers', mirrored=True)

    side = Surface()
    side.panel([(0.79,-0.88,0.121), (0.945,-0.901,0.121), (0.97,-0.82,0.121),
                (0.941,0.78,0.121), (0.899,0.886,0.121), (0.8,0.89,0.121)], (0,0,0.056), 'dark')
    side.panel([(0.971,-0.850,0.174), (0.929,-0.143,0.175), (0.968,-0.793,0.397)],
               (-0.054,0,0), 'paint')
    side.panel([(0.966,-0.851,0.629), (0.943,-0.65,0.602),
                (0.925,-0.27,0.388), (0.929,-0.29,0.346), (0.963,-0.818,0.261)], (-0.038,0,0), 'seam')
    side.pipe([(0.974,-0.826,0.633), (0.947,-0.657,0.61),
               (0.92,-0.218,0.397), (0.914,0.10,0.33)], 0.016, 'paint')
    side.pipe([(0.968,-0.781,0.59), (0.959,-0.733,0.33)], 0.0125, 'dark')
    side.pipe([(0.764,-0.54,0.734), (0.913,-0.4,0.681), (0.927,-0.398,0.597),
               (0.912,-0.19,0.33), (0.899,-0.113,0.223), (0.906,0.642,0.222),
               (0.943,0.793,0.279), (0.958,0.804,0.545), (0.938,0.76,0.698),
               (0.775,0.676,0.727)], 0.005, 'seam', 4)
    side.box((0.923,-0.242,0.596), (0.023,0.149,0.023), 'dark')
    side.box((0.938,-0.244,0.602), (0.006,0.108,0.008), 'chrome')
    side.emit(collection, parent, mats, '06 • Side blades and doors', mirrored=True)

    mirrors = Surface()
    mirrors.pipe([(0.747,0.608,0.731), (0.829,0.593,0.801), (0.89,0.58,0.816)], 0.021, 'dark')
    mirrors.solid([(0.856,0.503,0.797), (0.998,0.525,0.801), (0.993,0.528,0.853), (0.886,0.51,0.87)],
                  [(0.872,0.65,0.815), (0.961,0.631,0.811), (0.958,0.638,0.846), (0.882,0.648,0.857)], 'paint')
    mirrors.panel([(0.879,0.496,0.806), (0.985,0.514,0.807), (0.979,0.514,0.846),
                   (0.894,0.497,0.859)], (0,0.016,0), 'chrome')
    mirrors.emit(collection, parent, mats, '07 • Aero mirrors', mirrored=True, bevel=0.004)

    tail = Surface()
    tail.panel([(0,-2.149,0.527), (0.701,-2.149,0.519), (0.856,-2.149,0.562),
                (0.856,-2.149,0.688), (0,-2.149,0.676)], (0,0.019,0), 'glass')
    tail.panel([(0.048,-2.157,0.596), (0.656,-2.157,0.59), (0.817,-2.157,0.623),
                (0.817,-2.157,0.661), (0.655,-2.157,0.63), (0.048,-2.157,0.626)], (0,0.009,0), 'tail')
    for k in range(3):
        x = 0.635 + k*0.066
        z = 0.536 + k*0.013
        tail.panel([(x,-2.159,z), (x+0.045,-2.159,z+0.007), (x+0.064,-2.159,z+0.045),
                    (x+0.021,-2.159,z+0.039)], (0,0.01,0), 'tail')
    tail.panel([(0,-2.159,0.551), (0.057,-2.159,0.634), (0.03,-2.159,0.628),
                (0,-2.159,0.58)], (0,0.019,0), 'chrome')
    tail.box((0.116,-2.16,0.425), (0.232,0.044,0.111), 'seam')
    tail.box((0.11,-2.185,0.425), (0.219,0.008,0.088), 'dark')
    tail.panel([(0,-2.17,0.123), (0.855,-2.135,0.148), (0.838,-2.148,0.361),
                (0.293,-2.15,0.347), (0,-2.151,0.32)], (0,0.112,0), 'dark')
    for x in (0.11, 0.254, 0.393, 0.522):
        tail.panel([(x,-2.192,0.104), (x,-1.95,0.119), (x,-1.95,0.174),
                    (x,-2.19,0.271)], (0.018,0,0), 'seam')
    tail.emit(collection, parent, mats, '08 • Light bar and diffuser', mirrored=True)

    plate = Surface()
    # Original model code as cut strokes rather than a font dependency.
    glyphs = [
        [(0,0), (0,1), (0.7,0), (0.7,1)],
        [(0.7,0.93),(0.54,1),(0.12,1),(0,0.8),(0,0.18),(0.12,0),(0.56,0),(0.7,0.07)],
        [(0.1,0.5), (0.48,0.5)],
        [(0.54,0),(0.12,0),(0,0.20),(0,0.8),(0.12,1),(0.54,1),(0.68,0.8),(0.68,0.2),(0.54,0)],
        [(0.18,0.78), (0.4,1), (0.4,0)],
    ]
    for k, stroke in enumerate(glyphs):
        for p, q in zip(stroke, stroke[1:]):
            a = Vector((0.148-0.063*k-0.06*p[0], -2.19, 0.395+0.06*p[1]))
            b = Vector((0.148-0.063*k-0.06*q[0], -2.19, 0.395+0.06*q[1]))
            width = Vector((a.z-b.z, 0, b.x-a.x)).normalized()*0.0045
            plate.face([a+width,b+width,b-width,a-width], 'chrome', (0,-1,0))
    plate.emit(collection, parent, mats, '08b • NC-01 badging')

    exhaust = Surface()
    for r, depth, key in [(0.078,-LENGTH/2,'chrome'), (0.06,-2.199,'seam')]:
        edge = [(0.682 + 1.38*r*cos(tau*j/12), depth, 0.268+r*sin(tau*j/12)) for j in range(12)]
        if key == 'chrome':
            outer = edge
        else:
            exhaust.face(edge, key, (0,-1,0))
            for i in range(12):
                exhaust.face([outer[i-1], outer[i], edge[i], edge[i-1]], 'chrome', (0,-1,0))
    for j in range(len(outer)):
        p, q = outer[j-1], outer[j]
        exhaust.face([p, q, (q[0],-2.124,q[2]), (p[0],-2.124,p[2])], 'dark', (p[0]-0.682,0,p[2]-0.268))
    exhaust.emit(collection, parent, mats, '09 • Oval outlets', mirrored=True)

    wing = Surface()
    wing.panel([(0.583,-2.064,0.728), (0.583,-1.925,0.735), (0.583,-2.023,0.928),
                (0.583,-2.101,0.923)], (0.043,0,0), 'dark')
    wing.solid([(0,-2.146,0.912), (0.89,-2.113,0.929), (0.891,-1.964,0.921), (0,-1.975,0.893)],
               [(0,-2.157,0.943), (0.885,-2.12,0.962), (0.886,-1.96,0.942), (0,-1.975,0.921)], 'paint')
    wing.panel([(0.874,-2.118,0.88), (0.874,-1.943,0.929),
                (0.874,-1.946,0.988), (0.874,-2.137,0.994)], (0.021,0,0), 'dark')
    wing.emit(collection, parent, mats, '10 • Floating foil', mirrored=True, bevel=0.004)


def wheel_mesh(mats):
    part = Surface()
    count = 24

    def ring(x, r):
        return [(x, r*cos(tau*i/count), r*sin(tau*i/count)) for i in range(count)]

    def turn(profile, key, rounded=False):
        for (a, r), (b, s) in zip(profile, profile[1:]):
            first, second = ring(a,r), ring(b,s)
            for i in range(count):
                angle = tau * (i - 0.5) / count
                outward = (r-s, (b-a)*cos(angle), (b-a)*sin(angle))
                part.face([first[i-1],first[i],second[i],second[i-1]], key, outward, rounded)

    turn([(-0.111,0.251), (-TYRE_HALF,0.295), (-0.119,0.343), (-0.085,RADIUS),
          (0.085,RADIUS), (0.119,0.344), (TYRE_HALF,0.303), (0.134,0.263), (0.104,0.252),
          (-0.111,0.251)], 'tyre', True)
    turn([(0.133,0.267), (0.145,0.261), (0.145,0.247), (0.122,0.235)], 'rim')
    turn([(0.122,0.235), (0.075,0.231), (-0.103,0.24)], 'dark')
    part.face(ring(-0.107,0.255), 'dark', (-1,0,0))
    part.face(ring(0.084,0.23), 'dark', (1,0,0))
    turn([(0.09,0.206), (0.09,0.129)], 'chrome')
    for i in range(5):
        for direction in [-1,1]:
            angles = [(0.05,0.03), (0.152,0.078), (0.245,0.29), (0.245,0.164), (0.104,0.0)]
            path = []
            for r, offset in angles:
                a = i * tau / 5 + direction*offset
                path.append((0.135, r*cos(a), r*sin(a)))
            part.panel(path, (-0.024,0,0), 'rim')
    turn([(0.115,0.064),(0.144,0.054),(0.144,0.045)], 'rim')
    part.face(ring(0.144,0.045), 'tyre', (1,0,0))
    part.face(ring(0.145,0.023), 'rim', (1,0,0))
    part.box((0.097,-0.173,0.00), (0.026,0.05,0.148), 'paint')
    return part


def add_running_gear(collection, root, mats):
    wheel = wheel_mesh(mats)
    mesh = None
    for label, side, station in [('FL',-1,1), ('FR',1,1), ('RL',-1,-1), ('RR',1,-1)]:
        pivot = node(collection, 'Wheel' + label, root, position=(side*HALF_TRACK, station*HALF_AXLE, RADIUS))
        pivot['steering'] = station > 0
        pivot['radius_m'] = RADIUS
        if mesh is None:
            assembly = wheel.emit(collection, pivot, mats, 'Rim and tyre ' + label)
            mesh = assembly.data
        else:
            assembly = node(collection, 'Rim and tyre ' + label, pivot, mesh)
        assembly.rotation_euler.z = pi if side < 0 else 0


def aim(obj, point):
    obj.rotation_euler = (Vector(point) - obj.location).to_track_quat('-Z', 'Y').to_euler()


def set_stage(scene):
    studio = bpy.data.collections.new('STUDIO • not exported')
    scene.collection.children.link(studio)
    world = bpy.data.worlds.new('Midnight blue')
    world.use_nodes = True
    bg = next(n for n in world.node_tree.nodes if n.type == 'BACKGROUND')
    bg.inputs['Color'].default_value = (0.24, 0.303, 0.46, 1.0)
    bg.inputs['Strength'].default_value = 0.6
    scene.world = world
    mat = material('Obsidian', '202536', 0.15, 0.35)
    floor = Surface()
    floor.face([(-80,-80,-0.003),(-80,80,-0.003),(80,80,-0.003),(80,-80,-0.003)], 'plane', (0,0,1))
    floor.emit(studio, None, {'plane': mat}, 'Studio ground')
    for name, pos, power, color, width, height in [
        ('Key strip', (3,-2.8,5.2), 525, (1.0,0.88,0.78), 5.6,1.4),
        ('Roof strip', (-2.4,0.8,5.6), 775, (0.75,0.85,1.0), 5.8,1.7),
        ('Marine edge', (-3.0,3.5,1.6), 420, (0.18,0.54,1.0), 3.0,0.65),
        ('Tail edge', (1.1,4.6,2.4), 450, (1.0,0.34,0.25), 4.0,0.7),
        ('Door card', (5.2,0.1,1.2), 215, (0.44,0.7,1.0), 4.5,0.6),
        ('Nose fill', (0.1,-5.0,1.7), 245, (0.73,0.85,1.0), 3.2,1.6),
    ]:
        light = bpy.data.lights.new(name, type='AREA')
        light.shape = 'RECTANGLE'
        light.energy = power
        light.color = color
        light.size = width
        light.size_y = height
        item = node(studio, name, data=light)
        item.location = pos
        aim(item, (0,0,0.4))
    camera = node(studio, 'Vanta GT • hero', data=bpy.data.cameras.new('Long lens'))
    camera.data.lens = 60
    camera.location = (5.85,-7.32,3.06)
    aim(camera, (0,-0.12,0.51))
    scene.camera = camera
    scene.render.engine = 'CYCLES'
    scene.cycles.samples = 32
    scene.cycles.use_denoising = True
    scene.cycles.max_bounces = 4
    scene.render.threads_mode = 'FIXED'
    scene.render.threads = 3
    scene.render.resolution_percentage = 100
    scene.render.resolution_x = 1440
    scene.render.resolution_y = 864
    scene.render.image_settings.file_format = 'PNG'
    scene.view_settings.view_transform = 'AgX'
    scene.view_settings.look = 'AgX - Medium High Contrast'
    scene.view_settings.exposure = -0.48
    scene.render.filepath = '//VantaGT.png'
    studio.hide_viewport = True


def build(destination):
    destination = Path(destination).resolve()
    destination.mkdir(exist_ok=True, parents=True)
    scene = bpy.data.scenes.new('Neon Coast • Vanta GT')
    scene.unit_settings.system = 'METRIC'
    scene.unit_settings.length_unit = 'METERS'
    asset = bpy.data.collections.new('NC-01 • Vanta GT')
    scene.collection.children.link(asset)
    mats = palette()
    root = node(asset, 'VantaGT')
    root['envelope_m'] = [LENGTH, WIDTH, ROOF]
    root['visual_wheelbase_m'] = 2*HALF_AXLE
    root['visual_track_m'] = 2*HALF_TRACK
    root['axes'] = 'Blender -Y nose, Z up. glTF +Z nose, Y up. Ground pivot.'
    shell = node(asset, 'Shell', root)
    shell.rotation_mode = 'YXZ'
    bodywork(asset, shell, mats)
    trim(asset, shell, mats)
    add_running_gear(asset, root, mats)
    layer = scene.view_layers[0]
    layer.update()
    # Export from a transient context; do not switch the user's window or touch selections.
    window = bpy.context.window
    previous = window.scene if window is not None else None
    try:
        with bpy.context.temp_override(scene=scene, view_layer=layer):
            result = bpy.ops.export_scene.gltf(
                filepath=str(destination / 'VantaGT.glb'), export_format='GLB',
                use_active_scene=True, export_apply=True, export_yup=True,
                export_normals=True, export_materials='EXPORT', export_texcoords=False,
                export_cameras=False, export_lights=False, export_animations=False,
                export_extras=True, check_existing=False,
            )
            if 'FINISHED' not in result:
                raise RuntimeError('GLB export did not finish')
    finally:
        if window is not None and window.scene != previous:
            window.scene = previous
    set_stage(scene)
    layer.update()
    bpy.data.libraries.write(str(destination / 'VantaGT.blend'), {scene}, compress=True)
    return scene


def output_folder():
    current = globals().get('__file__')
    if not current:
        text = getattr(bpy.context.space_data, 'text', None)
        current = text.filepath if text else ''
    if not current:
        raise RuntimeError('Open this saved script in the Text Editor first.')
    base = Path(bpy.path.abspath(current)).resolve().parent
    index = 1
    while (base / f'VantaGT-{index:02d}').exists():
        index += 1
    return base / f'VantaGT-{index:02d}'


if __name__ == '__main__':
    target = output_folder()
    build(target)
    print('Created Vanta GT:', target)
