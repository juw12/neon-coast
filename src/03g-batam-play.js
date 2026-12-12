// =====================================================================
// NEON COAST - part 3g: Batam, the driving. Only runs when the page is opened with #batam.
// Traffic follows the road graph on the left, most of it motorbikes; the route to a point on the map is
// found over the same graph; the small map, the big map and the panel are Batam's own. The paid runs are part 3i, the police part 3j.
// =====================================================================

// ---------- the motorbike ----------
const B_BIKE = { name: 'Bebek 125', len: 1.9, wid: 0.75, hgt: 1.1, max: 30, acc: 14, brake: 24, turn: 2.6, grip: 7, hp: 45, cab: [0.5, 0],
  colors: ['#c8102e', '#1d4f91', '#1c1c20', '#e8e8e4', '#e07a1f', '#2f7d4f'] };
const B_JACKETS = ['#2d2f36', '#3a5f8a', '#7a2d2d', '#2f6e4a', '#c9c9c4', '#b8862b', '#55407a'];
const B_HELMETS = ['#1a1a1e', '#e9e9e6', '#b3261e', '#27508f', '#d9b23c'];
const B_CARS = ['sedan', 'sedan', 'sedan', 'van', 'van', 'pickup', 'pickup', 'taxi', 'muscle'];
function bBuildBike(colorHex) {
  const group = new T.Group();
  const shell = new T.Group();
  shell.rotation.order = 'YXZ';
  group.add(shell);
  const paint = mat(colorHex);
  const add = (w, h, d, material, x, y, z, parent) => {
    const mesh = new T.Mesh(boxGeo, material);
    mesh.scale.set(w, h, d);
    mesh.position.set(x, y, z);
    mesh.castShadow = true;
    (parent || shell).add(mesh);
    return mesh;
  };
  const painted = [add(0.3, 0.34, 0.95, paint, 0, 0.62, -0.12), add(0.36, 0.5, 0.1, paint, 0, 0.72, 0.4), add(0.2, 0.08, 0.4, paint, 0, 0.66, 0.66)];
  add(0.27, 0.1, 0.72, mat('#1b1b1f'), 0, 0.84, -0.22);         // seat
  add(0.08, 0.62, 0.08, trimMat, 0, 0.68, 0.6);                 // fork
  add(0.62, 0.05, 0.05, trimMat, 0, 1.03, 0.52);                // handlebar
  add(0.16, 0.12, 0.08, glowMat('#fff6d8'), 0, 0.93, 0.6);
  add(0.14, 0.08, 0.05, glowMat('#ff2a2a'), 0, 0.78, -0.62);
  const wheel = (z) => {
    const pivot = new T.Group();
    pivot.position.set(0, 0.3, z);
    const tyre = new T.Mesh(wheelGeo, tireMat);
    tyre.scale.set(0.42, 0.83, 0.83);
    tyre.castShadow = true;
    pivot.add(tyre);
    shell.add(pivot);
    return pivot;
  };
  const front = wheel(0.66);
  wheel(-0.6);
  // the rider: there while somebody drives it
  const rider = new T.Group();
  const jacket = mat(pick(B_JACKETS));
  const trousers = mat('#2a2c33');
  add(0.38, 0.52, 0.24, jacket, 0, 1.2, -0.14, rider).rotation.x = 0.18;
  add(0.25, 0.26, 0.27, mat(pick(B_HELMETS)), 0, 1.6, -0.06, rider);
  for (const side of [-1, 1]) {
    add(0.09, 0.09, 0.5, jacket, side * 0.23, 1.2, 0.2, rider).rotation.x = 0.35;
    add(0.13, 0.13, 0.44, trousers, side * 0.18, 0.84, 0.06, rider);
    add(0.11, 0.4, 0.11, trousers, side * 0.18, 0.6, 0.24, rider);
  }
  shell.add(rider);
  const beam = new T.Mesh(beamPoolGeo, lampGlowMat);
  beam.position.set(0, 0.07, B_BIKE.len / 2 + 5.5);
  beam.scale.x = 0.55;
  group.add(beam);
  group.userData = { painted, wheels: [front, new T.Object3D()], shell, bar: null, rider, bike: true };
  return group;
}
const bBuildCarCity = buildCar;

// ---------- following the road graph, on the left ----------
const B_CRUISE = [16, 15, 13, 12, 10, 8, 6, 5];            // m/s by road class
const B_PULL = [3, 3, 2.5, 2, 1.4, 0.8, 0.4, 0.12];        // how much a turning driver likes each class
const bProj = { s: 0, d: 0 };
function bProject(e, x, z) {
  const m = BM;
  let best = 1e18;
  let s = 0;
  for (let i = m.eo[e]; i < m.eo[e + 1] - 1; i++) {
    const ax = m.px[i];
    const az = m.pz[i];
    const dx = m.px[i + 1] - ax;
    const dz = m.pz[i + 1] - az;
    const len2 = dx * dx + dz * dz;
    const t = len2 > 0 ? clamp(((x - ax) * dx + (z - az) * dz) / len2, 0, 1) : 0;
    const qx = ax + dx * t - x;
    const qz = az + dz * t - z;
    const d2 = qx * qx + qz * qz;
    if (d2 < best) {
      best = d2;
      s = lerp(m.ps[i], m.ps[i + 1], t);
    }
  }
  bProj.s = s;
  bProj.d = Math.sqrt(best);
  return s;
}
// the edge to take at the end of edge e: value = edge * 2 + (1 when it is entered at its B end), -1 for none
function bPickNext(e, fwd) {
  const m = BM;
  const node = fwd ? m.eb[e] : m.ea[e];
  const i1 = fwd ? m.eo[e + 1] - 1 : m.eo[e];
  const i0 = fwd ? i1 - 1 : i1 + 1;
  let dx = m.px[i1] - m.px[i0];
  let dz = m.pz[i1] - m.pz[i0];
  const len = Math.hypot(dx, dz) || 1;
  dx /= len;
  dz /= len;
  const options = [];
  let total = 0;
  for (let k = m.incStart[node]; k < m.incStart[node + 1]; k++) {
    const c = m.inc[k] >> 1;
    const atB = m.inc[k] & 1;
    if (c === e || ((m.ef[c] & 8) && atB)) continue;         // not back the way it came, not against a one-way
    const j0 = atB ? m.eo[c + 1] - 1 : m.eo[c];
    const j1 = atB ? j0 - 1 : j0 + 1;
    const ol = Math.hypot(m.px[j1] - m.px[j0], m.pz[j1] - m.pz[j0]) || 1;
    const dot = (dx * (m.px[j1] - m.px[j0]) + dz * (m.pz[j1] - m.pz[j0])) / ol;
    if (dot < -0.8) continue;
    const w = (0.12 + Math.max(0, dot) * Math.max(0, dot) * 3) * B_PULL[m.ef[c] & 7];
    options.push(m.inc[k], w);
    total += w;
  }
  if (!options.length) return m.ef[e] & 8 ? -1 : e * 2 + (fwd ? 1 : 0);   // a dead end: turn round
  let roll = Math.random() * total;
  for (let k = 0; k < options.length; k += 2) {
    roll -= options[k + 1];
    if (roll <= 0) return options[k];
  }
  return options[options.length - 2];
}
const B_PICK_AT = 45;          // m before the end of its edge at which a driver knows where it turns (16 until run 20: too late for the others to read)
let bStepNo = 0;               // steps of the game so far (03j counts): how fresh what a driver noted about itself is
// the spot `dist` metres further along the way a driver is going: x, z, the direction of travel, the edge
const bSpot = { x: 0, z: 0, dx: 0, dz: 1, e: 0 };
function bAhead(a, s, dist) {
  const m = BM;
  let e = a.e;
  let fwd = a.fwd;
  let pos = fwd ? s + dist : s - dist;
  const over = fwd ? pos - m.eLen[e] : -pos;
  if (over > 0 && a.ne >= 0) {
    e = a.ne >> 1;
    fwd = !(a.ne & 1);
    pos = fwd ? Math.min(over, m.eLen[e]) : Math.max(0, m.eLen[e] - over);
  }
  bEdgePoint(e, clamp(pos, 0, m.eLen[e]), bEdgeAt);
  bSpot.x = bEdgeAt.x;
  bSpot.z = bEdgeAt.z;
  bSpot.dx = fwd ? bEdgeAt.dx : -bEdgeAt.dx;
  bSpot.dz = fwd ? bEdgeAt.dz : -bEdgeAt.dz;
  bSpot.e = e;
  return bSpot;
}
// how far left of the middle of the road a driver keeps
function bLaneOffset(v, e) {
  const half = BM.eHalf[e];
  const side = v.ai.side;
  if (BM.ef[e] & 8) {
    if (v.type === 'bike') return half * (0.15 + side);
    return half >= 3.4 ? half * (side > 0 ? 0.45 : -0.45) : 0;
  }
  if (v.type === 'bike') return half * 0.68;
  return half >= 5.5 ? half * (side > 0 ? 0.72 : 0.27) : half * 0.5;
}
function bSnapLane(v) {
  const a = v.ai;
  a.ne = -1;
  a.lost = false;
  if (a.side === undefined) {
    a.side = rand(-0.45, 0.45);
    a.pace = v.type === 'bike' ? rand(0.95, 1.25) : rand(0.85, 1.12);
  }
  if (!bNearRoad(v.x, v.z, 80, 7)) {
    a.e = -1;
    return;
  }
  a.e = bRoadHit.e;
  bEdgePoint(a.e, bRoadHit.s, bEdgeAt);
  a.fwd = BM.ef[a.e] & 8 ? true : Math.sin(v.h) * bEdgeAt.dx + Math.cos(v.h) * bEdgeAt.dz >= 0;
}
function bLaneFollow(v) {
  const a = v.ai;
  const m = BM;
  if (a.e === undefined) bSnapLane(v);
  if (a.e < 0) {
    a.cx = v.x;
    a.cz = v.z;
    a.want = 0;
    a.lost = true;
    return;
  }
  let s = bProject(a.e, v.x, v.z);
  const dCur = bProj.d;
  let remain = a.fwd ? m.eLen[a.e] - s : s;
  if (remain < B_PICK_AT && a.ne === -1) {
    a.ne = bPickNext(a.e, a.fwd);
    if (a.ne < 0) a.ne = -2;
  }
  if (a.ne >= 0 && remain < 9) {
    const ns = bProject(a.ne >> 1, v.x, v.z);
    if (remain < 1.5 || bProj.d < dCur) {
      a.e = a.ne >> 1;
      a.fwd = !(a.ne & 1);
      a.ne = -1;
      s = ns;
      remain = a.fwd ? m.eLen[a.e] - s : s;
    }
  }
  if (a.ne === -2 && remain < 3) a.lost = true;              // the end of a one-way with no way on
  const speed = Math.abs(v.vf);
  // pulling out round something that stands, it looks less far ahead: with the full length a van that set out 8 m
  // behind a car was 1.7 m to the side when it got there, and it needs 2.4
  const look = ((v.type === 'bike' ? 5 : 6.5) + speed * 0.4) * (a.round ? 0.6 : 1);
  const here = bAhead(a, s, 0);
  const hx = here.dx;
  const hz = here.dz;
  // where it is on its road, for the others (03j): metres along the edge, metres left of the middle, and when
  a.s = s;
  a.lat = (v.x - here.x) * hz - (v.z - here.z) * hx;
  a.at = bStepNo;
  const far = bAhead(a, s, look + 12);
  const bend = 1 - (hx * far.dx + hz * far.dz);
  a.bend = bend;                                             // who turns gives way to who drives on (03j)
  const fx = far.x;
  const fz = far.z;
  const fdx = far.dx;
  const fdz = far.dz;
  const p = bAhead(a, s, look);
  const off = bLaneOffset(v, p.e) + (a.dodge || 0);          // dodge: round something that stands in its lane (03j)
  a.fx = fx + fdz * off;                                     // its lane further on: the line the others read round a bend
  a.fz = fz - fdx * off;
  a.cx = p.x + p.dz * off;
  a.cz = p.z - p.dx * off;
  a.want = a.lost ? 0 : Math.max(3.5, B_CRUISE[m.ef[a.e] & 7] * a.pace * (1 - 0.65 * clamp(bend * 1.5, 0, 1)) * bLiveShare(v.x, v.z));   // part 3k: 1 unless speeds came in
}
const bTraffic = { on: true, people: true, gaveWay: 0, kept: 0, merged: 0, dodged: 0 };     // the checks switch them off for an empty map: no traffic joins, nobody on foot
function bSpawnTraffic(minD, maxD, parked) {
  if (!bTraffic.on) return null;
  const m = BM;
  const [px, pz] = focus();
  const car = player.car;
  const speed = car ? Math.hypot(car.vx, car.vz) : 0;
  let ang = rand(0, Math.PI * 2);
  let d = rand(minD, maxD);
  if (!parked && speed > AHEAD.speed && Math.random() < AHEAD.share) {
    ang = Math.atan2(car.vx, car.vz) + rand(-0.5, 0.5);
    d = rand(AHEAD.from, AHEAD.to);
  }
  if (!bNearRoad(px + Math.sin(ang) * d, pz + Math.cos(ang) * d, 70, parked ? 6 : 5)) return null;
  const e = bRoadHit.e;
  const cls = m.ef[e] & 7;
  if (parked && (cls < 3 || (m.ef[e] & 16))) return null;
  const oneway = m.ef[e] & 8;
  const fwd = oneway ? true : Math.random() < 0.5;
  bEdgePoint(e, bRoadHit.s, bEdgeAt);
  const dx = fwd ? bEdgeAt.dx : -bEdgeAt.dx;
  const dz = fwd ? bEdgeAt.dz : -bEdgeAt.dz;
  const type = Math.random() < 0.62 ? 'bike' : pick(B_CARS);
  const probe = { type, ai: { side: rand(-0.45, 0.45) } };
  const off = parked ? m.eHalf[e] + (type === 'bike' ? 0.7 : 1.35) : bLaneOffset(probe, e);
  const x = bEdgeAt.x + dz * off;
  const z = bEdgeAt.z - dx * off;
  const dist = Math.hypot(x - px, z - pz);
  if (dist < minD || dist > maxD || vehicleNear(x, z, type === 'bike' ? 5 : 9)) return null;
  if (parked && (bBuildingAt(x, z) >= 0 || bBuildingAt(x + dx * 2, z + dz * 2) >= 0 || bBuildingAt(x - dx * 2, z - dz * 2) >= 0 || bMaskAt(x, z) !== 1)) return null;
  const h = Math.atan2(dx, dz);
  if (parked) return addVehicle(type, x, z, h, null);
  const v = addVehicle(type, x, z, h, 'ai');
  const a = v.ai;
  a.side = probe.ai.side;
  a.pace = type === 'bike' ? rand(0.95, 1.25) : rand(0.85, 1.12);
  a.e = e;
  a.fwd = fwd;
  a.ne = -1;
  a.lost = false;
  const go = B_CRUISE[cls] * a.pace * 0.8;
  v.vx = dx * go;
  v.vz = dz * go;
  return v;
}

// ---------- people on the kerb ----------
// a walker goes up one side of a stretch of street, crosses when the road is clear (bUpdatePed), and comes back down the other
const B_KERB_CLEAR = 12;                        // m of kerb left free at each end of a road, where the junction is
function bKerbLoop(x, z) {
  const m = BM;
  if (!bNearRoad(x, z, 60, 6) || (m.ef[bRoadHit.e] & 7) < 2 || (m.ef[bRoadHit.e] & 16)) return null;
  const e = bRoadHit.e;
  // The walk keeps B_KERB_CLEAR metres from both ends of its road. An edge ends in the middle of the road that
  // crosses it, and a walker looks only before it crosses its own street: with the walk running to the end of
  // the edge it stepped into the crossing road's traffic without looking (the pass-line drive knocked one down
  // in 1 trip of 7, which since the police came is a star and a patrol car on its tail).
  if (m.eLen[e] < 2 * B_KERB_CLEAR + 8) return null;
  const s0 = clamp(bRoadHit.s - 20, B_KERB_CLEAR, m.eLen[e] - B_KERB_CLEAR);
  const s1 = clamp(bRoadHit.s + 25, B_KERB_CLEAR, m.eLen[e] - B_KERB_CLEAR);
  if (s1 - s0 < 8) return null;
  const off = m.eHalf[e] + 1.4;
  const a = bEdgePoint(e, s0, {});
  const b = bEdgePoint(e, s1, {});
  return { kerb: true, pts: [[a.x + a.dz * off, a.z - a.dx * off], [b.x + b.dz * off, b.z - b.dx * off], [b.x - b.dz * off, b.z + b.dx * off], [a.x - a.dz * off, a.z + a.dx * off]] };
}
function bRehome(ped) {
  ped.gone = false;
  ped.kerbT = 0;
  ped.b = bKerbLoop(ped.x, ped.z) || { pts: [[ped.x + 4, ped.z], [ped.x + 4, ped.z + 4], [ped.x, ped.z + 4], [ped.x, ped.z]] };
  let best = 1e9;
  for (let k = 0; k < 4; k++) {
    const d = dist2(ped.x, ped.z, ped.b.pts[k][0], ped.b.pts[k][1]);
    if (d < best) {
      best = d;
      ped.k = k;
    }
  }
}
function bSpawnWalker(minD, maxD) {
  if (!bTraffic.people) return;
  const m = BM;
  const [px, pz] = focus();
  const ang = rand(0, Math.PI * 2);
  const d = rand(minD, maxD);
  const x = px + Math.sin(ang) * d;
  const z = pz + Math.cos(ang) * d;
  const c = bCellOf(x, z);
  if (c < 0 || m.bCellStart[c + 1] === m.bCellStart[c]) return;      // people are where the houses are
  const loop = bKerbLoop(x, z);
  if (!loop) return;
  const k = irand(0, 1) * 2;                    // on one of the two kerbs, never in the middle of the road
  const u = Math.random();
  const from = loop.pts[k];
  const to = loop.pts[(k + 1) & 3];
  const sx = lerp(from[0], to[0], u);
  const sz = lerp(from[1], to[1], u);
  const far = Math.hypot(sx - px, sz - pz);
  if (far < minD || far > maxD || bBuildingAt(sx, sz) >= 0 || bMaskAt(sx, sz) !== 1) return;
  const ped = addPed(sx, sz);
  ped.b = loop;
  ped.dir = Math.random() < 0.5 ? 1 : -1;
  ped.k = ped.dir > 0 ? (k + 1) & 3 : k;
}
// A walker looks before it crosses. It waits on the kerb while anything on wheels would be at the crossing
// before it is over, and when it has waited B_KERB_PATIENCE seconds it turns back along the kerb it came by.
// (Before the police came to this map a walker stepped out in front of a car at any speed, and running it
// down cost nothing. Now it costs a star, so the walker has to give the driver a chance.)
const B_KERB_PATIENCE = 14;    // s
const B_KERB_SPARE = 2.5;      // s on top of the time the crossing takes
const B_KERB_LOOK = 0.25;      // s between two looks
const B_KERB_TURNING = 9;      // m/s: under this a car may be taking a corner
const bKerb = { waits: 0, turns: 0, crossings: 0 };
function bCrossingBusy(ped, from, to) {
  const mx = (from[0] + to[0]) / 2;
  const mz = (from[1] + to[1]) / 2;
  const wide = Math.hypot(to[0] - from[0], to[1] - from[1]);
  const need = wide / Math.max(0.5, ped.speed) + B_KERB_SPARE;
  for (const v of vehicles) {
    if (v.dead) continue;
    const speed = Math.hypot(v.vx, v.vz);
    if (speed < 1.5) continue;                    // standing: a car that pulls away sees who is in front of it
    const dx = mx - v.x;
    const dz = mz - v.z;
    const along = (dx * v.vx + dz * v.vz) / speed;          // m it has to go until it is level with the crossing
    // Slow and near, and not driving away: it may be coming round a corner into this street, and then its line
    // says nothing yet. (The pass-line drive: the car turned in 23 m away at 5 m/s with its line 20 m off the
    // crossing, the walker set off, and 3 s later it lay on the bonnet: a star.)
    if (speed < B_KERB_TURNING) {
      const far = Math.hypot(dx, dz);
      if (far < Math.min(45, 12 + speed * need * 0.5) && along > -0.2 * far) return true;
    }
    if (along < -4 || along > speed * need + 8) continue;
    const side = Math.abs(dx * v.vz - dz * v.vx) / speed;   // m its line passes from the middle of the crossing
    if (side < wide / 2 + 2 + along * 0.35) return true;    // wider with the distance: the road may bend
  }
  return false;
}
const bUpdatePedCity = updatePed;
function bUpdatePed(ped, dt) {
  const b = ped.b;
  if (ped.state === 'walk' && b && b.kerb) {
    const k = ped.k;
    const j = (k - ped.dir + 4) & 3;
    // corners 1 and 2 face each other across the road, and so do 3 and 0
    if (ped.gone) {
      // it has seen the road clear and set off: it does not stop again in the middle
      if (j + k !== 3) ped.gone = false;
    } else if (j + k === 3 && dist2(ped.x, ped.z, b.pts[j][0], b.pts[j][1]) < 1.44) {
      ped.lookT = (ped.lookT || 0) - dt;
      if (ped.lookT <= 0) {
        ped.lookT = B_KERB_LOOK;
        const busy = bCrossingBusy(ped, b.pts[j], b.pts[k]);
        if (busy && !ped.kerbT) bKerb.waits++;
        if (!busy) {
          bKerb.crossings++;
          ped.gone = true;
          ped.lookT = 0;
        }
        ped.kerbT = busy ? (ped.kerbT || 0) + B_KERB_LOOK : 0;
      }
      if (ped.kerbT > B_KERB_PATIENCE) {
        ped.kerbT = 0;
        ped.dir = -ped.dir;
        ped.k = (j + ped.dir + 4) & 3;
        bKerb.turns++;
      } else if (ped.kerbT > 0) {
        // stands and looks across
        ped.h += wrapPi(Math.atan2(b.pts[k][0] - ped.x, b.pts[k][1] - ped.z) - ped.h) * Math.min(1, dt * 6);
        animPerson(ped.mesh, ped.phase, 0);
        ped.mesh.rotation.y = ped.h;
        return true;
      }
    } else if (ped.kerbT) {
      ped.kerbT = 0;
    }
  }
  return bUpdatePedCity(ped, dt);
}

// ---------- the way to a point on the map ----------
const B_SPEED = [20, 18, 15, 13, 10, 8, 6, 5];
const bNav = BATAM ? {
  seen: new Uint32Array(BM.nn + 1), g: new Float32Array(BM.nn + 1), prev: new Int32Array(BM.nn + 1), via: new Int32Array(BM.nn + 1),
  stamp: 0, target: null, at: -10, pts: [], rest: [], i: 0, shownI: -1, searches: 0, name: '',
} : null;
function bEdgePts(out, e, s0, s1) {
  // the points of edge e from s0 to s1 metres (either way round)
  const m = BM;
  const a = m.eo[e];
  const b = m.eo[e + 1] - 1;
  const p0 = bEdgePoint(e, s0, {});
  out.push([p0.x, p0.z, e]);
  if (s1 >= s0) {
    for (let i = a; i <= b; i++) if (m.ps[i] > s0 + 0.01 && m.ps[i] < s1 - 0.01) out.push([m.px[i], m.pz[i], e]);
  } else {
    for (let i = b; i >= a; i--) if (m.ps[i] < s0 - 0.01 && m.ps[i] > s1 + 0.01) out.push([m.px[i], m.pz[i], e]);
  }
  const p1 = bEdgePoint(e, s1, {});
  out.push([p1.x, p1.z, e]);
}
function bSnapRoad(x, z, out) {
  for (const reach of [40, 160, 600, 2500]) {
    if (bNearRoad(x, z, reach, 7, out)) return true;
  }
  return false;
}
function bFindRoute(fx, fz, tx, tz) {
  const m = BM;
  const nav = bNav;
  const A = {};
  const B = {};
  if (!bSnapRoad(fx, fz, A) || !bSnapRoad(tx, tz, B)) return null;
  nav.searches++;
  const GOAL = m.nn;
  const tA = m.ea[B.e];
  const tB = m.eb[B.e];
  const tSpeed = B_SPEED[m.ef[B.e] & 7];
  const tOneway = m.ef[B.e] & 8;
  const out = [];
  if (A.e === B.e && (B.s >= A.s || !tOneway) && Math.abs(B.s - A.s) < 400) {
    bEdgePts(out, A.e, A.s, B.s);
    return out;
  }
  const stamp = ++nav.stamp;
  const heapK = [];
  const heapN = [];
  const push = (key, node) => {
    let i = heapK.length;
    heapK.push(key);
    heapN.push(node);
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (heapK[p] <= key) break;
      heapK[i] = heapK[p];
      heapN[i] = heapN[p];
      i = p;
    }
    heapK[i] = key;
    heapN[i] = node;
  };
  const pop = () => {
    const top = heapN[0];
    const key = heapK.pop();
    const node = heapN.pop();
    const n = heapK.length;
    if (n) {
      let i = 0;
      for (;;) {
        let c = i * 2 + 1;
        if (c >= n) break;
        if (c + 1 < n && heapK[c + 1] < heapK[c]) c++;
        if (heapK[c] >= key) break;
        heapK[i] = heapK[c];
        heapN[i] = heapN[c];
        i = c;
      }
      heapK[i] = key;
      heapN[i] = node;
    }
    return top;
  };
  const guess = (n) => (n === GOAL ? 0 : Math.hypot(m.nx[n] - B.x, m.nz[n] - B.z) / 20);
  const relax = (n, cost, from, via) => {
    if (nav.seen[n] === stamp && nav.g[n] <= cost) return;
    nav.seen[n] = stamp;
    nav.g[n] = cost;
    nav.prev[n] = from;
    nav.via[n] = via;
    push(cost + guess(n), n);
  };
  const aSpeed = B_SPEED[m.ef[A.e] & 7];
  relax(m.eb[A.e], (m.eLen[A.e] - A.s) / aSpeed, -1, A.e * 2);
  if (!(m.ef[A.e] & 8)) relax(m.ea[A.e], A.s / aSpeed, -1, A.e * 2 + 1);
  let found = false;
  while (heapK.length) {
    const key = heapK[0];
    const n = pop();
    if (n === GOAL) {
      found = true;
      break;
    }
    const cost = nav.g[n];
    if (key > cost + guess(n) + 1e-3) continue;              // an older, worse entry
    if (n === tA) relax(GOAL, cost + B.s / tSpeed, n, B.e * 2);
    if (n === tB && !tOneway) relax(GOAL, cost + (m.eLen[B.e] - B.s) / tSpeed, n, B.e * 2 + 1);
    for (let k = m.incStart[n]; k < m.incStart[n + 1]; k++) {
      const e = m.inc[k] >> 1;
      const atB = m.inc[k] & 1;
      if ((m.ef[e] & 8) && atB) continue;
      relax(atB ? m.ea[e] : m.eb[e], cost + m.eLen[e] / B_SPEED[m.ef[e] & 7], n, m.inc[k]);
    }
  }
  if (!found) return null;
  const legs = [];
  for (let n = GOAL; n !== -1; n = nav.prev[n]) legs.push(nav.via[n]);
  legs.reverse();
  legs.forEach((leg, k) => {
    const e = leg >> 1;
    const back = leg & 1;                                     // travelled from B to A
    let s0 = back ? m.eLen[e] : 0;
    let s1 = back ? 0 : m.eLen[e];
    if (k === 0) s0 = A.s;
    if (k === legs.length - 1) s1 = B.s;
    const part = [];
    bEdgePts(part, e, s0, s1);
    if (out.length) part.shift();
    for (const p of part) out.push(p);
  });
  return out;
}
function bSetRoute(pts, target) {
  const nav = bNav;
  nav.pts = pts || [];
  nav.target = target;
  nav.i = 0;
  nav.shownI = -1;
  nav.rest = new Float32Array(nav.pts.length);
  for (let k = nav.pts.length - 2; k >= 0; k--) nav.rest[k] = nav.rest[k + 1] + Math.hypot(nav.pts[k + 1][0] - nav.pts[k][0], nav.pts[k + 1][1] - nav.pts[k][1]);
}
const bSegD = (px, pz, a, b) => {
  const dx = b[0] - a[0];
  const dz = b[1] - a[1];
  const len2 = dx * dx + dz * dz;
  const t = len2 > 0 ? clamp(((px - a[0]) * dx + (pz - a[1]) * dz) / len2, 0, 1) : 0;
  return Math.hypot(a[0] + dx * t - px, a[1] + dz * t - pz);
};
function bUpdateRoute() {
  const nav = bNav;
  const target = state === 'play' ? mission.blip : null;
  const [px, pz] = focus();
  if (target && dist2(target[0], target[1], px, pz) < 22 * 22) {
    mission.blip = null;
    hint(bNav.name ? 'You have arrived: ' + bNav.name + '.' : 'You have arrived.', 4);
    bNav.name = '';
  }
  if (!mission.blip || state !== 'play') {
    if (nav.pts.length) bSetRoute(null, null);
    route.points = [];
    route.length = 0;
    routeMesh.visible = false;
    return;
  }
  let fresh = nav.target !== target;
  if (!fresh && nav.pts.length > 1) {
    // where on the way the player is: the nearest of the next few pieces
    let best = 1e9;
    let at = nav.i;
    for (let k = nav.i; k < Math.min(nav.pts.length - 1, nav.i + 10); k++) {
      const d = bSegD(px, pz, nav.pts[k], nav.pts[k + 1]);
      if (d < best - 0.01) {
        best = d;
        at = k;
      }
    }
    nav.i = at;
    if (best > 35 && gameClock - nav.at > 1.5) fresh = true;
  }
  if (fresh) {
    nav.at = gameClock;
    bSetRoute(bFindRoute(px, pz, target[0], target[1]), target);
  }
  if (nav.pts.length < 2) {
    route.points = [[px, pz], [target[0], target[1]]];
    route.length = Math.hypot(target[0] - px, target[1] - pz);
    routeMesh.visible = false;
    return;
  }
  if (nav.shownI !== nav.i) {
    nav.shownI = nav.i;
    route.points = [[px, pz, nav.pts[nav.i][2]]].concat(nav.pts.slice(nav.i + 1));
  }
  const next = route.points[1];
  route.points[0][0] = px;
  route.points[0][1] = pz;
  route.length = Math.hypot(next[0] - px, next[1] - pz) + nav.rest[nav.i + 1];

  routeMesh.visible = !!player.car;
  if (!player.car) return;
  let along = 7 + ((performance.now() / 1000) * 7) % ROUTE_GAP;
  let seg = 1;
  let segStart = 0;
  const pts = route.points;
  for (let k = 0; k < ROUTE_MARKS; k++, along += ROUTE_GAP) {
    let placed = false;
    while (seg < pts.length && along < route.length - 5) {
      const p0 = pts[seg - 1];
      const p1 = pts[seg];
      const len = Math.hypot(p1[0] - p0[0], p1[1] - p0[1]);
      if (len > 0 && along <= segStart + len) {
        const u = (along - segStart) / len;
        const e = p1[2];
        const side = BM.ef[e] & 8 ? 0 : BM.eHalf[e] * 0.5;   // on the left, where you should be driving
        const x = lerp(p0[0], p1[0], u) + ((p1[1] - p0[1]) / len) * side;
        const z = lerp(p0[1], p1[1], u) - ((p1[0] - p0[0]) / len) * side;
        routeDummy.position.set(x, bGroundAt(x, z) - bGroundY + 0.32, z);
        routeDummy.rotation.y = Math.atan2(p1[0] - p0[0], p1[1] - p0[1]);
        routeDummy.scale.setScalar(1 - k / (ROUTE_MARKS * 1.6));
        placed = true;
        break;
      }
      segStart += len;
      seg++;
    }
    if (!placed) routeDummy.scale.setScalar(0);
    routeDummy.updateMatrix();
    routeMesh.setMatrixAt(k, routeDummy.matrix);
  }
  routeMesh.instanceMatrix.needsUpdate = true;
}

// ---------- the small map ----------
const B_MAP_SCALE = 0.34;           // pixels per metre
const B_MARKS = [['barelang', 'B'], ['welcome', 'W'], ['mosque', 'M'], ['square', 'E'], ['ferry', 'F'], ['airport', 'A'], ['port', 'P'], ['shipyard', 'S']];
const bDrawn = BATAM ? new Uint32Array(BM.ne) : null;
let bDrawnStamp = 0;
function bDrawMap() {
  const m = BM;
  const g = mapCtx;
  const size = mapCanvas.width;
  const half = size / 2;
  const [px, pz] = focus();
  const rot = cam.yaw + Math.PI;
  const S = B_MAP_SCALE;
  g.save();
  g.clearRect(0, 0, size, size);
  g.beginPath();
  g.arc(half, half, half - 2, 0, Math.PI * 2);
  g.clip();
  g.fillStyle = '#1b5670';
  g.fillRect(0, 0, size, size);
  g.translate(half, half);
  g.rotate(rot);
  g.scale(S, S);
  g.translate(-px, -pz);
  const R = (half / S) * 1.45;
  if (bFar.canvas) {
    const f = bFar.scale;
    g.drawImage(bFar.canvas, (px - R - m.X0) * f, (pz - R - m.Z0) * f, 2 * R * f, 2 * R * f, px - R, pz - R, 2 * R, 2 * R);
  }
  const stamp = ++bDrawnStamp;
  const c0 = clamp(Math.floor((px - R - m.X0) / B_CELL), 0, m.GW - 1);
  const c1 = clamp(Math.floor((px + R - m.X0) / B_CELL), 0, m.GW - 1);
  const r0 = clamp(Math.floor((pz - R - m.Z0) / B_CELL), 0, m.GH - 1);
  const r1 = clamp(Math.floor((pz + R - m.Z0) / B_CELL), 0, m.GH - 1);
  const minor = new Path2D();
  const major = new Path2D();
  for (let row = r0; row <= r1; row++) {
    for (let col = c0; col <= c1; col++) {
      const c = row * m.GW + col;
      for (let k = m.cellStart[c]; k < m.cellStart[c + 1]; k++) {
        const e = m.cellList[k];
        if (bDrawn[e] === stamp) continue;
        bDrawn[e] = stamp;
        const cls = m.ef[e] & 7;
        if (cls === 7) continue;
        const path = cls <= 3 ? major : minor;
        path.moveTo(m.px[m.eo[e]], m.pz[m.eo[e]]);
        for (let i = m.eo[e] + 1; i < m.eo[e + 1]; i++) path.lineTo(m.px[i], m.pz[i]);
      }
    }
  }
  g.lineCap = 'round';
  g.lineJoin = 'round';
  g.strokeStyle = '#d5d8dc';
  g.lineWidth = 7;
  g.stroke(minor);
  g.strokeStyle = '#fff3cf';
  g.lineWidth = 14;
  g.stroke(major);
  if (route.points.length > 1) {
    g.strokeStyle = '#3fe0ff';
    g.lineWidth = 10;
    g.beginPath();
    const n = Math.min(route.points.length, 80);
    for (let k = 0; k < n; k++) {
      const p = route.points[k];
      if (k) g.lineTo(p[0], p[1]);
      else g.moveTo(p[0], p[1]);
    }
    g.stroke();
  }
  g.restore();
  const cos = Math.cos(rot);
  const sin = Math.sin(rot);
  const blip = (x, z, color, text, edge) => {
    const dx = (x - px) * S;
    const dz = (z - pz) * S;
    let sx = dx * cos - dz * sin;
    let sy = dx * sin + dz * cos;
    const d = Math.hypot(sx, sy);
    const max = half - 9;
    if (d > max) {
      if (!edge) return;
      sx *= max / d;
      sy *= max / d;
    }
    g.fillStyle = '#0b0d18';
    g.beginPath();
    g.arc(half + sx, half + sy, 7.5, 0, Math.PI * 2);
    g.fill();
    g.fillStyle = color;
    g.beginPath();
    g.arc(half + sx, half + sy, 6, 0, Math.PI * 2);
    g.fill();
    if (text) {
      g.fillStyle = '#0b0d18';
      g.font = 'bold 9px "Segoe UI", Arial';
      g.textAlign = 'center';
      g.textBaseline = 'middle';
      g.fillText(text, half + sx, half + sy + 0.5);
    }
  };
  for (const [key, letter] of B_MARKS) blip(m.landmarks[key].x, m.landmarks[key].z, '#ffd166', letter, false);
  if (player.lastCar && player.lastCar !== player.car && !player.lastCar.dead) blip(player.lastCar.x, player.lastCar.z, '#e8e8e8', '', false);
  if (mission.blip) blip(mission.blip[0], mission.blip[1], '#3fe0ff', '', true);
  const jobAt = bJobMark();          // the job on offer, or where the one under way ends (part 6): over the blue dot when both are one place
  if (jobAt) blip(jobAt[0], jobAt[1], '#5dff8f', '$', true);
  bCopBlips(blip);                   // the cruisers after you, red and blue (part 7)
  blip(px, pz - 40000, '#ffffff', 'N', true);
  const heading = player.car ? player.car.h : player.h;
  g.save();
  g.translate(half, half);
  g.rotate(cam.yaw - heading);
  g.fillStyle = '#ffffff';
  g.strokeStyle = '#0b0d18';
  g.lineWidth = 1.5;
  g.beginPath();
  g.moveTo(0, -8);
  g.lineTo(5.5, 6);
  g.lineTo(0, 3);
  g.lineTo(-5.5, 6);
  g.closePath();
  g.fill();
  g.stroke();
  g.restore();
}

// ---------- the big map: the island, then the part of it you are in, then closed ----------
const bBig = { level: 0, cx: 0, cz: 0, span: 1 };
function bBigView() {
  const m = BM;
  const [px, pz] = focus();
  if (bBig.level === 2) {
    bBig.span = 9000;
    bBig.cx = clamp(px, m.X0 + 4500, m.X1 - 4500);
    bBig.cz = clamp(pz, m.Z0 + 4500, m.Z1 - 4500);
  } else {
    bBig.span = Math.max(m.X1 - m.X0, m.Z1 - m.Z0) * 1.01;
    bBig.cx = (m.X0 + m.X1) / 2;
    bBig.cz = (m.Z0 + m.Z1) / 2;
  }
}
function bDrawBigMap() {
  const m = BM;
  const canvasEl = $('bigmap-canvas');
  const size = canvasEl.width;
  const g = canvasEl.getContext('2d');
  const k = size / bBig.span;
  const sx = (x) => size / 2 + (x - bBig.cx) * k;
  const sz = (z) => size / 2 + (z - bBig.cz) * k;
  g.fillStyle = '#1b5670';
  g.fillRect(0, 0, size, size);
  if (bFar.canvas) g.drawImage(bFar.canvas, sx(m.X0), sz(m.Z0), (m.X1 - m.X0) * k, (m.Z1 - m.Z0) * k);
  const near = bBig.level === 2;
  g.lineCap = 'round';
  g.lineJoin = 'round';
  for (let pass = near ? 0 : 1; pass < 2; pass++) {
    g.beginPath();
    const reach = bBig.span / 2 + 400;
    for (let e = 0; e < m.ne; e++) {
      const cls = m.ef[e] & 7;
      if (pass ? cls > 2 : cls < 3 || cls > 5) continue;
      const a = m.eo[e];
      if (Math.abs(m.px[a] - bBig.cx) > reach || Math.abs(m.pz[a] - bBig.cz) > reach) continue;
      g.moveTo(sx(m.px[a]), sz(m.pz[a]));
      for (let i = a + 1; i < m.eo[e + 1]; i++) g.lineTo(sx(m.px[i]), sz(m.pz[i]));
    }
    g.strokeStyle = pass ? '#fff3cf' : '#d5d8dc';
    g.lineWidth = pass ? (near ? 3 : 1.6) : 1.2;
    g.stroke();
  }
  if (route.points.length > 1) {
    g.strokeStyle = '#3fe0ff';
    g.lineWidth = 3.5;
    g.beginPath();
    route.points.forEach((p, n) => (n ? g.lineTo(sx(p[0]), sz(p[1])) : g.moveTo(sx(p[0]), sz(p[1]))));
    g.stroke();
  }
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  for (const [name, x, z, rank] of m.head.labels) {
    if (!near && rank > 1) continue;
    const X = sx(x);
    const Y = sz(z);
    if (X < 20 || Y < 10 || X > size - 20 || Y > size - 10) continue;
    g.font = (rank === 0 ? '800 italic 14px' : '700 italic 12px') + ' "Segoe UI", Arial';
    g.fillStyle = 'rgba(8,10,24,.6)';
    g.fillText(name.toUpperCase(), X + 1, Y + 1.5);
    g.fillStyle = 'rgba(255,255,255,.9)';
    g.fillText(name.toUpperCase(), X, Y);
  }
  const dot = (x, z, color, text, r) => {
    g.fillStyle = '#0b0d18';
    g.beginPath();
    g.arc(sx(x), sz(z), r + 2, 0, Math.PI * 2);
    g.fill();
    g.fillStyle = color;
    g.beginPath();
    g.arc(sx(x), sz(z), r, 0, Math.PI * 2);
    g.fill();
    if (text) {
      g.fillStyle = '#0b0d18';
      g.font = 'bold 12px "Segoe UI", Arial';
      g.fillText(text, sx(x), sz(z) + 0.5);
    }
  };
  for (const [key, letter] of B_MARKS) dot(m.landmarks[key].x, m.landmarks[key].z, '#ffd166', letter, 9);
  if (bPlaces.q) {
    // what the search found: a ring each, the chosen row filled
    bPlaces.shown.forEach((place, n) => {
      if (place.kind !== 'landmark') dot(place.x, place.z, n === bPlaces.sel ? '#3fe0ff' : '#ffffff', '', n === bPlaces.sel ? 6 : 3.5);
    });
  }
  if (mission.blip) dot(mission.blip[0], mission.blip[1], '#3fe0ff', '', 7);
  const jobAt = bJobMark();
  if (jobAt) dot(jobAt[0], jobAt[1], '#5dff8f', '$', 10);
  const [px, pz] = focus();
  const heading = player.car ? player.car.h : player.h;
  g.save();
  g.translate(sx(px), sz(pz));
  g.rotate(Math.PI - heading);
  g.fillStyle = '#ffffff';
  g.strokeStyle = '#0b0d18';
  g.lineWidth = 2;
  g.beginPath();
  g.moveTo(0, -11);
  g.lineTo(7.5, 8);
  g.lineTo(0, 4);
  g.lineTo(-7.5, 8);
  g.closePath();
  g.fill();
  g.stroke();
  g.restore();
  const way = mission.blip ? '  \u00b7  ' + (route.length / 1000).toFixed(1) + ' km to go' : '';
  const goal = mission.blip && bNav.name ? '  \u00b7  to ' + bNav.name : '';
  setText('bigmap-note', (zoneName(px, pz) || 'Batam') + goal + way + '  \u00b7  ' + (touch.on ? 'Pick a place or tap the map' : 'Type a place or click the map  \u00b7  Esc closes') + '  \u00b7  the game waits');
  const zoom = $('bplace-zoom');
  if (zoom) zoom.textContent = near ? 'Island' : 'Closer';
}
function bToggleBigMap(open) {
  bBig.level = open === undefined ? (bBig.level + 1) % 3 : open ? 1 : 0;
  bigMap.open = bBig.level > 0;
  $('bigmap').classList.toggle('show', bigMap.open);
  const box = $('bplace-q');
  if (bigMap.open) {
    bBigView();
    if (box && bBig.level === 1) {
      box.value = '';
      bPlaceShow('');
    }
    bDrawBigMap();
    if (document.pointerLockElement) document.exitPointerLock();
    if (box && !touch.on) box.focus();
  } else {
    if (box) box.blur();
    if (state === 'play' && gameReady) lockPointer();
  }
}
function bMapClick(ev) {
  if (!bigMap.open) return;
  const el = $('bigmap-canvas');
  const box = el.getBoundingClientRect();
  const u = (ev.clientX - box.left) / box.width - 0.5;
  const v = (ev.clientY - box.top) / box.height - 0.5;
  const x = bBig.cx + u * bBig.span;
  const z = bBig.cz + v * bBig.span;
  const hit = {};
  if (!bSnapRoad(x, z, hit)) return;
  mission.blip = [hit.x, hit.z];
  bNav.target = null;
  bNav.name = '';
  bUpdateRoute();                   // the way is on the map at once: the world waits while the map is open
  hint('Destination set. Follow the blue arrows.', 4);
  bDrawBigMap();
}

// ---------- where to? every named place of the island, found by typing ----------
const B_MARK_NAMES = { barelang: 'Barelang bridge', welcome: 'Welcome to Batam sign', mosque: 'Great Mosque', square: 'Engku Putri square', ferry: 'Batam Centre ferry terminal', airport: 'Hang Nadim airport', port: 'Batu Ampar port', shipyard: 'Tanjung Uncang shipyards' };
const B_KIND_TEXT = { landmark: 'Landmark', sight: 'Sight', park: 'Park', mosque: 'Mosque', worship: 'Place of worship', ferry: 'Ferry terminal', hospital: 'Hospital', police: 'Police station', university: 'Campus', mall: 'Mall', area: 'Housing, kampung', district: 'District', road: 'Road' };
const B_KIND_RANK = { landmark: 0, sight: 0.5, district: 1, road: 3 };     // of two that fit a text equally well: the landmark, then the sight
// a word that stands for a kind of place lists that kind, nearest first (English and Indonesian)
const B_KIND_WORDS = {
  mosque: 'mosque', mosques: 'mosque', masjid: 'mosque', mall: 'mall', malls: 'mall', hospital: 'hospital', hospitals: 'hospital', 'rumah sakit': 'hospital',
  park: 'park', parks: 'park', taman: 'park', ferry: 'ferry', ferries: 'ferry', sight: 'sight', sights: 'sight', wisata: 'sight',
  campus: 'university', university: 'university', kampus: 'university', district: 'district', districts: 'district', kelurahan: 'district',
  landmark: 'landmark', landmarks: 'landmark', housing: 'area', perumahan: 'area', kampung: 'area',
  police: 'police', polisi: 'police', polsek: 'police', 'police station': 'police', 'kantor polisi': 'police',
};
const B_WENT_KEPT = 5;          // so many earlier choices are kept and listed first
const bPlaces = { list: null, shown: [], sel: 0, q: '', loose: false, earlier: 0 };
// how many slips of a finger (a wrong letter, one missing, one too many, two swapped) turn a into b; more than `most` is not counted on
function bSlips(a, b, most) {
  if (Math.abs(a.length - b.length) > most) return most + 1;
  let before = null;
  let prev = [];
  for (let j = 0; j <= b.length; j++) prev.push(j);
  for (let i = 1; i <= a.length; i++) {
    const row = [i];
    let low = i;
    for (let j = 1; j <= b.length; j++) {
      let v = Math.min(prev[j] + 1, row[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
      if (before && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) v = Math.min(v, before[j - 2] + 1);
      row.push(v);
      if (v < low) low = v;
    }
    if (low > most) return most + 1;
    before = prev;
    prev = row;
  }
  return prev[b.length];
}
const bFold = (text) => text.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, ' ').trim();
function bPlaceList() {
  if (bPlaces.list) return bPlaces.list;
  const m = BM;
  const list = [];
  const add = (kind, name, x, z, letter, also) => list.push({ kind, name, x, z, letter: letter || '', key: bFold(name + ' ' + (also || '')) });
  for (const [key, letter] of B_MARKS) add('landmark', B_MARK_NAMES[key], m.landmarks[key].x, m.landmarks[key].z, letter, m.landmarks[key].name);
  for (const [name, x, z] of m.head.labels) add('district', name, x, z);
  for (const [kind, name, x, z] of m.head.pois) add(kind, name, x, z);
  // a road is found by its name too: the middle of its longest piece stands for it
  const longest = new Map();
  for (let e = 0; e < m.ne; e++) {
    const n = m.en[e];
    if (n && (!longest.has(n) || m.eLen[e] > m.eLen[longest.get(n)])) longest.set(n, e);
  }
  for (const [n, e] of longest) {
    const at = bEdgePoint(e, m.eLen[e] / 2, {});
    add('road', m.head.roadNames[n - 1], at.x, at.z);
  }
  bPlaces.list = list;
  return list;
}
// the places a typed text names, best first; nothing typed: the eight landmarks, the sights, then what is nearest
function bPlaceSearch(text) {
  const list = bPlaceList();
  const [px, pz] = focus();
  const words = bFold(text || '').split(' ').filter(Boolean);
  const far = (place) => Math.hypot(place.x - px, place.z - pz);
  const byWay = (a, b) => far(a) - far(b);
  bPlaces.loose = false;
  bPlaces.earlier = 0;
  if (!words.length) {
    // what was chosen before comes first; then the landmarks and the sights, nearest first, so that on a phone
    // a place like Ocarina is a tap away with no keyboard; then what else is near
    const earlier = [];
    for (const [kind, name, x, z] of save.bWent || []) {
      const place = list.find((p) => p.kind === kind && p.name === name && Math.abs(p.x - x) < 5 && Math.abs(p.z - z) < 5);
      if (place && !earlier.includes(place)) earlier.push(place);
    }
    bPlaces.earlier = earlier.length;
    const rest = (place) => !earlier.includes(place);
    const marks = list.filter((place) => (place.kind === 'landmark' || place.kind === 'sight') && rest(place)).sort(byWay);
    const near = list.filter((place) => !['landmark', 'sight', 'road', 'district'].includes(place.kind) && rest(place)).sort(byWay);
    return earlier.concat(marks, near.slice(0, 14));
  }
  const whole = words.join(' ');
  const ofKind = B_KIND_WORDS[whole] ? list.filter((place) => place.kind === B_KIND_WORDS[whole]).sort(byWay).slice(0, 40) : [];
  const found = [];
  for (const place of list) {
    let score = place.key === whole || place.key.startsWith(whole + ' ') ? -3 : 0;
    for (const word of words) {
      const at = (' ' + place.key).indexOf(' ' + word);        // the start of a word counts for more than its middle
      if (at >= 0) score += at === 0 ? 0 : 1;
      else if (place.key.includes(word)) score += 2;
      else {
        score = 99;
        break;
      }
    }
    if (score < 99) found.push([score * 10 + (B_KIND_RANK[place.kind] === undefined ? 2 : B_KIND_RANK[place.kind]) + Math.min(0.45, far(place) / 120000), place]);
  }
  const rank = (place) => (B_KIND_RANK[place.kind] === undefined ? 2 : B_KIND_RANK[place.kind]) + Math.min(0.45, far(place) / 120000);
  if (!found.length && !ofKind.length) {
    // nothing has that name: the names a slip or two away from it (okarina, ocarnia, barellang)
    for (const place of list) {
      const keys = place.key.split(' ');
      let slips = 0;
      for (const word of words) {
        if (word.length < 4) {
          if (place.key.includes(word)) continue;
          slips = 99;
          break;
        }
        const most = word.length >= 7 ? 2 : 1;
        let best = most + 1;
        for (const key of keys) best = Math.min(best, bSlips(word, key, most), bSlips(word, key.slice(0, word.length), most));
        if (best > most) {
          slips = 99;
          break;
        }
        slips += best;
      }
      if (slips < 99) found.push([slips * 10 + rank(place), place]);
    }
    bPlaces.loose = found.length > 0;
  }
  found.sort((a, b) => a[0] - b[0]);
  return ofKind.concat(found.map((row) => row[1]).filter((place) => !ofKind.includes(place))).slice(0, 40);
}
const bKm = (metres) => (metres >= 1000 ? (metres / 1000).toFixed(1) + ' km' : Math.round(metres / 10) * 10 + ' m');
function bPlaceShow(text) {
  const box = $('bplace-list');
  if (!box) return;
  const [px, pz] = focus();
  bPlaces.q = bFold(text || '');
  bPlaces.shown = bPlaceSearch(text);
  bPlaces.sel = 0;
  box.textContent = '';
  if (!bPlaces.shown.length) {
    const none = document.createElement('p');
    none.textContent = 'No place of that name on the map. Try a district, a road or a mosque, or ' + (touch.on ? 'tap' : 'click') + ' the map.';
    box.append(none);
    return;
  }
  if (bPlaces.loose) {
    const note = document.createElement('div');
    note.className = 'near';
    note.textContent = 'No place is called that. The nearest names:';
    box.append(note);
  }
  bPlaces.shown.forEach((place, n) => {
    const row = document.createElement('button');
    row.type = 'button';
    row.dataset.n = n;
    if (n === 0 && bPlaces.q) row.className = 'sel';
    const mark = document.createElement('b');
    mark.textContent = place.letter;
    if (!place.letter) mark.className = 'dot';
    const name = document.createElement('span');
    name.textContent = place.name;
    const kind = document.createElement('i');
    kind.textContent = (n < bPlaces.earlier ? 'Earlier  \u00b7  ' : '') + B_KIND_TEXT[place.kind] + (place.kind === 'district' ? '' : '  \u00b7  ' + (zoneName(place.x, place.z) || 'Batam'));
    const away = document.createElement('em');
    away.textContent = bKm(Math.hypot(place.x - px, place.z - pz));
    row.append(mark, name, kind, away);
    box.append(row);
  });
  box.scrollTop = 0;
}
function bPlaceMove(by) {
  const rows = $('bplace-list').querySelectorAll('button');
  if (!rows.length) return;
  if (rows[bPlaces.sel]) rows[bPlaces.sel].classList.remove('sel');
  bPlaces.sel = clamp(bPlaces.sel + by, 0, rows.length - 1);
  rows[bPlaces.sel].classList.add('sel');
  rows[bPlaces.sel].scrollIntoView({ block: 'nearest' });
  bDrawBigMap();
}
// the way to a named place: the map closes and the blue arrows lead there
function bGoTo(place) {
  const hit = {};
  if (!place || !bSnapRoad(place.x, place.z, hit)) return false;
  mission.blip = [hit.x, hit.z];
  bNav.target = null;
  bNav.name = place.name;
  // remembered, the last one first, for the top of the list next time
  const same = (w) => w[0] === place.kind && w[1] === place.name && Math.abs(w[2] - place.x) < 5 && Math.abs(w[3] - place.z) < 5;
  save.bWent = [[place.kind, place.name, Math.round(place.x), Math.round(place.z)]].concat((save.bWent || []).filter((w) => !same(w))).slice(0, B_WENT_KEPT);
  persist();
  if (bigMap.open) bToggleBigMap(false);
  bUpdateRoute();
  if (mission.blip) hint(place.name + ', ' + bKm(route.length) + (bNav.pts.length > 1 ? '. Follow the blue arrows.' : '. No road leads all the way: the arrow at the top points there.'), 7);
  return true;
}
function bPlacePanel() {
  const row = document.querySelector('#bigmap .maprow');
  if (!row || $('bplaces')) return;
  const panel = document.createElement('div');
  panel.id = 'bplaces';
  panel.innerHTML = '<div class="bp-top"><input id="bplace-q" type="search" placeholder="Where to? Try Ocarina" autocomplete="off" autocapitalize="off" spellcheck="false" enterkeyhint="go" aria-label="Find a place in Batam">'
    + '<button id="bplace-zoom" type="button">Closer</button><button id="bplace-close" type="button" aria-label="Close the map">\u00d7</button></div><div id="bplace-list"></div>';
  row.append(panel);
  const box = $('bplace-q');
  panel.addEventListener('click', (ev) => ev.stopPropagation());          // on a phone a tap on the map itself closes it; a tap in here does not
  box.addEventListener('input', () => {
    bPlaceShow(box.value);
    bDrawBigMap();
  });
  box.addEventListener('keydown', (ev) => {
    if (ev.key === 'Enter') {
      ev.preventDefault();
      bGoTo(bPlaces.shown[bPlaces.sel]);
    } else if (ev.key === 'Escape') {
      ev.preventDefault();
      bToggleBigMap(false);
    } else if (ev.key === 'ArrowDown' || ev.key === 'ArrowUp') {
      ev.preventDefault();
      bPlaceMove(ev.key === 'ArrowDown' ? 1 : -1);
    }
  });
  $('bplace-list').addEventListener('click', (ev) => {
    const hitRow = ev.target.closest('button');
    if (hitRow) bGoTo(bPlaces.shown[+hitRow.dataset.n]);
  });
  $('bplace-zoom').addEventListener('click', () => {
    bBig.level = bBig.level === 2 ? 1 : 2;
    bBigView();
    bDrawBigMap();
  });
  $('bplace-close').addEventListener('click', () => bToggleBigMap(false));
}

// ---------- the panel ----------
let bZoneShown = '';
let bRoadShown = '';
function bHud() {
  $('hp').style.width = clamp(player.hp, 0, 100) + '%';
  const weaponText = player.gun && player.ammo > 0 ? 'Pistol  ' + player.ammo : 'Fists';
  if (weaponText !== weaponShown.text) {
    weaponShown.text = weaponText;
    weaponShown.until = performance.now() + 5000;
  }
  setText('weapon', weaponText);
  $('weapon').classList.toggle('show', !player.car && performance.now() < weaponShown.until);
  if (bigMap.open && (bigMap.t -= 1) <= 0) {
    bigMap.t = 15;
    bDrawBigMap();
  }
  const car = player.car;
  const [px, pz] = focus();
  const rush = car ? clamp((Math.hypot(car.vx, car.vz) - SPEED_FEEL.rushFrom) / (SPEED_FEEL.rushFull - SPEED_FEEL.rushFrom), 0, 1) : 0;
  const rushShown = Math.round(rush * 20) / 20;
  if (hudCache.rush !== rushShown) {
    hudCache.rush = rushShown;
    $('rush').style.opacity = rushShown;
  }
  if (car) {
    setText('speed', Math.round(Math.hypot(car.vx, car.vz) * 3.6) + ' km/h');
    $('carhp').style.width = clamp((car.hp / car.t.hp) * 100, 0, 100) + '%';
    const tank = Math.round(nitro.tank * 50) * 2;
    if (hudCache.nitro !== tank) {
      hudCache.nitro = tank;
      $('nitro').style.width = tank + '%';
    }
  }
  $('drive').classList.toggle('show', !!car);
  $('drive').classList.toggle('boost', !!car && nitro.on);
  $('cross').classList.toggle('show', !car && player.gun && player.ammo > 0);
  // the name of the road you are on, where OpenStreetMap has one
  let road = '';
  if (bNearRoad(px, pz, 14, 7) && BM.en[bRoadHit.e]) road = BM.head.roadNames[BM.en[bRoadHit.e] - 1];
  if (road !== bRoadShown) {
    bRoadShown = road;
    if (road) setText('objective', road);
    $('objective').classList.toggle('show', !!road);
  }
  const target = mission.blip;
  if (target) {
    const rel = wrapPi(Math.atan2(target[0] - px, target[1] - pz) - cam.yaw);
    $('way-arrow').style.transform = 'rotate(' + (-rel).toFixed(2) + 'rad)';
    setText('way-dist', (bNav.name ? (bNav.name.length > 24 ? bNav.name.slice(0, 23) + '\u2026' : bNav.name) + '  \u00b7  ' : '') + bKm(route.length));
    $('way').className = 'show goal';
  } else {
    $('way').className = '';
  }
  const zone = zoneName(px, pz);
  if (zone !== bZoneShown) {
    bZoneShown = zone;
    toast('zone', zone, 3.5);
  }
}

// ---------- everything on the ground it stands on ----------
function bLift() {
  const [fx, fz] = focus();
  bGroundY = bGroundAt(fx, fz);
  bWorld.position.y = -bGroundY;
  bSea.position.set(Math.round(fx / 50) * 50, 0, Math.round(fz / 50) * 50);
  for (const v of vehicles) {
    const reach = v.t.len * 0.38;
    const sx = Math.sin(v.h) * reach;
    const cz = Math.cos(v.h) * reach;
    const front = bGroundAt(v.x + sx, v.z + cz);
    const back = bGroundAt(v.x - sx, v.z - cz);
    v.mesh.position.y = v.y + (front + back) / 2 - bGroundY + 0.1;
    v.mesh.rotation.x = v.tilt - Math.atan2(front - back, reach * 2);
    const u = v.mesh.userData;
    if (u.bike) {
      u.shell.rotation.z = v.p ? -v.p.lean : clamp(-v.roll * 4.5, -0.45, 0.45);   // a motorbike leans into the turn
      u.rider.visible = !!v.driver && !v.dead;
    }
  }
  for (const ped of peds) {
    const base = ped.state === 'down' ? (ped.fly ? ped.y : 0.2) : 0;
    ped.mesh.position.y = base + bGroundAt(ped.x, ped.z) - bGroundY;
  }
}
const bCam = { on: false, x: 0, y: 0, z: 0, tx: 0, ty: 0, tz: 0 };
// Retain the common race frame before Batam wraps free roam with traffic, paid jobs and saves.
const updateTrialFrame = update;
const bUpdateCameraCity = updateCamera;
function bUpdateCamera(dt) {
  if (bCam.on) {
    camera.position.set(bCam.x, bCam.y - bGroundY, bCam.z);
    camera.lookAt(bCam.tx, bCam.ty - bGroundY, bCam.tz);
    return;
  }
  bUpdateCameraCity(dt);
  const floor = bTerrain(camera.position.x, camera.position.z) - bGroundY + 0.7;
  if (camera.position.y < floor) camera.position.y = floor;
}

// ---------- session ----------
const bHome = { x: 0, z: 0, h: 0, dx: 0, dz: 1, half: 3, set: false };
function bFindHome() {
  const f = BM.landmarks.ferry;
  const hit = {};
  if (!bNearRoad(f.x, f.z, 600, 5, hit)) bNearRoad(f.x, f.z, 3000, 7, hit);
  bEdgePoint(hit.e, hit.s, bEdgeAt);
  // facing away from the terminal
  const away = (hit.x - f.x) * bEdgeAt.dx + (hit.z - f.z) * bEdgeAt.dz >= 0 ? 1 : -1;
  Object.assign(bHome, { x: hit.x, z: hit.z, dx: bEdgeAt.dx * away, dz: bEdgeAt.dz * away, half: BM.eHalf[hit.e], set: true });
  bHome.h = Math.atan2(bHome.dx, bHome.dz);
}
function bPlacePlayer(x, z, h) {
  Object.assign(player, { x, z, y: 0, vy: 0, h, hp: 100, car: null });
  player.mesh.visible = true;
  player.mesh.rotation.set(0, h, 0);
  player.mesh.position.set(x, 0, z);
  cam.yaw = h;
  cam.pitch = -0.18;
  cam.dist = 5;
}
function bResetSession() {
  for (const v of vehicles.slice()) removeVehicle(v);
  for (const ped of peds) scene.remove(ped.mesh);
  for (const p of pickups) scene.remove(p.mesh);
  peds.length = 0;
  pickups.length = 0;
  mission.active = false;
  mission.timer = -1;
  mission.car = null;
  mission.blip = null;
  $('objective').classList.remove('show');
  bRoadShown = '';
  setWanted(0);
  wanted.pts = 0;
  styleReset();
  resetHavoc();
  hideHeli();
  cab.on = false;
  ride.t = 0;
  clearPassenger();
  bToggleBigMap(false);
  if (!bHome.set) bFindHome();
  const lx = bHome.dz;              // to the left of the way the road runs
  const lz = -bHome.dx;
  const kerb = bHome.half + 1.3;
  Object.assign(player, { lastCar: null, ammo: 48, gun: true, fireT: 0, punchT: 0 });
  bPlacePlayer(bHome.x + lx * (kerb + 1.4), bHome.z + lz * (kerb + 1.4), bHome.h);
  tod = 9.5;
  addVehicle('sedan', bHome.x + lx * kerb + bHome.dx * 7, bHome.z + lz * kerb + bHome.dz * 7, bHome.h, null, '#c9d1d9');
  addVehicle('bike', bHome.x + lx * (kerb - 0.5) - bHome.dx * 4, bHome.z + lz * (kerb - 0.5) - bHome.dz * 4, bHome.h, null, '#c8102e');
  // the nine squares around the start are there at once, the rest arrive while the title is up
  const keep = bView.radius;
  bView.radius = 1;
  bSettle(player.x, player.z);
  bView.radius = keep;
  bLift();
  bBusyFill();
}
// ---------- how busy the roads are (part 3k) ----------
// Steady, where the game starts and as it always was: the same number of vehicles and people near the player
// at every hour. Batam's clock: the hour of the game is the hour in Batam now (UTC+7, no summer time there),
// so the light is the light outside, and the numbers kept near the player follow the hour and the kind of day.
// The table below is an ASSUMPTION about the shape of a day (two peaks on a working day, a long evening on
// Saturday and Sunday, nearly nobody from 1 to 4). It is not measured traffic: no count of Batam's roads ships
// with the game, and none is fetched while it runs. 1 is the steady number; public holidays are not known.
const B_BUSY_BASE = { traffic: [26, 15], walkers: [22, 12] };
const B_BUSY_HOURS = {
  work: [0.15, 0.12, 0.1, 0.1, 0.15, 0.35, 0.8, 1.3, 1.2, 0.95, 0.85, 0.9, 1, 0.9, 0.85, 0.95, 1.2, 1.35, 1.25, 1, 0.8, 0.6, 0.4, 0.25],
  rest: [0.2, 0.15, 0.12, 0.1, 0.12, 0.25, 0.45, 0.6, 0.75, 0.9, 1, 1.05, 1.05, 1, 1, 1.05, 1.1, 1.15, 1.2, 1.15, 1, 0.8, 0.55, 0.35],
};
const B_BUSY_DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const B_BUSY_UTC = 7;                           // Batam is seven hours ahead of UTC all year
// Indonesia's national holidays (month and day), which get the table of a rest day. From the joint decree of
// the three ministers for each year (setneg.go.id, "SKB 3 Menteri Libur Nasional dan Cuti Bersama" 2026 and
// 2027), as read in December 2026. The days of joint leave (cuti bersama) are not in it, and a year that is
// not here has no holidays in the game.
const B_BUSY_HOLIDAYS = {
  2026: '0101 0116 0217 0319 0321 0322 0403 0405 0501 0514 0527 0531 0601 0616 0817 0825 1225',
  2027: '0101 0105 0206 0308 0310 0311 0326 0328 0501 0506 0517 0520 0601 0606 0815 0817 1225 1226',
};
// The most the level may be: a phone keeps to 1.15 (30 vehicles, not the 35 of the busiest hour of the table:
// the frame rate of a phone is worth more than five vehicles), a computer to 1.6 (live speeds can ask for more
// than the table does).
const B_BUSY_MOST = { desk: 1.6, touch: 1.15 };
const bBusy = { mode: 'steady', level: 1, hour: 9.5, day: 1, holiday: false, at: null, hours: B_BUSY_HOURS, base: B_BUSY_BASE, utc: B_BUSY_UTC, holidays: B_BUSY_HOLIDAYS, most: B_BUSY_MOST };
// the hour, the day and the level in Batam at an instant (ms since 1970)
function bBusyAt(ms) {
  const there = new Date(ms + B_BUSY_UTC * 3600000);
  const hour = there.getUTCHours() + there.getUTCMinutes() / 60 + there.getUTCSeconds() / 3600;
  const day = there.getUTCDay();
  const date = String(there.getUTCMonth() + 1).padStart(2, '0') + String(there.getUTCDate()).padStart(2, '0');
  const holiday = (B_BUSY_HOLIDAYS[there.getUTCFullYear()] || '').split(' ').includes(date);
  const table = day === 0 || day === 6 || holiday ? B_BUSY_HOURS.rest : B_BUSY_HOURS.work;
  const h0 = Math.floor(hour);
  const level = lerp(table[h0], table[(h0 + 1) % 24], hour - h0);
  return { hour, day, level, holiday };
}

// ---- live speeds (run 23): the third choice of the setting ----
// The game asks its own server (the one of the accounts, GET /v1/traffic) how fast twelve of Batam's main roads
// are right now against how fast they are when empty. The server has that from TomTom, and only if it holds a
// key; with no key, no connection or an answer older than B_LIVE.old seconds the game keeps to the clock table
// and says so in the pause menu. Within B_LIVE.reach metres of a measured point the traffic drives at the
// measured share of its speed, and the number of vehicles goes up as the share goes down:
// level x (1 + B_LIVE.crowd x (1 - share)). That link between speed and number is an ASSUMPTION (a straight
// line, as in Greenshields' model of a road), not a measurement. The points are the middle node of the longest
// OpenStreetMap way of each road's name, in the game's metres; where a side road joins within 25 m of that node
// (seven of the twelve) the nearest node or half-way point of the way where none does, 27 to 67 m along. The first
// cut had five of them on a junction with a road without a name, and the game's nearest road there was that one.
const B_LIVE_POINTS = [
  ['jenderal-sudirman', 'Jalan Jenderal Sudirman', 2714.4, -1570.9],
  ['jenderal-ahmad-yani', 'Jalan Jenderal Ahmad Yani', 1004.0, 159.4],
  ['raja-haji-fisabilillah', 'Jalan Raja Haji Fisabilillah', -58.6, -4401.1],
  ['yos-sudarso', 'Jalan Yos Sudarso', -685.5, -8421.8],
  ['duyung', 'Jalan Duyung', -2391.7, -5905.4],
  ['laksamana-bintan', 'Jalan Laksamana Bintan', 2430.5, -3751.4],
  ['gajah-mada', 'Jalan Gajah Mada', -2826.0, -2792.0],
  ['soeprapto', 'Jalan Soeprapto', -6956.2, 4287.4],
  ['brigjen-katamso', 'Jalan Brigjen Katamso', -11610.8, 2832.6],
  ['pangeran-diponegoro', 'Jalan Pangeran Diponegoro', -5254.5, 757.4],
  ['hang-tuah', 'Jalan Hang Tuah', 11536.8, -6530.2],
  ['trans-barelang', 'Jalan Trans Barelang', 1020.8, 9677.1],
];
const B_LIVE = { reach: 2500, every: 600, retry: 120, patience: 9, old: 5400, least: 0.15, crowd: 1, dayEvery: 86400 };
const bLive = { points: B_LIVE_POINTS, rules: B_LIVE, asked: -1e9, asking: false, got: 0, at: 0, source: '', why: 'not asked yet', n: 0, share: {}, speeds: {}, near: '', nearShare: 1, requests: 0 };
function bLiveTake(data) {
  bLive.share = {};
  bLive.speeds = {};
  bLive.n = 0;
  for (const point of Array.isArray(data.points) ? data.points : []) {
    const now = Number(point.now);
    const free = Number(point.free);
    if (point.error !== undefined || !(free > 0) || !(now >= 0) || !B_LIVE_POINTS.some((own) => own[0] === point.id)) continue;
    bLive.share[point.id] = clamp(now / free, B_LIVE.least, 1);   // a closed road comes with error 'closed' and was skipped above
    bLive.speeds[point.id] = [now, free];
    bLive.n++;
  }
  bLive.at = Number(data.at) || Date.now();
  bLive.source = data.source === 'tomtom' ? 'TomTom' : 'a stand-in, not measured';
  bLive.why = bLive.n ? '' : 'the answer had no speeds';
}
// asked when the setting is on Live: once every B_LIVE.every seconds, sooner again after a failure
// the server's address; null while this page is still being read. The account part (src/06-account.js), which
// knows the address, comes after this one, and the settings are drawn once before it: until run 27 a device
// with Live stored stopped right there on its next load ("Cannot access 'ACC_API' before initialization").
function bLiveApi() {
  try {
    return accApi();
  } catch (err) {
    return null;
  }
}
function bLiveAsk() {
  const t = performance.now() / 1000;
  if (bLive.asking || t - bLive.asked < (bLive.n ? B_LIVE.every : B_LIVE.retry)) return;
  const api = bLiveApi();
  if (!api) return;                              // asked again on the next frame, when the page is whole
  bLive.asked = t;
  bLive.asking = true;
  bLive.requests++;
  const stop = typeof AbortController === 'undefined' ? null : new AbortController();
  const giveUp = stop ? setTimeout(() => stop.abort(), B_LIVE.patience * 1000) : 0;
  fetch(api + '/v1/traffic', { cache: 'no-store', credentials: 'omit', referrerPolicy: 'no-referrer', signal: stop ? stop.signal : undefined })
    .then((response) => response.json().catch(() => ({})).then((data) => {
      if (response.status === 200) {
        bLiveTake(data || {});
        if (bLive.n) bDayAsk();                 // run 27: with Live on, the measured day comes along once a day
      }
      else bLive.why = data && data.error === 'no_key' ? 'the server has no key for them yet' : data && data.error === 'month_cap' ? "this month's free questions are used up" : 'the server said ' + response.status;
    }))
    .catch(() => {
      bLive.why = 'no connection';
    })
    .then(() => {
      clearTimeout(giveUp);
      bLive.asking = false;
      bLive.got = performance.now() / 1000;
    });
}
// ---- the measured day (run 26): what "Batam time now" knows of speeds without a connection ----
// The server reads the twelve points every half hour and keeps a log (GET /v1/traffic/day: the mean share of
// the free speed per point, per half hour of a working day and of a rest day). tools/batam_traffic_day.py
// writes the half hours that were read at least B_DAY.least times into the block below. By the clock (not on
// Live, which has this moment's speeds) the traffic within B_LIVE.reach metres of a measured point then drives
// at that half hour's mean share of its speed. The NUMBER of vehicles stays the assumed table above: a share
// of a speed is not a count. A half hour that is not in the block changes nothing.
// BEGIN measured day (written by tools/batam_traffic_day.py, not by hand)
const B_DAY = { read: '2026-12-11', from: '2026-12-11', to: '2026-12-11', rounds: 3, least: 3,
  work: {},
  rest: {},
};
// END measured day
const bDay = { table: B_DAY, row: null, time: '', kind: 'work', near: '', share: 1, from: 'build', asked: 0, asking: false };
// Run 27: nobody has to run the tool for a player to get the day. With Live on and an answer in hand the game
// asks its server for the day once in B_LIVE.dayEvery seconds, keeps the half hours read at least B_DAY.least
// times, and stores them on this device (B_DAY_KEY), so that "Batam time now" has them later without a
// connection. "Batam time now" itself still asks nothing. A table of the server replaces the one in hand when
// it is of at least as many rounds.
const B_DAY_KEY = 'neon-coast-batam-day-v1';
function bDayFrom(data) {
  const out = { read: new Date().toISOString().slice(0, 10), from: '', to: '', rounds: Math.floor(Number(data.rounds)) || 0, least: B_DAY.least, work: {}, rest: {} };
  for (const kind of ['work', 'rest']) {
    for (const row of Array.isArray(data[kind]) ? data[kind] : []) {
      if (!row || !(row.rounds >= B_DAY.least) || !/^([01]\d|2[0-3]):[03]0$/.test(row.time) || !row.share) continue;
      const share = {};
      for (const point of B_LIVE_POINTS) {
        const s = Number(row.share[point[0]]);
        if (s >= 0) share[point[0]] = clamp(s, 0, 1);
      }
      out[kind][row.time] = { n: Math.floor(row.rounds), share };
    }
  }
  return out;
}
function bDayAsk() {
  if (bDay.asking || Date.now() - bDay.asked < B_LIVE.dayEvery * 1000) return;
  const api = bLiveApi();
  if (!api) return;
  bDay.asked = Date.now();
  bDay.asking = true;
  fetch(api + '/v1/traffic/day', { cache: 'no-store', credentials: 'omit', referrerPolicy: 'no-referrer' })
    .then((response) => (response.status === 200 ? response.json() : null))
    .then((data) => {
      if (!data || data.source !== 'tomtom') return;              // a stand-in's day is nobody's day
      const table = bDayFrom(data);
      if (table.rounds < (Number(bDay.table.rounds) || 0)) return;
      bDay.table = table;
      bDay.from = 'server';
      try {
        localStorage.setItem(B_DAY_KEY, JSON.stringify({ at: bDay.asked, table }));
      } catch (err) { /* no storage: the day lasts as long as the page */ }
    })
    .catch(() => {})
    .then(() => {
      bDay.asking = false;
    });
}
try {
  const stored = JSON.parse(localStorage.getItem(B_DAY_KEY) || 'null');
  if (stored && stored.table && stored.table.work && stored.table.rest && stored.table.rounds >= B_DAY.rounds) {
    bDay.table = stored.table;
    bDay.from = 'stored';
    bDay.asked = Number(stored.at) || 0;
  }
} catch (err) { /* nothing stored, or not to be read */ }
// the row of the measured day for the hour and the kind of day in bBusy; null where none was written
function bDayRow() {
  const half = Math.floor(bBusy.hour * 2 + 1e-9) % 48;
  bDay.kind = bBusy.day === 0 || bBusy.day === 6 || bBusy.holiday ? 'rest' : 'work';
  bDay.time = String(half >> 1).padStart(2, '0') + (half & 1 ? ':30' : ':00');
  const row = (bDay.table[bDay.kind] || {})[bDay.time];
  return row && row.share ? row : null;
}
// are there speeds in hand that are not too old?
function bLiveOn() {
  return save.busy === 2 && bLive.n > 0 && (Date.now() - bLive.at) / 1000 < B_LIVE.old;
}
// the measured share of the free speed at a place: that of the nearest measured point within reach, else 1
function bLiveShare(x, z) {
  const shares = bBusy.mode === 'live' ? bLive.share : bBusy.mode === 'clock' && bDay.row ? bDay.row.share : null;
  if (!shares) return 1;
  let best = B_LIVE.reach * B_LIVE.reach;
  let share = 1;
  bLive.near = '';
  for (const point of B_LIVE_POINTS) {
    const known = shares[point[0]];
    if (!(known >= 0)) continue;
    const d = dist2(x, z, point[2], point[3]);
    if (d < best) {
      best = d;
      share = clamp(known, B_LIVE.least, 1);
      bLive.near = point[0];
    }
  }
  return share;
}
// called every frame: sets the mode from the setting, and by Batam's clock the hour and the numbers. Returns the level
function bBusyApply() {
  if (save.busy !== 1 && save.busy !== 2) save.busy = 0;
  const clock = save.busy > 0;
  if (!clock && bBusy.mode === 'steady' && bBusy.level === 1) return 1;
  let level = 1;
  bBusy.mode = clock ? 'clock' : 'steady';
  if (clock) {
    const now = bBusyAt(bBusy.at === null ? Date.now() : bBusy.at);
    bBusy.hour = now.hour;
    bBusy.day = now.day;
    bBusy.holiday = now.holiday;
    level = now.level;
    tod = now.hour;
    if (save.busy === 2) {
      bLiveAsk();
      if (bLiveOn()) {
        bBusy.mode = 'live';
        const [fx, fz] = focus();
        const share = bLiveShare(fx, fz);
        const near = bLive.near;                 // bLiveShare is asked for every vehicle too: keep the player's own
        bLive.nearShare = share;
        bLive.nearPlayer = near;
        level *= 1 + B_LIVE.crowd * (1 - share);
      }
    }
    level = Math.min(level, touch.on ? B_BUSY_MOST.touch : B_BUSY_MOST.desk);
  }
  bDay.row = bBusy.mode === 'clock' ? bDayRow() : null;   // the measured day: the speeds of this half hour, the level left as it is
  bDay.near = '';
  bDay.share = 1;
  if (bDay.row) {
    const [fx, fz] = focus();
    bDay.share = bLiveShare(fx, fz);
    bDay.near = bLive.near;
  }
  bBusy.level = level;
  CROWD.traffic = B_BUSY_BASE.traffic.map((n) => Math.max(2, Math.round(n * level)));
  CROWD.walkers = B_BUSY_BASE.walkers.map((n) => Math.max(2, Math.round(n * level)));
  return level;
}
// the streets filled at the start of a game, by the level: at 1 and above exactly as it was
function bBusyFill() {
  const level = bBusyApply();
  for (let k = 0; k < 70; k++) {
    if (k % 4 === 0 || level >= 1 || Math.random() < level) bSpawnTraffic(22, 250, k % 4 === 0);
  }
  for (let k = 0; k < 50; k++) {
    if (level >= 1 || Math.random() < level) bSpawnWalker(30, 150);
  }
}
// the line in the pause menu; nothing when steady
function bBusyText() {
  if (bBusy.mode === 'steady') return '';
  const when = B_BUSY_DAYS[bBusy.day] + ' ' + clockText() + (bBusy.holiday ? ' (a public holiday)' : '');
  if (bBusy.mode === 'live') {
    const id = bLive.nearPlayer;
    const point = B_LIVE_POINTS.find((own) => own[0] === id);
    const speeds = bLive.speeds[id];
    const age = Math.max(0, Math.round((Date.now() - bLive.at) / 60000));
    return '     Traffic live: ' + when + ', ' + (point ? point[1] + ' ' + speeds[0] + ' of ' + speeds[1] + ' km/h' : 'no measured road within ' + (B_LIVE.reach / 1000) + ' km')
      + ' ' + age + ' min ago (' + bLive.source + '), ' + bBusy.level.toFixed(2) + ' \u00d7 steady';
  }
  const road = bDay.row && B_LIVE_POINTS.find((own) => own[0] === bDay.near);
  return '     Traffic by the clock in Batam: ' + when + ', ' + bBusy.level.toFixed(2) + ' \u00d7 steady (an assumed day, not measured)'
    + (road ? '; speed on ' + road[1] + ' ' + bDay.share.toFixed(2) + ' of free (TomTom, the mean of ' + bDay.row.n + ' readings at ' + bDay.time
      + ' on ' + (bDay.kind === 'rest' ? 'rest' : 'working') + ' days)' : '')
    + (save.busy === 2 ? '; live speeds: ' + (bLive.asking && !bLive.why ? 'asking' : bLive.why || 'too old') : '');
}
function bRespawn() {
  const hit = {};
  let x = bHome.x;
  let z = bHome.z;
  if (bNearRoad(player.x, player.z, 300, 7, hit)) {
    x = hit.x;
    z = hit.z;
  }
  bPlacePlayer(x, z, player.h);
  state = 'play';
  hint('Back on your feet.', 4);
}
const bRenderSettingsCity = renderSettings;
function bRenderSettings() {
  bBusyApply();
  bRenderSettingsCity();
  for (const id of ['btn-continue', 'btn-ferry']) $(id).style.display = 'none';
  for (const id of ['btn-end-shift', 'btn-shift', 'btn-oddjob']) $(id).hidden = true;
  $('btn-new').textContent = 'Drive Batam';
  $('btn-map').textContent = 'Neon Coast city \u2197';
  $('progress').textContent = 'Batam \u00b7 the map only: no jobs or police yet     Time ' + clockText();
  $('perks').innerHTML = '';
  bSetRange();
}
const bStartGameCity = startGame;
function bStartGame() {
  bStartGameCity(false);
  intro.on = false;
  hint(touch.on ? 'Batam. The grey car and the red motorbike are yours. Tap the round map, then pick a place: the blue arrows lead there.'
    : 'Batam. F: get in the car or on the motorbike.  M: the map. Type a place, Ocarina for one, and press Enter.', 9);
}
function bUpdate(dt, realDt, shown) {
  bBusyApply();
  // the world waits while the map is open: nobody drives into a wall while typing a name
  if (bigMap.open && state === 'play') return;
  const [fx, fz] = focus();
  updateSky(dt, fx, fz);
  if (state === 'play') {
    player.fireT = Math.max(0, player.fireT - dt);
    player.punchT = Math.max(0, player.punchT - dt);
    if (!player.car) updatePlayerOnFoot(dt);
    if (firing) playerAttack();
    gameClock += dt;
  }
  for (let k = 0; k < vehicles.length; k++) updateVehicle(vehicles[k], dt);
  collideVehicles();
  vehiclesVsPeople(dt);
  for (let k = peds.length - 1; k >= 0; k--) {
    if (updatePed(peds[k], dt)) continue;
    scene.remove(peds[k].mesh);
    peds.splice(k, 1);
  }
  updatePopulation(dt);
  if ((frameNo & 31) === 0) {
    for (const v of vehicles.slice()) {
      if (v.driver === 'ai' && v.ai.lost && dist2(v.x, v.z, fx, fz) > 70 * 70) removeVehicle(v);
    }
  }
  updateHavoc(dt, realDt);
  if (shown) {
    bUpdateRoute();
    bStream(fx, fz);
  }
  if (state === 'dead') {
    deadT -= realDt;
    if (deadT <= 0) respawn();          // part 3j: the nearest police station or hospital
  }
  updateParticles(dt);
  for (const line of tracers) {
    if (!line.visible) continue;
    line.userData.t -= dt;
    if (line.userData.t <= 0) line.visible = false;
  }
  bLift();
  bUpdateCamera(dt);
  const car = player.car;
  headlight.intensity = car ? nightAmount * 2.4 : 0;
  if (car) {
    const sx = Math.sin(car.h);
    const cz = Math.cos(car.h);
    headlight.position.set(car.x + sx * 1.6, 1.2, car.z + cz * 1.6);
    headlight.target.position.set(car.x + sx * 26, 0, car.z + cz * 26);
  }
  if (!shown) return;
  if (state !== 'title') {
    bHud();
    if ((frameNo & 1) === 0) bDrawMap();
  }
  updateAudio();
}

// ---------- a driver for the checks: follows the route, on the left ----------
const bAuto = { still: 0, back: 0, turn: 0, steer: 0, off: 0, e: 0, x: 0, z: 0, dx: 0, dz: 1, shift: 0, cap: Infinity, round: null, rounds: [], wait: 0, squeezed: false, jam: 0, jammed: [], sees: false };
const B_DRIVER = { side: 3.5, brake: 5, kerb: 0.5 };          // m/s2 the driver of the checks asks of the real car; m of tarmac it keeps beside the line it steers along
// the point `dist` metres further along the found way than piece `i`, position `u` on it
function bAlongRoute(i, u, dist, out) {
  const pts = bNav.pts;
  let left = dist;
  for (let k = i; k < pts.length - 1; k++) {
    const p0 = pts[k];
    const p1 = pts[k + 1];
    const len = Math.hypot(p1[0] - p0[0], p1[1] - p0[1]);
    if (len < 1e-6) continue;
    const from = k === i ? u * len : 0;
    if (left <= len - from || k === pts.length - 2) {
      const w = Math.min(1, (from + left) / len);
      out.x = lerp(p0[0], p1[0], w);
      out.z = lerp(p0[1], p1[1], w);
      out.dx = (p1[0] - p0[0]) / len;
      out.dz = (p1[1] - p0[1]) / len;
      out.e = p1[2];
      return out;
    }
    left -= len - from;
  }
  return out;
}
// The driver looks where the people and the cars in front of it are going, not only where they are.
// blockedAhead sees a walker 1.5 m from the car's line: one who walks into the road at 2 m/s is that near when
// the car is 3 m away. (Found by the pass-line drive once a walker knocked down cost a star: run 19.)
function bDriverSees(car, range) {
  if (blockedAhead(car, range)) return true;
  const fx = Math.sin(car.h);
  const fz = Math.cos(car.h);
  const speed = Math.abs(car.vf);
  // will it be in the car's line when the car gets there, or cross it before?
  const meets = (x, z, vx, vz, half, reach) => {
    const dx = x - car.x;
    const dz = z - car.z;
    const ahead = dx * fx + dz * fz;
    if (ahead < 1 || ahead > range) return false;
    const side = dz * fx - dx * fz;
    if (Math.abs(side) > reach) return false;
    const t = Math.min(4, ahead / Math.max(3, speed - (vx * fx + vz * fz)));
    const then = side + (vz * fx - vx * fz) * t;
    return Math.abs(then) < half || side * then < 0;
  };
  for (const ped of peds) {
    if (ped.state === 'down' || ped.kerbT > 0) continue;        // lying there, or waiting on the kerb for the car to pass
    const pace = ped.state === 'flee' ? 6.2 : ped.speed;
    if (meets(ped.x, ped.z, Math.sin(ped.h) * pace, Math.cos(ped.h) * pace, 1.8, 10)) return true;
  }
  for (const other of vehicles) {
    if (other === car || other.dead) continue;
    if (Math.abs(Math.cos(other.h - car.h)) > 0.8) continue;      // the same way or the other way: each in its lane
    if (Math.hypot(other.vx, other.vz) < 1.5) continue;           // standing at the side road
    if (meets(other.x, other.z, other.vx, other.vz, 2.6, 14)) return true;
  }
  return false;
}
// What stands in the driver's way with nobody to drive it on (a wreck, a bike without its rider): the driver of the
// checks goes round it as the traffic does (part 3j), on the side that needs less, through the other half only when
// nobody comes or stands there within B_AUTO_ROUND.clear m. Before run 20 it stood behind it for good: one trip in
// eight ended after 20 minutes behind a fallen motorbike on Jalan Trans Barelang, with the queue behind it.
// The same for one that has a driver and still does not move: nose to nose with a rider who waits for the car that
// waits for it (193 s in a trip of run 20), the driver gives it B_AUTO_ROUND.jam s, longer than anybody gives way
// (7 s), and then goes round it too.
const B_AUTO_ROUND = { from: 30, pass: 0.9, clear: 45, held: 8, pace: 5, slide: 2.5, ease: 3, pull: 5, run: 2.5, most: 12, room: 10, back: 2.2, verge: 1.2, patience: 8, tight: 0.3, far: 2.2, jam: 12, knot: 9 };
function bAutoRound(car, near, off, half, dt) {
  const R = B_AUTO_ROUND;
  const myLat = (car.x - near.x) * near.dz - (car.z - near.z) * near.dx;       // m left of the middle of the road
  let stood = null;
  let stoodAt = Infinity;
  let stoodLen = 0;
  let oncoming = Infinity;
  let oncomingStands = false;
  const from = R.from + Math.abs(car.vf);
  const was = bAuto.jammed || [];
  const still = [];                                                            // what stands ahead: [it, m ahead, m left of the middle, width, length]
  const keptJam = [];
  let behind = Infinity;                                                       // m of free road behind its tail, in its line
  for (const o of vehicles) {
    if (o === car) continue;
    const dx = o.x - near.x;
    const dz = o.z - near.z;
    const ahead = dx * near.dx + dz * near.dz + 1;                             // `near` is a metre ahead of the car
    const lat = dx * near.dz - dz * near.dx;
    if (ahead < 0 && Math.abs(lat - myLat) < (car.t.wid + o.t.wid) / 2 + 0.5) behind = Math.min(behind, -ahead - (car.t.len + o.t.len) / 2);
    if (ahead > from + R.clear || Math.abs(lat) > half + 2.5) continue;
    // one with a driver that has not moved for as long as the car has stood (R.jam), and stays one until it moves or is passed
    const jammed = o.driver && !o.dead && Math.hypot(o.vx, o.vz) < 0.5 && (bAuto.jam > R.jam || was.includes(o));
    if (jammed && ahead > -12 && was.includes(o)) keptJam.push(o);
    if (o.dead || !o.driver || jammed) {
      // what it takes of the road as it lies there: a bike on its side across the lane is 2 m wide, not 0.8
      const cross = Math.abs(Math.sin(o.h) * near.dz - Math.cos(o.h) * near.dx);
      const along = Math.abs(Math.sin(o.h) * near.dx + Math.cos(o.h) * near.dz);
      const wid = cross * o.t.len + along * o.t.wid;
      const len = along * o.t.len + cross * o.t.wid;
      if (Math.hypot(o.vx, o.vz) > 0.5 || ahead > from || ahead < -((car.t.len + len) / 2 + 1)) continue;
      still.push([o, ahead, lat, wid, len]);
      if (ahead >= stoodAt || Math.abs(lat - off) > (car.t.wid + wid) / 2 + R.pass) continue;
      stood = o;
      stoodAt = ahead;
      stoodLen = len;
    } else if (ahead > 0 && Math.sin(o.h) * near.dx + Math.cos(o.h) * near.dz < -0.5) {
      if (ahead < oncoming) {
        oncoming = ahead;                                                      // it comes, or stands, facing this way
        oncomingStands = Math.hypot(o.vx, o.vz) < 0.5;
      }
    }
  }
  // The knot: what stands beside or just beyond the nearest one, with less than the car's width and a little air
  // between them, is gone round with it in one go. (Two riders that waited for each other at a crossing: the driver
  // went round the first, had the second in the box ahead of its nose and stood for the rest of the trip.)
  const knot = [];
  let lo = 0;
  let hi = 0;
  if (stood) {
    let far = stoodAt;
    const gap = car.t.wid + 2 * R.tight;
    for (let grown = true; grown;) {
      grown = false;
      for (const s of still) {
        if (knot.includes(s[0])) continue;
        const sLo = s[2] - s[3] / 2;
        const sHi = s[2] + s[3] / 2;
        if (s[0] !== stood && (s[1] < stoodAt - 1 || s[1] > far + R.knot || sLo > hi + gap || sHi < lo - gap)) continue;
        lo = knot.length ? Math.min(lo, sLo) : sLo;
        hi = knot.length ? Math.max(hi, sHi) : sHi;
        far = Math.max(far, s[1]);
        knot.push(s[0]);
        grown = true;
      }
    }
  }
  const stoodLat = (lo + hi) / 2;
  const stoodWid = hi - lo;
  let want = 0;
  bAuto.cap = Infinity;
  if (stood) {
    // after R.patience s behind it with no way round, it takes the verge and less air, as people do
    const squeeze = bAuto.wait > R.patience || (bAuto.round === stood && bAuto.squeezed);
    const apart = (car.t.wid + stoodWid) / 2 + (squeeze ? R.tight : R.pass);
    const edge = half - car.t.wid / 2 + (squeeze ? R.far : R.verge);
    const left = stoodLat + apart;
    const right = stoodLat - apart;
    const oneway = BM.ef[near.e] & 8;
    const leftOk = left <= edge;
    const rightOk = right >= -edge && (oneway || right - car.t.wid / 2 >= 0 || oncoming > Math.max(0, stoodAt) + (bAuto.round === stood ? R.held : R.clear));
    if (leftOk && (!rightOk || Math.abs(left - off) <= Math.abs(right - off))) want = left - off;
    else if (rightOk) want = right - off;
    const room = stoodAt - (car.t.len + stoodLen) / 2;
    const inLine = Math.abs(stoodLat - myLat) < (car.t.wid + stoodWid) / 2 + (squeeze ? 0.1 : 0.3);
    if (want !== 0) {
      bAuto.cap = R.pace;
      // not beside it yet: no faster than it can still stop behind it, and too close to pull out it backs up first
      if (inLine && stoodAt > 0.5) {
        bAuto.cap = Math.min(R.pace, Math.sqrt(2 * R.ease * Math.max(0, room - 1)));
        // squeezing by on the verge it has further to go sideways, so it starts from further back. And the further
        // it has to go sideways, the more road it needs for it (R.run m for each metre, R.most at most): with 4.2 m
        // to go and 5.5 m of room it set off, stopped a metre short, backed up and tried again, four times over
        // (56 s for a knot of two riders, 60 s once on GitHub's computer). It now backs up before it sets off,
        // straight back along the road, when nobody is within R.room m behind its tail.
        const togo = Math.abs(off + want - myLat);
        const least = squeeze ? R.pull * 2.4 : R.pull;
        const pull = behind > R.room ? Math.max(least, Math.min(R.most, R.run * togo)) : least;
        if (room < pull && Math.abs(car.vf) < 0.4 && bAuto.back <= 0) {
          bAuto.back = R.back;
          bAuto.straight = true;
        }
      }
    } else if (inLine) {
      bAuto.cap = Math.sqrt(2 * R.ease * Math.max(0, room - 3));               // no room, or somebody comes: it waits behind it
      // nobody comes, or who is there stands as well: its patience runs
      if (Math.abs(car.vf) < 0.5 && (oncomingStands || oncoming > Math.max(0, stoodAt) + R.clear)) bAuto.wait += dt;
    }
    if (want !== 0) {
      bAuto.squeezed = squeeze;
      bAuto.wait = 0;
    }
  } else {
    bAuto.wait = 0;
    bAuto.squeezed = false;
  }
  for (const o of knot) if (o.driver && !o.dead && !keptJam.includes(o)) keptJam.push(o);
  bAuto.jammed = keptJam;
  bAuto.round = want !== 0 ? stood : null;                                     // the box ahead of its nose does not hold it for these
  bAuto.rounds = want !== 0 ? knot : [];
  bAuto.shift += clamp(want - bAuto.shift, -R.slide * dt, R.slide * dt);
  return bAuto.shift;
}
function bAutopilot(car, dt) {
  const pts = bNav.pts;
  keys.KeyW = keys.KeyS = keys.Space = false;
  touch.sx = 0;
  if (pts.length < 2) {
    keys.Space = true;
    return;
  }
  // where the car is on the way: the nearest of the next few pieces, and how far along that piece
  let i = Math.min(bNav.i, pts.length - 2);
  let u = 0;
  let best = 1e18;
  for (let k = i; k < Math.min(pts.length - 1, bNav.i + 10); k++) {
    const dx = pts[k + 1][0] - pts[k][0];
    const dz = pts[k + 1][1] - pts[k][1];
    const len2 = dx * dx + dz * dz;
    const t = len2 > 0 ? clamp(((car.x - pts[k][0]) * dx + (car.z - pts[k][1]) * dz) / len2, 0, 1) : 0;
    const d2 = dist2(pts[k][0] + dx * t, pts[k][1] + dz * t, car.x, car.z);
    if (d2 < best - 1e-4) {
      best = d2;
      i = k;
      u = t;
    }
  }
  const speed = Math.abs(car.vf);
  const start = { x: car.x, z: car.z, dx: Math.sin(car.h), dz: Math.cos(car.h), e: pts[i + 1][2] };
  const near = bAlongRoute(i, u, 1, Object.assign({}, start));
  // on its way round something it aims nearer its nose: from 12 m behind a thing it got to three quarters of the way over
  let reach = (bAuto.round ? 3.5 : 6) + speed * 0.45;
  let aim = bAlongRoute(i, u, reach, Object.assign({}, start));
  // keep left: the left half of a two-way road, the left lane of a wide one-way road
  let half = BM.eHalf[aim.e];
  let keep = BM.ef[aim.e] & 8 ? (half >= 3.4 ? half * 0.45 : 0) : half * 0.5;
  // It does not cut a corner: the straight line from the car to where it aims stays on the tarmac, or it aims
  // nearer its nose. (On the 4 m wide one-way out of the ferry terminal, a bend of 70 degrees, the middle of the car
  // was 0.1 m off the inside of the bend for a quarter of a second: the builds before run 20 did the same, and the
  // sample of check 3 only fell on it once the driver set off without creeping first.)
  if (!bAuto.round && Math.abs(bAuto.shift) < 0.01 && near.dx * aim.dx + near.dz * aim.dz < 0.97) {
    for (let n = 0; n < 5 && reach > 3; n++) {
      const tx = aim.x + aim.dz * keep;
      const tz = aim.z - aim.dx * keep;
      let on = true;
      for (let w = 0.25; w < 0.9 && on; w += 0.25) on = bOnRoad(lerp(car.x, tx, w), lerp(car.z, tz, w), -B_DRIVER.kerb);
      if (on) break;
      reach = Math.max(3, reach * 0.75);
      aim = bAlongRoute(i, u, reach, Object.assign({}, start));
      half = BM.eHalf[aim.e];
      keep = BM.ef[aim.e] & 8 ? (half >= 3.4 ? half * 0.45 : 0) : half * 0.5;
    }
  }
  const off = keep + bAutoRound(car, near, keep, half, dt);
  const ax = aim.x + aim.dz * off - car.x;
  const az = aim.z - aim.dx * off - car.z;
  const turn = wrapPi(Math.atan2(ax, az) - car.h);
  const lock = bSteerOf(car);
  // with the real car (part 3h): the wheel angle that takes it through the point it aims at, as a share of
  // what the wheel turns at this speed
  const steer = lock > 0 ? clamp(Math.atan((B_SPECS[car.type].L * 2 * Math.sin(turn)) / Math.max(3, Math.hypot(ax, az))) / lock, -1, 1) : clamp(turn * 2.2, -1, 1);
  touch.sx = -Math.sign(steer) * Math.pow(Math.abs(steer), 2 / 3);
  Object.assign(bAuto, { turn, steer, off, e: near.e, x: near.x, z: near.z, dx: near.dx, dz: near.dz });
  // slow for what is coming: the sharpest change of direction within braking distance
  let want = [21, 19, 16, 14, 11, 9, 7, 6][BM.ef[near.e] & 7];
  const far = { dx: near.dx, dz: near.dz };
  if (lock > 0) {
    // the real car: through a bend at no more than B_DRIVER.side m/s2 sideways, and on the brakes early
    // enough to get down to that at B_DRIVER.brake m/s2 (it can do about 9)
    let px = near.dx;
    let pz = near.dz;
    for (let d = 6; d <= 14 + speed * 0.5 + (speed * speed) / (2 * B_DRIVER.brake); d += 6) {
      bAlongRoute(i, u, d, far);
      const bend = Math.acos(clamp(px * far.dx + pz * far.dz, -1, 1));
      px = far.dx;
      pz = far.dz;
      if (bend < 0.02) continue;
      const through = clamp(Math.sqrt((B_DRIVER.side * 6) / bend), 4, 30);
      want = Math.min(want, Math.sqrt(through * through + 2 * B_DRIVER.brake * Math.max(0, d - 8)));
    }
    if (route.length < 45) want = Math.min(want, 5);
    if (Math.abs(turn) > 0.5) want = Math.min(want, 5);
    bAuto.sees = bDriverSees(car, 8 + speed * 0.5 + (speed * speed) / (2 * 7));
    if (bAuto.sees) want = 0;
    want = Math.min(want, bAuto.cap);
  } else {
    for (let d = 6; d <= 14 + speed * 2.2; d += 6) {
      bAlongRoute(i, u, d, far);
      const bend = Math.acos(clamp(near.dx * far.dx + near.dz * far.dz, -1, 1));
      if (bend > 0.12) want = Math.min(want, Math.max(4.5, 15 - bend * 9) + Math.max(0, d - 12) * 0.55);
    }
    if (route.length < 45) want = Math.min(want, 5);
    if (Math.abs(turn) > 0.5) want = Math.min(want, 5);
    if (blockedAhead(car, 7 + speed * 0.9)) want = 0;
    want = Math.min(want, bAuto.cap);
  }
  if (speed < 0.5 && want > 0) bAuto.still += dt;
  else bAuto.still = Math.max(0, bAuto.still - dt);
  // how long it has stood because something is in its way (it runs down at the same pace once it moves)
  if (speed < 0.5 && want < 0.3) bAuto.jam += dt;
  else bAuto.jam = Math.max(0, bAuto.jam - dt);
  if (bAuto.still > 3) {
    bAuto.still = 0;
    bAuto.back = 1.4;
    bAuto.straight = false;
  }
  if (bAuto.back > 0) {
    bAuto.back -= dt;
    keys.KeyS = true;
    if (bAuto.straight) {
      // backing up to pull out round something: straight back along the road. With the wheel turned the other way
      // (below), 2.2 s of it took the tail 0.8 m off the tarmac, and twice in a row 5 m.
      const lean = clamp(wrapPi(Math.atan2(near.dx, near.dz) - car.h) * 2.2, -1, 1);
      touch.sx = Math.sign(lean) * Math.pow(Math.abs(lean), 2 / 3);
    } else touch.sx = -touch.sx;                                                // stuck: the wheel the other way, as in a turn in three
    return;
  }
  // to stand is to stand: the car creeps at 1.4 m/s with no pedal down, and crept into what it was waiting behind
  if (want < 0.3 && car.vf > 0.3) keys.KeyS = true;
  else if (want < 0.3 && car.vf > -0.3) keys.Space = true;
  else if (car.vf < want) keys.KeyW = true;
  else if (car.vf > want + 1.5) keys.KeyS = true;
}

// what the checks read and do (window.NEON.batam)
const BT = BATAM ? {
  map: BM, view: bView, cam: bCam, traffic: bTraffic, nav: bNav, far: bFar, home: bHome, chunks: bChunks, decks: bDecks,
  aerial: bAerial,                           // the picture from above (only the bigger build has one)
  heightOf: bBuildingHeight,                 // how high building i is drawn and stands, in metres
  busy: bBusy, busyAt: bBusyAt, live: bLive, day: bDay, // how busy the roads are (part 3k); busy.at: an instant in place of now, for the checks
  groundAt: bGroundAt, terrain: bTerrain, maskAt: bMaskAt, nearRoad: bNearRoad, onRoad: bOnRoad, findRoute: bFindRoute, settle: bSettle,
  big: bBig, places: bPlaces, placeSearch: bPlaceSearch, goTo: bGoTo, kerb: bKerb, kerbLoop: bKerbLoop,
  // buildings drawn back off the road (part 3d): what was looked at, and whether a wall pushes a circle at this spot
  setBacks: bSetBacks, setBackCfg: B_SETBACK,
  wallAt(x, z, r) {
    const i = bWallNear(x, z, r);
    return i < 0 ? null : { i, kind: BM.bKind[i], state: bSetBackDone ? bSetBackDone[i] : 0 };
  },
  // n points on the drawn roads, by length: [x, z, edge]
  sample(n, seed) {
    const m = BM;
    const rnd = seeded(seed || 1);
    let total = 0;
    for (let e = 0; e < m.ne; e++) total += m.eLen[e];
    const picks = [];
    for (let k = 0; k < n; k++) picks.push(rnd() * total);
    picks.sort((a, b) => a - b);
    const out = [];
    let sum = 0;
    let k = 0;
    for (let e = 0; e < m.ne && k < n; e++) {
      while (k < n && picks[k] <= sum + m.eLen[e]) {
        const p = bEdgePoint(e, picks[k] - sum, {});
        out.push([p.x, p.z, e]);
        k++;
      }
      sum += m.eLen[e];
    }
    return out;
  },
  edge(e) {
    const m = BM;
    return { cls: m.ef[e] & 7, oneway: !!(m.ef[e] & 8), bridge: !!(m.ef[e] & 16), half: m.eHalf[e], len: m.eLen[e], name: m.en[e] ? m.head.roadNames[m.en[e] - 1] : '' };
  },
  roadAt(x, z, reach) {
    const hit = {};
    if (!bNearRoad(x, z, reach || 30, 7, hit)) return null;
    return Object.assign(this.edge(hit.e), { e: hit.e, d: hit.d, s: hit.s });
  },
  teleport(x, z, h) {
    if (player.car) exitCar();
    bPlacePlayer(x, z, h || 0);
    bLift();
  },
  // sit the player in a fresh car on the road nearest (x, z), facing along it
  carAt(x, z, type) {
    const hit = {};
    if (!bSnapRoad(x, z, hit)) return null;
    if (player.car) exitCar();
    bEdgePoint(hit.e, hit.s, bEdgeAt);
    const off = BM.ef[hit.e] & 8 ? 0 : BM.eHalf[hit.e] * 0.5;
    const v = addVehicle(type || 'sedan', hit.x + bEdgeAt.dz * off, hit.z - bEdgeAt.dx * off, Math.atan2(bEdgeAt.dx, bEdgeAt.dz), null);
    bPlacePlayer(v.x, v.z, v.h);
    enterCar(v);
    bLift();
    return { x: v.x, z: v.z, h: v.h };
  },
  setRoute(x, z) {
    mission.blip = [x, z];
    bNav.target = null;
    bUpdateRoute();
    return { points: route.points.length, length: route.length };
  },
  // run the game `steps` steps with the driver at the wheel; a sample [x, z, heading, speed, route left] every `every` steps
  drive(steps, every) {
    const trace = [];
    for (let k = 0; k < steps; k++) {
      const car = player.car;
      if (!car || !mission.blip || state !== 'play') break;
      if (k % 6 === 0) bUpdateRoute();
      bAutopilot(car, STEP);
      update(STEP, STEP, false);
      if (every && k % every === every - 1) trace.push([+car.x.toFixed(2), +car.z.toFixed(2), +car.h.toFixed(3), +car.vf.toFixed(2), Math.round(route.length)]);
    }
    keys.KeyW = keys.KeyS = keys.Space = false;
    touch.sx = 0;
    const car = player.car;
    return { trace, arrived: !mission.blip, left: mission.blip ? route.length : 0, x: car ? car.x : player.x, z: car ? car.z : player.z, hp: car ? car.hp : -1, state, searches: bNav.searches };
  },
  auto: bAuto,
  // run the game `steps` steps as it stands, nobody at the wheel
  run(steps) {
    for (let k = 0; k < steps; k++) update(STEP, STEP, false);
  },
  hud(show) {
    $('hud').style.visibility = show ? '' : 'hidden';
  },
  // where each landmark's model stands (cx, cz: the middle of its main part) and where to look at it from
  landmarks: bLandmarkReport, marks: bMarks, solids: bSolids,
} : null;

function bStart() {
  CROWD.traffic = B_BUSY_BASE.traffic.slice();
  CROWD.parked = [9, 6];
  CROWD.walkers = B_BUSY_BASE.walkers.slice();
  bFarBuild();
  bSetRange();
  for (const id of ['money', 'stars', 'evade', 'timer']) {
    const el = $(id);
    if (el) el.style.display = 'none';
  }
  $('btn-restart').textContent = 'Restart at the ferry terminal';
  $('btn-restart').onclick = () => {
    state = 'paused';
    bResetSession();
    resume();
    hint('Back at the Batam Centre ferry terminal.', 5);
  };
  $('bigmap').style.pointerEvents = 'auto';
  $('bigmap').classList.add('batam');
  $('bigmap-canvas').addEventListener('click', bMapClick);
  const legend = document.querySelector('#bigmap .legend');
  if (legend) legend.style.display = 'none';      // the eight landmarks head the list of places instead
  bPlacePanel();
  document.title = 'Neon Coast \u00b7 Batam';
  const tag = document.querySelector('#title .tag');
  if (tag) tag.textContent = 'Batam at full size, from OpenStreetMap: every road of the island, the coast and eight landmarks. Drive it by car or motorbike, on the left. The map only for now: no jobs, no police.';
  bRenderSettings();
}

if (BATAM) {
  VEHICLE_TYPES.bike = B_BIKE;
  HORN_HZ.bike = 523;
  buildCar = function (type, colorHex) {
    return type === 'bike' ? bBuildBike(colorHex) : bBuildCarCity(type, colorHex);
  };
  laneFollow = bLaneFollow;
  snapLane = bSnapLane;
  spawnTraffic = bSpawnTraffic;
  spawnWalker = bSpawnWalker;
  updatePed = bUpdatePed;
  rehome = bRehome;
  blockCorner = function (b, k) {
    return b.pts[k];
  };
  updateRoute = bUpdateRoute;
  drawMap = bDrawMap;
  drawBigMap = bDrawBigMap;
  toggleBigMap = bToggleBigMap;
  updateHud = bHud;
  updateCamera = bUpdateCamera;
  resetSession = bResetSession;
  respawn = bRespawn;
  renderSettings = bRenderSettings;
  startGame = bStartGame;
  update = bUpdate;
  // none of the city's jobs and nothing to pick up on this map; its police rules run here as they are (part 3j)
  cabDuty = dispatch = anotherJob = offerMission = interact = startRide = addPickup = function () {};
  save.mission = 1;                 // in memory only: a car here can be wrecked like anywhere
}
