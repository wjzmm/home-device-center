// SPDX-License-Identifier: Apache-2.0
// On-demand, admin-only reads. Raw configurations and trace bodies never
// enter HTML, exported diagnostics, persistent storage or navigation URLs.
import { analyzeRules } from "./rule-conflicts.js?rev=100";
import { escapeText as esc } from "./inventory.js?rev=020";

const validId=x=>typeof x==="string"&&/^[\p{L}\p{N}_-]{1,155}$/u.test(x);
const entity=x=>typeof x==="string"&&/^automation\.[\p{L}\p{N}_]{1,220}$/u.test(x);
const admin=h=>h?.user?.is_admin===true&&!!h.user.id&&h?.connection?.connected===true;
const object=x=>x!=null&&typeof x==="object"&&!Array.isArray(x);
const asList=v=>v==null?[]:Array.isArray(v)?v:[v];
const visibleName=(s,id)=>typeof s.attributes?.friendly_name==="string"?s.attributes.friendly_name.slice(0,220):id;
const candidate=(h,id)=>!!h&&entity(id)&&Object.hasOwn(h.states||{},id)&&
  (!h.states[id]?.entity_id||h.states[id]?.entity_id===id)&&h.states[id];
function index(h){
  const found=[];
  for(const id of Object.keys(h.states||{})){
    const s=candidate(h,id);
    if(!s)continue;
    const key=s.attributes?.id;
    found.push({id,name:visibleName(s,id),enabled:s.state==="on",key:validId(key)?key:null});
  }
  return found;
}

async function fetchData(h,request){
  if(!admin(h))return null;
  const user=h.user.id,con=h.connection;
  let timer;
  try{
    const value=await Promise.race([h.callWS(request),new Promise(r=>{timer=setTimeout(()=>r(null),7000)})]);
    return admin(h)&&user===h.user.id&&con===h.connection?value:null;
  }catch{return null}
  finally{clearTimeout(timer)}
}
export async function readRule(h,id){
  if(!admin(h)||!candidate(h,id))return null;
  const data=await fetchData(h,{type:"automation/config",entity_id:id});
  return object(data?.config)?data.config:null;
}
export async function ruleCheck(h,draft=null,active=()=>true){
  if(!admin(h))return null;
  const uid=h.user.id,connection=h.connection;
  const stable=()=>admin(h)&&h.user.id===uid&&h.connection===connection&&active();
  const all=index(h),enabled=all.filter(x=>x.enabled);
  const rules=enabled.slice(0,60);
  const deadline=Date.now()+8500;
  let cursor=0;
  const load=async()=>{
    while(cursor<rules.length&&stable()&&Date.now()<deadline){
      const row=rules[cursor++];
      row.config=await readRule(h,row.id);
    }
  };
  await Promise.all([load(),load(),load()]);
  if(!stable())return null;
  const omitted=enabled.length-rules.length;
  if(draft)rules.unshift({id:"draft",enabled:true,name:"本次草稿",config:draft});
  try{
    const result=analyzeRules(rules);
    const names=new Map(rules.map(r=>[r.id,r.name]));
    const relevant=result.issues.filter(i=>!draft||i.ids.includes("draft"));
    return {checked:result.checked,partial:result.partial,missing:result.missing+omitted,enabled:enabled.length,
      total:all.length,draft:!!draft,count:relevant.length,issues:relevant.slice(0,30).map(i=>({
        title:i.title,detail:i.detail,warning:i.level==="warn",names:i.ids.map(id=>names.get(id)||"未知规则")
      }))};
  }catch{return null}
  finally{for(const r of rules)delete r.config}
}

export function checkMarkup(r){
  if(!r)return '<p class="riWarn">暂未完成冲突检查，请在 HA 核对其他规则。</p>';
  const counts="已检查 "+r.checked+" 条"+(r.draft?"（含草稿）":"")+
    (r.partial?"，其中 "+r.partial+" 条只能检查部分内容":"")+(r.missing?"，另有 "+r.missing+" 条未读取":"");
  const heading=r.count?r.count+" 项需核对":!r.checked?"没有可分析的启用规则":r.draft&&!r.enabled?"暂无已启用的其他规则":
    r.missing||r.partial?"可分析部分未发现明显冲突":"未发现明显冲突";
  return '<div class="riReport"><b class="'+(r.count?"riWarn":"")+'">'+heading+'</b><small>'+counts+'</small>'+
    r.issues.map(x=>'<div class="riIssue"><b class="'+(x.warning?"riWarn":"")+'">'+esc(x.title)+'</b>'+
      '<p>'+x.names.map(esc).join(" / ")+'</p><small>'+esc(x.detail)+'</small></div>').join("")+
    (r.count>30?"<small>显示前 30 条提示。</small>":"")+
    '<small>只检查已启用规则中的明确动作。模板、分支、脚本和场景中的冲突可能漏检。</small></div>';
}

const time=value=>typeof value==="string"&&/^\d{4}-\d\d-\d\dT.*(Z|[+-]\d\d:\d\d)$/.test(value)&&
  Number.isFinite(Date.parse(value))?Date.parse(value):null;
export function traceSummary(h,traces,only=""){
  const known=new Map();
  for(const row of index(h))if(row.key)known.set(row.key,known.has(row.key)?null:row);
  const rows=[];
  if(!Array.isArray(traces))return null;
  for(const t of traces){
    if(!object(t)||t.domain!=="automation"||t.not_triggered||t.script_execution==="not_triggered")continue;
    const rule=known.get(t.item_id);
    if(!rule||only&&only!==rule.id)continue;
    const start=time(t.timestamp?.start),end=time(t.timestamp?.finish);
    if(start===null)continue;
    const progress=t.script_execution;
    const failed=!!t.error||["error","failed","aborted"].includes(progress);
    const status=failed?"异常":t.state==="running"?"运行中":
      progress==="finished"?"已完成":progress==="failed_conditions"?"条件未满足":
      ["already_running","max_exceeded"].includes(progress)?"跳过":
      ["cancelled","canceled","stopped"].includes(progress)?"已停止":"已记录";
    const duration=end==null||end<start?null:end-start;
    rows.push({name:rule.name,start,status,duration,failed});
  }
  return rows.sort((a,b)=>b.start-a.start).slice(0,100);
}
export async function readHistory(h,only=""){
  if(!admin(h))return null;
  const key=only?candidate(h,only)?.attributes?.id:null;
  if(only&&!validId(key))return null;
  const request={type:"trace/list",domain:"automation"};
  if(only)request.item_id=key;
  const data=await fetchData(h,request);
  return admin(h)?traceSummary(h,data,only):null;
}

function description(o,type){
  if(typeof o==="string")return "模板或自定义逻辑";
  if(!object(o))return "自定义配置";
  if(type===0){
    const t=o.trigger||o.platform;
    if(t==="time"&&typeof o.at==="string"&&/^\d\d:\d\d(:\d\d)?$/.test(o.at))return "指定时间 "+o.at;
    return ({template:"模板触发",webhook:"外部请求",state:"状态变化",numeric_state:"数值变化",time_pattern:"周期触发",sun:"日出或日落",event:"事件",device:"设备触发",zone:"区域变化",time:"定时"})[t]||"其他触发方式";
  }
  if(type===1||o.condition)return ({template:"模板条件",state:"状态条件",numeric_state:"数值条件",time:"时间条件",sun:"日照条件",or:"任意条件",and:"全部条件",not:"排除条件"})[o.condition]||"其他条件";
  if(o.if)return "条件分支";
  if(o.choose)return "多路选择";
  if(o.delay)return "等待";
  if(o.wait_template||o.wait_for_trigger)return "等待条件或触发";
  return ({"light.turn_on":"开灯","light.turn_off":"关灯","switch.turn_on":"打开开关","switch.turn_off":"关闭开关","climate.set_temperature":"调温","cover.open_cover":"打开窗帘","cover.close_cover":"合上窗帘","scene.turn_on":"激活场景"})[o.action||o.service]||"服务或其他动作";
}
export function ruleOutline(config){
  if(!object(config))return null;
  return ["trigger","condition","action"].map((key,i)=>{
    const list=asList(config[key+"s"]??config[key]);
    return {count:list.length,items:list.slice(0,10).map(x=>description(x,i)).map(x=>typeof x==="string"?x:"自定义逻辑")};
  });
}
export function originalLink(h,id){
  const a=candidate(h,id)?.attributes?.id;
  return admin(h)&&validId(a)?"/config/automation/edit/"+encodeURIComponent(a):"";
}
