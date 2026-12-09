/* Shared by the editor and the OBS browser source. All user content uses textContent. */
globalThis.SceneRenderer = {
  clock(m) {
    return new Intl.DateTimeFormat("ja-JP", {
      timeZone: m.timezone,
      hour: "2-digit",
      minute: "2-digit",
      ...(m.seconds ? { second: "2-digit" } : {}),
      ...(m.date ? { year: "numeric", month: "2-digit", day: "2-digit" } : {}),
      hour12: false,
    }).format(new Date());
  },
  // "1日 02:03:04" / "1:02:03" / "02:03"; the end message once the time has come.
  countdown(m, now = Date.now()) {
    if (!m.target) return "--:--";
    const left = Math.ceil((m.target - now) / 1000);
    if (left <= 0) return m.text;
    const pad = (n) => String(n).padStart(2, "0");
    const d = Math.floor(left / 86400);
    const h = Math.floor((left % 86400) / 3600);
    const mm = pad(Math.floor((left % 3600) / 60));
    const ss = pad(left % 60);
    if (d) return `${d}日 ${pad(h)}:${mm}:${ss}`;
    return h ? `${h}:${mm}:${ss}` : `${mm}:${ss}`;
  },
  liveText(m) {
    return m.type === "clock" ? this.clock(m) : m.type === "countdown" ? this.countdown(m) : m.text;
  },
  textShadow(m) {
    if (!m.shadowColor || m.shadowColor === "transparent" || !(m.shadowBlur || m.shadowX || m.shadowY)) return "";
    return `${m.shadowX || 0}px ${m.shadowY || 0}px ${m.shadowBlur || 0}px ${m.shadowColor}`;
  },
  // Text with an outline: an outlined copy sits behind the fill copy, so the
  // stroke grows outward and never eats into thin Japanese glyphs.
  styledText(m, value) {
    const box = document.createElement("span");
    box.className = "txt";
    Object.assign(box.style, { display: "grid", width: "100%" });
    const shadow = this.textShadow(m);
    const stroke = m.strokeWidth > 0 && m.strokeColor && m.strokeColor !== "transparent";
    const layer = (back) => {
      const t = document.createElement("span");
      t.className = "t";
      t.textContent = value;
      t.style.gridArea = "1 / 1";
      if (back) {
        t.setAttribute("aria-hidden", "true");
        t.style.color = m.strokeColor;
        t.style.webkitTextStroke = `${m.strokeWidth * 2}px ${m.strokeColor}`;
      }
      if (shadow && back === stroke) t.style.textShadow = shadow;
      return t;
    };
    if (stroke) box.append(layer(true));
    box.append(layer(false));
    return box;
  },
  loadedFonts: new Set(),
  // Adds the Google Fonts stylesheet for every font the scene uses (once each).
  loadFonts(scene) {
    const fonts = globalThis.SceneSchema?.fonts || {};
    for (const m of scene.modules) {
      const f = fonts[m.fontFamily];
      if (!f?.google || this.loadedFonts.has(m.fontFamily)) continue;
      this.loadedFonts.add(m.fontFamily);
      const link = document.createElement("link");
      link.rel = "stylesheet";
      link.href = `https://fonts.googleapis.com/css2?family=${f.google}&display=swap`;
      document.head.append(link);
    }
  },
  render(stage, scene, editor = false) {
    this.loadFonts(scene);
    stage.replaceChildren();
    stage.style.width = `${scene.width}px`;
    stage.style.height = `${scene.height}px`;
    for (const m of scene.modules) {
      if (!m.visible || (m.type === "vtuber" && !editor)) continue;
      // A widget frame without its own content still shows the streamer's decoration art.
      if (m.type === "embed" && !editor && (!m.src || m.embedMode === "guide") && !m.frameSrc) continue;
      const el = document.createElement("div");
      el.className = `module ${m.type}`;
      el.dataset.id = m.id;
      Object.assign(el.style, {
        position: "absolute",
        left: `${m.x}px`,
        top: `${m.y}px`,
        width: `${m.width}px`,
        height: `${m.height}px`,
        fontSize: `${m.fontSize}px`,
        color: m.color,
        background: m.background,
        opacity: m.opacity,
        overflow: "hidden",
        whiteSpace: "pre-wrap",
        overflowWrap: "anywhere",
        boxSizing: "border-box",
      });
      const font = globalThis.SceneSchema?.fonts?.[m.fontFamily];
      if (font) el.style.fontFamily = font.css;
      if (m.fontWeight) el.style.fontWeight = m.fontWeight;
      if (m.align) el.style.textAlign = m.align;
      if (m.type === "image" && m.src) {
        const img = document.createElement("img");
        img.src = m.src;
        img.alt = editor ? m.name : "";
        img.draggable = false;
        Object.assign(img.style, {
          width: "100%",
          height: "100%",
          objectFit: m.fit,
        });
        img.onerror = () => {
          if (editor) el.textContent = "画像を読み込めません";
        };
        el.append(img);
      } else if (["title", "text", "clock", "countdown"].includes(m.type)) {
        el.append(this.styledText(m, this.liveText(m)));
      } else if (m.type === "embed") {
        if (m.src && m.embedMode !== "guide") {
          const frame = document.createElement("iframe");
          frame.src = m.src;
          frame.title = m.name;
          frame.setAttribute("allow", "autoplay");
          frame.setAttribute("referrerpolicy", "no-referrer");
          Object.assign(frame.style, { width: "100%", height: "100%", border: "0", background: "transparent", colorScheme: "normal" });
          frame.allowTransparency = true;
          // In the editor the frame is a preview only; dragging must reach the module.
          if (editor) frame.style.pointerEvents = "none";
          el.append(frame);
        }
        if (editor) {
          const label = document.createElement("span");
          label.className = "embed-label";
          let host = "";
          try {
            host = m.src ? new URL(m.src).host : "";
          } catch {}
          label.textContent = m.embedMode === "guide"
            ? `外部ウィジェット（OBSで別ソースとして配置）\n${host}`
            : host ? `外部ウィジェット：${host}` : "外部ウィジェット\nURLを設定してください";
          el.append(label);
        }
      } else if (m.type === "chat") {
        const list = document.createElement("ol");
        list.className = "chat-list";
        Object.assign(list.style, { listStyle: "none", margin: 0, padding: "0.3em", display: "flex", flexDirection: "column", justifyContent: "flex-end", height: "100%", boxSizing: "border-box", gap: "0.25em" });
        el.append(list);
        if (editor) for (const evt of this.sampleChat) list.append(this.chatItem(evt));
      } else if (m.type === "alerts") {
        el.style.display = "flex";
        el.style.alignItems = "center";
        el.style.borderRadius = "0.4em";
        if (editor) el.append(this.toastBody(this.sampleToast));
        else el.style.visibility = "hidden";
      } else if (m.type === "vtuber")
        el.textContent = "VTube Studio\nOBS キャプチャ配置枠";
      else if (m.type === "image" && editor) el.textContent = "画像を選択";
      if (m.inset) el.style.padding = `${m.inset}px`;
      if (m.frameSrc) {
        // The streamer's own decoration art (frame or backdrop) stretched over the module.
        const deco = document.createElement("img");
        deco.className = "decoration";
        deco.src = m.frameSrc;
        deco.alt = "";
        deco.draggable = false;
        Object.assign(deco.style, { position: "absolute", inset: "0", width: "100%", height: "100%", objectFit: "fill", pointerEvents: "none", zIndex: m.frameLayer === "back" ? "-1" : "2" });
        el.style.isolation = "isolate";
        for (const child of el.children) {
          child.style.position ||= "relative";
          child.style.zIndex = "1";
        }
        el.prepend(deco);
      }
      stage.append(el);
      if (editor && !m.locked)
        for (const dir of ["nw", "n", "ne", "e", "se", "s", "sw", "w"]) {
          const handle = document.createElement("span");
          handle.className = `resize-handle ${dir}`;
          handle.dataset.dir = dir;
          handle.setAttribute("aria-hidden", "true");
          el.append(handle);
        }
    }
  },
  roleColors: { owner: "#ffd54a", mod: "#7fb2ff", member: "#3fd18b" },
  sampleChat: [
    { name: "視聴者A", text: "こんばんは！", role: "" },
    { name: "メンバーB", text: "待ってました〜", role: "member" },
    { name: "モデレーター", text: "今日もよろしくお願いします", role: "mod" },
  ],
  sampleToast: { title: "SUPER CHAT", name: "視聴者A", amount: "¥500", text: "いつも応援しています！" },
  chatItem(evt) {
    const li = document.createElement("li");
    li.className = "chat-item";
    const name = document.createElement("b");
    name.textContent = evt.name + (evt.amount ? ` ${evt.amount}` : "");
    name.style.color = this.roleColors[evt.role] || "inherit";
    name.style.opacity = evt.role ? "1" : "0.75";
    name.style.marginRight = "0.5em";
    const text = document.createElement("span");
    text.textContent = evt.text;
    li.append(name, text);
    li.style.textShadow = "0 1px 3px rgba(0,0,0,.8)";
    return li;
  },
  toastBody(evt) {
    const box = document.createElement("div");
    box.style.padding = "0.4em 0.7em";
    const head = document.createElement("div");
    head.style.fontSize = "0.6em";
    head.style.letterSpacing = "0.15em";
    head.style.opacity = "0.8";
    head.textContent = evt.title;
    const who = document.createElement("div");
    who.style.fontWeight = "700";
    who.textContent = `${evt.name}${evt.amount ? "  " + evt.amount : ""}`;
    box.append(head, who);
    if (evt.text) {
      const t = document.createElement("div");
      t.style.fontSize = "0.75em";
      t.textContent = evt.text;
      box.append(t);
    }
    return box;
  },
  // Overlay only: append a live comment to every chat module.
  pushChat(stage, scene, evt) {
    for (const m of scene.modules) {
      if (m.type !== "chat" || !m.visible) continue;
      const list = stage.querySelector(`[data-id="${m.id}"] .chat-list`);
      if (!list) continue;
      list.append(this.chatItem(evt));
      while (list.children.length > (m.maxItems || 8)) list.firstElementChild.remove();
    }
  },
  // Overlay only: show an alert in every alerts module for evt.ms milliseconds.
  showToast(stage, scene, evt) {
    for (const m of scene.modules) {
      if (m.type !== "alerts" || !m.visible) continue;
      const el = stage.querySelector(`[data-id="${m.id}"]`);
      if (!el) continue;
      el.replaceChildren(this.toastBody(evt));
      el.style.visibility = "visible";
      el.animate?.([{ opacity: 0, transform: "translateY(20px)" }, { opacity: m.opacity, transform: "none" }], { duration: 300 });
      clearTimeout(el._hide);
      el._hide = setTimeout(() => (el.style.visibility = "hidden"), evt.ms || 8000);
    }
  },
  tick(stage, scene) {
    for (const m of scene.modules)
      if (m.type === "clock" || m.type === "countdown") {
        const value = this.liveText(m);
        for (const t of stage.querySelectorAll(`[data-id="${m.id}"] .t`)) if (t.textContent !== value) t.textContent = value;
      }
  },
};
