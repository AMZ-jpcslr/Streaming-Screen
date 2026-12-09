(function (root) {
  "use strict";
  const types = ["title", "text", "clock", "countdown", "image", "panel", "vtuber", "chat", "alerts", "embed"];
  // Fonts the streamer can pick. "google" is the Google Fonts family query;
  // fonts are loaded only when a scene uses them.
  const fonts = {
    default: { label: "標準（ゴシック）", css: 'Arial, "Yu Gothic", "Noto Sans JP", sans-serif' },
    notoSans: { label: "Noto Sans JP", css: '"Noto Sans JP", sans-serif', google: "Noto+Sans+JP:wght@400;700;900" },
    mplusRounded: { label: "M PLUS Rounded 1c（丸ゴシック）", css: '"M PLUS Rounded 1c", sans-serif', google: "M+PLUS+Rounded+1c:wght@400;700;800" },
    zenMaru: { label: "Zen Maru Gothic（やさしい丸）", css: '"Zen Maru Gothic", sans-serif', google: "Zen+Maru+Gothic:wght@400;700" },
    kosugiMaru: { label: "Kosugi Maru（丸ゴシック）", css: '"Kosugi Maru", sans-serif', google: "Kosugi+Maru" },
    mochiyPop: { label: "Mochiy Pop One（ポップ）", css: '"Mochiy Pop One", sans-serif', google: "Mochiy+Pop+One" },
    delaGothic: { label: "Dela Gothic One（極太）", css: '"Dela Gothic One", sans-serif', google: "Dela+Gothic+One" },
    rocknroll: { label: "RocknRoll One（元気）", css: '"RocknRoll One", sans-serif', google: "RocknRoll+One" },
    reggae: { label: "Reggae One（力強い）", css: '"Reggae One", sans-serif', google: "Reggae+One" },
    hachiMaru: { label: "Hachi Maru Pop（手書き風）", css: '"Hachi Maru Pop", cursive', google: "Hachi+Maru+Pop" },
    yuseiMagic: { label: "Yusei Magic（マジック風）", css: '"Yusei Magic", sans-serif', google: "Yusei+Magic" },
    kaiseiDecol: { label: "Kaisei Decol（上品な明朝）", css: '"Kaisei Decol", serif', google: "Kaisei+Decol:wght@400;700" },
    notoSerif: { label: "Noto Serif JP（明朝）", css: '"Noto Serif JP", serif', google: "Noto+Serif+JP:wght@400;700;900" },
    dotGothic: { label: "DotGothic16（ドット）", css: '"DotGothic16", sans-serif', google: "DotGothic16" },
  };
  const colorRe = /^(#[0-9a-f]{6}([0-9a-f]{2})?|transparent)$/i;
  const number = (v, min, max) =>
    typeof v === "number" && Number.isFinite(v) && v >= min && v <= max;
  function validate(scene) {
    if (
      !scene ||
      scene.version !== 1 ||
      !number(scene.width, 320, 7680) ||
      !number(scene.height, 240, 4320) ||
      !Array.isArray(scene.modules) ||
      scene.modules.length > 100
    )
      throw new Error("レイアウト形式または画面サイズが不正です");
    const ids = new Set();
    for (const m of scene.modules) {
      if (
        !m ||
        !types.includes(m.type) ||
        typeof m.id !== "string" ||
        !/^[\w-]{1,80}$/.test(m.id) ||
        ids.has(m.id)
      )
        throw new Error("モジュールの種類またはIDが不正です");
      ids.add(m.id);
      for (const [key, min, max] of [
        ["x", -7680, 7680],
        ["y", -4320, 4320],
        ["width", 10, 7680],
        ["height", 10, 4320],
        ["fontSize", 8, 500],
        ["opacity", 0, 1],
      ])
        if (!number(m[key], min, max))
          throw new Error(`${key}の数値が不正です`);
      for (const key of ["name", "text", "src", "timezone"])
        if (typeof m[key] !== "string" || m[key].length > 4000)
          throw new Error(`${key}が不正です`);
      for (const key of ["color", "background"])
        if (!colorRe.test(m[key]))
          throw new Error("色が不正です");
      // Text decoration (all optional so older layouts stay valid).
      if (m.fontFamily !== undefined && !Object.hasOwn(fonts, m.fontFamily))
        throw new Error("フォントが不正です");
      if (m.fontWeight !== undefined && !["normal", "bold"].includes(m.fontWeight))
        throw new Error("文字の太さが不正です");
      if (m.align !== undefined && !["left", "center", "right"].includes(m.align))
        throw new Error("文字揃えが不正です");
      for (const key of ["strokeColor", "shadowColor"])
        if (m[key] !== undefined && !colorRe.test(m[key])) throw new Error("色が不正です");
      for (const [key, min, max] of [
        ["strokeWidth", 0, 40],
        ["shadowBlur", 0, 100],
        ["shadowX", -100, 100],
        ["shadowY", -100, 100],
      ])
        if (m[key] !== undefined && !number(m[key], min, max))
          throw new Error(`${key}の数値が不正です`);
      if (m.type === "countdown" && !number(m.target, 0, 1e14))
        throw new Error("カウントダウンの日時が不正です");
      if (
        !["contain", "cover"].includes(m.fit) ||
        typeof m.visible !== "boolean" ||
        typeof m.locked !== "boolean" ||
        typeof m.seconds !== "boolean" ||
        typeof m.date !== "boolean"
      )
        throw new Error("表示設定が不正です");
      if (m.frameSrc !== undefined) {
        if (typeof m.frameSrc !== "string" || (m.frameSrc && !/^\/uploads\/(?:images\/|u\/\d+\/)?[\w.-]+$/.test(m.frameSrc) && !/^https:\/\/[^\s]+$/i.test(m.frameSrc)))
          throw new Error("装飾画像はアップロード画像かhttps のURLを指定してください");
      }
      if (m.frameLayer !== undefined && !["front", "back"].includes(m.frameLayer))
        throw new Error("装飾画像の重ね方が不正です");
      if (m.inset !== undefined && !number(m.inset, 0, 1000))
        throw new Error("内側の余白は0〜1000で指定してください");
      if (m.type === "embed") {
        if (m.src && !/^(https:\/\/[^\s]+|http:\/\/(localhost|127\.0\.0\.1)(:\d+)?(\/[^\s]*)?)$/i.test(m.src))
          throw new Error("ウィジェットURLは https:// か http://localhost のURLを指定してください");
        if (m.embedMode !== undefined && !["iframe", "guide"].includes(m.embedMode))
          throw new Error("ウィジェットの表示方法が不正です");
      }
      if (m.maxItems !== undefined && !(Number.isInteger(m.maxItems) && m.maxItems >= 1 && m.maxItems <= 30))
        throw new Error("表示件数は1〜30で指定してください");
      if (
        m.src &&
        !/^https?:\/\/[^\s]+$/i.test(m.src) &&
        !/^\/uploads\/(?:images\/|u\/\d+\/)?[\w.-]+(?:\?v=\d+)?$/.test(m.src)
      )
        throw new Error(
          "画像URLはhttp(s)またはアップロード画像を指定してください",
        );
      try {
        new Intl.DateTimeFormat("ja-JP", { timeZone: m.timezone });
      } catch {
        throw new Error("タイムゾーンが不正です");
      }
    }
    return scene;
  }
  function create(type) {
    return {
      id: globalThis.crypto.randomUUID(),
      type,
      name: {
        title: "表題",
        text: "テキスト",
        clock: "時計",
        countdown: "カウントダウン",
        image: "画像",
        panel: "背景パネル",
        vtuber: "VTube Studio",
        chat: "コメント欄",
        alerts: "スパチャ・メンバー通知",
        embed: "外部ウィジェット",
      }[type],
      x: 80,
      y: 80,
      width: { vtuber: 500, chat: 520, alerts: 760, embed: 520 }[type] || 600,
      height: { vtuber: 800, chat: 640, alerts: 180, embed: 640 }[type] || 120,
      fontSize: type === "chat" ? 26 : type === "alerts" ? 32 : 48,
      opacity: 1,
      color: "#ffffff",
      background: { panel: "#18273d", alerts: "#1d2b4a" }[type] || "transparent",
      text:
        type === "title"
          ? "今日の配信タイトル"
          : type === "countdown"
            ? "まもなく開始！"
            : "ご視聴ありがとうございます",
      src: "",
      timezone: "Asia/Tokyo",
      fit: "contain",
      visible: true,
      locked: false,
      seconds: true,
      date: false,
      ...(type === "chat" ? { maxItems: 8 } : {}),
      ...(type === "embed" ? { embedMode: "iframe" } : {}),
      // Starts 10 minutes from now, rounded to the minute.
      ...(type === "countdown" ? { target: Math.ceil((Date.now() + 10 * 60000) / 60000) * 60000, align: "center" } : {}),
    };
  }
  const api = { validate, create, types, fonts };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else root.SceneSchema = api;
})(globalThis);
