// Activate the complete cached shell immediately, but only navigate an idle tab.
(() => {
  if (!("serviceWorker" in navigator)) return;
  const workers = navigator.serviceWorker;
  const release = document.querySelector("meta[name=release]").content;
  let registration,
    checking = false,
    pending = false,
    reloading = false,
    idleTimer;
  const busy = () =>
    !db ||
    storageFailed ||
    pendingActions ||
    !audio.paused ||
    audio.seeking ||
    document.hidden ||
    modal.open ||
    document.activeElement?.matches(
      "input,textarea,select,[contenteditable]",
    ) ||
    (typeof sleep !== "undefined" && sleep > Date.now());
  function defer() {
    clearTimeout(idleTimer);
    if (!pending || reloading) return;
    idleTimer = setTimeout(() => {
      if (busy()) {
        defer();
        return;
      }
      reloading = true;
      location.reload();
    }, 3000);
  }
  for (const selector of ["#files", "#backup", "#lrc"]) {
    const input = document.querySelector(selector),
      handler = input.onchange;
    input.onchange = async function (event) {
      pendingActions++;
      try {
        await handler.call(this, event);
      } finally {
        pendingActions--;
        defer();
      }
    };
  }
  function inspect() {
    const controller = workers.controller;
    if (!controller) return;
    const channel = new MessageChannel();
    const timeout = setTimeout(() => channel.port1.close(), 5000);
    channel.port1.onmessage = ({ data }) => {
      clearTimeout(timeout);
      channel.port1.close();
      if (controller !== workers.controller || !data) return;
      pending = data !== release;
      defer();
    };
    controller.postMessage("release", [channel.port2]);
  }
  async function check() {
    if (!registration || checking || document.hidden || !navigator.onLine)
      return;
    checking = true;
    try {
      await registration.update();
      inspect();
    } catch {
      /* Retry after connectivity returns. */
    } finally {
      checking = false;
    }
  }
  workers.addEventListener("controllerchange", inspect);
  workers
    .register("/sw.js", { updateViaCache: "none" })
    .then((reg) => {
      registration = reg;
      inspect();
      setInterval(check, 60000);
    })
    .catch((err) => console.warn("Offline updates unavailable", err));
  window.addEventListener("online", check);
  window.addEventListener("focus", check);
  window.addEventListener("pageshow", check);
  document.addEventListener("visibilitychange", () => {
    if (!document.hidden) {
      inspect();
      check();
    }
  });
  for (const type of ["pointerdown", "keydown", "input", "wheel"])
    document.addEventListener(type, defer, { passive: true });
  for (const type of ["playing", "pause", "ended"])
    audio.addEventListener(type, defer);
})();
