// Neon Coast accounts and saves that follow the player. One Cloudflare Worker with one Durable Object (binding STORE) that keeps
// everything in its own SQLite storage, so no separate database has to exist.
// Design notes:
// - The app derives a key from the password (PBKDF2-SHA256, 600,000 rounds, salted with the username) and sends
//   only that key. The slow, guess-resisting work is done there. The server stores a salted SHA-256 of that
//   256-bit key, so a copy of the storage holds nothing that can be sent back to sign in.
// - Sessions are random 256-bit tokens sent as "Authorization: Bearer". Only their SHA-256 is stored.
// - Progress is one opaque text blob per account with a version number (optimistic concurrency):
//   a write must name the version it was based on, otherwise it gets 409 with the newer copy to merge.
// - Every sign-in path is rate limited per name and per network address (address stored hashed).
// - Since run 16 the app locks the saves before it sends them (enc "e2e1": AES-256-GCM with a key made on the
//   device). The server keeps that key only wrapped: once under a second key derived from the password, which
//   is never sent, and once under a key derived from the recovery code, which the app now makes itself and of
//   which the server only gets a verifier. So nothing stored here opens a save, and the recovery code still
//   does. Accounts from before (no wraps, the code made here) keep working until the app upgrades them.

// Who may call from a browser. Nothing here rests on it: there are no cookies, a request is only as good as
// the token it carries. "null" is what a browser sends for the game opened as a file, which is how the
// one-file build is played; the pages.dev pattern covers the preview builds of the same project.
const ALLOWED_ORIGINS = new Set([
  "https://juw12.github.io",
  "https://neon-coast-batam.pages.dev",
  "http://localhost:8765",
  "http://127.0.0.1:8765",
  "null",
]);
const ALLOWED_PATTERN = /^https:\/\/[a-z0-9-]+\.neon-coast-batam\.pages\.dev$/;

const MINUTE = 60 * 1000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;
const SESSION_LIFETIME = 180 * DAY;
const MAX_BLOB_CHARS = 200000;
const MAX_BODY_CHARS = MAX_BLOB_CHARS + 2000;
const MAX_WRITES_PER_DAY = 1500;
const MAX_SESSIONS_PER_USER = 20;

const LIMITS = {
  loginPerName: { limit: 10, window: 15 * MINUTE },
  loginPerAddress: { limit: 30, window: 15 * MINUTE },
  signupPerAddress: { limit: 5, window: HOUR },
  signupEveryone: { limit: 300, window: DAY },
  recoverPerName: { limit: 5, window: HOUR },
  recoverPerAddress: { limit: 10, window: HOUR },
};

const USERNAME_PATTERN = /^[a-z0-9][a-z0-9._@+-]{2,63}$/;
const AUTH_KEY_PATTERN = /^[A-Za-z0-9_-]{43}$/;
const RECOVERY_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
const WRAP_PATTERN = /^[A-Za-z0-9_-]{80}$/;      // 12 bytes of nonce + 32 of key + 16 of tag, base64url
const ENCODINGS = new Set(["json", "gzip-b64", "e2e1"]);

const SCHEMA = `
  CREATE TABLE IF NOT EXISTS users (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    username TEXT NOT NULL UNIQUE,
    salt TEXT NOT NULL,
    hash TEXT NOT NULL,
    recovery_hash TEXT NOT NULL,
    created_at INTEGER NOT NULL
  );
  CREATE TABLE IF NOT EXISTS sessions (
    token_hash TEXT PRIMARY KEY,
    user_id INTEGER NOT NULL,
    device TEXT NOT NULL DEFAULT '',
    created_at INTEGER NOT NULL,
    last_seen INTEGER NOT NULL,
    expires_at INTEGER NOT NULL
  );
  CREATE INDEX IF NOT EXISTS sessions_user ON sessions (user_id);
  CREATE TABLE IF NOT EXISTS states (
    user_id INTEGER PRIMARY KEY,
    version INTEGER NOT NULL,
    enc TEXT NOT NULL,
    blob TEXT NOT NULL,
    updated_at INTEGER NOT NULL,
    writes_day TEXT NOT NULL DEFAULT '',
    writes_count INTEGER NOT NULL DEFAULT 0
  );
  CREATE TABLE IF NOT EXISTS attempts (
    key TEXT NOT NULL,
    at INTEGER NOT NULL
  );
  CREATE INDEX IF NOT EXISTS attempts_key ON attempts (key, at);
`;

// Thin wrapper over the Durable Object's SQLite: first row, all changed rows, or nothing.
class Database {
  constructor(sql) {
    this.sql = sql;
  }

  first(query, ...values) {
    return this.sql.exec(query, ...values).toArray()[0] || null;
  }

  run(query, ...values) {
    return this.sql.exec(query, ...values).toArray();
  }
}

class HttpError extends Error {
  constructor(status, code) {
    super(code);
    this.status = status;
    this.code = code;
  }
}

// ---------- small helpers ----------
function toBase64Url(bytes) {
  let binary = "";
  for (const byte of bytes) {
    binary += String.fromCharCode(byte);
  }
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function randomBytes(count) {
  return crypto.getRandomValues(new Uint8Array(count));
}

async function sha256Hex(text) {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}

async function hashAuthKey(authKey, saltText) {
  return sha256Hex("neon-coast-auth:" + saltText + ":" + authKey);
}

// Compares two strings without stopping at the first different character.
function sameText(left, right) {
  if (left.length !== right.length) {
    return false;
  }
  let difference = 0;
  for (let index = 0; index < left.length; index += 1) {
    difference |= left.charCodeAt(index) ^ right.charCodeAt(index);
  }
  return difference === 0;
}

function newRecoveryCode() {
  const bytes = randomBytes(16);
  const letters = [...bytes].map((byte) => RECOVERY_ALPHABET[byte % 32]).join("");
  return letters.match(/.{4}/g).join("-");
}

function normalizeRecoveryCode(code) {
  return String(code || "").toUpperCase().replace(/[^A-Z0-9]/g, "");
}

function cleanUsername(value) {
  const username = String(value || "").trim().toLowerCase();
  if (!USERNAME_PATTERN.test(username)) {
    throw new HttpError(400, "bad_username");
  }
  return username;
}

function cleanAuthKey(value) {
  if (typeof value !== "string" || !AUTH_KEY_PATTERN.test(value)) {
    throw new HttpError(400, "bad_request");
  }
  return value;
}

function cleanWrap(value) {
  if (typeof value !== "string" || !WRAP_PATTERN.test(value)) {
    throw new HttpError(400, "bad_request");
  }
  return value;
}

// What the server keeps of a recovery code the app made: a hash of the verifier the app derived from it.
async function hashRecoveryKey(recoveryKey) {
  return sha256Hex("neon-coast-rk:" + cleanAuthKey(recoveryKey));
}

function cleanDevice(value) {
  return String(value || "").replace(/[^\w .,()\-]/g, "").slice(0, 60);
}

async function readJson(request) {
  const text = await request.text();
  if (text.length > MAX_BODY_CHARS) {
    throw new HttpError(413, "too_large");
  }
  try {
    const body = JSON.parse(text);
    if (body && typeof body === "object" && !Array.isArray(body)) {
      return body;
    }
  } catch (error) {
    /* falls through to the error below */
  }
  throw new HttpError(400, "bad_request");
}

// ---------- rate limiting ----------
async function addressKey(request) {
  const address = request.headers.get("CF-Connecting-IP") || "unknown";
  return (await sha256Hex("neon-coast-address:" + address)).slice(0, 20);
}

function assertUnderLimit(db, key, rule, now) {
  const row = db.first("SELECT COUNT(*) AS n FROM attempts WHERE key = ? AND at > ?", key, now - rule.window);
  if (row.n >= rule.limit) {
    throw new HttpError(429, "rate_limited");
  }
}

function countAttempt(db, key, now) {
  db.run("INSERT INTO attempts (key, at) VALUES (?, ?)", key, now);
}

function tidy(db, now) {
  db.run("DELETE FROM attempts WHERE at < ?", now - DAY);
  db.run("DELETE FROM sessions WHERE expires_at < ?", now);
}

// ---------- sessions ----------
async function openSession(db, userId, device, now) {
  const token = toBase64Url(randomBytes(32));
  db.run(
    "INSERT INTO sessions (token_hash, user_id, device, created_at, last_seen, expires_at) VALUES (?, ?, ?, ?, ?, ?)",
    await sha256Hex(token), userId, cleanDevice(device), now, now, now + SESSION_LIFETIME
  );
  // Keep only the newest sessions of an account.
  db.run(
    "DELETE FROM sessions WHERE user_id = ?1 AND token_hash NOT IN " +
      "(SELECT token_hash FROM sessions WHERE user_id = ?1 ORDER BY created_at DESC LIMIT ?2)",
    userId, MAX_SESSIONS_PER_USER
  );
  return token;
}

async function requireSession(db, request, now) {
  const header = request.headers.get("Authorization") || "";
  const token = header.startsWith("Bearer ") ? header.slice(7).trim() : "";
  if (!AUTH_KEY_PATTERN.test(token)) {
    throw new HttpError(401, "unauthorized");
  }
  const tokenHash = await sha256Hex(token);
  const session = db.first(
    "SELECT s.user_id AS userId, s.last_seen AS lastSeen, u.username AS username, u.salt AS salt, u.hash AS hash, " +
      "u.wrap_pw AS wrapPw, u.created_at AS createdAt FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.token_hash = ? AND s.expires_at > ?",
    tokenHash, now
  );
  if (!session) {
    throw new HttpError(401, "unauthorized");
  }
  if (now - session.lastSeen > DAY) {
    db.run("UPDATE sessions SET last_seen = ?, expires_at = ? WHERE token_hash = ?", now, now + SESSION_LIFETIME, tokenHash);
  }
  return { ...session, tokenHash };
}

async function checkAuthKey(user, authKey) {
  return sameText(await hashAuthKey(authKey, user.salt), user.hash);
}

// ---------- routes ----------
async function signup(db, request, now) {
  const body = await readJson(request);
  const username = cleanUsername(body.username);
  const authKey = cleanAuthKey(body.authKey);
  const address = "signup:a:" + (await addressKey(request));
  assertUnderLimit(db, address, LIMITS.signupPerAddress, now);
  assertUnderLimit(db, "signup:all", LIMITS.signupEveryone, now);

  // An app that locks its saves brings the wrapped key and the verifier of a recovery code it made itself.
  const locked = body.recoveryKey !== undefined || body.wrapPw !== undefined || body.wrapRc !== undefined;
  const wrapPw = locked ? cleanWrap(body.wrapPw) : "";
  const wrapRc = locked ? cleanWrap(body.wrapRc) : "";
  const salt = toBase64Url(randomBytes(16));
  const recoveryCode = locked ? "" : newRecoveryCode();
  const hash = await hashAuthKey(authKey, salt);
  const recoveryHash = locked ? await hashRecoveryKey(body.recoveryKey) : await sha256Hex(normalizeRecoveryCode(recoveryCode));
  const created = db.run(
    "INSERT INTO users (username, salt, hash, recovery_hash, created_at, wrap_pw, wrap_rc) VALUES (?, ?, ?, ?, ?, ?, ?) " +
      "ON CONFLICT (username) DO NOTHING RETURNING id",
    username, salt, hash, recoveryHash, now, wrapPw, wrapRc
  );
  if (!created.length) {
    throw new HttpError(409, "name_taken");
  }
  countAttempt(db, address, now);
  countAttempt(db, "signup:all", now);
  const token = await openSession(db, created[0].id, body.device, now);
  return { status: 201, body: locked ? { username, token, version: 0 } : { username, token, recoveryCode, version: 0 } };
}

async function login(db, request, now) {
  const body = await readJson(request);
  const username = cleanUsername(body.username);
  const authKey = cleanAuthKey(body.authKey);
  const nameKey = "login:n:" + username;
  const address = "login:a:" + (await addressKey(request));
  assertUnderLimit(db, nameKey, LIMITS.loginPerName, now);
  assertUnderLimit(db, address, LIMITS.loginPerAddress, now);

  const user = db.first("SELECT id, salt, hash, wrap_pw AS wrapPw FROM users WHERE username = ?", username);
  // An unknown name does the same work as a wrong password, so the two answers look the same.
  const matches = await checkAuthKey(user || { salt: "none", hash: "" }, authKey);
  if (!user || !matches) {
    countAttempt(db, nameKey, now);
    countAttempt(db, address, now);
    throw new HttpError(401, "invalid_login");
  }
  const token = await openSession(db, user.id, body.device, now);
  // The wrapped key of the saves goes only to who proved the password; "" for an account from before run 16.
  return { status: 200, body: { username, token, wrapPw: user.wrapPw } };
}

// The first half of a recovery with a code the app made: who proves the code gets the key of the saves as it
// was wrapped under that code. Nothing is changed yet, so a recovery that stops here loses nothing.
async function openRecovery(db, request, now) {
  const body = await readJson(request);
  const username = cleanUsername(body.username);
  const offered = await hashRecoveryKey(body.recoveryKey);
  const nameKey = "recover:n:" + username;
  const address = "recover:a:" + (await addressKey(request));
  assertUnderLimit(db, nameKey, LIMITS.recoverPerName, now);
  assertUnderLimit(db, address, LIMITS.recoverPerAddress, now);

  const user = db.first("SELECT recovery_hash AS recoveryHash, wrap_rc AS wrapRc FROM users WHERE username = ?", username);
  if (user && !user.wrapRc) {
    // An account from before run 16: its code was made here and is sent as it is (see recover below).
    throw new HttpError(409, "legacy_account");
  }
  if (!user || !sameText(offered, user.recoveryHash)) {
    countAttempt(db, nameKey, now);
    countAttempt(db, address, now);
    throw new HttpError(401, "invalid_recovery");
  }
  return { status: 200, body: { wrapRc: user.wrapRc } };
}

async function recover(db, request, now) {
  const body = await readJson(request);
  const username = cleanUsername(body.username);
  const newAuthKey = cleanAuthKey(body.newAuthKey);
  const locked = body.recoveryKey !== undefined;
  const nameKey = "recover:n:" + username;
  const address = "recover:a:" + (await addressKey(request));
  assertUnderLimit(db, nameKey, LIMITS.recoverPerName, now);
  assertUnderLimit(db, address, LIMITS.recoverPerAddress, now);

  const user = db.first("SELECT id, recovery_hash AS recoveryHash, wrap_rc AS wrapRc FROM users WHERE username = ?", username);
  const salt = toBase64Url(randomBytes(16));
  const hash = await hashAuthKey(newAuthKey, salt);
  if (locked) {
    // The second half: the new password, the key wrapped again under it and under a new code, all in one step.
    const offered = await hashRecoveryKey(body.recoveryKey);
    const wrapPw = cleanWrap(body.wrapPw);
    const wrapRc = cleanWrap(body.wrapRc);
    const nextHash = await hashRecoveryKey(body.newRecoveryKey);
    if (!user || !user.wrapRc || !sameText(offered, user.recoveryHash)) {
      countAttempt(db, nameKey, now);
      countAttempt(db, address, now);
      throw new HttpError(401, "invalid_recovery");
    }
    db.run("UPDATE users SET salt = ?, hash = ?, recovery_hash = ?, wrap_pw = ?, wrap_rc = ? WHERE id = ?", salt, hash, nextHash, wrapPw, wrapRc, user.id);
    db.run("DELETE FROM sessions WHERE user_id = ?", user.id);
    const token = await openSession(db, user.id, body.device, now);
    return { status: 200, body: { username, token } };
  }
  const code = normalizeRecoveryCode(body.recoveryCode);
  const codeHash = await sha256Hex(code);
  if (!user || user.wrapRc || code.length !== 16 || !sameText(codeHash, user.recoveryHash)) {
    countAttempt(db, nameKey, now);
    countAttempt(db, address, now);
    throw new HttpError(401, "invalid_recovery");
  }
  // A used code is replaced, and every device is signed out.
  const recoveryCode = newRecoveryCode();
  const recoveryHash = await sha256Hex(normalizeRecoveryCode(recoveryCode));
  db.run("UPDATE users SET salt = ?, hash = ?, recovery_hash = ? WHERE id = ?", salt, hash, recoveryHash, user.id);
  db.run("DELETE FROM sessions WHERE user_id = ?", user.id);
  const token = await openSession(db, user.id, body.device, now);
  return { status: 200, body: { username, token, recoveryCode } };
}

// Changing the password or deleting the account asks for the current password again.
async function confirmPassword(db, session, authKey, now) {
  const nameKey = "login:n:" + session.username;
  assertUnderLimit(db, nameKey, LIMITS.loginPerName, now);
  if (!(await checkAuthKey(session, cleanAuthKey(authKey)))) {
    countAttempt(db, nameKey, now);
    throw new HttpError(401, "invalid_login");
  }
}

async function changePassword(db, request, session, now) {
  const body = await readJson(request);
  const newAuthKey = cleanAuthKey(body.newAuthKey);
  // An account with locked saves must bring their key wrapped under the new password, or the next sign-in
  // could not open them.
  const wrapPw = session.wrapPw || body.wrapPw !== undefined ? cleanWrap(body.wrapPw) : "";
  if (wrapPw && !session.wrapPw) {
    throw new HttpError(400, "bad_request");
  }
  await confirmPassword(db, session, body.authKey, now);
  const salt = toBase64Url(randomBytes(16));
  const hash = await hashAuthKey(newAuthKey, salt);
  db.run("UPDATE users SET salt = ?, hash = ?, wrap_pw = ? WHERE id = ?", salt, hash, wrapPw, session.userId);
  // Other devices are signed out; this one stays.
  db.run("DELETE FROM sessions WHERE user_id = ? AND token_hash != ?", session.userId, session.tokenHash);
  return { status: 200, body: { ok: true } };
}

// The key of the saves, wrapped anew, and the verifier of a new recovery code: how an account from before
// run 16 gets locked saves, and how a new code is made. It asks for the password again, as a stolen session
// could otherwise set a recovery code of its own and take the account with it.
async function setKeys(db, request, session, now) {
  const body = await readJson(request);
  const wrapPw = cleanWrap(body.wrapPw);
  const wrapRc = cleanWrap(body.wrapRc);
  const recoveryHash = await hashRecoveryKey(body.recoveryKey);
  await confirmPassword(db, session, body.authKey, now);
  db.run("UPDATE users SET recovery_hash = ?, wrap_pw = ?, wrap_rc = ? WHERE id = ?", recoveryHash, wrapPw, wrapRc, session.userId);
  return { status: 200, body: { ok: true } };
}

async function deleteAccount(db, request, session, now) {
  const body = await readJson(request);
  await confirmPassword(db, session, body.authKey, now);
  db.run("DELETE FROM states WHERE user_id = ?", session.userId);
  db.run("DELETE FROM sessions WHERE user_id = ?", session.userId);
  db.run("DELETE FROM users WHERE id = ?", session.userId);
  return { status: 200, body: { ok: true } };
}

function readState(db, session) {
  const row = db.first("SELECT version, enc, blob, updated_at AS updatedAt FROM states WHERE user_id = ?", session.userId);
  return { status: 200, body: row || { version: 0, enc: "json", blob: null, updatedAt: 0 } };
}

async function writeState(db, request, session, now) {
  const body = await readJson(request);
  const baseVersion = Number(body.baseVersion);
  if (!Number.isInteger(baseVersion) || baseVersion < 0 || !ENCODINGS.has(body.enc) || typeof body.blob !== "string" || !body.blob) {
    throw new HttpError(400, "bad_request");
  }
  if (body.blob.length > MAX_BLOB_CHARS) {
    throw new HttpError(413, "too_large");
  }
  const today = new Date(now).toISOString().slice(0, 10);
  const current = db.first("SELECT writes_day AS writesDay, writes_count AS writesCount FROM states WHERE user_id = ?", session.userId);
  const writesToday = current && current.writesDay === today ? current.writesCount : 0;
  if (writesToday >= MAX_WRITES_PER_DAY) {
    throw new HttpError(429, "rate_limited");
  }

  const saved = baseVersion === 0
    ? db.run(
      "INSERT INTO states (user_id, version, enc, blob, updated_at, writes_day, writes_count) VALUES (?, 1, ?, ?, ?, ?, 1) ON CONFLICT (user_id) DO NOTHING RETURNING version",
      session.userId, body.enc, body.blob, now, today
    )
    : db.run(
      "UPDATE states SET version = version + 1, enc = ?, blob = ?, updated_at = ?, writes_day = ?, writes_count = ? WHERE user_id = ? AND version = ? RETURNING version",
      body.enc, body.blob, now, today, writesToday + 1, session.userId, baseVersion
    );
  if (!saved.length) {
    return { status: 409, body: { error: "conflict", ...readState(db, session).body } };
  }
  return { status: 200, body: { version: saved[0].version, updatedAt: now } };
}

function describeAccount(db, session) {
  const sessions = db.first("SELECT COUNT(*) AS n FROM sessions WHERE user_id = ?", session.userId);
  const saved = db.first("SELECT version, updated_at AS updatedAt FROM states WHERE user_id = ?", session.userId);
  return {
    status: 200,
    body: {
      username: session.username,
      createdAt: session.createdAt,
      devices: sessions.n,
      version: saved ? saved.version : 0,
      updatedAt: saved ? saved.updatedAt : 0,
      locked: Boolean(session.wrapPw),
    },
  };
}

async function handle(request, db) {
  const url = new URL(request.url);
  const route = request.method + " " + url.pathname;
  const now = Date.now();

  if (Math.random() < 0.02) {
    tidy(db, now);
  }
  if (route === "POST /v1/signup") {
    return signup(db, request, now);
  }
  if (route === "POST /v1/login") {
    return login(db, request, now);
  }
  if (route === "POST /v1/recover") {
    return recover(db, request, now);
  }
  if (route === "POST /v1/recover/open") {
    return openRecovery(db, request, now);
  }

  const signedIn = new Set([
    "GET /v1/me", "GET /v1/state", "PUT /v1/state", "POST /v1/logout", "POST /v1/logout-all", "POST /v1/password", "POST /v1/keys", "DELETE /v1/account",
  ]);
  if (!signedIn.has(route)) {
    throw new HttpError(404, "not_found");
  }
  const session = await requireSession(db, request, now);
  switch (route) {
    case "GET /v1/me":
      return describeAccount(db, session);
    case "GET /v1/state":
      return readState(db, session);
    case "PUT /v1/state":
      return writeState(db, request, session, now);
    case "POST /v1/logout":
      db.run("DELETE FROM sessions WHERE token_hash = ?", session.tokenHash);
      return { status: 200, body: { ok: true } };
    case "POST /v1/logout-all":
      db.run("DELETE FROM sessions WHERE user_id = ?", session.userId);
      return { status: 200, body: { ok: true } };
    case "POST /v1/password":
      return changePassword(db, request, session, now);
    case "POST /v1/keys":
      return setKeys(db, request, session, now);
    default:
      return deleteAccount(db, request, session, now);
  }
}

function jsonResponse(result, extraHeaders = {}) {
  return new Response(JSON.stringify(result.body), {
    status: result.status,
    headers: {
      ...extraHeaders,
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "no-store",
      "X-Content-Type-Options": "nosniff",
      "Referrer-Policy": "no-referrer",
    },
  });
}

// The one storage object. Requests reach it through the Worker below.
export class NeonCoastStore {
  constructor(ctx) {
    this.db = new Database(ctx.storage.sql);
    ctx.storage.sql.exec(SCHEMA);
    // A store from before run 16 gets the two columns of the wrapped key; one that has them is left alone.
    try {
      ctx.storage.sql.exec("SELECT wrap_pw, wrap_rc FROM users LIMIT 1").toArray();
    } catch (error) {
      ctx.storage.sql.exec("ALTER TABLE users ADD COLUMN wrap_pw TEXT NOT NULL DEFAULT ''");
      ctx.storage.sql.exec("ALTER TABLE users ADD COLUMN wrap_rc TEXT NOT NULL DEFAULT ''");
    }
  }

  async fetch(request) {
    try {
      return jsonResponse(await handle(request, this.db));
    } catch (error) {
      if (error instanceof HttpError) {
        return jsonResponse({ status: error.status, body: { error: error.code } });
      }
      console.error("neon-coast-sync failure:", error && error.message);
      return jsonResponse({ status: 500, body: { error: "server_error" } });
    }
  }
}

function corsHeaders(request) {
  const origin = request.headers.get("Origin") || "";
  const headers = { Vary: "Origin" };
  if (ALLOWED_ORIGINS.has(origin) || ALLOWED_PATTERN.test(origin)) {
    headers["Access-Control-Allow-Origin"] = origin;
    headers["Access-Control-Allow-Methods"] = "GET, POST, PUT, DELETE, OPTIONS";
    headers["Access-Control-Allow-Headers"] = "Authorization, Content-Type";
    headers["Access-Control-Max-Age"] = "86400";
  }
  return headers;
}

export default {
  async fetch(request, env) {
    const cors = corsHeaders(request);
    if (request.method === "OPTIONS") {
      return new Response(null, { status: 204, headers: cors });
    }
    if (request.method === "GET" && new URL(request.url).pathname === "/v1/health") {
      return jsonResponse({ status: 200, body: { ok: true, service: "neon-coast-sync" } }, cors);
    }
    const store = env.STORE.get(env.STORE.idFromName("main"));
    const answer = await store.fetch(request);
    const headers = new Headers(answer.headers);
    for (const [name, value] of Object.entries(cors)) {
      headers.set(name, value);
    }
    return new Response(answer.body, { status: answer.status, headers });
  },
};
