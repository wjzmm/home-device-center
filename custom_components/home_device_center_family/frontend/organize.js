// SPDX-License-Identifier: Apache-2.0
import { project } from "./inventory.js?rev=020";
import { findMatches } from "./matches.js?rev=020";

const order=(a,b)=>a.name.localeCompare(b.name,"zh-CN",{numeric:true});
const validId=id=>typeof id==="string"&&/^[\p{L}\p{N}_-]{1,128}$/u.test(id)&&
  !Object.hasOwn(Object.prototype,id)&&id!=="prototype";
const own=(obj,key)=>Object.hasOwn(obj,key)?obj[key]:undefined;
const norm=s=>s.normalize("NFKC").trim().toLowerCase().replace(/\s+/g,"");
export function organize(data,states,prefs){
  const model=project(data,states);
  const areas=data.areas.filter(a=>validId(a.area_id)).map(a=>({
    id:a.area_id, original:a.name, name:own(prefs.areas,a.area_id)||a.name
  })).sort(order);
  const byArea=new Map(areas.map(a=>[a.id,a]));
  // Never infer physical identity from a presentation alias, and do not persist
  // an entity_id. The latter can be reassigned when replacing an appliance.
  const refs=new Map(data.entities.map(e=>[e.entity_id,e.id]));
  const links=new Map();
  const stable=new Set();
  const matches=findMatches(model.devices).map(m=>{
    const items=m.items.map(i=>({...i,ref:refs.get(i.entityId)}));
    const key=items.map(i=>i.ref).sort().join("|");
    const editable=items.every(i=>validId(i.ref))&&new Set(items.map(i=>i.ref)).size===items.length&&key.length<=1000;
    const pick=editable?own(prefs.picks,key):null;
    const selected=items.find(i=>i.ref&&i.ref===pick);
    if(selected)links.set(selected.entityId,true);
    if(editable)stable.add(key);
    return {...m,items,key,editable,selected,ignored:pick==="-"};
  });
  const savedKeys=Object.keys(prefs.picks);
  const stale=savedKeys.filter(k=>!stable.has(k)).length;
  const groups=new Map();
  const devices=model.devices.map(d=>{
    const pref=own(prefs.devices,d.id)||{};
    const override=byArea.get(pref.area);
    const rooms=override?[override]:d.rooms.map(r=>byArea.get(r.id)||r);
    const name=pref.alias||d.name, area=rooms.map(r=>r.name).join("、");
    const advice=!override&&d.suggestion?areas.find(a=>a.original===d.suggestion):null;
    const row={...d,name,area,rooms,known:!!pref.known,haName:d.name,haArea:d.area,
      alias:pref.alias, assigned:override?.id, missingArea:!!pref.area&&!override,
      editable:validId(d.id)&&d.type!=="disabled",suggestion:advice?.name||"",suggestionId:advice?.id,
      main:d.main.map(e=>links.has(e.id)?{...e,preferred:true}:e),
      search:[d.search,name,area].join(" ").toLowerCase()};
    for(const r of rooms){
      if(!groups.has(r.id))groups.set(r.id,{...r,devices:[]});
      groups.get(r.id).devices.push(row);
    }
    return row;
  }).sort(order);
  const rooms=[...groups.values()].sort((a,b)=>Number(!a.id)-Number(!b.id)||order(a,b));
  for(const r of rooms)r.devices.sort(order);
  const loose=devices.filter(d=>d.rooms.length===1&&!d.rooms[0].id&&d.editable);
  const problems=devices.filter(d=>d.known||["partial","offline"].includes(d.type))
    .sort((a,b)=>Number(a.known)-Number(b.known)||Number(b.type==="offline")-Number(a.type==="offline"));
  const changed=devices.filter(d=>own(prefs.devices,d.id));
  const notes=Object.keys(prefs.devices).length+Object.keys(prefs.areas).length+savedKeys.length;
  const complete=["devices","entities","areas"].every(k=>data.availability[k]==="ready");
  return {...model,devices,rooms,areas,matches,problems,changed,loose,notes,complete,stale};
}

// Revalidate the whole edit target on confirmation. Sensor updates alone do
// not invalidate an edit. A room rename or device removal does.
export function editVersion(m){
  return JSON.stringify([m.complete,m.areas.map(a=>[a.id,a.original]),
    m.devices.map(d=>[d.id,d.haName,d.haArea,d.editable,d.rooms.map(r=>r.id)]),
    m.matches.map(g=>[g.key,g.items.map(i=>[i.deviceId,i.ref,i.name])])]);
}

export function prepare(model,source,request){
  const next=structuredClone(source);
  const changes=[];
  const check=ok=>{if(!ok)throw new Error("清单已变化，请关闭后重试。")};
  check(model.complete);
  function update(id,values){
    const d=model.devices.find(d=>d.id===id);
    check(d?.editable);
    const before=own(next.devices,id)||{}, after={...before};
    function set(key,value,label,oldText,newText){
      if((before[key]||"")===(value||""))return;
      if(value)after[key]=value;
      else delete after[key];
      changes.push({name:d.name+" · "+label,from:oldText,to:newText});
    }
    if("area" in values){
      const a=model.areas.find(a=>a.id===values.area);
      check(!values.area||a);
      set("area",values.area,"房间",d.area,a?.name||d.haArea+"（跟随 HA）");
    }
    if("alias" in values){
      const alias=values.alias.trim();
      set("alias",alias===d.haName?"":alias,"名称",d.name,alias||d.haName);
    }
    if("known" in values)set("known",!!values.known,"已知问题",d.known?"已标记":"未标记",values.known?"已标记":"未标记");
    if(Object.keys(after).length)next.devices[id]=after;
    else delete next.devices[id];
  }
  switch(request.kind){
    case "device":update(request.id,request);break;
    case "batch":
      for(const [id,area] of Object.entries(request.rooms))update(id,{area});
      break;
    case "aliases":{
      const names=new Set();
      for(const a of model.areas){
        const name=own(request.names,a.id)?.trim()||a.original;
        if(names.has(norm(name)))throw new Error("有两个房间显示名称相同，请分别命名。");
        names.add(norm(name));
        if(a.name===name)continue;
        changes.push({name:"房间别名",from:a.name,to:name});
        if(name===a.original)delete next.areas[a.id];
        else next.areas[a.id]=name;
      }
      break;
    }
    case "match":{
      const group=model.matches.find(g=>g.key===request.key);
      check(group?.editable);
      const format=it=>it?it.name+" · "+it.source:"未选择";
      const item=group.items.find(i=>i.ref===request.choice);
      check(item||request.choice==="-"||request.choice==="");
      if((next.picks[group.key]||"")===request.choice)break;
      if(request.choice)next.picks[group.key]=request.choice;
      else delete next.picks[group.key];
      changes.push({name:group.room+" · "+group.name,from:group.ignored?"保持独立":format(group.selected),
        to:request.choice==="-"?"保持独立":format(item)});
      break;
    }
    default:throw new Error("未知操作。");
  }
  if(!changes.length)throw new Error("还没有变化，请先调整一项。");
  return {next,changes};
}
