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
    await page.route("https://**/*", (r) => {
      const url = new URL(r.request().url());
      const pageIndex = Number(url.searchParams.get("page"));
      const items = Array.from({ length: pageIndex ? 2 : 20 }, (_, i) => ({
        id: "t" + (i + 20 * pageIndex),
        name: "Demo " + (i + 20 * pageIndex),
        album: { name: "Test album" },
        artists: { primary: [{ name: "Tester" }] },
      }));
      if (url.pathname.endsWith("/search/songs") && url.searchParams.get("query")==="tester") {
        if(pageIndex) items[0].name="Demo 2";
        else items[3].name="Demo 2";
      }
      if (url.pathname.endsWith("/search/albums") && url.searchParams.get("query")==="Orange")
        return r.fulfill({json:{data:{results:[{id:"1041693",name:"Orange",language:"telugu",year:2010}]}}});
      if (url.pathname.endsWith("/albums") && url.searchParams.has("id"))
        return r.fulfill({json:{data:{name:"Orange",songs:items.slice(0,7)}}});
      if (url.pathname.endsWith("/artists/123/songs")) {
        const songs=["Baarishein","Baarishien","Baarishein (Acoustic)","Alag Aasman","Alag Aasmaan","Rain 2","Rain 3","Wrong artist"].map((name,i)=>({
          ...items[i], name, artists:{primary:[{id:i===7?"999":"123",name:"Tester"}],all:[{id:"123",role:"singer"}]}
        }));
        return r.fulfill({json:{data:{songs,total:songs.length}}});
      }
      const data = url.pathname.endsWith("/artists")
        ? { results: [{ id: "123", name: "Tester" }] }
        : {
            results: items,
            songs: items,
            total: 20 + (url.pathname.includes("/search/") ? 2 : 0),
          };
      return r.fulfill({ json: { data } });
    });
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
    await page.click('[data-a="library"]');
    await page.click('[data-a="dna"]');
    await page.click('[data-extra="period:Week"]');
    assert.equal(await page.locator(".bars button").count(), 7);
    await page.click("[data-extra=earlier]");
    await page.click("[data-extra=later]");
    await page.click('[data-extra="period:Year"]');
    assert.equal(await page.locator(".bars button").count(), 12);
    await page.click("[data-a=settings]");
    assert.equal(await page.locator("#fade option").count(), 13);
    await page.selectOption("#quality", "dataSaver");
    assert.equal(await page.evaluate(() => state.extras.quality), "dataSaver");
    await page.click("[data-extra=local]");
    await page.waitForSelector(".usage");
    await page.click("[data-a=library]");
    await page.click("[data-extra=import]");
    await page.click("[data-extra=cancelImport]");
    await page.waitForSelector("dialog", { state: "hidden" });
    await page.route("**/api/playlist?*", route => route.fulfill({json:{
      name:"Import test", offset:0, total:3, tracks:[
        {title:"Demo 1",artist:"Tester"}, {title:"Demo 1",artist:"Tester"},
        {title:"Demo 1",artist:"Other"}
      ]
    }}));
    await page.click("[data-extra=import]");
    await page.click("#tracks summary");
    await page.fill("#tracks [name=url]", "https://open.spotify.com/playlist/"+"a".repeat(22));
    await page.fill("#tracks [name=code]", "a".repeat(64));
    await page.click("#tracks .primary");
    await page.waitForFunction(()=>state.lists[view]?.name==="Import test");
    assert.deepEqual(await page.evaluate(()=>{
      const list=state.lists[view];
      return [list.items.length,canPlay(list.items[0]),list.unmatched.length];
    }), [1,true,1]);
    console.log("PASS playlist lookup, duplicate and unmatched artist");
    await page.click("[data-a=home]");
    await page.waitForSelector(".suggest[data-a=demo]");
    await page.click("[data-a=search]");
    await page.fill("#query", "Orange");
    await page.click('[data-extra="soundtrack:1041693"]');
    await page.waitForSelector('[data-a=playlist]');
    assert.equal(await page.evaluate(()=>list.length),7);
    await page.click("[data-a=search]");
    await page.fill("#query", "tester");
    await page.click('[data-extra="moreResults:1"]');
    await page.waitForSelector("text=End of available results");
    assert.equal(await page.locator("#catalog b").evaluateAll(nodes=>nodes.filter(n=>n.textContent==="Demo 2").length),1);
    await page.click('[data-extra="artist:123"]');
    assert.equal(await page.locator("#files,[data-a=files]").count(),0);
    await page.waitForSelector(".artistrows b");
    assert.deepEqual(await page.locator(".artistrows b").allTextContents(),
      ["Baarishein","Alag Aasman","Rain 2","Rain 3"]);
    console.log("PASS album search, artist credits and variant grouping");
    await page.click('[data-extra^="recordOptions:"]');
    await page.waitForSelector('dialog[open] [data-extra="record:t0"]');
    await page.click('[data-a=dismiss]');
    await page.click("[data-extra=artistAlbums]");
    await page.click('[data-extra="artistAlbum:0"]');
    assert.equal(await page.locator("main h1").innerText(), "Test album");
    await page.evaluate(() => go("demo"));
    await page.waitForSelector("[data-extra=shuffleSet]");
    console.log(
      "PASS Music DNA, offline manager, Home, pagination, artist albums, playlist actions",
    );
    await page.click('[data-a="playlist"]');
    await page.waitForFunction(() => song === "a" && !audio.paused);
    await page.evaluate(() => {
      state.likes = ["a"];
      save();
    });
    await page.waitForFunction(() => audio.currentTime > 1);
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
    await page.waitForSelector("article svg.timeline-cat path", {state:"attached"});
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
    await page.waitForSelector("footer svg.timeline-cat");
    console.log("PASS swipe to mini and inline timeline cats");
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
