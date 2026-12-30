const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const vm = require("node:vm");
const read = (f) => fs.readFileSync(f, "utf8");
const shell = vm.runInNewContext(read("sw.js") + "\nshell", { self: {} });
test("all precached files exist and exclude server and private files", () => {
  for (const path of shell) {
    assert.match(
      path,
      /^\/(?:$|app\.webmanifest$|(?:scripts|styles|assets|vendor)\/)/,
    );
    assert.ok(fs.existsSync(path === "/" ? "index.html" : path.slice(1)), path);
  }
});
test("HTML, manifest and runtime images are in the offline cache", () => {
  const refs = [...read("index.html").matchAll(/(?:src|href)="([^"]+)"/g)].map(
    (m) => m[1],
  );
  for (const icon of JSON.parse(read("app.webmanifest")).icons)
    refs.push(icon.src);
  for (const file of [
    "scripts/app.js",
    "scripts/features.js",
    "styles/style.css",
    "styles/features.css",
  ]) {
    for (const m of read(file).matchAll(/["'(]([^"'()\s]+\.(?:png|svg))["')]/g))
      refs.push(m[1]);
  }
  for (const ref of refs)
    assert.ok(shell.includes(new URL(ref, "https://localhost/").pathname), ref);
});
