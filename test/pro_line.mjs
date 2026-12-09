// Where the game asks for the Pro pass: node test/pro_line.mjs
// The one-file game asks the network for nothing when it is opened as a file or at any address but the one
// it is released at (README, "one offline HTML file"; the pass line's check 6). The Pro pass of
// juw12.github.io is a script of that address, so the page adds it there and nowhere else. This reads the
// built NeonCoast.html, runs the block that adds it against pretend addresses, and looks for any other
// script the page would fetch. No browser.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const html = fs.readFileSync(path.join(ROOT, "NeonCoast.html"), "utf8");
const results = [];

function check(name, pass, detail = "") {
  results.push(Boolean(pass));
  console.log(`${pass ? "PASS" : "FAIL"}  G${results.length}  ${name}${detail ? "  [" + detail + "]" : ""}`);
}

const PRO = "https://juw12.github.io/pro/pro.js";
const blocks = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].map((found) => found[1]).filter((code) => code.includes(PRO));
check("one block of the page names the Pro script", blocks.length === 1, blocks.length + " blocks");

// what the page would fetch without being asked: tags with an address, in the page as it is written
const fetched = [...html.matchAll(/<(script|link|img|iframe|audio|video|source)\b[^>]*\b(src|href)\s*=\s*["']?(https?:)?\/\/[^"'\s>]+/gi)].map((found) => found[0].slice(0, 90));
check("no tag of the page fetches from an address", fetched.length === 0, fetched.length ? fetched.join(" | ") : "0 tags");

function added(address) {
  const where = new URL(address);
  const scripts = [];
  const document = {
    createElement: (kind) => ({ kind, src: "" }),
    body: { appendChild: (node) => scripts.push(node) },
    head: { appendChild: (node) => scripts.push(node) },
  };
  const location = { protocol: where.protocol, hostname: where.hostname, host: where.host, href: where.href, origin: where.origin, pathname: where.pathname };
  new Function("location", "document", "window", "navigator", blocks[0] || "")(location, document, { location, document }, { onLine: true });
  return scripts.map((node) => node.src);
}

const QUIET = [
  ["opened as a file", "file:///C:/Users/someone/Downloads/NeonCoast.html"],
  ["opened as a file on a phone", "file:///storage/emulated/0/Download/NeonCoast.html#batam"],
  ["the preview address", "https://neon-coast-batam.pages.dev/"],
  ["a server on this computer", "http://127.0.0.1:8000/NeonCoast.html"],
  ["the released address without https", "http://juw12.github.io/neon-coast/NeonCoast.html"],
  ["a look-alike address", "https://juw12.github.io.example.com/neon-coast/"],
];
for (const [name, address] of QUIET) {
  const scripts = added(address);
  check(name + ": asks for nothing", scripts.length === 0, scripts.length ? scripts.join(", ") : "0 scripts added");
}
const released = added("https://juw12.github.io/neon-coast/NeonCoast.html");
check("the released address: the Pro script, once", released.length === 1 && released[0] === PRO, released.join(", ") || "0 scripts added");

const passed = results.filter(Boolean).length;
console.log(`PRO LINE ${passed}/${results.length}`);
process.exit(passed === results.length ? 0 : 1);
