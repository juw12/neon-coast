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
const store = new NeonCoastStore({ storage: { sql } });
const env = { STORE: { idFromName: () => "main", get: () => store } };

const server = http.createServer(async (incoming, outgoing) => {
  const chunks = [];
  for await (const chunk of incoming) {
    chunks.push(chunk);
  }
  const headers = new Headers();
  for (const [name, value] of Object.entries(incoming.headers)) {
    headers.set(name, Array.isArray(value) ? value.join(", ") : value);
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
