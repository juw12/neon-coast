// Afterglow: closed streets, one stock car. The rival is a visual, never a physics body.
// Centre lines from the HD map's ferry, mosque and port routes. Kept in world metres
// so an update to route planning cannot silently change an existing best time.
const circuits = BATAM ? [
  { id: 'batam-putri', name: 'Engku Putri Sprint', tag: 'Sprint', hour: 18.15, gold: 14, width: 7.4,
    path: [[3331.3,-4527.2],[3320.3,-4468.7],[3307.8,-4389.2],[3294.8,-4296.7],[3272.8,-4181.7],[3265.8,-4157.7]] },
  { id: 'batam-ferry', name: 'Ferry Lights', tag: 'Street', hour: 19.1, gold: 39, width: 3.5,
    path: [[3648,-4979.6],[3764.8,-4995.2],[3814.8,-5005.2],[3839.8,-4905.7],[3874.3,-4767.2],
           [3889.3,-4708.2],[3809.8,-4689.2],[3684.8,-4672.7],[3571.8,-4669.2]] },
  { id: 'batam-arc', name: 'Batam Centre Arc', tag: 'Curves', hour: 17.8, gold: 38, width: 7.4,
    path: [[3265.8,-4157.7],[3249.3,-4109.7],[3217.3,-4056.2],[3190.3,-4023.2],[3141.8,-3983.7],
           [3100.3,-3959.7],[2948.8,-3901.2],[2852.3,-3865.2],[2784.3,-3824.7],[2730.8,-3772.7],
           [2660.8,-3669.7],[2622.8,-3615.2]] },
] : [
  { id: 'sol', name: 'Sol Express', tag: 'Sprint', hour: 18.6, gold: 16,
    path: [[9,9],[9,8],[9,6],[9,4],[9,2],[9,1]] },
  { id: 'loop', name: 'Midnight Loop', tag: 'Circuit', hour: 22, gold: 39,
    path: [[7,7],[7,5],[7,4],[4,4],[4,7],[7,7]] },
  { id: 'switch', name: 'Violet Switch', tag: 'Technical', hour: 19.3, gold: 55,
    path: [[1,2],[3,2],[3,5],[6,5],[6,3],[8,3],[8,6],[8,9]] },
];
for (const c of circuits) {
  c.points = BATAM ? c.path : c.path.map(([x,z]) => [roadC(x), roadC(z)]);
  c.length = Math.round(c.points.slice(1).reduce((total, [x,z], i) =>
    total + Math.hypot(x - c.points[i][0], z - c.points[i][1]), 0));
}
const trial = { active: false, course: null, models: null, records: new Map() };
const recordKey = c => 'neon-coast-afterglow-v1-' + c.id;
function raceTime(t) {
  const cs = Math.round(t * 100);
  return Math.floor(cs / 6000) + ':' + ((cs % 6000) / 100).toFixed(2).padStart(5, '0');
}
const medal = (c,t) => t <= c.gold ? 'Gold' : t <= c.gold * 1.3 ? 'Silver' : t <= c.gold * 1.65 ? 'Bronze' : 'Finish';
function bestRun(c) {
  if (trial.records.has(c)) return trial.records.get(c);
  try {
    const r = JSON.parse(localStorage.getItem(recordKey(c)));
    const ordered = (a, time) => a.every((s,i) => Number.isFinite(time(s)) && time(s) >= 0 &&
      (!i || time(s) > time(a[i-1])));
    if (r && r.time > 0 && r.time <= 300 && Array.isArray(r.splits) && r.splits.length === c.points.length - 1 &&
        ordered(r.splits, s => s) && r.splits.at(-1) === r.time && Array.isArray(r.frames) &&
        r.frames.length >= 2 && r.frames.length <= 3100 && r.frames.every(f => Array.isArray(f) &&
          f.length === 5 && f.every(n => Number.isFinite(n) && Math.abs(n) < 10000)) &&
        ordered(r.frames, f => f[0]) && r.frames[0][0] === 0 && r.frames.at(-1)[0] === r.time) {
      trial.records.set(c, r);
      return r;
    }
  } catch (err) { /* private browsing or an incomplete replay */ }
  return null;
}

// One arch, a lit strip across the asphalt, and reflected pools at each foot.
function makeRaceModels() {
  const gate = new T.Group();
  const glow = new T.MeshBasicMaterial({ color: 0x53fff2 });
  const white = new T.MeshBasicMaterial({ color: 0xf8ffff });
  const pool = document.createElement('canvas');
  pool.width = pool.height = 128;
  const ctx = pool.getContext('2d');
  const grad = ctx.createRadialGradient(64,64,0,64,64,64);
  grad.addColorStop(0, '#fff');
  grad.addColorStop(0.35, '#ffffff66');
  grad.addColorStop(1, '#ffffff00');
  ctx.fillStyle = grad;
  ctx.fillRect(0,0,128,128);
  const light = new T.MeshBasicMaterial({ map: new T.CanvasTexture(pool), transparent: true,
    depthWrite: false, blending: T.AdditiveBlending });
  const beam = (x,y,w,h,material) => {
    const m = new T.Mesh(boxGeo,material);
    m.scale.set(w,h,0.24);
    m.position.set(x,y,0);
    gate.add(m);
  };
  for (const side of [-1,1]) {
    beam(9 * side,3.6,0.23,7.2,glow);
    beam(8.8 * side,3.6,0.07,7.2,white);
    const reflection = new T.Mesh(new T.PlaneGeometry(9,19),light);
    reflection.rotation.x = -Math.PI / 2;
    reflection.position.set(8 * side,0.082,0);
    gate.add(reflection);
  }
  beam(0,7.2,18.2,0.23,glow);
  beam(0,0.075,18,0.03,glow);
  const label = document.createElement('canvas');
  label.width = 512;
  label.height = 128;
  const face = new T.CanvasTexture(label);
  const sign = new T.Sprite(new T.SpriteMaterial({ map: face, depthWrite: false }));
  sign.scale.set(10,2.5,1);
  sign.position.y = 7.4;
  gate.add(sign);
  const ghost = buildCar('sports','#31ebff');
  const glass = new T.MeshBasicMaterial({ color: 0x53ecff, transparent: true, opacity: 0.24, depthWrite: false });
  ghost.traverse(o => {
    if (o.isMesh) {
      o.material = glass;
      o.castShadow = false;
    }
  });
  // Paired edge lights lead all the way to the active arch in a single draw call.
  const rail = new T.InstancedMesh(boxGeo,glow,64);
  rail.frustumCulled = false;
  gate.add(rail);
  const ground = new T.Mesh(new T.PlaneGeometry(5.5,7.8),light.clone());
  ground.material.color.set('#ff197e');
  ground.rotation.x = -Math.PI / 2;
  ground.position.set(0,0.09,-0.4);
  const trim = new T.Group();
  trim.add(ground);
  const rim = new T.Mesh(boxGeo,new T.MeshBasicMaterial({color: '#ff688e'}));
  rim.scale.set(1.82,0.043,0.05);
  rim.position.set(0,0.7,-2.22);
  trim.add(rim);
  const glowLight = new T.SpriteMaterial({ map: light.map, color: '#ff164c', transparent: true,
    depthWrite: false, blending: T.AdditiveBlending });
  for (const side of [-1,1]) {
    const flares = new T.Sprite(glowLight);
    flares.scale.set(1.2,0.62,1);
    flares.position.set(0.66*side,0.64,-2.28);
    trim.add(flares);
  }
  (BATAM ? bWorld : scene).add(gate,ghost);
  ghost.visible = false;
  return { gate, ghost, face, glow, light, rail, trim, ground };
}
function placeGate() {
  const {course, next, models} = trial;
  const [x,z] = course.points[next];
  const [px,pz] = course.points[next-1];
  const following = course.points[next+1];
  const heading = Math.atan2(x-px,z-pz);
  const turn = following ? wrapPi(Math.atan2(following[0]-x, following[1]-z) - heading) : 0;
  trial.turn = !following ? 'FINISH' : turn > 0.21 ? '← LEFT' : turn < -0.21 ? 'RIGHT →' : 'STRAIGHT';
  const color = !following ? '#ffdb62' : Math.abs(turn) > 0.21 ? '#ff55ad' : '#43ffec';
  models.gate.visible = true;
  const ground = BATAM ? bGroundAt(x,z) + 0.26 : 0;
  const width = course.width || 9;
  models.gate.position.set(x,ground,z);
  models.gate.scale.x = width / 9;
  models.gate.children.find(child => child.isSprite).scale.x = 10 * Math.min(1.55,9 / width);
  models.gate.rotation.y = heading;
  const length = Math.hypot(x-px,z-pz);
  const post = new T.Object3D();
  post.scale.set(0.19,0.035,3.7);
  models.rail.count = 0;
  for (let d = 5; d < length-2; d += 8) {
    for (const side of [-1,1]) {
      const offset = side * width * 0.745;
      const wx = x - Math.sin(heading)*d + Math.cos(heading)*offset;
      const wz = z - Math.cos(heading)*d - Math.sin(heading)*offset;
      const height = BATAM ? bGroundAt(wx,wz) + 0.29 - ground : 0.09;
      post.position.set(side*6.7,height,-d);
      post.updateMatrix();
      models.rail.setMatrixAt(models.rail.count++,post.matrix);
    }
  }
  models.rail.instanceMatrix.needsUpdate = true;
  models.glow.color.set(color);
  models.light.color.set(color);
  const g = models.face.image.getContext('2d');
  g.fillStyle = '#0c1028';
  g.fillRect(0,0,512,128);
  g.fillStyle = color;
  g.fillRect(0,119,512,9);
  g.font = 'italic 900 74px sans-serif';
  g.textAlign = 'center';
  g.fillText(trial.turn,256,89,484);
  models.face.needsUpdate = true;
}
function racePicker() {
  $('courses').replaceChildren();
  for (const c of circuits) {
    const best = bestRun(c);
    const b = document.createElement('button');
    const line = document.createElement('small');
    b.textContent = c.name;
    line.textContent = `${c.tag}  ·  ${c.length} m  ·  Gold ${c.gold}s`;
    b.append(line);
    const record = document.createElement('span');
    record.textContent = best ? medal(c,best.time) + '  ' + raceTime(best.time) : 'Set a time  →';
    b.append(record);
    const chart = document.createElement('canvas');
    chart.width = 168;
    chart.height = 144;
    const g = chart.getContext('2d');
    const xs = c.path.map(p => p[0]);
    const zs = c.path.map(p => p[1]);
    const midX = (Math.min(...xs)+Math.max(...xs))/2;
    const midZ = (Math.min(...zs)+Math.max(...zs))/2;
    const scale = 120 / Math.max(Math.max(...xs)-Math.min(...xs),Math.max(...zs)-Math.min(...zs));
    g.translate(84,72);
    g.lineWidth = 7;
    g.lineJoin = 'round';
    g.strokeStyle = '#63fee2';
    for (const [x,z] of c.path) g.lineTo((x-midX)*scale,(z-midZ)*scale);
    g.stroke();
    for (let i=0; i<c.path.length; i++) {
      const [x,z] = c.path[i];
      g.fillStyle = i === c.path.length-1 ? '#ffcf62' : i === 0 ? '#ff55a4' : '#fff';
      g.beginPath();
      g.arc((x-midX)*scale,(z-midZ)*scale,i && i < c.path.length-1 ? 5 : 9,0,Math.PI*2);
      g.fill();
    }
    b.append(chart);
    b.onclick = () => startRace(c);
    $('courses').append(b);
  }
  $('title').classList.add('hidden');
  $('grid').classList.remove('hidden');
}
function startRace(course) {
  $('grid').classList.add('hidden');
  $('results').classList.add('hidden');
  document.body.classList.add('racing');
  if (!trial.models) trial.models = makeRaceModels();
  if (!trial.active) {
    if (state !== 'title') return;
    if (BATAM || ride.t > 0 || mission.active || wanted.stars > 0 || player.car) resetSession();
    hideHeli();
  }
  firing = false;
  for (const code in keys) keys[code] = false;
  Object.assign(trial, { active: true, finished: false, course, next: 1, time: 0, running: false,
    best: bestRun(course), cursor: 0, frames: [], splits: [], splitUntil: 0 });
  trial.models.ghost.visible = false;
  placeGate();
  for (const v of vehicles.slice()) removeVehicle(v);
  for (const ped of peds) scene.remove(ped.mesh);
  peds.length = 0;
  for (const item of pickups) item.mesh.visible = false;
  for (const marker of markers) marker.group.visible = false;
  routeMesh.visible = false;
  resetHavoc();
  nitro.tank = 1;
  const [[x,z],[tx,tz]] = course.points;
  const h = Math.atan2(tx-x,tz-z);
  Object.assign(cam, { yaw: h, pitch: -0.2, dist: 7, shake: 0, lastMouse: -2000 });
  tod = course.hour;
  initAudio();
  if (audio.ctx) audio.ctx.resume();
  enterCar(addVehicle('sports',x,z,h,null,'#ff356f'));
  player.car.mesh.add(trial.models.trim);
  if (BATAM) {
    bCam.on = false;
    bSettle(x,z);
    bLift();
  }
  state = 'play';
  showScreen(null);
  lockPointer();
  goFullscreen();
  recordFrame();
  drawRace();
}
function exitRace(picker) {
  trial.active = trial.finished = false;
  trial.models.gate.visible = trial.models.ghost.visible = false;
  for (const m of markers) m.group.visible = true;
  document.body.classList.remove('racing');
  $('results').classList.add('hidden');
  state = 'title';
  resetSession();
  renderSettings();
  showScreen('title');
  if (picker) racePicker();
}
function finishRace(timeout) {
  const {course, time, best, frames, splits} = trial;
  const pb = !timeout && (!best || time < best.time);
  let saved = true;
  if (pb) {
    const record = { time, splits, frames };
    trial.records.set(course,record);
    try {
      localStorage.setItem(recordKey(course),JSON.stringify(record));
    } catch (err) { saved = false; }
  }
  state = 'paused';
  trial.running = false;
  trial.finished = true;
  trial.models.ghost.visible = trial.models.gate.visible = false;
  for (const code in keys) keys[code] = false;
  if (document.pointerLockElement) document.exitPointerLock();
  if (audio.ctx) audio.ctx.suspend();
  showScreen('title');
  $('title').classList.add('hidden');
  $('results').classList.remove('hidden');
  $('finishName').textContent = course.name + '  /  ' + (timeout ? 'Time limit' : medal(course,time));
  $('finishTime').textContent = timeout ? 'Try again' : raceTime(time);
  $('finishStats').textContent = timeout ? 'Reach the finish within five minutes.' :
    (pb ? 'Personal best' + (saved ? ' · Ghost saved' : ' · Ghost in memory only') : 'Best ' + raceTime(best.time)) +
    (best ? '  /  ' + signedSplit(time-best.time) : '') + '  /  Gold ' + course.gold + 's';
}
function signedSplit(t) {
  return (t > 0 ? '+' : '') + t.toFixed(2) + ' s';
}
function recordFrame() {
  const v = player.car;
  const height = BATAM ? v.y + bGroundAt(v.x,v.z) + 0.1 : v.y;
  trial.frames.push([trial.time, ...[v.x, height, v.z, v.h].map(n => +n.toFixed(4))]);
}
function advanceGhost() {
  const {best, time, models} = trial;
  if (!best || time >= best.time) {
    models.ghost.visible = false;
    return;
  }
  while (best.frames[trial.cursor+1][0] < time) trial.cursor++;
  const a = best.frames[trial.cursor];
  const b = best.frames[trial.cursor+1];
  const t = (time-a[0]) / (b[0]-a[0]);
  const p = models.ghost.position;
  p.set(lerp(a[1],b[1],t),lerp(a[2],b[2],t),lerp(a[3],b[3],t));
  models.ghost.rotation.y = a[4] + wrapPi(b[4]-a[4]) * t;
  models.ghost.visible = dist2(p.x,p.z,player.car.x,player.car.z) > 4;
}
function raceStep(dt) {
  const v = player.car;
  if (!trial.running && !(keys.KeyW || keys.ArrowUp || keys.KeyS || keys.ArrowDown || (touch.on && keys.ShiftLeft))) return;
  trial.running = true;
  trial.time += dt;
  if (trial.time >= 300) return finishRace(true);
  updateVehicle(v,dt);
  if (!player.car) return startRace(trial.course);
  updateHavoc(dt,dt);
  trial.models.ground.material.color.set(nitro.on ? 0x33bbff : 0xff197e);
  advanceGhost();
  const [x,z] = trial.course.points[trial.next];
  const radius = BATAM ? trial.course.width + 1.8 : 9.5;
  const crossed = dist2(v.x,v.z,x,z) <= radius ** 2;
  if (dt > 0 && (crossed || trial.time - trial.frames.at(-1)[0] >= 0.1)) recordFrame();
  if (!crossed) return;
  trial.splits.push(trial.time);
  const delta = trial.best && trial.time - trial.best.splits[trial.next-1];
  trial.splitUntil = trial.time + 2;
  $('split').textContent = trial.best ? signedSplit(delta) : 'GATE ' + trial.next + '  ✓';
  $('split').style.color = delta > 0 ? '#ff87b8' : '#64ffe6';
  nitroGain(0.22);
  tone(460 + 55 * trial.next,0.19,0.13,'sine',980);
  trial.next++;
  if (trial.next === trial.course.points.length) return finishRace(false);
  placeGate();
}
function drawRace() {
  const {course, time, next, running, best} = trial;
  const v = player.car;
  const [x,z] = course.points[next];
  const distance = Math.round(Math.hypot(v.x-x,v.z-z));
  const angle = wrapPi(Math.atan2(x-v.x,z-v.z) - cam.yaw);
  $('bearing').style.transform = `rotate(${-angle}rad)`;
  setText('raceClock',raceTime(time));
  setText('raceSector',`${next}/${course.points.length-1}   ${trial.turn}  ·  ${distance} m`);
  setText('raceSpeed',Math.round(Math.hypot(v.vx,v.vz)*3.6) + ' km/h');
  $('charge').style.width = nitro.tank * 100 + '%';
  $('split').hidden = time >= trial.splitUntil;
  setText('raceTip',running ? (best ? 'PB ' + raceTime(best.time) : 'GOLD ' + course.gold + 's') :
    (touch.on ? 'GAS to start' : 'W to start · B retry'));
  $('raceStrip').classList.toggle('brake',trial.turn !== 'STRAIGHT' && trial.turn !== 'FINISH' && distance < 55);
}
$('btn-race').onclick = racePicker;
$('btn-back').onclick = () => {
  $('grid').classList.add('hidden');
  showScreen('title');
};
$('btn-again').onclick = $('btn-retry').onclick = () => startRace(trial.course);
$('btn-pick').onclick = () => exitRace(true);
$('btn-home').onclick = () => exitRace(false);
