"use strict";
const $ = (id) => document.getElementById(id);
let scene,
  selected,
  dirty = false,
  ready = false,
  scale = 1,
  history = [],
  future = [];
const labels = {
  title: "T  表題",
  text: "≡  テキスト",
  clock: "◷  時計",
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
function status(message, error = false) {
  $("status").textContent = message;
  $("status").classList.toggle("error", error);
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
function fit() {
  if (!scene) return;
  scale = $("viewport").clientWidth / scene.width;
  $("stage").style.transform = `scale(${scale})`;
  $("viewport").style.height = `${scene.height * scale}px`;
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
function properties() {
  const m = current();
  $("properties").hidden = !m;
  $("empty").hidden = !!m;
  $("obs-panel").hidden = !["vtuber", "embed"].includes(m?.type);
  $("properties").replaceChildren();
  if (!m) return;
  function field(key, label, type = "text", options = {}) {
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
    else el.value = m[key];
    if (options.min !== undefined) el.min = options.min;
    if (options.max !== undefined) el.max = options.max;
    if (options.step) el.step = options.step;
    el.onchange = () => {
      const next = structuredClone(scene);
      const item = next.modules.find((x) => x.id === m.id);
      item[key] =
        type === "checkbox"
          ? el.checked
          : type === "number"
            ? key === "maxItems"
              ? Math.round(Number(el.value))
              : Number(el.value)
            : el.value;
      try {
        if (type === "number" && el.value === "")
          throw new Error("数値を入力してください");
        SceneSchema.validate(next);
        checkpoint();
        scene = next;
        changed();
        render();
        status("未保存の変更があります");
      } catch (e) {
        status(e.message, true);
        properties();
      }
    };
    wrapper.append(el);
    $("properties").append(wrapper);
  }
  field("name", "レイヤー名", "text", { wide: true });
  field("x", "X 座標", "number", { min: -7680, max: 7680 });
  field("y", "Y 座標", "number", { min: -4320, max: 4320 });
  field("width", "幅", "number", { min: 10, max: 7680 });
  field("height", "高さ", "number", { min: 10, max: 4320 });
  field("visible", "表示", "checkbox");
  field("locked", "ドラッグをロック", "checkbox");
  field("opacity", "不透明度", "number", { min: 0, max: 1, step: 0.05 });
  if (["title", "text"].includes(m.type))
    field("text", "表示テキスト", "textarea", { wide: true });
  if (m.type === "chat")
    field("maxItems", "表示する件数", "number", { min: 1, max: 30 });
  if (["title", "text", "clock", "chat", "alerts"].includes(m.type)) {
    field("fontSize", "文字サイズ", "number", { min: 8, max: 500 });
    colorField("color", "文字色");
  }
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
      field("inset", "内側の余白(px)", "number", { min: 0, max: 1000 });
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

  function uploadField(key, text) {
    const label = document.createElement("label");
    label.className = "wide";
    label.textContent = text;
    const input = document.createElement("input");
    input.type = "file";
    input.accept = "image/png,image/jpeg,image/gif,image/webp";
    label.append(input);
    $("properties").append(label);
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
  function colorField(key, text, allowTransparent) {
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
    show(m[key]);
    button.append(chip, code);
    const id = m.id;
    button.onclick = () => {
      if (ColorPicker.isOpen()) return ColorPicker.close(true);
      const before = snapshot();
      const original = m[key];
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
  const next = structuredClone(scene);
  const item = next.modules.find((x) => x.id === selected);
  if (!item) return;
  item[key] = value;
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
$("save").onclick = async () => {
  if (!ready) return;
  const value = snapshot();
  $("save").disabled = true;
  try {
    SceneSchema.validate(scene);
    const r = await request("/api/scene", {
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
        : "保存しました。OBSでURLを開くと表示されます",
    );
  } catch (e) {
    status(e.message, true);
  } finally {
    $("save").disabled = false;
  }
};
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
    resize: e.target.classList.contains("resize-handle"),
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
  if (drag.resize) {
    m.width = Math.round(Math.max(10, Math.min(7680, drag.width + dx)));
    m.height = Math.round(Math.max(10, Math.min(4320, drag.height + dy)));
    drag.el.style.width = m.width + "px";
    drag.el.style.height = m.height + "px";
  } else {
    m.x = Math.round(Math.max(-7680, Math.min(7680, drag.x + dx)));
    m.y = Math.round(Math.max(-4320, Math.min(4320, drag.y + dy)));
    drag.el.style.left = m.x + "px";
    drag.el.style.top = m.y + "px";
  }
};
function endDrag() {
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
  if (/INPUT|TEXTAREA|SELECT/.test(e.target.tagName) || !ready || ColorPicker.isOpen()) return;
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "z") {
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
  if (!confirm("OBS用URLを作り直します。今のURLはすぐに使えなくなり、OBSのブラウザソースに新しいURLを貼り直す必要があります。続けますか？")) return;
  try {
    const { overlayPath } = await request("/api/overlay-key/rotate", { method: "POST" });
    setOverlayPath(overlayPath);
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
  a.download = "streaming-screen.json";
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
new ResizeObserver(fit).observe($("viewport"));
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
Promise.all([request("/api/scene"), loadMe()])
  .then(([value]) => {
    scene = SceneSchema.validate(value.scene);
    setOverlayPath(value.overlayPath);
    if (value.isNew && !sessionStorage.getItem("ss-templates-shown")) {
      sessionStorage.setItem("ss-templates-shown", "1");
      openTemplates();
    }
    ready = true;
    $("save").disabled = false;
    $("add")
      .querySelectorAll("button")
      .forEach((b) => (b.disabled = false));
    render();
    status("準備できました。モジュールを追加して配信画面を作りましょう");
  })
  .catch((e) =>
    status(
      "読み込みに失敗しました。再読み込みしてください: " + e.message,
      true,
    ),
  );

// ---- Templates ----
function openTemplates() {
  const list = $("template-list");
  list.replaceChildren();
  for (const t of SceneTemplates) {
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
    b.onclick = () => {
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
$("templates-open").onclick = () => ready && openTemplates();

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
  if (p) window.history.replaceState(null, "", "/studio");
}

