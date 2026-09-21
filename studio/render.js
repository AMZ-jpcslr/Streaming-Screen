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
  render(stage, scene, editor = false) {
    stage.replaceChildren();
    stage.style.width = `${scene.width}px`;
    stage.style.height = `${scene.height}px`;
    for (const m of scene.modules) {
      if (!m.visible || (m.type === "vtuber" && !editor)) continue;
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
      } else if (m.type === "clock") {
        const value = document.createElement("span");
        value.className = "clock-value";
        value.textContent = this.clock(m);
        el.append(value);
      } else if (m.type === "vtuber")
        el.textContent = "VTube Studio\nOBS キャプチャ配置枠";
      else if (m.type !== "panel")
        el.textContent =
          m.type === "image" ? (editor ? "画像を選択" : "") : m.text;
      stage.append(el);
      if (editor && !m.locked) {
        const handle = document.createElement("span");
        handle.className = "resize-handle";
        handle.setAttribute("aria-hidden", "true");
        el.append(handle);
      }
    }
  },
  tick(stage, scene) {
    for (const m of scene.modules)
      if (m.type === "clock") {
        const el = stage.querySelector(`[data-id="${m.id}"] .clock-value`);
        if (el) el.textContent = this.clock(m);
      }
  },
};
