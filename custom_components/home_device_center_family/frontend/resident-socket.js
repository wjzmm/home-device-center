// SPDX-License-Identifier: Apache-2.0
// One authenticated HA connection. The application owns session renewal and
// reconnect. An interrupted command is never replayed.
const TIMEOUT = 12000;
const HEARTBEAT = 30000;
const knownErrors = new Set([
  "unauthorized", "forbidden", "unknown_command", "invalid_format", "not_found",
  "conflict", "storage", "invalid", "offline", "failed",
  "unavailable", "duplicate", "expired", "partial", "invalid_invite", "busy",
  "invalid_request", "service_not_found", "timeout", "auth_invalid",
]);
const failure = code => ({code});

function endpoint(url) {
  // The standalone app lives on HA. Never send a bearer token to a different
  // host, downgrade a secure page or put credentials in a request URL.
  const target = new URL("/api/websocket", location.origin);
  if (target.protocol !== "https:" && target.protocol !== "http:") throw failure("invalid_url");
  target.protocol = target.protocol === "https:" ? "wss:" : "ws:";
  if (new URL(url, target).href !== target.href) throw failure("invalid_url");
  return target.href;
}

export async function connectHA(url, accessToken) {
  if (typeof accessToken !== "string" || !accessToken.trim()) throw failure("auth_invalid");
  let address, socket;
  try { address = endpoint(url); }
  catch { throw failure("invalid_url"); }
  try { socket = new WebSocket(address); }
  catch { throw failure("connect_failed"); }

  return new Promise((resolve, reject) => {
    const pending = new Map(), subscriptions = new Map(), listeners = new Set();
    let phase = "connecting", sequence = 0;
    let timer = setTimeout(() => finish("timeout"), TIMEOUT);

    const connection = {
      get connected() { return phase === "ready"; },
      sendMessagePromise(message) { return request(message); },
      subscribeMessage(callback, message) {
        if (typeof callback !== "function") return Promise.reject(failure("invalid_request"));
        return request(message, callback);
      },
      subscribeEvents(callback, eventType) {
        return connection.subscribeMessage(callback, {type:"subscribe_events", event_type:eventType});
      },
      addEventListener(type, fn) {
        if (phase === "ready" && type === "disconnected" && typeof fn === "function") listeners.add(fn);
      },
      removeEventListener(type, fn) {
        if (type === "disconnected") listeners.delete(fn);
      },
      close() { finish("disconnected"); },
    };

    function finish(code) {
      if (phase === "closed") return;
      const wasReady = phase === "ready";
      phase = "closed";
      accessToken = null;
      clearTimeout(timer);
      socket.onmessage = socket.onclose = socket.onerror = null;
      try { socket.close(); } catch { /* Already closed. */ }
      if (!wasReady) reject(failure(code));
      for (const job of pending.values()) {
        clearTimeout(job.timer);
        job.reject(failure(code));
      }
      pending.clear();
      subscriptions.clear();
      for (const fn of [...listeners]) deliver(fn, connection);
      listeners.clear();
    }

    function deliver(callback, event) {
      try { Promise.resolve(callback(event)).catch(() => {}); }
      catch { /* One faulty subscriber cannot interrupt another one. */ }
    }

    function heartbeat() {
      timer = setTimeout(async () => {
        try { await request({type:"ping"}); }
        catch { finish("disconnected"); return; }
        if (connection.connected) heartbeat();
      }, HEARTBEAT);
    }

    function request(message, callback) {
      return new Promise((accept, decline) => {
        if (!connection.connected) return decline(failure("disconnected"));
        const id = ++sequence;
        let payload;
        try {
          if (typeof message?.type !== "string" || !message.type || message.type === "auth" ||
              Object.hasOwn(message, "toJSON")) return decline(failure("invalid_request"));
          payload = JSON.stringify({...message, id});
        } catch { return decline(failure("invalid_request")); }
        const job = {
          accept, reject:decline, ping:message.type === "ping", callback,
          queued:[], timer:setTimeout(() => {
            pending.delete(id);
            decline(failure("timeout"));
            // An unacknowledged subscription may be running on the server.
            // End the session rather than leave an orphan stream.
            if (callback) finish("disconnected");
          }, TIMEOUT),
        };
        pending.set(id, job);
        try { socket.send(payload); }
        catch { finish("disconnected"); }
      });
    }

    function process(frame) {
      if (!frame || typeof frame.type !== "string") return finish("invalid_response");
      if (frame.type === "auth_invalid") return finish("auth_invalid");
      if (phase === "connecting" && frame.type === "auth_required") {
        phase = "authorizing";
        try { socket.send(JSON.stringify({type:"auth", access_token:accessToken})); }
        catch { finish("connect_failed"); }
        finally { accessToken = null; }
        return;
      }
      if (phase === "authorizing" && frame.type === "auth_ok") {
        phase = "ready";
        clearTimeout(timer);
        heartbeat();
        resolve(connection);
        return;
      }
      if (phase !== "ready" || !Number.isSafeInteger(frame.id)) return finish("invalid_response");
      const {id} = frame;
      const job = pending.get(id);
      if (frame.type === "event") {
        const callback = subscriptions.get(id);
        if (callback) deliver(callback, frame.event);
        else if (job?.callback) {
          // Some streams publish an initial snapshot before the result.
          if (job.queued.length >= 128) return finish("invalid_response");
          job.queued.push(frame.event);
        }
        return;
      }
      if (!job) return;
      clearTimeout(job.timer);
      pending.delete(id);
      if (job.ping && frame.type === "pong") return job.accept();
      if (frame.type !== "result" || frame.success !== true) {
        const code = frame.error?.code;
        return job.reject(failure(knownErrors.has(code) ? code : "request_failed"));
      }
      if (!job.callback) return job.accept(frame.result);
      subscriptions.set(id, job.callback);
      job.accept(async () => {
        if (!subscriptions.delete(id) || !connection.connected) return;
        await request({type:"unsubscribe_events", subscription:id});
      });
      for (const event of job.queued) {
        if (subscriptions.has(id)) deliver(job.callback, event);
      }
    }

    socket.onmessage = ({data}) => {
      if (phase === "closed") return;
      let packet;
      try { packet = JSON.parse(data); }
      catch { return finish("invalid_response"); }
      for (const frame of Array.isArray(packet) ? packet : [packet]) {
        if (phase === "closed") break;
        process(frame);
      }
    };
    socket.onclose = socket.onerror = () => finish("disconnected");
  });
}
