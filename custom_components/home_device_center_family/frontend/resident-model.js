// SPDX-License-Identifier: Apache-2.0
import { accessory, capability, entriesWithAuth, enrichPoints } from "./resident-capabilities.js";
import { organize } from "./organize.js";
import { Preferences } from "./preferences.js";
import { Positions } from "./positions.js";
import { PlanSync } from "./plan-sync.js";
import { normalizeHouse } from "./geometry.js";
import { readHouse,readHouses,spatialModel } from "./spatial.js";
import { householdOptions } from "./controls.js";
import { deviceStatus } from "./home-hub.js";
import { MeterNames } from "./meter-names.js";
import { utilityData } from "./utility-data.js";

const named=s=>typeof s==="string"&&s.length>0;
const supported=/^(light|switch|climate|cover|fan|vacuum|lock|water_heater|humidifier|sensor|binary_sensor|media_player|event|camera)\./;
const auxiliary=new Set(["state_grid","htxn_gas","cdwater","backup","systemmonitor","sun","hassio","mobile_app","uptime","time_date"]);
const present=(s,id)=>Object.hasOwn(s,id)&&s[id]?.entity_id===id;
const byName=(a,b)=>a.name.localeCompare(b.name,"zh-CN",{numeric:true});
const list=async (c,type)=>{
  try{const v=await c.sendMessagePromise({type});if(Array.isArray(v))return v}catch{}
  return null;
};
export async function readRegistry(conn,admin=false){
  const parts=await Promise.all(["config/device_registry/list","config/entity_registry/list","config/area_registry/list","config_entries/get",...(admin?["config_entries/flow/progress"]:[])].map(t=>list(conn,t)));
  const [devices,entities,areas,entries,flows]=parts;
  if(!devices||!entities||!areas)throw new Error("registry");
  return {devices,entities,areas,entries:entriesWithAuth(entries||[],flows),
    flows:[],connected:true,availability:{devices:"ready",areas:"ready",entities:"ready",entries:entries?"ready":"error",flows:"error"}};
}
export async function getLayout(hass,storage){
  const {connection:c,user}=hass;
  const sync=new PlanSync(c,()=>c.connected===true);
  try{
    await sync.start();
    const plan=sync.plans[0];
    if(plan)return {scene:plan.scene,positions:plan.positions};
  }catch{}finally{sync.stop()}
  try{
    const h=(await readHouses(c))[0];
    if(h){
      const scene=normalizeHouse(await readHouse(c,h.id));scene.id=h.id;
      let positions={};
      try{positions=new Positions(user.id,h.id,storage).value}catch{}
      return {scene,positions};
    }
  }catch{}
  return {scene:null,positions:{}};
}
const emptyPrefs=()=>({devices:{},areas:{},picks:{}});
const blankLayout=()=>({scene:null,positions:{}});
const adminPage=h=>h.user?.is_admin===true&&(!h.household||h.household.role==="admin");
const areaLimited=h=>h.household!=null&&(h.household.areas!==null||!["admin","control","view"].includes(h.household.role));
function permitted(h,e,d){
  const scope=h.household;
  if(scope==null)return true;
  if(!["view","control","admin"].includes(scope.role)||scope.role==="admin"&&!h.user?.is_admin)return false;
  if(scope.allowed!==null&&(!Array.isArray(scope.allowed)||!scope.allowed.includes(e.entity_id)))return false;
  const area=e.area_id||d?.area_id;
  return scope.areas===null||!!area&&Array.isArray(scope.areas)&&scope.areas.includes(area);
}
function visibleRow(e,states){
  return !e.disabled_by&&!e.hidden_by&&!e.entity_category&&present(states,e.entity_id)&&
    !states[e.entity_id].attributes?.restored&&!auxiliary.has(e.platform);
}
export function dailyData(registry,hass,layout,prefs){
  const states=hass.states,scope=hass.household,restricted=areaLimited(hass);
  const raw=new Map(registry.devices.map(d=>[d.id,d]));
  const visible=registry.entities.filter(e=>{
    const d=raw.get(e.device_id);
    return supported.test(e.entity_id)&&visibleRow(e,states)&&!d?.disabled_by&&d?.entry_type!=="service"&&
      (!e.device_id||d)&&permitted(hass,e,d);
  });
  const byEntity=new Map(visible.map(e=>[e.entity_id,e]));
  const ids=new Set(visible.map(e=>e.device_id));
  const devices=registry.devices.filter(d=>ids.has(d.id));
  const entryIds=new Set(visible.map(e=>e.config_entry_id));
  for(const d of devices){
    if(d.config_entry_id)entryIds.add(d.config_entry_id);
    for(const id of d.config_entries||[])entryIds.add(id);
  }
  const data={...registry,devices,entities:visible,flows:[],
    entries:registry.entries.filter(e=>entryIds.has(e.entry_id)),
    areas:registry.areas.filter(a=>!restricted||Array.isArray(scope.areas)&&scope.areas.includes(a.area_id))};
  const inventory=organize(data,states,restricted?emptyPrefs():prefs||emptyPrefs());
  const {scene,positions}=restricted?blankLayout():scope?.layout||layout||blankLayout();
  const model=spatialModel(scene||{rooms:[]},inventory,data,states,positions);
  const used=new Set(model.placed.map(p=>p.id));
  const skip=new Set();
  for(const g of inventory.matches){
    if(g.ignored)continue;
    const keep=g.items.find(i=>used.has(i.entityId))||g.selected||g.items[0];
    for(const i of g.items)if(i!==keep&&!used.has(i.entityId))skip.add(i.entityId);
  }
  const byDevice=new Map(inventory.devices.map(d=>[d.id,d]));
  const entries=model.items.filter(p=>{
    const e=byEntity.get(p.id);
    return e&&p.active&&!skip.has(p.id)&&!accessory(e,raw.get(e.device_id),states[p.id]);
  });
  const zone=hass.config?.time_zone,points=enrichPoints(entries,byDevice,visible,states,zone);
  const rooms=new Map((scene?.rooms||[]).map(r=>[r.id,{id:r.id,name:r.name,points:[]}]));
  const byTitle=new Map([...rooms].map(([k,r])=>[r.name,k]));
  const areaNames=new Map(inventory.areas.map(a=>[a.id,a.name]));
  const connections=new Map(data.entries.map(e=>[e.entry_id,e]));
  const items=[];
  for(const p of points){
    const d=byDevice.get(p.dId),e=byEntity.get(p.id),device=raw.get(p.dId);
    const areaId=d?.assigned||e.area_id||device?.area_id;
    const area=areaId&&areaNames.get(areaId);
    const roomId=scene?.rooms[p.room]?.id??(area?byTitle.get(area)||"area:"+areaId:"unplaced:");
    if(!rooms.has(roomId))rooms.set(roomId,{id:roomId,name:area||"其他设备",points:[]});
    const room=rooms.get(roomId);
    const st=states[p.id],a=st.attributes||{};
    const entryId=e.config_entry_id||device?.config_entry_id||(device?.config_entries?.length===1&&device.config_entries[0]);
    const meta=capability(p,st,connections.get(entryId),zone);
    let status=meta.statusText||deviceStatus(p);
    if(!meta.statusText&&p.group==="climate"&&Number.isFinite(a.temperature)&&st.state!=="off"){
      const unit=hass.config?.unit_system?.temperature;
      if(["°C","°F"].includes(unit))status+=" "+a.temperature+unit;
    }
    const point={...p,meta,roomId,roomName:room.name,statusText:status,unavailable:!!meta.unavailable,domain:p.id.split(".")[0]};
    if(meta.unavailable){point.lit=false;point.brightness=0}
    room.points.push(point);items.push(point);
  }
  const listed=[...rooms.values()].filter(r=>r.points.length);
  for(const r of listed)r.points.sort(byName);
  if(!scene)listed.sort((a,b)=>Number(a.id==="unplaced:")-Number(b.id==="unplaced:")||byName(a,b));
  const scenes=scope&&!adminPage(hass)?[]:registry.entities.filter(e=>/^scene\.[a-z0-9_]+$/.test(e.entity_id)&&
    permitted(hass,e,raw.get(e.device_id))&&visibleRow(e,states)&&states[e.entity_id].state!=="unavailable"&&
    named(states[e.entity_id].attributes?.friendly_name))
    .map(e=>({id:e.entity_id,ref:e.id,name:states[e.entity_id].attributes.friendly_name,scene:true})).sort(byName);
  return {inventory,data,scene,positions,items,rooms:listed,scenes,placed:items.filter(p=>p.room>=0),hass};
}

const unknownTarget=/总控|总开关|总电源|全屋|全开|全关|全灯|全部|总灯|一键|场景|组合|群组|联动|浴霸|消毒|灭菌|杀菌|紫外|臭氧|取暖|加热|保温|热风|暖风|新风|安防|警报|报警|警笛|插座|童锁|倒计时|安全|保护|模式开关|门锁|开门|开窗|车库|group|(?:^|[ _.-])(?:all|master|uv)(?:[ _.-]|$)|germicidal|steril|ozone|ultraviolet|heat[ _-]?(er|lamp|light|fan)|fresh[ _-]?air|outlet|plug|siren|alarm|socket|lock|garage|exhaust/i;
const validTarget=/^(?:light|fan|switch|cover|climate)\.[\p{L}\p{N}_]+$/u;
const modes=new Set(["brightness","color_temp","hs","xy","rgb","rgbw","rgbww","white"]);
function directOptions(hass,p,e,current){
  const domain=p.domain,services=hass.services[domain],a=current.attributes||{};
  if(!["fan","light"].includes(domain)||!["on","off"].includes(current.state))return null;
  const commands=[];
  function add(key,label,service,extra={}){
    if(services&&Object.hasOwn(services,service)&&services[service])
      commands.push({key,label,domain,service,data:{entity_id:p.id,...extra}});
  }
  if(current.state==="off")add("on","开启","turn_on");
  else{
    add("off","关闭","turn_off");
    const v=a.brightness;
    if(domain==="light"&&Number.isInteger(v)&&v>0&&v<=255&&Array.isArray(a.supported_color_modes)&&
       a.supported_color_modes.length&&a.supported_color_modes.every(m=>modes.has(m))){
      if(v>1)add("dimmer","调暗","turn_on",{brightness:Math.max(1,v-26)});
      if(v<255)add("brighter","调亮","turn_on",{brightness:Math.min(255,v+26)});
    }
  }
  return commands.length?{commands,token:JSON.stringify([hass.user.id,p.id,p.ref,p.dId,p.roomId,p.name,e.platform,
    e.config_entry_id,current.state,current.last_updated,current.last_changed,a.brightness,commands])}:null;
}
export function optionsFor(home,id){
  const {hass,data,inventory,scene,positions}=home;
  const scope=hass.household,member=scope!=null&&!adminPage(hass);
  if(member&&(scope.role!=="control"||!/^(fan|light)\./.test(id)))return null;
  const current=hass.states[id],domain=id.split(".")[0],s=hass.services;
  if(!current||current.entity_id!==id||!hass.user?.id||!hass.connection?.connected||!s||
    current.state==="unavailable"||current.attributes?.restored||current.attributes?.assumed_state)return null;
  const sceneEntry=home.scenes.find(x=>x.id===id);
  if(sceneEntry&&s.scene?.turn_on&&sceneEntry.ref){
    return {token:JSON.stringify([hass.user.id,id,sceneEntry.ref,sceneEntry.name,current.last_updated]),
      commands:[{key:"run",domain:"scene",service:"turn_on",label:"运行场景",data:{entity_id:id}}]};
  }
  const p=home.items.find(x=>x.id===id);
  if(!p||p.bell||p.meta?.readOnly||p.unavailable||!p.ref||!validTarget.test(id)||p.domain!==domain||
     !data.connected||!inventory.complete||current.attributes?.entity_id!=null||current.attributes?.is_group)return null;
  const e=data.entities.find(e=>e.entity_id===id);
  const d=data.devices.find(d=>d.id===p.dId);
  if(!e||!d||d.disabled_by||d.entry_type==="service"||e.id!==p.ref||e.device_id!==p.dId||
     !visibleRow(e,hass.states)||!permitted(hass,e,d)||data.entities.filter(x=>x.id===p.ref||x.entity_id===id).length!==1||
     !e.platform||["group","template","homeassistant","demo"].includes(e.platform)||accessory(e,d,current)||
     unknownTarget.test([d.model,d.name,d.name_by_user,p.name,id,e.original_name,e.name,current.attributes?.friendly_name].join(" ").normalize("NFKC")))return null;
  const entryId=e.config_entry_id||d.config_entry_id;
  if(entryId){
    const entry=data.entries.find(x=>x.entry_id===entryId);
    if(entry?.reauth||entry?.disabled_by||entry&&entry.state!=="loaded"||
      d.config_entries?.length&&!d.config_entries.includes(entryId)||
      !entry&&data.availability.entries==="ready")return null;
  }
  const offer=p.room>=0&&domain!=="fan"?
    householdOptions({hass,data,inventory,scene,positions,enabled:true,selected:p},id):
    directOptions(hass,p,e,current);
  if(!offer)return null;
  if(member&&!offer.commands.every(c=>c.domain===domain&&["turn_on","turn_off"].includes(c.service)&&
    c.data.entity_id===id&&Object.keys(c.data).every(k=>k==="entity_id"||k==="brightness"&&domain==="light"&&
      Number.isInteger(c.data[k])&&c.data[k]>=1&&c.data[k]<=255)))return null;
  return {...offer,token:JSON.stringify([scope?.revision,scope?.role,offer.token])};
}
export async function readBills(hass,registry){
  if(!adminPage(hass))return [];
  const source=()=>utilityData(hass.states,registry.entities);
  const names=new MeterNames({_hass:hass,hasAttribute:()=>false,data:registry},source,()=>{},null);
  await names.load();
  return names.project(source()).filter(item=>item.rows.length||item.due!=null);
}
export async function snapshot(hass,storage){
  const limited=areaLimited(hass);
  const [initial,layout]=await Promise.all([readRegistry(hass.connection,adminPage(hass)),
    limited?blankLayout():hass.household?.layout||(hass.household&&!adminPage(hass)?blankLayout():getLayout(hass,storage))]);
  const prefs=limited?emptyPrefs():new Preferences(hass.user.id,storage).value;
  let registry=initial;
  return {get registry(){return registry},layout,prefs,
    async refresh(){registry=await readRegistry(hass.connection,adminPage(hass))},
    model:()=>dailyData(registry,hass,layout,prefs)};
}
