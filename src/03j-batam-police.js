// =====================================================================
// Batam, part 7: the police
// =====================================================================
// The rules are the city's, unchanged (03-systems.js): what counts as a crime and how many points it is, the
// five stars, the patrol cars per star, who shoots when, the helicopter from four stars, the arrest of a
// player who stands still next to a cruiser, the getaway pay. What is Batam's own is the road: a cruiser
// here follows the real road graph to the player, by the shortest way a car may drive (one-way roads are
// kept), and the arrest ends at the nearest real police station, the hospital at the nearest real hospital,
// both from OpenStreetMap (tools/batam_import.py).

const B_HUNT_REACH = 1500;     // m of road from the player the police know their way over
const B_HUNT_EVERY = 0.5;      // s between two looks at where the player is
const B_CHASE = [38, 36, 32, 28, 24, 18, 13, 10];   // m/s of a cruiser in pursuit, by road class (traffic: 16 down to 5)
const B_CALL_PACE = 1.6;       // a patrol car on a call, against the traffic's pace on that road
const B_TURN_GAIN = 40;        // m the way back must be shorter before a cruiser turns round on the road
const B_TURN_NODE = 25;        // m a turn round at a junction counts for
const B_COP_FROM = 85;         // m: a patrol car joins no nearer than this and
const B_COP_TO = 215;          // no further away (the city's numbers)
const B_SIGHT_WAIT = 25;       // s: until a patrol car has had the player in sight the clock that loses them waits, this long at most

// the way to the player: metres of road from every junction within reach
const bHunt = { e: -1, s: 0, x: 0, z: 0, stamp: 1, t: 0, dist: null, mark: null, hd: [], hn: [], nodes: 0, floods: 0 };
function bHuntAt(node) {
  return bHunt.mark && bHunt.mark[node] === bHunt.stamp ? bHunt.dist[node] : Infinity;
}
function bHuntOff() {
  bHunt.e = -1;
  bHunt.stamp++;
  bHunt.nodes = 0;
}
function bHuntFlood() {
  const m = BM;
  const h = bHunt;
  if (!h.dist) {
    h.dist = new Float64Array(m.nn);
    h.mark = new Uint32Array(m.nn);
  }
  const [px, pz] = focus();
  const hit = {};
  h.stamp++;
  h.nodes = 0;
  h.floods++;
  if (!bNearRoad(px, pz, 150, 7, hit)) {
    h.e = -1;                       // far from any road: the cruisers head straight for the player
    return;
  }
  Object.assign(h, { e: hit.e, s: hit.s, x: hit.x, z: hit.z });
  const hd = h.hd;
  const hn = h.hn;
  hd.length = hn.length = 0;
  const push = (node, d) => {
    if (d > B_HUNT_REACH || (h.mark[node] === h.stamp && h.dist[node] <= d)) return;
    if (h.mark[node] !== h.stamp) h.nodes++;
    h.mark[node] = h.stamp;
    h.dist[node] = d;
    let i = hd.length;
    hd.push(d);
    hn.push(node);
    while (i > 0) {
      const up = (i - 1) >> 1;
      if (hd[up] <= d) break;
      hd[i] = hd[up];
      hn[i] = hn[up];
      i = up;
    }
    hd[i] = d;
    hn[i] = node;
  };
  push(m.ea[hit.e], hit.s);                                      // from its A end the player is hit.s metres on
  if (!(m.ef[hit.e] & 8)) push(m.eb[hit.e], m.eLen[hit.e] - hit.s);
  while (hd.length) {
    const d = hd[0];
    const node = hn[0];
    const lastD = hd.pop();
    const lastN = hn.pop();
    const n = hd.length;
    if (n) {
      let i = 0;
      for (;;) {
        let kid = i * 2 + 1;
        if (kid >= n) break;
        if (kid + 1 < n && hd[kid + 1] < hd[kid]) kid++;
        if (hd[kid] >= lastD) break;
        hd[i] = hd[kid];
        hn[i] = hn[kid];
        i = kid;
      }
      hd[i] = lastD;
      hn[i] = lastN;
    }
    if (d > h.dist[node]) continue;                              // a shorter way here was found since
    for (let k = m.incStart[node]; k < m.incStart[node + 1]; k++) {
      const c = m.inc[k] >> 1;
      const atB = m.inc[k] & 1;
      if ((m.ef[c] & 8) && !atB) continue;                       // a one-way that leaves this junction: nobody arrives over it
      push(atB ? m.ea[c] : m.eb[c], d + m.eLen[c]);
    }
  }
}
// metres of road from the spot s on edge e to the player, driving on (fwd) or back; Infinity: no way within reach
function bHuntFrom(e, s, fwd) {
  const m = BM;
  const h = bHunt;
  if (h.e < 0) return Infinity;
  if (fwd) return e === h.e && h.s >= s ? h.s - s : m.eLen[e] - s + bHuntAt(m.eb[e]);
  if (m.ef[e] & 8) return Infinity;
  return e === h.e && h.s <= s ? s - h.s : s + bHuntAt(m.ea[e]);
}
// the edge a cruiser takes at the end of edge e (value as bPickNext): the one with the shortest way on
function bPickChase(e, fwd) {
  const m = BM;
  const h = bHunt;
  const node = fwd ? m.eb[e] : m.ea[e];
  let best = -1;
  let bestCost = Infinity;
  for (let k = m.incStart[node]; k < m.incStart[node + 1]; k++) {
    const c = m.inc[k] >> 1;
    const atB = m.inc[k] & 1;
    if ((m.ef[c] & 8) && atB) continue;                          // not against a one-way
    let cost = c === h.e ? (atB ? m.eLen[c] - h.s : h.s) : m.eLen[c] + bHuntAt(atB ? m.ea[c] : m.eb[c]);
    if (c === e) cost += B_TURN_NODE;
    if (cost < bestCost) {
      bestCost = cost;
      best = m.inc[k];
    }
  }
  if (best >= 0) return best;
  // no way known from here: the road whose far end is nearest the player, as the crow flies
  const [px, pz] = focus();
  for (let k = m.incStart[node]; k < m.incStart[node + 1]; k++) {
    const c = m.inc[k] >> 1;
    const atB = m.inc[k] & 1;
    if (c === e || ((m.ef[c] & 8) && atB)) continue;
    const i = atB ? m.eo[c] : m.eo[c + 1] - 1;
    const cost = Math.hypot(m.px[i] - px, m.pz[i] - pz);
    if (cost < bestCost) {
      bestCost = cost;
      best = m.inc[k];
    }
  }
  return best >= 0 ? best : bPickNext(e, fwd);
}
// what bLaneFollow is to the traffic, for a cruiser after the player: where to steer (a.cx, a.cz) and how fast (a.want)
function bChaseFollow(v) {
  const a = v.ai;
  const m = BM;
  const h = bHunt;
  const [px, pz] = focus();
  if (a.e === undefined || a.e < 0) {
    // no road under it: look for one once a second, and make for the player meanwhile
    if (a.e === undefined || gameClock - (a.snapAt || 0) > 1) {
      a.snapAt = gameClock;
      bSnapLane(v);
    }
    if (a.e < 0) {
      a.cx = px;
      a.cz = pz;
      a.want = 8;
      return;
    }
  }
  a.lost = false;
  let s = bProject(a.e, v.x, v.z);
  const dCur = bProj.d;
  if (m.ef[a.e] & 8) {
    if (!a.fwd) {
      a.fwd = true;
      a.ne = -1;
    }
  } else if (bHuntFrom(a.e, s, !a.fwd) + B_TURN_GAIN < bHuntFrom(a.e, s, a.fwd)) {
    a.fwd = !a.fwd;                 // the player is behind: round it goes
    a.ne = -1;
  }
  let remain = a.fwd ? m.eLen[a.e] - s : s;
  const speed = Math.abs(v.vf);
  if (remain < 16 + speed * 1.6 && (a.ne === -1 || a.neStamp !== h.stamp)) {
    a.ne = bPickChase(a.e, a.fwd);
    a.neStamp = h.stamp;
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
  const look = 6.5 + speed * 0.4;
  const here = bAhead(a, s, 0);
  const hx = here.dx;
  const hz = here.dz;
  const far = bAhead(a, s, look + 12);
  const bend = 1 - (hx * far.dx + hz * far.dz);
  const p = bAhead(a, s, look);
  const off = bLaneOffset(v, p.e);
  a.cx = p.x + p.dz * off;
  a.cz = p.z - p.dx * off;
  a.want = Math.max(6, B_CHASE[m.ef[a.e] & 7] * (1 - 0.6 * clamp(bend * 1.5, 0, 1)));
  if (Math.sin(v.h) * hx + Math.cos(v.h) * hz < 0) a.want = Math.min(a.want, 7);     // nose the wrong way: turn first
  // at the player's stretch of road, or at the end of a one-way with no way on: off the road and at the player
  if ((a.e === h.e && Math.abs(h.s - s) < look + 4) || (a.ne === -2 && remain < 3)) {
    a.cx = px;
    a.cz = pz;
    a.want = Math.min(a.want, 12);
  }
}
// Cruisers in pursuit keep off each other. In the city's drive each one brakes for the player's car alone: here the
// second of two ran into the back of the first at 15 to 20 m/s and shoved it into the player, or was knocked
// senseless and rolled on into him (measured at two stars, the traffic off: 3 chases of 12, 3.1 to 9.9 damage "from
// ramming" where the rule is that two stars do not ram). The one further from the player gives way: it comes up to
// the one in front no faster than it could stop behind it if that one braked with all it has, and stays B_COP_GAP m
// behind it. (The first form of the rule took the pace of the one in front as it was: when that one braked at its
// 30 m/s2 for a player's car that crawled round a bend, the one behind was 12 m back at 28 m/s, hit it at 15 and
// shoved it into the player. Measured: 1 chase of 30.)
const B_COP_GAP = 7;           // m between the centres of two cruisers, one behind the other (a cruiser is 4.6 m long)
const B_COP_LANE = 2.6;        // m to the side within which the one in front is in the way (a cruiser is 2 m wide)
const B_COP_BRAKE = 15;        // m/s2 of the 30 its brakes can do: what it plans with
function bCopGap(v, want) {
  const [px, pz] = focus();
  const fx = Math.sin(v.h);
  const fz = Math.cos(v.h);
  const mine = dist2(v.x, v.z, px, pz);
  for (const u of vehicles) {
    if (u === v || u.driver !== 'cop' || u.dead) continue;
    const dx = u.x - v.x;
    const dz = u.z - v.z;
    const ahead = dx * fx + dz * fz;
    if (ahead <= 0 || ahead > 80 || Math.abs(dz * fx - dx * fz) > B_COP_LANE) continue;
    if (dist2(u.x, u.z, px, pz) >= mine) continue;               // the nearer one goes first
    const pace = Math.max(0, u.vx * fx + u.vz * fz);
    // its own way to a stop at B_COP_BRAKE is no longer than the gap and the way the one in front needs at full brakes
    want = Math.min(want, Math.sqrt(pace * pace * B_COP_BRAKE / u.t.brake + 2 * B_COP_BRAKE * Math.max(0, ahead - B_COP_GAP)));
  }
  return want;
}
// A patrol car on a road near the player, on the left, nose the shorter way to the player. While the police are
// after the player it is the best of B_COP_PICKS places: 200 m off as the crow flies can be 900 m of road on a
// dual carriageway (measured at the start: one place in four over 490 m), and a car that far cannot be there
// before the wait for a first sight is over.
// Who drives on the island gives way. A driver that is about to cross the line of another (a turn across its
// lane, a pull out of a side road) slows and stops short of that line when the other has the way, and one that
// has the way still brakes for a vehicle that is already in its line and cannot stop. Who has the way: the
// player's car before everyone, a siren before the traffic, the bigger road before the smaller, who drives on
// before who turns. (The pass-line drive: a patrol car on a call turned across the lane 10 m in front of the car
// at 15 m/s. The player "drove into a police car": 1.3 points, one star. And the traffic among itself, counted
// within 150 m of the car over 16 drives: a motorbike at 14 m/s into a van turning across it, four or five
// times a drive; a bike of 45 health wrecked in one such hit burns and blows up beside whoever passes.)
const B_YIELD = {
  time: 4, near: 6,        // s it looks ahead, m from the other's line that count as out of its way
  brake: 12, ease: 5,      // m/s2 it knows it can stop with, m/s2 it slows with on the way to the line
  least: 0.8, margin: 2,   // m between its nose and the other's side: the least with which it still waits, and what it stops at when it has the room
  short: 1.5,              // m of its own way it stops short by
  reach: 90,               // m around it that it looks at
  patience: 7, go: 4       // s of standing after which it goes, and for how long: no queue waits for ever
};
const bCrossing = { ahead: 0, room: 0, then: 0 };
const bWay = { x: 0, z: 0 };
// where a vehicle is going: a driver's aim says a turn sooner than where the car points
function bHeading(v, out) {
  const a = v.ai;
  if (v.driver !== 'player' && a && a.cx !== undefined) {
    const hx = a.cx - v.x;
    const hz = a.cz - v.z;
    const aim = Math.hypot(hx, hz);
    if (aim >= 1) {
      out.x = hx / aim;
      out.z = hz / aim;
      return;
    }
  }
  const speed = Math.hypot(v.vx, v.vz);
  if (speed > 1) {
    out.x = v.vx / speed;
    out.z = v.vz / speed;
    return;
  }
  out.x = Math.sin(v.h);
  out.z = Math.cos(v.h);
}
// Is v about to cross the line that car drives along? 0 no; 1 yes, and v can still stop short of it;
// 2 yes, and v is in it already or too fast to stop: v drives on and clears it.
function bCross(v, car) {
  const speed = Math.hypot(car.vx, car.vz);
  if (speed < 3) return 0;                                      // the other stands or creeps: nobody to wait for
  const ux = car.vx / speed;
  const uz = car.vz / speed;
  const dx = v.x - car.x;
  const dz = v.z - car.z;
  const ahead = dx * ux + dz * uz;                              // m the other has to go until it is level
  if (ahead < 0 || ahead > speed * B_YIELD.time + 10) return 0;
  bHeading(v, bWay);
  const hx = bWay.x;
  const hz = bWay.z;
  if (Math.abs(ux * hx + uz * hz) > 0.7) return 0;              // the same way or the other way: each in its lane
  const side = dx * uz - dz * ux;                               // m it is from the other's line now
  const across = hx * uz - hz * ux;
  const own = Math.hypot(v.vx, v.vz);
  const then = side + across * Math.max(own, 4) * (ahead / speed);   // and when the other is level, if it drove on (standing: if it pulled away)
  if (Math.abs(then) > B_YIELD.near && side * then > 0) return 0;
  // the gap between its nose and the side of the other, and the road it needs to stop
  const nose = (v.t.len / 2) * Math.abs(Math.sin(v.h) * uz - Math.cos(v.h) * ux);
  const gap = Math.abs(side) - nose - car.t.wid / 2;
  const lean = Math.abs(across);
  bCrossing.ahead = ahead;
  bCrossing.then = then;
  bCrossing.room = (gap - B_YIELD.margin) / lean - B_YIELD.short;    // m of its own way left before it has to stand
  return gap - B_YIELD.least > ((own * own) / (2 * B_YIELD.brake) + 1) * lean ? 1 : 2;
}
function bSiren(v) {
  return v.driver === 'cop' && (v.call > 0 || wanted.stars > 0);
}
// does o go before v? Never both ways round, so two drivers do not wait for each other.
function bHasWay(o, v) {
  if (o === player.car) return true;
  if (v === player.car) return false;
  const so = bSiren(o);
  if (so !== bSiren(v)) return so;
  const a = o.ai;
  const b = v.ai;
  const ca = a.e >= 0 ? BM.ef[a.e] & 7 : 7;
  const cb = b.e >= 0 ? BM.ef[b.e] & 7 : 7;
  if (ca !== cb) return ca < cb;                                // the bigger road
  const ta = (a.bend || 0) > 0.12;
  const tb = (b.bend || 0) > 0.12;
  if (ta !== tb) return tb;                                     // who turns waits for who drives on
  return (a.side || 0) > (b.side || 0);                         // level: always the same one of the two
}
let bStep = 1 / 60;                                             // s of the last step, for the patience of a waiting driver
// the speed a driver in traffic may have now, with the others around it: Infinity when nobody is in its way
function bYield(v) {
  const a = v.ai;
  if (a.lost || a.e === undefined || a.e < 0) return Infinity;
  a.go = Math.max(0, (a.go || 0) - bStep);
  let cap = Infinity;
  // In the line of the player's car already: it clears it, whoever else is about. (Ten drives with the first
  // form of this rule: a driver that braked for a third stood across the lane, and the car ran into it.)
  const mine0 = player.car && player.car !== v ? bCross(v, player.car) : 0;
  if (mine0 === 2) {
    a.wait = 0;
    return cap;
  }
  if (mine0 === 1) {
    cap = Math.sqrt(2 * B_YIELD.ease * Math.max(0, bCrossing.room));
    if (v.driver === 'cop') bPolice.gaveWay = (bPolice.gaveWay || 0) + 1;                           // steps, for the checks
  } else if (player.car && player.car !== v && bCross(player.car, v) === 2 && Math.abs(bCrossing.then) <= B_YIELD.near) {
    // the player's car is across its line: it brakes for it
    cap = Math.sqrt(2 * B_YIELD.ease * Math.max(0, bCrossing.ahead - (player.car.t.len + v.t.len) / 2 - 2));
  }
  if (a.go <= 0) {
    for (const o of vehicles) {
      if (o === v || o === player.car || !o.driver || !o.ai) continue;
      const dx = o.x - v.x;
      const dz = o.z - v.z;
      if (dx * dx + dz * dz > B_YIELD.reach * B_YIELD.reach) continue;
      const mine = bCross(v, o);                                // it is about to cross the other's line
      if (mine === 1 && bHasWay(o, v)) {
        cap = Math.min(cap, Math.sqrt(2 * B_YIELD.ease * Math.max(0, bCrossing.room)));
        continue;
      }
      // the other is in its line and cannot stop: it brakes, unless each is in the line of the other and it goes first
      if (bCross(o, v) === 2 && Math.abs(bCrossing.then) <= B_YIELD.near && (mine !== 2 || bHasWay(o, v))) {
        const room = bCrossing.ahead - (o.t.len + v.t.len) / 2 - 2;
        cap = Math.min(cap, Math.sqrt(2 * B_YIELD.ease * Math.max(0, room)));
      }
    }
  }
  if (cap < 1.5) {
    a.wait = (a.wait || 0) + bStep;
    if (a.wait > B_YIELD.patience) {
      a.wait = 0;
      a.go = B_YIELD.go;
    }
  } else if (a.wait > 0) {
    a.wait = Math.max(0, a.wait - bStep * 2);
  }
  return cap;
}
const B_COP_PICKS = 6;
const bCopHit = {};
function bSpawnCop() {
  // a patrol car answering a call in a quiet town is traffic: with the traffic taken off the map (the checks do
  // that for a clear road) none sets out. Before this, one joined a top-speed run and the car under test ran into it.
  if (wanted.stars === 0 && !bTraffic.on) return null;
  const m = BM;
  const [px, pz] = focus();
  const hit = {};
  let best = null;
  let picks = 0;
  for (let tries = 0; tries < 24 && picks < (wanted.stars > 0 ? B_COP_PICKS : 1); tries++) {
    const ang = rand(0, Math.PI * 2);
    const d = rand(B_COP_FROM, B_COP_TO);
    if (!bNearRoad(px + Math.sin(ang) * d, pz + Math.cos(ang) * d, 70, 5, hit)) continue;
    const e = hit.e;
    bEdgePoint(e, hit.s, bEdgeAt);
    const on = bHuntFrom(e, hit.s, true);
    const back = bHuntFrom(e, hit.s, false);
    // while the police are after the player, a car with no way to him within reach is no use: the last tries take what there is
    if (wanted.stars > 0 && on === Infinity && back === Infinity && tries < 18) continue;
    let fwd = true;
    if (!(m.ef[e] & 8)) fwd = on === back ? (px - hit.x) * bEdgeAt.dx + (pz - hit.z) * bEdgeAt.dz >= 0 : on < back;
    const dx = fwd ? bEdgeAt.dx : -bEdgeAt.dx;
    const dz = fwd ? bEdgeAt.dz : -bEdgeAt.dz;
    const probe = { type: 'police', ai: { side: rand(-0.45, 0.45) } };
    const off = bLaneOffset(probe, e);
    const x = bEdgeAt.x + dz * off;
    const z = bEdgeAt.z - dx * off;
    const dist = Math.hypot(x - px, z - pz);
    if (dist < B_COP_FROM || dist > B_COP_TO || vehicleNear(x, z, 10)) continue;
    const way = Math.min(on, back);
    picks++;
    if (!best || way < best.way) best = { way, x, z, h: Math.atan2(dx, dz), side: probe.ai.side, e, fwd };
  }
  if (!best) return null;
  bPolice.joined = { d: Math.hypot(best.x - px, best.z - pz), way: best.way === Infinity ? -1 : best.way, picks };     // read by the checks
  const v = addVehicle('police', best.x, best.z, best.h, 'cop');
  Object.assign(v.ai, { side: best.side, pace: 1, e: best.e, fwd: best.fwd, ne: -1, lost: false });
  return v;
}
// a straight line to the player counts as a way only over dry ground: no cruiser sets off across a bay
const bClearLineMap = clearLine;
function bClearLine(x0, z0, x1, z1) {
  if (!bClearLineMap(x0, z0, x1, z1)) return false;
  const steps = Math.ceil(Math.hypot(x1 - x0, z1 - z0) / 6);
  for (let k = 1; k < steps; k++) {
    const x = lerp(x0, x1, k / steps);
    const z = lerp(z0, z1, k / steps);
    if (bMaskAt(x, z) !== 1 && !bOnRoad(x, z, 2.5)) return false;
  }
  return true;
}

// ---------- where an arrest and a hospital stay end ----------
function bStations() {
  return BM.head.pois.filter((row) => row[0] === 'police');
}
function bNearestPlace(kind, x, z) {
  let best = null;
  let bestD = Infinity;
  for (const row of BM.head.pois) {
    if (row[0] !== kind) continue;
    const d = Math.hypot(row[2] - x, row[3] - z);
    if (d < bestD) {
      bestD = d;
      best = row;
    }
  }
  return best ? { name: best[1], x: best[2], z: best[3], d: bestD } : null;
}
const bPolice = { shown: false, last: null, wait: 0 };
const bRespawnRoad = respawn;         // back on the nearest road: still what a car in the water does
function bRespawnPolice() {
  if (state !== 'dead') return bRespawnRoad();
  const busted = deadKind === 'busted';
  const fromX = player.x;
  const fromZ = player.z;
  const fee = Math.round(save.money * 0.1);
  addMoney(-fee);
  if (busted) player.ammo = Math.floor(player.ammo / 2);
  setWanted(0);
  wanted.pts = 0;
  const place = bNearestPlace(busted ? 'police' : 'hospital', fromX, fromZ);
  const hit = {};
  if (!place || !bSnapRoad(place.x, place.z, hit)) {
    bPolice.last = { busted, fee, place: null, x: player.x, z: player.z };
    return bRespawnRoad();
  }
  // on the kerb of the nearest road, on the side the building stands on, back to its door
  bEdgePoint(hit.e, hit.s, bEdgeAt);
  const side = (place.x - hit.x) * bEdgeAt.dz - (place.z - hit.z) * bEdgeAt.dx >= 0 ? 1 : -1;
  const half = BM.eHalf[hit.e];
  let x = hit.x + bEdgeAt.dz * (half + 1.4) * side;
  let z = hit.z - bEdgeAt.dx * (half + 1.4) * side;
  if (bBuildingAt(x, z) >= 0 || bMaskAt(x, z) !== 1) {
    x = hit.x;
    z = hit.z;
  }
  const h = Math.hypot(x - place.x, z - place.z) > 1 ? Math.atan2(x - place.x, z - place.z) : player.h;
  bPlacePlayer(x, z, h);
  const keep = bView.radius;
  bView.radius = 1;
  bSettle(x, z);
  bView.radius = keep;
  // a motorbike waits at the kerb, as after a resume: the car is where it was left
  const bx = hit.x + bEdgeAt.dz * (half + 0.8) * side - bEdgeAt.dx * 3;
  const bz = hit.z - bEdgeAt.dx * (half + 0.8) * side - bEdgeAt.dz * 3;
  if (!vehicleNear(bx, bz, 4) && bBuildingAt(bx, bz) < 0) addVehicle('bike', bx, bz, Math.atan2(bEdgeAt.dx, bEdgeAt.dz), null, '#c8102e');
  bLift();
  const moved = Math.hypot(x - fromX, z - fromZ);
  if (moved > 200) {
    for (let k = 0; k < 40; k++) bSpawnTraffic(22, 250, k % 4 === 0);
    for (let k = 0; k < 30; k++) bSpawnWalker(30, 150);
  }
  state = 'play';
  bPolice.last = { busted, fee, place: place.name, px: place.x, pz: place.z, x, z, moved, far: Math.hypot(x - place.x, z - place.z) };
  bJob.noBlip = -5;                 // the word about the next job waits until this one has been read
  hint((busted ? 'Released from ' : 'Patched up at ') + place.name + '.' + (fee ? '  -$' + fee : '') + '  The red motorbike at the kerb is yours.', 7);
}

// ---------- the stars, and the cruisers on the small map ----------
function bPoliceHud() {
  if (!bPolice.shown) {
    bPolice.shown = true;
    for (const id of ['stars', 'evade']) $(id).style.display = '';
  }
  $('stars').classList.toggle('idle', wanted.stars === 0);
  const flashing = wanted.stars > 0 && wanted.evade > 2 && Math.floor(performance.now() / 300) % 2 === 0;
  const starState = wanted.stars + (flashing ? 'f' : '');
  if (hudCache.stars !== starState) {
    hudCache.stars = starState;
    const els = $('stars').children;
    for (let k = 0; k < 5; k++) els[k].className = k < wanted.stars ? (flashing ? 'on dim' : 'on') : '';
  }
  const hiding = wanted.stars > 0 && wanted.evade > 0.4;
  $('evade').classList.toggle('show', hiding);
  if (hiding) $('evade-bar').style.width = Math.round(clamp(wanted.evade / evadeNeed(), 0, 1) * 100) + '%';
}
function bCopBlips(blip) {
  const red = Math.floor(performance.now() / 250) % 2 === 0;
  for (const v of vehicles) {
    if (v.driver === 'cop' && !v.dead && (wanted.stars > 0 || v.siren)) blip(v.x, v.z, red ? '#ff4d5e' : '#4d8dff', '', false);
  }
}

if (BATAM) {
  // a station OpenStreetMap has no name for is called what it is, with its ward
  for (const row of BM.head.pois) {
    if (row[0] !== 'police' || row[1]) continue;
    const ward = bDistrictAt(row[2], row[3]).split(' \u00b7 ')[0];
    row[1] = 'Police station' + (ward ? ', ' + ward : '');
  }
  spawnCop = bSpawnCop;
  // A bump with a car in traffic counts against the player when the player drove into it, as the city has it for
  // a police car. Here the traffic is thick and a car hit from behind while it waits has broken no law.
  bumpCrime = function (own, theirs) {
    return own >= theirs ? 0.3 : 0;
  };
  copGap = bCopGap;
  clearLine = bClearLine;
  respawn = bRespawnPolice;
  const bFollowTraffic = laneFollow;
  laneFollow = function (v, chase) {
    if (chase) return bChaseFollow(v);
    bFollowTraffic(v);
    if (v.driver === 'cop' && v.call > 0 && !v.ai.lost) v.ai.want *= B_CALL_PACE;     // on a call: siren on, past the traffic's pace
    const cap = bYield(v);
    if (cap < v.ai.want) {
      v.ai.want = cap;
      bTraffic.gaveWay++;                                                             // steps, for the checks
    }
  };
  const bUpdateJobs = update;
  update = function (dt, realDt, shown) {
    bStep = dt;
    bUpdateJobs(dt, realDt, shown);
    if (state === 'play' && !bigMap.open) {
      if (wanted.stars > 0) {
        bHunt.t -= dt;
        if (bHunt.t <= 0) {
          bHunt.t = B_HUNT_EVERY;
          bHuntFlood();
        }
      } else if (bHunt.e >= 0 || bHunt.t > 0) {
        bHunt.t = 0;                // nobody is after the player: the way to him is forgotten
        bHuntOff();
      }
      // A cruiser here pulls away like a real car and has 85 to 215 m to come: at one star the city's ten seconds
      // out of sight would be over before it arrives, and standing still would lose it. So the clock starts at first sight.
      if (wanted.stars === 0) bPolice.wait = 0;
      else if (wanted.seenT === 0 && bPolice.wait < B_SIGHT_WAIT) {
        bPolice.wait += dt;
        wanted.evade = 0;
      }
      updateWanted(dt);
      if ((frameNo & 31) === 0) {
        const [fx, fz] = focus();
        for (const v of vehicles.slice()) {
          if (v.driver === 'cop' && v.ai.lost && wanted.stars === 0 && dist2(v.x, v.z, fx, fz) > 70 * 70) removeVehicle(v);
        }
      }
    }
    if (shown && state !== 'title') bPoliceHud();
  };
  const bStartJobs = bStart;
  bStart = function () {
    bStartJobs();
    const tag = document.querySelector('#title .tag');
    if (tag) tag.textContent = tag.textContent.replace('No police yet.', 'The police are out too.');   // no longer: one more line and the signed-in title is too tall for 1280 x 720
  };
  // for the checks (test/batam_police.py)
  BT.police = {
    hunt: bHunt, flood: bHuntFlood, at: bHuntAt, from: bHuntFrom, spawn: bSpawnCop, stations: bStations, nearest: bNearestPlace, info: bPolice,
    // the next call for a patrol car in a quiet town is due now (the game draws 35 to 70 s between two)
    due() {
      wanted.callT = 0;
    },
    cfg: { sightWait: B_SIGHT_WAIT, reach: B_HUNT_REACH, every: B_HUNT_EVERY, chase: B_CHASE, from: B_COP_FROM, to: B_COP_TO, picks: B_COP_PICKS, gap: B_COP_GAP, perStar: COPS_PER_STAR, starPts: STAR_PTS },
    state() {
      return {
        stars: wanted.stars, pts: wanted.pts, evade: wanted.evade, need: evadeNeed(), bust: wanted.bust, seenT: wanted.seenT, peak: wanted.peak,
        money: save.money, ammo: player.ammo, hp: player.hp, state, x: player.car ? player.car.x : player.x, z: player.car ? player.car.z : player.z,
        took: { ram: wanted.took.ram, shot: wanted.took.shot }, wait: bPolice.wait, heli: heli.on, hint: $('hint').textContent,
        last: bPolice.last, starsShown: document.querySelectorAll('#stars i.on').length, starsIdle: $('stars').classList.contains('idle'),
        starsSeen: getComputedStyle($('stars')).display !== 'none', evadeShown: $('evade').classList.contains('show'),
      };
    },
    // every patrol car: where it is, how fast, whether it is on tarmac (off: m past the edge of the nearest road),
    // the metres of road it has left to the player
    cops() {
      const [px, pz] = focus();
      return vehicles.filter((v) => v.driver === 'cop' && !v.dead).map((v) => {
        const a = v.ai;
        const way = a.e >= 0 ? bHuntFrom(a.e, bProject(a.e, v.x, v.z), a.fwd) : Infinity;
        return {
          x: v.x, z: v.z, h: v.h, vf: v.vf, e: a.e === undefined ? -1 : a.e, fwd: !!a.fwd, direct: !!a.direct, siren: v.siren, call: v.call,
          d: Math.hypot(v.x - px, v.z - pz), way: way === Infinity ? -1 : way, road: bOnRoad(v.x, v.z, 1.5), wet: bMaskAt(v.x, v.z) !== 1 && !bOnRoad(v.x, v.z, 2.5),
          inside: bBuildingAt(v.x, v.z) >= 0, off: bNearRoad(v.x, v.z, 80, 7, bCopHit) ? Math.max(0, bCopHit.d - BM.eHalf[bCopHit.e]) : 80,
        };
      });
    },
    // the game run on by `steps` steps (it stops when the player is down, unless `through`); every `every` steps a row:
    // clock, stars, seconds out of sight, state, and for each patrol car [metres off, on tarmac, in the water, inside a building, m/s, sees the player]
    run(steps, every, through) {
      const rows = [];
      for (let k = 0; k < steps; k++) {
        if (state !== 'play' && !(through && state === 'dead')) break;
        update(STEP, STEP, false);
        if (!every || k % every !== every - 1) continue;
        const [px, pz] = focus();
        rows.push([+gameClock.toFixed(2), wanted.stars, +wanted.evade.toFixed(2), state, vehicles.filter((v) => v.driver === 'cop' && !v.dead).map((v) => [
          +Math.hypot(v.x - px, v.z - pz).toFixed(1), bOnRoad(v.x, v.z, 1.5) ? 1 : 0, bMaskAt(v.x, v.z) !== 1 && !bOnRoad(v.x, v.z, 2.5) ? 1 : 0,
          bBuildingAt(v.x, v.z) >= 0 ? 1 : 0, +v.vf.toFixed(1), v.ai.direct ? 1 : 0])]);
      }
      return rows;
    },
    // a patrol car set on the road, on the left, `from` to `to` metres of road from the player (the way a car may drive)
    spawnOnWay(from, to) {
      const m = BM;
      bHuntFlood();
      const picks = [];
      for (let e = 0; e < m.ne; e++) {
        if ((m.ef[e] & 7) > 5 || m.eLen[e] < 30) continue;
        const s = m.eLen[e] / 2;
        const way = Math.min(bHuntFrom(e, s, true), bHuntFrom(e, s, false));
        if (way >= from && way <= to) picks.push([e, s, way]);
      }
      if (!picks.length) return null;
      const [e, s, way] = picks[Math.floor(Math.random() * picks.length)];
      const fwd = bHuntFrom(e, s, true) <= bHuntFrom(e, s, false);
      bEdgePoint(e, s, bEdgeAt);
      const dx = fwd ? bEdgeAt.dx : -bEdgeAt.dx;
      const dz = fwd ? bEdgeAt.dz : -bEdgeAt.dz;
      const probe = { type: 'police', ai: { side: 0 } };
      const off = bLaneOffset(probe, e);
      const v = addVehicle('police', bEdgeAt.x + dz * off, bEdgeAt.z - dx * off, Math.atan2(dx, dz), 'cop');
      Object.assign(v.ai, { side: 0, pace: 1, e, fwd, ne: -1, lost: false });
      return { x: v.x, z: v.z, way, e, picks: picks.length };
    },
  };
}
