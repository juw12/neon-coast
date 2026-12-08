// ---------- part 5: Batam, carry on where you stopped ----------
// Until run 15 the Batam map kept cash and counts and nothing else: every start was at the ferry terminal at
// half past nine. Now the save also holds where the player is, what he sits in, the time of day and the
// destination he chose, noted every few seconds of play and whenever the game is paused or put away, and the
// title screen offers to go on from there. A paid run that was in progress is not brought back with its
// clock: the runs are offered again. The city map is untouched by this part.
const B_RESUME_EVERY = 5;        // seconds of play between two notes
const B_RESUME_REACH = 300;      // metres: a noted spot further than this from every road is not used
const B_RESUME_NEAR = 12;        // metres past the edge of the road within which a vehicle is put back exactly
const bResume = { t: 0, used: 0 };

function bResumeNote() {
  if ((state !== 'play' && state !== 'paused') || player.hp <= 0) return;
  const car = player.car;
  const x = car ? car.x : player.x;
  const z = car ? car.z : player.z;
  const h = car ? car.h : player.h;
  if (![x, z, h, tod].every(Number.isFinite)) return;
  const own = bJobOwn() ? [Math.round(mission.blip[0]), Math.round(mission.blip[1]), String(bNav.name || '').slice(0, 80)] : null;
  // the road is looked up here and now, by the rule of the name on the screen: that name is one frame old,
  // and a note taken in the same moment as a move carried the road of the place before (seen in run 48099463049)
  const hit = {};
  const road = bNearRoad(x, z, 14, 7, hit) && BM.en[hit.e] ? BM.head.roadNames[BM.en[hit.e] - 1] : '';
  save.bAt = {
    x: +x.toFixed(1), z: +z.toFixed(1), h: +h.toFixed(3), ride: car ? car.type : '', paint: car ? car.paint || '' : '',
    tod: +tod.toFixed(2), to: own, road, at: Date.now(),
  };
}
// the noted spot, if it can be used: every figure a number and a road within reach; otherwise null
function bResumeSpot() {
  const at = save.bAt;
  if (!at || typeof at !== 'object') return null;
  if (![at.x, at.z, at.h, at.tod].every((n) => typeof n === 'number' && Number.isFinite(n))) return null;
  const hit = {};
  if (!bNearRoad(at.x, at.z, B_RESUME_REACH, 7, hit)) return null;
  return { at, hit };
}
// what the Continue button says: the road he stood on, else the district whose name lies nearest
function bResumeLabel(spot) {
  const at = spot.at;
  if (typeof at.road === 'string' && at.road) return at.road.slice(0, 60);
  let best = '';
  let bestD = Infinity;
  for (const [name, x, z] of BM.head.labels) {
    const d = dist2(x, z, at.x, at.z);
    if (d < bestD) {
      bestD = d;
      best = name;
    }
  }
  return best ? 'near ' + best : 'where you stopped';
}
function bResumeApply(spot) {
  const at = spot.at;
  const hit = spot.hit;
  for (const v of vehicles.slice()) removeVehicle(v);
  for (const ped of peds) scene.remove(ped.mesh);
  peds.length = 0;
  bEdgePoint(hit.e, hit.s, bEdgeAt);
  const along = Math.atan2(bEdgeAt.dx, bEdgeAt.dz);
  const half = BM.eHalf[hit.e];
  const ride = Object.prototype.hasOwnProperty.call(VEHICLE_TYPES, at.ride) ? at.ride : '';
  let x = at.x;
  let z = at.z;
  let h = at.h;
  if (ride && hit.d > half + B_RESUME_NEAR) {
    // a vehicle noted well off the tarmac goes back on the left of the nearest road, along it
    const off = BM.ef[hit.e] & 8 ? 0 : half * 0.5;
    x = hit.x + bEdgeAt.dz * off;
    z = hit.z - bEdgeAt.dx * off;
    h = along;
  }
  bPlacePlayer(x, z, h);
  if (ride) {
    enterCar(addVehicle(ride, x, z, h, null, /^#[0-9a-f]{6}$/i.test(at.paint) ? at.paint : undefined));
  } else {
    // on foot: a motorbike waits at the kerb of the nearest road
    const side = half + 0.8;
    addVehicle('bike', hit.x + bEdgeAt.dz * side, hit.z - bEdgeAt.dx * side, along, null, '#c8102e');
  }
  tod = clamp(at.tod, 0, 24);
  const keep = bView.radius;
  bView.radius = 1;
  bSettle(x, z);
  bView.radius = keep;
  bLift();
  for (let k = 0; k < 70; k++) bSpawnTraffic(22, 250, k % 4 === 0);
  for (let k = 0; k < 50; k++) bSpawnWalker(30, 150);
  let going = '';
  if (Array.isArray(at.to) && Number.isFinite(at.to[0]) && Number.isFinite(at.to[1])) {
    mission.blip = [at.to[0], at.to[1]];
    bNav.target = null;
    bNav.name = typeof at.to[2] === 'string' ? at.to[2].slice(0, 80) : '';
    bUpdateRoute();
    if (mission.blip) going = (bNav.name || 'Your destination') + ' is still set: ' + bKm(route.length) + '.';
  }
  bResume.used++;
  bResume.t = 0;
  hint('Back where you stopped: ' + bResumeLabel(spot) + '. ' + (going || (ride ? '' : 'The red motorbike at the kerb is yours.')), 8);
}
function bResumeGo() {
  const spot = bResumeSpot();
  startGame(false);
  if (spot) bResumeApply(spot);
}

if (BATAM) {
  const bPersistPlain = persist;
  persist = function () {
    bResumeNote();
    bPersistPlain();
  };
  const bUpdateJobs = update;
  update = function (dt, realDt, shown) {
    bUpdateJobs(dt, realDt, shown);
    if (state === 'play' && (bResume.t += dt) >= B_RESUME_EVERY) {
      bResume.t = 0;
      persist();
    }
  };
  const bSettingsJobs = renderSettings;
  renderSettings = function () {
    bSettingsJobs();
    const spot = bResumeSpot();
    $('btn-continue').style.display = spot ? '' : 'none';
    if (spot) $('btn-continue').textContent = 'Continue \u00b7 ' + bResumeLabel(spot);
    $('btn-new').textContent = spot ? 'Start at the ferry terminal' : 'Drive Batam';
  };
  $('btn-continue').onclick = bResumeGo;
  // a phone that puts the page away may never say so in any other way
  window.addEventListener('pagehide', () => persist());
  BT.resume = { state: bResume, note: bResumeNote, spot: bResumeSpot, label: bResumeLabel, go: bResumeGo, get tod() { return tod; }, cfg: { every: B_RESUME_EVERY, reach: B_RESUME_REACH, near: B_RESUME_NEAR } };
  renderSettings();
}
