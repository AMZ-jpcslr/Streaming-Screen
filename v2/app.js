"use strict";
// v2 studio: home → new show → studio (かんたん／こだわり) → live desk, plus
// the brand kit. Plain JS, hash routing, re-render on every change.
(function () {
  const M = V2Model, R = V2Render, esc = R.esc;
  const root = document.getElementById("root");
  document.getElementById("v2css").textContent = R.css;
  // A value as a JS string literal inside an onclick="..." attribute (names
  // from VTube Studio can contain quotes).
  const js = (v) => esc(JSON.stringify(String(v ?? "")));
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
      ["setup", "セットアップ", "#/setup"],
      ["home", "ホーム", "#/"],
      ["show", "番組", "#/shows"],
      ["studio", "スタジオ", s ? `#/studio/${s.id}` : "#/new"],
      ["brand", "ブランド", "#/brand"],
      ["live", "本番卓", s ? `#/live/${s.id}` : "#/new"],
    ];
    return `<nav class="nav"><a href="#/" class="logo" style="padding:0;width:42px">${I("logo")}</a>${items.map(([k, l, h]) => `<a href="${h}" class="${k === on ? "on" : ""}">${I(k)}<span>${l}</span></a>`).join("")}<div class="sp"></div><button class="help" onclick="V2.tour()" title="この画面の使い方をもう一度見る"><b>?</b><span>使い方</span></button><button class="me ${S.brand.avatar ? "own" : ""}" onclick="V2.account(this)" title="アカウント（アイコン・ログアウト・削除）" style="background-image:${S.brand.avatar || S.brand.character ? `url('${esc(S.brand.avatar || S.brand.character)}')` : "none"}"></button></nav>`;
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
  ${phead(`${new Date().getMonth() + 1}月${new Date().getDate()}日`, `${hello}、${esc(S.brand.name)}さん。`, S.user.guest ? `<span class="pill"><span class="d off"></span>おためし用のゲストです（データは仮です）</span>` : "")}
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
        : `<section class="card hero firstshow"><div class="eyebrow" style="color:var(--shu)">はじめに</div><h2 class="min" style="font-size:28px;margin:8px 0 6px">最初の番組をつくりましょう</h2><p class="muted" style="margin:0 0 18px;line-height:1.8">配信の種類を選んでタイトルと開始日時を入れるだけで、待機からエンディングまでの画面が一式できあがります。</p><a class="btn shu" href="#/new">${I("plus")}番組をつくる</a></section>`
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
    `<main class="main pad">${phead("配信ごとの段取りと見た目", "番組", `<a class="btn shu" href="#/new">${I("plus")}新しい番組</a>`)}
  <div class="past">${S.shows
    .map(
      (x) => `<div class="card"><a href="#/studio/${x.id}">${stage(x, "main")}</a><div class="row">${kindTag(x.kind)}<b style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${esc(x.title)}</b></div><div class="muted">${fmtDate(x.startAt)}</div>
   <div class="row acts"><a class="btn sm" href="#/studio/${x.id}">${I("studio")}スタジオ</a><a class="btn sm" href="#/live/${x.id}">${I("live")}本番卓</a><button class="btn sm icon" onclick="V2.dup(${x.id})" title="複製">${I("dup")}</button><button class="btn sm icon ghost" onclick="V2.del(${x.id})" title="削除">${I("trash")}</button></div></div>`,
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
   <button class="btn sm ai" data-tour="preview" onclick="V2.preview()" title="本番の見え方">${I("eye")}本番の見え方</button><button class="btn sm" onclick="V2.copyUrl(${s.id})" title="OBS用URLをコピー">${I("copy")}OBS用URL</button><a class="btn sm shu" href="#/live/${s.id}">${I("live")}本番卓へ</a></div>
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
    <div class="card bgcard" data-tour="scenebg"><span class="lbl">このシーンの背景</span>${bgPicker("scene")}</div>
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
     <label><span class="lbl">同時に押すホットキー</span><input class="field" maxlength="64" value="${esc(sc.vtsHotkey)}" placeholder="例：背景_夜（VTube Studio のホットキー名）" onchange="V2.sc('vtsHotkey',this.value.trim())"></label>
    </div>`;
  }
  // The 立ち絵 slot: brand image (drawn in OBS) or the VTube Studio model
  // (captured by OBS; the studio only shows where it will stand).
  function charaChoice(sc) {
    return `<div class="charamode" data-tour="chara"><div class="seg">${Object.entries(M.CHARA_MODES).map(([k, l]) => `<button class="${sc.chara === k ? "on" : ""}" onclick="V2.sc('chara','${k}')">${l}</button>`).join("")}</div>
     <p class="muted">${sc.chara === "vts" ? "OBSでキャプチャした VTube Studio のモデルが映ります。スタジオの薄い立ち絵は<b>位置の目安</b>で、OBSには出ません。モデルの位置は下の「VTube Studio」で決めます。" : "ブランドキットの立ち絵の画像がOBSにそのまま映ります。VTube Studio のモデルも出すと二重になるので、モデルは「隠す」がおすすめです。"}</p></div>`;
  }
  function easyPanel(s, sc) {
    const slots = M.defaultSlots(sc.key, sc.layout, s.kind);
    return `<div><h3>このシーンのパーツ</h3><p class="muted" style="margin:4px 0 10px">枠に入れる中身は番組の内容から自動で入ります</p>
    <div class="col" style="gap:8px">${Object.keys(slots).map((k) => `<label class="part"><input type="checkbox" ${sc.parts[k] === false ? "" : "checked"} onchange="V2.part('${k}',this.checked)"><b style="flex:1">${M.SLOTS[k]}</b>${k === "comments" ? `<span class="muted" style="font-size:11px">OBSには映りません</span>` : ""}</label>${k === "chara" && sc.parts.chara !== false ? charaChoice(sc) : ""}`).join("")}</div></div>
   ${["wait", "brb", "end"].includes(sc.key) ? `<label><span class="lbl">大きな文字</span><textarea class="field" rows="2" maxlength="80" oninput="V2.sc('text',this.value)">${esc(sc.text)}</textarea></label>` : ""}
   ${scenePartsPanel(sc)}
   <div class="col"><h3>番組の中身</h3>
    <label><span class="lbl">開始日時</span><input class="field" type="datetime-local" value="${toLocalInput(s.startAt)}" onchange="this.value&&V2.set('startAt',new Date(this.value).toISOString())"></label>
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
    ${Object.entries(slots).map(([n, b]) => `<div class="hit ${sel.includes(n) ? "sel" : ""}" data-slot="${n}" style="left:${b.x * k}px;top:${b.y * k}px;width:${b.w * k}px;height:${b.h * k}px"><span class="nm">${esc(slotName(n))}</span><span class="rs" data-rs="${n}"></span></div>`).join("")}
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
      .map((n) => `<div class="part ${sel.includes(n) ? "sel" : ""}" onclick="V2.select('${n}',event.shiftKey)"><b style="flex:1">${esc(slotName(n))}</b>${sc.custom[n] ? `<span class="tag">調整済み</span>` : ""}</div>`)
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

  // ---------- setup (first login, and any time from the nav) ----------
  // One place for the things every streamer sets once: channel, VTube Studio,
  // model / 立ち絵, brand colours and the OBS sources. Progress is per browser.
  const SETUP = [
    ["channel", "チャンネル"],
    ["vts", "VTube Studio をつなぐ"],
    ["model", "モデルと立ち絵"],
    ["colors", "ブランドカラーと文字"],
    ["obs", "OBS の準備"],
  ];
  const ls = {
    get: (k) => {
      try {
        return localStorage.getItem(k);
      } catch {
        return null;
      }
    },
    set: (k, v) => {
      try {
        localStorage.setItem(k, v);
      } catch {}
    },
  };
  const setupStep = () => Math.max(0, Math.min(SETUP.length - 1, Number(S.ui.setupStep ?? ls.get("ss.setup.step") ?? 0) || 0));
  const setupDone = () => ls.get("ss.setup.done") === "1";
  function setupBody(key) {
    const b = S.brand;
    const sample = nextShow() || M.newShow({ kind: "talk", title: `${b.name}の雑談` });
    if (key === "channel")
      return `<h2 class="h2">チャンネルの名前</h2><p class="muted">ホームのあいさつや、番組のタイトルの例に使います。あとから「ブランド」で変えられます。</p>
       <label><span class="lbl">チャンネル名</span><input class="field" value="${esc(b.name)}" maxlength="40" oninput="V2.brand('name',this.value)" placeholder="例：ゆきのチャンネル"></label>
       <div class="tipbox">${I("check")}<div>このセットアップは、左の「セットアップ」からいつでも開き直せます。途中でやめても、進んだところまで覚えています。</div></div>`;
    if (key === "vts")
      return `<h2 class="h2">VTube Studio をつなぐ</h2><p class="muted">つなぐと、本番卓でシーンを切り替えたときにモデルの位置や大きさ、表情を自動で変えられます。配信に使うPCのこの画面から接続してください。</p>
       <ol class="howto"><li>VTube Studio を起動する</li><li>VTube Studio の設定（歯車）で<b>「API を開始（プラグインを許可）」</b>をオンにする（ポートは 8001 のまま）</li><li>下の「VTube Studio につなぐ」を押す</li><li>VTube Studio に出る確認で<b>「許可」</b>を押す</li></ol>
       <div class="row wrap"><button class="btn ${vts.ok ? "" : "shu"}" onclick="V2.setupVts()">${I("vts")}${vts.ok ? "もう一度読み込む" : "VTube Studio につなぐ"}</button>
        <span class="pill"><span class="d ${vts.ok ? "" : "off"}"></span>${vts.ok ? `つながっています${vts.modelName ? `（モデル：${esc(vts.modelName)}）` : ""}` : "まだつながっていません"}</span></div>
       <p class="muted" style="font-size:12px">VTube Studio を使わない場合は「次へ」で進んでください。つなぐのは本番卓の「VTS つなぐ」からでもできます。</p>`;
    if (key === "model")
      return `<h2 class="h2">モデルと立ち絵</h2><p class="muted">シーンごとに、立ち絵の場所へ「VTube Studio のモデル」か「立ち絵の画像」のどちらを映すかを選べます。両方用意しておくと、待機・エンディングは立ち絵、本編はモデル、のように使い分けられます。</p>
       <div class="grid2 setupcards">
        <div class="card col"><b>VTube Studio のモデル</b><div class="vtsthumb big">${b.vtsImage ? `<img src="${esc(b.vtsImage)}" alt="">` : "未設定"}</div>
         <span class="muted" style="font-size:12px">OBSには VTube Studio のキャプチャが映ります。ここで取り込む画像は、スタジオで位置を合わせるための目安です。背景を単色にしておくと自動で切り抜きます。</span>
         <button class="btn sm ai" onclick="V2.vtsGrab()">${I("vts")}VTube Studio の画面から取り込む</button>
         <label class="btn sm">${I("up")}画像ファイルから<input type="file" accept="image/png,image/jpeg,image/webp" hidden onchange="V2.vtsUpload(this.files[0])"></label></div>
        <div class="card col"><b>立ち絵の画像</b><div class="vtsthumb big">${b.character ? `<img src="${esc(b.character)}" alt="">` : "なし"}</div>
         <span class="muted" style="font-size:12px">待機・離席中・エンディングなどにOBSでそのまま映ります。背景を透過したPNGがおすすめです（10MBまで）。</span>
         <label class="btn sm">${I("up")}立ち絵をアップロード<input type="file" accept="image/png,image/jpeg,image/webp,image/gif" hidden onchange="V2.upload(this.files[0])"></label>
         <div class="row wrap"><button class="btn sm" onclick="V2.brand('character','${M.SAMPLE_CHARA}')">見本の立ち絵を使う</button><button class="btn sm ghost" onclick="V2.brand('character','')">立ち絵なし</button></div></div>
       </div>`;
    if (key === "colors")
      return `<h2 class="h2">ブランドカラーと文字</h2><p class="muted">4色とフォントで、すべての番組の見た目が決まります。立ち絵やモデルから色を拾うと、そのまま似合う配色になります。</p>
       ${colorFields()}
       <div class="row wrap"><button class="btn sm" onclick="V2.extract('character')" ${b.character ? "" : "disabled"}>${I("sparkle")}立ち絵から色を拾う</button><button class="btn sm" onclick="V2.extract('vts')" ${b.vtsImage ? "" : "disabled"}>${I("sparkle")}モデルから色を拾う</button></div>
       <div id="sugg" class="sugg"></div>
       <div class="grid2">${fontField("head", "見出しのフォント")}${fontField("body", "本文のフォント")}</div>
       <div class="grid2">${["wait", "main"].map((k) => `<div class="col" style="gap:6px">${stage(sample, k)}<b>${esc(sceneOf(sample, k).label)}</b></div>`).join("")}</div>`;
    return `<h2 class="h2">OBS の準備</h2><p class="muted">OBS には、番組ごとに発行される「OBS用URL」と、VTube Studio のキャプチャを重ねます。</p>
       <ol class="howto">
        <li><b>ブラウザソース</b>を追加し、番組の「OBS用URL」を貼る（幅 1920・高さ 1080）。1本のURLで、本番卓からすべてのシーンが切り替わります</li>
        <li>その<b>上</b>に VTube Studio のキャプチャ（「ゲームキャプチャ」で「透過を許可」をオン、または Spout2 プラグイン）を置く。立ち絵の場所を「VTube Studio のモデル」にしたシーンでは、ここにモデルが映ります</li>
        <li>ゲーム実況では、ゲームのキャプチャをブラウザソースの<b>下</b>に置く。ゲーム枠の中は透明になっています</li>
        <li>配信中は「本番卓」でシーンを切り替える（数字キー 1〜5、スマホからも操作できます）</li>
       </ol>
       <div class="tipbox">${I("check")}<div>OBS用URLは番組をつくると発行されます。最後に最初の番組をつくりましょう。</div></div>`;
  }
  SCREENS.setup = () => {
    const i = setupStep();
    const [key] = SETUP[i];
    const last = i === SETUP.length - 1;
    return (
      nav("setup") +
      `<main class="main pad">${phead("はじめに一度だけ", "セットアップ", `<button class="btn sm ghost" onclick="V2.setupLater()">あとで設定する</button>`)}
  <div class="setup">
   <ol class="ssteps">${SETUP.map(([k, l], j) => `<li class="${j === i ? "on" : ""} ${j < i || setupDone() ? "done" : ""}" onclick="V2.setupGo(${j})"><span class="n">${j < i || setupDone() ? I("check") : j + 1}</span>${esc(l)}</li>`).join("")}</ol>
   <section class="card sbox"><div class="col" style="gap:14px">${setupBody(key)}</div>
    <div class="row snav"><span class="muted" style="font-weight:700">${i + 1} / ${SETUP.length}</span><span class="spacer"></span>${i ? `<button class="btn sm ghost" onclick="V2.setupGo(${i - 1})">${I("back")}戻る</button>` : ""}
     ${last ? `<a class="btn" href="#/" onclick="V2.setupFinish()">ホームへ</a><a class="btn shu" href="#/new" onclick="V2.setupFinish()">${I("plus")}最初の番組をつくる</a>` : `<button class="btn shu" onclick="V2.setupGo(${i + 1})">次へ${I("arrow")}</button>`}</div>
   </section>
  </div></main>`
    );
  };

  // ---------- own parts (マイパーツ) ----------
  // Pictures, looping videos and widget URLs the streamer already has
  // (self-made or commissioned). Kept in the brand kit, placed per scene.
  const partIcon = (k) => ({ image: "🖼", video: "🎞", embed: "🧩" })[k];
  const partThumb = (p) =>
    p.kind === "image" ? `<img src="${esc(p.src)}" alt="">` : p.kind === "video" ? `<video src="${esc(p.src)}" muted loop autoplay playsinline></video>` : `<span>🧩</span>`;
  function myPartsCard() {
    const list = S.brand.parts || [];
    return `<section class="card col myparts" data-tour="myparts">${chead("マイパーツ", "自作・外注した素材やウィジェットを、どの番組のシーンにも置けます。")}
     <div class="col" style="gap:6px"><label class="btn sm ai" style="align-self:flex-start">${I("up")}画像・動画をアップロード<input type="file" accept="image/png,image/jpeg,image/gif,image/webp,video/webm,video/mp4" hidden onchange="V2.partUpload(this.files[0]);this.value=''"></label>
      <p class="hint">透過PNG・GIF・WebP（10MBまで）、WebM・MP4 動画（30MBまで、音なしでループ）</p></div>
     <div class="col" style="gap:8px"><input class="field" id="partUrl" placeholder="ウィジェットのURL（わんコメ・StreamElements などのOBS用URL）"><div class="row" style="gap:8px"><input class="field" id="partUrlName" style="flex:1" maxlength="30" placeholder="名前（例：コメント欄）"><button class="btn" onclick="V2.partAddUrl()">${I("plus")}URLを追加</button></div></div>
     ${list.length ? `<div class="plist">${list.map((p) => `<div class="pitem"><div class="pthumb">${partThumb(p)}</div><div class="col" style="gap:4px;min-width:0;flex:1"><input class="field sm" value="${esc(p.name)}" maxlength="30" onchange="V2.partRename('${p.id}',this.value)"><span class="muted" style="font-size:11.5px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${partIcon(p.kind)} ${esc(M.PART_KINDS[p.kind])}${p.kind === "embed" ? "・" + esc(p.src) : ""}</span>${p.auto ? `<span class="autotag">いつも置く：${esc(autoScenes(p))}</span>` : ""}</div><button class="btn sm ghost" title="削除" onclick="V2.partDel('${p.id}')">${I("trash")}</button></div>`).join("")}</div>` : `<div class="empty">まだありません。追加したパーツは、スタジオの「マイパーツ」から各シーンに置けます。</div>`}
     ${list.some((p) => p.auto) && S.shows.length ? `<div class="row wrap" style="gap:8px"><button class="btn sm" onclick="V2.partAutoAll()">${I("plus")}「いつも置く」パーツを今ある番組にも置く</button><span class="muted" style="font-size:12px">すでに置いてあるシーンはそのままです</span></div>` : ""}
     <span class="muted" style="font-size:12px">${list.length} / ${M.MAX_PARTS}・一度登録すれば、どの番組でも使えます。スタジオで置いた後「いつも置く」にすると、新しく作る番組にも同じ位置で自動で入ります。</span></section>`;
  }
  // Studio panel: which own parts appear in this scene, and in front/behind.
  function scenePartsPanel(sc) {
    const list = S.brand.parts || [];
    if (!list.length) return `<div class="col"><h3>マイパーツ</h3><p class="muted" style="margin:0;line-height:1.7">自作・外注した素材（コメント欄、枠、ロゴ、動く素材など）は<a href="#/brand">ブランドキット</a>の「マイパーツ」に登録すると、ここからシーンに置けます。</p></div>`;
    return `<div class="col" data-tour="sceneparts"><h3>マイパーツ</h3><div class="col" style="gap:8px">${list
      .map((p) => {
        const x = (sc.extras || []).find((e) => e.id === p.id);
        return `<div class="part col" style="align-items:stretch;gap:8px"><label class="row" style="gap:10px"><input type="checkbox" ${x ? "checked" : ""} onchange="V2.extra('${p.id}',this.checked)"><b style="flex:1">${partIcon(p.kind)} ${esc(p.name)}</b></label>
         ${x ? `<div class="row wrap" style="gap:6px"><div class="seg"><button class="${x.layer === "back" ? "" : "on"}" onclick="V2.extraLayer('${p.id}','front')">前面</button><button class="${x.layer === "back" ? "on" : ""}" onclick="V2.extraLayer('${p.id}','back')">背面</button></div>${p.kind === "embed" ? `<button class="btn sm" onclick="V2.extraAsComments('${p.id}')">標準のコメント欄と入れ替える</button>` : ""}</div>
         ${autoRow(p, sc)}` : ""}</div>`;
      })
      .join("")}</div><span class="muted" style="font-size:12px;line-height:1.6">位置と大きさは「こだわり」でドラッグして調整できます。</span></div>`;
  }
  // What "いつもの置き方" would record for this part in this scene right now.
  function autoNow(p, sc) {
    const s = cur();
    const x = (sc.extras || []).find((e) => e.id === p.id);
    const b = M.slotsFor(s, sc)["x_" + p.id];
    return { layer: x?.layer === "back" ? "back" : "front", box: { x: b.x, y: b.y, w: b.w, h: b.h }, ...(sc.parts?.comments === false && p.kind === "embed" ? { asComments: true } : {}) };
  }
  function autoRow(p, sc) {
    const a = p.auto?.[sc.key];
    const label = M.SCENES[sc.key].label;
    const stale = a && JSON.stringify(a) !== JSON.stringify(autoNow(p, sc));
    return `<label class="row autorow" style="gap:8px"><input type="checkbox" ${a ? "checked" : ""} onchange="V2.partAuto('${p.id}',this.checked)"><span style="flex:1">いつも置く（新しい番組の「${esc(label)}」にもこの位置で）</span></label>
      ${stale ? `<button class="btn sm ghost" onclick="V2.partAuto('${p.id}',true)">いまの位置・大きさで記憶し直す</button>` : ""}`;
  }
  const autoScenes = (p) => M.SCENE_ORDER.filter((k) => p.auto?.[k]).map((k) => M.SCENES[k].label).join("・");
  const slotName = (n) => (n.startsWith("x_") ? (S.brand.parts || []).find((p) => "x_" + p.id === n)?.name || "マイパーツ" : M.SLOTS[n]);

  // ---------- shared page pieces ----------
  // Page title row: same spacing on every screen.
  const phead = (eyebrow, title, right = "") =>
    `<header class="phead"><div>${eyebrow ? `<div class="eyebrow">${eyebrow}</div>` : ""}<h1 class="h1">${title}</h1></div><span class="spacer"></span>${right}</header>`;
  // Card title row: title, one line of help, optional action on the right.
  const chead = (title, desc = "", action = "") => `<div class="chead"><div><h3>${title}</h3>${desc ? `<p>${desc}</p>` : ""}</div>${action}</div>`;
  const COLOR_KEYS = [["main", "メイン"], ["accent", "アクセント"], ["sub", "サブ"], ["night", "背景"]];
  // Brand colours: buttons that open the paint-app picker (not the OS one).
  const colorFields = () =>
    `<div class="sw">${COLOR_KEYS.map(([k, l]) => `<div class="col" style="gap:6px"><span class="lbl" style="margin:0">${l}</span><button type="button" class="swbtn" id="sw-${k}" onclick="V2.pickColor('${k}',this)"><i style="background:${S.brand.colors[k]}"></i><span class="num">${S.brand.colors[k]}</span></button></div>`).join("")}</div>`;
  // Font choice: a list that shows each font in its own face.
  const fontField = (k, label) => {
    const f = M.FONTS[S.brand.fonts[k]] || M.FONTS.notoSans;
    return `<div><span class="lbl">${label}</span><button type="button" class="field dd" onclick="V2.fontOpen('${k}',this)" style="font-family:${esc(f.css)}"><span>${esc(f.label)}</span></button></div>`;
  };

  const renderPreviews = () => renderSoon(60);
  // Font list popover: every font drawn in its own face; hovering previews it
  // on the whole page, clicking keeps it, leaving or Esc puts the old one back.
  let fontPop = null;
  function fontMenu(k, btn) {
    if (fontPop) return fontPop.close(false);
    if (!document.getElementById("allFonts")) {
      const l = document.createElement("link");
      l.id = "allFonts";
      l.rel = "stylesheet";
      l.href = "https://fonts.googleapis.com/css2?" + Object.values(M.FONTS).map((f) => "family=" + f.google).join("&") + "&display=swap";
      document.head.append(l);
    }
    const original = S.brand.fonts[k];
    const pop = document.createElement("div");
    pop.className = "ddpop";
    pop.setAttribute("role", "listbox");
    pop.innerHTML = Object.entries(M.FONTS)
      .map(([f, v]) => `<button type="button" role="option" data-f="${f}" class="${f === original ? "on" : ""}" style="font-family:${esc(v.css)}"><b>${esc(v.label.replace(/（.*$/, ""))}</b><span>${esc((v.label.match(/（(.*)）/) || [])[1] || "")}</span><em>配信 はじまるよ 123</em></button>`)
      .join("");
    document.body.append(pop);
    const r = btn.getBoundingClientRect();
    pop.style.minWidth = Math.max(260, r.width) + "px";
    const h = pop.offsetHeight;
    pop.style.left = Math.min(r.left, innerWidth - pop.offsetWidth - 8) + "px";
    pop.style.top = (r.bottom + 6 + h > innerHeight - 8 ? Math.max(8, r.top - h - 6) : r.bottom + 6) + "px";
    const apply = (f) => {
      if (S.brand.fonts[k] === f) return;
      S.brand.fonts[k] = f;
      loadBrandFonts();
      renderPreviews();
    };
    const close = (keep) => {
      pop.remove();
      document.removeEventListener("pointerdown", outside, true);
      document.removeEventListener("keydown", keys, true);
      fontPop = null;
      if (!keep) apply(original);
      else if (S.brand.fonts[k] !== original) saveBrand();
      render();
    };
    const outside = (e) => !pop.contains(e.target) && close(false);
    const keys = (e) => {
      if (e.key === "Escape") {
        e.stopPropagation();
        close(false);
      }
    };
    pop.addEventListener("mouseover", (e) => {
      const b = e.target.closest("button[data-f]");
      if (b) apply(b.dataset.f);
    });
    pop.addEventListener("mouseleave", () => apply(original));
    pop.addEventListener("click", (e) => {
      const b = e.target.closest("button[data-f]");
      if (!b) return;
      apply(b.dataset.f);
      close(true);
    });
    setTimeout(() => {
      document.addEventListener("pointerdown", outside, true);
      document.addEventListener("keydown", keys, true);
    });
    fontPop = { close };
  }

  // ---------- backgrounds ----------
  function bgSave(t, bg) {
    if (t === "brand") {
      S.brand.bg = M.normalizeBg(bg);
      saveBrand();
    } else {
      const s = cur();
      sceneOf(s, S.ui.scene).bg = M.normalizeBg(bg);
      saveShow(s);
    }
    render();
  }
  // target "brand" = いつもの背景 (all shows), "scene" = this scene only.
  const bgTarget = (t) => (t === "brand" ? S.brand : sceneOf(cur(), S.ui.scene));
  const bgTile = (style, cls, label, on, click, inner = "") =>
    `<button type="button" class="bgtile ${on ? "on" : ""}" onclick="${click}" title="${esc(label)}"><span class="bgmini"><span class="bgx ${cls}" style="${style}">${inner}</span></span><b>${esc(label)}</b></button>`;
  function bgPicker(t) {
    const tgt = bgTarget(t);
    if (!tgt) return "";
    const own = tgt.bg;
    const cur_ = own || (t === "scene" ? null : M.DEFAULT_BG);
    const vars = R.vars(S.brand);
    const tpls = Object.entries(M.BG_TEMPLATES)
      .map(([k, v]) => bgTile(vars, "bg-" + k, v.label, cur_?.kind === "tpl" && cur_.tpl === k, `V2.bgTpl('${t}','${k}')`))
      .join("");
    const media = (S.brand.parts || []).filter((p) => p.kind !== "embed");
    const mine = media
      .map((p) =>
        bgTile(vars, "", p.name, cur_?.kind === "part" && cur_.id === p.id, `V2.bgPart('${t}','${p.id}')`, p.kind === "video" ? `<video src="${esc(p.src)}" muted loop autoplay playsinline></video>` : `<span class="bgimg" style="background-image:url('${esc(p.src)}')"></span>`),
      )
      .join("");
    const isColor = cur_?.kind === "color";
    const col = isColor ? cur_ : { c1: S.brand.colors.night, c2: S.brand.colors.sub, angle: 160 };
    return `<div class="col bgpick" style="gap:12px">
     ${t === "scene" ? `<div class="seg"><button class="${own ? "" : "on"}" onclick="V2.bgInherit()">いつもの背景（ブランドキット）</button><button class="${own ? "on" : ""}" onclick="V2.bgTpl('scene','${M.bgFor(S.brand, null).kind === "tpl" ? M.bgFor(S.brand, null).tpl : "brand"}')">このシーンだけ変える</button></div>` : ""}
     ${t === "scene" && !own ? "" : `<div><span class="lbl">テンプレート（ブランドカラーで色がつきます）</span><div class="bgtiles">${tpls}</div></div>
     <div><span class="lbl">自分の画像・動画</span><div class="bgtiles">${mine}<label class="bgtile add" title="画像・動画をアップロード"><span class="bgmini">${I("up")}</span><b>アップロード</b><input type="file" accept="image/png,image/jpeg,image/gif,image/webp,video/webm,video/mp4" hidden onchange="V2.bgUpload('${t}',this.files[0]);this.value=''"></label></div>
      ${cur_?.kind === "part" ? `<label class="row" style="gap:10px;margin-top:10px"><span class="muted" style="white-space:nowrap">暗くする</span><input type="range" min="0" max="80" value="${cur_.dim || 0}" style="flex:1" oninput="this.nextElementSibling.textContent=this.value+'%'" onchange="V2.bgDim('${t}',Number(this.value))"><span class="num muted" style="width:40px;text-align:right">${cur_.dim || 0}%</span></label>` : `<p class="hint" style="margin-top:6px">アップロードした背景はマイパーツにも入り、どの番組でも使えます（1920×1080 がおすすめ）。</p>`}</div>
     <div><span class="lbl">単色・グラデーション</span><div class="row wrap" style="gap:8px">
      <button type="button" class="swbtn sm ${isColor ? "" : "off"}" id="bgc1-${t}" onclick="V2.bgColorPick('${t}','c1',this)"><i style="background:${col.c1}"></i><span class="num">${col.c1}</span></button>
      <button type="button" class="swbtn sm ${isColor ? "" : "off"}" id="bgc2-${t}" onclick="V2.bgColorPick('${t}','c2',this)"><i style="background:${col.c2 || "transparent"}"></i><span class="num">${col.c2 || "単色"}</span></button>
      ${isColor ? "" : `<span class="hint">色を選ぶと単色・グラデーションに切り替わります</span>`}
      ${isColor && col.c2 ? `<div class="seg">${[[90, "→"], [180, "↓"], [135, "↘"], [45, "↗"]].map(([a, l]) => `<button class="${col.angle === a ? "on" : ""}" onclick="V2.bgAngle('${t}',${a})" title="${a}°">${l}</button>`).join("")}</div><button class="btn sm ghost" onclick="V2.bgSolid('${t}')">単色にする</button>` : ""}
     </div></div>`}
     ${t === "scene" ? `<div class="row wrap" style="gap:8px"><button class="btn sm" onclick="V2.bgAll()">${I("copy")}この背景を番組の全シーンに使う</button>${own ? `<button class="btn sm ghost" onclick="V2.bgToBrand()">いつもの背景にする</button>` : ""}</div>` : ""}
    </div>`;
  }

  // ---------- brand ----------
  SCREENS.brand = () => {
    const b = S.brand;
    const s = nextShow() || M.newShow({ kind: "song", title: "見本の番組", setlist: ["1曲目", "2曲目", "3曲目"] });
    return (
      nav("brand") +
      `<main class="main pad">${phead("すべての番組の「見た目の元」", "ブランドキット", `<span id="saved" class="muted" style="font-weight:700">変更はすぐ反映されます</span>`)}
  <div class="brand"><div class="col bset">
   <section class="card col" data-tour="chara">${chead("チャンネルと立ち絵", "待機・離席中・エンディングなどで、OBS にそのまま映ります。")}
    <label><span class="lbl">チャンネル名</span><input class="field" value="${esc(b.name)}" maxlength="40" oninput="V2.brand('name',this.value)"></label>
    <div class="media"><div class="vtsthumb">${b.character ? `<img src="${esc(b.character)}" alt="">` : "なし"}</div>
     <div class="col" style="gap:8px"><label class="btn sm">${I("up")}立ち絵をアップロード<input type="file" accept="image/png,image/jpeg,image/webp,image/gif" hidden onchange="V2.upload(this.files[0])"></label>
      <button class="btn sm" onclick="V2.brand('character','${M.SAMPLE_CHARA}')">見本の立ち絵を使う</button>
      ${b.character ? `<button class="btn sm ghost" onclick="V2.brand('character','')">立ち絵なし</button>` : ""}
      <p class="hint">背景を透過した PNG がおすすめです（10MBまで）。${b.character === M.SAMPLE_CHARA ? "<b>いまは見本の立ち絵です。配信ではご自分の立ち絵に替えてください。</b>" : ""}</p></div></div>
    <div class="avatarrow" id="avatarRow"><div class="avatarthumb ${b.avatar ? "own" : ""}" style="background-image:${b.avatar || b.character ? `url('${esc(b.avatar || b.character)}')` : "none"}"></div>
     <div class="col" style="gap:6px;min-width:0"><span class="lbl" style="margin:0">アイコン（左下に表示）</span><span class="hint">${b.avatar ? "アップロードした画像を使っています" : b.character ? "いまは立ち絵の顔のあたりを使っています" : "未設定です（立ち絵か、アイコン用の画像を選ぶと表示されます）"}。OBSには映りません。</span>
      <div class="row wrap" style="gap:8px"><label class="btn sm">${I("up")}アイコンを選ぶ<input type="file" accept="image/png,image/jpeg,image/webp,image/gif" hidden onchange="V2.avatarUpload(this.files[0]);this.value=''"></label>${b.avatar ? `<button class="btn sm ghost" onclick="V2.brand('avatar','')">立ち絵を使う</button>` : ""}</div></div></div>
   </section>
   <section class="card col" data-tour="vtsimg">${chead("VTube Studio のモデル", "「VTube Studio のモデル」を映すシーンで、スタジオと「本番の見え方」に薄く表示する目安です（OBSには映りません）。")}
    <label><span class="lbl">モデル名（メモ）</span><input class="field" value="${esc(b.vtsModel)}" maxlength="60" oninput="V2.brand('vtsModel',this.value)" placeholder="例：ゆきの_v2"></label>
    <div class="media"><div class="vtsthumb">${b.vtsImage ? `<img src="${esc(b.vtsImage)}" alt="">` : "未設定"}</div>
     <div class="col" style="gap:8px"><button class="btn sm ai" onclick="V2.vtsGrab()">${I("vts")}VTube Studio の画面から取り込む</button>
      <label class="btn sm">${I("up")}画像ファイルから<input type="file" accept="image/png,image/jpeg,image/webp" hidden onchange="V2.vtsUpload(this.files[0])"></label>
      ${b.vtsImage ? `<button class="btn sm ghost" onclick="V2.brand('vtsImage','')">${I("x")}消す</button>` : ""}
      <p class="hint">VTube Studio の背景を単色（グリーンバックなど）にしてから取り込むと、背景を自動で消して切り抜きます。</p></div></div>
   </section>
   <section class="card col">${chead("色", "4色で、すべての番組の見た目が決まります。")}
    ${colorFields()}
    <div class="row wrap" style="gap:8px"><button class="btn sm" onclick="V2.extract('character')" ${b.character ? "" : "disabled"}>${I("sparkle")}立ち絵から色を拾う</button><button class="btn sm" onclick="V2.extract('vts')" ${b.vtsImage ? "" : "disabled"}>${I("sparkle")}モデルから色を拾う</button></div>
    <div id="sugg" class="sugg"></div>
   </section>
   <section class="card col" data-tour="fonts">${chead("文字", "フォントは選ぶ前に、上にのせるだけでプレビューに反映されます。")}
    <div class="col" style="gap:12px">${fontField("head", "見出し")}${fontField("body", "本文")}${fontField("num", "数字")}</div>
    <div><span class="lbl">飾り</span><div class="row wrap" style="gap:8px">${Object.entries(M.MOTIFS).map(([k, l]) => `<button class="chip ${b.motif === k ? "on" : ""}" onclick="V2.brand('motif','${k}')">${l}</button>`).join("")}</div></div>
   </section>
   <section class="card col" data-tour="bg">${chead("背景", "すべての番組の「いつもの背景」です。シーンごとの変更はスタジオでできます。")}${bgPicker("brand")}</section>
   ${myPartsCard()}</div>
   <aside class="card col bprev">${chead("この見た目でできる画面", `「${esc(s.title)}」で表示中`)}
    <div class="grid2">${["wait", "main", "brb", "end"].map((k) => `<div class="col" style="gap:6px">${stage(s, k)}<b>${esc(sceneOf(s, k).label)}</b></div>`).join("")}</div></aside>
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
    const chips = (list, empty) => (list.length ? `<div class="row wrap" style="gap:6px">${list.map((h) => `<button class="chip ${live.expression === h.name ? "on" : ""}" onclick="V2.vtsHotkey(${js(h.id)},${js(h.name)})">${esc(h.name)}</button>`).join("")}</div>` : `<span class="lab">${empty}</span>`);
    let body = "";
    if (tab === "pos")
      body = `<div class="row" style="gap:6px;flex-wrap:wrap">${["left", "center", "right", "hidden"].map((k) => `<button class="chip" onclick="V2.vtsPreset('${k}')">${M.VTS_POS[k]}</button>`).join("")}<button class="chip" onclick="V2.vtsSceneNow()">シーンの設定に戻す</button></div>
       <div class="vtspad"><span></span><button class="chip" onclick="V2.vtsNudge(0,0.05)">↑</button><span></span><button class="chip" onclick="V2.vtsNudge(-0.05,0)">←</button><button class="chip" onclick="V2.vtsRead()">今の位置</button><button class="chip" onclick="V2.vtsNudge(0.05,0)">→</button><span></span><button class="chip" onclick="V2.vtsNudge(0,-0.05)">↓</button><span></span></div>
       <label class="vtsrow"><span>大きさ</span><input type="range" min="-100" max="100" value="${Math.round(p.size)}" onchange="V2.vtsSet({size:Number(this.value)})"><b class="num">${Math.round(p.size)}</b></label>
       <label class="vtsrow"><span>回転</span><input type="range" min="-180" max="180" value="${Math.round(p.rot)}" onchange="V2.vtsSet({rot:Number(this.value)})"><b class="num">${Math.round(p.rot)}°</b></label>
       <div class="row wrap" style="gap:6px"><button class="btn sm" onclick="V2.vtsSave()">この位置を「${esc(sc.label)}」に記録</button></div>
       <label class="row" style="gap:8px;margin-top:2px"><input type="checkbox" ${vts.auto ? "checked" : ""} onchange="V2.vtsAuto(this.checked)"><span class="lab" style="font-weight:700">シーンを切り替えたらモデルも動かす</span></label>`;
    if (tab === "face") body = `${chips(hk(FACE_TYPES), "表情のホットキーがありません")}${vts.expressions.length ? `<div class="lab" style="margin-top:4px">表情ファイル（オン・オフ）</div><div class="row wrap" style="gap:6px">${vts.expressions.map((x) => `<button class="chip ${x.active ? "on" : ""}" onclick="V2.vtsExpr(${js(x.file)},${!x.active})">${esc(x.name)}</button>`).join("")}</div>` : ""}${hk([], true).length ? `<div class="lab" style="margin-top:4px">そのほかのホットキー</div>${chips(hk([], true), "")}` : ""}`;
    if (tab === "model") body = vts.models.length ? `<div class="col" style="gap:6px">${vts.models.map((m) => `<button class="vtsitem ${m.modelLoaded ? "on" : ""}" onclick="V2.vtsModel(${js(m.modelID)})" ${m.modelLoaded ? "disabled" : ""}><b>${esc(m.modelName)}</b><span class="lab">${m.modelLoaded ? "表示中" : "切り替える"}</span></button>`).join("")}</div><span class="lab">切り替えは2秒に1回までです</span>` : `<span class="lab">モデルが見つかりません</span>`;
    if (tab === "bg") body = `${chips(hk(BG_TYPES), "背景のホットキーがありません。VTube Studio で「背景を変える」ホットキーを作ると、ここに並びます")}`;
    if (tab === "item")
      body = `<div class="lab">画面に出ているアイテム</div>${vts.items.length ? `<div class="col" style="gap:6px">${vts.items.map((it) => `<div class="vtsitem"><b>${esc(it.fileName)}</b><button class="btn sm" onclick="V2.vtsItemOff(${js(it.instanceID)})">消す</button></div>`).join("")}<button class="btn sm" onclick="V2.vtsItemOff('')">ぜんぶ消す</button></div>` : `<span class="lab">ありません</span>`}
       <div class="lab" style="margin-top:6px">出せるアイテム</div>${vts.itemFiles.length ? `<div class="row wrap" style="gap:6px">${vts.itemFiles.map((f) => `<button class="chip" onclick="V2.vtsItemOn(${js(f.fileName)})">${esc(f.fileName)}</button>`).join("")}</div>` : `<button class="btn sm" onclick="V2.vtsItemFiles()">アイテムの一覧を読み込む</button>`}`;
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
    // Changes made in the studio on another device (set list, notices...).
    source.addEventListener("v2show", (e) => {
      const d = JSON.parse(e.data);
      Object.assign(s, d.show);
      s.live = d.live;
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
      vts.ws.onclose = () => {
        if (vts.ok) toast("VTube Studio との接続が切れました。起動しなおしたら「VTS つなぐ」を押してください");
        vts.ok = false;
        render();
      };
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

  // ---------- first-visit tutorial (one per screen, replay from the nav) ----------
  // Steps point at real elements; a step whose element is missing or hidden
  // (other mode, phone width) is skipped, so tours never point at nothing.
  const TOURS = {
    home: [
      [null, "ホーム画面の見かた", "配信の「番組」をつくると、待機からエンディングまでの配信画面が一式そろいます。チャンネル・VTube Studio・色の設定は、左の「セットアップ」からいつでもまとめて見直せます。"],
      [".nav a[href='#/setup']", "セットアップ", "VTube Studio の接続、モデルと立ち絵、ブランドカラー、OBS の準備を順番に設定できます。"],
      [".hero", "次の配信", "いちばん近い番組です。並んでいるサムネイルが番組の段取り（シーン）で、クリックするとそのシーンをスタジオで編集できます。"],
      ['.hero button[onclick^="V2.copyUrl"]', "OBS用URL", "このURLをOBSの「ブラウザ」ソースに貼ります（幅1920・高さ1080）。1本のURLで、全シーンが本番卓から切り替わります。"],
      [".hero .btn.shu", "本番卓", "配信中はここを開いて、シーンの切り替えやお知らせを操作します。"],
      [".types", "新しい番組をつくる", "配信の種類を選ぶと、その種類に合った画面がまとめてできあがります。"],
      ['a.card[href="#/brand"]', "ブランドキット", "チャンネル名・立ち絵・色・フォントを決める場所です。ここを変えると、すべての番組の見た目が変わります。"],
      [".nav .help", "いつでも見直せます", "この「使い方」を押すと、いま開いている画面の案内をもう一度表示します。"],
    ],
    new: [
      [".kinds", "配信の種類", "雑談・歌枠・ゲーム実況など。種類によってシーンの配置やパーツ（セトリ、ゲーム枠など）が変わります。"],
      [".form .field", "番組の中身を入力", "タイトルや開始日時を入れると、待機画面のカウントダウンなどに自動で入ります。あとからスタジオでも変えられます。"],
      [".wiz .pv", "できあがりのプレビュー", "入力した内容で、各シーンがどう見えるかをその場で確認できます。"],
      [".form .btn.shu", "番組をつくる", "押すと番組ができて、スタジオで細かく仕上げられます。"],
    ],
    studio: [
      [".ros", "番組の進行", "シーンの一覧です。クリックで編集するシーンを選び、チェックを外したシーンは本番卓に出ません。"],
      [".mainstage, #canvas", "ステージ", "選んだシーンのプレビューです。破線の枠や「VTube Studio のモデル」の表示は編集用の目安で、OBSには映りません。"],
      [".layouts", "配置のパターン", "立ち絵の位置やゲーム画面の大きさなど、配置をワンクリックで変えられます。"],
      [".panel", "パーツと番組の中身", "このシーンに出すパーツを選び、セトリや次回の配信などの中身を入力します。"],
      ["[data-tour=chara]", "立ち絵の場所に映すもの", "「立ち絵の画像」はブランドキットの画像がそのままOBSに映ります。「VTube Studio のモデル」を選ぶと、OBSでキャプチャしたモデルが映り、スタジオの薄い立ち絵は位置の目安になります。"],
      [".vtscard", "VTube Studio の位置", "このシーンに切り替えたとき、モデルをどこに動かすか（左・中央・右・隠す）と大きさを決めます。本番卓で VTube Studio につなぐと自動で動きます。"],
      ["[data-tour=sceneparts]", "マイパーツを置く", "ブランドキットに登録した自作・外注のパーツを、このシーンに置けます。ウィジェットは標準のコメント欄と入れ替えることもできます。"],
      [".stop .seg", "かんたん／こだわり", "「こだわり」に切り替えると、パーツをドラッグして自由に配置できます。"],
      ["[data-tour=preview]", "本番の見え方", "OBSに実際に映る画面を、シーンの順番と切り替えの演出つきで確認できます。"],
    ],
    brand: [
      ["[data-tour=chara]", "チャンネルと立ち絵", "待機やエンディングなどに映す立ち絵の画像です。背景を透過したPNGがおすすめです。VTube Studio のモデルを映すシーンでは、位置の目安としてだけ使われます。"],
      ["[data-tour=vtsimg]", "VTube Studio のモデルの見た目", "VTube Studio の画面を一度取り込むと、スタジオの目安の立ち絵が実際のモデルの見た目になります。"],
      [".sw", "色", "メイン・アクセント・サブ・背景の4色で、すべての画面の色が決まります。「立ち絵から色を拾う」もできます。"],
      ["[data-tour=fonts]", "文字", "見出し・本文・数字のフォントを選びます。一覧で上にのせると、すぐプレビューに反映されます。"],
      ["[data-tour=bg]", "背景", "サイトのテンプレートや、自分の画像・動画、単色・グラデーションから選べます。ここで選んだ背景がすべての番組の基本になります。"],
      ["[data-tour=myparts]", "マイパーツ", "自作・外注したコメント欄や枠、ロゴ、動く素材、ウィジェットのURLを登録しておくと、スタジオからどのシーンにも置けます。"],
      [".bprev", "この見た目でできる画面", "変更はすぐここに反映され、保存も自動です。"],
    ],
    live: [
      [".pgm", "いま映っている画面", "OBSに出ている画面と同じものです。"],
      [".pvwbox", "次に出す画面", "次に映すシーンを確認できます。スペースキーか下のボタンで映します。"],
      [".scenesw", "シーンを切り替える", "クリックか数字キー1〜5ですぐ切り替わります。右クリックで「次に出す」に入れられます。"],
      ["#outs", "OBSの接続", "OBSのブラウザソースがつながっていると「出力中」になります。"],
      ["#vtsPill", "VTube Studio につなぐ", "このPCで VTube Studio の API を有効にしてから押すと、シーンの切り替えに合わせてモデルが動きます。"],
      ["#noticeIn", "お知らせ帯", "文字を入れて送ると、画面の下にお知らせが流れます。定型文は1タップで流せます。"],
    ],
  };
  const T = { name: null, steps: [], i: 0, el: null };
  const tourSeen = (n) => {
    try {
      return localStorage.getItem("ss.tour." + n) === "1";
    } catch {
      return true;
    }
  };
  function tourVisible(sel) {
    if (!sel) return null;
    for (const el of document.querySelectorAll(sel)) {
      const r = el.getBoundingClientRect();
      if (r.width > 0 && r.height > 0) return el;
    }
    return null;
  }
  function tourStart(name) {
    const all = TOURS[name];
    if (!all) return toast("この画面の案内はありません");
    tourEnd(false);
    T.name = name;
    // Steps with a target need it on screen; a screen with none of them
    // (e.g. "番組が見つかりません") gets no tour and stays unseen.
    T.steps = all.filter(([sel]) => !sel || tourVisible(sel));
    if (!T.steps.some(([sel]) => sel)) return (T.name = null);
    T.i = 0;
    T.el = document.createElement("div");
    T.el.id = "tour";
    T.el.innerHTML = `<div class="tspot"></div><div class="tcard"></div>`;
    document.body.append(T.el);
    tourDraw();
  }
  function tourEnd(mark = true) {
    if (mark && T.name)
      try {
        localStorage.setItem("ss.tour." + T.name, "1");
      } catch {}
    T.el?.remove();
    T.el = null;
    T.name = null;
  }
  function tourDraw() {
    if (!T.el) return;
    const [sel, title, text] = T.steps[T.i];
    const target = tourVisible(sel);
    const spot = T.el.querySelector(".tspot");
    const card = T.el.querySelector(".tcard");
    const last = T.i === T.steps.length - 1;
    card.innerHTML = `<div class="row"><span class="tnum">${T.i + 1} / ${T.steps.length}</span><span class="spacer"></span><button class="tskip" onclick="V2.tourEnd()">スキップ</button></div><h3>${esc(title)}</h3><p>${esc(text)}</p>
      <div class="row"><span class="spacer"></span>${T.i ? `<button class="btn sm ghost" onclick="V2.tourStep(-1)">戻る</button>` : ""}<button class="btn sm shu" onclick="V2.tourStep(1)">${last ? "はじめる" : "次へ"}</button></div>`;
    if (!target) {
      spot.style.cssText = `left:50%;top:45%;width:0;height:0`;
      card.style.cssText = `left:50%;top:45%;transform:translate(-50%,-50%)`;
      return;
    }
    target.scrollIntoView({ block: "nearest" });
    const r = target.getBoundingClientRect();
    const pad = 6;
    spot.style.cssText = `left:${r.left - pad}px;top:${r.top - pad}px;width:${r.width + pad * 2}px;height:${r.height + pad * 2}px`;
    const cw = Math.min(340, innerWidth - 24), ch = card.offsetHeight || 180;
    let x, y;
    if (innerWidth - r.right > cw + 24) (x = r.right + 16), (y = r.top);
    else if (r.left > cw + 24) (x = r.left - cw - 16), (y = r.top);
    else (x = r.left + r.width / 2 - cw / 2), (y = innerHeight - r.bottom > ch + 24 ? r.bottom + 16 : r.top - ch - 16);
    x = Math.max(12, Math.min(innerWidth - cw - 12, x));
    y = Math.max(12, Math.min(innerHeight - ch - 12, y));
    card.style.cssText = `left:${x}px;top:${y}px;width:${cw}px`;
  }
  function tourAuto() {
    const name = route().name;
    if (T.el) return tourDraw();
    if (TOURS[name] && !tourSeen(name) && !PV.el) setTimeout(() => route().name === name && !T.el && tourStart(name), 500);
  }
  addEventListener("resize", () => T.el && tourDraw());

  // ---------- VTube Studio model snapshot ----------
  // The VTube Studio API exposes no model image, so the user shares the VTS
  // window once (getDisplayMedia) and we keep one cut-out frame of it.
  async function uploadBlob(blob, name) {
    const fd = new FormData();
    fd.append("image", blob, name);
    const r = await fetch("/api/images", { method: "POST", body: fd });
    const d = await r.json().catch(() => ({}));
    if (r.status === 413) throw new Error("ファイルが大きすぎます（画像は10MB・動画は30MBまで）");
    if (!r.ok) throw new Error(d.error || "アップロードできませんでした");
    return d.url;
  }
  // 立ち絵 / model picture: still images only (a video would not show there).
  async function uploadImage(file) {
    if (/^video\//.test(file.type) || /\.(mp4|webm|mov)$/i.test(file.name)) throw new Error("ここには画像（PNG / JPEG / GIF / WebP）を選んでください。動画はマイパーツに登録できます");
    const url = await uploadBlob(file, file.name);
    if (!/\.(png|jpg|gif|webp)$/.test(url)) throw new Error("画像として読み込めませんでした。PNG か JPEG を選んでください");
    return url;
  }
  async function grabFrame() {
    if (!navigator.mediaDevices?.getDisplayMedia) throw new Error("このブラウザは画面の取り込みに対応していません（PCの Chrome / Edge で開いてください）");
    const stream = await navigator.mediaDevices.getDisplayMedia({ video: { frameRate: 5 }, audio: false });
    try {
      const v = document.createElement("video");
      v.muted = true;
      v.srcObject = stream;
      await v.play();
      await new Promise((r) => setTimeout(r, 400));
      const c = document.createElement("canvas");
      c.width = v.videoWidth;
      c.height = v.videoHeight;
      c.getContext("2d").drawImage(v, 0, 0);
      return c;
    } finally {
      stream.getTracks().forEach((t) => t.stop());
    }
  }
  // Removes a single-colour background by flood fill from the edges (so the
  // same colour inside the model survives), then crops to the model.
  function cutOut(src) {
    const scale = Math.min(1, 1400 / src.height);
    const W = Math.round(src.width * scale), H = Math.round(src.height * scale);
    const c = document.createElement("canvas");
    c.width = W;
    c.height = H;
    const g = c.getContext("2d", { willReadFrequently: true });
    g.drawImage(src, 0, 0, W, H);
    const img = g.getImageData(0, 0, W, H), d = img.data;
    const at = (x, y) => (y * W + x) * 4;
    const corners = [at(2, 2), at(W - 3, 2), at(2, H - 3), at(W - 3, H - 3)].map((i) => [d[i], d[i + 1], d[i + 2]]);
    const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
    const bg = corners[0];
    if (corners.some((k) => dist(k, bg) > 40)) return { canvas: c, keyed: false };
    const seen = new Uint8Array(W * H), stack = [];
    for (let x = 0; x < W; x++) stack.push(x, (H - 1) * W + x);
    for (let y = 0; y < H; y++) stack.push(y * W, y * W + W - 1);
    while (stack.length) {
      const p = stack.pop();
      if (seen[p]) continue;
      seen[p] = 1;
      const i = p * 4;
      if (dist([d[i], d[i + 1], d[i + 2]], bg) > 70) continue;
      d[i + 3] = 0;
      const x = p % W, y = (p / W) | 0;
      if (x > 0) stack.push(p - 1);
      if (x < W - 1) stack.push(p + 1);
      if (y > 0) stack.push(p - W);
      if (y < H - 1) stack.push(p + W);
    }
    // Soften the edge: semi-transparent fringe and no background-colour spill.
    const top = bg.indexOf(Math.max(...bg));
    for (let y = 0; y < H; y++)
      for (let x = 0; x < W; x++) {
        const i = at(x, y);
        if (!d[i + 3]) continue;
        const k = dist([d[i], d[i + 1], d[i + 2]], bg);
        if (k >= 160) continue;
        // Pockets of background enclosed by hair etc. and antialiased edges.
        d[i + 3] = Math.min(d[i + 3], Math.round((255 * Math.max(0, k - 70)) / 90));
        const o = [0, 1, 2].filter((j) => j !== top).map((j) => d[i + j]);
        d[i + top] = Math.min(d[i + top], Math.max(...o));
      }
    let x0 = W, y0 = H, x1 = -1, y1 = -1;
    for (let y = 0; y < H; y++)
      for (let x = 0; x < W; x++)
        if (d[at(x, y) + 3]) (x0 = Math.min(x0, x)), (x1 = Math.max(x1, x)), (y0 = Math.min(y0, y)), (y1 = Math.max(y1, y));
    g.putImageData(img, 0, 0);
    if (x1 < 0) return { canvas: c, keyed: false };
    const m = 8;
    (x0 = Math.max(0, x0 - m)), (y0 = Math.max(0, y0 - m)), (x1 = Math.min(W - 1, x1 + m)), (y1 = Math.min(H - 1, y1 + m));
    const out = document.createElement("canvas");
    out.width = x1 - x0 + 1;
    out.height = y1 - y0 + 1;
    out.getContext("2d").drawImage(c, x0, y0, out.width, out.height, 0, 0, out.width, out.height);
    return { canvas: out, keyed: true };
  }
  function grabDialog(raw, cut) {
    const el = document.createElement("div");
    el.id = "pv";
    el.innerHTML = `<div class="pvbox" style="width:min(720px,100%)"><div><div class="eyebrow">VTube Studio のモデルを取り込む</div><b style="font:800 20px 'Shippori Mincho B1'">${cut.keyed ? "背景を消して切り抜きました" : "背景を自動で消せませんでした"}</b></div>
      <div class="grabprev"><img src="${(cut.keyed ? cut.canvas : raw).toDataURL("image/png")}" alt="取り込んだモデル"></div>
      ${cut.keyed ? "" : `<p class="muted" style="margin:0;line-height:1.7">四隅の色がそろっていないため、そのままの画像で使います。VTube Studio の背景を単色（グリーンバックなど）にして「撮り直す」と、きれいに切り抜けます。</p>`}
      <div class="row"><span class="spacer"></span><button class="btn sm ghost" data-a="cancel">やめる</button><button class="btn sm" data-a="retry">撮り直す</button><button class="btn sm shu" data-a="use">${I("check")}これを使う</button></div></div>`;
    document.body.append(el);
    return new Promise((res) => el.addEventListener("click", (e) => {
      const a = e.target.closest("[data-a]")?.dataset.a;
      if (a) el.remove(), res(a);
    }));
  }
  async function vtsGrab() {
    try {
      for (;;) {
        const raw = await grabFrame();
        const cut = cutOut(raw);
        const a = await grabDialog(raw, cut);
        if (a === "cancel") return;
        if (a === "retry") continue;
        const canvas = cut.keyed ? cut.canvas : raw;
        const blob = await new Promise((r) => canvas.toBlob(r, cut.keyed ? "image/png" : "image/jpeg", 0.9));
        S.brand.vtsImage = await uploadBlob(blob, cut.keyed ? "vts.png" : "vts.jpg");
        saveBrand();
        render();
        return toast("VTube Studio のモデルを取り込みました");
      }
    } catch (e) {
      if (e?.name !== "NotAllowedError") toast(e.message || "取り込めませんでした");
    }
  }

  // ---------- 本番の見え方 (what OBS will show, scene by scene) ----------
  // Uses the OBS renderer (preview off), so guides like the VTube Studio box
  // disappear exactly as they do in the output.
  const PV = { el: null, key: null, timer: null, tick: null, show: null, model: true };
  function pvFit() {
    if (!PV.el) return;
    const box = PV.el.querySelector(".pvstage");
    PV.el.querySelector(".pvwrap").style.transform = `scale(${box.clientWidth / 1920})`;
  }
  function pvDraw(key, animate) {
    const s = PV.show;
    const sc = sceneOf(s, key);
    const html = R.html(s, S.brand, { ...M.defaultLive(), scene: key }, key, {});
    const wrap = PV.el.querySelector(".pvwrap");
    const layer = document.createElement("div");
    layer.className = "pvlayer";
    layer.innerHTML = html;
    // Stand-in for the VTube Studio capture OBS puts on top (not in the URL).
    const slot = M.slotsFor(s, sc).chara;
    if (PV.model && slot && sc.chara === "vts" && sc.vts !== "hidden" && (S.brand.vtsImage || S.brand.character))
      layer.firstElementChild.insertAdjacentHTML("beforeend", `<div class="pvmodel" style="left:${slot.x}px;top:${slot.y}px;width:${slot.w}px;height:${slot.h}px;background-image:url('${esc(S.brand.vtsImage || S.brand.character)}')"><span>VTube Studio のモデル（${S.brand.vtsImage ? "取り込んだ画像" : "イメージ"}）</span></div>`);
    if (animate && sc.transition !== "cut") {
      layer.classList.add(`in-${sc.transition}`);
      wrap.append(layer);
      setTimeout(() => [...wrap.children].forEach((c) => c !== layer && c.remove()), 700);
    } else wrap.replaceChildren(layer);
    PV.key = key;
    const vtsNote = sc.parts.chara !== false && sc.chara === "vts" && M.slotsFor(s, sc).chara;
    PV.el.querySelector(".pvnote").innerHTML = [
      vtsNote ? (sc.vts === "hidden" ? `🎥 このシーンでは VTube Studio のモデルを隠します。` : `🎥 立ち絵の場所には、OBSで重ねた VTube Studio のモデルが映ります（位置：${esc(M.VTS_POS[sc.vts])}）。重ねて表示しているのはイメージで、OBS用URLには含まれません。`) : sc.parts.chara !== false && M.slotsFor(s, sc).chara ? "🖼 立ち絵の画像がそのまま映ります。" : "",
      M.slotsFor(s, sc).frame ? "🎮 枠の中は透明です。OBSでゲーム画面を下に重ねてください。" : "",
      M.slotsFor(s, sc).comments ? "💬 標準のコメント欄はOBSには映りません。わんコメなどのウィジェットをマイパーツに登録し、スタジオの「標準のコメント欄と入れ替える」で置いてください。" : "",
      `切り替えの演出：${esc(M.TRANSITIONS[sc.transition])}`,
    ].filter(Boolean).map((t) => `<span>${t}</span>`).join("");
    for (const b of PV.el.querySelectorAll(".pvscenes button")) b.classList.toggle("on", b.dataset.k === key);
  }
  function pvStop() {
    clearInterval(PV.timer);
    PV.timer = null;
    const b = PV.el?.querySelector(".pvplay");
    if (b) b.innerHTML = `${I("play")}通しで再生`;
  }
  function pvClose() {
    if (!PV.el) return;
    pvStop();
    clearInterval(PV.tick);
    PV.el.remove();
    PV.el = null;
  }
  function openPreview() {
    const s = cur();
    if (!s) return;
    pvClose();
    PV.show = s;
    const list = onScenes(s);
    const el = document.createElement("div");
    el.id = "pv";
    el.innerHTML = `<div class="pvbox"><div class="row"><div><div class="eyebrow">本番の見え方</div><b style="font:800 20px 'Shippori Mincho B1'">OBSに映る画面をシーンの順に確認できます</b></div><span class="spacer"></span><label class="row" style="gap:6px;font-weight:700;font-size:12.5px"><input type="checkbox" ${PV.model ? "checked" : ""} onchange="V2.pvModel(this.checked)">VTube Studio のモデルを重ねて表示</label><button class="btn sm pvplay" onclick="V2.pvPlay()">${I("play")}通しで再生</button><button class="btn sm ghost" onclick="V2.pvClose()" title="閉じる（Esc）">${I("x")}閉じる</button></div>
      <div class="pvstage"><div class="pvwrap"></div></div>
      <div class="pvscenes">${list.map((x, i) => `<button data-k="${x.key}" onclick="V2.pvGo('${x.key}')"><span class="num">${i + 1}</span>${esc(x.label)}<span class="muted">${esc(M.TRANSITIONS[x.transition])}</span></button>`).join("")}</div>
      <div class="pvnote"></div></div>`;
    el.addEventListener("click", (e) => e.target === el && pvClose());
    document.body.append(el);
    PV.el = el;
    pvFit();
    pvDraw(sceneOf(s, S.ui.scene)?.on ? S.ui.scene : list[0].key, false);
    PV.tick = setInterval(() => PV.el?.querySelectorAll("[data-countdown]").forEach((n) => (n.textContent = R.countdown(n.dataset.countdown))), 1000);
  }
  addEventListener("resize", pvFit);
  addEventListener("keydown", (e) => e.key === "Escape" && (T.el ? tourEnd(true) : PV.el && pvClose()));

  // ---------- actions (called from markup) ----------
  window.V2 = {
    async partUpload(file) {
      if (!file) return;
      if ((S.brand.parts || []).length >= M.MAX_PARTS) return toast(`マイパーツは${M.MAX_PARTS}個までです`);
      try {
        const url = await uploadBlob(file, file.name);
        const kind = /\.(webm|mp4)$/.test(url) ? "video" : "image";
        S.brand.parts = [...(S.brand.parts || []), { id: "p" + crypto.randomUUID().slice(0, 8), kind, src: url, name: file.name.replace(/\.[^.]+$/, "").slice(0, 30) }];
        saveBrand();
        render();
        toast("マイパーツに追加しました");
      } catch (e) {
        toast(e.message);
      }
    },
    partAddUrl() {
      const url = M.httpsUrl(document.getElementById("partUrl")?.value.trim() || "");
      if (!url) return toast("https:// で始まるURLを入れてください");
      if ((S.brand.parts || []).length >= M.MAX_PARTS) return toast(`マイパーツは${M.MAX_PARTS}個までです`);
      const name = document.getElementById("partUrlName")?.value.trim() || "ウィジェット";
      S.brand.parts = [...(S.brand.parts || []), { id: "p" + crypto.randomUUID().slice(0, 8), kind: "embed", src: url, name: name.slice(0, 30) }];
      saveBrand();
      render();
      toast("マイパーツに追加しました");
    },
    partRename(id, name) {
      const p = (S.brand.parts || []).find((x) => x.id === id);
      if (!p) return;
      p.name = name.trim().slice(0, 30) || M.PART_KINDS[p.kind];
      saveBrand();
      render();
    },
    partDel(id) {
      if (!confirm("このパーツを削除しますか？置いてあるシーンからも外れます")) return;
      S.brand.parts = (S.brand.parts || []).filter((x) => x.id !== id);
      if (S.brand.bg?.kind === "part" && S.brand.bg.id === id) S.brand.bg = null;
      saveBrand();
      for (const sh of S.shows) {
        let changed = false;
        for (const sc of sh.scenes) {
          if (sc.bg?.kind === "part" && sc.bg.id === id) {
            sc.bg = null;
            changed = true;
          }
          if ((sc.extras || []).some((e) => e.id === id)) {
            sc.extras = sc.extras.filter((e) => e.id !== id);
            delete sc.custom["x_" + id];
            changed = true;
          }
        }
        if (changed) saveShow(sh, true);
      }
      render();
    },
    extra(id, on) {
      const s = cur();
      const sc = sceneOf(s, S.ui.scene);
      sc.extras = (sc.extras || []).filter((e) => e.id !== id);
      if (on) sc.extras.push({ id, layer: "front" });
      else delete sc.custom["x_" + id];
      saveShow(s);
      render();
    },
    // Remember (or forget) how this part sits in the current scene, so new
    // shows get it automatically.
    partAuto(id, on) {
      const p = (S.brand.parts || []).find((x) => x.id === id);
      const s = cur();
      if (!p || !s) return;
      const sc = sceneOf(s, S.ui.scene);
      const auto = { ...(p.auto || {}) };
      if (on) auto[sc.key] = autoNow(p, sc);
      else delete auto[sc.key];
      if (Object.keys(auto).length) p.auto = auto;
      else delete p.auto;
      saveBrand();
      render();
      toast(on ? `新しい番組の「${M.SCENES[sc.key].label}」にも自動で置きます` : "自動で置くのをやめました");
    },
    partAutoAll() {
      let n = 0;
      for (const sh of S.shows) {
        const k = M.applyAutoParts(sh, S.brand.parts);
        if (k) {
          n += k;
          saveShow(sh, true);
        }
      }
      render();
      toast(n ? `${n}か所に置きました` : "追加するところはありませんでした");
    },
    extraLayer(id, layer) {
      const s = cur();
      const x = (sceneOf(s, S.ui.scene).extras || []).find((e) => e.id === id);
      if (!x) return;
      x.layer = layer;
      saveShow(s);
      render();
    },
    // Put a widget (e.g. わんコメ) exactly where the built-in comment box was.
    extraAsComments(id) {
      const s = cur();
      const sc = sceneOf(s, S.ui.scene);
      const box = M.slotsFor(s, { ...sc, parts: { ...sc.parts, comments: true } }).comments || M.defaultSlots(sc.key, sc.layout, s.kind).comments;
      if (!box) return toast("このシーンの配置にはコメント欄がありません");
      sc.custom["x_" + id] = { x: box.x, y: box.y, w: box.w, h: box.h };
      sc.parts.comments = false;
      saveShow(s);
      render();
      toast("標準のコメント欄の場所に置きました");
    },
    setupGo(j) {
      S.ui.setupStep = Math.max(0, Math.min(SETUP.length - 1, j));
      ls.set("ss.setup.step", String(S.ui.setupStep));
      render();
      root.querySelector(".main")?.scrollTo(0, 0);
    },
    setupLater() {
      ls.set("ss.setup.later", "1");
      location.hash = "#/";
    },
    setupFinish() {
      ls.set("ss.setup.done", "1");
      ls.set("ss.setup.step", "0");
      S.ui.setupStep = 0;
    },
    async setupVts() {
      await vtsConnect();
      if (vts.ok && vts.modelName && !S.brand.vtsModel) V2.brand("vtsModel", vts.modelName);
      render();
    },
    // Avatar menu: log out, or delete the account and everything in it.
    account(btn) {
      if (document.getElementById("acctPop")) return document.getElementById("acctPop").remove();
      const pop = document.createElement("div");
      pop.id = "acctPop";
      pop.className = "ddpop acct";
      pop.innerHTML = `<div class="acctname">${esc(S.user.name || "")}${S.user.guest ? "（ゲスト）" : ""}</div><button type="button" data-a="icon"><b>アイコンを変える</b><em>ブランドキットで、立ち絵とは別の画像を選べます</em></button><button type="button" data-a="logout"><b>ログアウト</b></button><button type="button" data-a="delete" class="danger"><b>アカウントとデータを削除</b><em>番組・ブランドキット・アップロードした画像がすべて消えます</em></button>`;
      document.body.append(pop);
      const r = btn.getBoundingClientRect();
      pop.style.left = r.right + 10 + "px";
      pop.style.top = Math.max(8, r.bottom - pop.offsetHeight) + "px";
      if (r.right + 10 + pop.offsetWidth > innerWidth) pop.style.left = Math.max(8, innerWidth - pop.offsetWidth - 8) + "px";
      const off = (e) => !pop.contains(e.target) && e.target !== btn && (pop.remove(), document.removeEventListener("pointerdown", off, true));
      setTimeout(() => document.addEventListener("pointerdown", off, true));
      pop.addEventListener("click", async (e) => {
        const a = e.target.closest("[data-a]")?.dataset.a;
        if (!a) return;
        if (a === "icon") {
          pop.remove();
          location.hash = "#/brand";
          return setTimeout(() => document.getElementById("avatarRow")?.scrollIntoView({ block: "center" }), 80);
        }
        try {
          if (a === "logout") {
            await api("/auth/logout", "POST");
            return (location.href = "/");
          }
          const typed = prompt("アカウントとすべてのデータを削除します。元に戻せません。\n続けるには DELETE と入力してください");
          if (typed === null) return;
          if (typed.trim() !== "DELETE") return toast("入力が違うため、削除しませんでした");
          await api("/api/account", "DELETE", { confirm: "DELETE" });
          location.href = "/?deleted=1";
        } catch (err) {
          toast(err.message);
        }
      });
    },
    tour: () => tourStart(route().name),
    tourEnd: () => tourEnd(true),
    tourStep(d) {
      if (T.i + d >= T.steps.length) return tourEnd(true);
      T.i = Math.max(0, T.i + d);
      tourDraw();
    },
    preview: openPreview,
    pvClose,
    pvModel(on) {
      PV.model = on;
      pvDraw(PV.key, false);
    },
    pvGo(key) {
      pvStop();
      if (key !== PV.key) pvDraw(key, true);
    },
    pvPlay() {
      if (PV.timer) return pvStop();
      const keys = onScenes(PV.show).map((x) => x.key);
      let i = 0;
      pvDraw(keys[0], true);
      PV.timer = setInterval(() => {
        if (++i >= keys.length) return pvStop();
        pvDraw(keys[i], true);
      }, 2600);
      PV.el.querySelector(".pvplay").innerHTML = `${I("pause")}止める`;
    },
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
      if (!on && onScenes(s).length <= 1) {
        render();
        return toast("シーンは1つ以上使ってください");
      }
      sceneOf(s, key).on = on;
      saveShow(s);
      render();
    },
    layout(l) {
      const s = cur();
      const sc = sceneOf(s, S.ui.scene);
      sc.layout = l;
      sc.custom = {};
      // Keep the VTube Studio model on the same side as the guide.
      if (sc.chara === "vts" && ["left", "center", "right"].includes(l) && ["left", "center", "right"].includes(sc.vts)) sc.vts = l;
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
      if (w.scenes.length === 1 && w.scenes[0] === k) return toast("シーンは1つ以上使ってください");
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
    bgTpl(t, tpl) {
      bgSave(t, { kind: "tpl", tpl });
    },
    bgPart(t, id) {
      const prev = bgTarget(t)?.bg;
      bgSave(t, { kind: "part", id, dim: prev?.kind === "part" ? prev.dim : 0 });
    },
    bgDim(t, dim) {
      const b = bgTarget(t)?.bg;
      if (b?.kind === "part") bgSave(t, { ...b, dim });
    },
    bgAngle(t, angle) {
      const b = bgTarget(t)?.bg;
      if (b?.kind === "color") bgSave(t, { ...b, angle });
    },
    bgSolid(t) {
      const b = bgTarget(t)?.bg;
      if (b?.kind === "color") bgSave(t, { kind: "color", c1: b.c1, angle: b.angle });
    },
    bgColorPick(t, which, btn) {
      if (!window.ColorPicker) return;
      if (ColorPicker.isOpen()) return ColorPicker.close(true);
      const tgt = bgTarget(t);
      const base = tgt.bg?.kind === "color" ? { ...tgt.bg } : { kind: "color", c1: S.brand.colors.night, angle: 160 };
      const original = tgt.bg;
      const set = (v) => {
        tgt.bg = { ...base, [which]: v.slice(0, 7).toUpperCase() };
        renderPreviews();
      };
      ColorPicker.open(btn, {
        value: base[which] || S.brand.colors.sub,
        label: which === "c1" ? "背景の色" : "グラデーションの2色目",
        noAlpha: true,
        theme: "paper",
        onInput: set,
        onCommit(v) {
          set(v);
          bgSave(t, tgt.bg);
        },
        onCancel() {
          tgt.bg = original;
          render();
        },
      });
    },
    async bgUpload(t, file) {
      if (!file) return;
      if ((S.brand.parts || []).length >= M.MAX_PARTS) return toast(`マイパーツは${M.MAX_PARTS}個までです`);
      try {
        const url = await uploadBlob(file, file.name);
        const id = "p" + crypto.randomUUID().slice(0, 8);
        S.brand.parts = [...(S.brand.parts || []), { id, kind: /\.(webm|mp4)$/.test(url) ? "video" : "image", src: url, name: ("背景 " + file.name.replace(/\.[^.]+$/, "")).slice(0, 30) }];
        saveBrand();
        bgSave(t, { kind: "part", id, dim: 0 });
        toast("背景にしました（マイパーツにも入っています）");
      } catch (e) {
        toast(e.message);
      }
    },
    bgInherit() {
      const s = cur();
      sceneOf(s, S.ui.scene).bg = null;
      saveShow(s);
      render();
    },
    bgAll() {
      const s = cur();
      const bg = sceneOf(s, S.ui.scene).bg;
      for (const x of s.scenes) x.bg = bg ? { ...bg } : null;
      saveShow(s);
      render();
      toast(bg ? "全シーンをこの背景にしました" : "全シーンを「いつもの背景」にしました");
    },
    bgToBrand() {
      const s = cur();
      const bg = sceneOf(s, S.ui.scene).bg;
      if (!bg) return;
      S.brand.bg = { ...bg };
      saveBrand();
      render();
      toast("ブランドキットの「いつもの背景」にしました");
    },
    pickColor(k, btn) {
      if (!window.ColorPicker) return;
      if (ColorPicker.isOpen()) return ColorPicker.close(true);
      const label = COLOR_KEYS.find(([x]) => x === k)?.[1] || "色";
      const show = (v) => {
        const el = document.getElementById("sw-" + k);
        if (!el) return;
        el.querySelector("i").style.background = v;
        el.querySelector("span").textContent = v;
      };
      const set = (v) => {
        v = v.slice(0, 7).toUpperCase();
        S.brand.colors[k] = v;
        show(v);
        renderPreviews();
      };
      const original = S.brand.colors[k];
      ColorPicker.open(btn, {
        value: original,
        label,
        noAlpha: true,
        theme: "paper",
        onInput: set,
        onCommit(v) {
          set(v);
          saveBrand();
          render();
        },
        onCancel() {
          set(original);
          render();
        },
      });
    },
    fontOpen(k, btn) {
      fontMenu(k, btn);
    },
    font(k, v) {
      S.brand.fonts[k] = v;
      saveBrand();
      render();
    },
    vtsGrab,
    async avatarUpload(file) {
      if (!file) return;
      try {
        S.brand.avatar = await uploadImage(file);
        saveBrand();
        render();
        toast("アイコンを変えました");
      } catch (e) {
        toast(e.message);
      }
    },
    async vtsUpload(file) {
      if (!file) return;
      try {
        S.brand.vtsImage = await uploadImage(file);
        saveBrand();
        render();
      } catch (e) {
        toast(e.message);
      }
    },
    async upload(file) {
      if (!file) return;
      try {
        S.brand.character = await uploadImage(file);
        saveBrand();
        render();
        V2.extract();
      } catch (e) {
        toast(e.message);
      }
    },
    extract(from = "character") {
      const src = from === "vts" ? S.brand.vtsImage : S.brand.character;
      if (!src) return;
      const img = new Image();
      img.onload = () => {
        const cols = palette(img);
        const el = document.getElementById("sugg");
        if (!el || !cols.length) return;
        el.innerHTML = `<span class="muted" style="font-weight:700;align-self:center">拾った色：</span>${cols.map((c) => `<button style="background:${c}" title="${c}" onclick="V2.applyColor('${c}')"></button>`).join("")}<button class="btn sm" style="width:auto;height:30px;box-shadow:none" onclick="V2.autoColors()">おまかせで当てはめる</button>`;
        S.ui.palette = cols;
      };
      img.src = src;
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
  // Japanese IME: re-rendering replaces the focused input and cancels the
  // conversion mid-word, so wait until the composition is committed.
  let composing = false, renderPending = false;
  addEventListener("compositionstart", () => (composing = true), true);
  addEventListener(
    "compositionend",
    () => {
      composing = false;
      if (renderPending) setTimeout(() => !composing && render(), 0);
    },
    true,
  );
  function render() {
    if (composing && root.contains(document.activeElement)) return (renderPending = true);
    renderPending = false;
    const r = route();
    const fn = SCREENS[r.name] || SCREENS.home;
    const key = r.name + "/" + r.id;
    const sameScreen = key === lastRoute;
    if (key !== lastRoute) {
      // Undo history belongs to one show; a tour belongs to one screen.
      undoStack.length = 0;
      if (T.el && T.name !== r.name) tourEnd(false);
      if (r.name !== "new") S.ui.wiz = r.name === "new" ? S.ui.wiz : null;
      lastRoute = key;
    }
    if (r.name === "live" && showById(r.id)) attachDesk(showById(r.id));
    else detachDesk();
    // Same screen re-rendered: keep where each scroll area was.
    const scrolls = sameScreen ? [...root.querySelectorAll(".main,[data-scroll]")].map((el) => el.scrollTop) : null;
    const focus = document.activeElement;
    const fid = focus && (focus.getAttribute("oninput") || focus.getAttribute("onchange"));
    const caret = focus && "selectionStart" in focus ? [focus.selectionStart, focus.selectionEnd] : null;
    root.innerHTML = fn(r.params, r.id);
    if (scrolls) [...root.querySelectorAll(".main,[data-scroll]")].forEach((el, i) => scrolls[i] != null && (el.scrollTop = scrolls[i]));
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
    tourAuto();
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
      // First visit with nothing made yet: start with the setup instead of home.
      if (!S.shows.length && route().name === "home" && !setupDone() && ls.get("ss.setup.later") !== "1") location.hash = "#/setup";
      render();
      document.fonts?.ready.then(() => setTimeout(render, 50));
      new ResizeObserver(fitStages).observe(root);
    } catch (e) {
      root.innerHTML = `<main class="main pad"><div class="empty">${esc(e.message)}</div></main>`;
    }
  })();
})();
