// =====================================================================
// NEON COAST - part 3d: Batam, the data. Only runs when the page is opened with #batam.
// The map block (part 00, written by tools/batam_import.py) is unpacked here into typed arrays: the road
// graph, the coast, land use, heights, district outlines and building footprints, all in metres with
// x east and z south of 1.085 N 104.0225 E. Nothing in this part draws anything.
// Map data (c) OpenStreetMap contributors, ODbL. Heights: SRTM.
// =====================================================================
const B_CHUNK = 256;              // m: the map is loaded in squares of this size (part 3e)
const B_CELL = 64;                // m: the grid that road and wall look-ups use

// zlib inflate (RFC 1950/1951), after Mark Adler's puff: small and fast enough for 1.2 MB once at the start
function bInflate(src, size) {
  const out = new Uint8Array(size);
  let pos = 2;                    // past the two zlib header bytes
  let bitBuf = 0;
  let bitCnt = 0;
  let op = 0;
  const bits = (n) => {
    while (bitCnt < n) {
      bitBuf |= src[pos++] << bitCnt;
      bitCnt += 8;
    }
    const v = bitBuf & ((1 << n) - 1);
    bitBuf >>>= n;
    bitCnt -= n;
    return v;
  };
  const table = (lengths, n) => {
    const count = new Uint16Array(16);
    const symbol = new Uint16Array(n);
    const offs = new Uint16Array(16);
    for (let i = 0; i < n; i++) count[lengths[i]]++;
    count[0] = 0;
    for (let i = 1; i < 16; i++) offs[i] = offs[i - 1] + count[i - 1];
    for (let i = 0; i < n; i++) {
      if (lengths[i]) symbol[offs[lengths[i]]++] = i;
    }
    return { count, symbol };
  };
  const decode = (h) => {
    const count = h.count;
    let code = 0;
    let first = 0;
    let index = 0;
    for (let len = 1; len < 16; len++) {
      if (bitCnt === 0) {
        bitBuf = src[pos++];
        bitCnt = 8;
      }
      code |= bitBuf & 1;
      bitBuf >>>= 1;
      bitCnt--;
      const c = count[len];
      if (code - c < first) return h.symbol[index + (code - first)];
      index += c;
      first += c;
      first <<= 1;
      code <<= 1;
    }
    throw new Error('Batam map block: bad code');
  };
  const LBASE = [3, 4, 5, 6, 7, 8, 9, 10, 11, 13, 15, 17, 19, 23, 27, 31, 35, 43, 51, 59, 67, 83, 99, 115, 131, 163, 195, 227, 258];
  const LEXT = [0, 0, 0, 0, 0, 0, 0, 0, 1, 1, 1, 1, 2, 2, 2, 2, 3, 3, 3, 3, 4, 4, 4, 4, 5, 5, 5, 5, 0];
  const DBASE = [1, 2, 3, 4, 5, 7, 9, 13, 17, 25, 33, 49, 65, 97, 129, 193, 257, 385, 513, 769, 1025, 1537, 2049, 3073, 4097, 6145, 8193, 12289, 16385, 24577];
  const DEXT = [0, 0, 0, 0, 1, 1, 2, 2, 3, 3, 4, 4, 5, 5, 6, 6, 7, 7, 8, 8, 9, 9, 10, 10, 11, 11, 12, 12, 13, 13];
  const ORDER = [16, 17, 18, 0, 8, 7, 9, 6, 10, 5, 11, 4, 12, 3, 13, 2, 14, 1, 15];
  const fixedLengths = new Uint8Array(288);
  for (let i = 0; i < 288; i++) fixedLengths[i] = i < 144 ? 8 : i < 256 ? 9 : i < 280 ? 7 : 8;
  let last = 0;
  while (!last) {
    last = bits(1);
    const type = bits(2);
    if (type === 0) {
      bitBuf = 0;
      bitCnt = 0;
      const len = src[pos] | (src[pos + 1] << 8);
      pos += 4;
      out.set(src.subarray(pos, pos + len), op);
      op += len;
      pos += len;
      continue;
    }
    if (type === 3) throw new Error('Batam map block: bad block');
    let lit;
    let dist;
    if (type === 1) {
      lit = table(fixedLengths, 288);
      dist = table(new Uint8Array(30).fill(5), 30);
    } else {
      const nlen = bits(5) + 257;
      const ndist = bits(5) + 1;
      const ncode = bits(4) + 4;
      const codeLengths = new Uint8Array(19);
      for (let i = 0; i < ncode; i++) codeLengths[ORDER[i]] = bits(3);
      const lencode = table(codeLengths, 19);
      const all = new Uint8Array(nlen + ndist);
      let i = 0;
      while (i < nlen + ndist) {
        const sym = decode(lencode);
        if (sym < 16) {
          all[i++] = sym;
          continue;
        }
        let prev = 0;
        let rep;
        if (sym === 16) {
          prev = all[i - 1];
          rep = 3 + bits(2);
        } else if (sym === 17) {
          rep = 3 + bits(3);
        } else {
          rep = 11 + bits(7);
        }
        while (rep--) all[i++] = prev;
      }
      lit = table(all.subarray(0, nlen), nlen);
      dist = table(all.subarray(nlen), ndist);
    }
    for (;;) {
      const sym = decode(lit);
      if (sym < 256) {
        out[op++] = sym;
      } else if (sym === 256) {
        break;
      } else {
        const s = sym - 257;
        const len = LBASE[s] + bits(LEXT[s]);
        const ds = decode(dist);
        const from = op - (DBASE[ds] + bits(DEXT[ds]));
        for (let k = 0; k < len; k++) out[op + k] = out[from + k];
        op += len;
      }
    }
  }
  if (op !== size) throw new Error('Batam map block: ' + op + ' bytes, expected ' + size);
  return out;
}

// road half-widths (m) when OpenStreetMap carries no lane count, by class: trunk, primary, secondary, tertiary,
// unclassified, residential, living street, service
const B_HALF_ONEWAY = [3.75, 3.75, 3.5, 3, 2.5, 2.5, 2.2, 2];
const B_HALF_TWOWAY = [7, 6.5, 5, 4, 3.25, 3, 2.5, 2.2];

function bLoad() {
  const text = atob(BATAM_PACK.data);
  const packed = new Uint8Array(text.length);
  for (let i = 0; i < text.length; i++) packed[i] = text.charCodeAt(i);
  const bytes = bInflate(packed, BATAM_PACK.size);
  BATAM_PACK.data = '';
  const headLen = bytes[0] | (bytes[1] << 8) | (bytes[2] << 16) | (bytes[3] << 24);
  const head = JSON.parse(new TextDecoder().decode(bytes.subarray(4, 4 + headLen)));
  const body = 4 + headLen;
  // a reader over one section: u = unsigned varint, s = signed (zigzag), b = one byte
  const readFrom = (src, from, length) => {
    let p = from;
    const end = p + length;
    const u = () => {
      let v = 0;
      let shift = 0;
      for (;;) {
        const byte = src[p++];
        v += (byte & 127) * Math.pow(2, shift);
        if (byte < 128) return v;
        shift += 7;
      }
    };
    return {
      u,
      s() {
        const v = u();
        return v % 2 ? -(v + 1) / 2 : v / 2;
      },
      b: () => src[p++],
      more: () => p < end,
    };
  };
  const read = (name) => readFrom(bytes, body + head.sections[name][0], head.sections[name][1]);
  const m = { head, X0: head.x0, Z0: head.z0, X1: head.x1, Z1: head.z1 };
  m.COLS = Math.ceil((m.X1 - m.X0) / B_CHUNK);
  m.ROWS = Math.ceil((m.Z1 - m.Z0) / B_CHUNK);
  m.GW = Math.ceil((m.X1 - m.X0) / B_CELL);
  m.GH = Math.ceil((m.Z1 - m.Z0) / B_CELL);

  // ----- roads: nodes, then edges A -> B with the points between -----
  const nn = head.roads.nodes;
  const ne = head.roads.edges;
  const nqx = new Int32Array(nn);
  const nqz = new Int32Array(nn);
  m.nn = nn;
  m.ne = ne;
  m.nx = new Float32Array(nn);
  m.nz = new Float32Array(nn);
  let r = read('roadNodes');
  let qx = 0;
  let qz = 0;
  for (let i = 0; i < nn; i++) {
    qx += r.s();
    qz += r.s();
    nqx[i] = qx;
    nqz[i] = qz;
    m.nx[i] = m.X0 + qx * 0.5;
    m.nz[i] = m.Z0 + qz * 0.5;
  }
  m.ea = new Int32Array(ne);
  m.eb = new Int32Array(ne);
  m.ef = new Uint8Array(ne);        // class | one way << 3 | bridge << 4 | lanes << 5
  m.en = new Uint16Array(ne);       // road name, 0 for none
  m.eo = new Uint32Array(ne + 1);   // first point of each edge in px, pz, ps
  m.eLen = new Float32Array(ne);
  m.eHalf = new Float32Array(ne);
  const total = 2 * ne + head.roads.inner;
  m.px = new Float32Array(total);
  m.pz = new Float32Array(total);
  m.ps = new Float32Array(total);   // metres from A along the edge
  const ra = read('roadA');
  const rb = read('roadB');
  const rf = read('roadFlag');
  const rn = read('roadName');
  const rc = read('roadCount');
  const ri = read('roadInner');
  let a = 0;
  let at = 0;
  for (let e = 0; e < ne; e++) {
    a += ra.u();
    const b = a + rb.s();
    const flag = rf.b();
    m.ea[e] = a;
    m.eb[e] = b;
    m.ef[e] = flag;
    m.en[e] = rn.u();
    m.eo[e] = at;
    m.px[at] = m.nx[a];
    m.pz[at] = m.nz[a];
    m.ps[at++] = 0;
    let x = nqx[a];
    let z = nqz[a];
    let len = 0;
    for (let k = rc.u(); k > 0; k--) {
      x += ri.s();
      z += ri.s();
      m.px[at] = m.X0 + x * 0.5;
      m.pz[at] = m.Z0 + z * 0.5;
      len += Math.hypot(m.px[at] - m.px[at - 1], m.pz[at] - m.pz[at - 1]);
      m.ps[at++] = len;
    }
    m.px[at] = m.nx[b];
    m.pz[at] = m.nz[b];
    len += Math.hypot(m.px[at] - m.px[at - 1], m.pz[at] - m.pz[at - 1]);
    m.ps[at++] = len;
    m.eLen[e] = len;
    const cls = flag & 7;
    const oneway = (flag >> 3) & 1;
    const lanes = flag >> 5;
    m.eHalf[e] = lanes ? clamp(lanes * 1.7 + 0.3, 2, 9) : oneway ? B_HALF_ONEWAY[cls] : B_HALF_TWOWAY[cls];
  }
  m.eo[ne] = at;

  // which edges meet at each node: value = edge * 2 + (1 when the node is the B end)
  m.incStart = new Uint32Array(nn + 1);
  for (let e = 0; e < ne; e++) {
    m.incStart[m.ea[e] + 1]++;
    m.incStart[m.eb[e] + 1]++;
  }
  for (let i = 0; i < nn; i++) m.incStart[i + 1] += m.incStart[i];
  m.inc = new Int32Array(2 * ne);
  const fill = m.incStart.slice(0, nn);
  for (let e = 0; e < ne; e++) {
    m.inc[fill[m.ea[e]]++] = e * 2;
    m.inc[fill[m.eb[e]]++] = e * 2 + 1;
  }

  // every edge listed in each 64 m cell and each 256 m chunk it comes within 12 m of
  const stamp = (size, w, h, pad) => {
    const seen = new Int32Array(w * h).fill(-1);
    const start = new Uint32Array(w * h + 1);
    let list = null;
    for (let pass = 0; pass < 2; pass++) {
      if (pass) {
        for (let c = 0; c < w * h; c++) start[c + 1] += start[c];
        list = new Int32Array(start[w * h]);
        seen.fill(-1);
      }
      const put = pass ? start.slice(0, w * h) : null;
      for (let e = 0; e < ne; e++) {
        for (let i = m.eo[e]; i < m.eo[e + 1] - 1; i++) {
          const c0 = clamp(Math.floor((Math.min(m.px[i], m.px[i + 1]) - pad - m.X0) / size), 0, w - 1);
          const c1 = clamp(Math.floor((Math.max(m.px[i], m.px[i + 1]) + pad - m.X0) / size), 0, w - 1);
          const r0 = clamp(Math.floor((Math.min(m.pz[i], m.pz[i + 1]) - pad - m.Z0) / size), 0, h - 1);
          const r1 = clamp(Math.floor((Math.max(m.pz[i], m.pz[i + 1]) + pad - m.Z0) / size), 0, h - 1);
          for (let row = r0; row <= r1; row++) {
            for (let col = c0; col <= c1; col++) {
              const c = row * w + col;
              if (seen[c] === e) continue;
              seen[c] = e;
              if (pass) list[put[c]++] = e;
              else start[c + 1]++;
            }
          }
        }
      }
    }
    return [start, list];
  };
  [m.cellStart, m.cellList] = stamp(B_CELL, m.GW, m.GH, 12);
  [m.chunkStart, m.chunkList] = stamp(B_CHUNK, m.COLS, m.ROWS, 12);
  m.cellBridge = new Uint8Array(m.GW * m.GH);
  for (let c = 0; c < m.GW * m.GH; c++) {
    for (let k = m.cellStart[c]; k < m.cellStart[c + 1]; k++) {
      if (m.ef[m.cellList[k]] & 16) m.cellBridge[c] = 1;
    }
  }

  // ----- heights: metres above the sea every 60 m, 0 on the sea -----
  m.hc = head.heights.cols;
  m.hr = head.heights.rows;
  m.hStep = head.heights.step;
  m.H = new Float32Array(m.hc * m.hr);
  r = read('heights');
  let first = 0;
  for (let row = 0; row < m.hr; row++) {
    first += r.s();
    let v = first;
    m.H[row * m.hc] = v * head.heights.unit;
    for (let col = 1; col < m.hc; col++) {
      v += r.s();
      m.H[row * m.hc + col] = v * head.heights.unit;
    }
  }

  // ----- outlines in whole metres: coast rings, land use, districts -----
  const ring = (rd) => {
    const n = rd.u();
    const pts = new Float32Array(n * 2);
    let x = 0;
    let z = 0;
    const o = { pts, x0: 1e9, z0: 1e9, x1: -1e9, z1: -1e9 };
    for (let i = 0; i < n; i++) {
      x += rd.s();
      z += rd.s();
      const wx = m.X0 + x;
      const wz = m.Z0 + z;
      pts[i * 2] = wx;
      pts[i * 2 + 1] = wz;
      o.x0 = Math.min(o.x0, wx);
      o.x1 = Math.max(o.x1, wx);
      o.z0 = Math.min(o.z0, wz);
      o.z1 = Math.max(o.z1, wz);
    }
    return o;
  };
  m.coast = [];
  r = read('coast');
  while (r.more()) {
    const hole = r.b();
    m.coast.push(Object.assign(ring(r), { hole }));
  }
  m.land = [];
  r = read('land');
  while (r.more()) {
    const code = r.b();
    m.land.push(Object.assign(ring(r), { code }));
  }
  m.districts = [];
  r = read('districts');
  while (r.more()) {
    const name = r.u();
    m.districts.push(Object.assign(ring(r), { name }));
  }

  // ----- buildings: every footprint as a ring of points, anticlockwise seen from above with north up -----
  // The bigger build carries the buildings OpenStreetMap does not have (tools/batam_houses.py), in the same seven
  // streams. They come after the map's own, so a building's number is the same in both builds.
  const more = typeof BATAM_HOUSES !== 'undefined' ? BATAM_HOUSES : null;
  const nbOwn = head.buildings.count;
  const nb = nbOwn + (more ? more.count : 0);
  m.nb = nb;
  m.nbOwn = nbOwn;
  m.bo = new Uint32Array(nb + 1);
  m.bx = new Float32Array((head.buildings.rects + (more ? more.rects : 0)) * 4 + head.buildings.polyPoints + (more ? more.polyPoints : 0));
  m.bz = new Float32Array(m.bx.length);
  m.bKind = new Uint8Array(nb);
  m.bFloors = new Uint8Array(nb);
  m.bBox = new Float32Array(nb * 4);
  let rh = read('bHead');
  let rx = read('bX');
  let rz = read('bZ');
  let rs = read('bSide');
  let rang = read('bAngle');
  let rk = read('bKind');
  let rp = read('bPoly');
  let fx = 0;
  let fz = 0;
  let step = 0;
  at = 0;
  for (let i = 0; i < nb; i++) {
    if (i === nbOwn) {
      const moreText = atob(more.data);
      const morePacked = new Uint8Array(moreText.length);
      for (let k = 0; k < moreText.length; k++) morePacked[k] = moreText.charCodeAt(k);
      const moreBytes = bInflate(morePacked, more.size);
      more.data = '';
      let from = 0;
      const stream = more.sections.map((length) => {
        const reader = readFrom(moreBytes, from, length);
        from += length;
        return reader;
      });
      [rh, rx, rz, rs, rang, rk, rp] = stream;
      fx = 0;
      fz = 0;
      step = 0;
    }
    fx += rx.s();
    fz += rz.s();
    const kind = rk.b();
    m.bKind[i] = kind & 7;
    m.bFloors[i] = (kind >> 3) + 1;
    m.bo[i] = at;
    const count = rh.u();
    const cx = m.X0 + fx * 0.25;
    const cz = m.Z0 + fz * 0.25;
    if (count === 0) {
      const sa = rs.u() * 0.25;       // half of each side (the sides are stored in half metres)
      const sb = rs.u() * 0.25;
      step = (step + rang.b()) & 255;
      const ang = (step / 256) * (Math.PI / 2);
      const dx = Math.cos(ang);
      const dz = -Math.sin(ang);
      const ox = -Math.sin(ang);
      const oz = -Math.cos(ang);
      const corners = [[-1, -1], [1, -1], [1, 1], [-1, 1]];
      for (const [u, v] of corners) {
        m.bx[at] = cx + dx * sa * u + ox * sb * v;
        m.bz[at++] = cz + dz * sa * u + oz * sb * v;
      }
    } else {
      let x = fx;
      let z = fz;
      m.bx[at] = cx;
      m.bz[at++] = cz;
      for (let k = 1; k < count; k++) {
        x += rp.s();
        z += rp.s();
        m.bx[at] = m.X0 + x * 0.25;
        m.bz[at++] = m.Z0 + z * 0.25;
      }
    }
    let x0 = 1e9;
    let z0 = 1e9;
    let x1 = -1e9;
    let z1 = -1e9;
    for (let k = m.bo[i]; k < at; k++) {
      x0 = Math.min(x0, m.bx[k]);
      x1 = Math.max(x1, m.bx[k]);
      z0 = Math.min(z0, m.bz[k]);
      z1 = Math.max(z1, m.bz[k]);
    }
    m.bBox.set([x0, z0, x1, z1], i * 4);
    // The packed footprint across both carriageways of Engku Putri Timur has no ground clearance data.
    // Treat just this span as overhead (the canopy rule), not as a shop across Ferry Lights gate 3.
    // Match the map bounds rather than a building number: the importer can reorder buildings.
    if (m.bKind[i] === 3 && at - m.bo[i] === 7 &&
        Math.abs(x0 - 3773.8) < 0.5 && Math.abs(z0 + 4919.2) < 0.5 &&
        Math.abs(x1 - 3846.1) < 0.5 && Math.abs(z1 + 4892.5) < 0.5) {
      m.ferryLink = i;
      m.bKind[i] = 7;
    }
  }
  m.bo[nb] = at;
  // The bigger build may carry a height for each building (tools/batam_heights.py: Google's Open Buildings 2.5D
  // Temporal, an estimate from pictures, in half metres, 0 where there is none). Where there is one the building
  // is that high and its floors are counted from it; where there is none the guess by kind stays.
  m.bH = null;
  m.nbHigh = 0;
  const high = typeof BATAM_HEIGHTS !== 'undefined' ? BATAM_HEIGHTS : null;
  if (high && high.count === nb) {
    const highText = atob(high.data);
    const highPacked = new Uint8Array(highText.length);
    for (let k = 0; k < highText.length; k++) highPacked[k] = highText.charCodeAt(k);
    m.bH = bInflate(highPacked, nb);
    m.bHUnit = high.unit;
    high.data = '';
    for (let i = 0; i < nb; i++) {
      if (!m.bH[i]) continue;
      m.nbHigh++;
      const kind = m.bKind[i];
      const floors = Math.round((m.bH[i] * high.unit - (kind === 2 ? 2.5 : 0.4)) / B_FLOOR_H[kind]);
      m.bFloors[i] = Math.max(1, Math.min(32, floors));
    }
  }
  // buildings by the chunk their middle is in (drawing), and by every 64 m cell they touch (walls)
  const group = (size, w, h, whole) => {
    const start = new Uint32Array(w * h + 1);
    let list = null;
    for (let pass = 0; pass < 2; pass++) {
      if (pass) {
        for (let c = 0; c < w * h; c++) start[c + 1] += start[c];
        list = new Int32Array(start[w * h]);
      }
      const put = pass ? start.slice(0, w * h) : null;
      for (let i = 0; i < nb; i++) {
        const x0 = m.bBox[i * 4];
        const z0 = m.bBox[i * 4 + 1];
        const x1 = m.bBox[i * 4 + 2];
        const z1 = m.bBox[i * 4 + 3];
        const c0 = clamp(Math.floor(((whole ? x0 : (x0 + x1) / 2) - m.X0) / size), 0, w - 1);
        const c1 = whole ? clamp(Math.floor((x1 - m.X0) / size), 0, w - 1) : c0;
        const r0 = clamp(Math.floor(((whole ? z0 : (z0 + z1) / 2) - m.Z0) / size), 0, h - 1);
        const r1 = whole ? clamp(Math.floor((z1 - m.Z0) / size), 0, h - 1) : r0;
        for (let row = r0; row <= r1; row++) {
          for (let col = c0; col <= c1; col++) {
            if (pass) list[put[row * w + col]++] = i;
            else start[row * w + col + 1]++;
          }
        }
      }
    }
    return [start, list];
  };
  [m.bChunkStart, m.bChunkList] = group(B_CHUNK, m.COLS, m.ROWS, false);
  [m.bCellStart, m.bCellList] = group(B_CELL, m.GW, m.GH, true);

  m.landmarks = {};
  for (const mark of head.landmarks) m.landmarks[mark.key] = mark;
  return m;
}

// floor height by kind: house, ruko (shophouse), shed, block, tower, mosque, civic, canopy (above bLoad: it counts floors from a height)
const B_FLOOR_H = [3.1, 3.6, 4.5, 3.6, 3.4, 4.2, 3.8, 4.5];
const BM = BATAM ? bLoad() : null;

// ---------- questions the rest of the game asks the map ----------
// height of the land from the 60 m survey grid, smoothed between its points (0 on the sea)
function bHeight(x, z) {
  const m = BM;
  const u = clamp((x - m.X0) / m.hStep, 0, m.hc - 1.001);
  const v = clamp((z - m.Z0) / m.hStep, 0, m.hr - 1.001);
  const c = Math.floor(u);
  const r = Math.floor(v);
  const fu = u - c;
  const fv = v - r;
  const k = r * m.hc + c;
  return lerp(lerp(m.H[k], m.H[k + 1], fu), lerp(m.H[k + m.hc], m.H[k + m.hc + 1], fu), fv);
}

const bCellOf = (x, z) => {
  const col = Math.floor((x - BM.X0) / B_CELL);
  const row = Math.floor((z - BM.Z0) / B_CELL);
  return col < 0 || row < 0 || col >= BM.GW || row >= BM.GH ? -1 : row * BM.GW + col;
};

// The nearest road within maxD metres, of class maxCls or better. Fills `out`: e (edge, -1 for none),
// i (index of the point the piece starts at), t (0..1 along that piece), s (metres from A), d, x, z.
const bRoadHit = { e: -1, i: 0, t: 0, s: 0, d: 0, x: 0, z: 0 };
function bNearRoad(x, z, maxD, maxCls, out) {
  const m = BM;
  out = out || bRoadHit;
  out.e = -1;
  let best = maxD * maxD;
  const c0 = clamp(Math.floor((x - maxD - m.X0) / B_CELL), 0, m.GW - 1);
  const c1 = clamp(Math.floor((x + maxD - m.X0) / B_CELL), 0, m.GW - 1);
  const r0 = clamp(Math.floor((z - maxD - m.Z0) / B_CELL), 0, m.GH - 1);
  const r1 = clamp(Math.floor((z + maxD - m.Z0) / B_CELL), 0, m.GH - 1);
  const limit = maxCls === undefined ? 7 : maxCls;
  for (let row = r0; row <= r1; row++) {
    for (let col = c0; col <= c1; col++) {
      const c = row * m.GW + col;
      for (let k = m.cellStart[c]; k < m.cellStart[c + 1]; k++) {
        const e = m.cellList[k];
        if ((m.ef[e] & 7) > limit) continue;
        for (let i = m.eo[e]; i < m.eo[e + 1] - 1; i++) {
          const ax = m.px[i];
          const az = m.pz[i];
          const dx = m.px[i + 1] - ax;
          const dz = m.pz[i + 1] - az;
          const len2 = dx * dx + dz * dz;
          const t = len2 > 0 ? clamp(((x - ax) * dx + (z - az) * dz) / len2, 0, 1) : 0;
          const qx = ax + dx * t;
          const qz = az + dz * t;
          const d2 = (x - qx) * (x - qx) + (z - qz) * (z - qz);
          if (d2 >= best) continue;
          best = d2;
          out.e = e;
          out.i = i;
          out.t = t;
          out.x = qx;
          out.z = qz;
        }
      }
    }
  }
  if (out.e < 0) return false;
  out.d = Math.sqrt(best);
  out.s = lerp(m.ps[out.i], m.ps[out.i + 1], out.t);
  return true;
}

// is this spot on the tarmac (or within `extra` metres of it)? One cell is enough: edges are listed 12 m wide
function bOnRoad(x, z, extra) {
  const m = BM;
  const c = bCellOf(x, z);
  if (c < 0) return false;
  for (let k = m.cellStart[c]; k < m.cellStart[c + 1]; k++) {
    const e = m.cellList[k];
    const reach = m.eHalf[e] + extra;
    for (let i = m.eo[e]; i < m.eo[e + 1] - 1; i++) {
      const ax = m.px[i];
      const az = m.pz[i];
      const dx = m.px[i + 1] - ax;
      const dz = m.pz[i + 1] - az;
      const len2 = dx * dx + dz * dz;
      const t = len2 > 0 ? clamp(((x - ax) * dx + (z - az) * dz) / len2, 0, 1) : 0;
      const qx = ax + dx * t - x;
      const qz = az + dz * t - z;
      if (qx * qx + qz * qz < reach * reach) return true;
    }
  }
  return false;
}

// the point `s` metres from A along an edge, and the way the road runs there (out: x, z, dx, dz, i)
const bEdgeAt = { x: 0, z: 0, dx: 0, dz: 1, i: 0 };
function bEdgePoint(e, s, out) {
  const m = BM;
  out = out || bEdgeAt;
  let i = m.eo[e];
  const end = m.eo[e + 1] - 2;
  while (i < end && m.ps[i + 1] < s) i++;
  const span = m.ps[i + 1] - m.ps[i] || 1;
  const t = clamp((s - m.ps[i]) / span, 0, 1);
  const dx = m.px[i + 1] - m.px[i];
  const dz = m.pz[i + 1] - m.pz[i];
  const len = Math.hypot(dx, dz) || 1;
  out.x = m.px[i] + dx * t;
  out.z = m.pz[i] + dz * t;
  out.dx = dx / len;
  out.dz = dz / len;
  out.i = i;
  return out;
}

function bInRing(pts, x, z) {
  let inside = false;
  const n = pts.length;
  for (let i = 0, j = n - 2; i < n; j = i, i += 2) {
    const zi = pts[i + 1];
    const zj = pts[j + 1];
    if ((zi > z) !== (zj > z) && x < ((pts[j] - pts[i]) * (z - zi)) / (zj - zi) + pts[i]) inside = !inside;
  }
  return inside;
}

// kelurahan and kecamatan (ward and district) of a spot, from the administrative outlines
const bZoneMemo = { key: '', name: '' };
function bDistrictAt(x, z) {
  const key = Math.round(x / 24) + ',' + Math.round(z / 24);
  if (key === bZoneMemo.key) return bZoneMemo.name;
  bZoneMemo.key = key;
  bZoneMemo.name = '';
  for (const d of BM.districts) {
    if (x < d.x0 || x > d.x1 || z < d.z0 || z > d.z1 || !bInRing(d.pts, x, z)) continue;
    const [ward, district] = BM.head.districtNames[d.name];
    bZoneMemo.name = ward === district ? ward : ward + ' \u00b7 ' + district;
    break;
  }
  return bZoneMemo.name;
}

// the building a spot is inside, or -1 (canopies have no walls)
function bBuildingAt(x, z) {
  const m = BM;
  const c = bCellOf(x, z);
  if (c < 0) return -1;
  for (let k = m.bCellStart[c]; k < m.bCellStart[c + 1]; k++) {
    const i = m.bCellList[k];
    if (m.bKind[i] === 7 || x < m.bBox[i * 4] || x > m.bBox[i * 4 + 2] || z < m.bBox[i * 4 + 1] || z > m.bBox[i * 4 + 3]) continue;
    bSetBack(i);
    let inside = false;
    for (let a = m.bo[i], b = m.bo[i + 1] - 1; a < m.bo[i + 1]; b = a++) {
      if ((m.bz[a] > z) !== (m.bz[b] > z) && x < ((m.bx[b] - m.bx[a]) * (z - m.bz[a])) / (m.bz[b] - m.bz[a]) + m.bx[a]) inside = !inside;
    }
    if (inside) return i;
  }
  return -1;
}

// ---------- a building that stands in a road ----------
// OpenStreetMap gives a road as a line and a house as an outline, and the game draws the line 5 to 14 m wide. In
// the lanes of the housing estates about one building in four then stands in the tarmac, by under a metre up to
// 3 m: a wall on the road, and the traffic that kept its lane drove into it (run 20: the knocks "with nothing on
// wheels within 9 m" were two such houses, the same two on every trip). The road wins. The first time a building
// is drawn or touched, each corner that stands in a road or within B_SETBACK.gap of it is drawn back to the kerb,
// straight away from the middle of the road. Left as mapped: a corner more than B_SETBACK.most inside (the building
// lies across the road), and a building that would lose more than half its ground or turn inside out.
const B_SETBACK = { gap: 0.3, most: 3.6, keep: 0.5, reach: 11, passes: 2 };
const bSetBacks = { seen: 0, drawn: 0, left: 0 };
const bSetBackHit = {};
let bSetBackDone = null;               // per building: 0 not looked at, 1 as mapped, 2 drawn back, 3 left in the road
const bSetBackArea = (a, n) => {
  let sum = 0;
  for (let k = 0; k < n; k++) {
    const q = a + ((k + 1) % n);
    sum += BM.bx[a + k] * BM.bz[q] - BM.bx[q] * BM.bz[a + k];
  }
  return sum / 2;
};
function bSetBack(i) {
  const m = BM;
  if (!bSetBackDone) bSetBackDone = new Uint8Array(m.bo.length);
  if (bSetBackDone[i]) return;
  bSetBackDone[i] = 1;
  if (m.bKind[i] === 7) return;                      // a canopy has no walls
  bSetBacks.seen++;
  const a = m.bo[i];
  const n = m.bo[i + 1] - a;
  let was = null;
  let stuck = false;
  for (let pass = 0; pass < B_SETBACK.passes; pass++) {
    let moved = false;
    for (let k = a; k < a + n; k++) {
      if (!bNearRoad(m.bx[k], m.bz[k], B_SETBACK.reach, 7, bSetBackHit) || (m.ef[bSetBackHit.e] & 16)) continue;   // a bridge passes over
      const kerb = m.eHalf[bSetBackHit.e] + B_SETBACK.gap;
      if (bSetBackHit.d >= kerb - 0.02) continue;
      if (kerb - bSetBackHit.d > B_SETBACK.most || bSetBackHit.d < 0.05) {
        stuck = true;
        continue;
      }
      if (!was) was = [Array.from(m.bx.subarray(a, a + n)), Array.from(m.bz.subarray(a, a + n)), bSetBackArea(a, n)];
      // inside the box the building had: the grid of walls lists it by that box
      m.bx[k] = clamp(bSetBackHit.x + ((m.bx[k] - bSetBackHit.x) / bSetBackHit.d) * kerb, m.bBox[i * 4], m.bBox[i * 4 + 2]);
      m.bz[k] = clamp(bSetBackHit.z + ((m.bz[k] - bSetBackHit.z) / bSetBackHit.d) * kerb, m.bBox[i * 4 + 1], m.bBox[i * 4 + 3]);
      moved = true;
    }
    if (!moved) break;
  }
  if (was) {
    const now = bSetBackArea(a, n);
    let bent = false;                                 // four corners stay a shape without a dent: its roof is two triangles
    if (n === 4) {
      for (let k = 0; k < 4 && !bent; k++) {
        const p = a + k;
        const q = a + ((k + 1) % 4);
        const r = a + ((k + 2) % 4);
        bent = ((m.bx[q] - m.bx[p]) * (m.bz[r] - m.bz[q]) - (m.bz[q] - m.bz[p]) * (m.bx[r] - m.bx[q])) * was[2] < 0;
      }
    }
    if (bent || now * was[2] <= 0 || Math.abs(now) < Math.abs(was[2]) * B_SETBACK.keep) {
      for (let k = 0; k < n; k++) {
        m.bx[a + k] = was[0][k];
        m.bz[a + k] = was[1][k];
      }
      stuck = true;
    } else {
      bSetBackDone[i] = 2;
      bSetBacks.drawn++;
    }
  }
  if (stuck && bSetBackDone[i] !== 2) {
    bSetBackDone[i] = 3;
    bSetBacks.left++;
  }
}

// the building with a wall within r metres of a spot (or that the spot is inside), -1 for none: no canopies
function bWallNear(x, z, r) {
  const m = BM;
  const c0 = clamp(Math.floor((x - r - m.X0) / B_CELL), 0, m.GW - 1);
  const c1 = clamp(Math.floor((x + r - m.X0) / B_CELL), 0, m.GW - 1);
  const r0 = clamp(Math.floor((z - r - m.Z0) / B_CELL), 0, m.GH - 1);
  const r1 = clamp(Math.floor((z + r - m.Z0) / B_CELL), 0, m.GH - 1);
  for (let row = r0; row <= r1; row++) {
    for (let col = c0; col <= c1; col++) {
      const c = row * m.GW + col;
      for (let k = m.bCellStart[c]; k < m.bCellStart[c + 1]; k++) {
        const i = m.bCellList[k];
        if (m.bKind[i] === 7 || x + r < m.bBox[i * 4] || x - r > m.bBox[i * 4 + 2] || z + r < m.bBox[i * 4 + 1] || z - r > m.bBox[i * 4 + 3]) continue;
        bSetBack(i);
        let inside = false;
        let best = r * r;
        for (let a = m.bo[i], b = m.bo[i + 1] - 1; a < m.bo[i + 1]; b = a++) {
          const dx = m.bx[b] - m.bx[a];
          const dz = m.bz[b] - m.bz[a];
          if ((m.bz[a] > z) !== (m.bz[b] > z) && x < (dx * (z - m.bz[a])) / dz + m.bx[a]) inside = !inside;
          const len2 = dx * dx + dz * dz;
          const t = len2 > 0 ? clamp(((x - m.bx[a]) * dx + (z - m.bz[a]) * dz) / len2, 0, 1) : 0;
          best = Math.min(best, (x - m.bx[a] - dx * t) ** 2 + (z - m.bz[a] - dz * t) ** 2);
        }
        if (inside || best < r * r) return i;
      }
    }
  }
  return -1;
}

const bBuildingHeight = (i) => (BM.bH && BM.bH[i]
  ? BM.bH[i] * BM.bHUnit
  : BM.bFloors[i] * B_FLOOR_H[BM.bKind[i]] + (BM.bKind[i] === 2 ? 2.5 : 0.4));
