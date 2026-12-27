// SPDX-License-Identifier: Apache-2.0
// HA WebSocket adapter. The host owns authentication, connection and entity state.
const REGISTRIES = {
  devices: "device_registry",
  entities: "entity_registry",
  areas: "area_registry",
};
const FIELDS = {
  devices: ["id", "name", "name_by_user", "manufacturer", "model", "area_id",
    "config_entry_id", "disabled_by", "via_device_id", "entry_type"],
  entities: ["entity_id", "id", "name", "original_name", "device_id", "area_id",
    "entity_category", "platform", "disabled_by", "hidden_by", "config_entry_id",
    "device_class", "original_device_class", "translation_key"],
  areas: ["area_id", "name", "floor_id"],
  entries: ["entry_id", "domain", "state", "disabled_by"],
};
const SOURCES = new Set(["bluetooth", "dhcp", "discovery", "esphome", "hardware",
  "hassio", "homekit", "integration_discovery", "mqtt", "ssdp", "unignore", "usb", "zeroconf"]);
const STREAMS = {
  entries: ["config_entries/subscribe", "config_entries/get"],
  flows: ["config_entries/flow/subscribe", "config_entries/flow/progress"],
};
const TIMEOUT = 12000;

function required(value) {
  if (typeof value !== "string" || !value) throw new TypeError("Invalid HA record");
  return value;
}

// Explicit allowlist. In particular, never persist flow context, credentials, registry
// identifiers, hardware addresses, serial numbers, configuration URLs or account titles.
function project(key, row) {
  const out = {};
  for (const field of FIELDS[key]) {
    const value = row[field];
    if (value === null || typeof value === "string") out[field] = value;
  }
  required(out[FIELDS[key][0]]);
  if (key === "devices") {
    const ids = Array.isArray(row.config_entries) ? row.config_entries : [];
    out.config_entries = [...new Set([...ids, out.config_entry_id].filter(
      id => typeof id === "string" && id
    ))];
  }
  if (key === "entries") required(out.domain);
  return out;
}

// The first batch (including []) replaces the old view. Later batches are deltas.
// A removed flow can be a cancellation; it never implies a new device.
function reduceStream(key, previous, batch) {
  if (!Array.isArray(batch)) throw new TypeError("Invalid HA stream");
  const next = !batch.length || batch.some(item => item.type === null)
    ? new Map() : new Map(previous);
  for (const item of batch) {
    const id = required(key === "entries" ? item.entry.entry_id : item.flow_id);
    if (item.type === "removed") {
      next.delete(id);
    } else if (item.type === null || item.type === "added" || item.type === "updated") {
      if (key === "entries") {
        next.set(id, project("entries", item.entry));
        continue;
      }
      const source = required(item.flow.context.source);
      if (source === "user" || source === "reconfigure") {
        next.delete(id);
        continue;
      }
      const domain = required(item.flow.handler);
      if (!/^[a-z0-9_]+$/.test(domain)) throw new TypeError("Invalid integration domain");
      const kind = source === "reauth" ? "reauth" : SOURCES.has(source) ? "discover" : "review";
      next.set(id, { id, domain, kind });
    } else {
      throw new TypeError("Unsupported HA event");
    }
  }
  return next;
}

function empty(connected) {
  const availability = {};
  for (const key of [...Object.keys(REGISTRIES), ...Object.keys(STREAMS)]) {
    availability[key] = connected ? "loading" : "error";
  }
  return { devices: [], entities: [], areas: [], entries: [], flows: [], availability, connected };
}

async function release(unsubscribe) {
  try { await unsubscribe(); } catch { /* Socket may already have closed. */ }
}

export class HaFeed {
  constructor(onUpdate) {
    this.emit = onUpdate;
    this.snapshot = empty(false);
    this.subscriptions = new Set();
    this.timers = new Set();
    this.epoch = 0;
  }

  update(hass) {
    const conn = hass?.connection;
    if (!conn || hass.user?.is_admin !== true) {
      if (this.conn || !this.denied) {
        this.stop();
        this.denied = true;
        this.emit(this.snapshot);
      }
      return;
    }
    if (this.conn !== conn || this.user !== hass.user.id) {
      this.stop();
      this.conn = conn;
      this.user = hass.user.id;
      this.listeners = {
        disconnected: () => { if (this.conn === conn) this.start(false); },
        ready: () => { if (this.conn === conn) this.refresh(); },
      };
      for (const [type, handler] of Object.entries(this.listeners)) {
        conn.addEventListener?.(type, handler);
      }
      this.refresh();
    } else if (typeof conn.connected === "boolean" && conn.connected !== this.snapshot.connected) {
      this.start(conn.connected);
    }
  }

  refresh() {
    if (this.conn) this.start(this.conn.connected !== false);
  }

  stop() {
    this.cancel();
    for (const [type, handler] of Object.entries(this.listeners || {})) {
      this.conn?.removeEventListener?.(type, handler);
    }
    this.listeners = this.conn = this.user = null;
    this.denied = false;
    this.snapshot = empty(false);
  }

  cancel() {
    this.epoch++;
    for (const timer of this.timers) clearTimeout(timer);
    this.timers.clear();
    for (const off of this.subscriptions) void release(off);
    this.subscriptions.clear();
  }

  start(connected) {
    this.cancel();
    const epoch = this.epoch;
    this.snapshot = empty(connected);
    this.emit(this.snapshot);
    if (!connected || this.epoch !== epoch) return;
    for (const [key, registry] of Object.entries(REGISTRIES)) {
      this.registry(epoch, key, registry);
    }
    for (const [key, [type, fallback]] of Object.entries(STREAMS)) {
      this.stream(epoch, key, type, fallback);
    }
  }

  publish(epoch, key, rows) {
    if (epoch !== this.epoch) return;
    const availability = { ...this.snapshot.availability, [key]: rows ? "ready" : "error" };
    this.snapshot = { ...this.snapshot, [key]: rows ?? [], availability };
    this.emit(this.snapshot);
  }

  timer(delay, callback) {
    const id = setTimeout(() => {
      this.timers.delete(id);
      callback();
    }, delay);
    this.timers.add(id);
    return () => {
      clearTimeout(id);
      this.timers.delete(id);
    };
  }

  // HA's library resubscribes automatically unless explicitly asked not to. A new
  // connection gets an independent epoch so no old subscription can refill the view.
  async subscribe(epoch, message, receive, valid) {
    const off = await this.conn.subscribeMessage(
      data => { if (epoch === this.epoch && valid()) receive(data); },
      message, { resubscribe: false }
    );
    if (epoch === this.epoch && valid()) {
      this.subscriptions.add(off);
      return off;
    }
    void release(off);
  }

  async read(epoch, key, type, parse, valid = () => true) {
    let expired = false;
    const done = this.timer(TIMEOUT, () => {
      expired = true;
      if (valid()) this.publish(epoch, key, null);
    });
    let result;
    try {
      const rows = await this.conn.sendMessagePromise({ type });
      if (!Array.isArray(rows)) throw new TypeError("Invalid HA list");
      result = parse(rows);
    } catch {
      result = null;
    } finally {
      done();
    }
    if (!expired && valid()) this.publish(epoch, key, result);
  }

  registry(epoch, key, registry) {
    let version = 0;
    let cancelPending;
    const reload = () => {
      const sequence = ++version;
      void this.read(epoch, key, "config/" + registry + "/list",
        rows => rows.map(row => project(key, row)), () => version === sequence);
    };
    const changed = () => {
      version++;
      cancelPending?.();
      cancelPending = this.timer(150, reload);
    };
    // Register first. If change notifications are not supported, explicit refresh
    // still yields a usable snapshot. Coalesce registry bursts during device setup.
    void this.subscribe(epoch, { type: "subscribe_events", event_type: registry + "_updated" },
      changed, () => true).catch(() => {});
    reload();
  }

  stream(epoch, key, type, fallback) {
    let live = true;
    let records = new Map();
    let unsubscribe;
    const useSnapshot = error => {
      if (!live || epoch !== this.epoch) return;
      live = false;
      finish();
      if (unsubscribe && this.subscriptions.delete(unsubscribe)) void release(unsubscribe);
      if (error?.code === "unauthorized" || error?.code === "forbidden") {
        this.publish(epoch, key, null);
        return;
      }
      void this.read(epoch, key, fallback, rows => {
        const events = rows.map(row => key === "entries"
          ? { type: null, entry: row }
          : { type: null, flow_id: row.flow_id, flow: row });
        return [...reduceStream(key, null, events).values()];
      });
    };
    const finish = this.timer(TIMEOUT, useSnapshot);
    void this.subscribe(epoch, { type }, batch => {
      finish();
      try {
        records = reduceStream(key, records, batch);
      } catch {
        useSnapshot();
        return;
      }
      this.publish(epoch, key, [...records.values()]);
    }, () => live).then(off => {
      // A snapshot timeout may race the subscription acknowledgement.
      if (!live && this.subscriptions.delete(off)) void release(off);
      else if (live) unsubscribe = off;
    }, useSnapshot);
  }
}
