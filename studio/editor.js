"use strict";
const $ = (id) => document.getElementById(id);
let scene,
  selected,
  dirty = false,
  ready = false,
  scale = 1,
  history = [],
  future = [],
  scenes = [],
  sceneId = null,
  maxScenes = 20;
const labels = {
  title: "T  表題",
  text: "≡  テキスト",
  clock: "◷  時計",
  countdown: "⏱  カウントダウン",
  image: "▧  画像",
  panel: "▣  パネル",
  vtuber: "◇  VTube Studio",
  chat: "☰  コメント欄",
  alerts: "★  スパチャ通知",
  embed: "⧉  外部ウィジェット",
};
let features = { youtube: false };
// With YouTube features off, starter templates use external widget frames instead.
function adaptToFeatures(next) {
  if (features.youtube) return next;
  for (const m of next.modules)
    if (m.type === "chat" || m.type === "alerts") {
      const name = m.type === "chat" ? "コメント（外部ウィジェット）" : "通知（外部ウィジェット）";
      Object.assign(m, { type: "embed", name, embedMode: "iframe", src: "", background: "transparent" });
      delete m.maxItems;
    }
  return next;
}
// Messages appear as a toast in the corner so they are visible wherever the user is
// working. The popover API keeps the toast above open dialogs.
let statusTimer;
function status(message, error = false) {
  const el = $("status");
  el.textContent = message;
  el.classList.toggle("error", error);
  // The save button already shows unsaved changes; do not toast on every edit.
  if (!error && message === "未保存の変更があります") return;
  try {
    if (el.matches(":popover-open")) el.hidePopover();
    el.showPopover?.();
  } catch {}
  el.classList.add("show");
  clearTimeout(statusTimer);
  statusTimer = setTimeout(() => {
    el.classList.remove("show");
    try {
      el.hidePopover?.();
    } catch {}
  }, error ? 8000 : 3500);
}
async function request(url, options) {
  const r = await fetch(url, options);
  if (!r.ok) {
    let message = `通信に失敗しました (${r.status})`;
    try {
      message = (await r.json()).error || message;
    } catch {}
    throw new Error(message);
  }
  return r.json();
}
function current() {
  return scene?.modules.find((m) => m.id === selected);
}
function snapshot() {
  return JSON.stringify(scene);
}
function checkpoint() {
  history.push(snapshot());
  if (history.length > 80) history.shift();
  future = [];
}
function changed() {
  dirty = true;
  $("save").textContent = "保存して配信に反映 ●";
}
// On desktop the editor fills the window and the canvas is scaled to fit both the
// width and the height of the free space; on narrow screens it follows the width.
const wideLayout = matchMedia("(min-width: 1101px)");
function fit() {
  if (!scene) return;
  const area = $("canvas-area");
  let next = area.clientWidth / scene.width;
  if (wideLayout.matches && area.clientHeight > 0)
    next = Math.min(next, area.clientHeight / scene.height);
  if (!(next > 0)) return;
  scale = next;
  $("stage").style.transform = `scale(${scale})`;
  // Lets handles keep the same on-screen size whatever the zoom.
  $("stage").style.setProperty("--inv", String(1 / scale));
  $("viewport").style.width = `${scene.width * scale}px`;
  $("viewport").style.height = `${scene.height * scale}px`;
}
// Redraws one module in place (used while typing), so other modules such as
// embedded widgets are not reloaded on every keystroke.
let pendingModule = null;
function renderModuleSoon(id) {
  if (pendingModule !== null && pendingModule !== id) render();
  pendingModule = id;
  requestAnimationFrame(() => {
    if (pendingModule === null) return;
    const target = pendingModule;
    pendingModule = null;
    const m = scene.modules.find((x) => x.id === target);
    const old = $("stage").querySelector(`[data-id="${target}"]`);
    if (!m || !old || !m.visible) return render();
    const tmp = document.createElement("div");
    SceneRenderer.render(tmp, { ...scene, modules: [m] }, true);
    const fresh = tmp.firstElementChild;
    if (!fresh) return render();
    fresh.classList.toggle("selected", target === selected);
    old.replaceWith(fresh);
  });
}
function render() {
  SceneRenderer.render($("stage"), scene, true);
  fit();
  $("stage")
    .querySelector(`[data-id="${selected}"]`)
    ?.classList.add("selected");
  $("layers").replaceChildren();
  for (const m of [...scene.modules].reverse()) {
    const b = document.createElement("button");
    b.textContent = `${m.visible ? "" : "非表示 · "}${m.locked ? "🔒 " : ""}${m.name}`;
    b.classList.toggle("active", m.id === selected);
    b.onclick = () => {
      selected = m.id;
      render();
      properties();
    };
    $("layers").append(b);
  }
  $("canvas-width").value = scene.width;
  $("canvas-height").value = scene.height;
  $("undo").disabled = !history.length;
  $("redo").disabled = !future.length;
  for (const id of ["duplicate", "remove", "front", "back"])
    $(id).disabled = !current();
}
// Hover / drag previews: show a value on the canvas before it is chosen. The
// committed scene is kept aside and restored when the preview ends.
let previewBase = null;
function previewValues(id, values) {
  if (previewBase === null) previewBase = snapshot();
  scene = JSON.parse(previewBase);
  const item = scene.modules.find((x) => x.id === id);
  if (!item) return;
  Object.assign(item, values);
  renderModuleSoon(id);
}
function endPreview() {
  if (previewBase === null) return;
  scene = JSON.parse(previewBase);
  previewBase = null;
  if (selected) renderModuleSoon(selected);
}
let closeOpenSelect = null;
document.addEventListener("pointerdown", (e) => {
  if (closeOpenSelect && !e.target.closest(".select-field")) closeOpenSelect();
});
function properties() {
  closeOpenSelect?.();
  const m = current();
  $("properties").hidden = !m;
  $("empty").hidden = !!m;
  $("obs-panel").hidden = !["vtuber", "embed"].includes(m?.type);
  $("properties").replaceChildren();
  if (!m) return;
  function field(key, label, type = "text", options = {}) {
    if (type === "select") return selectField(key, label, options);
    const wrapper = document.createElement("label");
    wrapper.textContent = label;
    if (options.wide) wrapper.className = "wide";
    const el = document.createElement(
      type === "textarea" ? "textarea" : type === "select" ? "select" : "input",
    );
    el.id = `prop-${key}`;
    if (type === "select")
      for (const [value, text] of options.choices) {
        const opt = document.createElement("option");
        opt.value = value;
        opt.textContent = text;
        el.append(opt);
      }
    else if (type !== "textarea") el.type = type;
    if (type === "checkbox") el.checked = m[key];
    else el.value = m[key] ?? options.default ?? "";
    if (options.min !== undefined) el.min = options.min;
    if (options.max !== undefined) el.max = options.max;
    if (options.step) el.step = options.step;
    const read = () =>
      type === "checkbox"
        ? el.checked
        : type === "number"
          ? key === "maxItems"
            ? Math.round(Number(el.value))
            : Number(el.value)
          : el.value;
    // Text and numbers show on the canvas while typing; the edit becomes one undo
    // step when the field is committed (Enter / leaving the field).
    let before = null;
    if (type === "number" || type === "textarea" || (type === "text" && key === "text"))
      el.oninput = () => {
        if (type === "number" && el.value === "") return;
        const next = structuredClone(scene);
        const item = next.modules.find((x) => x.id === m.id);
        if (!item) return;
        item[key] = read();
        try {
          SceneSchema.validate(next);
        } catch {
          return;
        }
        if (before === null) before = snapshot();
        scene = next;
        renderModuleSoon(m.id);
      };
    el.onchange = () => {
      const next = structuredClone(scene);
      const item = next.modules.find((x) => x.id === m.id);
      if (!item) return;
      item[key] = read();
      try {
        if (type === "number" && el.value === "")
          throw new Error("数値を入力してください");
        SceneSchema.validate(next);
        if (before !== null) {
          history.push(before);
          if (history.length > 80) history.shift();
          future = [];
        } else checkpoint();
        before = null;
        scene = next;
        changed();
        render();
        status("未保存の変更があります");
      } catch (e) {
        if (before !== null) {
          scene = JSON.parse(before);
          before = null;
          render();
        }
        status(e.message, true);
        properties();
      }
    };
    if (type === "checkbox") wrapper.classList.add("check");
    wrapper.append(el);
    // A slider beside the number: dragging previews on the canvas, releasing commits.
    if (type === "number" && options.slider) {
      const [min, max, step = 1] = options.slider;
      wrapper.classList.add("wide", "slider-field");
      const range = document.createElement("input");
      range.type = "range";
      range.min = min;
      range.max = max;
      range.step = step;
      range.value = el.value;
      range.setAttribute("aria-label", label);
      range.oninput = () => {
        el.value = range.value;
        el.oninput?.();
      };
      range.onchange = () => {
        el.value = range.value;
        el.onchange();
      };
      el.addEventListener("input", () => {
        if (el.value !== "") range.value = el.value;
      });
      const row = document.createElement("span");
      row.className = "slider-row";
      row.append(range, el);
      wrapper.append(row);
    }
    $("properties").append(wrapper);
  }
  // Dropdown that shows each choice in place before it is picked: pointing at
  // (or arrowing to) a choice previews it on the canvas; leaving restores it.
  function selectField(key, label, options) {
    const wrapper = document.createElement("div");
    wrapper.className = `select-field${options.wide ? " wide" : ""}`;
    const title = document.createElement("span");
    title.className = "field-label";
    title.textContent = label;
    const button = document.createElement("button");
    button.type = "button";
    button.className = "select-button";
    button.id = `prop-${key}`;
    button.setAttribute("aria-haspopup", "listbox");
    button.setAttribute("aria-expanded", "false");
    const value = m[key] ?? options.default ?? options.choices[0][0];
    const fontOf = (k) => (options.fonts ? SceneSchema.fonts[k]?.css : "");
    const shown = options.choices.find(([v]) => v === value) || options.choices[0];
    const text = document.createElement("span");
    text.textContent = shown[1];
    text.style.fontFamily = fontOf(shown[0]);
    button.append(text);
    const list = document.createElement("div");
    list.className = "select-list";
    list.setAttribute("role", "listbox");
    list.setAttribute("aria-label", label);
    list.hidden = true;
    const id = m.id;
    const preview = (v) => options.preview !== false && previewValues(id, { [key]: v });
    const close = (restore = true) => {
      list.hidden = true;
      button.setAttribute("aria-expanded", "false");
      if (restore) endPreview();
      if (closeOpenSelect === close) closeOpenSelect = null;
    };
    const items = options.choices.map(([v, t]) => {
      const item = document.createElement("button");
      item.type = "button";
      item.className = "select-option";
      item.setAttribute("role", "option");
      item.setAttribute("aria-selected", String(v === value));
      item.tabIndex = -1;
      item.textContent = t;
      item.style.fontFamily = fontOf(v);
      item.onpointerenter = () => preview(v);
      item.onfocus = () => preview(v);
      item.onclick = () => {
        close();
        if (v !== (m[key] ?? options.default)) apply(key, v);
      };
      list.append(item);
      return item;
    });
    list.onpointerleave = () => endPreview();
    list.onkeydown = (e) => {
      const i = items.indexOf(document.activeElement);
      if (e.key === "ArrowDown" || e.key === "ArrowUp") {
        e.preventDefault();
        const n = (i + (e.key === "ArrowDown" ? 1 : -1) + items.length) % items.length;
        items[n].focus();
      } else if (e.key === "Escape") {
        e.preventDefault();
        e.stopPropagation();
        close();
        button.focus();
      } else if (e.key === "Tab") close();
    };
    button.onclick = () => {
      if (!list.hidden) return close();
      closeOpenSelect?.();
      if (options.fonts)
        SceneRenderer.loadFonts({ modules: Object.keys(SceneSchema.fonts).map((k) => ({ fontFamily: k })) });
      list.hidden = false;
      button.setAttribute("aria-expanded", "true");
      closeOpenSelect = close;
      const current = items[options.choices.findIndex(([v]) => v === value)] || items[0];
      current.scrollIntoView({ block: "nearest" });
    };
    button.onkeydown = (e) => {
      if (e.key === "ArrowDown" || e.key === "ArrowUp") {
        e.preventDefault();
        if (list.hidden) button.click();
        items[Math.max(0, options.choices.findIndex(([v]) => v === value))].focus();
      }
    };
    wrapper.append(title, button, list);
    $("properties").append(wrapper);
  }
  field("name", "レイヤー名", "text", { wide: true });
  field("x", "X 座標", "number", { min: -7680, max: 7680 });
  field("y", "Y 座標", "number", { min: -4320, max: 4320 });
  field("width", "幅", "number", { min: 10, max: 7680 });
  field("height", "高さ", "number", { min: 10, max: 4320 });
  field("visible", "表示", "checkbox");
  field("locked", "ドラッグをロック", "checkbox");
  field("opacity", "不透明度", "number", { min: 0, max: 1, step: 0.05, slider: [0, 1, 0.01] });
  if (["title", "text"].includes(m.type))
    field("text", "表示テキスト", "textarea", { wide: true });
  if (m.type === "countdown") countdownFields();
  if (m.type === "chat")
    field("maxItems", "表示する件数", "number", { min: 1, max: 30 });
  if (["title", "text", "clock", "countdown", "chat", "alerts"].includes(m.type)) {
    field("fontSize", "文字サイズ", "number", { min: 8, max: 500, slider: [8, 300] });
    colorField("color", "文字色");
    field("fontFamily", "フォント", "select", {
      wide: true,
      default: "default",
      fonts: true,
      choices: Object.entries(SceneSchema.fonts).map(([k, f]) => [k, f.label]),
    });
  }
  if (["title", "text", "clock", "countdown"].includes(m.type)) textStyleFields();
  if (m.type !== "vtuber")
    colorField("background", "背景色", true);
  if (m.type === "clock") {
    field("timezone", "タイムゾーン", "text", { wide: true });
    field("seconds", "秒を表示", "checkbox");
    field("date", "日付を表示", "checkbox");
  }
  if (m.type === "embed") {
    field("src", "ウィジェットURL（わんコメ、StreamElements など）", "text", { wide: true });
    field("embedMode", "表示方法", "select", {
      wide: true,
      preview: false,
      choices: [
        ["iframe", "この配信画面の中に表示"],
        ["guide", "枠だけ（OBSに別のブラウザソースとして追加）"],
      ],
    });
    const help = document.createElement("p");
    help.className = "muted wide";
    help.textContent =
      "コメントやスパチャ通知は、わんコメやStreamElementsなどの専用サービスで作ったOBS用URLを貼ると、この枠の位置とサイズで表示されます。ローカルで動くツールは http://localhost のURLも使えます。埋め込みを拒否するサービスで表示されない場合は「枠だけ」にして、OBSにそのURLのブラウザソースを追加し、下の「OBSのソースに配置を反映」で位置を合わせてください。";
    $("properties").append(help);
  }
  if (m.type === "image") {
    field("src", "画像URL", "text", { wide: true });
    field("fit", "画像の収め方", "select", {
      wide: true,
      choices: [
        ["contain", "全体を表示"],
        ["cover", "枠を埋める（切り抜き）"],
      ],
    });
    uploadField("src", "自分の画像・素材をアップロード（PNG/JPEG/GIF/WebP、10MBまで）");
  }
  if (m.type !== "vtuber") {
    const head = document.createElement("h3");
    head.className = "wide";
    head.textContent = "装飾画像（自作の枠・背景素材）";
    $("properties").append(head);
    uploadField("frameSrc", m.frameSrc ? "装飾画像を差し替える" : "装飾画像をアップロード");
    if (m.frameSrc) {
      field("frameLayer", "重ね方", "select", {
        choices: [
          ["front", "前面（フレーム）"],
          ["back", "背面（背景）"],
        ],
      });
      field("inset", "内側の余白(px)", "number", { min: 0, max: 1000, slider: [0, 300] });
      const remove = document.createElement("button");
      remove.type = "button";
      remove.className = "wide";
      remove.textContent = "装飾画像を外す";
      remove.onclick = () => mutate((x) => {
        delete x.frameSrc;
        delete x.frameLayer;
        delete x.inset;
      });
      $("properties").append(remove);
    }
    const hint = document.createElement("p");
    hint.className = "muted wide";
    hint.textContent = "チャンネル独自の装飾が入ったコメント欄の枠などを、この枠いっぱいに重ねます。前面なら中央が透明なフレーム素材、背面なら背景素材に向いています。";
    $("properties").append(hint);
  }

  function heading(text) {
    const head = document.createElement("h3");
    head.className = "wide";
    head.textContent = text;
    $("properties").append(head);
  }
  function hintText(text) {
    const p = document.createElement("p");
    p.className = "muted wide";
    p.textContent = text;
    $("properties").append(p);
  }

  function countdownFields() {
    const wrapper = document.createElement("label");
    wrapper.className = "wide";
    wrapper.textContent = "開始日時（この時刻までカウントダウン）";
    const input = document.createElement("input");
    input.type = "datetime-local";
    input.id = "prop-target";
    if (m.target) {
      const d = new Date(m.target);
      const pad = (n) => String(n).padStart(2, "0");
      input.value = `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
    }
    input.onchange = () => {
      const t = new Date(input.value).getTime();
      if (!Number.isFinite(t)) return status("日時を入力してください", true);
      apply("target", t);
    };
    wrapper.append(input);
    $("properties").append(wrapper);
    const quick = document.createElement("div");
    quick.className = "style-presets";
    for (const min of [5, 10, 15, 30, 60]) {
      const b = document.createElement("button");
      b.type = "button";
      b.textContent = `今から${min}分`;
      b.onclick = () => apply("target", Math.ceil((Date.now() + min * 60000) / 60000) * 60000);
      quick.append(b);
    }
    $("properties").append(quick);
    field("text", "時間になったら表示する文字", "text", { wide: true });
    hintText("OBSを開いているPCの時計で数えます。待機画面に置いて、配信開始時刻を設定してください。保存後に時刻を変えると、OBSの表示もすぐ切り替わります。");
  }

  // Font weight, alignment, outline and shadow, plus one-click looks.
  function textStyleFields() {
    heading("文字の装飾");
    const fs = m.fontSize;
    const clamp = (v, max) => Math.max(1, Math.min(max, Math.round(v)));
    const presets = [
      ["装飾なし", { strokeWidth: 0, shadowBlur: 0, shadowX: 0, shadowY: 0 }],
      ["黒フチ", { color: "#ffffff", strokeColor: "#000000", strokeWidth: clamp(fs * 0.07, 40), shadowBlur: 0, shadowX: 0, shadowY: 0 }],
      ["白フチ", { color: "#2b2b3a", strokeColor: "#ffffff", strokeWidth: clamp(fs * 0.07, 40), shadowBlur: 0, shadowX: 0, shadowY: 0 }],
      ["ポップ", { color: "#ffffff", strokeColor: "#ff6fa8", strokeWidth: clamp(fs * 0.08, 40), shadowColor: "#00000099", shadowBlur: 0, shadowX: clamp(fs * 0.06, 100), shadowY: clamp(fs * 0.06, 100) }],
      ["影", { strokeWidth: 0, shadowColor: "#000000cc", shadowBlur: clamp(fs * 0.12, 100), shadowX: clamp(fs * 0.05, 100), shadowY: clamp(fs * 0.05, 100) }],
      ["ネオン", { color: "#ffffff", strokeWidth: 0, shadowColor: "#ff4fd8", shadowBlur: clamp(fs * 0.4, 100), shadowX: 0, shadowY: 0 }],
    ];
    const row = document.createElement("div");
    row.className = "style-presets";
    for (const [label, values] of presets) {
      const b = document.createElement("button");
      b.type = "button";
      b.textContent = label;
      b.onclick = () => applyMany(values);
      // Pointing at a look shows it on the canvas before choosing.
      b.onpointerenter = b.onfocus = () => previewValues(m.id, values);
      b.onpointerleave = b.onblur = () => endPreview();
      row.append(b);
    }
    $("properties").append(row);
    field("fontWeight", "太さ", "select", {
      default: m.type === "title" ? "bold" : "normal",
      choices: [
        ["normal", "標準"],
        ["bold", "太字"],
      ],
    });
    field("align", "揃え", "select", {
      default: "left",
      choices: [
        ["left", "左"],
        ["center", "中央"],
        ["right", "右"],
      ],
    });
    colorField("strokeColor", "縁取りの色", false, "#000000");
    field("strokeWidth", "縁取りの太さ(px)", "number", { min: 0, max: 40, default: 0, slider: [0, 40] });
    colorField("shadowColor", "影の色", false, "#000000");
    field("shadowBlur", "影のぼかし(px)", "number", { min: 0, max: 100, default: 0, slider: [0, 100] });
    field("shadowX", "影の横ずれ(px)", "number", { min: -100, max: 100, default: 0, slider: [-100, 100] });
    field("shadowY", "影の縦ずれ(px)", "number", { min: -100, max: 100, default: 0, slider: [-100, 100] });
  }

  function uploadField(key, text) {
    const wrapper = document.createElement("div");
    wrapper.className = "wide upload-field";
    const title = document.createElement("span");
    title.className = "field-label";
    title.textContent = text;
    const label = document.createElement("label");
    label.className = "file-button";
    label.textContent = "画像ファイルを選ぶ";
    const input = document.createElement("input");
    input.type = "file";
    input.accept = "image/png,image/jpeg,image/gif,image/webp";
    label.append(input);
    wrapper.append(title, label);
    $("properties").append(wrapper);
    input.onchange = async () => {
      const file = input.files[0];
      if (!file) return;
      input.disabled = true;
      try {
        const url = await uploadImage(file);
        const target = scene.modules.find((x) => x.id === m.id);
        if (target) {
          checkpoint();
          target[key] = url;
          if (key === "frameSrc") {
            target.frameLayer ||= "front";
            target.inset ??= 0;
          }
          changed();
          render();
          properties();
          status("画像を追加しました。保存して配信に反映してください");
        }
      } catch (e) {
        status(e.message, true);
      } finally {
        input.disabled = false;
      }
    };
  }

  // Paint-app style colour picker (studio/colorpicker.js). Changes preview live and
  // become one undo step when the picker closes.
  function colorField(key, text, allowTransparent, fallback = "#000000") {
    const wrapper = document.createElement("div");
    wrapper.className = "color-field";
    const title = document.createElement("span");
    title.textContent = text;
    const button = document.createElement("button");
    button.type = "button";
    button.className = "color-button";
    button.id = `prop-${key}`;
    button.setAttribute("aria-label", `${text}を選ぶ`);
    const chip = document.createElement("span");
    chip.className = "color-chip";
    const code = document.createElement("span");
    const show = (value) => {
      chip.style.setProperty("--c", value);
      code.textContent = value === "transparent" ? "透明" : value;
    };
    show(m[key] ?? fallback);
    button.append(chip, code);
    const id = m.id;
    button.onclick = () => {
      if (ColorPicker.isOpen()) return ColorPicker.close(true);
      const before = snapshot();
      const original = m[key] ?? fallback;
      const set = (value) => {
        const item = scene.modules.find((x) => x.id === id);
        if (item) item[key] = value;
        return item;
      };
      ColorPicker.open(button, {
        value: original,
        label: text,
        allowTransparent,
        onInput(value) {
          if (!set(value)) return;
          show(value);
          render();
        },
        onCommit(value) {
          if (!set(value)) return;
          history.push(before);
          if (history.length > 80) history.shift();
          future = [];
          changed();
          render();
          properties();
          status("未保存の変更があります");
        },
        onCancel() {
          if (!set(original)) return;
          render();
          properties();
        },
      });
    };
    wrapper.append(title, button);
    $("properties").append(wrapper);
  }
}
async function uploadImage(file) {
  if (file.size > 10 * 1024 * 1024) throw new Error("画像は10MB以下にしてください");
  const form = new FormData();
  form.append("image", file);
  return (await request("/api/images", { method: "POST", body: form })).url;
}
// Commit one property change through validation and undo history.
function apply(key, value) {
  applyMany({ [key]: value });
}
function applyMany(values) {
  endPreview();
  const next = structuredClone(scene);
  const item = next.modules.find((x) => x.id === selected);
  if (!item) return;
  Object.assign(item, values);
  try {
    SceneSchema.validate(next);
    checkpoint();
    scene = next;
    changed();
    render();
    properties();
    status("未保存の変更があります");
  } catch (e) {
    status(e.message, true);
    properties();
  }
}
// Drop image files onto the canvas to add them as image modules.
$("viewport").addEventListener("dragover", (e) => {
  if (ready && [...e.dataTransfer.types].includes("Files")) {
    e.preventDefault();
    $("viewport").classList.add("dropping");
  }
});
$("viewport").addEventListener("dragleave", () => $("viewport").classList.remove("dropping"));
$("viewport").addEventListener("drop", async (e) => {
  $("viewport").classList.remove("dropping");
  const files = [...(e.dataTransfer?.files || [])].filter((f) => f.type.startsWith("image/"));
  if (!ready || !files.length) return;
  e.preventDefault();
  const rect = $("stage").getBoundingClientRect();
  let x = Math.round((e.clientX - rect.left) / scale);
  let y = Math.round((e.clientY - rect.top) / scale);
  for (const file of files) {
    if (scene.modules.length >= 100) return status("モジュールは100個までです", true);
    try {
      status(`${file.name} をアップロード中…`);
      const url = await uploadImage(file);
      const size = await new Promise((resolve) => {
        const img = new Image();
        img.onload = () => resolve([img.naturalWidth, img.naturalHeight]);
        img.onerror = () => resolve([400, 300]);
        img.src = url;
      });
      const fitScale = Math.min(1, (scene.width * 0.5) / size[0], (scene.height * 0.5) / size[1]);
      checkpoint();
      const m = { ...SceneSchema.create("image"), name: file.name.replace(/\.[^.]+$/, "").slice(0, 80) || "画像", src: url, x, y, width: Math.max(10, Math.round(size[0] * fitScale)), height: Math.max(10, Math.round(size[1] * fitScale)) };
      scene.modules.push(m);
      selected = m.id;
      x += 30;
      y += 30;
      changed();
      render();
      properties();
      status("素材を追加しました。保存して配信に反映してください");
    } catch (err) {
      status(err.message, true);
    }
  }
});
for (const [type, label] of Object.entries(labels)) {
  const b = document.createElement("button");
  b.textContent = label;
  b.dataset.type = type;
  b.hidden = type === "chat" || type === "alerts";
  b.disabled = true;
  b.onclick = () => {
    if (scene.modules.length >= 100)
      return status("モジュールは100個までです", true);
    checkpoint();
    const m = SceneSchema.create(type);
    scene.modules.push(m);
    selected = m.id;
    changed();
    render();
    properties();
  };
  $("add").append(b);
}
$("properties").onsubmit = (e) => e.preventDefault();
// Saves the open scene; resolves to false (with a status message) on failure.
async function saveScene() {
  if (!ready || sceneId === null) return false;
  closeOpenSelect?.();
  endPreview();
  const value = snapshot();
  $("save").disabled = true;
  try {
    SceneSchema.validate(scene);
    const r = await request(`/api/scenes/${sceneId}`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: value,
    });
    if (snapshot() === value) {
      dirty = false;
      $("save").textContent = "保存して配信に反映";
    }
    status(
      r.overlays
        ? `保存しました。開いているOBS画面（${r.overlays}）に反映しました`
        : "保存しました。OBSでこのシーンのURLを開くと表示されます",
    );
    return true;
  } catch (e) {
    status(e.message, true);
    return false;
  } finally {
    $("save").disabled = false;
  }
}
$("save").onclick = saveScene;
for (const [id, key] of [
  ["canvas-width", "width"],
  ["canvas-height", "height"],
])
  $(id).onchange = () => {
    if (!ready) return;
    const next = structuredClone(scene);
    next[key] = Number($(id).value);
    try {
      SceneSchema.validate(next);
      checkpoint();
      scene = next;
      changed();
      render();
    } catch (e) {
      status(e.message, true);
      render();
    }
  };
function mutate(fn) {
  if (!current()) return;
  checkpoint();
  fn(current());
  changed();
  render();
  properties();
}
$("duplicate").onclick = () => {
  if (scene.modules.length >= 100)
    return status("モジュールは100個までです", true);
  mutate((m) => {
    const copy = {
      ...m,
      id: crypto.randomUUID(),
      name: m.name + " コピー",
      x: Math.min(7680, m.x + 20),
      y: Math.min(4320, m.y + 20),
    };
    scene.modules.push(copy);
    selected = copy.id;
  });
};
$("remove").onclick = () =>
  mutate((m) => {
    scene.modules = scene.modules.filter((x) => x.id !== m.id);
    selected = null;
  });
$("front").onclick = () =>
  mutate((m) => {
    scene.modules = scene.modules.filter((x) => x.id !== m.id);
    scene.modules.push(m);
  });
$("back").onclick = () =>
  mutate((m) => {
    scene.modules = scene.modules.filter((x) => x.id !== m.id);
    scene.modules.unshift(m);
  });
function travel(from, to) {
  if (!from.length) return;
  to.push(snapshot());
  scene = JSON.parse(from.pop());
  changed();
  render();
  properties();
}
$("undo").onclick = () => travel(history, future);
$("redo").onclick = () => travel(future, history);
let drag;
$("stage").onpointerdown = (e) => {
  const el = e.target.closest(".module");
  if (!el) return;
  selected = el.dataset.id;
  properties();
  $("stage")
    .querySelectorAll(".selected")
    .forEach((x) => x.classList.remove("selected"));
  el.classList.add("selected");
  const m = current();
  if (m.locked) {
    render();
    return;
  }
  drag = {
    el,
    id: m.id,
    startX: e.clientX,
    startY: e.clientY,
    x: m.x,
    y: m.y,
    width: m.width,
    height: m.height,
    resize: e.target.classList.contains("resize-handle") ? e.target.dataset.dir || "se" : null,
    targets: snapTargets(m.id),
    before: snapshot(),
    moved: false,
  };
  el.setPointerCapture(e.pointerId);
  e.preventDefault();
};
$("stage").onpointermove = (e) => {
  if (!drag) return;
  const m = scene.modules.find((x) => x.id === drag.id);
  const dx = (e.clientX - drag.startX) / scale,
    dy = (e.clientY - drag.startY) / scale;
  if (!drag.moved && Math.abs(dx) + Math.abs(dy) < 2) return;
  drag.moved = true;
  const limit = SNAP_PX / scale;
  const lines = [];
  if (drag.resize) {
    const dir = drag.resize;
    let L = drag.x,
      T = drag.y,
      R = drag.x + drag.width,
      B = drag.y + drag.height;
    if (dir.includes("e")) R += dx;
    if (dir.includes("w")) L += dx;
    if (dir.includes("s")) B += dy;
    if (dir.includes("n")) T += dy;
    if (e.shiftKey) {
      // Keep the aspect ratio, anchored on the opposite side (or the centre).
      const ratio = drag.width / drag.height;
      let w = R - L,
        h = B - T;
      if (dir.length === 2) {
        if (Math.abs(w / drag.width) >= Math.abs(h / drag.height)) h = w / ratio;
        else w = h * ratio;
      } else if (/[ew]/.test(dir)) h = w / ratio;
      else w = h * ratio;
      w = Math.max(10, w);
      h = Math.max(10, h);
      if (dir.includes("w")) L = R - w;
      else if (dir.includes("e")) R = L + w;
      else (L = drag.x + drag.width / 2 - w / 2), (R = L + w);
      if (dir.includes("n")) T = B - h;
      else if (dir.includes("s")) B = T + h;
      else (T = drag.y + drag.height / 2 - h / 2), (B = T + h);
    } else if (!e.altKey) {
      const { xs, ys } = drag.targets;
      const snapEdge = (value, targets, axis) => {
        const hit = nearest([value], targets, limit);
        if (!hit) return value;
        lines.push([axis, hit.t]);
        return value + hit.d;
      };
      if (dir.includes("e")) R = snapEdge(R, xs, "x");
      if (dir.includes("w")) L = snapEdge(L, xs, "x");
      if (dir.includes("s")) B = snapEdge(B, ys, "y");
      if (dir.includes("n")) T = snapEdge(T, ys, "y");
    }
    if (R - L < 10) dir.includes("w") ? (L = R - 10) : (R = L + 10);
    if (B - T < 10) dir.includes("n") ? (T = B - 10) : (B = T + 10);
    m.x = Math.round(Math.max(-7680, Math.min(7680, L)));
    m.y = Math.round(Math.max(-4320, Math.min(4320, T)));
    m.width = Math.round(Math.max(10, Math.min(7680, R - L)));
    m.height = Math.round(Math.max(10, Math.min(4320, B - T)));
    Object.assign(drag.el.style, {
      left: m.x + "px",
      top: m.y + "px",
      width: m.width + "px",
      height: m.height + "px",
    });
  } else {
    let x = drag.x + dx,
      y = drag.y + dy;
    if (!e.altKey) {
      const { xs, ys } = drag.targets;
      const sx = nearest([x, x + m.width / 2, x + m.width], xs, limit);
      if (sx) (x += sx.d), lines.push(["x", sx.t]);
      const sy = nearest([y, y + m.height / 2, y + m.height], ys, limit);
      if (sy) (y += sy.d), lines.push(["y", sy.t]);
    }
    m.x = Math.round(Math.max(-7680, Math.min(7680, x)));
    m.y = Math.round(Math.max(-4320, Math.min(4320, y)));
    drag.el.style.left = m.x + "px";
    drag.el.style.top = m.y + "px";
  }
  showGuides(lines);
};
// Snapping: module edges and centres stick to the canvas edges/centre and to the
// edges/centres of other visible modules within SNAP_PX screen pixels.
const SNAP_PX = 8;
function snapTargets(id) {
  const xs = [0, scene.width / 2, scene.width],
    ys = [0, scene.height / 2, scene.height];
  for (const o of scene.modules) {
    if (o.id === id || !o.visible) continue;
    xs.push(o.x, o.x + o.width / 2, o.x + o.width);
    ys.push(o.y, o.y + o.height / 2, o.y + o.height);
  }
  return { xs, ys };
}
function nearest(edges, targets, limit) {
  let best = null;
  for (const edge of edges)
    for (const t of targets) {
      const d = t - edge;
      if (Math.abs(d) <= limit && (!best || Math.abs(d) < Math.abs(best.d))) best = { d, t };
    }
  return best;
}
function showGuides(lines) {
  const box = $("guides");
  box.replaceChildren();
  const seen = new Set();
  for (const [axis, pos] of lines) {
    const k = axis + pos;
    if (seen.has(k)) continue;
    seen.add(k);
    const line = document.createElement("div");
    line.className = `guide ${axis}`;
    line.style[axis === "x" ? "left" : "top"] = `${pos * scale}px`;
    box.append(line);
  }
}
function endDrag() {
  showGuides([]);
  if (!drag) return;
  if (drag.moved) {
    history.push(drag.before);
    if (history.length > 80) history.shift();
    future = [];
    changed();
  }
  drag = null;
  render();
  properties();
}
$("stage").onpointerup = endDrag;
$("stage").onpointercancel = endDrag;
document.addEventListener("keydown", (e) => {
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "s") {
    e.preventDefault();
    if (!ready || ColorPicker.isOpen()) return;
    // Leaving the field commits a value that is still being typed.
    document.activeElement?.blur?.();
    saveScene();
    return;
  }
  if (/INPUT|TEXTAREA|SELECT/.test(e.target.tagName) || !ready || ColorPicker.isOpen()) return;
  if (document.querySelector("dialog[open]")) return;
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "d") {
    e.preventDefault();
    if (current()) $("duplicate").click();
  } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "z") {
    e.preventDefault();
    e.shiftKey ? travel(future, history) : travel(history, future);
  } else if (e.key === "Delete") $("remove").click();
  else if (
    ["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown"].includes(e.key) &&
    current() &&
    !current().locked
  ) {
    e.preventDefault();
    mutate((m) => {
      const n = e.shiftKey ? 10 : 1;
      m.x = Math.max(
        -7680,
        Math.min(7680, m.x + ({ ArrowLeft: -n, ArrowRight: n }[e.key] || 0)),
      );
      m.y = Math.max(
        -4320,
        Math.min(4320, m.y + ({ ArrowUp: -n, ArrowDown: n }[e.key] || 0)),
      );
    });
  }
});
function setOverlayPath(p) {
  $("overlay-url").value = location.origin + p;
  $("open-overlay").href = p;
}
$("reveal").onclick = () => {
  const hidden = $("overlay-url").type === "password";
  $("overlay-url").type = hidden ? "text" : "password";
  $("reveal").textContent = hidden ? "隠す" : "表示";
};
$("rotate").onclick = async () => {
  if (!confirm("このシーンのOBS用URLを作り直します。今のURLはすぐに使えなくなり、OBSのブラウザソースに新しいURLを貼り直す必要があります。続けますか？")) return;
  try {
    const { overlayPath } = await request(`/api/scenes/${sceneId}/rotate`, { method: "POST" });
    setOverlayPath(overlayPath);
    const info = scenes.find((x) => x.id === sceneId);
    if (info) info.overlayPath = overlayPath;
    status("新しいOBS用URLを発行しました。OBSに貼り直してください");
  } catch (e) {
    status(e.message, true);
  }
};
$("copy").onclick = async () => {
  try {
    await navigator.clipboard.writeText($("overlay-url").value);
    // Keep the key off screen while streaming the editor.
    status("OBS用URLをコピーしました");
  } catch {
    $("overlay-url").type = "text";
    $("overlay-url").select();
    status("URLを選択しました。Ctrl+Cでコピーできます");
  }
};
$("export").onclick = () => {
  if (!ready) return;
  const url = URL.createObjectURL(
    new Blob([JSON.stringify(scene, null, 2)], { type: "application/json" }),
  );
  const a = document.createElement("a");
  a.href = url;
  a.download = `streaming-screen-${scenes.find((x) => x.id === sceneId)?.name || "scene"}.json`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
};
$("import").onchange = async () => {
  try {
    if (!ready) return;
    const f = $("import").files[0];
    if (!f) return;
    if (f.size > 512 * 1024) throw new Error("JSONは512KB以下にしてください");
    const next = SceneSchema.validate(JSON.parse(await f.text()));
    checkpoint();
    scene = next;
    selected = null;
    changed();
    render();
    properties();
    status("レイアウトを読み込みました。確認後に保存してください");
  } catch (e) {
    status(e.message, true);
  } finally {
    $("import").value = "";
  }
};
window.addEventListener("beforeunload", (e) => {
  if (dirty) {
    e.preventDefault();
    e.returnValue = "";
  }
});
new ResizeObserver(fit).observe($("canvas-area"));
wideLayout.addEventListener("change", fit);
$("obs-open").onclick = () => $("obs-dialog").showModal();
$("more-open").onclick = () => $("more-dialog").showModal();
setInterval(() => {
  if (scene) SceneRenderer.tick($("stage"), scene);
}, 1000);
let obs, obsScene;
$("obs-connect").onclick = async () => {
  $("obs-connect").disabled = true;
  try {
    obs?.close();
    obs = new OBSConnection();
    await obs.connect($("obs-url").value, $("obs-password").value);
    const result = await obs.call("GetCurrentProgramScene");
    obsScene = result.currentProgramSceneName;
    const list = await obs.call("GetSceneItemList", { sceneName: obsScene });
    $("obs-source").replaceChildren();
    for (const source of list.sceneItems) {
      const option = document.createElement("option");
      option.value = source.sceneItemId;
      option.textContent = source.sourceName;
      $("obs-source").append(option);
    }
    status(
      `OBS接続済み: ${obsScene}。VTube Studioのキャプチャソースを選択してください`,
    );
  } catch (e) {
    status(e.message, true);
  } finally {
    $("obs-connect").disabled = false;
  }
};
$("obs-apply").onclick = async () => {
  const m = current();
  if (!["vtuber", "embed"].includes(m?.type)) return;
  try {
    if (!obs || !$("obs-source").value)
      throw new Error("OBSへ接続してソースを選択してください");
    const video = await obs.call("GetVideoSettings");
    if (video.baseWidth !== scene.width || video.baseHeight !== scene.height)
      throw new Error(
        `OBS基本キャンバス ${video.baseWidth}×${video.baseHeight} とエディターのサイズを合わせてください`,
      );
    await obs.call("SetSceneItemTransform", {
      sceneName: obsScene,
      sceneItemId: Number($("obs-source").value),
      sceneItemTransform: {
        positionX: m.x,
        positionY: m.y,
        rotation: 0,
        alignment: 5,
        boundsType: "OBS_BOUNDS_SCALE_INNER",
        boundsAlignment: 0,
        boundsWidth: m.width,
        boundsHeight: m.height,
        cropLeft: 0,
        cropRight: 0,
        cropTop: 0,
        cropBottom: 0,
      },
    });
    status(
      "OBSソースの位置とサイズを反映しました（表示・不透明度・重なり順はOBSで設定）",
    );
  } catch (e) {
    status(e.message, true);
  }
};
$("save").disabled = true;
Promise.all([loadScenes(), loadMe()])
  .then(async () => {
    const last = Number(localStorage.getItem("ss-last-scene"));
    const v = await openScene(scenes.some((x) => x.id === last) ? last : scenes[0].id);
    ready = true;
    $("save").disabled = false;
    $("add")
      .querySelectorAll("button")
      .forEach((b) => (b.disabled = false));
    renderSceneBar();
    status("準備できました。モジュールを追加して配信画面を作りましょう");
    if (v.isNew && scenes.length === 1 && !sessionStorage.getItem("ss-templates-shown")) {
      sessionStorage.setItem("ss-templates-shown", "1");
      openTemplates("replace");
    }
  })
  .catch((e) =>
    status(
      "読み込みに失敗しました。再読み込みしてください: " + e.message,
      true,
    ),
  );

// ---- Scenes (one OBS URL each) ----
async function loadScenes() {
  const r = await request("/api/scenes");
  scenes = r.scenes;
  maxScenes = r.max;
  renderSceneBar();
}
function renderSceneBar() {
  const tabs = $("scene-tabs");
  tabs.replaceChildren();
  for (const info of scenes) {
    const b = document.createElement("button");
    b.setAttribute("role", "tab");
    b.setAttribute("aria-selected", String(info.id === sceneId));
    b.textContent = info.name;
    b.title = `${info.name}（モジュール ${info.modules}個）`;
    b.onclick = () => switchScene(info.id);
    tabs.append(b);
  }
  const i = scenes.findIndex((x) => x.id === sceneId);
  $("scene-add").disabled = !ready || scenes.length >= maxScenes;
  $("scene-duplicate").disabled = !ready || scenes.length >= maxScenes;
  $("scene-rename").disabled = !ready;
  $("scene-delete").disabled = !ready || scenes.length <= 1;
  $("scene-left").disabled = !ready || i <= 0;
  $("scene-right").disabled = !ready || i < 0 || i >= scenes.length - 1;
  const name = scenes[i]?.name;
  $("overlay-scene").textContent = name ? `「${name}」シーン用` : "";
}
async function openScene(id) {
  const v = await request(`/api/scenes/${id}`);
  scene = SceneSchema.validate(v.scene);
  sceneId = v.id;
  history = [];
  future = [];
  selected = null;
  dirty = false;
  $("save").textContent = "保存して配信に反映";
  setOverlayPath(v.overlayPath);
  localStorage.setItem("ss-last-scene", String(v.id));
  renderSceneBar();
  render();
  properties();
  return v;
}
// Unsaved changes are saved first, so switching never loses work.
async function switchScene(id) {
  if (!ready || id === sceneId) return;
  if (dirty && !(await saveScene())) return;
  try {
    const v = await openScene(id);
    status(`「${v.name}」シーンを開きました。OBSではこのシーン用のURLを使います`);
  } catch (e) {
    status(e.message, true);
  }
}
async function createScene(name, data) {
  if (scenes.length >= maxScenes) throw new Error(`シーンは${maxScenes}個までです`);
  const created = await request("/api/scenes", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ name, scene: data }),
  });
  scenes.push(created);
  return created;
}
$("scene-add").onclick = () => ready && openTemplates("new");
$("scene-rename").onclick = async () => {
  const info = scenes.find((x) => x.id === sceneId);
  const name = prompt("シーン名（40文字まで）", info?.name || "")?.trim();
  if (!name || name === info?.name) return;
  try {
    const r = await request(`/api/scenes/${sceneId}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name }),
    });
    info.name = r.name;
    renderSceneBar();
    status("シーン名を変更しました");
  } catch (e) {
    status(e.message, true);
  }
};
$("scene-duplicate").onclick = async () => {
  const info = scenes.find((x) => x.id === sceneId);
  try {
    SceneSchema.validate(scene);
    const created = await createScene(`${info.name} コピー`.slice(0, 40), scene);
    await switchScene(created.id);
    status("シーンを複製しました。新しいシーンには別のOBS用URLが付きます");
  } catch (e) {
    status(e.message, true);
  }
};
$("scene-delete").onclick = async () => {
  const info = scenes.find((x) => x.id === sceneId);
  if (!confirm(`「${info.name}」シーンを削除します。このシーンのOBS用URLは使えなくなります。元に戻せません。続けますか？`)) return;
  try {
    await request(`/api/scenes/${sceneId}`, { method: "DELETE" });
    dirty = false;
    scenes = scenes.filter((x) => x.id !== sceneId);
    await openScene(scenes[0].id);
    status(`「${info.name}」シーンを削除しました`);
  } catch (e) {
    status(e.message, true);
  }
};
for (const [id, step] of [["scene-left", -1], ["scene-right", 1]])
  $(id).onclick = async () => {
    const i = scenes.findIndex((x) => x.id === sceneId);
    const j = i + step;
    if (i < 0 || j < 0 || j >= scenes.length) return;
    const next = [...scenes];
    [next[i], next[j]] = [next[j], next[i]];
    try {
      await request("/api/scenes/order", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ids: next.map((x) => x.id) }),
      });
      scenes = next;
      renderSceneBar();
    } catch (e) {
      status(e.message, true);
    }
  };

// ---- Templates ----
const blankTemplate = {
  id: "blank",
  name: "空のシーン",
  description: "何も置かれていないシーンから自由に作ります。",
  build: () => ({ version: 1, width: scene?.width || 1920, height: scene?.height || 1080, modules: [] }),
};
function templateMode() {
  return document.querySelector('input[name="template-mode"]:checked').value;
}
function updateTemplateHelp() {
  $("template-help").textContent =
    templateMode() === "new"
      ? "選んだテンプレートを新しいシーン（専用のOBS用URL付き）として追加します。選んだあとも自由に編集できます。"
      : "今開いているシーンのレイアウトを置き換えます。保存するまで配信には反映されません。";
}
for (const r of document.querySelectorAll('input[name="template-mode"]')) r.onchange = updateTemplateHelp;
function openTemplates(mode = "new") {
  document.querySelector(`input[name="template-mode"][value="${mode}"]`).checked = true;
  updateTemplateHelp();
  $("templates-title").textContent = mode === "new" ? "シーンを追加" : "テンプレートから始める";
  const list = $("template-list");
  list.replaceChildren();
  for (const t of [blankTemplate, ...SceneTemplates]) {
    const b = document.createElement("button");
    const thumb = document.createElement("div");
    thumb.className = "thumb";
    const inner = document.createElement("div");
    thumb.append(inner);
    const sample = adaptToFeatures(t.build());
    SceneRenderer.render(inner, sample, true);
    inner.querySelectorAll(".resize-handle").forEach((h) => h.remove());
    const title = document.createElement("strong");
    title.textContent = t.name;
    const desc = document.createElement("span");
    desc.className = "muted";
    desc.textContent = t.description;
    b.append(thumb, title, desc);
    b.onclick = async () => {
      if (templateMode() === "new") {
        try {
          const created = await createScene(t.sceneName || t.name, adaptToFeatures(t.build()));
          $("templates").close();
          await switchScene(created.id);
          status(`「${created.name}」シーンを追加しました。編集して保存し、このシーン用のURLをOBSに貼ってください`);
        } catch (e) {
          status(e.message, true);
          $("templates").close();
        }
        return;
      }
      checkpoint();
      scene = adaptToFeatures(t.build());
      selected = null;
      changed();
      render();
      properties();
      $("templates").close();
      status(`テンプレート「${t.name}」を読み込みました。編集して保存してください`);
    };
    list.append(b);
    requestAnimationFrame(() => {
      inner.style.transform = `scale(${thumb.clientWidth / sample.width})`;
    });
  }
  $("templates").showModal();
}
$("templates-open").onclick = () => ready && openTemplates("replace");
// Adds the usual set for one stream: waiting, main and ending scenes.
$("template-set").onclick = async () => {
  const set = [["waiting", "待機"], ["talk", "本編"], ["ending", "エンディング"]];
  // An untouched empty scene (e.g. a new account's first one) becomes "待機",
  // so its OBS URL keeps working.
  const reuse = !dirty && scene.modules.length === 0;
  if (scenes.length + set.length - (reuse ? 1 : 0) > maxScenes) return status(`シーンは${maxScenes}個までです`, true);
  $("template-set").disabled = true;
  try {
    let first;
    for (const [id, name] of set) {
      const data = adaptToFeatures(SceneTemplates.find((x) => x.id === id).build());
      if (reuse && !first) {
        await request(`/api/scenes/${sceneId}`, { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify(data) });
        await request(`/api/scenes/${sceneId}`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ name }) });
        first = scenes.find((x) => x.id === sceneId);
        first.name = name;
        first.modules = data.modules.length;
        continue;
      }
      const created = await createScene(name, data);
      first ||= created;
    }
    $("templates").close();
    if (first.id === sceneId) await openScene(sceneId);
    else await switchScene(first.id);
    status("「待機」「本編」「エンディング」の3シーンを追加しました。それぞれのURLをOBSの各シーンに貼ってください");
  } catch (e) {
    status(e.message, true);
  } finally {
    $("template-set").disabled = false;
  }
};

// ---- Account & YouTube ----
async function loadMe() {
  try {
    const me = await request("/api/me");
    $("me").textContent = me.name;
    features = me.features || features;
    $("yt-section").hidden = !features.youtube;
    for (const b of $("add").querySelectorAll("button"))
      if (["chat", "alerts"].includes(b.dataset.type)) b.hidden = !features.youtube;
    if (!features.youtube) return;
    const yt = me.youtube;
    $("yt-connect").hidden = yt.connected;
    $("yt-disconnect").hidden = !yt.connected;
    $("yt-toggle-wrap").hidden = !yt.connected;
    $("yt-toggle").checked = yt.enabled;
    $("yt-state").textContent = yt.connected
      ? `連携中：${yt.channelTitle || "YouTubeチャンネル"}`
      : "未連携です。コメント欄・スパチャ通知を使うにはYouTubeを連携してください（読み取り専用）";
    if (yt.connected && yt.enabled) pollYoutubeStatus();
  } catch (e) {
    status(e.message, true);
  }
}
let ytTimer;
async function pollYoutubeStatus() {
  clearTimeout(ytTimer);
  if (!$("yt-toggle").checked) return;
  try {
    const s = await request("/api/youtube/status");
    $("yt-state").textContent = s.running
      ? s.message
      : s.overlays
        ? "準備中…"
        : "OBSで配信画面を開くとコメント取得を開始します";
    $("yt-state").classList.toggle("error", s.level === "error");
  } catch {}
  ytTimer = setTimeout(pollYoutubeStatus, 8000);
}
$("yt-connect").onclick = () => {
  if (dirty && !confirm("未保存の変更があります。保存せずにYouTube連携へ進みますか？")) return;
  dirty = false;
  location.href = "/auth/youtube";
};
$("yt-toggle").onchange = async () => {
  try {
    await request("/api/youtube/enabled", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ enabled: $("yt-toggle").checked }),
    });
    loadMe();
  } catch (e) {
    $("yt-toggle").checked = !$("yt-toggle").checked;
    status(e.message, true);
  }
};
$("yt-disconnect").onclick = async () => {
  if (!confirm("YouTube連携を解除しますか？コメント取得は停止します。")) return;
  await request("/api/youtube/disconnect", { method: "POST" }).catch((e) => status(e.message, true));
  loadMe();
};
for (const [id, kind] of [["test-chat", "chat"], ["test-toast", "toast"]])
  $(id).onclick = async () => {
    try {
      const r = await request("/api/test-event", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ kind }),
      });
      status(
        r.overlays
          ? "テストを送信しました。OBSの画面を確認してください（保存済みのレイアウトにコメント欄・通知モジュールが必要です）"
          : "OBSの配信画面が開かれていません。URLをOBSのブラウザソースに設定してください",
        !r.overlays,
      );
    } catch (e) {
      status(e.message, true);
    }
  };
$("logout").onclick = async () => {
  if (dirty && !confirm("未保存の変更があります。ログアウトしますか？")) return;
  dirty = false;
  await fetch("/auth/logout", { method: "POST" });
  location.href = "/";
};
$("delete-account").onclick = async () => {
  const answer = prompt("アカウント、レイアウト、アップロード画像、YouTube連携をすべて削除します。元に戻せません。\n続けるには DELETE と入力してください");
  if (answer !== "DELETE") return;
  try {
    await request("/api/account", {
      method: "DELETE",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ confirm: "DELETE" }),
    });
    dirty = false;
    location.href = "/?deleted=1";
  } catch (e) {
    status(e.message, true);
  }
};
{
  const p = new URLSearchParams(location.search).get("youtube");
  const messages = {
    connected: "YouTubeを連携しました。「コメント取得をON」にするとOBS表示中にコメントを取得します",
    cancelled: "YouTube連携をキャンセルしました",
    "missing-permission": "YouTubeの権限が付与されませんでした。もう一度連携し、許可にチェックを入れてください",
  };
  if (messages[p]) setTimeout(() => status(messages[p], p !== "connected"), 600);
  if (p) window.history.replaceState(null, "", "/studio/legacy");
}

