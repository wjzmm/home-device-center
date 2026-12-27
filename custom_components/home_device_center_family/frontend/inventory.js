// SPDX-License-Identifier: Apache-2.0
// The list counts registry records, never guesses physical identities by name.
const collator = new Intl.Collator("zh-CN", {numeric:true, sensitivity:"base"});
const sources = new Map(Object.entries({
  xiaomi_home:"米家", uiot_home:"UIOT 智能家居", uiot_floor:"UIOT 地暖", midea:"美的",
  bluetooth: "蓝牙", homekit_controller: "HomeKit 设备", homekit: "HomeKit 桥接",
  zha:"Zigbee", mqtt:"MQTT", matter:"Matter", hue:"Hue", mobile_app:"移动应用",
  thread:"Thread", esphome:"ESPHome", dlna_dmr:"DLNA", cast:"Google Cast"
}));
export const brand = d => sources.get(d) || (d || "其他").replaceAll("_"," ");
export const clean = text => String(text ?? "").replace(/[\u0000-\u001f\u202a-\u202e\u2066-\u2069]/g," ").trim();
export const escapeText = text => clean(text).replace(/[<>&"']/g, c =>
  ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"})[c]);
const sorted = xs => xs.sort((a,b) => collator.compare(a.name,b.name));
const codes = {
  on:"开启", off:"关闭", open:"打开", closed:"关闭", locked:"已锁", unlocked:"未锁",
  opening:"正在打开", closing:"正在关闭", playing:"播放中", paused:"暂停",
  idle:"空闲", standby:"待机", heat:"制热", cool:"制冷", dry:"除湿", auto:"自动",
  fan_only:"送风",heat_cool:"自动温控", cleaning:"清扫中", docked:"充电座",
  returning:"回充中", error:"异常", unavailable:"不可用", unknown:"待上报",
  detected:"已检测到", clear:"无", save_power:"节能", charging:"充电中"
};
const mainDomains = new Set("light switch climate cover fan vacuum sensor binary_sensor humidifier water_heater air_quality media_player lock valve".split(" "));
const allowedUnits = new Set("°C °F % W kW kWh Wh ppm mg/L µg/m³ hPa lx V A L m³ Pa min s h dB mm kg m/s mA Hz".split(" "));
function displayState(s, domain) {
  if (!s) return "暂无状态";
  const value = s.state;
  if (value === "unknown" || value === "unavailable") return codes[value];
  if (domain==="event"&&typeof value==="string"&&/^\d{4}-\d\d-\d\dT/.test(value)&&Number.isFinite(Date.parse(value))) return "有记录";
  if (!mainDomains.has(domain)) return "已收到数据";
  const dc = s.attributes?.device_class;
  if (domain === "binary_sensor" && ["on","off"].includes(value)) {
    const on = value === "on";
    if (["opening","door","window","garage_door"].includes(dc)) return on?"打开":"关闭";
    if (["motion","occupancy","presence"].includes(dc)) return on?"检测到活动":"无活动";
    if (["problem","moisture","smoke","gas"].includes(dc)) return on?"异常":"正常";
    if (dc === "connectivity") return on?"已连接":"未连接";
    if (dc === "battery") return on?"电量低":"正常";
  }
  if (domain==="sensor"&&["正常","休眠","休眠中","待机","工作中","充电中","离线","电量低"].includes(value))return value;
  if (Object.hasOwn(codes,value)) return codes[value];
  const unit = s.attributes?.unit_of_measurement;
  if (domain==="sensor" && allowedUnits.has(unit) && /^-?\d{1,7}(\.\d+)?$/.test(value)) {
    return Number(Number(value).toFixed(2))+" "+unit;
  }
  return "已收到数据";
}

function projection(e, states) {
  const s = states[e.entity_id], domain = e.entity_id.split(".")[0];
  const reason = e.disabled_by ? "已禁用" : e.hidden_by ? "已隐藏" :
    e.entity_category === "diagnostic" ? "诊断" : e.entity_category === "config" ? "配置" : "";
  const state = s?.state;
  return {id:e.entity_id,domain,area:e.area_id,platform:e.platform,reason,
    name:clean(e.name || e.original_name || s?.attributes?.friendly_name || e.entity_id),
    state:reason || displayState(s,domain), valid:!!state && !["unknown","unavailable"].includes(state),
    unavailable:state==="unavailable", updated:s?.last_updated || null};
}

function deviceIcon(name,entities) {
  const pairs=[[/灯|照明|lamp|bulb/i,"light"],[/洗衣|洗烘|washer/i,"laundry"],[/冰箱|fridge/i,"fridge"],
    [/风扇|风机|新风/i,"fan"],[/温控|地暖|空调|温度/i,"climate"],[/门铃|门磁|门锁/i,"door"],
    [/窗帘|窗纱/i,"cover"],[/扫地|拖地/i,"vacuum"],[/开关|插座/i,"switch"],[/电视|音箱|音响/i,"media_player"]];
  return pairs.find(([pattern])=>pattern.test(name))?.[1] ||
    entities.find(e=>["light","climate","cover","switch","fan","media_player","vacuum"].includes(e.domain))?.domain ||
    (entities.some(e=>e.domain.includes("sensor"))?"sensor":"device");
}

const primaryDomains=new Set(["light","climate","cover","fan","vacuum","humidifier","water_heater","media_player","lock","valve"]);

// A purifier's child-lock switch, for example, is not its power state.
// A doorbell's single light entity typically controls just the indicator.
function doorbellInfo(model,name,domains,main,states){
  if(!domains.includes("xiaomi_home")||!(/\.cateye\.|\.doorbell\./i.test(model)||/门铃|猫眼|doorbell/i.test(name)))return null;
  const battery=main.find(e=>e.valid&&e.domain==="sensor"&&
    (states[e.id]?.attributes?.device_class==="battery"||/电量|battery level/i.test(e.name))&&
    /^(?:100|[1-9]?\d(?:\.\d+)?) %$/.test(e.state)&&!states[e.id]?.attributes?.restored);
  const working=main.find(e=>e.domain==="sensor"&&/工作状态/.test(e.name)&&e.valid&&
    ["正常","休眠","休眠中","待机","工作中","充电中","离线","电量低"].includes(e.state)&&!states[e.id]?.attributes?.restored);
  return {battery:battery?"电量 "+battery.state.replace(" %","%"):"",working:working?.state||""};
}
function headline(name,main,valid,type,label,bell){
  if(type!=="ready")return label;
  if(bell)return bell.battery||bell.working||"已收到数据";
  const primary=main.filter(e=>primaryDomains.has(e.domain));
  const switches=main.filter(e=>e.domain==="switch");
  let item;
  if(primary.length===1)item=primary[0];
  else if(!primary.length&&switches.length===1&&/灯|照明|开关|插座|lamp|bulb|outlet|plug|switch/i.test(name))item=switches[0];
  else if(!switches.length&&main.length===1)item=main[0];
  if(item?.valid&&item.state!=="已收到数据")return item.state;
  return valid+" / "+main.length+" 项";
}

function suggest(name,areas){
  const norm=s=>s.normalize("NFKC").toLowerCase().replace(/\s+/g,"");
  const target=norm(name);
  const matches=[...areas.values()].filter(v=>norm(v).length>=2&&target.includes(norm(v)));
  return matches.length===1?matches[0]:"";
}

export function project(snapshot,states={}) {
  const areas=new Map(snapshot.areas.map(a=>[a.area_id,clean(a.name)]));
  const entries=new Map(snapshot.entries.map(a=>[a.entry_id,a.domain]));
  const entities=new Map(), orphans=[];
  const registered=new Set(snapshot.devices.map(d=>d.id));
  for (const e of snapshot.entities) {
    const row=projection(e,states);
    if (!registered.has(e.device_id)) {
      if (!row.reason && mainDomains.has(row.domain)) orphans.push(row);
      continue;
    }
    if (!entities.has(e.device_id)) entities.set(e.device_id,[]);
    entities.get(e.device_id).push(row);
  }
  const devices=sorted(snapshot.devices.map(d=>{
    const all=entities.get(d.id)||[];
    const main=sorted(all.filter(e=>!e.reason)), extra=sorted(all.filter(e=>e.reason));
    const domains=[...new Set([...(d.config_entries||[]).map(i=>entries.get(i)),
      ...main.map(e=>e.platform), ...extra.map(e=>e.platform)].filter(Boolean))];
    const source=domains.map(brand).join("、")||"";
    const manufacturer=clean(d.manufacturer), model=clean(d.model);
    const name=clean(d.name_by_user||d.name||d.model||manufacturer)||"未命名设备";
    const valid=main.filter(e=>e.valid).length;
    const down=main.filter(e=>e.unavailable).length;
    const type=d.disabled_by?"disabled":snapshot.availability.entities!=="ready"?"missing":
      !main.length?"empty":down===main.length?"offline":down?"partial":!valid?"pending":"ready";
    const label={disabled:"已禁用",missing:"未同步",empty:"无主实体",offline:"不可用",partial:"部分不可用",pending:"待上报",ready:"已收到数据"}[type];
    const effective=[...new Set(main.map(e=>e.area||d.area_id||""))];
    if(!effective.length)effective.push(d.area_id||"");
    const rooms=effective.map(id=>({id,name:areas.get(id)||(id?"区域待核对":"未分配")}));
    const area=rooms.map(r=>r.name).join("、");
    const icon=deviceIcon(name,main);
    const search=[name,manufacturer,model,source,area,...main.map(e=>e.name),...domains].join(" ").toLowerCase();
    const bell=doorbellInfo(model,name,domains,main,states);
    const summary=headline(name,main,valid,type,label,bell);
    const suggestion=!d.disabled_by&&!d.area_id&&rooms.every(r=>!r.id)&&
      snapshot.availability.areas==="ready"&&snapshot.availability.entities==="ready"?suggest(name,areas):"";
    return {id:d.id,name,manufacturer,model,source,domains,main,extra,valid,type,label,icon,area,rooms,search,summary,suggestion,...(bell?{bell}:{})};
  }));
  const groups=new Map();
  for(const d of devices)for(const area of d.rooms){
    if(!groups.has(area.id))groups.set(area.id,{...area,devices:[]});
    groups.get(area.id).devices.push(d);
  }
  const rooms=sorted([...groups.values()]).sort((a,b)=>Number(!a.id)-Number(!b.id));
  const issues=snapshot.entries.filter(e=>!e.disabled_by &&
    ["setup_error","setup_retry","migration_error","failed_unload"].includes(e.state) &&
    (snapshot.entries.filter(a=>a.domain===e.domain).length>1 || !snapshot.flows.some(f=>f.kind==="reauth"&&f.domain===e.domain)));
  const pending=[...snapshot.flows, ...issues.map(e=>({id:e.entry_id,domain:e.domain,kind:"setup"}))];
  return {devices,rooms,pending,orphans:sorted(orphans)};
}

export function filterDevices(list,search,filter,domain){
  const tokens=search.trim().toLowerCase().split(/\s+/);
  return list.filter(d=>(filter==="all" || (filter==="issues" ? ["offline","partial"].includes(d.type) :
    filter==="unassigned"?d.rooms.some(r=>!r.id):d.type===filter)) &&
    (!domain || d.domains.includes(domain)) && tokens.every(t=>d.search.includes(t)));
}
