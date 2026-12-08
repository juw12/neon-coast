// The account of part 6 between pretend devices, outside a browser: node test/account_logic.mjs
// It starts the sync server of server/local.mjs (the same worker.js that runs on Cloudflare, on an empty
// store in memory), loads src/06-account.js once per "device" with a storage of its own, and plays the
// cases a save has to survive. No picture is drawn here: what a person sees is checked in a real browser by
// test/batam_resume.py. Needs node 24 or newer.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { spawn } from "node:child_process";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const PORT = 8791;
const API = "http://127.0.0.1:" + PORT;
const CODE = fs.readFileSync(path.join(ROOT, "src", "06-account.js"), "utf8");
const results = [];

function check(name, pass, detail = "") {
  results.push(Boolean(pass));
  console.log(`${pass ? "PASS" : "FAIL"}  A${results.length}  ${name}${detail ? "  [" + detail + "]" : ""}`);
}

// one browser on one device: its storage, the page's elements, the game's own names that part 6 uses
function device(map, storage = {}, api = API) {
  const elements = {};
  const element = (id) => {
    if (!elements[id]) {
      const classes = new Set();
      elements[id] = {
        id, value: "", textContent: "", placeholder: "", disabled: false, onclick: null,
        classList: { toggle: (name, on) => (on ? classes.add(name) : classes.delete(name)), add: (name) => classes.add(name), remove: (name) => classes.delete(name), contains: (name) => classes.has(name) },
        addEventListener() {}, focus() {},
      };
    }
    return elements[id];
  };
  const localStorage = {
    getItem: (key) => (key in storage ? storage[key] : null),
    setItem: (key, value) => { storage[key] = String(value); },
    removeItem: (key) => { delete storage[key]; },
  };
  storage["neon-coast-sync-url"] = api;
  const saveKey = map === "batam" ? "neon-coast-batam-v1" : "neon-coast-save-v1";
  const body = `
    let state = 'title';
    const SAVE_DEFAULTS = { money: 200, mission: 0, packages: [], props: {}, spotted: [], jumps: [], quality: 2, sound: 1, steer: 0 };
    const save = Object.assign({}, SAVE_DEFAULTS, JSON.parse(localStorage.getItem(saveKey) || '{}'));
    let persist = function () { localStorage.setItem(saveKey, JSON.stringify(save)); };
    let renderSettings = function () { shown.renders++; };
    const applySettings = function () {};
    const shown = { renders: 0 };
    ${CODE}
    return { acc, meta: accMeta, save, shown, sign: accSign, pull: accPull, push: accPush, out: accOut, remove: accDelete,
      play(change) { state = 'play'; change(save); persist(); state = 'paused'; },
      write(change) { state = 'play'; change(save); persist(); },
      pause() { state = 'paused'; persist(); },
      title() { state = 'title'; },
      setting(change) { state = 'title'; change(save); persist(); },
    };`;
  const make = new Function("$", "localStorage", "document", "window", "navigator", "BATAM", "touch", "saveKey", "crypto", "fetch", "setTimeout", "clearTimeout", body);
  const fakeTimers = [];
  const page = make(
    element, localStorage,
    { querySelectorAll: () => [], addEventListener() {}, hidden: false },
    { addEventListener() {}, NEON: {}, crypto: globalThis.crypto },
    { platform: "check" }, map === "batam", { on: false }, saveKey, globalThis.crypto, globalThis.fetch,
    (fn, wait) => { fakeTimers.push({ fn, wait }); return fakeTimers.length; }, () => {},
  );
  page.storage = storage;
  page.timers = fakeTimers;
  page.fill = (name, password, code = "") => {
    element("acc-name").value = name;
    element("acc-pass").value = password;
    element("acc-code").value = code;
  };
  page.said = () => element("acc-status").textContent;
  page.el = element;
  return page;
}

const server = spawn(process.execPath, [path.join(ROOT, "server", "local.mjs"), String(PORT)], { stdio: ["ignore", "pipe", "inherit"] });
await new Promise((resolve) => server.stdout.once("data", resolve));
try {
  const NAME = "rider-" + Date.now().toString(36);
  const PASS = "correct horse 99";
  const SPOT = { x: 1234.5, z: -876.5, h: 1.25, ride: "bike", paint: "#c8102e", tod: 14.5, to: [2000, -900, "Ocarina"], road: "Jalan Engku Putri", at: 1 };

  // 1. a device with no account asks for nothing
  const quiet = device("batam");
  quiet.play((save) => { save.money = 250; });
  quiet.title();
  await quiet.pull();
  await quiet.push();
  check("without an account no request is made, whatever is played", quiet.acc.requests === 0, "requests " + quiet.acc.requests);

  // 2. the PC: plays, then creates the account
  const pc = device("batam");
  pc.play((save) => { save.money = 350; save.bJobs = 3; save.bAt = SPOT; save.quality = 1; });
  pc.title();
  pc.fill("ab", PASS);
  await pc.sign("signup");
  const shortName = pc.said();
  pc.fill(NAME, "short");
  await pc.sign("signup");
  const shortPass = pc.said();
  check("a name of two letters and a password of five are refused on the device, before any request", /name/i.test(shortName) && /8 characters/.test(shortPass) && pc.acc.requests === 0, shortName + " | " + shortPass);
  pc.fill(NAME.toUpperCase(), PASS);
  await pc.sign("signup");
  const code = pc.acc.code;
  check("creating an account signs in, shows a recovery code and sends the save that was here",
    pc.acc.user === NAME && pc.acc.token.length === 43 && /^([A-Z2-9]{4}-){3}[A-Z2-9]{4}$/.test(code) && pc.acc.pushes === 1 && pc.acc.version === 1,
    `user ${pc.acc.user}, pushes ${pc.acc.pushes}, version ${pc.acc.version}`);
  const stored = JSON.stringify(pc.storage);
  check("the password is nowhere in what the device keeps", !stored.includes(PASS) && stored.includes(pc.acc.token));

  // 3. the phone: played for a minute first (so its save is the newer one by the clock), then signs in
  const phone = device("batam");
  phone.play((save) => { save.money = 205; save.quality = 2; save.steer = 1; });
  phone.title();
  phone.fill(NAME, "wrong password 1");
  await phone.sign("login");
  const wrong = phone.said();
  phone.fill(NAME, PASS);
  await phone.sign("login");
  check("a wrong password is refused in words", wrong === "Wrong name or password." && phone.acc.user === NAME, wrong);
  check("signing in brings the account's save: cash, runs done, the spot, the vehicle, the destination",
    phone.save.money === 350 && phone.save.bJobs === 3 && JSON.stringify(phone.save.bAt) === JSON.stringify(SPOT) && phone.shown.renders > 0,
    `money ${phone.save.money}, jobs ${phone.save.bJobs}, at ${JSON.stringify(phone.save.bAt)}`);
  check("picture quality and steering stay the phone's own", phone.save.quality === 2 && phone.save.steer === 1, `quality ${phone.save.quality}, steer ${phone.save.steer}`);
  const before = JSON.parse(phone.storage["neon-coast-before-sync-batam"] || "null");
  check("what the phone had before is kept aside, not thrown away", before && before.money === 205, JSON.stringify(before && before.money));

  // 4. the phone plays on; the PC, back at its title screen, gets it
  phone.play((save) => { save.money = 500; save.bAt = Object.assign({}, SPOT, { x: 4321, road: "Jalan Ahmad Yani" }); });
  await phone.push();
  pc.title();
  await pc.pull();
  check("played on the phone, fetched on the PC: cash and the new spot", pc.save.money === 500 && pc.save.bAt.x === 4321 && pc.save.quality === 1,
    `money ${pc.save.money}, x ${pc.save.bAt.x}, quality ${pc.save.quality}`);

  // 5. both changed: the PC played without a network after the phone had saved once more
  phone.play((save) => { save.money = 520; });
  await phone.push();
  await new Promise((resolve) => setTimeout(resolve, 15));
  pc.play((save) => { save.money = 610; });
  const versionBefore = pc.acc.version;
  await pc.push();
  phone.title();
  await phone.pull();
  check("two devices changed: the save is refused once, the newer one wins whole and reaches the other device",
    pc.acc.version === versionBefore + 2 && phone.save.money === 610, `version ${versionBefore} to ${pc.acc.version}, phone money ${phone.save.money}`);

  // 6. a setting tapped on a fresh device's title screen does not make that device the newer one
  const tablet = device("batam");
  tablet.setting((save) => { save.quality = 0; });
  check("a setting changed on the title screen is not progress", tablet.meta.batam === 0, "date " + tablet.meta.batam);

  // 7. the other map travels in the same account, and a pull while playing leaves the game alone
  const cityPc = device("city", pc.storage);
  cityPc.play((save) => { save.money = 900; save.mission = 2; });
  await cityPc.push();
  phone.play((save) => { save.money = 611; });
  await phone.pull();
  const cityOnPhone = JSON.parse(phone.storage["neon-coast-save-v1"] || "null");
  check("the city's save arrives beside Batam's, and the map being played is not changed under the player",
    cityOnPhone && cityOnPhone.money === 900 && cityOnPhone.mission === 2 && phone.save.money === 611, JSON.stringify(cityOnPhone && [cityOnPhone.money, cityOnPhone.mission]) + ", phone " + phone.save.money);

  // 8. signing out keeps the save here and ends the session there
  const oldToken = phone.acc.token;
  await phone.out();
  const after = await fetch(API + "/v1/state", { headers: { Authorization: "Bearer " + oldToken } });
  const requestsThen = phone.acc.requests;
  phone.play((save) => { save.money = 700; });
  await phone.push();
  check("signed out: the save stays, the session is dead on the server, nothing more is sent",
    phone.acc.token === "" && phone.save.money === 700 && after.status === 401 && phone.acc.requests === requestsThen, `status ${after.status}`);

  // 9. the password is lost: the recovery code sets a new one, the old one is dead, the save is still there
  phone.title();
  phone.fill(NAME, "a new password 22", code);
  await phone.sign("recover");
  const newCode = phone.acc.code;
  const old = device("batam");
  old.fill(NAME, PASS);
  await old.sign("login");
  check("the recovery code sets a new password, gives a new code, and the old password no longer works",
    phone.acc.user === NAME && newCode && newCode !== code && old.acc.token === "" && old.said() === "Wrong name or password.", old.said());
  check("after the recovery the account's save is back on the device (it replaces what was played signed out)", phone.save.money === 611, "money " + phone.save.money);

  // 10. the server is away: the game says so and keeps the save here
  const offline = device("batam", Object.assign({}, phone.storage), "http://127.0.0.1:9");
  offline.play((save) => { save.money = 777; });
  await offline.push();
  check("no network: said in words, the save stays on the device and still waits to be sent",
    /^No network/.test(offline.said()) && offline.save.money === 777 && offline.acc.dirty === true && offline.acc.token !== "", offline.said());

  // 11. a PC left on its pause screen while the phone plays on. Putting the page away writes the same save
  // again (only the moment of the note is new), and a setting of the device may have been touched: neither
  // is progress, so the phone's play must still arrive. Found while test/batam_resume.py was written: until
  // then every write while not on the title screen made the device the newer one.
  const desk = device("batam");
  desk.fill(NAME, "a new password 22");
  await desk.sign("login");
  phone.play((save) => { save.money = 640; });
  await phone.push();
  await new Promise((resolve) => setTimeout(resolve, 15));
  const dateBefore = desk.meta.batam;
  desk.play((save) => { save.bAt = Object.assign({}, save.bAt, { at: Date.now() }); save.sound = 0; });
  const dateAfter = desk.meta.batam;
  desk.title();
  await desk.pull();
  check("the same save written again (page put away while paused, a device setting touched) is not the newer one: the phone's play arrives",
    dateAfter === dateBefore && desk.save.money === 640 && phone.acc.version === desk.acc.version, `date ${dateBefore} then ${dateAfter}, money ${desk.save.money}`);

  // 12. a save written while the one before is still on its way to the server
  desk.play((save) => { save.money = 650; });
  const onItsWay = desk.push();
  desk.play((save) => { save.money = 660; });
  await onItsWay;
  const stillWaits = desk.acc.dirty;
  await desk.push();
  phone.title();
  await phone.pull();
  check("a save written while the one before is on its way still waits, and is sent next",
    stillWaits === true && desk.acc.dirty === false && phone.save.money === 660, `waits ${stillWaits}, then ${desk.acc.dirty}, phone money ${phone.save.money}`);

  // 13. a save while playing, then a pause that changes nothing. The save may wait its minute, the pause must
  // send it in a moment. test/batam_resume.py R7 found this: "unchanged, so nothing to do" also skipped the pause.
  const timersBefore = desk.timers.length;
  desk.write((save) => { save.money = 670; });
  const whilePlaying = desk.timers.slice(timersBefore).map((timer) => timer.wait);
  const timersAtPause = desk.timers.length;
  desk.pause();
  const onPause = desk.timers.slice(timersAtPause).map((timer) => timer.wait);
  check("a pause right after a save sends it within 1.5 s, not within the minute the save alone would wait",
    whilePlaying.every((wait) => wait >= 2000) && onPause.length === 1 && onPause[0] <= 1500 && desk.acc.dirty === true,
    `timers set by the save: ${JSON.stringify(whilePlaying)} ms, by the pause: ${JSON.stringify(onPause)} ms`);
  await desk.push();

  // 14. deleting the account
  phone.el("acc-delpass").value = "a new password 22";
  await phone.remove();
  const gone = device("batam");
  gone.fill(NAME, "a new password 22");
  await gone.sign("login");
  check("deleting the account needs the password and removes the sign-in; the save on the device stays",
    phone.acc.token === "" && phone.save.money === 660 && gone.acc.token === "", gone.said());
} finally {
  server.kill();
}

const failed = results.filter((pass) => !pass).length;
console.log(failed ? `ACCOUNT LOGIC FAIL ${failed}/${results.length}` : `ACCOUNT LOGIC PASS ${results.length}/${results.length}`);
process.exit(failed ? 1 : 0);
