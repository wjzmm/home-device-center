// SPDX-License-Identifier: Apache-2.0
// Display only. Camera URLs, event payloads, account titles and credentials
// never form part of a device's display data.
import {clean} from "./inventory.js";

const indicator=/指示灯|状态灯|按键灯|提示灯|呼吸灯|氛围指示|背光|指示光|indicator|back[ _-]?light|(?:status|power|notification|button|display|signal|pilot)[ _.-]?(?:led|light)|[._ ]led[._ ]?indicator/i;
const bellName=/门铃|猫眼|door[ _.-]?bell|cat[ _.-]?eye/i;
const cameraName=/摄像|看护机|监控器|camera|webcam|ipcam/i;
const named=x=>typeof x==="string"&&x.trim();
const inService=s=>s&&!["unavailable","unknown",""].includes(s.state)&&!s.attributes?.restored;
const descriptor=(e,d,s)=>[e.entity_id,e.original_name,e.name,e.translation_key,d?.name,d?.name_by_user,d?.model,s.attributes?.friendly_name]
  .filter(named).join(" ").normalize("NFKC");
export function accessory(e,d,s){
  if(!/^(light|switch)\./.test(e.entity_id))return false;
  const text=descriptor(e,d,s);
  return indicator.test(text)||bellName.test(text)||cameraName.test(text);
}

// No guessed reauthorization from "offline", an unavailable state or a login
// requested by another account of the same brand.
export function entriesWithAuth(entries,flows){
  const stale=new Set();
  for(const f of flows||[]){
    if(f?.context?.source!=="reauth"||!named(f.handler))continue;
    const rows=entries.filter(e=>e.domain===f.handler&&!e.disabled_by&&(!f.context.entry_id||f.context.entry_id===e.entry_id));
    if(rows.length===1)stale.add(rows[0].entry_id);
  }
  return entries.map(({domain,entry_id,state,disabled_by})=>({
    domain,entry_id,state,disabled_by,reauth:stale.has(entry_id)||state==="reauth_required"
  }));
}

const stamps=new Map();
export function timeLabel(value,zone,now=Date.now()){
  if(typeof value!=="string"||!/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d+)?(?:Z|[+-]\d\d:\d\d)$/.test(value))return "";
  const when=Date.parse(value);
  if(!Number.isFinite(when)||when>now+60000)return "";
  try{
    if(!stamps.has(zone)){
      if(stamps.size>4)stamps.clear();
      stamps.set(zone,new Intl.DateTimeFormat("zh-CN",{timeZone:zone,year:"numeric",month:"numeric",day:"numeric",
        hour:"2-digit",minute:"2-digit",hourCycle:"h23"}));
    }
    const parts=t=>Object.fromEntries(stamps.get(zone).formatToParts(t).map(p=>[p.type,p.value]));
    const a=parts(when),b=parts(now);
    const today=a.year===b.year&&a.month===b.month&&a.day===b.day;
    return (today?"今天 ":((a.year===b.year?"":a.year+"年")+a.month+"月"+a.day+"日 "))+a.hour+":"+a.minute;
  }catch{return ""}
}
const eventTypes=new Map(Object.entries({
  ring:"门铃响起",doorbell:"门铃响起",doorbell_ring:"门铃响起",doorbell_rang:"门铃响起",visitor:"有人来访",
  motion:"检测到活动",motion_detected:"检测到活动",person_detected:"检测到人",single:"单击",single_press:"单击",
  double:"双击",double_press:"双击",long_press:"长按",press:"按下",pressed:"按下",button_press:"按下"
}));
const cameraStates=new Map(Object.entries({
  idle:"待机",recording:"录像中",streaming:"传输中",unavailable:"不可用",off:"已关闭",on:"已开启"
}));
function eventLabel(e,s){
  const kind=eventTypes.get(s.attributes?.event_type);
  if(kind)return kind;
  if(/门铃响|有人按|ringing/i.test(e.original_name))return "门铃响起";
  if(s.attributes?.device_class==="motion")return "检测到活动";
  return "最近事件";
}
function observed(e,s,zone){
  const info={rows:[],readOnly:true};
  if(e.entity_id.startsWith("event.")){
    const when=timeLabel(s.state,zone);
    return {...info,event:true,eventTime:when?Date.parse(s.state):0,statusText:when?eventLabel(e,s):"暂无记录",
      rows:[["最近一次",when||"暂无记录"]],caption:"只记录事件"};
  }
  return {...info,camera:true,statusText:cameraStates.get(s.state)||"等待更新",caption:"摄像头状态",
    help:"此页不播放视频。请在设备的原厂应用中查看。"};
}
function bellData(rows,states,device,zone){
  const events=rows.filter(e=>e.entity_id.startsWith("event.")).map(e=>observed(e,states[e.entity_id],zone))
    .sort((a,b)=>b.eventTime-a.eventTime);
  const recent=events[0],cam=rows.find(e=>e.entity_id.startsWith("camera."));
  const working=device.bell?.working;
  const power=rows.find(e=>{
    const s=states[e.entity_id];
    return e.entity_id.startsWith("sensor.")&&s.attributes?.device_class==="battery"&&
      s.attributes?.unit_of_measurement==="%"&&inService(s)&&/^(?:100|[1-9]?\d(?:\.\d+)?)$/.test(s.state);
  });
  const battery=power?states[power.entity_id].state+"%":device.bell?.battery?.replace(/^电量 /,"");
  const detail=[];
  if(recent)detail.push([recent.eventTime?recent.statusText:"门铃事件",recent.rows[0][1]]);
  if(working)detail.push(["工作状态",working]);
  if(battery)detail.push(["电量",battery]);
  if(cam)detail.push(["摄像头",cameraStates.get(states[cam.entity_id].state)||"等待更新"]);
  const available=rows.some(e=>!accessory(e,device,states[e.entity_id])&&inService(states[e.entity_id]));
  const onlyIndicator=rows.every(e=>accessory(e,device,states[e.entity_id]));
  const onlyEvent=recent&&!cam&&!working&&!battery;
  const statusText=working==="离线"?"离线":battery?"电量 "+battery:working||recent?.statusText||
    (cam?cameraStates.get(states[cam.entity_id].state):null)||(onlyIndicator?"仅有指示灯":"等待更新");
  const app=device.domains.includes("xiaomi_home")?"米家":"设备的原厂应用";
  return {statusText,caption:onlyEvent?"只记录事件":"门铃状态",readOnly:true,camera:!!cam,event:!!recent,
    eventTime:recent?.eventTime||0,rows:detail,
    help:"此页不支持实时画面和对讲。请打开"+app+"。",unavailable:working==="离线"||
      (!available&&!onlyIndicator&&rows.every(e=>states[e.entity_id].state==="unavailable"))};
}

// Spatial ranking favors devices with switches. Add event/camera entities even
// when they have no switch, device registry parent or floor-plan binding.
export function enrichPoints(points,devices,entities,states,zone){
  const groups=new Map(),byId=new Map(entities.map(e=>[e.entity_id,e]));
  for(const e of entities){
    if(!groups.has(e.device_id))groups.set(e.device_id,[]);
    groups.get(e.device_id).push(e);
  }
  const bells=new Map();
  for(const [id,rows] of groups){
    const d=devices.get(id);
    if(d&&(d.bell||bellName.test([d.name,d.haName,d.model].join(" "))||rows.some(e=>states[e.entity_id].attributes?.device_class==="doorbell"))){
      bells.set(id,rows);
    }
  }
  const cleanPoint=(p,type)=>{
    const s=states[p.id],e=byId.get(p.id);
    return {...p,type,group:"other",status:"",lit:false,brightness:0,tint:null,lightIndex:-1,
      label:"",active:true,name:clean(e.name||s.attributes?.friendly_name||e.original_name||devices.get(e.device_id)?.name)||
        (type==="camera"?"摄像头":"事件")};
  };
  const unplaced=e=>({id:e.entity_id,entity:e.entity_id,dId:e.device_id,ref:e.id||null,room:-1,at:null});
  const existing=new Map(points.map(p=>[p.id,p]));
  const output=points.filter(p=>!bells.has(p.dId)&&!/^(camera|event)\./.test(p.id));
  for(const [id,rows] of bells){
    const d=devices.get(id);
    const p=points.find(p=>p.dId===id&&p.room>=0)||points.find(p=>p.dId===id)||unplaced(rows[0]);
    const meta=bellData(rows,states,d,zone);
    output.push({...cleanPoint(p,"door"),name:d.name,bell:d.bell||{},meta});
  }
  for(const e of entities){
    const id=e.entity_id;
    if(bells.has(e.device_id)||!/^(camera|event)\./.test(id))continue;
    const point=cleanPoint(existing.get(id)||unplaced(e),id.startsWith("camera.")?"camera":"sensor");
    output.push({...point,meta:observed(e,states[id],zone)});
  }
  return output;
}

export function capability(p,state,entry,zone){
  const extra=p.meta||{};
  const stamp=timeLabel(state.last_updated,zone);
  const rows=extra.rows||[];
  const data={rows,caption:extra.caption||"设备状态",...extra};
  if(!p.bell&&p.id.startsWith("sensor.")){
    const classes={temperature:"温度",humidity:"湿度",battery:"电量",power:"功率",illuminance:"照度",carbon_dioxide:"二氧化碳"};
    const kind=state.attributes?.device_class;
    if(Object.hasOwn(classes,kind)&&/^-?\d{1,7}(?:\.\d+)?$/.test(state.state)&&p.status!=="已收到数据"){
      data.measurement=kind;data.caption=classes[kind];
    }
  }
  if(entry?.reauth)return {...data,statusText:"待授权",readOnly:true,issue:true,unavailable:true,
    caption:"待授权",help:"请管理员在 Home Assistant 中重新登录该服务。",rows:[]};
  if(entry&&(entry.disabled_by||entry.state&&entry.state!=="loaded")){
    return {...data,statusText:"连接中断",readOnly:true,unavailable:true,issue:true,rows:[],
      help:"请管理员检查此设备的连接。"};
  }
  const offline=extra.unavailable??(state.state==="unavailable");
  const waiting=!extra.event&&!p.bell&&state.state==="unknown";
  if(offline||waiting||state.attributes?.assumed_state){
    return {...data,statusText:offline?"不可用":waiting?"等待更新":"状态未确认",unavailable:true,issue:offline,readOnly:true,rows:[]};
  }
  if(!extra.event&&!p.bell&&stamp)data.rows=[...rows,["更新于",stamp]];
  data.issue=["problem","moisture","smoke","gas","battery","tamper"].includes(state.attributes?.device_class)&&
    p.id.startsWith("binary_sensor.")&&state.state==="on";
  return data;
}

export function summary(items){
  const lights=items.filter(p=>p.group==="lights");
  const on=lights.filter(p=>p.lit);
  const attention=items.filter(p=>p.meta.issue);
  const events=items.filter(p=>p.meta.event).sort((a,b)=>b.meta.eventTime-a.meta.eventTime);
  return {lights,on,attention,events};
}

// These are shortcuts, not claims about the user's past activity.
export function shortcuts(items,limit=4){
  const groups=new Set(),result=[];
  const sorted=items.filter(p=>!p.unavailable&&["lights","fan","climate","cover"].includes(p.group));
  for(const p of sorted){
    const key=p.roomId;
    if(groups.has(key))continue;
    groups.add(key);result.push(p);
    if(result.length===limit)return result;
  }
  for(const p of sorted)if(!result.includes(p)&&result.length<limit)result.push(p);
  return result;
}
