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

async function call(method, path, { token, body, origin } = {}) {
  const headers = {};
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

const failed = results.filter((result) => !result.pass).length;
console.log(failed ? `SERVER TESTS FAIL ${failed}/${results.length}` : `SERVER TESTS PASS ${results.length}/${results.length}`);
process.exit(failed ? 1 : 0);
