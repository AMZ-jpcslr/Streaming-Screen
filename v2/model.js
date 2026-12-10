// Data model of the v2 "show" based studio. Shared by the server (validation)
// and the browser (defaults, layouts). A show (番組) is one stream: its type,
// content (title, set list, next stream) and the scenes it needs.
(function (root) {
  "use strict";

  const KINDS = {
    talk: { label: "雑談", desc: "コメント多めの、ゆったり構成", icon: "chat", main: "雑談" },
    song: { label: "歌枠", desc: "セトリと「いま歌っている曲」つき", icon: "mic", main: "歌" },
    game: { label: "ゲーム実況", desc: "ゲーム画面を広く、立ち絵は小さく", icon: "game", main: "ゲーム" },
    asmr: { label: "ASMR・朗読", desc: "暗めの背景、文字は縦書きで", icon: "moon", main: "朗読" },
    anniv: { label: "記念配信", desc: "誕生日・登録者記念のお祝い演出", icon: "cake", main: "記念" },
    free: { label: "まっさらから", desc: "自由に配置して作る", icon: "free", main: "本編" },
  };
  const SCENES = {
    wait: { label: "待機", minutes: 15, key: 1 },
    op: { label: "オープニング", minutes: 3, key: 2 },
    main: { label: "本編", minutes: 60, key: 3 },
    brb: { label: "離席中", minutes: 0, key: 4 },
    end: { label: "エンディング", minutes: 3, key: 5 },
  };
  const SCENE_ORDER = ["wait", "op", "main", "brb", "end"];
  // Layout patterns of the "かんたん" mode (where the character stands etc.).
  const LAYOUTS = {
    right: "立ち絵 右",
    center: "立ち絵 中央",
    left: "立ち絵 左",
    game: "ゲーム画面 大",
    chat: "コメント 大",
    minimal: "文字だけ",
  };
  // What stands in the "立ち絵" slot: the brand image (shown in OBS), or the
  // VTube Studio model, which OBS captures separately, so the overlay only
  // shows a placement guide in the studio and nothing in the OBS output.
  const CHARA_MODES = { image: "立ち絵の画像", vts: "VTube Studio のモデル" };
  const TRANSITIONS = { fade: "フェード", slide: "スライド", cut: "カット" };
  const VTS_POS = { left: "左", center: "中央", right: "右", hidden: "隠す", custom: "記録した位置" };
  // VTube Studio MoveModelRequest coordinates: [0,0] is the screen centre and
  // -1/1 the edges; size runs -100..100. "hidden" parks the model off screen,
  // so face tracking keeps running while it is out of view.
  const VTS_PRESETS = {
    left: { x: -0.55, y: -0.35, size: -30, rot: 0 },
    center: { x: 0, y: -0.35, size: -30, rot: 0 },
    right: { x: 0.55, y: -0.35, size: -30, rot: 0 },
    hidden: { x: 2.6, y: -0.35, size: -30, rot: 0 },
  };
  function normalizeVtsPos(v, d) {
    if (!v || typeof v !== "object") return d || null;
    return {
      x: Math.round(num(v.x, -1000, 1000, 0) * 1000) / 1000,
      y: Math.round(num(v.y, -1000, 1000, 0) * 1000) / 1000,
      size: Math.round(num(v.size, -100, 100, -30) * 10) / 10,
      rot: Math.round(num(v.rot, -360, 360, 0)),
    };
  }
  // Where the model goes for a scene, or null when the scene leaves it alone.
  function vtsTarget(sc) {
    if (!sc) return null;
    if (sc.vts === "custom") return sc.vtsPos || null;
    const p = VTS_PRESETS[sc.vts];
    if (!p) return null;
    return sc.vts === "hidden" ? p : { ...p, size: sc.vtsSize };
  }
  const FONTS = {
    mochiyPop: { label: "Mochiy Pop One（ポップ）", css: '"Mochiy Pop One", sans-serif', google: "Mochiy+Pop+One" },
    zenMaru: { label: "Zen Maru Gothic（やさしい丸）", css: '"Zen Maru Gothic", sans-serif', google: "Zen+Maru+Gothic:wght@500;700;900" },
    delaGothic: { label: "Dela Gothic One（極太）", css: '"Dela Gothic One", sans-serif', google: "Dela+Gothic+One" },
    mplusRounded: { label: "M PLUS Rounded 1c（丸ゴシック）", css: '"M PLUS Rounded 1c", sans-serif', google: "M+PLUS+Rounded+1c:wght@500;700;800" },
    kaiseiDecol: { label: "Kaisei Decol（上品な明朝）", css: '"Kaisei Decol", serif', google: "Kaisei+Decol:wght@500;700" },
    rocknroll: { label: "RocknRoll One（元気）", css: '"RocknRoll One", sans-serif', google: "RocknRoll+One" },
    hachiMaru: { label: "Hachi Maru Pop（手書き風）", css: '"Hachi Maru Pop", cursive', google: "Hachi+Maru+Pop" },
    notoSans: { label: "Noto Sans JP（標準）", css: '"Noto Sans JP", sans-serif', google: "Noto+Sans+JP:wght@500;700;900" },
    outfit: { label: "Outfit（数字向け）", css: '"Outfit", sans-serif', google: "Outfit:wght@600;800" },
  };
  const MOTIFS = { star: "✦ 星", snow: "❄ 雪", heart: "♥ ハート", note: "♪ 音符", none: "なし" };
  const SLOTS = {
    title: "番組タイトル",
    chara: "立ち絵",
    big: "大きな文字",
    countdown: "カウントダウン",
    setlist: "セトリ",
    nowsong: "いま歌っている曲",
    comments: "コメント欄",
    next: "次回の配信",
    frame: "ゲーム画面の枠",
  };
  const TEXT_SLOTS = ["title", "big", "nowsong", "next", "setlist"];
  const SAMPLE_CHARA = "/v2-assets/sample-chara.webp";

  const color = (v, d) => (typeof v === "string" && /^#[0-9a-f]{6}$/i.test(v) ? v.toUpperCase() : d);
  const str = (v, max, d = "") => (typeof v === "string" ? v.slice(0, max) : d);
  const num = (v, min, max, d) => (typeof v === "number" && Number.isFinite(v) ? Math.min(max, Math.max(min, v)) : d);
  const pick = (v, map, d) => (typeof v === "string" && Object.hasOwn(map, v) ? v : d);
  const mediaUrl = (v) => (typeof v === "string" && /^\/uploads\/u\/\d+\/[\w-]+\.(png|jpg|gif|webp|webm|mp4)$/.test(v) ? v : "");
  const httpsUrl = (v) => {
    if (typeof v !== "string" || v.length > 800) return "";
    try {
      const u = new URL(v);
      return u.protocol === "https:" || (u.protocol === "http:" && ["localhost", "127.0.0.1"].includes(u.hostname)) ? u.href : "";
    } catch {
      return "";
    }
  };
  // Backgrounds of the overlay. Templates are drawn with CSS from the brand
  // colours (so they follow the palette); "light" ones get darker boxes so
  // white text stays readable. A background can also be one of the user's
  // own pictures / videos (kept in マイパーツ) or a colour / gradient.
  const BG_TEMPLATES = {
    brand: { label: "ブランドカラー", tone: "dark" },
    yozora: { label: "夜空と星", tone: "dark" },
    sakura: { label: "桜", tone: "light" },
    yumekawa: { label: "ゆめかわ", tone: "light" },
    gingham: { label: "ギンガムチェック", tone: "light" },
    dots: { label: "水玉", tone: "dark" },
    stripe: { label: "ストライプ", tone: "dark" },
    seigaiha: { label: "和柄（青海波）", tone: "dark" },
    neon: { label: "ネオングリッド", tone: "dark" },
    sunset: { label: "夕焼け", tone: "dark" },
    none: { label: "なし（透明）", tone: "dark" },
  };
  const DEFAULT_BG = { kind: "tpl", tpl: "brand" };
  function normalizeBg(v) {
    if (!v || typeof v !== "object") return null;
    if (v.kind === "tpl") return { kind: "tpl", tpl: pick(v.tpl, BG_TEMPLATES, "brand") };
    if (v.kind === "color") {
      const c2 = v.c2 ? color(v.c2, "") : "";
      return { kind: "color", c1: color(v.c1, "#1D1840"), ...(c2 ? { c2 } : {}), angle: Math.round(num(v.angle, 0, 360, 160)) };
    }
    if (v.kind === "part" && typeof v.id === "string" && /^[\w-]{4,24}$/.test(v.id))
      return { kind: "part", id: v.id, dim: Math.round(num(v.dim, 0, 80, 0)) };
    return null;
  }
  // The background a scene actually shows: its own, else the brand's.
  function bgFor(brand, scene) {
    return (scene && scene.bg) || (brand && brand.bg) || DEFAULT_BG;
  }

  // The streamer's own parts (made themselves or commissioned): pictures,
  // looping videos, or a widget URL (comment list, alerts... e.g. わんコメ).
  const PART_KINDS = { image: "画像", video: "動画", embed: "ウィジェット（URL）" };
  const MAX_PARTS = 24;
  // "いつもの置き方": per scene key, where a part goes in every new show
  // (layer, remembered box, and whether it replaces the built-in comments).
  function normalizeAuto(a) {
    if (!a || typeof a !== "object") return null;
    const out = {};
    for (const k of SCENE_ORDER) {
      const v = a[k];
      if (!v || typeof v !== "object") continue;
      const box = normalizeSlot(v.box);
      out[k] = { layer: v.layer === "back" ? "back" : "front", ...(box ? { box: { x: box.x, y: box.y, w: box.w, h: box.h } } : {}), ...(v.asComments === true ? { asComments: true } : {}) };
    }
    return Object.keys(out).length ? out : null;
  }
  // Place the brand's "いつもの" parts into a show's scenes (skips ones that
  // are already there). Returns how many placements were added.
  function applyAutoParts(show, parts) {
    let n = 0;
    for (const p of Array.isArray(parts) ? parts : []) {
      if (!p.auto) continue;
      for (const sc of show.scenes || []) {
        const a = p.auto[sc.key];
        if (!a) continue;
        sc.extras = sc.extras || [];
        sc.custom = sc.custom || {};
        sc.parts = sc.parts || {};
        if (sc.extras.some((e) => e.id === p.id) || sc.extras.length >= 12) continue;
        sc.extras.push({ id: p.id, layer: a.layer });
        if (a.box) sc.custom["x_" + p.id] = { ...a.box };
        if (a.asComments) sc.parts.comments = false;
        n++;
      }
    }
    return n;
  }
  function normalizeParts(list) {
    const out = [], seen = new Set();
    for (const p of Array.isArray(list) ? list : []) {
      if (!p || typeof p !== "object" || !/^[\w-]{4,24}$/.test(p.id) || seen.has(p.id)) continue;
      const kind = pick(p.kind, PART_KINDS, "");
      const src = kind === "embed" ? httpsUrl(p.src) : mediaUrl(p.src);
      if (!kind || !src) continue;
      seen.add(p.id);
      const auto = normalizeAuto(p.auto);
      out.push({ id: p.id, kind, src, name: str(p.name, 30, "").trim() || PART_KINDS[kind], ...(auto ? { auto } : {}) });
      if (out.length >= MAX_PARTS) break;
    }
    return out;
  }
  const imageUrl = (v) => (typeof v === "string" && (/^\/uploads\/u\/\d+\/[\w-]+\.(png|jpg|gif|webp)$/.test(v) || v === SAMPLE_CHARA) ? v : "");

  function defaultBrand() {
    return {
      name: "わたしのチャンネル",
      // New accounts start without a 立ち絵: a sample character must never end
      // up on someone's stream by accident (the studio offers the sample).
      character: "",
      // Small round icon in the nav; empty = use the 立ち絵.
      avatar: "",
      colors: { main: "#7B6CF6", accent: "#F4B9DD", sub: "#B0479A", night: "#1D1840" },
      fonts: { head: "mochiyPop", body: "zenMaru", num: "outfit" },
      motif: "star",
      vtsModel: "",
      vtsImage: "",
      parts: [],
    };
  }
  function normalizeBrand(b) {
    const d = defaultBrand();
    b = b && typeof b === "object" ? b : {};
    const c = b.colors || {};
    const f = b.fonts || {};
    return {
      name: str(b.name, 40, d.name).trim() || d.name,
      character: imageUrl(b.character),
      avatar: imageUrl(b.avatar) === SAMPLE_CHARA ? "" : imageUrl(b.avatar),
      colors: { main: color(c.main, d.colors.main), accent: color(c.accent, d.colors.accent), sub: color(c.sub, d.colors.sub), night: color(c.night, d.colors.night) },
      fonts: { head: pick(f.head, FONTS, d.fonts.head), body: pick(f.body, FONTS, d.fonts.body), num: pick(f.num, FONTS, d.fonts.num) },
      motif: pick(b.motif, MOTIFS, d.motif),
      vtsModel: str(b.vtsModel, 60),
      // Snapshot of the VTube Studio model (guide in the studio only, never in OBS).
      vtsImage: imageUrl(b.vtsImage) === SAMPLE_CHARA ? "" : imageUrl(b.vtsImage),
      parts: normalizeParts(b.parts),
      bg: normalizeBg(b.bg),
    };
  }

  // Where each part sits (1920x1080) for a scene and layout pattern.
  function defaultSlots(sceneKey, layout, kind) {
    const L = layout === "left" ? "left" : layout === "center" ? "center" : "right";
    const charaX = { left: 40, center: 520, right: 1150 }[L];
    const textX = L === "left" ? 900 : 150;
    if (sceneKey === "wait")
      return {
        chara: { x: charaX, y: 110, w: 760, h: 970 },
        big: { x: textX, y: 300, w: 900, h: 300 },
        countdown: { x: textX, y: 660, w: 620, h: 180 },
        title: { x: textX, y: 890, w: 900, h: 70 },
      };
    if (sceneKey === "brb")
      return {
        big: { x: 260, y: 380, w: 1400, h: 300 },
        chara: { x: L === "left" ? 40 : 1400, y: 560, w: 440, h: 520 },
      };
    if (sceneKey === "end")
      return {
        chara: { x: charaX, y: 110, w: 780, h: 970 },
        big: { x: textX, y: 280, w: 900, h: 300 },
        next: { x: textX, y: 640, w: 760, h: 210 },
      };
    // op / main
    if (layout === "game")
      return {
        frame: { x: 40, y: 40, w: 1440, h: 810 },
        title: { x: 40, y: 880, w: 1440, h: 80 },
        chara: { x: 1500, y: 560, w: 400, h: 520 },
        comments: { x: 1500, y: 40, w: 380, h: 500 },
        ...(kind === "song" && sceneKey === "main" ? { nowsong: { x: 40, y: 970, w: 1000, h: 90 } } : {}),
      };
    if (layout === "chat")
      return {
        title: { x: 60, y: 44, w: 1100, h: 96 },
        comments: { x: 60, y: 170, w: 1100, h: 860 },
        chara: { x: 1240, y: 150, w: 660, h: 930 },
      };
    if (layout === "minimal")
      return {
        title: { x: 60, y: 44, w: 1200, h: 96 },
        ...(kind === "song" && sceneKey === "main" ? { nowsong: { x: 60, y: 900, w: 900, h: 140 } } : { next: { x: 60, y: 900, w: 900, h: 140 } }),
      };
    const side = L === "left" ? 1440 : 60; // panel opposite to the character
    const slots = {
      chara: { x: L === "center" ? 520 : L === "left" ? 40 : 1060, y: 130, w: 860, h: 950 },
      title: { x: 60, y: 44, w: 1000, h: 96 },
    };
    if (kind === "song" && sceneKey === "main") {
      const panelX = L === "right" ? 60 : 1470;
      slots.setlist = { x: panelX, y: 180, w: 400, h: 600 };
      slots.comments = { x: panelX, y: 800, w: 400, h: 240 };
      slots.nowsong = { x: L === "right" ? 500 : 60, y: 860, w: 760, h: 180 };
    } else {
      slots.comments = { x: L === "center" ? 1440 : side, y: 170, w: 420, h: 760 };
      slots.next = { x: L === "right" ? 500 : 960, y: 960, w: 900, h: 84 };
      if (L === "right") slots.comments.x = 60;
    }
    return slots;
  }

  function defaultScene(key, kind) {
    const s = SCENES[key];
    const texts = {
      wait: "まもなく\nはじまるよ！",
      op: "",
      main: "",
      brb: "ちょっと離席中…",
      end: "ご視聴\nありがとう！",
    };
    return {
      key,
      on: true,
      label: key === "main" ? KINDS[kind]?.main || s.label : s.label,
      minutes: s.minutes,
      layout: key === "main" && kind === "game" ? "game" : key === "brb" ? "center" : "right",
      transition: "fade",
      chara: key === "op" || key === "main" ? "vts" : "image",
      vts: key === "brb" ? "hidden" : "right",
      vtsSize: -30,
      vtsPos: null,
      vtsHotkey: "",
      text: texts[key],
      parts: {},
      extras: [],
      custom: {},
      bg: null,
    };
  }

  function newShow(input = {}, brand) {
    const kind = pick(input.kind, KINDS, "talk");
    const want = Array.isArray(input.scenes) ? input.scenes : SCENE_ORDER;
    const show = {
      kind,
      title: input.title || `${KINDS[kind].label}配信`,
      startAt: input.startAt,
      setlist: input.setlist || (kind === "song" ? ["1曲目", "2曲目", "3曲目"] : []),
      gameTitle: input.gameTitle || "",
      next: input.next || { when: "", title: "" },
      notices: input.notices,
      scenes: SCENE_ORDER.map((k) => ({ ...defaultScene(k, kind), on: want.includes(k) })),
    };
    if (brand) applyAutoParts(show, brand.parts);
    return normalizeShow(show);
  }

  function normalizeSlot(v) {
    if (!v || typeof v !== "object") return null;
    return {
      x: Math.round(num(v.x, -1920, 3840, 0)),
      y: Math.round(num(v.y, -1080, 2160, 0)),
      w: Math.round(num(v.w, 20, 3840, 200)),
      h: Math.round(num(v.h, 20, 2160, 100)),
      ...(v.vertical === true ? { vertical: true } : {}),
    };
  }
  function normalizeScene(s, key, kind) {
    const d = defaultScene(key, kind);
    s = s && typeof s === "object" ? s : {};
    const parts = {};
    for (const k of Object.keys(SLOTS)) if (s.parts && s.parts[k] === false) parts[k] = false;
    const extras = [];
    for (const x of Array.isArray(s.extras) ? s.extras : []) {
      if (!x || !/^[\w-]{4,24}$/.test(x.id) || extras.some((e) => e.id === x.id)) continue;
      extras.push({ id: x.id, layer: x.layer === "back" ? "back" : "front" });
      if (extras.length >= 12) break;
    }
    const custom = {};
    for (const k of [...Object.keys(SLOTS), ...extras.map((x) => "x_" + x.id)]) {
      const v = normalizeSlot(s.custom && s.custom[k]);
      if (v) custom[k] = v;
    }
    return {
      key,
      on: s.on !== false,
      label: str(s.label, 20, d.label).trim() || d.label,
      minutes: Math.round(num(s.minutes, 0, 600, d.minutes)),
      layout: pick(s.layout, LAYOUTS, d.layout),
      transition: pick(s.transition, TRANSITIONS, d.transition),
      chara: pick(s.chara, CHARA_MODES, d.chara),
      vts: s.vts === "custom" && !normalizeVtsPos(s.vtsPos) ? d.vts : pick(s.vts, VTS_POS, d.vts),
      vtsSize: Math.round(num(s.vtsSize, -100, 100, d.vtsSize)),
      vtsPos: normalizeVtsPos(s.vtsPos),
      vtsHotkey: str(s.vtsHotkey, 64, "").trim(),
      text: str(s.text, 80, d.text),
      parts,
      extras,
      custom,
      bg: normalizeBg(s.bg),
    };
  }
  function normalizeShow(s) {
    s = s && typeof s === "object" ? s : {};
    const kind = pick(s.kind, KINDS, "talk");
    const byKey = {};
    for (const sc of Array.isArray(s.scenes) ? s.scenes : []) if (sc && SCENES[sc.key]) byKey[sc.key] = sc;
    const start = typeof s.startAt === "string" && !Number.isNaN(Date.parse(s.startAt)) ? new Date(s.startAt).toISOString() : new Date(Date.now() + 3 * 3600e3).toISOString();
    return {
      kind,
      title: str(s.title, 60, "").trim() || `${KINDS[kind].label}配信`,
      startAt: start,
      setlist: (Array.isArray(s.setlist) ? s.setlist : []).filter((x) => typeof x === "string").map((x) => x.slice(0, 40)).slice(0, 30),
      gameTitle: str(s.gameTitle, 60),
      next: { when: str(s.next?.when, 40), title: str(s.next?.title, 60) },
      notices: (Array.isArray(s.notices) ? s.notices : ["初見さんいらっしゃい！", "高評価おねがいします", "水分補給中"]).filter((x) => typeof x === "string").map((x) => x.slice(0, 60)).slice(0, 8),
      scenes: SCENE_ORDER.map((k) => normalizeScene(byKey[k], k, kind)),
    };
  }

  function defaultLive() {
    return { scene: "wait", song: 0, notice: "", noticeId: 0, expression: "", onAir: false, startedAt: 0 };
  }
  function normalizeLive(l, show) {
    const d = defaultLive();
    l = l && typeof l === "object" ? l : {};
    return {
      scene: pick(l.scene, SCENES, d.scene),
      song: Math.round(num(l.song, 0, Math.max(0, (show?.setlist?.length || 1) - 1), 0)),
      notice: str(l.notice, 80),
      noticeId: Math.round(num(l.noticeId, 0, 1e15, 0)),
      expression: str(l.expression, 20),
      onAir: l.onAir === true,
      startedAt: Math.round(num(l.startedAt, 0, 1e15, 0)),
    };
  }

  // The slot boxes actually used for a scene: layout defaults, minus parts
  // switched off, with the "こだわり" adjustments on top.
  function slotsFor(show, scene) {
    const base = defaultSlots(scene.key, scene.layout, show.kind);
    const out = {};
    for (const [k, v] of Object.entries(base)) {
      if (scene.parts[k] === false) continue;
      out[k] = { ...v, ...(scene.custom[k] || {}) };
    }
    // Own parts placed in this scene ("x_<part id>"), centred until moved.
    for (const x of scene.extras || []) out["x_" + x.id] = { x: 560, y: 240, w: 800, h: 450, ...(scene.custom["x_" + x.id] || {}) };
    return out;
  }

  const api = { KINDS, SCENES, SCENE_ORDER, LAYOUTS, CHARA_MODES, TRANSITIONS, VTS_POS, VTS_PRESETS, vtsTarget, normalizeVtsPos, FONTS, MOTIFS, SLOTS, TEXT_SLOTS, SAMPLE_CHARA, PART_KINDS, MAX_PARTS, normalizeParts, applyAutoParts, BG_TEMPLATES, DEFAULT_BG, normalizeBg, bgFor, httpsUrl, defaultBrand, normalizeBrand, newShow, normalizeShow, defaultLive, normalizeLive, defaultSlots, slotsFor, defaultScene };
  if (typeof module === "object" && module.exports) module.exports = api;
  else root.V2Model = api;
})(typeof window !== "undefined" ? window : globalThis);
