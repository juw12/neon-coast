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
const PORT = Number(process.env.NEON_PORT || 8791);  // another program may hold the port: NEON_PORT=8795 node test/account_logic.mjs
const API = "http://127.0.0.1:" + PORT;
const CODE = fs.readFileSync(path.join(ROOT, "src", "06-account.js"), "utf8");
const results = [];

function check(name, pass, detail = "") {
  results.push(Boolean(pass));
  console.log(`${pass ? "PASS" : "FAIL"}  A${results.length}  ${name}${detail ? "  [" + detail + "]" : ""}`);
}

// one browser on one device: its storage, the page's elements, the game's own names that part 6 uses
function device(map, storage = {}, api = API, sent = null) {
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
    return { acc, meta: accMeta, base: accBase, save, shown, sign: accSign, pull: accPull, push: accPush, out: accOut, remove: accDelete,
      password: accPassword, derive: accDerive, open: accOpen, merge: accMerge,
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
    { platform: "check" }, map === "batam", { on: false }, saveKey, globalThis.crypto,
    // `sent`: everything this device says to the server, for the checks that look for what must never be said
    // `sent.lose`: when it says so, the request arrives and its answer does not (the network dropped on the way back)
    sent ? (url, options) => {
      sent.push(String(url) + " " + String((options && options.body) || ""));
      const reply = globalThis.fetch(url, options);
      return sent.lose && sent.lose(options) ? reply.then(() => { throw new TypeError("the answer was lost"); }) : reply;
    } : globalThis.fetch,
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

  // 5. both changed: the PC played without a network after the phone had saved once more.
  // Until run 16 the newer save won whole here and the phone's $20 were lost ($610 expected). The rule was
  // changed on purpose: both are kept, $500 + $20 on the phone + $110 on the PC = $630.
  phone.play((save) => { save.money = 520; });
  await phone.push();
  await new Promise((resolve) => setTimeout(resolve, 15));
  pc.play((save) => { save.money = 610; });
  const versionBefore = pc.acc.version;
  await pc.push();
  phone.title();
  await phone.pull();
  check("two devices changed: the save is refused once, what both earned is kept and reaches the other device",
    pc.acc.version === versionBefore + 2 && pc.save.money === 630 && phone.save.money === 630 && pc.acc.merged === 1,
    `version ${versionBefore} to ${pc.acc.version}, PC money ${pc.save.money}, phone money ${phone.save.money}, merges on the PC ${pc.acc.merged}`);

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

  // ---------- run 16: saves the server cannot read, two devices at once, a new password ----------
  const raw = async (method, route, token, body) => {
    const answer = await fetch(API + route, {
      method, headers: Object.assign(body ? { "Content-Type": "application/json" } : {}, token ? { Authorization: "Bearer " + token } : {}),
      body: body ? JSON.stringify(body) : undefined,
    });
    return { status: answer.status, data: await answer.json().catch(() => ({})) };
  };
  const NAME2 = "pair-" + Date.now().toString(36);
  const PASS2 = "two devices 2026";
  const HOME = { x: 100, z: 200, h: 0.5, ride: "bike", paint: "#c8102e", tod: 9.5, to: null, road: "Jalan Engku Putri", at: 1 };

  // 15. what is sent and what the server holds
  const said = [];
  const one = device("batam", {}, API, said);
  one.play((save) => { save.money = 1000; save.bJobs = 4; save.bEarned = 800; save.bAt = HOME; save.bWent = [["mall", "Kepri Arcade", 10, 20]]; });
  one.title();
  one.fill(NAME2, PASS2);
  await one.sign("signup");
  const code2 = one.acc.code;
  const held = await raw("GET", "/v1/state", one.acc.token);
  const everything = said.join("\n") + JSON.stringify(held.data);
  const secrets = { "the password": PASS2, "the recovery code": code2, "the code without its dashes": code2.replace(/-/g, ""), "the key of the saves": one.acc.key,
    "the road": "Jalan Engku Putri", "the word money": '"money"', "the place": "Kepri Arcade" };
  const found = Object.keys(secrets).filter((what) => everything.includes(secrets[what]));
  let readable = true;
  try { JSON.parse(held.data.blob); } catch (err) { readable = false; }
  const opened = await one.open(held.data);
  check("the save is locked before it is sent: nothing said to the server and nothing it holds shows the password, the recovery code, the key, the cash or a road",
    said.length >= 3 && found.length === 0 && held.data.enc === "e2e1" && readable === false && /^[A-Za-z0-9_-]{60,}$/.test(held.data.blob) && one.acc.key.length === 43
    && opened && opened.batam.money === 1000 && opened.batam.bAt.road === "Jalan Engku Putri",
    `${said.length} requests, found in them or on the server: ${found.join(", ") || "none"}; kind ${held.data.enc}, ${held.data.blob.length} characters; opened on the device: $${opened && opened.batam.money}`);

  // 16. two devices play at the same time, neither knows of the other
  const two = device("batam");
  two.fill(NAME2, PASS2);
  await two.sign("login");
  one.play((save) => { save.money += 120; save.bJobs += 2; save.bEarned += 120; save.bAt = Object.assign({}, HOME, { x: 900, road: "Jalan Ahmad Yani" }); save.bWent = [["port", "Batu Ampar", 30, 40]].concat(save.bWent); });
  two.play((save) => { save.money += 75; save.bJobs += 1; save.bEarned += 75; save.bAt = Object.assign({}, HOME, { x: -700, road: "Jalan Sudirman" }); save.bWent = [["food", "Kedai Selat", 50, 60]].concat(save.bWent); });
  await one.push();
  await two.push();                       // refused once: the two are put together on this device, which is being played
  one.title();
  await one.pull();
  const went = (page) => (page.save.bWent || []).map((place) => place[1]).join(" > ");
  check("two devices played at once: the cash, the runs and the places of both are kept on both; the device being played keeps its own spot",
    two.save.money === 1195 && two.save.bJobs === 7 && two.save.bEarned === 995 && two.save.bAt.x === -700 && two.acc.merged === 1
    && went(two) === "Kedai Selat > Batu Ampar > Kepri Arcade" && went(one) === went(two)
    && one.save.money === 1195 && one.save.bJobs === 7 && one.save.bEarned === 995 && one.save.bAt.x === -700 && one.acc.version === two.acc.version,
    `$1000 + $120 + $75: the second device $${two.save.money}, the first $${one.save.money}; runs 4 + 2 + 1: ${two.save.bJobs} and ${one.save.bJobs}; places ${went(two)}; spot x ${two.save.bAt.x} and ${one.save.bAt.x}; merges ${two.acc.merged}`);

  // 17. the other device's play arrives in the middle of a game: it is added, nothing is moved under the player
  one.play((save) => { save.money += 40; save.bJobs += 1; });
  await one.push();
  two.write((save) => { save.money -= 500; save.bAt = Object.assign({}, HOME, { x: -650 }); });      // still driving
  await two.pull();
  check("a save of the other device that arrives while this one is driving is added to it: cash of both, the spot stays",
    two.save.money === 735 && two.save.bJobs === 8 && two.save.bAt.x === -650 && two.acc.merged === 2,
    `$1195 + $40 there - $500 here = $${two.save.money}, runs ${two.save.bJobs}, spot x ${two.save.bAt.x}`);
  two.pause();
  await two.push();
  one.title();
  await one.pull();
  const adoptedThen = one.acc.adopted;
  const mergedThen = one.acc.merged;
  two.play((save) => { save.money += 5; });
  await two.push();
  await one.pull();
  check("when only one device played, its save is taken whole as before, with no merge", one.save.money === 740 && one.acc.adopted === adoptedThen + 1 && one.acc.merged === mergedThen,
    `$${one.save.money}, taken whole ${one.acc.adopted - adoptedThen} time, merges ${one.acc.merged - mergedThen}`);

  // 18. the city map, with everything a merge has to get right
  // (a page that opens signed in asks the account at once: that is waited for, so the steps below are in order)
  const settled = async (page) => {
    while (page.acc.pulling || page.acc.pushing) await new Promise((resolve) => setTimeout(resolve, 5));
  };
  const cityA = device("city", one.storage);
  await settled(cityA);
  const cityB = device("city", two.storage);
  await settled(cityB);
  cityA.play((save) => { save.money = 300; save.mission = 2; save.packages = [1, 2]; save.props = { dock: 10 }; save.tune = 1; save.ferryBest = 50; save.jumps = [3]; });
  await cityA.push();
  cityB.title();
  await cityB.pull();
  cityA.play((save) => { save.money -= 300; save.packages.push(5); save.props.dock = 40; save.props.pier = 0; save.ferryBest = 65; save.mission = 3; });
  cityB.play((save) => { save.money -= 280; save.packages.push(7); save.props.dock = 25; save.props.club = 5; save.tune = 2; save.ferryBest = 61; save.jumps.push(9); save.quality = 0; });
  await cityA.push();
  await cityB.push();
  cityA.title();
  await cityA.pull();
  const cityNow = (page) => JSON.stringify([page.save.money, page.save.mission, page.save.packages.slice().sort(), Object.keys(page.save.props).sort().map((id) => id + ":" + page.save.props[id]), page.save.tune, page.save.ferryBest, page.save.jumps.slice().sort()]);
  const cityWant = JSON.stringify([0, 3, [1, 2, 5, 7], ["club:5", "dock:40", "pier:0"], 2, 65, [3, 9]]);
  check("the city map: cash never falls below nothing, the story and the records keep the better figure, packages, jumps and property of both are kept, the picture setting stays the device's",
    cityNow(cityA) === cityWant && cityNow(cityB) === cityWant && cityB.save.quality === 0 && cityA.save.quality === 2,
    `wanted ${cityWant}, the two devices: ${cityNow(cityA)} and ${cityNow(cityB)}; quality ${cityA.save.quality} and ${cityB.save.quality}`);
  const batamAfter = JSON.parse(two.storage["neon-coast-batam-v1"]);
  check("the other map is not touched by a merge of this one", batamAfter.money === 740 && batamAfter.bJobs === 8, `Batam still $${batamAfter.money}, runs ${batamAfter.bJobs}`);

  // 19. a new password
  two.el("acc-oldpass").value = "not the password";
  two.el("acc-newpass").value = "a better password 7";
  await two.password();
  const refused = two.said();
  two.el("acc-oldpass").value = PASS2;
  await two.password();
  const changed = two.said();
  const versionKept = (await raw("GET", "/v1/state", two.acc.token)).data.version;
  const versionWas = cityB.acc.version;         // the same browser's other page made the last save
  one.title();
  await one.pull();
  const otherSaid = one.said();
  const withOld = device("batam");
  withOld.fill(NAME2, PASS2);
  await withOld.sign("login");
  const fresh = device("batam");
  fresh.fill(NAME2, "a better password 7");
  await fresh.sign("login");
  check("a new password: the one of now is asked, the other device is signed out, the old one is dead, and the new one opens the same save",
    refused === "Wrong password. Nothing was changed." && /^The password is changed/.test(changed) && two.acc.token !== "" && versionKept === versionWas
    && one.acc.token === "" && /^Signed out on this device/.test(otherSaid) && one.save.money === 740
    && withOld.acc.token === "" && withOld.said() === "Wrong name or password." && fresh.acc.token !== "" && fresh.save.money === 740 && fresh.acc.key === two.acc.key,
    `wrong: ${refused} | right: ${changed.slice(0, 24)}... | the other device: ${otherSaid.slice(0, 26)}... | old password: ${withOld.said()} | new password: $${fresh.save.money}`);

  // 20. the recovery code of the first day still opens the saves after that, once
  const lost = device("batam");
  lost.fill(NAME2, "third password 333", "AAAA-BBBB-CCCC-DDDD");
  await lost.sign("recover");
  const wrongCode = lost.said();
  lost.fill(NAME2, "third password 333", code2.toLowerCase().replace(/-/g, " "));
  await lost.sign("recover");
  const code3 = lost.acc.code;
  const again = device("batam");
  again.fill(NAME2, "fourth password 4444", code2);
  await again.sign("recover");
  check("the recovery code, typed in small letters with spaces, sets a new password and opens the locked save; it works once and a new code is shown",
    wrongCode === "Wrong name or recovery code." && lost.acc.token !== "" && lost.save.money === 740 && lost.save.bJobs === 8 && lost.acc.key === two.acc.key
    && /^([A-Z2-9]{4}-){3}[A-Z2-9]{4}$/.test(code3) && code3 !== code2 && again.acc.token === "" && again.said() === "Wrong name or recovery code.",
    `wrong code: ${wrongCode} | right code: $${lost.save.money}, runs ${lost.save.bJobs}, new code of the right shape ${/^([A-Z2-9]{4}-){3}[A-Z2-9]{4}$/.test(code3)} | the used code: ${again.said()}`);

  // 21. a copy on the server that this device cannot open is never written over
  const junk = await raw("PUT", "/v1/state", lost.acc.token, { baseVersion: lost.acc.version, enc: "e2e1", blob: "A".repeat(120) });
  lost.play((save) => { save.money = 5; });
  await lost.push();
  const afterJunk = await raw("GET", "/v1/state", lost.acc.token);
  check("a copy that cannot be opened is not written over: the device signs out in words and keeps its save",
    junk.status === 200 && lost.acc.token === "" && /^Sign in once more/.test(lost.said()) && lost.save.money === 5 && afterJunk.status === 401,
    `${lost.said().slice(0, 40)}... ; the device still has $${lost.save.money}`);

  // 22. an account from before run 16: made the old way, its save readable on the server
  const NAME3 = "early-" + Date.now().toString(36);
  const PASS3 = "from before run 16";
  const early = await raw("POST", "/v1/signup", "", { username: NAME3, authKey: await quiet.derive(NAME3, PASS3) });
  await raw("PUT", "/v1/state", early.data.token, { baseVersion: 0, enc: "json", blob: JSON.stringify({ v: 1, at: { city: 0, batam: 5 }, city: null, batam: { money: 888, bJobs: 2 } }) });
  // a device that was signed in then: it has a session and no key
  const stale = device("batam", { "neon-coast-account-v1": JSON.stringify({ user: NAME3, token: early.data.token, version: 1 }), "neon-coast-batam-v1": JSON.stringify({ money: 123 }) });
  stale.play((save) => { save.money = 124; });
  await stale.push();
  const untouched = await raw("POST", "/v1/login", "", { username: NAME3, authKey: await quiet.derive(NAME3, PASS3) });
  const stillThere = await raw("GET", "/v1/state", untouched.data.token);
  check("a device signed in before the saves were locked is asked to sign in once more; it sends nothing and loses nothing",
    stale.acc.token === "" && /^Sign in once more/.test(stale.said()) && stale.save.money === 124 && stillThere.data.version === 1 && stillThere.data.enc === "json",
    `${stale.said().slice(0, 40)}... ; the device keeps $${stale.save.money}; the server still holds version ${stillThere.data.version}`);
  stale.title();
  stale.fill(NAME3, PASS3);
  await stale.sign("login");
  const code4 = stale.acc.code;
  const lockedNow = await raw("GET", "/v1/state", stale.acc.token);
  const oldCode = await raw("POST", "/v1/recover", "", { username: NAME3, recoveryCode: early.data.recoveryCode, newAuthKey: "z".repeat(43) });
  const viaCode = device("batam");
  viaCode.fill(NAME3, "after the upgrade 1", code4);
  await viaCode.sign("recover");
  check("signing in to an account from before: its save arrives, the server's copy is locked at once, a new recovery code is shown and works, the old one is dead",
    stale.acc.token !== "" && stale.save.money === 888 && stale.save.bJobs === 2 && /^([A-Z2-9]{4}-){3}[A-Z2-9]{4}$/.test(code4) && code4 !== early.data.recoveryCode
    && lockedNow.data.enc === "e2e1" && lockedNow.data.version === 2 && oldCode.status === 401 && viaCode.acc.token !== "" && viaCode.save.money === 888,
    `$${stale.save.money}; the server's copy is now ${lockedNow.data.enc}, version ${lockedNow.data.version}; the old code: ${oldCode.status}; the new code: $${viaCode.save.money}`);

  // 23. the merge by itself, on figures that are easy to check by hand
  const merged = quiet.merge(
    { money: 100, bJobs: 1, tune: 0, packages: [1], props: {}, bAt: { x: 1 } },
    { money: 160, bJobs: 2, tune: 1, packages: [1, 4], props: { a: 3 }, bAt: { x: 2 }, difficulty: 2 },
    { money: 30, bJobs: 5, tune: 0, packages: [1, 9], props: { a: 8, b: 1 }, bAt: { x: 3 }, difficulty: 0 }, false);
  check("the merge by itself: 30 + (160 - 100) = 90, runs 5 + (2 - 1) = 6, the better tune, both packages, the larger rent, the rest from the device that leads",
    JSON.stringify([merged.money, merged.bJobs, merged.tune, merged.packages, merged.props, merged.bAt, merged.difficulty]) === JSON.stringify([90, 6, 1, [1, 9, 4], { a: 8, b: 1 }, { x: 3 }, 0]),
    JSON.stringify(merged));

  // 24. a save that reached the server while its answer never reached the device: the phone went into a
  // pocket, the tab was closed. The device still believes the account holds the save from before.
  const NAME5 = "pocket-" + Date.now().toString(36);
  const snapshot = (storage) => JSON.parse(JSON.stringify(storage));
  const shelf = {};
  let unheard = null;                     // what the device had kept at the moment its last request left
  const pocket = device("batam", shelf, API, { push: () => { unheard = snapshot(shelf); } });
  pocket.play((save) => { save.money = 400; save.bJobs = 1; });
  pocket.title();
  pocket.fill(NAME5, PASS2);
  await pocket.sign("signup");
  pocket.play((save) => { save.money += 150; save.bJobs += 1; });
  await pocket.push();                    // the server takes it (version 2); `unheard` is the device that never heard so
  const reopened = device("batam", snapshot(unheard));      // a page that opens signed in asks the account at once
  await settled(reopened);
  check("a save that arrived while its answer was lost is not counted a second time when the game is opened again",
    reopened.save.money === 550 && reopened.save.bJobs === 2 && reopened.acc.merged === 0 && reopened.acc.version === 2,
    `$400 + $150: $${reopened.save.money}; runs 1 + 1: ${reopened.save.bJobs}; merges ${reopened.acc.merged}; version ${reopened.acc.version}`);

  const pocketed = snapshot(unheard);      // one more run with no network, written to the device before the page is opened again
  const pocketedSave = JSON.parse(pocketed["neon-coast-batam-v1"]);
  pocketed["neon-coast-batam-v1"] = JSON.stringify(Object.assign(pocketedSave, { money: pocketedSave.money + 30, bJobs: pocketedSave.bJobs + 1 }));
  const playedOn = device("batam", pocketed);
  await settled(playedOn);
  const heldAfter = await playedOn.open((await raw("GET", "/v1/state", playedOn.acc.token)).data);
  check("the same, played on before it was opened again: every dollar once, on the device and on the server",
    playedOn.save.money === 580 && playedOn.save.bJobs === 3 && heldAfter && heldAfter.batam.money === 580 && heldAfter.batam.bJobs === 3,
    `$400 + $150 + $30: the device $${playedOn.save.money}, the server $${heldAfter && heldAfter.batam.money}; runs ${playedOn.save.bJobs} and ${heldAfter && heldAfter.batam.bJobs}`);

  const shelf2 = {};
  let unheard2 = null;
  const tab = device("batam", shelf2, API, { push: () => { unheard2 = snapshot(shelf2); } });
  tab.fill(NAME5, PASS2);
  await tab.sign("login");
  tab.play((save) => { save.money += 100; });
  await tab.push();                       // arrives (version 4); the tab is closed before the answer
  const friend = device("batam");
  friend.fill(NAME5, PASS2);
  await friend.sign("login");
  friend.play((save) => { save.money += 70; });
  await friend.push();                    // the other device plays on top of it (version 5)
  const back = device("batam", snapshot(unheard2));
  await settled(back);
  check("the same, and the other device played on top of it meanwhile: what both earned is there once",
    tab.save.money === 680 && friend.save.money === 750 && back.save.money === 750 && back.acc.version === friend.acc.version,
    `$580 + $100 on the closed tab, + $70 on the other device: the tab, opened again, has $${back.save.money} (the other device: $${friend.save.money})`);

  // the same without closing anything: the network drops on the way back, the game is played on
  let dropNext = false;
  const tunnel = device("batam", {}, API, { push() {}, lose: (options) => { const drop = dropNext && options && options.method === "PUT"; if (drop) dropNext = false; return drop; } });
  tunnel.fill(NAME5, PASS2);
  await tunnel.sign("login");
  tunnel.play((save) => { save.money += 25; save.bJobs += 1; });
  dropNext = true;
  await tunnel.push();                    // arrives; the device hears nothing and says so
  const saidLost = tunnel.said();
  tunnel.play((save) => { save.money += 5; });
  await tunnel.push();                    // refused at first: the account moved on, by this device's own save
  const heldLast = await tunnel.open((await raw("GET", "/v1/state", tunnel.acc.token)).data);
  check("the same on a page that stays open: the answer is lost, the next save is refused once and then taken, with every dollar once",
    /^No network/.test(saidLost) && tunnel.save.money === 780 && tunnel.acc.merged === 0 && heldLast && heldLast.batam.money === 780 && heldLast.batam.bJobs === tunnel.save.bJobs,
    `said: ${saidLost.slice(0, 34)}... ; $750 + $25 + $5: the device $${tunnel.save.money}, the server $${heldLast && heldLast.batam.money}; merges ${tunnel.acc.merged}`);
} finally {
  server.kill();
}

const failed = results.filter((pass) => !pass).length;
console.log(failed ? `ACCOUNT LOGIC FAIL ${failed}/${results.length}` : `ACCOUNT LOGIC PASS ${results.length}/${results.length}`);
process.exit(failed ? 1 : 0);
