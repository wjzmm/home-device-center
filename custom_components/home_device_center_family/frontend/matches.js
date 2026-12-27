// SPDX-License-Identifier: Apache-2.0
// Candidate generation only. Matching names and similar readings do not establish identity.
const normalize = text => (text || "").normalize("NFKC").toLowerCase().replace(/[\s·_#\-]/g, "");
const exclude = /凌动|断电记忆|呼吸灯|自动关灯|总控|总开关|全屋|全开|全关|全灯|全部|总灯|指示灯|状态灯|提示灯|背光|童锁|按键灯|氛围指示|总电源/;
const generic = /^(开关|墙壁开关|灯光|灯|灯开关|照明|电源|开关状态|灯光开关|light|power|switch)$/;
const compare = (a,b) => a < b ? -1 : a > b ? 1 : 0;

function parse(text, room) {
  let value = normalize(text);
  if (!value || value.length > 96 || exclude.test(value)) return null;
  // Keep only an explicit lamp or lighting circuit. A switch named "通道 1" has no identity.
  value = value.replace(/(?:墙壁)?开关$/, "");
  const suffix = value.match(/(?:\(([1-9]\d?)\)|([1-9]\d?))$/);
  const number = suffix ? suffix[1] || suffix[2] : "";
  const base = (number ? value.slice(0, -suffix[0].length) : value).replace(/(?:墙壁)?开关$/, "");
  if (!/(灯带|灯|照明|灯光)$/.test(base) || generic.test(base)) return null;
  const stem = base.startsWith(room) ? base.slice(room.length) : base;
  if (!stem || stem === "灯光" || stem === "照明") return null;
  return {stem,number};
}

function candidate(device, entity, room, sole) {
  if (entity.reason || !entity.id || (entity.area && entity.area !== room.id)) return;
  if (entity.valid === false && !entity.unavailable) return;
  const roomName = normalize(room.name);
  const label = normalize(entity.name);
  if (exclude.test(label)) return;
  const parent = sole ? parse(device.name, roomName) : null;
  let parsed = parse(entity.name, roomName);
  let name = entity.name;
  // HA often calls the sole control simply "开关" or "灯光". Never apply this
  // fallback to several channels, or to the appliance's unrelated controls.
  if (parent && (
    !label || entity.name === entity.id || generic.test(label) ||
    (parsed && !parsed.number && parent.stem.endsWith(parsed.stem))
  )) {
    parsed = parent;
    name = device.name;
  }
  if (!parsed) return;
  return {
    ...parsed,
    kind:entity.domain,
    platform:entity.platform || device.source,
    item:{deviceId:device.id, entityId:entity.id, name, source:device.source || entity.platform || "", state:entity.state},
  };
}

function group(room, name, rows) {
  // An unnumbered switch and its numbered peer are a possible pair. A series
  // such as 灯带 1, 灯带 2 is not sufficient evidence, even with the same prefix.
  const anchors = rows.filter(r => !r.number);
  const numbered = rows.filter(r => r.number && r.kind === "switch");
  if (!anchors.length) return;
  const included = numbered.length === 1 ? [...anchors, ...numbered] : anchors;
  if (included.length < 2 || !included.some(r => r.kind === "switch")) return;
  const alias = included.some(r => r.stem === "灯") && name === "主灯";
  const reason = alias ? "同一房间的灯和主灯开关来自不同集成" :
    included.length > anchors.length ? "同一房间的灯名带有序号，可能是双控" :
    "同一房间存在同名照明入口";
  included.sort((a,b) => compare(a.number,b.number) || compare(a.item.entityId,b.item.entityId));
  return {room,name,reason,items:included.map(r => r.item)};
}

export function findMatches(devices) {
  const areas = new Map(), counts = new Map();
  for (const d of devices) {
    if (!d.id || ["disabled","missing","empty"].includes(d.type) || d.rooms?.length !== 1) continue;
    const room = d.rooms[0];
    if (!room.id || !room.name || ["区域待核对","未分配"].includes(room.name)) continue;
    const controls = d.main.filter(e => !e.reason && ["switch","light"].includes(e.domain));
    const lights = controls.filter(e => e.domain === "light");
    for (const e of controls) {
      // A sole light can coexist with auxiliary switches on the same lamp.
      const sole = e.domain === "light" ? lights.length === 1 : controls.length === 1;
      const row = candidate(d,e,room,sole);
      if (!row) continue;
      counts.set(e.id,(counts.get(e.id) || 0) + 1);
      if (!areas.has(room.id)) areas.set(room.id, {room:room.name, groups:new Map()});
      const groups = areas.get(room.id).groups;
      if (!groups.has(row.stem)) groups.set(row.stem,[]);
      groups.get(row.stem).push(row);
    }
  }
  const out = [];
  for (const {room,groups} of areas.values()) {
    // Only relax “room + 灯” vs “room + 主灯” for a unique smart light with
    // a switch from a different integration. Avoid general fuzzy matching.
    const lights = groups.get("灯"), main = groups.get("主灯");
    if (lights?.length === 1 && lights[0].kind === "light" && !lights[0].number &&
        lights[0].platform && main?.some(r => r.kind === "switch" && !r.number &&
        r.platform && r.platform !== lights[0].platform)) {
      main.push(lights[0]);
      groups.delete("灯");
    }
    for (const [name,rows] of groups) {
      const match = group(room,name,rows.filter(r => counts.get(r.item.entityId) === 1));
      if (match) out.push(match);
    }
  }
  return out.sort((a,b) => compare(a.room,b.room) || compare(a.name,b.name) ||
    compare(a.items[0].entityId,b.items[0].entityId)).slice(0,100);
}
