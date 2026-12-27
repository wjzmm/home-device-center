// SPDX-License-Identifier: Apache-2.0
import { containsPoint, centerPoint } from "./geometry.js?rev=030";
const family={lamp:"lights",spot:"lights",strip:"lights",floor:"lights",heat:"climate",air:"climate",curtain:"cover",fan:"fan"};
const noun={lamp:"主灯",spot:"射灯",strip:"灯带",floor:"落地灯",heat:"地暖",air:"空调",curtain:"窗帘",fan:"风扇",device:"设备"};
const direct={light:"lamp",fan:"fan",climate:"air",cover:"curtain"};
const norm=v=>String(v||"").normalize("NFKC").replace(/[\s_·-]/gu,"").toLowerCase();
const classify=(name,domain)=>{
  if(domain==="switch"||domain==="light"){
    if(/灯带|灯条/.test(name))return "strip";
    if(/射灯|筒灯/.test(name))return "spot";
    if(/落地灯/.test(name))return "floor";
    if(/灯|照明/.test(name))return "lamp";
  }
  return direct[domain]||"device";
};
const safeRef=id=>typeof id==="string"&&/^[\p{L}\p{N}_-]{1,128}$/u.test(id)&&
   !Object.hasOwn(Object.prototype,id)&&id!=="prototype";
const available=(e,d)=>!!e&&!e.disabled_by&&!e.hidden_by&&!e.entity_category&&d?.type!=="disabled";
// Service records have registry rows too, but no physical location. A switch
// for a device setting must never be treated as that appliance's power.
const services=new Set(["backup","state_grid","htxn_gas","cdwater","hassio","sun","met","shopping_list","mobile_app","google_translate","systemmonitor","homeassistant","network","weather","update"]);
const auxiliary=/指示灯|提示音|童锁|背光|凌动|开关设置|总控|总开关|断电记忆|功率保护|过载保护|过温保护|循环任务|倒计时|自动翻转|用来打开或者关闭某些功能|power protection|固件|升级|自动更新|静音|麦克风|推送|通知|设置参数|渐变设置|上光分开关|下光分开关|亮度增减|色温增减|切换开关|开关模式|防误触|节能模式|助眠模式|睡眠模式|唤醒模式|factory reset|auto.?update|firmware|child lock|mute|indicator led/i;
function candidate(e){
  if(!e||services.has(e.platform)||auxiliary.test(e.name))return false;
  if(e.domain==="switch"&&/模式|侦测开关|提醒|告警开关|报警开关|控制锁|私有服务|自定义功能|节能|设置|启动定时/i.test(e.name))return false;
  return true;
}
function rank(e){
  if(["vacuum","media_player","lock","water_heater","humidifier","valve","air_quality"].includes(e.domain))return 6;
  if(e.domain==="switch"){
    if(/^(开关( 开关)?|电源(开关)?|打开|power|on.off|switch)$/i.test(e.name.trim()))return 6;
    return /电源|通电|power/i.test(e.name)?5:1;
  }
  if(!["sensor","binary_sensor"].includes(e.domain))return 0;
  if(/工作状态|运行状态|播放状态|开关状态|operating state|activity/i.test(e.name))return 5;
  if(/温度|湿度|有人|门窗|报警|浓度|temperature|humidity|occupancy/i.test(e.name))return 4;
  if(/耗材|滤芯|电量|电池|剩余寿命|故障码|防伪|battery/i.test(e.name))return 1;
  return 2;
}
function displayPoint(row,states){
  // Read the exact entity the model uses, never a guessed sibling or a proxy.
  const s=states[row.entity];
  const light=row.group==="lights";
  const on=light&&row.active&&s?.state==="on";
  const level=s?.attributes?.brightness;
  const brightness=on?(typeof level==="number"&&Number.isFinite(level)?Math.min(1,Math.max(0,level/255)):1):0;
  const status=!row.active?"待核对":!s?"暂无状态":s.state==="unknown"?"待上报":
    s.state==="unavailable"?"不可用":light?(on?"开启":s.state==="off"?"关闭":"待上报"):
    row.display||"已收到数据";
  const source=s?.attributes||{}, rgb=source.rgb_color;
  const kelvin=Number.isFinite(source.color_temp_kelvin)?source.color_temp_kelvin:
    Number.isFinite(source.color_temp)&&source.color_temp>0 ? 1e6/source.color_temp : null;
  const tint=on&&["hs","xy","rgb","rgbw","rgbww"].includes(source.color_mode)&&
    Array.isArray(rgb)&&rgb.length===3&&rgb.every(n=>Number.isFinite(n)&&n>=0&&n<=255)?rgb.map(Math.round):null;
  return {...row,lit:on,brightness,status,tint,kelvin:on?kelvin:null};
}
// Require independent devices, not two channels of the same control.
function roomForArea(learned){
  if(learned?.size!==1)return -1;
  const [index,sources]=learned.entries().next().value;
  return sources.size>=2?index:-1;
}
function recommendation(scene,d,e,anchor,byArea){
  const rooms=scene.rooms;
  const match=fn=>rooms.map((r,i)=>fn(r)?i:-1).filter(i=>i>=0);
  const one=(hits,reason)=>hits.length===1?{index:hits[0],reason}:null;
  const name=norm(e?.name+" "+d.name);
  const matches=match(r=>norm(r.name).length>=2&&name.includes(norm(r.name)));
  const byName=one(matches,"设备或实体名称");
  const area=d.rooms.length===1?d.rooms[0]:null;
  const learned=byArea.get(area?.id);
  if(d.assigned||area?.original&&area.name!==area.original){
    const local=one(match(r=>norm(r.name)===norm(area?.name)),"本机分配或别名");
    if(local)return local;
  }
  if(anchor.size===1)return {index:[...anchor][0],reason:"同一设备的已有点位"};
  // Only use an area correspondence that has enough independent evidence.
  const mapped=roomForArea(learned);
  if(mapped>=0)return {index:mapped,reason:"已有点位与 HA 区域对应"};
  if(learned?.size>1||anchor.size>1||matches.length>1)return byName;
  const fromArea=area?.id?one(match(r=>norm(r.name)===norm(area.name)),"HA 区域"):null;
  if(byName&&fromArea&&byName.index!==fromArea.index)return null;
  if(fromArea||byName)return fromArea||byName;
  // A type-only hint is intentionally weak, never an automatic assignment.
  const kind=/冰箱|蒸烤|洗碗|微波|烤箱|油烟|fridge|microwave/.test(name)?/厨房|kitchen/i:
    /洗衣机|洗烘|干衣机|washer/.test(name)?/生活阳台|洗衣房|laundry/i:null;
  return kind?one(match(r=>kind.test(r.name)),"按家电类型推测"):null;
}

export function spatialModel(scene,inventory,data,states={},positions={}){
  const registry=new Map(data.entities.map(e=>[e.entity_id,e]));
  const deviceMap=new Map(inventory.devices.map(d=>[d.id,d]));
  const main=new Map(inventory.devices.flatMap(d=>d.main.map(e=>[e.id,e])));
  const defaults=new Map(),sources=new Set(),byArea=new Map(),anchors=new Map();
  const excluded=new Set();
  scene.rooms.forEach((room,index)=>{
    for(const f of room.lights)if(f.entity)excluded.add(f.entity);
    for(const point of room.points){
      if(!point.entity||defaults.has(point.entity))continue;
      defaults.set(point.entity,{...point,room:index});
      sources.add(point.entity);
      const e=registry.get(point.entity),d=deviceMap.get(e?.device_id);
      if(!d||!available(e,d))continue;
      if(!anchors.has(d.id))anchors.set(d.id,new Set());
      anchors.get(d.id).add(index);
      if(d.assigned||d.rooms.length!==1||!d.rooms[0].id)continue;
      const area=d.rooms[0].id;
      if(!byArea.has(area))byArea.set(area,new Map());
      const group=byArea.get(area);
      if(!group.has(index))group.set(index,new Set());
      group.get(index).add(d.id);
    }
  });
  // Keep both members of a dual switch in the device inventory. Avoid
  // recommending a second point for a circuit that already has a binding.
  for(const group of inventory.matches){
    if(!group.ignored&&group.items.some(i=>defaults.has(i.entityId)))
      for(const item of group.items)excluded.add(item.entityId);
  }
  for(const d of inventory.devices){
    if(d.type==="disabled"||!d.editable)continue;
    const pinned=d.main.filter(i=>sources.has(i.id));
    const rows=d.main.filter(i=>!excluded.has(i.id)&&!sources.has(i.id)&&
      available(registry.get(i.id),d)&&candidate(i));
    const controls=rows.filter(e=>Object.hasOwn(direct,e.domain)||
      (e.domain==="switch"&&/灯|照明|插座/.test(e.name)));
    if(controls.length)for(const e of controls)sources.add(e.id);
    else if(!pinned.length){
      const first=rows.filter(i=>rank(i)>0).sort((a,b)=>rank(b)-rank(a))[0];
      if(first&&!d.main.some(i=>excluded.has(i.id)))sources.add(first.id);
    }
  }
  // Keep a user-placed entity when an integration later changes entity order.
  for(const e of data.entities){
    if(!excluded.has(e.entity_id)&&safeRef(e.id)&&Object.hasOwn(positions,e.id)&&available(e,deviceMap.get(e.device_id))&&candidate(main.get(e.entity_id)))sources.add(e.entity_id);
  }
  const items=[];
  const seenRefs=new Set();
  for(const id of sources){
    const orig=defaults.get(id);
    const record=registry.get(id),d=deviceMap.get(record?.device_id);
    const e=main.get(id);
    const active=available(record,d);
    const ref=safeRef(record?.id)?record.id:null;
    const type=orig?.type||classify(e?.name+" "+d?.name,e?.domain);
    const local=ref&&Object.hasOwn(positions,ref)?positions[ref]:null;
    const target=local?scene.rooms.findIndex(r=>r.id===local.room):-1;
    const edited=!!(active&&local&&target>=0&&type!=="heat"&&containsPoint(scene.rooms[target],[local.x,local.y]));
    if(edited)seenRefs.add(ref);
    const room=edited?target:orig?.room??-1;
    const at=edited?[local.x,local.y]:orig?.at??null;
    const roomName=scene.rooms[room]?.name||"";
    const name=orig?scene.rooms[orig.room].name+(noun[type]||"设备"):
      e?.domain==="switch"&&/灯|插座|照明/.test(e.name)?e.name:d?.name||e?.name||"设备";
    const rawName=orig&&type==="device"?d?.name||name:name;
    const hint=orig?{index:orig.room,reason:"Homeslice 原有位置"}:d?recommendation(scene,d,e,anchors.get(d.id)||new Set(),byArea):null;
    const source=d?.source||"";
    const lightIndex=orig&&room===orig.room?orig.lightIndex:-1;
    const plug=!orig&&type==="device"&&e?.domain==="switch"&&/(^|[._ -])plug([._ -]|$)|插座/i.test(d?.model+" "+d?.name+" "+e.name);
    const point=displayPoint({id,entity:id,room,at,roomName,name:rawName,source,type,
      display:plug&&["开启","关闭"].includes(e.state)?"插座"+e.state:e?.state,group:family[type]||"other",dId:d?.id,ref,edited,active,
      hint,hasOriginal:!!orig,lightIndex,originalRoom:orig?.room??-1,
      movable:!!(active&&ref&&type!=="heat"&&inventory.complete),
      label:[d?.name&&d.name!==rawName&&d.name!==id?"所属设备 · "+d.name:"",
        e?.name&&e.name!==rawName&&e.name!==id&&e.name!==d?.name?"实体 · "+e.name:""].filter(Boolean).join("　")},states);
    items.push(point);
  }
  const duplicates=new Map();
  for(const p of items){
    if(!duplicates.has(p.name))duplicates.set(p.name,[]);
    duplicates.get(p.name).push(p);
  }
  for(const group of duplicates.values())if(group.length>1)group.forEach((p,i)=>{p.name+=" "+(i+1)});
  for(const p of items)p.search=norm([p.name,p.label,p.source,p.roomName,p.hint&&scene.rooms[p.hint.index]?.name].join(" "));
  const placed=items.filter(x=>x.room>=0);
  const todo=items.filter(x=>x.room<0&&x.movable).sort((a,b)=>Number(!!b.hint)-Number(!!a.hint)||a.name.localeCompare(b.name,"zh-CN"));
  const areaRooms=new Map();
  for(const area of inventory.areas||[]){
    const alias=area.original&&area.name!==area.original;
    // For navigation only, a room containing a single device can go to
    // that device's sole known location. This must not train suggestions.
    const members=inventory.rooms?.find(r=>r.id===area.id)?.devices;
    const exact=members?.length===1?new Set(placed.filter(p=>p.active&&p.dId===members[0].id).map(p=>p.room)):null;
    const mapped=exact?.size===1?[...exact][0]:roomForArea(byArea.get(area.id));
    const names=scene.rooms.map((r,i)=>norm(r.name)===norm(area.name)?i:-1).filter(i=>i>=0);
    if(!alias&&mapped>=0)areaRooms.set(area.id,mapped);
    else if(names.length===1)areaRooms.set(area.id,names[0]);
  }
  return {items,placed,todo,areaRooms,unmatched:Object.keys(positions).length-seenRefs.size};
}
export function locateDraft(scene,item,index,at){
  const room=scene.rooms[index];
  if(!room||!item.movable)throw new Error("无法调整此点位。");
  const position=at||centerPoint(room);
  if(!containsPoint(room,position))throw new Error("位置超出所选房间，请在房间内点选。");
  const xy=position.map(v=>Math.round(v*100)/100);
  if(!containsPoint(room,xy))throw new Error("位置超出所选房间，请在房间内点选。");
  return {room:room.id,x:xy[0],y:xy[1]};
}

export async function readHouses(conn){
  const data=await conn.sendMessagePromise({type:"homeslice/houses"});
  if(!Array.isArray(data))throw new Error("无法读取户型列表。");
  const test=id=>/^(preview|sample|demo|example)$/i.test(id);
  return data.filter(h=>h&&typeof h.id==="string"&&h.id&&h.id.length<=160)
    .slice(0,50).map(h=>({id:h.id,name:typeof h.name==="string"?h.name:h.id}))
    .sort((a,b)=>Number(test(a.id))-Number(test(b.id)));
}
export async function readHouse(conn,id){
  return conn.sendMessagePromise({type:"homeslice/model",house:id});
}
