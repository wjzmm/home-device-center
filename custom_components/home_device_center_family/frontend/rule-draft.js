// SPDX-License-Identifier: Apache-2.0
import { compileExtras } from "./rule-actions.js?rev=100";
// The draft language is intentionally smaller than HA's. No service names,
// templates, existing rule ids or opaque objects come from input fields.
export const ruleTemplates={
  arrive:{name:"回家",purpose:"到家开灯",action:"on",symbol:"M12 20h7V4h-7M3 12h11m-4-4 4 4-4 4"},
  leave:{name:"离家",purpose:"出门关灯",action:"off",symbol:"M12 20H5V4h7m-2 8h11m-4-4 4 4-4 4"},
  sleep:{name:"睡眠",purpose:"定时熄灯",action:"off",symbol:"M20.8 14A9 9 0 0 1 10 3.2 9 9 0 1 0 20.8 14Z"},
  night:{name:"起夜",purpose:"夜间照明",action:"on",symbol:"M3 14h18l-4-10H7L3 14Zm9 0v6m-4 0h8M6 14v3"},
  custom:{name:"自定义",purpose:"自己组合",action:"on",symbol:"M12 4v16M4 12h16"}
};
const days=["mon","tue","wed","thu","fri","sat","sun"];
const validTime=v=>typeof v==="string"&&/^([01]\d|2[0-3]):[0-5]\d$/.test(v);
const inWindow=(at,a,b)=>a<b?at>=a&&at<b:at>=a||at<b;
const dayNames={all:"每天",work:"周一至周五",weekend:"周六和周日"};
const safeId=(s,group)=>typeof s==="string"&&s.length<=255&&/^[a-z_]+\.[a-z0-9_]+$/.test(s)&&group.includes(s.split(".")[0]);
export function startRule(template,c){
  if(typeof template!=="string"||!Object.hasOwn(ruleTemplates,template))throw Error("未知模板");
  const presence=c.zone&&c.people.length>0;
  const type=template==="arrive"?presence?"first":c.people.length?"home":"":
    template==="leave"?presence?"last":c.people.length?"away":"":
    template==="night"?c.motion.length?"motion":"":template==="sleep"?"clock":"";
  return {template,type,source:"",alias:"",at:({arrive:"18:30",leave:"08:30",night:"01:00"})[template]||"23:00",
    period:"all",dark:template==="arrive"&&c.sun,window:template==="night",after:"23:00",before:"06:00",
    power:ruleTemplates[template].action,targets:[],extraRows:[],level:0,minutes:0};
}
export function ruleTriggers(c){
  const list={clock:"指定时间"};
  if(c.people.length){
    if(c.zone){list.first="第一位成员到家";list.last="最后一位成员离开 3 分钟"}
    list.home="指定成员到家";list.away="指定成员离家";
  }
  if(c.motion.length)list.motion="检测到有人";
  if(c.doors.length)list.door="门磁打开";
  if(c.lights.length){list.on="某盏灯打开";list.off="某盏灯关闭"}
  if(c.sun){list.sunset="日落时";list.sunrise="日出时"}
  return list;
}
export function ruleSources(type,c){
  if(type==="home"||type==="away")return c.people;
  if(type==="motion")return c.motion;
  if(type==="door")return c.doors;
  if(type==="on"||type==="off")return c.lights;
  return null;
}
function look(rows,key,domains){
  if(!key||typeof key!=="string")return;
  const found=rows.filter(x=>x.key===key);
  if(found.length!==1||!safeId(found[0].id,domains)||rows.filter(x=>x.id===found[0].id).length!==1)return;
  return found[0];
}
export function ruleLabel(row){
  return (row.room&&!row.name.includes(row.room)?row.room+" · ":"")+row.name;
}
export function buildRule(d,c,states={}){
  const when=ruleTriggers(c),type=d.type;
  const fail=(step,error)=>({step,error});
  if(typeof type!=="string"||typeof d.template!=="string"||!Object.hasOwn(ruleTemplates,d.template)||!Object.hasOwn(when,type))return fail(1,"请选择当前可用的触发方式。");
  const candidates=ruleSources(type,c);
  let trigger,whenText=when[type],source;
  if(candidates){
    const person=type==="home"||type==="away",lamp=type==="on"||type==="off";
    source=look(candidates,d.source,person?["person"]:lamp?["light","switch"]:["binary_sensor"]);
    if(!source)return fail(1,"请重新选择成员或触发设备。");
    const to=person?(type==="home"?"home":"not_home"):type==="off"?"off":"on";
    const from=person?(type==="home"?"not_home":"home"):to==="on"?"off":"on";
    trigger={trigger:"state",entity_id:source.id,from,to};
    whenText=ruleLabel(source)+({home:" 到家",away:" 离家",on:" 打开",off:" 关闭",motion:" 检测到有人",door:" 打开"})[type];
  }else if(type==="clock"){
    if(!validTime(d.at))return fail(1,"请选择触发时间。");
    trigger={trigger:"time",at:d.at+":00"};whenText=d.at;
  }else if(type==="first"||type==="last"){
    const first=type==="first";
    trigger={trigger:"state",entity_id:"zone.home",...(first?
      {from:"0",not_to:["0","unknown","unavailable"]}:
      {not_from:["0","unknown","unavailable"],to:"0",for:{minutes:3}})};
  }else trigger={trigger:"sun",event:type};
  if(typeof d.period!=="string"||!Object.hasOwn(dayNames,d.period)||typeof d.window!=="boolean"||typeof d.dark!=="boolean")return fail(2,"请重新选择条件。");
  const conditions=[],checks=[];
  if(d.period!=="all"){
    conditions.push({condition:"time",weekday:d.period==="work"?days.slice(0,5):days.slice(5)});
    checks.push(dayNames[d.period]);
  }
  if(d.window){
    if(!validTime(d.after)||!validTime(d.before)||d.after===d.before)return fail(2,"请设置不同的开始和结束时间。");
    if(type==="clock"&&!inWindow(d.at,d.after,d.before))return fail(2,"触发时间不在所选时段内，请调整时段。");
    conditions.push({condition:"time",after:d.after+":00",before:d.before+":00"});
    checks.push(d.after+" 至 "+(d.after>d.before?"次日 ":"")+d.before);
  }
  if(d.dark){
    if(!c.sun||type==="sunrise")return fail(2,"夜间条件与当前日出触发或太阳状态不兼容。");
    conditions.push({condition:"state",entity_id:"sun.sun",state:"below_horizon"});
    checks.push("日落后至日出前");
  }
  const rows=d.extraRows===undefined?[]:d.extraRows;
  if(!["on","off"].includes(d.power)||!Array.isArray(d.targets)||!Array.isArray(rows)||
    d.targets.length+rows.length<1||d.targets.length>16||rows.length>12)
    return fail(3,"请至少选一个目标，最多 16 路照明和 12 个其他动作。");
  const other=rows.length?compileExtras(rows,c):{actions:[],labels:[]};
  if(other.error)return fail(3,other.error);
  const targets=Array.from(d.targets,key=>look(c.lights,key,["light","switch"]));
  if(targets.some(x=>!x))return fail(3,"所选照明有变动或不可用，请重新选择。");
  if(new Set(targets.map(x=>x.id)).size!==targets.length||targets.some(x=>x.id===source?.id))return fail(3,"不能重复选择照明或让灯触发自己。");
  const on=d.power==="on";
  if(!Number.isInteger(d.level)||d.level<0||d.level>100||d.level&&(!on||!targets.length||targets.some(x=>!x.dim||!x.id.startsWith("light."))))
    return fail(3,"仅支持给可调光的灯设置亮度。");
  if(![0,1,3,5,10,15,30].includes(d.minutes)||d.minutes&&(!on||targets.length!==1))return fail(3,"延时关闭仅适用于一盏灯。");
  const actions=targets.map(row=>({action:row.id.split(".")[0]+(on?".turn_on":".turn_off"),
    target:{entity_id:row.id},...(d.level?{data:{brightness_pct:d.level}}:{})}));
  actions.push(...other.actions);
  if(d.minutes){
    if(other.actions.length)return fail(3,"单灯延时关闭需独立设置，不能与其他动作合并。");
    const entity_id=targets[0].id;
    conditions.push({condition:"state",entity_id,state:"off"});checks.push("灯原先关闭");
    actions.push({delay:{minutes:d.minutes}},{action:entity_id.split(".")[0]+".turn_off",target:{entity_id}});
  }
  if(typeof d.alias!=="string"||/[{}\p{Cc}\p{Cf}]/u.test(d.alias)||d.alias.length>64)return fail(3,"名称请用 64 个字符以内的普通文字。");
  const targetNames=targets.map(ruleLabel);
  const lampText=targets.length?(on?"打开":"关闭")+targetNames.join("、")+(d.level?"，亮度 "+d.level+"%":"")+(d.minutes?"，"+d.minutes+" 分钟后关闭":""):"";
  const what=[lampText,...other.labels].filter(Boolean).join("，");
  const firstLabel=targets.length?(on?"打开":"关闭")+targetNames[0]+(targets.length>1?"等 "+targets.length+" 路":""):other.labels[0];
  const defaultName=(ruleTemplates[d.template].name+" · "+firstLabel+(rows.length+(targets.length?1:0)>1?" 等动作":"")).slice(0,64).replace(/[{}\p{Cc}\p{Cf}]/gu,"");
  const alias=d.alias.trim()||defaultName;
  const norm=s=>s.normalize("NFKC").replace(/\s+/g,"").toLowerCase();
  if(Object.keys(states).some(k=>k.startsWith("automation.")&&norm(String(states[k]?.attributes?.friendly_name||""))===norm(alias)))
    return fail(3,"已有同名规则，请先核对或修改名称。");
  const config={alias,description:"",triggers:[trigger],conditions,actions,mode:"single"};
  return {config,when:whenText,checks:checks.join("，")||"不限条件",what,defaultName};
}

// Emit a YAML block with quoted values and fixed ASCII keys. Never accept a
// YAML/templating input. Omit the id so the editor always starts a new rule.
export function ruleYAML(value,indent=0){
  const pad=" ".repeat(indent);
  return Object.entries(value).map(([k,v])=>{
    const label=Array.isArray(value)?"-":k+":";
    if(!v||typeof v!=="object"||Object.keys(v).length===0)return pad+label+" "+JSON.stringify(v);
    return pad+label+"\n"+ruleYAML(v,indent+2);
  }).join("\n");
}

export async function validateRule(hass,config){
  const connection=hass?.connection,uid=hass?.user?.id;
  const ready=()=>uid&&hass?.user?.is_admin===true&&hass.user.id===uid&&connection?.connected===true&&hass.connection===connection;
  if(!ready())return "请使用已连接的管理员账号。";
  const keys=["triggers","conditions","actions"];
  const message={type:"validate_config"};
  for(const key of keys)message[key]=JSON.parse(JSON.stringify(config[key]));
  let timer;
  try{
    const response=await Promise.race([hass.callWS(message),new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error()),10000)})]);
    if(!ready())return "连接或登录状态已变化，请重新校验。";
    const bad=keys.find(k=>response?.[k]?.valid!==true);
    return bad?({triggers:"触发方式",conditions:"执行条件",actions:"设备或场景动作"})[bad]+"未通过 HA 校验，请返回调整。":"";
  }catch{return "未收到 HA 校验结果。请检查连接，稍后重试。"}
  finally{clearTimeout(timer)}
}
