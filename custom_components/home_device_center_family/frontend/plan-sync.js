// SPDX-License-Identifier: Apache-2.0
import { validateBlueprint } from "./blueprint.js?rev=040";
import { containsPoint } from "./geometry.js?rev=030";

// HA scopes frontend user data to the authenticated user. This module never
// takes an account ID or a storage key from a document or the caller.
const KEY = "home_device_center_family_plans_v1";
const MAX_PLANS = 10;
const MAX_POINTS = 2000;
const MAX_BYTES = 300 * 1024;
const messages = {
  inactive: "连接或账号已变更，请重新打开设备中心。",
  storage: "暂时无法同步户型，请刷新后确认结果。",
  timeout: "同步超时，请先刷新确认结果。",
  invalid: "请检查户型名称、房间及设备点位。",
  corrupt: "账号中的户型数据不完整或版本不兼容，已停止写入。",
  limit: "每个账号最多保存 10 个户型，合计不超过 300 KiB，每个户型最多 2000 个点位。",
  conflict: "户型已在其他窗口修改，请刷新后确认，或另存为副本。",
  busy: "正在同步上一次修改，请稍后再试。",
};
function error(code) {
  return Object.assign(new Error(messages[code]), { code });
}
function check(ok, code = "invalid") {
  if (!ok) throw error(code);
}
function record(input, names) {
  check(input && typeof input === "object" && [Object.prototype, null].includes(Object.getPrototypeOf(input)));
  const keys = Reflect.ownKeys(input);
  if (names) check(keys.length === names.length);
  else check(keys.length <= MAX_POINTS, "limit");
  return Object.fromEntries(keys.map(key => {
    check(typeof key === "string" && (names ? names.includes(key) :
      !Object.hasOwn(Object.prototype, key) && key !== "prototype" && /^[\p{L}\p{N}_-]{1,128}$/u.test(key)));
    const desc = Object.getOwnPropertyDescriptor(input, key);
    check(desc.enumerable && Object.hasOwn(desc, "value"));
    return [key, desc.value];
  }));
}
function planId(id) {
  check(typeof id === "string" && /^p_[a-f0-9]{16,32}$/.test(id));
}
function revision() {
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  return Array.from(bytes, n => n.toString(16).padStart(2, "0")).join("");
}
function readPlan(input, stored) {
  const keys = ["id", "name", "scene", "positions"];
  if (stored) keys.push("rev", "updated");
  const { id, name, scene: raw, positions: points, rev, updated } = record(input, keys);
  planId(id);
  check(typeof name === "string" && name.length >= 1 && name.length <= 48 && name === name.trim());
  let scene;
  try { scene = validateBlueprint(raw); }
  catch { throw error("invalid"); }
  check(scene.id === id && scene.name === name);
  const rooms = new Map(scene.rooms.map(room => [room.id, room]));
  const positions = {};
  for (const [ref, point] of Object.entries(record(points))) {
    const { room, x, y } = record(point, ["room", "x", "y"]);
    check(rooms.has(room) && Number.isFinite(x) && Number.isFinite(y) && x >= 0 && y >= 0 &&
      containsPoint(rooms.get(room), [x, y]));
    positions[ref] = { room, x, y };
  }
  const result = { id, name, scene, positions };
  if (!stored) return result;
  check(typeof rev === "string" && /^[a-zA-Z0-9_-]{1,128}$/.test(rev));
  check(Number.isSafeInteger(updated) && updated >= 0);
  return { ...result, rev, updated };
}

// Compare by value, independent of JSON object key order. The first argument
// is always a validated, depth-bounded model, even when the other is malformed.
function equal(model, other) {
  if (model === other) return true;
  if (!model || !other || typeof model !== "object" || typeof other !== "object" ||
      Array.isArray(model) !== Array.isArray(other)) return false;
  const keys = Object.keys(model);
  return keys.length === Object.keys(other).length &&
    keys.every(k => Object.hasOwn(other, k) && equal(model[k], other[k]));
}
function encode(plans) {
  check(plans.length <= MAX_PLANS, "limit");
  if (!plans.length) return null;
  const value = { version: 1, plans };
  check(new TextEncoder().encode(JSON.stringify(value)).length <= MAX_BYTES, "limit");
  return value;
}
function decode(message) {
  try {
    const { value } = record(message, ["value"]);
    if (value === null) return [];
    const { version, plans } = record(value, ["version", "plans"]);
    check(version === 1 && Array.isArray(plans) && plans.length <= MAX_PLANS);
    const clean = Array.from(plans, item => readPlan(item, true));
    check(new Set(clean.map(p => p.id)).size === clean.length);
    // Reject unfamiliar fields in existing data rather than discard them on
    // the next update. Only new input can be projected onto the scene schema.
    check(equal(clean, plans));
    encode(clean);
    return clean;
  } catch { throw error("corrupt"); }
}

export class PlanSync {
  #connection;
  #allowed;
  #onChange;
  #onError;
  #started = false;
  #stopped = false;
  #busy = false;
  #off;
  #plans = null;
  #damaged = false;
  #pending = new Set();
  #sequence = 0;

  constructor(connection, isAllowed, onChange = () => {}, onError = () => {}) {
    this.#connection = connection;
    this.#allowed = isAllowed;
    this.#onChange = onChange;
    this.#onError = onError;
  }

  #active() {
    if (this.#stopped || !this.#started) return false;
    try {
      if (this.#connection.connected !== false && this.#allowed()) return true;
    } catch { /* A missing session must fail closed. */ }
    this.stop();
    return false;
  }

  get plans() { return this.#active() ? structuredClone(this.#plans ?? []) : []; }
  get live() { return this.#active() && !!this.#off; }

  #disconnect = () => this.stop();

  stop() {
    if (this.#stopped) return;
    this.#stopped = true;
    this.#plans = null;
    this.#connection?.removeEventListener?.("disconnected", this.#disconnect);
    for (const cancel of this.#pending) cancel();
    this.#unsubscribe(this.#off);
    this.#off = undefined;
  }

  #unsubscribe(off) {
    if (typeof off !== "function") return;
    try { Promise.resolve(off()).catch(() => {}); }
    catch { /* The socket may already have closed. */ }
  }

  async #wait(request) {
    check(this.#active(), "inactive");
    let timer, cancel;
    const limit = new Promise((_, reject) => {
      timer = setTimeout(() => reject(error("timeout")), 12000);
      cancel = () => reject(error("inactive"));
      this.#pending.add(cancel);
    });
    try {
      const response = await Promise.race([request(), limit]);
      check(this.#active(), "inactive");
      return response;
    } catch (err) {
      check(this.#active(), "inactive");
      throw error(err?.code === "timeout" ? "timeout" : "storage");
    } finally {
      clearTimeout(timer);
      this.#pending.delete(cancel);
    }
  }

  async start() {
    check(!this.#started && !this.#stopped, "inactive");
    this.#started = true;
    check(this.#active(), "inactive");
    this.#connection.addEventListener?.("disconnected", this.#disconnect);
    if (typeof this.#connection.subscribeMessage === "function") {
      let listening = true, subscription;
      const receive = message => {
        if (!listening || !this.#active()) return;
        try { this.#accept(message); }
        catch (err) { if (this.#active()) this.#onError(err); }
      };
      try {
        this.#off = await this.#wait(() => {
          subscription = Promise.resolve(this.#connection.subscribeMessage(receive,
            { type: "frontend/subscribe_user_data", key: KEY }));
          return subscription;
        });
      } catch {
        // Some HA versions only implement get/set. A subscription may still
        // resolve after timeout or logout, in which case detach it immediately.
        listening = false;
        subscription?.then(off => this.#unsubscribe(off), () => {});
      }
      if (!this.#active()) {
        this.#unsubscribe(this.#off);
        this.#off = undefined;
        throw error("inactive");
      }
    }
    return this.refresh();
  }

  #accept(message) {
    this.#sequence++;
    const wasDamaged = this.#damaged;
    this.#damaged = true;
    const next = decode(message);
    this.#damaged = false;
    if (!wasDamaged && equal(next, this.#plans)) return;
    this.#plans = next;
    this.#onChange(structuredClone(next));
  }

  async refresh() {
    // A push or newer read can arrive while awaiting the response. Refetch
    // instead of rolling back to a stale snapshot, including after bad pushes.
    for (let i = 0; i < 3; i++) {
      const seq = this.#sequence;
      const result = await this.#wait(() => this.#connection.sendMessagePromise({
        type: "frontend/get_user_data", key: KEY,
      }));
      check(this.#active(), "inactive");
      if (seq !== this.#sequence) continue;
      this.#accept(result);
      check(this.#active(), "inactive");
      return this.plans;
    }
    throw error("conflict");
  }

  async save(input, expectedRev) {
    check(this.#active(), "inactive");
    const draft = readPlan(input, false);
    const plans = await this.#write(draft.id, draft, expectedRev);
    return plans.find(p => p.id === draft.id);
  }

  async remove(id, expectedRev) {
    planId(id);
    return this.#write(id, null, expectedRev);
  }

  async #write(id, draft, expectedRev) {
    check(this.#active(), "inactive");
    check(!this.#busy, "busy");
    this.#busy = true;
    try {
      // HA exposes a whole-value write only. Check the latest revision before
      // merging and read back once afterwards. This is optimistic, not atomic.
      const previous = this.#plans?.find(p => p.id === id);
      await this.refresh();
      check(this.#active(), "inactive");
      check(!this.#damaged, "corrupt");
      const current = this.#plans.find(p => p.id === id);
      if (draft && expectedRev === null) check(!current, "conflict");
      else {
        check(current && current.rev === expectedRev, "conflict");
        if (previous?.rev === expectedRev) check(equal(previous, current), "conflict");
      }
      const plans = this.#plans.slice();
      const index = current ? plans.indexOf(current) : plans.length;
      if (!draft) plans.splice(index, 1);
      else plans[index] = { ...draft, rev: revision(), updated: Date.now() };
      const value = encode(plans);
      await this.#wait(() => this.#connection.sendMessagePromise({
        type: "frontend/set_user_data", key: KEY, value: structuredClone(value),
      }));
      const result = await this.refresh();
      check(this.#active(), "inactive");
      check(!this.#damaged, "corrupt");
      check(equal(plans, result) && equal(plans, this.#plans), "conflict");
      return result;
    } finally {
      this.#busy = false;
    }
  }
}
