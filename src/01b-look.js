// =====================================================================
// NEON COAST - part 1b: the look test (only with ?look=1 in the address)
// One district, the beach blocks of the first job's drive, built at a higher level of detail:
// hotel fronts with real depth (piers, reveals, eyebrows, balconies, shopfronts, signs), physically
// based materials lit by the sky, a wet road that mirrors the street, and a film grade on the picture.
// Everything is still made by code, in the one file.
// =====================================================================
const LK = {
  T: 0.4,                         // how far the new wall stands in front of the old one (m): the depth of a window reveal
  stucco: [], trim: [], dark: [], awnings: [], neon: [], bulbs: [], pools: [], spots: [],
  glass: [[], [], [], [], []],    // window panes: unlit, and four kinds of lit room
  shop: [[], [], [], [], []],     // shopfront panes: four kinds of shop, and a door
  signs: [],                      // {text, kind, x, y, z, w, h, rot, color}
  pots: [],
  night: 0,
};
const lookRand = seeded(9051);
const LOOK_WHITE = new T.Color('#cfc6b6');
const LOOK_ROOF = new T.Color('#4a4b55');
const LOOK_METAL = new T.Color('#23252c');
const LOOK_ACCENTS = ['#2fb7b0', '#ff6f91', '#f2a541', '#6f7ff0', '#ef6b4a', '#35a7d8'].map((hex) => new T.Color(hex));
const LOOK_NEON = ['#ff3fa4', '#3fe0ff', '#ffb03f', '#b56bff', '#57ff9a', '#ff5a4f'].map((hex) => new T.Color(hex));
const LOOK_HOTELS = ['MIRAMAR', 'CORAL', 'TIDES', 'SOLANA', 'PALOMA', 'AZURE', 'FLAMINGO', 'MARLIN', 'CABANA', 'LIDO', 'RIVIERA', 'OASIS'];
const LOOK_SHOPS = [
  // name, kind of shopfront pane, colour of the light it throws on the pavement
  ['CAFE BRISA', 0, '#ffc98a'], ['GELATO', 1, '#ffb0d0'], ['KITE & SURF', 2, '#8fe8ea'], ['LUNA BAR', 3, '#c79bff'],
  ['SUNSET GRILL', 0, '#ffb873'], ['BOARD SHOP', 2, '#9fe6d8'], ['VINYL', 3, '#ff9fd0'], ['BAKERY', 0, '#ffd9a0'],
  ['TIKI', 3, '#ffa86b'], ['SWIM', 1, '#a8dcff'], ['NOODLES', 0, '#ffcf8f'], ['ARCADE', 3, '#9fb0ff'],
];

// A wall seen from outside: u runs along it, d is the distance out of it, y is up.
function lookFace(b, f) {
  const alongX = f >= 2;                                  // 0: -x wall, 1: +x wall, 2: -z wall, 3: +z wall
  const sign = f === 0 || f === 2 ? -1 : 1;
  const plane = f === 0 ? b.x0 : f === 1 ? b.x1 : f === 2 ? b.z0 : b.z1;
  const start = alongX ? b.x0 : b.z0;
  const rot = [-Math.PI / 2, Math.PI / 2, Math.PI, 0][f];
  const at = (u, d) => (alongX ? [start + u, plane + sign * d] : [plane + sign * d, start + u]);
  return {
    f, alongX, sign, rot, at,
    len: alongX ? b.x1 - b.x0 : b.z1 - b.z0,
    box(list, u0, u1, y0, y1, d0, d1, color, more) {
      const [x, z] = at((u0 + u1) / 2, (d0 + d1) / 2);
      const item = { x, y: (y0 + y1) / 2, z, sx: alongX ? u1 - u0 : d1 - d0, sy: y1 - y0, sz: alongX ? d1 - d0 : u1 - u0, color };
      list.push(more ? Object.assign(item, more) : item);
      return item;
    },
    pane(list, u0, u1, y0, y1, d, more) {
      const [x, z] = at((u0 + u1) / 2, d);
      const item = { x, y: (y0 + y1) / 2, z, w: u1 - u0, h: y1 - y0, rot };
      list.push(more ? Object.assign(item, more) : item);
      return item;
    },
  };
}

function lookBuilding(b, index) {
  const T0 = LK.T;
  const rnd = lookRand;
  // the block's own paint, a shade deeper: sky-lit plaster at full pastel strength glows like a lamp
  const wall = new T.Color(b.col[0], b.col[1], b.col[2]).multiplyScalar(0.8);
  const paint = wall.getHSL({});
  wall.setHSL(paint.h, Math.min(1, paint.s * 1.4), paint.l);
  const foot = wall.clone().multiplyScalar(0.55);
  const accent = LOOK_ACCENTS[(index * 5 + 2) % LOOK_ACCENTS.length];
  const neon = LOOK_NEON[(index * 7 + 1) % LOOK_NEON.length];
  const G = b.h >= 10 ? SHOP_H : 3.3;                     // height of the ground floor
  const rows = Math.max(1, Math.round((b.h - G) / 3.4));
  const fh = (b.h - G) / rows;
  const top = b.h + 0.9;                                  // top of the parapet
  const style = b.h < 10 ? 2 : index % 3;                 // 0: pylon hotel, 1: balcony hotel, 2: streamline block
  const near = WALK + 7;
  const street = [b.x0 - b.block.x0 < near, b.block.x1 - b.x1 < near, b.z0 - b.block.z0 < near, b.block.z1 - b.z1 < near];
  // the front is the street wall that looks at the sea, or else the longest street wall
  const wallLen = (f) => (f < 2 ? b.z1 - b.z0 : b.x1 - b.x0);
  let front = street[1] ? 1 : -1;
  for (let f = 0; f < 4 && !street[1]; f++) {
    if (street[f] && (front < 0 || wallLen(f) > wallLen(front))) front = f;
  }
  const hotel = LOOK_HOTELS[index % LOOK_HOTELS.length];

  // the core: what is behind the glass, and the roof deck
  LK.dark.push({ x: (b.x0 + b.x1) / 2, y: b.h / 2, z: (b.z0 + b.z1) / 2, sx: b.x1 - b.x0, sy: b.h, sz: b.z1 - b.z0, color: LOOK_ROOF });
  // four corner posts close the skin where two walls meet
  for (const cx of [b.x0 - T0 / 2, b.x1 + T0 / 2]) {
    for (const cz of [b.z0 - T0 / 2, b.z1 + T0 / 2]) LK.stucco.push({ x: cx, y: top / 2, z: cz, sx: T0, sy: top, sz: T0, color: wall });
  }
  // roof clutter: an air handler or two and a stair head
  const units = 1 + Math.floor(rnd() * 3);
  for (let k = 0; k < units; k++) {
    const sx = 1.6 + rnd() * 2.4;
    const sz = 1.6 + rnd() * 2.4;
    if (b.x1 - b.x0 < sx + 6 || b.z1 - b.z0 < sz + 6) continue;
    LK.stucco.push({ x: b.x0 + 3 + sx / 2 + rnd() * (b.x1 - b.x0 - sx - 6), y: b.h + 0.7, z: b.z0 + 3 + sz / 2 + rnd() * (b.z1 - b.z0 - sz - 6),
      sx, sy: 1.4, sz, color: k ? LOOK_ROOF : LOOK_WHITE });
  }

  for (let f = 0; f < 4; f++) {
    const F = lookFace(b, f);
    const L = F.len;
    if (!street[f]) {
      // a back wall: plain, with a darker foot
      F.box(LK.stucco, 0, L, 0.5, top, 0, T0, wall);
      F.box(LK.stucco, 0, L, 0, 0.5, 0, T0 + 0.05, foot);
      F.box(LK.trim, -0.1, L + 0.1, top, top + 0.12, -0.1, T0 + 0.1, LOOK_WHITE);
      continue;
    }
    const isFront = f === front;
    const nb = Math.max(2, Math.round(L / 3.7));
    const bw = L / nb;
    const pw = clamp(bw * 0.34, 0.85, 1.4);
    // the pylon of a deco hotel takes one whole bay of the front
    const pylonBay = isFront && style === 0 ? Math.floor(nb / 2) : -1;
    const balcony = style === 1;

    // ---- upper floors ----
    for (let k = 0; k < rows; k++) {
      const y0 = G + k * fh;
      const sill = y0 + (balcony ? 0.12 : 0.95);
      const head = y0 + fh - 0.55;
      const bandFrom = k === 0 ? G : G + (k - 1) * fh + fh - 0.55;
      F.box(LK.stucco, 0, L, bandFrom, sill, 0, T0, wall);
      for (let n = 0; n <= nb; n++) {
        const u0 = n === 0 ? 0 : n * bw - pw / 2;
        const u1 = n === nb ? L : n * bw + pw / 2;
        F.box(LK.stucco, u0, u1, sill, head, 0, T0, wall);
      }
      for (let n = 0; n < nb; n++) {
        if (n === pylonBay) continue;
        const lit = rnd() < 0.5 ? 1 + Math.floor(rnd() * 4) : 0;
        F.pane(LK.glass[lit], n * bw + pw / 2, (n + 1) * bw - pw / 2, sill, head, 0.08);
      }
      if (balcony) {
        // a balcony the length of the wall: slab, solid front, two ends
        F.box(LK.trim, 0.35, L - 0.35, y0 - 0.14, y0 + 0.04, T0, T0 + 1.2, LOOK_WHITE);
        F.box(LK.trim, 0.35, L - 0.35, y0 + 0.04, y0 + 0.98, T0 + 1.1, T0 + 1.2, LOOK_WHITE);
        F.box(LK.trim, 0.35, 0.45, y0 + 0.04, y0 + 0.98, T0, T0 + 1.1, LOOK_WHITE);
        F.box(LK.trim, L - 0.45, L - 0.35, y0 + 0.04, y0 + 0.98, T0, T0 + 1.1, LOOK_WHITE);
        F.box(LK.stucco, 0.35, L - 0.35, y0 + 0.6, y0 + 0.72, T0 + 1.2, T0 + 1.23, accent);
      } else {
        // an eyebrow over the windows throws a shadow line, and a coloured stripe runs under the sills
        F.box(LK.trim, -0.55, L + 0.55, head, head + 0.13, T0, T0 + 0.6, LOOK_WHITE);
        F.box(LK.stucco, 0, L, sill - 0.2, sill - 0.06, T0, T0 + 0.05, accent);
        if (style === 2) F.box(LK.stucco, 0, L, sill - 0.44, sill - 0.3, T0, T0 + 0.05, accent);
      }
    }
    // the last band runs up into the parapet, with a coping and a neon line under it
    F.box(LK.stucco, 0, L, G + (rows - 1) * fh + fh - 0.55, top, 0, T0, wall);
    F.box(LK.trim, -0.12, L + 0.12, top, top + 0.13, -0.12, T0 + 0.12, LOOK_WHITE);
    F.box(LK.neon, 0.1, L - 0.1, top - 0.26, top - 0.17, T0, T0 + 0.09, neon);
    if (isFront && style === 2 && L > 14) {
      // a stepped crown over the middle of the front
      F.box(LK.stucco, L / 2 - 3.4, L / 2 + 3.4, top, top + 1.0, 0, T0, wall);
      F.box(LK.trim, L / 2 - 3.5, L / 2 + 3.5, top + 1.0, top + 1.12, -0.1, T0 + 0.1, LOOK_WHITE);
      F.box(LK.stucco, L / 2 - 1.7, L / 2 + 1.7, top + 1.12, top + 1.9, 0, T0, accent);
      F.box(LK.trim, L / 2 - 1.8, L / 2 + 1.8, top + 1.9, top + 2.02, -0.1, T0 + 0.1, LOOK_WHITE);
      F.box(LK.neon, L / 2 - 3.3, L / 2 + 3.3, top + 0.78, top + 0.86, T0, T0 + 0.09, neon);
    }
    if (isFront && style === 1 && L > 12) {
      // the hotel's name stands on the roof in neon letters
      const w = Math.min(L * 0.62, 13);
      F.pane(LK.signs, L / 2 - w / 2, L / 2 + w / 2, top + 0.75, top + 0.75 + w * 0.2, T0 - 0.15, { text: hotel, kind: 'roof', color: neon });
      for (const u of [L / 2 - w * 0.42, L / 2, L / 2 + w * 0.42]) F.box(LK.dark, u - 0.05, u + 0.05, top, top + 0.8 + w * 0.2, T0 - 0.32, T0 - 0.22, LOOK_METAL);
      F.box(LK.dark, L / 2 - w / 2, L / 2 + w / 2, top + 0.68, top + 0.76, T0 - 0.32, T0 - 0.22, LOOK_METAL);
      const [sx, sz] = F.at(L / 2, 5);
      LK.spots.push({ x: sx, y: top + 1.5, z: sz, color: neon, power: 0.7 });
    }
    if (pylonBay >= 0) {
      // the pylon: a fin up the whole front with the hotel's name down it
      const u0 = pylonBay * bw - pw / 2;
      const u1 = (pylonBay + 1) * bw + pw / 2;
      const uc = (u0 + u1) / 2;
      const w = u1 - u0;
      const tall = top + 2.4;
      F.box(LK.stucco, u0, u1, G, tall, 0, T0 + 0.75, LOOK_WHITE);
      F.box(LK.stucco, uc - w * 0.34, uc + w * 0.34, tall, tall + 1.0, 0.1, T0 + 0.65, accent);
      F.box(LK.stucco, uc - w * 0.16, uc + w * 0.16, tall + 1.0, tall + 1.9, 0.2, T0 + 0.55, LOOK_WHITE);
      for (const u of [u0 + 0.14, u1 - 0.14]) F.box(LK.neon, u - 0.045, u + 0.045, G + 0.5, tall - 0.2, T0 + 0.75, T0 + 0.84, neon);
      for (let s = 0; s < 3; s++) F.box(LK.neon, u0 + 0.3, u1 - 0.3, tall - 0.5 - s * 0.32, tall - 0.42 - s * 0.32, T0 + 0.75, T0 + 0.84, neon);
      const signH = Math.min(tall - G - 2.6, hotel.length * 1.15);
      const signW = signH / hotel.length;
      F.box(LK.dark, uc - signW / 2 - 0.22, uc + signW / 2 + 0.22, tall - 1.95 - signH, tall - 1.45, T0 + 0.75, T0 + 0.79, LOOK_METAL);
      F.pane(LK.signs, uc - signW / 2, uc + signW / 2, tall - 1.7 - signH, tall - 1.7, T0 + 0.8, { text: hotel, kind: 'blade', color: neon });
      const [sx, sz] = F.at(uc, 5.5);
      LK.spots.push({ x: sx, y: (G + tall) / 2, z: sz, color: neon, power: 1 });
    }

    // ---- ground floor ----
    const sillG = 0.42;
    const headG = G - 0.95;
    F.box(LK.stucco, 0, L, 0, sillG, 0, T0 + 0.06, foot);
    F.box(LK.stucco, 0, L, headG, G, 0, T0 + 0.08, isFront ? accent : wall);
    F.box(LK.trim, -0.2, L + 0.2, G - 0.07, G + 0.07, T0, T0 + 0.32, LOOK_WHITE);
    const cw = 0.62;                                      // pilaster width
    for (let n = 0; n <= nb; n++) {
      const u0 = n === 0 ? 0 : n * bw - cw / 2;
      const u1 = n === nb ? L : n * bw + cw / 2;
      F.box(LK.stucco, u0, u1, sillG, headG, 0, T0 + 0.04, LOOK_WHITE);
    }
    // shops of two or three bays; the middle of a front is the hotel's own door
    const entry = isFront ? Math.floor(nb / 2) : -1;
    let n = 0;
    while (n < nb) {
      const size = Math.min(nb - n, entry >= n && entry < n + 3 ? entry - n + 1 : 2 + Math.floor(rnd() * 2));
      const isEntry = entry === n + size - 1;
      const shop = LOOK_SHOPS[Math.floor(rnd() * LOOK_SHOPS.length)];
      const uA = n * bw;
      const uB = (n + size) * bw;
      const light = new T.Color(isEntry ? '#ffd9a8' : shop[2]);
      for (let k = n; k < n + size; k++) {
        const isDoor = isEntry ? k === entry : k === n + (size > 2 ? 1 : 0);
        F.pane(LK.shop[isDoor ? 4 : isEntry ? 0 : shop[1]], k * bw + cw / 2, (k + 1) * bw - cw / 2, sillG * (isDoor ? 0.2 : 1), headG, 0.05);
        if (isDoor) F.box(LK.stucco, k * bw + cw / 2, (k + 1) * bw - cw / 2, 0, sillG * 0.2, 0, T0 + 0.3, LOOK_WHITE);   // a door step
      }
      const [px, pz] = F.at((uA + uB) / 2, T0 + 2.3);
      LK.pools.push({ x: px, z: pz, sx: F.alongX ? uB - uA + 3 : 6.5, sz: F.alongX ? 6.5 : uB - uA + 3, color: light.clone().multiplyScalar(isEntry ? 0.9 : 0.6) });
      if (isEntry) {
        // the hotel door: a canopy with a neon edge, bulbs under it, the name on its front, two potted palms
        const uc = (entry + 0.5) * bw;
        const half = Math.min(bw * 0.5 + 1.1, 3.4);
        const out = 2.5;
        F.box(LK.trim, uc - half, uc + half, 3.2, 3.5, T0, T0 + out, LOOK_WHITE);
        F.box(LK.neon, uc - half, uc + half, 3.31, 3.39, T0 + out, T0 + out + 0.07, neon);
        F.box(LK.neon, uc - half - 0.07, uc - half, 3.31, 3.39, T0 + 0.1, T0 + out, neon);
        F.box(LK.neon, uc + half, uc + half + 0.07, 3.31, 3.39, T0 + 0.1, T0 + out, neon);
        for (let u = uc - half + 0.4; u < uc + half - 0.2; u += 0.62) {
          for (const d of [0.6, 1.35, 2.1]) F.box(LK.bulbs, u - 0.06, u + 0.06, 3.14, 3.2, T0 + d - 0.06, T0 + d + 0.06, null);
        }
        for (const u of [uc - half + 0.16, uc + half - 0.16]) F.box(LK.dark, u - 0.07, u + 0.07, 0, 3.2, T0 + out - 0.26, T0 + out - 0.12, LOOK_METAL);
        F.pane(LK.signs, uc - half + 0.5, uc + half - 0.5, 3.55, 3.55 + (half * 2 - 1) * 0.2, T0 + out - 0.06, { text: hotel, kind: 'roof', color: neon });
        for (const u of [uc - half - 0.55, uc + half + 0.55]) {
          const [x, z] = F.at(u, T0 + 0.75);
          LK.pots.push({ x, z, s: 0.75 + rnd() * 0.2 });
        }
        const [sx, sz] = F.at(uc, T0 + 3.4);
        LK.spots.push({ x: sx, y: 2.9, z: sz, color: new T.Color('#ffd2a0'), power: 1.25 });
      } else {
        // a shop: its sign in a frame on the fascia, and now and then an awning
        const w = Math.min(uB - uA - 1.0, 4.6);
        const uc = (uA + uB) / 2;
        F.box(LK.dark, uc - w / 2 - 0.08, uc + w / 2 + 0.08, headG + 0.1, G - 0.14, T0 + 0.08, T0 + 0.16, LOOK_METAL);
        F.pane(LK.signs, uc - w / 2, uc + w / 2, headG + 0.17, G - 0.21, T0 + 0.17, { text: shop[0], kind: 'shop', color: LOOK_NEON[Math.floor(rnd() * LOOK_NEON.length)] });
        if (rnd() < 0.55) {
          const drop = 0.8;
          const reach = 1.5;
          const slope = Math.hypot(drop, reach);
          const tilt = Math.atan2(drop, reach);
          const cloth = LOOK_ACCENTS[Math.floor(rnd() * LOOK_ACCENTS.length)];
          const [ax, az] = F.at(uc, T0 + reach / 2);
          LK.awnings.push({ x: ax, y: headG + 0.05 - drop / 2, z: az, sx: F.alongX ? uB - uA - 0.5 : slope, sy: 0.07, sz: F.alongX ? slope : uB - uA - 0.5,
            rx: F.alongX ? F.sign * tilt : 0, rz: F.alongX ? 0 : -F.sign * tilt, color: cloth });
          F.box(LK.trim, uA + 0.25, uB - 0.25, headG + 0.05 - drop - 0.26, headG + 0.07 - drop, T0 + reach - 0.03, T0 + reach + 0.02, LOOK_WHITE);
        }
        const [sx, sz] = F.at(uc, T0 + 3.2);
        LK.spots.push({ x: sx, y: 2.8, z: sz, color: light, power: 0.8 });
      }
      n += size;
    }
  }
}

// ---------- textures drawn by code ----------
// soft noise that repeats: grime on the walls, puddles and grain on the road
function lookNoise(size, seed) {
  const rnd = seeded(seed);
  const c = mkCanvas(size);
  const g = c.getContext('2d');
  const img = g.createImageData(size, size);
  const octave = (cells) => {
    const grid = [];
    for (let k = 0; k < cells * cells; k++) grid.push(rnd());
    return (x, y) => {
      const fx = (x / size) * cells;
      const fy = (y / size) * cells;
      const x0 = Math.floor(fx);
      const y0 = Math.floor(fy);
      const tx = fx - x0;
      const ty = fy - y0;
      const sx = tx * tx * (3 - 2 * tx);
      const sy = ty * ty * (3 - 2 * ty);
      const p = (i, j) => grid[((j + cells) % cells) * cells + ((i + cells) % cells)];
      return lerp(lerp(p(x0, y0), p(x0 + 1, y0), sx), lerp(p(x0, y0 + 1), p(x0 + 1, y0 + 1), sx), sy);
    };
  };
  // red: broad shapes, green: finer shapes, blue: fine grain
  const layers = [[octave(4), octave(8), octave(16)], [octave(16), octave(32), octave(64)], [octave(64), octave(128)]];
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const k = (y * size + x) * 4;
      layers.forEach((set, ch) => {
        let v = 0;
        let amp = 0;
        set.forEach((fn, o) => {
          v += fn(x, y) / (1 << o);
          amp += 1 / (1 << o);
        });
        img.data[k + ch] = Math.round((v / amp) * 255);
      });
      img.data[k + 3] = 255;
    }
  }
  g.putImageData(img, 0, 0);
  const tex = new T.CanvasTexture(c);
  tex.wrapS = tex.wrapT = T.RepeatWrapping;
  return tex;
}

// window panes: the glass by day in the top row, the room behind it after dark in the bottom row.
// Column 0 stays dark; columns 1 to 4 are a lamp-lit room, a room with a television, blinds half down, a bar.
function lookWindowSheet() {
  const W = 160;
  const H = 208;
  const c = mkCanvas(W * 5, H * 2);
  const g = c.getContext('2d');
  const rnd = seeded(77);
  const frame = (x, y) => {
    g.strokeStyle = '#1b1d24';
    g.lineWidth = 9;
    g.strokeRect(x + 4.5, y + 4.5, W - 9, H - 9);
    g.lineWidth = 5;
    g.beginPath();
    g.moveTo(x + W / 2, y + 6);
    g.lineTo(x + W / 2, y + H - 6);
    g.moveTo(x + 6, y + H * 0.3);
    g.lineTo(x + W - 6, y + H * 0.3);
    g.stroke();
  };
  for (let k = 0; k < 5; k++) {
    const x = k * W;
    // by day: dark glass with a hint of sky and a curtain
    let grad = g.createLinearGradient(0, 0, 0, H);
    grad.addColorStop(0, '#31465c');
    grad.addColorStop(0.55, '#1d2937');
    grad.addColorStop(1, '#121821');
    g.fillStyle = grad;
    g.fillRect(x, 0, W, H);
    g.fillStyle = 'rgba(230,224,210,0.16)';
    if (k % 2 === 1) g.fillRect(x + 8, 8, W * 0.26, H - 16);
    if (k === 3) {
      for (let y = 12; y < H * 0.55; y += 9) g.fillRect(x + 8, y, W - 16, 4);
    }
    frame(x, 0);
    // after dark
    const y0 = H;
    if (k === 0) {
      g.fillStyle = '#000';
      g.fillRect(x, y0, W, H);
      continue;
    }
    const base = [['#ffd08a', '#c9772c'], ['#3d5fa8', '#101a3a'], ['#fff0cf', '#e0a860'], ['#ff6fb5', '#5a1e7a']][k - 1];
    grad = g.createLinearGradient(0, y0, 0, y0 + H);
    grad.addColorStop(0, base[0]);
    grad.addColorStop(1, base[1]);
    g.fillStyle = grad;
    g.fillRect(x, y0, W, H);
    if (k === 1) {
      // a lamp, a curtain, a plant
      const lamp = g.createRadialGradient(x + W * 0.68, y0 + H * 0.5, 2, x + W * 0.68, y0 + H * 0.5, 60);
      lamp.addColorStop(0, 'rgba(255,250,225,1)');
      lamp.addColorStop(1, 'rgba(255,220,150,0)');
      g.fillStyle = lamp;
      g.fillRect(x, y0, W, H);
      g.fillStyle = 'rgba(120,50,30,0.55)';
      for (let s = 0; s < 5; s++) g.fillRect(x + 8 + s * 9, y0 + 8, 5, H - 16);
      g.fillStyle = 'rgba(40,60,30,0.8)';
      g.beginPath();
      g.ellipse(x + W * 0.3, y0 + H * 0.8, 16, 26, 0, 0, 7);
      g.fill();
    } else if (k === 2) {
      const tv = g.createRadialGradient(x + W * 0.3, y0 + H * 0.72, 4, x + W * 0.3, y0 + H * 0.72, 90);
      tv.addColorStop(0, 'rgba(170,215,255,1)');
      tv.addColorStop(1, 'rgba(60,110,220,0)');
      g.fillStyle = tv;
      g.fillRect(x, y0, W, H);
      g.fillStyle = 'rgba(5,8,20,0.7)';
      g.fillRect(x + W * 0.55, y0 + H * 0.55, W * 0.36, H * 0.4);
    } else if (k === 3) {
      g.fillStyle = 'rgba(90,60,30,0.5)';
      for (let y = y0 + 10; y < y0 + H * 0.62; y += 9) g.fillRect(x + 8, y, W - 16, 4);
      g.fillStyle = 'rgba(60,35,20,0.7)';
      g.fillRect(x + W * 0.2, y0 + H * 0.74, W * 0.5, H * 0.22);
    } else {
      for (let s = 0; s < 4; s++) {
        g.fillStyle = `rgba(20,5,40,${0.55 + rnd() * 0.3})`;
        const px = x + 22 + s * 32;
        g.beginPath();
        g.ellipse(px, y0 + H * 0.62, 9, 10, 0, 0, 7);
        g.fill();
        g.fillRect(px - 11, y0 + H * 0.67, 22, H * 0.3);
      }
      g.strokeStyle = 'rgba(120,255,240,0.9)';
      g.lineWidth = 4;
      g.beginPath();
      g.arc(x + W * 0.5, y0 + H * 0.24, 18, 0, 7);
      g.stroke();
    }
    g.save();
    g.translate(0, y0);
    g.globalAlpha = 0.9;
    frame(x, 0);
    g.restore();
  }
  return c;
}

// shopfront panes, same layout: by day above, lit below. A cafe, a boutique, a surf shop, a bar, and a door.
function lookShopSheet() {
  const S = 256;
  const c = mkCanvas(S * 5, S * 2);
  const g = c.getContext('2d');
  const rnd = seeded(404);
  const frame = (x, y, door) => {
    g.strokeStyle = '#15171d';
    g.lineWidth = 12;
    g.strokeRect(x + 6, y + 6, S - 12, S - 12);
    g.lineWidth = 6;
    g.beginPath();
    g.moveTo(x + 8, y + S * 0.2);
    g.lineTo(x + S - 8, y + S * 0.2);
    if (door) {
      g.moveTo(x + S / 2, y + S * 0.2);
      g.lineTo(x + S / 2, y + S - 8);
    }
    g.stroke();
    if (door) {
      g.fillStyle = '#c9b27a';
      g.fillRect(x + S / 2 - 16, y + S * 0.5, 6, S * 0.2);
      g.fillRect(x + S / 2 + 10, y + S * 0.5, 6, S * 0.2);
    }
  };
  const scenes = [
    // a cafe: counter, hanging lamps, stools, a menu board
    (x, y) => {
      for (const px of [0.25, 0.5, 0.75]) {
        const lamp = g.createRadialGradient(x + S * px, y + S * 0.34, 2, x + S * px, y + S * 0.34, 56);
        lamp.addColorStop(0, 'rgba(255,248,220,1)');
        lamp.addColorStop(1, 'rgba(255,200,120,0)');
        g.fillStyle = lamp;
        g.fillRect(x, y, S, S);
        g.fillStyle = '#2a1c14';
        g.fillRect(x + S * px - 1, y + S * 0.2, 2, S * 0.1);
      }
      g.fillStyle = 'rgba(60,32,18,0.9)';
      g.fillRect(x + 14, y + S * 0.66, S - 28, S * 0.3);
      g.fillStyle = 'rgba(30,18,12,0.9)';
      for (const px of [0.2, 0.4, 0.6, 0.8]) {
        g.fillRect(x + S * px - 9, y + S * 0.6, 18, 5);
        g.fillRect(x + S * px - 2, y + S * 0.6, 4, S * 0.34);
      }
      g.fillStyle = 'rgba(20,30,26,0.85)';
      g.fillRect(x + S * 0.62, y + S * 0.26, S * 0.28, S * 0.2);
      g.fillStyle = 'rgba(255,255,255,0.75)';
      for (let l = 0; l < 4; l++) g.fillRect(x + S * 0.65, y + S * 0.29 + l * 10, S * (0.1 + rnd() * 0.1), 3);
    },
    // a boutique: three figures on a low stage
    (x, y) => {
      g.fillStyle = 'rgba(255,255,255,0.35)';
      g.fillRect(x + 14, y + S * 0.86, S - 28, S * 0.1);
      for (const px of [0.26, 0.5, 0.74]) {
        g.fillStyle = ['#ff8fb8', '#ffe08a', '#8fd8ff'][Math.round(px * 4) - 1];
        g.beginPath();
        g.moveTo(x + S * px - 16, y + S * 0.48);
        g.lineTo(x + S * px + 16, y + S * 0.48);
        g.lineTo(x + S * px + 24, y + S * 0.84);
        g.lineTo(x + S * px - 24, y + S * 0.84);
        g.fill();
        g.fillStyle = '#f0e2d2';
        g.beginPath();
        g.ellipse(x + S * px, y + S * 0.41, 9, 11, 0, 0, 7);
        g.fill();
      }
    },
    // a surf shop: boards standing in a rack
    (x, y) => {
      const colours = ['#ff6f91', '#ffd23f', '#35d0c0', '#ffffff', '#ff8a3f', '#6f8fff'];
      for (let s = 0; s < 6; s++) {
        const px = x + 34 + s * 38;
        g.fillStyle = colours[s];
        g.beginPath();
        g.ellipse(px, y + S * 0.6, 14, S * 0.32, (rnd() - 0.5) * 0.12, 0, 7);
        g.fill();
        g.fillStyle = 'rgba(0,0,0,0.25)';
        g.fillRect(px - 1, y + S * 0.3, 2, S * 0.6);
      }
      g.fillStyle = 'rgba(40,30,20,0.9)';
      g.fillRect(x + 14, y + S * 0.9, S - 28, 8);
    },
    // a bar: bottles on back-lit shelves, heads at the counter
    (x, y) => {
      for (let row = 0; row < 3; row++) {
        g.fillStyle = 'rgba(255,170,240,0.5)';
        g.fillRect(x + 20, y + S * (0.3 + row * 0.13), S - 40, 4);
        for (let s = 0; s < 13; s++) {
          g.fillStyle = `hsla(${Math.floor(rnd() * 360)},90%,${55 + rnd() * 25}%,0.95)`;
          g.fillRect(x + 26 + s * 16, y + S * (0.3 + row * 0.13) - 20 - rnd() * 8, 7, 20 + rnd() * 8);
        }
      }
      g.fillStyle = 'rgba(14,6,26,0.92)';
      g.fillRect(x + 14, y + S * 0.76, S - 28, S * 0.2);
      for (const px of [0.2, 0.36, 0.6, 0.8]) {
        g.beginPath();
        g.ellipse(x + S * px, y + S * 0.66, 11, 12, 0, 0, 7);
        g.fill();
        g.fillRect(x + S * px - 15, y + S * 0.7, 30, S * 0.1);
      }
    },
    // a door: a lobby beyond the glass
    (x, y) => {
      const lobby = g.createRadialGradient(x + S / 2, y + S * 0.45, 4, x + S / 2, y + S * 0.45, 150);
      lobby.addColorStop(0, 'rgba(255,250,235,1)');
      lobby.addColorStop(1, 'rgba(255,215,160,0)');
      g.fillStyle = lobby;
      g.fillRect(x, y, S, S);
      g.fillStyle = 'rgba(70,40,26,0.75)';
      g.fillRect(x + S * 0.3, y + S * 0.62, S * 0.4, S * 0.12);
    },
  ];
  const lights = [['#ffcf8f', '#a85f22'], ['#ffd0e2', '#c06a94'], ['#bff4ee', '#2f8f95'], ['#b06aff', '#35105a'], ['#ffe2b8', '#b9782f']];
  scenes.forEach((draw, k) => {
    const x = k * S;
    // by day: dim, the same room seen through reflecting glass
    for (const [row, dim] of [[0, 0.42], [1, 1]]) {
      const y = row * S;
      const grad = g.createLinearGradient(0, y, 0, y + S);
      grad.addColorStop(0, lights[k][0]);
      grad.addColorStop(1, lights[k][1]);
      g.fillStyle = grad;
      g.fillRect(x, y, S, S);
      draw(x, y);
      if (dim < 1) {
        g.fillStyle = `rgba(16,24,36,${1 - dim})`;
        g.fillRect(x, y, S, S);
      }
      frame(x, y, k === 4);
    }
  });
  return c;
}

// a sign: 'shop' is a lit box with dark edges, 'roof' is free-standing neon letters, 'blade' reads downwards
function lookSignTexture(text, kind, color) {
  const hex = '#' + color.getHexString();
  const blade = kind === 'blade';
  const c = blade ? mkCanvas(128, 128 * Math.max(4, text.length)) : mkCanvas(1024, kind === 'shop' ? 128 : 205);
  const g = c.getContext('2d');
  const W = c.width;
  const H = c.height;
  if (kind === 'shop') {
    g.fillStyle = '#10121c';
    g.fillRect(0, 0, W, H);
  }
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  const face = '"Avenir Next Condensed", "Futura", "Century Gothic", "Segoe UI", Arial, sans-serif';
  const stroke = (label, x, y, size) => {
    g.font = '700 ' + size + 'px ' + face;
    // a glass tube: a wide soft glow, the colour, a white-hot core
    g.shadowColor = hex;
    g.shadowBlur = size * 0.32;
    g.fillStyle = hex;
    g.fillText(label, x, y);
    g.fillText(label, x, y);
    g.shadowBlur = 0;
    g.fillStyle = 'rgba(255,255,255,0.78)';
    g.font = '500 ' + size + 'px ' + face;
    g.fillText(label, x, y);
  };
  if (blade) {
    for (let k = 0; k < text.length; k++) stroke(text[k], W / 2, 64 + k * (H - 128) / Math.max(1, text.length - 1), 104);
  } else {
    let size = kind === 'shop' ? 92 : 150;
    g.font = '700 ' + size + 'px ' + face;
    const spaced = text.split('').join(kind === 'shop' ? '\u200a' : '\u2009');
    while (g.measureText(spaced).width > W - 70 && size > 20) {
      size -= 4;
      g.font = '700 ' + size + 'px ' + face;
    }
    stroke(spaced, W / 2, H / 2 + size * 0.04, size);
  }
  const tex = new T.CanvasTexture(c);
  tex.anisotropy = 8;
  return tex;
}

// ---------- materials ----------
const lookNoiseTex = lookNoise(256, 1234);
const lookUniforms = { lookNoise: { value: lookNoiseTex }, lookNight: { value: 0 } };

// plaster: the colour comes with each box; rain streaks, a darker foot and uneven sheen are worked out from where
// the surface is in the world, so they run across boxes of any size without stretching
const lookStucco = new T.MeshStandardMaterial({ color: '#ffffff', roughness: 0.86, metalness: 0, envMapIntensity: 0.5 });
lookStucco.onBeforeCompile = (shader) => {
  Object.assign(shader.uniforms, lookUniforms);
  shader.vertexShader = shader.vertexShader
    .replace('#include <common>', '#include <common>\nvarying vec3 vLookPos;\nvarying vec3 vLookNor;')
    .replace('#include <project_vertex>', `#include <project_vertex>
      vec4 lookWorld = vec4(transformed, 1.0);
      #ifdef USE_INSTANCING
        lookWorld = instanceMatrix * lookWorld;
      #endif
      vLookPos = (modelMatrix * lookWorld).xyz;
      vLookNor = normal;`);
  shader.fragmentShader = shader.fragmentShader
    .replace('#include <common>', '#include <common>\nvarying vec3 vLookPos;\nvarying vec3 vLookNor;\nuniform sampler2D lookNoise;\nfloat lookSheen;')
    .replace('#include <color_fragment>', `#include <color_fragment>
      {
        float side = step(abs(vLookNor.y), 0.5);
        vec2 along = vec2(vLookPos.x + vLookPos.z, vLookPos.y);
        float streak = texture2D(lookNoise, along * vec2(0.37, 0.022)).g;
        float blotch = texture2D(lookNoise, along * 0.045).r;
        float grain = texture2D(lookNoise, along * 0.9).b;
        float low = 1.0 - smoothstep(0.0, 2.2, vLookPos.y);
        float dirt = side * (smoothstep(0.45, 0.8, streak) * 0.2 + low * 0.16) + (blotch - 0.5) * 0.12 + (grain - 0.5) * 0.07;
        diffuseColor.rgb *= 1.0 - clamp(dirt, -0.08, 0.4);
        lookSheen = blotch;
      }`)
    .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = clamp(roughness - (lookSheen - 0.5) * 0.3, 0.3, 1.0);');
};
// painted trim: smoother than plaster
const lookTrim = new T.MeshStandardMaterial({ color: '#ffffff', roughness: 0.52, metalness: 0, envMapIntensity: 0.55 });
const lookDark = new T.MeshStandardMaterial({ color: '#ffffff', roughness: 0.42, metalness: 0.55, envMapIntensity: 0.9 });
const lookCloth = new T.MeshStandardMaterial({ color: '#ffffff', roughness: 0.95, metalness: 0, envMapIntensity: 0.3, side: T.DoubleSide });
const lookNeonMat = new T.MeshBasicMaterial({ color: '#ffffff', fog: false });
const lookBulbMat = new T.MeshBasicMaterial({ color: '#fff0c8', fog: false });
const lookPoolMat = new T.MeshBasicMaterial({
  map: radialTexture('rgba(255,255,255,0.55)', 'rgba(255,255,255,0)'), transparent: true, opacity: 0, blending: T.AdditiveBlending, depthWrite: false,
});

// one sheet, five columns: each kind of pane is its own material looking at its own column
function lookPaneMaterials(sheet, glassRoughness) {
  // the sheet is cut into its day half and its lit half: a material has one placing for all its pictures
  const halves = [0, 1].map((row) => {
    const half = mkCanvas(sheet.width, sheet.height / 2);
    half.getContext('2d').drawImage(sheet, 0, -row * sheet.height / 2);
    return half;
  });
  const list = [];
  for (let k = 0; k < 5; k++) {
    const day = new T.CanvasTexture(halves[0]);
    const lit = new T.CanvasTexture(halves[1]);
    for (const tex of [day, lit]) {
      tex.repeat.set(0.2, 1);
      tex.offset.set(k * 0.2, 0);
      tex.anisotropy = 8;
    }
    list.push(new T.MeshStandardMaterial({
      map: day, emissiveMap: lit, emissive: 0xffffff, emissiveIntensity: 0, roughness: glassRoughness, metalness: 0.75, envMapIntensity: 2.1,
    }));
  }
  return list;
}
const lookGlassMats = lookPaneMaterials(lookWindowSheet(), 0.06);
const lookShopMats = lookPaneMaterials(lookShopSheet(), 0.1);
lookShopMats.forEach((m) => {
  m.metalness = 0.35;
  m.envMapIntensity = 1.5;
});
const lookSignMats = [];

function lookBoxes(list, material, shadows) {
  if (!list.length) return null;
  const mesh = instanced(boxGeo, material, list, (d, b) => {
    d.position.set(b.x, b.y, b.z);
    d.rotation.set(b.rx || 0, 0, b.rz || 0);
    d.scale.set(b.sx, b.sy, b.sz);
  });
  mesh.castShadow = mesh.receiveShadow = !!shadows;
  return mesh;
}
const lookPaneGeo = new T.PlaneGeometry(1, 1);
function lookPanes(list, material) {
  if (!list.length) return null;
  return instanced(lookPaneGeo, material, list, (d, p) => {
    d.position.set(p.x, p.y, p.z);
    d.rotation.y = p.rot;
    d.scale.set(p.w, p.h, 1);
  });
}

function buildLook() {
  LOOK.buildings.forEach(lookBuilding);
  lookBoxes(LK.stucco, lookStucco, true);
  lookBoxes(LK.trim, lookTrim, true);
  lookBoxes(LK.dark, lookDark, true);
  lookBoxes(LK.awnings, lookCloth, true);
  lookBoxes(LK.neon, lookNeonMat, false);
  lookBoxes(LK.bulbs, lookBulbMat, false);
  LK.glass.forEach((list, k) => lookPanes(list, lookGlassMats[k]));
  LK.shop.forEach((list, k) => lookPanes(list, lookShopMats[k]));
  // signs: one texture per text and colour
  const byText = {};
  for (const s of LK.signs) {
    const key = s.kind + '|' + s.text + '|' + s.color.getHexString();
    (byText[key] || (byText[key] = [])).push(s);
  }
  for (const key in byText) {
    const first = byText[key][0];
    const material = new T.MeshBasicMaterial({ map: lookSignTexture(first.text, first.kind, first.color), fog: false });
    if (first.kind !== 'shop') {
      material.transparent = true;
      material.blending = T.AdditiveBlending;
      material.depthWrite = false;
      material.side = T.DoubleSide;
    }
    lookSignMats.push(material);
    lookPanes(byText[key], material);
  }
  // light on the pavement in front of every shop
  const poolGeo = new T.PlaneGeometry(1, 1);
  poolGeo.rotateX(-Math.PI / 2);
  instanced(poolGeo, lookPoolMat, LK.pools, (d, p) => {
    d.position.set(p.x, 0.06, p.z);
    d.scale.set(p.sx, 1, p.sz);
  });
  // potted palms by the hotel doors
  if (LK.pots.length) {
    lookBoxes(LK.pots.map((p) => ({ x: p.x, y: 0.32, z: p.z, sx: 0.62, sy: 0.64, sz: 0.62, color: new T.Color('#b0603e') })), lookStucco, true);
    instanced(new T.CylinderGeometry(0.05, 0.08, 1.5, 5), mat('#7a5f43'), LK.pots, (d, p) => d.position.set(p.x, 1.3, p.z));
    const fronds = instanced(frondGeometry(), new T.MeshLambertMaterial({ color: '#3a9a58', side: T.DoubleSide }), LK.pots, (d, p) => {
      d.position.set(p.x, 2.0, p.z);
      d.rotation.y = p.x * 3 + p.z;
      d.scale.setScalar(0.34 * p.s);
    });
    fronds.castShadow = true;
  }
}

// the look follows the clock: windows and shops come on at dusk, neon is pale by day
function updateLook() {
  if (BATAM) {
    updateLookEnv();
    updateLookIsland();
    return;
  }
  const night = nightAmount;
  LK.night = night;
  const glow = glowAmount;
  for (let k = 1; k < 5; k++) lookGlassMats[k].emissiveIntensity = night * 1.15;
  lookShopMats.forEach((m) => (m.emissiveIntensity = 0.12 + 0.95 * Math.max(night, glow * 0.8)));
  lookNeonMat.color.setScalar(0.55 + 0.45 * glow);
  lookBulbMat.color.set('#fff0c8').multiplyScalar(0.5 + 0.5 * glow);
  for (const m of lookSignMats) m.color.setScalar(0.3 + 0.7 * glow);
  lookPoolMat.opacity = glow * 0.5;
  lookRefl.uniforms.lookWetness.value = 0.5 + 0.5 * glow;      // an evening shower: damp by day, wet as the lights come on
  updateLookEnv();
  updateLookLights();
}

// ---------- the sky as a light source ----------
// A small copy of the sky (and, after dark, a ring of coloured lights standing in for the strip) is turned into
// the picture that smooth surfaces mirror: glass, paint, wet stone. It is made again as the clock moves on.
const lookEnv = { scene: new T.Scene(), pmrem: null, target: null, tod: -99, dome: null, cards: [] };
function buildLookEnv() {
  lookEnv.pmrem = new T.PMREMGenerator(renderer);
  lookEnv.dome = new T.Mesh(new T.SphereGeometry(40, 32, 16), new T.ShaderMaterial({
    side: T.BackSide,
    depthWrite: false,
    uniforms: { top: { value: new T.Color() }, bot: { value: new T.Color() }, ground: { value: new T.Color() }, sunC: { value: new T.Color() }, sunDir: { value: new T.Vector3(0, 1, 0) } },
    vertexShader: 'varying vec3 dir; void main() { dir = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: `
      uniform vec3 top;
      uniform vec3 bot;
      uniform vec3 ground;
      uniform vec3 sunC;
      uniform vec3 sunDir;
      varying vec3 dir;
      void main() {
        vec3 d = normalize(dir);
        vec3 c = mix(bot, top, smoothstep(0.0, 0.5, d.y));
        c = mix(c, ground, smoothstep(0.02, -0.12, d.y));
        c += sunC * pow(max(dot(d, sunDir), 0.0), 24.0);
        gl_FragColor = vec4(c, 1.0);
      }`,
  }));
  lookEnv.scene.add(lookEnv.dome);
  for (let k = 0; k < 10; k++) {
    const card = new T.Mesh(new T.PlaneGeometry(10 + (k % 3) * 5, 1.6 + (k % 2) * 1.6), new T.MeshBasicMaterial({ color: '#000000', side: T.DoubleSide }));
    const a = (k / 10) * Math.PI * 2 + 0.3;
    card.position.set(Math.cos(a) * 30, 2.5 + (k % 4) * 2.6, Math.sin(a) * 30);
    card.lookAt(0, 0, 0);
    card.userData.color = k % 3 === 2 ? new T.Color('#ffd2a0') : LOOK_NEON[k % LOOK_NEON.length];
    lookEnv.cards.push(card);
    lookEnv.scene.add(card);
  }
}
// ---------- the island's glass ----------
// The island's 123,585 buildings share two materials (walls with windows, shop fronts). With the look on, the
// panes in both mirror the sky: a mask says where the glass is, and a small cube picture of the sky, drawn
// again as the clock moves on, is what the glass shows. After dark the mirror fades and the lit rooms are
// seen as before. Walls, roofs and trees are not touched.
function lookGlassMasks() {
  const windows = mkCanvas(512);
  const gw = windows.getContext('2d');
  gw.fillStyle = '#000';
  gw.fillRect(0, 0, 512, 512);
  for (let cx = 0; cx < 8; cx++) {
    for (let cy = 0; cy < 8; cy++) {
      const x = cx * 64 + 13;
      const y = cy * 64 + 13;
      gw.fillStyle = '#fff';
      gw.fillRect(x, y, 38, 40);
      gw.fillStyle = '#000';
      gw.fillRect(x + 18, y, 2, 40);              // the mullion is not glass
    }
  }
  const shops = mkCanvas(1024, 128);
  const gs = shops.getContext('2d');
  gs.fillStyle = '#000';
  gs.fillRect(0, 0, 1024, 128);
  gs.fillStyle = '#fff';
  for (let k = 0; k < 4; k++) {
    const x = k * 256;
    [[x + 14, 92], [x + 150, 92], [x + 112, 32]].forEach(([px, w], n) => {
      if (k === 3 && n < 2) return;               // the shut shop has roller shutters, not panes
      const top = n === 2 ? 44 : 38;
      gs.fillRect(px + 2, top + 2, w - 4, 108 - top);
    });
  }
  const windowMask = new T.CanvasTexture(windows);
  windowMask.wrapS = windowMask.wrapT = T.RepeatWrapping;
  windowMask.anisotropy = 4;
  const shopMask = new T.CanvasTexture(shops);
  shopMask.wrapS = T.RepeatWrapping;
  shopMask.anisotropy = 4;
  return [windowMask, shopMask];
}
// ---------- the island's shop fronts ----------
// Eight shop fronts side by side, 8 m each, drawn at twice the dots of the four the game began with: a sign board
// with the trade on it, panes in frames with the shelves seen through them, a door with a handle, a roller
// shutter on the one that is shut, and a pier between neighbours. Three sheets: the paint, what is lit after
// dark, and where the glass is (the top of a pane mirrors the sky, lower down the room behind shows through).
const LOOK_ISLAND_SHOPS = [
  { name: 'COFFEE', board: '#5b3a29', ink: '#f6e7c8', glow: '#ffdc9a', plan: 'door-left' },
  { name: 'MINI MART', board: '#c8372d', ink: '#ffffff', glow: '#eaf6ff', plan: 'door-mid' },
  { name: 'LAUNDRY', board: '#2f7f9f', ink: '#ffffff', glow: '#aee6ff', plan: 'door-right' },
  { name: 'PHONE', board: '#f2c230', ink: '#1d2430', glow: '#ffe9b8', plan: 'door-mid' },
  { name: 'BAKERY', board: '#e8d9bf', ink: '#6b3f24', glow: '#ffd08a', plan: 'door-left' },
  { name: 'MOTOR PARTS', board: '#22303f', ink: '#ffd23e', glow: '#d9ecff', plan: 'shut' },
  { name: 'PHARMACY', board: '#2f8f5b', ink: '#ffffff', glow: '#e3fff0', plan: 'door-right' },
  { name: 'FRUIT', board: '#e9772c', ink: '#ffffff', glow: '#ffe2a6', plan: 'open' },
];
const LOOK_ISLAND_SHOP_PX = 512;                          // dots across one shop front
function lookIslandShopFronts() {
  const W = LOOK_ISLAND_SHOP_PX * LOOK_ISLAND_SHOPS.length;
  const H = 256;
  const paint = mkCanvas(W, H);
  const lit = mkCanvas(W, H);
  const mask = mkCanvas(W, H);
  const gp = paint.getContext('2d');
  const gl = lit.getContext('2d');
  const gm = mask.getContext('2d');
  gp.fillStyle = '#e4e4e4';
  gp.fillRect(0, 0, W, H);
  gl.fillStyle = '#000';
  gl.fillRect(0, 0, W, H);
  gm.fillStyle = '#000';
  gm.fillRect(0, 0, W, H);
  const rnd = seeded(77);
  const goods = ['#d9534f', '#f0ad4e', '#5bc0de', '#5cb85c', '#f7f1e3', '#b07cc6', '#e8e8e8', '#ff8a5c'];
  const TOP = 80;                                  // the head of the panes
  const FOOT = 210;                                // the stall riser begins here; the wall goes on below the ground
  // a pane of glass with the room behind it
  const pane = (x, w, shop, shelves) => {
    const glass = gp.createLinearGradient(0, TOP, 0, FOOT);
    glass.addColorStop(0, '#4d5d70');
    glass.addColorStop(0.45, '#2a3542');
    glass.addColorStop(1, '#1c242e');
    gp.fillStyle = glass;
    gp.fillRect(x, TOP, w, FOOT - TOP);
    const warm = gl.createLinearGradient(0, TOP, 0, FOOT);
    warm.addColorStop(0, shop.glow);
    warm.addColorStop(1, '#7a5c40');
    gl.fillStyle = warm;
    gl.fillRect(x + 3, TOP + 3, w - 6, FOOT - TOP - 6);
    if (shelves) {
      // three shelves of goods and a counter, darker than the glass by day and against the light at night
      for (let row = 0; row < 3; row++) {
        const y = TOP + 34 + row * 30;
        gp.fillStyle = '#10161d';
        gp.fillRect(x + 8, y + 16, w - 16, 3);
        gl.fillStyle = 'rgba(40,28,18,0.9)';
        gl.fillRect(x + 8, y + 16, w - 16, 3);
        for (let px = x + 12; px < x + w - 22; px += 9 + Math.floor(rnd() * 8)) {
          const tall = 7 + Math.floor(rnd() * 9);
          const colour = goods[Math.floor(rnd() * goods.length)];
          gp.globalAlpha = 0.5;
          gp.fillStyle = colour;
          gp.fillRect(px, y + 16 - tall, 7, tall);
          gp.globalAlpha = 1;
          gl.globalAlpha = 0.55;
          gl.fillStyle = colour;
          gl.fillRect(px, y + 16 - tall, 7, tall);
          gl.globalAlpha = 1;
        }
      }
      gp.fillStyle = '#141b23';
      gp.fillRect(x + 6, FOOT - 22, w - 12, 22);
      gl.fillStyle = 'rgba(30,20,12,0.85)';
      gl.fillRect(x + 6, FOOT - 22, w - 12, 20);
    }
    // the mirror: all of it at the head of the pane, a third of it at the foot
    const mirror = gm.createLinearGradient(0, TOP, 0, FOOT);
    mirror.addColorStop(0, '#ffffff');
    mirror.addColorStop(0.35, '#b0b0b0');
    mirror.addColorStop(1, '#4a4a4a');
    gm.fillStyle = mirror;
    gm.fillRect(x + 3, TOP + 3, w - 6, FOOT - TOP - 6);
    // a streak of light across the glass
    gp.save();
    gp.beginPath();
    gp.rect(x, TOP, w, FOOT - TOP);
    gp.clip();
    gp.fillStyle = 'rgba(255,255,255,0.07)';
    gp.beginPath();
    gp.moveTo(x + w * 0.15, FOOT);
    gp.lineTo(x + w * 0.55, TOP);
    gp.lineTo(x + w * 0.75, TOP);
    gp.lineTo(x + w * 0.35, FOOT);
    gp.fill();
    gp.restore();
    // the frame
    gp.strokeStyle = '#f4f4f4';
    gp.lineWidth = 5;
    gp.strokeRect(x + 1, TOP + 1, w - 2, FOOT - TOP - 2);
    gp.strokeStyle = 'rgba(0,0,0,0.35)';
    gp.lineWidth = 1;
    gp.strokeRect(x + 4.5, TOP + 4.5, w - 9, FOOT - TOP - 9);
  };
  // a glass door: a leaf in a frame, a push bar, a kick plate, and a step in front of it
  const door = (x, shop) => {
    const w = 62;
    pane(x, w, shop, false);
    gp.fillStyle = '#f4f4f4';
    gp.fillRect(x, TOP, w, 12);                    // the head of the door frame
    gp.fillStyle = '#c9ccd1';
    gp.fillRect(x + 8, FOOT - 16, w - 16, 12);     // kick plate
    gm.fillStyle = '#000';
    gm.fillRect(x, TOP, w, 12);
    gm.fillRect(x + 8, FOOT - 16, w - 16, 12);
    gl.fillStyle = '#000';
    gl.fillRect(x, TOP, w, 12);
    gp.fillStyle = '#e9e9e9';
    gp.fillRect(x + w - 16, TOP + 58, 5, 34);      // push bar
    gp.fillStyle = 'rgba(0,0,0,0.4)';
    gp.fillRect(x + w - 11, TOP + 58, 1, 34);
    gm.fillStyle = '#000';
    gm.fillRect(x + w - 16, TOP + 58, 5, 34);
    gp.fillStyle = '#9a9a9a';
    gp.fillRect(x - 4, FOOT, w + 8, 8);            // the step
    return w;
  };
  LOOK_ISLAND_SHOPS.forEach((shop, k) => {
    const x = k * LOOK_ISLAND_SHOP_PX;
    const L = x + 18;                              // inside the piers
    const R = x + LOOK_ISLAND_SHOP_PX - 18;
    // the stall riser and the pavement line
    gp.fillStyle = '#8a8a8a';
    gp.fillRect(x, FOOT, LOOK_ISLAND_SHOP_PX, H - FOOT);
    gp.fillStyle = 'rgba(0,0,0,0.25)';
    gp.fillRect(x, FOOT, LOOK_ISLAND_SHOP_PX, 2);
    // the sign board: a coloured board with a rim, the trade in letters, a shadow under it
    gp.fillStyle = shop.board;
    gp.fillRect(L - 6, 8, R - L + 12, 50);
    gp.strokeStyle = 'rgba(255,255,255,0.55)';
    gp.lineWidth = 2;
    gp.strokeRect(L - 2, 12, R - L + 4, 42);
    gp.fillStyle = shop.ink;
    gp.font = '900 30px Arial, Helvetica, sans-serif';
    gp.textAlign = 'center';
    gp.textBaseline = 'middle';
    gp.fillText(shop.name, x + LOOK_ISLAND_SHOP_PX / 2, 34, R - L - 24);
    gp.fillStyle = 'rgba(0,0,0,0.3)';
    gp.fillRect(L - 6, 58, R - L + 12, 5);
    // the board is lit after dark: its own colours at two thirds
    gl.globalAlpha = 0.66;
    gl.drawImage(paint, L - 6, 8, R - L + 12, 50, L - 6, 8, R - L + 12, 50);
    gl.globalAlpha = 1;
    if (shop.plan === 'shut') {
      // a roller shutter from pier to pier, slat by slat, with a lock box
      gp.fillStyle = '#9aa0a8';
      gp.fillRect(L, TOP, R - L, FOOT - TOP);
      for (let y = TOP + 4; y < FOOT - 2; y += 7) {
        gp.fillStyle = 'rgba(0,0,0,0.22)';
        gp.fillRect(L + 2, y, R - L - 4, 2);
        gp.fillStyle = 'rgba(255,255,255,0.18)';
        gp.fillRect(L + 2, y + 2, R - L - 4, 1);
      }
      gp.fillStyle = '#5d646d';
      gp.fillRect(L, TOP, R - L, 9);
      gp.fillRect(x + LOOK_ISLAND_SHOP_PX / 2 - 10, FOOT - 14, 20, 10);
      gp.strokeStyle = '#6f7680';
      gp.lineWidth = 3;
      gp.strokeRect(L + 1, TOP + 1, R - L - 2, FOOT - TOP - 2);
    } else if (shop.plan === 'open') {
      // an open front: a dark room, crates of goods on a stand at the front, a lamp line overhead
      gp.fillStyle = '#1a1f26';
      gp.fillRect(L, TOP, R - L, FOOT - TOP);
      const room = gl.createLinearGradient(0, TOP, 0, FOOT);
      room.addColorStop(0, shop.glow);
      room.addColorStop(1, '#6b5238');
      gl.fillStyle = room;
      gl.fillRect(L, TOP, R - L, FOOT - TOP);
      gp.fillStyle = '#fff3c4';
      gp.fillRect(L + 20, TOP + 10, R - L - 40, 3);
      for (let row = 0; row < 2; row++) {
        for (let px = L + 10; px < R - 44; px += 46) {
          const y = FOOT - 34 - row * 30;
          const colour = goods[Math.floor(rnd() * goods.length)];
          gp.fillStyle = '#7a5a3a';
          gp.fillRect(px, y + 8, 40, 22);
          gp.fillStyle = colour;
          gp.fillRect(px + 3, y, 34, 12);
          gp.fillStyle = 'rgba(0,0,0,0.3)';
          gp.fillRect(px, y + 28, 40, 2);
          gl.fillStyle = 'rgba(30,20,12,0.8)';
          gl.fillRect(px, y + 8, 40, 22);
          gl.globalAlpha = 0.7;
          gl.fillStyle = colour;
          gl.fillRect(px + 3, y, 34, 12);
          gl.globalAlpha = 1;
        }
      }
    } else {
      const doorAt = shop.plan === 'door-left' ? L : shop.plan === 'door-right' ? R - 62 : x + LOOK_ISLAND_SHOP_PX / 2 - 31;
      const doorWide = door(doorAt, shop);
      // the panes fill what the door leaves, split where a pane would be wider than 3 m
      const runs = [];
      if (doorAt - L > 30) runs.push([L, doorAt - 8]);
      if (R - (doorAt + doorWide) > 30) runs.push([doorAt + doorWide + 8, R]);
      for (const [from, to] of runs) {
        const parts = Math.max(1, Math.round((to - from) / 150));
        const each = (to - from - (parts - 1) * 6) / parts;
        for (let part = 0; part < parts; part++) pane(from + part * (each + 6), each, shop, true);
      }
    }
    // the piers between neighbours, with a shadow line down the inside
    for (const px of [x, x + LOOK_ISLAND_SHOP_PX - 12]) {
      gp.fillStyle = '#cfcfcf';
      gp.fillRect(px, 0, 12, H);
      gp.fillStyle = 'rgba(0,0,0,0.18)';
      gp.fillRect(px === x ? px + 12 : px - 2, 62, 2, H - 62);
      gl.fillStyle = '#000';
      gl.fillRect(px, 0, 12, H);
      gm.fillStyle = '#000';
      gm.fillRect(px, 0, 12, H);
    }
  });
  const make = (canvas) => {
    const tex = new T.CanvasTexture(canvas);
    tex.wrapS = T.RepeatWrapping;
    tex.anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy());
    return tex;
  };
  return [make(paint), make(lit), make(mask)];
}
const LOOK_GLASS = 0.72;                          // how much of a pane is mirror at noon
function buildLookIsland() {
  lookEnv.cubeTarget = new T.WebGLCubeRenderTarget(64);
  lookEnv.cubeCam = new T.CubeCamera(1, 100, lookEnv.cubeTarget);
  const [windowMask, shopMask] = lookGlassMasks();
  for (const [material, mask] of [[buildingMat, windowMask], [shopMat, shopMask]]) {
    material.specularMap = mask;
    material.envMap = lookEnv.cubeTarget.texture;
    material.combine = T.MixOperation;
    material.reflectivity = LOOK_GLASS;
    material.needsUpdate = true;
  }
  // the shop fronts: the eight drawn for the look in place of the four the game began with
  const [shopPaint, shopLit, shopGlass] = lookIslandShopFronts();
  shopMat.map = shopPaint;
  shopMat.emissiveMap = shopLit;
  shopMat.specularMap = shopGlass;
  shopMat.needsUpdate = true;
  LOOK.islandShops = LOOK_ISLAND_SHOPS.length;
  LOOK.glass = true;
  lookBuildClouds();
}
// ---------- the island's clouds ----------
// The city's clouds are flat sheets high over the city: over the island they are out of sight, and its sky was a
// bare fade from one colour to another. With the look on the island has heaped clouds of its own: pictures that
// stand in a ring round the eye, far off and low over the horizon, lit from above, grey underneath with a flat
// base, in the colour of the hour.
const LOOK_CLOUDS = 28;
const LOOK_CLOUD_FAR = 1500;
const lookClouds = { group: new T.Group(), mats: [] };
function lookCloudPicture(seed) {
  const c = mkCanvas(256, 256);
  const g = c.getContext('2d');
  const rnd = seeded(seed);
  const base = 170;
  const puffs = 9 + Math.floor(rnd() * 4);
  for (let k = 0; k < puffs; k++) {
    const t = (k + 0.5) / puffs;
    const mid = 1 - Math.abs(t - 0.5) * 2;                 // 0 at the ends of the heap, 1 in its middle
    const r = 18 + 30 * mid * (0.6 + 0.4 * rnd()) + 6 * rnd();
    const x = 44 + t * 168 + (rnd() - 0.5) * 12;
    const y = base - r * (0.55 + 0.5 * rnd() * mid);
    const grad = g.createRadialGradient(x, y, r * 0.55, x, y, r);
    grad.addColorStop(0, 'rgba(255,255,255,1)');
    grad.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = grad;
    g.beginPath();
    g.arc(x, y, r, 0, Math.PI * 2);
    g.fill();
  }
  // the flat underside
  g.globalCompositeOperation = 'destination-out';
  const cut = g.createLinearGradient(0, base - 8, 0, base + 4);
  cut.addColorStop(0, 'rgba(0,0,0,0)');
  cut.addColorStop(1, 'rgba(0,0,0,1)');
  g.fillStyle = cut;
  g.fillRect(0, base - 8, 256, 256 - base + 8);
  // light from above, grey underneath
  g.globalCompositeOperation = 'source-atop';
  const shade = g.createLinearGradient(0, base - 70, 0, base);
  shade.addColorStop(0, 'rgba(96,112,140,0)');
  shade.addColorStop(1, 'rgba(96,112,140,0.6)');
  g.fillStyle = shade;
  g.fillRect(0, 0, 256, 256);
  return new T.CanvasTexture(c);
}
function lookBuildClouds() {
  const rnd = seeded(4127);
  for (let k = 0; k < 3; k++) {
    // a cloud leaves the sky's "no glow here" mark as it is: the glow pass does not bloom a white cloud at noon
    lookClouds.mats.push(new T.SpriteMaterial({
      map: lookCloudPicture(77 + k * 13), transparent: true, depthWrite: false, fog: false,
      blending: T.CustomBlending, blendSrc: T.SrcAlphaFactor, blendDst: T.OneMinusSrcAlphaFactor,
      blendSrcAlpha: T.ZeroFactor, blendDstAlpha: T.OneFactor,
    }));
  }
  for (let k = 0; k < LOOK_CLOUDS; k++) {
    const a = ((k + rnd() * 0.7) / LOOK_CLOUDS) * Math.PI * 2;
    const wide = 340 + rnd() * 520;
    const up = Math.pow(rnd(), 1.6) * 0.24;                // how far over the horizon, most of them low
    const cloud = new T.Sprite(lookClouds.mats[k % 3]);
    cloud.scale.set(wide, wide * 0.8, 1);
    // the flat base is 0.13 of the width under the middle of the picture: no base under 50 m over the eye
    cloud.position.set(Math.cos(a) * LOOK_CLOUD_FAR, 50 + wide * 0.14 + Math.tan(up) * LOOK_CLOUD_FAR, Math.sin(a) * LOOK_CLOUD_FAR);
    cloud.renderOrder = -1;
    lookClouds.group.add(cloud);
  }
  LOOK.clouds = LOOK_CLOUDS;
}
function updateLookClouds() {
  // the island is put in after the look is built and takes everything else out of the scene: join it here
  if (lookClouds.group.parent !== scene) scene.add(lookClouds.group);
  lookClouds.group.position.copy(camera.position);
  const white = 0.9 - 0.65 * glowAmount - 0.1 * nightAmount;     // white at noon, the sky's own colour at dusk, dim at night
  for (const material of lookClouds.mats) {
    material.color.copy(skyBot).lerp(tmpColor.set('#ffffff'), white);
    material.opacity = 0.5 + 0.45 * (1 - nightAmount);
  }
}
// ---------- the island's ground ----------
// The ground of the island is painted at one dot a metre, so near the car it is a smear. With the look on, a
// small sheet of grain that repeats every 4 m (red) and of patches that repeat every 32 m (green) is
// multiplied into it. Both average one half, so far away, where the sheet is seen small, nothing changes.
function lookGroundGrain() {
  if (LOOK.grain) return LOOK.grain;
  const size = 256;
  const rnd = seeded(41);
  const fine = new Float32Array(size * size);
  for (let k = 0; k < fine.length; k++) fine[k] = rnd();
  const coarse = new Float32Array(16 * 16);
  for (let k = 0; k < coarse.length; k++) coarse[k] = rnd();
  const data = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      // the grain: a dot and half of its four neighbours, so a pebble is two dots wide
      const at = (px, py) => fine[((py + size) % size) * size + ((px + size) % size)];
      const grain = (at(x, y) * 2 + at(x + 1, y) + at(x - 1, y) + at(x, y + 1) + at(x, y - 1)) / 6;
      // the patches: 16 values each way, smoothed between, wrapping at the edge
      const fx = x / 16;
      const fy = y / 16;
      const x0 = Math.floor(fx);
      const y0 = Math.floor(fy);
      const sx = (fx - x0) * (fx - x0) * (3 - 2 * (fx - x0));
      const sy = (fy - y0) * (fy - y0) * (3 - 2 * (fy - y0));
      const c = (cx, cy) => coarse[(cy % 16) * 16 + (cx % 16)];
      const patch = lerp(lerp(c(x0, y0), c(x0 + 1, y0), sx), lerp(c(x0, y0 + 1), c(x0 + 1, y0 + 1), sx), sy);
      const k = (y * size + x) * 4;
      data[k] = clamp(Math.round(127.5 + (grain - 0.5) * 420), 0, 255);
      data[k + 1] = clamp(Math.round(127.5 + (patch - 0.5) * 300), 0, 255);
      data[k + 2] = 128;
      data[k + 3] = 255;
    }
  }
  const tex = new T.DataTexture(data, size, size, T.RGBAFormat);
  tex.wrapS = tex.wrapT = T.RepeatWrapping;
  tex.magFilter = T.LinearFilter;
  tex.minFilter = T.LinearMipmapLinearFilter;
  tex.generateMipmaps = true;
  tex.anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy());
  tex.needsUpdate = true;
  LOOK.grain = tex;
  return tex;
}
function updateLookIsland() {
  if (!LOOK.glass) return;
  const mirror = LOOK_GLASS * (1 - nightAmount);
  buildingMat.reflectivity = mirror;
  shopMat.reflectivity = mirror;
  updateLookClouds();
}

function updateLookEnv() {
  if (Math.abs(tod - lookEnv.tod) < 0.2) return;
  lookEnv.tod = tod;
  const u = lookEnv.dome.material.uniforms;
  if (lookEnv.cubeCam) {
    // the glass shows the sky at its own brightness, the street below it, and a softer sun; no coloured cards
    u.top.value.copy(skyTop);
    u.bot.value.copy(skyBot);
    u.ground.value.copy(skyBot).multiplyScalar(0.3);
    u.sunC.value.copy(sun.color).multiplyScalar(Math.min(sun.intensity, 1.5) * 0.7);
    u.sunDir.value.copy(sun.position).sub(sun.target.position).normalize();
    for (const card of lookEnv.cards) card.visible = false;
    lookEnv.cubeCam.update(renderer, lookEnv.scene);
    for (const card of lookEnv.cards) card.visible = true;
  }
  // dimmer than the sky itself: the game's own sky light already fills the shadows, this adds the mirror
  u.top.value.copy(skyTop).multiplyScalar(0.55);
  u.bot.value.copy(skyBot).multiplyScalar(0.55);
  u.ground.value.copy(skyBot).multiplyScalar(0.1).lerp(tmpColor.set('#14151a'), 0.5);
  u.sunC.value.copy(sun.color).multiplyScalar(sun.intensity * 1.6);
  u.sunDir.value.copy(sun.position).sub(sun.target.position).normalize();
  for (const card of lookEnv.cards) card.material.color.copy(card.userData.color).multiplyScalar(glowAmount * 1.25);
  const old = lookEnv.target;
  lookEnv.target = lookEnv.pmrem.fromScene(lookEnv.scene, 0.02);
  scene.environment = lookEnv.target.texture;
  if (old) old.dispose();
}

// ---------- the wet road ----------
// After rain the street is a mirror. The whole view is drawn a second time, upside down from under the road,
// into a picture half the size; the road looks that picture up and smears it towards the eye the way wet
// tarmac does. Puddles are clear mirrors, the grain between them breaks the picture up.
const lookRefl = {
  on: false, target: null, camera: new T.PerspectiveCamera(),
  uniforms: { lookRefl: { value: null }, lookReflMatrix: { value: new T.Matrix4() }, lookReflOn: { value: 0 }, lookWetness: { value: 1 } },
};
const lookRoad = new T.MeshStandardMaterial({ roughness: 0.9, metalness: 0, envMapIntensity: 0.35 });
lookRoad.onBeforeCompile = (shader) => {
  Object.assign(shader.uniforms, lookUniforms, lookRefl.uniforms);
  shader.vertexShader = shader.vertexShader
    .replace('#include <common>', '#include <common>\nvarying vec3 vLookPos;')
    .replace('#include <project_vertex>', '#include <project_vertex>\nvLookPos = (modelMatrix * vec4(transformed, 1.0)).xyz;');
  shader.fragmentShader = shader.fragmentShader
    .replace('#include <common>', `#include <common>
      varying vec3 vLookPos;
      uniform sampler2D lookNoise;
      uniform sampler2D lookRefl;
      uniform mat4 lookReflMatrix;
      uniform float lookReflOn;
      uniform float lookWetness;
      float lookWet;
      float lookPuddle;
      vec3 lookNor;`)
    .replace('#include <map_fragment>', `#include <map_fragment>
      {
        vec2 cell = mod(vLookPos.xz + ${HALF.toFixed(1)}, ${CELL.toFixed(1)});
        float road = 1.0 - step(${ROAD.toFixed(1)}, cell.x) * step(${ROAD.toFixed(1)}, cell.y);
        float broad = texture2D(lookNoise, vLookPos.xz * 0.017).r;
        float mid = texture2D(lookNoise, vLookPos.xz * 0.061 + 0.31).g;
        lookPuddle = smoothstep(0.56, 0.66, broad * 0.7 + mid * 0.3) * mix(0.35, 1.0, road);
        float damp = smoothstep(0.3, 0.75, mid);            // the tarmac dries in patches
        lookWet = lookWetness * mix(mix(0.12, 0.3 + 0.32 * damp, road), 1.0, lookPuddle);
        vec2 grit = texture2D(lookNoise, vLookPos.xz * 0.31).gb - 0.5;
        float bump = 0.012 + 0.2 * (1.0 - lookPuddle);
        lookNor = normalize(vec3(grit.x * bump, 1.0, grit.y * bump));
        diffuseColor.rgb *= mix(1.0, 0.5, lookWet);
      }`)
    .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = mix(0.95, 0.08, lookWet * lookWet);')
    .replace('#include <normal_fragment_maps>', '#include <normal_fragment_maps>\nnormal = normalize((viewMatrix * vec4(lookNor, 0.0)).xyz);')
    .replace('#include <output_fragment>', `
      {
        vec3 lookV = normalize(cameraPosition - vLookPos);
        float fres = 0.04 + 0.96 * pow(1.0 - clamp(dot(lookV, lookNor), 0.0, 1.0), 5.0);
        vec4 rc = lookReflMatrix * vec4(vLookPos, 1.0);
        vec2 ruv = rc.xy / rc.w + lookNor.xz * 0.12;
        float spread = mix(0.075, 0.005, lookPuddle);
        vec3 refl = texture2D(lookRefl, ruv).rgb * 0.4
          + (texture2D(lookRefl, ruv + vec2(0.0, spread)).rgb + texture2D(lookRefl, ruv - vec2(0.0, spread * 0.6)).rgb) * 0.3;
        float amount = lookReflOn * lookWet * clamp(fres + 0.04, 0.0, 1.0);
        outgoingLight = outgoingLight * (1.0 - amount * 0.7) + refl * amount;
      }
      #include <output_fragment>`);
};

const lookTmp = { pos: new T.Vector3(), aim: new T.Vector3(), rot: new T.Matrix4(), size: new T.Vector2() };
let lookReflTick = 0;
function lookReflect() {
  const u = lookRefl.uniforms;
  if (!lookRefl.on) {
    u.lookReflOn.value = 0;
    return;
  }
  // The mirror is a third of the picture each way and is drawn every other frame. Between two drawings the road
  // keeps looking the last one up with the matrix it was drawn with, so the reflection stays put on the road.
  if (lookReflTick++ % LOOK.mirrorEvery && u.lookReflOn.value) return;
  camera.updateMatrixWorld();
  const { pos, aim, rot, size } = lookTmp;
  pos.setFromMatrixPosition(camera.matrixWorld);
  if (pos.y < 0.15) return;
  renderer.getDrawingBufferSize(size);
  const w = Math.max(4, Math.ceil(size.x / LOOK.mirrorSize));
  const h = Math.max(4, Math.ceil(size.y / LOOK.mirrorSize));
  if (!lookRefl.target) {
    lookRefl.target = new T.WebGLRenderTarget(w, h);
    u.lookRefl.value = lookRefl.target.texture;
  } else if (lookRefl.target.width !== w || lookRefl.target.height !== h) {
    lookRefl.target.setSize(w, h);
  }
  // the same camera, mirrored in the road
  const mirror = lookRefl.camera;
  rot.extractRotation(camera.matrixWorld);
  aim.set(0, 0, -1).applyMatrix4(rot).add(pos);
  mirror.position.set(pos.x, -pos.y, pos.z);
  mirror.up.set(0, 1, 0).applyMatrix4(rot);
  mirror.up.y = -mirror.up.y;
  mirror.lookAt(aim.x, -aim.y, aim.z);
  mirror.updateMatrixWorld();
  mirror.projectionMatrix.copy(camera.projectionMatrix);
  mirror.projectionMatrixInverse.copy(camera.projectionMatrixInverse);
  u.lookReflMatrix.value.set(0.5, 0, 0, 0.5, 0, 0.5, 0, 0.5, 0, 0, 0.5, 0.5, 0, 0, 0, 1)
    .multiply(mirror.projectionMatrix).multiply(mirror.matrixWorldInverse);
  // the mirror shows the street and the cars near by; people and far traffic are left out of it
  for (const v of vehicles) {
    const near = dist2(v.x, v.z, pos.x, pos.z) < 80 * 80;
    if (near === !!v.mesh.userData.mirrored) continue;
    v.mesh.userData.mirrored = near;
    v.mesh.traverse((o) => (near ? o.layers.enable(1) : o.layers.disable(1)));
  }
  const shown = LOOK.under.map((mesh) => mesh.visible);
  LOOK.under.forEach((mesh) => (mesh.visible = false));
  const shadows = renderer.shadowMap.autoUpdate;
  renderer.shadowMap.autoUpdate = false;
  renderer.setRenderTarget(lookRefl.target);
  renderer.render(scene, mirror);
  renderer.setRenderTarget(null);
  renderer.shadowMap.autoUpdate = shadows;
  LOOK.under.forEach((mesh, k) => (mesh.visible = shown[k]));
  u.lookReflOn.value = 1;
}

// ---------- lights that move with you ----------
// Every shop and sign throws light, but a street has hundreds: two real lights are handed to the nearest ones.
const lookLights = [];
function buildLookLights() {
  for (let k = 0; k < 2; k++) {
    const light = new T.PointLight(0xffffff, 0, 30, 1.0);
    light.userData = { spot: null, level: 0 };
    lookLights.push(light);
    scene.add(light);
  }
}
let lookLightTick = 0;
function updateLookLights() {
  const cx = camera.position.x;
  const cz = camera.position.z;
  if (lookLightTick++ % 12 === 0) {
    const near = LK.spots
      .map((spot) => [dist2(spot.x, spot.z, cx, cz), spot])
      .filter((entry) => entry[0] < 60 * 60)
      .sort((a, b) => a[0] - b[0])
      .slice(0, lookLights.length)
      .map((entry) => entry[1]);
    for (const light of lookLights) light.userData.want = near.includes(light.userData.spot);
    for (const spot of near) {
      if (lookLights.some((light) => light.userData.spot === spot)) continue;
      const free = lookLights.find((light) => !light.userData.want && light.userData.level < 0.02);
      if (!free) continue;
      free.userData.spot = spot;
      free.userData.want = true;
      free.position.set(spot.x, spot.y, spot.z);
      free.color.copy(spot.color);
    }
  }
  for (const light of lookLights) {
    const d = light.userData;
    d.level += ((d.want ? 1 : 0) - d.level) * 0.12;
    light.intensity = d.spot ? d.level * d.spot.power * glowAmount * 0.36 : 0;
  }
}

// ---------- a car with a shaped body ----------
// The body is one surface: at every station down the car a half cross-section is laid out from the centre line
// to the lower edge (hood or roof, glass or fender top, flank, tuck-under), from measured heights and widths.
// Wheel arches are cut out of its lower edge, glass and stripes are patches of the same surface lifted a few
// millimetres, lamps sit in housings, and the tyres have a shoulder. Lengths in metres, +z is the nose.
const LOOK_CARS = {
  muscle: {
    arch: 0.45, axleY: 0.36, mid: 0.62, tuck: 0.15, track: 0.83,
    //        z from the tail (-) to the nose (+), value
    belt: [[-2.4, 0.9], [-1.9, 0.955], [-1.3, 0.99], [-0.5, 0.94], [0.8, 0.92], [1.6, 0.89], [2.4, 0.845]],
    deck: [[-2.4, 0.975], [-1.95, 0.985], [-1.7, 1.0], [-0.75, 1.335], [-0.2, 1.385], [0.25, 1.36], [0.95, 0.955], [1.7, 0.93], [2.4, 0.875]],
    top: [[-2.4, 0.8], [-1.75, 0.8], [-0.75, 0.7], [0.25, 0.7], [0.95, 0.8], [2.4, 0.8]],        // half width of the top, as a share of the body
    wide: [[-2.4, 1], [-1.5, 1], [-0.2, 0.955], [1.0, 0.97], [1.5, 1], [2.4, 1]],              // the flanks pinch in at the doors
    low: [[-2.4, 0.36], [-1.9, 0.3], [1.9, 0.28], [2.4, 0.3]],
    hood: [[-2.4, 0], [0.9, 0], [1.15, 0.035], [2.0, 0.03], [2.4, 0]],                        // a raised centre down the hood
    glass: {
      front: [0.31, 0.9], rear: [-1.62, -0.81], door: [-0.21, 0.93], quarter: [-1.3, -0.3],
    },
    stripes: [[0.99, 2.37], [-0.75, 0.26], [-2.37, -1.66]],
    doors: [0.82, -0.27],
  },
  // Run 16: the other six kinds. A belt line has to clear the top of each wheel arch (axleY + arch) by 0.09 m.
  // doors: front edge, rear edge, and for four doors the pillar between them. lamp: [width as a share of the
  // face, height in m] for square headlamps (none: four round ones). wheel: the size of the wheels against 0.72 m.
  sedan: {
    arch: 0.44, axleY: 0.36, mid: 0.62, tuck: 0.15, track: 0.8,
    belt: [[-2.25, 0.93], [-1.7, 0.965], [-0.9, 0.97], [0.3, 0.95], [1.2, 0.93], [2.25, 0.86]],
    deck: [[-2.25, 0.985], [-1.75, 1.0], [-1.5, 1.01], [-0.8, 1.41], [-0.3, 1.45], [0.25, 1.43], [1.0, 0.99], [1.6, 0.96], [2.25, 0.885]],
    top: [[-2.25, 0.8], [-1.6, 0.8], [-0.8, 0.72], [0.25, 0.72], [1.0, 0.8], [2.25, 0.8]],
    wide: [[-2.25, 1], [-1.4, 1], [-0.2, 0.97], [1.0, 0.98], [1.5, 1], [2.25, 1]],
    low: [[-2.25, 0.36], [-1.8, 0.3], [1.8, 0.28], [2.25, 0.3]],
    hood: [[-2.25, 0], [0.95, 0], [1.2, 0.02], [1.9, 0.018], [2.25, 0]],
    glass: { front: [0.33, 0.95], rear: [-1.42, -0.86], door: [-0.2, 0.96], quarter: [-1.36, -0.32] },
    doors: [0.9, -1.2, -0.26],
    lamp: [0.36, 0.11], tailLamps: [0.5, 0.76],
  },
  sports: {
    arch: 0.42, axleY: 0.36, mid: 0.56, tuck: 0.2, track: 0.84,
    belt: [[-2.2, 0.9], [-1.364, 0.95], [-0.3, 0.86], [0.6, 0.84], [1.364, 0.9], [1.9, 0.8], [2.2, 0.7]],
    deck: [[-2.2, 0.95], [-1.7, 0.985], [-1.25, 1.0], [-0.55, 1.19], [-0.1, 1.215], [0.3, 1.19], [1.15, 0.9], [1.5, 0.915], [1.9, 0.82], [2.2, 0.72]],
    top: [[-2.2, 0.82], [-1.4, 0.8], [-0.55, 0.66], [0.3, 0.66], [1.15, 0.8], [2.2, 0.78]],
    wide: [[-2.2, 0.98], [-1.4, 1], [-0.1, 0.94], [0.9, 0.96], [1.45, 1], [2.2, 0.96]],
    low: [[-2.2, 0.34], [-1.8, 0.24], [1.8, 0.2], [2.2, 0.22]],
    hood: [[-2.2, 0], [1.1, 0], [1.4, 0.02], [2.0, 0.012], [2.2, 0]],
    glass: { front: [0.38, 1.08], rear: [-1.2, -0.62], door: [-0.5, 1.05], quarter: null },
    doors: [0.75, -0.45],
    lamp: [0.3, 0.055], tailLamps: [0.45, 0.72], bars: false, wing: true,
  },
  pickup: {
    arch: 0.52, axleY: 0.41, mid: 0.74, tuck: 0.08, track: 0.87, wheel: 1.14,
    belt: [[-2.55, 1.1], [-1.0, 1.12], [0.4, 1.1], [1.6, 1.08], [2.55, 1.02]],
    deck: [[-2.55, 1.125], [-0.7, 1.14], [-0.5, 1.72], [-0.1, 1.79], [0.5, 1.76], [1.1, 1.15], [1.8, 1.13], [2.55, 1.06]],
    top: [[-2.55, 0.9], [-0.7, 0.9], [-0.5, 0.74], [0.5, 0.74], [1.1, 0.84], [2.55, 0.84]],
    wide: [[-2.55, 1], [2.55, 1]],
    low: [[-2.55, 0.46], [-2.0, 0.42], [2.0, 0.4], [2.55, 0.44]],
    hood: [[-2.55, 0], [1.05, 0], [1.3, 0.03], [2.2, 0.03], [2.55, 0]],
    glass: { front: [0.55, 1.03], rear: [-0.67, -0.53], door: [-0.4, 1.0], quarter: null },
    doors: [0.95, -0.5],
    lamp: [0.3, 0.14], tailLamps: [0.8], bed: [-2.35, -0.8],
  },
  van: {
    arch: 0.47, axleY: 0.38, mid: 0.7, tuck: 0.07, track: 0.87, wheel: 1.06,
    belt: [[-2.5, 1.15], [0.8, 1.15], [1.7, 1.08], [2.5, 0.98]],
    deck: [[-2.5, 1.9], [-2.2, 1.95], [0.9, 1.95], [1.25, 1.85], [1.85, 1.16], [2.5, 1.03]],
    top: [[-2.5, 0.86], [1.2, 0.86], [1.9, 0.84], [2.5, 0.82]],
    wide: [[-2.5, 1], [2.5, 1]],
    low: [[-2.5, 0.4], [-2.0, 0.36], [2.0, 0.34], [2.5, 0.38]],
    hood: [[-2.5, 0], [2.5, 0]],
    glass: { front: [1.28, 1.8], rear: null, door: [0.75, 1.75], quarter: null },
    doors: [1.62, 0.62, -0.7],
    lamp: [0.3, 0.14], tall: true,
  },
};
// the same body at another length (every distance down the car is multiplied), with something added
function lookStretch(d, k, more) {
  const zs = (list) => list.map((p) => [p[0] * k, p[1]]);
  const span = (r) => r && r.map((z) => z * k);
  return Object.assign({}, d, {
    belt: zs(d.belt), deck: zs(d.deck), top: zs(d.top), wide: zs(d.wide), low: zs(d.low), hood: zs(d.hood),
    glass: { front: span(d.glass.front), rear: span(d.glass.rear), door: span(d.glass.door), quarter: span(d.glass.quarter) },
    stripes: (d.stripes || []).map(span), doors: d.doors.map((z) => z * k),
  }, more);
}
LOOK_CARS.taxi = lookStretch(LOOK_CARS.sedan, 1, { sign: true });
LOOK_CARS.police = lookStretch(LOOK_CARS.sedan, 4.6 / 4.5, { track: 0.82, bar: true, panel: true });

// a curve through measured points that never overshoots them
function lookCurve(points) {
  const n = points.length;
  const xs = points.map((p) => p[0]);
  const ys = points.map((p) => p[1]);
  const d = [];
  for (let i = 0; i < n - 1; i++) d.push((ys[i + 1] - ys[i]) / (xs[i + 1] - xs[i]));
  const m = [d[0]];
  for (let i = 1; i < n - 1; i++) m.push(d[i - 1] * d[i] <= 0 ? 0 : (d[i - 1] + d[i]) / 2);
  m.push(d[n - 2]);
  for (let i = 0; i < n - 1; i++) {
    if (d[i] === 0) {
      m[i] = m[i + 1] = 0;
      continue;
    }
    const a = m[i] / d[i];
    const b = m[i + 1] / d[i];
    const s = a * a + b * b;
    if (s > 9) {
      const t = 3 / Math.sqrt(s);
      m[i] = t * a * d[i];
      m[i + 1] = t * b * d[i];
    }
  }
  return (x) => {
    const v = clamp(x, xs[0], xs[n - 1]);
    let i = 0;
    while (i < n - 2 && v > xs[i + 1]) i++;
    const h = xs[i + 1] - xs[i];
    const t = (v - xs[i]) / h;
    const t2 = t * t;
    const t3 = t2 * t;
    return (2 * t3 - 3 * t2 + 1) * ys[i] + (t3 - 2 * t2 + t) * h * m[i] + (-2 * t3 + 3 * t2) * ys[i + 1] + (t3 - t2) * h * m[i + 1];
  };
}

// the body surface: (z, v) -> point. v runs from 0 on the centre line over the top (0..4), down the glass (4..8),
// the upper flank (8..11) and the lower flank (11..14); negative v is the other side of the car.
const LOOK_SEG = [0, 4, 8, 11, 14];
const LOOK_BULGE = [0.012, 0.016, 0.014, 0.03];
function lookCarSurface(t, d) {
  const half = t.len / 2;
  const W = t.wid / 2;
  const belt = lookCurve(d.belt);
  const deck = lookCurve(d.deck);
  const top = lookCurve(d.top);
  const wide = lookCurve(d.wide);
  const low = lookCurve(d.low);
  const hood = lookCurve(d.hood);
  const axles = [t.len * 0.31, -t.len * 0.31];
  const ends = 0.36;                                       // the nose and tail round off over this length
  return (z, vIn) => {
    const side = vIn < 0 ? -1 : 1;
    const v = Math.min(Math.abs(vIn), 14);
    const zz = clamp(z, -half, half);
    const e = clamp((Math.abs(zz) - (half - ends)) / ends, 0, 1);
    const round = 1 - Math.sqrt(1 - e * e);
    let yLow = low(zz) + 0.17 * round;
    let flare = 0;
    for (const za of axles) {
      const dz = zz - za;
      if (Math.abs(dz) >= d.arch) continue;
      yLow = Math.max(yLow, d.axleY + Math.sqrt(d.arch * d.arch - dz * dz));
      flare = Math.max(flare, 1 - Math.abs(dz) / d.arch);
    }
    const yBelt = belt(zz) - 0.05 * round;
    const yDeck = Math.max(deck(zz) - 0.07 * round, yBelt + 0.014);
    const wMax = W * wide(zz) * (1 - d.tuck * round) + 0.03 * smooth(0, 0.6, flare);
    const wBelt = wMax - 0.055;
    const wTop = Math.min(top(zz) * W * (1 - d.tuck * round), wBelt - 0.03);
    const yMid = Math.min(Math.max(d.mid, yLow + 0.035), yBelt - 0.05);
    const P = [[0, yDeck + hood(zz)], [wTop, yDeck - 0.03], [wBelt, yBelt], [wMax, yMid], [wMax - 0.04, yLow]];
    let s = 0;
    while (s < 3 && v > LOOK_SEG[s + 1]) s++;
    const f = (v - LOOK_SEG[s]) / (LOOK_SEG[s + 1] - LOOK_SEG[s]);
    const a = P[s];
    const b = P[s + 1];
    // every panel is a little full: it bows out from the straight line between its edges
    const dx = b[0] - a[0];
    const dy = b[1] - a[1];
    const len = Math.hypot(dx, dy) || 1;
    const bow = LOOK_BULGE[s] * Math.sin(Math.PI * f);
    return [side * (lerp(a[0], b[0], f) - (dy / len) * bow), lerp(a[1], b[1], f) + (dx / len) * bow, zz];
  };
}

// geometry is gathered per material: one mesh each when the car is done
function lookBin() {
  return { pos: [], nor: [], idx: [] };
}
// a patch of the body surface, lifted off it (glass, stripes, seams)
function lookPatch(bin, surf, half, z0, z1, v0, v1, nz, nv, lift) {
  const base = bin.pos.length / 3;
  const e = 0.004;
  for (let a = 0; a <= nz; a++) {
    for (let b = 0; b <= nv; b++) {
      const z = lerp(z0, z1, a / nz);
      const v = lerp(v0, v1, b / nv);
      const p = surf(z, v);
      const za = Math.max(-half, z - e);
      const zb = Math.min(half, z + e);
      const pa = surf(za, v);
      const pb = surf(zb, v);
      const va = surf(z, v - e * 6);
      const vb = surf(z, v + e * 6);
      const tz = [pb[0] - pa[0], pb[1] - pa[1], pb[2] - pa[2]];
      const tv = [vb[0] - va[0], vb[1] - va[1], vb[2] - va[2]];
      let nx = tv[1] * tz[2] - tv[2] * tz[1];
      let ny = tv[2] * tz[0] - tv[0] * tz[2];
      let nzv = tv[0] * tz[1] - tv[1] * tz[0];
      const l = Math.hypot(nx, ny, nzv) || 1;
      nx /= l;
      ny /= l;
      nzv /= l;
      if (nx * p[0] + ny * (p[1] - 0.6) < 0) {             // point away from the middle of the car
        nx = -nx;
        ny = -ny;
        nzv = -nzv;
      }
      bin.pos.push(p[0] + nx * lift, p[1] + ny * lift, p[2] + nzv * lift);
      bin.nor.push(nx, ny, nzv);
    }
  }
  const row = nv + 1;
  for (let a = 0; a < nz; a++) {
    for (let b = 0; b < nv; b++) {
      const i0 = base + a * row + b;
      const quad = [i0, i0 + 1, i0 + row + 1, i0 + row];
      // wind each quad so its face looks the way its normals do
      const P0 = quad.map((i) => [bin.pos[i * 3], bin.pos[i * 3 + 1], bin.pos[i * 3 + 2]]);
      const ux = P0[1][0] - P0[0][0];
      const uy = P0[1][1] - P0[0][1];
      const uz = P0[1][2] - P0[0][2];
      const wx = P0[3][0] - P0[0][0];
      const wy = P0[3][1] - P0[0][1];
      const wz = P0[3][2] - P0[0][2];
      const fx = uy * wz - uz * wy;
      const fy = uz * wx - ux * wz;
      const fz = ux * wy - uy * wx;
      const facing = fx * bin.nor[i0 * 3] + fy * bin.nor[i0 * 3 + 1] + fz * bin.nor[i0 * 3 + 2];
      if (facing >= 0) bin.idx.push(quad[0], quad[1], quad[2], quad[0], quad[2], quad[3]);
      else bin.idx.push(quad[0], quad[2], quad[1], quad[0], quad[3], quad[2]);
    }
  }
}
// any ready-made shape, moved into place
const lookPlace = new T.Object3D();
function lookSolid(bin, geo, x, y, z, rx, ry, rz) {
  lookPlace.position.set(x, y, z);
  lookPlace.rotation.set(rx || 0, ry || 0, rz || 0);
  lookPlace.updateMatrix();
  const g = geo.clone().applyMatrix4(lookPlace.matrix);
  const base = bin.pos.length / 3;
  const pos = g.attributes.position.array;
  const nor = g.attributes.normal.array;
  for (let k = 0; k < pos.length; k++) {
    bin.pos.push(pos[k]);
    bin.nor.push(nor[k]);
  }
  const index = g.index.array;
  for (let k = 0; k < index.length; k++) bin.idx.push(base + index[k]);
  g.dispose();
}
const lookBoxIn = (bin, sx, sy, sz, x, y, z) => lookSolid(bin, new T.BoxGeometry(sx, sy, sz), x, y, z);
const lookRod = (bin, r, len, x, y, z, sides) => lookSolid(bin, new T.CylinderGeometry(r, r, len, sides || 16), x, y, z, Math.PI / 2, 0, 0);   // lies along z
function lookBinMesh(bin, material) {
  const geo = new T.BufferGeometry();
  geo.setAttribute('position', new T.Float32BufferAttribute(bin.pos, 3));
  geo.setAttribute('normal', new T.Float32BufferAttribute(bin.nor, 3));
  geo.setIndex(bin.idx);
  const mesh = new T.Mesh(geo, material);
  mesh.castShadow = true;
  return mesh;
}

const lookPaints = {};
const lookPaint = (hex) => lookPaints[hex] || (lookPaints[hex] = new T.MeshPhysicalMaterial({
  color: hex, metalness: 0.5, roughness: 0.38, clearcoat: 1, clearcoatRoughness: 0.06, envMapIntensity: 1.5,
}));
const lookCarMats = {
  glass: new T.MeshStandardMaterial({ color: '#070b11', roughness: 0.05, metalness: 0.9, envMapIntensity: 2.4, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }),
  seam: new T.MeshStandardMaterial({ color: '#0b0c0f', roughness: 0.7, metalness: 0.1, envMapIntensity: 0.4, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1 }),
  stripe: new T.MeshPhysicalMaterial({ color: '#f1ede4', roughness: 0.45, metalness: 0.1, clearcoat: 1, clearcoatRoughness: 0.07, polygonOffset: true, polygonOffsetFactor: -1.5, polygonOffsetUnits: -1.5 }),
  dark: new T.MeshStandardMaterial({ color: '#111216', roughness: 0.62, metalness: 0.3, envMapIntensity: 0.6, side: T.DoubleSide }),
  chrome: new T.MeshStandardMaterial({ color: '#e3e7ee', roughness: 0.14, metalness: 1, envMapIntensity: 2.3 }),
  tyre: new T.MeshStandardMaterial({ color: '#0f1013', roughness: 0.92, metalness: 0, envMapIntensity: 0.35 }),
  rim: new T.MeshStandardMaterial({ color: '#c9ced8', roughness: 0.22, metalness: 1, envMapIntensity: 2.1 }),
  shade: new T.MeshBasicMaterial({ map: radialTexture('rgba(0,0,0,0.62)', 'rgba(0,0,0,0)'), transparent: true, depthWrite: false }),
  // what is seen through the glass: dim, and with some of the sky on it, as through a tinted pane
  cabin: new T.MeshStandardMaterial({ color: '#3a352f', roughness: 0.55, metalness: 0.1, envMapIntensity: 0.45, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3 }),
  wheel: new T.MeshStandardMaterial({ color: '#17181c', roughness: 0.5, metalness: 0.2, envMapIntensity: 0.6, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4 }),
};
const lookCarCache = {};

function lookCarParts(type) {
  if (lookCarCache[type]) return lookCarCache[type];
  const t = VEHICLE_TYPES[type];
  const d = LOOK_CARS[type];
  const half = t.len / 2;
  const surf = lookCarSurface(t, d);
  const bins = { paint: lookBin(), glass: lookBin(), seam: lookBin(), stripe: lookBin(), dark: lookBin(), chrome: lookBin(), front: lookBin(), tail: lookBin(), sign: lookBin(), cabin: lookBin(), wheel: lookBin() };
  const hoodZ = d.glass.front[1] + 0.055;                 // where the hood meets the windshield
  const roofZ = d.deck.reduce((best, p) => (p[1] > best[1] ? p : best))[0];
  const roofY = surf(roofZ, 0)[1];

  // the body, and a flat face closing each end
  lookPatch(bins.paint, surf, half, -half, half, -14, 14, 96, 28, 0);
  for (const end of [-1, 1]) {
    const ring = [];
    for (let v = -14; v <= 14; v++) ring.push(surf(end * half, v));
    const yMid = (ring[14][1] + ring[0][1]) / 2;
    const base = bins.paint.pos.length / 3;
    bins.paint.pos.push(0, yMid, end * (half + 0.012));
    bins.paint.nor.push(0, 0, end);
    for (const p of ring) {
      bins.paint.pos.push(p[0], p[1], p[2]);
      bins.paint.nor.push(0, 0, end);
    }
    for (let k = 0; k < ring.length; k++) {
      const a = base + 1 + k;
      const b = base + 1 + ((k + 1) % ring.length);
      if (end > 0) bins.paint.idx.push(base, b, a);
      else bins.paint.idx.push(base, a, b);
    }
  }

  // glass in a dark surround: windshield, rear window, a door glass and a quarter glass each side
  const pane = (z0, z1, v0, v1, nz, nv) => {
    lookPatch(bins.seam, surf, half, z0 - 0.022, z1 + 0.022, v0 - Math.sign(v1 - v0) * 0.22, v1 + Math.sign(v1 - v0) * 0.22, nz, nv, 0.0025);
    lookPatch(bins.glass, surf, half, z0, z1, v0, v1, nz, nv, 0.005);
  };
  pane(d.glass.front[0], d.glass.front[1], -3.45, 3.45, 10, 14);
  if (d.glass.rear) pane(d.glass.rear[0], d.glass.rear[1], -3.35, 3.35, 12, 14);
  for (const side of [-1, 1]) {
    pane(d.glass.door[0], d.glass.door[1], side * 4.45, side * 7.72, 14, 5);
    if (d.glass.quarter) pane(d.glass.quarter[0], d.glass.quarter[1], side * 4.45, side * 7.72, 12, 5);
    // door seams, and a dark sill under the doors
    for (const z of d.doors) lookPatch(bins.seam, surf, half, z - 0.007, z + 0.007, side * 8, side * 13.7, 1, 12, 0.002);
    lookPatch(bins.seam, surf, half, d.doors[1], d.doors[0], side * 13.3, side * 13.33, 8, 1, 0.002);
    lookPatch(bins.seam, surf, half, -half * 0.42, half * 0.42, side * 13.45, side * 14, 10, 2, 0.003);
    // the edge of the hood
    lookPatch(bins.seam, surf, half, hoodZ + 0.015, half - 0.16, side * 3.86, side * 3.93, 14, 1, 0.002);
    // twin stripes over hood, roof and tail
    for (const [z0, z1] of d.stripes || []) lookPatch(bins.stripe, surf, half, z0, z1, side * 0.42, side * 1.5, 16, 4, 0.003);
    // a mirror and a door handle
    const m = surf(d.doors[0] - 0.12, side * 8);
    lookBoxIn(bins.paint, 0.17, 0.1, 0.08, m[0] + side * 0.1, m[1] + 0.07, m[2]);
    lookBoxIn(bins.dark, 0.05, 0.04, 0.05, m[0] + side * 0.01, m[1] + 0.03, m[2]);
    const hd = surf(d.doors[1] + 0.2, side * 8.7);
    lookBoxIn(bins.chrome, 0.022, 0.028, 0.13, hd[0] + side * 0.012, hd[1], hd[2]);
    if (d.doors.length > 2) {                              // four doors: a handle on the front one as well
      const hf = surf(d.doors[2] + 0.2, side * 8.7);
      lookBoxIn(bins.chrome, 0.022, 0.028, 0.13, hf[0] + side * 0.012, hf[1], hf[2]);
    }
    // a patrol car: the doors in black
    if (d.panel) lookPatch(bins.seam, surf, half, d.doors[1], d.doors[0], side * 8.15, side * 13.2, 24, 10, 0.0035);
  }
  lookPatch(bins.seam, surf, half, hoodZ, hoodZ + 0.014, -3.9, 3.9, 1, 16, 0.002);                         // hood, at the windshield
  // Behind the glass: the backs of the seats with their head rests, the shelf under the rear window, the
  // steering wheel on the right (Indonesia drives on the left). The body is one closed skin with the glass laid
  // on it, so the cabin is laid on the glass in its turn: a rounded patch is eight strips, narrower towards its ends.
  const seat = (z0, z1, v0, v1) => {
    for (let q = 0; q < 8; q++) {
      const end = Math.abs((q + 0.5) / 4 - 1);                           // 0 in the middle of the patch, 1 at an end
      const share = end <= 0.5 ? 1 : Math.sqrt(1 - ((end - 0.5) / 0.56) ** 2);
      const inset = ((v1 - v0) * (1 - share)) / 2;
      lookPatch(bins.cabin, surf, half, lerp(z0, z1, q / 8), lerp(z0, z1, (q + 1) / 8), v0 + inset, v1 - inset, 1, 3, 0.0075);
    }
  };
  const shield = (k) => lerp(d.glass.front[0], d.glass.front[1], k);     // 0 at the roof, 1 at the hood
  for (const side of [-1, 1]) {
    seat(shield(0.16), shield(0.4), side * 1.05, side * 2.35);           // a head rest
    seat(shield(0.46), shield(0.93), side * 0.8, side * 2.7);            // the back of a front seat
    if (d.glass.rear) {
      const rear = (k) => lerp(d.glass.rear[1], d.glass.rear[0], k);     // 0 at the roof, 1 at the trunk
      seat(rear(0.3), rear(0.56), side * 1.05, side * 2.3);
    }
    // through a door: the front seat stands at the pillar end of the glass, its head rest over it
    const doorLen = d.glass.door[1] - d.glass.door[0];
    seat(d.glass.door[0] + doorLen * 0.1, d.glass.door[0] + doorLen * 0.3, side * 4.8, side * 5.5);
    seat(d.glass.door[0] + doorLen * 0.06, d.glass.door[0] + doorLen * 0.36, side * 5.75, side * 7.7);
    if (d.glass.quarter && !d.bed) {
      const quarterLen = d.glass.quarter[1] - d.glass.quarter[0];
      seat(d.glass.quarter[0] + quarterLen * 0.22, d.glass.quarter[0] + quarterLen * 0.6, side * 5.6, side * 7.7);
    }
  }
  if (d.glass.rear) {
    const rear = (k) => lerp(d.glass.rear[1], d.glass.rear[0], k);
    lookPatch(bins.cabin, surf, half, rear(0.64), rear(0.94), -2.9, 2.9, 3, 10, 0.0075);                   // the shelf and the top of the rear seat
  }
  {
    const right = surf(shield(0.7), 1.75)[0] < 0 ? 1 : -1;               // the car looks along +z: its right is -x
    const at = surf(shield(0.7), right * 1.75);
    const next = surf(shield(0.7) + 0.02, right * 1.75);
    const slope = Math.atan2(at[1] - next[1], next[2] - at[2]);          // how far the windshield leans back
    const ring = new T.TorusGeometry(0.15, 0.017, 6, 22).scale(1, 1, 0.3);
    lookSolid(bins.wheel, ring, at[0], at[1] + 0.012 * Math.cos(slope), at[2] + 0.012 * Math.sin(slope), -(Math.PI / 2 - slope), 0, 0);
    lookSolid(bins.wheel, new T.BoxGeometry(0.28, 0.03, 0.008), at[0], at[1] + 0.012 * Math.cos(slope), at[2] + 0.012 * Math.sin(slope), -(Math.PI / 2 - slope), 0, 0);
  }
  LOOK.cabins = (LOOK.cabins || 0) + 1;
  if (d.glass.rear && !d.bed) lookPatch(bins.seam, surf, half, d.glass.rear[0] - 0.1, d.glass.rear[0] - 0.087, -3.7, 3.7, 1, 16, 0.002);   // trunk lid
  // a pickup: the load bed is a dark well between the painted sides
  if (d.bed) lookPatch(bins.seam, surf, half, d.bed[0], d.bed[1], -3.35, 3.35, 12, 8, 0.004);

  // the nose: a grille panel between four round lamps, a bright bumper, a dark apron
  const nose = surf(half, 0);
  const noseLow = surf(half, 14);
  const faceW = Math.abs(noseLow[0]);
  const gy = (nose[1] + noseLow[1]) / 2 + 0.03;
  const rearY = d.wheel ? surf(-half, 14)[1] : 0.47;       // the rear bumper: under a body that rides high, lower on the rest
  lookBoxIn(bins.dark, faceW * 1.86, 0.2, 0.05, 0, gy, half + 0.005);
  lookBoxIn(bins.chrome, faceW * 1.9, 0.018, 0.07, 0, gy + 0.108, half + 0.01);
  lookBoxIn(bins.chrome, faceW * 1.9, 0.018, 0.07, 0, gy - 0.108, half + 0.01);
  if (d.bars !== false) for (let k = -3; k <= 3; k++) lookBoxIn(bins.chrome, 0.012, 0.19, 0.065, k * faceW * 0.1, gy, half + 0.006);
  for (const side of [-1, 1]) {
    if (d.lamp) {
      lookBoxIn(bins.chrome, faceW * d.lamp[0] + 0.03, d.lamp[1] + 0.03, 0.05, side * faceW * (0.9 - d.lamp[0] / 2), gy, half + 0.012);
      lookBoxIn(bins.front, faceW * d.lamp[0], d.lamp[1], 0.052, side * faceW * (0.9 - d.lamp[0] / 2), gy, half + 0.02);
    } else {
      for (const part of [0.56, 0.8]) {
        lookRod(bins.chrome, 0.082, 0.05, side * faceW * part, gy, half + 0.02, 20);
        lookRod(bins.front, 0.066, 0.052, side * faceW * part, gy, half + 0.024, 20);
      }
    }
    lookBoxIn(bins.chrome, 0.1, 0.11, 0.3, side * (faceW + 0.07), noseLow[1] + 0.0, half - 0.14);          // bumper ends wrap round
    lookBoxIn(bins.chrome, 0.1, 0.11, 0.3, side * (faceW + 0.07), rearY, -half + 0.14);
    lookBoxIn(bins.front, 0.05, 0.06, 0.16, side * (faceW + 0.095), gy - 0.02, half - 0.33);                 // side markers
    lookBoxIn(bins.tail, 0.05, 0.06, 0.16, side * (faceW + 0.095), rearY + 0.27, -half + 0.33);
  }
  lookBoxIn(bins.chrome, faceW * 2 + 0.2, 0.11, 0.1, 0, noseLow[1], half + 0.045);
  lookBoxIn(bins.dark, faceW * 1.9, 0.2, 0.34, 0, noseLow[1] - 0.13, half - 0.2);
  // the tail: a dark panel with three lamps a side, a bright bumper, an apron with the plate and two pipes
  const tail = surf(-half, 0);
  const tailLow = surf(-half, 14);
  const ty = (tail[1] + tailLow[1]) / 2 + 0.035;
  const tailParts = d.tailLamps || [0.34, 0.54, 0.74];
  const tailW = d.tailLamps ? 0.24 : 0.17;
  if (!d.tall) lookBoxIn(bins.dark, faceW * 1.8, 0.18, 0.05, 0, ty, -half - 0.005);
  if (d.tall) lookBoxIn(bins.glass, faceW * 1.45, 0.44, 0.02, 0, tail[1] - 0.42, -half - 0.014);
  for (const side of [-1, 1]) {
    if (d.tall) lookBoxIn(bins.tail, 0.11, 0.46, 0.05, side * faceW * 0.9, ty - 0.1, -half - 0.012);
    else for (const part of tailParts) lookBoxIn(bins.tail, faceW * tailW, 0.115, 0.05, side * faceW * part, ty, -half - 0.02);
    lookRod(bins.chrome, 0.045, 0.16, side * 0.5, 0.33, -half + 0.02, 12);
  }
  if (!d.tall) {
    lookBoxIn(bins.chrome, faceW * 1.84, 0.014, 0.06, 0, ty + 0.098, -half - 0.012);
    lookBoxIn(bins.chrome, faceW * 1.84, 0.014, 0.06, 0, ty - 0.098, -half - 0.012);
  }
  // a low wing on two posts, a lit sign on a cab
  if (d.wing) {
    lookBoxIn(bins.paint, t.wid * 0.84, 0.035, 0.3, 0, tail[1] + 0.2, -half + 0.26);
    for (const side of [-1, 1]) lookBoxIn(bins.dark, 0.05, 0.2, 0.12, side * t.wid * 0.3, tail[1] + 0.09, -half + 0.28);
  }
  if (d.sign) {
    lookBoxIn(bins.dark, 0.7, 0.04, 0.34, 0, roofY + 0.015, roofZ);
    lookBoxIn(bins.sign, 0.62, 0.2, 0.3, 0, roofY + 0.13, roofZ);
  }
  lookBoxIn(bins.chrome, faceW * 2 + 0.2, 0.11, 0.1, 0, rearY, -half - 0.045);
  lookBoxIn(bins.dark, faceW * 1.9, 0.22, 0.34, 0, rearY - 0.11, -half + 0.2);
  lookBoxIn(bins.stripe, 0.32, 0.12, 0.012, 0, rearY - 0.11, -half + 0.024);
  // underneath: a floor, and a liner in each wheel arch so the road does not show through
  lookBoxIn(bins.dark, 1.24, 0.06, t.len - 0.9, 0, 0.27, 0);
  for (const za of [t.len * 0.31, -t.len * 0.31]) {
    for (const side of [-1, 1]) {
      const liner = new T.CylinderGeometry(d.arch + 0.02, d.arch + 0.02, 0.46, 18, 1, true, 0, Math.PI);
      lookSolid(bins.dark, liner, side * (t.wid / 2 - 0.27), d.axleY, za, 0, 0, Math.PI / 2);
      lookBoxIn(bins.dark, 0.04, 0.62, 0.98, side * 0.6, d.axleY + 0.2, za);                       // the inner wall of the wheel house
    }
  }

  // a wheel: a tyre with a rounded shoulder, a dished rim, five spokes, a hub
  const tyre = new T.LatheGeometry([[0.212, -0.132], [0.3, -0.142], [0.342, -0.118], [0.36, -0.075], [0.36, 0.075], [0.342, 0.118], [0.3, 0.142], [0.212, 0.132]]
    .map((p) => new T.Vector2(p[0], p[1])), 28);
  tyre.rotateZ(-Math.PI / 2);                              // the axle lies along x, the outer face at +x
  const rim = lookBin();
  const dish = new T.LatheGeometry([[0.214, 0.134], [0.2, 0.1], [0.186, 0.066], [0.06, 0.05], [0.0, 0.056]].map((p) => new T.Vector2(p[0], p[1])), 24);
  lookSolid(rim, dish, 0, 0, 0, 0, 0, -Math.PI / 2);
  for (let k = 0; k < 5; k++) {
    const a = (k / 5) * Math.PI * 2;
    lookSolid(rim, new T.BoxGeometry(0.03, 0.17, 0.05), 0.085, Math.cos(a) * 0.115, Math.sin(a) * 0.115, a, 0, 0);
  }
  lookSolid(rim, new T.CylinderGeometry(0.045, 0.05, 0.04, 12), 0.1, 0, 0, 0, 0, -Math.PI / 2);
  lookSolid(rim, new T.CylinderGeometry(0.2, 0.2, 0.02, 20), 0.03, 0, 0, 0, 0, -Math.PI / 2);      // brake disc behind the spokes
  const rimGeo = lookBinMesh(rim, lookCarMats.rim).geometry;
  rimGeo.computeVertexNormals();
  tyre.computeVertexNormals();
  const geos = {};
  for (const name in bins) geos[name] = lookBinMesh(bins[name], null).geometry;
  return (lookCarCache[type] = { geos, tyre, rimGeo, d, roofY, roofZ });
}

function lookCar(type, colorHex) {
  const t = VEHICLE_TYPES[type];
  const parts = lookCarParts(type);
  const group = new T.Group();
  const shell = new T.Group();
  shell.rotation.order = 'YXZ';
  group.add(shell);
  const materials = {
    paint: lookPaint(colorHex), glass: lookCarMats.glass, seam: lookCarMats.seam, stripe: lookCarMats.stripe, dark: lookCarMats.dark,
    chrome: lookCarMats.chrome, front: glowMat('#fff6d8'), tail: glowMat('#ff2a2a'), sign: glowMat('#ffe36b'),
    cabin: lookCarMats.cabin, wheel: lookCarMats.wheel,
  };
  const painted = [];
  for (const name in parts.geos) {
    if (!parts.geos[name].index.count) continue;           // nothing of this material on this kind of car
    const mesh = new T.Mesh(parts.geos[name], materials[name]);
    mesh.castShadow = name === 'paint' || name === 'dark';
    shell.add(mesh);
    if (name === 'paint') painted.push(mesh);
  }
  const wheels = [];
  for (const wz of [1, -1]) {
    for (const wx of [-1, 1]) {
      const wheel = new T.Group();
      wheel.position.set(wx * parts.d.track, parts.d.axleY, wz * t.len * 0.31);
      wheel.scale.setScalar(parts.d.wheel || 1);
      const turned = new T.Group();                        // the outer face looks away from the car on both sides
      turned.rotation.y = wx < 0 ? Math.PI : 0;
      const tyre = new T.Mesh(parts.tyre, lookCarMats.tyre);
      tyre.castShadow = true;
      turned.add(tyre, new T.Mesh(parts.rimGeo, lookCarMats.rim));
      wheel.add(turned);
      group.add(wheel);
      wheels.push(wheel);
    }
  }
  // a soft shadow where the car meets the road, whatever the hour
  const shadeGeo = new T.PlaneGeometry(t.wid * 1.45, t.len * 1.25);
  shadeGeo.rotateX(-Math.PI / 2);
  const shade = new T.Mesh(shadeGeo, lookCarMats.shade);
  shade.position.y = 0.03;
  shade.userData.lookSoft = true;
  group.add(shade);
  const beam = new T.Mesh(beamPoolGeo, lampGlowMat);
  beam.position.set(0, 0.07, t.len / 2 + 5.5);
  group.add(beam);
  group.userData = { painted, wheels, shell, bar: null, look: true };
  if (parts.d.bar) {
    // the light bar: two lamps of their own, the game switches them in turn
    const lamp = (hex, x) => {
      const mesh = new T.Mesh(boxGeo, glowMat(hex));
      mesh.scale.set(t.wid * 0.3, 0.14, 0.28);
      mesh.position.set(x, parts.roofY + 0.13, parts.roofZ);
      shell.add(mesh);
      return mesh;
    };
    const foot = new T.Mesh(boxGeo, lookCarMats.dark);
    foot.scale.set(t.wid * 0.64, 0.06, 0.3);
    foot.position.set(0, parts.roofY + 0.03, parts.roofZ);
    shell.add(foot);
    group.userData.bar = [lamp('#ff2233', -t.wid * 0.16), lamp('#2a6bff', t.wid * 0.16)];
  }
  return group;
}

// ---------- rounded shapes for people and the motorbike ----------
// An outline (radius, height) turned round the upright axis: what a lathe makes.
function lookTurned(outline, sides) {
  return new T.LatheGeometry(outline.map((p) => new T.Vector2(p[0], p[1])), sides);
}
// Each fits the unit cube, as the box does that they stand in for, so a part keeps its width, height and depth.
const lookShapes = {};
function lookShape(name) {
  if (lookShapes[name]) return lookShapes[name];
  let geo;
  if (name === 'ball') geo = new T.SphereGeometry(0.5, 16, 12);
  else if (name === 'cap') geo = new T.SphereGeometry(0.5, 16, 8, 0, Math.PI * 2, 0, Math.PI * 0.56);      // the top of a ball: hair, a cap
  else if (name === 'torso') geo = new T.CylinderGeometry(0.5, 0.4, 1, 16);                              // narrower at the waist
  else if (name === 'tube') geo = new T.CylinderGeometry(0.5, 0.5, 1, 14);
  else if (name === 'limb') geo = new T.CylinderGeometry(0.5, 0.37, 1, 12);                              // narrower at the wrist, the ankle
  else if (name === 'barX') geo = new T.CylinderGeometry(0.5, 0.5, 1, 12).rotateZ(Math.PI / 2);
  else if (name === 'barZ') geo = new T.CylinderGeometry(0.5, 0.5, 1, 12).rotateX(Math.PI / 2);
  else if (name === 'body') {
    // a chest, turned from a drawn outline: hips, waist, chest, shoulders that slope into the neck
    geo = lookTurned([[0, -0.5], [0.39, -0.5], [0.4, -0.42], [0.37, -0.2], [0.42, 0], [0.47, 0.18], [0.5, 0.3], [0.49, 0.38],
      [0.42, 0.44], [0.24, 0.48], [0.13, 0.5], [0, 0.5]], 16);
  } else if (name === 'head') {
    // an egg, the narrow end the chin
    const outline = [];
    for (let i = 0; i <= 10; i++) {
      const t = i / 10;
      outline.push([0.5 * Math.sin(Math.PI * t) * (0.8 + 0.2 * Math.min(1, t * 1.7)), -0.5 * Math.cos(Math.PI * t)]);
    }
    geo = lookTurned(outline, 16);
  } else if (name === 'arm') {
    // wrist, forearm, elbow, upper arm, and a round end where it meets the shoulder
    geo = lookTurned([[0, -0.5], [0.3, -0.5], [0.33, -0.3], [0.42, -0.12], [0.38, 0.02], [0.47, 0.2], [0.5, 0.36], [0.42, 0.45],
      [0.25, 0.49], [0, 0.5]], 12);
  } else if (name === 'leg') {
    // ankle, calf, knee, thigh
    geo = lookTurned([[0, -0.5], [0.27, -0.5], [0.27, -0.42], [0.37, -0.22], [0.34, -0.05], [0.44, 0.15], [0.5, 0.4], [0.47, 0.5],
      [0, 0.5]], 12);
  } else if (name === 'pillZ') geo = new T.CapsuleGeometry(0.5, 1, 6, 14).scale(1, 0.5, 1).rotateX(Math.PI / 2);   // round at both ends, lying along z
  else geo = boxGeo;
  return (lookShapes[name] = geo);
}

function startLook() {
  buildLookEnv();
  // The island (Batam) has its own ground with hills in it and none of the beach blocks: there the look is
  // the sky as a light source, the paint, the shaped cars, the glass of its buildings and the grade. Nothing
  // below is built for it.
  if (BATAM) {
    buildLookIsland();
    return;
  }
  buildLook();
  buildLookLights();
  lookRoad.map = LOOK.ground.material.map;
  LOOK.ground.material = lookRoad;
  // everything that stands in the city by now (the city itself, its lights, the sky) is seen by the mirror
  scene.traverse((o) => o.layers.enable(1));
  lookRefl.camera.layers.set(1);
}

// what the checks read
LOOK.kinds = Object.keys(LOOK_CARS);
LOOK.read = () => ({ on: LOOK.on, island: BATAM, sky: !!scene.environment, mirror: !!lookRefl.on, lights: lookLights.length, fronts: LOOK.buildings.length,
  glass: !!LOOK.glass && !!buildingMat.envMap, grain: !!LOOK.grain, mirror_share: LOOK.glass ? +buildingMat.reflectivity.toFixed(3) : 0,
  shapes: Object.keys(lookShapes).length, trees: LOOK.trees || 0, parapets: LOOK.parapets || 0, awnings: LOOK.awnings || 0,
  shops: LOOK.islandShops || 0, doors: LOOK.doors || 0, sills: LOOK.sills || 0,
  towers: LOOK.towers || 0, ground_dots: LOOK.groundDots || 1, road_grain: !!LOOK.roadGrain,
  reveals: LOOK.reveals || 0, eaves: LOOK.eaves || 0, coolers: LOOK.coolers || 0, canopies: LOOK.canopies || 0,
  kerbs: LOOK.kerbs || 0, limbs: LOOK.limbs || 0, bands: LOOK.bands || 0,
  clouds: LOOK.clouds || 0, cabins: LOOK.cabins || 0, curtains: LOOK.curtains || 0 });

if (LOOK.on) startLook();
