// node test/batam_physics_core.js : the arithmetic of src/03h-batam-physics.js, outside a browser
const fs = require('fs');
const path = require('path');
const text = fs.readFileSync(path.join(__dirname, '..', 'src', '03h-batam-physics.js'), 'utf8');
const core = text.split('// ---------- the game around it ----------')[0];
const api = new Function(core + '; return { B_G, B_SPECS, bPhysNew, bPhysCore, bSteerMax };')();
const { B_G, B_SPECS, bPhysNew, bPhysCore } = api;
const DT = 1 / 240;
const flat = { mu: 1, crr: 0, gf: 0, gl: 0, air: false };
function run(type, seconds, input, env, start, each) {
  const s = Object.assign(bPhysNew(), start || {});
  const c = B_SPECS[type];
  let x = 0;
  let y = 0;
  let h = 0;
  for (let t = 0; t < seconds; t += DT) {
    const inp = typeof input === 'function' ? input(s, t, x) : input;
    bPhysCore(s, c, inp, env || flat, DT);
    h += s.r * DT;
    x += (s.u * Math.cos(h) - s.v * Math.sin(h)) * DT;
    y += (s.u * Math.sin(h) + s.v * Math.cos(h)) * DT;
    if (each && each(s, t, x, y, h) === false) break;
  }
  return { s, x, y, h };
}
const out = {};
const wrong = [];
for (const type of Object.keys(B_SPECS)) {
  const o = {};
  // 0-100 km/h and the top speed
  let t100 = null;
  let t60 = null;
  const acc = run(type, 150, { thr: 1, steer: 0 }, flat, null, (s, t) => {
    if (t60 === null && s.u >= 60 / 3.6) t60 = t;
    if (t100 === null && s.u >= 100 / 3.6) t100 = t;
  });
  o.t60 = t60 && +t60.toFixed(2);
  o.t100 = t100 && +t100.toFixed(2);
  o.top = +(acc.s.u * 3.6).toFixed(1);
  // 100-0 km/h (the bike from its top speed if that is lower)
  const v0 = Math.min(100 / 3.6, acc.s.u);
  const br = run(type, 12, { thr: -1, steer: 0 }, flat, { u: v0, gear: 2 }, (s) => s.u > 0.01);
  o.brakeFrom = +(v0 * 3.6).toFixed(1);
  o.brake = +br.x.toFixed(2);
  // the most it corners: the wheel turned in slowly at 60 km/h held by the pedal, the highest sideways g on the way
  let peak = 0;
  run(type, 30, (s, t) => ({ thr: s.u < 60 / 3.6 ? 0.6 : 0, steer: Math.min(1, t / 20) }), flat, { u: 60 / 3.6, gear: 1 }, (s) => {
    peak = Math.max(peak, Math.abs(s.ay) / B_G);
  });
  o.latG = +peak.toFixed(3);
  // a 10% slope in neutral from rest: against g sin(theta) less the rolling resistance
  const th = Math.atan(0.1);
  const sl = run(type, 2, { thr: 0, steer: 0 }, { mu: 1, crr: 0, gf: B_G * Math.sin(th), gl: 0, air: false }, null);
  const c = B_SPECS[type];
  o.slopeA = +(sl.s.u / 2).toFixed(3);
  o.slopeLaw = +(B_G * Math.sin(th) - c.crr * B_G).toFixed(3);
  // the same slope with the handbrake on: it stays
  const hb = run(type, 3, { thr: 0, steer: 0, hand: true }, { mu: 1, crr: 0, gf: B_G * Math.sin(th), gl: 0, air: false }, null);
  o.slopeHeld = +hb.x.toFixed(4);
  // no pedal on the flat from 20 m/s: the speed only falls
  let rose = 0;
  let last = 20;
  run(type, 20, { thr: 0, steer: 0.3 }, flat, { u: 20, gear: 2 }, (s) => {
    const sp = Math.hypot(s.u, s.v);
    if (sp > last + 1e-9) rose++;
    last = sp;
  });
  o.speedRose = rose;
  // wet tarmac (0.6): braking takes longer by about 1 / 0.6
  const wet = run(type, 14, { thr: -1, steer: 0 }, { mu: 0.6, crr: 0, gf: 0, gl: 0, air: false }, { u: v0, gear: 2 }, (s) => s.u > 0.01);
  o.brakeWet = +wet.x.toFixed(2);
  // Nothing stops faster than its tyres, the air and the engine can stop it: the most speed over the ground
  // lost in any quarter of a second, against that limit, (a) under full brakes on a road that slopes 2% to
  // one side, where the car must also stay straight, (b) sliding sideways at 15 m/s with no pedal,
  // (c) the same with the handbrake on.
  const most = (start, input, env) => {
    let worst = 0;
    let turned = 0;
    let far = 0;
    const window = [];
    run(type, 12, input, env, start, (s, t, x, y, h) => {
      const sp = Math.hypot(s.u, s.v);
      window.push(sp);
      if (window.length > 60) {
        const lost = (window.shift() - sp) / (60 * DT);
        const limit = c.mu * env.mu * B_G + (0.6 * c.cda * sp * sp) / c.m + c.crr * B_G + 0.45;
        worst = Math.max(worst, lost / limit);
      }
      turned = Math.max(turned, Math.abs(h));
      far = Math.hypot(x, y);
      return sp > 0.05;
    });
    return { worst: +worst.toFixed(3), turned: +((turned * 180) / Math.PI).toFixed(1), far: +far.toFixed(2) };
  };
  const side = { mu: 1, crr: 0, gf: 0, gl: -B_G * 0.02, air: false };
  const camber = most({ u: v0, gear: 2 }, { thr: -1, steer: 0 }, side);
  o.brakeCamber = camber.far;
  o.brakeCamberTurned = camber.turned;
  const slide = most({ u: 0.2, v: 15 }, { thr: 0, steer: 0 }, flat);
  const slideHand = most({ u: 0.2, v: 15 }, { thr: 0, steer: 0, hand: true }, flat);
  o.slide = slide.far;
  o.slideHand = slideHand.far;
  o.stopsOverLimit = Math.max(camber.worst, slide.worst, slideHand.worst);     // 1 = as fast as the limit allows
  // The pedal flat for a minute with no hand on the wheel, on a road that slopes 2% to one side: it reaches its
  // top speed and still points the way it set off (the tail of a car must not overtake its nose at speed).
  let drift = 0;
  const flatOut = run(type, 60, { thr: 1, steer: 0 }, side, null, (s, t, x, y, h) => {
    drift = Math.max(drift, Math.abs(h));
  });
  o.flatOutTurned = +((drift * 180) / Math.PI).toFixed(1);
  o.flatOutEnd = +(flatOut.s.u * 3.6).toFixed(1);
  if (o.flatOutTurned > 10) wrong.push(`${type}: turned ${o.flatOutTurned} degrees in a minute flat out on a 2% side slope with no hand on the wheel`);
  if (o.brakeCamberTurned > 10) wrong.push(`${type}: turned ${o.brakeCamberTurned} degrees under full brakes on a 2% side slope`);
  if (o.stopsOverLimit > 1.02) wrong.push(`${type}: lost speed ${o.stopsOverLimit} times as fast as its tyres, the air and the engine allow`);
  if (o.speedRose) wrong.push(`${type}: the speed rose in ${o.speedRose} steps with no pedal`);
  out[type] = o;
}
console.log(JSON.stringify(out));
if (wrong.length) {
  console.error(wrong.join('\n'));
  process.exit(1);
}
