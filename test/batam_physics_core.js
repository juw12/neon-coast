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
  out[type] = o;
}
console.log(JSON.stringify(out));
