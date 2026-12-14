// =====================================================================
// NEON COAST - part 3e: Batam, the world. Only runs when the page is opened with #batam.
// The city of part 1 is taken out of the scene and the island is drawn from the map block instead, in
// squares of 256 m around the player: ground and roads first, then buildings and trees. Far land is one
// coarse sheet with a picture of the whole island on it. Everything Batam draws hangs under `bWorld`, which
// is lowered by the height of the ground under the player, so the rest of the game keeps its flat y = 0.
// =====================================================================
const bWorld = new T.Group();
const bView = { radius: 3, noMesh: false, built: 0, dress: { lamps: 0, crowns: 0, palms: 0 }, glow: 0 };
const bChunks = new Map();          // key -> { ci, cj, phase, group, tex, mat }
const bData = new Map();            // key -> { mask, veg, h, anyLand, anySea }
const bSkipBuilding = new Set();    // footprints a landmark model stands on (part 3f)
const bSolids = [];                 // landmark parts that stop a car: { x, z, r }
const bBare = [];                   // ground a landmark keeps free of trees: { x, z, r }
const bIsBare = (x, z) => bBare.some((c) => dist2(c.x, c.z, x, z) < c.r * c.r);
const bKey = (ci, cj) => cj * 256 + ci;
const bRGB = (hex) => [parseInt(hex.slice(1, 3), 16) / 255, parseInt(hex.slice(3, 5), 16) / 255, parseInt(hex.slice(5, 7), 16) / 255];
const bHash = (i) => {
  let h = Math.imul(i + 1, 2654435761) >>> 0;
  h ^= h >>> 15;
  return Math.imul(h, 2246822519) >>> 0;
};

// ---------- colours ----------
// ground by land use: forest, grass, pitch, residential, commercial, industrial, water, sand, scrub, bare earth
// (Batam's red soil), farm, apron, airfield, pier, runway
const B_LAND_COLOR = [null, '#3f6a38', '#7da653', '#5fae52', '#a8a08c', '#aeaaa0', '#9d9990', '#3c7c8a', '#dccb9f', '#788f50',
  '#b8744a', '#8fa860', '#8e8e8b', '#86a05c', '#8f8c85', '#47484b'];
const B_BASE = '#869a5c';
const B_WALLS = [
  ['#f1ece0', '#e9e2cf', '#f4f1ea', '#dfe9dc', '#f0dcc8', '#e3e8ee', '#f3e9b8'],   // house
  ['#efe8d6', '#f2efe6', '#e6dcc0', '#d9e4ea', '#f0e2a8', '#e4d2c0', '#e9b653', '#dd8a66', '#8fc3d2', '#a9cc86', '#e6a9a4', '#f3d27a'],   // ruko (shophouse)
  ['#c9cfd3', '#d7d9d6', '#b9c4cc', '#d2cdbf'],                                    // shed
  ['#ece9e1', '#d8dde1', '#e8dcc6', '#cfd6d2'],                                    // block
  ['#dfe6ec', '#c9d6e2', '#ece8de', '#b9cbd8'],                                    // tower
  ['#f4f2ea', '#e7efe4'],                                                          // mosque
  ['#efe6d2', '#e9e4d8'],                                                          // civic
  ['#d8d8d8'],                                                                     // canopy
].map((row) => row.map(bRGB));
const B_ROOF_HOUSE = ['#a34a2f', '#8f3d2a', '#b5553a', '#3f6ea5', '#5c7a4a', '#7a7f86', '#9a4b3a', '#a9573c'].map(bRGB);
const B_ROOF_SHED = ['#6d87a8', '#8a949c', '#a8b0b5', '#57799c', '#7f8a7a'].map(bRGB);
const B_ROOF_FLAT = ['#9b9b97', '#a9a59c', '#8d9094', '#b3aea2'].map(bRGB);
const B_DOME = ['#d9b23c', '#3f8f5a', '#c9ced6', '#2f6fa8'].map(bRGB);
const B_TREE = ['#2f6b2c', '#3b7a34', '#2a5f2e', '#4a8a3a', '#356f2a'].map(bRGB);
const B_CONCRETE = bRGB('#b9b6ad');
const B_TRUNK = bRGB('#5a4632');
const B_PALM_TRUNK = bRGB('#857a66');
const B_PALM = ['#3f8a3a', '#4c9440', '#35803f'].map(bRGB);
const B_POST = bRGB('#5d6468');
const B_LAMP_HEAD = bRGB('#e9e6da');
const B_LAMP_GAP = 40;            // metres between street lamps along a road

// ---------- outlines as canvas paths ----------
function bRingPath(path, pts) {
  path.moveTo(pts[0], pts[1]);
  for (let i = 2; i < pts.length; i += 2) path.lineTo(pts[i], pts[i + 1]);
  path.closePath();
}
let bLandPathMemo = null;
function bLandPath() {
  if (!bLandPathMemo) {
    bLandPathMemo = new Path2D();
    for (const ring of BM.coast) bRingPath(bLandPathMemo, ring.pts);
  }
  return bLandPathMemo;
}
function bShapePath(shape) {
  if (!shape.path) {
    shape.path = new Path2D();
    bRingPath(shape.path, shape.pts);
  }
  return shape.path;
}
// land-use shapes that reach into a box (a few thousand box tests: quick enough once per square)
function bShapesIn(x0, z0, x1, z1) {
  const list = [];
  for (const s of BM.land) {
    if (s.x1 >= x0 && s.x0 <= x1 && s.z1 >= z0 && s.z0 <= z1) list.push(s);
  }
  return list;
}

// ---------- what each square is made of ----------
// A picture of the square and 32 m around it at 4 m a dot says where the sea, the land and inland water are
// and how thick the trees grow; the ground heights (17 x 17, every 16 m) come from the survey, pulled down
// to the water over the last metres before the shore.
const B_MASK = 80;
const bMaskCtx = BATAM ? mkCanvas(B_MASK).getContext('2d', { willReadFrequently: true }) : null;
function bChunkData(ci, cj) {
  const key = bKey(ci, cj);
  let d = bData.get(key);
  if (d) return d;
  const m = BM;
  const x0 = m.X0 + ci * B_CHUNK;
  const z0 = m.Z0 + cj * B_CHUNK;
  const g = bMaskCtx;
  g.setTransform(1, 0, 0, 1, 0, 0);
  g.globalCompositeOperation = 'source-over';
  g.fillStyle = 'rgb(0,64,0)';
  g.fillRect(0, 0, B_MASK, B_MASK);
  g.setTransform(0.25, 0, 0, 0.25, -(x0 - 32) * 0.25, -(z0 - 32) * 0.25);
  const shapes = bShapesIn(x0 - 32, z0 - 32, x0 + B_CHUNK + 32, z0 + B_CHUNK + 32);
  for (const s of shapes) {
    if (s.code === 14) continue;
    g.fillStyle = s.code === 1 ? 'rgb(0,255,0)' : s.code === 9 ? 'rgb(0,128,0)' : s.code === 7 ? 'rgb(0,0,255)' : 'rgb(0,0,0)';
    g.fill(bShapePath(s));
  }
  g.globalCompositeOperation = 'destination-in';
  g.fillStyle = '#fff';
  g.fill(bLandPath(), 'evenodd');
  g.globalCompositeOperation = 'source-over';
  g.fillStyle = 'rgb(0,0,0)';
  for (const s of shapes) {
    if (s.code === 14) g.fill(bShapePath(s));
  }
  const px = g.getImageData(0, 0, B_MASK, B_MASK).data;
  const mask = new Uint8Array(B_MASK * B_MASK);
  const veg = new Uint8Array(B_MASK * B_MASK);
  const far = new Float32Array(B_MASK * B_MASK);
  let anyLand = false;
  let anySea = false;
  for (let i = 0; i < mask.length; i++) {
    const land = px[i * 4 + 3] > 127;
    mask[i] = !land ? 0 : px[i * 4 + 2] > 127 ? 2 : 1;
    veg[i] = land ? px[i * 4 + 1] : 0;
    far[i] = land ? 99 : 0;
    if (land) anyLand = true;
    else anySea = true;
  }
  if (anySea && anyLand) {
    // how many dots from the sea, there and back over the picture
    const W = B_MASK;
    for (let pass = 0; pass < 2; pass++) {
      const step = pass ? -1 : 1;
      for (let n = 0; n < W * W; n++) {
        const i = pass ? W * W - 1 - n : n;
        const col = i % W;
        const row = (i - col) / W;
        let v = far[i];
        if (col - step >= 0 && col - step < W) v = Math.min(v, far[i - step] + 1);
        if (row - step >= 0 && row - step < W) {
          v = Math.min(v, far[i - step * W] + 1);
          if (col - step >= 0 && col - step < W) v = Math.min(v, far[i - step * W - step] + 1.4);
          if (col + step >= 0 && col + step < W) v = Math.min(v, far[i - step * W + step] + 1.4);
        }
        far[i] = v;
      }
    }
  }
  const h = new Float32Array(17 * 17);
  for (let j = 0; j < 17; j++) {
    for (let i = 0; i < 17; i++) {
      const p = (8 + 4 * j) * B_MASK + 8 + 4 * i;
      const land = Math.max(bHeight(x0 + i * 16, z0 + j * 16), 1.2);
      const dd = far[p];
      let y = 0.3;
      if (mask[p] === 2) y = Math.max(land - 1, 0.25);
      else if (mask[p] === 1) y = dd >= 8 ? land : Math.min(land, 0.3 + dd * 0.6 + Math.max(0, dd - 3) * Math.max(0, dd - 3) * 1.5);
      h[j * 17 + i] = y;
    }
  }
  d = { mask, veg, h, anyLand, anySea };
  bData.set(key, d);
  if (bData.size > 900) {
    let drop = 300;
    for (const old of bData.keys()) {
      if (!bChunks.has(old)) bData.delete(old);
      if (--drop <= 0) break;
    }
  }
  return d;
}

// 0 sea, 1 land, 2 inland water
function bMaskAt(x, z) {
  const m = BM;
  const ci = Math.floor((x - m.X0) / B_CHUNK);
  const cj = Math.floor((z - m.Z0) / B_CHUNK);
  if (ci < 0 || cj < 0 || ci >= m.COLS || cj >= m.ROWS) return 0;
  const d = bChunkData(ci, cj);
  const col = Math.floor((x - m.X0 - ci * B_CHUNK) / 4) + 8;
  const row = Math.floor((z - m.Z0 - cj * B_CHUNK) / 4) + 8;
  return d.mask[row * B_MASK + col];
}

// height of the drawn ground (the same triangles the square's mesh has)
function bTerrain(x, z) {
  const m = BM;
  const ci = Math.floor((x - m.X0) / B_CHUNK);
  const cj = Math.floor((z - m.Z0) / B_CHUNK);
  if (ci < 0 || cj < 0 || ci >= m.COLS || cj >= m.ROWS) return 0.3;
  const h = bChunkData(ci, cj).h;
  const u = (x - m.X0 - ci * B_CHUNK) / 16;
  const v = (z - m.Z0 - cj * B_CHUNK) / 16;
  const i = Math.min(15, Math.floor(u));
  const j = Math.min(15, Math.floor(v));
  const a = u - i;
  const b = v - j;
  const k = j * 17 + i;
  const h00 = h[k];
  const h11 = h[k + 18];
  return a > b ? h00 + (h[k + 1] - h00) * a + (h11 - h[k + 1]) * b : h00 + (h11 - h[k + 17]) * a + (h[k + 17] - h00) * b;
}

// ---------- bridges over water ----------
// A run of bridge edges is one deck: level with the land at both ends and arched in between.
const bDecks = [];
const bDeckOf = BATAM ? new Int32Array(BM.ne).fill(-2) : null;
const bDeckOff = BATAM ? new Float32Array(BM.ne) : null;
const bDeckRev = BATAM ? new Uint8Array(BM.ne) : null;
function bDeckNext(node, from) {
  const m = BM;
  let found = -1;
  for (let k = m.incStart[node]; k < m.incStart[node + 1]; k++) {
    const e = m.inc[k] >> 1;
    if (e === from || !(m.ef[e] & 16)) continue;
    if (found >= 0) return -1;
    found = m.inc[k];
  }
  return found;
}
function bDeckFor(e) {
  const known = bDeckOf[e];
  if (known !== -2) return known < 0 ? null : bDecks[known];
  const m = BM;
  let cur = e;
  let node = m.ea[e];
  for (let guard = 0; guard < 300; guard++) {
    const nxt = bDeckNext(node, cur);
    if (nxt < 0 || nxt >> 1 === e) break;
    cur = nxt >> 1;
    node = nxt & 1 ? m.ea[cur] : m.eb[cur];
  }
  const start = node;
  const edges = [];
  const revs = [];
  const offs = [];
  let L = 0;
  let wet = false;
  for (;;) {
    const rev = m.ea[cur] !== node;
    edges.push(cur);
    revs.push(rev);
    offs.push(L);
    L += m.eLen[cur];
    for (let i = m.eo[cur]; i < m.eo[cur + 1] - 1 && !wet; i++) {
      wet = bMaskAt((m.px[i] + m.px[i + 1]) / 2, (m.pz[i] + m.pz[i + 1]) / 2) !== 1;
    }
    node = rev ? m.ea[cur] : m.eb[cur];
    const nxt = bDeckNext(node, cur);
    if (nxt < 0 || edges.length > 300 || edges.includes(nxt >> 1)) break;
    cur = nxt >> 1;
  }
  let id = -1;
  if (wet && L > 20) {
    id = bDecks.length;
    bDecks.push({ L, yA: bTerrain(m.nx[start], m.nz[start]) + 0.1, yB: bTerrain(m.nx[node], m.nz[node]) + 0.1, rise: clamp(0.035 * L - 0.5, 0, 24), edges });
  }
  edges.forEach((edge, k) => {
    bDeckOf[edge] = id;
    bDeckOff[edge] = offs[k];
    bDeckRev[edge] = revs[k] ? 1 : 0;
  });
  return id < 0 ? null : bDecks[id];
}
function bDeckY(e, s) {
  const d = bDecks[bDeckOf[e]];
  const u = clamp((bDeckOff[e] + (bDeckRev[e] ? BM.eLen[e] - s : s)) / d.L, 0, 1);
  const arch = Math.sin(Math.PI * u);
  return lerp(d.yA, d.yB, u) + d.rise * arch * arch;
}

// what a wheel stands on: the ground, or a bridge deck above it
function bGroundAt(x, z) {
  const m = BM;
  let y = bTerrain(x, z);
  const c = bCellOf(x, z);
  if (c < 0 || !m.cellBridge[c]) return y;
  for (let k = m.cellStart[c]; k < m.cellStart[c + 1]; k++) {
    const e = m.cellList[k];
    if (!(m.ef[e] & 16) || !bDeckFor(e)) continue;
    const reach = m.eHalf[e] + 1.5;
    for (let i = m.eo[e]; i < m.eo[e + 1] - 1; i++) {
      const ax = m.px[i];
      const az = m.pz[i];
      const dx = m.px[i + 1] - ax;
      const dz = m.pz[i + 1] - az;
      const len2 = dx * dx + dz * dz;
      const t = len2 > 0 ? clamp(((x - ax) * dx + (z - az) * dz) / len2, 0, 1) : 0;
      const qx = ax + dx * t - x;
      const qz = az + dz * t - z;
      if (qx * qx + qz * qz < reach * reach) y = Math.max(y, bDeckY(e, lerp(m.ps[i], m.ps[i + 1], t)));
    }
  }
  return y;
}

// ---------- mesh building ----------
function bBuf() {
  return { p: [], n: [], u: [], c: [], i: [], count: 0 };
}
function bVert(b, x, y, z, nx, ny, nz, u, v, col) {
  b.p.push(x, y, z);
  b.n.push(nx, ny, nz);
  b.u.push(u, v);
  b.c.push(col[0], col[1], col[2]);
  return b.count++;
}
function bTri(b, x0, y0, z0, x1, y1, z1, x2, y2, z2, col) {
  // a flat triangle with the normal its corners give
  let nx = (y1 - y0) * (z2 - z0) - (z1 - z0) * (y2 - y0);
  let ny = (z1 - z0) * (x2 - x0) - (x1 - x0) * (z2 - z0);
  let nz = (x1 - x0) * (y2 - y0) - (y1 - y0) * (x2 - x0);
  const len = Math.hypot(nx, ny, nz) || 1;
  nx /= len;
  ny /= len;
  nz /= len;
  const a = bVert(b, x0, y0, z0, nx, ny, nz, 0.01, 0.01, col);
  bVert(b, x1, y1, z1, nx, ny, nz, 0.01, 0.01, col);
  bVert(b, x2, y2, z2, nx, ny, nz, 0.01, 0.01, col);
  b.i.push(a, a + 1, a + 2);
}
// an upright wall from (x0, z0) to (x1, z1), facing right of that direction turned... outward for a footprint ring
function bWall(b, x0, z0, x1, z1, y0, y1, u0, u1, v0, v1, col) {
  const dx = x1 - x0;
  const dz = z1 - z0;
  const len = Math.hypot(dx, dz) || 1;
  const nx = -dz / len;
  const nz = dx / len;
  const a = bVert(b, x0, y0, z0, nx, 0, nz, u0, v0, col);
  bVert(b, x1, y0, z1, nx, 0, nz, u1, v0, col);
  bVert(b, x1, y1, z1, nx, 0, nz, u1, v1, col);
  bVert(b, x0, y1, z0, nx, 0, nz, u0, v1, col);
  b.i.push(a, a + 1, a + 2, a, a + 2, a + 3);
}
function bBox(b, cx, cz, half, y0, y1, col) {
  // a square post: ring order that faces outward with bWall
  const c = [[-1, -1], [-1, 1], [1, 1], [1, -1]];
  for (let k = 0; k < 4; k++) {
    const p = c[k];
    const q = c[(k + 1) & 3];
    bWall(b, cx + p[0] * half, cz + p[1] * half, cx + q[0] * half, cz + q[1] * half, y0, y1, 0.01, 0.01, 0.01, 0.01, col);
  }
  bTri(b, cx - half, y1, cz - half, cx - half, y1, cz + half, cx + half, y1, cz + half, col);
  bTri(b, cx - half, y1, cz - half, cx + half, y1, cz + half, cx + half, y1, cz - half, col);
}
// a four-sided bar from one point to another (posts, arms, trunks): seen from every side, no end caps
function bBeam(b, ax, ay, az, bx, by, bz, ra, rb, col) {
  const dx = bx - ax;
  const dy = by - ay;
  const dz = bz - az;
  const len = Math.hypot(dx, dy, dz) || 1;
  const upright = Math.abs(dy) > 0.9 * len;
  // two directions square to the bar: v = d x u, then u = v x d
  let ux = upright ? 1 : 0;
  let uy = upright ? 0 : 1;
  let uz = 0;
  let vx = (dy * uz - dz * uy) / len;
  let vy = (dz * ux - dx * uz) / len;
  let vz = (dx * uy - dy * ux) / len;
  const vl = Math.hypot(vx, vy, vz) || 1;
  vx /= vl;
  vy /= vl;
  vz /= vl;
  ux = (vy * dz - vz * dy) / len;
  uy = (vz * dx - vx * dz) / len;
  uz = (vx * dy - vy * dx) / len;
  const base = b.count;
  for (let k = 0; k < 4; k++) {
    const a = (k / 4) * Math.PI * 2 + Math.PI / 4;
    const cx = Math.cos(a) * ux + Math.sin(a) * vx;
    const cy = Math.cos(a) * uy + Math.sin(a) * vy;
    const cz = Math.cos(a) * uz + Math.sin(a) * vz;
    bVert(b, ax + cx * ra, ay + cy * ra, az + cz * ra, cx, cy, cz, 0.01, 0.01, col);
    bVert(b, bx + cx * rb, by + cy * rb, bz + cz * rb, cx, cy, cz, 0.01, 0.01, col);
  }
  for (let k = 0; k < 4; k++) {
    const p = base + k * 2;
    const q = base + ((k + 1) & 3) * 2;
    b.i.push(p, q, p + 1, q, q + 1, p + 1, p, p + 1, q, q, p + 1, q + 1);
  }
}
function bMesh(b, material, colors) {
  if (!b.count) return null;
  const geo = new T.BufferGeometry();
  geo.setAttribute('position', new T.Float32BufferAttribute(b.p, 3));
  geo.setAttribute('normal', new T.Float32BufferAttribute(b.n, 3));
  geo.setAttribute('uv', new T.Float32BufferAttribute(b.u, 2));
  if (colors) geo.setAttribute('color', new T.Float32BufferAttribute(b.c, 3));
  geo.setIndex(b.count > 65535 ? new T.Uint32BufferAttribute(b.i, 1) : new T.Uint16BufferAttribute(b.i, 1));
  return new T.Mesh(geo, material);
}

// ---------- ground ----------
const bPaintCtx = BATAM ? mkCanvas(B_CHUNK).getContext('2d', { willReadFrequently: true }) : null;
const bNoise = BATAM ? (() => {
  const c = mkCanvas(B_CHUNK);
  const g = c.getContext('2d');
  const rnd = seeded(77);
  g.fillStyle = '#e6e6e6';
  g.fillRect(0, 0, B_CHUNK, B_CHUNK);
  for (let k = 0; k < 5200; k++) {
    const v = 200 + Math.floor(rnd() * 55);
    g.fillStyle = `rgba(${v},${v},${v},0.5)`;
    const s = 1 + rnd() * 5;
    g.fillRect(rnd() * B_CHUNK, rnd() * B_CHUNK, s, s);
  }
  return c;
})() : null;
// a texture's transparent dots are black: undo the darkening where the edge of the land is blended in
// With the look on, the ground near the camera (not the far sheet) gets grain: lookGroundGrain in 01b-look.js.
function bCutout(material, extra) {
  material.alphaTest = 0.5;
  const grain = !extra && LOOK.on ? lookGroundGrain() : null;
  material.onBeforeCompile = (shader) => {
    if (extra) extra(shader);
    let after = '#include <map_fragment>\n  diffuseColor.rgb /= max(diffuseColor.a, 0.05);';
    if (grain) {
      shader.uniforms.lookGrain = { value: grain };
      shader.fragmentShader = 'uniform sampler2D lookGrain;\n' + shader.fragmentShader;
      // a chunk is 256 m and its picture runs 0 to 1: 64 repeats are 4 m, 8 repeats are 32 m
      after += '\n  diffuseColor.rgb *= (0.84 + 0.32 * texture2D(lookGrain, vUv * 64.0).r) * (0.88 + 0.24 * texture2D(lookGrain, vUv * 8.0).g);';
    }
    shader.fragmentShader = shader.fragmentShader.replace('#include <map_fragment>', after);
  };
  material.customProgramCacheKey = () => (extra ? 'batam-far' : grain ? 'batam-ground-grain' : 'batam-ground');
  return material;
}
// ---------- the picture from above (only the bigger build, NeonCoastHD.html, carries it) ----------
// EOxCloudless 2016 (Sentinel-2, 10 m a dot) in the map's own grid: tools/batam_aerial.py. It is the colour of
// the ground and of the far sheet, so the big map and the radar show it too. The land-use shapes keep their
// edges over it: paved things nearly whole, the rest as a tint.
const bAerial = { on: false, img: null, info: typeof BATAM_AERIAL === 'undefined' ? null : BATAM_AERIAL, painted: 0 };
const B_LAND_OVER = [0, 0.2, 0.2, 0.7, 0.16, 0.16, 0.16, 0.5, 0.3, 0.18, 0.22, 0.18, 0.8, 0.25, 1, 1];
// into a context that counts in metres of the map; two dots more on every side, so squares meet without a seam
function bAerialDraw(g, x0, z0, w, d) {
  const a = bAerial.info;
  const pad = a.step * 2;
  g.imageSmoothingEnabled = true;
  g.imageSmoothingQuality = 'high';
  g.drawImage(bAerial.img, (x0 - pad - a.x0) / a.step, (z0 - pad - a.z0) / a.step, (w + 2 * pad) / a.step, (d + 2 * pad) / a.step,
    x0 - pad, z0 - pad, w + 2 * pad, d + 2 * pad);
  bAerial.painted++;
}
// the picture is unpacked after the page has started: what was painted without it is painted again
function bAerialRepaint() {
  for (const chunk of bChunks.values()) {
    if (!chunk.tex) continue;
    const old = chunk.tex;
    chunk.tex = bGroundTexture(chunk.ci, chunk.cj, BM.X0 + chunk.ci * B_CHUNK, BM.Z0 + chunk.cj * B_CHUNK);
    chunk.mat.map = chunk.tex;
    old.dispose();
  }
  if (bFar.canvas) {
    bFarPaint(bFar.canvas, bFar.scale);
    bFar.tex.needsUpdate = true;
  }
}
if (BATAM && bAerial.info) {
  const img = new Image();
  img.onload = () => {
    bAerial.img = img;
    bAerial.on = true;
    bAerialRepaint();
  };
  img.src = bAerial.info.src;
}
function bGroundTexture(ci, cj, x0, z0) {
  const m = BM;
  const g = bPaintCtx;
  g.setTransform(1, 0, 0, 1, 0, 0);
  g.globalCompositeOperation = 'source-over';
  g.fillStyle = B_BASE;
  g.fillRect(0, 0, B_CHUNK, B_CHUNK);
  g.setTransform(1, 0, 0, 1, -x0, -z0);
  const shapes = bShapesIn(x0, z0, x0 + B_CHUNK, z0 + B_CHUNK);
  if (bAerial.on) bAerialDraw(g, x0, z0, B_CHUNK, B_CHUNK);
  for (const s of shapes) {
    if (s.code === 14) continue;
    if (bAerial.on) g.globalAlpha = B_LAND_OVER[s.code] || 0.2;
    g.fillStyle = B_LAND_COLOR[s.code] || B_BASE;
    g.fill(bShapePath(s));
  }
  g.globalAlpha = 1;
  g.setTransform(1, 0, 0, 1, 0, 0);
  g.globalCompositeOperation = 'multiply';
  g.drawImage(bNoise, 0, 0);
  g.setTransform(1, 0, 0, 1, -x0, -z0);
  g.globalCompositeOperation = 'destination-in';
  g.fillStyle = '#fff';
  g.fill(bLandPath(), 'evenodd');
  g.globalCompositeOperation = 'source-over';
  g.fillStyle = B_LAND_COLOR[14];
  for (const s of shapes) {
    if (s.code === 14) g.fill(bShapePath(s));
  }
  // the tarmac under the road ribbons, with a paved verge on the streets that have houses along them
  g.lineCap = 'round';
  g.lineJoin = 'round';
  const c = cj * m.COLS + ci;
  for (let pass = 0; pass < 2; pass++) {
    g.strokeStyle = pass ? '#45474c' : '#aba699';
    for (let k = m.chunkStart[c]; k < m.chunkStart[c + 1]; k++) {
      const e = m.chunkList[k];
      if ((m.ef[e] & 16) && bDeckFor(e)) continue;
      if (!pass && (m.ef[e] & 7) > 5) continue;
      g.lineWidth = m.eHalf[e] * 2 + (pass ? 0.4 : 3.4);
      g.beginPath();
      g.moveTo(m.px[m.eo[e]], m.pz[m.eo[e]]);
      for (let i = m.eo[e] + 1; i < m.eo[e + 1]; i++) g.lineTo(m.px[i], m.pz[i]);
      g.stroke();
    }
  }
  const img = g.getImageData(0, 0, B_CHUNK, B_CHUNK);
  const tex = new T.DataTexture(new Uint8Array(img.data.buffer), B_CHUNK, B_CHUNK, T.RGBAFormat);
  tex.magFilter = T.LinearFilter;
  tex.minFilter = T.LinearMipmapLinearFilter;
  tex.generateMipmaps = true;
  tex.anisotropy = 4;
  tex.needsUpdate = true;
  return tex;
}
function bGroundMesh(ci, cj, x0, z0, chunk) {
  const d = bChunkData(ci, cj);
  if (!d.anyLand) return null;
  const pos = new Float32Array(289 * 3);
  const nor = new Float32Array(289 * 3);
  const uv = new Float32Array(289 * 2);
  const idx = new Uint16Array(256 * 6);
  for (let j = 0; j < 17; j++) {
    for (let i = 0; i < 17; i++) {
      const k = j * 17 + i;
      const x = x0 + i * 16;
      const z = z0 + j * 16;
      pos[k * 3] = i * 16;
      pos[k * 3 + 1] = d.h[k];
      pos[k * 3 + 2] = j * 16;
      let nx = (bHeight(x - 24, z) - bHeight(x + 24, z)) / 48;
      let nz = (bHeight(x, z - 24) - bHeight(x, z + 24)) / 48;
      if (d.h[k] < 1.3) nx = nz = 0;
      const len = Math.hypot(nx, 1, nz);
      nor[k * 3] = nx / len;
      nor[k * 3 + 1] = 1 / len;
      nor[k * 3 + 2] = nz / len;
      uv[k * 2] = i / 16;
      uv[k * 2 + 1] = j / 16;
    }
  }
  let at = 0;
  for (let j = 0; j < 16; j++) {
    for (let i = 0; i < 16; i++) {
      const k = j * 17 + i;
      idx.set([k, k + 17, k + 18, k, k + 18, k + 1], at);
      at += 6;
    }
  }
  const geo = new T.BufferGeometry();
  geo.setAttribute('position', new T.BufferAttribute(pos, 3));
  geo.setAttribute('normal', new T.BufferAttribute(nor, 3));
  geo.setAttribute('uv', new T.BufferAttribute(uv, 2));
  geo.setIndex(new T.BufferAttribute(idx, 1));
  chunk.tex = bGroundTexture(ci, cj, x0, z0);
  chunk.mat = bCutout(new T.MeshLambertMaterial({ map: chunk.tex }));
  const mesh = new T.Mesh(geo, chunk.mat);
  mesh.receiveShadow = true;
  return mesh;
}

// ---------- roads ----------
// one sheet of markings, four kinds side by side: plain, a dashed middle line, two dashed lines (three lanes
// one way), a double middle line with a dashed line each side (four lanes)
const bRoadMat = BATAM ? (() => {
  const c = mkCanvas(256, 64);
  const g = c.getContext('2d');
  const rnd = seeded(5);
  g.fillStyle = '#3d3f45';
  g.fillRect(0, 0, 256, 64);
  for (let k = 0; k < 900; k++) {
    g.fillStyle = rnd() < 0.5 ? 'rgba(255,255,255,0.035)' : 'rgba(0,0,0,0.06)';
    g.fillRect(rnd() * 256, rnd() * 64, 1 + rnd() * 3, 1 + rnd() * 6);
  }
  const solid = (x, color) => {
    g.fillStyle = color;
    g.fillRect(x - 1, 0, 2, 64);
  };
  const dash = (x) => {
    g.fillStyle = '#e9e9e2';
    g.fillRect(x - 1, 4, 2, 26);
  };
  for (const col of [1, 2, 3]) {
    solid(col * 64 + 4, '#dcdcd4');
    solid(col * 64 + 60, '#dcdcd4');
  }
  dash(64 + 32);
  dash(128 + 23);
  dash(128 + 41);
  solid(192 + 30.5, '#e2c14a');
  solid(192 + 33.5, '#e2c14a');
  dash(192 + 17);
  dash(192 + 47);
  const tex = new T.CanvasTexture(c);
  tex.wrapT = T.RepeatWrapping;
  tex.anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy());
  const mat = new T.MeshLambertMaterial({ map: tex, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -4 });
  if (!LOOK.on) return mat;
  // Sample in world metres, not lane UVs: the grain and wet patches continue across junctions.
  // Reuse the glass sky probe instead of drawing the scene a second time on hilly terrain.
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.asphalt = { value: lookGroundGrain() };
    shader.uniforms.skyProbe = { value: lookEnv.cubeTarget.texture };
    shader.vertexShader = 'varying vec3 streetPoint;\n' + shader.vertexShader.replace('#include <project_vertex>',
      `#include <project_vertex>
       streetPoint = (modelMatrix * vec4(transformed, 1.0)).xyz;`);
    shader.fragmentShader = `varying vec3 streetPoint;
      uniform sampler2D asphalt;
      uniform samplerCube skyProbe;
    ` + shader.fragmentShader.replace('#include <map_fragment>', `#include <map_fragment>
      vec2 grain = texture2D(asphalt, streetPoint.xz / 4.0).rg;
      float patches = texture2D(asphalt, streetPoint.xz / 32.0).g;
      float damp = smoothstep(0.34, 0.76, patches * 0.8 + grain.g * 0.2);
      diffuseColor.rgb *= (0.84 + grain.r * 0.32) * (1.0 - damp * 0.38);`)
      .replace('#include <output_fragment>', `
        vec3 ray = normalize(streetPoint - cameraPosition);
        vec3 ripple = normalize(vec3((grain.r - 0.5) * 0.11, 1.0, (grain.g - 0.5) * 0.11));
        vec3 reflected = textureCube(skyProbe, reflect(ray, ripple)).rgb;
        float grazing = pow(1.0 - clamp(-ray.y, 0.0, 1.0), 3.0);
        float nearby = 1.0 - smoothstep(20.0, 80.0, distance(streetPoint, cameraPosition));
        outgoingLight += reflected * grazing * nearby * (0.03 + 0.16 * damp);
        #include <output_fragment>`);
  };
  return mat;
})() : null;
// nodes by square, for the patches of tarmac that close a junction
const bNodeGrid = BATAM ? (() => {
  const m = BM;
  const start = new Uint32Array(m.COLS * m.ROWS + 1);
  const cell = new Int32Array(m.nn);
  for (let n = 0; n < m.nn; n++) {
    const ci = clamp(Math.floor((m.nx[n] - m.X0) / B_CHUNK), 0, m.COLS - 1);
    const cj = clamp(Math.floor((m.nz[n] - m.Z0) / B_CHUNK), 0, m.ROWS - 1);
    cell[n] = cj * m.COLS + ci;
    start[cell[n] + 1]++;
  }
  for (let c = 0; c < m.COLS * m.ROWS; c++) start[c + 1] += start[c];
  const list = new Int32Array(m.nn);
  const put = start.slice(0, m.COLS * m.ROWS);
  for (let n = 0; n < m.nn; n++) list[put[cell[n]]++] = n;
  return { start, list };
})() : null;
const bDegree = (n) => BM.incStart[n + 1] - BM.incStart[n];
// The light of the street lamps: a soft round spot, added to the picture after dark (pools on the road, a halo
// at each head). By day the material is not drawn at all.
const bGlowMat = BATAM ? (() => {
  const c = mkCanvas(64);
  const g = c.getContext('2d');
  g.fillStyle = '#000';
  g.fillRect(0, 0, 64, 64);
  const spot = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  spot.addColorStop(0, 'rgba(255,255,255,1)');
  spot.addColorStop(0.3, 'rgba(255,255,255,0.5)');
  spot.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = spot;
  g.fillRect(0, 0, 64, 64);
  return new T.MeshBasicMaterial({ map: new T.CanvasTexture(c), color: '#ffcb85', transparent: true, opacity: 0,
    blending: T.AdditiveBlending, depthWrite: false, side: T.DoubleSide, visible: false });
})() : null;
function bGlowQuad(b, x0, y0, z0, x1, y1, z1, x2, y2, z2, x3, y3, z3) {
  const a = bVert(b, x0, y0, z0, 0, 1, 0, 0, 0, B_UP);
  bVert(b, x1, y1, z1, 0, 1, 0, 1, 0, B_UP);
  bVert(b, x2, y2, z2, 0, 1, 0, 1, 1, B_UP);
  bVert(b, x3, y3, z3, 0, 1, 0, 0, 1, B_UP);
  b.i.push(a, a + 1, a + 2, a, a + 2, a + 3);
}
// one lamp at the kerb of a road: (cx, cz) on the middle line, (nx, nz) towards the side it stands on
function bLamp(b, glow, cx, cz, nx, nz, half, x0, z0) {
  const px = cx + nx * (half + 1.1);
  const pz = cz + nz * (half + 1.1);
  if (bBuildingAt(px, pz) >= 0 || bOnRoad(px, pz, 0.4)) return;
  bView.dress.lamps++;
  const y = bTerrain(px, pz);
  const hx = px - nx * 2.7;
  const hz = pz - nz * 2.7;
  bBeam(b, px - x0, y - 0.3, pz - z0, px - x0, y + 8.2, pz - z0, 0.13, 0.08, B_POST);
  bBeam(b, px - x0, y + 8.2, pz - z0, hx - x0, y + 8.9, hz - z0, 0.07, 0.06, B_POST);
  bBeam(b, hx - x0 + nx * 0.55, y + 8.86, hz - z0 + nz * 0.55, hx - x0 - nx * 0.55, y + 8.86, hz - z0 - nz * 0.55, 0.17, 0.17, B_LAMP_HEAD);
  // the pool on the ground: four pieces, so it lies on a slope too
  const R = 9;
  const pool = glow.count;
  for (let j = 0; j < 3; j++) {
    for (let k = 0; k < 3; k++) {
      const gx = hx + (k - 1) * R;
      const gz = hz + (j - 1) * R;
      bVert(glow, gx - x0, bTerrain(gx, gz) + 0.3, gz - z0, 0, 1, 0, k / 2, j / 2, B_UP);
    }
  }
  for (let j = 0; j < 2; j++) {
    for (let k = 0; k < 2; k++) {
      const a = pool + j * 3 + k;
      glow.i.push(a, a + 1, a + 4, a, a + 4, a + 3);
    }
  }
  const H = 1.1;
  const top = y + 8.8 + H;
  const low = y + 8.8 - H;
  bGlowQuad(glow, hx - H - x0, low, hz - z0, hx + H - x0, low, hz - z0, hx + H - x0, top, hz - z0, hx - H - x0, top, hz - z0);
  bGlowQuad(glow, hx - x0, low, hz - H - z0, hx - x0, low, hz + H - z0, hx - x0, top, hz + H - z0, hx - x0, top, hz - H - z0);
}
const B_UP = [1, 1, 1];
// Each kerb borrows the actual road vertices so it follows the same bends, hills and seams.
// The bright cap and dark riser are batched with the lamp posts, never separate objects.
function bKerbs(extras, road, base, half, x0, z0) {
  const p = road.p;
  for (let side = 0; side < 2; side++) {
    const a = 3 * (base + side);
    const b = a + 6;
    const across = side ? -3 : 3;
    const dx = (p[a] - p[a + across]) / (2 * half);
    const dz = (p[a + 2] - p[a + across + 2]) / (2 * half);
    const mx = x0 + (p[a] + p[b]) / 2 + dx * 0.72;
    const mz = z0 + (p[a + 2] + p[b + 2]) / 2 + dz * 0.72;
    if (bOnRoad(mx, mz, 0.1) || bBuildingAt(mx, mz) >= 0) continue;
    const start = extras.count;
    for (const j of [a, b]) {
      const x = p[j], y = p[j + 1], z = p[j + 2];
      const ux = (x - p[j + across]) / (2 * half);
      const uz = (z - p[j + across + 2]) / (2 * half);
      bVert(extras, x, y - 0.13, z, -dx, 0, -dz, 0.01, 0.01, [0.10, 0.11, 0.14]);
      bVert(extras, x, y + 0.14, z, 0, 1, 0, 0.01, 0.01, [0.65, 0.61, 0.54]);
      bVert(extras, x + ux * 0.23, y + 0.14, z + uz * 0.23, 0, 1, 0, 0.01, 0.01, [0.46, 0.44, 0.40]);
      bVert(extras, x + ux * 1.46, y + 0.09, z + uz * 1.46, 0, 1, 0, 0.01, 0.01, [0.24, 0.25, 0.28]);
      bVert(extras, x + ux * 1.46, y - 0.4, z + uz * 1.46, dx, 0, dz, 0.01, 0.01, [0.12, 0.13, 0.16]);
    }
    for (let k = start; k < start + 4; k++) {
      if (side) extras.i.push(k, k + 1, k + 6, k, k + 6, k + 5);
      else extras.i.push(k, k + 5, k + 6, k, k + 6, k + 1);
    }
  }
}
function bRoadMesh(ci, cj, x0, z0, extras, glow) {
  const m = BM;
  const buf = bBuf();
  const c = cj * m.COLS + ci;
  const inside = (x, z) => x >= x0 && x < x0 + B_CHUNK && z >= z0 && z < z0 + B_CHUNK;
  for (let k = m.chunkStart[c]; k < m.chunkStart[c + 1]; k++) {
    const e = m.chunkList[k];
    const half = m.eHalf[e];
    const flag = m.ef[e];
    const cls = flag & 7;
    const deck = flag & 16 ? bDeckFor(e) : null;
    const lanes = Math.round((half * 2) / 3.4);
    const kind = cls >= 5 ? 0 : flag & 8 ? (lanes >= 3 ? 2 : lanes >= 2 ? 1 : 0) : lanes >= 4 ? 3 : lanes >= 2 ? 1 : 0;
    const first = m.eo[e];
    const last = m.eo[e + 1] - 1;
    const len = m.eLen[e];
    const plainA = bDegree(m.ea[e]) >= 3 ? half + 5 : 0;
    const plainB = bDegree(m.eb[e]) >= 3 ? half + 5 : 0;
    let pnx = 0;
    let pnz = 0;
    for (let i = first; i < last; i++) {
      const ax = m.px[i];
      const az = m.pz[i];
      const dx = m.px[i + 1] - ax;
      const dz = m.pz[i + 1] - az;
      const seg = Math.hypot(dx, dz);
      if (seg < 0.05) continue;
      const nx = dz / seg;          // to the left of the way the edge runs
      const nz = -dx / seg;
      // the corner at each end of the piece is shared with the next piece: lean both to the half-way direction
      let sx = nx;
      let sz = nz;
      if (i > first && (pnx || pnz)) {
        const mx = nx + pnx;
        const mz = nz + pnz;
        const ml = Math.hypot(mx, mz);
        if (ml > 0.3) {
          const scale = 1 / Math.max(0.5, (mx * nx + mz * nz) / ml) / ml;
          sx = mx * scale;
          sz = mz * scale;
        }
      }
      let ex = nx;
      let ez = nz;
      if (i + 1 < last) {
        const qx = m.px[i + 2] - m.px[i + 1];
        const qz = m.pz[i + 2] - m.pz[i + 1];
        const ql = Math.hypot(qx, qz);
        if (ql >= 0.05) {
          const mx = nx + qz / ql;
          const mz = nz - qx / ql;
          const ml = Math.hypot(mx, mz);
          if (ml > 0.3) {
            const scale = 1 / Math.max(0.5, (mx * nx + mz * nz) / ml) / ml;
            ex = mx * scale;
            ez = mz * scale;
          }
        }
      }
      pnx = nx;
      pnz = nz;
      const parts = Math.ceil(seg / 10);
      for (let j = 0; j < parts; j++) {
        const t0 = j / parts;
        const t1 = (j + 1) / parts;
        const tm = (t0 + t1) / 2;
        if (!inside(ax + dx * tm, az + dz * tm)) continue;
        const s0 = m.ps[i] + seg * t0;
        const s1 = m.ps[i] + seg * t1;
        const sm = (s0 + s1) / 2;
        const col = sm < plainA || sm > len - plainB ? 0 : kind;
        const u0 = col * 0.25 + 0.012;
        const u1 = col * 0.25 + 0.238;
        const base = buf.count;
        for (let end = 0; end < 2; end++) {
          const t = end ? t1 : t0;
          const s = end ? s1 : s0;
          const cx = ax + dx * t;
          const cz = az + dz * t;
          const ox = (end ? (j === parts - 1 ? ex : nx) : j === 0 ? sx : nx) * half;
          const oz = (end ? (j === parts - 1 ? ez : nz) : j === 0 ? sz : nz) * half;
          const dy = deck ? bDeckY(e, s) : -1e9;
          bVert(buf, cx + ox - x0, Math.max(dy, bTerrain(cx + ox, cz + oz) + 0.1), cz + oz - z0, 0, 1, 0, u0, s / 8, B_UP);
          bVert(buf, cx - ox - x0, Math.max(dy, bTerrain(cx - ox, cz - oz) + 0.1), cz - oz - z0, 0, 1, 0, u1, s / 8, B_UP);
        }
        buf.i.push(base, base + 1, base + 3, base, base + 3, base + 2);
        if (deck && extras) bDeckSides(extras, e, cx0(ax, dx, t0), cx0(az, dz, t0), cx0(ax, dx, t1), cx0(az, dz, t1), nx, nz, half, s0, s1, x0, z0);
        if (glow && extras && !deck && cls < 5 && kind >= 1) {
          if (s0 >= plainA && s1 <= len - plainB) bKerbs(extras, buf, base, half, x0, z0);
          // a lamp every B_LAMP_GAP metres along the road, clear of its junctions: on the kerb side of a one-way
          // road (the left, where traffic keeps left), on one side and then the other of a two-way road
          const nth = Math.ceil(s0 / B_LAMP_GAP);
          const at = nth * B_LAMP_GAP;
          if (at < s1 && at > plainA + 6 && at < len - plainB - 6) {
            const t = (at - m.ps[i]) / seg;
            const side = flag & 8 || nth & 1 ? 1 : -1;
            bLamp(extras, glow, ax + dx * t, az + dz * t, nx * side, nz * side, half, x0, z0);
          }
        }
      }
    }
  }
  // a patch of plain tarmac over every junction, dead end and sharp bend
  const g = bNodeGrid;
  for (let k = g.start[c]; k < g.start[c + 1]; k++) {
    const n = g.list[k];
    const deg = bDegree(n);
    let r = 0;
    let deckY = -1e9;
    let dirX = 0;
    let dirZ = 0;
    for (let q = m.incStart[n]; q < m.incStart[n + 1]; q++) {
      const e = m.inc[q] >> 1;
      const atB = m.inc[q] & 1;
      r = Math.max(r, m.eHalf[e]);
      if ((m.ef[e] & 16) && bDeckFor(e)) deckY = Math.max(deckY, bDeckY(e, atB ? m.eLen[e] : 0));
      const a = atB ? m.eo[e + 1] - 1 : m.eo[e];
      const b = atB ? a - 1 : a + 1;
      const l = Math.hypot(m.px[b] - m.px[a], m.pz[b] - m.pz[a]) || 1;
      if (q === m.incStart[n]) {
        dirX = (m.px[b] - m.px[a]) / l;
        dirZ = (m.pz[b] - m.pz[a]) / l;
      } else if (deg === 2 && dirX * (m.px[b] - m.px[a]) / l + dirZ * (m.pz[b] - m.pz[a]) / l < -0.97) {
        r = 0;                    // two edges in one straight line: nothing to close
      }
    }
    if (r <= 0) continue;
    const cx = m.nx[n];
    const cz = m.nz[n];
    const centre = bVert(buf, cx - x0, Math.max(deckY, bTerrain(cx, cz) + 0.12), cz - z0, 0, 1, 0, 0.125, 0, B_UP);
    for (let a = 0; a < 8; a++) {
      const vx = cx + Math.cos((a * Math.PI) / 4) * r;
      const vz = cz + Math.sin((a * Math.PI) / 4) * r;
      bVert(buf, vx - x0, Math.max(deckY, bTerrain(vx, vz) + 0.12), vz - z0, 0, 1, 0, 0.125, 0, B_UP);
    }
    for (let a = 0; a < 8; a++) buf.i.push(centre, centre + 1 + ((a + 1) & 7), centre + 1 + a);
  }
  const mesh = bMesh(buf, bRoadMat, false);
  if (mesh) mesh.receiveShadow = true;
  return mesh;
}
const cx0 = (a, d, t) => a + d * t;
// the edge beam and rail of a bridge deck, seen from both sides, and a pier every 36 m where the deck is high
function bDeckSides(b, e, ax, az, bx, bz, nx, nz, half, s0, s1, x0, z0) {
  const ya = bDeckY(e, s0);
  const yb = bDeckY(e, s1);
  for (const side of [1, -1]) {
    const ox = nx * (half + 0.25) * side;
    const oz = nz * (half + 0.25) * side;
    const quad = (p0x, p0z, y0, p1x, p1z, y1) => {
      const ddx = p1x - p0x;
      const ddz = p1z - p0z;
      const l = Math.hypot(ddx, ddz) || 1;
      const a = bVert(b, p0x - x0, y0 - 1.5, p0z - z0, -ddz / l, 0, ddx / l, 0.01, 0.01, B_CONCRETE);
      bVert(b, p1x - x0, y1 - 1.5, p1z - z0, -ddz / l, 0, ddx / l, 0.01, 0.01, B_CONCRETE);
      bVert(b, p1x - x0, y1 + 0.95, p1z - z0, -ddz / l, 0, ddx / l, 0.01, 0.01, B_CONCRETE);
      bVert(b, p0x - x0, y0 + 0.95, p0z - z0, -ddz / l, 0, ddx / l, 0.01, 0.01, B_CONCRETE);
      b.i.push(a, a + 1, a + 2, a, a + 2, a + 3);
    };
    quad(ax + ox, az + oz, ya, bx + ox, bz + oz, yb);
    quad(bx + ox, bz + oz, yb, ax + ox, az + oz, ya);
  }
  const d = bDecks[bDeckOf[e]];
  const u0 = bDeckOff[e] + (bDeckRev[e] ? BM.eLen[e] - s0 : s0);
  const u1 = bDeckOff[e] + (bDeckRev[e] ? BM.eLen[e] - s1 : s1);
  // no piers under the main span of a long cable-stayed bridge (Barelang): its pylons carry it
  const hung = d.L > 500 && Math.abs(u0 / d.L - 0.5) < 0.26;
  if (Math.floor(u0 / 36) !== Math.floor(u1 / 36) && ya > 4 && d.L > 60 && !hung) {
    bBox(b, ax - x0, az - z0, Math.min(1.3, half * 0.4), -3, ya - 1.5, B_CONCRETE);
  }
}

// ---------- buildings and trees ----------
function bRoofFlat(b, i, x0, z0, y, col) {
  const m = BM;
  const a = m.bo[i];
  const n = m.bo[i + 1] - a;
  const base = b.count;
  for (let k = 0; k < n; k++) bVert(b, m.bx[a + k] - x0, y, m.bz[a + k] - z0, 0, 1, 0, 0.01, 0.01, col);
  if (n === 4) {
    b.i.push(base, base + 1, base + 2, base, base + 2, base + 3);
    return;
  }
  const outline = [];
  for (let k = 0; k < n; k++) outline.push(new T.Vector2(m.bx[a + k], m.bz[a + k]));
  for (const f of T.ShapeUtils.triangulateShape(outline, [])) {
    const p = outline[f[0]];
    const q = outline[f[1]];
    const r = outline[f[2]];
    // facing up: the turn from p-q to p-r, seen in x and z
    if ((q.y - p.y) * (r.x - p.x) - (q.x - p.x) * (r.y - p.y) > 0) b.i.push(base + f[0], base + f[1], base + f[2]);
    else b.i.push(base + f[0], base + f[2], base + f[1]);
  }
}
function bRoofGable(b, i, x0, z0, y, rise, col, wallCol) {
  const m = BM;
  const a = m.bo[i];
  const p = [];
  for (let k = 0; k < 4; k++) p.push([m.bx[a + k] - x0, m.bz[a + k] - z0]);
  const l01 = Math.hypot(p[1][0] - p[0][0], p[1][1] - p[0][1]);
  const l12 = Math.hypot(p[2][0] - p[1][0], p[2][1] - p[1][1]);
  if (l12 > l01) p.push(p.shift());           // the ridge runs along the longer side
  const h = y + Math.min(rise, Math.min(l01, l12) * 0.3);
  const ma = [(p[3][0] + p[0][0]) / 2, (p[3][1] + p[0][1]) / 2];
  const mb = [(p[1][0] + p[2][0]) / 2, (p[1][1] + p[2][1]) / 2];
  bTri(b, p[0][0], y, p[0][1], p[1][0], y, p[1][1], mb[0], h, mb[1], col);
  bTri(b, p[0][0], y, p[0][1], mb[0], h, mb[1], ma[0], h, ma[1], col);
  bTri(b, p[2][0], y, p[2][1], p[3][0], y, p[3][1], ma[0], h, ma[1], col);
  bTri(b, p[2][0], y, p[2][1], ma[0], h, ma[1], mb[0], h, mb[1], col);
  bTri(b, p[1][0], y, p[1][1], p[2][0], y, p[2][1], mb[0], h, mb[1], wallCol);
  bTri(b, p[3][0], y, p[3][1], p[0][0], y, p[0][1], ma[0], h, ma[1], wallCol);
}
function bDome(b, cx, y, cz, r, col) {
  const seg = 8;
  const rings = 3;
  const base = b.count;
  for (let j = 0; j <= rings; j++) {
    const lat = (j / rings) * (Math.PI / 2);
    for (let i = 0; i < seg; i++) {
      const lon = (i / seg) * Math.PI * 2;
      const nx = Math.cos(lat) * Math.cos(lon);
      const nz = Math.cos(lat) * Math.sin(lon);
      bVert(b, cx + nx * r, y + Math.sin(lat) * r * 1.1, cz + nz * r, nx, Math.sin(lat), nz, 0.01, 0.01, col);
    }
  }
  for (let j = 0; j < rings; j++) {
    for (let i = 0; i < seg; i++) {
      const a = base + j * seg + i;
      const c = base + j * seg + ((i + 1) % seg);
      b.i.push(a, a + seg, c, c, a + seg, c + seg);
    }
  }
}
function bTree(b, x, y, z, r, h, col) {
  const base = b.count;
  const sides = 5;
  const turn = x * 0.7 + z;
  bVert(b, x, y + h, z, 0, 1, 0, 0.01, 0.01, col);
  bVert(b, x, y + 0.4, z, 0, -1, 0, 0.01, 0.01, [col[0] * 0.55, col[1] * 0.55, col[2] * 0.55]);
  for (let k = 0; k < sides; k++) {
    const a = turn + (k / sides) * Math.PI * 2;
    bVert(b, x + Math.cos(a) * r, y + h * 0.38, z + Math.sin(a) * r, Math.cos(a) * 0.9, 0.45, Math.sin(a) * 0.9, 0.01, 0.01, [col[0] * 0.8, col[1] * 0.8, col[2] * 0.8]);
  }
  for (let k = 0; k < sides; k++) {
    const p = base + 2 + k;
    const q = base + 2 + ((k + 1) % sides);
    b.i.push(base, q, p, base + 1, p, q);
  }
}
// With the look on: a round crown (rings of five or six corners, each a little in or out) on a trunk. In thick
// forest the trunk is left out, nobody sees it under the canopy.
function bTreeRound(b, x, y, z, r, h, col, open) {
  const sides = open ? 6 : 5;
  const rings = open ? [[0.42, 0.74], [0.62, 1], [0.83, 0.66]] : [[0.4, 0.88], [0.74, 0.74]];
  const foot = open ? 0.3 : 0.12;
  if (open) bBeam(b, x, y, z, x, y + h * 0.46, z, clamp(h * 0.035, 0.12, 0.4), clamp(h * 0.025, 0.09, 0.3), B_TRUNK);
  const base = b.count;
  const turn = x * 0.7 + z;
  const shade = (f) => [col[0] * f, col[1] * f, col[2] * f];
  bVert(b, x, y + h, z, 0, 1, 0, 0.01, 0.01, shade(1.12));
  bVert(b, x, y + h * foot, z, 0, -1, 0, 0.01, 0.01, shade(0.5));
  rings.forEach(([up, wide], j) => {
    for (let k = 0; k < sides; k++) {
      const a = turn + ((k + j * 0.5) / sides) * Math.PI * 2;
      const wobble = Math.sin(x * 12.9898 + z * 78.233 + k * 37.7 + j * 11.3) * 43758.5453;
      const out = r * wide * (0.84 + 0.32 * (wobble - Math.floor(wobble)));
      const ny = (up - 0.58) * 1.7;
      const nl = Math.hypot(1, ny);
      bVert(b, x + Math.cos(a) * out, y + h * up, z + Math.sin(a) * out, Math.cos(a) / nl, ny / nl, Math.sin(a) / nl, 0.01, 0.01, shade(0.58 + 0.56 * up));
    }
  });
  const last = base + 2 + (rings.length - 1) * sides;
  for (let k = 0; k < sides; k++) {
    const n = (k + 1) % sides;
    b.i.push(base, last + n, last + k, base + 1, base + 2 + k, base + 2 + n);
    for (let j = 0; j + 1 < rings.length; j++) {
      const low = base + 2 + j * sides;
      const up = low + sides;
      b.i.push(up + k, low + n, low + k, up + k, up + n, low + n);
    }
  }
}
// A coconut palm: a thin trunk with a lean and a bend in it, eight fronds that rise and then hang.
function bPalm(b, x, y, z, h, col) {
  const lean = x * 1.3 + z * 0.7;
  const tx = x + Math.cos(lean) * h * 0.14;
  const tz = z + Math.sin(lean) * h * 0.14;
  const mx = x + Math.cos(lean) * h * 0.04;
  const mz = z + Math.sin(lean) * h * 0.04;
  bBeam(b, x, y, z, mx, y + h * 0.5, mz, 0.24, 0.17, B_PALM_TRUNK);
  bBeam(b, mx, y + h * 0.5, mz, tx, y + h, tz, 0.17, 0.13, B_PALM_TRUNK);
  const top = y + h;
  const dark = [col[0] * 0.62, col[1] * 0.62, col[2] * 0.62];
  const light = [col[0] * 1.08, col[1] * 1.08, col[2] * 1.08];
  for (let k = 0; k < 8; k++) {
    const a = lean + (k / 8) * Math.PI * 2;
    const reach = 2.7 + (k % 3) * 0.45;
    const dx = Math.cos(a);
    const dz = Math.sin(a);
    const lift = k % 2 ? 0.75 : 0.35;
    const base = bVert(b, tx, top, tz, 0, 1, 0, 0.01, 0.01, dark);
    bVert(b, tx + dx * reach * 0.5 - dz * 0.55, top + lift, tz + dz * reach * 0.5 + dx * 0.55, 0, 1, 0, 0.01, 0.01, col);
    bVert(b, tx + dx * reach * 0.5 + dz * 0.55, top + lift, tz + dz * reach * 0.5 - dx * 0.55, 0, 1, 0, 0.01, 0.01, col);
    bVert(b, tx + dx * reach, top + lift - reach * 0.42, tz + dz * reach, dx * 0.5, 0.86, dz * 0.5, 0.01, 0.01, light);
    b.i.push(base, base + 1, base + 2, base, base + 2, base + 1, base + 1, base + 3, base + 2, base + 1, base + 2, base + 3);
  }
}
// Cantilever over the shop windows. Use the existing sign strip for the lit fascia.
function bCanopy(walls, shops, ax, az, bx, bz, len, y, u, tint) {
  const ox = (az - bz) * 1.05 / len;
  const oz = (bx - ax) * 1.05 / len;
  const x = ax + ox, z = az + oz, x1 = bx + ox, z1 = bz + oz;
  const top = y - 0.08, low = y - 0.89;
  const shade = [0.08, 0.10, 0.14];
  bTri(walls, ax, y, az, x, top, z, x1, top, z1, tint);
  bTri(walls, ax, y, az, x1, top, z1, bx, y, bz, tint);
  bTri(walls, ax, low, az, x1, low, z1, x, low, z, shade);
  bTri(walls, ax, low, az, bx, low, bz, x1, low, z1, shade);
  bWall(walls, ax, az, x, z, low, top, 0.01, 0.01, 0.01, 0.01, tint);
  bWall(walls, x1, z1, bx, bz, low, top, 0.01, 0.01, 0.01, 0.01, tint);
  bWall(shops, x, z, x1, z1, low, top, u, u + Math.max(1, Math.round(len / 8)) / 4, 0.795, 0.965, B_UP);
}
function bBuildingMeshes(ci, cj, x0, z0) {
  const m = BM;
  const walls = bBuf();
  const shops = bBuf();
  const c = cj * m.COLS + ci;
  for (let k = m.bChunkStart[c]; k < m.bChunkStart[c + 1]; k++) {
    const i = m.bChunkList[k];
    if (bSkipBuilding.has(i)) continue;
    bSetBack(i);
    const kind = m.bKind[i];
    const floors = m.bFloors[i];
    const a = m.bo[i];
    const n = m.bo[i + 1] - a;
    const hash = bHash(i);
    let g0 = 1e9;
    let g1 = -1e9;
    for (let q = a; q < a + n; q++) {
      const y = bTerrain(m.bx[q], m.bz[q]);
      g0 = Math.min(g0, y);
      g1 = Math.max(g1, y);
    }
    const height = bBuildingHeight(i);
    const top = g1 + height;
    const palette = B_WALLS[kind];
    const col = palette[hash % palette.length];
    const windows = kind !== 2 && kind !== 5 && kind !== 7;
    const shopFront = (kind === 1 || kind === 3 || kind === 4) && height > SHOP_H + 1.5;
    const wallBase = kind === 7 ? top - 0.6 : g0 - 0.6;
    for (let q = 0; q < n; q++) {
      const ax = m.bx[a + q] - x0;
      const az = m.bz[a + q] - z0;
      const bx = m.bx[a + (q + 1) % n] - x0;
      const bz = m.bz[a + (q + 1) % n] - z0;
      const len = Math.hypot(bx - ax, bz - az);
      if (len < 0.2) continue;
      if (!windows) {
        bWall(walls, ax, az, bx, bz, wallBase, top, 0.01, 0.01, 0.01, 0.01, col);
        continue;
      }
      const bays = Math.max(1, Math.round(len / 3.5));
      const u0 = ((hash + q * 3) % 8) / 8;
      const v0 = ((hash >>> 5) % 8) / 8;
      if (shopFront && len >= 4) {
        const s0 = ((hash + q) % 4) / 4;
        if (LOOK.on) bCanopy(walls, shops, ax, az, bx, bz, len, g1 + SHOP_H, s0, col);
        bWall(shops, ax, az, bx, bz, wallBase, g1 + SHOP_H, s0, s0 + len / 32, 0, LOOK.on ? 0.785 : 1, B_UP);
        bWall(walls, ax, az, bx, bz, g1 + SHOP_H, top, u0, u0 + bays / 8, v0, v0 + Math.max(1, floors - 1) / 8, col);
      } else {
        bWall(walls, ax, az, bx, bz, wallBase, top, u0, u0 + bays / 8, v0, v0 + floors / 8, col);
      }
    }
    if (n === 4 && (kind === 0 || kind === 2 || kind === 6)) {
      const roofs = kind === 2 ? B_ROOF_SHED : B_ROOF_HOUSE;
      bRoofGable(walls, i, x0, z0, top, kind === 2 ? 2.4 : 3, roofs[(hash >>> 8) % roofs.length], col);
    } else {
      const roofs = kind === 0 || kind === 6 ? B_ROOF_HOUSE : kind === 2 ? B_ROOF_SHED : B_ROOF_FLAT;
      bRoofFlat(walls, i, x0, z0, top, roofs[(hash >>> 8) % roofs.length]);
    }
    const cx = (m.bBox[i * 4] + m.bBox[i * 4 + 2]) / 2 - x0;
    const cz = (m.bBox[i * 4 + 1] + m.bBox[i * 4 + 3]) / 2 - z0;
    const span = Math.min(m.bBox[i * 4 + 2] - m.bBox[i * 4], m.bBox[i * 4 + 3] - m.bBox[i * 4 + 1]);
    if (kind === 5) {
      const dome = B_DOME[(hash >>> 11) % B_DOME.length];
      bDome(walls, cx, top, cz, clamp(span * 0.28, 1.6, 9), dome);
      if (span > 9) {
        const tx = m.bx[a] - x0 + (cx - (m.bx[a] - x0)) * 0.12;
        const tz = m.bz[a] - z0 + (cz - (m.bz[a] - z0)) * 0.12;
        bBox(walls, tx, tz, 0.9, g0, top + 9, col);
        bDome(walls, tx, top + 9, tz, 1.1, dome);
      }
    }
    if (kind === 7 && n <= 6) {
      for (let q = 0; q < n; q++) {
        const px = m.bx[a + q] - x0;
        const pz = m.bz[a + q] - z0;
        bBox(walls, px + (cx - px) * 0.12, pz + (cz - pz) * 0.12, 0.18, g0 - 0.5, top - 0.5, col);
      }
    }
  }
  // trees: one try per 12.8 m square, kept by how green the land-use map says the spot is
  const d = bChunkData(ci, cj);
  const rnd = seeded(bHash(c) % 100000);
  for (let tj = 0; tj < 20; tj++) {
    for (let ti = 0; ti < 20; ti++) {
      const lx = (ti + 0.15 + rnd() * 0.7) * 12.8;
      const lz = (tj + 0.15 + rnd() * 0.7) * 12.8;
      const chance = rnd();
      const size = rnd();
      const p = (8 + Math.floor(lz / 4)) * B_MASK + 8 + Math.floor(lx / 4);
      if (d.mask[p] !== 1) continue;
      const green = d.veg[p];
      if (chance > (green > 200 ? 0.95 : green > 100 ? 0.3 : green > 40 ? 0.1 : 0)) continue;
      const x = x0 + lx;
      const z = z0 + lz;
      if (bOnRoad(x, z, 3) || bBuildingAt(x, z) >= 0 || bIsBare(x, z)) continue;
      const tall = green > 200 ? 8 + size * 8 : 5 + size * 5;
      const wide = tall * (0.34 + rnd() * 0.12);
      const pick = rnd();
      const leaf = B_TREE[Math.floor(pick * B_TREE.length)];
      const ground = bTerrain(x, z) - 0.3;
      // with the look on trees have a shape; in town and by the road one in three is a coconut palm
      if (!LOOK.on) {
        bTree(walls, lx, ground, lz, wide, tall, leaf);
      } else if (green <= 200 && bHash(c * 400 + tj * 20 + ti) % 3 === 0) {
        bPalm(walls, lx, ground, lz, tall + 2, B_PALM[Math.floor(pick * B_PALM.length)]);
        bView.dress.palms++;
      } else {
        bTreeRound(walls, lx, ground, lz, wide * 1.12, tall, leaf, green <= 200);
        bView.dress.crowns++;
      }
    }
  }
  return [bMesh(walls, buildingMat, true), bMesh(shops, shopMat, true)];
}

// ---------- loading and unloading squares ----------
const bReady = BATAM ? (() => {
  const data = new Uint8Array(BM.COLS * BM.ROWS * 4);
  const tex = new T.DataTexture(data, BM.COLS, BM.ROWS, T.RGBAFormat);
  tex.magFilter = tex.minFilter = T.NearestFilter;
  tex.needsUpdate = true;
  return { data, tex };
})() : null;
function bMarkReady(ci, cj, on) {
  bReady.data[(cj * BM.COLS + ci) * 4] = on ? 255 : 0;
  bReady.tex.needsUpdate = true;
}
function bBuildPhase(ci, cj) {
  const m = BM;
  const key = bKey(ci, cj);
  const x0 = m.X0 + ci * B_CHUNK;
  const z0 = m.Z0 + cj * B_CHUNK;
  let chunk = bChunks.get(key);
  if (!chunk) {
    chunk = { ci, cj, phase: 0, group: new T.Group(), tex: null, mat: null };
    chunk.group.position.set(x0, 0, z0);
    bChunks.set(key, chunk);
    bWorld.add(chunk.group);
  }
  const add = (mesh, shadow) => {
    if (!mesh) return;
    mesh.castShadow = !!shadow;
    if (shadow) mesh.receiveShadow = true;
    chunk.group.add(mesh);
  };
  if (chunk.phase === 0) {
    const extras = bBuf();
    const glow = LOOK.on ? bBuf() : null;         // street lamps come with the look (not on a phone)
    add(bGroundMesh(ci, cj, x0, z0, chunk));
    add(bRoadMesh(ci, cj, x0, z0, extras, glow));
    add(bMesh(extras, buildingMat, true), true);
    if (glow) add(bMesh(glow, bGlowMat, false));
    bMarkReady(ci, cj, true);
  } else {
    const [walls, shops] = bBuildingMeshes(ci, cj, x0, z0);
    add(walls, true);
    add(shops);
  }
  chunk.phase++;
  bView.built++;
}
function bDrop(chunk) {
  bWorld.remove(chunk.group);
  for (const mesh of chunk.group.children) mesh.geometry.dispose();
  if (chunk.tex) chunk.tex.dispose();
  if (chunk.mat) chunk.mat.dispose();
  bMarkReady(chunk.ci, chunk.cj, false);
  bChunks.delete(bKey(chunk.ci, chunk.cj));
}
// One step of loading around (x, z): at most one half-square is built. True while there is more to do.
function bStream(x, z) {
  const m = BM;
  // The street lamps come on as the sun goes down in Batam and go off as it comes up. Until run 27 they followed
  // the city's glow, which begins at four in the afternoon: at five, the busiest hour of the day's table, every
  // lamp laid its pool of light on a sunlit road, a tenth as strong as at night, which nobody sees and a phone
  // pays for (one more see-through layer over the road). One degree north of the equator the sun rises between
  // 05:45 and 06:16 and sets between 17:50 and 18:21 all year (worked out from the sun's position for 1.08 N,
  // 104.03 E, UTC+7; not read from a table of Batam's lamps, whose switching times are not published).
  const lamps = 1 - (smooth(5.6, 6.4, tod) - smooth(17.6, 18.4, tod));
  bGlowMat.opacity = lamps * 0.5;
  bGlowMat.visible = lamps > 0.04;
  bView.glow = bGlowMat.visible ? bGlowMat.opacity : 0;
  if (bView.noMesh) return false;
  const ci = Math.floor((x - m.X0) / B_CHUNK);
  const cj = Math.floor((z - m.Z0) / B_CHUNK);
  const R = bView.radius;
  for (const chunk of bChunks.values()) {
    if (Math.max(Math.abs(chunk.ci - ci), Math.abs(chunk.cj - cj)) > R + 1) bDrop(chunk);
  }
  let best = null;
  let bestScore = 1e9;
  for (let dj = -R; dj <= R; dj++) {
    for (let di = -R; di <= R; di++) {
      const i = ci + di;
      const j = cj + dj;
      if (i < 0 || j < 0 || i >= m.COLS || j >= m.ROWS) continue;
      const chunk = bChunks.get(bKey(i, j));
      const phase = chunk ? chunk.phase : 0;
      if (phase >= 2) continue;
      const score = di * di + dj * dj + (phase ? 6 : 0);
      if (score < bestScore) {
        bestScore = score;
        best = [i, j];
      }
    }
  }
  if (!best) return false;
  bBuildPhase(best[0], best[1]);
  return true;
}
function bSettle(x, z) {
  let guard = 400;
  while (bStream(x, z) && guard-- > 0);
}

// ---------- the far land: one picture of the island on a coarse sheet ----------
const bFar = { canvas: null, scale: 1, tiles: [], tex: null };
function bFarPaint(c, scale) {
  const m = BM;
  const W = m.X1 - m.X0;
  const D = m.Z1 - m.Z0;
  const g = c.getContext('2d');
  g.globalCompositeOperation = 'source-over';
  g.setTransform(scale, 0, 0, scale, -m.X0 * scale, -m.Z0 * scale);
  g.fillStyle = B_BASE;
  g.fillRect(m.X0, m.Z0, W, D);
  if (bAerial.on) bAerialDraw(g, m.X0, m.Z0, W, D);
  for (const s of m.land) {
    if (s.code === 14) continue;
    if (bAerial.on) g.globalAlpha = B_LAND_OVER[s.code] || 0.2;
    g.fillStyle = B_LAND_COLOR[s.code] || B_BASE;
    g.fill(bShapePath(s));
  }
  g.globalAlpha = 1;
  g.fillStyle = bAerial.on ? 'rgba(226,220,205,0.3)' : 'rgba(226,220,205,0.85)';
  for (let i = 0; i < m.nb; i++) {
    g.fillRect(m.bBox[i * 4], m.bBox[i * 4 + 1], Math.max(10, m.bBox[i * 4 + 2] - m.bBox[i * 4]), Math.max(10, m.bBox[i * 4 + 3] - m.bBox[i * 4 + 1]));
  }
  g.lineCap = 'round';
  g.lineJoin = 'round';
  for (let pass = 0; pass < 2; pass++) {
    g.strokeStyle = pass ? '#5a5c62' : '#77797d';
    g.beginPath();
    for (let e = 0; e < m.ne; e++) {
      const cls = m.ef[e] & 7;
      if (pass ? cls > 2 : cls < 3 || cls > 4) continue;
      g.moveTo(m.px[m.eo[e]], m.pz[m.eo[e]]);
      for (let i = m.eo[e] + 1; i < m.eo[e + 1]; i++) g.lineTo(m.px[i], m.pz[i]);
    }
    g.lineWidth = Math.max(pass ? 22 : 12, (pass ? 1.5 : 0.9) / scale);
    g.stroke();
  }
  g.globalCompositeOperation = 'destination-in';
  g.fillStyle = '#fff';
  g.fill(bLandPath(), 'evenodd');
  g.globalCompositeOperation = 'source-over';
  g.fillStyle = B_LAND_COLOR[14];
  for (const s of m.land) {
    if (s.code === 14) g.fill(bShapePath(s));
  }
}
function bFarBuild() {
  const m = BM;
  const W = m.X1 - m.X0;
  const D = m.Z1 - m.Z0;
  // the bigger build has a picture worth the dots: 10 m of it to 8 m of sheet on a desk, 16 m on a phone
  const size = bAerial.info ? (touch.on ? 2048 : 4096) : (touch.on ? 1024 : 2048);
  const scale = size / W;
  const c = mkCanvas(size, Math.round(D * scale));
  bFarPaint(c, scale);
  bFar.canvas = c;
  bFar.scale = scale;

  const tex = new T.CanvasTexture(c);
  bFar.tex = tex;
  tex.flipY = false;
  tex.anisotropy = 4;
  const material = bCutout(new T.MeshLambertMaterial({ map: tex }), (shader) => {
    // nothing of the sheet is drawn where a loaded square has its own ground
    shader.uniforms.bReadyMap = { value: bReady.tex };
    shader.uniforms.bSpan = { value: new T.Vector4(m.X0, m.Z0, m.COLS * B_CHUNK, m.ROWS * B_CHUNK) };
    shader.vertexShader = shader.vertexShader.replace('#include <common>', '#include <common>\nvarying vec2 bAt;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\n  bAt = position.xz;');
    shader.fragmentShader = shader.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec2 bAt;\nuniform sampler2D bReadyMap;\nuniform vec4 bSpan;')
      .replace('#include <map_fragment>', '#include <map_fragment>\n  if (texture2D(bReadyMap, (bAt - bSpan.xy) / bSpan.zw).r > 0.5) discard;');
  });
  const step = touch.on ? 240 : 120;
  const nx = Math.ceil(W / step);
  const nz = Math.ceil(D / step);
  const TILES = 6;
  for (let tj = 0; tj < TILES; tj++) {
    for (let ti = 0; ti < TILES; ti++) {
      const i0 = Math.floor((ti * nx) / TILES);
      const i1 = Math.floor(((ti + 1) * nx) / TILES);
      const j0 = Math.floor((tj * nz) / TILES);
      const j1 = Math.floor(((tj + 1) * nz) / TILES);
      const cols = i1 - i0 + 1;
      const rows = j1 - j0 + 1;
      const pos = new Float32Array(cols * rows * 3);
      const nor = new Float32Array(cols * rows * 3);
      const uv = new Float32Array(cols * rows * 2);
      const idx = new Uint32Array((cols - 1) * (rows - 1) * 6);
      let any = false;
      for (let j = 0; j < rows; j++) {
        for (let i = 0; i < cols; i++) {
          const k = j * cols + i;
          const x = Math.min(m.X1, m.X0 + (i0 + i) * step);
          const z = Math.min(m.Z1, m.Z0 + (j0 + j) * step);
          const h = bHeight(x, z);
          if (h > 0) any = true;
          pos[k * 3] = x;
          pos[k * 3 + 1] = Math.max(h, 1) - 0.4;
          pos[k * 3 + 2] = z;
          const gx = (bHeight(x - 60, z) - bHeight(x + 60, z)) / 120;
          const gz = (bHeight(x, z - 60) - bHeight(x, z + 60)) / 120;
          const len = Math.hypot(gx, 1, gz);
          nor[k * 3] = gx / len;
          nor[k * 3 + 1] = 1 / len;
          nor[k * 3 + 2] = gz / len;
          uv[k * 2] = (x - m.X0) / W;
          uv[k * 2 + 1] = (z - m.Z0) / D;
        }
      }
      if (!any) continue;
      let at = 0;
      for (let j = 0; j < rows - 1; j++) {
        for (let i = 0; i < cols - 1; i++) {
          const k = j * cols + i;
          idx.set([k, k + cols, k + cols + 1, k, k + cols + 1, k + 1], at);
          at += 6;
        }
      }
      const geo = new T.BufferGeometry();
      geo.setAttribute('position', new T.BufferAttribute(pos, 3));
      geo.setAttribute('normal', new T.BufferAttribute(nor, 3));
      geo.setAttribute('uv', new T.BufferAttribute(uv, 2));
      geo.setIndex(new T.BufferAttribute(idx, 1));
      const mesh = new T.Mesh(geo, material);
      bFar.tiles.push(mesh);
      bWorld.add(mesh);
    }
  }
}
const bSea = BATAM ? new T.Mesh(new T.PlaneGeometry(9000, 9000), waterMat) : null;

// ---------- taking the city out, putting the island in ----------
function bStrip() {
  const keep = new Set([hemi, sun, sun.target, headlight, headlight.target, sky, sunDisc, stars, moon, clouds, player.mesh, particles, routeMesh, ...tracers]);
  for (const o of scene.children.slice()) {
    if (!keep.has(o)) scene.remove(o);
  }
  for (const row of blocks) {
    for (const block of row) {
      if (!block) continue;
      block.boxes.length = 0;
      block.circles.length = 0;
    }
  }
  props.length = 0;
  propGrid.clear();
  ramps.length = 0;
  lamps.length = 0;
  markers.length = 0;
  kerbTaken.clear();
}
function bSetRange() {
  bView.radius = touch.on || save.quality === 0 ? 2 : 3;
  scene.fog.near = 150;
  scene.fog.far = (bView.radius + 0.5) * B_CHUNK * 1.6;
}

// ---------- walls, water and the edge of the map ----------
const bBoxHit = { h: 0 };
let bGroundY = 0;                   // height of the ground under the player: the world hangs this much lower
let bWaterWall = () => true;         // part 3h: not for a car somebody drives
function bPushOut(x, z, r, out) {
  const m = BM;
  out.x = x;
  out.z = z;
  out.hit = false;
  const c0 = clamp(Math.floor((x - r - m.X0) / B_CELL), 0, m.GW - 1);
  const c1 = clamp(Math.floor((x + r - m.X0) / B_CELL), 0, m.GW - 1);
  const r0 = clamp(Math.floor((z - r - m.Z0) / B_CELL), 0, m.GH - 1);
  const r1 = clamp(Math.floor((z + r - m.Z0) / B_CELL), 0, m.GH - 1);
  for (let row = r0; row <= r1; row++) {
    for (let col = c0; col <= c1; col++) {
      const c = row * m.GW + col;
      for (let k = m.bCellStart[c]; k < m.bCellStart[c + 1]; k++) {
        const i = m.bCellList[k];
        if (m.bKind[i] === 7) continue;
        if (out.x + r < m.bBox[i * 4] || out.x - r > m.bBox[i * 4 + 2] || out.z + r < m.bBox[i * 4 + 1] || out.z - r > m.bBox[i * 4 + 3]) continue;
        bSetBack(i);
        // nearest point of the outline, and whether the centre is inside it
        let inside = false;
        let best = 1e18;
        let qx = 0;
        let qz = 0;
        for (let a = m.bo[i], b = m.bo[i + 1] - 1; a < m.bo[i + 1]; b = a++) {
          const ax = m.bx[a];
          const az = m.bz[a];
          const dx = m.bx[b] - ax;
          const dz = m.bz[b] - az;
          if ((az > out.z) !== (m.bz[b] > out.z) && out.x < (dx * (out.z - az)) / dz + ax) inside = !inside;
          const len2 = dx * dx + dz * dz;
          const t = len2 > 0 ? clamp(((out.x - ax) * dx + (out.z - az) * dz) / len2, 0, 1) : 0;
          const px = ax + dx * t;
          const pz = az + dz * t;
          const d2 = (out.x - px) * (out.x - px) + (out.z - pz) * (out.z - pz);
          if (d2 < best) {
            best = d2;
            qx = px;
            qz = pz;
          }
        }
        if (!inside && best >= r * r) continue;
        const d = Math.sqrt(best) || 1e-4;
        let nx = (out.x - qx) / d;
        let nz = (out.z - qz) / d;
        let pen = r - d;
        if (inside) {
          nx = -nx;
          nz = -nz;
          pen = r + d;
        }
        out.x += nx * pen;
        out.z += nz * pen;
        out.hit = true;
        out.nx = nx;
        out.nz = nz;
      }
    }
  }
  for (const s of bSolids) {
    const dx = out.x - s.x;
    const dz = out.z - s.z;
    const rr = r + s.r;
    const d2 = dx * dx + dz * dz;
    if (d2 >= rr * rr || d2 < 1e-9) continue;
    const d = Math.sqrt(d2);
    out.x += (dx / d) * (rr - d);
    out.z += (dz / d) * (rr - d);
    out.hit = true;
    out.nx = dx / d;
    out.nz = dz / d;
  }
  // the water is a wall: back towards the nearest land or road
  if (bWaterWall() && bMaskAt(out.x, out.z) !== 1 && !bOnRoad(out.x, out.z, 2.5)) {
    let found = false;
    for (let reach = 3; reach <= 24 && !found; reach += reach < 9 ? 3 : 7.5) {
      for (let a = 0; a < 16 && !found; a++) {
        const dx = Math.cos((a * Math.PI) / 8);
        const dz = Math.sin((a * Math.PI) / 8);
        const tx = out.x + dx * reach;
        const tz = out.z + dz * reach;
        if (bMaskAt(tx, tz) !== 1 && !bOnRoad(tx, tz, 1.5)) continue;
        out.x += dx * Math.min(reach, 1.3);
        out.z += dz * Math.min(reach, 1.3);
        out.hit = true;
        out.nx = dx;
        out.nz = dz;
        found = true;
      }
    }
  }
  const ex = clamp(out.x, m.X0 + 30, m.X1 - 30);
  const ez = clamp(out.z, m.Z0 + 30, m.Z1 - 30);
  if (ex !== out.x || ez !== out.z) {
    out.hit = true;
    out.nx = Math.sign(ex - out.x);
    out.nz = Math.sign(ez - out.z);
    out.x = ex;
    out.z = ez;
  }
}
function bInsideBox(x, z) {
  const i = bBuildingAt(x, z);
  if (i < 0) return null;
  bBoxHit.h = bBuildingHeight(i) + bTerrain(x, z) - bGroundY;
  return bBoxHit;
}

if (BATAM) {
  bStrip();
  waterMat.fragmentShader = waterMat.fragmentShader.replace('smoothstep(140.0, 1150.0, far)', 'smoothstep(150.0, 1400.0, far)');
  bSea.rotation.x = -Math.PI / 2;
  bSea.frustumCulled = false;
  bWorld.add(bSea);
  scene.add(bWorld);
  pushOut = bPushOut;
  insideBox = bInsideBox;
  zoneName = function (x, z) {
    return bDistrictAt(x, z) || (bMaskAt(x, z) ? 'Batam' : 'At sea');
  };
}
