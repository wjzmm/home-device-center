// SPDX-License-Identifier: Apache-2.0
// One browser profile and HA user. No HA connection or implicit writes.
const FORMAT = 1;
const LIMIT = 256 * 1024;
const blank = () => ({ devices: {}, areas: {}, picks: {} });

function requireValid(ok) {
  if (!ok) throw new Error("invalid");
}

// Only plain records with their own data properties qualify. Reject getters,
// unknown fields and inherited object keys before any copy or serialization.
function entries(record, fields) {
  requireValid(record && typeof record === "object" &&
    [null, Object.prototype].includes(Object.getPrototypeOf(record)));
  return Reflect.ownKeys(record).map(key => {
    const desc = Object.getOwnPropertyDescriptor(record, key);
    requireValid(typeof key === "string" && !Object.hasOwn(Object.prototype, key) &&
      key !== "prototype" && (!fields || fields.includes(key)) &&
      desc.enumerable && Object.hasOwn(desc, "value"));
    return [key, desc.value];
  });
}

function id(value) {
  requireValid(typeof value === "string" && /^[\p{L}\p{N}_-]{1,128}$/u.test(value) &&
    !Object.hasOwn(Object.prototype, value) && value !== "prototype");
}

function alias(value) {
  requireValid(typeof value === "string" && value.trim() && value.length <= 80 &&
    !/[\u0000-\u001f\u007f-\u009f\u202a-\u202e\u2066-\u2069]/u.test(value));
}

function validate(value) {
  const data = Object.fromEntries(entries(value, ["devices", "areas", "picks"]));
  const next = blank();
  for (const [key, row] of entries(data.devices)) {
    id(key);
    const fields = entries(row, ["alias", "area", "known"]);
    for (const [name, item] of fields) {
      if (name === "alias") alias(item);
      if (name === "area") id(item);
      if (name === "known") requireValid(typeof item === "boolean");
    }
    next.devices[key] = Object.fromEntries(fields);
  }
  for (const [key, name] of entries(data.areas)) {
    id(key);
    alias(name);
    next.areas[key] = name;
  }
  for (const [group, choice] of entries(data.picks)) {
    requireValid(group.length <= 1000);
    const ids = group.split("|");
    // Prefer stable registry IDs, but permit entity IDs in older HA snapshots.
    requireValid(ids.length >= 2 && ids.every((item, index) =>
      item !== "-" && item !== "prototype" && !Object.hasOwn(Object.prototype, item) &&
      /^(?:[\p{L}\p{N}_-]+|[a-z][a-z0-9_]*\.[a-z0-9_]+)$/u.test(item) &&
      (!index || item > ids[index - 1])));
    requireValid(choice === "-" || ids.includes(choice));
    next.picks[group] = choice;
  }
  return next;
}

export class Preferences {
  #key;
  #storage;
  #raw = null;
  #value = blank();
  #revision = 0;
  #undo = null;
  #problem = null;

  constructor(userId, storage) {
    id(userId);
    this.#key = "home-device-family:preferences:" + userId;
    this.#storage = storage ?? null;
    try {
      this.reload();
    } catch {
      // Keep edits in memory only when browser storage is blocked.
      this.#storage = null;
      this.#problem = "storage";
    }
  }

  get key() { return this.#key; }
  get value() { return structuredClone(this.#value); }
  get revision() { return this.#revision; }
  get canUndo() { return this.#undo !== null; }
  get persistent() { return this.#storage !== null; }
  get problem() { return this.#problem; }

  #read() {
    try {
      return this.#storage ? this.#storage.getItem(this.#key) : this.#raw;
    } catch {
      throw new Error("storage");
    }
  }

  reload() {
    const raw = this.#read();
    if (raw === this.#raw) return false;
    this.#raw = raw;
    this.#undo = null;
    this.#value = blank();
    this.#revision++;
    this.#problem = null;
    if (raw !== null) {
      try {
        requireValid(typeof raw === "string" && raw.length <= LIMIT);
        const doc = Object.fromEntries(entries(JSON.parse(raw), ["version", "revision", "value"]));
        requireValid(doc.version === FORMAT && Number.isSafeInteger(doc.revision) &&
          doc.revision > 0 && doc.revision < Number.MAX_SAFE_INTEGER);
        this.#value = validate(doc.value);
        this.#revision = Math.max(this.#revision, doc.revision);
      } catch {
        // Preserve unreadable data until the user explicitly chooses reset.
        this.#problem = "invalid";
      }
    }
    return true;
  }

  #save(next, expected, undo, clear = false) {
    if (expected !== this.#revision) throw new Error("conflict");
    if (this.#problem === "invalid" && !clear) throw new Error("invalid");
    const revision = expected + 1;
    const raw = clear ? null : JSON.stringify({ version: FORMAT, revision, value: next });
    if (raw !== null) requireValid(raw.length <= LIMIT && revision < Number.MAX_SAFE_INTEGER);
    // Optimistic stale-tab guard. Web Storage has no atomic compare-and-swap.
    if (this.#read() !== this.#raw) throw new Error("conflict");
    try {
      if (clear) this.#storage?.removeItem(this.#key);
      else this.#storage?.setItem(this.#key, raw);
    } catch {
      throw new Error("storage");
    }
    this.#raw = raw;
    this.#revision = revision;
    this.#undo = undo;
    this.#value = next;
    if (this.#storage) this.#problem = null;
  }

  commit(nextValue, expectedRevision) {
    this.#save(validate(nextValue), expectedRevision,
      { value: this.#value, absent: this.#raw === null });
  }

  undo(expectedRevision) {
    if (expectedRevision !== this.#revision) throw new Error("conflict");
    requireValid(this.canUndo);
    this.#save(this.#undo.value, expectedRevision, null, this.#undo.absent);
  }

  reset(expectedRevision) {
    // Explicit erase always drops the in-memory undo buffer as well.
    this.#save(blank(), expectedRevision, null, true);
  }
}
