const { chromium } = require("playwright-core"),
  fs = require("fs"),
  assert = require("assert/strict");
(async () => {
  const b = await chromium.launch({ channel: "chrome", headless: true });
  try {
    const page = await b.newPage({
      viewport: { width: 390, height: 844 },
      hasTouch: true,
    });
    const errors = [];
    page.on("pageerror", (e) => errors.push(e.message));
    page.setDefaultTimeout(4000);
    let release = "local-build";
    const server = require("http").createServer((req, res) => {
      const f = req.url.split("?")[0].slice(1) || "index.html";
      if (
        !/^(?:[\w-]+\/)*[\w-]+\.(html|css|js|svg|png|webmanifest)$/.test(f) ||
        !fs.existsSync(f)
      ) {
        res.writeHead(404);
        res.end();
        return;
      }
      res.setHeader(
        "Content-Type",
        {
          js: "application/javascript",
          html: "text/html",
          css: "text/css",
          svg: "image/svg+xml",
          png: "image/png",
        }[f.split(".")[1]] || "application/json",
      );
      const bytes = fs.readFileSync(f);
      res.end(
        ["index.html", "sw.js"].includes(f)
          ? bytes.toString().replaceAll("local-build", release)
          : bytes,
      );
    });
    await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
    server.unref();
    await page.route("https://**/*", (r) =>
      r.fulfill({ json: { data: { results: [] } } }),
    );
    await page.goto("http://127.0.0.1:" + server.address().port);
    await page.waitForFunction(() => navigator.serviceWorker.controller);
    await page.waitForFunction(
      () => document.querySelector("header .word")?.naturalWidth > 0,
    );
    assert.equal(
      await page.evaluate(() =>
        document.querySelector("link[rel=icon]").getAttribute("href"),
      ),
      "/assets/images/icon.png",
    );
    await page.waitForFunction(() => !!db);
    await page.evaluate(async () => {
      const bytes = new ArrayBuffer(320044),
        v = new DataView(bytes);
      for (const [i, s] of [
        [0, "RIFF"],
        [8, "WAVEfmt "],
        [36, "data"],
      ])
        for (let j = 0; j < s.length; j++) v.setUint8(i + j, s.charCodeAt(j));
      for (const [i, n] of [
        [4, 320036],
        [16, 16],
        [24, 8000],
        [28, 16000],
        [40, 320000],
      ])
        v.setUint32(i, n, true);
      for (const [i, n] of [
        [20, 1],
        [22, 1],
        [32, 2],
        [34, 16],
      ])
        v.setUint16(i, n, true);
      for (const k of ["a", "b", "c", "d"]) {
        songs[k] = { title: k, artist: "Artist", local: true };
        await storage("audio", k, new Blob([bytes], { type: "audio/wav" }));
      }
      state.lists.demo = { name: "Demo", items: ["a", "b", "c"] };
      state.extras.related = true;
      state.extras.lyrics = false;
      state.shuffle = true;
      state.repeat = 1;
      go("demo");
    });
    await page.click('[data-a="playlist"]');
    await page.waitForFunction(() => song === "a" && !audio.paused);
    await page.evaluate(() => {
      state.likes = ["a"];
      save();
    });
    release = "new-release";
    await page.evaluate(() => window.dispatchEvent(new Event("focus")));
    await page.waitForFunction(async () =>
      (await caches.keys()).includes("relaxify-vnew-release"),
    );
    await page.waitForTimeout(3800);
    assert(
      await page.evaluate(
        () =>
          !audio.paused &&
          audio.currentTime > 3 &&
          document.querySelector("meta[name=release]").content ===
            "local-build",
      ),
    );
    const loaded = page.waitForEvent("load", { timeout: 10000 });
    const position = await page.evaluate(() => {
      audio.pause();
      return audio.currentTime;
    });
    await loaded;
    await page.waitForFunction(() => song === "a" && audio.currentTime > 3);
    assert(
      await page.evaluate(
        (t) =>
          audio.paused &&
          Math.abs(t - audio.currentTime) < 0.5 &&
          state.likes[0] === "a" &&
          state.lists.demo.items.length === 3 &&
          state.shuffle &&
          queue.length === 3 &&
          document.querySelector("meta[name=release]").content ===
            "new-release",
        position,
      ),
    );
    console.log(
      "PASS upgrade deferred during playback, then reloaded with saved data and position",
    );
    await page.evaluate(() => step(1));
    await page.waitForFunction(() => song !== "a");
    const second = await page.evaluate(() => song);
    await page.evaluate(() => step(-1));
    await page.waitForFunction(() => song === "a");
    await page.evaluate(() => step(1));
    await page.waitForFunction((k) => song === k, second);
    await page.evaluate(() => step(1));
    await page.waitForFunction((k) => song !== "a" && song !== k, second);
    await page.evaluate(() => {
      audio.currentTime = 19.8;
    });
    await page.waitForFunction(() => audio.ended);
    assert.deepEqual(
      await page.evaluate(() => [
        queue,
        state.repeat,
        navigation.visited.length,
      ]),
      [["a", "b", "c"], 0, 3],
    );
    console.log("PASS shuffle previous forward boundary");
    await page.click('[data-a="full"]');
    await page.click('[data-a="expand"]');
    await page.waitForSelector("article.reading #lines");
    await page.click('[aria-label="Close expanded lyrics"]');
    await page.waitForSelector("article:not(.reading) .art");
    console.log("PASS expanded lyrics");
    const box = await page.locator(".full>.line:first-child").boundingBox();
    const c = await page.context().newCDPSession(page);
    for (const [type, y] of [
      ["touchStart", 20],
      ["touchMove", 55],
      ["touchMove", 115],
      ["touchEnd", 0],
    ])
      await c.send("Input.dispatchTouchEvent", {
        type,
        touchPoints: y ? [{ x: 190, y: box.y + y }] : [],
      });
    await page.waitForSelector("article", { state: "hidden" });
    assert(await page.locator("footer").isVisible());
    console.log("PASS swipe to mini");
    await page.context().setOffline(true);
    await page.reload();
    await page.waitForFunction(() => song && queue.length === 3);
    await page.evaluate(() => step(-1));
    await page.waitForFunction((k) => song === k, second);
    assert.deepEqual(errors, []);
    console.log("PASS offline restore and previous");
  } finally {
    await b.close();
  }
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
