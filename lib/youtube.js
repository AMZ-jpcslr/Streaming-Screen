"use strict";
// Per-user YouTube live chat polling. A user's poller only runs while
//   (1) the user switched chat fetching on, (2) a YouTube account is connected,
//   (3) at least one of their OBS overlays is open.
// All users share one Google Cloud project quota (10,000 units/day by default),
// so a service-wide daily budget stops polling before Google starts refusing.
const { google } = require("googleapis");

const COST = { broadcasts: 1, messages: 5 };

function classify(item) {
  const s = item?.snippet || {};
  if (s.superChatDetails) return { type: "superchat", title: "SUPER CHAT", amount: s.superChatDetails.amountDisplayString || "" };
  if (s.superStickerDetails) return { type: "superchat", title: "SUPER STICKER", amount: s.superStickerDetails.amountDisplayString || "" };
  if (s.newSponsorDetails) return { type: "membership", title: "NEW MEMBER", amount: s.newSponsorDetails.memberLevelName || "" };
  if (s.memberMilestoneChatDetails) return { type: "membership", title: "MEMBER MILESTONE", amount: `${s.memberMilestoneChatDetails.memberMonth || ""}か月` };
  if (s.membershipGiftingDetails) return { type: "gift", title: "MEMBERSHIP GIFT", amount: `${s.membershipGiftingDetails.giftMembershipsCount || ""}件` };
  return null;
}

function toEvents(item, { toasts }) {
  const a = item?.authorDetails || {};
  const name = a.displayName || "視聴者";
  const text = String(item?.snippet?.displayMessage || "").trim();
  const role = a.isChatOwner ? "owner" : a.isChatModerator ? "mod" : a.isChatSponsor ? "member" : "";
  const out = [];
  const special = classify(item);
  if (text && !special) out.push({ kind: "chat", id: item.id, name, text, role, avatar: a.profileImageUrl || "" });
  if (special && toasts) out.push({ kind: "toast", ...special, name, text: special.type === "superchat" ? String(item?.snippet?.superChatDetails?.userComment || "") : "", ms: 8000 });
  if (special && special.type === "superchat" && text) out.push({ kind: "chat", id: item.id, name, text: item?.snippet?.superChatDetails?.userComment || "", role, amount: special.amount });
  return out.filter((e) => e.kind !== "chat" || e.text);
}

function createYoutubePoller({ db, box, hub, oauthClient, config, api = null }) {
  const pollers = new Map(); // userId -> state
  const minPoll = Math.max(5000, config.ytPollMs);
  let usedUnits = 0;
  let budgetDay = pacificDay();

  function pacificDay() {
    return new Intl.DateTimeFormat("en-CA", { timeZone: "America/Los_Angeles" }).format(new Date());
  }
  function spend(units) {
    if (pacificDay() !== budgetDay) {
      budgetDay = pacificDay();
      usedUnits = 0;
    }
    if (usedUnits + units > config.ytDailyBudget) return false;
    usedUnits += units;
    return true;
  }
  function setStatus(st, level, message) {
    st.status = { level, message, at: new Date().toISOString() };
  }
  function youtubeFor(userId) {
    const token = db.tokenFor(userId);
    if (!token) return null;
    if (api) return api(userId);
    const auth = oauthClient();
    auth.setCredentials({ refresh_token: box.open(token.refresh_enc) });
    return google.youtube({ version: "v3", auth });
  }
  function shouldRun(userId) {
    const user = db.userById(userId);
    return Boolean(user?.yt_enabled && db.tokenFor(userId) && hub.count(userId) > 0);
  }
  function stop(userId) {
    const st = pollers.get(userId);
    if (!st) return;
    clearTimeout(st.timer);
    pollers.delete(userId);
  }
  function schedule(userId, st, ms) {
    clearTimeout(st.timer);
    st.nextAt = new Date(Date.now() + ms).toISOString();
    st.timer = setTimeout(() => tick(userId).catch(() => {}), ms);
    st.timer.unref?.();
  }

  async function tick(userId) {
    const st = pollers.get(userId);
    if (!st) return;
    if (!shouldRun(userId)) return stop(userId);
    const yt = youtubeFor(userId);
    if (!yt) return stop(userId);
    try {
      if (!st.liveChatId) {
        if (!spend(COST.broadcasts)) throw Object.assign(new Error("budget"), { budget: true });
        const r = await yt.liveBroadcasts.list({ part: ["snippet"], mine: true, broadcastType: "all", maxResults: 50 });
        const live = (r.data.items || []).find((b) => b.snippet?.liveChatId && !b.snippet?.actualEndTime && b.snippet?.actualStartTime);
        if (!live) {
          setStatus(st, "warn", "配信中のライブが見つかりません。配信を開始すると自動で取得を始めます");
          return schedule(userId, st, 60000);
        }
        st.liveChatId = live.snippet.liveChatId;
        st.broadcastTitle = live.snippet.title || "";
        st.pageToken = null;
        st.first = true;
      }
      if (!spend(COST.messages)) throw Object.assign(new Error("budget"), { budget: true });
      const r = await yt.liveChatMessages.list({ liveChatId: st.liveChatId, part: ["snippet", "authorDetails"], maxResults: 200, pageToken: st.pageToken || undefined });
      st.pageToken = r.data.nextPageToken || st.pageToken;
      let items = r.data.items || [];
      // On the first page only show the latest few comments and never replay old alerts.
      if (st.first) items = items.slice(-10);
      for (const item of items) for (const evt of toEvents(item, { toasts: !st.first })) hub.publish(userId, "yt", evt);
      st.first = false;
      st.backoff = 0;
      setStatus(st, "info", `コメント取得中：${st.broadcastTitle}`);
      schedule(userId, st, Math.max(minPoll, Number(r.data.pollingIntervalMillis) || 0));
    } catch (e) {
      const reason = String(e?.errors?.[0]?.reason || e?.response?.data?.error?.errors?.[0]?.reason || e?.response?.data?.error || "");
      if (e.budget) {
        setStatus(st, "error", "本日のサービス全体のYouTube取得上限に達しました。日本時間17時ごろに再開します");
        return schedule(userId, st, 30 * 60000);
      }
      if (reason === "invalid_grant") {
        db.deleteToken(userId);
        db.setYtEnabled(userId, false);
        hub.publish(userId, "yt", { kind: "status", level: "error", message: "YouTube連携が解除されました" });
        return stop(userId);
      }
      if (/liveChatEnded|liveChatNotFound|liveChatDisabled|forbidden/i.test(reason)) {
        st.liveChatId = null;
        setStatus(st, "warn", "ライブチャットが終了しました。次の配信を待っています");
        return schedule(userId, st, 60000);
      }
      if (/quotaExceeded|rateLimitExceeded/i.test(reason)) {
        st.backoff = Math.min((st.backoff || 30000) * 2, 30 * 60000);
        setStatus(st, "error", "YouTube APIの上限に達したため一時停止しています");
        return schedule(userId, st, st.backoff);
      }
      st.backoff = Math.min((st.backoff || 10000) * 2, 5 * 60000);
      setStatus(st, "warn", "コメント取得に失敗しました。自動で再試行します");
      console.warn("[youtube] poll failed", userId, reason || e.message);
      schedule(userId, st, st.backoff);
    }
  }

  function reconcile(userId) {
    if (shouldRun(userId)) {
      if (pollers.has(userId)) return;
      const st = { liveChatId: null, pageToken: null, backoff: 0, status: null };
      setStatus(st, "info", "コメント取得を開始します");
      pollers.set(userId, st);
      schedule(userId, st, 200);
    } else stop(userId);
  }

  hub.onCountChange((userId) => reconcile(userId));

  return {
    reconcile,
    status(userId) {
      const st = pollers.get(userId);
      return st ? { running: true, ...st.status, nextAt: st.nextAt } : { running: false };
    },
    usage: () => ({ usedUnits, budget: config.ytDailyBudget, day: budgetDay }),
    stopAll() {
      for (const id of [...pollers.keys()]) stop(id);
    },
  };
}

module.exports = { createYoutubePoller, toEvents, classify };
