// SPDX-License-Identifier: Apache-2.0
// Conservative, bounded comparison of direct actions. Never interpolate a
// template, expand a scene, or return rule contents (including entity names).
const DAY=86400,WEEK=127,MAX_RULES=100,MAX_FINDINGS=60;
const weekdays=["mon","tue","wed","thu","fri","sat","sun"];
const entity=id=>typeof id==="string"&&id.length<=255&&/^[a-z_]+\.[\p{L}\p{N}_]+$/u.test(id);
const literal=s=>typeof s==="string"&&s.length<256&&!/[{}]/.test(s);
const object=v=>v!==null&&typeof v==="object"&&!Array.isArray(v);
const asList=v=>v==null?[]:Array.isArray(v)?v:[v];
const active=v=>v?.enabled!==false&&v?.enabled!=="false";
const partial=r=>{r.partial=true;return null};
function bounded(r,v,max=24){
  const list=asList(v);
  if(list.length>max)partial(r);
  return list.slice(0,max);
}
function clock(s){
  if(typeof s!=="string"||!/^([01]?\d|2[0-3]):[0-5]\d(:[0-5]\d)?$/.test(s))return null;
  const [h,m,t=0]=s.split(":").map(Number);
  return h*3600+m*60+t;
}
function seconds(v){
  if(v==null)return 0;
  if(typeof v==="number"&&Number.isSafeInteger(v))return v;
  if(typeof v==="string"&&v.startsWith("-")&&clock(v.slice(1))!==null)return -clock(v.slice(1));
  if(!object(v))return clock(v);
  for(const key in v)if(!["hours","minutes","seconds","days","milliseconds"].includes(key))return null;
  const {hours=0,minutes=0,seconds=0,days=0,milliseconds=0}=v;
  if(![days,hours,minutes,seconds].every(Number.isSafeInteger)||milliseconds!==0)return null;
  const n=days*DAY+hours*3600+minutes*60+seconds;
  return Number.isSafeInteger(n)?n:null;
}
function week(r,input){
  if(input==null)return WEEK;
  let mask=0;
  for(const day of bounded(r,input,7)){
    const index=weekdays.indexOf(day);
    if(index===-1)return partial(r);
    mask|=1<<index;
  }
  return mask;
}
// Time conditions intersect as half-open local intervals. Split a midnight
// crossing without shifting weekdays: HA checks the day at trigger time.
function intersect(a,b){
  const intervals=[];
  for(const [s,e] of a)for(const [x,y] of b){
    if(s<y&&x<e&&Math.max(s,x)<Math.min(e,y))intervals.push([Math.max(s,x),Math.min(e,y)]);
  }
  return intervals;
}
function conditions(r,items){
  for(const cond of bounded(r,items,16)){
    if(!active(cond))continue;
    if(!object(cond)||cond.enabled!=null&&cond.enabled!==true){partial(r);continue}
    if(cond.condition==="time"){
      r.days&=week(r,cond.weekday)??WEEK;
      const start=cond.after==null?0:clock(cond.after),end=cond.before==null?DAY:clock(cond.before);
      if(start===null||end===null||start===end){partial(r);continue}
      r.hours=intersect(r.hours,start<end?[[start,end]]:[[start,DAY],[0,end]]);
    }else if(cond.condition==="state"&&entity(cond.entity_id)&&!cond.attribute&&literal(cond.state)){
      const prev=r.guards.get(cond.entity_id);
      if(prev!=null&&prev!==cond.state)r.days=0;
      r.guards.set(cond.entity_id,cond.state);
      if(cond.for!=null)partial(r);
    }else partial(r);
  }
}
function allowed(r,v,exclude){
  const items=asList(v??exclude);
  if(v!=null&&exclude!=null||items.length>8||!items.every(literal))return partial(r);
  return {items,negative:!items.length||v==null};
}
const passes=(set,value)=>set.items.includes(value)!==set.negative;
function common(a,b){
  if(a.negative&&b.negative)return true;
  const [fixed,test]=a.negative?[b,a]:[a,b];
  return fixed.items.some(x=>passes(test,x));
}
function triggers(r,items){
  for(const t of bounded(r,items)){
    if(!active(t))continue;
    if(!object(t)||t.enabled!=null&&t.enabled!==true||t.options){partial(r);continue}
    const kind=t.trigger??t.platform;
    const days=r.days&(week(r,t.weekday)??WEEK);
    if(!days||!r.hours.length)continue;
    if(kind==="time"){
      for(const at of bounded(r,t.at)){
        const value=clock(at);
        if(value===null){partial(r);continue}
        if(r.hours.some(([s,e])=>s<=value&&value<e))r.events.push({kind,key:value,days});
      }
    }else if(kind==="sun"&&["sunset","sunrise"].includes(t.event)){
      const offset=seconds(t.offset);
      if(offset===null){partial(r);continue}
      r.events.push({kind,key:t.event+"@"+offset,days});
    }else if(kind==="state"&&t.attribute==null){
      const from=allowed(r,t.from,t.not_from),to=allowed(r,t.to,t.not_to),hold=seconds(t.for);
      if(!from||!to||hold===null||hold<0){partial(r);continue}
      for(const id of bounded(r,t.entity_id)){
        if(!entity(id)){partial(r);continue}
        if(r.guards.has(id)&&!passes(to,r.guards.get(id)))continue;
        r.events.push({kind,key:id,days,from,to,hold});
      }
    }else partial(r);
    if(r.events.length>32){partial(r);r.events.length=32;break}
  }
}
function sameEvent(a,b){
  if(a.kind!==b.kind||a.key!==b.key||!(a.days&b.days))return false;
  return a.kind!=="state"||a.hold===b.hold&&common(a.from,b.from)&&common(a.to,b.to);
}
function compatible(a,b){
  if(!(a.days&b.days)||!intersect(a.hours,b.hours).length)return false;
  for(const [id,value] of a.guards)if(b.guards.has(id)&&b.guards.get(id)!==value)return false;
  return true;
}

// Represent only settings with known meaning. Setting a mode and a
// temperature is compatible; turning off and requesting heat is not.
function effect(r,service,id,data){
  const [domain,action]=service.split("."),family=id.split(".")[0];
  if(domain!==family&&domain!=="homeassistant")return partial(r);
  const result={family,id};
  if(["turn_on","turn_off"].includes(action)&&["light","switch","fan","climate","input_boolean"].includes(family)){
    result.power=action==="turn_on"?"on":"off";
    if(family==="light"&&result.power==="on"){
      const raw=data.brightness_pct??data.brightness;
      if(raw!=null){
        if(!Number.isFinite(raw)||raw<=0)return partial(r);
        result.brightness=data.brightness_pct!=null?Math.round(raw*255/100):raw;
      }
    }
  }else if(family==="cover"&&["open_cover","close_cover","set_cover_position","stop_cover"].includes(action)){
    result.position=action==="open_cover"?100:action==="close_cover"?0:action==="stop_cover"?"stop":data.position;
    if(result.position!=="stop"&&!Number.isFinite(result.position))return partial(r);
  }else if(family==="climate"&&["set_hvac_mode","set_temperature"].includes(action)){
    if(action==="set_temperature"){
      if(!Number.isFinite(data.temperature))return partial(r);
      result.temperature=data.temperature;
    }
    if(action==="set_hvac_mode"||data.hvac_mode!=null){
      if(!literal(data.hvac_mode))return partial(r);
      result.mode=data.hvac_mode;
      result.power=data.hvac_mode==="off"?"off":"on";
    }
  }else if(family==="scene"&&action==="turn_on"){
    partial(r);result.scene=true;
  }else return partial(r);
  for(const k in data){
    if(!["entity_id","brightness","brightness_pct","position","temperature","hvac_mode"].includes(k)){
      partial(r);result.opaque=true;break;
    }
  }
  return result;
}
function actions(r,items){
  for(const a of bounded(r,items,48)){
    if(!active(a))continue;
    if(!object(a)||a.enabled!=null&&a.enabled!==true){partial(r);continue}
    const service=a.action??a.service;
    // A pause, branch or control-flow step changes the causal context.
    // Do not label "on, wait, off" as two opposing immediate commands.
    if(typeof service!=="string"||service.length>96||!(/^[a-z_]+\.[a-z_]+$/.test(service)))return partial(r);
    if((a.target!=null&&!object(a.target))||(a.data!=null&&!object(a.data))||a.data_template){partial(r);continue}
    const data=a.data||{},target=a.target||{};
    if(target.area_id||target.device_id||target.label_id||target.floor_id)partial(r);
    const ids=bounded(r,target.entity_id??data.entity_id??a.entity_id,32);
    if(!ids.length)partial(r);
    for(const id of new Set(ids)){
      if(!entity(id)){partial(r);continue}
      const out=effect(r,service,id,data);
      if(out)r.outputs.push(out);
      if(r.outputs.length===64)return partial(r);
    }
  }
}
function classify(a,b){
  if(a.id!==b.id)return "";
  let equal=!a.opaque&&!b.opaque;
  for(const property of ["power","mode","temperature","position","brightness","scene"]){
    if(a[property]===b[property])continue;
    if(a[property]!=null&&b[property]!=null)return "opposed";
    equal=false;
  }
  return equal?"duplicate":"";
}

const labels={
  light:"照明",switch:"开关",fan:"风扇",climate:"温控",cover:"窗帘",input_boolean:"辅助开关",scene:"场景"
};
function summarize(rule){
  const r={id:rule.id,days:WEEK,hours:[[0,DAY]],guards:new Map(),events:[],outputs:[],partial:false};
  const c=rule.config;
  conditions(r,c.conditions??c.condition);
  triggers(r,c.triggers??c.trigger);
  actions(r,c.actions??c.action);
  if(!r.events.length||!r.outputs.length||c.use_blueprint)partial(r);
  return r;
}

export function analyzeRules(rules){
  const result={issues:[],checked:0,partial:0,missing:0};
  if(!Array.isArray(rules))return result;
  const rows=[],seen=new Set(),findings=new Set(),limited=new Set();
  const buckets=[[],[],[],[]];
  const incoming=new Map(),writes=new Map();
  const list=rules.slice(0,1000);
  if(rules.length>list.length&&rules.at(-1)?.id==="draft")list.push(rules.at(-1));
  result.missing=rules.length-list.length;
  // Keep the draft first in bounded comparisons and in displayed findings.
  const draft=list.findIndex(r=>r?.id==="draft");
  if(draft>0)list.unshift(...list.splice(draft,1));
  for(const row of list){
    if(!active(row))continue;
    if(!row||rows.length>=MAX_RULES||!literal(row.id)||!row.id||seen.has(row.id)||!object(row.config)){
      result.missing++;continue;
    }
    const r=summarize(row);
    rows.push(r);seen.add(r.id);
    for(const event of r.events)if(event.kind==="state"&&/^(light|switch)\./.test(event.key)&&event.hold===0){
      if(!incoming.has(event.key))incoming.set(event.key,[]);
      incoming.get(event.key).push({r,event});
    }
  }
  result.checked=rows.length;
  let work=100000;
  function note(rows,kind,title,detail,level){
    const ids=[...new Set(rows.map(r=>r.id))];
    const key=JSON.stringify([kind,ids.slice().sort()]);
    if(findings.has(key))return;
    const bucket=buckets[(ids.includes("draft")?0:2)+(level==="warn"?0:1)];
    if(bucket.length>=MAX_FINDINGS){rows.forEach(r=>limited.add(r));return}
    findings.add(key);
    bucket.push({ids,level,title,detail});
  }
  function simultaneous(a,b){
    if(a===b)return true;
    if(!compatible(a,b))return false;
    for(const x of a.events)for(const y of b.events){
      if(--work<0)return false;
      if(!sameEvent(x,y))continue;
      if(x.kind==="state"&&(a.guards.has(x.key)&&!passes(y.to,a.guards.get(x.key))||
        b.guards.has(x.key)&&!passes(x.to,b.guards.get(x.key))))continue;
      return true;
    }
    return false;
  }
  outer:for(const r of rows){
    for(const out of r.outputs){
      const prior=writes.get(out.id)||[];
      for(const {owner,command} of prior){
        if(--work<0)break outer;
        const kind=classify(command,out);
        if(!kind||!simultaneous(owner,r))continue;
        const self=r===owner,opposed=kind==="opposed";
        const title=self?(opposed?"同一规则内动作相反":"同一规则内动作重复"):
          opposed?"可能下达冲突指令":"可能重复执行";
        const detail=(self?"同一执行序列":"触发条件可能重合，两个规则")+"对同一"+labels[out.family]+
          (opposed?"目标给出了不同指令，请核对动作顺序和条件。":"目标下达了相同指令，请核对是否需要保留两次。");
        note([owner,r],kind,title,detail,opposed?"warn":"info");
      }
      prior.push({owner:r,command:out});writes.set(out.id,prior);
    }
  }
  // Trace short chains of matching state changes, not just the device names.
  // A path may be idempotent. Report it as a review hint, not a proven loop.
  let hops=20000;
  const path=[];
  function visit(r,days,hours){
    path.push(r);
    for(const command of r.outputs){
      if(--hops<0)break;
      const next=incoming.get(command.id);
      if(!next||!command.power)continue;
      for(const {r:target,event} of next){
        if(--hops<0)break;
        const nextDays=days&event.days;
        if(!nextDays||!passes(event.to,command.power)||!passes(event.from,command.power==="on"?"off":"on"))continue;
        if(target.guards.has(command.id)&&target.guards.get(command.id)!==command.power)continue;
        const overlap=intersect(hours,target.hours);
        if(!overlap.length)continue;
        if(target===path[0]){
          note(path,"cycle",path.length===1?"动作可能再次触发自身":"可能形成联动回路",
            "照明或开关的动作与触发状态相接。设备状态未改变时可能不会再次触发，请核对联动顺序。","info");
        }else if(!path.includes(target)){
          if(path.length<6)visit(target,nextDays,overlap);
          else limited.add(r);
        }
      }
    }
    path.pop();
  }
  for(const r of rows){
    if(hops<0)break;
    visit(r,r.days,r.hours);
  }
  const ordered=buckets.flat();
  result.issues=ordered.slice(0,MAX_FINDINGS);
  const omitted=new Set(ordered.slice(MAX_FINDINGS).flatMap(x=>x.ids));
  result.partial=rows.filter(r=>r.partial||limited.has(r)||omitted.has(r.id)||work<0||hops<0).length;
  return result;
}
