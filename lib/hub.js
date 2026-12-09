"use strict";
// In-process fan-out of Server-Sent Events to each user's open overlays.
// One Railway instance is enough for the limited release; moving to several
// instances would need Redis pub/sub here (the interface stays the same).
function createHub({ keepAliveMs = 25000 } = {}) {
  const byUser = new Map(); // userId -> Set<res>
  const listeners = new Set(); // (userId, count) => void

  function notify(userId) {
    const n = byUser.get(userId)?.size || 0;
    for (const fn of listeners) fn(userId, n);
  }
  function write(res, event, data) {
    try {
      res.write(`event: ${event}\ndata: ${JSON.stringify(data).replace(/\u2028|\u2029/g, "")}\n\n`);
    } catch {
      /* closed socket */
    }
  }
  const timer = setInterval(() => {
    for (const set of byUser.values()) for (const res of set) res.write(": ping\n\n");
  }, keepAliveMs);
  timer.unref();

  return {
    // Attach an SSE response; returns a detach function.
    attach(userId, req, res, initial = []) {
      res.status(200);
      res.set({
        "Content-Type": "text/event-stream; charset=utf-8",
        "Cache-Control": "no-cache, no-transform",
        Connection: "keep-alive",
        "X-Accel-Buffering": "no",
      });
      res.flushHeaders?.();
      res.write("retry: 3000\n\n");
      for (const [event, data] of initial) write(res, event, data);
      if (!byUser.has(userId)) byUser.set(userId, new Set());
      byUser.get(userId).add(res);
      notify(userId);
      const detach = () => {
        const set = byUser.get(userId);
        if (!set?.delete(res)) return;
        if (!set.size) byUser.delete(userId);
        notify(userId);
      };
      req.on("close", detach);
      return detach;
    },
    publish(userId, event, data) {
      for (const res of byUser.get(userId) || []) write(res, event, data);
    },
    // Close every stream of a user (key rotated / account deleted).
    disconnect(userId) {
      for (const res of byUser.get(userId) || []) {
        write(res, "revoked", {});
        res.end();
      }
      byUser.delete(userId);
      notify(userId);
    },
    count: (userId) => byUser.get(userId)?.size || 0,
    onCountChange: (fn) => listeners.add(fn),
    close() {
      clearInterval(timer);
      for (const set of byUser.values()) for (const res of set) res.end();
      byUser.clear();
    },
  };
}

module.exports = { createHub };
