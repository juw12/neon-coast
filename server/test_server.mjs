// End-to-end checks of the sync server. Start it first (from the repo):
//   node server/local.mjs 8787        (or, in server/: npx wrangler dev --local --port 8787)
// then: node server/test_server.mjs [base_url]
// Uses throwaway accounts; against a fresh local store every check must pass.
const BASE = process.argv[2] || "http://127.0.0.1:8787";
const RUN = Date.now().toString(36);
const results = [];

function check(name, pass, detail = "") {
  results.push({ name, pass: Boolean(pass) });
  console.log(`${pass ? "PASS" : "FAIL"}  ${name}${detail ? "  [" + detail + "]" : ""}`);
}

function authKey(letter) {
  return letter.repeat(43);
}

async function call(method, path, { token, body, origin, address } = {}) {
  const headers = {};
  if (address) {
    headers["CF-Connecting-IP"] = address;       // the local server takes it as Cloudflare would set it
  }
  if (token) {
    headers.Authorization = "Bearer " + token;
  }
  if (body !== undefined) {
    headers["Content-Type"] = "application/json";
  }
  if (origin) {
    headers.Origin = origin;
  }
  const response = await fetch(BASE + path, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
  let data = null;
  try {
    data = await response.json();
  } catch (error) {
    data = null;
  }
  return { status: response.status, data, headers: response.headers };
}

const alice = `alice-${RUN}`;
const bob = `bob-${RUN}@example.com`;

// 1. health and CORS
const health = await call("GET", "/v1/health", { origin: "https://juw12.github.io" });
check("health answers and allows the app's origin", health.status === 200 && health.headers.get("access-control-allow-origin") === "https://juw12.github.io");
const preflight = await call("OPTIONS", "/v1/state", { origin: "https://juw12.github.io" });
const stranger = await call("OPTIONS", "/v1/state", { origin: "https://evil.example" });
check("preflight: allowed for the app, no permission for another site",
  preflight.status === 204 && preflight.headers.get("access-control-allow-headers").includes("Authorization") && !stranger.headers.get("access-control-allow-origin"));
const asFile = await call("OPTIONS", "/v1/state", { origin: "null" });
const preview = await call("OPTIONS", "/v1/state", { origin: "https://abc123.neon-coast-batam.pages.dev" });
const lookalike = await call("OPTIONS", "/v1/state", { origin: "https://neon-coast-batam.pages.dev.evil.example" });
check("the game opened as a file and a preview build are allowed, a look-alike address is not",
  asFile.headers.get("access-control-allow-origin") === "null" && preview.headers.get("access-control-allow-origin") === "https://abc123.neon-coast-batam.pages.dev"
  && !lookalike.headers.get("access-control-allow-origin"));

// 2. sign-up
const signup = await call("POST", "/v1/signup", { body: { username: alice.toUpperCase(), authKey: authKey("a"), device: "test <script>" } });
check("sign-up gives a session and a recovery code, name stored in lower case",
  signup.status === 201 && signup.data.username === alice && /^[A-Za-z0-9_-]{43}$/.test(signup.data.token) && /^([A-Z2-9]{4}-){3}[A-Z2-9]{4}$/.test(signup.data.recoveryCode));
const duplicate = await call("POST", "/v1/signup", { body: { username: alice, authKey: authKey("z") } });
check("a taken name is refused", duplicate.status === 409 && duplicate.data.error === "name_taken");
const badName = await call("POST", "/v1/signup", { body: { username: "a b", authKey: authKey("a") } });
const badKey = await call("POST", "/v1/signup", { body: { username: `x-${RUN}`, authKey: "short" } });
const notJson = await fetch(BASE + "/v1/signup", { method: "POST", body: "nope" });
check("bad name, bad key and non-JSON bodies are refused", badName.status === 400 && badKey.status === 400 && notJson.status === 400);

// 3. sign-in
const wrong = await call("POST", "/v1/login", { body: { username: alice, authKey: authKey("b") } });
const unknown = await call("POST", "/v1/login", { body: { username: `nobody-${RUN}`, authKey: authKey("b") } });
check("wrong password and unknown name get the same answer",
  wrong.status === 401 && unknown.status === 401 && JSON.stringify(wrong.data) === JSON.stringify(unknown.data));
const phone = await call("POST", "/v1/login", { body: { username: alice, authKey: authKey("a"), device: "phone" } });
check("the right password signs in", phone.status === 200 && phone.data.token && phone.data.token !== signup.data.token);
const laptopToken = signup.data.token;
const phoneToken = phone.data.token;

// 4. progress
const noToken = await call("GET", "/v1/state");
const badToken = await call("GET", "/v1/state", { token: authKey("q") });
check("progress needs a valid session", noToken.status === 401 && badToken.status === 401);
const empty = await call("GET", "/v1/state", { token: laptopToken });
check("a new account has no progress yet", empty.status === 200 && empty.data.version === 0 && empty.data.blob === null);
const first = await call("PUT", "/v1/state", { token: laptopToken, body: { baseVersion: 0, enc: "json", blob: '{"xp":10}' } });
check("first save becomes version 1", first.status === 200 && first.data.version === 1);
const stale = await call("PUT", "/v1/state", { token: phoneToken, body: { baseVersion: 0, enc: "json", blob: '{"xp":3}' } });
check("a save based on an old version is refused and gets the newer copy",
  stale.status === 409 && stale.data.version === 1 && stale.data.blob === '{"xp":10}');
const second = await call("PUT", "/v1/state", { token: phoneToken, body: { baseVersion: 1, enc: "gzip-b64", blob: "H4sIAAAA" } });
const reread = await call("GET", "/v1/state", { token: laptopToken });
check("a save based on the current version is accepted and the other device reads it",
  second.status === 200 && second.data.version === 2 && reread.data.version === 2 && reread.data.blob === "H4sIAAAA" && reread.data.enc === "gzip-b64");
const tooLarge = await call("PUT", "/v1/state", { token: laptopToken, body: { baseVersion: 2, enc: "json", blob: "x".repeat(200001) } });
const badEncoding = await call("PUT", "/v1/state", { token: laptopToken, body: { baseVersion: 2, enc: "exe", blob: "x" } });
check("oversized progress and unknown encodings are refused", tooLarge.status === 413 && badEncoding.status === 400);

// 5. accounts are separate
const signupBob = await call("POST", "/v1/signup", { body: { username: bob, authKey: authKey("a") } });
const bobState = await call("GET", "/v1/state", { token: signupBob.data.token });
check("another account (e-mail style name, same password) sees only its own empty progress",
  signupBob.status === 201 && bobState.data.version === 0 && bobState.data.blob === null);
const me = await call("GET", "/v1/me", { token: laptopToken });
check("account summary: name, two devices, version 2", me.data.username === alice && me.data.devices === 2 && me.data.version === 2);

// 6. change password
const changeWrong = await call("POST", "/v1/password", { token: laptopToken, body: { authKey: authKey("x"), newAuthKey: authKey("c") } });
const change = await call("POST", "/v1/password", { token: laptopToken, body: { authKey: authKey("a"), newAuthKey: authKey("c") } });
const phoneAfterChange = await call("GET", "/v1/state", { token: phoneToken });
const laptopAfterChange = await call("GET", "/v1/state", { token: laptopToken });
const oldPassword = await call("POST", "/v1/login", { body: { username: alice, authKey: authKey("a") } });
const newPassword = await call("POST", "/v1/login", { body: { username: alice, authKey: authKey("c") } });
check("password change needs the current password, signs other devices out, and only the new password works",
  changeWrong.status === 401 && change.status === 200 && phoneAfterChange.status === 401 && laptopAfterChange.status === 200 && oldPassword.status === 401 && newPassword.status === 200);

// 7. recovery code
const recoverWrong = await call("POST", "/v1/recover", { body: { username: alice, recoveryCode: "AAAA-AAAA-AAAA-AAAA", newAuthKey: authKey("d") } });
const recoverRight = await call("POST", "/v1/recover", { body: { username: alice, recoveryCode: signup.data.recoveryCode.toLowerCase(), newAuthKey: authKey("d") } });
const recoverAgain = await call("POST", "/v1/recover", { body: { username: alice, recoveryCode: signup.data.recoveryCode, newAuthKey: authKey("e") } });
const afterRecover = await call("GET", "/v1/state", { token: recoverRight.data && recoverRight.data.token });
const laptopAfterRecover = await call("GET", "/v1/state", { token: laptopToken });
check("recovery code resets the password once, gives a new code, signs every device out and keeps the progress",
  recoverWrong.status === 401 && recoverRight.status === 200 && recoverRight.data.recoveryCode !== signup.data.recoveryCode
  && recoverAgain.status === 401 && afterRecover.data.version === 2 && laptopAfterRecover.status === 401);

// 8. sign out
const current = recoverRight.data.token;
const logout = await call("POST", "/v1/logout", { token: current });
const afterLogout = await call("GET", "/v1/state", { token: current });
check("sign-out ends that session", logout.status === 200 && afterLogout.status === 401);

// 9. delete account
const again = await call("POST", "/v1/login", { body: { username: alice, authKey: authKey("d") } });
const deleteWrong = await call("DELETE", "/v1/account", { token: again.data.token, body: { authKey: authKey("a") } });
const deleteRight = await call("DELETE", "/v1/account", { token: again.data.token, body: { authKey: authKey("d") } });
const afterDelete = await call("POST", "/v1/login", { body: { username: alice, authKey: authKey("d") } });
check("deleting the account needs the password and removes the sign-in", deleteWrong.status === 401 && deleteRight.status === 200 && afterDelete.status === 401);

// 10. unknown route
const missing = await call("GET", "/v1/users");
check("unknown routes answer 404", missing.status === 404);

// 11. sign-in rate limit (ten wrong tries on one name)
const victim = `carol-${RUN}`;
const signupCarol = await call("POST", "/v1/signup", { body: { username: victim, authKey: authKey("a") } });
const codes = [];
for (let attempt = 0; attempt < 10; attempt += 1) {
  codes.push((await call("POST", "/v1/login", { body: { username: victim, authKey: authKey("w") } })).status);
}
const locked = await call("POST", "/v1/login", { body: { username: victim, authKey: authKey("a") } });
check("after ten wrong passwords the name is locked for a while, even for the right password",
  signupCarol.status === 201 && codes.every((code) => code === 401) && locked.status === 429, codes.join(","));

// 12. sign-up rate limit (five accounts an hour from one address); run on a fresh local store this is the 4th-6th account
const extra = [];
for (let index = 0; index < 3; index += 1) {
  extra.push((await call("POST", "/v1/signup", { body: { username: `extra${index}-${RUN}`, authKey: authKey("a") } })).status);
}
check("the sixth sign-up from one address within an hour is refused", extra.join(",") === "201,201,429", extra.join(","));

// ---------- run 16: saves the server cannot read ----------
// These accounts come from a second address, so the count of case 12 above stays what it was.
{
  const ELSEWHERE = "203.0.113.7";
  const wrap = (letter) => letter.repeat(80);
  const from = (options) => ({ address: ELSEWHERE, ...options });
  const erin = `erin-${RUN}`;
  const dave = `dave-${RUN}`;

  // 13. an account that locks its saves
  const signupErin = await call("POST", "/v1/signup", from({ body: { username: erin, authKey: authKey("a"), recoveryKey: authKey("r"), wrapPw: wrap("p"), wrapRc: wrap("c") } }));
  const loginErin = await call("POST", "/v1/login", from({ body: { username: erin, authKey: authKey("a") } }));
  const meErin = await call("GET", "/v1/me", { token: signupErin.data.token });
  check("a sign-up with a wrapped key: no recovery code is made here, and signing in gives the wrapped key back",
    signupErin.status === 201 && signupErin.data.recoveryCode === undefined && loginErin.status === 200 && loginErin.data.wrapPw === wrap("p") && meErin.data.locked === true,
    `${signupErin.status}, code ${signupErin.data.recoveryCode}, wrap ${String(loginErin.data.wrapPw).slice(0, 4)}`);

  // 14. half a set of keys, or a wrapped key of the wrong length
  const halfKeys = await call("POST", "/v1/signup", from({ body: { username: `half-${RUN}`, authKey: authKey("a"), wrapPw: wrap("p") } }));
  const shortWrap = await call("POST", "/v1/signup", from({ body: { username: `half-${RUN}`, authKey: authKey("a"), recoveryKey: authKey("r"), wrapPw: "p".repeat(79), wrapRc: wrap("c") } }));
  const nobody = await call("POST", "/v1/login", from({ body: { username: `half-${RUN}`, authKey: authKey("a") } }));
  check("a sign-up with half a set of keys or a wrapped key of the wrong length is refused and makes no account",
    halfKeys.status === 400 && shortWrap.status === 400 && nobody.status === 401, `${halfKeys.status}, ${shortWrap.status}, ${nobody.status}`);

  // 15. a locked save is kept as it comes
  const sealed = "AAECAwQFBgcICQoL" + "x".repeat(64);
  const putSealed = await call("PUT", "/v1/state", { token: signupErin.data.token, body: { baseVersion: 0, enc: "e2e1", blob: sealed } });
  const getSealed = await call("GET", "/v1/state", { token: loginErin.data.token });
  const putOdd = await call("PUT", "/v1/state", { token: signupErin.data.token, body: { baseVersion: 1, enc: "rot13", blob: sealed } });
  check("a locked save (enc e2e1) is kept and given back as it came; an unknown kind is refused",
    putSealed.status === 200 && getSealed.data.enc === "e2e1" && getSealed.data.blob === sealed && putOdd.status === 400, `${putSealed.status}, ${getSealed.data.enc}, ${putOdd.status}`);

  // 16. the first half of a recovery changes nothing
  const openWrong = await call("POST", "/v1/recover/open", from({ body: { username: erin, recoveryKey: authKey("x") } }));
  const openRight = await call("POST", "/v1/recover/open", from({ body: { username: erin, recoveryKey: authKey("r") } }));
  const stillIn = await call("GET", "/v1/state", { token: signupErin.data.token });
  check("proving the recovery code gives the key as wrapped under it and changes nothing; a wrong code gets nothing",
    openWrong.status === 401 && openWrong.data.wrapRc === undefined && openRight.status === 200 && openRight.data.wrapRc === wrap("c") && stillIn.status === 200,
    `${openWrong.status}, ${openRight.status}, ${stillIn.status}`);

  // 17. the second half: new password, new wraps, new code, in one step
  const recoverBad = await call("POST", "/v1/recover", from({ body: { username: erin, recoveryKey: authKey("x"), newAuthKey: authKey("b"), wrapPw: wrap("q"), wrapRc: wrap("d"), newRecoveryKey: authKey("s") } }));
  const recoverNoWrap = await call("POST", "/v1/recover", from({ body: { username: erin, recoveryKey: authKey("r"), newAuthKey: authKey("b"), newRecoveryKey: authKey("s") } }));
  const stillOld = await call("POST", "/v1/login", from({ body: { username: erin, authKey: authKey("a") } }));
  const recoverGood = await call("POST", "/v1/recover", from({ body: { username: erin, recoveryKey: authKey("r"), newAuthKey: authKey("b"), wrapPw: wrap("q"), wrapRc: wrap("d"), newRecoveryKey: authKey("s") } }));
  const oldSession = await call("GET", "/v1/state", { token: signupErin.data.token });
  const oldPassword = await call("POST", "/v1/login", from({ body: { username: erin, authKey: authKey("a") } }));
  const newPassword = await call("POST", "/v1/login", from({ body: { username: erin, authKey: authKey("b") } }));
  const usedCode = await call("POST", "/v1/recover/open", from({ body: { username: erin, recoveryKey: authKey("r") } }));
  const newCode = await call("POST", "/v1/recover/open", from({ body: { username: erin, recoveryKey: authKey("s") } }));
  const keptSave = await call("GET", "/v1/state", { token: recoverGood.data.token });
  check("a recovery sets the password, both wraps and the code in one step; without the wraps or with a wrong code nothing changes",
    recoverBad.status === 401 && recoverNoWrap.status === 400 && stillOld.status === 200 && stillOld.data.wrapPw === wrap("p") && recoverGood.status === 200
    && oldSession.status === 401 && oldPassword.status === 401 && newPassword.data.wrapPw === wrap("q") && usedCode.status === 401 && newCode.data.wrapRc === wrap("d")
    && keptSave.data.version === 1 && keptSave.data.blob === sealed,
    `${recoverBad.status}, ${recoverNoWrap.status}, ${stillOld.status}, ${recoverGood.status}, ${oldSession.status}, ${oldPassword.status}, ${newPassword.status}, ${usedCode.status}, ${newCode.status}, v${keptSave.data.version}`);

  // 18. the two kinds of recovery code do not open each other's accounts
  const signupDave = await call("POST", "/v1/signup", from({ body: { username: dave, authKey: authKey("a") } }));
  const plainOnLocked = await call("POST", "/v1/recover", from({ body: { username: erin, recoveryCode: "AAAA-AAAA-AAAA-AAAA", newAuthKey: authKey("z") } }));
  const openOnPlain = await call("POST", "/v1/recover/open", from({ body: { username: dave, recoveryKey: authKey("r") } }));
  const keyOnPlain = await call("POST", "/v1/recover", from({ body: { username: dave, recoveryKey: authKey("r"), newAuthKey: authKey("z"), wrapPw: wrap("q"), wrapRc: wrap("d"), newRecoveryKey: authKey("s") } }));
  const daveStill = await call("POST", "/v1/login", from({ body: { username: dave, authKey: authKey("a") } }));
  check("an account from before keeps its own kind of code: the app is told so, and neither kind opens the other",
    signupDave.status === 201 && /^([A-Z2-9]{4}-){3}[A-Z2-9]{4}$/.test(signupDave.data.recoveryCode) && plainOnLocked.status === 401 && openOnPlain.status === 409
    && openOnPlain.data.error === "legacy_account" && keyOnPlain.status === 401 && daveStill.status === 200 && daveStill.data.wrapPw === "",
    `${plainOnLocked.status}, ${openOnPlain.status} ${openOnPlain.data.error}, ${keyOnPlain.status}, wrap '${daveStill.data.wrapPw}'`);

  // 19. a new password must bring the key wrapped under it
  const passNoWrap = await call("POST", "/v1/password", { token: newPassword.data.token, body: { authKey: authKey("b"), newAuthKey: authKey("e") } });
  const passWrong = await call("POST", "/v1/password", { token: newPassword.data.token, body: { authKey: authKey("x"), newAuthKey: authKey("e"), wrapPw: wrap("t") } });
  const passRight = await call("POST", "/v1/password", { token: newPassword.data.token, body: { authKey: authKey("b"), newAuthKey: authKey("e"), wrapPw: wrap("t") } });
  const otherDevice = await call("GET", "/v1/state", { token: recoverGood.data.token });
  const withNew = await call("POST", "/v1/login", from({ body: { username: erin, authKey: authKey("e") } }));
  const withOld = await call("POST", "/v1/login", from({ body: { username: erin, authKey: authKey("b") } }));
  check("changing the password of a locked account needs the key wrapped anew; the other device is signed out, the save stays",
    passNoWrap.status === 400 && passWrong.status === 401 && passRight.status === 200 && otherDevice.status === 401 && withNew.data.wrapPw === wrap("t") && withOld.status === 401,
    `${passNoWrap.status}, ${passWrong.status}, ${passRight.status}, ${otherDevice.status}, ${withNew.status}, ${withOld.status}`);

  // 20. an account from before gets locked saves, with the password asked again
  const keysWrong = await call("POST", "/v1/keys", { token: daveStill.data.token, body: { authKey: authKey("x"), wrapPw: wrap("u"), wrapRc: wrap("v"), recoveryKey: authKey("k") } });
  const keysNoSession = await call("POST", "/v1/keys", { body: { authKey: authKey("a"), wrapPw: wrap("u"), wrapRc: wrap("v"), recoveryKey: authKey("k") } });
  const keysRight = await call("POST", "/v1/keys", { token: daveStill.data.token, body: { authKey: authKey("a"), wrapPw: wrap("u"), wrapRc: wrap("v"), recoveryKey: authKey("k") } });
  const daveNow = await call("POST", "/v1/login", from({ body: { username: dave, authKey: authKey("a") } }));
  const daveOldCode = await call("POST", "/v1/recover", from({ body: { username: dave, recoveryCode: signupDave.data.recoveryCode, newAuthKey: authKey("z") } }));
  const daveNewCode = await call("POST", "/v1/recover/open", from({ body: { username: dave, recoveryKey: authKey("k") } }));
  check("an account from before is given locked saves only with its password; its old code then stops and the new one opens",
    keysWrong.status === 401 && keysNoSession.status === 401 && keysRight.status === 200 && daveNow.data.wrapPw === wrap("u") && daveOldCode.status === 401
    && daveNewCode.status === 200 && daveNewCode.data.wrapRc === wrap("v"),
    `${keysWrong.status}, ${keysNoSession.status}, ${keysRight.status}, ${daveOldCode.status}, ${daveNewCode.status}`);
}

// The roads right now (run 23). Without a key the worker says so. The rest needs the stand-in of local.mjs
// (made-up speeds in TomTom's shape): it shows that the worker asks, keeps, counts and stops as written, and
// nothing about TomTom itself.
{
  const control = async (wish) => {
    const response = await fetch(BASE + "/local/traffic", { method: "POST", body: JSON.stringify(wish) });
    return response.ok ? response.json() : null;
  };
  const local = await control({ key: false, forget: true, used: 0, fail: false });
  const noKey = await call("GET", "/v1/traffic", { origin: "https://juw12.github.io" });
  if (!local) {
    // the real server: whatever it has, it must answer in one of the two ways the game knows
    check("traffic: the real server answers with speeds or says it has no key",
      (noKey.status === 503 && noKey.data.error === "no_key") || (noKey.status === 200 && Array.isArray(noKey.data.points)), `${noKey.status}`);
  } else {
    check("traffic: no key, no numbers: 503 no_key, readable from the app's origin",
      noKey.status === 503 && noKey.data.error === "no_key" && noKey.headers.get("access-control-allow-origin") === "https://juw12.github.io", `${noKey.status}`);
    const before = await control({ key: true });
    const first = await call("GET", "/v1/traffic");
    const afterFirst = await control({});
    const second = await call("GET", "/v1/traffic");
    const afterSecond = await control({});
    const points = first.data.points || [];
    check("traffic: twelve points, each with the speed now and the free speed, marked as the stand-in",
      first.status === 200 && first.data.source === "stand-in" && first.data.cached === false && points.length === 12
      && points.every((p) => p.id && p.road.startsWith("Jalan ") && p.free === 60 && p.now >= 21 && p.now <= 60 && p.error === undefined && p.away === 0)
      && new Set(points.map((p) => p.id)).size === 12,
      `${first.status}, ${points.length} points, ${points.slice(0, 3).map((p) => p.id + " " + p.now + "/" + p.free).join(", ")}`);
    check("traffic: the answer is kept: a second question costs nothing at the source and the month's counter stands at 12",
      second.status === 200 && second.data.cached === true && second.data.at === first.data.at
      && afterFirst.asked - before.asked === 12 && afterSecond.asked === afterFirst.asked && afterSecond.used === 12,
      `asked ${afterFirst.asked - before.asked} then ${afterSecond.asked - afterFirst.asked}, counter ${afterSecond.used}`);
    await control({ forget: true });
    const many = await Promise.all([1, 2, 3, 4, 5].map(() => call("GET", "/v1/traffic")));
    const afterMany = await control({});
    check("traffic: five players asking at once cost one round",
      many.every((answer) => answer.status === 200) && afterMany.asked - afterSecond.asked === 12 && afterMany.used === 24,
      `asked ${afterMany.asked - afterSecond.asked}, counter ${afterMany.used}`);
    await control({ used: 17990 });
    const capKept = await call("GET", "/v1/traffic");
    await control({ forget: true });
    const capNone = await call("GET", "/v1/traffic");
    const afterCap = await control({});
    check("traffic: at the month's limit nothing more is asked: the kept answer, or 503 month_cap with none",
      capKept.status === 200 && capKept.data.cached === true && capNone.status === 503 && capNone.data.error === "month_cap"
      && afterCap.asked === afterMany.asked && afterCap.used === 17990, `${capKept.status}, ${capNone.status}, counter ${afterCap.used}`);
    await control({ used: 0, forget: true, fail: true });
    const refused = await call("GET", "/v1/traffic");
    await control({ fail: false });
    const afterRefusal = await call("GET", "/v1/traffic");
    check("traffic: a source that refuses the key gives 502 and is not kept; the next question asks again",
      refused.status === 502 && refused.data.error === "source_failed" && afterRefusal.status === 200 && afterRefusal.data.cached === false,
      `${refused.status} ${refused.data.error}, then ${afterRefusal.status}`);
    // what the first run against TomTom itself showed (11 December 2026): a piece of road far from the point,
    // and a road called closed. Neither may reach the game as a speed.
    const place = (id) => points.filter((p) => p.id === id).map((p) => p.lat + "," + p.lon)[0];
    await control({ forget: true, far: place("brigjen-katamso"), closed: place("hang-tuah") });
    const odd = (await call("GET", "/v1/traffic")).data.points || [];
    const farOne = odd.find((p) => p.id === "brigjen-katamso") || {};
    const closedOne = odd.find((p) => p.id === "hang-tuah") || {};
    const plain = odd.filter((p) => p.error === undefined);
    check("traffic: a piece of road more than 150 m from its point is not a measurement, nor is a road called closed",
      farOne.error === "far" && farOne.away > 2000 && farOne.away < 2400 && closedOne.error === "closed" && closedOne.closed === true
      && plain.length === 10 && plain.every((p) => p.away === 0 && p.closed === false),
      `far: ${farOne.error} ${farOne.away} m, closed: ${closedOne.error}, plain ${plain.length}`);
    // Run 25: on 11 December 2026 at 14:55 two of the twelve questions got no answer. Such a point is asked again.
    await control({ forget: true, used: 0, far: "", closed: "", flaky: place("gajah-mada") });
    const beforeFlaky = (await control({})).asked;
    const flaky = (await call("GET", "/v1/traffic")).data.points || [];
    const afterFlaky = await control({});
    check("traffic: a question that gets no answer is asked once more and counted; the round is whole",
      flaky.length === 12 && flaky.every((p) => p.error === undefined && p.now > 0) && afterFlaky.asked - beforeFlaky === 13 && afterFlaky.used === 13,
      `${flaky.filter((p) => p.error === undefined).length} of 12 with a speed, asked ${afterFlaky.asked - beforeFlaky}, counter ${afterFlaky.used}`);
    // Run 25: the server's own clock and the log of a day. Three rounds: one asked by a player, one by the
    // clock 26 minutes later, one by a player 35 minutes after that with Jalan Hang Tuah called closed.
    await control({ key: true, forget: true, clearLog: true, used: 0, far: "", closed: "" });
    const roundA = await call("GET", "/v1/traffic");
    const dayA = await call("GET", "/v1/traffic/day", { origin: "https://juw12.github.io" });
    const askedA = (await control({})).asked;
    const cron = async () => (await fetch(BASE + "/local/cron", { method: "POST" })).json();
    await cron();
    const askedEarly = (await control({})).asked;
    await control({ age: 26 * 60 * 1000 });
    const stillKept = await call("GET", "/v1/traffic");
    const askedKept = (await control({})).asked;
    const outside = await call("GET", "/cron/traffic");
    const askedOutside = (await control({})).asked;
    const rung = await cron();
    const askedTick = (await control({})).asked;
    const half = 30 * 60 * 1000;
    const nextHalf = Math.floor(Date.now() / half) * half + half;
    const dayB = await call("GET", "/v1/traffic/day");
    check("traffic clock: the half-hourly round asks nothing while the kept answer is under 25 minutes old, asks once it is older, cannot be set off from outside, and sets itself for the next half hour",
      roundA.status === 200 && roundA.data.cached === false && dayA.status === 200 && dayA.data.rounds === 1
      && dayA.headers.get("access-control-allow-origin") === "https://juw12.github.io"
      && askedEarly === askedA && stillKept.data.cached === true && askedKept === askedA
      && outside.status === 404 && askedOutside === askedA && askedTick - askedA === 12 && dayB.data.rounds === 2
      && (rung.alarm === nextHalf || rung.alarm === nextHalf - half),
      `rounds ${dayA.data.rounds} then ${dayB.data.rounds}; asked early ${askedEarly - askedA}, by a player at 26 min ${askedKept - askedA}, from outside ${askedOutside - askedA} (${outside.status}), by the clock at 26 min ${askedTick - askedA}`);
    await control({ age: 35 * 60 * 1000, closed: place("hang-tuah") });
    const roundC = await call("GET", "/v1/traffic");
    const day = (await call("GET", "/v1/traffic/day")).data;
    const slots = [...(day.work || []), ...(day.rest || [])];
    const want = Object.fromEntries((roundA.data.points || []).map((p) => [p.id, Math.round(Math.min(1, p.now / p.free) * 1000) / 1000]));
    const without = slots.filter((slot) => slot.share["hang-tuah"] === undefined);
    const mean = (slot) => Object.values(slot.share).reduce((sum, value) => sum + value, 0) / Object.keys(slot.share).length;
    check("traffic day: every round is in the log under its half hour of Batam's clock, a share is the mean of now over free, and a closed road is left out of its round",
      roundC.data.cached === false && day.source === "stand-in" && day.zone === "UTC+7" && day.rounds === 3
      && slots.reduce((sum, slot) => sum + slot.rounds, 0) === 3 && slots.length >= 2 && slots.every((slot) => /^\d\d:[03]0$/.test(slot.time))
      && slots.every((slot) => Object.entries(slot.share).every(([id, share]) => share === want[id]) && Math.abs(slot.all - mean(slot)) < 0.002)
      && without.length === 1 && without[0].rounds === 1 && Object.keys(without[0].share).length === 11
      && slots.filter((slot) => slot !== without[0]).every((slot) => Object.keys(slot.share).length === 12)
      && day.to === roundC.data.at && day.to - day.from >= 61 * 60 * 1000 && day.to - day.from < 61.5 * 60 * 1000,
      `${day.rounds} rounds in ${slots.length} half hours (${slots.map((slot) => slot.time + " x" + slot.rounds).join(", ")}), ${without.length} without Hang Tuah, from first to last ${(day.to - day.from) / 60000} min`);
    await control({ key: false });
    const dayNoKey = await call("GET", "/v1/traffic/day");
    await (async () => (await fetch(BASE + "/local/cron", { method: "POST" })).json())();
    const askedNoKey = (await control({})).asked;
    const askedBefore = askedTick + 12;
    check("traffic day: the log can be read without a key, and without a key the clock asks nothing and writes nothing",
      dayNoKey.status === 200 && dayNoKey.data.rounds === 3 && askedNoKey === askedBefore && (await call("GET", "/v1/traffic/day")).data.rounds === 3,
      `${dayNoKey.status}, rounds ${dayNoKey.data.rounds}, asked ${askedNoKey - askedBefore}`);
    await control({ key: false, forget: true, clearLog: true, used: 0, far: "", closed: "" });
  }
}

const failed = results.filter((result) => !result.pass).length;
console.log(failed ? `SERVER TESTS FAIL ${failed}/${results.length}` : `SERVER TESTS PASS ${results.length}/${results.length}`);
process.exit(failed ? 1 : 0);
