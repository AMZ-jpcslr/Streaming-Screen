# Streaming Screen

YouTubeライブ用の配信画面（オーバーレイ）をブラウザで組み立て、OBSのブラウザソースとして使えるWebサービスです。Googleアカウントでログインし、タイトル・時計・画像・コメント欄・スーパーチャット通知などのモジュールを配置して保存すると、あなた専用のURLで配信画面が表示されます。

![エディター画面。左にモジュールとレイヤー、中央に配信画面、右に設定欄](pages/assets/studio-editor.png)

- **テンプレートから始める**：雑談・ゲーム実況・待機画面・シンプルの4種類
- **ドラッグで配置**：移動、サイズ変更、レイヤー、取り消し／やり直し
- **色はパレットで選択**：カラーピッカーとよく使う色のワンクリック選択、背景は「透明」も選べる
- **自作素材をそのまま使える**：画像はキャンバスにドラッグ＆ドロップで追加。どのモジュールにも「装飾画像」（独自デザインの枠や背景）を前面・背面に重ねられ、内側の余白で中身の位置を調整
- **すぐ反映**：保存すると、開いているOBS画面に即時反映（Server-Sent Events）
- **外部ウィジェット枠**：わんコメ・StreamElementsなどのOBS用URLを貼って、コメント欄や通知をレイアウトに合わせて表示
- **YouTube連携（現在は無効）**：配信中のコメント・スパチャ表示。Googleの審査が必要なため `YOUTUBE_FEATURES=1` のときだけ有効
- **VTube Studio**：OBSのキャプチャソースへ位置とサイズを反映（OBS WebSocket）

## 使い方（利用者向け）

1. トップページで「Googleでログイン」
2. テンプレートを選ぶか、モジュールを追加して配置し「保存して配信に反映」
3. 「OBS ブラウザソース」の「URLをコピー」→ OBSで **ソース追加 → ブラウザ** にURLを貼り、幅・高さをキャンバスと同じ（例 1920×1080）にする
4. コメントやスパチャ通知は「外部ウィジェット」を追加し、わんコメやStreamElementsで作ったOBS用URLを貼ります。埋め込みを拒否するサービスは「枠だけ」にしてOBSに別のブラウザソースとして追加し、「OBSのソースに配置を反映」で位置を合わせます

OBS用URLは合言葉のようなものです。URLを知っている人は誰でもあなたの配信画面を表示できるので、配信に映ったり漏れたりしたら「URLを作り直す」を押してください。古いURLは即座に無効になります。

### VTube Studio の配置

VTube Studio の映像そのものはブラウザソースでは表示できないため、OBSでキャプチャします。エディターの「VTube Studio」枠を置いて、右側のパネルからOBS（ツール → WebSocketサーバー設定を有効化）に接続し「選択ソースに配置を反映」を押すと、キャプチャソースの位置とサイズが枠に合わせて変わります。接続はOBSを起動しているPCのブラウザから行い、ブラウザが「ローカルネットワークへのアクセス」を求めたら許可してください。パスワードはブラウザ内だけで使われ、サーバーには送られません。

## 構成

| パス | 内容 |
| --- | --- |
| `server.js` / `app.js` | Express サーバー。設定読み込み、セキュリティヘッダー、各ルートの組み立て |
| `lib/db.js` | SQLite（Node 22 内蔵 `node:sqlite`）。ユーザー、シーン、YouTubeトークン |
| `lib/auth.js` | Googleログイン、YouTube連携（別同意）、ログアウト、アカウント削除 |
| `lib/hub.js` | ユーザーごとのSSE配信（シーン更新・コメント・通知） |
| `lib/youtube.js` | ユーザーごとのライブチャット取得。OBS表示中のみ動作、サービス全体の1日上限つき |
| `lib/secret-box.js` | リフレッシュトークンの暗号化（AES-256-GCM） |
| `studio/` | エディター、OBS出力（`/overlay/:key`）、スキーマ、描画、テンプレート |
| `pages/` | トップページ、プライバシーポリシー、利用規約（運営者情報は環境変数から差し込み） |
| `legacy/` | 旧・固定レイアウト版（単一ユーザー）。`npm run legacy` でのみ起動。公開サーバーでは動かしません |

データはすべて `DATA_DIR`（既定 `./data`）に置かれます：`streaming-screen.db` と `images/<ユーザーID>/`。

## ローカル開発

Node.js 22 以降。

```sh
npm ci
npm run dev        # DEV_LOGIN=1 で起動。http://localhost:3000/auth/dev でGoogleなしにログイン
npm test           # API・認証・SSE・YouTube取得のテスト
node test/browser-smoke.cjs   # Playwright でエディター〜OBS出力まで通しで確認
```

Googleログインを試す場合は `.env.example` を参考に `GOOGLE_CLIENT_ID` などを設定し、`PUBLIC_URL=http://localhost:3000` とします。

## 本番公開（Railway）

常駐プロセスでSSE接続を張り続け、ユーザーごとにYouTubeを定期取得するため、サーバーレス（Vercel Functions）ではなく **Railway** を使います。

1. Railway でこのリポジトリからサービスを作成（`railway.json` の設定で `node server.js` が起動し `/health` を監視します）
2. **Volume** を追加して `/data` にマウント
3. Variables に `.env.example` の「本番で必須」項目を設定（`DATA_DIR=/data`、`SESSION_SECRET`、`TOKEN_ENC_KEY`、`PUBLIC_URL`、`GOOGLE_CLIENT_ID`、`GOOGLE_CLIENT_SECRET`）。限定公開中は `ALLOWED_EMAILS` も設定
4. Google Cloud Console の OAuth クライアントに、承認済みリダイレクトURI `${PUBLIC_URL}/auth/callback` を追加
5. OAuth 同意画面のホームページ・プライバシーポリシー・利用規約に `${PUBLIC_URL}/`、`/privacy`、`/terms` を設定

インスタンスは1台で動かしてください（SSEの配信先をメモリで管理しているため。複数台にする場合は `lib/hub.js` を Redis pub/sub に置き換えます）。

## YouTube API の上限について

YouTube Data API の割り当ては Google Cloud プロジェクト単位（既定 10,000 ユニット/日）で、全ユーザーで共有します。コメント取得1回は約5ユニットで、10秒間隔だと1人あたり1時間で約1,800ユニットです。本サービスは次の方法で消費を抑えています。

- OBSで配信画面を開いていて、かつ利用者が「コメント取得をON」にしている間だけ取得
- YouTubeが返す推奨間隔（`pollingIntervalMillis`）と `YT_POLL_MS` の長い方で取得
- サービス全体の1日上限 `YT_DAILY_UNIT_BUDGET`（既定 9,000）に達したら翌日（太平洋時間0時）まで停止

利用者が増える前に、Google へ割り当て増加の申請（YouTube API Services の監査）が必要です。
