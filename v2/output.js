"use strict";
// OBS browser source for a whole show: follows the live desk (scene switch,
// next song, notice band) over SSE and redraws with the scene's transition.
(function () {
  const key = location.pathname.split("/").pop();
  const wrap = document.getElementById("wrap");
  const notice = document.getElementById("notice");
  document.getElementById("v2css").textContent = V2Render.css;
  let state = null;
  let shownScene = "";
  let lastHtml = "";
  const comments = [];

  function fit() {
    // OBS sizes the source to 1920x1080; scale if the browser source differs.
    const s = Math.min(innerWidth / 1920, innerHeight / 1080) || 1;
    wrap.style.transform = s === 1 ? "" : `scale(${s})`;
  }
  addEventListener("resize", fit);
  fit();

  function draw() {
    if (!state) return;
    const href = V2Render.fontsHref(state.brand);
    const link = document.getElementById("fonts");
    if (link.getAttribute("href") !== href) link.setAttribute("href", href);
    const html = V2Render.html(state.show, state.brand, state.live, state.live.scene, { comments });
    if (html === lastHtml) return;
    lastHtml = html;
    const sceneChanged = shownScene && shownScene !== state.live.scene;
    const scene = state.show.scenes.find((s) => s.key === state.live.scene);
    const layer = document.createElement("div");
    layer.className = "layer";
    layer.innerHTML = html;
    if (sceneChanged && scene && scene.transition !== "cut") {
      layer.classList.add(`in-${scene.transition}`);
      wrap.append(layer);
      setTimeout(() => {
        while (wrap.firstChild && wrap.firstChild !== layer) wrap.firstChild.remove();
      }, 700);
    } else {
      // Same scene: keep running widgets/videos instead of reloading them.
      for (const el of layer.querySelectorAll("iframe,video")) {
        const slot = el.closest("[data-slot]")?.dataset.slot;
        const old = [...wrap.querySelectorAll(`[data-slot="${slot}"] ${el.tagName}`)].find((o) => o.getAttribute("src") === el.getAttribute("src"));
        if (old) el.replaceWith(old);
      }
      wrap.replaceChildren(layer);
    }
    shownScene = state.live.scene;
  }
  function tick() {
    for (const el of wrap.querySelectorAll("[data-countdown]")) el.textContent = V2Render.countdown(el.dataset.countdown);
  }
  setInterval(tick, 1000);

  let source;
  function connect() {
    source = new EventSource(`/api/v2/output/${key}/events`);
    source.addEventListener("open", () => (notice.hidden = true));
    source.addEventListener("v2all", (e) => ((state = JSON.parse(e.data)), draw()));
    source.addEventListener("v2show", (e) => {
      const d = JSON.parse(e.data);
      if (state) (state.show = d.show), (state.live = d.live), draw();
    });
    source.addEventListener("v2live", (e) => state && ((state.live = JSON.parse(e.data)), draw()));
    source.addEventListener("v2brand", (e) => state && ((state.brand = JSON.parse(e.data)), draw()));
    source.addEventListener("yt", (e) => {
      const evt = JSON.parse(e.data);
      if (evt.kind !== "chat") return;
      comments.push({ name: evt.name, text: evt.text });
      if (comments.length > 20) comments.shift();
      draw();
    });
    source.addEventListener("revoked", () => {
      source.close();
      wrap.replaceChildren();
      notice.textContent = "このOBS用URLは無効になりました。スタジオで新しいURLをコピーしてください";
      notice.hidden = false;
    });
    source.addEventListener("error", () => {
      if (source.readyState === EventSource.CLOSED) setTimeout(connect, 5000);
    });
  }
  fetch(`/api/v2/output/${key}`, { cache: "no-store" }).then((r) => {
    if (r.status === 404) {
      notice.textContent = "このOBS用URLは無効です";
      notice.hidden = false;
      return;
    }
    connect();
  });
})();
