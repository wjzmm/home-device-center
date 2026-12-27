// SPDX-License-Identifier: Apache-2.0
// Standalone scene editing. No registry access, storage, network or rendering.
import { normalizeHouse, containsPoint } from "./geometry.js?rev=030";

const pieces=new Set(("bed rug sofa chair armchair table coffee_table side_table nightstand shelf "+
  "wardrobe kitchen sink washer fridge shower toilet plant bench tv").split(" "));
const finishes=new Set(["stone","wood","tile"]);
const lamps=new Set(["lamp","spot","strip"]);
const markers=new Set([...lamps,"floor","air","heat","curtain","fan","device"]);
const sides=new Set(["north","south","east","west"]);
const round=n=>Math.round(n*10000)/10000;
const abs=Math.abs;
const axis=side=>side==="north"||side==="south"?0:1;
const size=(room,k)=>round(room.extent[k]-room.origin[k]);
const delta=1e-4;

function check(ok,message="户型结构无效，请检查数据。"){
  if(!ok)throw new Error(message);
}

// Inspect only own data properties. Never execute a getter or toJSON from
// imported data, and never spread a raw scene into the saved representation.
function field(o,key){
  const d=Object.getOwnPropertyDescriptor(o,key);
  check(d?.enumerable&&Object.hasOwn(d,"value"));
  return d.value;
}
function object(o){
  check(o&&typeof o==="object"&&[Object.prototype,null].includes(Object.getPrototypeOf(o)));
  const keys=Reflect.ownKeys(o);
  check(keys.length<=64);
  const out=Object.create(null);
  for(const k of keys){
    check(typeof k==="string"&&!Object.hasOwn(Object.prototype,k)&&k!=="prototype");
    out[k]=field(o,k);
  }
  return out;
}
function array(a,max,min=0){
  check(Array.isArray(a)&&Object.getPrototypeOf(a)===Array.prototype&&a.length>=min&&a.length<=max,
    "户型列表格式或数量不符合限制。");
  check(Reflect.ownKeys(a).length===a.length+1);
  return Array.from({length:a.length},(_,i)=>field(a,i));
}
function label(v,key=false){
  check(typeof v==="string"&&v.length<=(key?128:80)&&v.trim()&&
    !/[\p{Cc}\p{Cs}\u202a-\u202e\u2066-\u2069]/u.test(v),"请填写有效的名称或编号。");
  if(key)check(v===v.trim()&&!Object.hasOwn(Object.prototype,v)&&v!=="prototype","编号无效。");
  return key?v:v.trim();
}
function entity(v){
  check(typeof v==="string"&&v.length<=255&&/^[a-z][a-z0-9_]*\.[a-z0-9_]+$/.test(v),"设备实体编号无效。");
  return v;
}
function bool(v){check(typeof v==="boolean");return v}
function member(set,v){check(set.has(v),"不支持此类型。");return v}
function num(v,positive=false){
  check(Number.isFinite(v)&&abs(v)<=1000&&(!positive||round(v)>0),"请检查坐标和尺寸。");
  return round(v);
}
function xy(v){return array(v,2,2).map(n=>num(n))}
function index(i,items){
  check(Number.isInteger(i)&&i>=0&&i<items.length,"选择的项目已失效，请重新选择。");
  return i;
}

function readPiece(raw,room){
  const f=object(raw),at=xy(f.at);
  check(containsPoint(room,at),"家具中心必须在房间内。");
  const w=num(f.w,true),h=num(f.h,true);
  check(w<100&&h<100,"家具尺寸超出可显示范围。");
  return {type:member(pieces,f.type),at,w,h,rotation:num(f.rotation)};
}
function readRoom(raw,budget){
  const r=object(raw),id=label(r.id,true),name=label(r.name);
  const polygon=array(r.poly,120,3).map(xy);
  budget.edges-=polygon.length;
  check(budget.edges>=0,"户型边线太多。");
  // Keep winding and polygon validation consistent with the original importer.
  const [shape]=normalizeHouse({levels:[{rooms:[{id,name,polygon}]}]}).rooms;
  const {origin,extent,poly}=shape;
  const lo=xy(r.origin),hi=xy(r.extent);
  check([0,1].every(k=>lo[k]===origin[k]&&hi[k]===extent[k]),"房间边界与轮廓不匹配。");
  const furniture=array(r.furniture,200).map(f=>readPiece(f,shape));
  const lights=array(r.lights,80).map(value=>{
    const l=object(value),line=array(l.line,80).map(xy),spots=array(l.spots,80).map(xy);
    budget.lights-=line.length+spots.length;
    check(line.length+spots.length<=80&&budget.lights>=0,"灯光轮廓过于复杂。");
    return {type:member(lamps,l.type),at:xy(l.at),line,spots,entity:l.entity===null?null:entity(l.entity)};
  });
  const entities=new Set(),matched=new Set();
  const points=array(r.points,281).map(value=>{
    const p=object(value),type=member(markers,p.type);
    const lightIndex=p.lightIndex===-1?-1:index(p.lightIndex,lights);
    check(!entities.has(p.entity),"房间中存在重复设备点位。");
    entities.add(p.entity);
    if(lightIndex>=0){
      check((lamps.has(type)||type==="floor")&&!matched.has(lightIndex),"点位与灯光关联无效。");
      matched.add(lightIndex);
    }
    const at=p.at===null?null:xy(p.at);
    check((type==="heat")===(at===null),"地暖按房间绑定，其他设备需要点位坐标。");
    return {type,at,entity:entity(p.entity),lightIndex};
  });
  budget.items-=furniture.length+lights.length+points.length;
  check(budget.items>=0,"户型内设备或家具数量过多。");
  return {id,name,origin,extent,poly,surface:member(finishes,r.surface),outdoor:bool(r.outdoor),furniture,lights,points};
}

function opening(raw,rooms){
  const o=object(raw),room=index(o.room,rooms),side=member(sides,o.side);
  const offset=num(o.offset),width=num(o.width,true);
  check(offset>=0&&offset+width<=size(rooms[room],axis(side))+delta,"门窗不能超出墙面。");
  return {room,side,offset,width,window:bool(o.window)};
}
function readScene(raw,newId,newName){
  const s=object(raw);
  const id=label(newId===undefined?s.id:newId,true),name=label(newName===undefined?s.name:newName);
  const budget={edges:1024,items:4000,lights:6000};
  const rooms=array(s.rooms,90).map(r=>readRoom(r,budget));
  check(new Set(rooms.map(r=>r.id)).size===rooms.length,"房间编号重复。");
  const openings=array(s.openings,500).map(o=>opening(o,rooms));
  const joins=array(s.joins,300).map(pair=>{
    const [a,b]=array(pair,2,2).map(i=>index(i,rooms));
    check(a!==b,"不能连接同一个房间。");
    return [a,b];
  });
  const scene={id,name,rooms,openings,joins};
  check(new TextEncoder().encode(JSON.stringify(scene)).length<=300*1024,"户型超过同步容量。");
  return scene;
}
export function validateBlueprint(scene){return readScene(scene)}
export function copyBlueprint(scene,id,name){return readScene(scene,label(id,true),label(name))}

// Integrate the shared area of two simple polygons by horizontal slices.
// Between vertex/intersection heights all boundaries are affine and keep
// their order, so the midpoint width gives the exact area of each band.
function edges(poly){
  const edges=[];
  for(let i=0;i<poly.length;i++){
    const [x,y]=poly[i],[u,v]=poly[(i+1)%poly.length];
    if(y!==v)edges.push({x,y,lo:Math.min(y,v),hi:Math.max(y,v),slope:(u-x)/(v-y)});
  }
  return edges;
}
const atY=(edge,y)=>edge.x+(y-edge.y)*edge.slope;
function spans(lines,y){
  return lines.filter(l=>l.lo<y&&l.hi>y).map(l=>atY(l,y)).sort((a,b)=>a-b);
}
function overlap(a,b){
  if(!a||[0,1].some(k=>a.extent[k]<=b.origin[k]||b.extent[k]<=a.origin[k]))return 0;
  const left=edges(a.poly),right=edges(b.poly);
  const heights=new Set([...a.poly,...b.poly].map(p=>p[1]));
  for(const l of left)for(const r of right){
    const low=Math.max(l.lo,r.lo),high=Math.min(l.hi,r.hi);
    if(low>=high||l.slope===r.slope)continue;
    const y=low+(atY(r,low)-atY(l,low))/(l.slope-r.slope);
    if(y>low&&y<high)heights.add(y);
  }
  const levels=[...heights].sort((a,b)=>a-b);
  let area=0;
  for(let i=1;i<levels.length;i++){
    const height=levels[i]-levels[i-1];
    if(height<1e-9)continue;
    const y=levels[i]-height/2,A=spans(left,y),B=spans(right,y);
    for(let l=0,r=0;l+1<A.length&&r+1<B.length;){
      area+=height*Math.max(0,Math.min(A[l+1],B[r+1])-Math.max(A[l],B[r]));
      if(A[l+1]<B[r+1])l+=2;else r+=2;
    }
  }
  return area;
}
function checkOverlap(rooms,updated,previous){
  for(const other of rooms){
    if(other===updated)continue;
    const area=overlap(updated,other);
    if(area>delta&&area>overlap(previous,other)+delta)
      throw new Error("房间与「"+other.name+"」重叠，请调整位置或尺寸。");
  }
}

// An opening must fit the selected wall, not just the bounding rectangle.
// Match the canvas convention for the side and offset of a concave room.
function fitsSide(room,o){
  const k=axis(o.side),forward=o.side==="north"||o.side==="east";
  return room.poly.some((a,i)=>{
    const b=room.poly[(i+1)%room.poly.length];
    if(a[1-k]!==b[1-k]||(a[k]<b[k])!==forward)return false;
    const start=room.origin[k]+o.offset;
    return Math.min(a[k],b[k])<=start+delta&&Math.max(a[k],b[k])>=start+o.width-delta;
  });
}
function reshape(room,o,openings){
  const x=Object.hasOwn(o,"x")?num(o.x):room.origin[0],y=Object.hasOwn(o,"y")?num(o.y):room.origin[1];
  const w=Object.hasOwn(o,"w")?num(o.w,true):size(room,0),h=Object.hasOwn(o,"h")?num(o.h,true):size(room,1);
  const scale=[w/size(room,0),h/size(room,1)];
  const origin=[x,y],extent=[round(x+w),round(y+h)];
  const local=p=>p.map((v,k)=>round(v*scale[k]));
  const poly=room.poly.map(p=>p.map((v,k)=>round(origin[k]+(v-room.origin[k])*scale[k])));
  const furniture=room.furniture.map(f=>{
    // Piece dimensions are local to its rotation, while the scale is world-aligned.
    const angle=f.rotation*Math.PI/180,c=Math.cos(angle),s=Math.sin(angle);
    return {...f,at:local(f.at),w:round(f.w*Math.hypot(scale[0]*c,scale[1]*s)),
      h:round(f.h*Math.hypot(scale[0]*s,scale[1]*c))};
  });
  const lights=room.lights.map(l=>({...l,at:local(l.at),line:l.line.map(local),spots:l.spots.map(local)}));
  const points=room.points.map(p=>({...p,at:p.at&&local(p.at)}));
  for(const op of openings)if(op.room===o.room){
    const ratio=scale[axis(op.side)];
    op.offset=round(op.offset*ratio);op.width=round(op.width*ratio);
  }
  return {...room,origin,extent,poly,furniture,lights,points};
}

export function applyBlueprint(scene,action){
  const result=validateBlueprint(scene);
  const {rooms,openings}=result;
  const o=object(action);
  const selected=()=>rooms[index(o.room,rooms)];
  switch(o.type){
    case "room.add":{
      const x=num(o.x),y=num(o.y),w=num(o.w,true),h=num(o.h,true);
      const right=round(x+w),bottom=round(y+h);
      const room={id:label(o.id,true),name:label(o.name),origin:[x,y],extent:[right,bottom],
        poly:[[x,y],[right,y],[right,bottom],[x,bottom]],surface:o.surface===undefined?"stone":member(finishes,o.surface),
        furniture:[],points:[],lights:[],outdoor:false};
      checkOverlap(rooms,room);
      rooms.push(room);
      break;
    }
    case "room.edit":{
      const old=selected();
      let updated=old;
      if(["x","y","w","h"].some(k=>Object.hasOwn(o,k))){
        updated=reshape(old,o,openings);
        rooms[o.room]=updated;
        checkOverlap(rooms,updated,old);
      }
      if(Object.hasOwn(o,"name"))updated.name=label(o.name);
      if(Object.hasOwn(o,"surface"))updated.surface=member(finishes,o.surface);
      break;
    }
    case "room.remove":{
      const removed=index(o.room,rooms);
      const remap=i=>i>removed?i-1:i;
      rooms.splice(removed,1);
      result.openings=openings.filter(op=>op.room!==removed).map(op=>({...op,room:remap(op.room)}));
      result.joins=result.joins.filter(pair=>!pair.includes(removed)).map(pair=>pair.map(remap));
      break;
    }
    case "piece.add":{
      const room=selected();
      room.furniture.push(readPiece({type:o.kind,at:o.at,w:o.w,h:o.h,rotation:o.rotation===undefined?0:o.rotation},room));
      break;
    }
    case "piece.edit":
    case "piece.remove":{
      const list=selected().furniture,i=index(o.piece,list);
      if(o.type==="piece.remove")list.splice(i,1);
      else for(const k of ["at","w","h","rotation"])if(Object.hasOwn(o,k))list[i][k]=o[k];
      break;
    }
    case "opening.add":{
      const op=opening(o,rooms);
      check(fitsSide(rooms[op.room],op),"所选位置没有足够长的连续墙面。");
      openings.push(op);
      break;
    }
    case "opening.remove":openings.splice(index(o.opening,openings),1);break;
    default:throw new Error("不支持此编辑操作。");
  }
  return validateBlueprint(result);
}
