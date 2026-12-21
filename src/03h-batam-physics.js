// =====================================================================
// NEON COAST - part 3h: Batam, the way a car and a motorbike really move. Only runs with #batam.
// The vehicle the player drives is a single-track ("bicycle") model in SI units: mass, wheelbase, where the
// weight sits, an engine with a torque curve and gears, tyres that grip by slip angle up to a limit that the
// load on them and the road surface set, weight moving to the front under the brakes, air drag, rolling
// resistance, the slope of the ground it stands on, and 9.81 m/s2 when it leaves the ground.
// Figures: sedan = a 1.5 litre small saloon (79 kW, 140 N m, 2.55 m wheelbase, about 1,100 kg kerb),
// motorbike = a 125 cc underbone (7.4 kW, 9.3 N m, 1.235 m, about 105 kg kerb); sources in the README.
// The others have a real counterpart each as well (mass, wheelbase, torque, power, and where the maker fits one
// the speed limiter): taxi = the same saloon with a fare in it, van = a 2.5 litre diesel van (86 kW, 294 N m,
// 2.985 m), pickup = a 2.4 litre diesel double cab (110 kW, 400 N m, 3.085 m), muscle = a 5 litre V8 coupe
// (331 kW, 529 N m, 2.72 m, limited to 249 km/h), sports = a 3 litre rear-engined coupe (283 kW, 450 N m,
// 2.45 m), police = a 4.6 litre V8 patrol saloon (186 kW, 403 N m, 2.911 m, limited to 208 km/h). What no data
// sheet gives (gear ratios, drag area, tyre grip, what the engine has to spin up) is set so that the 0-100 km/h
// time and the top speed come out as the maker's; test/batam_physics.py holds each to 15%. The city keeps its
// old model.
// Everything above the line "the game around it" is plain arithmetic and also runs outside a browser.
// =====================================================================
const B_G = 9.81;
const B_DRIVER_KG = 75;                // kg: a car with nobody in it weighs this much less
const B_PHYS = { on: true, sub: 1 / 240, wall: true, pad: false };
const B_TYRE = { B: 9, C: 1.45, slide: 0.8, spin: 0.85, abs: 0.95, absRear: 0.7 };
// m kg with the driver, L wheelbase, fw share of the weight on the front axle, hc height of the centre of mass,
// drive axle, tq N m at rt rpm, tk how fast the torque falls off away from rt, red line, gears, fd final drive,
// rw wheel radius, cda drag area m2, crr rolling resistance, mu tyre on dry tarmac, bf share of the brakes in front,
// lock the most the front wheel turns (rad), k how far past the tyres' limit a full turn of the wheel asks,
// rider: how hard whoever sits on it steers against a turn the bars did not ask for (rad per rad/s),
// lim: the speed at which the maker's limiter cuts the engine (m/s), where the real car has one,
// tc: the share of the driven tyres' grip the traction control lets the engine use (0.85; 1 = launch control),
// sh: how long a change of gear takes (s),
// rs: how much more sharply the rear tyres answer a slip angle than the front ones (1 = the same). A road car
//     is set up so that its tail follows its nose; one with a heavy nose and a lot of torque at the back needs
//     wider rear tyres for that, or the tail slowly overtakes it at speed
const B_SPECS = {
  sedan: { m: 1180, L: 2.55, fw: 0.6, hc: 0.55, drive: 'f', tq: 140, rt: 4200, tk: 0.55, red: 6300, gears: [3.55, 1.9, 1.31, 0.97, 0.78], fd: 4.06, rw: 0.3, cda: 0.72, crr: 0.012, mu: 1, bf: 0.68 },
  taxi: { m: 1250, L: 2.55, fw: 0.6, hc: 0.56, drive: 'f', tq: 140, rt: 4200, tk: 0.55, red: 6300, gears: [3.55, 1.9, 1.31, 0.97, 0.78], fd: 4.06, rw: 0.3, cda: 0.7, crr: 0.011, mu: 1, bf: 0.68 },
  van: { m: 2000, L: 2.985, fw: 0.55, hc: 0.8, drive: 'r', tq: 294, rt: 2000, tk: 0.38, red: 4400, gears: [4.31, 2.33, 1.44, 1, 0.79], fd: 3.7, rw: 0.33, cda: 1.28, crr: 0.012, mu: 0.9, bf: 0.66 },
  pickup: { m: 2175, L: 3.085, fw: 0.56, hc: 0.72, drive: 'r', tq: 400, rt: 1800, tk: 0.288, red: 4400, gears: [4.78, 2.42, 1.44, 1, 0.78, 0.63], fd: 3.9, rw: 0.37, cda: 1.2, crr: 0.012, mu: 0.9, bf: 0.66 },
  muscle: { m: 1755, L: 2.72, fw: 0.54, hc: 0.52, drive: 'r', tq: 529, rt: 4600, tk: 0.537, red: 7400, gears: [3.24, 2.1, 1.42, 1, 0.81, 0.62], fd: 3.55, rw: 0.345, cda: 0.8, crr: 0.012, mu: 1.12, bf: 0.66, spin: 0.0012, tc: 0.96, sh: 0.25, rs: 1.15, lim: 249 / 3.6 },
  sports: { m: 1580, L: 2.45, fw: 0.38, hc: 0.45, drive: 'r', tq: 450, rt: 3500, tk: 0.14, red: 7400, gears: [3.91, 2.29, 1.65, 1.3, 1.08, 0.88, 0.62], fd: 3.44, rw: 0.34, cda: 0.6, crr: 0.012, mu: 1.2, bf: 0.6, spin: 0.0012, tc: 1, sh: 0.2 },
  police: { m: 1965, L: 2.911, fw: 0.55, hc: 0.56, drive: 'r', tq: 403, rt: 4000, tk: 1.5, red: 5600, gears: [2.84, 1.55, 1, 0.7], fd: 3.55, rw: 0.345, cda: 0.82, crr: 0.012, mu: 1, bf: 0.66, lim: 208 / 3.6 },
  bike: { m: 175, L: 1.235, fw: 0.47, hc: 0.6, drive: 'r', tq: 9.3, rt: 4000, tk: 0.05, red: 9000, gears: [2.5, 1.55, 1.15, 0.923], fd: 8.375, rw: 0.29, cda: 0.52, crr: 0.015, mu: 1, bf: 0.6, spin: 0.0006, rider: 2 },
};
for (const key in B_SPECS) {
  const c = B_SPECS[key];
  c.a = c.L * (1 - c.fw);           // centre of mass to the front axle
  c.b = c.L * c.fw;                 // and to the rear axle
  c.iz = c.m * c.a * c.b;           // turning inertia
  c.lock = c.lock || 0.6;
  c.k = c.k || 1.1;
  c.spin = c.spin || 0.0025;
  c.sh = c.sh || 0.45;              // how long a change of gear takes (0.3 s of it with no drive)
  c.idle = 900;
  c.launch = Math.min(c.rt, 2600);  // the clutch slips up to here when pulling away
}

function bPhysNew() {
  return { u: 0, v: 0, r: 0, ax: 0, ay: 0, gN: B_G, gear: 0, shift: 0, rpm: 900, d: 0, spin: false, lock: false, sr: 0, lean: 0, wet: 0, g: 0, fresh: true };
}
// the most the front wheel is turned at this speed: a full turn of the wheel asks a little more than the tyres hold
function bSteerMax(c, u, mu) {
  return Math.min(c.lock, Math.atan((c.k * mu * B_G * c.L) / Math.max(1, u * u)));
}
// One step. s: the state above (u forwards, v to the left, r turning left, all in the car's own frame).
// inp: thr -1..1 (the pedal: forwards, or the brake and then backwards), steer -1..1 (left is +), hand, boost.
// env: mu (the surface, 1 = dry tarmac), crr (what the surface adds to the rolling resistance),
//      gf, gl (gravity along the car and to its left, m/s2), air (the wheels are off the ground).
function bPhysCore(s, c, inp, env, dt) {
  const m = c.m;
  const mu = c.mu * env.mu;
  const gN = Math.max(0, s.gN);
  const u = s.u;
  let v = s.v;
  let r = s.r;
  let d = inp.steer * bSteerMax(c, u, mu);
  if (c.rider && Math.abs(u) > 3 && !env.air) {
    // Somebody sits on a motorbike and keeps it pointing the way it is asked to go: when it starts to turn
    // faster or slower than the bars ask for (the tail stepping out under the brakes), the rider steers
    // against it. It is still only the tyres that move the bike.
    const asked = Math.max(-1, Math.min(1, (u * Math.tan(d)) / c.L / ((0.9 * mu * B_G) / Math.abs(u)))) * ((0.9 * mu * B_G) / Math.abs(u));
    d += Math.max(-0.3, Math.min(0.3, c.rider * (asked - r) * Math.sign(u)));
  }
  s.d = d;
  const dragK = (0.6 * c.cda) / m;                 // half the density of air (1.2 kg/m3) times the drag area
  if (env.air || gN <= 0) {
    const sp = Math.hypot(u, v);
    s.u = u - dragK * sp * u * dt + v * r * dt;
    s.v = v - dragK * sp * v * dt - u * r * dt;
    s.r = r * Math.exp(-0.4 * dt);
    s.ax = s.ay = s.sr = 0;
    s.spin = s.lock = false;
    return;
  }
  // the pedals
  let drive = 0;
  let brake = 0;
  let rev = false;
  if (inp.thr > 0) {
    if (u < -0.5) brake = inp.thr;
    else drive = inp.thr;
  } else if (inp.thr < 0) {
    if (u > 0.5) brake = -inp.thr;
    else {
      drive = -inp.thr;
      rev = true;
    }
  }
  // the gearbox: up at the red line, down when the gear below would not be near it
  const wheel = (Math.abs(u) / c.rw) * c.fd * 9.5493;
  if (s.shift > 0) s.shift -= dt;
  let gear = s.gear;
  if (rev) {
    gear = -1;
  } else {
    if (gear < 0) gear = 0;
    if (s.shift <= 0) {
      if (gear < c.gears.length - 1 && wheel * c.gears[gear] > c.red * 0.97) {
        gear++;
        s.shift = c.sh;
      } else if (gear > 0 && wheel * c.gears[gear - 1] < c.red * (drive > 0.5 ? 0.8 : 0.5)) {
        gear--;
        s.shift = 0.3;
      }
    }
  }
  s.gear = gear;
  const ratio = gear < 0 ? c.gears[0] * 0.95 : c.gears[gear];
  const rpm = Math.max(drive > 0 ? c.launch : c.idle, wheel * ratio);
  s.rpm = rpm;
  let Fd = 0;
  if (drive > 0 && s.shift <= 0.15 && rpm < c.red && !(c.lim && Math.abs(u) >= c.lim)) {
    const x = (rpm - c.rt) / c.rt;
    // 0.9: what the gearbox and the axle lose. While the car gains speed the engine also has to spin itself
    // and the wheels up, which counts for most in a low gear (the usual mass factor for a car,
    // 1.04 + 0.0025 x the overall ratio squared; a small motorbike engine has far less to spin).
    const spinUp = 0.04 + c.spin * ratio * c.fd * ratio * c.fd;
    Fd = ((c.tq * Math.max(0.3, 1 - c.tk * x * x) * ratio * c.fd * 0.9) / c.rw) * drive * (inp.boost ? 1.35 : 1);
    Fd = Math.max(0, Fd - spinUp * m * Math.abs(s.ax)) * (rev ? -1 : 1);
  } else if (drive === 0 && Math.abs(u) > 2) {
    Fd = (-Math.sign(u) * m * 0.45 * ratio) / c.gears[0];      // the engine holds the car back, most in a low gear
  }
  // the load on each axle: it moves to the front under the brakes and to the back under power
  let Fzf = m * (gN * c.fw - (s.ax * c.hc) / c.L);
  let Fzr = m * (gN * (1 - c.fw) + (s.ax * c.hc) / c.L);
  if (Fzf < 0) {
    Fzr += Fzf;
    Fzf = 0;
  }
  if (Fzr < 0) {
    Fzf += Fzr;
    Fzr = 0;
  }
  const capF = mu * Fzf;
  const capR = mu * Fzr;
  const cd = Math.cos(d);
  const sd = Math.sin(d);
  const vyf = v + c.a * r;
  const vyr = v - c.b * r;
  const af = -Math.atan2(-u * sd + vyf * cd, Math.max(1.5, Math.abs(u * cd + vyf * sd)));
  const ar = -Math.atan2(vyr, Math.max(1.5, Math.abs(u)));
  const shapeF = Math.sin(B_TYRE.C * Math.atan(B_TYRE.B * af));
  const shapeR = Math.sin(B_TYRE.C * Math.atan(B_TYRE.B * (c.rs || 1) * ar));
  // traction control, as cars have had for years: the engine is held back to what the driven tyres can
  // still take forwards once they have done their share of the cornering
  const shapeD = c.drive === 'f' ? shapeF : shapeR;
  const room = (c.drive === 'f' ? capF : capR) * (c.tc || B_TYRE.spin) * Math.sqrt(Math.max(0.04, 1 - shapeD * shapeD));
  s.spin = drive > 0 && Math.abs(Fd) > room;
  if (s.spin) Fd = Math.sign(Fd) * room;
  let Fxf = c.drive === 'f' ? Fd : 0;
  let Fxr = c.drive === 'f' ? 0 : Fd;
  // The brakes stop short of locking a wheel, so the car still steers, and the rear ones are held further
  // back so that the tail keeps enough grip sideways to follow the front on a road that slopes to one side.
  // A wheel only brakes along the way it rolls: a tyre that is moving sideways has that grip left to slide on.
  const rollF = Math.hypot(u, vyf) > 0.5 ? Math.abs(u * cd + vyf * sd) / Math.hypot(u, vyf) : 1;
  const rollR = Math.hypot(u, vyr) > 0.5 ? Math.abs(u) / Math.hypot(u, vyr) : 1;
  const Bf = Math.min(brake * c.bf * m * B_G * 1.2, capF * B_TYRE.abs) * rollF;
  const Br = inp.hand ? 0 : Math.min(brake * (1 - c.bf) * m * B_G * 1.2, capR * B_TYRE.absRear) * rollR;
  const kf = capF > 0 ? Math.min(1, (Math.abs(Fxf) + Bf) / capF) : 1;
  const kr = capR > 0 ? Math.min(1, (Math.abs(Fxr) + Br) / capR) : 1;
  // sideways: what is left of each tyre's grip, by its slip angle
  const Fyf = capF * Math.sqrt(1 - kf * kf) * shapeF;
  let Fyr = 0;
  let held = 0;
  s.lock = false;
  if (inp.hand) {
    // the handbrake locks the rear wheels: they slide, against the way they move over the road
    const sp = Math.hypot(u, vyr);
    const F = capR * B_TYRE.slide;
    if (sp > 0.3) {
      Fxr = (-F * u) / sp;
      Fyr = (-F * vyr) / sp;
      s.lock = sp > 2;
    } else {
      Fxr = 0;
      held = F;
    }
  } else {
    Fyr = capR * Math.sqrt(1 - kr * kr) * shapeR;
  }
  s.sr = Math.abs(vyr);
  const FX = Fxf * cd - Fyf * sd + Fxr - 0.6 * c.cda * u * Math.abs(u);
  const FY = Fyf * cd + Fxf * sd + Fyr;
  const MZ = c.a * (Fyf * cd + Fxf * sd) - c.b * Fyr;
  let un = u + (FX / m + env.gf + v * r) * dt;
  // the brakes and the rolling resistance take speed off, and can hold the car where it stands
  const hold = ((Bf + Br + held) / m + (c.crr + env.crr) * gN) * dt;
  un = Math.abs(un) <= hold ? 0 : un - Math.sign(un) * hold;
  const coast = v + (env.gl - u * r) * dt;             // sideways without the tyres
  v = coast + (FY / m) * dt;
  r += (MZ / c.iz) * dt;
  // at a crawl the tyres do not slip: the car goes where its wheels point. (By its speed over the ground, not
  // along itself: a car sliding sideways is not at a crawl. And the tyres never take more speed off sideways
  // in a step than their grip allows, so no slide ends faster than friction can end it.)
  const k = Math.min(1, Math.max(0, (Math.hypot(un, v) - 1.5) / 3));
  if (k < 1) {
    const rk = (un * Math.tan(d)) / c.L;
    const w = k === 0 ? 1 : Math.min(1, (1 - k) * 30 * dt);
    r += (rk - r) * w;
    v += (rk * c.b - v) * w;
    const most = mu * gN * dt;
    v = coast + Math.max(-most, Math.min(most, v - coast));
  }
  const ease = Math.min(1, dt / 0.08);
  s.ax += ((un - u) / dt - s.v * s.r - env.gf - s.ax) * ease;
  s.ay += (FY / m - s.ay) * ease;
  s.u = un;
  s.v = v;
  s.r = r;
}

// ---------- the game around it ----------
const bUpdateVehicleCity = updateVehicle;
const bInp = { thr: 0, steer: 0, hand: false, boost: false };
const bEnv = { mu: 1, crr: 0, gf: 0, gl: 0, air: false };
// traffic keeps the old model, held to what its real counterpart can do: metres per second squared and top speed
const bTrafficT = {};
function bTrafficType(v) {
  let t = bTrafficT[v.type];
  if (!t) {
    const c = B_SPECS[v.type];
    const first = (c.tq * c.gears[0] * c.fd * 0.9) / c.rw / c.m / (1.04 + c.spin * c.gears[0] * c.fd * c.gears[0] * c.fd);
    t = bTrafficT[v.type] = Object.assign(Object.create(v.t), { acc: Math.min(v.t.acc, first), brake: 1.1 * B_G * c.mu });
  }
  return t;
}
// a patrol car (part 3j) pulls away as its real counterpart does in first gear, where the city's cruiser has 20 m/s2.
// Its brakes stay the city's 30 m/s2: the rules that keep a cruiser from ramming at one and two stars and from
// running the player down on foot (PURSUIT_BRAKE, FOOT_GAP in 02-entities.js) are worked out on them.
function bCopType(v) {
  let t = bTrafficT.cop;
  if (!t) {
    const c = B_SPECS[v.type];
    const first = (c.tq * c.gears[0] * c.fd * 0.9) / c.rw / c.m / (1.04 + (c.spin || 0) * c.gears[0] * c.fd * c.gears[0] * c.fd);
    t = bTrafficT.cop = Object.assign(Object.create(v.t), { acc: Math.min(v.t.acc, first) });
  }
  return t;
}
// the car went into the water: it is gone, its driver is back on the nearest road
function bSunk(v) {
  const mine = player.car === v;
  if (mine) exitCar();
  removeVehicle(v);
  if (!mine) return;
  bRespawn();
  hint('The ' + (v.type === 'bike' ? 'motorbike' : 'car') + ' is in the water. You swam back to the road.', 6);
}
// for the driver of the checks: is this car on the model, and how far its front wheels turn at this speed
function bSteerOf(v) {
  return B_PHYS.on && B_SPECS[v.type] ? bSteerMax(B_SPECS[v.type], v.vf, B_SPECS[v.type].mu) : 0;
}
function bUpdateVehicle(v, dt) {
  if (!B_PHYS.on || !B_SPECS[v.type]) return bUpdateVehicleCity(v, dt);
  if (v.driver !== 'player' || v.dead || dt <= 0) {
    v.p = null;
    if (v.driver !== 'ai' && v.driver !== 'cop') return bUpdateVehicleCity(v, dt);
    const t = v.t;
    v.t = v.driver === 'cop' ? bCopType(v) : bTrafficType(v);
    bUpdateVehicleCity(v, dt);
    v.t = t;
    return;
  }
  const t = v.t;
  const c = B_SPECS[v.type];
  let fx = Math.sin(v.h);
  let fz = Math.cos(v.h);
  if (!v.p) v.p = bPhysNew();
  const p = v.p;
  // what happened to the car since the last step (a crash, a blast) is in its speed over the ground
  p.u = v.vx * fx + v.vz * fz;
  p.v = v.vx * fz - v.vz * fx;

  let throttle = 0;
  let steer = 0;
  let handbrake = false;
  if (state === 'play') {
    throttle = (keys.KeyW || keys.ArrowUp ? 1 : 0) - (keys.KeyS || keys.ArrowDown ? 1 : 0);
    steer = clamp((keys.KeyA || keys.ArrowLeft ? 1 : 0) - (keys.KeyD || keys.ArrowRight ? 1 : 0) - stickSteer(touch.sx), -1, 1);
    handbrake = !!keys.Space;
    if (touch.on && keys.ShiftLeft && throttle === 0) throttle = 1;
  }
  if (v.hp <= 0) throttle = 0;
  if (v.crashT > 0) v.crashT -= dt;
  if (v.shoved > 0) v.shoved -= dt;
  if (v.stun > 0) v.stun -= dt;
  const boost = nitroBurn(v, throttle, dt);
  v.steer += clamp(steer - v.steer, -dt * 5, dt * 5);
  v.thr = throttle;

  // the ground under the four corners: how steep it is along the car and across it
  const reach = c.L / 2;
  const side = t.wid * 0.4;
  // (B_PHYS.pad, for the checks: a level tarmac pad with nothing standing on it, because no car park in
  // Batam is wide enough to find the most a car corners)
  const pad = B_PHYS.pad;
  const yF = pad ? 0 : bGroundAt(v.x + fx * reach, v.z + fz * reach);
  const yB = pad ? 0 : bGroundAt(v.x - fx * reach, v.z - fz * reach);
  const yL = pad ? 0 : bGroundAt(v.x + fz * side, v.z - fx * side);
  const yR = pad ? 0 : bGroundAt(v.x - fz * side, v.z + fx * side);
  const g0 = pad ? p.g : (yF + yB) / 2;
  const along = clamp((yF - yB) / (2 * reach), -0.7, 0.7);
  const across = clamp((yL - yR) / (2 * side), -0.7, 0.7);
  const road = pad || bOnRoad(v.x, v.z, 0);
  const wet = !road && bMaskAt(v.x, v.z) !== 1 && !bOnRoad(v.x, v.z, 2.5);

  // up and down: the car follows the ground until the ground falls away faster than the car can fall
  // (a step up of a metre in one sixtieth of a second is not a slope: the car is set on it, not thrown)
  const climb = (p.u * along + p.v * across) / Math.sqrt(1 + along * along + across * across);
  if (p.fresh || g0 - p.g > 1) {
    p.g = g0;
    p.fresh = false;
    if (!v.air) v.vy = climb;
  }
  const before = p.g + v.y;
  const fall = v.vy - B_G * dt;
  const free = before + fall * dt;
  let push = 0;                       // what the ground does to the car, m/s2 upwards
  if (wet) {
    p.wet += dt;
    v.air = false;
    v.vy = 0;
    v.y = Math.max(-1.5, v.y - 0.55 * dt);
    if (p.wet === dt && Math.hypot(v.vx, v.vz) > 3) {
      sfx.thud(0.4);
      for (let k = 0; k < 14; k++) puff(v.x + rand(-1.5, 1.5), 0.3, v.z + rand(-1.5, 1.5), rand(-3, 3), rand(2, 6), rand(-3, 3), 0.8, 0.75, 0.85, 0.95, -4);
    }
  } else if (free <= g0) {
    const was = v.air;
    const hard = climb - fall;                       // how fast the car and the ground met
    v.vy = climb;                                    // on the ground it rises and falls with the slope it is on
    v.y = 0;
    push = clamp((v.vy - fall) / dt, 0, 3 * B_G);
    if (was) {
      v.air = false;
      landCar(v, Math.hypot(v.vx, v.vz));
      v.vy = climb;
      if (hard > 7) impact(v, hard * 0.7);
      push = B_G;
    }
    p.wet = 0;
  } else {
    v.y = free - g0;
    v.vy = fall;
    if (!v.air && v.y > 0.12) {       // further than the springs reach: the wheels are off the road
      v.air = true;
      v.airT = 0;
      v.jump = null;
    }
    if (v.air) v.airT += dt;
    p.wet = 0;
  }
  p.g = g0;
  p.gN += (push - p.gN) * Math.min(1, dt / 0.12);

  // the surface: tarmac, or grass and earth beside it
  bEnv.mu = road ? 1 : 0.5;
  bEnv.crr = road ? 0 : 0.06;
  const slope = Math.sqrt(1 + along * along + across * across);
  bEnv.gf = (-B_G * along) / slope;
  bEnv.gl = (-B_G * across) / slope;
  bEnv.air = v.air || wet;
  bInp.thr = wet ? 0 : throttle;
  bInp.steer = v.steer;
  bInp.hand = handbrake;
  bInp.boost = boost;

  const n = Math.max(1, Math.ceil(dt / B_PHYS.sub - 1e-6));
  const h = dt / n;
  const spun = v.spin;
  for (let k = 0; k < n; k++) {
    bPhysCore(p, c, bInp, bEnv, h);
    if (wet) {
      const drag = Math.exp(-2.2 * h);
      p.u *= drag;
      p.v *= drag;
      p.r *= drag;
    }
    v.h += (p.r + spun) * h;
    fx = Math.sin(v.h);
    fz = Math.cos(v.h);
    v.x += (p.u * fx + p.v * fz) * h;
    v.z += (p.u * fz - p.v * fx) * h;
  }
  v.spin *= Math.exp(-(v.air ? 0.6 : 3.2) * dt);
  v.vf = p.u;
  v.vx = p.u * fx + p.v * fz;
  v.vz = p.u * fz - p.v * fx;
  v.slip = bEnv.air ? 0 : Math.max(p.sr > 1.2 ? p.sr * 2.5 : 0, p.spin && Math.abs(p.u) < 12 ? 6 : 0, p.lock ? 7 : 0);
  v.sliding = handbrake && !v.air && p.sr > 2 && p.u > DRIFT.speed;
  v.grip = t.grip;

  // buildings: the car is two circles, front and rear. The sea is not a wall for a car somebody drives.
  const rx = -fz;
  const rz = fx;
  B_PHYS.wall = false;
  for (const end of [1, -1]) {
    const off = t.len * 0.3 * end;
    const cx = v.x + fx * off;
    const cz = v.z + fz * off;
    pushOut(cx, cz, t.wid * 0.56, tmpHit);
    if (!tmpHit.hit) continue;
    const px = tmpHit.x - cx;
    const pz = tmpHit.z - cz;
    const len = Math.hypot(px, pz) || 1;
    v.x += px;
    v.z += pz;
    v.h -= clamp(((px * rx + pz * rz) / off) * 0.5, -0.1, 0.1);
    const vn = (v.vx * px + v.vz * pz) / len;
    if (vn < 0) {
      // the wall takes the speed into it (a little comes back) and rubs off some of the speed along it
      const tx = -pz / len;
      const tz = px / len;
      const vt = v.vx * tx + v.vz * tz;
      const rub = Math.sign(vt) * Math.min(Math.abs(vt), -vn * 0.4);
      v.vx -= (px / len) * vn * 1.15 + tx * rub;
      v.vz -= (pz / len) * vn * 1.15 + tz * rub;
      p.r *= 0.5;
      impact(v, -vn);
    }
  }
  B_PHYS.wall = true;
  if (p.wet > 3.2) {
    if (trial.active) {
      player.car = null; // raceStep restarts instead of writing a free-roam respawn
      return;
    }
    bSunk(v);
    return;
  }

  // damage states: smoke, fire, explosion (as in the city)
  v.smokeT -= dt;
  if (v.hp < 45 && v.smokeT <= 0) {
    v.smokeT = 0.08;
    const hot = v.hp <= 0;
    puff(v.x + fx * t.len * 0.35, 1, v.z + fz * t.len * 0.35, rand(-0.5, 0.5), rand(2, 4), rand(-0.5, 0.5), hot ? 0.7 : 1.1, hot ? 1 : 0.3, hot ? 0.5 : 0.3, hot ? 0.1 : 0.32, -1);
  }
  if (v.hp <= 0) {
    v.burn += dt;
    if (state === 'play') hint('Your car is on fire! Get out: [F]', 0.6);
    if (v.burn > FUSE_DRIVER) explode(v);
  }
  if (v.slip > 5 && Math.abs(p.u) > 4 && Math.random() < 0.5) {
    puff(v.x - fx * t.len * 0.3, 0.2, v.z - fz * t.len * 0.3, 0, 0.6, 0, 0.6, 0.22, 0.22, 0.24, -0.5);
  }

  v.mesh.position.set(v.x, v.y, v.z);
  v.mesh.rotation.y = v.h;
  v.tilt += ((v.air ? clamp(-Math.atan2(v.vy, Math.max(8, Math.abs(p.u))) * 0.8, -0.45, 0.45) : 0) - v.tilt) * Math.min(1, dt * 12);
  v.mesh.rotation.x = v.tilt;
  const ud = v.mesh.userData;
  // weight: a car rolls about 4 degrees for each g of cornering and dips about 1.5 under the brakes;
  // a motorbike leans until gravity and the turn balance, atan(v2 / (R g))
  const ease = Math.min(1, dt * 7);
  const turnG = v.air ? 0 : (p.u * p.r) / B_G;
  v.roll += (clamp(turnG * 0.07, -0.1, 0.1) - v.roll) * ease;
  v.pitch += (clamp((-p.ax / B_G) * 0.03, -0.035, 0.06) - v.pitch) * ease;
  p.lean += (clamp(Math.atan(turnG), -0.87, 0.87) - p.lean) * Math.min(1, dt / 0.15);
  ud.shell.rotation.z = v.roll;
  ud.shell.rotation.x = v.pitch;
  ud.wheels[0].rotation.y = ud.wheels[1].rotation.y = p.d;
  rollRunningGear(v, dt);
}

if (BATAM) {
  updateVehicle = bUpdateVehicle;
  bWaterWall = () => B_PHYS.wall;
  const bPushOutMap = pushOut;
  pushOut = function (x, z, r, out) {
    if (!B_PHYS.pad) return bPushOutMap(x, z, r, out);
    out.x = x;                        // the pad of the checks: nothing stands on it, for either model
    out.z = z;
    out.hit = false;
  };
  for (const key in B_SPECS) {
    if (!VEHICLE_TYPES[key]) continue;
    VEHICLE_TYPES[key].mass = B_SPECS[key].m / B_SPECS.sedan.m;   // a van shoves a motorbike aside, not the other way round
    VEHICLE_TYPES[key].loose = (B_SPECS[key].m - B_DRIVER_KG) / B_SPECS[key].m;   // and a parked car is its driver lighter, not half
  }
  // what the checks read and do
  BT.phys = {
    cfg: B_PHYS, specs: B_SPECS, tyre: B_TYRE, g: B_G, core: bPhysCore, fresh: bPhysNew, steerMax: bSteerMax,
    // take every other vehicle and everybody on foot off the map, and keep it so. (Until the police came to this map
    // walkers kept joining near houses; a car under test ran one down, which now brings a star and a patrol car
    // onto the ground the car is measured on.)
    clear() {
      bTraffic.on = false;
      bTraffic.people = false;
      for (const v of vehicles.slice()) {
        if (v !== player.car) removeVehicle(v);
      }
      for (const ped of peds) scene.remove(ped.mesh);
      peds.length = 0;
    },
    inside(x, z) {
      return bBuildingAt(x, z) >= 0;
    },
    // the player's car as it stands (lean: what the picture of it shows)
    read() {
      const v = player.car;
      if (!v) return { car: false, x: player.x, z: player.z, state, mask: bMaskAt(player.x, player.z), road: bOnRoad(player.x, player.z, 2.5) };
      const p = v.p || {};
      return { car: true, x: v.x, z: v.z, h: v.h, y: v.y, vy: v.vy, air: v.air, speed: Math.hypot(v.vx, v.vz), vf: v.vf, hp: v.hp, ground: bGroundAt(v.x, v.z),
        lean: -v.mesh.userData.shell.rotation.z, gear: p.gear || 0, rpm: p.rpm || 0, state, model: !!v.p, mask: bMaskAt(v.x, v.z) };
    },
    // set the car down: place, heading, speed along itself, height above the ground
    put(x, z, h, speed, y) {
      const v = player.car;
      if (!v) return false;
      Object.assign(v, { x, z, h, vx: Math.sin(h) * speed, vz: Math.cos(h) * speed, vf: speed, y: y || 0, vy: 0, air: y > 0, airT: 0, jump: null, spin: 0, steer: 0, hp: v.t.hp, burn: 0, tilt: 0 });
      v.p = null;
      bLift();
      return true;
    },
    // The crash check: a vehicle of `kind` with nobody in it stands `gap` m ahead of the player's car, which runs
    // into it with no pedal. Returns the speed of both along that line in the step before they touch and after it.
    crash(kind, gap) {
      const v = player.car;
      if (!v) return null;
      const fx = Math.sin(v.h);
      const fz = Math.cos(v.h);
      const o = addVehicle(kind, v.x + fx * gap, v.z + fz * gap, v.h, null);
      for (let k = 0; k < 600; k++) {
        const before = v.vx * fx + v.vz * fz;
        const hp = v.hp;
        update(STEP, STEP, false);
        if (Math.hypot(o.vx, o.vz) > 0.05) {
          return { t: (k + 1) * STEP, before, mine: v.vx * fx + v.vz * fz, other: o.vx * fx + o.vz * fz, mMine: B_SPECS[v.type].m, mOther: B_SPECS[kind].m - B_DRIVER_KG,
            hurtMine: hp - v.hp, hurtOther: o.t.hp - o.hp };
        }
      }
      return null;
    },
    // Run the game `steps` steps with the keys held. held: w s a d space as 0/1; steer -1..1 through the thumb
    // stick instead of a/d; hold: a speed the pedal keeps (m/s); above / below: stop once the speed along the car
    // has passed it; stop: stop once the speed over the ground is down to it; loop [x, z, len]: a stretch of road used over and over, the car is set back to its start
    // each time it reaches the end. Returns the time, the way gone, how often the speed rose, and a sample
    // [t, x, z, h, speed, vf, y, vy, air, hp, lean, mask] every `every` steps.
    run(steps, held, every) {
      const trace = [];
      let dist = 0;
      let rose = 0;
      let k = 0;
      let last = player.car ? Math.hypot(player.car.vx, player.car.vz) : 0;
      for (; k < steps; k++) {
        const v = player.car;
        if (!v || state !== 'play') break;
        if (held.above !== undefined && v.vf >= held.above) break;
        if (held.below !== undefined && v.vf <= held.below) break;
        if (held.stop !== undefined && Math.hypot(v.vx, v.vz) <= held.stop) break;
        keys.KeyW = held.hold !== undefined ? v.vf < held.hold : !!held.w;
        keys.KeyS = !!held.s;
        keys.KeyA = !!held.a;
        keys.KeyD = !!held.d;
        keys.Space = !!held.space;
        touch.sx = held.steer ? -Math.sign(held.steer) * Math.pow(Math.abs(held.steer), 2 / 3) : 0;
        update(STEP, STEP, false);
        const speed = Math.hypot(v.vx, v.vz);
        dist += speed * STEP;
        if (speed > last + 1e-6) rose++;
        last = speed;
        if (held.loop) {
          const fx = Math.sin(v.h);
          const fz = Math.cos(v.h);
          const s = (v.x - held.loop[0]) * fx + (v.z - held.loop[1]) * fz;
          if (s > held.loop[2]) {
            v.x = held.loop[0] + fx * (s - held.loop[2]);
            v.z = held.loop[1] + fz * (s - held.loop[2]);
            if (v.p) v.p.fresh = true;
          }
        }
        if (every && k % every === every - 1) {
          trace.push([+((k + 1) * STEP).toFixed(4), +v.x.toFixed(3), +v.z.toFixed(3), +v.h.toFixed(4), +speed.toFixed(3), +v.vf.toFixed(3), +v.y.toFixed(3), +v.vy.toFixed(3), v.air ? 1 : 0, +v.hp.toFixed(1),
            +(-v.mesh.userData.shell.rotation.z).toFixed(4), bMaskAt(v.x, v.z)]);
        }
      }
      keys.KeyW = keys.KeyS = keys.KeyA = keys.KeyD = keys.Space = false;
      touch.sx = 0;
      const v = player.car;
      return { t: k * STEP, dist, rose, trace, vf: v ? v.vf : 0, speed: v ? Math.hypot(v.vx, v.vz) : 0, car: !!v };
    },
  };
}
