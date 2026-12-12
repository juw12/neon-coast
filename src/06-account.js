// ---------- part 6: an account, if you want one ----------
// Added in run 15. Without an account nothing here does anything: no request leaves the page and the save
// stays in this browser, as before. With one, the saves of both maps are kept on a small server as well
// (server/worker.js: one Cloudflare Worker) and follow the player to another phone or PC.
// - The password never leaves the device as typed. A key is derived from it here (PBKDF2-SHA256, 600,000
//   rounds, salted with the name) and only that key is sent; the server stores a salted hash of the key.
// - What is kept there, since run 16: the two saves locked on this device (AES-256-GCM) with a key that is
//   made here at sign-up and never sent as it is. The server holds that key only wrapped, once under a second
//   key from the password and once under a key from the recovery code; it gets neither the password nor the
//   code, so it cannot read a save. The recovery code is made on this device for the same reason.
// - Two devices that differ: if only one of them played since they last agreed, its save of that map is
//   taken whole. If both played, the two are put together (accMerge): what each earned and spent is added
//   up, records keep the better figure, lists keep everything, and the spot is the one of the device that
//   is being played. Picture quality, sound and the kind of steering belong to the device and are never
//   taken from another one.
const ACC_API = 'https://neon-coast-sync.juwenmondial.workers.dev';
const ACC_KEY = 'neon-coast-account-v1';       // who is signed in on this device
const ACC_META = 'neon-coast-sync-v1';         // when each map's save last changed on this device
const ACC_BACKUP = 'neon-coast-before-sync-';  // + the map: the save of this device that an account's save replaced last
const ACC_BASE = 'neon-coast-sync-base-v1';    // the saves as the account held them when this device last agreed with it
const ACC_SENT = 'neon-coast-sync-sent-v1';    // saves that left this device and whose answer has not come back yet
const ACC_CHAIN = 12;                          // how many saves back a copy on the server names the saves it was built on
const ACC_URL = 'neon-coast-sync-url';         // another server, for the checks (test/batam_resume.py)
const ACC_SAVES = { city: 'neon-coast-save-v1', batam: 'neon-coast-batam-v1' };
const ACC_MAP = BATAM ? 'batam' : 'city';
const ACC_DEVICE = ['quality', 'sound', 'steer'];
const ACC_ROUNDS = 600000;
const ACC_PATIENCE = 9;                        // seconds a request may take
const ACC_PUSH_EVERY = 60;                     // seconds between two saves sent while the game is played
const ACC_NAME = /^[a-z0-9][a-z0-9._@+-]{2,63}$/;
const ACC_CODE = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';      // a recovery code: no 0, 1, I or O to misread
// how the saves of two devices that both played are put together, field by field; what is in no list comes
// from the device that leads (the one being played, else the one that saved last)
const ACC_SUM = ['money', 'ferryRuns', 'fares', 'tricks', 'getaways', 'smashed', 'bJobs', 'bEarned'];   // earned and spent on both: added up
const ACC_MAX = ['mission', 'tune', 'ferryBest', 'fareBest', 'styleBest', 'driftBest', 'jumpBest', 'styleTold', 'havocTold'];   // the better figure
const ACC_ALL = ['packages', 'spotted', 'jumps'];                                                       // found on either: kept
const ACC_SIGN_AGAIN = 'Sign in once more on this device: saves are now locked with your password before they are sent. Nothing is lost here.';
const acc = { user: '', token: '', key: '', version: 0, merged: 0, busy: false, pulling: false, pushing: false, dirty: false, mark: 0, lastPush: 0, timer: 0, note: '', code: '', requests: 0, mode: 'sign', pushes: 0, pulls: 0, adopted: 0 };
const accMeta = { city: 0, batam: 0 };
const accBase = { v: 0, city: null, batam: null, ids: [] };

function accGet(key) {
  try {
    return JSON.parse(localStorage.getItem(key) || 'null');
  } catch (err) {
    return null;
  }
}
function accSet(key, value) {
  try {
    if (value === null) localStorage.removeItem(key);
    else localStorage.setItem(key, JSON.stringify(value));
  } catch (err) {
    // storage blocked: the account lasts until the page is closed
  }
}
function accStore() {
  accSet(ACC_KEY, acc.token ? { user: acc.user, token: acc.token, key: acc.key, version: acc.version } : null);
}
function accApi() {
  let other = '';
  try {
    other = localStorage.getItem(ACC_URL) || '';
  } catch (err) {
    // the default
  }
  return other || ACC_API;
}
async function accCall(method, path, body, keepalive) {
  acc.requests++;
  const headers = {};
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  if (acc.token) headers.Authorization = 'Bearer ' + acc.token;
  // a request that hangs is given up after nine seconds: the start buttons wait for the first one
  // When that moment itself comes late, the page stood still (a map being built on a slow phone) and the
  // answer may be waiting right behind it: it gets a moment more before the request counts as lost.
  const stop = keepalive || typeof AbortController === 'undefined' ? null : new AbortController();
  const asked = Date.now();
  let giveUp = stop ? setTimeout(() => {
    if (Date.now() - asked > ACC_PATIENCE * 1000 + 400) giveUp = setTimeout(() => stop.abort(), 1500);
    else stop.abort();
  }, ACC_PATIENCE * 1000) : 0;
  let response;
  try {
    response = await fetch(accApi() + path, {
      method, headers, body: body === undefined ? undefined : JSON.stringify(body),
      keepalive: !!keepalive, cache: 'no-store', credentials: 'omit', referrerPolicy: 'no-referrer', signal: stop ? stop.signal : undefined,
    });
  } finally {
    clearTimeout(giveUp);
  }
  let data = null;
  try {
    data = await response.json();
  } catch (err) {
    // an answer that is not JSON counts as empty
  }
  return { status: response.status, data: data || {} };
}

// ---------- keys and locks ----------
function accB64(bytes) {
  let binary = '';
  for (let i = 0; i < bytes.length; i += 8192) binary += String.fromCharCode.apply(null, bytes.subarray(i, i + 8192));
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}
function accBytes(text) {
  const binary = atob(String(text).replace(/-/g, '+').replace(/_/g, '/'));
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes;
}
// two keys from the password, 512 bits in all. The first half is what the server gets to know the player by
// (the same figure as before run 16, so older accounts still sign in). The second half wraps the key of the
// saves and never leaves the device; it cannot be worked out from the first.
async function accKeys(username, password) {
  const text = new TextEncoder();
  const base = await crypto.subtle.importKey('raw', text.encode(password), 'PBKDF2', false, ['deriveBits']);
  const bits = new Uint8Array(await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt: text.encode('neon-coast:' + username), iterations: ACC_ROUNDS }, base, 512));
  return { auth: accB64(bits.subarray(0, 32)), wrap: bits.slice(32) };
}
async function accDerive(username, password) {
  return (await accKeys(username, password)).auth;
}
async function accHash(text) {
  return new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text)));
}
// AES-256-GCM: twelve random bytes, then what is locked; base64url
async function accSeal(rawKey, bytes) {
  const key = await crypto.subtle.importKey('raw', rawKey, 'AES-GCM', false, ['encrypt']);
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const sealed = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, bytes));
  const out = new Uint8Array(12 + sealed.length);
  out.set(iv);
  out.set(sealed, 12);
  return accB64(out);
}
async function accUnseal(rawKey, text) {
  const key = await crypto.subtle.importKey('raw', rawKey, 'AES-GCM', false, ['decrypt']);
  const bytes = accBytes(text);
  return new Uint8Array(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: bytes.subarray(0, 12) }, key, bytes.subarray(12)));
}
function accNewCode() {
  let letters = '';
  for (const byte of crypto.getRandomValues(new Uint8Array(16))) letters += ACC_CODE[byte % 32];     // 80 bits
  return letters.match(/.{4}/g).join('-');
}
// from a recovery code: what proves it to the server, and what unwraps the key of the saves (never sent)
async function accCodeKeys(code) {
  const plain = String(code).toUpperCase().replace(/[^A-Z0-9]/g, '');
  return { auth: accB64(await accHash('neon-coast-recovery-auth:' + plain)), wrap: await accHash('neon-coast-recovery-wrap:' + plain) };
}
// a new recovery code, and the key of the saves wrapped under it and under the password
async function accLocks(dataKey, passwordWrap) {
  const code = accNewCode();
  const fromCode = await accCodeKeys(code);
  return { code, recoveryKey: fromCode.auth, wrapPw: await accSeal(passwordWrap, dataKey), wrapRc: await accSeal(fromCode.wrap, dataKey) };
}
function accClock() {
  const now = new Date();
  return String(now.getHours()).padStart(2, '0') + ':' + String(now.getMinutes()).padStart(2, '0');
}

// ---------- the two saves ----------
function accLocal(map) {
  if (map === ACC_MAP) return save;
  const stored = accGet(ACC_SAVES[map]);
  return stored && typeof stored === 'object' ? stored : null;
}
// what counts as a change of a save: everything but the moment of the note and what belongs to the device.
// A page that is put away while paused writes the same save again; that must not make it the newer one,
// or a PC left on its pause screen would overwrite what was played on the phone since.
function accPrint() {
  return JSON.stringify(save, (key, value) => (key === 'at' || ACC_DEVICE.includes(key) ? undefined : value));
}
// the same of any save, whatever order its fields were written in: to tell whether two saves say the same
function accCanon(data) {
  const tidy = (value, top) => {
    if (Array.isArray(value)) return value.map((item) => tidy(item, false));
    if (!value || typeof value !== 'object') return value;
    const out = {};
    for (const key of Object.keys(value).sort()) {
      if (key === 'at' || (top && ACC_DEVICE.includes(key))) continue;
      out[key] = tidy(value[key], false);
    }
    return out;
  };
  return JSON.stringify(tidy(data, true));
}
let accSeen = '';
// `id` names this save; `ids` names it and the saves it was built on, newest first (see accArrived)
function accBlob(id) {
  const ids = (id ? [id] : []).concat(accBase.ids || []).slice(0, ACC_CHAIN);
  return JSON.stringify({ v: 1, id: id || '', ids, at: { city: accMeta.city, batam: accMeta.batam }, city: accLocal('city'), batam: accLocal('batam') });
}
function accIsSave(data) {
  return !!data && typeof data === 'object' && !Array.isArray(data);
}
// what the account held when this device last agreed with it: the common start of the next merge
function accSetBase(remote, version) {
  accBase.v = version;
  for (const map of ['city', 'batam']) accBase[map] = remote && accIsSave(remote[map]) ? JSON.parse(JSON.stringify(remote[map])) : null;
  accBase.ids = remote && Array.isArray(remote.ids) ? remote.ids.filter((id) => typeof id === 'string').slice(0, ACC_CHAIN) : [];
  accSet(ACC_BASE, acc.token ? accBase : null);
}
// A save can reach the server while its answer never reaches this device: the phone went into a pocket,
// the tab was closed, the network dropped on the way back. The device then still believes the account
// holds the save from before, and would add what it earned since to a copy that has it already.
// So every save that leaves is noted first, with a name. A copy of the account that names one of them
// was built on it: that save, not the older one, is the common start.
function accSentList() {
  const list = accGet(ACC_SENT);
  return Array.isArray(list) ? list.filter((item) => item && typeof item.id === 'string') : [];
}
function accSentNote(id, text) {
  const sent = JSON.parse(text);
  accSet(ACC_SENT, [{ id, city: sent.city, batam: sent.batam }].concat(accSentList()).slice(0, 4));
}
function accSentDrop(id) {
  const rest = id ? accSentList().filter((item) => item.id !== id) : [];
  accSet(ACC_SENT, rest.length ? rest : null);
}
function accArrived(remote) {
  const ids = remote && Array.isArray(remote.ids) ? remote.ids : [];
  if (!ids.length) return;
  let found = null;
  let place = ids.length;
  for (const item of accSentList()) {
    const at = ids.indexOf(item.id);
    if (at >= 0 && at < place) {
      found = item;
      place = at;
    }
  }
  if (!found) return;
  for (const map of ['city', 'batam']) accBase[map] = accIsSave(found[map]) ? found[map] : null;
  accSentDrop('');
}
// Two devices played the same map since they last agreed (`base`). Nothing either of them did is dropped:
// - cash and counts: what the other device has now, plus what this one earned or spent since (never below 0)
// - records and story progress: the better figure
// - packages, sightings, jumps, property: found or bought on either is kept
// - the spot, the vehicle, the hour, the destination and the rest: from the device that leads
// One thing is paid twice: the same property or tune-up bought on both devices in between.
function accMerge(base, mine, theirs, mineLeads) {
  const lead = mineLeads ? mine : theirs;
  const other = mineLeads ? theirs : mine;
  const out = Object.assign({}, other, lead);
  const num = (value) => (typeof value === 'number' && Number.isFinite(value) ? value : 0);
  for (const key of ACC_SUM) {
    if (!(key in mine) && !(key in theirs)) continue;
    out[key] = Math.max(0, num(theirs[key]) + num(mine[key]) - num(base[key]));
  }
  for (const key of ACC_MAX) {
    if (!(key in mine) && !(key in theirs)) continue;
    out[key] = Math.max(num(mine[key]), num(theirs[key]));
  }
  for (const key of ACC_ALL) {
    const seen = new Set();
    out[key] = [].concat(Array.isArray(lead[key]) ? lead[key] : [], Array.isArray(other[key]) ? other[key] : []).filter((item) => {
      const mark = JSON.stringify(item);
      return seen.has(mark) ? false : !!seen.add(mark);
    });
  }
  // property: owned on either device; the rent that waits is the larger of the two
  const props = {};
  for (const side of [mine.props, theirs.props]) {
    for (const id of Object.keys(accIsSave(side) ? side : {})) props[id] = Math.max(num(props[id]), num(side[id]));
  }
  if ('props' in mine || 'props' in theirs) out.props = props;
  // Batam, the places gone to lately, newest first: what either device added since they agreed (the leading
  // device's first), then what both had already; each place once
  if (Array.isArray(mine.bWent) || Array.isArray(theirs.bWent)) {
    const mark = (went) => (Array.isArray(went) ? went[0] + '|' + went[1] : JSON.stringify(went));
    const list = (side) => (Array.isArray(side.bWent) ? side.bWent : []);
    const old = new Set(list(base).map(mark));
    const fresh = (side) => list(side).filter((went) => !old.has(mark(went)));
    const seen = new Set();
    const kept = typeof B_WENT_KEPT === 'number' ? B_WENT_KEPT : 5;
    out.bWent = [].concat(fresh(lead), fresh(other), list(lead), list(other)).filter((went) => (seen.has(mark(went)) ? false : !!seen.add(mark(went)))).slice(0, kept);
  }
  return out;
}
// put a save in the place of this device's save of a map; picture, sound and steering stay the device's own
function accPut(map, data, quiet) {
  const mine = accLocal(map) || {};
  const next = Object.assign({}, data);
  for (const key of ACC_DEVICE) {
    if (key in mine) next[key] = mine[key];
    else delete next[key];
  }
  if (accLocal(map)) accSet(ACC_BACKUP + map, accLocal(map));      // what this device had, kept once
  if (map !== ACC_MAP) {
    accSet(ACC_SAVES[map], next);
    return;
  }
  for (const key of Object.keys(save)) delete save[key];
  Object.assign(save, SAVE_DEFAULTS, next);
  save.packages = (Array.isArray(save.packages) ? save.packages : []).slice();
  save.props = Object.assign({}, save.props);
  save.spotted = (Array.isArray(save.spotted) ? save.spotted : []).slice();
  save.jumps = (Array.isArray(save.jumps) ? save.jumps : []).slice();
  accSet(ACC_SAVES[map], save);
  accSeen = accPrint();
  if (quiet) return;               // in the middle of a game: the figures on the screen follow by themselves
  applySettings();
  renderSettings();
}
function accAdopt(map, data) {
  acc.adopted++;
  accPut(map, data, false);
}
// take from the server's copy what is new there; true when this device holds something the server has not.
// On signing in to an account that exists (`theirsFirst`), what the account holds is taken whatever the
// dates say: a phone that was played for a minute before signing in must not wipe the account.
function accTake(remote, theirsFirst) {
  let ahead = false;
  accArrived(remote);
  for (const map of ['city', 'batam']) {
    const theirs = remote && remote.at && Number.isFinite(remote.at[map]) ? remote.at[map] : 0;
    const mine = accMeta[map] || 0;
    const usable = !!remote && accIsSave(remote[map]);
    const local = accLocal(map);
    const playing = map === ACC_MAP && state !== 'title';
    if (usable && local && accBase[map] && !theirsFirst) {
      // both devices started from the same save: what matters is who changed it since, not whose clock is later
      const was = accCanon(accBase[map]);
      const there = accCanon(remote[map]) !== was;
      const here = accCanon(local) !== was;
      if (!there) {
        if (here) ahead = true;
      } else if (accCanon(local) === accCanon(remote[map])) {
        accMeta[map] = theirs;            // both say the same already: nothing to put together
      } else if (here || playing) {
        const merged = accMerge(accBase[map], local, remote[map], playing || mine >= theirs);
        // a job that runs on this device counts itself up when it ends: the story is not moved under it
        if (playing && typeof mission === 'object' && mission && mission.active && 'mission' in local) merged.mission = local.mission;
        accPut(map, merged, playing);
        acc.merged++;
        if (accCanon(accLocal(map)) === accCanon(remote[map])) {
          accMeta[map] = theirs;
        } else {
          accMeta[map] = Math.max(Date.now(), theirs + 1);
          ahead = true;
        }
        if (playing && here && typeof hint === 'function') hint('Your other device played too: both are kept. Cash is now $' + save.money.toLocaleString('en-US') + '.', 6);
      } else {
        accAdopt(map, remote[map]);
        accMeta[map] = theirs;
      }
      continue;
    }
    if (usable && theirs > 0 && (theirs > mine || theirsFirst)) {
      // the map being played is never changed under the player: his own save is the newer one in a moment
      if (playing) {
        ahead = true;
        continue;
      }
      accAdopt(map, remote[map]);
      accMeta[map] = theirs;
    } else if (mine > theirs) {
      ahead = true;
    } else if (!mine && !theirs && accLocal(map)) {
      accMeta[map] = Date.now();        // a save from before there were accounts
      ahead = true;
    }
  }
  accSet(ACC_META, accMeta);
  return ahead;
}
// the account's copy made readable: null when there is none, false when this device cannot open it
async function accOpen(data) {
  if (!data || typeof data.blob !== 'string') return null;
  let text = data.blob;
  if (data.enc === 'e2e1') {
    if (!acc.key) return false;
    try {
      text = new TextDecoder().decode(await accUnseal(accBytes(acc.key), data.blob));
    } catch (err) {
      return false;
    }
  } else if (data.enc !== 'json') {
    return null;
  }
  try {
    const remote = JSON.parse(text);
    return remote && typeof remote === 'object' ? remote : null;
  } catch (err) {
    return null;
  }
}
function accForget(why) {
  Object.assign(acc, { user: '', token: '', key: '', version: 0, dirty: false, code: '', note: why || '' });
  accSetBase(null, 0);
  accSentDrop('');
  accStore();
  accRender();
}
// a device that was signed in before the saves were locked, or whose key does not open them: it signs in
// once more with the password, which is what its key is made from. The save on the device stays.
function accLockedOut() {
  accCall('POST', '/v1/logout').catch(() => {});
  accForget(ACC_SIGN_AGAIN);
}
async function accPush(keepalive) {
  if (!acc.token || acc.pushing) return;
  if (!acc.key) {
    accPull();                    // finds out whether the account can be reached, and says what to do
    return;
  }
  acc.pushing = true;
  try {
    for (let attempt = 0; attempt < 3; attempt++) {
      const mark = acc.mark;
      const id = accB64(crypto.getRandomValues(new Uint8Array(9)));
      const text = accBlob(id);
      const blob = await accSeal(accBytes(acc.key), new TextEncoder().encode(text));
      accSentNote(id, text);        // before it leaves: the answer may never come back
      const answer = await accCall('PUT', '/v1/state', { baseVersion: acc.version, enc: 'e2e1', blob }, keepalive);
      // the server took it, or refused it in words: only silence, or a server in trouble, leaves the note
      if (answer.status === 200) accSentDrop('');
      else if (answer.status < 500) accSentDrop(id);
      if (answer.status === 200) {
        // a save written while this one was on its way is not sent yet
        Object.assign(acc, { version: answer.data.version, dirty: acc.mark !== mark, lastPush: Date.now(), note: 'Saved to your account at ' + accClock() + '.' });
        acc.pushes++;
        accSetBase(JSON.parse(text), acc.version);
        if (acc.dirty && !acc.timer) {
          acc.timer = setTimeout(() => {
            acc.timer = 0;
            if (acc.dirty) accPush();
          }, 1500);
        }
        break;
      }
      if (answer.status === 409) {          // another device saved in between: put the two together, send again
        const remote = await accOpen(answer.data);
        if (remote === false) {
          acc.pushing = false;
          accLockedOut();
          return;
        }
        accTake(remote);
        acc.version = answer.data.version || 0;
        accSetBase(remote, acc.version);
        continue;
      }
      if (answer.status === 401) {
        accForget('Signed out on this device. Sign in again; nothing is lost here.');
        break;
      }
      acc.note = answer.status === 429 ? 'Saved on this device. The account takes no more saves today.' : 'Saved on this device. The server said ' + answer.status + '.';
      break;
    }
  } catch (err) {
    acc.note = 'No network: saved on this device, sent to your account later.';
  }
  acc.pushing = false;
  accStore();
  accRender();
}
async function accPull(theirsFirst) {
  if (!acc.token || acc.pulling) return;
  acc.pulling = true;
  accRender();
  try {
    const answer = await accCall('GET', '/v1/state');
    if (answer.status === 401) {
      acc.pulling = false;
      accForget('Signed out on this device. Sign in again; nothing is lost here.');
      return;
    }
    if (answer.status !== 200) throw new Error('status ' + answer.status);
    const remote = await accOpen(answer.data);
    if (remote === false || !acc.key) {
      acc.pulling = false;
      accLockedOut();
      return;
    }
    acc.pulls++;
    // an answer that a save of this device has overtaken on the way is old news: the next one will do
    const stale = (answer.data.version || 0) < acc.version;
    const ahead = stale ? acc.dirty : accTake(remote, theirsFirst === true);
    if (!stale) {
      acc.version = answer.data.version || 0;
      accSetBase(remote, acc.version);
    }
    acc.note = 'Up to date at ' + accClock() + '.';
    accStore();
    if (ahead) await accPush();
  } catch (err) {
    acc.note = 'No network: playing from the save on this device.';
  }
  acc.pulling = false;
  accRender();
}
function accSchedule() {
  const playing = state === 'play';
  if (acc.timer && playing) return;
  clearTimeout(acc.timer);
  const wait = playing ? Math.max(2000, ACC_PUSH_EVERY * 1000 - (Date.now() - acc.lastPush)) : 1500;
  acc.timer = setTimeout(() => {
    acc.timer = 0;
    if (acc.dirty) accPush();
  }, wait);
}

// ---------- signing in and out ----------
const ACC_SAID = { name_taken: 'That name is taken.', invalid_login: 'Wrong name or password.', invalid_recovery: 'Wrong name or recovery code.', rate_limited: 'Too many tries. Wait a quarter of an hour.' };
function accFields() {
  const username = $('acc-name').value.trim().toLowerCase();
  const password = $('acc-pass').value;
  if (!ACC_NAME.test(username)) return 'A name is 3 to 64 letters, digits or . _ - @ +, starting with a letter or a digit.';
  if (password.length < 8) return 'A password is 8 characters or more.';
  if (!window.crypto || !crypto.subtle) return 'This browser cannot sign in from here: open the game on its https address.';
  return { username, password };
}
async function accSign(kind) {
  if (acc.busy) return;
  const fields = accFields();
  if (typeof fields === 'string') {
    acc.note = fields;
    accRender();
    return;
  }
  const code = $('acc-code').value.trim();
  if (kind === 'recover' && code.replace(/[^a-z0-9]/gi, '').length !== 16) {
    acc.note = 'The recovery code is 16 letters and digits.';
    accRender();
    return;
  }
  acc.busy = true;
  acc.note = 'One moment: the password is being turned into two keys on this device.';
  accRender();
  try {
    const keys = await accKeys(fields.username, fields.password);
    const device = (touch.on ? 'phone' : 'computer') + ', ' + (navigator.platform || '').slice(0, 30);
    const who = { username: fields.username, device };
    let dataKey = null;           // the key of the saves
    let locks = null;             // a new recovery code and that key wrapped anew
    let answer;
    if (kind === 'signup') {
      dataKey = crypto.getRandomValues(new Uint8Array(32));
      locks = await accLocks(dataKey, keys.wrap);
      answer = await accCall('POST', '/v1/signup', Object.assign({ authKey: keys.auth, recoveryKey: locks.recoveryKey, wrapPw: locks.wrapPw, wrapRc: locks.wrapRc }, who));
    } else if (kind === 'login') {
      answer = await accCall('POST', '/v1/login', Object.assign({ authKey: keys.auth }, who));
      if (answer.status === 200 && answer.data.wrapPw) dataKey = await accUnseal(keys.wrap, answer.data.wrapPw).catch(() => false);
    } else {
      // in two steps: the code proves itself and gives the key of the saves back; then the new password,
      // that key wrapped under it and under a new code are set in one go, so a recovery that is cut off
      // half way has changed nothing
      const fromCode = await accCodeKeys(code);
      answer = await accCall('POST', '/v1/recover/open', { username: fields.username, recoveryKey: fromCode.auth });
      if (answer.status === 200) {
        dataKey = await accUnseal(fromCode.wrap, answer.data.wrapRc);
        locks = await accLocks(dataKey, keys.wrap);
        answer = await accCall('POST', '/v1/recover', Object.assign({ recoveryKey: fromCode.auth, newAuthKey: keys.auth, wrapPw: locks.wrapPw, wrapRc: locks.wrapRc, newRecoveryKey: locks.recoveryKey }, who));
      } else if (answer.status === 409 && answer.data.error === 'legacy_account') {
        // an account from before run 16: its code was made by the server and is sent as it is
        answer = await accCall('POST', '/v1/recover', Object.assign({ recoveryCode: code, newAuthKey: keys.auth }, who));
      }
    }
    if ((answer.status === 200 || answer.status === 201) && dataKey === false) {
      // cannot happen while the server keeps what it was given; said rather than guessed if it ever does
      acc.token = answer.data.token;
      await accCall('POST', '/v1/logout').catch(() => {});
      acc.token = '';
      acc.note = 'The password is right, but it does not open the saves of this account. Use the recovery code: Lost the password?';
    } else if (answer.status === 200 || answer.status === 201) {
      Object.assign(acc, { user: answer.data.username, token: answer.data.token, version: 0 });
      let upgraded = false;
      if (!dataKey) {
        // an account from before run 16: from now on its saves are locked too, and it gets a new recovery code
        dataKey = crypto.getRandomValues(new Uint8Array(32));
        locks = await accLocks(dataKey, keys.wrap);
        const set = await accCall('POST', '/v1/keys', { authKey: keys.auth, recoveryKey: locks.recoveryKey, wrapPw: locks.wrapPw, wrapRc: locks.wrapRc });
        if (set.status !== 200) {
          await accCall('POST', '/v1/logout').catch(() => {});
          Object.assign(acc, { user: '', token: '', busy: false, note: 'The server said ' + set.status + ' while the saves were being locked. Nothing was changed; try again.' });
          accRender();
          return;
        }
        upgraded = true;
      }
      Object.assign(acc, { key: accB64(dataKey), code: locks ? locks.code : '', mode: 'sign', note: '' });
      accSetBase(null, 0);
      accStore();
      for (const id of ['acc-pass', 'acc-code']) $(id).value = '';
      accSentDrop('');
      acc.busy = false;
      await accPull(kind !== 'signup');
      // the copy the server could read is replaced by a locked one at once
      if (upgraded && acc.token) await accPush();
    } else {
      acc.note = ACC_SAID[answer.data.error] || 'The server said ' + answer.status + '. Nothing was changed.';
    }
  } catch (err) {
    acc.note = err && err.name === 'OperationError' ? 'Wrong name or recovery code.' : 'No network: an account needs one to sign in. The game plays without.';
  }
  acc.busy = false;
  accRender();
}
// a new password: the server gets the new sign-in key and the key of the saves wrapped under the new
// password, and signs the other devices out. The saves themselves are not touched.
async function accPassword() {
  if (acc.busy || !acc.token) return;
  const now = $('acc-oldpass').value;
  const next = $('acc-newpass').value;
  if (now.length < 8 || next.length < 8) {
    acc.note = 'Type the password of now and a new one of 8 characters or more.';
    accRender();
    return;
  }
  if (now === next) {
    acc.note = 'The new password is the same as the one of now.';
    accRender();
    return;
  }
  if (!acc.key) {
    accLockedOut();
    return;
  }
  acc.busy = true;
  acc.note = 'One moment: both passwords are being turned into keys on this device.';
  accRender();
  try {
    const old = await accKeys(acc.user, now);
    const fresh = await accKeys(acc.user, next);
    const answer = await accCall('POST', '/v1/password', { authKey: old.auth, newAuthKey: fresh.auth, wrapPw: await accSeal(fresh.wrap, accBytes(acc.key)) });
    if (answer.status === 200) {
      for (const id of ['acc-oldpass', 'acc-newpass']) $(id).value = '';
      $('acc-passrow').classList.add('hidden');
      acc.note = 'The password is changed. Your other devices are signed out and ask for the new one; the recovery code stays the same.';
    } else if (answer.status === 401 && answer.data.error === 'unauthorized') {
      acc.busy = false;
      accForget('Signed out on this device. Sign in again; nothing is lost here.');
      return;
    } else {
      acc.note = answer.status === 401 ? 'Wrong password. Nothing was changed.' : answer.status === 429 ? ACC_SAID.rate_limited : 'The server said ' + answer.status + '. Nothing was changed.';
    }
  } catch (err) {
    acc.note = 'No network. Nothing was changed.';
  }
  acc.busy = false;
  accRender();
}
async function accOut() {
  if (acc.busy || !acc.token) return;
  acc.busy = true;
  if (acc.dirty) await accPush();
  try {
    await accCall('POST', '/v1/logout');
  } catch (err) {
    // the session ends on this device all the same
  }
  acc.busy = false;
  accForget('Signed out. The save stays on this device.');
}
async function accDelete() {
  if (acc.busy || !acc.token) return;
  const password = $('acc-delpass').value;
  if (password.length < 8) {
    acc.note = 'Type the password to delete the account.';
    accRender();
    return;
  }
  acc.busy = true;
  acc.note = 'One moment.';
  accRender();
  try {
    const answer = await accCall('DELETE', '/v1/account', { authKey: await accDerive(acc.user, password) });
    acc.busy = false;
    if (answer.status === 200) {
      $('acc-delpass').value = '';
      accForget('The account and its saves on the server are deleted. The save on this device stays.');
      return;
    }
    acc.note = answer.status === 401 ? 'Wrong password. Nothing was deleted.' : 'The server said ' + answer.status + '. Nothing was deleted.';
  } catch (err) {
    acc.note = 'No network. Nothing was deleted.';
  }
  acc.busy = false;
  accRender();
}

// ---------- what is shown ----------
function accRender() {
  const signed = !!acc.token;
  $('acc-out').classList.toggle('hidden', signed);
  $('acc-in').classList.toggle('hidden', !signed);
  $('acc-who').textContent = acc.user;
  $('acc-codebox').classList.toggle('hidden', !acc.code);
  $('acc-codetext').textContent = acc.code;
  const recover = acc.mode === 'recover';
  $('acc-code').classList.toggle('hidden', !recover);
  $('acc-login').classList.toggle('hidden', recover);
  $('acc-signup').classList.toggle('hidden', recover);
  $('acc-recover').classList.toggle('hidden', !recover);
  $('acc-pass').placeholder = recover ? 'New password (8 or more)' : 'Password (8 or more)';
  $('acc-forgot').textContent = recover ? 'Back to sign in' : 'Lost the password?';
  $('acc-status').textContent = acc.note;
  for (const button of document.querySelectorAll('#account button')) button.disabled = acc.busy && button.id !== 'acc-close';
  // the start buttons wait for the newer save, a few seconds at most
  for (const button of document.querySelectorAll('#title .buttons button')) button.disabled = acc.pulling && button.id !== 'btn-account' && button.id !== 'btn-install';
  $('btn-account').textContent = !signed ? 'Sign in' : acc.pulling ? acc.user + ' \u00b7 fetching' : acc.user + ' \u2713';
}
function accShow(open) {
  $('account').classList.toggle('hidden', !open);
  if (open) {
    accRender();
    if (!acc.token && !touch.on) $('acc-name').focus();
  }
}

{
  const stored = accGet(ACC_KEY);
  if (stored && typeof stored.token === 'string' && typeof stored.user === 'string') {
    Object.assign(acc, { user: stored.user, token: stored.token, key: /^[A-Za-z0-9_-]{43}$/.test(stored.key) ? stored.key : '', version: Number(stored.version) || 0 });
  }
  const base = accGet(ACC_BASE);
  if (acc.token && base && base.v === acc.version) {
    for (const map of ['city', 'batam']) accBase[map] = accIsSave(base[map]) ? base[map] : null;
    accBase.v = base.v;
    accBase.ids = Array.isArray(base.ids) ? base.ids.filter((id) => typeof id === 'string').slice(0, ACC_CHAIN) : [];
  }
  const meta = accGet(ACC_META);
  if (meta && typeof meta === 'object') {
    for (const map of ['city', 'batam']) accMeta[map] = Number.isFinite(meta[map]) ? meta[map] : 0;
  }
  accSeen = accPrint();
  const accPersistPlain = persist;
  persist = function () {
    accPersistPlain();
    // a setting tapped on the title screen is not progress: a new phone must not look newer than the account
    if (state === 'title') return;
    const now = accPrint();
    if (now !== accSeen) {
      accSeen = now;
      accMeta[ACC_MAP] = Date.now();
      accSet(ACC_META, accMeta);
      if (acc.token) {
        acc.dirty = true;
        acc.mark++;
      }
    }
    // also when nothing changed: a pause right after a save must still send it in a moment, not in a minute
    if (acc.token && acc.dirty) accSchedule();
  };
  $('btn-account').onclick = () => accShow(true);
  $('acc-close').onclick = () => accShow(false);
  $('acc-login').onclick = () => accSign('login');
  $('acc-signup').onclick = () => accSign('signup');
  $('acc-recover').onclick = () => accSign('recover');
  $('acc-forgot').onclick = () => {
    acc.mode = acc.mode === 'recover' ? 'sign' : 'recover';
    acc.note = acc.mode === 'recover' ? 'Type the name, the recovery code you wrote down and a new password.' : '';
    accRender();
  };
  $('acc-sync').onclick = () => accPull(false);
  $('acc-logout').onclick = accOut;
  $('acc-delete').onclick = () => {
    $('acc-passrow').classList.add('hidden');
    $('acc-delrow').classList.toggle('hidden');
  };
  $('acc-delgo').onclick = accDelete;
  $('acc-password').onclick = () => {
    $('acc-delrow').classList.add('hidden');
    $('acc-passrow').classList.toggle('hidden');
  };
  $('acc-passgo').onclick = accPassword;
  $('acc-codeok').onclick = () => {
    acc.code = '';
    accRender();
  };
  // what is typed here is not a key of the game
  for (const type of ['keydown', 'keyup', 'keypress']) $('account').addEventListener(type, (e) => e.stopPropagation());
  $('account').addEventListener('keydown', (e) => {
    if (e.key === 'Escape') accShow(false);
    if (e.key === 'Enter' && (e.target.id === 'acc-pass' || e.target.id === 'acc-code')) accSign(acc.mode === 'recover' ? 'recover' : 'login');
    if (e.key === 'Enter' && e.target.id === 'acc-delpass') accDelete();
    if (e.key === 'Enter' && e.target.id === 'acc-newpass') accPassword();
  });
  // the game put away: what is not sent yet goes now; back at the title: the other device may have played
  document.addEventListener('visibilitychange', () => {
    if (!acc.token) return;
    if (document.hidden && acc.dirty) {
      clearTimeout(acc.timer);
      acc.timer = 0;
      accPush(true);
    } else if (!document.hidden && state === 'title' && !acc.busy) {
      accPull();
    }
  });
  window.addEventListener('pagehide', () => {
    if (acc.token && acc.dirty) accPush(true);
  });
  window.addEventListener('online', () => {
    if (acc.token && acc.dirty) accPush();
  });
  window.NEON.account = { state: acc, meta: accMeta, base: accBase, pull: accPull, push: accPush, blob: accBlob, open: accOpen, merge: accMerge, api: accApi, show: accShow, derive: accDerive, cfg: { rounds: ACC_ROUNDS, every: ACC_PUSH_EVERY, device: ACC_DEVICE } };
  accRender();
  if (acc.token) accPull();
}
