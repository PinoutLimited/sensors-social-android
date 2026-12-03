// The page loads www/*.js as classic scripts that share one global scope (index.html), so a name
// declared at the top level of two of them stops the app at start with a blank screen.
const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

test("no top-level name is declared in two of the page's scripts", () => {
  const www = path.join(__dirname, "..", "www");
  const html = fs.readFileSync(path.join(www, "index.html"), "utf8");
  const files = [...html.matchAll(/<script src="([^"]+)"><\/script>/g)].map((m) => m[1]);
  assert.ok(files.includes("measure.js") && files.includes("app.js"));
  const names = (src) => [...src.matchAll(/^(?:const|let|class|function|async function) ([A-Za-z_$][\w$]*)/gm)].map((m) => m[1]);
  const seen = new Map();
  for (const f of files) for (const n of names(fs.readFileSync(path.join(www, f), "utf8"))) {
    assert.ok(!seen.has(n), `${n} is declared in both ${seen.get(n)} and ${f}`);
    seen.set(n, f);
  }
});
