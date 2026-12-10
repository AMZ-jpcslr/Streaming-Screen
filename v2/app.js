"use strict";
// v2 studio: home → new show → studio (かんたん／こだわり) → live desk, plus
// the brand kit. Plain JS, hash routing, re-render on every change.
(function () {
  const M = V2Model, R = V2Render, esc = R.esc;
  const root = document.getElementById("root");
  document.getElementById("v2css").textContent = R.css;
  const I = (n, st = "") => `<svg class="i" ${st}><use href="#i-${n}"/></svg>`;
  const S = { user: null, brand: null, shows: [], ui: { scene: "main", mode: "easy", sel: [], lock: false, preview: null } };

  // ---------- data ----------
  async function api(url, method = "GET", body) {
    const opts = { method, headers: {} };
    if (body !== undefined) (opts.headers["Content-Type"] = "application/json"), (opts.body = JSON.stringify(body));
    const r = await fetch(url, opts);
    if (r.status === 401) return (location.href = "/?login=required"), Promise.reject(new Error("login"));
    const data = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(data.error || "保存できませんでした");
    return data;
  }
  function toast(msg) {
    const t = document.getElementById("toast");
    t.textContent = msg;
    t.hidden = false;
    clearTimeout(toast.t);
    toast.t = setTimeout(() => (t.hidden = true), 2600);
  }
  const timers = {};
  function later(key, fn, ms = 500) {
    clearTimeout(timers[key]);
    timers[key] = setTimeout(fn, ms);
  }
  const showById = (id) => S.shows.find((s) => s.id === Number(id));
  const showData = (s) => ({ kind: s.kind, title: s.title, startAt: s.startAt, setlist: s.setlist, gameTitle: s.gameTitle, next: s.next, notices: s.notices, scenes: s.scenes });
  function saveShow(s, now = false) {
    const run = async () => {
      try {
        const saved = await api(`/api/v2/shows/${s.id}`, "PUT", showData(s));
        s.updatedAt = saved.updatedAt;
        setSaved("保存しました");
      } catch (e) {
        toast(e.message);
      }
    };
    setSaved("保存中…");
    now ? run() : later("show" + s.id, run);
  }
  function setSaved(t) {
    const el = document.getElementById("saved");
    if (el) el.textContent = t;
  }
  function saveBrand() {
    later("brand", async () => {
      try {
        await api("/api/v2/brand", "PUT", S.brand);
        setSaved("保存しました");
      } catch (e) {
        toast(e.message);
      }
    });
    loadBrandFonts();
  }
  function loadBrandFonts() {
    const href = R.fontsHref(S.brand);
    const link = document.getElementById("brandFonts");
    if (link.getAttribute("href") !== href) link.setAttribute("href", href);
  }
  const outputUrl = (s) => location.origin + s.outputPath;
  async function copy(text, msg = "コピーしました") {
    try {
      await navigator.clipboard.writeText(text);
      toast(msg);
    } catch {
      prompt("コピーしてください", text);
    }
  }

  // ---------- small pieces ----------
  // w = fixed width in px; leave it out for a stage that fills its container
  // (scaled after render by fitStages), which keeps every screen fluid.
  const stage = (show, sceneKey, w, opts = {}) => {
    const live = opts.live || { ...M.defaultLive(), scene: sceneKey };
    const inner = R.html(show, S.brand, live, sceneKey, { preview: true, ...opts });
    if (!w) return `<div class="stagebox fluid"><div class="sc" style="transform:scale(0.1)">${inner}</div></div>`;
    return `<div class="stagebox" style="width:${w}px;height:${Math.round((w * 9) / 16)}px"><div class="sc" style="transform:scale(${w / 1920})">${inner}</div></div>`;
  };
  function fitStages() {
    for (const b of root.querySelectorAll(".stagebox.fluid")) b.firstElementChild.style.transform = `scale(${b.clientWidth / 1920})`;
  }
  const kindTag = (k) => `<span class="tag t-${k}">${esc(M.KINDS[k].label)}</span>`;
  const nav = (on) => {
    const s = nextShow();
    const items = [
      ["home", "ホーム", "#/"],
      ["show", "番組", "#/shows"],
      ["studio", "スタジオ", s ? `#/studio/${s.id}` : "#/new"],
      ["brand", "ブランド", "#/brand"],
      ["live", "本番卓", s ? `#/live/${s.id}` : "#/new"],
    ];
    return `<nav class="nav"><a href="#/" class="logo" style="padding:0;width:42px">${I("logo")}</a>${items.map(([k, l, h]) => `<a href="${h}" class="${k === on ? "on" : ""}">${I(k)}<span>${l}</span></a>`).join("")}<div class="sp"></div><a href="/studio/legacy" title="以前のエディター（YouTube連携もここ）">${I("gear")}<span style="font-size:10px">旧版</span></a><div class="me" style="background-image:${S.brand.character ? `url('${esc(S.brand.character)}')` : "none"}"></div></nav>`;
  };
  function nextShow() {
    const now = Date.now();
    const future = S.shows.filter((s) => Date.parse(s.startAt) > now - 6 * 3600e3).sort((a, b) => Date.parse(a.startAt) - Date.parse(b.startAt));
    return future[0] || S.shows[0] || null;
  }
  const onScenes = (s) => s.scenes.filter((x) => x.on);
  const sceneOf = (s, key) => s.scenes.find((x) => x.key === key);
  function fmtDate(iso) {
    const d = new Date(iso);
    return `${d.getMonth() + 1}/${d.getDate()}（${"日月火水木金土"[d.getDay()]}）${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
  }
  function until(iso) {
    const m = Math.round((Date.parse(iso) - Date.now()) / 60000);
    if (m < 0) return m > -360 ? "配信中の時間です" : "終了";
    const h = Math.floor(m / 60);
    return h ? `あと ${h}時間${m % 60}分` : `あと ${m}分`;
  }
  const toLocalInput = (iso) => {
    const d = new Date(iso);
    const p = (n) => String(n).padStart(2, "0");
    return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`;
  };

  // ---------- screens ----------
  const SCREENS = {};

  SCREENS.home = () => {
    const s = nextShow();
    const h = new Date().getHours();
    const hello = h < 5 ? "こんばんは" : h < 11 ? "おはようございます" : h < 18 ? "こんにちは" : "こんばんは";
    const others = S.shows.filter((x) => x !== s);
    return (
      nav("home") +
      `<main class="main pad">
  <div class="row"><div><div class="eyebrow">${new Date().getMonth() + 1}月${new Date().getDate()}日</div><h1 class="h1">${hello}、${esc(S.brand.name)}さん。</h1></div><span class="spacer"></span>
   ${S.user.guest ? `<span class="pill"><span class="d off"></span>おためし用のゲストです（データは仮です）</span>` : ""}</div>
  <div class="home">
   <div class="col" style="gap:22px;min-width:0">
    ${
      s
        ? `<section class="card hero">
     <div class="row"><b style="color:var(--shu);font-size:12px">次の配信</b>${kindTag(s.kind)}</div>
     <h2 class="min" style="font-size:30px;margin:8px 0 6px">${esc(s.title)}</h2>
     <div class="row muted" style="font-weight:700;gap:16px">${I("clock")}<span>${fmtDate(s.startAt)} 開始</span><b style="color:var(--shu)">${until(s.startAt)}</b><span>予定 約${onScenes(s).reduce((a, x) => a + x.minutes, 0)}分</span></div>
     <div class="lbl" style="margin-top:18px">番組の段取り</div>
     <div class="strip" style="grid-template-columns:repeat(${onScenes(s).length},minmax(0,1fr))">${onScenes(s)
       .map((x, i) => `<a class="it" href="#/studio/${s.id}" onclick="V2.pick('${x.key}')" style="text-decoration:none"><span class="row" style="gap:4px"><span class="num muted" style="font-weight:700">${i + 1}</span></span>${stage(s, x.key)}<span style="font-weight:700">${esc(x.label)} <span class="muted">${x.minutes ? x.minutes + "分" : "必要なとき"}</span></span></a>`)
       .join("")}</div>
     <div class="row wrap" style="margin-top:18px">
      <a class="btn shu" href="#/live/${s.id}">${I("live")}本番卓をひらく</a>
      <a class="btn" href="#/studio/${s.id}">${I("studio")}スタジオで仕上げる</a>
      <button class="btn" onclick="V2.copyUrl(${s.id})">${I("copy")}OBS用URLをコピー</button>
      <span class="muted" style="font-weight:700;color:var(--take)">${I("check")} OBSには1本のURLで全シーンが切り替わります</span>
     </div></section>`
        : `<section class="card hero empty">まだ番組がありません。右の「新しい番組をつくる」から始めましょう。</section>`
    }
    <section><div class="row"><h2 class="h2">これまでの番組</h2><span class="muted">複製すると段取りと見た目をそのまま使えます</span></div>
     ${others.length ? `<div class="past">${others.map((x) => `<div class="card"><a href="#/studio/${x.id}">${stage(x, "main")}</a><div class="row">${kindTag(x.kind)}<b style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${esc(x.title)}</b></div><div class="row"><span class="muted">${fmtDate(x.startAt)}</span><span class="spacer"></span><button class="btn sm" onclick="V2.dup(${x.id})">${I("dup")}もう一度使う</button></div></div>`).join("")}</div>` : `<div class="empty" style="margin-top:12px">番組をつくると、ここに並びます</div>`}
    </section>
   </div>
   <div class="col" style="gap:22px">
    <section class="card" style="padding:20px"><h2 class="h2">新しい番組をつくる</h2><p class="muted" style="margin:6px 0 8px">配信の種類を選ぶと、待機からエンディングまで一式そろいます</p>
     <div class="types">${Object.entries(M.KINDS).map(([k, v]) => `<a href="#/new?kind=${k}"><span class="ic">${I(v.icon)}</span><span style="flex:1"><b>${esc(v.label)}</b><br><span class="muted">${esc(v.desc)}</span></span>${I("arrow")}</a>`).join("")}</div></section>
    <a class="card row" href="#/brand" style="padding:16px;text-decoration:none;gap:14px"><div style="width:76px;height:96px;border-radius:12px;background:var(--mat) no-repeat center/contain;background-image:${S.brand.character ? `url('${esc(S.brand.character)}')` : "none"}"></div><div><div class="eyebrow">ブランドキット</div><b style="font-size:17px">${esc(S.brand.name)}</b><div class="row" style="gap:5px;margin-top:8px">${Object.values(S.brand.colors).map((c) => `<span style="width:20px;height:20px;border-radius:6px;background:${c}"></span>`).join("")}</div><div class="muted" style="margin-top:6px">すべての番組に反映・編集する</div></div></a>
   </div>
  </div></main>`
    );
  };

  SCREENS.shows = () =>
    nav("show") +
    `<main class="main pad"><div class="row"><h1 class="h1">番組</h1><span class="spacer"></span><a class="btn shu" href="#/new">${I("plus")}新しい番組</a></div>
  <div class="past" style="margin-top:20px">${S.shows
    .map(
      (x) => `<div class="card"><a href="#/studio/${x.id}">${stage(x, "main")}</a><div class="row">${kindTag(x.kind)}<b>${esc(x.title)}</b></div><div class="muted">${fmtDate(x.startAt)}</div>
   <div class="row wrap"><a class="btn sm" href="#/studio/${x.id}">${I("studio")}スタジオ</a><a class="btn sm" href="#/live/${x.id}">${I("live")}本番卓</a><button class="btn sm" onclick="V2.dup(${x.id})">${I("dup")}</button><button class="btn sm" onclick="V2.del(${x.id})" title="削除">${I("trash")}</button></div></div>`,
    )
    .join("") || `<div class="empty">まだ番組がありません</div>`}</div></main>`;

  // wizard keeps its form in S.ui.wiz
  SCREENS.new = (params) => {
    const w = (S.ui.wiz ||= {
      kind: params.get("kind") || "song",
      title: "",
      startAt: (() => {
        const d = new Date();
        d.setDate(d.getDate() + 1);
        d.setHours(21, 0, 0, 0);
        return toLocalInput(d.toISOString());
      })(),
      setlist: "",
      gameTitle: "",
      nextWhen: "",
      nextTitle: "",
      scenes: [...M.SCENE_ORDER],
    });
    if (params.get("kind") && params.get("kind") !== w.kind && !w.touched) w.kind = params.get("kind");
    const draft = M.newShow(wizInput(w));
    return (
      nav("show") +
      `<main class="main"><div class="wiz"><div class="form">
   <div class="row"><a class="btn sm ghost" href="#/">${I("back")}もどる</a><span class="spacer"></span><span class="muted" style="font-weight:700">入力するだけで全シーンができます</span></div>
   <div class="steps"><span class="on"></span><span class="on"></span><span class="${w.title ? "on" : ""}"></span></div>
   <div><span class="lbl">配信の種類</span><div class="kinds">${Object.entries(M.KINDS).map(([k, v]) => `<button class="${k === w.kind ? "on" : ""}" onclick="V2.wiz('kind','${k}')"><b>${esc(v.label)}</b><small>${esc(v.desc)}</small></button>`).join("")}</div></div>
   <label><span class="lbl">番組タイトル</span><input class="field" value="${esc(w.title)}" placeholder="${esc(M.KINDS[w.kind].label)}配信" oninput="V2.wiz('title',this.value)" maxlength="60"></label>
   <label><span class="lbl">開始日時（待機画面のカウントダウンに使います）</span><input class="field" type="datetime-local" value="${esc(w.startAt)}" oninput="V2.wiz('startAt',this.value)"></label>
   ${w.kind === "song" ? `<label><span class="lbl">セトリ（1行に1曲）</span><textarea class="field" rows="5" placeholder="星降る夜に&#10;粉雪のメロディ" oninput="V2.wiz('setlist',this.value)">${esc(w.setlist)}</textarea></label>` : ""}
   ${w.kind === "game" ? `<label><span class="lbl">ゲームの名前</span><input class="field" value="${esc(w.gameTitle)}" oninput="V2.wiz('gameTitle',this.value)" maxlength="60"></label>` : ""}
   <div class="grid2"><label><span class="lbl">次回の配信（日時）</span><input class="field" value="${esc(w.nextWhen)}" placeholder="12/14 21:00" oninput="V2.wiz('nextWhen',this.value)" maxlength="40"></label><label><span class="lbl">次回の内容</span><input class="field" value="${esc(w.nextTitle)}" placeholder="雑談＆歌" oninput="V2.wiz('nextTitle',this.value)" maxlength="60"></label></div>
   <div><span class="lbl">使うシーン</span><div class="row wrap">${M.SCENE_ORDER.map((k) => `<button class="chip ${w.scenes.includes(k) ? "on" : ""}" onclick="V2.wizScene('${k}')">${w.scenes.includes(k) ? I("check") : ""}${esc(k === "main" ? M.KINDS[w.kind].main : M.SCENES[k].label)}</button>`).join("")}</div></div>
   <button class="btn shu" style="height:50px;font-size:16px;margin-top:6px" onclick="V2.createShow()">${I("sparkle")}この内容で番組をつくる</button>
  </div>
  <div class="pv"><div class="eyebrow">できあがるシーン（プレビュー）</div><h2 class="min" style="font-size:24px;margin:0">${esc(draft.title)}</h2>
   <div class="grid2">${onScenes(draft).map((x) => `<div class="col" style="gap:6px">${stage(draft, x.key)}<b>${esc(x.label)}</b></div>`).join("")}</div></div>
  </div></main>`
    );
  };
  function wizInput(w) {
    return {
      kind: w.kind,
      title: w.title,
      startAt: w.startAt ? new Date(w.startAt).toISOString() : undefined,
      setlist: w.setlist.split("\n").map((x) => x.trim()).filter(Boolean),
      gameTitle: w.gameTitle,
      next: { when: w.nextWhen, title: w.nextTitle },
      scenes: w.scenes,
    };
  }

  // ---------- studio ----------
  SCREENS.studio = (params, id) => {
    const s = showById(id);
    if (!s) return notFound();
    if (!sceneOf(s, S.ui.scene)) S.ui.scene = "main";
    const sc = sceneOf(s, S.ui.scene);
    const pro = S.ui.mode === "pro";
    return (
      nav("studio") +
      `<main class="main studio">
  <div class="stop"><a class="btn sm ghost" href="#/">${I("back")}</a><input class="title" value="${esc(s.title)}" maxlength="60" oninput="V2.set('title',this.value)">${kindTag(s.kind)}
   <div class="seg" style="margin-left:10px"><button class="${pro ? "" : "on"}" onclick="V2.mode('easy')">かんたん</button><button class="${pro ? "on" : ""}" onclick="V2.mode('pro')">こだわり</button></div>
   <span class="spacer"></span><span id="saved" class="muted" style="font-weight:700;white-space:nowrap">保存済み</span>
   <button class="btn sm" onclick="V2.copyUrl(${s.id})">${I("copy")}OBS用URL</button><a class="btn sm shu" href="#/live/${s.id}">${I("live")}本番卓へ</a></div>
  <div class="sbody">
   <aside class="ros"><div class="lbl">番組の進行</div>
    ${s.scenes.map((x, i) => `<div class="sc ${x.key === sc.key ? "on" : ""} ${x.on ? "" : "off"}" onclick="V2.pick('${x.key}')"><span class="dot">${i + 1}</span><div style="flex:1;min-width:0"><b>${esc(x.label)}</b><div class="muted">${x.minutes ? x.minutes + "分" : "必要なとき"}</div></div><input type="checkbox" title="この番組で使う" ${x.on ? "checked" : ""} onclick="event.stopPropagation();V2.sceneOn('${x.key}',this.checked)"></div>`).join("")}
    <div class="muted" style="margin-top:12px;line-height:1.6">チェックを外したシーンは本番卓に出ません。</div>
   </aside>
   <section class="center" id="center">${pro ? proCenter(s, sc) : easyCenter(s, sc)}</section>
   <aside class="panel">${pro ? proPanel(s, sc) : easyPanel(s, sc)}</aside>
  </div></main>`
    );
  };
  // Two stages side by side in a column of the given width.
  const half = (total) => (innerWidth <= 760 ? innerWidth - 40 : Math.max(220, Math.min(520, Math.floor((total - 16) / 2))));
  const stageW = () => {
    const side = innerWidth < 1200 ? 200 + 280 : 230 + 320;
    return Math.round(Math.max(420, Math.min(1100, innerWidth - 76 - side - 48, ((innerHeight - 62 - 150) * 16) / 9)));
  };

  function easyCenter(s, sc) {
    const w = stageW();
    return `<div class="mainstage">${stage(s, sc.key)}</div>
   <div><div class="lbl">配置のパターン</div><div class="layouts">${Object.entries(M.LAYOUTS)
     .map(([k, l]) => {
       const tmp = { ...s, scenes: s.scenes.map((x) => (x.key === sc.key ? { ...x, layout: k, custom: {} } : x)) };
       return `<button class="${sc.layout === k ? "on" : ""}" onclick="V2.layout('${k}')">${stage(tmp, sc.key)}${esc(l)}</button>`;
     })
     .join("")}</div></div>
   <div class="settings">
    <div class="card"><span class="lbl">長さ</span><div class="row"><input class="field num" type="number" min="0" max="600" value="${sc.minutes}" style="width:90px" oninput="V2.sc('minutes',Math.max(0,Number(this.value)||0))"><span class="muted">分（0 = 必要なときだけ）</span></div></div>
    <div class="card"><span class="lbl">切り替えの演出</span><div class="seg">${Object.entries(M.TRANSITIONS).map(([k, l]) => `<button class="${sc.transition === k ? "on" : ""}" onclick="V2.sc('transition','${k}')">${l}</button>`).join("")}</div></div>
    ${vtsSceneCard(sc)}
   </div>`;
  }
  // VTube Studio settings of one scene: where the model stands, its size and a
  // hotkey (background, item scene...) to press when the scene goes on air.
  function vtsSceneCard(sc) {
    const pos = Object.entries(M.VTS_POS).filter(([k]) => k !== "custom" || sc.vtsPos);
    return `<div class="card vtscard"><span class="lbl">VTube Studio（このシーンに切り替えたとき）</span>
     <div class="seg">${pos.map(([k, l]) => `<button class="${sc.vts === k ? "on" : ""}" onclick="V2.sc('vts','${k}')">${l}</button>`).join("")}</div>
     ${["left", "center", "right"].includes(sc.vts) ? `<label class="row" style="gap:10px"><span class="muted" style="white-space:nowrap">大きさ</span><input type="range" min="-100" max="100" value="${sc.vtsSize}" style="flex:1" oninput="this.nextElementSibling.textContent=this.value" onchange="V2.sc('vtsSize',Number(this.value))"><span class="num muted" style="width:34px;text-align:right">${sc.vtsSize}</span></label>` : ""}
     ${sc.vts === "custom" && sc.vtsPos ? `<span class="muted">本番卓で記録した位置（横 ${sc.vtsPos.x} / 縦 ${sc.vtsPos.y} / 大きさ ${sc.vtsPos.size}）</span>` : `<span class="muted">本番卓の「この位置をシーンに記録」で、自分で動かした位置も使えます</span>`}
     <label class="row" style="gap:10px"><span class="muted" style="white-space:nowrap">同時に押すホットキー</span><input class="field" style="flex:1" maxlength="64" value="${esc(sc.vtsHotkey)}" placeholder="例：背景_夜（VTube Studio のホットキー名）" onchange="V2.sc('vtsHotkey',this.value.trim())"></label>
    </div>`;
  }
  function easyPanel(s, sc) {
    const slots = M.defaultSlots(sc.key, sc.layout, s.kind);
    return `<div><h3>このシーンのパーツ</h3><p class="muted" style="margin:4px 0 10px">枠に入れる中身は番組の内容から自動で入ります</p>
    <div class="col" style="gap:8px">${Object.keys(slots).map((k) => `<label class="part"><input type="checkbox" ${sc.parts[k] === false ? "" : "checked"} onchange="V2.part('${k}',this.checked)"><b style="flex:1">${M.SLOTS[k]}</b></label>`).join("")}</div></div>
   ${["wait", "brb", "end"].includes(sc.key) ? `<label><span class="lbl">大きな文字</span><textarea class="field" rows="2" maxlength="80" oninput="V2.sc('text',this.value)">${esc(sc.text)}</textarea></label>` : ""}
   <div class="col"><h3>番組の中身</h3>
    <label><span class="lbl">開始日時</span><input class="field" type="datetime-local" value="${toLocalInput(s.startAt)}" onchange="V2.set('startAt',new Date(this.value).toISOString())"></label>
    ${s.kind === "song" || s.setlist.length ? `<label><span class="lbl">セトリ（1行に1曲）</span><textarea class="field" rows="6" oninput="V2.set('setlist',this.value.split('\\n').map(x=>x.trim()).filter(Boolean))">${esc(s.setlist.join("\n"))}</textarea></label>` : ""}
    ${s.kind === "game" ? `<label><span class="lbl">ゲームの名前</span><input class="field" value="${esc(s.gameTitle)}" oninput="V2.set('gameTitle',this.value)"></label>` : ""}
    <label><span class="lbl">次回の配信（日時）</span><input class="field" value="${esc(s.next.when)}" oninput="V2.setNext('when',this.value)" placeholder="12/14 21:00"></label>
    <label><span class="lbl">次回の内容</span><input class="field" value="${esc(s.next.title)}" oninput="V2.setNext('title',this.value)"></label>
    <label><span class="lbl">お知らせの定型文（本番卓で1タップ）</span><textarea class="field" rows="3" oninput="V2.set('notices',this.value.split('\\n').map(x=>x.trim()).filter(Boolean))">${esc(s.notices.join("\n"))}</textarea></label>
   </div>
   <a href="#/brand" class="muted" style="font-weight:700">色・文字・立ち絵はブランドキットで変えられます →</a>`;
  }

  // こだわり: drag on the stage, multi-select, align, aspect lock, vertical text.
  function proCenter(s, sc) {
    const w = stageW();
    const k = w / 1920;
    const slots = M.slotsFor(s, sc);
    const sel = S.ui.sel.filter((x) => slots[x]);
    const others = s.scenes.filter((x) => x.key !== sc.key);
    return `<div class="row"><div class="floatbar">
     ${[["al", "left", "左にそろえる"], ["ac", "hcenter", "左右中央にそろえる"], ["at", "top", "上にそろえる"]].map(([ic, a, t]) => `<button title="${t}" onclick="V2.align('${a}')" ${sel.length ? "" : "disabled"}>${I(ic)}</button>`).join("")}
     <button title="下にそろえる" onclick="V2.align('bottom')" ${sel.length ? "" : "disabled"}>${I("at", 'style="transform:scaleY(-1)"')}</button>
     <button title="右にそろえる" onclick="V2.align('right')" ${sel.length ? "" : "disabled"}>${I("al", 'style="transform:scaleX(-1)"')}</button><i></i>
     <button title="横に均等に並べる" onclick="V2.distribute('x')" ${sel.length > 2 ? "" : "disabled"}>${I("dh")}</button>
     <button title="縦に均等に並べる" onclick="V2.distribute('y')" ${sel.length > 2 ? "" : "disabled"}>${I("dv")}</button><i></i>
     <button title="元に戻す（Ctrl+Z）" onclick="V2.undo()" ${undoStack.length ? "" : "disabled"}>${I("undo")}</button>
    </div><span class="muted" style="font-weight:700">クリックで選択・Shift+クリックで複数選択・ドラッグで移動・矢印キーで1px（Shiftで10px）</span></div>
   <div class="canvaswrap" id="canvas" style="width:${w}px;height:${Math.round((w * 9) / 16)}px">${stage(s, sc.key, w, { selected: [] })}
    ${Object.entries(slots).map(([n, b]) => `<div class="hit ${sel.includes(n) ? "sel" : ""}" data-slot="${n}" style="left:${b.x * k}px;top:${b.y * k}px;width:${b.w * k}px;height:${b.h * k}px"><span class="nm">${M.SLOTS[n]}</span><span class="rs" data-rs="${n}"></span></div>`).join("")}
   </div>
   <div class="card" style="padding:14px 16px"><div class="row wrap"><b>この配置をほかのシーンにも使う</b><span class="muted">同じパーツがあるシーンに、位置と大きさをコピーします</span></div>
    <div class="row wrap" style="margin-top:10px">${others.map((x) => `<label class="chip"><input type="checkbox" class="cp" value="${x.key}" ${x.on ? "checked" : ""}>${esc(x.label)}</label>`).join("")}<span class="spacer"></span><button class="btn sm ai" onclick="V2.copyLayout()">${I("copy")}コピーする</button></div></div>`;
  }
  function proPanel(s, sc) {
    const slots = M.slotsFor(s, sc);
    const sel = S.ui.sel.filter((x) => slots[x]);
    const one = sel.length === 1 ? slots[sel[0]] : null;
    return `<div><h3>レイヤー</h3><div class="col layers" style="gap:6px;margin-top:8px">${Object.keys(slots)
      .reverse()
      .map((n) => `<div class="part ${sel.includes(n) ? "sel" : ""}" onclick="V2.select('${n}',event.shiftKey)"><b style="flex:1">${M.SLOTS[n]}</b>${sc.custom[n] ? `<span class="tag">調整済み</span>` : ""}</div>`)
      .join("")}</div></div>
   ${
     one
       ? `<div><h3>位置と大きさ</h3><div class="xywh" style="margin-top:8px">${["x", "y", "w", "h"].map((a) => `<label><b>${a.toUpperCase()}</b><input type="number" value="${one[a]}" onchange="V2.box('${a}',Number(this.value))"></label>`).join("")}</div>
     <label class="row" style="margin-top:10px;font-weight:700"><input type="checkbox" ${S.ui.lock ? "checked" : ""} onchange="V2.lock(this.checked)">${I("chain")}縦横比を固定する</label></div>
     ${M.TEXT_SLOTS.includes(sel[0]) ? `<div><h3>文字の向き</h3><div class="seg" style="margin-top:8px"><button class="${one.vertical ? "" : "on"}" onclick="V2.vertical(false)">横書き</button><button class="${one.vertical ? "on" : ""}" onclick="V2.vertical(true)">${I("vtext")}縦書き</button></div></div>` : ""}`
       : sel.length > 1
         ? `<div class="muted" style="font-weight:700">${sel.length}個を選択中。上のバーでそろえる・均等に並べることができます。</div>`
         : `<div class="muted" style="font-weight:700">ステージかレイヤーからパーツを選んでください。</div>`
   }
   ${sel.length ? `<button class="btn sm" onclick="V2.resetSel()">${I("undo")}選んだパーツを元の位置に戻す</button>` : ""}
   <button class="btn sm ghost" onclick="V2.resetAll()">このシーンの調整をすべて元に戻す</button>`;
  }

  // ---------- brand ----------
  SCREENS.brand = () => {
    const b = S.brand;
    const s = nextShow() || M.newShow({ kind: "song", title: "見本の番組", setlist: ["1曲目", "2曲目", "3曲目"] });
    return (
      nav("brand") +
      `<main class="main pad"><div class="row"><div><div class="eyebrow">すべての番組の「見た目の元」</div><h1 class="h1">ブランドキット</h1></div><span class="spacer"></span><span id="saved" class="muted" style="font-weight:700">変更はすぐ反映されます</span></div>
  <div class="brand"><div class="col" style="gap:18px">
   <section class="card col"><h3 class="h2" style="font-size:18px">キャラクター</h3>
    <label><span class="lbl">チャンネル名</span><input class="field" value="${esc(b.name)}" maxlength="40" oninput="V2.brand('name',this.value)"></label>
    <div class="charaPrev" style="background-image:${b.character ? `url('${esc(b.character)}')` : "none"}"></div>
    <div class="row wrap"><label class="btn sm">${I("up")}立ち絵をアップロード<input type="file" accept="image/png,image/jpeg,image/webp,image/gif" hidden onchange="V2.upload(this.files[0])"></label>
     <button class="btn sm" onclick="V2.brand('character','${M.SAMPLE_CHARA}')">見本に戻す</button><button class="btn sm ghost" onclick="V2.brand('character','')">立ち絵なし</button></div>
    <p class="muted" style="margin:0">背景を透過したPNGがおすすめです（10MBまで）。</p>
    <label><span class="lbl">VTube Studio のモデル名（メモ）</span><input class="field" value="${esc(b.vtsModel)}" maxlength="60" oninput="V2.brand('vtsModel',this.value)" placeholder="例：ゆきの_v2"></label>
   </section>
   <section class="card col"><div class="row"><h3 class="h2" style="font-size:18px">色</h3><span class="spacer"></span><button class="btn sm" onclick="V2.extract()" ${b.character ? "" : "disabled"}>${I("sparkle")}立ち絵から色を拾う</button></div>
    <div class="sw">${[["main", "メイン"], ["accent", "アクセント"], ["sub", "サブ"], ["night", "背景"]].map(([k, l]) => `<label>${l}<input type="color" value="${b.colors[k]}" oninput="V2.color('${k}',this.value)"></label>`).join("")}</div>
    <div id="sugg" class="sugg"></div>
   </section>
   <section class="card col"><h3 class="h2" style="font-size:18px">文字</h3>
    ${[["head", "見出し"], ["body", "本文"], ["num", "数字"]].map(([k, l]) => `<label><span class="lbl">${l}</span><select class="field" onchange="V2.font('${k}',this.value)">${Object.entries(M.FONTS).map(([f, v]) => `<option value="${f}" ${b.fonts[k] === f ? "selected" : ""}>${esc(v.label)}</option>`).join("")}</select></label>`).join("")}
    <span class="lbl">飾り</span><div class="row wrap">${Object.entries(M.MOTIFS).map(([k, l]) => `<button class="chip ${b.motif === k ? "on" : ""}" onclick="V2.brand('motif','${k}')">${l}</button>`).join("")}</div>
   </section></div>
   <section class="card"><div class="row"><h3 class="h2" style="font-size:18px">この見た目でできる画面</h3><span class="muted">「${esc(s.title)}」で表示中</span></div>
    <div class="grid2" style="margin-top:14px">${["wait", "main", "brb", "end"].map((k) => `<div class="col" style="gap:6px">${stage(s, k)}<b>${esc(sceneOf(s, k).label)}</b></div>`).join("")}</div></section>
  </div></main>`
    );
  };

  // ---------- live desk ----------
  let desk = null; // { id, source, timer }
  SCREENS.live = (params, id) => {
    const s = showById(id);
    if (!s) return notFound();
    const live = s.live;
    const list = onScenes(s);
    const pvw = S.ui.preview && sceneOf(s, S.ui.preview)?.on && S.ui.preview !== live.scene ? S.ui.preview : nextKey(s, live.scene);
    const cur = sceneOf(s, live.scene);
    const isSong = s.setlist.length > 0;
    return (
      `<style>body{background:#121A2E}.nav{background:#0B1120}</style>` +
      nav("live") +
      `<main class="main"><div class="live">
   <div class="bar"><button class="onair ${live.onAir ? "on" : ""}" onclick="V2.onAir(${!live.onAir})"><i></i>${live.onAir ? "ON AIR" : "配信前"}</button>
    <span class="num" id="elapsed" style="font:800 30px Outfit">${elapsed(live)}</span>
    <div style="min-width:0"><b style="font-size:16px">${esc(s.title)}</b><div class="lab hide-m">数字キー 1〜5 で切り替え、スペースで「次に出す画面」を映す</div></div><span class="spacer"></span>
    <span class="pill" id="outs"><span class="d off"></span>OBS 確認中</span>
    <button class="pill hide-m" onclick="V2.vtsConnect()" id="vtsPill"><span class="d ${vts.ok ? "" : "off"}"></span>VTS ${vts.ok ? "接続中" : "つなぐ"}</button>
    <button class="btn sm hide-m" onclick="V2.copyPhone(${s.id})">${I("phone")}スマホで開く</button>
    <a class="btn sm hide-m" href="#/studio/${s.id}">スタジオへ</a></div>
   <div class="col" style="gap:16px;min-width:0">
    <div class="pp"><div><div class="t"><span style="width:10px;height:10px;border-radius:50%;background:var(--shu)"></span>いま映っている画面</div><div class="pgm">${stage(s, live.scene, 0, { live })}</div></div>
     <div class="pvwbox"><div class="t">${I("eye")}次に出す画面（確認用）</div>${pvw ? stage(s, pvw, 0, { live: { ...live, scene: pvw } }) : ""}<div class="row" style="margin-top:10px"><button class="btn sm shu" onclick="V2.take()" ${pvw ? "" : "disabled"}>${I("play")}この画面を映す（スペース）</button></div></div></div>
    <div><div class="lab" style="margin-bottom:8px">シーンを切り替える <span style="font-weight:500">クリックですぐ切替・右クリックで「次に出す」に入れる</span></div>
     <div class="scenesw">${s.scenes
       .map((x) => {
         const st = x.key === live.scene ? "pgm" : x.key === pvw ? "pvw" : "";
         return `<button class="${st}" ${x.on ? "" : "disabled"} onclick="V2.cut('${x.key}')" oncontextmenu="event.preventDefault();V2.pvw('${x.key}')"><span class="hide-m thumb">${stage(s, x.key, 0, { live: { ...live, scene: x.key } })}</span><span class="row" style="gap:6px;width:100%"><b style="flex:1">${esc(x.label)}</b><span class="kb">${M.SCENES[x.key].key}</span></span><span class="lab" style="color:${st === "pgm" ? "#FF8A70" : ""}">${st === "pgm" ? "● 放送中" : st === "pvw" ? "次に出す" : "押すと切替"}</span></button>`;
       })
       .join("")}</div></div>
    <div class="box hide-m"><div class="row"><span class="lab">段取りの進み</span><span class="spacer"></span><b>${esc(cur.label)}</b></div>
     <div class="tl" style="margin-top:10px">${list.map((x) => {
       const i = list.indexOf(x), ci = list.indexOf(cur);
       return `<div class="${x === cur ? "now" : ""}"><b style="flex:1">${esc(x.label)}</b><span class="lab">${x.minutes ? x.minutes + "分" : "必要なとき"}</span><span style="font-weight:700;font-size:12px;color:${x === cur ? "#FF8A70" : i < ci ? "#6FBF8B" : "var(--nmut)"}">${x === cur ? "放送中" : i < ci ? "済" : "予定"}</span></div>`;
     }).join("")}</div></div>
   </div>
   <aside class="col" style="gap:14px">
    ${isSong ? `<div class="box"><div class="lab">いま歌っている曲</div><div style="font:900 26px 'Zen Kaku Gothic New';margin-top:6px">${esc(s.setlist[live.song] || "")}</div><div class="lab" style="margin:4px 0 12px">${live.song + 1 < s.setlist.length ? `次：${live.song + 2}. ${esc(s.setlist[live.song + 1])}` : "最後の曲です"}</div>
     <button class="big" onclick="V2.song(1)" ${live.song + 1 < s.setlist.length ? "" : "disabled"}>${I("next")}次の曲へ</button><div class="row" style="margin-top:8px"><button class="btn sm" onclick="V2.song(-1)" ${live.song ? "" : "disabled"}>${I("prev")}前の曲</button><span class="lab">${live.song + 1} / ${s.setlist.length}曲</span></div></div>` : ""}
    <div class="box"><div class="lab">お知らせ帯に流す</div><div class="row" style="margin-top:8px"><input class="field" id="noticeIn" maxlength="80" placeholder="次回 12/14 21:00〜" value="${esc(live.notice)}" onkeydown="if(event.key==='Enter')V2.notice(this.value)"><button class="btn sm shu" onclick="V2.notice(document.getElementById('noticeIn').value)" title="流す">${I("send")}</button></div>
     <div class="row wrap" style="margin-top:10px;gap:6px">${s.notices.map((n, i) => `<button class="chip" onclick="V2.noticeAt(${i})">${esc(n)}</button>`).join("")}</div>
     ${live.notice ? `<button class="btn sm" style="margin-top:10px" onclick="V2.notice('')">${I("x")}お知らせを消す</button>` : ""}</div>
    ${vtsDesk(s, live)}
   </aside>
  </div></main>`
    );
  };
  const VTS_TABS = { pos: "位置", face: "表情", model: "モデル", bg: "背景", item: "アイテム" };
  const BG_TYPES = ["ChangeBackground"];
  const FACE_TYPES = ["ToggleExpression", "RemoveAllExpressions", "TriggerAnimation", "ChangeIdleAnimation"];
  function vtsDesk(s, live) {
    if (!vts.ok)
      return `<div class="box hide-m vtsbox"><div class="lab">VTube Studio</div><p class="lab" style="line-height:1.7;margin:8px 0 0">このPCで VTube Studio を起動し、設定で「API を有効」にしてから上の「VTS つなぐ」を押してください（初回は VTube Studio 側で許可が必要です）。つなぐと、モデルの位置・大きさ、表情、モデル・背景の切り替え、アイテムをここから操作できます。</p></div>`;
    const tab = S.ui.vtsTab || "pos";
    const sc = sceneOf(s, live.scene);
    const p = vts.pos;
    const hk = (types, other) => vts.hotkeys.filter((h) => (other ? !types.includes(h.type) && !BG_TYPES.includes(h.type) && !FACE_TYPES.includes(h.type) : types.includes(h.type)));
    const chips = (list, empty) => (list.length ? `<div class="row wrap" style="gap:6px">${list.map((h) => `<button class="chip ${live.expression === h.name ? "on" : ""}" onclick="V2.vtsHotkey('${esc(h.id)}','${esc(h.name)}')">${esc(h.name)}</button>`).join("")}</div>` : `<span class="lab">${empty}</span>`);
    let body = "";
    if (tab === "pos")
      body = `<div class="row" style="gap:6px;flex-wrap:wrap">${["left", "center", "right", "hidden"].map((k) => `<button class="chip" onclick="V2.vtsPreset('${k}')">${M.VTS_POS[k]}</button>`).join("")}<button class="chip" onclick="V2.vtsSceneNow()">シーンの設定に戻す</button></div>
       <div class="vtspad"><span></span><button class="chip" onclick="V2.vtsNudge(0,0.05)">↑</button><span></span><button class="chip" onclick="V2.vtsNudge(-0.05,0)">←</button><button class="chip" onclick="V2.vtsRead()">今の位置</button><button class="chip" onclick="V2.vtsNudge(0.05,0)">→</button><span></span><button class="chip" onclick="V2.vtsNudge(0,-0.05)">↓</button><span></span></div>
       <label class="vtsrow"><span>大きさ</span><input type="range" min="-100" max="100" value="${Math.round(p.size)}" onchange="V2.vtsSet({size:Number(this.value)})"><b class="num">${Math.round(p.size)}</b></label>
       <label class="vtsrow"><span>回転</span><input type="range" min="-180" max="180" value="${Math.round(p.rot)}" onchange="V2.vtsSet({rot:Number(this.value)})"><b class="num">${Math.round(p.rot)}°</b></label>
       <div class="row wrap" style="gap:6px"><button class="btn sm" onclick="V2.vtsSave()">この位置を「${esc(sc.label)}」に記録</button></div>
       <label class="row" style="gap:8px;margin-top:2px"><input type="checkbox" ${vts.auto ? "checked" : ""} onchange="V2.vtsAuto(this.checked)"><span class="lab" style="font-weight:700">シーンを切り替えたらモデルも動かす</span></label>`;
    if (tab === "face") body = `${chips(hk(FACE_TYPES), "表情のホットキーがありません")}${vts.expressions.length ? `<div class="lab" style="margin-top:4px">表情ファイル（オン・オフ）</div><div class="row wrap" style="gap:6px">${vts.expressions.map((x) => `<button class="chip ${x.active ? "on" : ""}" onclick="V2.vtsExpr('${esc(x.file)}',${!x.active})">${esc(x.name)}</button>`).join("")}</div>` : ""}${hk([], true).length ? `<div class="lab" style="margin-top:4px">そのほかのホットキー</div>${chips(hk([], true), "")}` : ""}`;
    if (tab === "model") body = vts.models.length ? `<div class="col" style="gap:6px">${vts.models.map((m) => `<button class="vtsitem ${m.modelLoaded ? "on" : ""}" onclick="V2.vtsModel('${esc(m.modelID)}')" ${m.modelLoaded ? "disabled" : ""}><b>${esc(m.modelName)}</b><span class="lab">${m.modelLoaded ? "表示中" : "切り替える"}</span></button>`).join("")}</div><span class="lab">切り替えは2秒に1回までです</span>` : `<span class="lab">モデルが見つかりません</span>`;
    if (tab === "bg") body = `${chips(hk(BG_TYPES), "背景のホットキーがありません。VTube Studio で「背景を変える」ホットキーを作ると、ここに並びます")}`;
    if (tab === "item")
      body = `<div class="lab">画面に出ているアイテム</div>${vts.items.length ? `<div class="col" style="gap:6px">${vts.items.map((it) => `<div class="vtsitem"><b>${esc(it.fileName)}</b><button class="btn sm" onclick="V2.vtsItemOff('${esc(it.instanceID)}')">消す</button></div>`).join("")}<button class="btn sm" onclick="V2.vtsItemOff('')">ぜんぶ消す</button></div>` : `<span class="lab">ありません</span>`}
       <div class="lab" style="margin-top:6px">出せるアイテム</div>${vts.itemFiles.length ? `<div class="row wrap" style="gap:6px">${vts.itemFiles.map((f) => `<button class="chip" onclick="V2.vtsItemOn('${esc(f.fileName)}')">${esc(f.fileName)}</button>`).join("")}</div>` : `<button class="btn sm" onclick="V2.vtsItemFiles()">アイテムの一覧を読み込む</button>`}`;
    return `<div class="box hide-m vtsbox"><div class="row"><span class="lab">VTube Studio</span><span class="spacer"></span><span class="lab">${esc(vts.modelName)}</span></div>
     <div class="vtstabs">${Object.entries(VTS_TABS).map(([k, l]) => `<button class="${tab === k ? "on" : ""}" onclick="V2.vtsTab('${k}')">${l}</button>`).join("")}</div>
     <div class="col" style="gap:10px">${body}</div></div>`;
  }
  const nextKey = (s, key) => {
    const list = onScenes(s).map((x) => x.key);
    const i = list.indexOf(key);
    return list[i + 1] || null;
  };
  function elapsed(live) {
    if (!live.onAir || !live.startedAt) return "00:00:00";
    const t = Math.max(0, Math.floor((Date.now() - live.startedAt) / 1000));
    return [Math.floor(t / 3600), Math.floor((t % 3600) / 60), t % 60].map((n) => String(n).padStart(2, "0")).join(":");
  }
  function attachDesk(s) {
    if (desk?.id === s.id) return;
    detachDesk();
    const source = new EventSource(`/api/v2/shows/${s.id}/events`);
    source.addEventListener("v2live", (e) => {
      const live = JSON.parse(e.data);
      if (JSON.stringify(live) === JSON.stringify(s.live)) return;
      s.live = live;
      if (route().name === "live") render();
    });
    const poll = async () => {
      try {
        const { outputs } = await api(`/api/v2/shows/${s.id}/outputs`);
        const el = document.getElementById("outs");
        if (el) el.innerHTML = `<span class="d ${outputs ? "" : "off"}"></span>OBS ${outputs ? `${outputs}台に出力中` : "未接続"}`;
      } catch {}
    };
    poll();
    const timer = setInterval(() => {
      const el = document.getElementById("elapsed");
      if (el) el.textContent = elapsed(s.live);
    }, 1000);
    const pollT = setInterval(poll, 5000);
    desk = { id: s.id, source, timer, pollT };
  }
  function detachDesk() {
    if (!desk) return;
    desk.source.close();
    clearInterval(desk.timer);
    clearInterval(desk.pollT);
    desk = null;
  }
  async function setLive(s, patch) {
    Object.assign(s.live, patch);
    render();
    try {
      const r = await api(`/api/v2/shows/${s.id}/live`, "POST", patch);
      s.live = r.live;
      render();
    } catch (e) {
      toast(e.message);
    }
  }

  // VTube Studio public API (ws://localhost:8001), used from the desk's browser.
  // Only the PC that runs VTube Studio connects; a scene switch made from the
  // phone reaches this desk over SSE and moves the model from here.
  const vts = { ok: false, ws: null, hotkeys: [], models: [], expressions: [], items: [], itemFiles: [], modelName: "", pos: { x: 0, y: 0, size: 0, rot: 0 }, pending: {}, auto: localStorage.getItem("v2vtsAuto") !== "0", scene: null };
  function vtsSend(type, data = {}) {
    return new Promise((resolve, reject) => {
      if (!vts.ws || vts.ws.readyState !== 1) return reject(new Error("VTube Studio につながっていません"));
      const id = Math.random().toString(36).slice(2);
      vts.pending[id] = { resolve, reject };
      vts.ws.send(JSON.stringify({ apiName: "VTubeStudioPublicAPI", apiVersion: "1.0", requestID: id, messageType: type, data }));
      setTimeout(() => vts.pending[id] && (delete vts.pending[id], reject(new Error("VTube Studio から応答がありません"))), 30000);
    });
  }
  async function vtsConnect() {
    if (vts.ok) return vtsRefresh().then(() => toast("VTube Studio の情報を読み直しました"));
    const plugin = { pluginName: "Streaming Screen", pluginDeveloper: "Streaming Screen" };
    try {
      vts.ws = new WebSocket(window.V2_VTS_URL || "ws://localhost:8001");
      await new Promise((res, rej) => ((vts.ws.onopen = res), (vts.ws.onerror = () => rej(new Error("VTube Studio が見つかりません（API を有効にしてください）")))));
      vts.ws.onmessage = (e) => {
        const m = JSON.parse(e.data);
        if (m.messageType === "ModelLoadedEvent" || m.messageType === "ModelMovedEvent") return vtsEvent(m);
        const p = vts.pending[m.requestID];
        if (!p) return;
        delete vts.pending[m.requestID];
        m.messageType === "APIError" ? p.reject(new Error(vtsError(m.data))) : p.resolve(m.data);
      };
      vts.ws.onclose = () => ((vts.ok = false), render());
      let token = localStorage.getItem("v2vtsToken");
      if (!token) {
        toast("VTube Studio の画面で「許可」を押してください");
        token = (await vtsSend("AuthenticationTokenRequest", plugin)).authenticationToken;
        localStorage.setItem("v2vtsToken", token);
      }
      const auth = await vtsSend("AuthenticationRequest", { ...plugin, authenticationToken: token });
      if (!auth.authenticated) {
        localStorage.removeItem("v2vtsToken");
        throw new Error("VTube Studio の認証に失敗しました。もう一度押してください");
      }
      vts.ok = true;
      await vtsRefresh();
      // follow model changes and moves made inside VTube Studio itself
      vtsSend("EventSubscriptionRequest", { eventName: "ModelLoadedEvent", subscribe: true }).catch(() => {});
      vts.scene = cur()?.live.scene || null;
      toast("VTube Studio につながりました");
      render();
    } catch (e) {
      vts.ok = false;
      vts.ws?.close();
      toast(e.message);
    }
  }
  function vtsError(d) {
    const map = { 8: "モデルが読み込まれていません", 153: "モデルの切り替えは2秒に1回までです", 351: "このアイテムは今は出せません", 352: "アイテムが多すぎます" };
    return map[d?.errorID] || d?.message || "VTube Studio でエラーが起きました";
  }
  function vtsEvent(m) {
    if (m.messageType === "ModelLoadedEvent") vtsRefresh().then(render);
  }
  async function vtsRefresh() {
    const [cm, hk, am, ex, it] = await Promise.all([
      vtsSend("CurrentModelRequest"),
      vtsSend("HotkeysInCurrentModelRequest"),
      vtsSend("AvailableModelsRequest"),
      vtsSend("ExpressionStateRequest", { details: false }).catch(() => ({ expressions: [] })),
      vtsSend("ItemListRequest", { includeAvailableSpots: false, includeItemInstancesInScene: true, includeAvailableItemFiles: false }).catch(() => ({ itemInstancesInScene: [] })),
    ]);
    vts.modelName = cm.modelLoaded ? cm.modelName : "モデルなし";
    const mp = cm.modelPosition || {};
    vts.pos = { x: mp.positionX || 0, y: mp.positionY || 0, size: mp.size || 0, rot: mp.rotation > 180 ? mp.rotation - 360 : mp.rotation || 0 };
    vts.hotkeys = (hk.availableHotkeys || []).map((h) => ({ id: h.hotkeyID, name: h.name || h.file || h.type, type: h.type }));
    vts.models = am.availableModels || [];
    vts.expressions = (ex.expressions || []).map((x) => ({ name: x.name, file: x.file, active: x.active }));
    vts.items = it.itemInstancesInScene || [];
  }
  async function vtsMove(t, seconds = 0.6) {
    const d = { timeInSeconds: seconds, valuesAreRelativeToModel: false };
    if (t.x != null) d.positionX = t.x;
    if (t.y != null) d.positionY = t.y;
    if (t.size != null) d.size = t.size;
    if (t.rot != null) d.rotation = t.rot;
    await vtsSend("MoveModelRequest", d);
    Object.assign(vts.pos, t);
  }
  const vtsHotkeyByName = (name) => vts.hotkeys.find((h) => h.name.toLowerCase() === name.toLowerCase());
  // Called on every desk render: when the on-air scene changed (from this PC
  // or the phone), move the model and press the scene's hotkey.
  function vtsFollow(s) {
    if (!vts.ok || !s) return;
    const key = s.live.scene;
    if (vts.scene === key) return;
    vts.scene = key;
    if (!vts.auto) return;
    const sc = sceneOf(s, key);
    const t = M.vtsTarget(sc);
    const jobs = [];
    if (t) jobs.push(vtsMove(t, sc.vts === "hidden" ? 0.4 : 0.8));
    if (sc.vtsHotkey) {
      const h = vtsHotkeyByName(sc.vtsHotkey);
      jobs.push(h ? vtsSend("HotkeyTriggerRequest", { hotkeyID: h.id }) : Promise.reject(new Error(`ホットキー「${sc.vtsHotkey}」が VTube Studio に見つかりません`)));
    }
    Promise.all(jobs).then(() => document.querySelector(".vtsbox") && render(), (e) => toast(e.message));
  }

  function notFound() {
    return nav("") + `<main class="main pad"><div class="empty">番組が見つかりません。<a href="#/">ホームへ</a></div></main>`;
  }

  // ---------- pro-mode editing ----------
  const undoStack = [];
  const cur = () => {
    const r = route();
    return showById(r.id);
  };
  function snap(s) {
    undoStack.push(JSON.stringify(s.scenes));
    if (undoStack.length > 50) undoStack.shift();
  }
  function setBoxes(s, sc, boxes) {
    for (const [n, b] of Object.entries(boxes)) sc.custom[n] = { ...(sc.custom[n] || {}), x: Math.round(b.x), y: Math.round(b.y), w: Math.max(20, Math.round(b.w)), h: Math.max(20, Math.round(b.h)), ...(b.vertical ? { vertical: true } : {}) };
    if (!Object.values(boxes).some((b) => b.vertical)) for (const n of Object.keys(boxes)) if (!boxes[n].vertical) delete sc.custom[n].vertical;
  }
  function wireCanvas() {
    const el = document.getElementById("canvas");
    if (!el) return;
    const s = cur();
    const sc = sceneOf(s, S.ui.scene);
    const k = stageW() / 1920;
    el.addEventListener("pointerdown", (e) => {
      const hit = e.target.closest(".hit");
      if (!hit) {
        S.ui.sel = [];
        return render();
      }
      const name = hit.dataset.slot;
      const rs = e.target.dataset.rs;
      if (e.shiftKey) {
        S.ui.sel = S.ui.sel.includes(name) ? S.ui.sel.filter((x) => x !== name) : [...S.ui.sel, name];
        return render();
      }
      if (!S.ui.sel.includes(name)) S.ui.sel = [name];
      const slots = M.slotsFor(s, sc);
      const start = Object.fromEntries(S.ui.sel.filter((n) => slots[n]).map((n) => [n, { ...slots[n] }]));
      const x0 = e.clientX, y0 = e.clientY;
      let moved = false;
      const hits = Object.fromEntries([...el.querySelectorAll(".hit")].map((h) => [h.dataset.slot, h]));
      for (const h of Object.values(hits)) h.classList.toggle("sel", S.ui.sel.includes(h.dataset.slot));
      const move = (ev) => {
        const dx = (ev.clientX - x0) / k, dy = (ev.clientY - y0) / k;
        if (!moved && Math.abs(dx) + Math.abs(dy) < 3) return;
        if (!moved) snap(s), (moved = true);
        const boxes = {};
        if (rs) {
          const b = start[rs];
          let w = b.w + dx, h = b.h + dy;
          if (S.ui.lock) h = (w * b.h) / b.w;
          boxes[rs] = { ...b, w, h };
        } else for (const [n, b] of Object.entries(start)) boxes[n] = { ...b, x: b.x + dx, y: b.y + dy };
        for (const [n, b] of Object.entries(boxes)) Object.assign(hits[n].style, { left: b.x * k + "px", top: b.y * k + "px", width: Math.max(20, b.w) * k + "px", height: Math.max(20, b.h) * k + "px" });
        el._boxes = boxes;
      };
      const up = () => {
        removeEventListener("pointermove", move);
        removeEventListener("pointerup", up);
        if (moved && el._boxes) {
          setBoxes(s, sc, el._boxes);
          saveShow(s);
        }
        el._boxes = null;
        render();
      };
      addEventListener("pointermove", move);
      addEventListener("pointerup", up);
    });
  }
  function nudge(dx, dy) {
    const s = cur();
    const sc = sceneOf(s, S.ui.scene);
    const slots = M.slotsFor(s, sc);
    const sel = S.ui.sel.filter((n) => slots[n]);
    if (!sel.length) return;
    snap(s);
    setBoxes(s, sc, Object.fromEntries(sel.map((n) => [n, { ...slots[n], x: slots[n].x + dx, y: slots[n].y + dy }])));
    saveShow(s);
    render();
  }

  // ---------- actions (called from markup) ----------
  window.V2 = {
    pick(key) {
      S.ui.scene = key;
      S.ui.sel = [];
      if (route().name === "studio") render();
    },
    mode(m) {
      S.ui.mode = m;
      S.ui.sel = [];
      render();
    },
    set(k, v) {
      const s = cur();
      s[k] = v;
      saveShow(s);
      if (k !== "title") renderSoon();
    },
    setNext(k, v) {
      const s = cur();
      s.next = { ...s.next, [k]: v };
      saveShow(s);
      renderSoon();
    },
    sc(k, v) {
      const s = cur();
      sceneOf(s, S.ui.scene)[k] = v;
      saveShow(s);
      k === "text" || k === "minutes" ? renderSoon() : render();
    },
    sceneOn(key, on) {
      const s = cur();
      sceneOf(s, key).on = on;
      saveShow(s);
      render();
    },
    layout(l) {
      const s = cur();
      const sc = sceneOf(s, S.ui.scene);
      sc.layout = l;
      sc.custom = {};
      saveShow(s);
      render();
    },
    part(k, on) {
      const s = cur();
      const sc = sceneOf(s, S.ui.scene);
      if (on) delete sc.parts[k];
      else sc.parts[k] = false;
      saveShow(s);
      render();
    },
    select(n, add) {
      S.ui.sel = add ? (S.ui.sel.includes(n) ? S.ui.sel.filter((x) => x !== n) : [...S.ui.sel, n]) : [n];
      render();
    },
    lock(v) {
      S.ui.lock = v;
    },
    box(a, v) {
      const s = cur();
      const sc = sceneOf(s, S.ui.scene);
      const n = S.ui.sel[0];
      const b = { ...M.slotsFor(s, sc)[n] };
      if (!b || !Number.isFinite(v)) return;
      snap(s);
      if (S.ui.lock && (a === "w" || a === "h")) {
        const r = b.h / b.w;
        if (a === "w") (b.w = v), (b.h = v * r);
        else (b.h = v), (b.w = v / r);
      } else b[a] = v;
      setBoxes(s, sc, { [n]: b });
      saveShow(s);
      render();
    },
    vertical(on) {
      const s = cur();
      const sc = sceneOf(s, S.ui.scene);
      const n = S.ui.sel[0];
      const b = M.slotsFor(s, sc)[n];
      snap(s);
      // Swap width/height so the part keeps a sensible shape.
      const nb = on && !b.vertical ? { ...b, w: Math.min(b.w, Math.max(120, b.h * 1.4)), h: Math.max(b.h, Math.min(900, b.w * 0.9)), vertical: true } : !on && b.vertical ? { ...b, w: Math.max(b.w, b.h), h: Math.min(b.h, b.w) } : b;
      if (!on) delete nb.vertical;
      sc.custom[n] = { x: nb.x, y: nb.y, w: Math.round(nb.w), h: Math.round(nb.h), ...(on ? { vertical: true } : {}) };
      saveShow(s);
      render();
    },
    align(a) {
      const s = cur();
      const sc = sceneOf(s, S.ui.scene);
      const slots = M.slotsFor(s, sc);
      const sel = S.ui.sel.filter((n) => slots[n]);
      if (!sel.length) return;
      // One part aligns to the stage; several align to each other.
      const bb = sel.length === 1 ? { x: 0, y: 0, r: 1920, b: 1080 } : { x: Math.min(...sel.map((n) => slots[n].x)), y: Math.min(...sel.map((n) => slots[n].y)), r: Math.max(...sel.map((n) => slots[n].x + slots[n].w)), b: Math.max(...sel.map((n) => slots[n].y + slots[n].h)) };
      snap(s);
      const boxes = {};
      for (const n of sel) {
        const b = { ...slots[n] };
        if (a === "left") b.x = bb.x;
        if (a === "right") b.x = bb.r - b.w;
        if (a === "hcenter") b.x = (bb.x + bb.r) / 2 - b.w / 2;
        if (a === "top") b.y = bb.y;
        if (a === "bottom") b.y = bb.b - b.h;
        boxes[n] = b;
      }
      setBoxes(s, sc, boxes);
      saveShow(s);
      render();
    },
    distribute(axis) {
      const s = cur();
      const sc = sceneOf(s, S.ui.scene);
      const slots = M.slotsFor(s, sc);
      const sel = S.ui.sel.filter((n) => slots[n]);
      if (sel.length < 3) return;
      const p = axis === "x" ? "x" : "y", d = axis === "x" ? "w" : "h";
      const sorted = sel.map((n) => ({ n, ...slots[n] })).sort((a, b) => a[p] - b[p]);
      const first = sorted[0], last = sorted[sorted.length - 1];
      const total = sorted.reduce((a, b) => a + b[d], 0);
      const gap = (last[p] + last[d] - first[p] - total) / (sorted.length - 1);
      snap(s);
      let pos = first[p];
      const boxes = {};
      for (const b of sorted) {
        boxes[b.n] = { ...slots[b.n], [p]: pos };
        pos += b[d] + gap;
      }
      setBoxes(s, sc, boxes);
      saveShow(s);
      render();
    },
    copyLayout() {
      const s = cur();
      const sc = sceneOf(s, S.ui.scene);
      const slots = M.slotsFor(s, sc);
      const targets = [...document.querySelectorAll(".cp:checked")].map((x) => x.value);
      if (!targets.length) return toast("コピー先のシーンを選んでください");
      snap(s);
      let n = 0;
      for (const key of targets) {
        const t = sceneOf(s, key);
        const ts = M.slotsFor(s, t);
        for (const [name, b] of Object.entries(slots))
          if (ts[name]) {
            t.custom[name] = { ...b };
            n++;
          }
      }
      saveShow(s);
      toast(n ? `${targets.length}シーンに配置をコピーしました` : "同じパーツがあるシーンがありませんでした");
    },
    resetSel() {
      const s = cur();
      const sc = sceneOf(s, S.ui.scene);
      snap(s);
      for (const n of S.ui.sel) delete sc.custom[n];
      saveShow(s);
      render();
    },
    resetAll() {
      const s = cur();
      snap(s);
      sceneOf(s, S.ui.scene).custom = {};
      saveShow(s);
      render();
    },
    undo() {
      const s = cur();
      const prev = undoStack.pop();
      if (!s || !prev) return;
      s.scenes = JSON.parse(prev);
      saveShow(s);
      render();
    },
    copyUrl(id) {
      copy(outputUrl(showById(id)), "OBS用URLをコピーしました。OBSのブラウザソース（1920×1080）に貼り付けてください");
    },
    copyPhone(id) {
      copy(`${location.origin}/v2#/live/${id}`, "本番卓のURLをコピーしました。同じアカウントでログインしたスマホで開けます");
    },
    async dup(id) {
      try {
        const s = await api("/api/v2/shows", "POST", { copyFrom: id });
        S.shows.unshift(s);
        location.hash = `#/studio/${s.id}`;
        toast("番組を複製しました");
      } catch (e) {
        toast(e.message);
      }
    },
    async del(id) {
      if (!confirm("この番組を削除しますか？ OBS用URLも使えなくなります。")) return;
      try {
        await api(`/api/v2/shows/${id}`, "DELETE");
        S.shows = S.shows.filter((s) => s.id !== id);
        render();
      } catch (e) {
        toast(e.message);
      }
    },
    wiz(k, v) {
      S.ui.wiz[k] = v;
      S.ui.wiz.touched = true;
      if (k === "kind") render();
      else renderSoon();
    },
    wizScene(k) {
      const w = S.ui.wiz;
      w.scenes = w.scenes.includes(k) ? w.scenes.filter((x) => x !== k) : [...w.scenes, k];
      render();
    },
    async createShow() {
      try {
        const s = await api("/api/v2/shows", "POST", wizInput(S.ui.wiz));
        S.shows.unshift(s);
        S.ui.wiz = null;
        S.ui.scene = "main";
        S.ui.mode = "easy";
        location.hash = `#/studio/${s.id}`;
        toast("番組ができました。スタジオで仕上げましょう");
      } catch (e) {
        toast(e.message);
      }
    },
    brand(k, v) {
      S.brand[k] = v;
      saveBrand();
      k === "name" || k === "vtsModel" ? renderSoon() : render();
    },
    color(k, v) {
      S.brand.colors[k] = v.toUpperCase();
      saveBrand();
      renderSoon(120);
    },
    font(k, v) {
      S.brand.fonts[k] = v;
      saveBrand();
      render();
    },
    async upload(file) {
      if (!file) return;
      const fd = new FormData();
      fd.append("image", file);
      try {
        const r = await fetch("/api/images", { method: "POST", body: fd });
        const d = await r.json();
        if (!r.ok) throw new Error(d.error || "アップロードできませんでした");
        S.brand.character = d.url;
        saveBrand();
        render();
        V2.extract();
      } catch (e) {
        toast(e.message);
      }
    },
    extract() {
      if (!S.brand.character) return;
      const img = new Image();
      img.onload = () => {
        const cols = palette(img);
        const el = document.getElementById("sugg");
        if (!el || !cols.length) return;
        el.innerHTML = `<span class="muted" style="font-weight:700;align-self:center">拾った色：</span>${cols.map((c) => `<button style="background:${c}" title="${c}" onclick="V2.applyColor('${c}')"></button>`).join("")}<button class="btn sm" style="width:auto;height:30px;box-shadow:none" onclick="V2.autoColors()">おまかせで当てはめる</button>`;
        S.ui.palette = cols;
      };
      img.src = S.brand.character;
    },
    applyColor(c) {
      S.brand.colors.main = c;
      saveBrand();
      render();
    },
    autoColors() {
      const cols = S.ui.palette || [];
      if (!cols.length) return;
      const lum = (h) => { const n = parseInt(h.slice(1), 16); return 0.3 * (n >> 16) + 0.59 * ((n >> 8) & 255) + 0.11 * (n & 255); };
      const byLum = [...cols].sort((a, b) => lum(a) - lum(b));
      S.brand.colors = { main: cols[0], accent: byLum[byLum.length - 1], sub: cols[1] || cols[0], night: mix(byLum[0], "#000000", 0.55) };
      saveBrand();
      render();
    },
    // live desk
    cut(key) {
      const s = cur();
      S.ui.preview = null;
      setLive(s, { scene: key });
    },
    pvw(key) {
      S.ui.preview = key;
      render();
    },
    take() {
      const s = cur();
      const pvw = S.ui.preview && S.ui.preview !== s.live.scene ? S.ui.preview : nextKey(s, s.live.scene);
      if (pvw) V2.cut(pvw);
    },
    song(d) {
      const s = cur();
      setLive(s, { song: Math.max(0, Math.min(s.setlist.length - 1, s.live.song + d)) });
    },
    notice(t) {
      setLive(cur(), { notice: String(t || "").trim() });
    },
    noticeAt(i) {
      V2.notice(cur().notices[i]);
    },
    onAir(on) {
      if (!on && !confirm("配信を終了した状態にしますか？（OBSの配信は止まりません）")) return;
      setLive(cur(), { onAir: on });
    },
    vtsConnect,
    async vtsHotkey(id, name) {
      try {
        await vtsSend("HotkeyTriggerRequest", { hotkeyID: id });
        setLive(cur(), { expression: name });
      } catch (e) {
        toast(e.message);
      }
    },
    vtsTab(k) {
      S.ui.vtsTab = k;
      render();
      if (k === "face" || k === "item") vtsRefresh().then(render, (e) => toast(e.message));
    },
    vtsAuto(on) {
      vts.auto = on;
      localStorage.setItem("v2vtsAuto", on ? "1" : "0");
    },
    vtsPreset(k) {
      const p = M.VTS_PRESETS[k];
      vtsCall(() => vtsMove(k === "hidden" ? p : { x: p.x, y: p.y }));
    },
    vtsSceneNow() {
      const t = M.vtsTarget(sceneOf(cur(), cur().live.scene));
      if (!t) return toast("このシーンは位置を変えない設定です");
      vtsCall(() => vtsMove(t));
    },
    vtsNudge(dx, dy) {
      vtsCall(() => vtsMove({ x: Math.round((vts.pos.x + dx) * 1000) / 1000, y: Math.round((vts.pos.y + dy) * 1000) / 1000 }, 0.15));
    },
    vtsSet(t) {
      vtsCall(() => vtsMove(t, 0.3));
    },
    vtsRead() {
      vtsCall(vtsRefresh);
    },
    async vtsSave() {
      const s = cur();
      try {
        await vtsRefresh();
        const sc = sceneOf(s, s.live.scene);
        sc.vts = "custom";
        sc.vtsPos = M.normalizeVtsPos(vts.pos);
        saveShow(s, true);
        toast(`「${sc.label}」に今の位置を記録しました`);
        render();
      } catch (e) {
        toast(e.message);
      }
    },
    vtsModel(id) {
      vtsCall(async () => {
        await vtsSend("ModelLoadRequest", { modelID: id });
        toast("モデルを切り替えています");
        await new Promise((r) => setTimeout(r, 1500));
        await vtsRefresh();
      });
    },
    vtsExpr(file, on) {
      vtsCall(async () => {
        await vtsSend("ExpressionActivationRequest", { expressionFile: file, active: on, fadeTime: 0.25 });
        await vtsRefresh();
      });
    },
    vtsItemFiles() {
      vtsCall(async () => {
        const r = await vtsSend("ItemListRequest", { includeAvailableSpots: false, includeItemInstancesInScene: true, includeAvailableItemFiles: true });
        vts.itemFiles = r.availableItemFiles || [];
        vts.items = r.itemInstancesInScene || [];
        if (!vts.itemFiles.length) toast("VTube Studio の Items フォルダにアイテムがありません");
      });
    },
    vtsItemOn(file) {
      vtsCall(async () => {
        await vtsSend("ItemLoadRequest", { fileName: file, positionX: 0, positionY: 0.5, size: 0.32, rotation: 0, fadeTime: 0.3, order: 1, failIfOrderTaken: false, smoothing: 0, censored: false, flipped: false, locked: false, unloadWhenPluginDisconnects: false });
        await vtsRefresh();
      });
    },
    vtsItemOff(id) {
      vtsCall(async () => {
        await vtsSend("ItemUnloadRequest", id ? { unloadAllInScene: false, unloadAllLoadedByThisPlugin: false, allowUnloadingItemsLoadedByUserOrOtherPlugins: true, instanceIDs: [id], fileNames: [] } : { unloadAllInScene: true });
        await vtsRefresh();
      });
    },
  };

  async function vtsCall(fn) {
    try {
      await fn();
      render();
    } catch (e) {
      toast(e.message);
    }
  }

  // Dominant, saturated colors of the character art (for the palette).
  function palette(img) {
    const c = document.createElement("canvas");
    const n = 64;
    c.width = n;
    c.height = Math.round((n * img.height) / img.width) || n;
    const g = c.getContext("2d");
    g.drawImage(img, 0, 0, c.width, c.height);
    const px = g.getImageData(0, 0, c.width, c.height).data;
    const buckets = {};
    for (let i = 0; i < px.length; i += 4) {
      if (px[i + 3] < 200) continue;
      const [r, gg, b] = [px[i], px[i + 1], px[i + 2]];
      const mx = Math.max(r, gg, b), mn = Math.min(r, gg, b);
      if (mx - mn < 40 || mx < 60) continue; // skip greys
      const k = `${r >> 5},${gg >> 5},${b >> 5}`;
      (buckets[k] ||= { n: 0, r: 0, g: 0, b: 0 }).n++;
      Object.assign(buckets[k], { r: buckets[k].r + r, g: buckets[k].g + gg, b: buckets[k].b + b });
    }
    const hex = (v) => Math.round(v).toString(16).padStart(2, "0");
    const out = [];
    for (const v of Object.values(buckets).sort((a, b) => b.n - a.n)) {
      const col = `#${hex(v.r / v.n)}${hex(v.g / v.n)}${hex(v.b / v.n)}`.toUpperCase();
      if (out.every((o) => dist(o, col) > 70)) out.push(col);
      if (out.length >= 6) break;
    }
    return out;
  }
  function rgb(h) {
    const n = parseInt(h.slice(1), 16);
    return [n >> 16, (n >> 8) & 255, n & 255];
  }
  const dist = (a, b) => Math.hypot(...rgb(a).map((v, i) => v - rgb(b)[i]));
  const mix = (a, b, t) => "#" + rgb(a).map((v, i) => Math.round(v * (1 - t) + rgb(b)[i] * t).toString(16).padStart(2, "0")).join("").toUpperCase();

  // ---------- routing ----------
  function route() {
    const [path, qs] = location.hash.replace(/^#/, "").split("?");
    const parts = path.split("/").filter(Boolean);
    return { name: parts[0] || "home", id: parts[1], params: new URLSearchParams(qs || "") };
  }
  let lastRoute = "";
  function render() {
    const r = route();
    const fn = SCREENS[r.name] || SCREENS.home;
    const key = r.name + "/" + r.id;
    if (key !== lastRoute) {
      if (r.name !== "studio") undoStack.length = 0;
      if (r.name !== "new") S.ui.wiz = r.name === "new" ? S.ui.wiz : null;
      lastRoute = key;
    }
    if (r.name === "live" && showById(r.id)) attachDesk(showById(r.id));
    else detachDesk();
    const focus = document.activeElement;
    const fid = focus && (focus.getAttribute("oninput") || focus.getAttribute("onchange"));
    const caret = focus && "selectionStart" in focus ? [focus.selectionStart, focus.selectionEnd] : null;
    root.innerHTML = fn(r.params, r.id);
    // Keep typing focus across re-renders.
    if (fid) {
      const again = [...root.querySelectorAll("input,textarea")].find((el) => (el.getAttribute("oninput") || el.getAttribute("onchange")) === fid);
      if (again) {
        again.focus();
        try {
          caret && again.setSelectionRange(...caret);
        } catch {}
      }
    }
    fitStages();
    if (r.name === "live") vtsFollow(cur());
    if (r.name === "studio" && S.ui.mode === "pro") wireCanvas();
  }
  function renderSoon(ms = 250) {
    later("render", render, ms);
  }
  addEventListener("hashchange", render);
  addEventListener("resize", () => {
    fitStages();
    renderSoon(200);
  });
  addEventListener("keydown", (e) => {
    const r = route();
    if (/INPUT|TEXTAREA|SELECT/.test(document.activeElement?.tagName)) return;
    if (r.name === "live") {
      const s = showById(r.id);
      if (!s) return;
      const k = M.SCENE_ORDER.find((x) => String(M.SCENES[x].key) === e.key);
      if (k && sceneOf(s, k).on) V2.cut(k);
      if (e.key === " ") e.preventDefault(), V2.take();
      if (e.key === "ArrowRight" && s.setlist.length) V2.song(1);
    }
    if (r.name === "studio" && S.ui.mode === "pro") {
      if ((e.ctrlKey || e.metaKey) && e.key === "z") return e.preventDefault(), V2.undo();
      const step = e.shiftKey ? 10 : 1;
      const d = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] }[e.key];
      if (d && S.ui.sel.length) e.preventDefault(), nudge(...d);
      if (e.key === "Escape") (S.ui.sel = []), render();
    }
  });

  (async function boot() {
    try {
      const d = await api("/api/v2/state");
      Object.assign(S, { user: d.user, brand: d.brand, shows: d.shows });
      loadBrandFonts();
      render();
      document.fonts?.ready.then(() => setTimeout(render, 50));
      new ResizeObserver(fitStages).observe(root);
    } catch (e) {
      root.innerHTML = `<main class="main pad"><div class="empty">${esc(e.message)}</div></main>`;
    }
  })();
})();
