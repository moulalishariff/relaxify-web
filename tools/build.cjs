const fs = require("node:fs");
const { randomUUID } = require("node:crypto");
const vm = require("node:vm");
const path = require("node:path");
const version = randomUUID();
const worker = fs.readFileSync("sw.js", "utf8");
const shell = vm.runInNewContext(worker + "\nshell", { self: {} });
for (const url of [...shell, "/sw.js"]) {
  const file = url === "/" ? "index.html" : url.slice(1);
  const out = path.join("dist", file);
  fs.mkdirSync(path.dirname(out), { recursive: true });
  if (["index.html", "sw.js"].includes(file)) {
    const source = fs.readFileSync(file, "utf8");
    if (!source.includes("local-build"))
      throw Error("Missing version marker: " + file);
    fs.writeFileSync(out, source.replaceAll("local-build", version));
  } else fs.copyFileSync(file, out);
}
for (const name of ["lucide-license.txt", "tags-license.txt"])
  fs.copyFileSync("vendor/" + name, "dist/vendor/" + name);
fs.writeFileSync(
  "dist/version.json",
  JSON.stringify({
    version,
    commit: process.env.VERCEL_GIT_COMMIT_SHA || null,
  }),
);
console.log("relaxify build", version);
