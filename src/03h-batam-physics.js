// =====================================================================
// NEON COAST - part 3h: Batam, the way a car and a motorbike really move. Only runs with #batam.
// The vehicle the player drives is a single-track ("bicycle") model in SI units: mass, wheelbase, where the
// weight sits, an engine with a torque curve and gears, tyres that grip by slip angle up to a limit that the
// load on them and the road surface set, weight moving to the front under the brakes, air drag, rolling
// resistance, the slope of the ground it stands on, and 9.81 m/s2 when it leaves the ground.
// Figures: sedan = a 1.5 litre small saloon (79 kW, 140 N m, 2.55 m wheelbase, about 1,100 kg kerb),
// motorbike = a 125 cc underbone (7.4 kW, 9.3 N m, 1.235 m, about 105 kg kerb); sources in the README.
// The other cars are scaled from those by class, not taken from a data sheet. The city keeps its old model.
// Everything above the line "the game around it" is plain arithmetic and also runs outside a browser.
// =====================================================================
const B_G = 9.81;
const B_PHYS = { on: true, sub: 1 / 240, wall: true };
const B_TYRE = { B: 9, C: 1.45, slide: 0.8, spin: 0.85, abs: 0.95 };
// m kg with the driver, L wheelbase, fw share of the weight on the front axle, hc height of the centre of mass,
// drive axle, tq N m at rt rpm, tk how fast the torque falls off away from rt, red line, gears, fd final drive,
// rw wheel radius, cda drag area m2, crr rolling resistance, mu tyre on dry tarmac, bf share of the brakes in front,
// lock the most the front wheel turns (rad), k how far past the tyres' limit a full turn of the wheel asks
const B_SPECS = {
  sedan: { m: 1180, L: 2.55, fw: 0.6, hc: 0.55, drive: 'f', tq: 140, rt: 4200, tk: 0.55, red: 6300, gears: [3.55, 1.9, 1.31, 0.97, 0.78], fd: 4.06, rw: 0.3, cda: 0.72, crr: 0.012, mu: 1, bf: 0.68 },
  taxi: { m: 1250, L: 2.55, fw: 0.6, hc: 0.56, drive: 'f', tq: 140, rt: 4200, tk: 0.55, red: 6300, gears: [3.55, 1.9, 1.31, 0.97, 0.78], fd: 4.06, rw: 0.3, cda: 0.7, crr: 0.011, mu: 1, bf: 0.68 },
  van: { m: 1750, L: 2.75, fw: 0.55, hc: 0.75, drive: 'r', tq: 190, rt: 3600, tk: 0.5, red: 5600, gears: [3.9, 2.1, 1.4, 1, 0.8], fd: 4.3, rw: 0.32, cda: 1.15, crr: 0.012, mu: 0.9, bf: 0.66 },
  pickup: { m: 1900, L: 3, fw: 0.56, hc: 0.72, drive: 'r', tq: 340, rt: 2200, tk: 0.35, red: 4500, gears: [4.3, 2.3, 1.45, 1, 0.75], fd: 3.7, rw: 0.37, cda: 1.1, crr: 0.012, mu: 0.9, bf: 0.66 },
  muscle: { m: 1700, L: 2.75, fw: 0.54, hc: 0.52, drive: 'r', tq: 520, rt: 4200, tk: 0.4, red: 6500, gears: [3, 1.9, 1.35, 1, 0.75], fd: 3.4, rw: 0.34, cda: 0.75, crr: 0.012, mu: 1, bf: 0.66 },
  sports: { m: 1450, L: 2.6, fw: 0.44, hc: 0.45, drive: 'r', tq: 480, rt: 5000, tk: 0.3, red: 8000, gears: [3.2, 2.1, 1.5, 1.15, 0.92, 0.75], fd: 3.7, rw: 0.33, cda: 0.62, crr: 0.012, mu: 1.15, bf: 0.62 },
  police: { m: 1750, L: 2.85, fw: 0.55, hc: 0.55, drive: 'r', tq: 400, rt: 4000, tk: 0.4, red: 6200, gears: [3.2, 1.9, 1.3, 1, 0.75], fd: 3.5, rw: 0.33, cda: 0.75, crr: 0.012, mu: 1, bf: 0.66 },
  bike: { m: 175, L: 1.235, fw: 0.47, hc: 0.6, drive: 'r', tq: 9.3, rt: 4000, tk: 0.05, red: 9000, gears: [2.5, 1.55, 1.15, 0.923], fd: 8.375, rw: 0.29, cda: 0.52, crr: 0.015, mu: 1, bf: 0.6, spin: 0.0006 },
};
for (const key in B_SPECS) {
  const c = B_SPECS[key];
  c.a = c.L * (1 - c.fw);           // centre of mass to the front axle
  c.b = c.L * c.fw;                 // and to the rear axle
  c.iz = c.m * c.a * c.b;           // turning inertia
  c.lock = c.lock || 0.6;
  c.k = c.k || 1.1;
  c.spin = c.spin || 0.0025;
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
  const d = inp.steer * bSteerMax(c, u, mu);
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
        s.shift = 0.45;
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
  if (drive > 0 && s.shift <= 0.15 && rpm < c.red) {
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
  const shapeR = Math.sin(B_TYRE.C * Math.atan(B_TYRE.B * ar));
  // traction control, as cars have had for years: the engine is held back to what the driven tyres can
  // still take forwards once they have done their share of the cornering
  const shapeD = c.drive === 'f' ? shapeF : shapeR;
  const room = (c.drive === 'f' ? capF : capR) * B_TYRE.spin * Math.sqrt(Math.max(0.04, 1 - shapeD * shapeD));
  s.spin = drive > 0 && Math.abs(Fd) > room;
  if (s.spin) Fd = Math.sign(Fd) * room;
  let Fxf = c.drive === 'f' ? Fd : 0;
  let Fxr = c.drive === 'f' ? 0 : Fd;
  // the brakes stop short of locking a wheel, so the car still steers
  const Bf = Math.min(brake * c.bf * m * B_G * 1.2, capF * B_TYRE.abs);
  const Br = inp.hand ? 0 : Math.min(brake * (1 - c.bf) * m * B_G * 1.2, capR * B_TYRE.abs);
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
  v += (FY / m + env.gl - u * r) * dt;
  r += (MZ / c.iz) * dt;
  // at a crawl the tyres do not slip: the car goes where its wheels point
  const k = Math.min(1, Math.max(0, (Math.abs(un) - 1.5) / 3));
  if (k < 1) {
    const rk = (un * Math.tan(d)) / c.L;
    const w = k === 0 ? 1 : Math.min(1, (1 - k) * 30 * dt);
    r += (rk - r) * w;
    v += (rk * c.b - v) * w;
  }
  const ease = Math.min(1, dt / 0.08);
  s.ax += ((un - u) / dt - s.v * s.r - env.gf - s.ax) * ease;
  s.ay += (FY / m - s.ay) * ease;
  s.u = un;
  s.v = v;
  s.r = r;
}
