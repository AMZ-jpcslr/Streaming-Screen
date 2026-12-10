// Draws one scene of a show at 1920x1080 as HTML. Used by the OBS output and
// by every preview in the studio, so what you see is what OBS shows.
(function (root) {
  "use strict";
  const M = root.V2Model;
  const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
  const br = (s) => esc(s).replace(/\n/g, "<br>");
  const MOTIF = { star: "✦", snow: "❄", heart: "♥", note: "♪", none: "" };
  const WEEK = ["SUN", "MON", "TUE", "WED", "THU", "FRI", "SAT"];

  const css = `
.v2ov{position:relative;width:1920px;height:1080px;overflow:hidden;color:#fff;font-family:var(--fb)}
.v2ov.transparent .bg{display:none}
.bgx{position:absolute;inset:0;overflow:hidden}
.bgx>video,.bgx>.bgimg{position:absolute;inset:0;width:100%;height:100%;object-fit:cover;background:no-repeat center/cover}
.bgx>.bgdim{position:absolute;inset:0;background:#000}
.bg-brand{background:radial-gradient(900px 700px at 80% 0%,var(--cm) 0%,transparent 60%),radial-gradient(800px 600px at 0% 100%,var(--cs) 0%,transparent 55%),linear-gradient(160deg,var(--cn),color-mix(in srgb,var(--cn) 70%,#000) 60%,color-mix(in srgb,var(--cs) 30%,var(--cn)))}
.v2ov.end .bg-brand{background:radial-gradient(900px 700px at 70% 30%,var(--cm) 0%,transparent 60%),linear-gradient(160deg,color-mix(in srgb,var(--cs) 35%,var(--cn)),var(--cn))}
.bg-yozora{background:radial-gradient(circle at 20% 30%,#fff 0 2px,transparent 3px) 0 0/190px 170px,radial-gradient(circle at 70% 65%,#ffffffb0 0 1.5px,transparent 2.5px) 40px 20px/140px 120px,radial-gradient(circle at 50% 50%,#ffffff70 0 1px,transparent 2px) 0 0/90px 80px,radial-gradient(1400px 520px at 50% 115%,color-mix(in srgb,var(--cm) 60%,transparent),transparent 70%),linear-gradient(180deg,color-mix(in srgb,var(--cn) 80%,#000),var(--cn) 55%,color-mix(in srgb,var(--cs) 35%,var(--cn)))}
.bg-sakura{background:radial-gradient(ellipse 22px 13px at 30% 40%,#fff9 60%,transparent 64%) 0 0/260px 230px,radial-gradient(ellipse 15px 10px at 72% 68%,#ffffffc0 60%,transparent 64%) 60px 30px/190px 170px,radial-gradient(ellipse 12px 8px at 50% 50%,color-mix(in srgb,var(--ca) 70%,#fff) 60%,transparent 64%) 20px 90px/150px 140px,radial-gradient(1100px 700px at 85% 10%,#fff8,transparent 70%),linear-gradient(160deg,color-mix(in srgb,var(--ca) 55%,#fff),color-mix(in srgb,var(--ca) 40%,var(--cm) 20%))}
.bg-yumekawa{background:radial-gradient(circle,#fff 0 3px,transparent 4px) 0 0/120px 110px,radial-gradient(circle,#ffffffa0 0 2px,transparent 3px) 60px 55px/120px 110px,linear-gradient(135deg,color-mix(in srgb,var(--ca) 45%,#fff),color-mix(in srgb,var(--cm) 40%,#fff) 50%,color-mix(in srgb,var(--cs) 30%,#d8f4ff))}
.bg-gingham{background:repeating-linear-gradient(0deg,color-mix(in srgb,var(--ca) 40%,transparent) 0 70px,transparent 70px 140px),repeating-linear-gradient(90deg,color-mix(in srgb,var(--ca) 40%,transparent) 0 70px,transparent 70px 140px),color-mix(in srgb,var(--ca) 18%,#fff)}
.bg-dots{background:radial-gradient(circle,color-mix(in srgb,var(--ca) 45%,transparent) 0 16px,transparent 17px) 0 0/100px 100px,radial-gradient(circle,color-mix(in srgb,var(--cm) 40%,transparent) 0 16px,transparent 17px) 50px 50px/100px 100px,linear-gradient(160deg,var(--cn),color-mix(in srgb,var(--cs) 30%,var(--cn)))}
.bg-stripe{background:repeating-linear-gradient(135deg,var(--cn) 0 70px,color-mix(in srgb,var(--cm) 30%,var(--cn)) 70px 140px)}
.bg-seigaiha{background:radial-gradient(circle at 50% 100%,transparent 0 14px,var(--sg) 14px 19px,transparent 19px 30px,var(--sg) 30px 35px,transparent 35px 46px,var(--sg) 46px 51px,var(--cn) 51px) 0 0/120px 60px,radial-gradient(circle at 50% 100%,transparent 0 14px,var(--sg) 14px 19px,transparent 19px 30px,var(--sg) 30px 35px,transparent 35px 46px,var(--sg) 46px 51px,var(--cn) 51px) 60px 30px/120px 60px,var(--cn);--sg:color-mix(in srgb,var(--ca) 45%,transparent)}
.bg-neon{background:linear-gradient(color-mix(in srgb,var(--ca) 70%,transparent) 3px,transparent 3px) 0 0/96px 96px,linear-gradient(90deg,color-mix(in srgb,var(--ca) 70%,transparent) 3px,transparent 3px) 0 0/96px 96px,radial-gradient(1200px 700px at 50% 120%,color-mix(in srgb,var(--cm) 70%,transparent),transparent 70%),color-mix(in srgb,var(--cn) 85%,#000)}
.bg-sunset{background:radial-gradient(circle at 70% 78%,#fff3c4 0 90px,#ffd27a55 120px,transparent 320px),linear-gradient(180deg,color-mix(in srgb,var(--cn) 85%,#000) 0%,var(--cs) 55%,var(--ca) 82%,color-mix(in srgb,var(--ca) 50%,#ffc46b))}
.bg-none{background:none}
.v2ov.lightbg .glass{background:color-mix(in srgb,var(--cn) 62%,transparent);border-color:#ffffff66}
.v2ov.lightbg .cm{background:color-mix(in srgb,var(--cn) 78%,transparent)}
.v2ov .mo{position:absolute;color:#fff;pointer-events:none}
.v2ov .slot{position:absolute}
.v2ov .glass{border-radius:28px;background:#ffffff1c;border:2px solid #ffffff38;backdrop-filter:blur(6px)}
.v2ov .head{font-family:var(--fh)}
.v2ov .numf{font-family:var(--fn);font-variant-numeric:tabular-nums}
.v2ov .tagline{font-family:"Dela Gothic One",sans-serif;letter-spacing:.14em;color:var(--ca)}
.v2ov .chara{background-repeat:no-repeat;background-position:center bottom;background-size:contain}
.v2ov .vert{writing-mode:vertical-rl}
.v2ov .frame{border:4px solid var(--ca);border-radius:18px;box-shadow:0 0 0 8px #0005,0 0 40px var(--cm)}
.v2ov .frame span{position:absolute;left:24px;top:18px;font:700 26px var(--fb);background:#0008;padding:4px 14px;border-radius:10px}
.v2ov .cm{padding:12px 18px;border-radius:18px;background:color-mix(in srgb,var(--cn) 70%,transparent);margin-bottom:12px;font-weight:700}
.v2ov .cm b{color:color-mix(in srgb,var(--cm) 50%,#fff);font-size:.85em;display:block}
.v2ov .notice{position:absolute;left:0;right:0;bottom:0;height:86px;background:linear-gradient(90deg,var(--cm),var(--cs));display:flex;align-items:center;font:900 40px var(--fh);overflow:hidden;animation:v2up .5s ease}
.v2ov .notice i{font-style:normal;white-space:nowrap;padding-left:100%;animation:v2tick 14s linear infinite}
@keyframes v2tick{to{transform:translateX(-100%)}}
@keyframes v2up{from{transform:translateY(100%)}}
.v2ov .sel{outline:3px dashed #fff;outline-offset:4px}
`;

  function vars(brand) {
    // Single quotes: this string goes into a style="..." attribute.
    const f = (k) => (M.FONTS[brand.fonts[k]] || M.FONTS.zenMaru).css.replace(/"/g, "'");
    const c = brand.colors;
    return `--cm:${c.main};--ca:${c.accent};--cs:${c.sub};--cn:${c.night};--fh:${f("head")};--fb:${f("body")};--fn:${f("num")}`;
  }
  function fontsHref(brand) {
    const fams = new Set(["Dela+Gothic+One", "Outfit:wght@600;800"]);
    for (const k of ["head", "body", "num"]) fams.add((M.FONTS[brand.fonts[k]] || M.FONTS.zenMaru).google);
    return `https://fonts.googleapis.com/css2?${[...fams].map((f) => "family=" + f).join("&")}&display=swap`;
  }
  function motifs(brand, seed) {
    const ch = MOTIF[brand.motif];
    if (!ch) return "";
    return Array.from({ length: 22 }, (_, i) => {
      const x = (i * 397 * seed) % 1900, y = (i * 613 * seed) % 1060, s = 14 + (i % 4) * 8;
      return `<div class="mo" style="left:${x}px;top:${y}px;font-size:${s}px;opacity:${0.2 + (i % 5) * 0.12}">${ch}</div>`;
    }).join("");
  }
  function fmtStart(iso) {
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return "";
    return `${d.getMonth() + 1}/${d.getDate()} ${WEEK[d.getDay()]} ${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
  }
  function countdown(iso, now = Date.now()) {
    const s = Math.max(0, Math.floor((Date.parse(iso) - now) / 1000));
    const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), r = s % 60;
    const mm = String(m).padStart(2, "0"), ss = String(r).padStart(2, "0");
    return h ? `${h}:${mm}:${ss}` : `${mm}:${ss}`;
  }

  // Inner HTML of each part, sized from its box.
  const PARTS = {
    title(b, ctx) {
      const icon = { song: "🎤", talk: "☕", game: "🎮", asmr: "🌙", anniv: "🎉", free: "✦" }[ctx.show.kind];
      const text = ctx.show.kind === "game" && ctx.show.gameTitle ? `${ctx.show.title} ／ ${ctx.show.gameTitle}` : ctx.show.title;
      // Long Japanese titles shrink to fit (about 1em per character), down to a readable minimum.
      const room = (b.vertical ? b.h - 60 : b.w - b.h * 0.9) / ([...text].length + 2);
      const fs = Math.max(24, Math.min(b.vertical ? b.w * 0.5 : b.h * 0.5, 54, room));
      return `<div class="glass" style="position:absolute;inset:0;border-radius:${b.vertical ? 28 : b.h / 2}px"></div><div class="head ${b.vertical ? "vert" : ""}" style="position:absolute;inset:0;display:flex;align-items:center;${b.vertical ? "justify-content:center;" : ""}padding:0 ${b.h * 0.45}px;font-size:${fs}px;white-space:nowrap;overflow:hidden"><span style="min-width:0;overflow:hidden;text-overflow:ellipsis">${icon} ${esc(text)}</span></div>`;
    },
    chara(b, ctx) {
      if (ctx.scene.chara === "vts") {
        // The model comes from OBS's VTube Studio capture: never drawn in the output.
        if (!ctx.preview) return "";
        const real = ctx.brand.vtsImage;
        const img = real || ctx.brand.character;
        const ghost = img ? `<div class="chara" style="position:absolute;inset:0;opacity:${real ? 0.6 : 0.32};${real ? "" : "filter:grayscale(1) brightness(1.6);"}background-image:url('${esc(img)}')"></div>` : "";
        const hidden = ctx.scene.vts === "hidden";
        return `${hidden ? "" : ghost}<div style="position:absolute;inset:0;border:4px dashed #ffffff88;border-radius:24px"></div><div style="position:absolute;left:50%;top:${hidden ? "50%" : "24px"};transform:translateX(-50%)${hidden ? " translateY(-50%)" : ""};background:#000b;color:#fff;font:700 26px var(--fb);padding:10px 22px;border-radius:999px;white-space:nowrap">🎥 ${hidden ? "VTube Studio のモデルは隠す" : "VTube Studio のモデル（OBSで重なる）"}</div>`;
      }
      if (!ctx.brand.character) return ctx.preview ? `<div style="position:absolute;inset:0;border:3px dashed #ffffff55;border-radius:20px;display:grid;place-items:center;font:700 30px var(--fb);color:#ffffffaa">立ち絵（ブランドで設定）</div>` : "";
      return `<div class="chara" style="position:absolute;inset:0;background-image:url('${esc(ctx.brand.character)}')"></div>`;
    },
    big(b, ctx) {
      const lines = Math.max(1, String(ctx.scene.text || "").split("\n").length);
      const tag = { wait: "STARTING SOON", end: "THANK YOU FOR WATCHING", brb: "BE RIGHT BACK" }[ctx.scene.key] || "";
      const center = ctx.scene.key === "brb";
      const fs = Math.min((b.h * 0.78) / lines / 1.2, b.vertical ? b.w / lines / 1.25 : 130);
      return `${tag ? `<div class="tagline" style="font-size:28px;${center ? "text-align:center;" : ""}">${tag}</div>` : ""}<div class="head ${b.vertical ? "vert" : ""}" style="font-size:${fs}px;line-height:1.22;margin-top:6px;${center ? "text-align:center;" : ""}text-shadow:0 6px 0 var(--cm),0 0 40px color-mix(in srgb,var(--cm) 60%,transparent)">${br(ctx.scene.text)}</div>`;
    },
    countdown(b, ctx) {
      return `<div class="glass" style="position:absolute;inset:0"></div><div style="position:absolute;left:40px;top:22px;font:700 30px var(--fb);color:color-mix(in srgb,var(--cm) 25%,#fff)">開始まで</div><div class="numf" data-countdown="${esc(ctx.show.startAt)}" style="position:absolute;left:36px;top:${b.h * 0.3}px;font-size:${Math.min(b.h * 0.56, 110)}px;font-weight:800;letter-spacing:.04em">${countdown(ctx.show.startAt, ctx.now)}</div>`;
    },
    setlist(b, ctx) {
      const list = ctx.show.setlist.length ? ctx.show.setlist : ["（セトリ未入力）"];
      const row = Math.min(96, (b.h - 110) / Math.max(5, list.length));
      return `<div class="glass" style="position:absolute;inset:0"></div><div style="position:absolute;left:0;right:0;top:26px;text-align:center;font:30px 'Dela Gothic One';color:var(--ca);letter-spacing:.14em">SET LIST</div>${list
        .map((s, i) => `<div style="position:absolute;left:40px;right:20px;top:${100 + i * row}px;font-weight:700;font-size:${Math.min(32, row * 0.4)}px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;color:${i < ctx.live.song ? "#ffffff77" : i === ctx.live.song ? "var(--ca)" : "#fff"}">${i + 1}. ${esc(s)}${i === ctx.live.song ? " ◀" : ""}</div>`)
        .join("")}`;
    },
    nowsong(b, ctx) {
      const song = ctx.show.setlist[ctx.live.song] || "（曲名）";
      return `<div class="glass" style="position:absolute;inset:0"></div><div class="tagline" style="position:absolute;left:40px;top:${b.h * 0.14}px;font-size:${Math.min(26, b.h * 0.2)}px">♪ NOW SINGING</div><div class="head" style="position:absolute;left:38px;right:20px;top:${b.h * 0.38}px;font-size:${Math.min(56, b.h * 0.34)}px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;text-shadow:0 4px 0 var(--cm)">${esc(song)}</div>`;
    },
    comments(b, ctx) {
      const list = ctx.comments.slice(-Math.max(1, Math.floor((b.h - 80) / 100)));
      // Without comments (YouTube features off) the built-in box stays out of
      // OBS: an empty frame on stream looks broken. The studio shows where it
      // is and how to fill it with a comment widget (わんコメ etc.).
      if (!list.length)
        return ctx.preview
          ? `<div style="position:absolute;inset:0;border:3px dashed #ffffff77;border-radius:24px;background:#0004;display:flex;flex-direction:column;justify-content:center;gap:10px;padding:24px;text-align:center"><div class="tagline" style="font-size:24px">COMMENT</div><div style="font:700 22px var(--fb);line-height:1.55;opacity:.85">OBSには映りません<br>わんコメなどのコメントウィジェットをマイパーツに登録して入れ替えてください</div></div>`
          : "";
      return `<div class="glass" style="position:absolute;inset:0"></div><div class="tagline" style="position:absolute;left:36px;top:24px;font-size:24px">COMMENT</div><div data-comments style="position:absolute;left:30px;right:30px;top:76px;bottom:20px;overflow:hidden;font-size:26px;display:flex;flex-direction:column;justify-content:flex-end">${list
        .map((c) => `<div class="cm"><b>${esc(c.name)}</b>${esc(c.text)}</div>`)
        .join("")}</div>`;
    },
    next(b, ctx) {
      const n = ctx.show.next;
      if (!n.when && !n.title) return ctx.preview ? `<div class="glass" style="position:absolute;inset:0;display:grid;place-items:center;font-size:26px;opacity:.7">次回の配信（番組の設定で入力）</div>` : "";
      if (b.h < 120)
        return `<div class="glass" style="position:absolute;inset:0;border-radius:${b.h / 2}px"></div><div style="position:absolute;inset:0;display:flex;align-items:center;padding:0 40px;font-weight:700;font-size:${b.h * 0.38}px;white-space:nowrap;overflow:hidden">🔔 次回は ${esc(n.when)} ${esc(n.title)}</div>`;
      return `<div class="glass" style="position:absolute;inset:0"></div><div style="position:absolute;left:40px;top:26px;font-weight:700;font-size:30px;color:var(--ca)">次の配信</div><div class="numf" style="position:absolute;left:40px;top:70px;font-size:${Math.min(60, b.h * 0.3)}px;font-weight:800">${esc(n.when)}</div><div style="position:absolute;left:40px;top:${b.h - 64}px;font-weight:700;font-size:30px;white-space:nowrap">${esc(n.title)}</div>`;
    },
    frame(b, ctx) {
      return `<div class="frame" style="position:absolute;inset:0">${ctx.preview ? "<span>ゲーム画面（OBSで下に重ねる）</span>" : ""}</div>`;
    },
  };

  function ownPart(part, ctx) {
    const src = esc(part.src);
    if (part.kind === "image") return `<div style="position:absolute;inset:0;background:url('${src}') no-repeat center/contain"></div>`;
    if (part.kind === "video") return `<video src="${src}" autoplay loop muted playsinline style="position:absolute;inset:0;width:100%;height:100%;object-fit:contain"></video>`;
    // Widgets only run in the real output and the 本番の見え方 preview;
    // small studio thumbnails show a labelled box instead of loading them.
    if (ctx.preview) return `<div style="position:absolute;inset:0;border:3px dashed #ffffff88;border-radius:18px;background:#0006;display:grid;place-items:center;text-align:center;font:700 28px var(--fb);color:#fff;padding:20px">🧩 ${esc(part.name)}<br><span style="font-size:20px;opacity:.75">ウィジェット（OBSで表示）</span></div>`;
    return `<iframe src="${src}" title="${esc(part.name)}" allowtransparency="true" sandbox="allow-scripts allow-same-origin allow-popups" referrerpolicy="no-referrer" style="position:absolute;inset:0;width:100%;height:100%;border:0;background:transparent;color-scheme:normal"></iframe>`;
  }

  // Background layer of a scene: a CSS template, a colour / gradient, or one
  // of the user's own pictures / videos (cover, optionally darkened).
  function bgLayer(brand, scene, extraStyle = "") {
    let bg = M.bgFor(brand, scene);
    const part = bg.kind === "part" ? (brand.parts || []).find((p) => p.id === bg.id && p.kind !== "embed") : null;
    if (bg.kind === "part" && !part) bg = M.DEFAULT_BG;
    const st = extraStyle ? ` style="${extraStyle}"` : "";
    if (bg.kind === "tpl") return { tone: M.BG_TEMPLATES[bg.tpl]?.tone || "dark", html: `<div class="bg bgx bg-${esc(bg.tpl)}" data-slot="bg"${st}></div>` };
    if (bg.kind === "color") {
      const fill = bg.c2 ? `linear-gradient(${bg.angle}deg,${bg.c1},${bg.c2})` : bg.c1;
      return { tone: "dark", html: `<div class="bg bgx" data-slot="bg" style="background:${fill};${extraStyle}"></div>` };
    }
    const src = esc(part.src);
    const media = part.kind === "video" ? `<video src="${src}" autoplay loop muted playsinline></video>` : `<div class="bgimg" style="background-image:url('${src}')"></div>`;
    return { tone: "dark", html: `<div class="bg bgx" data-slot="bg"${st}>${media}${bg.dim ? `<div class="bgdim" style="opacity:${bg.dim / 100}"></div>` : ""}</div>` };
  }

  // opts: { preview, comments, now, selected:[slot ids], transparentGame }
  function html(show, brand, live, sceneKey, opts = {}) {
    const scene = show.scenes.find((s) => s.key === sceneKey) || show.scenes[0];
    const ctx = { show, brand, live, scene, preview: !!opts.preview, comments: opts.comments || [], now: opts.now || Date.now() };
    const slots = M.slotsFor(show, scene);
    const seed = { wait: 1, op: 2, main: 3, brb: 5, end: 4 }[scene.key];
    // The game frame is a hole: OBS puts the game capture under the overlay,
    // so neither the background nor the decorations may cover it.
    const f = slots.frame && !opts.preview ? slots.frame : null;
    const hole = f ? `clip-path:polygon(0 0,0 100%,${f.x}px 100%,${f.x}px ${f.y}px,${f.x + f.w}px ${f.y}px,${f.x + f.w}px ${f.y + f.h}px,${f.x}px ${f.y + f.h}px,${f.x}px 100%,100% 100%,100% 0)` : "";
    const bg = bgLayer(brand, scene, hole);
    let out = `<div class="v2ov ${scene.key}${bg.tone === "light" ? " lightbg" : ""}" style="${vars(brand)}">${bg.html}<div style="position:absolute;inset:0;pointer-events:none;${hole}">${motifs(brand, seed)}</div>`;
    // Own parts: "back" ones sit behind the built-in parts, "front" on top.
    const own = (layer) =>
      (scene.extras || [])
        .filter((x) => x.layer === layer)
        .map((x) => {
          const part = (brand.parts || []).find((p) => p.id === x.id);
          const b = slots["x_" + x.id];
          if (!part || !b) return "";
          const sel = opts.selected?.includes("x_" + x.id) ? " sel" : "";
          return `<div class="slot${sel}" data-slot="x_${esc(x.id)}" style="left:${b.x}px;top:${b.y}px;width:${b.w}px;height:${b.h}px">${ownPart(part, ctx)}</div>`;
        })
        .join("");
    out += own("back");
    const order = ["frame", "chara", "title", "big", "countdown", "setlist", "nowsong", "comments", "next"];
    for (const k of order) {
      const b = slots[k];
      if (!b) continue;
      const sel = opts.selected?.includes(k) ? " sel" : "";
      out += `<div class="slot${sel}" data-slot="${k}" style="left:${b.x}px;top:${b.y}px;width:${b.w}px;height:${b.h}px">${PARTS[k](b, ctx)}</div>`;
    }
    out += own("front");
    if (live.notice) out += `<div class="notice"><i>${esc(live.notice)}</i></div>`;
    return out + "</div>";
  }

  const api = { css, html, fontsHref, fmtStart, countdown, esc, vars };
  root.V2Render = api;
})(typeof window !== "undefined" ? window : globalThis);
