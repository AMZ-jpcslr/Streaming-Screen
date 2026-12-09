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
      description: "配信開始前のオープニング用。大きなタイトルと開始までのカウントダウン。",
      build: () =>
        scene([
          make("panel", { name: "背景", x: 0, y: 0, width: 1920, height: 1080, background: "#18273d" }),
          make("text", { name: "サブタイトル", x: 360, y: 280, width: 1200, height: 70, fontSize: 40, color: "#a2f4dd", text: "STARTING SOON", align: "center", fontFamily: "delaGothic" }),
          make("title", { name: "配信タイトル", x: 160, y: 370, width: 1600, height: 160, fontSize: 96, text: "まもなく配信開始", align: "center", fontFamily: "mplusRounded", strokeColor: "#0b1220", strokeWidth: 6, shadowColor: "#000000aa", shadowBlur: 12, shadowY: 6 }),
          make("text", { name: "カウントダウン見出し", x: 660, y: 580, width: 600, height: 50, fontSize: 32, color: "#cfd8e6", text: "配信開始まで", align: "center" }),
          make("countdown", { name: "カウントダウン", x: 560, y: 630, width: 800, height: 130, fontSize: 100, align: "center", fontFamily: "delaGothic", color: "#ffffff", strokeColor: "#e8833a", strokeWidth: 5 }),
          make("chat", { name: "待機コメント", x: 1380, y: 760, width: 500, height: 290, fontSize: 24, maxItems: 6 }),
        ]),
    },
    {
      id: "song",
      name: "歌枠",
      description: "中央に立ち絵、左下に「いま歌っている曲」、右にセットリストとコメント欄。",
      build: () =>
        scene([
          make("title", { name: "配信タイトル", x: 40, y: 30, width: 1100, height: 80, fontSize: 46, text: "🎤 歌枠", fontFamily: "mochiyPop", color: "#ffffff", shadowColor: "#ff4fd8", shadowBlur: 18 }),
          make("vtuber", { name: "立ち絵", x: 520, y: 140, width: 840, height: 940 }),
          make("panel", { name: "曲名帯", x: 40, y: 890, width: 920, height: 150, background: "#0b0f1acc" }),
          make("text", { name: "曲名見出し", x: 70, y: 902, width: 600, height: 40, fontSize: 26, color: "#ffb3d9", text: "♪ NOW SINGING", fontFamily: "delaGothic" }),
          make("title", { name: "曲名", x: 70, y: 948, width: 860, height: 76, fontSize: 50, text: "曲名 / アーティスト", fontFamily: "mochiyPop", strokeColor: "#ff6fa8", strokeWidth: 4 }),
          make("panel", { name: "セトリ背景", x: 1460, y: 120, width: 420, height: 560, background: "#0b0f1ab3" }),
          make("text", { name: "セトリ見出し", x: 1480, y: 136, width: 380, height: 50, fontSize: 30, color: "#ffb3d9", text: "SET LIST", align: "center", fontFamily: "delaGothic" }),
          make("text", { name: "セットリスト", x: 1490, y: 200, width: 360, height: 460, fontSize: 28, text: "1. \n2. \n3. \n4. \n5. ", fontFamily: "zenMaru" }),
          make("chat", { name: "コメント欄", x: 1460, y: 700, width: 420, height: 340, fontSize: 24, maxItems: 7 }),
        ]),
    },
    {
      id: "gameFrame",
      name: "ゲーム枠",
      description: "16:9のゲーム画面スペースを空けた額縁型。右にコメント欄、下にタイトルと目標。",
      build: () =>
        scene([
          make("panel", { name: "上の枠", x: 0, y: 0, width: 1920, height: 40, background: "#141c2b" }),
          make("panel", { name: "左の枠", x: 0, y: 40, width: 40, height: 810, background: "#141c2b" }),
          make("panel", { name: "右の枠", x: 1480, y: 40, width: 440, height: 810, background: "#141c2b" }),
          make("panel", { name: "下の枠", x: 0, y: 850, width: 1920, height: 230, background: "#141c2b" }),
          make("panel", { name: "ライン上", x: 30, y: 30, width: 1460, height: 10, background: "#a2f4dd" }),
          make("panel", { name: "ライン下", x: 30, y: 850, width: 1460, height: 10, background: "#a2f4dd" }),
          make("panel", { name: "ライン左", x: 30, y: 30, width: 10, height: 830, background: "#a2f4dd" }),
          make("panel", { name: "ライン右", x: 1480, y: 30, width: 10, height: 830, background: "#a2f4dd" }),
          make("title", { name: "ゲーム名", x: 60, y: 880, width: 1080, height: 80, fontSize: 52, text: "プレイ中のゲーム", fontFamily: "rocknroll", strokeColor: "#000000", strokeWidth: 4 }),
          make("text", { name: "今日の目標", x: 60, y: 975, width: 1080, height: 60, fontSize: 34, color: "#a2f4dd", text: "今日の目標：ボスを倒す！" }),
          make("chat", { name: "コメント欄", x: 1500, y: 60, width: 400, height: 600, fontSize: 24, maxItems: 12 }),
          make("clock", { name: "時計", x: 1500, y: 680, width: 400, height: 60, fontSize: 40, seconds: false, align: "center" }),
          make("vtuber", { name: "アバター", x: 1240, y: 760, width: 680, height: 320 }),
        ]),
    },
    {
      id: "ending",
      name: "エンディング",
      description: "配信の締めくくりに。お礼のメッセージと次回配信の告知。",
      build: () =>
        scene([
          make("panel", { name: "背景", x: 0, y: 0, width: 1920, height: 1080, background: "#1a1030" }),
          make("text", { name: "サブタイトル", x: 260, y: 300, width: 1400, height: 60, fontSize: 40, color: "#ffd6ec", text: "THANK YOU FOR WATCHING", align: "center", fontFamily: "delaGothic" }),
          make("title", { name: "お礼", x: 110, y: 380, width: 1700, height: 140, fontSize: 92, text: "ご視聴ありがとうございました！", align: "center", fontFamily: "mochiyPop", strokeColor: "#ff6fa8", strokeWidth: 6, shadowColor: "#00000099", shadowX: 6, shadowY: 6 }),
          make("text", { name: "次回予告", x: 360, y: 590, width: 1200, height: 70, fontSize: 44, text: "次回の配信：○月○日（○）21:00〜", align: "center", fontFamily: "zenMaru", fontWeight: "bold" }),
          make("text", { name: "お願い", x: 210, y: 700, width: 1500, height: 60, fontSize: 32, color: "#cfc4e6", text: "チャンネル登録・高評価・SNSのフォローもよろしくお願いします", align: "center" }),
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
