// SPDX-License-Identifier: Apache-2.0
import { centerPoint, containsPoint } from "./geometry.js?rev=030";

// The public input is the same filtered, stable set used by manual placement.
// All positions are room-local metres, except for the cross-wall collision grid.
const normal = text => text.normalize("NFKC").replace(/[\s_·-]/gu,"").toLowerCase();
const round = n => Math.round(n*100)/100;
const spacing = 0.45;
const appliances=[
  [/冰箱|fridge|refrigerator/i,"fridge","冰箱"],
  [/洗衣|洗烘|washer|washing machine/i,"washer","洗衣机"],
  [/电视|television|\btv\b/i,"tv","电视"],
];
function kind(p) {
  const text=[p.name,p.label].join(" ");
  const appliance=p.type==="device" && appliances.find(([test])=>test.test(text));
  if(appliance) return {piece:appliance[1],name:appliance[2],priority:0};
  if(p.type==="curtain") return {side:"window",priority:1};
  if(p.entity.startsWith("lock.") || /门锁|门铃|门磁|doorbell/i.test(text)) return {side:"door",priority:1};
  if(p.type==="lamp" || /吊扇|ceiling fan/i.test(text)) return {side:"center",priority:2};
  if(["air","spot","strip","floor"].includes(p.type) || /^(binary_sensor|switch|sensor)\./.test(p.entity))
    return {side:"wall",priority:3};
  return {priority:4};
}

// Available only while importing with reference names enabled. Keep no coordinates
// or binding in the blueprint. Re-pairing, ambiguous points and room changes
// invalidate this evidence. Never use a device's display name as an ID.
export function referenceRooms(scene,source,pairs,entities) {
  const result=new Map(),records=new Map(),matched=new Map();
  for(const e of entities) records.set(e.entity_id,records.has(e.entity_id)?null:e);
  for(const {room,reference} of pairs) matched.set(reference,scene.rooms[room]);
  source.rooms.forEach((from,i)=>{
    const to=matched.get(i);
    for(const {entity} of from.points) {
      const record=records.get(entity);
      if(!record?.id || !record.device_id) continue;
      if(result.has(entity)||!to||from.name!==to.name) result.set(entity,null);
      else result.set(entity,{id:to.id,name:to.name,ref:record.id,dId:record.device_id});
    }
  });
  return result;
}

export function applyReference(rows,scene,reference) {
  if(!reference?.size)return rows;
  const byId=new Map(scene.rooms.map((r,i)=>[r.id,i]));
  return rows.map(p=>{
    const match=reference.get(p.entity);
    if(!match||p.room>=0||p.ref!==match.ref||p.dId!==match.dId||
      p.hint?.reason==="本机分配或别名")return p;
    const index=byId.get(match.id);
    if(scene.rooms[index]?.name!==match.name)return p;
    return {...p,fromReference:true,hint:{index,reason:"原图同一实体"}};
  });
}

function roomHint(scene,p,spec,devices,anchors) {
  const {rooms}=scene, d=devices.get(p.dId);
  const names=normal([p.name,p.label].join(" "));
  const areas=new Set((d?.rooms||[]).filter(a=>a.id).map(a=>normal(a.name)));
  const matches=rooms.flatMap((r,i)=>{
    const name=normal(r.name);
    return (name.length>=2&&names.includes(name)) || areas.has(name)?[i]:[];
  });
  let hint=p.hint;
  const known=anchors.get(p.dId);
  if(!hint && known?.size===1)
    hint={index:[...known][0],reason:"按同设备点位推测"};
  if(!hint && spec.piece) {
    const choices=rooms.flatMap((r,i)=>r.furniture.some(f=>f.type===spec.piece)?[i]:[]);
    if(choices.length===1) hint={index:choices[0],reason:"按家具推测"};
  }
  if(!hint || !rooms[hint.index] || (!p.fromReference && matches.some(i=>i!==hint.index))) return null;
  if(spec.piece && rooms[hint.index].furniture.filter(f=>f.type===spec.piece).length>1)
    return {...hint,reason:"同类家具较多",checked:false};
  if(!p.fromReference && /小厨宝|热水器|water heater/i.test(names+" "+p.entity))
    return {...hint,reason:"用水位置待核对",checked:false};
  return {...hint,checked:!hint.reason.includes("推测")};
}

function clearance() {
  const cells=new Map();
  const key=(i,j)=>i+","+j;
  return (room,at,reserve=false)=>{
    const x=room.origin[0]+at[0], y=room.origin[1]+at[1];
    const a=Math.floor(x/spacing), b=Math.floor(y/spacing);
    if(reserve) {
      const id=key(a,b);
      if(!cells.has(id)) cells.set(id,[]);
      cells.get(id).push([x,y]);
      return;
    }
    for(let i=a-1;i<=a+1;i++) for(let j=b-1;j<=b+1;j++) {
      const near=cells.get(key(i,j));
      if(near?.some(([u,v])=>(x-u)**2+(y-v)**2<spacing**2)) return false;
    }
    return true;
  };
}

// Build a bounded set of candidate anchors once per room. Use actual polygon
// edges even for inset walls. Coordinates are rounded before containment tests.
function anchors(scene,index) {
  const r=scene.rooms[index], poly=r.poly.map(([x,y])=>[x-r.origin[0],y-r.origin[1]]);
  const [w,h]=r.extent.map((n,i)=>n-r.origin[i]);
  const middle=centerPoint(r);
  const spots={center:[],free:[],wall:[],door:[],window:[],pieces:[]};
  const solids=r.furniture.filter(f=>f.type!=="rug").map(f=>{
    const a=f.rotation*Math.PI/180, c=Math.cos(a), s=Math.sin(a);
    return ([x,y])=>{
      x-=f.at[0];y-=f.at[1];
      return Math.abs(x*c+y*s)<f.w/2+0.08 && Math.abs(y*c-x*s)<f.h/2+0.08;
    };
  });
  function add(where,xy,why,piece) {
    const at=xy.map(round);
    if(at[0]<0 || at[1]<0 || !containsPoint(r,at)) return;
    const spot={at,why,piece,blocked:solids.some(hit=>hit(at))};
    spots[where].push(spot);
  }
  for(const f of r.furniture) if(["fridge","washer","tv"].includes(f.type))
    add("pieces",f.at,"",f.type);

  const gaps=scene.openings.filter(o=>o.room===index);
  for(let i=0;i<poly.length;i++) {
    const [x,y]=poly[i],[u,v]=poly[(i+1)%poly.length];
    const dx=u-x,dy=v-y,length=Math.hypot(dx,dy);
    if(length<0.25) continue;
    const side=dy===0?(dx>0?"north":"south"):dx===0?(dy>0?"east":"west"):null;
    const onWall=gaps.filter(o=>o.side===side && o.offset>=Math.min(dx?x:y,dx?u:v)-1e-4 &&
      o.offset+o.width<=Math.max(dx?x:y,dx?u:v)+1e-4);
    // Validated rooms use clockwise screen coordinates.
    const inset=t=>[x+t*dx-0.19*dy/length,y+t*dy+0.19*dx/length];
    for(const o of onWall) {
      const t=(o.offset+o.width/2-(dx?x:y))/(dx||dy);
      add(o.window?"window":"door",inset(t),o.window?"靠窗":"门边");
    }
    for(const t of [0.5,0.25,0.75,0.12,0.88]) {
      const along=dx?x+t*dx:y+t*dy;
      if(!onWall.some(o=>along>=o.offset-0.08 && along<=o.offset+o.width+0.08))
        add("wall",inset(t),"沿墙");
    }
  }
  add("center",middle,"居中");
  for(let j=1;j<=9;j++) for(let i=1;i<=9;i++) add("center",[i*w/10,j*h/10],"室内");
  const distance=p=>(p.at[0]-middle[0])**2+(p.at[1]-middle[1])**2;
  spots.center.sort((a,b)=>distance(a)-distance(b));
  spots.free=spots.center.filter(p=>!p.blocked);
  spots.wall=spots.wall.filter(p=>!p.blocked);
  return spots;
}

function pick(spots,spec,ok) {
  if(spec.piece) {
    const match=spots.pieces.find(p=>p.piece===spec.piece&&ok(p));
    if(match) return {...match,why:spec.name+"位置"};
  }
  const order=spec.side==="center"?["center"]:
    spec.side?[spec.side,...(spec.side==="wall"?[]:["wall"]),"free"]:["free","wall"];
  for(const group of order) {
    const match=spots[group].find(ok);
    if(match) return match;
  }
  return null;
}

export function autoPlace(scene,rows,positions={},inventory={}) {
  const devices=new Map((inventory.devices||[]).map(d=>[d.id,d]));
  const seen=new Set(),used=new Set(),clear=clearance(),cache=new Map(),known=new Map();
  const rooms=new Map(scene.rooms.map(r=>[r.id,r]));
  for(const r of scene.rooms) for(const p of r.points) {
    used.add(p.entity);
    if(p.at) clear(r,p.at,true);
  }
  for(const [ref,pos] of Object.entries(positions)) {
    const room=rooms.get(pos.room);
    if(room) clear(room,[pos.x,pos.y],true);
    seen.add(ref);
  }
  for(const p of rows) if(p.room>=0||p.hasOriginal||p.edited) {
    used.add(p.entity);
    seen.add(p.ref);
    if(p.dId && p.active && scene.rooms[p.room]) {
      if(!known.has(p.dId)) known.set(p.dId,new Set());
      known.get(p.dId).add(p.room);
      if(p.at) clear(scene.rooms[p.room],p.at,true);
    }
  }
  // Skip any alternate control of a circuit with a binding, including hidden
  // controls whose old positions are intentionally absent from the tray.
  const possible=new Set(rows.map(p=>p.entity));
  for(const group of inventory.matches||[]) {
    if(group.ignored) continue;
    const placed=group.items.some(x=>used.has(x.entityId)||seen.has(x.ref));
    const keep=placed?null:possible.has(group.selected?.entityId)?group.selected.entityId:
      group.items.find(x=>possible.has(x.entityId))?.entityId;
    for(const x of group.items) if(x.entityId!==keep) used.add(x.entityId);
  }
  const suggestions=[],pending=[],queue=[];
  let capacity=2000-Object.keys(positions).length;
  for(const p of rows) {
    if(!p.movable || !p.active || p.type==="heat" || p.room!==-1 ||
       typeof p.ref!=="string" || !/^[\p{L}\p{N}_-]{1,128}$/u.test(p.ref) ||
       Object.hasOwn(Object.prototype,p.ref) || p.ref==="prototype" ||
       seen.has(p.ref) || used.has(p.entity)) continue;
    seen.add(p.ref);
    used.add(p.entity);
    const spec=kind(p), hint=roomHint(scene,p,spec,devices,known);
    if(!hint) pending.push({name:p.name,reason:"房间待确认"});
    else queue.push({p,spec,hint});
  }
  queue.sort((a,b)=>Number(b.hint.checked)-Number(a.hint.checked) ||
    a.spec.priority-b.spec.priority || (a.p.ref<b.p.ref?-1:1));
  for(const {p,hint,spec} of queue) {
    if(capacity<=0) { pending.push({name:p.name,reason:"点位已满"});continue; }
    const room=hint.index,r=scene.rooms[room];
    if(!cache.has(room)) cache.set(room,anchors(scene,room));
    const point=pick(cache.get(room),spec,spot=>clear(r,spot.at));
    if(!point) { pending.push({name:p.name,reason:"没有合适的空位"});continue; }
    clear(r,point.at,true);
    capacity--;
    const [x,y]=point.at;
    suggestions.push({ref:p.ref,entity:p.entity,dId:p.dId,name:p.name,room,checked:hint.checked,
      position:{room:r.id,x,y},reason:hint.reason+" · "+point.why});
  }
  suggestions.sort((a,b)=>a.room-b.room);
  return {suggestions,pending};
}
