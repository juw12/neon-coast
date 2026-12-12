// The sync server on this computer, for the checks: node server/local.mjs [port]
// The same worker.js that runs on Cloudflare, with node's own SQLite (in memory) in place of the Durable
// Object's. Nothing is kept: every start is an empty store. Needs node 24 or newer (node:sqlite).
import http from "node:http";
import { DatabaseSync } from "node:sqlite";
import worker, { NeonCoastStore } from "./worker.js";

const port = Number(process.argv[2] || 8787);
const database = new DatabaseSync(":memory:");
const sql = {
  exec(query, ...values) {
    if (!values.length && query.split(";").filter((part) => part.trim()).length > 1) {
      database.exec(query);
      return { toArray: () => [] };
    }
    const rows = database.prepare(query).all(...values);
    return { toArray: () => rows.map((row) => ({ ...row })) };
  },
};
// What Cloudflare would hand the worker as secrets. Empty at the start, as the real one is until somebody
// stores a TomTom key: GET /v1/traffic then answers 503 "no_key".
const secrets = {};
// the store's alarm, as Cloudflare keeps it: one time, or none
const alarm = { at: null };
const storage = { sql, getAlarm: async () => alarm.at, setAlarm: async (at) => { alarm.at = at; } };
const store = new NeonCoastStore({ storage }, secrets);
const env = { STORE: { idFromName: () => "main", get: () => store } };

// ---- only on this computer, for the checks: a STAND-IN for TomTom. Not TomTom, not measured traffic. ----
// GET /stand-in/flow?point=lat,lon&key=... answers in the shape of TomTom's Flow Segment Data with made-up
// speeds that depend only on the place: free 60 km/h everywhere, now 60 x a share between 0.35 and 1 worked out
// from the coordinates. POST /local/traffic {key: true|false, used: n, forget: true} switches the worker's key
// to this stand-in or off, sets the month's counter, and forgets the kept answer. The piece of road it answers
// for runs through the point asked about, except for the point named in {far: "lat,lon"}, where it lies about
// 2.2 km north; the point named in {closed: "lat,lon"} is called closed. {age: ms} makes the kept answer and
// the log that much older, {clearLog: true} empties the log, and POST /local/cron is the half-hourly clock.
// {flaky: "lat,lon"}: the next question about that point is hung up on, once.
const standIn = { asked: 0, fail: false, far: "", closed: "", flaky: "" };
function standInShare(lat, lon) {
  const mix = Math.abs(Math.sin(lat * 9173.3 + lon * 271.7));
  return Math.round((0.35 + 0.65 * mix) * 100) / 100;
}
function localOnly(incoming, body) {
  const url = new URL(incoming.url, "http://127.0.0.1:" + port);
  if (incoming.method === "GET" && url.pathname === "/stand-in/flow") {
    standIn.asked++;
    if (standIn.flaky && url.searchParams.get("point") === standIn.flaky) {
      standIn.flaky = "";                          // the first question about this point is hung up on, once
      return { hangUp: true };
    }
    if (standIn.fail || url.searchParams.get("key") !== "stand-in") {
      return { status: 403, body: { error: "stand-in: no such key" } };
    }
    const [lat, lon] = (url.searchParams.get("point") || "").split(",").map(Number);
    const free = 60;
    const asked = url.searchParams.get("point");
    const north = asked === standIn.far ? 0.02 : 0;
    const coordinate = [-0.001, 0.001].map((step) => ({ latitude: lat + north, longitude: lon + step }));
    return {
      status: 200,
      body: { flowSegmentData: { frc: "FRC2", currentSpeed: Math.round(free * standInShare(lat, lon)), freeFlowSpeed: free, confidence: 0.9, roadClosure: asked === standIn.closed, coordinates: { coordinate } } },
    };
  }
  if (incoming.method === "POST" && url.pathname === "/local/traffic") {
    const wish = JSON.parse(body.toString() || "{}");
    if (wish.key === true) {
      secrets.TOMTOM_KEY = "stand-in";
      secrets.TRAFFIC_UPSTREAM = "http://127.0.0.1:" + port + "/stand-in/flow";
    } else if (wish.key === false) {
      delete secrets.TOMTOM_KEY;
      delete secrets.TRAFFIC_UPSTREAM;
    }
    if (typeof wish.fail === "boolean") {
      standIn.fail = wish.fail;
    }
    if (typeof wish.far === "string") {
      standIn.far = wish.far;
    }
    if (typeof wish.closed === "string") {
      standIn.closed = wish.closed;
    }
    if (typeof wish.flaky === "string") {
      standIn.flaky = wish.flaky;
    }
    if (typeof wish.used === "number") {
      const month = new Date().toISOString().slice(0, 7);
      database.prepare("INSERT INTO traffic_use (month, count) VALUES (?, ?) ON CONFLICT(month) DO UPDATE SET count = excluded.count").run(month, wish.used);
    }
    if (wish.forget) {
      database.exec("DELETE FROM traffic");
    }
    if (wish.clearLog) {
      database.exec("DELETE FROM traffic_log");
    }
    if (typeof wish.age === "number") {
      // makes everything read so far that many milliseconds older: the kept answer and the rounds of the log
      database.prepare("UPDATE traffic SET at = at - ?").run(wish.age);
      database.prepare("UPDATE traffic_log SET at = at - ?").run(wish.age);
    }
    const used = database.prepare("SELECT count FROM traffic_use").all();
    return { status: 200, body: { key: Boolean(secrets.TOMTOM_KEY), asked: standIn.asked, used: used.length ? used[0].count : 0, alarm: alarm.at } };
  }
  if (incoming.method === "POST" && url.pathname === "/local/cron") {
    // what Cloudflare does when the store's alarm rings
    alarm.at = null;                               // Cloudflare clears the alarm as it rings
    return store.alarm().then(() => ({ status: 200, body: { ran: true, asked: standIn.asked, alarm: alarm.at } }));
  }
  return null;
}

const server = http.createServer(async (incoming, outgoing) => {
  const chunks = [];
  for await (const chunk of incoming) {
    chunks.push(chunk);
  }
  const headers = new Headers();
  for (const [name, value] of Object.entries(incoming.headers)) {
    headers.set(name, Array.isArray(value) ? value.join(", ") : value);
  }
  const own = await localOnly(incoming, Buffer.concat(chunks));
  if (own && own.hangUp) {
    incoming.socket.destroy();
    return;
  }
  if (own) {
    outgoing.writeHead(own.status, { "Content-Type": "application/json", "Access-Control-Allow-Origin": "*" });
    outgoing.end(JSON.stringify(own.body));
    return;
  }
  const hasBody = incoming.method !== "GET" && incoming.method !== "HEAD" && incoming.method !== "OPTIONS";
  const request = new Request("http://127.0.0.1:" + port + incoming.url, {
    method: incoming.method,
    headers,
    body: hasBody ? Buffer.concat(chunks) : undefined,
  });
  let answer;
  try {
    answer = await worker.fetch(request, env);
  } catch (error) {
    answer = new Response(JSON.stringify({ error: "server_error", message: String(error && error.message) }), { status: 500 });
  }
  const answerHeaders = {};
  answer.headers.forEach((value, name) => {
    answerHeaders[name] = value;
  });
  outgoing.writeHead(answer.status, answerHeaders);
  outgoing.end(Buffer.from(await answer.arrayBuffer()));
});
server.listen(port, "127.0.0.1", () => console.log("neon-coast-sync on http://127.0.0.1:" + port));
