// =====================================================================
// Batam, part 6: paid runs between the real places of the island
// =====================================================================
// Eight runs in a ring: each starts where the one before it ended, so a player who keeps going is led once
// round the island (ferry terminal, square, mosque, sign, port, airport, bridge, shipyards, ferry terminal).
// A run starts when the player is in a car or on a motorbike at its start. The clock and the pay both come
// from the length of the planned way, so a long run is worth more and no run asks for more than 40 km/h
// on average. A destination the player has set (a click on the map, a place found by name) is never taken
// away: while one is set no run starts, and during a run the arrows go back to the job only once the
// player's own destination is reached. The city's jobs and pickups stay switched off on this map.

const B_JOB_SPEED = 11;       // m/s the clock allows for (40 km/h; the scripted driver of test/batam.py does 45 to 47 with traffic on)
const B_JOB_SLACK = 30;       // s on top of that
const B_JOB_BASE = 50;        // $ for taking the run
const B_JOB_PER_KM = 60;      // $ for each km of the planned way
const B_JOB_QUICK = 0.3;      // arriving with this share of the clock left earns the quick bonus
const B_JOB_BONUS = 0.25;
const B_JOB_REACH = 26;       // m; the map's own "you have arrived" is 22 m, so this fires first
const B_JOB_PLACE = {
  barelang: 'the Barelang bridge', welcome: 'the Welcome to Batam sign', mosque: 'the Great Mosque', square: 'Engku Putri square',
  ferry: 'Batam Centre ferry terminal', airport: 'Hang Nadim airport', port: 'Batu Ampar port', shipyard: 'the Tanjung Uncang shipyards',
};
// from, to, title, what it is
const B_JOBS = [
  ['ferry', 'square', 'Lost suitcase', 'A suitcase was left at the ferry terminal. Its owner waits at Engku Putri square.'],
  ['square', 'mosque', 'Sound system', 'The speakers from the square are due at the Great Mosque.'],
  ['mosque', 'welcome', 'Photo crew', 'A photo crew wants the light on the hill. Take them up to the Welcome to Batam sign.'],
  ['welcome', 'port', 'Customs papers', 'Signed papers for a ship that sails soon. Batu Ampar port.'],
  ['port', 'airport', 'Late crew', 'A ship engineer has a flight to catch. Hang Nadim airport.'],
  ['airport', 'barelang', 'Air freight', 'A crate off the morning flight, for a boat that waits at the Barelang bridge.'],
  ['barelang', 'shipyard', 'Spare part', 'A pump part for a hull in dry dock. The Tanjung Uncang shipyards.'],
  ['shipyard', 'ferry', 'Shift change', 'Welders on their way home. Batam Centre ferry terminal.'],
];

const bJob = { phase: 'idle', i: 0, from: null, to: null, len: 0, limit: 0, left: 0, pay: 0, wait: 0, noBlip: 0, nearT: 0, told: false, shown: false, last: null, set: null };
const bJobSpots = {};

// what a run of this length allows and pays
function bJobTerms(len) {
  return { limit: len / B_JOB_SPEED + B_JOB_SLACK, pay: Math.round((B_JOB_BASE + (B_JOB_PER_KM * len) / 1000) / 10) * 10 };
}
// the point on a road that stands for a place; the ferry terminal is where a session starts
function bJobSpot(key) {
  if (bJobSpots[key] !== undefined) return bJobSpots[key];
  let spot = null;
  if (key === 'ferry') {
    if (!bHome.set) bFindHome();
    spot = [bHome.x, bHome.z];
  } else {
    const mark = BM.landmarks[key];
    const hit = {};
    if (mark && bSnapRoad(mark.x, mark.z, hit)) spot = [hit.x, hit.z];
  }
  bJobSpots[key] = spot;
  return spot;
}
// the next run of the ring whose two places are on the road map
function bJobOffer() {
  const done = save.bJobs || 0;
  for (let k = 0; k < B_JOBS.length; k++) {
    const i = (done + k) % B_JOBS.length;
    const from = bJobSpot(B_JOBS[i][0]);
    const to = bJobSpot(B_JOBS[i][1]);
    if (!from || !to) continue;
    Object.assign(bJob, { i, from, to });
    return;
  }
}
// where the map shows the $ mark: the start of the run on offer, or the end of the one under way
function bJobMark() {
  return bJob.phase === 'run' ? bJob.to : bJob.from;
}
// bJob.set is the destination the jobs last put on the map; any other one is the player's own
function bJobOwn() {
  return !!mission.blip && mission.blip !== bJob.set;
}
function bJobPoint(to) {
  bJob.set = to;
  mission.blip = to;
  bNav.target = null;
}
function bJobIdle(wait) {
  if (!bJobOwn()) mission.blip = null;
  Object.assign(bJob, { phase: 'idle', from: null, to: null, wait, noBlip: 0, nearT: 0, told: false, set: null });
  $('timer').classList.remove('show');
}
function bJobBegin() {
  const pts = bFindRoute(bJob.from[0], bJob.from[1], bJob.to[0], bJob.to[1]);
  let len = 0;
  if (pts && pts.length > 1) {
    for (let k = 1; k < pts.length; k++) len += Math.hypot(pts[k][0] - pts[k - 1][0], pts[k][1] - pts[k - 1][1]);
  } else {
    len = Math.hypot(bJob.to[0] - bJob.from[0], bJob.to[1] - bJob.from[1]) * 1.4;   // no way found: the crow's flight and a bit
  }
  const terms = bJobTerms(len);
  Object.assign(bJob, { phase: 'run', len, limit: terms.limit, left: terms.limit, pay: terms.pay, noBlip: 0 });
  bJobPoint(bJob.to);
  const def = B_JOBS[bJob.i];
  banner('title', def[2], def[3] + ' ' + (len / 1000).toFixed(1) + ' km, $' + terms.pay + '.', 7);
}
function bJobPay() {
  const quick = bJob.left >= bJob.limit * B_JOB_QUICK;
  const paid = Math.round(bJob.pay * (quick ? 1 + B_JOB_BONUS : 1));
  save.bJobs = (save.bJobs || 0) + 1;
  save.bEarned = (save.bEarned || 0) + paid;
  addMoney(paid);
  bJob.last = { i: bJob.i, ok: true, pay: bJob.pay, paid, quick, took: bJob.limit - bJob.left, len: bJob.len };
  banner('pass', 'JOB DONE', B_JOBS[bJob.i][2] + ': $' + paid + (quick ? ', with the quick bonus.' : '.'), 5);
  bJobIdle(6);
}
function bJobFail(why) {
  bJob.last = { i: bJob.i, ok: false, pay: bJob.pay, paid: 0, quick: false, took: bJob.limit - bJob.left, len: bJob.len, why };
  banner('fail', 'JOB FAILED', why + ' It is offered again at ' + B_JOB_PLACE[B_JOBS[bJob.i][0]] + '.', 5);
  bJobIdle(6);
}
function bJobsUpdate(dt) {
  if (state === 'dead' && bJob.phase === 'run') bJobFail('You did not make it.');
  if (state !== 'play') return;
  const [px, pz] = focus();
  if (bJob.phase === 'idle') {
    bJob.wait -= dt;
    if (bJob.wait > 0) return;
    if (!bJob.from) bJobOffer();
    if (!bJob.from) return;
    const def = B_JOBS[bJob.i];
    if (dist2(bJob.from[0], bJob.from[1], px, pz) < B_JOB_REACH * B_JOB_REACH) {
      if (player.car && !bJobOwn()) {
        bJobBegin();
        return;
      }
      if (player.car) return;
      bJob.nearT += dt;
      if (!bJob.told && bJob.nearT > 9.5) {      // after the first hint of a session has been read
        bJob.told = true;
        hint('A job here: ' + def[2] + '. Get in a car or on a motorbike to take it.', 6);
      }
      return;
    }
    bJob.nearT = 0;
    // with no destination of your own, the map leads to the next job
    if (mission.blip) {
      bJob.noBlip = 0;
    } else if ((bJob.noBlip += dt) > 2.5) {
      bJob.noBlip = 0;
      bJobPoint(bJob.from);
      hint('Next job: ' + def[2] + ', at ' + B_JOB_PLACE[def[0]] + '. The blue arrows lead there.', 6);
    }
    return;
  }
  bJob.left -= dt;
  if (dist2(bJob.to[0], bJob.to[1], px, pz) < B_JOB_REACH * B_JOB_REACH) {
    bJobPay();
  } else if (bJob.left <= 0) {
    bJobFail('Too late.');
  } else if (mission.blip) {
    bJob.noBlip = 0;                 // the job's own destination, or one the player set: left alone
  } else if ((bJob.noBlip += dt) > 2.5) {
    bJob.noBlip = 0;
    bJobPoint(bJob.to);              // the player's own destination is reached: back to the job
  }
}
function bJobsHud() {
  if (!bJob.shown) {
    bJob.shown = true;
    for (const id of ['money', 'timer']) $(id).style.display = '';
  }
  setText('money', '$' + save.money.toLocaleString('en-US'));
  if (bJob.phase !== 'run') return;
  const secs = Math.max(0, Math.ceil(bJob.left));
  setText('timer', Math.floor(secs / 60) + ':' + String(secs % 60).padStart(2, '0'));
  $('timer').classList.add('show');
  $('timer').classList.toggle('low', secs <= 10);
}

if (BATAM) {
  const bUpdateMap = update;
  update = function (dt, realDt, shown) {
    bUpdateMap(dt, realDt, shown);
    bJobsUpdate(dt);
    if (shown && state !== 'title') bJobsHud();
  };
  const bResetMap = resetSession;
  resetSession = function () {
    bResetMap();
    bJobIdle(0);
  };
  const bSettingsMap = renderSettings;
  renderSettings = function () {
    bSettingsMap();
    $('progress').textContent = 'Batam \u00b7 jobs done ' + (save.bJobs || 0) + ' \u00b7 $' + save.money.toLocaleString('en-US') + '     Time ' + clockText() + bBusyText();
  };
  const bStartMap = bStart;
  bStart = function () {
    bStartMap();
    const again = $('btn-restart').onclick;
    $('btn-restart').onclick = () => {
      again();
      bJobIdle(0);
    };
    const tag = document.querySelector('#title .tag');
    if (tag) tag.textContent = tag.textContent.replace('The map only for now: no jobs, no police.', 'Eight paid runs lead you round its real places. No police yet.');
    renderSettings();
  };
  // the title of a run is not left lying across the map when it is opened
  const bToggleMapPlain = toggleBigMap;
  toggleBigMap = function (open) {
    bToggleMapPlain(open);
    if (bigMap.open) $('banner').className = '';
  };
  // for the checks (test/batam_jobs.py)
  BT.jobs = {
    job: bJob, list: B_JOBS, terms: bJobTerms, spot: bJobSpot,
    cfg: { speed: B_JOB_SPEED, slack: B_JOB_SLACK, base: B_JOB_BASE, perKm: B_JOB_PER_KM, quick: B_JOB_QUICK, bonus: B_JOB_BONUS, reach: B_JOB_REACH },
    state() {
      return {
        phase: bJob.phase, i: bJob.i, from: bJob.from, to: bJob.to, len: bJob.len, limit: bJob.limit, left: bJob.left, pay: bJob.pay,
        last: bJob.last, done: save.bJobs || 0, earned: save.bEarned || 0, money: save.money, blip: mission.blip,
      };
    },
  };
}
