'use strict';
// Neon Coast Batam as a desktop app (Windows, macOS, Linux): the game in a window of its own, drawn by this
// computer's graphics chip, with no browser around it and nothing to download after the first start.
//
//   NeonCoastBatam.exe                              play
//   NeonCoastBatam.exe --self-test=out.json         start a game by itself, count the pictures, write what it saw, leave
//   NeonCoastBatam.exe --measure=out.json           gate B5 of test/batam_busy.py on this computer (measure/), then leave
//       --rounds=3     rounds of the measurement        --phone     draw as the tests' phone (844 x 390, touch)
//       --profile=dir  where the saved game is kept (the tests use a folder of their own)
//
// The files of site/ (tools/preview_site.py lays them) are answered as http://127.0.0.1:8765/ from inside the
// app: no port is opened, the page has a real address (so the saved game stays, and signing in works: the
// sync server already knows this address), and a request to anywhere else goes out as usual.
const { app, BrowserWindow, Menu, net, protocol, session, shell } = require('electron');
const fs = require('fs');
const os = require('os');
const path = require('path');

const ORIGIN = 'http://127.0.0.1:8765';
const SITE = path.join(__dirname, 'site');
const TYPES = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.json': 'application/json',
  '.webmanifest': 'application/manifest+json', '.png': 'image/png', '.ico': 'image/x-icon',
};

function option(name) {
  const hit = process.argv.find((arg) => arg === '--' + name || arg.startsWith('--' + name + '='));
  if (hit === undefined) return null;
  return hit.includes('=') ? hit.slice(hit.indexOf('=') + 1) : '';
}
const selfTest = option('self-test');
const measure = option('measure');
const scripted = selfTest !== null || measure !== null;
const phone = option('phone') !== null;
const rounds = Math.max(1, Math.min(7, Number(option('rounds')) || 3));
const sleep = (ms) => new Promise((done) => setTimeout(done, ms));

let profile = option('profile');
let ownProfile = false;
if (scripted && !profile) {
  // a measurement never touches the player's saved game
  profile = fs.mkdtempSync(path.join(os.tmpdir(), 'neon-coast-batam-'));
  ownProfile = true;
}
if (profile) app.setPath('userData', path.resolve(profile));

app.commandLine.appendSwitch('ignore-gpu-blocklist');
app.commandLine.appendSwitch('force_high_performance_gpu');
app.commandLine.appendSwitch('autoplay-policy', 'no-user-gesture-required');
if (scripted) {
  // count what the chip can draw, not what the screen shows; and keep drawing when the window is covered
  app.commandLine.appendSwitch('disable-gpu-vsync');
  app.commandLine.appendSwitch('disable-frame-rate-limit');
  app.commandLine.appendSwitch('disable-background-timer-throttling');
  app.commandLine.appendSwitch('disable-renderer-backgrounding');
  app.commandLine.appendSwitch('disable-backgrounding-occluded-windows');
  // Windows tells the page when another window covers it, and the page then stops drawing: two of ten rounds read 1 and 2
  // pictures a second while somebody was working on the computer
  app.commandLine.appendSwitch('disable-features', 'CalculateNativeWinOcclusion');
}
app.userAgentFallback = app.userAgentFallback + ' NeonCoastApp/' + app.getVersion();

if (!scripted && !app.requestSingleInstanceLock()) app.quit();

function serve(request) {
  const url = new URL(request.url);
  if (url.origin !== ORIGIN) return net.fetch(request, { bypassCustomProtocolHandlers: true });
  let name = decodeURIComponent(url.pathname);
  if (name.endsWith('/')) name += 'index.html';
  const file = path.normalize(path.join(SITE, name));
  if (!file.startsWith(SITE + path.sep) || !fs.existsSync(file) || !fs.statSync(file).isFile()) {
    return new Response('not found', { status: 404, headers: { 'content-type': 'text/plain' } });
  }
  return new Response(fs.readFileSync(file), {
    headers: { 'content-type': TYPES[path.extname(file)] || 'application/octet-stream', 'cache-control': 'no-store' },
  });
}

function makeWindow() {
  const win = new BrowserWindow({
    width: phone ? 844 : 1280, height: phone ? 390 : 720, useContentSize: true, minWidth: 480, minHeight: 300,
    backgroundColor: '#080a18', title: 'Neon Coast Batam', autoHideMenuBar: true, show: !scripted,
    icon: path.join(__dirname, 'icon.png'),
    webPreferences: { contextIsolation: true, nodeIntegration: false, sandbox: true, backgroundThrottling: !scripted },
  });
  win.on('page-title-updated', (event) => event.preventDefault());
  if (scripted) win.showInactive();                 // a measurement does not take the keyboard from whoever is working
  // a link out of the game (the credits) opens in the browser; the window itself never leaves the game
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https:\/\//.test(url)) shell.openExternal(url);
    return { action: 'deny' };
  });
  win.webContents.on('will-navigate', (event, url) => {
    if (new URL(url).origin !== ORIGIN) {
      event.preventDefault();
      if (/^https:\/\//.test(url)) shell.openExternal(url);
    }
  });
  // F11 or Alt+Enter: the whole screen and back
  win.webContents.on('before-input-event', (event, input) => {
    if (input.type !== 'keyDown') return;
    if (input.key === 'F11' || (input.key === 'Enter' && input.alt)) {
      win.setFullScreen(!win.isFullScreen());
      event.preventDefault();
    }
  });
  return win;
}

async function asPhone(win) {
  // what test/batam_busy.py hands its browser: 844 x 390 at 2, a touch screen
  const dbg = win.webContents.debugger;
  dbg.attach('1.3');
  await dbg.sendCommand('Emulation.setDeviceMetricsOverride', { width: 844, height: 390, deviceScaleFactor: 2, mobile: true });
  await dbg.sendCommand('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 5 });
}

async function chip(win) {
  const info = await app.getGPUInfo('basic').catch(() => null);
  const drawnBy = await win.webContents.executeJavaScript(`(() => {
    const own = document.querySelector('canvas');            // the game's own context: a second one disturbed the Android emulator's drawing
    const gl = own && (own.getContext('webgl2') || own.getContext('webgl'));
    if (!gl) return null;
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    return gl.getParameter(ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER);
  })()`, true).catch(() => null);
  return { drawnBy, devices: info && info.gpuDevice ? info.gpuDevice.map((d) => ({ vendor: d.vendorId, device: d.deviceId, active: !!d.active })) : null };
}

function versions() {
  return { app: app.getVersion(), electron: process.versions.electron, chrome: process.versions.chrome, system: os.type() + ' ' + os.release() + ' ' + os.arch(), packed: app.isPackaged };
}

async function until(win, code, what, limit) {
  const t0 = Date.now();
  for (;;) {
    let ok = false;
    try { ok = await win.webContents.executeJavaScript(code, true); } catch (err) { ok = false; }
    if (ok) return;
    if (Date.now() - t0 > limit) throw new Error('waited ' + limit / 1000 + ' s for ' + what);
    await sleep(250);
  }
}

// start a new game on the Batam map, let the streets fill, count the pictures of three seconds
async function runSelfTest(win, report) {
  const js = (code) => win.webContents.executeJavaScript(code, true);
  await win.loadURL(ORIGIN + '/batam/#batam');
  if (option('race-test') !== null) {
    report.page = await js(`({title: document.title, game: !!window.NEON, line: document.body.innerText.slice(0,90)})`);
    if (!report.page.game) throw new Error('Game not loaded');
  }
  await until(win, "!!(window.NEON && NEON.state === 'title' && NEON.batam && NEON.batam.phys)", 'the title screen', 240000);
  report.loadSeconds = (Date.now() - report.t0) / 1000;
  report.atStart = await js(`(async () => ({
    address: location.href, agent: navigator.userAgent, secure: isSecureContext, cryptoForSignIn: !!(window.crypto && crypto.subtle),
    stored: Object.keys(localStorage).sort(),
    installNoteHidden: document.getElementById('installnote').classList.contains('hidden'),
    serviceWorkers: navigator.serviceWorker ? (await navigator.serviceWorker.getRegistrations()).length : 0,
    buttons: [...document.querySelectorAll('button')].filter((b) => b.offsetParent).map((b) => b.id || b.textContent.trim()).slice(0, 30),
    map: NEON.batam ? 'batam' : 'city', bytes: document.documentElement.outerHTML.length,
  }))()`);
  report.chip = await chip(win);
  if (option('race-test') !== null) {
    await js("document.getElementById('btn-race').click()");
    report.races = await js('NEON.circuits.map(c => c.name)');
    await js("document.querySelector('#courses button').click()");
    await sleep(2300);
    const picture = await win.webContents.capturePage();
    fs.writeFileSync(path.resolve(option('race-test')),picture.toPNG());
    await js('NEON.keys.KeyW = true');
    await until(win,'NEON.trial.next > 1', 'the first gate', 40000);
    await js('NEON.pause()');
    report.gate = await js('NEON.trial.next');
    await js("document.getElementById('btn-retry').click()");
    report.retry = await js('NEON.trial.time === 0 && NEON.trial.next === 1');
    await js("NEON.pause(); document.getElementById('btn-quit').click()");
    report.raceExit = await js("NEON.state === 'title' && !NEON.trial.active");
    if (!report.retry || !report.raceExit || report.races.length !== 3) throw new Error('race check failed');
  }
  await js("document.getElementById('btn-new').click()");
  await until(win, "NEON.state === 'play'", 'the game to start', 120000);
  await sleep(8000);
  report.play = await js(`new Promise((done) => {
    let frames = 0; const t0 = performance.now();
    const say = () => {
      const canvas = document.querySelector('canvas');
      done({ rate: frames / ((performance.now() - t0) / 1000), state: NEON.state, vehicles: NEON.vehicles.length, people: NEON.peds.length,
        drawnAt: canvas ? [canvas.width, canvas.height] : null, gfx: { ratio: NEON.gfx.ratio, shadows: NEON.gfx.shadows, glow: NEON.gfx.glow } });
    };
    const tick = () => { frames++; performance.now() - t0 < 3000 ? requestAnimationFrame(tick) : say(); };
    requestAnimationFrame(tick);
    setTimeout(say, 15000);
  })`);
  // leave the page as a player closing the window does, then read what stayed behind
  await win.loadURL(ORIGIN + '/measure/');
  report.atEnd = await js('({ stored: Object.keys(localStorage).sort() })');
  const start = report.atStart;
  report.ok = start.address.startsWith(ORIGIN + '/batam/') && / NeonCoastApp\//.test(start.agent) && start.secure && start.cryptoForSignIn
    && start.installNoteHidden && start.serviceWorkers === 0 && start.map === 'batam'
    && report.play.state === 'play' && report.play.rate >= 1 && report.play.vehicles > 0 && report.faults.length === 0;
}

async function runMeasure(win, report) {
  const js = (code) => win.webContents.executeJavaScript(code, true);
  await win.loadURL(ORIGIN + '/measure/?rounds=' + rounds);
  report.chip = await chip(win);
  await js("document.getElementById('go').click()");
  await until(win, '!!window.measured', 'the measurement', rounds * 2 * 200000);
  report.measured = await js('window.measured');
  report.ok = !!report.measured.ok;
}

app.whenReady().then(async () => {
  if (process.platform === 'darwin') {
    Menu.setApplicationMenu(Menu.buildFromTemplate([
      { role: 'appMenu' }, { role: 'editMenu' },
      { label: 'View', submenu: [{ role: 'togglefullscreen' }] }, { role: 'windowMenu' },
    ]));
  } else Menu.setApplicationMenu(null);
  protocol.handle('http', serve);
  const win = makeWindow();
  if (option('race-test') !== null) {
    win.webContents.on('console-message', e => console.log(e.message));
    win.webContents.on('did-finish-load', () => console.log('Loaded', win.webContents.getURL()));
  }
  if (!scripted) {
    app.on('second-instance', () => { if (win.isMinimized()) win.restore(); win.focus(); });
    app.on('window-all-closed', () => app.quit());
    win.maximize();
    await win.loadURL(ORIGIN + '/batam/#batam');
    if (option('afterglow') !== null) {
      await win.webContents.executeJavaScript(`
        document.getElementById('btn-race').click();
        document.querySelector('#courses button').click();
      `);
      if (option('preview') !== null) {
        await sleep(2700);
        const view = await win.webContents.capturePage();
        fs.writeFileSync(path.resolve(option('preview')),view.toPNG());
      }
    }
    return;
  }
  const out = path.resolve(selfTest !== null ? selfTest || 'self-test.json' : measure || 'measure.json');
  const report = { mode: selfTest !== null ? 'self-test' : 'measure', ok: false, phone, at: new Date().toISOString(), t0: Date.now(), versions: versions(), faults: [], noted: [] };
  // older versions hand the level as a number and the text as arguments, newer ones both on the event
  win.webContents.on('console-message', (event, level, message) => {
    const grade = typeof level === 'number' ? level : event.level;
    if (grade !== 3 && grade !== 'error') return;
    const text = String(typeof message === 'string' ? message : event.message).slice(0, 300);
    // a script that broke fails the test; anything else the page complained of (a computer without a sound device) is written down
    (/^Uncaught/.test(text) ? report.faults : report.noted).push(text);
  });
  win.webContents.on('render-process-gone', (event, details) => report.faults.push('the page was lost: ' + details.reason));
  let left = false;
  const leave = async (fault) => {
    if (left) return;
    left = true;
    if (fault) { report.fault = fault; report.ok = false; }
    report.seconds = (Date.now() - report.t0) / 1000;
    delete report.t0;
    fs.mkdirSync(path.dirname(out), { recursive: true });
    fs.writeFileSync(out, JSON.stringify(report, null, 2) + '\n');
    await Promise.race([Promise.resolve(session.defaultSession.flushStorageData()), sleep(3000)]);
    await sleep(600);
    if (!win.isDestroyed()) win.destroy();
    if (ownProfile) { try { fs.rmSync(profile, { recursive: true, force: true }); } catch (err) { /* the system clears its temporary folder */ } }
    app.exit(report.ok ? 0 : 1);
  };
  // whatever happens, a report is written and the app leaves: nothing waits on a window that never answers
  setTimeout(() => leave('gave up after ' + (selfTest !== null ? 8 : 4 + rounds * 3) + ' minutes'), (selfTest !== null ? 8 : 4 + rounds * 3) * 60000);
  try {
    if (phone) {
      await win.loadURL(ORIGIN + '/measure/');        // the phone's screen is set on a page that is there, before the game is loaded
      await asPhone(win);
    }
    await (selfTest !== null ? runSelfTest(win, report) : runMeasure(win, report));
    await leave('');
  } catch (err) {
    await leave(String(err && err.message || err));
  }
});
