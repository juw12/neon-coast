// =====================================================================
// NEON COAST - part 3e: Batam, the world. Only runs when the page is opened with #batam.
// The city of part 1 is taken out of the scene and the island is drawn from the map block instead, in
// squares of 256 m around the player: ground and roads first, then buildings and trees. Far land is one
// coarse sheet with a picture of the whole island on it. Everything Batam draws hangs under `bWorld`, which
// is lowered by the height of the ground under the player, so the rest of the game keeps its flat y = 0.
// =====================================================================
const bWorld = new T.Group();
const bView = { radius: 3, noMesh: false, built: 0 };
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
  ['#efe8d6', '#f2efe6', '#e6dcc0', '#d9e4ea', '#f0e2a8', '#e4d2c0'],              // ruko (shophouse)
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
function bWall(b, x0, z0, x1, z1, y0, y1, u0, u1, v0, v1, col, low) {
  const dx = x1 - x0;
  const dz = z1 - z0;
  const len = Math.hypot(dx, dz) || 1;
  const nx = -dz / len;
  const nz = dx / len;
  const a = bVert(b, x0, y0, z0, nx, 0, nz, u0, v0, low || col);     // low: the colour at the foot, where less of the sky reaches
  bVert(b, x1, y0, z1, nx, 0, nz, u1, v0, low || col);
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
      // a chunk is 256 m and its picture runs 0 to 1: 64 repeats are 4 m, 8 repeats are 32 m, 2 repeats are 128 m
      after += '\n  diffuseColor.rgb *= (0.84 + 0.32 * texture2D(lookGrain, vUv * 64.0).r) * (0.88 + 0.24 * texture2D(lookGrain, vUv * 8.0).g)'
        + ' * (0.89 + 0.22 * texture2D(lookGrain, vUv * 2.0 + vec2(0.37, 0.61)).g);';
    }
    shader.fragmentShader = shader.fragmentShader.replace('#include <map_fragment>', after);
  };
  material.customProgramCacheKey = () => (extra ? 'batam-far' : grain ? 'batam-ground-grain3' : 'batam-ground');
  return material;
}
function bGroundTexture(ci, cj, x0, z0) {
  const m = BM;
  const g = bPaintCtx;
  // with the look on the ground is painted at two dots to the metre: the edge of a road is half as soft
  const S = LOOK.on ? 2 : 1;
  const size = B_CHUNK * S;
  if (g.canvas.width !== size) g.canvas.width = g.canvas.height = size;
  LOOK.groundDots = S;
  g.setTransform(1, 0, 0, 1, 0, 0);
  g.globalCompositeOperation = 'source-over';
  g.fillStyle = B_BASE;
  g.fillRect(0, 0, size, size);
  g.setTransform(S, 0, 0, S, -x0 * S, -z0 * S);
  const shapes = bShapesIn(x0, z0, x0 + B_CHUNK, z0 + B_CHUNK);
  for (const s of shapes) {
    if (s.code === 14) continue;
    g.fillStyle = B_LAND_COLOR[s.code] || B_BASE;
    g.fill(bShapePath(s));
  }
  g.setTransform(1, 0, 0, 1, 0, 0);
  g.globalCompositeOperation = 'multiply';
  g.drawImage(bNoise, 0, 0, size, size);
  g.setTransform(S, 0, 0, S, -x0 * S, -z0 * S);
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
  // colour, how much wider than the road, only on streets with a verge; with the look on a pale kerb stone
  // 0.6 m wide lies between the tarmac and the verge
  const strokes = LOOK.on
    ? [['#a39e90', 3.4, true], ['#d9d6cb', 1.6, true], ['#45474c', 0.4, false]]
    : [['#aba699', 3.4, true], ['#45474c', 0.4, false]];
  for (const [color, wider, vergeOnly] of strokes) {
    g.strokeStyle = color;
    for (let k = m.chunkStart[c]; k < m.chunkStart[c + 1]; k++) {
      const e = m.chunkList[k];
      if ((m.ef[e] & 16) && bDeckFor(e)) continue;
      if (vergeOnly && (m.ef[e] & 7) > 5) continue;
      g.lineWidth = m.eHalf[e] * 2 + wider;
      g.beginPath();
      g.moveTo(m.px[m.eo[e]], m.pz[m.eo[e]]);
      for (let i = m.eo[e] + 1; i < m.eo[e + 1]; i++) g.lineTo(m.px[i], m.pz[i]);
      g.stroke();
    }
  }
  const img = g.getImageData(0, 0, size, size);
  const tex = new T.DataTexture(new Uint8Array(img.data.buffer), size, size, T.RGBAFormat);
  tex.magFilter = T.LinearFilter;
  tex.minFilter = T.LinearMipmapLinearFilter;
  tex.generateMipmaps = true;
  tex.anisotropy = LOOK.on ? Math.min(8, renderer.capabilities.getMaxAnisotropy()) : 4;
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
  const road = new T.MeshLambertMaterial({ map: tex, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -4 });
  if (LOOK.on) {
    // the sheet is stretched along the road, so its specks are streaks: the grain of the ground (4 m, 32 m)
    // is multiplied in by the place in the world, and a road has the same stones wherever it turns
    const grain = lookGroundGrain();
    road.onBeforeCompile = (shader) => {
      shader.uniforms.lookGrain = { value: grain };
      shader.vertexShader = 'varying vec2 lookXZ;\n' + shader.vertexShader.replace('#include <begin_vertex>',
        '#include <begin_vertex>\n  lookXZ = (modelMatrix * vec4(transformed, 1.0)).xz;');
      shader.fragmentShader = 'uniform sampler2D lookGrain;\nvarying vec2 lookXZ;\n' + shader.fragmentShader.replace('#include <map_fragment>',
        '#include <map_fragment>\n  diffuseColor.rgb *= (0.86 + 0.28 * texture2D(lookGrain, lookXZ * 0.25).r) * (0.91 + 0.18 * texture2D(lookGrain, lookXZ * 0.03125).g);');
    };
    road.customProgramCacheKey = () => 'batam-road-grain';
    LOOK.roadGrain = true;
  }
  return road;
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
const B_UP = [1, 1, 1];
const B_SHOP_LOW = [0.8, 0.8, 0.8];             // the foot of a shop front with the look on
function bRoadMesh(ci, cj, x0, z0, extras) {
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
// ---------- with the look on: a tree with a trunk and a crown, a parapet round a flat roof, an awning ----------
const B_BARK = [0.33, 0.25, 0.19];
const B_BARK_LOW = [0.2, 0.15, 0.115];
const bTint = (col, k) => [Math.min(1, col[0] * k), Math.min(1, col[1] * k), Math.min(1, col[2] * k)];
const bLeafNoise = (a, b2, c) => {
  const s = Math.sin(a * 12.9898 + b2 * 78.233 + c * 37.719) * 43758.5453;
  return s - Math.floor(s);
};
// a ball of leaves: a top, three rings of six and an underside; lit on top and dark below, no two rings alike
function bCrown(b, cx, cy, cz, r, ry, col, turn) {
  const S = 6;
  const base = b.count;
  bVert(b, cx, cy + ry, cz, 0, 1, 0, 0.01, 0.01, bTint(col, 1.26));
  bVert(b, cx, cy - ry * 0.78, cz, 0, -1, 0, 0.01, 0.01, bTint(col, 0.4));
  const rings = [[0.56, 0.7, 1.1], [0.04, 1, 0.86], [-0.5, 0.72, 0.56]];      // height, radius, how light
  for (let j = 0; j < 3; j++) {
    const g = rings[j];
    for (let k = 0; k < S; k++) {
      const a = turn + j * 0.52 + (k / S) * Math.PI * 2;
      const wide = g[1] * (0.84 + 0.32 * bLeafNoise(cx + k, cz + j, 1));
      const lift = (bLeafNoise(cx + k, cz + j, 2) - 0.5) * 0.24;
      const nx = Math.cos(a) * g[1];
      const nz = Math.sin(a) * g[1];
      const ny = g[0] * 1.15;
      const len = Math.hypot(nx, ny, nz);
      bVert(b, cx + Math.cos(a) * r * wide, cy + (g[0] + lift) * ry, cz + Math.sin(a) * r * wide, nx / len, ny / len, nz / len, 0.01, 0.01,
        bTint(col, g[2] * (0.9 + 0.22 * bLeafNoise(cx + k, cz + j, 3))));
    }
  }
  for (let k = 0; k < S; k++) {
    const k1 = (k + 1) % S;
    b.i.push(base, base + 2 + k1, base + 2 + k);
    for (let j = 0; j < 2; j++) {
      const up = base + 2 + j * S;
      const low = up + S;
      b.i.push(up + k, low + k1, low + k, up + k, up + k1, low + k1);
    }
    b.i.push(base + 1, base + 2 + 2 * S + k, base + 2 + 2 * S + k1);
  }
}
function bTreeLook(b, x, y, z, r, h, col) {
  const turn = x * 0.7 + z;
  const top = y + h * 0.44;
  const thick = Math.max(0.16, r * 0.1);
  const base = b.count;
  for (let k = 0; k < 4; k++) {
    const a = turn + (k / 4) * Math.PI * 2;
    const cx = Math.cos(a);
    const cz = Math.sin(a);
    bVert(b, x + cx * thick * 1.35, y, z + cz * thick * 1.35, cx, 0, cz, 0.01, 0.01, B_BARK_LOW);
    bVert(b, x + cx * thick * 0.8, top, z + cz * thick * 0.8, cx, 0, cz, 0.01, 0.01, B_BARK);
  }
  for (let k = 0; k < 4; k++) {
    const p = base + k * 2;
    const q = base + ((k + 1) % 4) * 2;
    b.i.push(p + 1, q, p, p + 1, q + 1, q);
  }
  bCrown(b, x, y + h * 0.66, z, r, h * 0.36, col, turn);
  // smaller heads of leaves round the first one, each at its own height and in its own green: two, and a
  // third on a tall tree
  const heads = h > 8.5 ? 3 : 2;
  for (let k = 0; k < heads; k++) {
    const a = turn * 1.7 + k * 2.3;
    const out = r * (0.56 + 0.1 * k);
    bCrown(b, x + Math.cos(a) * out, y + h * (0.5 + 0.09 * k), z + Math.sin(a) * out, r * (0.62 - 0.07 * k), h * (0.22 - 0.02 * k),
      bTint(col, 0.88 + 0.12 * k), turn + 1 + k);
  }
  LOOK.trees = (LOOK.trees || 0) + 1;
}
// the wall of a flat roof carried up past it, with a pale coping, and its inner face
function bParapet(b, i, x0, z0, y, col) {
  const m = BM;
  const a = m.bo[i];
  const n = m.bo[i + 1] - a;
  const H = 0.7;
  const cap = bTint(col, 1.12);
  const inner = bTint(col, 0.62);
  for (let q = 0; q < n; q++) {
    const ax = m.bx[a + q] - x0;
    const az = m.bz[a + q] - z0;
    const bx = m.bx[a + (q + 1) % n] - x0;
    const bz = m.bz[a + (q + 1) % n] - z0;
    if (Math.hypot(bx - ax, bz - az) < 0.2) continue;
    bWall(b, ax, az, bx, bz, y, y + H, 0.01, 0.01, 0.01, 0.01, cap);
    bWall(b, bx, bz, ax, az, y, y + H, 0.01, 0.01, 0.01, 0.01, inner);
  }
  LOOK.parapets = (LOOK.parapets || 0) + 1;
}
// a sloped cloth roof over a shop front: its top, and its underside in shade
const B_AWNING = ['#b8423a', '#2f6f8f', '#c9a23a', '#3f7d55', '#8a4f7d', '#d9d2c2', '#c96a2b'].map(bRGB);
function bAwning(b, ax, az, bx, bz, y, col) {
  const dx = bx - ax;
  const dz = bz - az;
  const len = Math.hypot(dx, dz) || 1;
  const nx = -dz / len;
  const nz = dx / len;
  const OUT = 1.1;
  const DROP = 0.45;
  const inset = Math.min(0.5, len * 0.08);
  const px = ax + (dx / len) * inset;
  const pz = az + (dz / len) * inset;
  const qx = bx - (dx / len) * inset;
  const qz = bz - (dz / len) * inset;
  const k = 1 / Math.hypot(DROP, OUT);
  const under = bTint(col, 0.45);
  const edge = bTint(col, 0.8);
  // the top: from the wall out and down
  let v = bVert(b, px, y, pz, nx * DROP * k, OUT * k, nz * DROP * k, 0.01, 0.01, col);
  bVert(b, qx, y, qz, nx * DROP * k, OUT * k, nz * DROP * k, 0.01, 0.01, col);
  bVert(b, qx + nx * OUT, y - DROP, qz + nz * OUT, nx * DROP * k, OUT * k, nz * DROP * k, 0.01, 0.01, edge);
  bVert(b, px + nx * OUT, y - DROP, pz + nz * OUT, nx * DROP * k, OUT * k, nz * DROP * k, 0.01, 0.01, edge);
  b.i.push(v, v + 2, v + 1, v, v + 3, v + 2);
  // the underside
  v = bVert(b, px, y - 0.04, pz, 0, -1, 0, 0.01, 0.01, under);
  bVert(b, qx, y - 0.04, qz, 0, -1, 0, 0.01, 0.01, under);
  bVert(b, qx + nx * OUT, y - DROP - 0.04, qz + nz * OUT, 0, -1, 0, 0.01, 0.01, under);
  bVert(b, px + nx * OUT, y - DROP - 0.04, pz + nz * OUT, 0, -1, 0, 0.01, 0.01, under);
  b.i.push(v, v + 1, v + 2, v, v + 2, v + 3);
  // the hanging edge at the front
  bWall(b, px + nx * OUT, pz + nz * OUT, qx + nx * OUT, qz + nz * OUT, y - DROP - 0.28, y - DROP, 0.01, 0.01, 0.01, 0.01, edge);
  LOOK.awnings = (LOOK.awnings || 0) + 1;
}
function bTree(b, x, y, z, r, h, col) {
  if (LOOK.on) {
    bTreeLook(b, x, y, z, r, h, col);
    return;
  }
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
// how green the land-use map says a spot is, 0 to 255: the trees are planted by it
function bGreenAt(x, z) {
  const m = BM;
  const ci = Math.floor((x - m.X0) / B_CHUNK);
  const cj = Math.floor((z - m.Z0) / B_CHUNK);
  if (ci < 0 || cj < 0 || ci >= m.COLS || cj >= m.ROWS) return 0;
  const d = bChunkData(ci, cj);
  const lx = x - (m.X0 + ci * B_CHUNK);
  const lz = z - (m.Z0 + cj * B_CHUNK);
  return d.veg[(8 + Math.floor(lz / 4)) * B_MASK + 8 + Math.floor(lx / 4)] || 0;
}
// ---------- a house wall with the look on ----------
// The window picture is one window to a square of 3.5 m by a storey, which suits a block of flats. Stretched over
// the wall of a house it gave a pane 2 m wide and 3 m tall from the ground up. Here a storey is three bands: plain
// wall to the sill, a band 1.7 m tall that holds one row of the window picture (a pane 1.5 m by 1.3 m in its frame),
// and plain wall above. One wall of the house has a door in a frame at its near end, with a step.
const B_DOORS = ['#5a3d2b', '#2f4a5c', '#7a2f2a', '#3d5a40', '#e9e4d8', '#4a4f57'].map(bRGB);
const B_FRAME = bRGB('#f1efe9');
const B_STEP = bRGB('#9c9c9c');
function bHouseWall(b, ax, az, bx, bz, base, ground, top, floors, hash, col, low, door) {
  const dx = bx - ax;
  const dz = bz - az;
  const len = Math.hypot(dx, dz) || 1;
  const ux = dx / len;
  const uz = dz / len;
  const nx = -uz;
  const nz = ux;
  const foot = low || col;
  // the colour of the wall at a height: the foot colour at the base, the wall's own at the top
  const at = (y) => {
    const t = clamp((y - base) / Math.max(0.1, top - base), 0, 1);
    return [foot[0] + (col[0] - foot[0]) * t, foot[1] + (col[1] - foot[1]) * t, foot[2] + (col[2] - foot[2]) * t];
  };
  // a piece of the wall from s0 to s1 metres along it, between two heights
  const piece = (s0, s1, y0, y1, u0, u1, v0, v1) => {
    bWall(b, ax + ux * s0, az + uz * s0, ax + ux * s1, az + uz * s1, y0, y1, u0, u1, v0, v1, at(y1), at(y0));
  };
  // a flat board standing `out` metres in front of the wall
  const board = (s0, s1, y0, y1, out, colour, shade) => {
    bWall(b, ax + ux * s0 + nx * out, az + uz * s0 + nz * out, ax + ux * s1 + nx * out, az + uz * s1 + nz * out, y0, y1, 0.01, 0.01, 0.01, 0.01, colour, shade || colour);
  };
  const storey = (top - ground) / floors;
  const hasDoor = door && len >= 3.2 && storey >= 2.5;
  const from = hasDoor ? 1.7 : 0;                  // the windows begin past the door
  const bays = len - from >= 2.2 ? Math.max(1, Math.round((len - from) / 2.9)) : 0;
  const u0 = (hash % 8) / 8;
  if (!bays || storey < 2.3) {
    piece(0, len, base, top, 0.01, 0.01, 0.01, 0.01);
  } else {
    if (from) piece(0, from, base, top, 0.01, 0.01, 0.01, 0.01);
    let y = base;
    for (let f = 0; f < floors; f++) {
      const sill = ground + f * storey + 0.85;
      const head = sill + Math.min(1.7, storey - 1.25);
      const row = ((hash >>> 3) + f * 5) % 8;
      piece(from, len, y, sill, 0.01, 0.01, 0.01, 0.01);
      // one row of the window picture without the floor line at its edges
      piece(from, len, sill, head, u0, u0 + bays / 8, (row + 0.07) / 8, (row + 0.9) / 8);
      y = head;
    }
    piece(from, len, y, top, 0.01, 0.01, 0.01, 0.01);
    LOOK.sills = (LOOK.sills || 0) + bays * floors;
  }
  if (hasDoor) {
    const colour = B_DOORS[(hash >>> 6) % B_DOORS.length];
    const mid = 0.85;
    board(mid - 0.6, mid + 0.6, ground, ground + 2.2, 0.04, B_FRAME, bTint(B_FRAME, 0.85));
    board(mid - 0.47, mid + 0.47, ground + 0.02, ground + 2.07, 0.08, colour, bTint(colour, 0.7));
    // two panels pressed into the leaf and a handle
    board(mid - 0.33, mid + 0.33, ground + 1.15, ground + 1.9, 0.09, bTint(colour, 0.82));
    board(mid - 0.33, mid + 0.33, ground + 0.22, ground + 0.98, 0.09, bTint(colour, 0.82));
    board(mid + 0.3, mid + 0.38, ground + 1.0, ground + 1.1, 0.11, B_FRAME);
    // the step: a slab 0.5 m deep
    const sx = ax + ux * mid + nx * 0.25;
    const sz = az + uz * mid + nz * 0.25;
    const hx = ux * 0.7;
    const hz = uz * 0.7;
    const ox = nx * 0.25;
    const oz = nz * 0.25;
    const sy = ground + 0.16;
    const v = bVert(b, sx - hx - ox, sy, sz - hz - oz, 0, 1, 0, 0.01, 0.01, B_STEP);
    bVert(b, sx - hx + ox, sy, sz - hz + oz, 0, 1, 0, 0.01, 0.01, B_STEP);
    bVert(b, sx + hx + ox, sy, sz + hz + oz, 0, 1, 0, 0.01, 0.01, B_STEP);
    bVert(b, sx + hx - ox, sy, sz + hz - oz, 0, 1, 0, 0.01, 0.01, B_STEP);
    b.i.push(v, v + 1, v + 2, v, v + 2, v + 3);
    const riser = bTint(B_STEP, 0.75);
    board(mid - 0.7, mid + 0.7, base, sy, 0.5, riser);
    // its two ends, from the wall out
    bWall(b, sx - hx - ox, sz - hz - oz, sx - hx + ox, sz - hz + oz, base, sy, 0.01, 0.01, 0.01, 0.01, riser);
    bWall(b, sx + hx + ox, sz + hz + oz, sx + hx - ox, sz + hz - oz, base, sy, 0.01, 0.01, 0.01, 0.01, riser);
    LOOK.doors = (LOOK.doors || 0) + 1;
  }
}
// ---------- with the look on: the wall of a block of three floors or more ----------
// One sheet of windows tiled over every tall wall reads as graph paper. A block takes one of four builds from
// its number: windows from corner to corner; a blank course between every three or four floors; blank piers
// between runs of two or three windows; both. All have blank corners and a blank crown under the roof line,
// in a tone of the wall that the block also takes from its number.
function bTowerWall(b, ax, az, bx, bz, y0, y1, floors, u0, v0, col, low, hash) {
  const len = Math.hypot(bx - ax, bz - az);
  const style = (hash >>> 3) % 4;
  const trim = bTint(col, [0.82, 1.14, 0.92][(hash >>> 6) % 3]);
  const trimLow = low ? bTint(trim, 0.68) : null;
  const dx = (bx - ax) / len;
  const dz = (bz - az) / len;
  const yTop = y1 - Math.min(0.9, (y1 - y0) * 0.06);
  const edge = Math.min(0.7, len * 0.1);
  const plain = (s0, s1, ya, yb, foot) => bWall(b, ax + dx * s0, az + dz * s0, ax + dx * s1, az + dz * s1, ya, yb, 0.01, 0.01, 0.01, 0.01, trim, foot ? trimLow : null);
  // up the wall: runs of floors, with a course between two runs
  const per = style & 1 ? 3 + ((hash >>> 9) & 1) : floors;
  const course = style & 1 ? 0.5 : 0;
  const storey = (yTop - y0 - course * (Math.ceil(floors / per) - 1)) / floors;
  const rows = [];
  let y = y0;
  for (let f = 0; f < floors; f += per) {
    const n = Math.min(per, floors - f);
    rows.push([y, y + n * storey, f, n]);
    y += n * storey + course;
  }
  // along the wall: runs of bays, with a pier between two runs
  const bays = Math.max(1, Math.round((len - edge * 2) / 3.5));
  const run = style & 2 ? 2 + ((hash >>> 10) & 1) : bays;
  const pier = style & 2 ? 0.55 : 0;
  const bay = (len - edge * 2 - pier * (Math.ceil(bays / run) - 1)) / bays;
  plain(0, len, yTop, y1, false);                          // the crown
  plain(0, edge, y0, yTop, true);                          // the corners
  plain(len - edge, len, y0, yTop, true);
  let s = edge;
  for (let k = 0; k < bays; k += run) {
    const n = Math.min(run, bays - k);
    const s1 = s + n * bay;
    for (let r = 0; r < rows.length; r++) {
      const [ya, yb, f, nf] = rows[r];
      bWall(b, ax + dx * s, az + dz * s, ax + dx * s1, az + dz * s1, ya, yb, u0 + k / 8, u0 + (k + n) / 8, v0 + f / 8, v0 + (f + nf) / 8, col, r ? null : low);
      if (r + 1 < rows.length) plain(s, s1, yb, rows[r + 1][0], false);
    }
    if (k + run < bays) plain(s1, s1 + pier, y0, yTop, true);
    s = s1 + pier;
  }
  LOOK.towers = (LOOK.towers || 0) + 1;
}
function bBuildingMeshes(ci, cj, x0, z0) {
  const m = BM;
  const walls = bBuf();
  const shops = bBuf();
  const c = cj * m.COLS + ci;
  for (let k = m.bChunkStart[c]; k < m.bChunkStart[c + 1]; k++) {
    const i = m.bChunkList[k];
    if (bSkipBuilding.has(i)) continue;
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
    // with the look on a wall is darker at its foot: the taller the wall, the deeper the shade it stands in
    const low = LOOK.on ? bTint(col, height > 14 ? 0.62 : 0.72) : null;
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
        bWall(walls, ax, az, bx, bz, wallBase, top, 0.01, 0.01, 0.01, 0.01, col, kind === 7 ? null : low);
        continue;
      }
      const bays = Math.max(1, Math.round(len / 3.5));
      const u0 = ((hash + q * 3) % 8) / 8;
      const v0 = ((hash >>> 5) % 8) / 8;
      if (shopFront && len >= 4) {
        // four shop fronts to a sheet, 8 m each; eight with the look on, and a front begins at the corner of the wall
        const sheet = LOOK.on ? 8 : 4;
        const s0 = ((hash + q) % sheet) / sheet;
        bWall(shops, ax, az, bx, bz, wallBase, g1 + SHOP_H, s0, s0 + len / (sheet * 8), 0, 1, B_UP, LOOK.on ? B_SHOP_LOW : null);
        if (LOOK.on && floors >= 4) bTowerWall(walls, ax, az, bx, bz, g1 + SHOP_H, top, floors - 1, u0, v0, col, low && bTint(col, 0.8), hash);
        else bWall(walls, ax, az, bx, bz, g1 + SHOP_H, top, u0, u0 + bays / 8, v0, v0 + Math.max(1, floors - 1) / 8, col, low && bTint(col, 0.8));
        if (LOOK.on && len >= 5 && (hash + q * 7) % 3 !== 0) bAwning(walls, ax, az, bx, bz, g1 + SHOP_H - 1.4, B_AWNING[(hash + q) % B_AWNING.length]);
      } else if (LOOK.on && floors <= 2 && height <= 9) {
        bHouseWall(walls, ax, az, bx, bz, wallBase, g1, top, floors, hash + q * 3, col, low, q === hash % n);
      } else if (LOOK.on && floors >= 3 && len >= 4) {
        bTowerWall(walls, ax, az, bx, bz, wallBase, top, floors, u0, v0, col, low, hash);
      } else {
        bWall(walls, ax, az, bx, bz, wallBase, top, u0, u0 + bays / 8, v0, v0 + floors / 8, col, low);
      }
    }
    if (n === 4 && (kind === 0 || kind === 2 || kind === 6)) {
      const roofs = kind === 2 ? B_ROOF_SHED : B_ROOF_HOUSE;
      bRoofGable(walls, i, x0, z0, top, kind === 2 ? 2.4 : 3, roofs[(hash >>> 8) % roofs.length], col);
    } else {
      const roofs = kind === 0 || kind === 6 ? B_ROOF_HOUSE : kind === 2 ? B_ROOF_SHED : B_ROOF_FLAT;
      bRoofFlat(walls, i, x0, z0, top, roofs[(hash >>> 8) % roofs.length]);
      if (LOOK.on && kind !== 7 && kind !== 5 && height > 5) {
        bParapet(walls, i, x0, z0, top, col);
        // a tall block has a stair head or a tank room on its roof
        const rx = (m.bBox[i * 4] + m.bBox[i * 4 + 2]) / 2;
        const rz = (m.bBox[i * 4 + 1] + m.bBox[i * 4 + 3]) / 2;
        const room = Math.min(m.bBox[i * 4 + 2] - m.bBox[i * 4], m.bBox[i * 4 + 3] - m.bBox[i * 4 + 1]);
        if (height > 11 && room > 9 && bBuildingAt(rx, rz) === i) {
          const off = ((hash >>> 13) % 5 - 2) * room * 0.06;
          bBox(walls, rx - x0 + off, rz - z0 - off, clamp(room * 0.14, 1.2, 3), top, top + 2.6, bTint(col, 0.88));
        }
      }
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
      bTree(walls, lx, bTerrain(x, z) - 0.3, lz, tall * (0.34 + rnd() * 0.12), tall, B_TREE[Math.floor(rnd() * B_TREE.length)]);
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
    add(bGroundMesh(ci, cj, x0, z0, chunk));
    add(bRoadMesh(ci, cj, x0, z0, extras));
    add(bMesh(extras, buildingMat, true), true);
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
const bFar = { canvas: null, scale: 1, tiles: [] };
function bFarBuild() {
  const m = BM;
  const W = m.X1 - m.X0;
  const D = m.Z1 - m.Z0;
  const size = touch.on ? 1024 : 2048;
  const scale = size / W;
  const c = mkCanvas(size, Math.round(D * scale));
  const g = c.getContext('2d');
  g.setTransform(scale, 0, 0, scale, -m.X0 * scale, -m.Z0 * scale);
  g.fillStyle = B_BASE;
  g.fillRect(m.X0, m.Z0, W, D);
  for (const s of m.land) {
    if (s.code === 14) continue;
    g.fillStyle = B_LAND_COLOR[s.code] || B_BASE;
    g.fill(bShapePath(s));
  }
  g.fillStyle = 'rgba(226,220,205,0.85)';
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
  bFar.canvas = c;
  bFar.scale = scale;

  const tex = new T.CanvasTexture(c);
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
