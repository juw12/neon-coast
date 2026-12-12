// =====================================================================
// NEON COAST - part 3f: Batam, the landmarks. Only runs when the page is opened with #batam.
// Eight places stand where OpenStreetMap has them (BM.landmarks, written by tools/batam_import.py). Their
// shapes are simple models from published descriptions, not surveys: the position is the real part.
// Each is one group under `bWorld` at the landmark's spot; `core` is the part the position check measures.
// =====================================================================
const bMarks = {};                  // key -> { group, core, shots: [{ x, y, z, tx, ty, tz }] }
const bMarkMat = BATAM ? new T.MeshLambertMaterial({ vertexColors: true, side: T.DoubleSide }) : null;
const B_INK = {
  concrete: bRGB('#c9c6bc'), cable: bRGB('#e6e3d8'), white: bRGB('#f1efe8'), steel: bRGB('#8d949b'), dark: bRGB('#3a3f47'),
  terracotta: bRGB('#c0683f'), brick: bRGB('#dc9c70'), cream: bRGB('#eadcb4'), roofing: bRGB('#a39a88'), gold: bRGB('#d9a927'), paving: bRGB('#a89e8a'),
  pavingDark: bRGB('#857b68'), red: bRGB('#c8102e'), blue: bRGB('#2f6fb3'), sky: bRGB('#58a6d6'), yellow: bRGB('#e5b82a'),
  green: bRGB('#2f7d4f'), glass: bRGB('#5c7f95'), rust: bRGB('#8b4a35'), hull: bRGB('#39424e'), orange: bRGB('#d9722b'),
};
const B_BOXES = ['#b23a2e', '#2f5f9e', '#3d7f4f', '#c98a2b', '#8b8f95', '#7a3f2a', '#d6d2c8', '#1f6f78'].map(bRGB);

// ---------- shapes ----------
function bQuad(b, p0, p1, p2, p3, col) {
  bTri(b, p0[0], p0[1], p0[2], p1[0], p1[1], p1[2], p2[0], p2[1], p2[2], col);
  bTri(b, p0[0], p0[1], p0[2], p2[0], p2[1], p2[2], p3[0], p3[1], p3[2], col);
}
// a block lying along (ax, az) whose top can be smaller than its base: half length and half width at the
// bottom (l0, w0) and at the top (l1, w1). A box, a hipped roof, a pyramid and a tier of one are all this.
function bFrustum(b, cx, cz, ax, az, l0, w0, l1, w1, y0, y1, col, topCol) {
  const corner = (l, w, s, t, y) => [cx + ax * l * s + az * w * t, y, cz + az * l * s - ax * w * t];
  const signs = [[-1, -1], [1, -1], [1, 1], [-1, 1]];
  for (let k = 0; k < 4; k++) {
    const p = signs[k];
    const q = signs[(k + 1) & 3];
    bQuad(b, corner(l0, w0, p[0], p[1], y0), corner(l0, w0, q[0], q[1], y0), corner(l1, w1, q[0], q[1], y1), corner(l1, w1, p[0], p[1], y1), col);
  }
  if (l1 > 0 && w1 > 0) {
    bQuad(b, corner(l1, w1, -1, -1, y1), corner(l1, w1, 1, -1, y1), corner(l1, w1, 1, 1, y1), corner(l1, w1, -1, 1, y1), topCol || col);
  }
}
function bSlab(b, cx, cz, ax, az, hl, hw, y0, y1, col, topCol) {
  bFrustum(b, cx, cz, ax, az, hl, hw, hl, hw, y0, y1, col, topCol);
}
// a square beam from one point to another, w0 thick at the start and w1 at the end
function bBeam(b, x0, y0, z0, x1, y1, z1, w0, w1, col) {
  let dx = x1 - x0;
  let dy = y1 - y0;
  let dz = z1 - z0;
  const len = Math.hypot(dx, dy, dz) || 1;
  dx /= len;
  dy /= len;
  dz /= len;
  let ux = -dz;
  let uz = dx;
  const ul = Math.hypot(ux, uz);
  if (ul < 1e-4) {
    ux = 1;
    uz = 0;
  } else {
    ux /= ul;
    uz /= ul;
  }
  const vx = dy * uz;
  const vy = dz * ux - dx * uz;
  const vz = -dy * ux;
  const at = (x, y, z, w, s, t) => [x + (ux * s + vx * t) * w * 0.5, y + vy * t * w * 0.5, z + (uz * s + vz * t) * w * 0.5];
  const signs = [[-1, -1], [1, -1], [1, 1], [-1, 1]];
  for (let k = 0; k < 4; k++) {
    const p = signs[k];
    const q = signs[(k + 1) & 3];
    bQuad(b, at(x0, y0, z0, w0, p[0], p[1]), at(x0, y0, z0, w0, q[0], q[1]), at(x1, y1, z1, w1, q[0], q[1]), at(x1, y1, z1, w1, p[0], p[1]), col);
  }
}
// a round tower or a cone: radius r0 at y0, r1 at y1
function bTube(b, cx, cz, r0, r1, y0, y1, col, sides) {
  const n = sides || 8;
  for (let k = 0; k < n; k++) {
    const a0 = (k / n) * Math.PI * 2;
    const a1 = ((k + 1) / n) * Math.PI * 2;
    bQuad(b, [cx + Math.cos(a0) * r0, y0, cz + Math.sin(a0) * r0], [cx + Math.cos(a1) * r0, y0, cz + Math.sin(a1) * r0],
      [cx + Math.cos(a1) * r1, y1, cz + Math.sin(a1) * r1], [cx + Math.cos(a0) * r1, y1, cz + Math.sin(a0) * r1], col);
  }
}
// a barrel roof along (ax, az)
function bVault(b, cx, cz, ax, az, hl, hw, y0, rise, col, endCol) {
  const n = 8;
  const at = (s, k) => {
    const a = (k / n) * Math.PI;
    const t = Math.cos(a) * hw;
    return [cx + ax * hl * s + az * t, y0 + Math.sin(a) * rise, cz + az * hl * s - ax * t];
  };
  for (let k = 0; k < n; k++) {
    bQuad(b, at(-1, k), at(1, k), at(1, k + 1), at(-1, k + 1), col);
    for (const s of [-1, 1]) {
      const mid = [cx + ax * hl * s, y0, cz + az * hl * s];
      const p = at(s, k);
      const q = at(s, k + 1);
      bTri(b, mid[0], mid[1], mid[2], p[0], p[1], p[2], q[0], q[1], q[2], endCol || col);
    }
  }
}

// ---------- room to stand something ----------
// a rectangle along (ax, az) that is dry land with no road and no building in it
function bClear(cx, cz, ax, az, hl, hw, gap) {
  const stepL = Math.max(1.5, Math.min(6, hl));
  const stepW = Math.max(1.5, Math.min(6, hw));
  for (let s = -hl; s <= hl + 0.01; s += stepL) {
    for (let t = -hw; t <= hw + 0.01; t += stepW) {
      const x = cx + ax * s + az * t;
      const z = cz + az * s - ax * t;
      if (bMaskAt(x, z) !== 1 || bOnRoad(x, z, gap) || bBuildingAt(x, z) >= 0) return false;
    }
  }
  return true;
}
// up to `want` spots that pass `test`, nearest to (cx, cz) first, at least `apart` metres from each other
function bSpots(cx, cz, reach, step, want, apart, test) {
  const cand = [];
  for (let dz = -reach; dz <= reach; dz += step) {
    for (let dx = -reach; dx <= reach; dx += step) cand.push([dx, dz, dx * dx + dz * dz]);
  }
  cand.sort((p, q) => p[2] - q[2]);
  const out = [];
  for (const [dx, dz] of cand) {
    if (out.length >= want) break;
    const x = cx + dx;
    const z = cz + dz;
    if (out.some((p) => dist2(p[0], p[1], x, z) < apart * apart)) continue;
    if (test(x, z)) out.push([x, z]);
  }
  return out;
}
// the nearest sea from a spot: where the shore is and which way the water lies, or null
function bShore(x, z, reach) {
  let best = null;
  for (let k = 0; k < 32; k++) {
    const dx = Math.cos((k * Math.PI) / 16);
    const dz = Math.sin((k * Math.PI) / 16);
    for (let r = 4; r <= reach; r += 4) {
      if (bMaskAt(x + dx * r, z + dz * r) !== 0) continue;
      if (!best || r < best.r) best = { r, dx, dz, x: x + dx * r, z: z + dz * r };
      break;
    }
  }
  return best;
}
function bSolidLine(x0, z0, x1, z1, r) {
  const n = Math.max(1, Math.ceil(Math.hypot(x1 - x0, z1 - z0) / r));
  for (let k = 0; k <= n; k++) bSolids.push({ x: lerp(x0, x1, k / n), z: lerp(z0, z1, k / n), r });
}
// the direction of the longest wall of a footprint
function bLongWall(i) {
  const m = BM;
  let best = 0;
  let ax = 1;
  let az = 0;
  for (let a = m.bo[i], b = m.bo[i + 1] - 1; a < m.bo[i + 1]; b = a++) {
    const dx = m.bx[a] - m.bx[b];
    const dz = m.bz[a] - m.bz[b];
    const len = Math.hypot(dx, dz);
    if (len > best) {
      best = len;
      ax = dx / len;
      az = dz / len;
    }
  }
  return [ax, az];
}

// ---------- Barelang bridge: two H pylons and the cables down to both carriageways ----------
function bDeckPoint(d, dist, out) {
  let k = 0;
  while (k < d.edges.length - 1 && bDeckOff[d.edges[k + 1]] <= dist) k++;
  const e = d.edges[k];
  const along = clamp(dist - bDeckOff[e], 0, BM.eLen[e]);
  const s = bDeckRev[e] ? BM.eLen[e] - along : along;
  bEdgePoint(e, s, out);
  out.y = bDeckY(e, s);
  out.half = BM.eHalf[e];
  if (bDeckRev[e]) {
    out.dx = -out.dx;
    out.dz = -out.dz;
  }
  return out;
}
function bMarkBarelang(lm, core) {
  const hit = {};
  if (!bNearRoad(lm.x, lm.z, 80, 7, hit)) return null;
  const dA = bDeckFor(hit.e);
  if (!dA) return null;
  bEdgePoint(hit.e, hit.s, bEdgeAt);
  let dB = null;
  for (const off of [-16, -12, -9, -6, 6, 9, 12, 16]) {
    const other = {};
    if (!bNearRoad(hit.x + bEdgeAt.dz * off, hit.z - bEdgeAt.dx * off, 5, 7, other)) continue;
    const d = bDeckFor(other.e);
    if (d && d !== dA) dB = d;
  }
  const L = dA.L;
  let flip = false;
  if (dB) {
    const a0 = bDeckPoint(dA, 0, {});
    const a1 = bDeckPoint(dA, L, {});
    const b0 = bDeckPoint(dB, 0, {});
    flip = dist2(b0.x, b0.z, a1.x, a1.z) < dist2(b0.x, b0.z, a0.x, a0.z);
  }
  // the middle of the bridge `dist` metres along it: centre, height, direction and half width over everything
  const at = (dist) => {
    const p = bDeckPoint(dA, clamp(dist, 0, L), {});
    if (!dB) return { x: p.x, z: p.z, y: p.y, dx: p.dx, dz: p.dz, w: p.half + 0.8 };
    const q = bDeckPoint(dB, (flip ? 1 - dist / L : dist / L) * dB.L, {});
    return { x: (p.x + q.x) / 2, z: (p.z + q.z) / 2, y: Math.max(p.y, q.y), dx: p.dx, dz: p.dz, w: Math.hypot(p.x - q.x, p.z - q.z) / 2 + Math.max(p.half, q.half) + 0.8 };
  };
  const top = 118;                  // metres above the sea
  const foot = -6;
  for (const f of [0.23, 0.77]) {
    const P = at(L * f);
    const nx = P.dz;
    const nz = -P.dx;
    const lat = (y) => lerp(P.w + 7.5, P.w + 3.2, (y - foot) / (top - foot));
    for (const side of [1, -1]) {
      bBeam(core, P.x + nx * lat(foot) * side, foot, P.z + nz * lat(foot) * side, P.x + nx * lat(top) * side, top, P.z + nz * lat(top) * side, 5.4, 3.6, B_INK.concrete);
      const inward = f < 0.5 ? 1 : -1;
      const spans = [[inward, L * 0.27 - 8], [-inward, L * 0.23 - 14]];
      for (const [dir, reach] of spans) {
        for (let k = 1; k <= 7; k++) {
          const Q = at(L * f + dir * reach * (k / 7));
          const y = top - 4 - (7 - k) * 3.7;
          bBeam(core, P.x + nx * lat(y) * side, y, P.z + nz * lat(y) * side, Q.x + Q.dz * (Q.w - 0.4) * side, Q.y + 0.9, Q.z - Q.dx * (Q.w - 0.4) * side, 0.6, 0.6, B_INK.cable);
        }
      }
    }
    for (const y of [P.y - 4.5, top - 17]) {
      bBeam(core, P.x + nx * lat(y), y, P.z + nz * lat(y), P.x - nx * lat(y), y, P.z - nz * lat(y), 4, 4, B_INK.concrete);
    }
  }
  const C = at(L / 2);
  const side = { x: C.x + C.dz * 420 - C.dx * 90, y: 34, z: C.z - C.dx * 420 - C.dz * 90, tx: C.x, ty: 58, tz: C.z };
  const D = at(L * 0.045);
  const road = { x: D.x, y: D.y + 4.5, z: D.z, tx: C.x, ty: C.y + 22, tz: C.z };
  return [side, road];
}

// ---------- the Welcome to Batam sign: white letters 10 m tall across 120 m of hillside, facing north ----------
function bMarkWelcome(lm, core, extra, group) {
  const text = 'WELCOME TO BATAM';
  const cell = 128;
  const canvas = mkCanvas(cell * text.length, 256);
  const g = canvas.getContext('2d');
  g.fillStyle = '#ffffff';
  g.textAlign = 'center';
  g.textBaseline = 'alphabetic';
  g.font = '900 344px Arial, Helvetica, sans-serif';
  for (let k = 0; k < text.length; k++) {
    const wide = g.measureText(text[k]).width || 1;
    g.save();
    g.translate(k * cell + cell / 2, 252);
    g.scale(Math.min(1, 112 / wide), 1);
    g.fillText(text[k], 0, 0);
    g.restore();
  }
  const tex = new T.CanvasTexture(canvas);
  tex.anisotropy = 4;
  const letters = bBuf();
  const pitch = 120 / text.length;
  let low = 1e9;
  let high = -1e9;
  for (let k = 0; k < text.length; k++) {
    if (text[k] === ' ') continue;
    // read from the north, the first letter is the eastern one
    const x = lm.x + (text.length / 2 - 0.5 - k) * pitch;
    const y = bTerrain(x, lm.z) + 2.2;
    low = Math.min(low, y);
    high = Math.max(high, y);
    const a = bVert(letters, x + 2.8, y, lm.z, 0, 0, -1, k / text.length, 0, B_INK.white);
    bVert(letters, x - 2.8, y, lm.z, 0, 0, -1, (k + 1) / text.length, 0, B_INK.white);
    bVert(letters, x - 2.8, y + 10, lm.z, 0, 0, -1, (k + 1) / text.length, 1, B_INK.white);
    bVert(letters, x + 2.8, y + 10, lm.z, 0, 0, -1, k / text.length, 1, B_INK.white);
    letters.i.push(a, a + 1, a + 2, a, a + 2, a + 3);
    bBare.push({ x, z: lm.z - 8, r: 16 });
    for (const dx of [-1.8, 1.8]) bBeam(extra, x + dx, y - 4, lm.z + 0.3, x + dx, y + 0.2, lm.z + 0.3, 0.45, 0.45, B_INK.steel);
  }
  for (let i = 0; i < letters.p.length; i += 3) {
    letters.p[i] -= lm.x;
    letters.p[i + 2] -= lm.z;
  }
  const mesh = bMesh(letters, new T.MeshBasicMaterial({ map: tex, color: 0xf2f1ec, alphaTest: 0.5, side: T.DoubleSide }), false);
  group.add(mesh);
  const cz = lm.z - 150;
  return [{ x: lm.x + 25, y: Math.max(bTerrain(lm.x + 25, cz) + 10, low - 14), z: cz, tx: lm.x, ty: (low + high) / 2 + 5, tz: lm.z }, mesh];
}

// ---------- the Great Mosque: its real outline, a hall under three roof tiers and a dome, a 66 m minaret ----------
function bMarkMosque(lm, core, extra) {
  const m = BM;
  const i = bBuildingAt(lm.x, lm.z);
  const y = bTerrain(lm.x, lm.z);
  let ax = 1;
  let az = 0;
  if (i >= 0) {
    bSkipBuilding.add(i);
    [ax, az] = bLongWall(i);
    const col = [];
    for (let a = m.bo[i], b = m.bo[i + 1] - 1; a < m.bo[i + 1]; b = a++) {
      bQuad(extra, [m.bx[b], y - 2, m.bz[b]], [m.bx[a], y - 2, m.bz[a]], [m.bx[a], y + 6.5, m.bz[a]], [m.bx[b], y + 6.5, m.bz[b]], B_INK.brick);
      col.push(new T.Vector2(m.bx[a], m.bz[a]));
    }
    for (const f of T.ShapeUtils.triangulateShape(col, [])) {
      bTri(extra, col[f[0]].x, y + 6.5, col[f[0]].y, col[f[1]].x, y + 6.5, col[f[1]].y, col[f[2]].x, y + 6.5, col[f[2]].y, B_INK.roofing);
    }
  }
  bSlab(core, lm.x, lm.z, ax, az, 27, 27, y - 2, y + 13, B_INK.brick);
  bFrustum(core, lm.x, lm.z, ax, az, 31, 31, 20, 20, y + 13, y + 21, B_INK.cream);
  bSlab(core, lm.x, lm.z, ax, az, 19, 19, y + 21, y + 23, B_INK.gold);
  bFrustum(core, lm.x, lm.z, ax, az, 22, 22, 12, 12, y + 23, y + 31, B_INK.cream);
  bSlab(core, lm.x, lm.z, ax, az, 11, 11, y + 31, y + 33, B_INK.gold);
  bFrustum(core, lm.x, lm.z, ax, az, 13.5, 13.5, 4.5, 4.5, y + 33, y + 41, B_INK.cream);
  bDome(core, lm.x, y + 41, lm.z, 5, B_INK.gold);
  bBeam(core, lm.x, y + 46, lm.z, lm.x, y + 51, lm.z, 0.5, 0.1, B_INK.gold);
  // the minaret stands at the side of the hall, inside the outline when there is room for it
  let tx = lm.x - ax * 50 - az * 22;
  let tz = lm.z - az * 50 + ax * 22;
  if (i >= 0 && bBuildingAt(tx, tz) !== i) {
    tx = lm.x - ax * 40;
    tz = lm.z - az * 40;
  }
  const ty = bTerrain(tx, tz);
  bSlab(extra, tx, tz, ax, az, 3.4, 3.4, ty - 2, ty + 50, B_INK.brick);
  bSlab(extra, tx, tz, ax, az, 4.6, 4.6, ty + 50, ty + 51.5, B_INK.cream);
  bSlab(extra, tx, tz, ax, az, 2.6, 2.6, ty + 51.5, ty + 58, B_INK.cream);
  bFrustum(extra, tx, tz, ax, az, 3, 3, 0, 0, ty + 58, ty + 66, B_INK.gold);
  bSolids.push({ x: tx, z: tz, r: 4.6 });
  bBare.push({ x: lm.x, z: lm.z, r: 46 }, { x: tx, z: tz, r: 9 });
  return [{ x: lm.x + 60, y: y + 30, z: lm.z - 165, tx: lm.x, ty: y + 24, tz: lm.z }];
}

// ---------- Engku Putri square: paving, the flag, a stage under yellow Malay roofs ----------
function bMarkSquare(lm, core, extra) {
  let y = -1e9;
  for (const [dx, dz] of [[0, 0], [-48, -33], [48, -33], [48, 33], [-48, 33]]) y = Math.max(y, bTerrain(lm.x + dx, lm.z + dz));
  bSlab(core, lm.x, lm.z, 1, 0, 50, 35, y - 3, y + 0.18, B_INK.pavingDark, B_INK.paving);
  bSlab(core, lm.x, lm.z, 1, 0, 3, 3, y, y + 0.9, B_INK.cream);
  bBeam(core, lm.x, y, lm.z, lm.x, y + 30, lm.z, 0.5, 0.3, B_INK.white);
  bQuad(core, [lm.x, y + 29.5, lm.z], [lm.x + 6.6, y + 29.5, lm.z], [lm.x + 6.6, y + 27.3, lm.z], [lm.x, y + 27.3, lm.z], B_INK.red);
  bQuad(core, [lm.x, y + 27.3, lm.z], [lm.x + 6.6, y + 27.3, lm.z], [lm.x + 6.6, y + 25.1, lm.z], [lm.x, y + 25.1, lm.z], B_INK.white);
  bSolids.push({ x: lm.x, z: lm.z, r: 3.2 });
  bBare.push({ x: lm.x, z: lm.z, r: 64 });
  // the stage on the south side, open to the square
  const sz = lm.z + 27;
  bSlab(extra, lm.x, sz, 1, 0, 24, 6.5, y, y + 1.3, B_INK.cream, B_INK.paving);
  for (const [cx, half, lift] of [[0, 9, 3], [-16.5, 7, 0], [16.5, 7, 0]]) {
    for (const sx of [-1, 1]) {
      for (const s2 of [-1, 1]) bBeam(extra, lm.x + cx + sx * (half - 1), y + 1.3, sz + s2 * 5, lm.x + cx + sx * (half - 1), y + 7 + lift, sz + s2 * 5, 0.7, 0.7, B_INK.white);
    }
    bFrustum(extra, lm.x + cx, sz, 1, 0, half + 1.5, 8, half * 0.55, 3.2, y + 7 + lift, y + 10 + lift, B_INK.yellow);
    bSlab(extra, lm.x + cx, sz, 1, 0, half * 0.5, 2.8, y + 10 + lift, y + 10.8 + lift, B_INK.green);
    bFrustum(extra, lm.x + cx, sz, 1, 0, half * 0.62, 3.8, half * 0.3, 0, y + 10.8 + lift, y + 14 + lift, B_INK.yellow);
  }
  bSolidLine(lm.x - 22, sz, lm.x + 22, sz, 6.5);
  return [{ x: lm.x + 42, y: y + 27, z: lm.z - 112, tx: lm.x, ty: y + 7, tz: lm.z + 10 }];
}

// ---------- boats and aircraft ----------
function bBoat(b, cx, cz, ax, az, len, wid, hull, band) {
  const hl = len / 2;
  bSlab(b, cx - ax * hl * 0.12, cz - az * hl * 0.12, ax, az, hl * 0.88, wid / 2, -0.6, 2.1, hull);
  const bow = [cx + ax * hl, cz + az * hl];
  const from = [cx + ax * hl * 0.76, cz + az * hl * 0.76];
  for (const t of [1, -1]) {
    const p = [from[0] + az * (wid / 2) * t, from[1] - ax * (wid / 2) * t];
    bQuad(b, [p[0], -0.6, p[1]], [bow[0], -0.6, bow[1]], [bow[0], 2.1, bow[1]], [p[0], 2.1, p[1]], hull);
  }
  bTri(b, from[0] + az * (wid / 2), 2.1, from[1] - ax * (wid / 2), bow[0], 2.1, bow[1], from[0] - az * (wid / 2), 2.1, from[1] + ax * (wid / 2), hull);
  bSlab(b, cx - ax * hl * 0.15, cz - az * hl * 0.15, ax, az, hl * 0.6, wid / 2 - 0.5, 2.1, 4.4, band, B_INK.white);
  bSlab(b, cx - ax * hl * 0.05, cz - az * hl * 0.05, ax, az, hl * 0.36, wid / 2 - 1, 4.4, 6.2, B_INK.white);
}
function bPlane(b, cx, cz, y, ax, az, tail) {
  const P = (s, t, h) => [cx + ax * s + az * t, y + h, cz + az * s - ax * t];
  const beam = (p, q, w0, w1, col) => bBeam(b, p[0], p[1], p[2], q[0], q[1], q[2], w0, w1, col);
  beam(P(-15, 0, 4.1), P(13, 0, 4.1), 3.6, 3.8, B_INK.white);
  beam(P(13, 0, 4.1), P(18.5, 0, 3.7), 3.8, 0.9, B_INK.white);
  beam(P(-15, 0, 4.1), P(-19, 0, 5), 3.6, 1, B_INK.white);
  for (const t of [1, -1]) {
    bQuad(b, P(3, t * 1.6, 3.3), P(-3.5, t * 1.6, 3.3), P(-8, t * 17, 4.3), P(-5.6, t * 17, 4.3), B_INK.cable);
    bQuad(b, P(-14.5, t * 1.2, 4.9), P(-17.5, t * 1.2, 4.9), P(-19.5, t * 6.4, 5.3), P(-18, t * 6.4, 5.3), B_INK.cable);
    beam(P(2.5, t * 5.6, 2.3), P(-2, t * 5.6, 2.3), 1.9, 1.7, B_INK.steel);
    beam(P(-1.5, t * 2.6, 0), P(-1.5, t * 2.6, 2.6), 0.6, 0.6, B_INK.dark);
  }
  beam(P(11, 0, 0), P(11, 0, 2.6), 0.5, 0.5, B_INK.dark);
  bQuad(b, P(-13, 0, 5.8), P(-18.6, 0, 5.8), P(-20.6, 0, 12.4), P(-18, 0, 12.4), tail);
}

// ---------- Batam Centre ferry terminal: a hall under a blue barrel roof, a covered jetty, ferries ----------
function bMarkFerry(lm, core, extra) {
  const y = bTerrain(lm.x, lm.z);
  const shore = bShore(lm.x, lm.z, 400);
  const sx = shore ? shore.dx : 0;
  const sz = shore ? shore.dz : -1;
  const ax = -sz;                  // the hall lies along the shore
  const az = sx;
  bSlab(core, lm.x, lm.z, ax, az, 13, 8.5, y - 1.5, y + 7.5, B_INK.white);
  bSlab(core, lm.x, lm.z, ax, az, 13.1, 8.6, y + 2.6, y + 5.4, B_INK.glass);
  bVault(core, lm.x, lm.z, ax, az, 15, 10, y + 7.5, 5.5, B_INK.blue, B_INK.white);
  bSolidLine(lm.x - ax * 8, lm.z - az * 8, lm.x + ax * 8, lm.z + az * 8, 8.8);
  bBare.push({ x: lm.x, z: lm.z, r: 24 });
  if (shore) {
    const out = shore.r + 46;
    const deck = Math.max(1.9, y);
    for (let d = 10; d < out; d += 6) {
      const px = lm.x + sx * d;
      const pz = lm.z + sz * d;
      if (bBuildingAt(px, pz) >= 0 || bOnRoad(px, pz, 0)) continue;
      const wet = bMaskAt(px, pz) !== 1;
      if (wet) bSlab(extra, px, pz, sx, sz, 3, 2.6, -1.5, deck, B_INK.concrete);
      for (const t of [-2.3, 2.3]) bBeam(extra, px + az * t, (wet ? deck : bTerrain(px, pz)), pz - ax * t, px + az * t, deck + 3.4, pz - ax * t, 0.3, 0.3, B_INK.white);
      bSlab(extra, px, pz, sx, sz, 3.05, 2.9, deck + 3.4, deck + 3.75, B_INK.blue);
    }
    const tip = [lm.x + sx * out, lm.z + sz * out];
    bSlab(extra, tip[0], tip[1], ax, az, 17, 3.2, -1.5, deck, B_INK.concrete);
    let n = 0;
    for (const [along, off, len] of [[-9, 7.2, 30], [10, -7.2, 26], [-34, 7.2, 24], [36, -7.2, 30]]) {
      const bx = tip[0] + ax * along + sx * off;
      const bz = tip[1] + az * along + sz * off;
      let wet = true;
      for (const s of [-0.5, 0, 0.5]) wet = wet && bMaskAt(bx + ax * len * s, bz + az * len * s) === 0;
      if (!wet) continue;
      bBoat(extra, bx, bz, ax * (n % 2 ? -1 : 1), az * (n % 2 ? -1 : 1), len, 6.4, B_INK.white, n % 2 ? B_INK.blue : B_INK.red);
      n++;
    }
  }
  return [{ x: lm.x + sx * 150 + ax * 85, y: 26, z: lm.z + sz * 150 + az * 85, tx: lm.x + sx * 25, ty: y + 6, tz: lm.z + sz * 25 }];
}

// ---------- Hang Nadim airport: Malay roofs on the real terminal outline, a control tower, airliners on the aprons ----------
function bMarkAirport(lm, core, extra) {
  const i = bBuildingAt(lm.x, lm.z);
  const y = bTerrain(lm.x, lm.z);
  const top = y + (i >= 0 ? bBuildingHeight(i) : 12);
  let [ax, az] = i >= 0 ? bLongWall(i) : [0.67, -0.74];
  for (const [along, size] of [[0, 1], [-58, 0.7], [58, 0.7]]) {
    const b = along ? extra : core;
    const cx = lm.x + ax * along;
    const cz = lm.z + az * along;
    if (i >= 0 && bBuildingAt(cx, cz) !== i) continue;
    bFrustum(b, cx, cz, ax, az, 22 * size, 15 * size, 13 * size, 8 * size, top - 0.3, top + 5 * size, B_INK.terracotta);
    bSlab(b, cx, cz, ax, az, 12 * size, 7 * size, top + 5 * size, top + 6.6 * size, B_INK.cream);
    bFrustum(b, cx, cz, ax, az, 14 * size, 9 * size, 6 * size, 0, top + 6.6 * size, top + 13 * size, B_INK.terracotta);
  }
  const aprons = BM.land.filter((s) => s.code === 12 && s.x0 < lm.x + 700 && s.x1 > lm.x - 700 && s.z0 < lm.z + 700 && s.z1 > lm.z - 700);
  const onApron = (x, z) => aprons.some((s) => x >= s.x0 && x <= s.x1 && z >= s.z0 && z <= s.z1 && bInRing(s.pts, x, z));
  const tails = [B_INK.red, B_INK.blue, B_INK.orange, B_INK.green, B_INK.yellow];
  const stands = bSpots(lm.x, lm.z, 420, 30, 5, 62, (x, z) => dist2(x, z, lm.x, lm.z) > 75 * 75 && onApron(x, z) && bClear(x, z, 1, 0, 24, 24, 4));
  let sideSum = 0;
  stands.forEach(([x, z], k) => {
    // nose towards the terminal's long side
    const t = (x - lm.x) * az - (z - lm.z) * ax;
    const s = t >= 0 ? -1 : 1;
    sideSum += t;
    bPlane(extra, x, z, bTerrain(x, z), az * s, -ax * s, tails[k % tails.length]);
    bSolidLine(x - az * s * 15, z + ax * s * 15, x + az * s * 15, z - ax * s * 15, 3.2);
    bBare.push({ x, z, r: 24 });
  });
  const tower = bSpots(lm.x, lm.z, 260, 20, 1, 1, (x, z) => dist2(x, z, lm.x, lm.z) > 60 * 60 && !onApron(x, z) && bClear(x, z, 1, 0, 7, 7, 5));
  if (tower.length) {
    const [tx, tz] = tower[0];
    const ty = bTerrain(tx, tz);
    bTube(extra, tx, tz, 3.2, 2.6, ty - 2, ty + 34, B_INK.white, 8);
    bTube(extra, tx, tz, 2.8, 5.4, ty + 34, ty + 37, B_INK.white, 8);
    bTube(extra, tx, tz, 5.4, 5.8, ty + 37, ty + 40.5, B_INK.glass, 8);
    bTube(extra, tx, tz, 6.2, 0.4, ty + 40.5, ty + 42.5, B_INK.dark, 8);
    bBeam(extra, tx, ty + 42.5, tz, tx, ty + 49, tz, 0.3, 0.2, B_INK.red);
    bSolids.push({ x: tx, z: tz, r: 3.6 });
  }
  const s = sideSum >= 0 ? 1 : -1;
  return [
    { x: lm.x + az * s * 250 + ax * 90, y: y + 42, z: lm.z - ax * s * 250 + az * 90, tx: lm.x, ty: y + 12, tz: lm.z },
    { x: lm.x - az * s * 170 - ax * 120, y: y + 55, z: lm.z + ax * s * 170 - az * 120, tx: lm.x + az * s * 60, ty: y + 8, tz: lm.z - ax * s * 60 },
  ];
}

// ---------- cranes and cargo ----------
// a ship-to-shore crane: (dx, dz) points out over the water
function bQuayCrane(b, cx, cz, y, dx, dz, col) {
  const P = (s, t, h) => [cx + dx * s + dz * t, y + h, cz + dz * s - dx * t];
  const beam = (p, q, w, c) => bBeam(b, p[0], p[1], p[2], q[0], q[1], q[2], w, w, c || col);
  for (const s of [-9, 9]) {
    for (const t of [-11, 11]) beam(P(s, t, 0), P(s, t, 40), 1.8);
    beam(P(s, -11, 14), P(s, 11, 14), 1.4);
    beam(P(s, -11, 40), P(s, 11, 40), 1.6);
  }
  for (const t of [-11, 11]) {
    beam(P(-9, t, 40), P(9, t, 40), 1.6);
    beam(P(-9, t, 14), P(9, t, 40), 0.9);
  }
  beam(P(-24, 0, 42), P(48, 0, 42), 3, B_INK.white);
  beam(P(0, 0, 40), P(0, 0, 62), 1.6);
  beam(P(0, 0, 62), P(44, 0, 43.5), 0.5, B_INK.dark);
  beam(P(0, 0, 62), P(-22, 0, 43.5), 0.5, B_INK.dark);
  bSlab(b, cx - dx * 16, cz - dz * 16, dx, dz, 5, 4, y + 43.5, y + 49, B_INK.white);
  bSlab(b, cx + dx * 20, cz + dz * 20, dx, dz, 2.4, 2, y + 37, y + 40.5, B_INK.glass);
  for (const s of [-9, 9]) {
    for (const t of [-11, 11]) bSolids.push({ x: P(s, t, 0)[0], z: P(s, t, 0)[2], r: 1.6 });
  }
}
// a tower crane: the jib points along (dx, dz)
function bTowerCrane(b, cx, cz, y, dx, dz, height, col) {
  bSlab(b, cx, cz, dx, dz, 1.5, 1.5, y - 1, y + height, col);
  bSlab(b, cx, cz, dx, dz, 2.2, 2.2, y + height, y + height + 3, B_INK.white);
  bBeam(b, cx - dx * 13, y + height + 4, cz - dz * 13, cx + dx * 44, y + height + 4, cz + dz * 44, 1.7, 1.2, col);
  bBeam(b, cx, y + height + 3, cz, cx, y + height + 13, cz, 1.4, 0.6, col);
  bBeam(b, cx, y + height + 13, cz, cx + dx * 34, y + height + 4.6, cz + dz * 34, 0.35, 0.35, B_INK.dark);
  bBeam(b, cx, y + height + 13, cz, cx - dx * 12, y + height + 4.6, cz - dz * 12, 0.35, 0.35, B_INK.dark);
  bSlab(b, cx - dx * 11, cz - dz * 11, dx, dz, 2.4, 1.6, y + height + 0.8, y + height + 3.4, B_INK.dark);
  bBeam(b, cx + dx * 30, y + height + 3.6, cz + dz * 30, cx + dx * 30, y + height - 14, cz + dz * 30, 0.25, 0.25, B_INK.dark);
  bSolids.push({ x: cx, z: cz, r: 2.2 });
}
// a gantry that spans a berth: (dx, dz) is the way the berth runs
function bGoliath(b, cx, cz, y, dx, dz, span, height, col) {
  const P = (s, t, h) => [cx + dx * s + dz * t, y + h, cz + dz * s - dx * t];
  const beam = (p, q, w, c) => bBeam(b, p[0], p[1], p[2], q[0], q[1], q[2], w, w, c || col);
  for (const t of [-span, span]) {
    beam(P(-5, t, 0), P(0, t, height), 1.5);
    beam(P(5, t, 0), P(0, t, height), 1.5);
    bSolids.push({ x: P(0, t, 0)[0], z: P(0, t, 0)[2], r: 3 });
  }
  beam(P(0, -span - 3, height + 1.5), P(0, span + 3, height + 1.5), 4);
  bSlab(b, P(0, span * 0.3, 0)[0], P(0, span * 0.3, 0)[2], dx, dz, 2.2, 2.2, y + height - 4, y + height - 0.6, B_INK.white);
}
function bContainers(b, cx, cz, y, ax, az, rnd) {
  for (let row = -1; row <= 1; row++) {
    const high = 1 + Math.floor(rnd() * 4);
    for (let k = 0; k < high; k++) {
      bSlab(b, cx + az * row * 2.6, cz - ax * row * 2.6, ax, az, 6.05, 1.2, y + k * 2.6, y + k * 2.6 + 2.55, B_BOXES[Math.floor(rnd() * B_BOXES.length)]);
    }
  }
  bSolids.push({ x: cx + ax * 3, z: cz + az * 3, r: 4.3 }, { x: cx - ax * 3, z: cz - az * 3, r: 4.3 });
}
// a ship being built: the bow points along (dx, dz)
function bHull(b, cx, cz, y, dx, dz, len, wid, col) {
  const hl = len / 2;
  const P = (s, t, h) => [cx + dx * s + dz * t, y + h, cz + dz * s - dx * t];
  for (let s = -hl + 6; s < hl - 8; s += 9) bSlab(b, P(s, 0, 0)[0], P(s, 0, 0)[2], dx, dz, 1.2, wid * 0.36, y, y + 1.6, B_INK.concrete);
  bSlab(b, cx - dx * hl * 0.1, cz - dz * hl * 0.1, dx, dz, hl * 0.9, wid / 2, y + 1.6, y + 11, col, B_INK.rust);
  for (const t of [1, -1]) bQuad(b, P(hl * 0.8, t * wid / 2, 1.6), P(hl, 0, 1.6), P(hl, 0, 12), P(hl * 0.8, t * wid / 2, 11), col);
  bTri(b, P(hl * 0.8, wid / 2, 11)[0], y + 11, P(hl * 0.8, wid / 2, 11)[2], P(hl, 0, 12)[0], y + 12, P(hl, 0, 12)[2], P(hl * 0.8, -wid / 2, 11)[0], y + 11, P(hl * 0.8, -wid / 2, 11)[2], B_INK.rust);
  bSlab(b, cx - dx * hl * 0.72, cz - dz * hl * 0.72, dx, dz, hl * 0.16, wid / 2 - 1.5, y + 11, y + 21, B_INK.white);
  bSlab(b, cx - dx * hl * 0.72, cz - dz * hl * 0.72, dx, dz, hl * 0.1, wid / 2 - 3, y + 21, y + 24, B_INK.white);
  bSolidLine(P(-hl + wid / 2, 0, 0)[0], P(-hl + wid / 2, 0, 0)[2], P(hl - wid / 2, 0, 0)[0], P(hl - wid / 2, 0, 0)[2], wid / 2 + 0.5);
}

// ---------- Batu Ampar port: a gate over the port road, cranes on the quay, boxes in the yard ----------
function bMarkPort(lm, core, extra) {
  const y = bTerrain(lm.x, lm.z);
  const hit = {};
  let ax = 1;
  let az = 0;
  let half = 4;
  if (bNearRoad(lm.x, lm.z, 40, 7, hit)) {
    bEdgePoint(hit.e, hit.s, bEdgeAt);
    ax = bEdgeAt.dx;
    az = bEdgeAt.dz;
    half = BM.eHalf[hit.e];
  }
  // the gate: a post each side of the road and a roof across it
  const reach = half + 2.6 + (hit.d || 0);
  for (const t of [-1, 1]) {
    const px = lm.x + az * reach * t;
    const pz = lm.z - ax * reach * t;
    bSlab(core, px, pz, ax, az, 1.1, 1.1, y - 1, y + 7.4, B_INK.white);
    bSlab(core, px, pz, ax, az, 1.15, 1.15, y + 0.2, y + 1.4, B_INK.blue);
    bSolids.push({ x: px, z: pz, r: 1.3 });
  }
  bSlab(core, lm.x, lm.z, az, -ax, reach + 2.4, 2.6, y + 7.4, y + 8.6, B_INK.blue);
  bFrustum(core, lm.x, lm.z, az, -ax, reach + 2.4, 2.6, reach * 0.6, 0, y + 8.6, y + 10.6, B_INK.white);
  const shore = bShore(lm.x, lm.z, 500);
  const rnd = seeded(77);
  let look = { x: lm.x + ax * 60, z: lm.z + az * 60 };
  if (shore) {
    const tx = -shore.dz;
    const tz = shore.dx;
    const cols = [B_INK.red, B_INK.blue, B_INK.orange, B_INK.red, B_INK.yellow];
    let made = 0;
    // a crane stands where its four legs are on dry ground, off the road and clear of buildings
    const legsOk = (cx, cz) => bBuildingAt(cx, cz) < 0 && [[-9, -11], [-9, 11], [9, -11], [9, 11]].every(([s, t]) => {
      const x = cx + shore.dx * s + shore.dz * t;
      const z = cz + shore.dz * s - shore.dx * t;
      return bMaskAt(x, z) === 1 && !bOnRoad(x, z, 1.6) && bBuildingAt(x, z) < 0;
    });
    for (const k of [0, 1, -1, 2, -2, 3, -3, 4, -4, 5, -5]) {
      if (made >= 4) break;
      // walk out from behind the quay to the water's edge, and stand the crane 13 m back from it
      const qx = shore.x + tx * k * 44 - shore.dx * 60;
      const qz = shore.z + tz * k * 44 - shore.dz * 60;
      let edge = -1;
      for (let r = 0; r <= 140; r += 3) {
        if (bMaskAt(qx + shore.dx * r, qz + shore.dz * r) === 0) {
          edge = r;
          break;
        }
      }
      if (edge < 16) continue;
      const cx = qx + shore.dx * (edge - 13);
      const cz = qz + shore.dz * (edge - 13);
      if (!legsOk(cx, cz)) continue;
      bQuayCrane(extra, cx, cz, bTerrain(cx, cz), shore.dx, shore.dz, cols[made % cols.length]);
      bBare.push({ x: cx, z: cz, r: 18 });
      made++;
    }
    look = { x: shore.x, z: shore.z };
    const yards = bSpots(lm.x, lm.z, 240, 16, 44, 15, (x, z) => dist2(x, z, lm.x, lm.z) > 20 * 20 && bClear(x, z, tx, tz, 8, 5.5, 5));
    for (const [x, z] of yards) {
      bContainers(extra, x, z, bTerrain(x, z), tx, tz, rnd);
      bBare.push({ x, z, r: 9 });
    }
  }
  const back = Math.hypot(look.x - lm.x, look.z - lm.z) || 1;
  const ux = (look.x - lm.x) / back;
  const uz = (look.z - lm.z) / back;
  return [{ x: lm.x - ux * 150 - uz * 60, y: y + 62, z: lm.z - uz * 150 + ux * 60, tx: look.x, ty: y + 14, tz: look.z }];
}

// ---------- Tanjung Uncang shipyards: a yard crane, and hulls on their berths under gantries ----------
function bMarkShipyard(lm, core, extra) {
  const m = BM;
  const y = bTerrain(lm.x, lm.z);
  // the sheds here all lie one way: the berths follow them
  let ax = 1;
  let az = 0;
  let best = 1e18;
  for (let i = 0; i < m.nb; i++) {
    if (m.bKind[i] !== 2) continue;
    const d = dist2((m.bBox[i * 4] + m.bBox[i * 4 + 2]) / 2, (m.bBox[i * 4 + 1] + m.bBox[i * 4 + 3]) / 2, lm.x, lm.z);
    if (d < best) {
      best = d;
      [ax, az] = bLongWall(i);
    }
  }
  const hit = {};
  let jx = ax;
  let jz = az;
  if (bNearRoad(lm.x, lm.z, 30, 7, hit)) {
    bEdgePoint(hit.e, hit.s, bEdgeAt);
    jx = bEdgeAt.dx;
    jz = bEdgeAt.dz;
  }
  bTowerCrane(core, lm.x, lm.z, y, jx, jz, 46, B_INK.yellow);
  const cols = [B_INK.hull, B_INK.rust, B_INK.blue];
  const berths = bSpots(lm.x, lm.z, 330, 24, 3, 70, (x, z) => dist2(x, z, lm.x, lm.z) > 40 * 40 && bClear(x, z, ax, az, 46, 17, 4));
  berths.forEach(([x, z], k) => {
    const by = bTerrain(x, z);
    bHull(extra, x, z, by, ax, az, 84, 15, cols[k % cols.length]);
    bGoliath(extra, x + ax * (k % 2 ? 14 : -10), z + az * (k % 2 ? 14 : -10), by, ax, az, 15, 34, k % 2 ? B_INK.blue : B_INK.red);
    for (const s of [-30, 0, 30]) bBare.push({ x: x + ax * s, z: z + az * s, r: 22 });
  });
  const aim = berths.length ? berths[0] : [lm.x, lm.z];
  const mx = (aim[0] + lm.x) / 2;
  const mz = (aim[1] + lm.z) / 2;
  return [{ x: mx - az * 170 - ax * 60, y: y + 52, z: mz + ax * 170 - az * 60, tx: mx, ty: y + 16, tz: mz }];
}

// ---------- standing them all ----------
const B_MARK_BUILD = { barelang: bMarkBarelang, welcome: bMarkWelcome, mosque: bMarkMosque, square: bMarkSquare, ferry: bMarkFerry, airport: bMarkAirport, port: bMarkPort, shipyard: bMarkShipyard };
function bBuildLandmarks() {
  for (const key in B_MARK_BUILD) {
    const lm = BM.landmarks[key];
    if (!lm || bMarks[key]) continue;
    const group = new T.Group();
    group.position.set(lm.x, 0, lm.z);
    const core = bBuf();
    const extra = bBuf();
    const shots = B_MARK_BUILD[key](lm, core, extra, group) || [];
    let coreMesh = shots.length && shots[shots.length - 1].isMesh ? shots.pop() : null;
    for (const b of [core, extra]) {
      for (let i = 0; i < b.p.length; i += 3) {
        b.p[i] -= lm.x;
        b.p[i + 2] -= lm.z;
      }
      const mesh = bMesh(b, bMarkMat, true);
      if (!mesh) continue;
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      group.add(mesh);
      if (b === core && !coreMesh) coreMesh = mesh;
    }
    bWorld.add(group);
    bMarks[key] = { group, core: coreMesh, shots };
  }
}
// where each landmark's model really stands, for the checks: the middle of its core part
function bLandmarkReport() {
  const out = {};
  const box = new T.Box3();
  for (const key in bMarks) {
    const mk = bMarks[key];
    const o = { name: BM.landmarks[key].name, x: mk.group.position.x, z: mk.group.position.z, shots: mk.shots };
    if (mk.core) {
      box.setFromObject(mk.core);
      o.cx = (box.min.x + box.max.x) / 2;
      o.cz = (box.min.z + box.max.z) / 2;
      o.size = [box.max.x - box.min.x, box.max.y - box.min.y, box.max.z - box.min.z];
    }
    out[key] = o;
  }
  return out;
}
if (BATAM) bBuildLandmarks();
