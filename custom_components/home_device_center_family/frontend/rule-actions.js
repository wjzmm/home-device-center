// SPDX-License-Identifier: Apache-2.0
// Read-only automation targets. A rule may fire in a different operating
// state, so availability and capability matter, not whether a lamp is lit.
const clean=v=>typeof v==="string"?v.normalize("NFKC").replace(/[\p{Cc}\p{Cf}]/gu," ").trim():"";
const entityId=id=>typeof id==="string"&&id.length<=255&&/^(climate|cover|scene)\.[a-z0-9](?:[a-z0-9_]*[a-z0-9])?$/.test(id);
const refId=s=>typeof s==="string"&&/^[\p{L}\p{N}_-]{1,128}$/u.test(s)&&!Object.hasOwn(Object.prototype,s)&&s!=="prototype";
const climatePlatforms=new Set(["uiot_home","uiot_floor","esphome","mqtt","matter","zha","xiaomi_home","midea","homekit_controller"]);
const hvac=new Set(["off","heat","cool","dry","fan_only","heat_cool","auto"]);
const virtual=new Set(["group","template","homeassistant","demo","proxy","cover_group"]);
const heating=/地暖|地热|underfloor|floor[ _-]?heat/i;
const air=/空调|air[ _-]?(condition(er|ing)?|con)\b|(?:^|[^a-z])ac(?:$|[^a-z])/i;
const otherClimate=/新风|热水|锅炉|暖风机|电暖|壁炉|浴霸|烤箱|加湿|桑拿|通风|风暖|water[ _-]?heater|fresh[ _-]?air|ventilation|boiler|fireplace/i;
const curtain=/窗帘|窗纱|纱帘|卷帘|百叶|遮阳帘|curtain|blind|shade/i;
const nonCurtain=/车库|闸门|大门|院门|卷帘门|门锁|天窗|开窗器|garage|gate|door|shutter/i;
const groupName=/总控|总开关|全屋|全部|群组|一键|联动|(?:^|[ ._-])(?:all|group)(?:$|[ ._-])/i;
const domainOf={air:"climate",heat:"climate",cover:"cover",scene:"scene"};
const services={
  on:"turn_on",off:"turn_off",temp:"set_temperature",heat:"set_hvac_mode",cool:"set_hvac_mode",
  open:"open_cover",close:"close_cover",stop:"stop_cover",position:"set_cover_position",activate:"turn_on"
};
const verbs={on:"开启",off:"关闭",temp:"设置",heat:"开启制热",cool:"开启制冷",
  open:"打开",close:"合上",stop:"停止",position:"设置",activate:"激活场景"};
const validOps={air:["on","off","temp","heat","cool"],heat:["on","off","temp","heat"],
  cover:["open","close","stop","position"],scene:["activate"]};
const bounds={air:[16,30],heat:[5,30]};
const supported=(f,mask)=>Number.isSafeInteger(f)&&f>=0&&f<=0x7fffffff&&(f&mask)===mask;
const round=v=>Number(v.toFixed(4));

function index(rows,key){
  const map=new Map();
  for(const row of rows){
    const id=row?.[key];
    if(id)map.set(id,map.has(id)?null:row);
  }
  return map;
}

// A display alias may disqualify a device, but cannot make it eligible.
function classify(entity,raw,s,id){
  const a=s?.attributes||{};
  const original=[raw?.name,entity?.original_name].map(clean).join(" ");
  const names=[original,id,entity?.name,raw?.name_by_user,a.friendly_name].map(clean).join(" ");
  if(groupName.test(names))return;
  if(id.startsWith("cover.")){
    const classes=[a.device_class,entity?.device_class,entity?.original_device_class].filter(Boolean);
    if(nonCurtain.test(names)||!curtain.test(original)&&!classes.length||
       classes.some(x=>!["curtain","blind","shade"].includes(x)))return;
    return "cover";
  }
  if(otherClimate.test(names))return;
  if(entity?.platform==="uiot_floor"||heating.test(original))return "heat";
  if(air.test(original)&&!heating.test(names))return "air";
}

// Intersect the device grid with the narrower range offered by this wizard.
// No guessing units, limits or step sizes if an integration omits them.
function temperatureRange(kind,a,unit){
  const {min_temp:lo,max_temp:hi,target_temp_step:step}=a;
  if(unit!=="°C"||![lo,hi,step].every(Number.isFinite)||lo>=hi||lo< -100||hi>150||
    step<0.01||step>2||round(step)!==step)return;
  const [lower,upper]=bounds[kind];
  const min=round(lo+Math.max(0,Math.ceil((lower-lo)/step-1e-8))*step);
  const max=round(lo+Math.floor((Math.min(upper,hi)-lo)/step+1e-8)*step);
  if(min<=max&&min>=lower&&max<=upper&&min>=lo&&max<=hi)return {min,max,step};
}

function abilities(hass,kind,state,a){
  const domain=domainOf[kind],f=a.supported_features;
  const ops=[],output={ops};
  const offer=(op,allowed=true)=>{
    if(allowed&&(!hass.services||Object.hasOwn(hass.services[domain]||{},services[op])))ops.push(op);
  };
  if(kind==="scene"){
    offer("activate",state==="unknown"||typeof state==="string"&&/^\d{4}-\d\d-\d\dT/.test(state)&&Number.isFinite(Date.parse(state)));
  }else if(kind==="cover"){
    if(!["open","closed","opening","closing"].includes(state))return output;
    offer("open",supported(f,1));offer("close",supported(f,2));
    offer("stop",supported(f,8));offer("position",supported(f,4));
  }else{
    const modes=a.hvac_modes;
    if(!Array.isArray(modes)||!modes.includes(state)||!modes.includes("off")||!modes.every(m=>hvac.has(m)))return output;
    if(kind==="heat"?(!modes.includes("heat")||modes.some(m=>m!=="heat"&&m!=="off")):!modes.includes("cool"))return output;
    offer("on",supported(f,256));offer("off",supported(f,128));
    const range=temperatureRange(kind,a,hass.config?.unit_system?.temperature);
    offer("temp",!!range&&supported(f,1));
    if(ops.includes("temp"))Object.assign(output,range);
    offer("heat",modes.includes("heat"));offer("cool",modes.includes("cool"));
  }
  return output;
}

export function extraDevices(hass,model,data){
  const result={air:[],heat:[],cover:[],scene:[],unavailable:{air:0,heat:0,cover:0,scene:0}};
  if(hass?.user?.is_admin!==true||!hass.user.id||hass.connection?.connected!==true||
    data?.connected!==true||!hass.states||model?.complete!==true||
    !["devices","entities","areas","entries"].every(k=>data.availability?.[k]==="ready"&&Array.isArray(data[k]))||
    !Array.isArray(model.devices)||!Array.isArray(model.areas))return result;
  const entities=index(data.entities,"entity_id"),refs=index(data.entities,"id"),entries=index(data.entries,"entry_id");
  const devices=index(data.devices,"id"),inventory=index(model.devices,"id"),areas=index(model.areas,"id");
  const ids=new Set([...entities.keys(),...Object.keys(hass.states)]);
  for(const id of ids){
    if(!entityId(id))continue;
    const e=entities.get(id),s=Object.hasOwn(hass.states,id)?hass.states[id]:null;
    const a=s?.attributes||{},raw=devices.get(e?.device_id),device=inventory.get(e?.device_id);
    const scene=id.startsWith("scene.");
    const kind=scene?"scene":classify(e,raw,s,id);
    if(!kind||e?.disabled_by||e?.hidden_by||e?.entity_category)continue;
    result.unavailable[kind]++;
    if(!s||!s.state||s.entity_id!=null&&s.entity_id!==id||a.restored||a.assumed_state)continue;
    if(entities.has(id)){
      if(!e||!refId(e.id)||refs.get(e.id)!==e||!refId(e.platform))continue;
      if(e.config_entry_id){
        const entry=entries.get(e.config_entry_id);
        if(!entry||entry.state!=="loaded"||entry.disabled_by||
          raw?.config_entries?.length&&!raw.config_entries.includes(e.config_entry_id))continue;
      }
    }
    if(!scene){
      if(!e||virtual.has(e.platform)||a.entity_id!=null||!refId(e.device_id)||
        !raw||raw.disabled_by||raw.entry_type==="service"||!device?.editable||device.known||
        !["ready","partial"].includes(device.type)||!Array.isArray(device.main))continue;
      const main=device.main.filter(x=>x.id===id);
      if(main.length!==1||!main[0].valid||main[0].reason||main[0].platform!==e.platform||
        main[0].domain!==domainOf[kind]||kind!=="cover"&&!climatePlatforms.has(e.platform))continue;
    }else if(raw?.disabled_by)continue;
    const ability=abilities(hass,kind,s.state,a);
    if(!ability.ops.length)continue;
    const area=scene?e?.area_id:device.assigned||e.area_id||raw.area_id;
    const room=clean(areas.get(area)?.name);
    const label=clean(e?.name||e?.original_name),parent=clean(device?.name);
    const name=scene?clean(a.friendly_name)||label||id:
      (label&&!/^(运行模式|开合状态|温控器|空调|地暖|窗帘|开关|状态)$/.test(label)&&!parent.endsWith(label)?
        label:parent)||clean(a.friendly_name)||label||id;
    // Exclude mutable state and timestamps. Changing a scene's listed
    // membership, changing a capability, or replacing a target revokes a draft.
    const members=scene&&Array.isArray(a.entity_id)?a.entity_id.filter(x=>typeof x==="string").sort():null;
    const key=JSON.stringify([hass.user.id,kind,id,e?.id,e?.platform,e?.device_id,e?.config_entry_id,
      raw?.name,e?.original_name,area,name,room,ability,members]);
    result[kind].push({id,key,name,room,state:s.state,...ability});
    result.unavailable[kind]--;
  }
  for(const kind of Object.keys(domainOf))result[kind].sort((x,y)=>x.room.localeCompare(y.room,"zh-CN")||
    x.name.localeCompare(y.name,"zh-CN",{numeric:true})||x.id.localeCompare(y.id));
  return result;
}

function validTemperature(kind,target,value){
  const [lo,hi]=bounds[kind],{min,max,step}=target;
  return [value,min,max,step].every(Number.isFinite)&&min>=lo&&max<=hi&&value>=min&&value<=max&&
    step>=0.01&&step<=2&&Math.abs((value-min)/step-Math.round((value-min)/step))<1e-8;
}

// Only the freshly projected catalog may supply HA entity IDs. Never pass
// through user action names, targets, service_data, device IDs or templates.
export function compileExtras(rows,c){
  if(!Array.isArray(rows)||rows.length>16)return {error:"最多可添加 16 个设备或场景动作。"};
  const actions=[],labels=[],seen=new Set();
  for(const row of rows){
    const {kind,key,op,value}=row||{};
    if(typeof kind!=="string"||!Object.hasOwn(domainOf,kind)||typeof key!=="string"||!key||
       typeof op!=="string"||!validOps[kind].includes(op)||!Array.isArray(c?.[kind]))
      return {error:"请补全设备和动作。"};
    const group=c[kind],matches=group.filter(x=>x?.key===key);
    const target=matches[0],id=target?.id,domain=domainOf[kind];
    if(matches.length!==1||!entityId(id)||!id.startsWith(domain+".")||!clean(target.name)||
      target.room!=null&&typeof target.room!=="string"||
      group.filter(x=>x?.id===id).length!==1||!Array.isArray(target.ops)||!target.ops.includes(op))
      return {error:"设备或场景不可用，或能力已变化。请重新选择。"};
    if(seen.has(id))return {error:"同一个设备或场景只能添加一次。"};
    seen.add(id);
    const action={action:domain+"."+services[op],target:{entity_id:id}};
    let suffix="";
    if(op==="temp"){
      if(!validTemperature(kind,target,value))return {error:"请按设备允许的范围和步长设置温度。"};
      action.data={temperature:value};suffix="为 "+value+" °C";
    }else if(op==="position"){
      if(!Number.isInteger(value)||value<0||value>100)return {error:"窗帘开度应为 0 至 100 之间的整数。"};
      action.data={position:value};suffix="开度为 "+value+"%";
    }else if(op==="heat"||op==="cool"){
      action.data={hvac_mode:op};
    }
    const name=target.room&&!target.name.includes(target.room)?target.room+" · "+target.name:target.name;
    labels.push(verbs[op]+(op==="heat"||op==="cool"?" · ":"")+name+suffix);
    actions.push(action);
  }
  return {actions,labels};
}
