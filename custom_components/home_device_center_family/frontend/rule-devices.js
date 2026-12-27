// SPDX-License-Identifier: Apache-2.0
// A read-only projection for the automation editor. No floor plan required.
// Do not use user-assigned aliases as evidence of what a circuit operates.
const clean=v=>typeof v==="string"?v.normalize("NFKC").replace(/[\p{Cc}\p{Cf}]/gu,"").trim():"";
const norm=v=>clean(v).replace(/[\s·_-]/gu,"").toLowerCase();
const identifier=id=>typeof id==="string"&&/^[\p{L}\p{N}_-]{1,128}$/u.test(id)&&
  !Object.hasOwn(Object.prototype,id)&&id!=="prototype";
const virtual=new Set(["group","template","homeassistant","demo","switch_as_x","light_group","proxy"]);
const colorModes=new Set(["brightness","color_temp","hs","xy","rgb","rgbw","rgbww","white"]);
const lightName=/(灯带|灯条|灯光|灯|照明)(墙壁)?(开关)?(\([1-9]\d?\)|[1-9]\d?)?$/;
const generic=/^(灯光|开关|灯|照明|电源|switch|power|light)$/;
// Like the manual control sheet, fail closed for multi-device, system,
// appliance and auxiliary channels, including a light-looking outlet.
const unsafe=/全屋|全开|全关|全部|全灯|总控|总开关|总电源|总照明|总灯|一键|场景|联动|群组|设备组|消毒|杀菌|保温|加热|取暖|紫外|臭氧|浴霸|暖风|电热|电暖|地暖|插座|插线板|排插|指示灯|状态灯|按键灯|提示灯|呼吸灯|背光|凌动|童锁|断电|保护|倒计时|定时|报警|设置|提醒|模式|自动关灯|亮度增减|色温增减|上光分开关|下光分开关|germicidal|ultraviolet|uv(light|lamp)|heat(lamp|er|ing)|socket|plug|outlet|indicator|backlight|childlock|(?:^|[^a-z])all(lights?|switches|devices)|master(switch|light|power)|lightgroup/i;
const appliance=/冰箱|洗衣|洗烘|干衣|烘干|烤箱|蒸箱|蒸烤|微波|洗碗|消毒柜|电饭|炉门|机门|柜门|箱门|冰柜|fridge|freezer|refrigerator|washer|washingmachine|dryer|oven|dishwasher|microwave/i;
const sensorClass=c=>["motion","occupancy","presence"].includes(c)?"motion":["door","opening"].includes(c)?"doors":"";
const oneBy=(rows,key)=>{
  const map=new Map();
  for(const row of rows){
    const id=row[key];
    map.set(id,map.has(id)?null:row);
  }
  return map;
};
const sort=(a,b)=>a.room.localeCompare(b.room,"zh-CN")||a.name.localeCompare(b.name,"zh-CN",{numeric:true})||a.id.localeCompare(b.id);

function lighting(entity,raw,a,names,sole){
  if(unsafe.test(names)||appliance.test(names))return false;
  if(entity.entity_id.startsWith("light."))return true;
  if(entity.platform!=="uiot_home"||[entity.device_class,entity.original_device_class,a.device_class].some(c=>c&&c!=="switch"))return false;
  const channel=norm(entity.original_name||entity.name);
  return lightName.test(channel)||(sole&&/^(开关|电源|switch|power)$/.test(channel)&&lightName.test(norm(raw.name)));
}

// A preferred but now unavailable channel must not silently switch to a
// different target. Dismissed matches stay separate. Multi-room wall panels
// may lack area assignments, so also recognize a single numbered peer when
// both labels explicitly name the same circuit.
function dedupe(rows,matches){
  const blocked=new Set(),handled=new Set();
  const byId=new Map(rows.map(item=>[item.row.id,item]));
  function choose(items,selection){
    const choices=items.map(id=>byId.get(id)).filter(Boolean);
    const first=selection||choices.sort((a,b)=>a.rank-b.rank||a.row.id.localeCompare(b.row.id))[0]?.row.id;
    for(const id of items)if(id!==first)blocked.add(id);
  }
  for(const m of matches){
    const ids=m.items.map(i=>i.entityId);
    ids.forEach(id=>handled.add(id));
    if(!m.ignored)choose(ids,m.selected?.entityId);
  }
  const buckets=new Map();
  for(const {row,base,numbered} of rows){
    if(handled.has(row.id)||!base||(!row.room&&base.length<3))continue;
    const key=JSON.stringify([row.room,base]);
    if(!buckets.has(key))buckets.set(key,{anchors:[],peers:[]});
    const group=buckets.get(key);
    (numbered?group.peers:group.anchors).push(row.id);
  }
  for(const {anchors,peers} of buckets.values()){
    if(!anchors.length)continue;
    if(peers.length===1&&peers[0].startsWith("switch."))choose([...anchors,...peers]);
    else if(anchors.length===2&&anchors.some(id=>id.startsWith("switch."))&&
      anchors.some(id=>id.startsWith("light.")))choose(anchors);
  }
  return rows.map(item=>item.row).filter(row=>!blocked.has(row.id)).sort(sort);
}

export function ruleDevices(hass,model,data){
  const result={people:[],motion:[],doors:[],lights:[],sun:false,zone:false};
  if(hass?.user?.is_admin!==true||!hass.user.id||hass.connection?.connected!==true||
     data?.connected!==true||!hass.states||model?.complete!==true||
     !["devices","entities","areas","entries"].every(k=>data.availability?.[k]==="ready"&&Array.isArray(data[k]))||
     !Array.isArray(model.devices)||!Array.isArray(model.areas)||!Array.isArray(model.matches))return result;
  const entities=oneBy(data.entities,"entity_id"),refs=oneBy(data.entities,"id");
  const devices=oneBy(data.devices,"id"),inventory=oneBy(model.devices,"id"),entries=oneBy(data.entries,"entry_id");
  const areas=new Map(model.areas.map(a=>[a.id,a.name]));
  const counts=new Map(),lights=[];
  for(const e of data.entities)if(/^(switch|light)\./.test(e.entity_id))
    counts.set(e.device_id,(counts.get(e.device_id)||0)+1);
  for(const [id,s] of Object.entries(hass.states)){
    if(id.length>255||!(/^(person|light|binary_sensor|switch)\.[a-z0-9_]+$/.test(id)||id==="sun.sun"||id==="zone.home"))continue;
    const a=s?.attributes||{},state=s?.state;
    if(!state||typeof state!=="string"||["unknown","unavailable"].includes(state)||
       s.entity_id!=null&&s.entity_id!==id||a.restored||a.assumed_state||a.entity_id!=null)continue;
    const domain=id.split(".")[0],e=entities.get(id);
    if(entities.has(id)){
      if(!e||!identifier(e.id)||refs.get(e.id)!==e||e.disabled_by||e.hidden_by||e.entity_category||
         !e.platform||virtual.has(e.platform))continue;
      if(e.config_entry_id){
        const entry=entries.get(e.config_entry_id);
        if(!entry||entry.disabled_by||entry.state!=="loaded")continue;
      }
    }
    if(id==="sun.sun"){result.sun=["above_horizon","below_horizon"].includes(state);continue}
    if(id==="zone.home"){result.zone=/^(0|[1-9]\d*)$/.test(state)&&Number.isSafeInteger(+state);continue}
    const ref=[hass.user.id,id,e?.id,e?.platform,e?.device_id,e?.config_entry_id];
    if(domain==="person"){
      if(!["home","not_home"].includes(state))continue;
      const name=clean(a.friendly_name)||clean(e?.name)||id;
      result.people.push({id,name,room:"",state,key:JSON.stringify([...ref,name])});
      continue;
    }
    if(!e||!["on","off"].includes(state))continue;
    const raw=devices.get(e.device_id),d=inventory.get(e.device_id);
    if(!raw||raw.disabled_by||raw.entry_type==="service"||!d?.editable||d.known||
       !["ready","partial"].includes(d.type)||e.config_entry_id&&raw.config_entries?.length&&
       !raw.config_entries.includes(e.config_entry_id))continue;
    const main=d.main.filter(x=>x.id===id);
    if(main.length!==1||!main[0].valid||main[0].reason||main[0].platform!==e.platform||main[0].domain!==domain)continue;
    const area=d.assigned||e.area_id||raw.area_id,room=clean(areas.get(area));
    const names=[e.original_name,e.name,raw.name,raw.name_by_user,a.friendly_name,main[0].name,id].map(norm).join(" ");
    const channel=clean(e.name||e.original_name),parent=clean(d.name);
    const name=(!channel||generic.test(norm(channel))||norm(parent).endsWith(norm(channel)))?
      parent||clean(a.friendly_name)||channel||id:channel;
    const row={id,name,room,state};
    const identity=[...ref,area,room,name,e.original_name,raw.name];
    if(domain==="binary_sensor"){
      const types=[a.device_class,e.device_class,e.original_device_class].filter(Boolean).map(sensorClass);
      const type=types[0];
      if(!type||types.some(t=>t!==type)||appliance.test(names))continue;
      result[type].push({...row,key:JSON.stringify([...identity,type])});
      continue;
    }
    if(!lighting(e,raw,a,names,counts.get(e.device_id)===1))continue;
    if(hass.services&&!["turn_on","turn_off"].every(cmd=>Object.hasOwn(hass.services[domain]||{},cmd)))continue;
    const modes=a.supported_color_modes;
    row.dim=domain==="light"&&Array.isArray(modes)&&modes.length>0&&modes.every(m=>colorModes.has(m));
    row.key=JSON.stringify([...identity,row.dim]);
    const circuit=norm(generic.test(norm(e.original_name))?raw.name:e.original_name||channel);
    const base=circuit.replace(/(\([1-9]\d?\)|[1-9]\d?)$/,"");
    const numbered=base!==circuit;
    lights.push({row,base:base.replace(/主灯$/,"灯"),numbered,rank:(numbered?2:0)+(domain==="switch"?0:1)});
  }
  result.lights=dedupe(lights,model.matches);
  for(const kind of ["motion","doors","people"])result[kind].sort(sort);
  return result;
}
