// ---------- part 6: an account, if you want one ----------
// Added in run 15. Without an account nothing here does anything: no request leaves the page and the save
// stays in this browser, as before. With one, the saves of both maps are kept on a small server as well
// (server/worker.js: one Cloudflare Worker) and follow the player to another phone or PC.
// - The password never leaves the device as typed. A key is derived from it here (PBKDF2-SHA256, 600,000
//   rounds, salted with the name) and only that key is sent; the server stores a salted hash of the key.
// - What is kept there: the two saves as they lie in this browser's storage. The server can read them.
// - Two devices that differ: the newer save of each map wins whole. Picture quality, sound and the kind of
//   steering belong to the device and are never taken from another one.
const ACC_API = 'https://neon-coast-sync.juwenmondial.workers.dev';
const ACC_KEY = 'neon-coast-account-v1';       // who is signed in on this device
const ACC_META = 'neon-coast-sync-v1';         // when each map's save last changed on this device
const ACC_BACKUP = 'neon-coast-before-sync-';  // + the map: the save of this device that an account's save replaced last
const ACC_URL = 'neon-coast-sync-url';         // another server, for the checks (test/batam_resume.py)
const ACC_SAVES = { city: 'neon-coast-save-v1', batam: 'neon-coast-batam-v1' };
const ACC_MAP = BATAM ? 'batam' : 'city';
const ACC_DEVICE = ['quality', 'sound', 'steer'];
const ACC_ROUNDS = 600000;
const ACC_PATIENCE = 9;                        // seconds a request may take
const ACC_PUSH_EVERY = 60;                     // seconds between two saves sent while the game is played
const ACC_NAME = /^[a-z0-9][a-z0-9._@+-]{2,63}$/;
const acc = { user: '', token: '', version: 0, busy: false, pulling: false, pushing: false, dirty: false, mark: 0, lastPush: 0, timer: 0, note: '', code: '', requests: 0, mode: 'sign', pushes: 0, pulls: 0, adopted: 0 };
const accMeta = { city: 0, batam: 0 };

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
  accSet(ACC_KEY, acc.token ? { user: acc.user, token: acc.token, version: acc.version } : null);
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
  const stop = keepalive || typeof AbortController === 'undefined' ? null : new AbortController();
  const giveUp = stop ? setTimeout(() => stop.abort(), ACC_PATIENCE * 1000) : 0;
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
async function accDerive(username, password) {
  const text = new TextEncoder();
  const base = await crypto.subtle.importKey('raw', text.encode(password), 'PBKDF2', false, ['deriveBits']);
  const bits = await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt: text.encode('neon-coast:' + username), iterations: ACC_ROUNDS }, base, 256);
  let binary = '';
  for (const byte of new Uint8Array(bits)) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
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
let accSeen = '';
function accBlob() {
  return JSON.stringify({ v: 1, at: { city: accMeta.city, batam: accMeta.batam }, city: accLocal('city'), batam: accLocal('batam') });
}
function accAdopt(map, data) {
  const mine = accLocal(map) || {};
  const next = Object.assign({}, data);
  for (const key of ACC_DEVICE) {
    if (key in mine) next[key] = mine[key];
    else delete next[key];
  }
  acc.adopted++;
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
  applySettings();
  renderSettings();
}
// take from the server's copy what is newer there; true when this device holds something newer.
// On signing in to an account that exists (`theirsFirst`), what the account holds is taken whatever the
// dates say: a phone that was played for a minute before signing in must not wipe the account.
function accTake(remote, theirsFirst) {
  let ahead = false;
  for (const map of ['city', 'batam']) {
    const theirs = remote && remote.at && Number.isFinite(remote.at[map]) ? remote.at[map] : 0;
    const mine = accMeta[map] || 0;
    const usable = remote && remote[map] && typeof remote[map] === 'object' && !Array.isArray(remote[map]);
    if (usable && theirs > 0 && (theirs > mine || theirsFirst)) {
      // the map being played is never changed under the player: his own save is the newer one in a moment
      if (map === ACC_MAP && state !== 'title') {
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
function accParse(data) {
  if (!data || data.enc !== 'json' || typeof data.blob !== 'string') return null;
  try {
    const remote = JSON.parse(data.blob);
    return remote && typeof remote === 'object' ? remote : null;
  } catch (err) {
    return null;
  }
}
function accForget(why) {
  Object.assign(acc, { user: '', token: '', version: 0, dirty: false, code: '', note: why || '' });
  accStore();
  accRender();
}
async function accPush(keepalive) {
  if (!acc.token || acc.pushing) return;
  acc.pushing = true;
  try {
    for (let attempt = 0; attempt < 3; attempt++) {
      const mark = acc.mark;
      const answer = await accCall('PUT', '/v1/state', { baseVersion: acc.version, enc: 'json', blob: accBlob() }, keepalive);
      if (answer.status === 200) {
        // a save written while this one was on its way is not sent yet
        Object.assign(acc, { version: answer.data.version, dirty: acc.mark !== mark, lastPush: Date.now(), note: 'Saved to your account at ' + accClock() + '.' });
        acc.pushes++;
        if (acc.dirty && !acc.timer) {
          acc.timer = setTimeout(() => {
            acc.timer = 0;
            if (acc.dirty) accPush();
          }, 1500);
        }
        break;
      }
      if (answer.status === 409) {          // another device saved in between: take what is newer there, send again
        acc.version = answer.data.version || 0;
        accTake(accParse(answer.data));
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
    acc.version = answer.data.version || 0;
    acc.pulls++;
    const ahead = accTake(accParse(answer.data), theirsFirst === true);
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
  acc.note = 'One moment: the password is being turned into a key on this device.';
  accRender();
  try {
    const authKey = await accDerive(fields.username, fields.password);
    const device = (touch.on ? 'phone' : 'computer') + ', ' + (navigator.platform || '').slice(0, 30);
    const body = kind === 'recover' ? { username: fields.username, recoveryCode: code, newAuthKey: authKey, device } : { username: fields.username, authKey, device };
    const answer = await accCall('POST', '/v1/' + kind, body);
    if (answer.status === 200 || answer.status === 201) {
      Object.assign(acc, { user: answer.data.username, token: answer.data.token, version: 0, code: answer.data.recoveryCode || '', mode: 'sign', note: '' });
      accStore();
      for (const id of ['acc-pass', 'acc-code']) $(id).value = '';
      acc.busy = false;
      await accPull(kind !== 'signup');
    } else {
      acc.note = ACC_SAID[answer.data.error] || 'The server said ' + answer.status + '. Nothing was changed.';
    }
  } catch (err) {
    acc.note = 'No network: an account needs one to sign in. The game plays without.';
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
  if (stored && typeof stored.token === 'string' && typeof stored.user === 'string') Object.assign(acc, { user: stored.user, token: stored.token, version: Number(stored.version) || 0 });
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
  $('acc-delete').onclick = () => $('acc-delrow').classList.toggle('hidden');
  $('acc-delgo').onclick = accDelete;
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
  window.NEON.account = { state: acc, meta: accMeta, pull: accPull, push: accPush, blob: accBlob, api: accApi, show: accShow, derive: accDerive, cfg: { rounds: ACC_ROUNDS, every: ACC_PUSH_EVERY, device: ACC_DEVICE } };
  accRender();
  if (acc.token) accPull();
}
