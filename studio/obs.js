"use strict";
// OBS WebSocket v5. Credentials stay in this browser and are never persisted.
globalThis.OBSConnection = class {
  constructor() {
    this.pending = new Map();
    this.ready = false;
  }
  close() {
    this.socket?.close();
    this.ready = false;
    for (const p of this.pending.values())
      p.reject(new Error("OBS接続が切れました"));
    this.pending.clear();
  }
  async connect(address, password) {
    const url = new URL(address);
    if (
      !["ws:", "wss:"].includes(url.protocol) ||
      !["localhost", "127.0.0.1", "[::1]"].includes(url.hostname)
    )
      throw new Error("この連携はローカルOBSのWebSocket URLに対応しています");
    // ws://127.0.0.1 is allowed from https pages in Chrome/Edge/Firefox because
    // loopback counts as a secure context. The browser may ask for permission
    // to access devices on the local network; that prompt must be accepted.
    const hash = async (text) =>
      btoa(
        String.fromCharCode(
          ...new Uint8Array(
            await crypto.subtle.digest(
              "SHA-256",
              new TextEncoder().encode(text),
            ),
          ),
        ),
      );
    return new Promise((resolve, reject) => {
      const ws = (this.socket = new WebSocket(url));
      const timer = setTimeout(() => {
        reject(new Error("OBS接続がタイムアウトしました"));
        this.close();
      }, 10000);
      ws.onmessage = async (event) => {
        try {
          const { op, d } = JSON.parse(event.data);
          if (op === 0) {
            const identify = { rpcVersion: 1, eventSubscriptions: 0 };
            if (d.authentication)
              identify.authentication = await hash(
                (await hash(password + d.authentication.salt)) +
                  d.authentication.challenge,
              );
            ws.send(JSON.stringify({ op: 1, d: identify }));
          } else if (op === 2) {
            clearTimeout(timer);
            this.ready = true;
            resolve();
          } else if (op === 7) {
            const pending = this.pending.get(d.requestId);
            if (pending) {
              this.pending.delete(d.requestId);
              d.requestStatus.result
                ? pending.resolve(d.responseData || {})
                : pending.reject(
                    new Error(
                      d.requestStatus.comment ||
                        `OBSエラー ${d.requestStatus.code}`,
                    ),
                  );
            }
          }
        } catch (e) {
          clearTimeout(timer);
          reject(e);
          this.close();
        }
      };
      ws.onerror = () => {
        clearTimeout(timer);
        reject(
          new Error(
            "OBSに接続できません。OBSのWebSocketサーバー設定とポート、ブラウザの「ローカルネットワークへのアクセス」許可を確認してください",
          ),
        );
        this.close();
      };
      ws.onclose = () => {
        clearTimeout(timer);
        this.ready = false;
        reject(
          new Error("OBS接続が終了しました。パスワードを確認してください"),
        );
        for (const p of this.pending.values())
          p.reject(new Error("OBS接続が切れました"));
        this.pending.clear();
      };
    });
  }
  call(requestType, requestData = {}) {
    if (!this.ready)
      return Promise.reject(new Error("OBSへ再接続してください"));
    return new Promise((resolve, reject) => {
      const requestId = crypto.randomUUID();
      const timer = setTimeout(() => {
        this.pending.delete(requestId);
        reject(new Error("OBSの応答がありません"));
      }, 8000);
      this.pending.set(requestId, {
        resolve: (v) => {
          clearTimeout(timer);
          resolve(v);
        },
        reject: (e) => {
          clearTimeout(timer);
          reject(e);
        },
      });
      this.socket.send(
        JSON.stringify({ op: 6, d: { requestType, requestId, requestData } }),
      );
    });
  }
};
