"use strict";
// OBS browser source. Receives the layout and live events over SSE, so a save
// in the editor shows up immediately; falls back to polling if SSE is blocked.
(function () {
  const key = location.pathname.split("/").pop();
  const stage = document.getElementById("stage");
  const notice = document.getElementById("notice");
  let scene = { modules: [] };
  let previous = "";
  const recentChat = [];
  const toastQueue = [];
  let toastBusy = false;

  function show(message) {
    notice.textContent = message;
    notice.hidden = !message;
  }
  function apply(next) {
    try {
      SceneSchema.validate(next);
    } catch (e) {
      return console.warn("レイアウトが不正です", e);
    }
    const value = JSON.stringify(next);
    if (value === previous) return;
    scene = next;
    previous = value;
    SceneRenderer.render(stage, scene);
    for (const evt of recentChat) SceneRenderer.pushChat(stage, scene, evt);
  }
  function nextToast() {
    const evt = toastQueue.shift();
    if (!evt) return (toastBusy = false);
    toastBusy = true;
    SceneRenderer.showToast(stage, scene, evt);
    setTimeout(nextToast, (evt.ms || 8000) + 400);
  }
  function onYoutube(evt) {
    if (evt.kind === "chat") {
      recentChat.push(evt);
      if (recentChat.length > 30) recentChat.shift();
      SceneRenderer.pushChat(stage, scene, evt);
    } else if (evt.kind === "toast") {
      toastQueue.push(evt);
      if (!toastBusy) nextToast();
    }
  }

  let source;
  let failures = 0;
  let pollTimer;
  async function poll() {
    try {
      const r = await fetch(`/api/overlay/${key}/scene`, { cache: "no-store" });
      if (r.status === 404) return show("このOBS用URLは無効です。エディターで新しいURLをコピーしてください");
      if (r.ok) apply(await r.json());
    } catch {}
    pollTimer = setTimeout(poll, 5000);
  }
  function connect() {
    source = new EventSource(`/api/overlay/${key}/events`);
    source.addEventListener("open", () => {
      failures = 0;
      clearTimeout(pollTimer);
      show("");
    });
    source.addEventListener("scene", (e) => apply(JSON.parse(e.data)));
    source.addEventListener("yt", (e) => onYoutube(JSON.parse(e.data)));
    source.addEventListener("revoked", () => {
      source.close();
      stage.replaceChildren();
      show("このOBS用URLは無効になりました。エディターで新しいURLをコピーしてください");
    });
    source.addEventListener("error", () => {
      failures += 1;
      // Browser keeps retrying; after a few failures also poll so the layout still updates.
      if (failures === 3) poll();
      if (source.readyState === EventSource.CLOSED) setTimeout(connect, 5000);
    });
  }
  connect();
  setInterval(() => SceneRenderer.tick(stage, scene), 1000);
})();
