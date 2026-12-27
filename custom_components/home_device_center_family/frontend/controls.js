// SPDX-License-Identifier: Apache-2.0
import { containsPoint } from "./geometry.js?rev=030";
import { spatialModel } from "./spatial.js?rev=070";

// Local decisions only. Never accept a caller-supplied service, value, entity
// list or target. The caller must still obtain a deliberate user gesture.
const denied=reason=>({actions:[],reason,value:"",token:null});
const one=(rows,test)=>{
  const found=rows.filter(test);
  return found.length===1?found[0]:null;
};
const lamps=new Set(["lamp","floor","spot","strip"]);
const dimmingModes=new Set(["brightness","color_temp","hs","xy","rgb","rgbw","rgbww","white"]);
const hvac=new Set(["off","heat","cool","dry","fan_only","heat_cool","auto"]);
const climatePlatforms=new Set(["uiot_home","uiot_floor","esphome","mqtt","matter","zha","xiaomi_home","midea","homekit_controller"]);
const excluded=/消毒|杀菌|保温灯|加热灯|紫外|浴霸|取暖|臭氧|germicidal|ultraviolet|heat[ _-]?lamp|uv[ _-]?(light|lamp)|总控|总开关|总电源|全屋|全开|全关|全灯|全部|总灯|总照明|一键|场景|群组|联动|指示灯|状态灯|按键灯|提示灯|呼吸灯|背光|凌动|童锁|断电|保护|定时|倒计时|报警|设置|提醒|自动关灯|亮度增减|色温增减|模式开关|(?:^|[ ._-])(?:all[ _-]?(lights?|switches|devices)|master[ _-]?(switch|light|power))(?:$|[ ._-])|indicator|backlight|child[ _-]?lock/i;
const lighting=/(灯带|灯条|灯光|灯|照明)(墙壁)?(开关)?(\([1-9]\d?\)|[1-9]\d?)?$/;
const floorHeat=/地暖|地热|underfloor|floor[ _-]?heat/i;
const airConditioner=/空调|air[ _-]?(condition(er|ing)?|con)\b|\bac\b/i;
const nonClimate=/新风|热水|锅炉|暖风机|电暖|壁炉|浴霸|烤箱|加湿|桑拿|water[ _-]?heater|fresh[ _-]?air|boiler|fireplace/i;
const curtains=/窗帘|窗纱|纱帘|卷帘|百叶|遮阳帘|curtain|blind|shade/i;
const nonCurtain=/车库|闸门|大门|院门|卷帘门|门锁|天窗|开窗器|garage|gate|door|shutter/i;
const outlet=/插座|电源排插|排插|插线板|outlet|plug|socket/i;
const label=v=>typeof v==="string"?v.normalize("NFKC").trim():"";
const feature=(n,mask)=>Number.isSafeInteger(n)&&n>=0&&n<=0x7fffffff&&(n&mask)===mask;

function lightingActions(t,add){
  const {domain,platform,p,entity,e,d,s,a,raw,names}=t;
  if(!lamps.has(p.type)||!["on","off"].includes(s.state))return;
  if(domain==="switch"){
    if(platform!=="uiot_home"||outlet.test(names)||outlet.test(e.id)||[entity.device_class,entity.original_device_class,a.device_class]
      .some(c=>c&&c!=="switch"))return;
    // An arbitrary switch looks like a lamp in some floor plans. Never infer
    // a circuit from the drawing, a local alias or a neighbouring channel.
    const name=label(entity.original_name||entity.name||e.name).replace(/\s/g,"");
    const sole=t.data.entities.filter(x=>x.device_id===entity.device_id&&/^(switch|light)\./.test(x.entity_id)).length===1;
    if(!lighting.test(name)&&!(sole&&/^(开关|电源|switch|power)$/i.test(name)&&lighting.test(label(raw.name))))return;
  }
  if(s.state==="off"){add("on","开启","turn_on");return "关闭"}
  add("off","关闭","turn_off");
  const level=a.brightness;
  if(domain!=="light"||!Array.isArray(a.supported_color_modes)||!a.supported_color_modes.length||
    !a.supported_color_modes.every(m=>dimmingModes.has(m))||
    !Number.isInteger(level)||level<1||level>255)return "开启";
  if(level>1)add("dimmer","调暗","turn_on",{brightness:Math.max(1,level-26)});
  if(level<255)add("brighter","调亮","turn_on",{brightness:Math.min(255,level+26)});
  return "亮度 "+Math.max(1,Math.round(100*level/255))+"%";
}

function curtainActions(t,add){
  const {p,entity,s,a,names}=t;
  const classes=[entity.device_class,entity.original_device_class,a.device_class].filter(Boolean);
  if(p.type!=="curtain"||nonCurtain.test(names)||nonCurtain.test(entity.entity_id)||!["open","closed","opening","closing"].includes(s.state)||
     (classes.length?classes.some(c=>!["curtain","blind","shade"].includes(c)):!curtains.test(names)))return;
  const f=a.supported_features,pos=a.current_position;
  const positioned=Number.isFinite(pos)&&pos>=0&&pos<=100;
  const moving=s.state==="opening"||s.state==="closing";
  if(moving){
    if(feature(f,8))add("stop","停止","stop_cover");
    return s.state==="opening"?"正在打开":"正在合上";
  }
  if(feature(f,1)&&(s.state==="closed"||positioned&&pos<100))add("open","打开","open_cover");
  if(feature(f,2)&&s.state==="open")add("close","合上","close_cover");
  if(feature(f,8)&&positioned&&pos>0&&pos<100)add("stop","停止","stop_cover");
  return positioned?"开合 "+Math.round(pos)+"%":s.state==="open"?"已打开":"已合上";
}

function climateActions(t,add){
  const {platform,p,s,a,names,hass}=t;
  const modes=a.hvac_modes,f=a.supported_features;
  const floor=p.type==="heat";
  if(!climatePlatforms.has(platform)||nonClimate.test(names)||nonClimate.test(t.entity.entity_id)||!Array.isArray(modes)||
     !modes.includes("off")||!modes.includes(s.state)||!modes.every(m=>hvac.has(m)))return;
  if(floor){
    if((platform!=="uiot_floor"&&!floorHeat.test(names))||!modes.includes("heat")||
      modes.some(m=>m!=="heat"&&m!=="off"))return;
  }else if(p.type!=="air"||platform==="uiot_floor"||floorHeat.test(names)||
           !airConditioner.test(names)||!modes.includes("cool"))return;
  // Never invent a mode (or change one) as a substitute for a power service.
  if(s.state==="off"){
    if(feature(f,256))add("on","开启","turn_on");
    return "关闭";
  }
  if(feature(f,128))add("off","关闭","turn_off");
  const {temperature:v,min_temp:lo,max_temp:hi,target_temp_step:step}=a;
  const unit=hass.config?.unit_system?.temperature;
  if(!feature(f,1)||!["heat","cool"].includes(s.state)||!["°C","°F"].includes(unit)||
     ![v,lo,hi,step].every(Number.isFinite)||lo>=hi||v<lo||v>hi||step<=0||step>(unit==="°C"?2:4))return "开启";
  for(const sign of [-1,1]){
    const temperature=Number((v+sign*step).toFixed(4));
    if(temperature<lo||temperature>hi||Math.abs(temperature-v-sign*step)>1e-8||temperature===v)continue;
    add(sign<0?"cooler":"warmer",(sign<0?"−":"+")+step+unit,"set_temperature",{temperature});
  }
  return "设定 "+v+unit;
}

function catalog(ctx,id,household=false){
  const {hass,data,inventory,scene,positions,enabled}=ctx;
  if(enabled!==true)return denied("控制未开启。");
  if(household){
    // HA's authenticated socket enforces service permissions as this person.
    // This branch is not used by the administrator-only panel or its resolver.
    if(typeof hass?.user?.is_admin!=="boolean"||!hass.user.id||!hass.services)return denied("请先登录。");
  }else if(hass?.user?.is_admin!==true||!hass.user.id)return denied("需要管理员权限。");
  if(hass.connection?.connected!==true||data?.connected!==true)return denied("连接已断开。");
  if(inventory?.complete!==true||!["entities","devices","areas"].every(k=>data.availability?.[k]==="ready"))
    return denied("请等待清单同步完成。");
  const invalid="设备或点位需要核对。";
  if(typeof id!=="string"||id.length>255||!/^(light|switch|cover|climate)\.[a-z0-9_]+$/.test(id)||
     !Object.hasOwn(hass.states,id)||!positions||!scene?.rooms)return denied(invalid);
  const s=hass.states[id],a=s?.attributes||{};
  if(!s||!s.state||["unknown","unavailable"].includes(s.state)||s.entity_id!=null&&s.entity_id!==id||
     a.restored||a.assumed_state)return denied("当前状态不可用。");
  const entity=one(data.entities,x=>x.entity_id===id);
  if(!entity?.id||entity.disabled_by||entity.hidden_by||entity.entity_category||!entity.platform||
    !one(data.entities,x=>x.id===entity.id))return denied(invalid);
  const platform=entity.platform,domain=id.split(".")[0];
  const raw=one(data.devices,x=>x.id===entity.device_id);
  const d=one(inventory.devices,x=>x.id===entity.device_id);
  const e=d&&one(d.main,x=>x.id===id);
  if(!raw||raw.disabled_by||raw.entry_type==="service"||!d?.editable||!["ready","partial"].includes(d.type)||
     !e?.valid||e.reason||e.domain!==domain||e.platform!==platform)return denied(invalid);
  if(entity.config_entry_id){
    const entry=one(data.entries,x=>x.entry_id===entity.config_entry_id);
    if(data.availability.entries!=="ready"||!entry||entry.disabled_by||entry.state!=="loaded"||
       raw.config_entries?.length&&!raw.config_entries.includes(entity.config_entry_id))return denied(invalid);
  }
  const {placed}=spatialModel(scene,inventory,data,hass.states,positions);
  const p=one(placed,x=>x.id===id);
  if(!p?.active||p.ref!==entity.id||p.dId!==d.id||p.entity!==id||(!p.edited&&!p.hasOriginal)||
    (Object.hasOwn(positions,p.ref)&&!p.edited))return denied(invalid);
  const seen=ctx.selected;
  if(seen&&(seen.ref!==p.ref||seen.dId!==p.dId||seen.room!==p.room||seen.type!==p.type||
     seen.id!==p.id||JSON.stringify(seen.at)!==JSON.stringify(p.at)))return denied(invalid);
  const room=scene.rooms[p.room];
  if(!room||(p.type==="heat"?p.at!==null||!p.hasOriginal:!p.at||!containsPoint(room,p.at)))return denied(invalid);
  const repeated=scene.rooms.flatMap(r=>r.points).filter(q=>q.entity===id).length>1;
  if(repeated||inventory.matches.some(g=>!g.ignored&&g.items.some(i=>i.entityId===id)&&
     g.items.some(i=>i.entityId!==id&&placed.some(q=>q.id===i.entityId))))return denied("存在重复点位，请先核对。");

  const names=[entity.original_name,entity.name,raw.name,raw.name_by_user,a.friendly_name,e.name].map(label).join(" ");
  if(["group","template","homeassistant","demo"].includes(platform)||a.entity_id!=null||
     excluded.test(names)||excluded.test(id))return denied("此入口仅供查看。");
  const commands=[];
  function add(key,label,service,extra={}){
    if(hass.services&&!Object.hasOwn(hass.services[domain]||{},service))return;
    commands.push({key,label,domain,service,data:{entity_id:id,...extra}});
  }
  const t={p,e,d,s,a,names,domain,platform,entity,hass,raw,data};
  const value=(domain==="climate"?climateActions:domain==="cover"?curtainActions:lightingActions)(t,add);
  if(!commands.length)return denied("当前设备或状态未提供可用操作。");
  // Optimistic revision, not an authorization credential. Do not serialize
  // the HA object or its auth data. Compare only the selected device.
  const movingStop=domain==="cover"&&["opening","closing"].includes(s.state)&&commands.length===1&&commands[0].key==="stop";
  const token=JSON.stringify([hass.user.id,scene.id,room.id,p.type,p.at,p.edited,p.ref,d.id,id,platform,
    entity.config_entry_id,names,s.state,movingStop?null:s.last_updated,s.last_changed,a.supported_features,a.supported_color_modes,
    a.hvac_modes,a.min_temp,a.max_temp,a.target_temp_step,movingStop?null:a.current_position,a.device_class,value,commands]);
  return {actions:commands.map(({key,label})=>({key,label})),value,reason:"",token,commands};
}

function checked(ctx,id){
  try{return catalog(ctx,id)}
  catch{return denied("设备清单或户型无法核对。")}
}

export function controlCatalog(ctx,id){
  const {actions,value,reason,token}=checked(ctx,id);
  return {actions,value,reason,token};
}

export function resolveControl(ctx,id,key,token){
  if(typeof token!=="string"||typeof key!=="string")return null;
  const current=checked(ctx,id);
  if(current.token!==token)return null;
  const action=current.commands.find(c=>c.key===key);
  return action?{domain:action.domain,service:action.service,data:action.data}:null;
}

// Pure proposals for the standalone view. Never call an HA service here.
export function householdOptions(ctx,id){
  try{
    const {commands,token}=catalog(ctx,id,true);
    return commands?.length?{commands,token}:null;
  }catch{return null}
}
