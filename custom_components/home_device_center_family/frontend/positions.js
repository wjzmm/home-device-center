// SPDX-License-Identifier: Apache-2.0
// Local point overrides only. Keep room geometry, HA state and undo history out
// of browser storage. The caller checks current room membership on every use.
const FORMAT = 1;
const MAX_LENGTH = 256 * 1024;
const MAX_POINTS = 2000;

function check(ok) {
  if (!ok) throw new Error("invalid");
}

function safeName(key) {
  return typeof key === "string" && !Object.hasOwn(Object.prototype, key) && key !== "prototype";
}

// Never use an entity_id as an identity. A replacement can reuse that name.
function stableId(key) {
  check(safeName(key) && /^[\p{L}\p{N}_-]{1,128}$/u.test(key));
}

function sceneId(key) {
  check(safeName(key) && key.length <= 160 && key.trim() &&
    !/[\p{Cc}\p{Cs}\u202a-\u202e\u2066-\u2069]/u.test(key));
}

// Do not invoke field getters or toJSON on objects supplied by callers.
function fields(value, names) {
  check(value && typeof value === "object" &&
    [Object.prototype, null].includes(Object.getPrototypeOf(value)));
  const keys = Reflect.ownKeys(value);
  check(names ? keys.length === names.length : keys.length <= MAX_POINTS);
  return keys.map(key => {
    if (names) check(names.includes(key));
    else stableId(key);
    const desc = Object.getOwnPropertyDescriptor(value, key);
    check(desc.enumerable && Object.hasOwn(desc, "value"));
    return [key, desc.value];
  });
}

function distance(n) {
  check(Number.isFinite(n) && n >= 0 && n <= 10000);
  return n === 0 ? 0 : n;
}

function validated(value) {
  return Object.fromEntries(fields(value).map(([id, point]) => {
    const { room, x, y } = Object.fromEntries(fields(point, ["room", "x", "y"]));
    sceneId(room);
    return [id, { room, x: distance(x), y: distance(y) }];
  }));
}

export class Positions {
  #storage;
  #key;
  #raw = null;
  #value = {};
  #revision = 0;
  #problem = null;
  #undo = null;

  constructor(userId, houseId, storage) {
    stableId(userId);
    sceneId(houseId);
    this.#key = "home-device-family:positions:" + userId + ":" + encodeURIComponent(houseId);
    this.#storage = storage ?? null;
    try {
      this.reload();
    } catch {
      // Initial access denied: edits can only live in this instance.
      this.#storage = null;
      this.#problem = "storage";
    }
  }

  get key() { return this.#key; }
  get value() { return structuredClone(this.#value); }
  get revision() { return this.#revision; }
  get persistent() { return this.#storage !== null; }
  get problem() { return this.#problem; }
  get canUndo() { return this.#undo !== null; }

  #read() {
    try {
      return this.#storage === null ? this.#raw : this.#storage.getItem(this.#key);
    } catch {
      throw new Error("storage");
    }
  }

  reload() {
    const raw = this.#read();
    if (raw === this.#raw) return false;
    this.#raw = raw;
    this.#revision++;
    this.#undo = null;
    this.#value = {};
    this.#problem = null;
    if (raw !== null) {
      try {
        check(typeof raw === "string" && raw.length <= MAX_LENGTH);
        const doc = Object.fromEntries(fields(JSON.parse(raw), ["version", "revision", "value"]));
        check(doc.version === FORMAT && Number.isSafeInteger(doc.revision) &&
          doc.revision > 0 && doc.revision < Number.MAX_SAFE_INTEGER / 2);
        this.#value = validated(doc.value);
        this.#revision = Math.max(this.#revision, doc.revision);
      } catch {
        // Never repair or overwrite corrupt data on read. Only reset can erase it.
        this.#problem = "invalid";
      }
    }
    return true;
  }

  #save(next, expected, undo, clear = false) {
    if (expected !== this.#revision) throw new Error("conflict");
    if (!clear && this.#problem === "invalid") throw new Error("invalid");
    const revision = this.#revision + 1;
    const raw = clear ? null : JSON.stringify({ version: FORMAT, revision, value: next });
    check(raw === null || raw.length <= MAX_LENGTH);
    // Optimistic only. Web Storage cannot make a read and write atomic.
    if (this.#read() !== this.#raw) throw new Error("conflict");
    try {
      if (clear) this.#storage?.removeItem(this.#key);
      else this.#storage?.setItem(this.#key, raw);
    } catch {
      throw new Error("storage");
    }
    this.#value = next;
    this.#raw = raw;
    this.#revision = revision;
    this.#undo = undo;
    if (this.persistent) this.#problem = null;
  }

  commit(nextValue, expectedRevision) {
    this.#save(validated(nextValue), expectedRevision,
      { value: this.#value, absent: this.#raw === null });
  }

  undo(expectedRevision) {
    if (expectedRevision !== this.#revision) throw new Error("conflict");
    check(this.canUndo);
    this.#save(this.#undo.value, expectedRevision, null, this.#undo.absent);
  }

  reset(expectedRevision) {
    this.#save({}, expectedRevision, null, true);
  }
}
