"use strict";
// Paint-app style colour picker: hue ring around a saturation/brightness square,
// opacity bar, eyedropper, recent and saved colours. Values are #rrggbb, #rrggbbaa or "transparent".
(function (root) {
  const RECENT = "ss.recentColors";
  const SAVED = "ss.savedColors";
  const BASIC = [
    "#ffffff", "#c8ced8", "#7a8494", "#000000", "#ff4d4d", "#ff9f43", "#ffd54a", "#a8e05f",
    "#2ecc71", "#a2f4dd", "#4fc3f7", "#3d7bff", "#8e6cff", "#ff6bd6", "#ff6b81", "#18273d",
  ];
  const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
  const hex2 = (n) => Math.round(clamp(n, 0, 255)).toString(16).padStart(2, "0");

  function parse(value) {
    if (value === "transparent") return { r: 0, g: 0, b: 0, a: 0 };
    const m = /^#([0-9a-f]{6})([0-9a-f]{2})?$/i.exec(value || "");
    if (!m) return null;
    const n = parseInt(m[1], 16);
    return { r: n >> 16, g: (n >> 8) & 255, b: n & 255, a: m[2] ? parseInt(m[2], 16) / 255 : 1 };
  }
  function format({ r, g, b, a }) {
    const base = `#${hex2(r)}${hex2(g)}${hex2(b)}`;
    return a >= 1 ? base : `${base}${hex2(a * 255)}`;
  }
  function rgbToHsv({ r, g, b }) {
    r /= 255; g /= 255; b /= 255;
    const max = Math.max(r, g, b), d = max - Math.min(r, g, b);
    let h = 0;
    if (d) {
      if (max === r) h = ((g - b) / d) % 6;
      else if (max === g) h = (b - r) / d + 2;
      else h = (r - g) / d + 4;
      h = (h * 60 + 360) % 360;
    }
    return { h, s: max ? d / max : 0, v: max };
  }
  function hsvToRgb(h, s, v) {
    const f = (n) => {
      const k = (n + h / 60) % 6;
      return (v - v * s * Math.max(0, Math.min(k, 4 - k, 1))) * 255;
    };
    return { r: f(5), g: f(3), b: f(1) };
  }
  function load(key) {
    try {
      const list = JSON.parse(localStorage.getItem(key) || "[]");
      return Array.isArray(list) ? list.filter((c) => parse(c)) : [];
    } catch {
      return [];
    }
  }
  function store(key, list) {
    try {
      localStorage.setItem(key, JSON.stringify(list));
    } catch {}
  }
  function el(tag, className, attrs = {}) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    for (const [k, v] of Object.entries(attrs)) node.setAttribute(k, v);
    return node;
  }
  // Drag helper: calls fn(event) on press and every move until release.
  function drag(target, fn, done) {
    target.addEventListener("pointerdown", (e) => {
      if (e.button !== 0) return;
      e.preventDefault();
      target.setPointerCapture(e.pointerId);
      fn(e);
      const move = (ev) => fn(ev);
      const up = () => {
        target.removeEventListener("pointermove", move);
        target.removeEventListener("pointerup", up);
        target.removeEventListener("pointercancel", up);
        done?.();
      };
      target.addEventListener("pointermove", move);
      target.addEventListener("pointerup", up);
      target.addEventListener("pointercancel", up);
    });
  }

  let active = null;
  function close(commit) {
    if (!active) return;
    const a = active;
    active = null;
    document.removeEventListener("pointerdown", a.outside, true);
    document.removeEventListener("keydown", a.keys, true);
    window.removeEventListener("resize", a.place);
    a.pop.remove();
    a.anchor.focus?.();
    if (commit && a.value !== a.original) {
      const recent = [a.value, ...load(RECENT).filter((c) => c !== a.value)].slice(0, 12);
      store(RECENT, recent);
      a.onCommit?.(a.value);
    } else {
      a.onCancel?.(a.original);
    }
  }

  function open(anchor, options) {
    close(true);
    const original = options.value;
    const start = parse(original) || { r: 255, g: 255, b: 255, a: 1 };
    let { h, s, v } = rgbToHsv(start);
    let alpha = start.a;
    const state = { anchor, original, value: original, onCommit: options.onCommit, onCancel: options.onCancel };

    const pop = el("div", "cp-pop", { role: "dialog", "aria-label": `${options.label || "色"}を選ぶ` });
    if (options.noAlpha) pop.classList.add("cp-noalpha");
    if (options.theme) pop.classList.add("cp-" + options.theme);
    const wheel = el("div", "cp-wheel");
    const ring = el("div", "cp-ring", { "aria-label": "色相", role: "slider" });
    const ringMark = el("div", "cp-ring-mark");
    const square = el("div", "cp-square", { "aria-label": "彩度と明るさ", role: "slider" });
    const squareMark = el("div", "cp-square-mark");
    square.append(squareMark);
    wheel.append(ring, ringMark, square);

    const alphaBar = el("div", "cp-alpha", { "aria-label": "不透明度", role: "slider" });
    const alphaFill = el("div", "cp-alpha-fill");
    const alphaMark = el("div", "cp-alpha-mark");
    alphaBar.append(alphaFill, alphaMark);

    const compare = el("div", "cp-compare");
    const before = el("button", "cp-before", { type: "button", title: "元の色に戻す" });
    const after = el("div", "cp-after", { title: "新しい色" });
    compare.append(before, after);

    const hexInput = el("input", "cp-hex", { "aria-label": "カラーコード", maxlength: "9", spellcheck: "false" });
    const alphaInput = el("input", "cp-alpha-num", { type: "number", min: "0", max: "100", "aria-label": "不透明度（%）" });
    const tools = el("div", "cp-tools");
    tools.append(compare, hexInput, alphaInput, el("span", "cp-unit"));
    tools.lastChild.textContent = "%";
    if ("EyeDropper" in window) {
      const pick = el("button", "cp-eyedropper", { type: "button", title: "スポイト（画面から色を拾う）", "aria-label": "スポイト" });
      pick.textContent = "💧";
      pick.onclick = async () => {
        try {
          const { sRGBHex } = await new root.EyeDropper().open();
          const c = parse(sRGBHex);
          if (c) setRgb({ ...c, a: alpha });
        } catch {}
      };
      tools.append(pick);
    }

    const palettes = el("div", "cp-palettes");
    function swatchRow(title, colors, opts = {}) {
      const box = el("div", "cp-group");
      const head = el("div", "cp-group-title");
      head.textContent = title;
      const row = el("div", "cp-row");
      for (const c of colors) {
        const b = el("button", "cp-swatch", { type: "button", title: opts.hint ? `${c}（${opts.hint}）` : c, "aria-label": c });
        b.style.setProperty("--c", c);
        b.onclick = () => setRgb(parse(c));
        if (opts.onRemove)
          b.oncontextmenu = (e) => {
            e.preventDefault();
            opts.onRemove(c);
          };
        row.append(b);
      }
      if (opts.extra) row.append(opts.extra);
      box.append(head, row);
      return box;
    }
    function drawPalettes() {
      const add = el("button", "cp-swatch cp-add", { type: "button", title: "今の色をマイカラーに保存", "aria-label": "マイカラーに保存" });
      add.textContent = "+";
      add.onclick = () => {
        store(SAVED, [...load(SAVED).filter((c) => c !== state.value), state.value].slice(-24));
        drawPalettes();
      };
      const recent = load(RECENT);
      palettes.replaceChildren(
        swatchRow("マイカラー", load(SAVED), {
          extra: add,
          hint: "右クリックで削除",
          onRemove: (c) => {
            store(SAVED, load(SAVED).filter((x) => x !== c));
            drawPalettes();
          },
        }),
        ...(recent.length ? [swatchRow("最近使った色", recent)] : []),
        swatchRow("基本の色", BASIC),
      );
    }

    const actions = el("div", "cp-actions");
    if (options.allowTransparent) {
      const clear = el("button", "cp-clear", { type: "button" });
      clear.textContent = "透明にする";
      clear.onclick = () => {
        state.value = "transparent";
        options.onInput?.("transparent");
        close(true);
      };
      actions.append(clear);
    }
    const cancel = el("button", "", { type: "button" });
    cancel.textContent = "キャンセル";
    cancel.onclick = () => close(false);
    const ok = el("button", "primary", { type: "button" });
    ok.textContent = "決定";
    ok.onclick = () => close(true);
    actions.append(cancel, ok);

    pop.append(wheel, alphaBar, tools, palettes, actions);
    document.body.append(pop);

    function sync(emit = true) {
      const rgb = hsvToRgb(h, s, v);
      const solid = format({ ...rgb, a: 1 });
      state.value = format({ ...rgb, a: alpha });
      pop.style.setProperty("--hue", `hsl(${h} 100% 50%)`);
      pop.style.setProperty("--solid", solid);
      square.style.background = `linear-gradient(to top, #000, transparent), linear-gradient(to right, #fff, hsl(${h} 100% 50%))`;
      squareMark.style.left = `${s * 100}%`;
      squareMark.style.top = `${(1 - v) * 100}%`;
      const rad = (h * Math.PI) / 180;
      ringMark.style.left = `${50 + Math.sin(rad) * 43.5}%`;
      ringMark.style.top = `${50 - Math.cos(rad) * 43.5}%`;
      alphaMark.style.left = `${alpha * 100}%`;
      after.style.setProperty("--c", state.value);
      if (document.activeElement !== hexInput) hexInput.value = state.value;
      if (document.activeElement !== alphaInput) alphaInput.value = Math.round(alpha * 100);
      ring.setAttribute("aria-valuenow", Math.round(h));
      alphaBar.setAttribute("aria-valuenow", Math.round(alpha * 100));
      if (emit) options.onInput?.(state.value);
    }
    function setRgb(c) {
      if (!c) return;
      const hsv = rgbToHsv(c);
      if (hsv.s > 0 && hsv.v > 0) h = hsv.h;
      s = hsv.s;
      v = hsv.v;
      alpha = c.a;
      sync();
    }

    drag(ring, (e) => {
      const r = wheel.getBoundingClientRect();
      const dx = e.clientX - (r.left + r.width / 2);
      const dy = e.clientY - (r.top + r.height / 2);
      h = ((Math.atan2(dx, -dy) * 180) / Math.PI + 360) % 360;
      sync();
    });
    drag(square, (e) => {
      const r = square.getBoundingClientRect();
      s = clamp((e.clientX - r.left) / r.width, 0, 1);
      v = clamp(1 - (e.clientY - r.top) / r.height, 0, 1);
      if (alpha === 0) alpha = 1;
      sync();
    });
    drag(alphaBar, (e) => {
      const r = alphaBar.getBoundingClientRect();
      alpha = Math.round(clamp((e.clientX - r.left) / r.width, 0, 1) * 100) / 100;
      sync();
    });
    before.style.setProperty("--c", original);
    before.onclick = () => setRgb(parse(original) || start);
    hexInput.oninput = () => {
      let t = hexInput.value.trim();
      if (!t.startsWith("#")) t = "#" + t;
      const c = parse(t);
      if (c) setRgb(c);
    };
    hexInput.onblur = () => (hexInput.value = state.value);
    alphaInput.oninput = () => {
      const n = Number(alphaInput.value);
      if (Number.isFinite(n)) {
        alpha = clamp(n, 0, 100) / 100;
        sync();
      }
    };

    state.pop = pop;
    state.place = () => {
      const r = anchor.getBoundingClientRect();
      const w = pop.offsetWidth, ht = pop.offsetHeight;
      let left = r.left;
      let top = r.bottom + 6;
      if (top + ht > innerHeight - 8) top = Math.max(8, r.top - ht - 6);
      left = clamp(left, 8, innerWidth - w - 8);
      pop.style.left = `${left}px`;
      pop.style.top = `${top}px`;
    };
    state.outside = (e) => {
      if (!pop.contains(e.target) && e.target !== anchor && !anchor.contains(e.target)) close(true);
    };
    state.keys = (e) => {
      if (e.key === "Escape") {
        e.preventDefault();
        e.stopPropagation();
        close(false);
      } else if (e.key === "Enter" && pop.contains(e.target) && e.target.tagName === "INPUT") {
        e.preventDefault();
        close(true);
      } else if (pop.contains(e.target)) e.stopPropagation();
    };
    active = state;
    drawPalettes();
    sync(false);
    state.place();
    document.addEventListener("pointerdown", state.outside, true);
    document.addEventListener("keydown", state.keys, true);
    window.addEventListener("resize", state.place);
    ring.tabIndex = -1;
    ok.focus();
  }

  root.ColorPicker = { open, close, isOpen: () => !!active, parse, format };
})(typeof window !== "undefined" ? window : globalThis);
