const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const vm = require("node:vm");

test("lock screen restores track controls on every playing event", async () => {
  const actions = new Map();
  const audio = new EventTarget();
  audio.play = async () => { audio.paused = false; };
  audio.pause = () => { audio.paused = true; };
  const context = vm.createContext({
    navigator: { mediaSession: {
      setActionHandler(name, handler) { actions.set(name, handler); },
    } },
    document: {
      addEventListener() {},
      querySelector: (s) => s === "#audio" ? audio : s === "#catalog" ? null : {},
    },
    MediaMetadata: class {},
    location: { origin: "https://example.org" },
    localStorage: { getItem() { return null; }, setItem() {} },
    indexedDB: { open: () => ({}) },
    icons: {}, clearTimeout,
  });
  const run = (code) => vm.runInContext(code, context);
  run(fs.readFileSync("scripts/app.js", "utf8"));
  await run(`
    player = render = () => {};
    resolveStream = async id => "mock:" + id;
    for (const id of ["a", "b", "c"])
      songs[id] = { provider: "JioSaavn", sourceId: id, title: id };
    play("b", ["a", "b", "c"]);
  `);

  for (const [action, target] of [["nexttrack", "c"], ["previoustrack", "b"]]) {
    // Simulate the OS resetting its controls when an audio source starts.
    actions.clear();
    audio.dispatchEvent(new Event("playing"));
    assert.equal(actions.get("seekbackward"), null);
    assert.equal(actions.get("seekforward"), null);
    actions.get("seekto")({ seekTime: 42 });
    assert.equal(audio.currentTime, 42);
    actions.get(action)();
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(run("song"), target);
    assert.equal(audio.src, "mock:" + target);
  }
  actions.get("pause")();
  assert.equal(audio.paused, true);
  await actions.get("play")();
  assert.equal(audio.paused, false);
});
