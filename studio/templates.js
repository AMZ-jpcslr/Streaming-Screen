"use strict";
// Starter layouts (1920x1080). Each call returns a fresh scene with new IDs.
(function (root) {
  const make = (type, props) => ({ ...root.SceneSchema.create(type), ...props });
  const scene = (modules) => ({ version: 1, width: 1920, height: 1080, modules });

  const templates = [
    {
      id: "talk",
      name: "雑談配信",
      description: "右にコメント欄、上にタイトル帯、下にお知らせ。VTuberの立ち絵を左に置けます。",
      build: () =>
        scene([
          make("panel", { name: "タイトル帯", x: 0, y: 0, width: 1920, height: 110, background: "#101828", opacity: 0.85 }),
          make("title", { name: "配信タイトル", x: 40, y: 22, width: 1300, height: 70, fontSize: 52, text: "今日の雑談配信" }),
          make("clock", { name: "時計", x: 1560, y: 30, width: 320, height: 60, fontSize: 44, seconds: false }),
          make("vtuber", { name: "立ち絵", x: 60, y: 180, width: 820, height: 900 }),
          make("panel", { name: "コメント背景", x: 1380, y: 140, width: 500, height: 760, background: "#0b1220", opacity: 0.6 }),
          make("chat", { name: "コメント欄", x: 1390, y: 150, width: 480, height: 740, fontSize: 28, maxItems: 10 }),
          make("alerts", { name: "スパチャ通知", x: 900, y: 140, width: 460, height: 170, fontSize: 32, background: "#e8833a" }),
          make("panel", { name: "お知らせ帯", x: 0, y: 980, width: 1920, height: 100, background: "#101828", opacity: 0.85 }),
          make("text", { name: "お知らせ", x: 40, y: 1005, width: 1840, height: 60, fontSize: 36, text: "チャンネル登録・高評価よろしくお願いします！" }),
        ]),
    },
    {
      id: "game",
      name: "ゲーム実況",
      description: "ゲーム画面を大きく残し、右下に小さなコメント欄と通知を置く構成です。",
      build: () =>
        scene([
          make("panel", { name: "情報バー", x: 1480, y: 0, width: 440, height: 1080, background: "#0d1119", opacity: 0.92 }),
          make("title", { name: "ゲーム名", x: 1500, y: 30, width: 400, height: 120, fontSize: 40, text: "プレイ中のゲーム" }),
          make("clock", { name: "時計", x: 1500, y: 160, width: 400, height: 56, fontSize: 36 }),
          make("chat", { name: "コメント欄", x: 1500, y: 260, width: 400, height: 560, fontSize: 24, maxItems: 12 }),
          make("vtuber", { name: "アバター", x: 1500, y: 830, width: 400, height: 240 }),
          make("alerts", { name: "通知", x: 40, y: 40, width: 640, height: 150, fontSize: 30, background: "#1d2b4a" }),
        ]),
    },
    {
      id: "waiting",
      name: "待機画面",
      description: "配信開始前のオープニング用。中央に大きなタイトルと開始時刻。",
      build: () =>
        scene([
          make("panel", { name: "背景", x: 0, y: 0, width: 1920, height: 1080, background: "#18273d" }),
          make("text", { name: "サブタイトル", x: 360, y: 330, width: 1200, height: 70, fontSize: 40, color: "#a2f4dd", text: "STARTING SOON" }),
          make("title", { name: "配信タイトル", x: 260, y: 420, width: 1400, height: 160, fontSize: 96, text: "まもなく配信開始" }),
          make("clock", { name: "現在時刻", x: 760, y: 620, width: 400, height: 80, fontSize: 56, seconds: false }),
          make("chat", { name: "待機コメント", x: 1380, y: 700, width: 500, height: 340, fontSize: 24, maxItems: 6 }),
        ]),
    },
    {
      id: "minimal",
      name: "シンプル",
      description: "左下にタイトルと時計だけ。どんな配信にも合わせやすい最小構成です。",
      build: () =>
        scene([
          make("panel", { name: "下帯", x: 40, y: 930, width: 820, height: 110, background: "#000000", opacity: 0.55 }),
          make("title", { name: "タイトル", x: 64, y: 948, width: 560, height: 74, fontSize: 44, text: "配信タイトル" }),
          make("clock", { name: "時計", x: 640, y: 960, width: 200, height: 50, fontSize: 36, seconds: false }),
          make("alerts", { name: "通知", x: 1240, y: 40, width: 640, height: 150, fontSize: 30, background: "#1d2b4a" }),
        ]),
    },
  ];
  root.SceneTemplates = templates;
})(globalThis);
