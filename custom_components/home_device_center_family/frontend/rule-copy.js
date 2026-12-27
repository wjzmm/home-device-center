// SPDX-License-Identifier: Apache-2.0
import { buildRule, startRule } from "./rule-draft.js?rev=100";

// Reconstruct only the wizard's own grammar. This is not a YAML importer.
// Compare against the freshly compiled tree: key order is irrelevant but
// numeric types, array order, omitted fields and every action target matter.
function sameShape(original,compiled){
  if(original===compiled)return true;
  if(!original||!compiled||typeof original!=="object"||typeof compiled!=="object")return false;
  if(Array.isArray(compiled)!==Array.isArray(original)||
     Array.isArray(compiled)&&original.length!==compiled.length)return false;
  const keys=Object.keys(compiled);
  return Object.keys(original).length===keys.length&&keys.every(k=>
    Object.hasOwn(original,k)&&sameShape(original[k],compiled[k]));
}

function bind(id,c,kinds){
  if(typeof id!=="string")return null;
  let match=null;
  for(const kind of kinds){
    for(const item of c[kind]||[]){
      if(item.id!==id)continue;
      if(match||typeof item.key!=="string"||!item.key)return null;
      match={kind,key:item.key};
    }
  }
  return match;
}

function copyTrigger(d,t,c){
  if(t.trigger==="time"){
    d.type="clock";d.at=t.at.slice(0,5);
  }else if(t.trigger==="sun"&&["sunrise","sunset"].includes(t.event)){
    d.type=t.event;
  }else if(t.trigger==="state"){
    if(t.entity_id==="zone.home"){
      d.type=t.from==="0"?"first":"last";
    }else{
      const source=bind(t.entity_id,c,["people","doors","motion","lights"]);
      if(!source)return false;
      d.source=source.key;
      if(source.kind==="people")d.type=t.to==="home"?"home":"away";
      else if(source.kind==="lights")d.type=t.to==="on"?"on":"off";
      else d.type=source.kind==="doors"?"door":"motion";
    }
  }else return false;
  return true;
}

function copyConditions(d,rows){
  for(const row of rows){
    if(row.condition==="time"&&Array.isArray(row.weekday))d.period=row.weekday[0]==="mon"?"work":"weekend";
    else if(row.condition==="time"){
      d.window=true;d.after=row.after.slice(0,5);d.before=row.before.slice(0,5);
    }else if(row.condition==="state"&&row.entity_id==="sun.sun")d.dark=true;
    else return false;
  }
  return true;
}

function copyActions(d,rows,c){
  for(const row of rows){
    if(typeof row.action!=="string")return false;
    const target=bind(row.target?.entity_id,c,["lights","air","heat","cover","scene"]);
    if(!target)return false;
    const {kind,key}=target,verb=row.action.split(".")[1];
    if(kind==="lights"){
      d.power=verb==="turn_on"?"on":"off";
      d.level=row.data?.brightness_pct??0;
      // The brightness picker cannot faithfully display intermediate values.
      if(![0,5,10,20,40,60,80,100].includes(d.level))return false;
      d.targets.push(key);
      continue;
    }
    const extra={kind,key};
    if(kind==="scene")extra.op="activate";
    else if(kind==="cover"){
      if(verb==="set_cover_position"){extra.op="position";extra.value=row.data?.position}
      else extra.op=verb==="open_cover"?"open":verb==="close_cover"?"close":"stop";
    }else if(verb==="set_temperature"){extra.op="temp";extra.value=row.data?.temperature}
    else if(verb==="set_hvac_mode")extra.op=row.data?.hvac_mode;
    else extra.op=verb==="turn_on"?"on":"off";
    d.extraRows.push(extra);
  }
  return true;
}

function copyName(alias,states){
  const name=typeof alias==="string"?alias.slice(0,64).replace(/[{}\p{Cc}\p{Cf}]/gu,"").trim():"";
  const norm=s=>s.normalize("NFKC").replace(/\s+/g,"").toLowerCase();
  const used=new Set(Object.keys(states).filter(id=>id.startsWith("automation."))
    .map(id=>norm(String(states[id]?.attributes?.friendly_name||""))));
  for(let i=1;i<=100;i++){
    const suffix=i===1?" · 副本":" · 副本 "+i;
    const base=(name||"自动化").slice(0,64-suffix.length).replace(/[\uD800-\uDBFF]$/,"").trimEnd();
    if(!used.has(norm(base+suffix)))return base+suffix;
  }
  return null;
}

export function copyDraft(config,c,states={}){
  try{
    if(config?.mode!=="single"||!Array.isArray(config.triggers)||config.triggers.length!==1||
       !Array.isArray(config.conditions)||config.conditions.length>3||
       !Array.isArray(config.actions)||config.actions.length<1||config.actions.length>28||
       !Object.keys(config).every(k=>["id","alias","description","mode","triggers","conditions","actions"].includes(k)))return null;
    const d=startRule("custom",c);
    if(!copyTrigger(d,config.triggers[0],c)||!copyConditions(d,config.conditions)||!copyActions(d,config.actions,c))return null;
    d.alias=copyName(config.alias,states);
    if(!d.alias)return null;
    const rebuilt=buildRule(d,c,states).config;
    return rebuilt&&["mode","triggers","conditions","actions"].every(k=>
      Object.hasOwn(config,k)&&sameShape(config[k],rebuilt[k]))?d:null;
  }catch{
    // Unsupported or malformed payloads stay in the native editor.
    return null;
  }
}
